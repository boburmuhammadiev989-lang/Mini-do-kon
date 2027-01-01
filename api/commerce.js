import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

const env = (key) => process.env[key] || "";
const site = () => (env("SITE_URL") || "https://www.orif.store").replace(/\/$/, "");
const b64 = (value) => Buffer.from(String(value)).toString("base64url");
const clean = (value, max = 300) => String(value ?? "").trim().slice(0, max);
const json = (res, status, data) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
};
function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || "").split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
    const index = part.indexOf("=");
    return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
  }));
}
function signedPayload(token) {
  const secret = env("SESSION_SECRET");
  if (!token || !secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString());
    return value.exp > Date.now() / 1000 ? value : null;
  } catch { return null; }
}
function session(req) { return signedPayload(cookies(req).orif_session); }
function isAdmin(email) {
  return (env("ADMIN_EMAILS") || "muhammadievorif775@gmail.com").split(",").map((x) => x.trim().toLowerCase()).includes(String(email || "").toLowerCase());
}
function adminUnlocked(req, current) {
  const value = signedPayload(cookies(req).orif_admin);
  return !!(value && current && value.scope === "admin" && value.sub === current.sub && isAdmin(value.sub));
}
async function redis(...command) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  if (!url || !token) throw new Error("Storage is not configured");
  const response = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(command) });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error("Storage operation failed");
  return data.result;
}
async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  let raw = "";
  for await (const chunk of req) {
    raw += chunk.toString();
    if (raw.length > 20000) throw new Error("Request too large");
  }
  return JSON.parse(raw || "{}");
}
async function getJson(key, fallback) {
  const raw = await redis("GET", key);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { throw new Error("Stored data is invalid: " + key); }
}
async function admin(req, res, current) {
  if (!current || !isAdmin(current.sub) || !adminUnlocked(req, current)) {
    json(res, 403, { error: "Admin huquqi kerak." });
    return false;
  }
  return true;
}
async function notifyAdmin(message) {
  const chat = env("ADMIN_TELEGRAM_CHAT_ID") || env("ADMIN_CHAT_ID") || await redis("GET", "orif:store:admin_chat_id").catch(() => "");
  if (!chat || !env("BOT_TOKEN")) return false;
  try {
    const response = await fetch("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: message, disable_web_page_preview: true })
    });
    const data = await response.json().catch(() => ({}));
    return response.ok && data.ok === true;
  } catch { return false; }
}
async function products() { return getJson("orif:store:products", []); }
async function orders() { return getJson("orif:store:orders", []); }
function identityKey(sub) {
  return String(sub || "").startsWith("telegram:") ? "orif:user:telegram:" + String(sub).slice(9) : "orif:user:" + b64(String(sub || "").toLowerCase());
}
function calculateDiscount(promo, subtotal, currency) {
  if (!promo || promo.active === false) return { valid: false, error: "Promokod faol emas." };
  const now = Date.now();
  if (promo.startsAt && now < Date.parse(promo.startsAt)) return { valid: false, error: "Promokod hali boshlanmagan." };
  if (promo.endsAt && now > Date.parse(promo.endsAt)) return { valid: false, error: "Promokod muddati tugagan." };
  if (promo.currency && promo.currency !== currency) return { valid: false, error: "Promokod valyutasi mos emas." };
  if (subtotal < Number(promo.minimumSubtotal || 0)) return { valid: false, error: "Minimal buyurtma summasi bajarilmadi." };
  if (Number(promo.usageLimit || 0) > 0 && Number(promo.usedCount || 0) >= Number(promo.usageLimit)) return { valid: false, error: "Promokod foydalanish limiti tugagan." };
  const discount = promo.type === "fixed" ? Number(promo.value) : subtotal * Number(promo.value) / 100;
  return { valid: true, discount: Math.max(0, Math.min(subtotal, Math.round(discount * 100) / 100)), code: promo.code };
}

const ADJUST_INVENTORY_LUA = `
local productsRaw = redis.call('GET', KEYS[1])
local products = productsRaw and cjson.decode(productsRaw) or {}
local movementsRaw = redis.call('GET', KEYS[2])
local movements = movementsRaw and cjson.decode(movementsRaw) or {}
local id = ARGV[1]
local delta = tonumber(ARGV[2])
local product = nil
for _, item in ipairs(products) do if item.id == id then product = item break end end
if not product then return 'PRODUCT_MISSING' end
local before = math.max(0, math.floor(tonumber(product.stock) or 0))
local after = before + delta
if after < 0 then return 'INSUFFICIENT_STOCK' end
product.stock = after
product.updatedAt = ARGV[6]
table.insert(movements, 1, {id = ARGV[5], productId = id, productName = product.name, delta = delta, before = before, after = after, reason = ARGV[3], admin = ARGV[4], createdAt = ARGV[6]})
while #movements > 2000 do table.remove(movements) end
redis.call('SET', KEYS[1], cjson.encode(products))
redis.call('SET', KEYS[2], cjson.encode(movements))
return cjson.encode({id = id, stock = after, before = before, delta = delta, name = product.name})
`;


export default async function handler(req, res) {
  try {
    const origin = req.headers.origin;
    if (origin && ![site(), "https://orif.store", "https://www.orif.store"].includes(origin)) return json(res, 403, { error: "So‘rov manbasi tasdiqlanmadi." });
    const current = session(req);
    const url = new URL(req.url, "https://www.orif.store");
    const action = url.searchParams.get("action") || "";
    const body = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ? await readBody(req) : {};

    if (req.method === "GET" && action === "catalog") {
      const all = (await products()).filter((item) => item.active !== false);
      const q = clean(url.searchParams.get("q"), 100).toLocaleLowerCase();
      const category = clean(url.searchParams.get("category"), 80);
      const brand = clean(url.searchParams.get("brand"), 80);
      const min = url.searchParams.has("min") ? Number(url.searchParams.get("min")) : null;
      const max = url.searchParams.has("max") ? Number(url.searchParams.get("max")) : null;
      const inStock = url.searchParams.get("inStock") === "1";
      const sort = clean(url.searchParams.get("sort"), 20);
      let list = all.filter((p) => {
        const text = [p.name, p.description, p.category, p.brand, ...(p.tags || [])].join(" ").toLocaleLowerCase();
        return (!q || text.includes(q)) && (!category || p.category === category) && (!brand || p.brand === brand)
          && (min === null || (Number.isFinite(min) && Number(p.price) >= min))
          && (max === null || (Number.isFinite(max) && Number(p.price) <= max))
          && (!inStock || Number(p.stock) > 0);
      });
      if (sort === "price-asc") list.sort((a, b) => Number(a.price) - Number(b.price));
      else if (sort === "price-desc") list.sort((a, b) => Number(b.price) - Number(a.price));
      else if (sort === "name") list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      else if (sort === "popular") list.sort((a, b) => Number(b.salesCount || 0) - Number(a.salesCount || 0));
      else list.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      const page = Math.max(1, Math.floor(Number(url.searchParams.get("page")) || 1));
      const limit = Math.min(60, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 24)));
      return json(res, 200, { products: list.slice((page - 1) * limit, page * limit), total: list.length, page, pages: Math.ceil(list.length / limit) });
    }

    if (action === "reviews" && req.method === "GET") {
      const productId = clean(url.searchParams.get("productId"), 80);
      if (!productId) return json(res, 400, { error: "Mahsulot ID kerak." });
      const all = await getJson("orif:store:product_reviews:" + productId, []);
      const visible = all.filter((review) => review.status === "approved");
      const average = visible.length ? visible.reduce((sum, review) => sum + review.rating, 0) / visible.length : 0;
      return json(res, 200, { reviews: visible.slice(0, 100), count: visible.length, average: Math.round(average * 10) / 10 });
    }
    if (action === "reviews" && req.method === "POST") {
      if (!current) return json(res, 401, { error: "Sharh yozish uchun hisobga kiring." });
      const productId = clean(body.productId, 80), rating = Math.floor(Number(body.rating)), comment = clean(body.comment, 1200);
      if (!productId || !Number.isInteger(rating) || rating < 1 || rating > 5) return json(res, 400, { error: "Mahsulot va 1–5 yulduzli baho kerak." });
      const item = (await products()).find((p) => p.id === productId);
      if (!item) return json(res, 404, { error: "Mahsulot topilmadi." });
      const userOrders = (await orders()).filter((o) => o.user === current.sub && (o.status === "completed" || o.paymentStatus === "paid") && (o.items || []).some((line) => line.id === productId));
      if (!userOrders.length) return json(res, 403, { error: "Sharh faqat xarid qilingan mahsulot uchun yoziladi." });
      const key = "orif:store:product_reviews:" + productId, all = await getJson(key, []);
      if (all.some((review) => review.user === current.sub)) return json(res, 409, { error: "Bu mahsulotga avval sharh yozgansiz." });
      const user = await getJson(identityKey(current.sub), {});
      const review = { id: randomUUID(), productId, rating, comment, user: current.sub, name: clean(user.name || user.profile?.firstName || "Xaridor", 100), verifiedPurchase: true, status: "pending", createdAt: new Date().toISOString() };
      all.unshift(review);
      await redis("SET", key, JSON.stringify(all.slice(0, 1000)));
      await notifyAdmin("YANGI MAHSULOT SHARHI\n" + item.name + "\nBaho: " + rating + "/5\nModeratsiya kutilmoqda.");
      return json(res, 201, { ok: true, review: { id: review.id, status: review.status } });
    }
    if (action === "review-moderation" && req.method === "GET") {
      if (!await admin(req, res, current)) return;
      const allProducts = await products(), pending = [];
      for (const p of allProducts) {
        const list = await getJson("orif:store:product_reviews:" + p.id, []);
        for (const review of list.filter((x) => x.status === "pending")) pending.push({ ...review, productName: p.name });
      }
      return json(res, 200, { reviews: pending.slice(0, 200) });
    }
    if (action === "review-moderation" && req.method === "PATCH") {
      if (!await admin(req, res, current)) return;
      const productId = clean(body.productId, 80), reviewId = clean(body.reviewId, 80), status = body.status;
      if (!["approved", "rejected"].includes(status)) return json(res, 400, { error: "Moderatsiya holati noto‘g‘ri." });
      const key = "orif:store:product_reviews:" + productId, list = await getJson(key, []), review = list.find((x) => x.id === reviewId);
      if (!review) return json(res, 404, { error: "Sharh topilmadi." });
      review.status = status; review.moderatedAt = new Date().toISOString(); await redis("SET", key, JSON.stringify(list));
      return json(res, 200, { ok: true });
    }

    if (action === "promotions" && req.method === "GET") {
      if (!await admin(req, res, current)) return;
      return json(res, 200, { promotions: await getJson("orif:store:promotions", []) });
    }
    if (action === "promotions" && req.method === "POST") {
      if (!await admin(req, res, current)) return;
      const code = clean(body.code, 32).toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      const type = body.type === "fixed" ? "fixed" : "percent", value = Number(body.value), currency = clean(body.currency, 5) || "TRY";
      if (code.length < 3 || !Number.isFinite(value) || value <= 0 || (type === "percent" && value > 100)) return json(res, 400, { error: "Promokod qiymati yoki turi noto‘g‘ri." });
      const list = await getJson("orif:store:promotions", []);
      if (list.some((p) => p.code === code && p.id !== body.id)) return json(res, 409, { error: "Bu promokod allaqachon mavjud." });
      const now = new Date().toISOString(), old = list.find((p) => p.id === body.id);
      const item = { id: old?.id || randomUUID(), code, type, value, currency, minimumSubtotal: Math.max(0, Number(body.minimumSubtotal) || 0), usageLimit: Math.max(0, Math.floor(Number(body.usageLimit) || 0)), usedCount: old?.usedCount || 0, startsAt: body.startsAt || null, endsAt: body.endsAt || null, active: body.active !== false, updatedAt: now, createdAt: old?.createdAt || now };
      const next = old ? list.map((p) => p.id === old.id ? item : p) : [item, ...list];
      await redis("SET", "orif:store:promotions", JSON.stringify(next));
      return json(res, 200, { promotion: item });
    }
    if (action === "promotions" && req.method === "DELETE") {
      if (!await admin(req, res, current)) return;
      const id = clean(url.searchParams.get("id") || body.id, 80), list = await getJson("orif:store:promotions", []);
      await redis("SET", "orif:store:promotions", JSON.stringify(list.filter((p) => p.id !== id)));
      return json(res, 200, { ok: true });
    }
    if (action === "validate-promo" && req.method === "POST") {
      const code = clean(body.code, 32).toUpperCase(), subtotal = Number(body.subtotal), currency = clean(body.currency, 5) || "TRY";
      if (!Number.isFinite(subtotal) || subtotal < 0) return json(res, 400, { error: "Buyurtma summasi noto‘g‘ri." });
      const promo = (await getJson("orif:store:promotions", [])).find((p) => p.code === code);
      const result = calculateDiscount(promo, subtotal, currency);
      if (result.valid && current && Array.isArray(promo?.usedBy) && promo.usedBy.includes(current.sub)) return json(res, 409, { error: "Bu promokoddan avval foydalangansiz." });
      return result.valid ? json(res, 200, result) : json(res, 400, { error: result.error });
    }

    if (action === "delivery" && req.method === "GET") {
      const config = await getJson("orif:store:delivery_settings", { zones: [], freeAbove: 0, currency: "TRY" });
      return json(res, 200, config);
    }
    if (action === "delivery" && req.method === "POST") {
      if (!await admin(req, res, current)) return;
      const zones = Array.isArray(body.zones) ? body.zones.slice(0, 100).map((zone) => ({
        id: clean(zone.id || randomUUID(), 80), country: clean(zone.country, 80), city: clean(zone.city, 80),
        fee: Math.max(0, Number(zone.fee) || 0), etaMinDays: Math.max(0, Math.floor(Number(zone.etaMinDays) || 0)),
        etaMaxDays: Math.max(0, Math.floor(Number(zone.etaMaxDays) || 0)), active: zone.active !== false
      })) : [];
      if (zones.some((zone) => !zone.country || !Number.isFinite(zone.fee) || zone.etaMaxDays < zone.etaMinDays)) return json(res, 400, { error: "Yetkazib berish hududi ma’lumotlarini tekshiring." });
      const config = { zones, freeAbove: Math.max(0, Number(body.freeAbove) || 0), currency: clean(body.currency, 5) || "TRY", updatedAt: new Date().toISOString() };
      await redis("SET", "orif:store:delivery_settings", JSON.stringify(config));
      return json(res, 200, config);
    }
    if (action === "delivery-quote" && req.method === "POST") {
      const country = clean(body.country, 80).toLocaleLowerCase(), city = clean(body.city, 80).toLocaleLowerCase(), subtotal = Number(body.subtotal);
      if (!Number.isFinite(subtotal) || subtotal < 0) return json(res, 400, { error: "Buyurtma summasi noto‘g‘ri." });
      const config = await getJson("orif:store:delivery_settings", { zones: [], freeAbove: 0, currency: "TRY" });
      const zone = (config.zones || []).find((z) => z.active !== false && z.country.toLocaleLowerCase() === country && (!z.city || z.city.toLocaleLowerCase() === city));
      if (!zone) return json(res, 404, { error: "Bu hudud uchun yetkazib berish tarifi belgilanmagan." });
      const free = Number(config.freeAbove) > 0 && subtotal >= Number(config.freeAbove);
      return json(res, 200, { available: true, fee: free ? 0 : zone.fee, currency: config.currency || "TRY", etaMinDays: zone.etaMinDays, etaMaxDays: zone.etaMaxDays, free });
    }

    if (action === "inventory" && req.method === "GET") {
      if (!await admin(req, res, current)) return;
      const list = await products(), movements = await getJson("orif:store:inventory_movements", []);
      return json(res, 200, { products: list.map((p) => ({ id: p.id, name: p.name, sku: p.sku || "", stock: Number(p.stock) || 0, active: p.active !== false })), movements: movements.slice(0, 200) });
    }
    if (action === "inventory" && req.method === "POST") {
      if (!await admin(req, res, current)) return;
      const id = clean(body.productId, 80), delta = Math.floor(Number(body.delta)), reason = clean(body.reason, 200);
      if (!id || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000 || !reason) return json(res, 400, { error: "Mahsulot, o‘zgarish miqdori va sababni kiriting." });
      const updatedAt = new Date().toISOString();
      const rawResult = await redis("EVAL", ADJUST_INVENTORY_LUA, "2", "orif:store:products", "orif:store:inventory_movements", id, String(delta), reason, current.sub, randomUUID(), updatedAt);
      if (rawResult === "PRODUCT_MISSING") return json(res, 404, { error: "Mahsulot topilmadi." });
      if (rawResult === "INSUFFICIENT_STOCK") return json(res, 409, { error: "Ombor qoldig‘i manfiy bo‘lishi mumkin emas." });
      const result = typeof rawResult === "string" ? JSON.parse(rawResult) : rawResult;
      if (result.delta < 0 && result.stock <= 3) await notifyAdmin("OMBOR OGOHLANTIRISH\\n" + result.name + "\\nQoldiq: " + result.stock + " dona");
      return json(res, 200, { ok: true, product: { id, stock: result.stock } });
    }

    if (action === "analytics" && req.method === "GET") {
      if (!await admin(req, res, current)) return;
      const range = Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30)), cutoff = Date.now() - range * 86400000;
      const allOrders = await orders(), allProducts = await products();
      const recent = allOrders.filter((o) => Date.parse(o.createdAt || 0) >= cutoff);
      const completed = recent.filter((o) => o.status === "completed");
      const paid = recent.filter((o) => o.paymentStatus === "paid");
      const byStatus = {};
      for (const order of recent) byStatus[order.status || "unknown"] = (byStatus[order.status || "unknown"] || 0) + 1;
      const top = new Map();
      for (const order of completed) for (const line of order.items || []) {
        const currentItem = top.get(line.id) || { id: line.id, name: line.name, quantity: 0, revenue: 0, currency: line.currency || order.currency };
        currentItem.quantity += Number(line.quantity) || 0; currentItem.revenue += (Number(line.price) || 0) * (Number(line.quantity) || 0); top.set(line.id, currentItem);
      }
      const currencies = {};
      for (const order of completed) currencies[order.currency || "UNKNOWN"] = (currencies[order.currency || "UNKNOWN"] || 0) + Number(order.total || 0);
      return json(res, 200, {
        days: range, orderCount: recent.length, pendingCount: recent.filter((o) => o.status === "new").length,
        completedCount: completed.length, cancelledCount: recent.filter((o) => o.status === "cancelled").length,
        paidOrderCount: paid.length, paidRevenueByCurrency: paid.reduce((acc, o) => { const c = o.currency || "UNKNOWN"; acc[c] = (acc[c] || 0) + Number(o.total || 0); return acc; }, {}),
        completedOrderValueByCurrency: currencies, averageOrderValueByCurrency: Object.fromEntries(Object.entries(currencies).map(([c, v]) => [c, completed.filter((o) => (o.currency || "UNKNOWN") === c).length ? v / completed.filter((o) => (o.currency || "UNKNOWN") === c).length : 0])),
        byStatus, topProducts: [...top.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 10),
        stockUnits: allProducts.reduce((sum, p) => sum + Math.max(0, Number(p.stock) || 0), 0),
        lowStock: allProducts.filter((p) => Number(p.stock) <= 3).map((p) => ({ id: p.id, name: p.name, stock: Number(p.stock) || 0 })).slice(0, 50)
      });
    }

    if (action === "tracking" && req.method === "GET") {
      if (!current) return json(res, 401, { error: "Buyurtmani kuzatish uchun hisobga kiring." });
      const id = clean(url.searchParams.get("id"), 80), list = await orders(), order = list.find((item) => item.id === id);
      if (!order) return json(res, 404, { error: "Buyurtma topilmadi." });
      if (order.user !== current.sub && !(isAdmin(current.sub) && adminUnlocked(req, current))) return json(res, 404, { error: "Buyurtma topilmadi." });
      const events = await getJson("orif:store:order_events:" + id, []);
      return json(res, 200, { order, events });
    }

    if (action === "notification-test" && req.method === "POST") {
      if (!await admin(req, res, current)) return;
      const sent = await notifyAdmin("ORIF STORE — TEST BILDIRISHNOMASI\nTelegram integratsiyasi ishlayapti.");
      return json(res, sent ? 200 : 502, { ok: sent, error: sent ? undefined : "Telegram xabari yuborilmadi. BOT_TOKEN va admin chat sozlamalarini tekshiring." });
    }

    return json(res, 404, { error: "Commerce endpoint topilmadi." });
  } catch (error) {
    console.error("commerce api:", error.message);
    return json(res, 500, { error: "Server xatosi. Saqlash sozlamalarini tekshiring." });
  }
}
