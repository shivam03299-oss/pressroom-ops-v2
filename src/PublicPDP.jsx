import React, { useEffect, useState, useRef, useCallback } from "react";
import { getCatalogProduct, listCatalogProducts, CATALOG_FAMILIES } from "./supabase.js";
import { applySeo, setJsonLd, SITE_URL } from "./seo.js";
import SiteFooter from "./SiteFooter.jsx";
import SiteNav from "./SiteNav.jsx";

// Product detail page at /catalog/[slug]. Single hero + spec block +
// description + CTA into the signup deeplink. Two-column on desktop,
// stacked on mobile. Hero falls back to a branded placeholder until
// real product photography is supplied via the admin editor.

// PDPs are locked to light mode — only the homepage exposes the theme
// toggle. data-theme is set on <html> without touching localStorage so
// Landing.jsx still restores the user's saved choice on navigation back.
function useForcedLightTheme() {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const html = document.documentElement;
    const prev = html.dataset.theme;
    html.dataset.theme = "light";
    return () => {
      if (prev) html.dataset.theme = prev;
      else delete html.dataset.theme;
    };
  }, []);
}

function familyLabel(id) {
  return (CATALOG_FAMILIES.find(f => f.id === id) || {}).label || id;
}

// ── Size charts ──────────────────────────────────────────────────────
// Flat-laid (garment lying flat) measurements in INCHES, per garment
// type. Columns match how the body measures: shoulder (seam→seam),
// chest (pit→pit × 2 is the full chest; here it's the flat half-chest
// convention shown to customers), body length (shoulder seam → hem).
// cm = inches × 2.54. Add more entries keyed by type and map products
// to them in sizeChartFor().
// Shared body chart (Shoulder / Chest / Body Length). Same block for polo
// sweatshirts, hoodies, oversized tees, waffle tees and layered tees — the
// per-garment fit word in the note comes from the product's own `fit`.
const GARMENT_CHART = {
  cols: ["Shoulder", "Chest", "Body Length"],
  rows: [
    { size: "XS",  vals: [22.5, 42, 26] },
    { size: "S",   vals: [23,   44, 27] },
    { size: "M",   vals: [23.5, 46, 28] },
    { size: "L",   vals: [24.5, 48, 29] },
    { size: "XL",  vals: [25.5, 46, 30] },
    { size: "2XL", vals: [27,   50, 31] },
  ],
};

// Ringer tees — a regular, true-to-size fit with its own measurement set
// (carries its own note, so no "size down" line).
const RINGER_CHART = {
  note: "garment laid flat. Ringer tees are a regular, true-to-size fit.",
  cols: ["Chest", "Shoulder", "Full Length", "Bottom", "Sleeve Length", "Sleeve Open"],
  rows: [
    { size: "XS",  vals: [33, 14, 25,   35, 7.5, 10.5] },
    { size: "S",   vals: [35, 15, 25.5, 37, 8,   10.5] },
    { size: "M",   vals: [37, 16, 26.5, 39, 8.5, 11]   },
    { size: "L",   vals: [39, 17, 27.5, 41, 9,   11.5] },
    { size: "XL",  vals: [41, 18, 28.5, 43, 9.5, 12]   },
    { size: "XXL", vals: [43, 19, 29.5, 45, 10,  12.5] },
  ],
};

// Button shirts — classic relaxed fit; adds a Sleeve column.
const SHIRT_CHART = {
  note: "flat-laid garment, classic relaxed fit.",
  cols: ["Shoulder", "Chest", "Body Length", "Sleeve"],
  rows: [
    { size: "XS",  vals: [17,   42, 27,   23] },
    { size: "S",   vals: [18,   44, 27.5, 24] },
    { size: "M",   vals: [18.5, 46, 28.5, 25] },
    { size: "L",   vals: [19,   48, 29.5, 26] },
    { size: "XL",  vals: [20,   50, 30,   27] },
    { size: "2XL", vals: [20.5, 52, 31,   28] },
  ],
};

const MEASURE_GUIDE = [
  ["Chest / Bust", "measure around the fullest part, keeping the tape level."],
  ["Length",       "top of shoulder seam straight down to hem."],
  ["Sleeve",       "shoulder seam to sleeve cuff."],
  ["Shoulder",     "seam to seam across the back."],
  ["Waist / Hip / Thigh", "measure horizontally around the body, snug but not tight."],
];

// Returns the size chart for a product, or null if none applies.
function sizeChartFor(product) {
  if (!product) return null;
  const name = (product.name || "").toLowerCase();
  const fam  = (product.family || "").toLowerCase();
  if (fam === "shirt") return SHIRT_CHART;            // button shirts
  if (/ringer/.test(name)) return RINGER_CHART;       // ringer tees
  if (/polo\s*sweatshirt|hood(ie|y)|oversized\s*t-?shirt|waffle|layered/.test(name))
    return GARMENT_CHART;                             // polos, hoodies, oversized/waffle/layered tees
  return null;
}

// Full-width size-chart block: intro note + inches/CM-toggleable table
// + how-to-measure guide. Mirrors the look of the spec blocks above.
function SizeChart({ chart, fit }) {
  const [unit, setUnit] = useState("in"); // "in" | "cm"
  const fmt = (v) => unit === "cm"
    ? `${(Math.round(v * 2.54 * 10) / 10).toLocaleString("en-IN")}`
    : `${v}`;
  const fitTxt = fit ? `, ${fit.toLowerCase()}` : "";
  return (
    <section className="pdp-sizechart" aria-labelledby="pdp-sc-h">
      <div className="pdp-sizechart-inner">
        <div className="pdp-sc-top">
          <p className="pdp-sc-note" id="pdp-sc-h">
            Measurements in {unit === "cm" ? "centimetres" : "inches"} — {chart.note || `flat-laid garment${fitTxt}. For a regular fit, size down.`}
          </p>
          <div className="pdp-sc-toggle" role="group" aria-label="Units">
            <button type="button" className={unit === "in" ? "on" : ""} onClick={() => setUnit("in")}>IN</button>
            <button type="button" className={unit === "cm" ? "on" : ""} onClick={() => setUnit("cm")}>CM</button>
          </div>
        </div>

        <div className="pdp-sc-table-wrap">
          <table className="pdp-sc-table">
            <thead>
              <tr>
                <th>Size</th>
                {chart.cols.map(c => <th key={c}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {chart.rows.map(r => (
                <tr key={r.size}>
                  <td className="pdp-sc-size">{r.size}</td>
                  {r.vals.map((v, i) => <td key={i}>{fmt(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pdp-sc-guide">
          <div className="pdp-sc-guide-h">HOW TO MEASURE</div>
          {MEASURE_GUIDE.map(([k, v]) => (
            <p key={k}><strong>{k}</strong> — {v}</p>
          ))}
        </div>
      </div>
    </section>
  );
}

// Hover-zoom magnifier for the PDP hero image. Desktop: hover to zoom
// 2.3x, cursor position controls the transform-origin so the area under
// the pointer is what's magnified. Touch / no-hover devices: tap to
// toggle a centred zoom (because hover-follow doesn't translate to
// touch). prefers-reduced-motion: keeps the zoom but kills the spring.
function HeroZoom({ src, alt, flip = false, bg }) {
  const frameRef = useRef(null);
  const imgRef   = useRef(null);
  const [zoomed, setZoomed] = useState(false); // touch state only
  const isTouch = typeof window !== "undefined" &&
    window.matchMedia && window.matchMedia("(hover: none)").matches;

  // Apply the transform directly via DOM for buttery smoothness — going
  // through setState on every mousemove triggers a re-render and creates
  // visible jitter on lower-end machines.
  const applyTransform = useCallback((xPct, yPct, scale) => {
    if (!imgRef.current) return;
    imgRef.current.style.transformOrigin = `${xPct}% ${yPct}%`;
    // Mirror the R-sleeve view by negating the X scale (composes with zoom).
    imgRef.current.style.transform = `scale(${flip ? -scale : scale}, ${scale})`;
  }, [flip]);

  const onMove = useCallback((e) => {
    if (isTouch || !frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width)  * 100;
    const y = ((e.clientY - rect.top)  / rect.height) * 100;
    applyTransform(
      Math.max(0, Math.min(100, x)),
      Math.max(0, Math.min(100, y)),
      2.3
    );
  }, [applyTransform, isTouch]);

  const onLeave = useCallback(() => {
    if (isTouch) return;
    applyTransform(50, 50, 1);
  }, [applyTransform, isTouch]);

  const onTap = useCallback(() => {
    if (!isTouch) return;
    setZoomed(z => {
      const next = !z;
      applyTransform(50, 50, next ? 2.0 : 1);
      return next;
    });
  }, [applyTransform, isTouch]);

  // Reset zoom whenever the active image changes — feels weird to swap
  // images mid-zoom.
  useEffect(() => {
    applyTransform(50, 50, 1);
    setZoomed(false);
  }, [src, applyTransform]);

  return (
    <div
      ref={frameRef}
      className={`pdp-hero-frame pdp-hero-zoom ${zoomed ? "is-zoomed" : ""} ${isTouch ? "is-touch" : ""}`}
      style={bg ? { background: bg } : undefined}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onClick={onTap}
    >
      <img
        ref={imgRef}
        key={src}
        className="pdp-hero-img"
        src={src}
        alt={alt}
      />
      <span className="pdp-zoom-hint" aria-hidden>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="7"/>
          <line x1="16.5" y1="16.5" x2="21" y2="21"/>
          <line x1="11" y1="8" x2="11" y2="14"/>
          <line x1="8" y1="11" x2="14" y2="11"/>
        </svg>
        <span>{isTouch ? "Tap to zoom" : "Hover to zoom"}</span>
      </span>
    </div>
  );
}

function PlaceholderHero({ family }) {
  return (
    <div className="pdp-placeholder" aria-label="photo coming soon">
      <div className="pdp-placeholder-mark">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2"/>
          <circle cx="9" cy="9" r="1.5"/>
          <path d="M21 15l-5-5L5 21"/>
        </svg>
      </div>
      <div className="pdp-placeholder-label">PHOTO COMING SOON</div>
      <div className="pdp-placeholder-sub">{(family || "").toUpperCase()}</div>
    </div>
  );
}

export default function PublicPDP({ slug }) {
  useForcedLightTheme();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [activeColor, setActiveColor] = useState(0);
  const [activeSize,  setActiveSize]  = useState(null);
  const [activeImage, setActiveImage] = useState(0);
  const [related,     setRelated]     = useState([]);
  const [menuOpen,    setMenuOpen]    = useState(false);
  const [chartOpen,   setChartOpen]   = useState(false);

  // Mobile drawer: Escape to close, lock body scroll while open.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  useEffect(() => {
    let alive = true;
    getCatalogProduct(slug)
      .then(p => {
        if (!alive) return;
        if (!p) { setError("Product not found."); setLoading(false); return; }
        setProduct(p);
        // Default to an in-stock size (skip sizes tracked as 0 in size_stock).
        {
          const stk = p.size_stock || {};
          const inStock = (p.sizes || []).filter(s => !(Object.prototype.hasOwnProperty.call(stk, s) && Number(stk[s]) <= 0));
          const pool = inStock.length ? inStock : (p.sizes || []);
          setActiveSize(pool[Math.floor(pool.length / 2)] || null);
        }
        setActiveImage(0);
        setLoading(false);
      })
      .catch(e => { if (alive) { setError(e.message || String(e)); setLoading(false); } });
    return () => { alive = false; };
  }, [slug]);

  // "You may also like" — pull all published products, drop the one
  // currently on screen, prefer items from the same family, then top
  // up with any others until we have 4. Runs independently of the
  // main product fetch so the section can fill in even on a slow PDP.
  useEffect(() => {
    if (!product) return;
    let alive = true;
    listCatalogProducts()
      .then(all => {
        if (!alive) return;
        const pool = all.filter(p => p.slug !== product.slug);
        const sameFamily = pool.filter(p => p.family === product.family);
        const others     = pool.filter(p => p.family !== product.family);
        setRelated([...sameFamily, ...others].slice(0, 4));
      })
      .catch(() => { /* non-fatal — section just stays empty */ });
    return () => { alive = false; };
  }, [product]);

  // Build a single flat list of every image to render in the gallery.
  // hero_image comes first, then any extra shots stored in the `images`
  // JSONB column. De-dupe in case a back-shot accidentally got saved as
  // the hero too.
  const gallery = React.useMemo(() => {
    if (!product) return [];
    const seen = new Set();
    const list = [];
    const add = (url, flip = false) => { if (url && (flip || !seen.has(url))) { seen.add(url); list.push({ url, flip }); } };
    add(product.hero_image);
    if (Array.isArray(product.images)) product.images.forEach(u => add(u));
    // Sleeve side-profile shots — the left view plus its mirror for the right.
    if (product.sleeve_image) { add(product.sleeve_image); add(product.sleeve_image, true); }
    return list;
  }, [product]);

  // Pale garments (pure white, light blue/pink striped shirts) are near-
  // invisible on the default light gallery card, so they get a dark card
  // instead — which also echoes the original on-black product photography.
  // Ivory / cream read fine on the default off-white card, so they keep it.
  const galleryBg = (product && /^\s*(white|blue|pink)\b/i.test(product.name || ""))
    ? "#2c2c2e" : undefined;

  // Set <title> + meta description for shareability / SEO. We're not
  // prerendering yet, but Google does JS-render SPAs eventually and
  // social cards rely on at least the title being right on share-time.
  useEffect(() => {
    if (!product) return;
    const title = `${product.name} — Premium Blank for DTF & Embroidery | Aviva International`;
    const desc = (product.description && product.description.trim())
      ? product.description.trim().slice(0, 158)
      : `${product.name} — a premium blank from Aviva International, ready for in-house DTF printing & embroidery. Zero MOQ, pan-India shipping${product.starting_price ? `. From ₹${product.starting_price}` : ""}.`;
    const imgs = [product.hero_image, ...(Array.isArray(product.images) ? product.images : [])].filter(Boolean);
    applySeo({ title, description: desc, path: `/catalog/${product.slug}`, image: imgs[0], type: "product" });
    setJsonLd("ld-product", {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      image: imgs,
      description: desc,
      brand: { "@type": "Brand", name: "Aviva International" },
      ...(product.starting_price ? {
        offers: {
          "@type": "Offer",
          priceCurrency: "INR",
          price: String(product.starting_price),
          availability: product.sold_out ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
          url: `${SITE_URL}/catalog/${product.slug}`,
        },
      } : {}),
    });
  }, [product]);

  const navHeader = <SiteNav />;

  if (loading) {
    return (<div className="pdp"><style>{PDP_CSS}</style>{navHeader}<div className="pdp-state">Loading…</div></div>);
  }
  if (error) {
    return (
      <div className="pdp">
        <style>{PDP_CSS}</style>
        {navHeader}
        <div className="pdp-state pdp-state-err">
          <h2>Couldn’t load this product</h2>
          <p>{error}</p>
          <a href="/catalog" className="pdp-cta-link">← Back to catalogue</a>
        </div>
      </div>
    );
  }

  const colors = product.colors || [];
  const sizes  = product.sizes  || [];
  const sizeStock = product.size_stock || {};
  // Out of stock only when the size is explicitly tracked (a key) and <= 0.
  const isSizeOOS = (s) => Object.prototype.hasOwnProperty.call(sizeStock, s) && Number(sizeStock[s]) <= 0;
  const sizeChart = sizeChartFor(product);

  return (
    <div className="pdp">
      <style>{PDP_CSS}</style>
      {navHeader}

      <nav className="pdp-crumbs" aria-label="breadcrumb">
        <div className="pdp-crumbs-inner">
          <a href="/">Aviva</a>
          <span>›</span>
          <a href="/catalog">Catalogue</a>
          <span>›</span>
          <a href={`/catalog?family=${product.family}`}>{familyLabel(product.family)}</a>
          <span>›</span>
          <span className="pdp-crumbs-current">{product.name}</span>
        </div>
      </nav>

      <main className="pdp-wrap">
        {/* Hero gallery — front shot (hero_image) + any extra shots
            stored on the row's `images` array, with a thumb rail to
            switch between them. Falls back to the branded placeholder
            when there's no real photography yet. */}
        <section className="pdp-gallery">
          {gallery.length === 0 ? (
            <PlaceholderHero family={product.family} />
          ) : (
            <>
              <HeroZoom
                src={(gallery[activeImage] || gallery[0]).url}
                flip={(gallery[activeImage] || gallery[0]).flip}
                bg={galleryBg}
                alt={`${product.name} — view ${activeImage + 1}`}
              />
              {gallery.length > 1 && (
                <div className="pdp-thumbs" role="tablist" aria-label="Product images">
                  {gallery.map((g, i) => (
                    <button
                      key={i}
                      type="button"
                      role="tab"
                      aria-selected={i === activeImage}
                      className={`pdp-thumb ${i === activeImage ? "is-active" : ""}`}
                      style={galleryBg ? { background: galleryBg } : undefined}
                      onClick={() => setActiveImage(i)}
                    >
                      <img src={g.url} alt="" loading="lazy" style={g.flip ? { transform: "scaleX(-1)" } : undefined} />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* Info column */}
        <section className="pdp-info">
          <div className="pdp-eyebrow">
            {familyLabel(product.family).toUpperCase()}
            {product.gsm && <> · <span className="pdp-eyebrow-gsm">{product.gsm} GSM</span></>}
          </div>
          <h1 className="pdp-h">{product.name}</h1>

          {product.sold_out && (
            <div style={{ display: "inline-block", marginTop: 8, background: "#111", color: "#fff", fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", padding: "5px 11px", borderRadius: 6 }}>
              SOLD OUT · CURRENTLY UNAVAILABLE
            </div>
          )}

          <div className="pdp-price-row">
            {product.starting_price == null ? (
              <span className="pdp-price-tba">PRICING ON REQUEST</span>
            ) : (
              <>
                <span className="pdp-price">₹{Number(product.starting_price).toLocaleString("en-IN")}</span>
                <span className="pdp-price-lbl">starting price · per piece</span>
              </>
            )}
          </div>

          {colors.length > 0 && (
            <div className="pdp-block">
              <div className="pdp-block-head">
                COLOUR <span className="pdp-block-sub">{colors[activeColor]?.name}</span>
              </div>
              <div className="pdp-swatches" role="radiogroup" aria-label="Colour">
                {colors.map((c, i) => (
                  <button
                    key={i}
                    role="radio"
                    aria-checked={i === activeColor}
                    aria-label={c.name}
                    className={`pdp-swatch ${i === activeColor ? "on" : ""}`}
                    style={{ background: c.hex }}
                    title={c.name}
                    onClick={() => setActiveColor(i)}
                  />
                ))}
              </div>
            </div>
          )}

          {sizes.length > 0 && (
            <div className="pdp-block">
              <div className="pdp-block-head pdp-block-head--row">
                <span>SIZE</span>
                {sizeChart && (
                  <button type="button" className="pdp-sc-open" onClick={() => setChartOpen(true)}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="10" rx="1.5"/><path d="M7 7v4M12 7v5M17 7v4"/></svg>
                    Size chart
                  </button>
                )}
              </div>
              <div className="pdp-sizes" role="radiogroup" aria-label="Size">
                {sizes.map(s => {
                  const oos = isSizeOOS(s);
                  return (
                    <button
                      key={s}
                      role="radio"
                      aria-checked={s === activeSize}
                      aria-disabled={oos}
                      disabled={oos}
                      title={oos ? "Out of stock" : undefined}
                      className={`pdp-size ${s === activeSize ? "on" : ""} ${oos ? "oos" : ""}`}
                      onClick={() => !oos && setActiveSize(s)}
                    >{s}</button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pdp-block">
            <div className="pdp-block-head">SPECIFICATION</div>
            <dl className="pdp-spec">
              {product.gsm && (<><dt>Weight</dt><dd>{product.gsm} GSM</dd></>)}
              {product.fabric && (<><dt>Fabric</dt><dd>{product.fabric}</dd></>)}
              {product.fit && (<><dt>Fit</dt><dd>{product.fit[0].toUpperCase() + product.fit.slice(1)}</dd></>)}
              <dt>MOQ</dt><dd>1 piece</dd>
            </dl>
          </div>

          {product.description && (
            <div className="pdp-block">
              <div className="pdp-block-head">ABOUT THIS BLANK</div>
              <p className="pdp-desc">{product.description}</p>
            </div>
          )}

          <div className="pdp-cta-row">
            {/* "Talk to us" deep-links into our WhatsApp with the product
                name pre-filled so the conversation has context from the
                first message. Number matches the one used in the
                landing footer + portal auth-help copy. */}
            <a
              href={`https://wa.me/919821791779?text=${encodeURIComponent(`Hey, can I know more about your brand? (Interested in: ${product.name})`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="pdp-cta"
            >
              Talk to us
            </a>
          </div>

          <div className="pdp-trust">
            Zero MOQ · DTF in-house · Same-day dispatch on orders by 2pm.
          </div>
        </section>
      </main>

      {sizeChart && <SizeChart chart={sizeChart} fit={product.fit} />}

      {chartOpen && sizeChart && (
        <div className="pdp-scm-backdrop" onClick={() => setChartOpen(false)} role="dialog" aria-modal="true" aria-label="Size chart">
          <div className="pdp-scm" onClick={e => e.stopPropagation()}>
            <div className="pdp-scm-head">
              <span className="pdp-scm-title">Size Chart</span>
              <button type="button" className="pdp-scm-x" onClick={() => setChartOpen(false)} aria-label="Close">✕</button>
            </div>
            <div className="pdp-scm-body">
              <SizeChart chart={sizeChart} fit={product.fit} />
            </div>
          </div>
        </div>
      )}

      {related.length > 0 && (
        <section className="pdp-related" aria-labelledby="pdp-related-h">
          <div className="pdp-related-inner">
            <div className="pdp-related-head">
              <div className="pdp-related-eyebrow">YOU MAY ALSO LIKE</div>
              <h2 id="pdp-related-h" className="pdp-related-h">Customers also picked</h2>
            </div>
            <div className="pdp-related-grid">
              {related.map(p => (
                <a
                  key={p.slug}
                  href={`/catalog/${p.slug}`}
                  className="pdp-related-card"
                  aria-label={p.name}
                >
                  <div className="pdp-related-frame">
                    {p.hero_image ? (
                      <img
                        className="pdp-related-img"
                        src={p.hero_image}
                        alt={p.name}
                        loading="lazy"
                      />
                    ) : (
                      <PlaceholderHero family={p.family} />
                    )}
                  </div>
                  <div className="pdp-related-body">
                    <div className="pdp-related-meta">
                      <span className="pdp-related-family">{familyLabel(p.family).toUpperCase()}</span>
                      {p.gsm ? <span className="pdp-related-gsm"> · {p.gsm} GSM</span> : null}
                    </div>
                    <div className="pdp-related-name">{p.name}</div>
                    <div className="pdp-related-price">
                      {p.starting_price == null
                        ? "PRICING ON REQUEST"
                        : <>₹{Number(p.starting_price).toLocaleString("en-IN")}<span className="pdp-related-price-sub"> · starting</span></>}
                    </div>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      <SiteFooter />
    </div>
  );
}

const PDP_CSS = `
/* Self-contained light-mode tokens for /catalog/<slug> PDPs. Mirrors
   Landing's light-mode block but lives here so PDPs render correctly
   on direct/refresh navigation when Landing's CSS isn't mounted. The
   PDP is locked to light mode via useForcedLightTheme(). */
:root {
  --lp-bg:           #ffffff;
  --lp-bg-elev:      #ffffff;
  --lp-bg-card:      #ffffff;
  --lp-bg-deepest:   #eef0f5;
  --lp-text:         #3a4150;
  --lp-text-strong:  #0b0e16;
  --lp-text-dim:     #555d6c;
  --lp-text-muted:   #868d9c;
  --lp-border:       #e6e9f1;
  --lp-border-hover: #d2d8e6;
  --lp-accent:       #2c5cff;
  --lp-accent-ink:   #ffffff;
  --lp-accent-glow:  rgba(44, 92, 255, 0.30);
  --lp-accent-soft:  rgba(44, 92, 255, 0.08);
  --lp-err:          #E11D48;
  --lp-shadow:       0 14px 38px rgba(13, 22, 60, 0.10);
  color-scheme: light;
}
html, body { background: var(--lp-bg) !important; color: var(--lp-text); }

.pdp {
  background: var(--lp-bg);
  color: var(--lp-text);
  min-height: 100vh;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.pdp * { box-sizing: border-box; }
.pdp a { color: inherit; text-decoration: none; }

/* ─── Nav (shared shape with catalog index, slightly slimmer) ─── */
.pdp-nav {
  position: sticky; top: 0; z-index: 50;
  background: color-mix(in srgb, var(--lp-bg) 88%, transparent);
  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--lp-border);
}
.pdp-nav-inner {
  max-width: 1240px; margin: 0 auto;
  padding: 14px 28px;
  display: flex; align-items: center; gap: 28px;
}
.pdp-brand { display: inline-flex; align-items: center; flex-shrink: 0; }
.pdp-brand-logo {
  height: 48px; width: auto; display: block;
  object-fit: contain;
  filter: drop-shadow(0 2px 8px rgba(0,0,0,0.35));
}
:root[data-theme="light"] .pdp-brand-logo {
  filter: drop-shadow(0 2px 6px rgba(0,0,0,0.12));
}
.pdp-nav-links { display: flex; gap: 24px; margin-left: auto; font-size: 12px; letter-spacing: 0.06em; }
.pdp-nav-links a { color: var(--lp-text-dim); transition: color 0.15s; }
.pdp-nav-links a:hover { color: var(--lp-text-strong); }
.pdp-nav-right { display: flex; gap: 10px; align-items: center; }
.pdp-nav-ghost, .pdp-nav-filled {
  font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 700;
  padding: 9px 14px; border-radius: 999px; white-space: nowrap;
  transition: all 0.15s;
}
.pdp-nav-ghost { border: 1px solid var(--lp-border); color: var(--lp-text); }
.pdp-nav-ghost:hover { border-color: var(--lp-text-strong); color: var(--lp-text-strong); }
a.pdp-nav-filled {
  background: var(--lp-accent); color: var(--lp-accent-ink);
  border: 1px solid var(--lp-accent);
  box-shadow: 0 6px 20px var(--lp-accent-glow);
}
a.pdp-nav-filled:hover { transform: translateY(-1px); box-shadow: 0 10px 28px var(--lp-accent-glow); }

/* ── Hamburger (mobile only) ── */
.pdp-burger {
  display: none;
  width: 38px; height: 38px;
  border-radius: 10px;
  border: 1px solid var(--lp-border);
  background: transparent;
  cursor: pointer;
  align-items: center; justify-content: center;
  flex-direction: column; gap: 4px;
  padding: 0;
}
.pdp-burger span {
  display: block; width: 18px; height: 2px;
  background: var(--lp-text-strong);
  border-radius: 2px;
}
.pdp-burger:hover { border-color: var(--lp-text-strong); }

/* ── Drawer ── */
.pdp-drawer-backdrop {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.45);
  opacity: 0; pointer-events: none;
  transition: opacity 0.22s ease-out;
  z-index: 90;
}
.pdp-drawer-backdrop.is-open { opacity: 1; pointer-events: auto; }
.pdp-drawer {
  position: fixed; top: 0; left: 0; bottom: 0;
  width: min(86vw, 360px);
  background: var(--lp-bg);
  border-right: 1px solid var(--lp-border);
  transform: translateX(-102%);
  transition: transform 0.26s cubic-bezier(.4,0,.2,1);
  z-index: 100;
  display: flex; flex-direction: column;
  padding: 18px 22px 22px;
  box-shadow: 18px 0 50px rgba(0,0,0,0.18);
}
.pdp-drawer.is-open { transform: translateX(0); }
.pdp-drawer-head {
  display: flex; align-items: center; justify-content: space-between;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--lp-border);
}
.pdp-drawer-eyebrow {
  font-size: 11px; letter-spacing: 0.16em; font-weight: 700;
  color: var(--lp-text-dim);
}
.pdp-drawer-close {
  width: 36px; height: 36px; border-radius: 10px;
  border: 1px solid var(--lp-border);
  background: transparent;
  color: var(--lp-text-strong);
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer;
}
.pdp-drawer-close:hover { border-color: var(--lp-text-strong); }
.pdp-drawer-links {
  display: flex; flex-direction: column;
  padding: 14px 0 6px;
}
.pdp-drawer-links a {
  font-size: 17px; font-weight: 700;
  color: var(--lp-text-strong);
  padding: 12px 0;
  border-bottom: 1px solid var(--lp-border);
  text-decoration: none;
}
.pdp-drawer-links a:hover { color: var(--lp-text); }
.pdp-drawer-foot {
  margin-top: auto;
  display: flex; flex-direction: column; gap: 10px;
  padding-top: 16px;
}
a.pdp-drawer-cta {
  display: block;
  background: var(--lp-accent); color: var(--lp-accent-ink);
  text-align: center;
  font-size: 13px; font-weight: 800; letter-spacing: 0.10em;
  text-transform: uppercase;
  padding: 14px 18px; border-radius: 999px;
  text-decoration: none;
  box-shadow: 0 8px 22px var(--lp-accent-glow);
}
.pdp-drawer-reach {
  text-align: center;
  font-size: 12.5px; font-weight: 700;
  color: var(--lp-text-dim);
  padding: 8px 0 4px;
  text-decoration: none;
}
.pdp-drawer-reach:hover { color: var(--lp-text-strong); }

/* ─── Breadcrumbs ─── */
.pdp-crumbs {
  border-bottom: 1px solid var(--lp-border);
  background: var(--lp-bg-deepest);
}
.pdp-crumbs-inner {
  max-width: 1240px; margin: 0 auto;
  padding: 14px 28px;
  font-size: 11px; letter-spacing: 0.06em;
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  color: var(--lp-text-muted);
}
.pdp-crumbs a { transition: color 0.15s; }
.pdp-crumbs a:hover { color: var(--lp-text-strong); }
.pdp-crumbs-current { color: var(--lp-text); font-weight: 600; }

/* ─── Main two-column layout ─── */
.pdp-wrap {
  max-width: 1240px; margin: 0 auto;
  padding: 36px 28px 60px;
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 48px;
}
.pdp-gallery {
  position: sticky; top: 80px;
  align-self: start;
  display: flex; flex-direction: column; gap: 14px;
}
.pdp-hero-frame {
  width: 100%; aspect-ratio: 1 / 1;
  border-radius: 14px;
  overflow: hidden;
  background: var(--lp-bg-deepest);
  position: relative;
}
/* Magnifier wiring: the image scales up on hover and follows the cursor
   via inline transform-origin set by HeroZoom's onMouseMove. We override
   the fade-in keyframe transform for this variant so it doesn't fight
   the live scale, and crank cursor + transition. */
.pdp-hero-zoom {
  cursor: zoom-in;
}
.pdp-hero-zoom.is-zoomed,
.pdp-hero-zoom.is-touch { cursor: zoom-out; }
.pdp-hero-zoom .pdp-hero-img {
  /* No fade-in animation here — the scale transform is being driven
     live by the cursor handler and any keyframe would compete with it. */
  animation: none;
  transition: transform 240ms cubic-bezier(.2,.6,.2,1),
              transform-origin 0ms;
  will-change: transform;
}
/* Hovering: tighten the easing so the scale follows the cursor almost
   instantly, otherwise the zoom feels laggy. */
.pdp-hero-zoom:hover .pdp-hero-img,
.pdp-hero-zoom.is-zoomed .pdp-hero-img {
  transition: transform 90ms linear;
}

/* Small "zoom" hint chip in the top-right corner of the frame. Fades
   out once the user starts zooming so it doesn't sit on top of the
   product. */
.pdp-zoom-hint {
  position: absolute;
  top: 12px; right: 12px;
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(10,10,10,0.78);
  color: #efefef;
  font-size: 11px; font-weight: 700; letter-spacing: 0.08em;
  text-transform: uppercase;
  pointer-events: none;
  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
  opacity: 1;
  transition: opacity 0.18s;
  z-index: 2;
}
.pdp-hero-zoom:hover .pdp-zoom-hint,
.pdp-hero-zoom.is-zoomed .pdp-zoom-hint { opacity: 0; }

.pdp-hero-img {
  width: 100%; height: 100%;
  object-fit: cover;
  display: block;
  /* fade in when the active thumb changes — only applies when not
     inside a .pdp-hero-zoom (the rule above kills the animation there) */
  animation: pdp-fade 220ms ease-out;
}
@keyframes pdp-fade {
  from { opacity: 0; transform: scale(1.01); }
  to   { opacity: 1; transform: scale(1);    }
}

/* Respect users with reduced-motion preference — skip the smooth
   easing on the zoom so motion is instant instead of animated. */
@media (prefers-reduced-motion: reduce) {
  .pdp-hero-zoom .pdp-hero-img,
  .pdp-hero-zoom:hover .pdp-hero-img,
  .pdp-hero-zoom.is-zoomed .pdp-hero-img {
    transition: none;
  }
}
/* Thumbnail rail: horizontal strip under the hero. Wraps on narrow
   columns so tall PDPs don't introduce horizontal scroll on tablet. */
.pdp-thumbs {
  display: flex; flex-wrap: wrap; gap: 10px;
}
.pdp-thumb {
  width: 72px; height: 72px;
  padding: 0;
  border-radius: 10px;
  overflow: hidden;
  background: var(--lp-bg-deepest);
  border: 1.5px solid transparent;
  cursor: pointer;
  transition: border-color 0.15s, transform 0.15s;
}
.pdp-thumb img {
  width: 100%; height: 100%;
  object-fit: cover;
  display: block;
}
.pdp-thumb:hover { transform: translateY(-1px); border-color: var(--lp-border-hover); }
.pdp-thumb.is-active {
  border-color: var(--lp-text-strong);
}

/* ─── Placeholder (PDP-scale) ─── */
.pdp-placeholder {
  position: relative;
  width: 100%; aspect-ratio: 1 / 1;
  background: linear-gradient(135deg, var(--lp-bg-deepest), var(--lp-bg-card));
  border-radius: 14px;
  border: 1px solid var(--lp-border);
  overflow: hidden;
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 14px;
}
.pdp-placeholder::before {
  content: ""; position: absolute; inset: 0;
  background-image: repeating-linear-gradient(45deg,
    transparent 0, transparent 32px,
    var(--lp-accent-soft) 32px, var(--lp-accent-soft) 33px);
  opacity: 0.55;
  pointer-events: none;
}
.pdp-placeholder-mark {
  width: 70px; height: 70px; border-radius: 16px;
  background: var(--lp-bg-card);
  border: 1px solid var(--lp-border);
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--lp-text-dim);
  position: relative;
}
.pdp-placeholder-label {
  font-size: 12px; letter-spacing: 0.20em; font-weight: 800;
  color: var(--lp-text-dim);
  position: relative;
}
.pdp-placeholder-sub {
  font-size: 10px; letter-spacing: 0.18em; font-weight: 700;
  color: var(--lp-text-muted);
  position: relative;
}

/* ─── Info column ─── */
.pdp-info { display: flex; flex-direction: column; gap: 22px; }
.pdp-eyebrow {
  font-size: 10px; letter-spacing: 0.20em; font-weight: 700;
  color: var(--lp-text-muted);
}
.pdp-eyebrow-gsm { color: var(--lp-text); }
.pdp-h {
  font-size: clamp(26px, 3.4vw, 38px); line-height: 1.1;
  font-weight: 900; letter-spacing: -0.01em;
  color: var(--lp-text-strong);
  margin: 0;
}
.pdp-price-row {
  display: flex; align-items: baseline; gap: 12px;
  padding: 14px 0 4px;
  border-bottom: 1px solid var(--lp-border);
}
.pdp-price {
  font-size: 28px; font-weight: 900;
  color: var(--lp-text-strong);
  letter-spacing: -0.01em;
}
.pdp-price-lbl {
  font-size: 10px; letter-spacing: 0.14em; font-weight: 700;
  text-transform: uppercase; color: var(--lp-text-muted);
}
.pdp-price-tba {
  font-size: 12px; letter-spacing: 0.16em; font-weight: 800;
  text-transform: uppercase; color: var(--lp-text-dim);
  padding: 6px 0;
}

/* ─── Spec / option blocks ─── */
.pdp-block { display: flex; flex-direction: column; gap: 10px; }
.pdp-block-head {
  font-size: 10px; letter-spacing: 0.18em; font-weight: 800;
  color: var(--lp-text-muted);
}
.pdp-block-head--row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
/* "Size chart" trigger next to the SIZE label */
.pdp-sc-open {
  display: inline-flex; align-items: center; gap: 6px;
  font: inherit; font-size: 11px; font-weight: 700; letter-spacing: 0.04em;
  text-transform: none; color: var(--lp-text-strong);
  background: transparent; border: 1px solid var(--lp-border);
  border-radius: 999px; padding: 5px 12px; cursor: pointer;
  transition: border-color .15s, background .15s;
}
.pdp-sc-open:hover { border-color: var(--lp-text-strong); background: var(--lp-bg-soft, #fafafa); }
.pdp-sc-open svg { opacity: .8; }

/* Size-chart modal */
.pdp-scm-backdrop {
  position: fixed; inset: 0; z-index: 1000;
  background: rgba(10,10,12,.55); backdrop-filter: blur(2px);
  display: flex; align-items: center; justify-content: center; padding: 20px;
  animation: pdp-scm-fade .15s ease;
}
@keyframes pdp-scm-fade { from { opacity: 0; } to { opacity: 1; } }
.pdp-scm {
  background: var(--lp-bg); color: var(--lp-text);
  width: 100%; max-width: 680px; max-height: 88vh; overflow-y: auto;
  border-radius: 16px; border: 1px solid var(--lp-border);
  box-shadow: 0 24px 60px -24px rgba(0,0,0,.5);
}
.pdp-scm-head {
  position: sticky; top: 0; z-index: 1;
  display: flex; align-items: center; justify-content: space-between;
  padding: 18px 22px; border-bottom: 1px solid var(--lp-border);
  background: var(--lp-bg);
}
.pdp-scm-title { font-size: 17px; font-weight: 800; letter-spacing: -.01em; color: var(--lp-text-strong); }
.pdp-scm-x {
  width: 34px; height: 34px; border-radius: 50%; flex-shrink: 0;
  display: grid; place-items: center; cursor: pointer;
  background: transparent; border: 1px solid var(--lp-border); color: var(--lp-text);
  font-size: 15px; line-height: 1; transition: all .15s;
}
.pdp-scm-x:hover { border-color: var(--lp-text-strong); color: var(--lp-text-strong); }
.pdp-scm-body { padding: 4px 22px 22px; }
/* The chart inside the modal drops its standalone section chrome */
.pdp-scm-body .pdp-sizechart { border-top: none; background: transparent; padding: 0; }
.pdp-scm-body .pdp-sizechart-inner { max-width: none; padding: 16px 0 0; }
.pdp-block-sub {
  font-weight: 600; letter-spacing: 0; text-transform: none;
  font-size: 11px; color: var(--lp-text);
  margin-left: 8px;
}

/* ─── Swatches ─── */
.pdp-swatches { display: flex; gap: 8px; flex-wrap: wrap; }
.pdp-swatch {
  width: 32px; height: 32px; border-radius: 999px;
  border: 1px solid var(--lp-border-hover);
  cursor: pointer; padding: 0;
  transition: transform 0.12s, box-shadow 0.12s;
}
.pdp-swatch:hover { transform: translateY(-1px); }
.pdp-swatch.on {
  box-shadow: 0 0 0 2px var(--lp-bg), 0 0 0 4px var(--lp-text-strong);
}

/* ─── Size pills ─── */
.pdp-sizes { display: flex; gap: 8px; flex-wrap: wrap; }
.pdp-size {
  min-width: 44px;
  padding: 9px 14px; border-radius: 8px;
  border: 1px solid var(--lp-border);
  background: var(--lp-bg-card); color: var(--lp-text);
  font-size: 12px; font-weight: 700; letter-spacing: 0.04em;
  cursor: pointer;
  transition: all 0.12s;
}
.pdp-size:hover { border-color: var(--lp-border-hover); color: var(--lp-text-strong); }
.pdp-size.on {
  background: var(--lp-accent); color: var(--lp-accent-ink);
  border-color: var(--lp-accent);
}
.pdp-size.oos {
  cursor: not-allowed; opacity: 0.45; text-decoration: line-through;
  border-style: dashed; color: var(--lp-text-dim);
  position: relative;
}
.pdp-size.oos:hover { border-color: var(--lp-border); color: var(--lp-text-dim); }

/* ─── Spec list ─── */
.pdp-spec {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 18px;
  margin: 0;
  font-size: 13px;
}
.pdp-spec dt {
  color: var(--lp-text-muted);
  font-size: 11px; letter-spacing: 0.10em; font-weight: 700;
  text-transform: uppercase;
  padding-top: 2px;
}
.pdp-spec dd {
  margin: 0;
  color: var(--lp-text-strong);
}

/* ─── Description ─── */
.pdp-desc {
  font-size: 14px; line-height: 1.65; color: var(--lp-text-dim);
  margin: 0;
}

/* ─── Sticky CTA row ─── */
.pdp-cta-row {
  display: flex; gap: 12px; flex-wrap: wrap;
  margin-top: 6px;
}
a.pdp-cta {
  display: inline-flex; align-items: center;
  background: var(--lp-accent); color: var(--lp-accent-ink);
  font-size: 13px; letter-spacing: 0.08em; font-weight: 800;
  text-transform: uppercase;
  padding: 16px 26px; border-radius: 999px;
  border: 1px solid var(--lp-accent);
  transition: all 0.18s;
  box-shadow: var(--lp-shadow);
}
a.pdp-cta:hover { transform: translateY(-1px); box-shadow: 0 12px 32px var(--lp-accent-glow); }
.pdp-cta-ghost {
  display: inline-flex; align-items: center;
  border: 1.5px solid var(--lp-text-strong); color: var(--lp-text-strong);
  font-size: 13px; letter-spacing: 0.08em; font-weight: 800;
  text-transform: uppercase;
  padding: 14px 22px; border-radius: 999px;
  transition: all 0.15s;
}
.pdp-cta-ghost:hover { background: var(--lp-accent-soft); }

.pdp-trust {
  font-size: 11px; color: var(--lp-text-muted);
  letter-spacing: 0.04em;
  border-top: 1px solid var(--lp-border);
  padding-top: 14px;
}

/* ─── Customers also like ─── */
/* ── Size chart ── */
.pdp-sizechart {
  border-top: 1px solid var(--lp-border);
  background: var(--lp-bg);
  padding: 48px 0 8px;
}
.pdp-sizechart-inner {
  max-width: 1240px; margin: 0 auto; padding: 0 28px;
}
.pdp-sc-top {
  display: flex; align-items: flex-start; justify-content: space-between;
  gap: 20px; margin-bottom: 20px;
}
.pdp-sc-note {
  font-size: 16px; line-height: 1.6; color: var(--lp-text);
  max-width: 62ch; margin: 0;
}
.pdp-sc-toggle {
  flex-shrink: 0; display: inline-flex;
  border: 1px solid var(--lp-border); border-radius: 999px;
  overflow: hidden; background: var(--lp-bg);
}
.pdp-sc-toggle button {
  font: inherit; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
  padding: 8px 16px; border: none; background: transparent;
  color: var(--lp-text-dim); cursor: pointer; transition: all 0.15s;
}
.pdp-sc-toggle button.on { background: #111; color: #fff; }

.pdp-sc-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.pdp-sc-table {
  width: 100%; border-collapse: separate; border-spacing: 0;
  border: 1px solid var(--lp-border); border-radius: 12px; overflow: hidden;
  min-width: 440px;
}
.pdp-sc-table thead th {
  background: #111; color: #fff;
  font-size: 12.5px; font-weight: 700; letter-spacing: 0.14em;
  text-transform: uppercase; text-align: center;
  padding: 16px 18px;
}
.pdp-sc-table thead th:first-child { text-align: left; }
.pdp-sc-table tbody td {
  padding: 18px; text-align: center;
  font-size: 17px; font-weight: 600; color: var(--lp-text-strong);
  border-bottom: 1px solid var(--lp-border);
}
.pdp-sc-table tbody tr:last-child td { border-bottom: none; }
.pdp-sc-table tbody td.pdp-sc-size {
  text-align: left; letter-spacing: 0.06em; font-weight: 800;
}

.pdp-sc-guide {
  margin-top: 20px; padding: 22px 24px;
  border: 1px solid var(--lp-border); border-radius: 12px;
  background: var(--lp-bg-soft, #fafafa);
}
.pdp-sc-guide-h {
  font-size: 12px; font-weight: 800; letter-spacing: 0.16em;
  color: var(--lp-text-dim); margin-bottom: 14px;
}
.pdp-sc-guide p {
  font-size: 15px; line-height: 1.55; color: var(--lp-text);
  margin: 0 0 9px 0;
}
.pdp-sc-guide p:last-child { margin-bottom: 0; }
.pdp-sc-guide strong { color: var(--lp-text-strong); font-weight: 700; }

@media (max-width: 880px) {
  .pdp-sizechart { padding: 36px 0 4px; }
  .pdp-sc-note { font-size: 15px; }
}
@media (max-width: 480px) {
  .pdp-sizechart-inner { padding: 0 16px; }
  .pdp-sc-top { flex-direction: column; gap: 14px; }
}

.pdp-related {
  border-top: 1px solid var(--lp-border);
  background: var(--lp-bg);
  padding: 56px 0 64px;
}
.pdp-related-inner {
  max-width: 1240px;
  margin: 0 auto;
  padding: 0 28px;
}
.pdp-related-head {
  margin-bottom: 28px;
}
.pdp-related-eyebrow {
  font-size: 11px; letter-spacing: 0.18em; font-weight: 700;
  color: var(--lp-text-dim);
  margin-bottom: 6px;
}
.pdp-related-h {
  font-size: 28px; font-weight: 800; letter-spacing: -0.01em;
  color: var(--lp-text-strong);
  margin: 0;
}
.pdp-related-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 18px;
}
.pdp-related-card {
  display: flex; flex-direction: column;
  border-radius: 14px;
  background: var(--lp-bg-card);
  border: 1px solid var(--lp-border);
  overflow: hidden;
  transition: transform 0.18s ease-out, border-color 0.18s, box-shadow 0.18s;
  text-decoration: none;
  color: inherit;
}
.pdp-related-card:hover {
  transform: translateY(-2px);
  border-color: var(--lp-border-hover);
  box-shadow: 0 12px 28px rgba(0,0,0,0.08);
}
.pdp-related-frame {
  width: 100%; aspect-ratio: 1 / 1;
  background: var(--lp-bg-deepest);
  overflow: hidden;
}
.pdp-related-img {
  width: 100%; height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.4s ease;
}
.pdp-related-card:hover .pdp-related-img { transform: scale(1.03); }
.pdp-related-body {
  padding: 14px 14px 16px;
  display: flex; flex-direction: column; gap: 4px;
}
.pdp-related-meta {
  font-size: 10.5px; letter-spacing: 0.14em; font-weight: 700;
  color: var(--lp-text-dim);
}
.pdp-related-gsm { color: var(--lp-text-dim); }
.pdp-related-name {
  font-size: 14px; font-weight: 700;
  color: var(--lp-text-strong);
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 2.6em;
}
.pdp-related-price {
  margin-top: 4px;
  font-size: 15px; font-weight: 800;
  color: var(--lp-text-strong);
}
.pdp-related-price-sub {
  font-size: 10.5px; letter-spacing: 0.10em;
  color: var(--lp-text-dim);
  font-weight: 600;
}
@media (max-width: 880px) {
  .pdp-related-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .pdp-related { padding: 40px 0 48px; }
  .pdp-related-h { font-size: 22px; }
}
@media (max-width: 480px) {
  .pdp-related-inner { padding: 0 16px; }
}

/* ─── Footer ─── */
.pdp-foot {
  border-top: 1px solid var(--lp-border);
  background: var(--lp-bg-deepest);
}
.pdp-foot-inner {
  max-width: 1240px; margin: 0 auto;
  padding: 30px 28px;
  display: flex; align-items: center; justify-content: space-between;
  flex-wrap: wrap; gap: 18px;
}
.pdp-foot-logo { height: 96px; }
.pdp-foot-links {
  display: flex; gap: 18px;
  font-size: 11px; letter-spacing: 0.10em; font-weight: 700;
  text-transform: uppercase;
}
.pdp-foot-links a { color: var(--lp-text-dim); transition: color 0.15s; }
.pdp-foot-links a:hover { color: var(--lp-text-strong); }

/* ─── States ─── */
.pdp-state {
  text-align: center; padding: 80px 20px;
  color: var(--lp-text-muted); font-size: 14px;
}
.pdp-state-err h2 {
  color: var(--lp-text-strong); margin: 0 0 8px;
  font-size: 18px;
}
.pdp-state-err p { margin: 0 0 16px; }
.pdp-cta-link {
  color: var(--lp-text);
  font-weight: 700; font-size: 12px; letter-spacing: 0.08em;
  text-transform: uppercase;
}

/* ─── Responsive ─── */
@media (max-width: 880px) {
  /* 3-col grid: [burger] [centred logo] [phantom right gap] */
  .pdp-nav-inner {
    display: grid;
    grid-template-columns: 44px 1fr 44px;
    gap: 8px;
    padding: 10px 14px;
    align-items: center;
  }
  .pdp-burger { display: inline-flex; grid-column: 1; justify-self: start; }
  .pdp-brand  { grid-column: 2; justify-self: center; }
  .pdp-nav-links { display: none; }
  .pdp-nav-right { display: none; }
  .pdp-brand-logo { height: 52px; }
  .pdp-crumbs-inner { padding: 12px 16px; }
  .pdp-wrap {
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 18px 16px 40px;
  }
  .pdp-gallery { position: static; }
  .pdp-foot-inner { padding: 22px 16px; }
}
@media (max-width: 520px) {
  .pdp-h { font-size: 24px; }
  .pdp-price { font-size: 24px; }
}
`;
