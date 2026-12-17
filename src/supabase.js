import { createClient } from "@supabase/supabase-js";

// These values are PUBLIC by design. Row-Level Security on Supabase protects the data.
const SUPABASE_URL = "https://tacczufzvslzpkeyzuzq.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRhY2N6dWZ6dnNsenBrZXl6dXpxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2MTQ3OTAsImV4cCI6MjA5MjE5MDc5MH0.UkY5SYchBFFrkWJq6PXgcpmJjKtX2ZS826IBdVGgHwU";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

const TABLES = {
  workers: "workers",
  attendance: "attendance",
  attendanceLocations: "attendance_locations",
  production: "production",
  orders: "orders",
  dispatches: "dispatches",
  warehouse: "warehouse",
  expenses: "expenses",
  revenue: "revenue",
  founderDraws: "founder_draws",
  invoices: "invoices",
  bankTxns: "bank_transactions",
};

export async function fetchAll(key) {
  if (key === "settings") {
    const { data, error } = await supabase.from("settings").select("*").eq("id", 1).single();
    if (error && error.code !== "PGRST116") throw error;
    return data ? rowToSettings(data) : { warehouseLat: null, warehouseLng: null, warehouseLabel: "", geofenceRadius: 100, geofenceEnabled: false, founder1Name: "Founder 1", founder2Name: "Founder 2", founder1Share: 50, founder2Share: 50 };
  }
  const table = TABLES[key];
  if (!table) throw new Error(`Unknown table: ${key}`);
  const { data, error } = await supabase.from(table).select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(rowToApp(key));
}

export async function insertRow(key, row) {
  if (key === "settings") {
    const payload = settingsToRow(row);
    const { data, error } = await supabase.from("settings").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", 1).select().single();
    if (error) throw error;
    return rowToSettings(data);
  }
  const table = TABLES[key];
  if (!table) throw new Error(`Unknown table: ${key}`);
  const payload = appToRow(key, row);
  const { data, error } = await supabase.from(table).insert(payload).select().single();
  if (error) throw error;
  return rowToApp(key)(data);
}

export async function updateRow(key, id, patch) {
  const table = TABLES[key];
  if (!table) throw new Error(`Unknown table: ${key}`);
  const payload = appToRow(key, patch, true);
  const { data, error } = await supabase.from(table).update(payload).eq("id", id).select().single();
  if (error) throw error;
  return rowToApp(key)(data);
}

export async function deleteRow(key, id) {
  const table = TABLES[key];
  if (!table) throw new Error(`Unknown table: ${key}`);
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) throw error;
}

export function subscribe(key, callback) {
  if (key === "settings") return null;
  // App keys map through TABLES; callers may also pass a literal table name
  // (e.g. "shopify_orders", "client_products", "label_batches").
  const table = TABLES[key] || key;
  if (!table) return null;
  // Unique channel name per subscriber — supabase-js refuses to add another
  // listener to a channel that's already been subscribe()'d, so multiple
  // components watching the same table need their own channels.
  const tag = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const channel = supabase
    .channel(`rt:${table}:${tag}`)
    .on("postgres_changes", { event: "*", schema: "public", table }, () => callback())
    .subscribe();
  return () => supabase.removeChannel(channel);
}

function rowToApp(key) {
  return (row) => {
    if (!row) return row;
    if (key === "workers") return { id: row.id, name: row.name, role: row.role, monthlySalary: Number(row.monthly_salary) || 0, wageType: row.wage_type || "monthly", dayRate: row.day_rate != null ? Number(row.day_rate) : null, active: row.active, joinedOn: row.joined_on || null };
    if (key === "attendance") return { id: row.id, workerId: row.worker_id, date: row.date, punchIn: row.punch_in?.slice(0,5) || null, punchOut: row.punch_out?.slice(0,5) || null, inLoc: row.in_loc, outLoc: row.out_loc, status: row.status || null, note: row.note || null };
    if (key === "attendanceLocations") return { id: row.id, label: row.label || "", lat: Number(row.lat), lng: Number(row.lng), radius: Number(row.radius) || 100, active: row.active !== false };
    if (key === "production") return { id: row.id, date: row.date, product: row.product, client: row.client, sizes: row.sizes || {}, total: row.total, workerId: row.worker_id };
    if (key === "dispatches") return { id: row.id, date: row.date, time: row.time?.slice(0,5) || null, orderId: row.order_id, product: row.product, sizes: row.sizes || {}, total: row.total, warehouse: row.warehouse, workerId: row.worker_id, note: row.note };
    if (key === "orders") return { id: row.id, client: row.client, date: row.date, title: row.title || "", items: row.items || [], status: row.status, isPod: !!row.is_pod, dtfExportedAt: row.dtf_exported_at || null, dtfExportedBy: row.dtf_exported_by || null, sentToCc: !!row.sent_to_cc_at, sentToCcAt: row.sent_to_cc_at || null, dispatchedFromBadli: !!row.dispatched_from_badli_at, dispatchedFromBadliAt: row.dispatched_from_badli_at || null };
    if (key === "warehouse") return { id: row.id, client: row.client, product: row.product, sizes: row.sizes || {}, kind: row.kind || "apparel" };
    if (key === "expenses") return { id: row.id, date: row.date, category: row.category, label: row.label, amount: Number(row.amount) || 0, note: row.note };
    if (key === "revenue") return { id: row.id, date: row.date, client: row.client, label: row.label, amount: Number(row.amount) || 0, note: row.note };
    if (key === "founderDraws") return { id: row.id, founderKey: row.founder_key, date: row.date, amount: Number(row.amount) || 0, note: row.note };
    if (key === "invoices") return { id: row.id, invoiceNumber: row.invoice_number || "", issueDate: row.issue_date, dueDate: row.due_date || null, client: row.client, label: row.label || "", subtotal: Number(row.subtotal) || 0, tax: Number(row.tax) || 0, total: Number(row.total) || 0, paid: Number(row.paid) || 0, note: row.note, meta: row.meta || {} };
    if (key === "bankTxns") return { id: row.id, date: row.date, direction: row.direction, amount: Number(row.amount) || 0, category: row.category || "", label: row.label || "", note: row.note || "", sourceRef: row.source_ref || null };
    return row;
  };
}

function appToRow(key, row, isPatch = false) {
  if (key === "workers") return compact({ id: row.id, name: row.name, role: row.role, monthly_salary: row.monthlySalary, wage_type: row.wageType, day_rate: row.dayRate, active: row.active, joined_on: row.joinedOn }, isPatch);
  if (key === "attendance") return compact({ id: row.id, worker_id: row.workerId, date: row.date, punch_in: row.punchIn, punch_out: row.punchOut, in_loc: row.inLoc, out_loc: row.outLoc, status: row.status, note: row.note }, isPatch);
  if (key === "attendanceLocations") return compact({ id: row.id, label: row.label, lat: row.lat, lng: row.lng, radius: row.radius, active: row.active }, isPatch);
  if (key === "production") return compact({ id: row.id, date: row.date, product: row.product, client: row.client, sizes: row.sizes, total: row.total, worker_id: row.workerId }, isPatch);
  if (key === "dispatches") return compact({ id: row.id, date: row.date, time: row.time, order_id: row.orderId, product: row.product, sizes: row.sizes, total: row.total, warehouse: row.warehouse, worker_id: row.workerId, note: row.note }, isPatch);
  if (key === "orders") {
    const base = { id: row.id, client: row.client, date: row.date, items: row.items, status: row.status };
    if (row.title) base.title = row.title;
    if (row.dtfExportedAt !== undefined) base.dtf_exported_at = row.dtfExportedAt;
    if (row.dtfExportedBy !== undefined) base.dtf_exported_by = row.dtfExportedBy;
    if (row.isPod !== undefined) base.is_pod = row.isPod;
    if (row.sentToCc !== undefined) base.sent_to_cc_at = row.sentToCc ? new Date().toISOString() : null;
    if (row.dispatchedFromBadli !== undefined) base.dispatched_from_badli_at = row.dispatchedFromBadli ? new Date().toISOString() : null;
    return compact(base, isPatch);
  }
  if (key === "warehouse") return compact({ id: row.id, client: row.client, product: row.product, sizes: row.sizes, kind: row.kind }, isPatch);
  if (key === "expenses") return compact({ id: row.id, date: row.date, category: row.category, label: row.label, amount: row.amount, note: row.note }, isPatch);
  if (key === "revenue") return compact({ id: row.id, date: row.date, client: row.client, label: row.label, amount: row.amount, note: row.note }, isPatch);
  if (key === "founderDraws") return compact({ id: row.id, founder_key: row.founderKey, date: row.date, amount: row.amount, note: row.note }, isPatch);
  if (key === "invoices") return compact({ id: row.id, invoice_number: row.invoiceNumber, issue_date: row.issueDate, due_date: row.dueDate, client: row.client, label: row.label, subtotal: row.subtotal, tax: row.tax, total: row.total, paid: row.paid, note: row.note, meta: row.meta }, isPatch);
  if (key === "bankTxns") return compact({ id: row.id, date: row.date, direction: row.direction, amount: row.amount, category: row.category, label: row.label, note: row.note, source_ref: row.sourceRef }, isPatch);
  return row;
}

function compact(obj, isPatch) {
  if (!isPatch) return obj;
  const r = {};
  for (const k in obj) if (obj[k] !== undefined) r[k] = obj[k];
  return r;
}

function rowToSettings(row) {
  return {
    warehouseLat: row.warehouse_lat != null ? Number(row.warehouse_lat) : null,
    warehouseLng: row.warehouse_lng != null ? Number(row.warehouse_lng) : null,
    warehouseLabel: row.warehouse_label || "",
    geofenceRadius: row.geofence_radius || 100,
    geofenceEnabled: !!row.geofence_enabled,
    founder1Name: row.founder1_name || "Founder 1",
    founder2Name: row.founder2_name || "Founder 2",
    founder1Share: row.founder1_share != null ? Number(row.founder1_share) : 50,
    founder2Share: row.founder2_share != null ? Number(row.founder2_share) : 50,
    yesBankLabel: row.yes_bank_label || "Yes Bank",
    yesBankOpeningBalance: row.yes_bank_opening_balance != null ? Number(row.yes_bank_opening_balance) : 0,
    yesBankOpeningDate: row.yes_bank_opening_date || "",
  };
}

function settingsToRow(s) {
  const r = {
    warehouse_lat: s.warehouseLat,
    warehouse_lng: s.warehouseLng,
    warehouse_label: s.warehouseLabel,
    geofence_radius: s.geofenceRadius,
    geofence_enabled: s.geofenceEnabled,
    founder1_name: s.founder1Name,
    founder2_name: s.founder2Name,
    founder1_share: s.founder1Share,
    founder2_share: s.founder2Share,
  };
  // Only emit Yes Bank fields if the caller provided them; lets the app keep
  // saving founder/warehouse settings before the bank columns migration runs.
  if (s.yesBankLabel !== undefined)          r.yes_bank_label = s.yesBankLabel;
  if (s.yesBankOpeningBalance !== undefined) r.yes_bank_opening_balance = s.yesBankOpeningBalance;
  if (s.yesBankOpeningDate !== undefined)    r.yes_bank_opening_date = s.yesBankOpeningDate;
  return r;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  // Notify admins when a worker logs in (fire-and-forget — never block login).
  (async () => {
    try {
      const prof = await getProfile(data.user.id);
      if (prof?.role === "worker") {
        await logNotification("worker_login", `${prof.name || email} logged in`, null, { role: "worker" });
      }
    } catch {}
  })();
  return data;
}

export async function signOut() {
  // Log the logout while we're still authenticated (the RPC needs a session).
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const prof = await getProfile(user.id).catch(() => null);
      if (prof?.role === "worker") {
        await logNotification("worker_logout", `${prof.name || user.email} logged out`, null, { role: "worker" });
      }
    }
  } catch {}
  await supabase.auth.signOut();
}

// Record an activity event for the admin notifications feed. Actor identity
// is derived server-side from the caller's profile. Best-effort: failures are
// swallowed so they never break the action that triggered them.
export async function logNotification(type, title, body = null, meta = {}) {
  try {
    await supabase.rpc("log_notification", { p_type: type, p_title: title, p_body: body, p_meta: meta });
  } catch (e) {
    console.error("logNotification", e);
  }
}

// Admin-only feed (RLS restricts SELECT to admins).
export async function listNotifications(limit = 50) {
  const { data, error } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return data || [];
}

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms — check your connection`)), ms)),
  ]);
}

export async function getProfile(userId) {
  const query = supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
  const { data, error } = await withTimeout(query, 12000, "Profile fetch");
  if (error) throw error;
  if (!data) throw new Error(`No profile found for user ${userId}. Ask admin to add a row in the profiles table.`);
  return data;
}

// ─── Tenant + Shopify orders ──────────────────────────────────────────
export async function fetchTenant(tenantId) {
  const { data, error } = await supabase.from("tenants").select("*").eq("id", tenantId).maybeSingle();
  if (error) throw error;
  return data;
}

// Client-side billing-details editor. Calls a SECURITY DEFINER RPC so
// the client can write ONLY to bill_to_* on their own tenant — not
// velocity_*, shopify_*, name, slug, etc. The RPC resolves tenant_id
// from auth.uid(), so we don't accept (and the client can't spoof) a
// tenant_id argument.
export async function updateTenantBilling({ legalName, gstin, address, stateCode, stateName, pan } = {}) {
  const { data, error } = await supabase.rpc("update_tenant_billing", {
    p_legal_name: legalName ?? null,
    p_gstin:      gstin     ?? null,
    p_address:    address   ?? null,
    p_state_code: stateCode ?? null,
    p_state_name: stateName ?? null,
    p_pan:        pan       ?? null,
  });
  if (error) throw error;
  return data;
}

// Client-side bank-details editor for COD remittance. Like update_tenant_billing,
// this is a SECURITY DEFINER RPC that resolves the tenant from auth.uid() and
// writes ONLY bank_* columns — the client can't touch anything else or spoof a
// tenant_id.
export async function updateTenantBank({ accountName, accountNumber, ifsc, bankName, upi } = {}) {
  const { data, error } = await supabase.rpc("update_tenant_bank", {
    p_account_name:   accountName   ?? null,
    p_account_number: accountNumber ?? null,
    p_ifsc:           ifsc          ?? null,
    p_bank_name:      bankName      ?? null,
    p_upi:            upi           ?? null,
  });
  if (error) throw error;
  return data;
}

export async function fetchShopifyOrders(tenantId) {
  let q = supabase.from("shopify_orders").select("*").order("shopify_created_at", { ascending: false });
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// Reads the cached Shopify product catalog for one tenant. RLS scopes
// the rows to the caller's own tenant — admins/founders see any tenant
// when they pass an explicit tenantId. New rows arrive via
// /api/shopify?action=sync and /api/shopify?action=oauth-callback (the
// post-install backfill).
export async function listShopifyProducts(tenantId) {
  let q = supabase.from("shopify_products")
    .select("id, title, handle, image_url, status, vendor, product_type, total_inventory, variants, shopify_created_at, shopify_updated_at, synced_at")
    .order("shopify_updated_at", { ascending: false, nullsFirst: false });
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function shopifyProductsCount(tenantId) {
  let q = supabase.from("shopify_products").select("id", { count: "exact", head: true });
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { count, error } = await q;
  if (error) throw error;
  return count || 0;
}

// Calls the Vercel serverless /api/shopify-sync — returns { fetched, inserted, updated }
export async function syncShopifyOrders(tenantId) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");
  const res = await fetch("/api/shopify-sync", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(tenantId ? { tenantId } : {}),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `sync failed (${res.status})`);
  return body;
}

// Returns { connected, shop?, tenant? } for the caller's tenant
export async function getShopifyStatus() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");
  const res = await fetch("/api/shopify-status", {
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `status check failed (${res.status})`);
  return body;
}

// Legacy paste-an-shpat-token connect flow. Kept for clients (e.g.
// hashway) who set up before Shopify deprecated custom-app self-creation
// on 2026-01-01. The Portal UI no longer surfaces this; reach it via the
// console if needed for support.
export async function connectShopify({ domain, accessToken }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");
  const res = await fetch("/api/shopify-connect", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ domain, accessToken }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `connect failed (${res.status})`);
  return body;
}

// Modern flow: ask our server to mint a Shopify OAuth authorize URL for
// the given .myshopify.com domain. The caller redirects the browser to
// the returned URL; Shopify bounces back to /api/shopify-oauth-callback
// once the merchant approves. Returns { url, tenant_id, shop }.
export async function startShopifyOAuth({ shop }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");
  const res = await fetch("/api/shopify-oauth-install", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ shop }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `couldn't start install (${res.status})`);
  if (!body.url) throw new Error("Server didn't return an install URL");
  return body;
}

// ═══════════════════════════════════════════════════════════════════
// CLIENT PRODUCTS  ·  designs go to Supabase Storage, metadata to DB
// ═══════════════════════════════════════════════════════════════════

// Upload one design file (PNG / JPEG) to the client-designs bucket.
// Returns { url, path, name, contentType, sizeBytes } — caller stores
// this on the client_products.designs JSONB column.
export async function uploadDesignFile(file) {
  if (!file) throw new Error("No file provided");
  if (!/^image\/(png|jpe?g)$/.test(file.type)) {
    throw new Error("Only PNG or JPEG files are allowed");
  }
  if (file.size > 40 * 1024 * 1024) {
    throw new Error("Design file too large (max 40 MB)");
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const ext = file.name.match(/\.(png|jpe?g)$/i)?.[1] || (file.type === "image/png" ? "png" : "jpg");
  const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const cleanName = file.name.replace(/[^\w.\-]+/g, "_").slice(-60);
  // First folder = auth.uid() so the DELETE storage policy can scope
  // ownership cleanly.
  const path = `${user.id}/${rand}-${cleanName}`;

  const { error } = await supabase.storage.from("client-designs").upload(path, file, {
    cacheControl: "31536000",
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;

  const { data: pub } = supabase.storage.from("client-designs").getPublicUrl(path);
  return {
    url: pub.publicUrl,
    path,
    name: file.name,
    contentType: file.type,
    sizeBytes: file.size,
  };
}

// Insert one or more client_products rows. Each product carries an
// already-uploaded `designs` array — call uploadDesignFile() for each
// file first, then assemble the rows here.
export async function saveClientProducts(products) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  // Resolve tenant_id from the profile so admin views can group nicely.
  const { data: profile } = await supabase
    .from("profiles")
    .select("tenant_id")
    .eq("id", user.id)
    .maybeSingle();

  const rows = products.map(p => ({
    id: p.id || `cp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    tenant_id: profile?.tenant_id || null,
    user_id: user.id,
    blank_id: p.blankId || null,
    name: p.name,
    selling_price: p.sellingPrice ? Number(p.sellingPrice) : null,
    sizes: p.sizes || [],
    shopify_link: p.shopifyLink || null,
    designs: p.designs || [],
    status: p.shopifyLink ? "live" : "draft",
    notes: p.notes || null,
  }));

  const { data, error } = await supabase
    .from("client_products")
    .insert(rows)
    .select();
  if (error) throw error;
  return data;
}

// List products visible to the current user (own rows + tenant rows + all rows if admin).
export async function listMyClientProducts() {
  const { data, error } = await supabase
    .from("client_products")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function deleteClientProduct(id) {
  const { error } = await supabase.from("client_products").delete().eq("id", id);
  if (error) throw error;
}

// Patch a saved client product (e.g. edit its selling_price). RLS scopes the
// update to the owner's own rows.
export async function updateClientProduct(id, patch) {
  const { data, error } = await supabase.from("client_products").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

// Clears the connection — keeps historical orders.
export async function disconnectShopify() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");
  const res = await fetch("/api/shopify-disconnect", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `disconnect failed (${res.status})`);
  return body;
}

export async function updatePodStatus(orderId, podStatus) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");
  const res = await fetch("/api/shopify-status", {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ orderId, podStatus }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `status update failed (${res.status})`);
  return body;
}

// ═══════════════════════════════════════════════════════════════════
// SHIPPING-LABEL PRINT JOBS
// Clients upload courier shipping labels (PDF). We text-extract each
// label, read off product / size / qty, roll up into a production
// summary, store the raw PDFs, and the DTG vendor prints + dispatches.
// Replaces the Shopify-sync order path for Aviva clients.
// ═══════════════════════════════════════════════════════════════════

export const LABEL_STATUS = {
  uploaded:          "UPLOADED",
  in_production:     "UNDER PRODUCTION",
  // "ready_to_dispatch" stays as the enum value (no migration needed),
  // but the display label is now "COMPLETED BY AVIVA" — clearer to
  // clients that production is done from our side, awaiting courier.
  ready_to_dispatch: "COMPLETED BY AVIVA",
  dispatched:        "DISPATCHED",
  delivered:         "DELIVERED",
  // Return to Origin states — both land under the RTO Inventory tab.
  //   rto_in_transit → courier flagged it returning, parcel not back yet
  //   rto            → physically received back at our floor
  rto_in_transit:    "RTO IN TRANSIT",
  rto:               "RTO",
  cancelled:         "CANCELLED",
};
// Forward flow only — rto is a side-branch off `dispatched` (or rarely
// `delivered` for damaged-on-delivery returns) and gets its own
// dedicated tab, not a step in the linear progression.
export const LABEL_STATUS_FLOW = ["uploaded", "in_production", "ready_to_dispatch", "dispatched", "delivered"];

// Map an (AWB, courier) to the courier's own tracking page. Falls back to
// a Google search for unknown couriers or when no courier was detected on
// the label (e.g. a Velocity-internal AWB like "VELC..."). Note: some
// couriers (Delhivery in particular) now gate consumer tracking behind an
// OTP — the link still lands on the correct page with the AWB pre-filled.
export function trackingUrl(courier, awb) {
  if (!awb) return null;
  const c = (courier || "").toLowerCase();
  const a = encodeURIComponent(awb);
  if (c.includes("delhivery"))                       return `https://www.delhivery.com/track-v2/package/${a}`;
  if (c.includes("blue dart") || c.includes("bluedart")) return `https://www.bluedart.com/tracking?trackFor=0&trackNo=${a}`;
  if (c.includes("dtdc"))                            return `https://www.dtdc.com/tracking?strCnno=${a}`;
  if (c.includes("xpressbees"))                      return `https://www.xpressbees.com/shipment/tracking?awbNo=${a}`;
  if (c.includes("ekart"))                           return `https://ekartlogistics.com/shipmenttrack/${a}`;
  if (c.includes("shadowfax"))                       return `https://tracker.shadowfax.in/#/tracking/${a}`;
  if (c.includes("ecom"))                            return `https://ecomexpress.in/tracking/?awb_field=${a}`;
  if (c.includes("india post"))                      return `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?id=${a}`;
  if (c.includes("amazon"))                          return `https://track.amazon.in/tracking/${a}`;
  if (c.includes("shiprocket"))                      return `https://shiprocket.co/tracking/${a}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`${courier || "courier"} tracking ${awb}`)}`;
}

const COURIERS = [
  ["delhivery", "Delhivery"], ["blue dart", "Blue Dart"], ["bluedart", "Blue Dart"],
  ["xpressbees", "Xpressbees"], ["ekart", "Ekart"], ["dtdc", "DTDC"],
  ["shadowfax", "Shadowfax"], ["ecom express", "Ecom Express"], ["ecomexpress", "Ecom Express"],
  ["india post", "India Post"], ["amazon", "Amazon Shipping"], ["shiprocket", "Shiprocket"],
  ["velocity", "Velocity"],
];
function detectCourier(text) {
  const t = (text || "").toLowerCase();
  for (const [kw, name] of COURIERS) if (t.includes(kw)) return name;
  return null;
}

function normProductKey(name) {
  return (name || "").toLowerCase().replace(/\s+/g, " ").trim();
}
// Canonicalise sizes to the set the rest of the app uses.
function normSize(sz) {
  const s = (sz || "").toUpperCase().replace(/\s+/g, " ").trim();
  if (s === "2XL") return "XXL";
  if (s === "3XL") return "XXXL";
  if (s === "FREE SIZE" || s === "ONE SIZE" || s === "FS") return "FREE";
  return s;
}
// Pull a trailing size token (and any "(variant)" suffix) off a product
// name. Returns { base, size }. Longest size tokens are matched first so
// "XXL" wins over "XL"/"L". On a Velocity/Delhivery label the product
// reads e.g. "CR7 Acid Wash Oversized Tee - S ()".
const SIZE_RE = /[\s\-–—]+(XXXL|XXL|3XL|2XL|XS|XL|FREE\s?SIZE|ONE\s?SIZE|FS|S|M|L)\s*$/i;
function splitNameAndSize(rawName) {
  let name = (rawName || "").replace(/\s+/g, " ").trim();
  // Drop a trailing "(...)" variant blob (often empty: "()").
  name = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const m = name.match(SIZE_RE);
  if (m) {
    return { base: name.slice(0, m.index).trim(), size: normSize(m[1]) };
  }
  return { base: name, size: "" };
}

// Money cell on a label: ₹, "INR 1299.00", "Rs. 1299", or any number
// with two decimal places. Kept strict so it doesn't trip on the "rs" in
// words like "Ove[rs]ized".
const MONEY_RE = /(₹|\bINR\b|\bRs\.?\s*\d|\d+[.,]\d{2})/i;

// Read a single label PDF into an array of pages; each page is an array
// of lines (top→bottom), each line an array of {x,str} cells (left→right).
async function labelPdfToPages(file) {
  const pdfjs = await import("pdfjs-dist");
  const workerUrlMod = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf, isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const linesByY = new Map();
    for (const it of content.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      if (!linesByY.has(y)) linesByY.set(y, []);
      linesByY.get(y).push({ x: it.transform[4], str: it.str.trim() });
    }
    const lines = [...linesByY.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([, cells]) => cells.sort((a, b) => a.x - b.x));
    pages.push(lines);
  }
  return pages;
}

// Parse one product row's cells → { name, qty } or null.
// Strategy: strip the money cells (price + total), then the last bare
// integer is the qty and everything before it is the product name.
function parseProductRow(cells) {
  const texts = cells.map(c => c.str).filter(Boolean);
  if (!texts.length) return null;
  const nonMoney = texts.filter(t => !MONEY_RE.test(t));
  // Find the last pure-integer cell → quantity.
  let qtyIdx = -1;
  for (let i = nonMoney.length - 1; i >= 0; i--) {
    if (/^\d{1,4}$/.test(nonMoney[i])) { qtyIdx = i; break; }
  }
  if (qtyIdx < 0) return null;
  const qty = parseInt(nonMoney[qtyIdx], 10);
  const name = nonMoney.slice(0, qtyIdx).join(" ").replace(/\s+/g, " ").trim();
  if (!name) return null;
  return { name, qty: qty > 0 ? qty : 1 };
}

// Amazon Shipping labels embed the qty inside the item description string
// instead of giving it its own column:
//   "1  CR7 Acid Wash Oversized Tee — XL Qty — 1"
//   "2  Hamilton Apex Acidwash Oversized Tee — XL Qty — 1"
// "Qty" is the anchor; what's before it is "<name> — <size>", what's after
// is the count. The leading row-number ("1", "2") is optional. Made the
// dash class generous (-, –, —, :) and the spacing forgiving.
const AMAZON_ROW_RE = /^(?:\d+\s+)?(.+?)\s*Qty\s*[-–—:]?\s*(\d+)\s*$/i;

// Parse a single page of a label into one shipment.
function parseLabelPage(lines) {
  const flat = lines.map(cells => cells.map(c => c.str).join(" "));
  // AWB + order ref + courier
  let awb = null, orderRef = null;
  for (const t of flat) {
    if (!awb) { const m = t.match(/\bAWB\b\s*[#:\-]?\s*([A-Za-z0-9]{8,})/i); if (m) awb = m[1]; }
    if (!orderRef) {
      // Velocity/Delhivery: standalone "#ABC-123" line
      let m = t.match(/^#\s*([A-Za-z0-9][A-Za-z0-9_\-\/]*)$/);
      if (m) { orderRef = "#" + m[1]; continue; }
      // Amazon Shipping: "Order ID: SHI9UCMHGKLHS" — letter+digit blobs of
      // 6+ chars. Prefer this over Amazon's "Invoice ID" since Order ID is
      // the customer-facing reference on track.amazon.in.
      m = t.match(/order\s*id\s*[:\-]?\s*#?([A-Za-z0-9][A-Za-z0-9_\-\/]{5,})/i);
      if (m) { orderRef = "#" + m[1]; continue; }
      // Amazon's invoice id is usually "INVOICE ID: #1697" — only used if
      // no order id was found.
      m = t.match(/invoice\s*id\s*[:\-]?\s*#?([A-Za-z0-9][A-Za-z0-9_\-\/]{2,})/i);
      if (m) orderRef = "#" + m[1];
    }
  }
  const courier = detectCourier(flat.join(" "));
  // Product table: rows after the "Product Name … Qty" header, until the
  // "Return Address" / page footer.
  const headerIdx = lines.findIndex(cells => {
    const t = cells.map(c => c.str).join(" ").toLowerCase();
    return t.includes("product name") && /qty/.test(t);
  });
  const items = [];
  if (headerIdx >= 0) {
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const joined = lines[i].map(c => c.str).join(" ");
      if (/return address|^\s*-\s*\d{5,6}\s*$/i.test(joined)) break;
      const row = parseProductRow(lines[i]);
      if (row) {
        const { base, size } = splitNameAndSize(row.name);
        items.push({ productName: base, size, qty: row.qty });
      } else if (items.length && joined.trim() && !MONEY_RE.test(joined)) {
        // Wrapped product name — append to the previous item's base name.
        const prev = items[items.length - 1];
        const merged = splitNameAndSize(`${prev.productName} ${joined.trim()}`);
        prev.productName = merged.base;
        if (!prev.size && merged.size) prev.size = merged.size;
      }
    }
  }

  // ── Amazon Shipping fallback ───────────────────────────────────────
  // No Velocity/Delhivery-shaped table found, but maybe an "Item description"
  // header. Accumulate continuation lines into a buffer and match the
  // "<name> — <size> Qty — <n>" pattern; that way labels where the qty
  // wraps onto the next visual line still parse.
  if (!items.length) {
    const amHeaderIdx = lines.findIndex(cells => {
      const t = cells.map(c => c.str).join(" ").toLowerCase();
      return t.includes("item description");
    });
    if (amHeaderIdx >= 0) {
      let buffer = "";
      for (let i = amHeaderIdx + 1; i < lines.length; i++) {
        const joined = lines[i].map(c => c.str).join(" ").trim();
        if (!joined) continue;
        // Stop at the Amazon sort barcode block / footer. Those lines are
        // 4-letter all-caps codes (NZMO MDEA SBCZ COKE TRVL) followed by
        // short alphanumerics, and finally "amazon shipping".
        if (/^(amazon\s*shipping)\b/i.test(joined)) break;
        if (/^(?:[A-Z]{3,5}\s+){2,}[A-Z]{3,5}$/.test(joined)) break;     // "NZMO MDEA SBCZ COKE TRVL"
        if (/^(?:\d+\s+[A-Z0-9]+\s+){2,}/.test(joined)) break;            // "1 0AX 3 K23 1 C44 A 528"

        buffer = (buffer ? buffer + " " : "") + joined;
        const m = buffer.match(AMAZON_ROW_RE);
        if (m) {
          const desc = m[1].trim();
          const qty = parseInt(m[2], 10) || 1;
          const { base, size } = splitNameAndSize(desc);
          if (base) items.push({ productName: base, size, qty });
          buffer = "";
        }
      }
    }
  }
  // ── "Item Description | Qty | Amount" tabular labels ────────────────
  // Aggregator/Shopify labels (e.g. BlueDart routed through Balleti) lay
  // the table out as Item Description | Qty | Amount, and the amount is
  // often a bare integer ("1299", no decimals) — so parseProductRow's
  // "last integer = qty" heuristic would misread the amount as the qty.
  // Use the header cells' x-positions as column anchors instead: the qty
  // is the integer cell nearest the "Qty" column and the description is
  // everything to its left.
  if (!items.length) {
    const hdrIdx = lines.findIndex(cells => {
      const t = cells.map(c => c.str).join(" ").toLowerCase();
      return t.includes("item description") && /\bqty\b/.test(t);
    });
    if (hdrIdx >= 0) {
      const hdr = lines[hdrIdx];
      const qtyHdr = hdr.find(c => /^qty\b/i.test(c.str));
      const qtyX = qtyHdr ? qtyHdr.x : null;
      for (let i = hdrIdx + 1; i < lines.length; i++) {
        const cells = lines[i];
        const joined = cells.map(c => c.str).join(" ").trim();
        if (!joined) continue;
        // Table ends at the totals / shipping-charges block.
        if (/^(shipping charges|sub\s*total|grand\s*total|total)\b/i.test(joined)) break;
        // Quantity = integer cell nearest the Qty column header (or the
        // first bare integer if we couldn't anchor the column).
        let qtyCell = null;
        for (const c of cells) {
          if (!/^\d{1,4}$/.test(c.str)) continue;
          if (qtyX == null) { qtyCell = c; break; }
          if (!qtyCell || Math.abs(c.x - qtyX) < Math.abs(qtyCell.x - qtyX)) qtyCell = c;
        }
        // Description = every cell to the left of the quantity cell.
        const cut = qtyCell ? qtyCell.x : Infinity;
        const rawName = cells.filter(c => c.x < cut).map(c => c.str)
          .join(" ").replace(/\s+/g, " ").trim();
        if (rawName && qtyCell) {
          const qty = parseInt(qtyCell.str, 10);
          const { base, size } = splitNameAndSize(rawName);
          items.push({ productName: base, size, qty: qty > 0 ? qty : 1 });
        } else if (items.length && rawName && !MONEY_RE.test(rawName)) {
          // Wrapped description line — append to the previous item.
          const prev = items[items.length - 1];
          const merged = splitNameAndSize(`${prev.productName} ${rawName}`);
          prev.productName = merged.base;
          if (!prev.size && merged.size) prev.size = merged.size;
        }
      }
    }
  }

  return { awb, orderRef, courier, items };
}

// Parse one or more label PDFs → flat list of shipments.
// Returns { shipments, pageCount, fileErrors }.
export async function parseLabelFiles(files) {
  const shipments = [];
  const fileErrors = [];
  let pageCount = 0;
  for (const file of files) {
    try {
      const pages = await labelPdfToPages(file);
      for (const lines of pages) {
        pageCount++;
        const s = parseLabelPage(lines);
        s.file = file.name;
        if (s.items.length) shipments.push(s);
        else fileErrors.push(`${file.name}: a label page had no readable product line`);
      }
    } catch (e) {
      fileErrors.push(`${file.name}: ${e.message || e}`);
    }
  }
  return { shipments, pageCount, fileErrors };
}

// ════════════════════════════════════════════════════════════════════
// PACKING SLIPS (Shopify "Print order > Packing slip" PDFs)
// ════════════════════════════════════════════════════════════════════
// A different document from the courier label: it carries the order
// number, the SHIP TO customer block, and an ITEMS / QUANTITY table with
// each product's variant (size) on its own line. No AWB, no courier.
//
// Layout per page (one order):
//   "<STORE>  Order #4147"          ← header, order ref
//   "<date>"
//   "SHIP TO        BILL TO"        ← two columns; we read SHIP TO (left)
//   "<name>         <name>"
//   "<addr line>    <addr line>"
//   ...
//   "<phone>"
//   "ITEMS                QUANTITY" ← table header
//   "<product name…>          1 of 1"
//   "<size>"
//   "<product name…>          1 of 1"
//   "<size>"
//   "Thank you for shopping…"       ← footer (table ends here)
//
// The QUANTITY cell sits in the right column (x≳450) roughly aligned to
// the LAST line of a (possibly wrapped) product name. The size is the
// next left-column line below it. We reuse labelPdfToPages() so the
// y-grouping / left→right cell ordering is identical to the label path.

const SHIP_COL_MAX_X = 295;   // SHIP TO is the left column; BILL TO ≥ ~301
const QTY_COL_MIN_X  = 450;   // QUANTITY column on the packing slip

// A size/variant line is short; a product name (or the free-gift line) is
// long. Used to avoid swallowing the next product's name as a size when a
// line item has no variant.
function looksLikeSize(s) {
  const t = (s || "").trim();
  return !!t && t.length <= 24 && !/free|gift|on the house/i.test(t);
}

// Parse one packing-slip page → one order:
//   { orderRef, items:[{productName,size,qty}], customer:{name,address,phone} }
function parsePackingSlipPage(lines) {
  const flat = lines.map(cells => cells.map(c => c.str).join(" "));

  // ── Order reference ──────────────────────────────────────────────
  let orderRef = null;
  for (const t of flat) {
    const m = t.match(/order\s*#\s*([A-Za-z0-9][A-Za-z0-9_\-\/]*)/i);
    if (m) { orderRef = "#" + m[1]; break; }
  }

  // ── Section boundaries ───────────────────────────────────────────
  const shipIdx   = lines.findIndex(c => /\bship\s*to\b/i.test(c.map(x => x.str).join(" ")));
  const itemsIdx  = lines.findIndex(c => {
    const t = c.map(x => x.str).join(" ").toLowerCase();
    return t.includes("items") && t.includes("quantity");
  });
  let footerIdx = lines.findIndex((c, i) =>
    i > itemsIdx && /thank you for shopping/i.test(c.map(x => x.str).join(" ")));
  if (footerIdx < 0) footerIdx = lines.length;

  // ── SHIP TO customer (left column only) ──────────────────────────
  // The SHIP TO / BILL TO column split isn't at a fixed x — Shopify
  // shifts the BILL TO column based on content (seen as 301 on one page,
  // 267 on another). Derive the divider from the "BILL" header cell so we
  // never bleed the BILL TO column into the customer we read.
  // Structured so it's shippable: Delhivery needs pin/city/state split out.
  // The slip prints the locality line as "<pin> <city> <STATE>" (e.g.
  // "175125 Mandi HP"), and "India" as the trailing country line.
  const customer = { name: "", address: "", city: "", state: "", pin: "", phone: "", country: "India" };
  if (shipIdx >= 0) {
    const billCell = lines[shipIdx].find(c => /^bill$/i.test(c.str));
    const divX = billCell ? billCell.x - 6 : SHIP_COL_MAX_X;
    const end = itemsIdx >= 0 ? itemsIdx : lines.length;
    const addr = [];
    for (let i = shipIdx + 1; i < end; i++) {
      const left = lines[i].filter(c => c.x < divX).map(c => c.str).join(" ")
        .replace(/\s+/g, " ").replace(/\s+\.$/, "").trim();
      if (!left) continue;
      // A standalone phone number (10+ digits, only digits/space/+/-).
      if (/^\+?[\d][\d\s\-]{8,}$/.test(left) && (left.replace(/\D/g, "").length >= 8)) {
        customer.phone = left.replace(/\s+/g, "");
        continue;
      }
      // Locality line: "<6-digit pin> <city…> <2-letter state>".
      let m = left.match(/^(\d{6})\s+(.+?)\s+([A-Za-z]{2})$/);
      if (!m) m = left.match(/^(\d{6})\b\s*(.*)$/); // pin + remainder (no clean 2-letter state)
      if (m && !customer.pin) {
        customer.pin = m[1];
        customer.city = (m[2] || "").trim();
        customer.state = (m[3] || "").trim();
        continue;
      }
      // Trailing country line — implicit, don't fold into the street address.
      if (/^india$/i.test(left)) { customer.country = "India"; continue; }
      if (!customer.name) customer.name = left;
      else addr.push(left);
    }
    customer.address = addr.join(", ");
  }

  // ── ITEMS table ──────────────────────────────────────────────────
  const items = [];
  if (itemsIdx >= 0) {
    let nameBuf = [];
    let awaitingSize = null; // item whose next left line should be its size
    for (let i = itemsIdx + 1; i < footerIdx; i++) {
      const cells = lines[i];
      const leftStr  = cells.filter(c => c.x < QTY_COL_MIN_X).map(c => c.str).join(" ").replace(/\s+/g, " ").trim();
      const rightStr = cells.filter(c => c.x >= QTY_COL_MIN_X).map(c => c.str).join(" ");
      const qtyM = rightStr.match(/(\d+)\s*of\s*(\d+)/i);

      if (awaitingSize) {
        // The line directly after a quantity is the variant/size — but
        // only if it's short & sizey and isn't itself a new product row.
        if (!qtyM && looksLikeSize(leftStr)) {
          awaitingSize.size = normSize(leftStr);
          awaitingSize = null;
          continue;
        }
        awaitingSize = null; // this product had no variant line — reprocess below
      }

      if (qtyM) {
        if (leftStr) nameBuf.push(leftStr);              // wrapped tail of the name
        const qty = parseInt(qtyM[1], 10) || 1;
        const rawName = nameBuf.join(" ").replace(/\s+/g, " ").trim();
        nameBuf = [];
        if (rawName) {
          const item = { productName: rawName, size: "", qty };
          items.push(item);
          awaitingSize = item;
        }
      } else if (leftStr) {
        nameBuf.push(leftStr);
      }
    }
    // For any item left without an explicit variant line, try to peel a
    // trailing size token off the product name itself.
    for (const it of items) {
      if (!it.size) {
        const { base, size } = splitNameAndSize(it.productName);
        it.productName = base;
        it.size = size;
      }
    }
  }

  return { orderRef, items, customer };
}

// Parse one or more packing-slip PDFs → flat list of "shipments" in the
// SAME shape parseLabelFiles returns, so saveLabelBatch / rollupLabelLines
// consume them unchanged. awb/courier are null (packing slips carry
// neither); each carries its SHIP TO customer block.
// Returns { shipments, pageCount, fileErrors }.
export async function parsePackingSlipFiles(files) {
  const shipments = [];
  const fileErrors = [];
  let pageCount = 0;
  for (const file of files) {
    try {
      const pages = await labelPdfToPages(file);
      for (const lines of pages) {
        pageCount++;
        const s = parsePackingSlipPage(lines);
        if (s.items.length) {
          shipments.push({
            awb: null, courier: null, orderRef: s.orderRef,
            items: s.items, customer: s.customer, source: "packing_slip",
            file: file.name,
          });
        } else {
          fileErrors.push(`${file.name}: a packing-slip page had no readable items`);
        }
      }
    } catch (e) {
      fileErrors.push(`${file.name}: ${e.message || e}`);
    }
  }
  return { shipments, pageCount, fileErrors };
}

// ─── Shopify Orders CSV export → financial top-up rows ───────────────
// The admin exports orders from the client's Shopify (Orders → Export)
// and uploads the CSV. We pull ONLY the financial fields packing slips
// lack — total, payment mode, COD amount — keyed by order #. Parsed in
// the browser; only these compact rows go to the server (the raw CSV,
// with its PII, is never uploaded/stored).

// Minimal RFC-4180 CSV parser → array of row-arrays. Handles quoted
// fields containing commas, escaped quotes ("") and newlines.
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  const s = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const moneyNum = (v) => { const n = parseFloat(String(v || "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };

// Returns { rows: [{order_ref,total,financial_status,payment_method,
//   payment_mode,cod_amount, customer:{name,address,city,state,pin,phone,country}}], errors }.
// The CSV's structured Shipping columns are the SOURCE OF TRUTH for the
// delivery address — far cleaner than the packing-slip PDF text — so the
// enrich step overwrites the slip-parsed address with this.
export async function parseOrdersCsv(file) {
  const text = await file.text();
  const grid = parseCsv(text).filter(r => r.some(c => (c || "").trim() !== ""));
  if (!grid.length) return { rows: [], errors: ["The CSV looks empty."] };
  const header = grid[0].map(h => (h || "").trim().toLowerCase());
  const col = (...names) => { for (const n of names) { const i = header.indexOf(n); if (i >= 0) return i; } return -1; };
  const iName = col("name");
  const iTotal = col("total");
  const iFin = col("financial status");
  const iPay = col("payment method");
  const iOut = col("outstanding balance");
  // Shipping address columns (Shopify "Orders → Export" layout).
  const iShipName = col("shipping name");
  const iAddr1 = col("shipping address1", "shipping street");
  const iAddr2 = col("shipping address2");
  const iCity = col("shipping city");
  const iProv = col("shipping province");        // code, e.g. "TS"
  const iProvName = col("shipping province name");
  const iZip = col("shipping zip");
  const iCountry = col("shipping country");
  const iShipPhone = col("shipping phone");
  const iPhone = col("phone");
  if (iName < 0) return { rows: [], errors: ["No “Name” column found — export orders from Shopify (Orders → Export) and upload that CSV."] };

  const cell = (cells, i) => (i >= 0 ? (cells[i] || "").trim() : "");

  // Shopify repeats the order Name on every line-item row but puts the
  // order-level Total / Financial Status / shipping address only on the
  // FIRST row — so the first row we see per order wins.
  const byRef = new Map();
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    const raw = (cells[iName] || "").trim();
    if (!raw) continue;
    const ref = raw.startsWith("#") ? raw : "#" + raw;
    if (byRef.has(ref)) continue;
    const total = iTotal >= 0 ? moneyNum(cells[iTotal]) : 0;
    const fin = iFin >= 0 ? (cells[iFin] || "").trim().toLowerCase() : "";
    const pay = iPay >= 0 ? (cells[iPay] || "").trim() : "";
    const isCod = /cod|cash on delivery/i.test(pay) || fin === "pending" || fin === "partially_paid";
    const outstanding = iOut >= 0 ? moneyNum(cells[iOut]) : 0;

    const street = [cell(cells, iAddr1), cell(cells, iAddr2)].filter(Boolean).join(", ");
    const customer = {
      name: cell(cells, iShipName),
      address: street,
      city: cell(cells, iCity),
      state: cell(cells, iProv) || cell(cells, iProvName),
      pin: cell(cells, iZip).replace(/\s/g, ""),
      phone: (cell(cells, iShipPhone) || cell(cells, iPhone)).replace(/\s/g, ""),
      country: cell(cells, iCountry) || "India",
    };
    const hasAddr = !!(customer.name || customer.address || customer.pin);

    byRef.set(ref, {
      order_ref: ref, total, financial_status: fin, payment_method: pay,
      payment_mode: isCod ? "COD" : "Prepaid",
      cod_amount: isCod ? (outstanding > 0 ? outstanding : total) : 0,
      ...(hasAddr ? { customer } : {}),
    });
  }
  return { rows: [...byRef.values()], errors: [] };
}

// Resolve a design link for a product name against the client's saved
// products (client_products rows, each with a `designs` JSONB array).
export function matchDesignLink(productName, products) {
  if (!productName || !products?.length) return null;
  const key = normProductKey(productName);
  const stripped = key.replace(/[^a-z0-9]/g, "");
  const hit = products.find(p => {
    const pk = normProductKey(p.name);
    return pk === key || pk.replace(/[^a-z0-9]/g, "") === stripped;
  });
  const designs = hit?.designs || [];
  return designs[0]?.url || null;
}

// Roll shipments up into production lines, one per (product × size).
// `products` = the client's client_products rows, for design matching.
export function rollupLabelLines(shipments, products = []) {
  const map = new Map();
  for (const s of shipments) {
    for (const it of s.items) {
      const productKey = normProductKey(it.productName);
      const k = `${productKey}|${it.size}`;
      if (!map.has(k)) {
        map.set(k, {
          product_name: it.productName,
          product_key: productKey,
          size: it.size || "",
          qty: 0,
          design_link: matchDesignLink(it.productName, products),
          order_refs: new Set(),
        });
      }
      const agg = map.get(k);
      agg.qty += it.qty;
      if (s.orderRef) agg.order_refs.add(s.orderRef);
    }
  }
  return [...map.values()]
    .map(l => ({ ...l, order_refs: [...l.order_refs] }))
    .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.size.localeCompare(b.size));
}

export async function myTenantId() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");
  const { data: profile } = await supabase.from("profiles").select("tenant_id").eq("id", user.id).maybeSingle();
  if (!profile?.tenant_id) throw new Error("Your account isn't linked to a brand yet — contact Aviva support.");
  return { userId: user.id, tenantId: profile.tenant_id };
}

// Upload one raw label PDF into the private client-labels bucket under
// <tenant_id>/<batch_id>/. Returns { path, name, sizeBytes }.
async function uploadLabelFile(file, tenantId, batchId) {
  const clean = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
  const rand = Math.random().toString(36).slice(2, 8);
  const path = `${tenantId}/${batchId}/${rand}-${clean}`;
  const { error } = await supabase.storage.from("client-labels").upload(path, file, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (error) throw error;
  return { path, name: file.name, sizeBytes: file.size };
}

// Add uploaded labels into the client's OPEN order for that day, creating
// it if none exists. Same-day uploads accumulate into one order until it's
// sent for production (status leaves 'uploaded'). Dedups by AWB so the same
// label uploaded twice doesn't double-count. Returns the batch row.
// ─── Pricing — single source of truth (tenant-aware) ────────────────
// Per-piece BASE price (pre-GST). The acid-wash ₹545 / flat ₹445 defaults
// below are now only the FALLBACK for default tenants — the real charge is
// garment starting_price + per-placement print cost, resolved from the
// client's saved product. That product-based pricing lives in THREE places
// that must stay in sync:
//   1. debit_label_line_on_insert() in SQL — the trigger that actually
//      debits the wallet (authoritative; joins client_products+catalog_products).
//   2. App.jsx basePerPieceFor() / the Details-modal charge calc (admin views).
//   3. Portal.jsx realPieceInclGst() (client order + create-order views).
// All three: default tenant & garment resolvable → (garment + Σ placementPrice)
// × 1.05; else this flat fallback. blank-money / balleti keep their own
// formulas below. If you change the fallback numbers here, change them in the
// SQL trigger's else-branch too.
//
// Blank Money (t-blank-money): per-piece = matched garment price (same as
// the public catalog) + ₹250 flat print + ₹150 shipping (charged PER
// PIECE). Garment is matched from the product name by keyword.
export const GST_RATE = 0.05;
// Date Aviva switched its wallet to "GST on recharge only" — from this date,
// order debits are ex-GST (base price); GST is collected once at top-up.
// Orders/recharges before this stay in the old GST-inclusive treatment.
export const GST_MODEL_SWITCH = "2026-11-27";
export const PROD_PRICE = { acidWash: 545, regular: 445 };

const BLANK_MONEY_TENANT = "t-blank-money";
const BLANK_MONEY_PRINT = 250;
const BLANK_MONEY_SHIP = 150; // per piece
// Balleti: flat ₹150 print; +₹150 shipping per piece ONLY for packing-slip
// orders (courier-label orders carry no shipping fee). Source is read off
// the line (label_lines.source = 'packing_slip' | 'label').
const BALLETI_TENANT = "t-balleti";
const BALLETI_PRINT = 150;
const BALLETI_SHIP = 150; // per piece, packing slips only

// ─── Standard shipping rate card (set 2026-10-27) · +18% GST on shipping ───
// Charged PER ORDER (one parcel) on packing-slip / courier-label orders. Air vs
// Surface is chosen by the client at upload; COD vs Prepaid comes from the order
// (bare packing slips don't carry it → assumed COD, then reconciled — a credit
// back for any order that turns out Prepaid — when the client uploads their
// Shopify orders export). RTO return leg = the SAME rate as the forward leg.
// Blank Money / Balleti already bake shipping into their per-piece price, and
// Culture Circle is billed via the POD print wallet, so none of them use this.
export const SHIPPING_RATES = { air: { COD: 125, Prepaid: 75 }, surface: { COD: 115, Prepaid: 65 } };
export const SHIPPING_GST = 0.18;
export function shippingModeKey(mode) { return String(mode || "surface").toLowerCase().includes("air") ? "air" : "surface"; }
export function shippingBase(mode, payMode) {
  return SHIPPING_RATES[shippingModeKey(mode)][payMode === "Prepaid" ? "Prepaid" : "COD"];
}
// Per-order shipping — EX-GST base. GST is charged ONLY at wallet recharge,
// never on an order, so the shipping debit is the flat base rate.
export function shipmentShipping(mode, payMode) {
  return shippingBase(mode, payMode);
}
// Tenants whose per-piece price already includes shipping (handled in the SQL
// debit trigger) must NOT also get the standard per-order shipping card.
const SHIP_BAKED_TENANTS = [BLANK_MONEY_TENANT, BALLETI_TENANT];
export function chargesStandardShipping(tenantId) { return !SHIP_BAKED_TENANTS.includes(tenantId); }
// Catalog garment price by keyword (matches catalog_products starting_price).
export function blankMoneyGarmentPrice(productName) {
  const n = (productName || "").toLowerCase();
  if (/acid\s*wash/.test(n)) return 395; // BLACK ACID WASH BOXY FIT T-SHIRT
  if (/ombre/.test(n)) return 395;        // BLACK OMBRE WASH BOXY FIT T-SHIRT
  if (/waffle/.test(n)) return 345;       // BOXY FIT WAFFLE HALF SLEEVE T-SHIRT
  if (/\bshirt\b/.test(n) && !/t-?shirt|tee/.test(n)) return 450; // oxford shirt (not a tee)
  return 305;                             // default: plain BOXY FIT T-SHIRT
}

// ── Default-tenant REAL pricing (garment + print) ──────────────────
// Default tenants are billed garment starting_price + per-piece print cost,
// resolved from the client's saved product. This MUST mirror
// debit_label_line_on_insert() in SQL. A `ctx` (built via buildPriceCtx)
// carries the lookup maps so the pure pricing fns stay synchronous; without
// it they fall back to the flat rate.
//
// PRICING (ex-GST, set 2026-11-18):
//   DTF by print size → Logo (≤5×5")=₹35, A4=₹100, A3=₹120, A2=₹150 (cap).
//   Embroidery → ₹250/piece printing + ₹400 one-time digitising per design
//     (the digitising is charged ONCE, on the product's first order — see
//     the SQL trigger; it is NOT part of the per-piece print cost below).
const _normProd = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// DTF print tier by the design's print size (inches). A4=8.27×11.69,
// A3=11.69×16.54, A2=16.54×23.39; a design "fits" a sheet in either
// orientation. Unknown size → A4.
export function dtfTierPrice(wIn, hIn) {
  const a = Math.min(Number(wIn) || 0, Number(hIn) || 0);
  const b = Math.max(Number(wIn) || 0, Number(hIn) || 0);
  if (b <= 0) return 100;                       // size unknown → A4
  if (a <= 5 && b <= 5) return 35;              // logo (≤ 5×5")
  if (a <= 8.27 && b <= 11.69) return 100;      // A4
  if (a <= 11.69 && b <= 16.54) return 120;     // A3
  if (a <= 16.54 && b <= 23.39) return 150;     // A2
  return 150;                                   // larger → A2 cap
}
// One-time digitising: ₹400 per embroidery design.
export const EMB_DIGITISING = 400;
export function digitisingForDesigns(designs) {
  return (Array.isArray(designs) ? designs : []).filter(d => d && d.method === "embroidery").length * EMB_DIGITISING;
}
// Per-piece print cost (DTF tier + ₹250/piece embroidery). Excludes the
// one-time digitising fee.
export function printCostForDesigns(designs) {
  let s = 0;
  for (const d of (Array.isArray(designs) ? designs : [])) {
    if (!d) continue;
    if (d.method === "embroidery") { s += 250; continue; }
    s += dtfTierPrice(d.widthIn, d.heightIn);
  }
  return s;
}
// Build the pricing context once from the tenant's saved products + the
// catalog blanks: { productsByName: {norm → {blank_id, designs}}, blankPrice }.
export function buildPriceCtx(products, blankRows, digitisedKeys) {
  const productsByName = {};
  for (const p of (products || [])) {
    const k = _normProd(p.name);
    if (k && !productsByName[k]) productsByName[k] = { blank_id: p.blank_id, designs: p.designs };
  }
  const blankPrice = {};
  for (const b of (blankRows || [])) blankPrice[b.slug] = Number(b.starting_price) || 0;
  return {
    productsByName,
    blankPrice,
    digitisedKeys: digitisedKeys instanceof Set ? digitisedKeys : new Set(digitisedKeys || []),
  };
}

// Stable key for an embroidery design — matches the SQL trigger's dedup key
// (lower(trim(name || url))), so the client estimate and the DB charge agree.
const _designKey = (d) => String((d && (d.name || d.url)) || "").trim().toLowerCase();

// One-time embroidery digitising for a WHOLE order (not per piece): ₹400 per
// UNIQUE design the client hasn't been digitised for yet. Dedupes within the
// order AND against ctx.digitisedKeys (designs already charged on prior
// orders), exactly like the debit trigger. Returns the pre-GST amount.
export function orderDigitising(lines, ctx) {
  if (!ctx || !ctx.productsByName) return 0;
  const already = ctx.digitisedKeys instanceof Set ? ctx.digitisedKeys : new Set();
  const seen = new Set();
  let n = 0;
  for (const l of (lines || [])) {
    const p = ctx.productsByName[_normProd(l && l.product_name)];
    const designs = p && Array.isArray(p.designs) ? p.designs : [];
    for (const d of designs) {
      if (!d || d.method !== "embroidery") continue;
      const k = _designKey(d);
      if (!k || seen.has(k) || already.has(k)) continue;
      seen.add(k); n += 1;
    }
  }
  return n * EMB_DIGITISING;
}

// Fetch the set of design keys already digitised (charged) for a tenant, so
// the pre-order estimate never re-charges a design. Client-readable via RLS.
export async function listDigitisedDesignKeys(tenantId) {
  let t = tenantId;
  if (!t) { try { t = (await myTenantId()).tenantId; } catch { return new Set(); } }
  if (!t) return new Set();
  const { data, error } = await supabase
    .from("tenant_digitised_designs").select("design_key").eq("tenant_id", t);
  if (error) return new Set();
  return new Set((data || []).map(r => r.design_key));
}
// Resolve a line's real garment + print (pre-GST), or null if unresolvable.
function _resolvedBase(name, ctx) {
  if (!ctx || !ctx.productsByName || !ctx.blankPrice) return null;
  const p = ctx.productsByName[_normProd(name)];
  if (!p) return null;
  const garment = ctx.blankPrice[p.blank_id] || 0;
  if (!(garment > 0)) return null;
  return { garment, print: printCostForDesigns(p.designs) };
}

// Per-piece base (pre-GST) for one line, scoped to the owning tenant.
// Pass `ctx` (buildPriceCtx) to get real garment+print for default tenants;
// omit it to fall back to the flat per-piece rate.
export function pieceBasePrice(line, tenantId, ctx) {
  const name = line?.product_name || "";
  if (tenantId === BLANK_MONEY_TENANT) {
    return blankMoneyGarmentPrice(name) + BLANK_MONEY_PRINT + BLANK_MONEY_SHIP;
  }
  if (tenantId === BALLETI_TENANT) {
    const isSlip = line?.source === "packing_slip";
    return BALLETI_PRINT + (isSlip ? BALLETI_SHIP : 0);
  }
  const r = _resolvedBase(name, ctx);
  if (r) return r.garment + r.print;
  return /acid\s*wash/i.test(name) ? PROD_PRICE.acidWash : PROD_PRICE.regular;
}

// Per-piece wallet charge. From 2026-11-27 this is the EX-GST base price —
// GST is collected once, on wallet recharge, not on each order. (Name kept for
// import compatibility; it now returns the base, matching the debit trigger.)
export function pieceCostInclGst(line, tenantId, ctx) {
  return Math.round(pieceBasePrice(line, tenantId, ctx) * 100) / 100;
}

// Per-line expense bifurcation — t-shirt / print / delivery / GST / total —
// for the client-facing order breakdown. Tenant-aware, mirrors pieceBasePrice
// + the SQL debit trigger exactly. Components that don't apply to a tenant are
// 0 (default tenants carry a lumped `production` figure instead of a split).
export function lineCostBreakdown(line, tenantId, ctx) {
  const qty = Number(line?.qty) || 0;
  const name = line?.product_name || "";
  let garment = 0, print = 0, ship = 0, production = 0;
  if (tenantId === BLANK_MONEY_TENANT) {
    garment = blankMoneyGarmentPrice(name);
    print = BLANK_MONEY_PRINT;
    ship = BLANK_MONEY_SHIP;
  } else if (tenantId === BALLETI_TENANT) {
    print = BALLETI_PRINT;
    ship = line?.source === "packing_slip" ? BALLETI_SHIP : 0;
  } else {
    // Default tenants: show the real garment / print split when resolvable,
    // else a lumped flat production figure.
    const r = _resolvedBase(name, ctx);
    if (r) { garment = r.garment; print = r.print; }
    else production = pieceBasePrice(line, tenantId, ctx);
  }
  const subtotal = (garment + print + ship + production) * qty;
  // From 2026-11-27 GST is charged once on wallet recharge, not per order, so
  // the per-order charge is ex-GST (gst = 0; total = subtotal).
  const gst = 0;
  const total = Math.round(subtotal * 100) / 100;
  return {
    qty,
    garment, print, ship, production,
    garmentTotal: garment * qty,
    printTotal: print * qty,
    shipTotal: ship * qty,
    productionTotal: production * qty,
    subtotal, gst, gstRate: 0, total,
    hasSplit: garment > 0 || print > 0 || ship > 0,
  };
}

// Every label line for the signed-in client's tenant (RLS-scoped). Used by the
// Transactions page to bifurcate each production charge into t-shirt/print/
// delivery/GST. Returns [] if the tenant can't be resolved.
export async function listMyLabelLines() {
  let tenantId;
  try { ({ tenantId } = await myTenantId()); } catch { return []; }
  if (!tenantId) return [];
  const { data, error } = await supabase.from("label_lines")
    .select("id, batch_id, product_name, size, qty, source, order_refs")
    .eq("tenant_id", tenantId);
  if (error) throw error;
  return data || [];
}

// Sum of pieceCostInclGst × qty across an array of rolled-up label lines.
export function estimateLabelBatchCost(lines, tenantId, ctx) {
  const perPiece = (lines || []).reduce(
    (s, l) => s + pieceCostInclGst(l, tenantId, ctx) * (Number(l.qty) || 0),
    0,
  );
  // Flat-rate tenants (Blank Money / Balleti) don't carry a digitising fee.
  const isFlat = tenantId === BLANK_MONEY_TENANT || tenantId === BALLETI_TENANT;
  const digit = isFlat ? 0 : orderDigitising(lines, ctx); // ex-GST (GST at recharge)
  return Math.round((perPiece + digit) * 100) / 100;
}

// Tagged error so the UI can distinguish a wallet-block from other save
// failures (e.g. network, RLS, duplicate AWB).
export class InsufficientWalletBalanceError extends Error {
  constructor({ balance, cost, shortfall }) {
    super(`Wallet balance ₹${balance.toFixed(2)} is short by ₹${shortfall.toFixed(2)} for this batch (₹${cost.toFixed(2)}). Recharge to upload.`);
    this.name = "InsufficientWalletBalanceError";
    this.code = "wallet_insufficient";
    this.balance = balance;
    this.cost = cost;
    this.shortfall = shortfall;
  }
}

export async function saveLabelBatch({ batchDate, files, shipments, products = [], notes, shipMode = "Surface" }) {
  const { userId, tenantId } = await myTenantId();
  const date = batchDate || new Date().toISOString().slice(0, 10);
  const chargeShip = chargesStandardShipping(tenantId);
  const shipModeLabel = shippingModeKey(shipMode) === "air" ? "Air" : "Surface";
  // SINGLE flat shipping rate — always the Prepaid rate, for COD or Prepaid
  // orders alike (simplified 2026-11-30). The client only picks Air / Surface.

  // ONE BATCH PER CLIENT ORDER. The order id the client gives us (their
  // Shopify order ref, or the reference they type on Create Order) IS our
  // order code — we never mint a separate sequential "Tenzen00N" id. Each
  // distinct order becomes/updates its own batch named by that ref.
  const cleanRef = (r) => String(r || "").replace(/^#+/, "").trim();
  const uploadSource = (shipments || []).some(s => s && s.source === "packing_slip") ? "packing_slip" : "label";

  // Real pricing context (garment + print) for the wallet gate, so the
  // pre-insert estimate matches what the DB debit trigger actually charges.
  let priceCtx;
  try {
    const { data: blanks } = await supabase.from("catalog_products").select("slug, starting_price");
    const { data: dd } = await supabase
      .from("tenant_digitised_designs").select("design_key").eq("tenant_id", tenantId);
    priceCtx = buildPriceCtx(products, blanks || [], new Set((dd || []).map(r => r.design_key)));
  } catch { priceCtx = undefined; }

  const shipMetaOf = (s) => ({
    awb: s.awb || null, courier: s.courier || null, order_ref: s.orderRef || null, file: s.file || null,
    ...(s.customer ? { customer: s.customer } : {}),
    ...(s.items ? { items: s.items } : {}),
    ...(s.source ? { source: s.source } : {}),
    ...(s.payment_mode    ? { payment_mode: s.payment_mode } : {}),
    ...(s.cod_amount != null    ? { cod_amount: s.cod_amount } : {}),
    ...(s.shipping_mode   ? { shipping_mode: s.shipping_mode } : {}),
    ...(s.shipping_charged_paymode ? { shipping_charged_paymode: s.shipping_charged_paymode } : {}),
    ...(s.shipping_paymode_known != null ? { shipping_paymode_known: s.shipping_paymode_known } : {}),
    ...(s.courier_pref    ? { courier_pref: s.courier_pref } : {}),
    ...(s.weight_grams != null  ? { weight_grams: s.weight_grams } : {}),
    ...(s.declared_value != null ? { declared_value: s.declared_value } : {}),
    ...(s.reference       ? { reference: s.reference } : {}),
    ...(s.manual ? { manual: true, enriched: true } : {}),
  });

  // Group the uploaded shipments by the client's order ref.
  const groups = new Map();
  for (const s of shipments) {
    const key = cleanRef(s.orderRef);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }

  // For each order: find any existing non-cancelled batch that ALREADY holds
  // this order (match on the stored shipment.order_ref, so a re-upload lands
  // on the same batch and never double-charges — covers legacy batches that
  // still carry an old generated code too). Compute the new (deduped)
  // shipments + lines for the whole upload before writing anything.
  let fallback = null; // lazy { n, prefix } for orders with no client ref
  const plans = [];
  for (const [key, groupShips] of groups) {
    const probeRef = (groupShips.find(s => s.orderRef) || {}).orderRef || null;
    let existing = null;
    if (probeRef) {
      const { data } = await supabase.from("label_batches")
        .select("*").eq("tenant_id", tenantId).neq("status", "cancelled")
        .contains("shipments", [{ order_ref: probeRef }])
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      existing = data || null;
    }
    let orderCode;
    if (existing) {
      orderCode = existing.order_code;
    } else if (key) {
      orderCode = key; // the client's order number, verbatim (no leading '#')
    } else {
      // No client ref at all (rare) → keep a generated sequential code.
      if (!fallback) {
        const { data: tRow } = await supabase.from("tenants").select("name").eq("id", tenantId).maybeSingle();
        const { data: lastSeq } = await supabase.from("label_batches")
          .select("order_seq").eq("tenant_id", tenantId).not("order_seq", "is", null)
          .order("order_seq", { ascending: false }).limit(1).maybeSingle();
        fallback = { n: (lastSeq?.order_seq || 0), prefix: ((tRow?.name || tenantId).replace(/[^A-Za-z0-9]/g, "")) || "ORD" };
      }
      fallback.n += 1;
      orderCode = `${fallback.prefix}${String(fallback.n).padStart(3, "0")}`;
    }
    const seen = new Set((existing?.shipments || []).map(s => s.awb || s.order_ref).filter(Boolean));
    const newShips = groupShips.filter(s => { const k = s.awb || s.orderRef; return !k || !seen.has(k); });
    if (newShips.length === 0) continue; // this order already uploaded
    const lines = rollupLabelLines(newShips, products);
    lines.forEach(l => { l.source = uploadSource; });
    plans.push({ orderCode, existing, newShips, lines, units: lines.reduce((a, l) => a + l.qty, 0) });
  }

  if (plans.length === 0) return null; // nothing new to add

  // ─── Wallet enforcement (whole upload) ───────────────────────────────
  // Production is charged at UPLOAD time by a DB trigger on label_lines
  // insert. Block the whole upload only if it can't cover its total cost.
  const allLines = plans.flatMap(p => p.lines);
  // Shipping for the gate = one charge per NEW order (existing batches were
  // already charged shipping on their first upload).
  const shippingDelta = chargeShip
    ? plans.filter(p => !p.existing).length * shipmentShipping(shipMode, "Prepaid")
    : 0;
  if (allLines.length > 0 || shippingDelta > 0) {
    const deltaCost = estimateLabelBatchCost(allLines, tenantId, priceCtx) + shippingDelta;
    if (deltaCost > 0) {
      let confirmed = 0;
      try {
        const { data, error } = await supabase.rpc("tenant_wallet_balance", { p_tenant: tenantId });
        if (error) throw error;
        confirmed = Number(data) || 0;
      } catch {
        const [{ data: cr }, { data: dr }] = await Promise.all([
          supabase.from("client_recharges").select("amount, status").eq("tenant_id", tenantId),
          supabase.from("wallet_debits").select("amount").eq("tenant_id", tenantId),
        ]);
        confirmed = (cr || []).filter(r => r.status === "paid").reduce((s, r) => s + Number(r.amount || 0), 0)
                  - (dr || []).reduce((s, r) => s + Number(r.amount || 0), 0);
      }
      if (deltaCost > confirmed) {
        throw new InsufficientWalletBalanceError({ balance: confirmed, confirmed, inflight: 0, cost: deltaCost, shortfall: deltaCost - confirmed });
      }
    }
  }

  // Upload the PDFs once for this upload; attach to each order's batch so the
  // floor can open the label from any order.
  const uploadKey = `up-${tenantId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const fileMeta = [];
  for (const f of (files || [])) fileMeta.push(await uploadLabelFile(f, tenantId, uploadKey));

  let lastBatch = null;
  for (const p of plans) {
    // Stamp the chosen Air/Surface mode on each new shipment — the shipping
    // trigger reads it and charges the flat Prepaid rate for that mode.
    if (chargeShip) p.newShips.forEach(s => { if (s) s.shipping_mode = shipModeLabel; });
    const shipMetaArr = p.newShips.map(shipMetaOf);
    if (p.existing) {
      const bId = p.existing.id;
      const { data: existingLines } = await supabase.from("label_lines").select("*").eq("batch_id", bId);
      const byKey = new Map((existingLines || []).map(l => [`${l.product_key}|${l.size || ""}`, l]));
      const inserts = [];
      for (const l of p.lines) {
        const ex = byKey.get(`${l.product_key}|${l.size || ""}`);
        if (ex) {
          const refs = [...new Set([...(ex.order_refs || []), ...(l.order_refs || [])])];
          await supabase.from("label_lines").update({ qty: ex.qty + l.qty, order_refs: refs, design_link: ex.design_link || l.design_link || null }).eq("id", ex.id);
        } else {
          inserts.push({ id: `ll-${bId}-${crypto.randomUUID()}`, batch_id: bId, tenant_id: tenantId, product_name: l.product_name, product_key: l.product_key, size: l.size || null, qty: l.qty, design_link: l.design_link || null, order_refs: l.order_refs || [], source: l.source || uploadSource });
        }
      }
      if (inserts.length) await supabase.from("label_lines").insert(inserts);
      const { data: batch, error } = await supabase.from("label_batches").update({
        files: [...(p.existing.files || []), ...fileMeta],
        shipments: [...(p.existing.shipments || []), ...shipMetaArr],
        label_count: (p.existing.label_count || 0) + p.newShips.length,
        unit_count: (p.existing.unit_count || 0) + p.units,
        updated_at: new Date().toISOString(),
      }).eq("id", bId).select().single();
      if (error) throw error;
      logNotification("order_upload", `Labels added to ${p.existing.order_code || "an order"}`,
        `+${p.newShips.length} label${p.newShips.length === 1 ? "" : "s"} · +${p.units} piece${p.units === 1 ? "" : "s"}`,
        { order_code: p.existing.order_code, batch_id: bId, labels: p.newShips.length, units: p.units });
      lastBatch = batch;
    } else {
      const bId = `lb-${tenantId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const seqNum = (() => { const m = String(p.orderCode).match(/(\d+)/); return m ? Number(m[1]) : null; })();
      const { data: batch, error: bErr } = await supabase.from("label_batches").insert({
        id: bId, tenant_id: tenantId, created_by: userId, batch_date: date, status: "uploaded",
        order_seq: seqNum, order_code: p.orderCode,
        label_count: p.newShips.length, unit_count: p.units, files: fileMeta, shipments: shipMetaArr, notes: notes || null,
      }).select().single();
      if (bErr) throw bErr;
      const lineRows = p.lines.map(l => ({ id: `ll-${bId}-${crypto.randomUUID()}`, batch_id: bId, tenant_id: tenantId, product_name: l.product_name, product_key: l.product_key, size: l.size || null, qty: l.qty, design_link: l.design_link || null, order_refs: l.order_refs || [], source: l.source || uploadSource }));
      if (lineRows.length) { const { error: lErr } = await supabase.from("label_lines").insert(lineRows); if (lErr) throw lErr; }
      // Forward SHIPPING (one charge per order/parcel) is applied server-side by
      // the `trg_charge_batch_shipping` trigger on label_batches, which reads the
      // shipping_mode + shipping_charged_paymode we stamped onto the shipments
      // above (client code can't insert into wallet_debits — RLS). COD is assumed
      // when the slip carries no payment mode, then reconciled on export upload.
      logNotification("order_upload", `New order ${p.orderCode}`,
        `${p.newShips.length} label${p.newShips.length === 1 ? "" : "s"} · ${p.units} piece${p.units === 1 ? "" : "s"}`,
        { order_code: p.orderCode, batch_id: bId, labels: p.newShips.length, units: p.units });
      lastBatch = batch;
    }
  }
  return lastBatch;
}

// Apply a Shopify Orders CSV export to the caller's label batches: stamp each
// order's real payment mode (+ COD amount) onto its shipment, matched by order
// code. Updating the shipment fires the shipping-reconciliation trigger, which
// drops any COD-assumed shipping charge to the Prepaid rate (forward + RTO).
// Returns { rows, matched, updated }.
export async function enrichBatchesFromOrdersExport(file) {
  const { tenantId } = await myTenantId();
  const { rows, errors } = await parseOrdersCsv(file);
  if (errors && errors.length) throw new Error(errors.join("\n"));
  const norm = (r) => String(r || "").replace(/^#+/, "").trim().toLowerCase();
  const byRef = new Map();
  for (const r of (rows || [])) { const k = norm(r.order_ref); if (k && r.payment_mode) byRef.set(k, r); }
  if (byRef.size === 0) throw new Error("No payment info found in that export. Make sure it's the Shopify Orders CSV (with Financial Status / Payment Method).");

  const { data: batches, error } = await supabase.from("label_batches")
    .select("id, order_code, shipments").eq("tenant_id", tenantId).neq("status", "cancelled");
  if (error) throw error;

  let matched = 0, updated = 0;
  for (const b of (batches || [])) {
    const row = byRef.get(norm(b.order_code));
    if (!row) continue;
    matched++;
    const ships = Array.isArray(b.shipments) ? b.shipments : [];
    let changed = false;
    const next = ships.map(s => {
      if (!s) return s;
      if (s.payment_mode === row.payment_mode && (row.cod_amount == null || s.cod_amount === row.cod_amount)) return s;
      changed = true;
      return { ...s, payment_mode: row.payment_mode, shipping_paymode_known: true,
               ...(row.cod_amount != null ? { cod_amount: row.cod_amount } : {}) };
    });
    if (changed) {
      const { error: uErr } = await supabase.from("label_batches").update({ shipments: next }).eq("id", b.id);
      if (!uErr) updated++;
    }
  }
  return { rows: rows?.length || 0, matched, updated };
}

// List batches. RLS scopes clients to their own tenant; admins see all.
// When tenantId is omitted, resolve it from the caller's profile and
// scope the query to it. This prevents a cross-tenant leak when an
// admin/founder happens to call this from the client portal: RLS lets
// admins read every tenant's batches (correct for /admin), but the
// portal MUST be scoped to a single tenant. If the caller has no
// tenant_id (= staff role), we return [] rather than every row.
//
// Admin contexts that legitimately want every tenant's batches must
// call listAllLabelBatchesAdmin() instead — the explicit name is the
// only marker that cross-tenant data is being read.
export async function listLabelBatches(tenantId) {
  let resolvedTenant = tenantId;
  if (!resolvedTenant) {
    try {
      const { tenantId: t } = await myTenantId();
      resolvedTenant = t;
    } catch {
      // Staff users have no tenant_id — return empty instead of leaking.
      return [];
    }
  }
  const { data, error } = await supabase
    .from("label_batches")
    .select("*")
    .eq("tenant_id", resolvedTenant)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Admin-only: every tenant's batches in one shot. Caller must already
// be in the admin dashboard — RLS still enforces the admin-bypass
// policy server-side, so a non-admin invoking this just sees their
// own tenant's rows (no privilege escalation).
export async function listAllLabelBatchesAdmin() {
  const { data, error } = await supabase
    .from("label_batches")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function listLabelLines(batchId) {
  const { data, error } = await supabase.from("label_lines").select("*").eq("batch_id", batchId);
  if (error) throw error;
  return data || [];
}

// RTO-reuse consumption for a single batch.
//
// When a client uploads a new batch that contains products already in
// their RTO inventory, the DB allocator (allocate_batch_from_rto SQL
// function, fired on status-flip from "uploaded") drops one row per
// allocated order_ref into rto_inventory with kind='fulfill_out' and
// consumed_order_ref pointing at the new order_ref.
//
// This helper pulls those rows back so the batch-detail UI can show
// "FROM RTO" badges + skip the production-charge column for refs that
// got fulfilled from existing stock.
//
// We also reconstruct WHICH original RTO order each piece came from.
// The fulfill_out row itself only stores the destination (consumed_*);
// the origin lives on the matching rto_in row (source_order_code). We
// reconstruct the link with a FIFO walk over the tenant's full RTO log:
//   • rto_in rows enqueue available stock keyed by (product, size)
//   • fulfill_out rows dequeue the oldest matching rto_in and inherit
//     its source_order_code
// Result is an array of:
//   [{ order_ref, product_name, size, consumed_at, source_order_ref }]
// where source_order_ref is the original Shopify order the piece RTO'd
// back from (or null if we couldn't match — legacy data, deleted source).
export async function listRtoConsumedRefs(batchId) {
  if (!batchId) return [];

  // First lookup: this batch's tenant. Everything else scopes to it.
  const { data: batchRow } = await supabase
    .from("label_batches")
    .select("tenant_id")
    .eq("id", batchId)
    .maybeSingle();
  const tenantId = batchRow?.tenant_id;
  if (!tenantId) return [];

  // Pull every RTO row for the tenant in chronological order so the
  // FIFO walk is deterministic.
  const { data, error } = await supabase
    .from("rto_inventory")
    .select("id, kind, qty, product_name, size, source_order_code, consumed_batch_id, consumed_order_ref, created_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true });
  if (error) { console.warn("[listRtoConsumedRefs]", error); return []; }

  // Per-(product, size) FIFO queue of available rto_in source_order_codes.
  const queues = new Map();
  const keyOf = (r) => `${(r.product_name || "").trim().toLowerCase()}|${(r.size || "").trim().toUpperCase()}`;

  const out = [];
  for (const r of data || []) {
    const k = keyOf(r);
    if (r.kind === "rto_in" && Number(r.qty) > 0 && r.source_order_code) {
      // Each unit of qty enqueues one consumable token. Real data has
      // qty=1 per row but we don't lean on that.
      const list = queues.get(k) || [];
      for (let i = 0; i < Number(r.qty); i++) list.push(r.source_order_code);
      queues.set(k, list);
    } else if (r.kind === "fulfill_out" && r.consumed_order_ref) {
      // Each unit of |qty| dequeues one source from the head of the
      // matching queue (legacy rows can have qty=0 — skip those).
      const units = Math.abs(Number(r.qty || 0));
      if (units === 0) continue;
      const list = queues.get(k) || [];
      let sourceOrderRef = null;
      for (let i = 0; i < units; i++) {
        const src = list.shift();
        if (src && !sourceOrderRef) sourceOrderRef = src;
      }
      queues.set(k, list);
      if (r.consumed_batch_id === batchId) {
        out.push({
          order_ref:        r.consumed_order_ref,
          product_name:     r.product_name,
          size:             r.size,
          consumed_at:      r.created_at,
          source_order_ref: sourceOrderRef,
        });
      }
    }
  }
  return out;
}

// Production charge for one line × qty PLUS 5% GST (the amount actually
// debited from the wallet). Tenant-aware via pieceBasePrice — see the
// pricing block above. MUST stay in sync with debit_label_line_on_insert()
// in SQL. PROD_PRICE / GST_RATE are defined in that block.
export function productionLineBase(line, tenantId, ctx) {
  return pieceBasePrice(line, tenantId, ctx) * (line?.qty || 0);
}
export function productionLinePrice(line, tenantId, ctx) {
  return Math.round(productionLineBase(line, tenantId, ctx) * 100) / 100; // ex-GST (GST at recharge)
}

// Pack a line: server-side computes price, checks wallet balance, records the
// debit, marks the line packed, and rolls the batch up to ready_to_dispatch
// once every line is packed. Throws a tagged error when funds are short.
export async function packLabelLine(lineId) {
  const { data, error } = await supabase.rpc("pack_label_line", { p_line_id: lineId });
  if (error) {
    const m = (error.message || "").match(/INSUFFICIENT_BALANCE\|([\d.]+)\|([\d.]+)/);
    if (m) {
      const e = new Error("INSUFFICIENT_BALANCE");
      e.code = "INSUFFICIENT_BALANCE";
      e.balance = Number(m[1]);
      e.price = Number(m[2]);
      throw e;
    }
    throw error;
  }
  return data;
}

// Pack a single order_ref inside a multi-ref label_line. The wallet
// debit only fires when the LAST unpacked ref on the line is packed —
// same money, same single debit row, just deferred until the line is
// fully cleared. INSUFFICIENT_BALANCE only surfaces on that final pack.
export async function packLabelLineRef(lineId, ref) {
  const { data, error } = await supabase.rpc("pack_label_line_ref", {
    p_line_id: lineId,
    p_ref:     ref,
  });
  if (error) {
    const m = (error.message || "").match(/INSUFFICIENT_BALANCE\|([\d.]+)\|([\d.]+)/);
    if (m) {
      const e = new Error("INSUFFICIENT_BALANCE");
      e.code = "INSUFFICIENT_BALANCE";
      e.balance = Number(m[1]);
      e.price = Number(m[2]);
      throw e;
    }
    throw error;
  }
  return data;
}

// Charge + pack every unpacked line of a batch at once, then advance to
// ready_to_dispatch. Used by the order-level controls so progressing an
// order can never skip the wallet charge. Throws tagged INSUFFICIENT_BALANCE.
export async function packBatch(batchId) {
  const { data, error } = await supabase.rpc("pack_batch", { p_batch_id: batchId });
  if (error) {
    const m = (error.message || "").match(/INSUFFICIENT_BALANCE\|([\d.]+)\|([\d.]+)/);
    if (m) {
      const e = new Error("INSUFFICIENT_BALANCE");
      e.code = "INSUFFICIENT_BALANCE";
      e.balance = Number(m[1]);
      e.price = Number(m[2]);
      throw e;
    }
    throw error;
  }
  return data;
}

// Wallet balance (paid credits − production debits) for a tenant.
// Usable by staff or the owning client (enforced server-side).
export async function getWalletBalance(tenantId) {
  const { data, error } = await supabase.rpc("tenant_wallet_balance", { p_tenant: tenantId });
  if (error) throw error;
  return Number(data) || 0;
}

// Unified wallet transaction feed for the client portal: top-ups + debits.
// When tenantId is omitted, resolve from the caller's profile and scope
// to it — never fall through to an unfiltered query, because RLS lets
// admins read every tenant's wallet (intentional for /admin) and the
// Portal MUST be single-tenant. Staff users (no tenant_id) get {[], 0}.
export async function listWalletTxns(tenantId) {
  let resolvedTenant = tenantId;
  if (!resolvedTenant) {
    try {
      const { tenantId: t } = await myTenantId();
      resolvedTenant = t;
    } catch {
      return { txns: [], balance: 0 };
    }
  }
  const cq = supabase.from("client_recharges").select("id, amount, note, payment_method, status, paid_at, created_at").eq("tenant_id", resolvedTenant);
  const dq = supabase.from("wallet_debits").select("id, amount, note, created_at, label_line_id, label_batch_id").eq("tenant_id", resolvedTenant);
  const [credits, debits] = await Promise.all([cq, dq]);
  if (credits.error) throw credits.error;
  if (debits.error) throw debits.error;
  const cr = (credits.data || [])
    .filter(r => r.status === "paid")
    .map(r => ({
      id: r.id, type: "topup",
      amount: Number(r.amount) || 0,
      note: r.note || `Top-up${r.payment_method ? " · " + r.payment_method : ""}`,
      ts: r.paid_at || r.created_at,
      // Carry the raw recharge fields the invoice helper needs. Client
      // portal calls the same downloadRechargeInvoice() helper as admin,
      // and it expects a recharge row with status / paid_at / etc.
      raw: r,
    }));
  const db = (debits.data || [])
    .map(r => ({ id: r.id, type: "debit", amount: Number(r.amount) || 0, note: r.note || "Production charge", ts: r.created_at, lineId: r.label_line_id, batchId: r.label_batch_id }));
  const txns = [...cr, ...db].sort((a, b) => new Date(b.ts) - new Date(a.ts));
  const balance = cr.reduce((s, t) => s + t.amount, 0) - db.reduce((s, t) => s + t.amount, 0);
  return { txns, balance };
}

export async function updateLabelBatchStatus(batchId, status) {
  const { data, error } = await supabase.from("label_batches")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", batchId).select().single();
  if (error) throw error;
  return data;
}

// Manually attach an AWB + courier to an order that Delhivery can't service.
// Reads the batch's current shipments fresh (so we don't clobber concurrent
// edits), patches the entry for this order_ref (or appends one), and writes it
// back. `trackUrl` is an optional explicit tracking link; when blank the app
// derives one from the courier name via trackingUrl(). Marks the shipment
// manual:true with a "manual" ship_status so the boards treat it as shipped.
export async function setShipmentManualAwb(batchId, orderRef, { courier, awb, trackUrl } = {}) {
  const { data: cur, error: e1 } = await supabase.from("label_batches")
    .select("shipments").eq("id", batchId).single();
  if (e1) throw e1;
  const ships = Array.isArray(cur?.shipments) ? cur.shipments.map(s => ({ ...s })) : [];
  const patch = {
    awb: (awb || "").trim(),
    courier: (courier || "").trim(),
    track_url: (trackUrl || "").trim() || null,
    manual: true,
    source: "manual",
    ship_status: "manual",
    ship_status_label: "Manually shipped",
    manual_at: new Date().toISOString(),
  };
  let sh = ships.find(s => s?.order_ref === orderRef);
  if (sh) Object.assign(sh, patch);
  else { sh = { order_ref: orderRef, ...patch }; ships.push(sh); }
  const { error } = await supabase.from("label_batches")
    .update({ shipments: ships, updated_at: new Date().toISOString() })
    .eq("id", batchId);
  if (error) throw error;
  return sh;
}

// Signed URL for downloading a private label PDF (10 min).
export async function signLabelFileUrl(path) {
  const { data, error } = await supabase.storage.from("client-labels").createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

// Tenant id → display name, for the admin print-jobs view.
export async function listTenantsMap() {
  const { data, error } = await supabase.from("tenants").select("id, name");
  if (error) return {};
  return Object.fromEntries((data || []).map(t => [t.id, t.name]));
}

// Brand/client ORDER invoices for the admin Invoices page. Every client
// order is a `label_batch` (order_code like "Tenzen1020") whose production
// is charged to the client's prepaid wallet via `wallet_debits` at 5% GST
// inclusive. We surface each charged order as a read-only invoice row so it
// shows up datewise alongside the manually-created GST invoices. These are
// derived (not stored in the `invoices` table) so they always stay in sync
// and can never duplicate. Only orders with a real charge (>0) are returned.
export async function listOrderInvoices() {
  const ORDER_GST = 0.05; // wallet production charge is 5%-inclusive
  const [batchRes, tMap, debitRes, rechargeRes] = await Promise.all([
    supabase.from("label_batches").select("id,tenant_id,order_code,batch_date,created_at,unit_count,status"),
    listTenantsMap(),
    supabase.from("wallet_debits").select("label_batch_id,amount"),
    supabase.from("client_recharges").select("tenant_id,amount,status"),
  ]);
  if (batchRes.error) throw batchRes.error;
  if (debitRes.error) throw debitRes.error;
  const sums = {};
  for (const d of (debitRes.data || [])) {
    if (!d.label_batch_id) continue;
    sums[d.label_batch_id] = (sums[d.label_batch_id] || 0) + Number(d.amount || 0);
  }
  // Prepaid wallet pool per tenant (only 'paid' recharges fund orders). Used
  // to work out how much of each order is actually covered — otherwise an
  // order invoice would always claim to be fully PAID even when the client's
  // wallet doesn't cover it.
  const pool = {};
  for (const r of (rechargeRes.data || [])) {
    if (r.status !== "paid") continue;
    pool[r.tenant_id] = (pool[r.tenant_id] || 0) + Number(r.amount || 0);
  }
  // Build one row per charged batch.
  const rows = [];
  for (const b of (batchRes.data || [])) {
    const total = +(sums[b.id] || 0).toFixed(2);
    if (total <= 0) continue; // uncharged / test orders → no invoice
    const brand = tMap[b.tenant_id] || b.tenant_id || "—";
    if (/test|demo/i.test(brand)) continue; // skip internal test/demo brands
    const issueDate = b.batch_date || String(b.created_at || "").slice(0, 10);
    // From the switch date, the wallet debit IS the ex-GST base (GST collected
    // on recharge), so the order record carries no GST. Pre-switch orders keep
    // the old GST-inclusive back-solve so historical books are unchanged.
    const exGst = String(issueDate) >= GST_MODEL_SWITCH;
    const subtotal = exGst ? total : +(total / (1 + ORDER_GST)).toFixed(2);
    const tax = exGst ? 0 : +(total - subtotal).toFixed(2);
    const half = +(tax / 2).toFixed(2);
    const units = Number(b.unit_count || 0);
    const label = `${b.order_code || "Order"} · ${units} pc${units === 1 ? "" : "s"}`;
    rows.push({ b, brand, total, subtotal, tax, half, issueDate, units, label });
  }
  // Allocate each tenant's prepaid pool to its orders OLDEST-FIRST (FIFO), so
  // `paid` / outstanding reflects real wallet coverage. A fully-funded tenant
  // shows every order PAID; an under-funded one shows the shortfall on its
  // most recent orders (PARTIAL / UNPAID).
  const byTenant = {};
  for (const r of rows) (byTenant[r.b.tenant_id] = byTenant[r.b.tenant_id] || []).push(r);
  for (const tid of Object.keys(byTenant)) {
    const list = byTenant[tid].sort((a, c) =>
      String(a.issueDate).localeCompare(String(c.issueDate)) ||
      String(a.b.order_code || "").localeCompare(String(c.b.order_code || "")));
    let remaining = pool[tid] || 0;
    for (const r of list) {
      const paid = Math.max(0, Math.min(r.total, remaining));
      r.paid = +paid.toFixed(2);
      remaining = +(remaining - paid).toFixed(2);
    }
  }
  return rows.map(({ b, brand, total, subtotal, tax, half, issueDate, label, paid }) => ({
    id: `order:${b.id}`,
    source: "order",
    tenantId: b.tenant_id,
    orderStatus: b.status || "",
    invoiceNumber: b.order_code || "—",
    issueDate,
    dueDate: null,
    client: brand,
    label,
    subtotal,
    tax,
    total,
    paid: paid ?? 0, // real wallet coverage (FIFO), not an assumed full settle
    note: tax > 0
      ? "Client wallet order charge — 5% GST included."
      : "Client wallet order charge — ex-GST (GST charged on wallet recharge).",
    meta: {
      client: { name: brand, legalName: "", gstin: "", address: "", stateCode: "", stateName: "" },
      lines: [{ particulars: label, rate: subtotal, qty: 1, amount: subtotal }],
      sacCode: "998912",
      tax: { cgst: half, sgst: half, igst: 0, rate: tax > 0 ? 5 : 0, intraState: true },
      roundOff: 0,
      placeOfSupply: "",
      orderCode: b.order_code || "",
      isOrderCharge: true,
    },
  }));
}

// Recharge invoices — the REAL GST tax invoices for wallet/POD clients. GST is
// charged once at wallet top-up (base + GST on top), so each PAID recharge is a
// tax invoice; per-order wallet debits are ex-GST and are NOT invoices. Mirrors
// the client-facing wallet invoice (number AI/<FY>/WL<id6>). Shape matches
// listOrderInvoices so the Invoices page can render it the same way.
export async function listRechargeInvoices() {
  const [rcRes, tRes] = await Promise.all([
    supabase.from("client_recharges").select("*").eq("status", "paid"),
    supabase.from("tenants").select("id,name,is_test,bill_to_gstin,bill_to_legal_name,bill_to_address,bill_to_state_code,bill_to_state_name,bill_to_gst_rate"),
  ]);
  if (rcRes.error) throw rcRes.error;
  const tmap = Object.fromEntries((tRes.data || []).map(t => [t.id, t]));
  const rows = [];
  for (const r of (rcRes.data || [])) {
    const t = tmap[r.tenant_id];
    const brand = t?.name || r.tenant_id || "—";
    if (/test|demo/i.test(brand)) continue; // skip internal test/demo brands
    const base = Number(r.amount) || 0;
    const gross = Number(r.gross_amount != null ? r.gross_amount : r.amount) || 0;
    const gst = +(gross - base).toFixed(2);
    const when = r.paid_at || r.created_at || new Date().toISOString();
    const issueDate = String(when).slice(0, 10);
    const d = new Date(when);
    const m = d.getMonth(), y = d.getFullYear();
    const fyStart = m >= 3 ? y : y - 1;
    const fy = `${fyStart}-${String(fyStart + 1).slice(-2)}`;
    const shortId = (String(r.id || "").replace(/-/g, "").slice(0, 6).toUpperCase()) || String(Date.now()).slice(-6);
    const stateCode = t?.bill_to_state_code || "";
    const intraState = stateCode === "07";
    const half = +(gst / 2).toFixed(2);
    rows.push({
      id: `recharge:${r.id}`,
      source: "recharge",
      invoiceNumber: `AI/${fy}/WL${shortId}`,
      issueDate,
      dueDate: null,
      client: brand,
      label: r.note || `Wallet top-up — ₹${base.toLocaleString("en-IN")}`,
      subtotal: base,
      tax: gst,
      total: gross,
      paid: gross,
      note: r.note || "",
      meta: {
        client: { name: brand, legalName: t?.bill_to_legal_name || "", gstin: t?.bill_to_gstin || "", address: t?.bill_to_address || "", stateCode, stateName: t?.bill_to_state_name || "" },
        lines: [{ particulars: "Wallet top-up (prepaid credit)", rate: base, qty: 1, amount: base }],
        tax: { cgst: intraState ? half : 0, sgst: intraState ? half : 0, igst: intraState ? 0 : gst, rate: Number(t?.bill_to_gst_rate ?? 18), intraState },
        sacCode: "998912",
        recharge: r,
        tenant: t || { id: r.tenant_id, name: brand },
        isRecharge: true,
      },
    });
  }
  return rows;
}

// ═══════════════════════════════════════════════════════════════════
// PUBLIC CATALOG  ·  /catalog index + /catalog/[slug] PDPs
// ═══════════════════════════════════════════════════════════════════
// Read-only access using the anon key — RLS policy on catalog_products
// allows unauthenticated SELECT for rows where is_published = true.

// Display labels per garment family. Drives the filter chips on the
// catalog index. Order here = order in the chip row.
export const CATALOG_FAMILIES = [
  { id: "tee",    label: "T-Shirts" },
  { id: "hoody",  label: "Hoodies" },
  { id: "sweat",  label: "Sweatshirts" },
  { id: "jogger", label: "Joggers" },
  { id: "shorts", label: "Shorts" },
  { id: "polo",   label: "Polos" },
  { id: "shirt",  label: "Shirts" },
];

// Public catalog reads are resilient to transient API/gateway blips: the
// anon REST endpoint can occasionally time out or 5xx under load, and a
// single hung request would otherwise leave the catalog stuck on
// "Loading…" forever (the UI issues one fetch, no retry). We bound each
// attempt with an AbortSignal timeout and retry a few times with backoff
// so one slow response doesn't break the page for an ad-driven visitor.
async function _catalogRetry(run, { tries = 3, timeoutMs = 7000 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    let signal;
    try { signal = AbortSignal.timeout(timeoutMs); } catch { signal = undefined; }
    try {
      return await run(signal);
    } catch (e) {
      lastErr = e;
      // Back off (0.5s, 1s, …) before the next attempt. Last loop falls
      // through to throw.
      if (i < tries - 1) await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

export async function listCatalogProducts({ family } = {}) {
  return _catalogRetry(async (signal) => {
    let q = supabase
      .from("catalog_products")
      .select("slug,name,family,fit,gsm,fabric,colors,sizes,size_stock,starting_price,hero_image,images,description,display_order,sold_out,sleeve_image")
      .order("display_order", { ascending: true });
    if (family) q = q.eq("family", family);
    if (signal) q = q.abortSignal(signal);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  });
}

export async function getCatalogProduct(slug) {
  return _catalogRetry(async (signal) => {
    let q = supabase
      .from("catalog_products")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();
    if (signal) q = q.abortSignal(signal);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  });
}

// ═══════════════════════════════════════════════════════════════════
// CATALOG ADMIN  ·  upload product images + save/publish/delete SKUs
// ═══════════════════════════════════════════════════════════════════
// All writes require an authenticated admin (RLS on catalog_products
// plus the storage policies on the catalog-public bucket enforce this
// server-side). The client-side admin Catalog page is the only call
// site today.

// Turn an arbitrary product name into a URL-safe slug. Spaces → -, all
// non-alphanumerics dropped, collapsed to single dashes, trimmed.
export function slugifyProductName(name) {
  return (name || "")
    .toString()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")  // drop diacritics
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "product";
}

// If `slug` is taken, suffix with -2, -3, … until we find a free one.
// Lets the admin name multiple products the same thing without
// throwing on the unique PK constraint.
async function nextAvailableSlug(baseSlug) {
  const { data: existing } = await supabase
    .from("catalog_products")
    .select("slug")
    .ilike("slug", `${baseSlug}%`);
  const taken = new Set((existing || []).map(r => r.slug));
  if (!taken.has(baseSlug)) return baseSlug;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${baseSlug}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  // Wildly improbable but bail safely.
  return `${baseSlug}-${Date.now().toString(36)}`;
}

// Upload one product image (front / back / lifestyle / etc) into the
// public catalog-public bucket and return its public URL. Path layout:
//   <slug>/<kind>-<timestamp>.<ext>
// so re-uploads don't overwrite the previous shot.
export async function uploadCatalogImage(file, slug, kind = "shot") {
  if (!file) throw new Error("No file provided");
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
    throw new Error("Only PNG, JPEG, or WebP images are allowed");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Image too large (max 8 MB). Compress or resize and try again.");
  }
  const ext = (file.name.match(/\.(png|jpe?g|webp)$/i)?.[1] || "jpg").toLowerCase();
  const path = `${slug}/${kind}-${Date.now().toString(36)}.${ext}`;
  const { error } = await supabase.storage
    .from("catalog-public")
    .upload(path, file, {
      contentType: file.type,
      cacheControl: "31536000",
      upsert: false,
    });
  if (error) throw error;
  const { data } = supabase.storage.from("catalog-public").getPublicUrl(path);
  return { url: data.publicUrl, path };
}

// Insert or update a catalog product. `product.slug` is optional —
// if missing, we derive one from the name (and disambiguate against
// existing rows). Returns the saved row including its final slug.
export async function saveCatalogProduct(product) {
  const isUpdate = Boolean(product.slug);
  let slug = product.slug;
  if (!isUpdate) {
    slug = await nextAvailableSlug(slugifyProductName(product.name));
  }
  const row = {
    slug,
    name: product.name,
    family: product.family,
    fit: product.fit ?? null,
    gsm: product.gsm != null && product.gsm !== "" ? Number(product.gsm) : null,
    fabric: product.fabric ?? null,
    description: product.description ?? null,
    colors: Array.isArray(product.colors) ? product.colors : [],
    sizes: product.sizes && product.sizes.length
      ? product.sizes
      : ["XS", "S", "M", "L", "XL", "XXL"],
    starting_price: product.starting_price != null && product.starting_price !== ""
      ? Number(product.starting_price) : null,
    hero_image: product.hero_image ?? null,
    images: Array.isArray(product.images) ? product.images : [],
    is_published: product.is_published !== false,
    sold_out: !!product.sold_out,
    display_order: product.display_order != null ? Number(product.display_order) : 100,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from("catalog_products")
    .upsert(row, { onConflict: "slug" })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function setCatalogProductPublished(slug, isPublished) {
  const { data, error } = await supabase
    .from("catalog_products")
    .update({ is_published: !!isPublished, updated_at: new Date().toISOString() })
    .eq("slug", slug)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function setCatalogProductSoldOut(slug, soldOut) {
  const { data, error } = await supabase
    .from("catalog_products")
    .update({ sold_out: !!soldOut, updated_at: new Date().toISOString() })
    .eq("slug", slug)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteCatalogProduct(slug) {
  const { error } = await supabase
    .from("catalog_products")
    .delete()
    .eq("slug", slug);
  if (error) throw error;
}

// Admin variant of listCatalogProducts — returns drafts too. (The public
// listCatalogProducts only sees published rows because RLS filters them.)
export async function listAllCatalogProductsAdmin() {
  const { data, error } = await supabase
    .from("catalog_products")
    .select("*")
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// ═══════════════════════════════════════════════════════════════════
// ENQUIRIES  ·  marketing-site "talk to us" inbox
// ═══════════════════════════════════════════════════════════════════
// Public anon visitors POST into public.enquiries via the form at
// /enquire. RLS policies allow `insert` from `anon`, but only profiles
// with role in ('admin','founder') can read/update — admins triage the
// inbox from the dashboard, mark contacted, jot notes.

export async function submitEnquiry(payload) {
  const trim = (v) => (typeof v === "string" ? v.trim() : v);
  const row = {
    name:            trim(payload.name) || "",
    phone:           trim(payload.phone) || "",
    email:           trim(payload.email) || null,
    brand_name:      trim(payload.brand_name) || null,
    brand_link:      trim(payload.brand_link) || null,
    has_website:     trim(payload.has_website) || null,
    monthly_volume:  trim(payload.monthly_volume) || null,
    service_type:    trim(payload.service_type) || null,
    message:         trim(payload.message) || null,
    source:          trim(payload.source) || null,
  };
  if (!row.name)  throw new Error("Please enter your name.");
  if (!row.phone) throw new Error("Please enter a phone number we can reach you on.");
  if (row.email && !/^\S+@\S+\.\S+$/.test(row.email)) {
    throw new Error("That email doesn't look quite right.");
  }
  // Insert only — do NOT .select() the row back. Anon visitors are allowed to
  // INSERT (enquiries_public_insert), but the SELECT policy is admin-only, so a
  // read-back returns no row and PostgREST reports it as an RLS violation. We
  // don't need the inserted row here, so skip the representation entirely.
  const { error } = await supabase.from("enquiries").insert(row);
  if (error) throw error;
  return row;
}

// Admin: latest enquiries first.
export async function listEnquiries() {
  const { data, error } = await supabase
    .from("enquiries")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Admin-only: create a Cashfree payment link for `tenantId` for the
// given pre-tax amount + GST %. Hits the serverless function which:
//   1. Calls Cashfree's Payment Links API
//   2. Triggers Cashfree to SMS + email the link to the client on file
//   3. Logs a `pending` row in public.client_recharges so it shows in
//      the wallet history
// Returns { link_url, link_amount, link_amount_base, link_gst, sent_to,
//           recharge_id }. Throws on auth / Cashfree errors.
export async function createCashfreePaymentLink({
  tenantId,
  amountBase,
  gstRate = 5,
  purpose,
  sendSms = true,
  sendEmail = true,
  overridePhone,
  overrideEmail,
}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Sign in expired — please refresh.");
  const r = await fetch("/api/cashfree-link", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({
      tenant_id: tenantId,
      amount_base: Number(amountBase),
      gst_rate: Number(gstRate),
      purpose: purpose || undefined,
      send_sms: sendSms,
      send_email: sendEmail,
      override_phone: overridePhone || undefined,
      override_email: overrideEmail || undefined,
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `cashfree-link ${r.status}`);
  return body;
}

// Admin: mark contacted / closed, add notes. patch is e.g.
// { status: "contacted", notes: "called, voicemail left" }
export async function updateEnquiry(id, patch) {
  const next = { ...patch };
  if (patch.status === "contacted" && !patch.contacted_at) {
    next.contacted_at = new Date().toISOString();
  }
  const { data, error } = await supabase
    .from("enquiries")
    .update(next)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ─── Support tickets ─────────────────────────────────────────────────────
// Client-raised support tickets with a message thread. RLS: a client sees
// only their tenant's tickets; admins (is_admin()) see all. Messages are a
// jsonb array of { from:"client"|"support", body, at, by }.
function _mapTicket(t) {
  return {
    id: t.id, tenant_id: t.tenant_id, created_by: t.created_by,
    subject: t.subject, category: t.category || "general",
    status: t.status, lastActor: t.last_actor,
    createdAt: t.created_at, updatedAt: t.updated_at,
    messages: Array.isArray(t.messages) ? t.messages : [],
  };
}
export async function listMyTickets() {
  const { data, error } = await supabase.from("support_tickets")
    .select("id, tenant_id, created_by, subject, category, status, messages, last_actor, created_at, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(_mapTicket);
}
export const listAllTickets = listMyTickets; // admin sees all via is_admin() RLS
export async function createTicket({ subject, body, category = "general" }) {
  const { tenantId } = await myTenantId();
  const { data: { user } } = await supabase.auth.getUser();
  const msg = { from: "client", body: String(body || "").trim(), at: new Date().toISOString(), by: user?.id || null };
  const { data, error } = await supabase.from("support_tickets")
    .insert({ tenant_id: tenantId, subject: String(subject || "").trim(), category, status: "open", messages: [msg], last_actor: "client" })
    .select().single();
  if (error) throw error;
  return _mapTicket(data);
}
export async function addTicketMessage(id, body, from = "client") {
  const { data: cur, error: e1 } = await supabase.from("support_tickets").select("messages").eq("id", id).single();
  if (e1) throw e1;
  const { data: { user } } = await supabase.auth.getUser();
  const messages = [ ...(Array.isArray(cur.messages) ? cur.messages : []),
    { from, body: String(body || "").trim(), at: new Date().toISOString(), by: user?.id || null } ];
  const patch = { messages, last_actor: from, updated_at: new Date().toISOString() };
  if (from === "client") patch.status = "open"; // re-opens if client replies
  const { data, error } = await supabase.from("support_tickets").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return _mapTicket(data);
}
export async function setTicketStatus(id, status) {
  const { data, error } = await supabase.from("support_tickets")
    .update({ status, updated_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) throw error;
  return _mapTicket(data);
}

// ─── Bank statement (Yes Bank PDF) import + auto-tagging ─────────────────
// Parses a Yes Bank "Statement of account" PDF client-side (pdfjs-dist) into
// transactions, then suggests a brand (yoraku/aviva/personal) + category so
// the admin can review/retag and save into bank_transactions for the P&L.
export async function parseBankStatementPdf(file) {
  const pdfjs = await import("pdfjs-dist");
  const workerUrlMod = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf, isEvalSupported: false }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const byY = new Map();
    for (const it of content.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      if (!byY.has(y)) byY.set(y, []);
      byY.get(y).push({ x: it.transform[4], str: it.str });
    }
    const pageLines = [...byY.entries()].sort((a, b) => b[0] - a[0])
      .map(([, cells]) => cells.sort((a, b) => a.x - b.x).map(c => c.str).join(" ").replace(/\s+/g, " ").trim());
    lines.push(...pageLines);
  }
  const START = /^(\d{4}-\d{2}-\d{2})\s+(\d{4}-\d{2}-\d{2})\s+(.*?)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})$/;
  const SKIP = ["Statement of account", "Statement Type", "Customer Name", "Address Line", "Mobile No",
    "Email :", "Cust ID", "Transaction details", "Primary Holder", "Nominee", "Transaction Value Date",
    "Running Balance", "Your Branch", "Branch Name", "IFSC Code", "Opening Balance", "Closing Balance", "Page "];
  const isSkip = l => !l || SKIP.some(s => l.includes(s));
  const txns = []; let cur = null;
  for (const l of lines) {
    const mt = l.match(START);
    if (mt) {
      if (cur) txns.push(cur);
      cur = { tdate: mt[1], desc: mt[3], amount: parseFloat(mt[4].replace(/,/g, "")), balance: parseFloat(mt[5].replace(/,/g, "")) };
    } else if (cur && !isSkip(l)) { cur.desc = (cur.desc + " " + l).trim(); }
  }
  if (cur) txns.push(cur);
  txns.reverse(); // statement is newest-first → oldest-first
  for (let i = 1; i < txns.length; i++) {
    txns[i].direction = (Math.round((txns[i].balance - txns[i - 1].balance) * 100) > 0) ? "in" : "out";
  }
  if (txns.length) txns[0].direction = txns.length > 1 ? (txns[0].balance <= txns[1].balance ? "out" : "in") : "out";
  return txns.map((t, i) => {
    const sug = suggestBankTag(t.desc, t.amount, t.direction);
    return {
      id: `bt-${t.tdate}-${Math.round(t.amount * 100)}-${Math.round(t.balance * 100)}`,
      date: t.tdate, tdate: t.tdate, direction: t.direction, amount: t.amount, balance: t.balance,
      raw_desc: t.desc.slice(0, 300), label: cleanPayee(t.desc), category: sug.category, brand: sug.brand, note: "",
    };
  });
}

function cleanPayee(desc) {
  const d = (desc || "").replace(/\s+/g, "");
  let m = d.match(/(?:To|From):([A-Za-z0-9._@-]+)/i);
  if (m) return m[1].slice(0, 40);
  m = (desc || "").match(/(KRAFT[A-Z ]*|PRINT ?SHILPI|DELHIVERY[A-Z ]*|METACIRCLES?|RAZORPAY)/i);
  if (m) return m[1].trim();
  return (desc || "").replace(/\s+/g, " ").trim().slice(0, 40);
}

export function suggestBankTag(desc, amount, direction) {
  const n = (desc || "").replace(/\s+/g, "").toUpperCase();
  if (direction === "in") {
    if (n.includes("AZORPAY")) return { brand: "yoraku", category: "razorpay" };
    if (n.includes("DELHIVERY")) return { brand: "yoraku", category: "cod" };
    if (n.includes("METACIRCLE")) return { brand: "aviva", category: "income" };
    return { brand: "unset", category: "income" };
  }
  if (n.includes("DELHIVERYLTD")) return { brand: "yoraku", category: "shipping" };
  if (n.includes("FACEBOOK") || n.includes("ADSMANAGER")) return { brand: "yoraku", category: "ads" };
  if (n.includes("GODADDY") || n.includes("GO885DADDY")) return { brand: "yoraku", category: "tools" };
  if (n.includes("ANANYA")) return { brand: "yoraku", category: "inventory" };
  if (n.includes("KRAFT") || n.includes("SHILPI") || n.includes("XXXX1156") || n.includes("335905001156")) return { brand: "aviva", category: "vendor" };
  if (n.includes("LENSKART") || n.includes("BLINKIT") || n.includes("PAYZOMATO") || n.includes("ZOMATO")) return { brand: "personal", category: "personal" };
  if (amount < 300) return { brand: "yoraku", category: "logistics" };
  if (n.includes("CRED.")) return { brand: "unset", category: "other" };
  return { brand: "unset", category: "other" };
}

export async function saveBankTransactions(rows) {
  const clean = rows.map(r => ({
    id: r.id, date: r.date, tdate: r.tdate || r.date, direction: r.direction, amount: r.amount,
    balance: r.balance ?? null, category: r.category || null, label: r.label || null,
    brand: r.brand || "unset", note: r.note || null, raw_desc: r.raw_desc || null,
  }));
  const { error } = await supabase.from("bank_transactions").upsert(clean, { onConflict: "id" });
  if (error) throw error;
  return clean.length;
}

// ═══════════════════════════════════════════════════════════════════
// MONTHLY BRAND LEDGER  (admin-only)
// ═══════════════════════════════════════════════════════════════════
// Every rupee in and out, tagged to a brand account. Rows live in
// bank_transactions alongside the PDF-imported ones; source tells them
// apart ('manual' vs 'import'), so the Ledger page and the Bank Import
// page are two doors into the same book.
//
// The ledger is CASH ONLY. Shopify month-end numbers are accrual and
// live in brand_month_close — shown beside cash, never summed into it.

export const LEDGER_BRANDS = ["hashway", "yoraku", "nothing", "aviva", "shared", "personal", "unset"];

export const LEDGER_CATS = {
  in:  ["cod", "prepaid", "razorpay", "shopify payout", "client payment", "refund in", "capital", "loan in", "other in"],
  out: ["ads", "inventory", "shipping", "packaging", "vendor", "salary", "rent", "tools",
        "logistics", "gst", "bank charges", "interest", "loan repay", "drawings", "personal", "other"],
};

const monthBounds = (month) => {
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); // last day
  return { start, end };
};

const ledgerId = () => `lg${Date.now()}${Math.floor(Math.random() * 1e4)}`;

// All ledger rows for a calendar month ('YYYY-MM'), newest first.
export async function fetchLedgerMonth(month) {
  const { start, end } = monthBounds(month);
  const { data, error } = await supabase
    .from("bank_transactions")
    .select("*")
    .gte("date", start).lte("date", end)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(r => ({ ...r, amount: Number(r.amount) || 0 }));
}

// Add one manual entry. `splits` (optional) divides a lump sum across
// brands — one child row per brand, all linked by split_of.
export async function addLedgerEntry(entry, splits) {
  const base = {
    date: entry.date, tdate: entry.date, direction: entry.direction,
    category: entry.category || null, label: entry.label || null,
    method: entry.method || "bank", note: entry.note || null, source: "manual",
  };
  let rows;
  if (splits && splits.length) {
    const parent = ledgerId();
    rows = splits.map((s, i) => ({
      ...base, id: `${parent}s${i}`, amount: Number(s.amount) || 0,
      brand: s.brand || "unset", split_of: parent,
    }));
  } else {
    rows = [{ ...base, id: ledgerId(), amount: Number(entry.amount) || 0, brand: entry.brand || "unset" }];
  }
  const { error } = await supabase.from("bank_transactions").insert(rows);
  if (error) throw error;
  return rows.length;
}

export async function updateLedgerEntry(id, patch) {
  const { error } = await supabase.from("bank_transactions").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteLedgerEntry(id) {
  const { error } = await supabase.from("bank_transactions").delete().eq("id", id);
  if (error) throw error;
}

// ─── Month-end Shopify reference layer ───────────────────────────────
export async function fetchMonthClose(month) {
  const { data, error } = await supabase.from("brand_month_close").select("*").eq("month", month);
  if (error) throw error;
  return data || [];
}

export async function saveMonthClose(brand, month, fields) {
  const row = {
    id: `${brand}-${month}`, brand, month,
    orders: Number(fields.orders) || 0,
    gmv: Number(fields.gmv) || 0,
    delivered: Number(fields.delivered) || 0,
    rto_value: Number(fields.rto_value) || 0,
    cod_pending: Number(fields.cod_pending) || 0,
    note: fields.note || null,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("brand_month_close").upsert(row, { onConflict: "id" });
  if (error) throw error;
  return row;
}

// ═══ Employee profiles (HR / KYC onboarding) ══════════════════════════
// Sensitive PII (Aadhaar). Row-Level Security: an employee touches ONLY
// their own row; admins (is_admin()) can read/correct everyone. Aadhaar
// card photos live in the PRIVATE `employee-docs` bucket under a
// `{uid}/` folder so the storage policy scopes ownership; admins read
// them through short-lived signed URLs (signEmployeeDoc).
export async function getEmployeeProfile(userId) {
  const { data, error } = await supabase
    .from("employee_profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function uploadEmployeeDoc(userId, file, side /* "front" | "back" */) {
  if (!file) throw new Error("No file provided");
  if (!/^(image\/(png|jpe?g|webp)|application\/pdf)$/.test(file.type))
    throw new Error("Upload a photo (PNG/JPG/WEBP) or PDF of the Aadhaar card");
  if (file.size > 10 * 1024 * 1024) throw new Error("File too large (max 10 MB)");
  const extMap = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };
  const ext = extMap[file.type] || "bin";
  const rand = Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
  // First folder = auth.uid() so the storage RLS policy scopes ownership.
  const path = `${userId}/aadhaar-${side}-${rand}.${ext}`;
  const { error } = await supabase.storage.from("employee-docs").upload(path, file, {
    cacheControl: "3600", contentType: file.type, upsert: true,
  });
  if (error) throw error;
  return path;
}

// 10-minute signed URL for a private Aadhaar document.
export async function signEmployeeDoc(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from("employee-docs").createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

// Upsert the caller's OWN profile row. `completed` stamps completed_at,
// which is what the login gate checks.
export async function saveEmployeeProfile(userId, patch, completed = false) {
  const row = { id: userId };
  const map = {
    workerId: "worker_id", fullName: "full_name", phone: "phone", email: "email",
    aadhaarNumber: "aadhaar_number", aadhaarFrontPath: "aadhaar_front_path",
    aadhaarBackPath: "aadhaar_back_path", residenceAddress: "residence_address",
  };
  for (const [k, col] of Object.entries(map)) if (patch[k] !== undefined) row[col] = patch[k];
  if (completed) row.completed_at = new Date().toISOString();
  const { data, error } = await supabase
    .from("employee_profiles").upsert(row, { onConflict: "id" }).select().single();
  if (error) throw error;
  return data;
}

// Admin directory — every employee's profile (RLS admin-select).
export async function listEmployeeProfilesAdmin() {
  const { data, error } = await supabase
    .from("employee_profiles").select("*").order("full_name", { ascending: true });
  if (error) throw error;
  return data || [];
}
