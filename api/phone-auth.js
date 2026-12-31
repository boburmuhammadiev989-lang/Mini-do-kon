import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

const env = (key) => process.env[key] || "";
const json = (res, status, data) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
};
const sha = (value) => createHash("sha256").update(String(value)).digest("hex");
const phoneDigits = (value) => String(value || "").replace(/\D/g, "");
const userKey = (id) => "orif:user:telegram:" + String(id);
const otpKey = (phone) => "orif:phone-login:otp:" + sha(phone);

async function redis(...command) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  if (!url || !token) throw new Error("Storage is not configured");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(command)
  });
  if (!response.ok) throw new Error("Storage request failed");
  const payload = await response.json();
  if (payload.error) throw new Error("Storage operation failed");
  return payload.result;
}
async function limit(key, max, seconds) {
  const count = Number(await redis("INCR", key));
  if (count === 1) await redis("EXPIRE", key, seconds);
  return count <= max;
}
async function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string" && req.body) return JSON.parse(req.body);
  let raw = "";
  for await (const chunk of req) {
    raw += chunk.toString("utf8");
    if (raw.length > 8000) throw new Error("Request too large");
  }
  return JSON.parse(raw || "{}");
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return ["https://www.orif.store", "https://orif.store"].includes(origin);
}
async function findTelegramUser(phone) {
  let cursor = "0";
  let pages = 0;
  const matches = [];
  do {
    const scan = await redis("SCAN", cursor, "MATCH", "orif:user:telegram:*", "COUNT", 200);
    if (!Array.isArray(scan) || scan.length < 2) throw new Error("Storage scan failed");
    cursor = String(scan[0]);
    const keys = Array.isArray(scan[1]) ? scan[1] : [];
    if (keys.length) {
      const records = await redis("MGET", ...keys);
      for (let i = 0; i < keys.length; i++) {
        if (!records?.[i]) continue;
        let user;
        try { user = JSON.parse(records[i]); } catch { continue; }
        const savedPhone = phoneDigits(user?.profile?.phone);
        if (savedPhone && savedPhone === phone) {
          const telegramId = String(user.telegramId || keys[i].slice("orif:user:telegram:".length));
          if (/^\d+$/.test(telegramId)) matches.push({ key: keys[i], telegramId, user });
        }
      }
    }
    pages++;
    if (matches.length > 1) return { ambiguous: true };
    if (pages >= 30 && cursor !== "0") throw new Error("User directory is too large for phone lookup");
  } while (cursor !== "0");
  return matches.length === 1 ? matches[0] : null;
}
function setSessionCookie(res, telegramId) {
  const secret = env("SESSION_SECRET");
  const payload = Buffer.from(JSON.stringify({
    sub: "telegram:" + String(telegramId),
    exp: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  res.setHeader("Set-Cookie", "orif_session=" + encodeURIComponent(payload + "." + signature) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800");
}
async function sendCode(req, res, body) {
  const phone = phoneDigits(body.phone);
  if (phone.length < 8 || phone.length > 15) return json(res, 400, { error: "Telefon raqamini xalqaro formatda kiriting. Masalan: +905551112233." });
  if (!env("BOT_TOKEN") || !env("SESSION_SECRET")) return json(res, 503, { error: "Telefon orqali kirish hozir sozlanmagan." });
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!(await limit("orif:phone-login:ip:" + sha(ip), 10, 3600))) return json(res, 429, { error: "Juda ko‘p urinish. Bir soatdan keyin qayta urinib ko‘ring." });
  if (!(await limit("orif:phone-login:phone:" + sha(phone), 5, 3600))) return json(res, 429, { error: "Bu raqam uchun urinishlar limiti tugadi. Keyinroq urinib ko‘ring." });
  const key = otpKey(phone);
  const prior = await redis("GET", key);
  if (prior) {
    const record = JSON.parse(prior);
    const wait = Math.ceil((record.sentAt + 60_000 - Date.now()) / 1000);
    if (wait > 0) return json(res, 429, { error: "Yangi kod so‘rash uchun " + wait + " soniya kuting.", retryAfter: wait });
  }
  let match = null;
  try { match = await findTelegramUser(phone); }
  catch (error) {
    console.error("Phone login lookup failed:", error.message);
    return json(res, 503, { error: "Hisoblarni tekshirish vaqtincha imkonsiz. Keyinroq urinib ko‘ring." });
  }
  // Do not disclose whether a phone number has an account.
  if (match && !match.ambiguous) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const message = "🔐 ORIF STORE KIRISH KODI\n\nKod: " + code + "\n\nBu kod 3 daqiqa amal qiladi va faqat bir marta ishlatiladi. Uni hech kimga bermang.";
    try {
      const response = await fetch("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: match.telegramId, text: message, disable_web_page_preview: true })
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok) {
        await redis("SET", key, JSON.stringify({
          hash: sha(code + env("SESSION_SECRET")),
          telegramId: match.telegramId,
          sentAt: Date.now(),
          expiresAt: Date.now() + 180_000,
          attempts: 0
        }), "EX", 180);
      }
    } catch (error) {
      console.error("Phone login Telegram delivery failed:", error.message);
    }
  }
  return json(res, 200, { ok: true, expiresIn: 180, message: "Agar raqam profilingizga bog‘langan bo‘lsa, Telegram botga kod yuborildi. Telegram xabarlarini tekshiring." });
}
async function verifyCode(res, body) {
  const phone = phoneDigits(body.phone);
  const code = String(body.code || "").replace(/\D/g, "");
  if (phone.length < 8 || phone.length > 15 || !/^\d{6}$/.test(code)) return json(res, 400, { error: "Telefon raqami yoki 6 xonali kod noto‘g‘ri." });
  const key = otpKey(phone);
  const raw = await redis("GET", key);
  if (!raw) return json(res, 400, { error: "Kod topilmadi yoki muddati tugadi. Yangi kod so‘rang." });
  const record = JSON.parse(raw);
  if (record.expiresAt && Date.now() > record.expiresAt) {
    await redis("DEL", key);
    return json(res, 400, { error: "Kod muddati tugadi. Yangi kod so‘rang." });
  }
  if (record.attempts >= 5) {
    await redis("DEL", key);
    return json(res, 429, { error: "Urinishlar tugadi. Yangi kod so‘rang." });
  }
  const supplied = Buffer.from(sha(code + env("SESSION_SECRET")));
  const expected = Buffer.from(String(record.hash || ""));
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    record.attempts += 1;
    const remaining = record.expiresAt ? Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000)) : 180;
    await redis("SET", key, JSON.stringify(record), "EX", remaining);
    return json(res, 400, { error: "Kod noto‘g‘ri. Qayta tekshiring." });
  }
  const current = await redis("GET", userKey(record.telegramId));
  if (!current) {
    await redis("DEL", key);
    return json(res, 404, { error: "Telegram profilingiz topilmadi. Bot orqali profilingizni tiklang." });
  }
  let user;
  try { user = JSON.parse(current); } catch {
    await redis("DEL", key);
    return json(res, 500, { error: "Profil ma’lumotlarini o‘qib bo‘lmadi." });
  }
  if (phoneDigits(user?.profile?.phone) !== phone) {
    await redis("DEL", key);
    return json(res, 400, { error: "Telefon raqami profil bilan mos kelmadi. Yangi kod so‘rang." });
  }
  await redis("DEL", key);
  user.lastLoginAt = new Date().toISOString();
  await redis("SET", userKey(record.telegramId), JSON.stringify(user));
  setSessionCookie(res, record.telegramId);
  return json(res, 200, { ok: true, user: { name: user.name || "", phone: user.profile?.phone || "", provider: "telegram-phone" } });
}
export default async function handler(req, res) {
  try {
    if (!sameOrigin(req)) return json(res, 403, { error: "So‘rov manbasi tasdiqlanmadi." });
    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
    const action = new URL(req.url, "https://www.orif.store").searchParams.get("action") || "";
    const body = await readBody(req);
    if (action === "send-code") return await sendCode(req, res, body);
    if (action === "verify-code") return await verifyCode(res, body);
    return json(res, 404, { error: "Endpoint topilmadi." });
  } catch (error) {
    console.error("Phone login error:", error.message);
    return json(res, error.message === "Request too large" ? 413 : 500, { error: "Server xatosi. Keyinroq urinib ko‘ring." });
  }
}
