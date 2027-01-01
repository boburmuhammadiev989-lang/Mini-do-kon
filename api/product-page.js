const env = (key) => process.env[key] || "";
const site = () => (env("SITE_URL") || "https://www.orif.store").replace(/\/$/, "");
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const jsonSafe = (value) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
async function redis(...command) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  if (!url || !token) throw new Error("Storage is not configured");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(command)
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error("Storage operation failed");
  return data.result;
}
function html(res, status, content, cache = "no-store") {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", cache);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(content);
}
export default async function handler(req, res) {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      return html(res, 405, "<!doctype html><title>Method not allowed</title>");
    }
    const url = new URL(req.url, site());
    const id = String(url.searchParams.get("id") || "").trim().slice(0, 80);
    if (!id) return html(res, 400, "<!doctype html><title>Mahsulot topilmadi</title>");
    const raw = await redis("GET", "orif:store:products");
    const products = raw ? JSON.parse(raw) : [];
    const product = Array.isArray(products) ? products.find((item) => item.id === id && item.active !== false) : null;
    if (!product) {
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      return html(res, 404, "<!doctype html><html lang=\"uz\"><meta charset=\"utf-8\"><title>Mahsulot topilmadi · Orif Store</title><body><h1>Mahsulot topilmadi</h1><a href=\"/\">Orif Store bosh sahifasi</a></body></html>");
    }
    const canonical = site() + "/product/" + encodeURIComponent(product.id);
    const name = esc(product.name || "Mahsulot");
    const description = esc(String(product.description || "Orif Store mahsuloti.").slice(0, 500));
    const currency = esc(product.currency || "TRY");
    const price = Number(product.price || 0);
    const imageUrl = /^https?:\/\//i.test(String(product.image || "")) ? String(product.image) : "";
    const image = imageUrl ? '<img src="' + esc(imageUrl) + '" alt="' + name + '" style="width:min(100%,520px);max-height:420px;object-fit:contain;border-radius:18px;background:#f5f7fc">' : "";
    const schema = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: String(product.name || "Mahsulot"),
      description: String(product.description || "Orif Store mahsuloti.").slice(0, 500),
      sku: product.sku || undefined,
      image: imageUrl || undefined,
      brand: product.brand ? { "@type": "Brand", name: String(product.brand) } : undefined,
      offers: {
        "@type": "Offer",
        url: canonical,
        price: Number.isFinite(price) && price >= 0 ? price : 0,
        priceCurrency: String(product.currency || "TRY"),
        availability: Number(product.stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        itemCondition: "https://schema.org/NewCondition"
      }
    };
    const body = `<!doctype html>
<html lang="uz"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow,max-image-preview:large">
<title>${name} · Orif Store</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="product"><meta property="og:site_name" content="Orif Store">
<meta property="og:title" content="${name} · Orif Store"><meta property="og:description" content="${description}">
<meta property="og:url" content="${esc(canonical)}">${imageUrl ? '<meta property="og:image" content="' + esc(imageUrl) + '">' : ""}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${name} · Orif Store">
<meta name="twitter:description" content="${description}">${imageUrl ? '<meta name="twitter:image" content="' + esc(imageUrl) + '">' : ""}
<script type="application/ld+json">${jsonSafe(schema)}</script>
<style>body{margin:0;background:#f5f7fc;color:#18213a;font:16px system-ui,Arial}.wrap{max-width:980px;margin:32px auto;padding:20px}.card{background:white;border:1px solid #e3e8f2;border-radius:22px;padding:clamp(18px,4vw,34px);display:grid;grid-template-columns:minmax(0,1fr) minmax(260px,1fr);gap:28px;align-items:center}.price{font-size:26px;font-weight:850;color:#172b83}.muted{color:#69738c;line-height:1.6}.btn{display:inline-block;margin:12px 8px 0 0;padding:12px 17px;border-radius:11px;background:#172b83;color:white;text-decoration:none;font-weight:800}.btn.light{background:#e9edff;color:#172b83}@media(max-width:650px){.wrap{margin:10px auto;padding:10px}.card{grid-template-columns:1fr}}</style>
<link rel="stylesheet" href="/ramadan.css?v=20270102">
</head><body><main class="wrap"><p><a href="/" style="color:#172b83;font-weight:800;text-decoration:none">ORIF STORE</a></p><article class="card"><div>${image}</div><div><p class="muted">${esc(product.category || "Mahsulot")}${product.brand ? " · " + esc(product.brand) : ""}</p><h1>${name}</h1><p class="muted">${description}</p><p class="price">${Number.isFinite(price) ? price.toLocaleString("en-US") : "—"} ${currency}</p><p class="muted">${Number(product.stock) > 0 ? "Omborda mavjud" : "Hozirda mavjud emas"}</p><a class="btn" href="/#product-${encodeURIComponent(product.id)}">Do‘konda ko‘rish va buyurtma berish</a><a class="btn light" href="/">Katalogga qaytish</a></div></article></main><script src="/ramadan.js?v=20270102" defer></script></body></html>`;
    return html(res, 200, body, "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
  } catch (error) {
    return html(res, 500, "<!doctype html><html lang=\"uz\"><meta charset=\"utf-8\"><title>Server xatosi · Orif Store</title><body><h1>Vaqtinchalik xatolik</h1><a href=\"/\">Bosh sahifa</a></body></html>");
  }
}
