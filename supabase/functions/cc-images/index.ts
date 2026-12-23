import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Resolve Culture Circle product names -> ALL catalogue mockup image URLs by
// querying their Meilisearch backend server-side (the browser can't: CORS
// blocks it, and it needs the x-market header). Returns
// { images: { "<name>": [url, ...] } } — featured image first, [] if no match.
// Public (no JWT) — it only reads Culture Circle's public catalogue images.
//
// v4 (2026-12-23): strict matching. CC has many near-identical products that
// differ only by colour / version / garment ("Dawn FM (Sand)" vs "(White)",
// "Signature Polo Sweatshirt Green/Maroon/Nevy/Pink", "V1" vs "V2"). We now
// look at the top 20 hits and only accept one whose colour, version and
// garment type all agree with the order name — otherwise no mockup (a missing
// mockup is better than a wrong one). Pass { debug: true } to see the match.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const COLOURS = new Set([
  "black", "white", "offwhite", "ivory", "cream", "beige", "sand", "nude", "brown", "olive", "green",
  "navy", "blue", "lightblue", "red", "wine", "maroon", "burgundy", "pink", "purple", "lavender",
  "grey", "gray", "charcoal", "yellow", "orange", "tan", "khaki", "teal", "mint", "silver", "gold",
]);
// garment groups — compared as sets, so "hoodie" never matches "sweatshirt"
const GARMENTS: [RegExp, string][] = [
  [/\bquarter\s*zip\b/g, " qzip "],
  [/\bzip\s*up\b/g, " zipup "],
  [/\bt\s*-?\s*shirts?\b|\btees?\b|\btshirts?\b/g, " tshirt "],
  [/\bsweat\s*shirts?\b/g, " sweatshirt "],
  [/\bhoodies?\b|\bhoody\b/g, " hoodie "],
  [/\bsweat\s*pants?\b/g, " sweatpants "],
];
const GARMENT_TOKENS = new Set(["qzip", "zipup", "tshirt", "sweatshirt", "hoodie", "sweatpants", "shirt", "polo", "crop", "denim", "crewneck", "bowling"]);
const STOP = new Set(["the", "and", "of", "in", "a", "an", "for", "fan", "merch", "limited", "edition", "oversized", "official"]);

function norm(s: string): string {
  let t = ` ${String(s || "").toLowerCase()} `;
  t = t.replace(/[’'`]/g, "").replace(/&/g, " and ");
  t = t.replace(/off[\s-]*white/g, " offwhite ").replace(/light[\s-]*blue/g, " lightblue ");
  t = t.replace(/\bnevy\b/g, "navy").replace(/\bgray\b/g, "grey");
  for (const [re, rep] of GARMENTS) t = t.replace(re, rep);
  return t.replace(/[^a-z0-9]+/g, " ").trim();
}
const toks = (s: string) => norm(s).split(" ").filter(Boolean);
const keyToks = (s: string) => toks(s).filter((w) => !STOP.has(w));
const colours = (ts: string[]) => new Set(ts.filter((w) => COLOURS.has(w)));
const garments = (ts: string[]) => new Set(ts.filter((w) => GARMENT_TOKENS.has(w)));
const versions = (ts: string[]) => new Set(ts.filter((w) => /^v\d+$/.test(w) || /^\d+$/.test(w)));
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

// Score a hit's title against the order name. -1 = reject.
function score(name: string, title: string): number {
  if (!title) return -1;
  if (norm(name) === norm(title)) return 1000;
  const n = keyToks(name), t = keyToks(title);
  const nc = colours(n), tc = colours(t);
  if (nc.size && !sameSet(nc, tc)) return -1;           // colour must agree
  if (!nc.size && tc.size > 1) return -1;               // name has no colour, hit is a multi-colour variant
  const nv = versions(n), tv = versions(t);
  if (!sameSet(nv, tv)) return -1;                       // V1 ≠ V2, 50 ≠ none
  const ng = garments(n), tg = garments(t);
  if (ng.size && tg.size && !sameSet(ng, tg)) return -1; // hoodie ≠ sweatshirt
  const tset = new Set(t);
  const hit = n.filter((w) => tset.has(w)).length;
  const recall = n.length ? hit / n.length : 0;          // name words found in title
  const precision = t.length ? hit / t.length : 0;       // title words that are in name
  if (recall < 0.75 || precision < 0.6) return -1;
  return Math.round((recall * 0.6 + precision * 0.4) * 100);
}

function imagesOf(h: any): string[] {
  const arr = Array.isArray(h?.images) ? h.images : [];
  const sorted = [...arr].sort((a, b) =>
    (b?.is_featured ? 1 : 0) - (a?.is_featured ? 1 : 0) ||
    (Number(b?.priority_order) || 0) - (Number(a?.priority_order) || 0));
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = (u: unknown) => { const s = String(u || ""); if (/^https?:\/\//.test(s) && !seen.has(s)) { seen.add(s); urls.push(s); } };
  for (const im of sorted) push(im?.image || im?.shopify_cdn_image);
  push(h?.imageUrl); push(h?.featuredImage); push(h?.shopifyCdnImage); push(h?.thumbnail);
  return urls;
}

async function lookup(name: string): Promise<{ urls: string[]; title: string | null; score: number; top?: string[] }> {
  try {
    const r = await fetch("https://api.culture-circle.com/meilisearch/global/search/", {
      method: "POST",
      headers: { "content-type": "application/json", "x-market": "IN" },
      body: JSON.stringify({ q: name, limit: 20 }),
    });
    if (!r.ok) return { urls: [], title: null, score: -1 };
    const j = await r.json();
    let best: any = null, bestScore = -1;
    for (const h of j.hits || []) {
      const sc = score(name, String(h?.title || ""));
      if (sc > bestScore) { best = h; bestScore = sc; }
    }
    const top = (j.hits || []).slice(0, 4).map((h: any) => String(h?.title || ""));
    if (!best || bestScore < 0) return { urls: [], title: null, score: -1, top };
    return { urls: imagesOf(best), title: String(best.title || ""), score: bestScore };
  } catch {
    return { urls: [], title: null, score: -1 };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json" } });
  try {
    const body = await req.json().catch(() => ({}));
    const names: string[] = Array.isArray(body?.names) ? body.names : (body?.name ? [body.name] : []);
    const uniq = [...new Set(names.map((n) => String(n || "").trim()).filter(Boolean))].slice(0, 60);
    const images: Record<string, string[]> = {};
    const matches: Record<string, { title: string | null; score: number; top?: string[] }> = {};
    const CHUNK = 8;
    for (let i = 0; i < uniq.length; i += CHUNK) {
      const slice = uniq.slice(i, i + CHUNK);
      const res = await Promise.all(slice.map(lookup));
      slice.forEach((n, k) => { images[n] = res[k].urls; matches[n] = { title: res[k].title, score: res[k].score, top: res[k].top }; });
    }
    return json(body?.debug ? { images, matches } : { images });
  } catch (e) {
    return json({ error: String(e) }, 400);
  }
});
