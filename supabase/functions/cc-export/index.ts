// cc-export — on-demand .xlsx export of a single order (per-order breakdown:
// product × size, ordered + printed, totals). Linked from the CC <> AVIVA POD
// Google Sheet's EXPORT column via a plain browser GET (HYPERLINK), so the file
// is always generated live from the current order data.
//
// GET ?order=<order id>&token=<app_config.cc_export_token>
import { createClient } from "npm:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx@0.18.5";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL", "FREE"];
const sumSizes = (obj: any) => SIZES.reduce((s, sz) => s + (Number(obj?.[sz]) || 0), 0);

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const token = url.searchParams.get("token") || req.headers.get("x-export-token") || "";
    const orderId = url.searchParams.get("order") || "";

    const { data: cfg } = await sb.from("app_config").select("value").eq("key", "cc_export_token").single();
    if (!cfg?.value || token !== cfg.value) return new Response("unauthorized", { status: 401 });
    if (!orderId) return new Response("missing ?order", { status: 400 });

    const { data: o } = await sb.from("orders")
      .select("id,title,status,date,client,items").eq("id", orderId).single();
    if (!o) return new Response("order not found", { status: 404 });

    const items = Array.isArray(o.items) ? o.items : [];
    const used = SIZES.filter(sz => items.some((it: any) => (Number(it.sizes?.[sz]) || 0) > 0));
    const header = ["Product", ...used, "Ordered", "Printed"];
    const aoa: any[][] = [
      [`${o.client || "Culture Circle"} — ${o.title || o.id}`],
      [`Order ${o.id} · ${o.date || ""} · ${o.status || ""}`],
      [],
      header,
    ];
    let tOrd = 0, tPr = 0;
    const sizeTot: Record<string, number> = Object.fromEntries(used.map(s => [s, 0]));
    for (const it of items) {
      const ord = sumSizes(it.sizes), pr = sumSizes(it.printed);
      if (ord === 0 && pr === 0) continue;
      aoa.push([it.product || "(unnamed)", ...used.map(sz => Number(it.sizes?.[sz]) || 0), ord, pr]);
      tOrd += ord; tPr += pr;
      used.forEach(sz => { sizeTot[sz] += Number(it.sizes?.[sz]) || 0; });
    }
    aoa.push(["TOTAL", ...used.map(sz => sizeTot[sz]), tOrd, tPr]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 46 }, ...used.map(() => ({ wch: 6 })), { wch: 9 }, { wch: 9 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Order");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });

    return new Response(buf, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${o.id}-export.xlsx"`,
        "cache-control": "no-store",
        "access-control-allow-origin": "*",
      },
    });
  } catch (e) {
    return new Response("error: " + String(e), { status: 500 });
  }
});
