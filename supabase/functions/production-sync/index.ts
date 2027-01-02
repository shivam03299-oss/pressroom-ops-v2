// production-sync — SKU-wise production backlog + shippable-now orders for
// Hashway / Nothing Studios. Hashway runs every 10 min via pg_cron.
//     SourceX rows are only as fresh as the last SourceX pull (meta.sx_as_of).
//   - pending = Shopify unfulfilled line items + SourceX open orders
//   - to produce = pending (+forecast) minus physical rack stock
//   - can ship now = open orders fully coverable by current rack stock
// Nothing Studios has no stored token — synced on demand by Claude via the
// Shopify connector.
//   GET ?brand=hashway|nothing&token=<app_config.production_sync_token>
//   (or an admin Bearer JWT, for the dashboard's manual "sync now")
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const DAY = 86400000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

async function cfg(keys: string[]) {
  const { data } = await sb.from("app_config").select("key,value").in("key", keys);
  const m: Record<string, string> = {};
  (data || []).forEach((r: any) => (m[r.key] = r.value));
  return m;
}
async function fetchAll(table: string, build: (q: any) => any) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(sb.from(table).select("*")).range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const BRANDS: Record<string, any> = {
  hashway: { label: "Hashway", shop: "cd042a-2.myshopify.com", sourcex: true,
    tok: async () => (await sb.from("tenants").select("shopify_access_token").eq("id", "t-hashway").single()).data?.shopify_access_token },
  nothing: { label: "Nothing Studios", shop: "ekfmkg-5h.myshopify.com", sourcex: false,
    tok: async () => (await cfg(["nothing_shopify_token"])).nothing_shopify_token },
};

async function gql(shop: string, tok: string, query: string, variables: any) {
  for (let a = 0; a < 6; a++) {
    const r = await fetch(`https://${shop}/admin/api/2025-07/graphql.json`, {
      method: "POST", headers: { "X-Shopify-Access-Token": tok, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    if (r.status === 429) { await sleep(2000); continue; }
    const j = await r.json();
    if (j.errors) {
      if (JSON.stringify(j.errors).includes("THROTTLED")) { await sleep(3000); continue; }
      throw new Error("shopify " + JSON.stringify(j.errors).slice(0, 300));
    }
    const t = j.extensions?.cost?.throttleStatus;
    if (t && t.currentlyAvailable < 600) await sleep(Math.ceil((600 - t.currentlyAvailable) / (t.restoreRate || 50)) * 1000);
    return j.data;
  }
  throw new Error("shopify throttled");
}

const ORDERS_Q = `query($a:String,$q:String){orders(first:30,after:$a,sortKey:UPDATED_AT,query:$q){
 pageInfo{hasNextPage endCursor}
 nodes{name createdAt cancelledAt closed displayFinancialStatus displayFulfillmentStatus totalOutstandingSet{shopMoney{amount}}
  lineItems(first:100){nodes{quantity unfulfilledQuantity sku discountedUnitPriceAfterAllDiscountsSet{shopMoney{amount}}
   variant{id title image{url}}
   product{id title featuredImage{url}}}}}}}`;

type Acc = { variant_id: string; sku: string; product_id: string; product_title: string; variant_title: string; image_url: string; pending: number; sold7: number };
const keyOf = (n: any): string | null => n.variant?.id || (n.sku ? "sku:" + n.sku : null);

async function pass(shop: string, tok: string, q: string, deadline: number, apply: (n: any, order: any) => void, onOrder?: (order: any) => void) {
  let after: string | null = null;
  while (Date.now() < deadline) {
    const d: any = await gql(shop, tok, ORDERS_Q, { a: after, q });
    const o = d.orders;
    for (const order of o.nodes) {
      if (order.cancelledAt) continue;
      onOrder?.(order);
      for (const li of order.lineItems?.nodes || []) apply(li, order);
    }
    if (!o.pageInfo.hasNextPage) return { complete: true };
    after = o.pageInfo.endCursor;
  }
  return { complete: false };
}

// COD still to be collected on goods not shipped yet. Advance already paid is
// excluded (outstanding amount); part-shipped orders count unshipped items only.
// Archived orders are ignored. SourceX pays us a payout, so it has no COD here.
const COD_OPEN = new Set(["PENDING", "PARTIALLY_PAID"]);
function unfulfilledCod(order: any): number {
  if (order.closed || !COD_OPEN.has(order.displayFinancialStatus)) return 0;
  const items = order.lineItems?.nodes || [];
  const open = items.filter((n: any) => (n.unfulfilledQuantity || 0) > 0);
  if (!open.length) return 0;
  const due = +order.totalOutstandingSet?.shopMoney?.amount || 0;
  if (items.every((n: any) => n.unfulfilledQuantity === n.quantity)) return due;
  const val = open.reduce((t: number, n: any) => t + n.unfulfilledQuantity * (+n.discountedUnitPriceAfterAllDiscountsSet?.shopMoney?.amount || 0), 0);
  return Math.min(due, val);
}

const payLabel = (s: string) => (({ PENDING: "COD", PARTIALLY_PAID: "PARTIAL COD", PAID: "PREPAID", PARTIALLY_REFUNDED: "PART REFUNDED" } as Record<string, string>)[s] || s || null);
// Opaque key for SourceX orders placed together by one customer (one parcel);
// hashed so no customer detail reaches the production tables.
async function packKey(parts: string[]) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("|")));
  return [...new Uint8Array(h)].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
}

const SX_OPEN = new Set(["Pending", "Waiting for Pickup"]);
const SX_CANCEL = new Set(["Cancelled", "Customer Cancelled"]);
async function sourcexData() {
  const all = await fetchAll("sourcex_orders", (q) => q.order("id"));
  const since = Date.now() - 7 * DAY;
  const agg = new Map<string, { product: string; size: string; pending: number; sold7: number }>();
  const ord = new Map<string, any>();
  let asOf: string | null = null;
  for (const r of all) {
    const row = r.row; if (!Array.isArray(row)) continue;
    if (r.synced_at && (!asOf || r.synced_at > asOf)) asOf = r.synced_at;
    if (String(row[5] || "").toLowerCase() !== "hashway") continue;
    const product = String(row[3] || "").trim(); if (!product) continue;
    const size = String(row[4] || "").trim();
    const status = String(row[9] || "").trim();
    const key = product.toLowerCase() + "||" + size.toLowerCase();
    let a = agg.get(key); if (!a) { a = { product, size, pending: 0, sold7: 0 }; agg.set(key, a); }
    if (SX_OPEN.has(status)) {
      a.pending++;
      const oid = "SX " + String(row[0] || ("row" + Math.random()));
      let o = ord.get(oid);
      if (!o) {
        const s = (i: number) => String(row[i] ?? "").trim();
        const cust = s(19).toLowerCase(), phone = s(20).replace(/\D/g, "").slice(-10);
        o = { order_name: oid, created_at: r.created_at || null, units: 0, lines: [],
          pay: (s(10) || "Prepaid").toUpperCase(),
          pack_group: cust && phone ? await packKey([cust, s(22), phone, s(2).slice(0, 16)]) : null,
          flag: s(17) ? "ALREADY HAS TRACKING" : status === "Pending" ? "NOT ACCEPTED ON SOURCEX" : !(cust && phone && s(21) && s(22)) ? "NO CUSTOMER DETAILS" : null };
        ord.set(oid, o);
      }
      o.lines.push({ title: product, size, qty: 1 }); o.units++;
    }
    const c = r.created_at ? Date.parse(r.created_at) : NaN;
    if (!SX_CANCEL.has(status) && !isNaN(c) && c >= since) a.sold7++;
  }
  const rows = [...agg.values()].filter((a) => a.pending > 0 || a.sold7 > 0).map((a) => ({
    brand: "hashway", source: "sourcex", variant_id: "sx:" + a.product.toLowerCase() + "||" + a.size.toLowerCase(),
    sku: null, product_id: null, product_title: a.product, variant_title: a.size, image_url: null,
    pending_qty: a.pending, sold_7d: a.sold7, stock_qty: 0, synced_at: nowIso(),
  }));
  const orders = [...ord.values()].map((o) => ({ brand: "hashway", source: "sourcex", cod_due: null, partial: false, ...o }));
  return { rows, orders, asOf };
}

async function computeCod(b: string) {
  let orders: any[], ships: any[];
  try {
    orders = await fetchAll("brand_dash_orders", (q) => q.eq("brand", b).eq("cod", true));
    ships = await fetchAll("brand_dash_shipments", (q) => q.eq("brand", b));
  } catch { return null; }
  const byOrder = new Map<string, any>();
  for (const s of ships) {
    const cur = byOrder.get(s.order_name);
    if (!cur || s.delivered_at || s.final) byOrder.set(s.order_name, s);
  }
  const since = Date.now() - 14 * DAY;
  let itN = 0, itV = 0, dN = 0, dV = 0;
  for (const o of orders) {
    if (o.cancelled_at) continue;
    const s = byOrder.get(o.name); if (!s) continue;
    const v = +o.total || 0;
    if (s.delivered_at) { if (Date.parse(s.delivered_at) >= since) { dN++; dV += v; } }
    else if (!s.final && !s.rto_started_at) { itN++; itV += v; }
  }
  const { data: stt } = await sb.from("brand_dashboard_state").select("last_sync").eq("brand", b).maybeSingle();
  return {
    in_transit_orders: itN, in_transit_value: Math.round(itV),
    delivered_14d_orders: dN, delivered_14d_value: Math.round(dV),
    as_of: stt?.last_sync || null,
    basis: "in_transit / delivered_14d = Delhivery-tracked COD; unfulfilled = COD due on orders not shipped yet (Shopify).",
  };
}

async function meta(b: string, open: number | null, status: string, note: string, cod: any = undefined, sxAsOf: string | null = null) {
  const patch: any = { brand: b, last_sync_at: nowIso(), open_orders: open, status, note, updated_at: nowIso() };
  if (cod !== undefined) patch.cod = cod;
  if (sxAsOf) patch.sx_as_of = sxAsOf;
  await sb.from("production_sync_meta").upsert(patch);
}

async function replaceAll(table: string, brand: string, rows: any[], conflict?: string) {
  const { error: delErr } = await sb.from(table).delete().eq("brand", brand);
  if (delErr) throw delErr;
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const { error } = conflict ? await sb.from(table).upsert(part, { onConflict: conflict }) : await sb.from(table).insert(part);
    if (error) throw error;
  }
}

async function syncBrand(b: string) {
  const B = BRANDS[b];
  const tok = await B.tok();
  if (!tok) { await meta(b, null, "no-token", `${B.label}: no Shopify token stored`); return { ok: false, reason: "no token" }; }
  const acc = new Map<string, Acc>();
  const orderMap = new Map<string, any>();
  const get = (n: any): Acc | null => {
    const k = keyOf(n); if (!k) return null;
    let a = acc.get(k);
    if (!a) { a = { variant_id: k, sku: n.sku || "", product_id: n.product?.id || "", product_title: n.product?.title || "(deleted product)", variant_title: n.variant?.title || "", image_url: n.variant?.image?.url || n.product?.featuredImage?.url || "", pending: 0, sold7: 0 }; acc.set(k, a); }
    if (!a.sku && n.sku) a.sku = n.sku;
    if (!a.product_id && n.product?.id) a.product_id = n.product.id;
    if ((!a.product_title || a.product_title === "(deleted product)") && n.product?.title) a.product_title = n.product.title;
    if (!a.variant_title && n.variant?.title) a.variant_title = n.variant.title;
    if (!a.image_url) a.image_url = n.variant?.image?.url || n.product?.featuredImage?.url || "";
    return a;
  };
  const deadline = Date.now() + 110000;
  const codOpen = new Map<string, number>();
  const r1 = await pass(B.shop, tok, "(fulfillment_status:unfulfilled OR fulfillment_status:partial) AND -status:cancelled", deadline, (n, order) => {
    const u = n.unfulfilledQuantity || 0;
    if (u > 0) {
      const a = get(n); if (a) a.pending += u;
      let om = orderMap.get(order.name);
      if (!om) { om = { brand: b, source: "shopify", order_name: order.name, created_at: order.createdAt, units: 0, lines: [],
        pay: payLabel(order.displayFinancialStatus), cod_due: unfulfilledCod(order) || null,
        partial: order.displayFulfillmentStatus === "PARTIALLY_FULFILLED", pack_group: null, flag: order.closed ? "ARCHIVED ON SHOPIFY" : null }; orderMap.set(order.name, om); }
      om.lines.push({ title: n.product?.title || "", size: n.variant?.title || "", qty: u });
      om.units += u;
    }
  }, (order) => { const v = unfulfilledCod(order); if (v > 0) codOpen.set(order.name, v); });
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const r2 = await pass(B.shop, tok, `created_at:>='${since}'`, deadline, (n) => {
    const qv = n.quantity || 0;
    if (qv > 0) { const a = get(n); if (a) a.sold7 += qv; }
  });

  const shopRows = [...acc.values()].filter((a) => a.pending > 0 || a.sold7 > 0).map((a) => ({
    brand: b, source: "shopify", variant_id: a.variant_id, sku: a.sku || null, product_id: a.product_id || null,
    product_title: a.product_title, variant_title: a.variant_title, image_url: a.image_url || null,
    pending_qty: a.pending, sold_7d: a.sold7, stock_qty: 0, synced_at: nowIso(),
  }));
  const sx = B.sourcex ? await sourcexData() : { rows: [], orders: [], asOf: null };

  await replaceAll("production_requirements", b, [...shopRows, ...sx.rows]);
  await replaceAll("production_open_orders", b, [...orderMap.values(), ...sx.orders], "brand,source,order_name");
  await sb.rpc("refresh_production_rack_stock");           // net physical rack stock
  const { data: shipN } = await sb.rpc("compute_shippable", { p_brand: b });  // orders coverable now
  const cod = {
    ...((await computeCod(b)) || {}),
    unfulfilled_orders: codOpen.size,
    unfulfilled_value: Math.round([...codOpen.values()].reduce((t, v) => t + v, 0)),
  };
  const complete = r1.complete && r2.complete;
  await meta(b, orderMap.size + sx.orders.length, complete ? "ok" : "partial",
    `${shopRows.length} Shopify + ${sx.rows.length} SourceX SKUs`, cod, sx.asOf);
  return { ok: true, shopify_skus: shopRows.length, sourcex_skus: sx.rows.length, open_orders: orderMap.size + sx.orders.length, shippable: shipN ?? null, complete, cod };
}

async function isAdminJwt(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  try {
    const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await anon.auth.getUser();
    if (!user) return false;
    const { data: p } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    return p?.role === "admin";
  } catch { return false; }
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const b = (u.searchParams.get("brand") || "hashway").toLowerCase();
  const token = u.searchParams.get("token") || "";
  const conf = await cfg(["production_sync_token"]);
  let allowed = !!conf.production_sync_token && token === conf.production_sync_token;
  if (!allowed) allowed = await isAdminJwt(req);
  if (!allowed) return new Response("forbidden", { status: 403 });
  if (!BRANDS[b]) return new Response("unknown brand", { status: 400 });
  try {
    const res = await syncBrand(b);
    return new Response(JSON.stringify(res), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    await meta(b, null, "error", String((e as Error).message || e).slice(0, 300));
    return new Response(JSON.stringify({ ok: false, error: String((e as Error).message || e).slice(0, 300) }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
