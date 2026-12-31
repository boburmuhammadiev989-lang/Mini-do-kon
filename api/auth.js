import { createHmac, createHash, randomInt, randomBytes, timingSafeEqual } from "node:crypto";

const OTP_TTL = 600;
const RESEND_COOLDOWN = 60;
const SESSION_TTL = 60 * 60 * 24 * 7;
const OTP_MAX_ATTEMPTS = 5;

const env = (key) => process.env[key] || "";
const site = () => env("SITE_URL").replace(/\/$/, "");
const json = (res, status, data) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
};
const htmlEscape = (s = "") => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const b64 = (s) => Buffer.from(s).toString("base64url");
const sha = (s) => createHash("sha256").update(s).digest("hex");

function cookies(req) {
  const raw = req.headers.cookie || "";
  return Object.fromEntries(raw.split(";").map(v => v.trim()).filter(Boolean).map(v => {
    const i = v.indexOf("=");
    return [v.slice(0, i), decodeURIComponent(v.slice(i + 1))];
  }));
}
function setCookie(res, name, value, maxAge, path = "/", domain = null) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, ...(domain ? [`Domain=${domain}`] : []), "HttpOnly", "Secure", "SameSite=Lax", `Max-Age=${maxAge}`];
  const prior = res.getHeader("Set-Cookie");
  res.setHeader("Set-Cookie", [...(Array.isArray(prior) ? prior : prior ? [prior] : []), parts.join("; ")]);
}
function clearCookie(res, name, path = "/", domain = null) {
  setCookie(res, name, "", 0, path, domain);
}
function sign(value) {
  return createHmac("sha256", env("SESSION_SECRET")).update(value).digest("base64url");
}
function createSession(email) {
  const payload = b64(JSON.stringify({ sub: email, exp: Math.floor(Date.now() / 1000) + SESSION_TTL }));
  return payload + "." + sign(payload);
}
function createAdminSession(email) {
  const payload = b64(JSON.stringify({ sub: email, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, scope: "admin" }));
  return payload + "." + sign(payload);
}
function readSession(req) {
  const token = cookies(req).orif_session;
  if (!token || !env("SESSION_SECRET")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.sub || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch { return null; }
}
function userKey(identifier) { const value = String(identifier).toLowerCase(); return value.startsWith("telegram:") ? "orif:user:telegram:" + value.slice(9) : "orif:user:" + b64(value); }
function otpKey(email) { return "orif:otp:" + b64(email.toLowerCase()); }
function isAdminEmail(email) { return (env("ADMIN_EMAILS") || "muhammadievorif775@gmail.com").split(",").map(x => x.trim().toLowerCase()).includes(String(email || "").toLowerCase()); }

async function redis(...command) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  if (!url || !token) throw new Error("Redis is not configured");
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
  const n = Number(await redis("INCR", key));
  if (n === 1) await redis("EXPIRE", key, seconds);
  return n <= max;
}
async function getUser(email) {
  const raw = await redis("GET", userKey(email));
  return raw ? JSON.parse(raw) : null;
}
async function saveUser(user) {
  const identifier = user.authProvider === "telegram" ? "telegram:" + user.telegramId : user.email;
  await redis("SET", userKey(identifier), JSON.stringify(user));
}
function requireConfig() {
  const missing = [];
  if (!env("SITE_URL")) missing.push("SITE_URL");
  if (!(env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL"))) missing.push("KV_REST_API_URL");
  if (!(env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN"))) missing.push("KV_REST_API_TOKEN");
  if (!env("SESSION_SECRET")) missing.push("SESSION_SECRET");
  return missing;
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const allowed = new Set([site(), "https://orif.store", "https://www.orif.store"].filter(Boolean));
  return allowed.has(origin);
}
async function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string" && req.body) return JSON.parse(req.body);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 12_000) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
async function notifyAdmin(message){try{const chat=env("ADMIN_TELEGRAM_CHAT_ID")||await redis("GET","orif:store:admin_chat_id");if(!chat||!env("BOT_TOKEN"))return false;const r=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:message,disable_web_page_preview:true})});return r.ok}catch{return false}}
async function sendEmail(to, code) {
  const apiKey = env("RESEND_API_KEY").trim().replace(/^Bearer\\s+/i, "").replace(/^["']|["']$/g, "");
  const mailFrom = env("MAIL_FROM").trim().replace(/^["']|["']$/g, "");
  if (!apiKey || !mailFrom) throw new Error("Email delivery is not configured");
  const support = env("SUPPORT_EMAIL") || "muhammadievorif775@gmail.com";
  const base = site();
  const codeHtml = code.split("").map(d => `<td style="padding:0 4px"><div style="width:42px;height:50px;line-height:50px;border-radius:10px;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;font-size:26px;font-weight:700;text-align:center">${d}</div></td>`).join("");
  const html = `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orif Store tasdiqlash kodi</title></head><body style="margin:0;padding:24px 12px;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif;color:#17211b"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:18px;overflow:hidden"><tr><td style="padding:28px 28px 10px;text-align:center"><a href="${base}/login?email=${encodeURIComponent(to)}" style="display:inline-block;text-decoration:none"><img src="${base}/favicon-96.png?v=20261230" width="58" height="58" border="0" alt="Orif Store logotipi" style="display:block;width:58px;height:58px;margin:0 auto 10px;border-radius:14px"></a><div style="font-size:25px;font-weight:800;letter-spacing:-1px;color:#111">ORIF <span style="color:#16a34a">STORE</span></div></td></tr><tr><td style="padding:12px 28px 30px;text-align:center"><h1 style="font-size:22px;margin:10px 0 12px">Email manzilingizni tasdiqlang</h1><p style="font-size:15px;line-height:1.6;color:#536158;margin:0 0 22px">Orif Store hisobingizga kirish uchun quyidagi 6 xonali kodni kiriting.</p><table role="presentation" align="center" cellspacing="0" cellpadding="0"><tr>${codeHtml}</tr></table><p style="font-size:12px;color:#68746c;margin:14px 0 4px">Nusxalash uchun kod:</p><p style="display:inline-block;margin:0;padding:10px 18px;border:1px dashed #9ca3af;border-radius:10px;background:#f8fafc;color:#172b83;font-size:28px;font-weight:800;letter-spacing:7px;user-select:all">${code}</p><p style="font-size:14px;color:#536158;line-height:1.6;margin:18px 0 0">Kod <strong>10 daqiqa</strong> davomida amal qiladi. Kodni bosib ushlab nusxalang. Uni hech kimga bermang.</p><p style="margin:24px 0 8px"><a href="${base}/login?email=${encodeURIComponent(to)}" style="display:inline-block;background:#172b83;color:#fff;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:12px">Orif Store ilovasini ochish</a></p><p style="font-size:12px;color:#68746c">Tasdiqlash sahifasi: <a href="${base}/login?email=${encodeURIComponent(to)}" style="color:#172b83">${base}/login</a></p><p style="font-size:12px;color:#7b8780;margin:18px 0 0">Agar bu so‘rovni siz yubormagan bo‘lsangiz, xatni e’tiborsiz qoldiring.</p><a href="${base}/" style="display:block;margin:24px auto 0;max-width:440px"><img src="${base}/og-image.svg" width="440" alt="Orif Store — ko‘p tilli onlayn do‘kon" style="display:block;width:100%;height:auto;border:0;border-radius:12px"></a><p style="font-size:17px;font-weight:700;color:#172b83;margin:14px 0 5px">Orif Store’ni sinab ko‘ring</p><p style="font-size:13px;color:#536158;margin:0 0 10px">Mahsulotlar va yangiliklar bilan tanishing.</p></td></tr><tr><td style="padding:18px 24px;background:#f8faf9;text-align:center;font-size:12px;line-height:1.8;color:#68746c">Instagram: <a href="https://instagram.com/muhammadiev_678" style="color:#d62976;font-weight:700">@muhammadiev_678</a><br>Yordam: <a href="mailto:${htmlEscape(support)}" style="color:#15803d">${htmlEscape(support)}</a><br><a href="${base}/privacy" style="color:#15803d">Maxfiylik</a> · <a href="${base}/terms" style="color:#15803d">Foydalanish shartlari</a> · <a href="${base}" style="color:#15803d">Orif Store</a></td></tr></table></td></tr></table></body></html>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: mailFrom,
      to: [to],
      subject: "Orif Store — tasdiqlash kodingiz",
      text: `Orif Store email tasdiqlash kodi: ${code}\nKod 10 daqiqa amal qiladi. Uni hech kimga bermang.\nOrif Store’ni ochish: ${base}/login?email=${encodeURIComponent(to)}`,
      html
    })
  });
  if (!response.ok) {
    const responseText = await response.text().catch(() => "");
    let providerMessage = "Email provider rejected the request";
    try {
      const payload = JSON.parse(responseText);
      providerMessage = payload.message || payload.error || providerMessage;
    } catch {}
    throw new Error("Resend HTTP " + response.status + ": " + String(providerMessage).slice(0, 140));
  }
}
async function sendOtp(req, res, body) {
  const email = String(body.email || "").trim().toLowerCase();
  const purpose = body.purpose === "register" ? "register" : "login";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json(res, 400, { error: "Email manzilini to‘g‘ri kiriting." });
  const existingAccount = await getUser(email);
  if (purpose === "register" && existingAccount) return json(res, 409, { error: "Bu email bilan hisob allaqachon mavjud. Qayta ro‘yxatdan o‘tmang — «Kirish / Hisobni tiklash» bo‘limidan foydalaning." });
  if (purpose === "login" && !existingAccount) return json(res, 404, { error: "Bu email bilan hisob topilmadi. Avval bir marta ro‘yxatdan o‘ting." });
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!(await limit("orif:rate:v2:ip:" + sha(ip), 10, 3600))) return json(res, 429, { error: "Juda ko‘p urinish. Keyinroq qayta urinib ko‘ring." });
  if (!(await limit("orif:rate:v2:email:" + sha(email), 5, 3600))) return json(res, 429, { error: "Bu email uchun limit tugadi. Bir soatdan keyin urinib ko‘ring." });
  const existing = await redis("GET", otpKey(email));
  if (existing) {
    const record = JSON.parse(existing);
    const wait = Math.ceil((record.sentAt + RESEND_COOLDOWN * 1000 - Date.now()) / 1000);
    if (wait > 0) return json(res, 429, { error: `Yangi kod so‘rash uchun ${wait} soniya kuting.`, retryAfter: wait });
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const record = { hash: sha(code + env("SESSION_SECRET")), sentAt: Date.now(), attempts: 0, purpose };
  await redis("SET", otpKey(email), JSON.stringify(record), "EX", OTP_TTL);
  try {
    await sendEmail(email, code);
  } catch (e) {
    await redis("DEL", otpKey(email));
    // A failed provider request must not consume the hourly send quota.
    await Promise.all([
      redis("DECR", "orif:rate:v2:ip:" + sha(ip)).catch(() => null),
      redis("DECR", "orif:rate:v2:email:" + sha(email)).catch(() => null)
    ]);
    throw e;
  }
  return json(res, 200, { ok: true, retryAfter: RESEND_COOLDOWN, expiresIn: OTP_TTL });
}
async function verifyOtp(res, body) {
  const identifier = String(body.identifier || body.email || "").trim().toLowerCase();
  const isTelegram = identifier.startsWith("telegram:");
  const code = String(body.code || "").replace(/\D/g, "");
  if ((!isTelegram && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) || !/^\d{6}$/.test(code)) return json(res, 400, { error: "Email yoki 6 xonali kod noto‘g‘ri." });
  const raw = await redis("GET", otpKey(identifier));
  if (!raw) return json(res, 400, { error: "Kod muddati tugagan. Yangi kod so‘rang." });
  const record = JSON.parse(raw);
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    await redis("DEL", otpKey(identifier));
    return json(res, 429, { error: "Urinishlar soni tugadi. Yangi kod so‘rang." });
  }
  const supplied = sha(code + env("SESSION_SECRET"));
  if (supplied !== record.hash) {
    record.attempts += 1;
    await redis("SET", otpKey(identifier), JSON.stringify(record), "EX", OTP_TTL);
    return json(res, 400, { error: "Kod noto‘g‘ri. Qayta tekshiring." });
  }
  const existingUser = await getUser(identifier);
  if (!isTelegram && record.purpose === "register" && existingUser) { await redis("DEL", otpKey(identifier)); return json(res, 409, { error: "Bu email bilan hisob allaqachon mavjud. Kirish bo‘limidan hisobingizni tiklang." }); }
  if (!isTelegram && record.purpose !== "register" && !existingUser) { await redis("DEL", otpKey(identifier)); return json(res, 404, { error: "Hisob topilmadi. Avval ro‘yxatdan o‘ting." }); }
  const isNewUser = !existingUser;
  if (isNewUser && !(await limit("orif:rate:signup:global", 500, 86400))) return json(res, 429, { error: "Bugungi ro‘yxatdan o‘tish limiti to‘ldi. Ertaga qayta urinib ko‘ring." });
  await redis("DEL", otpKey(identifier));
  const user = record.pendingUser || existingUser || { email: identifier, name: identifier.split("@")[0], createdAt: new Date().toISOString() };
  user.lastLoginAt = new Date().toISOString();
  await saveUser(user);
  if (isNewUser) await notifyAdmin("YANGI FOYDALANUVCHI\n"+(user.name||user.email||"Telegram foydalanuvchi")+"\nKirish usuli: "+(user.authProvider||"email"));
  const sessionId = user.authProvider === "telegram" ? "telegram:" + user.telegramId : user.email;
  setCookie(res, "orif_session", createSession(sessionId), SESSION_TTL);
  return json(res, 200, { ok: true, user: { email: user.email || "", name: user.name || "", provider: user.authProvider || record.provider || "email" } });
}
async function googleStart(req, res) {
  if (!env("GOOGLE_CLIENT_ID") || !env("GOOGLE_CLIENT_SECRET") || !site()) return json(res, 503, { error: "Google OAuth kalitlari sozlanmagan." });
  const state = randomBytes(24).toString("hex");
  const intent = new URL(req.url, site()).searchParams.get("intent") === "register" ? "register" : "login";
  // Keep OAuth state and intent in one cookie. This avoids intermediary
  // response-header handling collapsing multiple Set-Cookie values.
  setCookie(res, "orif_oauth", state + "." + intent, 600, "/api/auth", "orif.store");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"),
    redirect_uri: site() + "/api/auth?action=google-callback",
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account"
  }).toString();
  res.statusCode = 302;
  res.setHeader("Location", url.toString());
  res.end();
}
async function googleCallback(req, res) {
  const query = new URL(req.url, site()).searchParams;
  const oauthParts = String(cookies(req).orif_oauth || "").split(".");
  // Read the former two-cookie format as a backward-compatible fallback.
  const stateCookie = oauthParts[0] || cookies(req).orif_oauth_state;
  const intent = oauthParts[1] || cookies(req).orif_oauth_intent || "login";
  clearCookie(res, "orif_oauth", "/api/auth", "orif.store");
  clearCookie(res, "orif_oauth_state", "/api/auth", "orif.store");
  clearCookie(res, "orif_oauth_intent", "/api/auth", "orif.store");
  if (!stateCookie || query.get("state") !== stateCookie || !query.get("code")) {
    res.statusCode = 302; res.setHeader("Location", "/?auth_error=google"); return res.end();
  }
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: query.get("code"),
      client_id: env("GOOGLE_CLIENT_ID"),
      client_secret: env("GOOGLE_CLIENT_SECRET"),
      redirect_uri: site() + "/api/auth?action=google-callback",
      grant_type: "authorization_code"
    })
  });
  if (!tokenResponse.ok) throw new Error("Google sign-in failed");
  const tokens = await tokenResponse.json();
  const infoResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: "Bearer " + tokens.access_token }
  });
  if (!infoResponse.ok) throw new Error("Google profile could not be verified");
  const info = await infoResponse.json();
  if (!info.email || info.email_verified !== true) throw new Error("Google email is not verified");
  const email = String(info.email).toLowerCase();
  const existingGoogleUser = await getUser(email);
  if (intent === "register" && existingGoogleUser) { res.statusCode = 302; res.setHeader("Location", "/register?error=already_registered"); return res.end(); }
  if (intent !== "register" && !existingGoogleUser) { res.statusCode = 302; res.setHeader("Location", "/login?error=no_account"); return res.end(); }
  if (!existingGoogleUser && !(await limit("orif:rate:signup:global", 500, 86400))) { res.statusCode = 302; res.setHeader("Location", "/register?error=signup_limit"); return res.end(); }
  const user = existingGoogleUser || { email, createdAt: new Date().toISOString() };
  user.name = info.name || user.name || email.split("@")[0];
  user.authProvider = "google";
  user.googleSub = info.sub;
  user.lastLoginAt = new Date().toISOString();
  await saveUser(user);
  if (!existingGoogleUser) await notifyAdmin("YANGI FOYDALANUVCHI\n"+user.name+"\nKirish usuli: Google");
  setCookie(res, "orif_session", createSession(email), SESSION_TTL);
  res.statusCode = 302;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Location", "/?auth=success#catalog");
  res.end();
}
async function telegramLogin(res, body) {
  if (!env("BOT_TOKEN")) return json(res, 503, { error: "Telegram bot token serverda sozlanmagan." });
  const fields = Object.fromEntries(Object.entries(body || {}).filter(([key]) => key !== "hash").map(([key, value]) => [key, String(value)]));
  const suppliedHash = String(body.hash || "");
  if (!/^[a-f0-9]{64}$/i.test(suppliedHash) || !fields.id || !fields.auth_date) return json(res, 400, { error: "Telegram ma’lumotlari noto‘g‘ri." });
  const authDate = Number(fields.auth_date);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate > now + 60 || now - authDate > 86400) return json(res, 401, { error: "Telegram tasdiqlash muddati tugagan. Qayta urinib ko‘ring." });
  const dataCheckString = Object.keys(fields).sort().map(key => key + "=" + fields[key]).join("\n");
  const secretKey = createHash("sha256").update(env("BOT_TOKEN")).digest();
  const expected = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const actualBuffer = Buffer.from(suppliedHash, "hex");
  if (expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) return json(res, 401, { error: "Telegram hisobini tasdiqlab bo‘lmadi." });
  const telegramId = String(fields.id);
  if (!/^\d{1,20}$/.test(telegramId)) return json(res, 400, { error: "Telegram ID noto‘g‘ri." });
  const identifier = "telegram:" + telegramId;
  const user = (await getUser(identifier)) || { authProvider: "telegram", telegramId, createdAt: new Date().toISOString() };
  user.authProvider = "telegram";
  user.telegramId = telegramId;
  user.name = [fields.first_name, fields.last_name].filter(Boolean).join(" ") || fields.username || "Telegram foydalanuvchisi";
  if (fields.username) user.username = fields.username;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const challengeKey = otpKey(identifier);
  const record = { hash: sha(code + env("SESSION_SECRET")), sentAt: Date.now(), attempts: 0, pendingUser: user, provider: "telegram" };
  await redis("SET", challengeKey, JSON.stringify(record), "EX", OTP_TTL);
  const sent = await fetch("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/sendMessage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: telegramId, text: "Orif Store tasdiqlash kodingiz: " + code + "\nKod 10 daqiqa amal qiladi. Uni hech kimga bermang." })
  });
  const sentData = await sent.json().catch(() => ({}));
  if (!sent.ok || !sentData.ok) {
    await redis("DEL", challengeKey);
    return json(res, 400, { error: "Botga kod yuborilmadi. Avval @Playingshop_bot botiga /start yuboring." });
  }
  return json(res, 200, { ok: true, challenge: "telegram", telegramId, expiresIn: OTP_TTL });
}

async function startTelegramOnboarding(req, res) {
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!(await limit("orif:rate:tg-register:" + sha(ip), 5, 3600))) return json(res, 429, { error: "Telegram orqali ro‘yxatdan o‘tish urinishlari cheklangan. Bir soatdan keyin qayta urinib ko‘ring." });
  if (!env("BOT_TOKEN")) return json(res, 503, { error: "Telegram bot sozlanmagan." });
  const webhookSecret = sha(env("BOT_TOKEN"));
  const webhookResponse = await fetch("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/setWebhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: site() + "/api/telegram-webhook",
      secret_token: webhookSecret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false
    })
  });
  const webhookData = await webhookResponse.json().catch(() => ({}));
  if (!webhookResponse.ok || !webhookData.ok) return json(res, 503, { error: "Telegram bot webhook sozlanmadi. Bot tokeni va serverni tekshiring." });
  const token = randomBytes(24).toString("hex");
  await redis("SET", "orif:tg:onboard:" + token, JSON.stringify({ status: "waiting", createdAt: Date.now() }), "EX", 1800);
  return json(res, 200, { ok: true, token, botUrl: "https://t.me/Playingshop_bot?start=" + token });
}
async function startTelegramQuickLogin(req, res, purpose = "quick_login") {
  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  if (!(await limit("orif:rate:tg-login:" + sha(ip), 10, 3600))) return json(res, 429, { error: "Telegram orqali kirish urinishlari cheklangan. Keyinroq qayta urinib ko‘ring." });
  if (!env("BOT_TOKEN")) return json(res, 503, { error: "Telegram bot sozlanmagan." });
  // Quick login must register the webhook too; otherwise /start updates are never delivered.
  const webhookResponse = await fetch("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/setWebhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: site() + "/api/telegram-webhook",
      secret_token: sha(env("BOT_TOKEN")),
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false
    })
  });
  const webhookData = await webhookResponse.json().catch(() => ({}));
  if (!webhookResponse.ok || !webhookData.ok) {
    console.error("[Orif Store Telegram] setWebhook failed:", webhookData.description || webhookResponse.status);
    return json(res, 503, { error: "Telegram bot ulanishi sozlanmadi. Keyinroq qayta urinib ko‘ring." });
  }
  const token = randomBytes(24).toString("hex");
  await redis("SET", "orif:tg:onboard:" + token, JSON.stringify({ status: "waiting", purpose, createdAt: Date.now() }), "EX", 1800);
  return json(res, 200, { ok: true, token, botUrl: "https://t.me/Playingshop_bot?start=" + token });
}
async function telegramOnboardingStatus(req, res) {
  const token = new URL(req.url, site()).searchParams.get("token") || "";
  if (!/^[a-f0-9]{48}$/.test(token)) return json(res, 400, { error: "Sessiya havolasi noto‘g‘ri." });
  const key = "orif:tg:onboard:" + token;
  const raw = await redis("GET", key);
  if (!raw) return json(res, 404, { error: "Telegram sessiyasi tugagan. Qayta boshlang." });
  const record = JSON.parse(raw);
  if (record.status === "otp_sent") {
    const identifier = "telegram:" + String(record.telegramId || "");
    const challengeRaw = await redis("GET", otpKey(identifier));
    const challenge = challengeRaw ? JSON.parse(challengeRaw) : null;
    const user = challenge?.pendingUser || await getUser(identifier);
    if (!user) return json(res, 409, { error: "Telegram profili topilmadi. Profil yaratish yoki tiklashni qayta boshlang." });
    user.lastLoginAt = new Date().toISOString();
    await saveUser(user);
    await redis("DEL", otpKey(identifier));
    record.status = "authenticated";
    record.authenticatedAt = new Date().toISOString();
    await redis("SET", key, JSON.stringify(record), "EX", 1800);
  }
  if (record.status === "authenticated") {
    const identifier = "telegram:" + String(record.telegramId || "");
    if (!/^telegram:\d{1,20}$/.test(identifier)) return json(res, 400, { error: "Telegram hisobi aniqlanmadi." });
    const user = await getUser(identifier);
    if (!user) return json(res, 404, { error: "Telegram profili saqlanmadi. Qayta urinib ko‘ring." });
    user.lastLoginAt = new Date().toISOString();
    await saveUser(user);
    setCookie(res, "orif_session", createSession(identifier), SESSION_TTL);
    return json(res, 200, { status: "authenticated", telegramId: record.telegramId, user: { email: user.email || "", name: user.name || "", provider: "telegram" } });
  }
  return json(res, 200, { status: record.status, telegramId: record.telegramId || null });
}

async function me(req, res) {
  const session = readSession(req);
  if (!session) return json(res, 200, { user: null });
  const user = await getUser(session.sub);
  if (!user) return json(res, 200, { user: null });
  return json(res, 200, { user: { email: user.email || "", name: user.name || "", provider: user.authProvider || "email", username: user.username || "", profile: user.profile || null } });
}

export default async function handler(req, res) {
  let action = "unknown";
  try {
    const missing = requireConfig();
    if (missing.length) return json(res, 503, { error: "Server sozlamalari to‘liq emas.", missing });
    action = new URL(req.url, site()).searchParams.get("action") || "me";
    if (action === "google-start" && req.method === "GET") return await googleStart(req, res);
    if (action === "google-callback" && req.method === "GET") return await googleCallback(req, res);
    if (action === "telegram-start" && req.method === "POST") { if (!sameOrigin(req)) return json(res, 403, { error: "So‘rov manbasi tasdiqlanmadi." }); return await startTelegramOnboarding(req, res); }
    if (action === "telegram-status" && req.method === "GET") return await telegramOnboardingStatus(req, res);
    if (action === "telegram-quick-start" && req.method === "POST") { if (!sameOrigin(req)) return json(res, 403, { error: "So‘rov manbasi tasdiqlanmadi." }); return await startTelegramQuickLogin(req, res, "quick_login"); }
    if (action === "telegram-restore-start" && req.method === "POST") { if (!sameOrigin(req)) return json(res, 403, { error: "So‘rov manbasi tasdiqlanmadi." }); return await startTelegramQuickLogin(req, res, "restore"); }
    if (action === "me" && req.method === "GET") return await me(req, res);
    if (action === "logout" && req.method === "POST") {
      clearCookie(res, "orif_session");
      clearCookie(res, "orif_admin");
      return json(res, 200, { ok: true });
    }
    if (!sameOrigin(req)) return json(res, 403, { error: "So‘rov manbasi tasdiqlanmadi." });
    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
    const body = await readBody(req);
    if (action === "admin-unlock") {
      const session = readSession(req);
      if (!session || !isAdminEmail(session.sub)) return json(res, 403, { error: "Admin hisobiga ruxsat yo‘q." });
      const id = sha(String(session.sub).toLowerCase());
      const lockedKey = "orif:admin:locked:" + id;
      if (await redis("GET", lockedKey)) return json(res, 423, { error: "Admin paneli xavfsizlik sababli 24 soatga bloklangan." });
      const failKey = "orif:admin:pin-fail:" + id;
      const failures = Number(await redis("GET", failKey) || 0);
      const recoveryUsed = Boolean(await redis("GET", "orif:admin:recovery-used:" + id));
      if (failures >= 3) return json(res, 429, { error: recoveryUsed ? "Email orqali tiklash imkoniyati hozircha ishlatib bo‘lingan." : "Uchta urinish tugadi. Email orqali oxirgi tiklash imkoniyatidan foydalaning.", recoveryAvailable: !recoveryUsed });
      const configuredCode = env("ADMIN_ACCESS_CODE");
      const storedHash = await redis("GET", "orif:admin:pin-hash:" + id);
      if (!configuredCode && !storedHash) return json(res, 503, { error: "Admin kirish kodi serverda sozlanmagan." });
      const supplied = Buffer.from(sha(String(body.code || "") + env("SESSION_SECRET")));
      const expected = Buffer.from(storedHash || sha(configuredCode + env("SESSION_SECRET")));
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        const n = Number(await redis("INCR", failKey));
        if (n === 1) await redis("EXPIRE", failKey, 86400);
        const available = n >= 3 && !(await redis("GET", "orif:admin:recovery-used:" + id));
        return json(res, 401, { error: n >= 3 ? "Uchta urinish tugadi. Email orqali oxirgi tiklash imkoniyatidan foydalaning." : "Admin kodi noto‘g‘ri. Qolgan urinish: " + (3 - n), recoveryAvailable: available });
      }
      await redis("DEL", failKey);
      setCookie(res, "orif_admin", createAdminSession(session.sub), 12 * 60 * 60);
      return json(res, 200, { ok: true });
    }
    if (action === "admin-recovery-send") {
      const session = readSession(req);
      if (!session || !isAdminEmail(session.sub)) return json(res, 403, { error: "Admin hisobiga ruxsat yo‘q." });
      const id = sha(String(session.sub).toLowerCase());
      if (await redis("GET", "orif:admin:locked:" + id)) return json(res, 423, { error: "Admin paneli 24 soatga bloklangan." });
      const failures = Number(await redis("GET", "orif:admin:pin-fail:" + id) || 0);
      if (failures < 3) return json(res, 403, { error: "Email orqali tiklash faqat uchta noto‘g‘ri urinishdan keyin ochiladi." });
      const recoveryEmail = (env("ADMIN_RECOVERY_EMAIL") || "muhammadievorif775@gmail.com").trim().toLowerCase();
      if (String(session.sub).toLowerCase() !== recoveryEmail) return json(res, 403, { error: "Admin email tiklash manziliga mos kelmaydi." });
      const usedKey = "orif:admin:recovery-used:" + id;
      const claimed = await redis("SET", usedKey, "1", "NX", "EX", 86400);
      if (claimed !== "OK") return json(res, 429, { error: "Oxirgi email orqali tiklash imkoniyati allaqachon ishlatilgan." });
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      await redis("SET", "orif:admin:recovery-otp:" + id, sha(code + env("SESSION_SECRET")), "EX", 300);
      try {
        await sendEmail(recoveryEmail, code);
      } catch (error) {
        await redis("DEL", usedKey, "orif:admin:recovery-otp:" + id);
        throw error;
      }
      return json(res, 200, { ok: true, expiresIn: 300, message: "Bir martalik tiklash kodi admin emailiga yuborildi." });
    }
    if (action === "admin-recovery-verify") {
      const session = readSession(req);
      if (!session || !isAdminEmail(session.sub)) return json(res, 403, { error: "Admin hisobiga ruxsat yo‘q." });
      const id = sha(String(session.sub).toLowerCase());
      const lockedKey = "orif:admin:locked:" + id;
      if (await redis("GET", lockedKey)) return json(res, 423, { error: "Admin paneli 24 soatga bloklangan." });
      const failKey = "orif:admin:pin-fail:" + id;
      if (Number(await redis("GET", failKey) || 0) < 3 || !(await redis("GET", "orif:admin:recovery-used:" + id))) return json(res, 403, { error: "Tiklash jarayoni ochilmagan." });
      const newCode = String(body.newCode || "");
      if (newCode.length < 12 || newCode.length > 128) return json(res, 400, { error: "Yangi admin kodi kamida 12 ta belgidan iborat bo‘lsin." });
      const otpKey = "orif:admin:recovery-otp:" + id;
      const expectedHash = await redis("GET", otpKey);
      if (!expectedHash) {
        await redis("SET", lockedKey, "1", "EX", 86400);
        return json(res, 423, { error: "Tiklash kodi muddati tugadi. Admin paneli 24 soatga bloklandi." });
      }
      const suppliedHash = Buffer.from(sha(String(body.code || "").replace(/[^0-9]/g, "") + env("SESSION_SECRET")));
      const expected = Buffer.from(expectedHash);
      if (suppliedHash.length !== expected.length || !timingSafeEqual(suppliedHash, expected)) {
        await redis("DEL", otpKey);
        await redis("SET", lockedKey, "1", "EX", 86400);
        return json(res, 423, { error: "Email tasdiqlash kodi noto‘g‘ri. Admin paneli 24 soatga bloklandi." });
      }
      await redis("SET", "orif:admin:pin-hash:" + id, sha(newCode + env("SESSION_SECRET")));
      await redis("DEL", otpKey, failKey);
      setCookie(res, "orif_admin", createAdminSession(session.sub), 12 * 60 * 60);
      return json(res, 200, { ok: true, message: "Yangi admin kodi saqlandi." });
    }
    if (action === "send-otp") return await sendOtp(req, res, body);
    if (action === "verify-otp") return await verifyOtp(res, body);
    if (action === "telegram-link-start") {
      const session=readSession(req);if(!session)return json(res,401,{error:"Avval hisobga kiring."});
      const user=await getUser(session.sub);if(!user)return json(res,404,{error:"Hisob topilmadi."});
      if(user.telegramId)return json(res,409,{error:"Telegram hisobi allaqachon bog‘langan."});
      const token=randomBytes(24).toString("hex");
      await redis("SET","orif:tg:link:"+token,JSON.stringify({identifier:session.sub,createdAt:new Date().toISOString()}),"EX",900);
      const bot=(env("BOT_USERNAME")||"Playingshop_bot").replace(/^@/,"");
      return json(res,200,{ok:true,url:"https://t.me/"+bot+"?start=link_"+token,expiresIn:900});
    }
    if (action === "save-profile") {
      const session = readSession(req);
      if (!session) return json(res, 401, { error: "Avval hisobga kiring." });
      const user = await getUser(session.sub);
      if (!user) return json(res, 404, { error: "Hisob topilmadi." });
      const firstName = String(body.firstName || "").trim().slice(0, 80);
      const lastName = String(body.lastName || "").trim().slice(0, 80);
      const phone = String(body.phone || "").trim().slice(0, 30);
      const country = String(body.country || "").trim().slice(0, 80);
      const city = String(body.city || "").trim().slice(0, 100);
      const address = String(body.address || "").trim().slice(0, 500);
      if (!firstName || !lastName || !/^\+?[0-9 ()-]{7,25}$/.test(phone) || !country || !city || !address) return json(res, 400, { error: "Barcha majburiy profil maydonlarini to‘ldiring." });
      if (body.privacyConsent !== true || body.termsConsent !== true) return json(res, 400, { error: "Maxfiylik siyosati va foydalanish shartlariga rozilik kerak." });
      const lat = Number(body.latitude), lng = Number(body.longitude);
      user.name = firstName + " " + lastName;
      user.profile = { ...(user.profile||{}), firstName, lastName, phone, country, city, address, location: Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { latitude: lat, longitude: lng } : null, consent: { privacy: true, terms: true, version: String(body.consentVersion || "2026-12-29-v2"), acceptedAt: new Date().toISOString() }, updatedAt: new Date().toISOString() };
      await saveUser(user);
      return json(res, 200, { ok: true, user: { name: user.name, profile: user.profile } });
    }
    if (action === "delete-account") {
      const session = readSession(req);
      if (!session) return json(res, 401, { error: "Avval hisobga kiring." });
      const deletingUser=await getUser(session.sub);
      await redis("DEL", userKey(session.sub));
      if(deletingUser?.telegramId)await redis("DEL","orif:user:telegram:"+String(deletingUser.telegramId));
      await redis("DEL", otpKey(session.sub));
      const orderRaw = await redis("GET", "orif:store:orders");
      if (orderRaw) {
        const allOrders = JSON.parse(orderRaw);
        const retainedOrders = allOrders.filter(order => order.user !== session.sub);
        if (retainedOrders.length !== allOrders.length) await redis("SET", "orif:store:orders", JSON.stringify(retainedOrders));
      }
      clearCookie(res, "orif_session");
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: "Endpoint topilmadi." });
  } catch (error) {
    const status = error.message === "Request too large" ? 413 : 500;
    const errorName = String(error?.name || "Error").slice(0, 60);
    const errorMessage = String(error?.message || "Unknown error")
      .replace(/Bearer\\s+\\S+/gi, "Bearer [redacted]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, "[email]")
      .slice(0, 200);
    console.error("[Orif Store API]", { action, errorName, errorMessage });
    return json(res, status, { error: status === 413 ? "So‘rov hajmi katta." : "Serverda xatolik yuz berdi. Keyinroq urinib ko‘ring." });
  }
}
