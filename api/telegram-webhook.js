import { createHash, randomInt } from "node:crypto";

const env = (key) => process.env[key] || "";
const site = () => (env("SITE_URL") || "https://www.orif.store").replace(/\/$/, "");
const otpKey = (identifier) => "orif:otp:" + Buffer.from(String(identifier).toLowerCase()).toString("base64url");
const userKey = (telegramId) => "orif:user:telegram:" + String(telegramId);
const onboardKey = (token) => "orif:tg:onboard:" + token;
const chatKey = (chatId) => "orif:tg:chat:" + chatId;
const sha = (value) => createHash("sha256").update(value).digest("hex");

async function redis(...command) {
  const url = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
  const token = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
  if (!url || !token) throw new Error("Redis is not configured");
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(command)
  });
  if (!response.ok) throw new Error("Redis request failed");
  const data = await response.json();
  if (data.error) throw new Error("Redis operation failed");
  return data.result;
}
async function telegram(method, body) {
  const response = await fetch("https://api.telegram.org/bot" + env("BOT_TOKEN") + "/" + method, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
async function send(chatId, text, extra = {}) {
  const lang = String(await redis("GET", "orif:tg:lang:" + chatId) || "uz");
  const phrases = {
    "Orif Store ro‘yxatdan o‘tish.\n\n1/7. Ismingizni kiriting:": {
      tg:"Orif Store сабти ном.\n\n1/7. Номи худро ворид кунед:",
      ru:"Регистрация Orif Store.\n\n1/7. Введите имя:",
      tr:"Orif Store kaydı.\n\n1/7. Adınızı girin:",
      en:"Orif Store registration.\n\n1/7. Enter your first name:"
    },
    "2/7. Familiyangizni kiriting:":{tg:"2/7. Насабатонро ворид кунед:",ru:"2/7. Введите фамилию:",tr:"2/7. Soyadınızı girin:",en:"2/7. Enter your last name:"},
    "3/7. Telefon raqamingizni pastdagi tugma orqali yuboring. Bu raqam Telegram hisobingizga tegishli bo‘lishi kerak.":{tg:"3/7. Рақами телефони худро бо тугмаи зер фиристед. Рақам бояд ба ҳисоби Telegram-и шумо тааллуқ дошта бошад.",ru:"3/7. Отправьте номер телефона кнопкой ниже. Номер должен принадлежать вашему аккаунту Telegram.",tr:"3/7. Telefon numaranızı aşağıdaki düğmeyle gönderin. Numara Telegram hesabınıza ait olmalıdır.",en:"3/7. Share your phone number using the button below. It must belong to your Telegram account."},
    "4/7. Mamlakatingizni kiriting (masalan, Türkiye):":{tg:"4/7. Кишвари худро ворид кунед (масалан, Türkiye):",ru:"4/7. Введите страну (например, Türkiye):",tr:"4/7. Ülkenizi girin (ör. Türkiye):",en:"4/7. Enter your country (for example, Türkiye):"},
    "5/7. Shahar yoki tumanni kiriting:":{tg:"5/7. Шаҳр ё ноҳияро ворид кунед:",ru:"5/7. Введите город или район:",tr:"5/7. Şehir veya ilçeyi girin:",en:"5/7. Enter your city or district:"},
    "6/7. To‘liq yetkazib berish manzilingizni kiriting (ko‘cha, uy, xonadon va mo‘ljal):":{tg:"6/7. Суроғаи пурраи расониданро ворид кунед:",ru:"6/7. Введите полный адрес доставки:",tr:"6/7. Tam teslimat adresinizi girin:",en:"6/7. Enter your full delivery address:"},
    "7/7. Quyidagi hujjatlarni o‘qing va ikkala rozilikni alohida bering:\n\nMaxfiylik: ":{tg:"7/7. Ҳуҷҷатҳои зеринро хонед ва ба ҳар ду алоҳида розӣ шавед:\n\nМахфият: ",ru:"7/7. Прочитайте документы и отдельно подтвердите оба согласия:\n\nКонфиденциальность: ",tr:"7/7. Belgeleri okuyun ve iki onayı ayrı ayrı verin:\n\nGizlilik: ",en:"7/7. Read the documents and give both consents separately:\n\nPrivacy: "},
    "Til tanlandi: ":{tg:"Забон интихоб шуд: ",ru:"Выбран язык: ",tr:"Seçilen dil: ",en:"Language selected: "},
    "Orif Store botiga xush kelibsiz! Tilni o‘zgartirish uchun 🌐 Til / Language tugmasini bosing. Do‘konga kirish: ":{tg:"Orif Store ботига хуш омадед! Барои иваз кардани забон тугмаи 🌐-ро пахш кунед. Дӯкон: ",ru:"Добро пожаловать в бот Orif Store! Чтобы сменить язык, нажмите 🌐 Язык. Магазин: ",tr:"Orif Store botuna hoş geldiniz! Dili değiştirmek için 🌐 Dil düğmesine basın. Mağaza: ",en:"Welcome to the Orif Store bot! Tap 🌐 Language to change the language. Store: "},
    "Ikkala hujjatga ham alohida tugmalar orqali rozilik bering.":{tg:"Ба ҳар ду ҳуҷҷат бо тугмаҳои алоҳида розӣ шавед.",ru:"Подтвердите оба документа отдельными кнопками.",tr:"Her iki belgeyi ayrı düğmelerle onaylayın.",en:"Accept both documents using their separate buttons."},
    "GPS ixtiyoriy. Joylashuv tugmasini bosing yoki «O‘tkazib yuborish» deb yozing.":{tg:"GPS ихтиёрӣ аст. Тугмаи ҷойгиршавиро пахш кунед ё «Гузаронидан» нависед.",ru:"GPS необязателен. Нажмите кнопку геолокации или напишите «Пропустить».",tr:"GPS isteğe bağlıdır. Konum düğmesine basın veya «Atla» yazın.",en:"GPS is optional. Tap the location button or type “Skip”."},
    "Tasdiqlash kodi yuborilgan. Kodni Orif Store saytiga kiriting.":{tg:"Рамзи тасдиқ фиристода шуд. Онро дар сайти Orif Store ворид кунед.",ru:"Код отправлен. Введите его на сайте Orif Store.",tr:"Doğrulama kodu gönderildi. Kodu Orif Store sitesine girin.",en:"Your verification code was sent. Enter it on the Orif Store website."}
  };
  let localized = text;
  if (lang !== "uz" && phrases[text]?.[lang]) localized = phrases[text][lang];
  return telegram("sendMessage", { chat_id: chatId, text: localized, ...extra });
}
const keyboard = (rows, resize = true) => ({ keyboard: [...rows, [{ text: "🌐 Til / Language" }]], resize_keyboard: resize, one_time_keyboard: false });
const languageNames = { uz: "O‘zbekcha", tg: "Тоҷикӣ", ru: "Русский", tr: "Türkçe", en: "English" };
async function languageMenu(chatId) {
  return send(chatId, "🌐 Orif Store bot tilini tanlang / Забонро интихоб кунед / Choose language:", { reply_markup: { inline_keyboard: [[{text:"🇺🇿 O‘zbekcha",callback_data:"lang:uz"},{text:"🇹🇯 Тоҷикӣ",callback_data:"lang:tg"}],[{text:"🇷🇺 Русский",callback_data:"lang:ru"},{text:"🇹🇷 Türkçe",callback_data:"lang:tr"}],[{text:"🇬🇧 English",callback_data:"lang:en"}]] } });
}
async function getState(chatId) {
  const raw = await redis("GET", chatKey(chatId));
  return raw ? JSON.parse(raw) : null;
}
async function putState(chatId, state) {
  await redis("SET", chatKey(chatId), JSON.stringify(state), "EX", 3600);
}
async function showProfileOptions(chatId) {
  return send(chatId, "👤 ORIF STORE PROFILI\n\nBu Telegram hisobiga bog‘langan profil topilmadi. Quyidagilardan birini tanlang:", {reply_markup:{inline_keyboard:[
    [{text:"🔵 Google orqali kirish",url:site()+"/?openAuth=1"}],
    [{text:"♻️ Telegram profilini tiklash",callback_data:"profile:restore"}],
    [{text:"📝 Telegramda profil yaratish",callback_data:"profile:create"}],
    [{text:"🛍 Do‘konni ochish",web_app:{url:site()}}]
  ]}});
}
async function showProfileDashboard(chatId,user) {
  const profile=user.profile||{},raw=await redis("GET","orif:store:orders"),all=raw?JSON.parse(raw):[];
  const orders=all.filter(o=>o.user==="telegram:"+String(chatId)||(user.email&&o.user===user.email));
  const completed=orders.filter(o=>o.status==="completed"),spent=completed.reduce((s,o)=>s+Number(o.total||0),0);
  const currency=completed[0]?.currency||orders[0]?.currency||"TRY",last=orders[0];
  const labels={new:"Yangi",confirmed:"Tasdiqlangan",shipped:"Yo‘lda",completed:"Yakunlangan",cancelled:"Bekor qilingan"};
  const name=user.name||[profile.firstName,profile.lastName].filter(Boolean).join(" ")||"Foydalanuvchi";
  const address=[profile.country,profile.city,profile.address].filter(Boolean).join(", ")||"Kiritilmagan";
  const message="👤 SHAXSIY PROFIL\n\nIsm: "+name+"\nTelefon: "+(profile.phone||"Kiritilmagan")+"\nManzil: "+address+"\nTelegram ID: "+chatId+
    "\n\n📊 STATISTIKA\nBuyurtmalar: "+orders.length+"\nYakunlangan: "+completed.length+"\nXaridlar jami: "+spent.toFixed(2)+" "+currency+
    "\nOxirgi buyurtma: "+(last?last.id+" · "+(labels[last.status]||last.status):"Hozircha yo‘q")+"\n\nKerakli bo‘limni tanlang:";
  return send(chatId,message,{reply_markup:{inline_keyboard:[
    [{text:"📦 Buyurtmalarim",callback_data:"profile:orders"},{text:"🛍 Do‘kon",web_app:{url:site()}}],
    [{text:"✉️ Adminga yozish / Support",callback_data:"support:message"}],
    [{text:"⭐ Baholash",callback_data:"profile:feedback"},{text:"🔄 Yangilash",callback_data:"profile:home"}],
    [{text:"🌐 Til / Language",callback_data:"profile:language"}]
  ]}});
}
async function showUserOrders(chatId,user) {
  const raw=await redis("GET","orif:store:orders"),all=raw?JSON.parse(raw):[];
  const orders=all.filter(o=>o.user==="telegram:"+String(chatId)||(user.email&&o.user===user.email)).slice(0,8);
  const labels={new:"Yangi",confirmed:"Tasdiqlangan",shipped:"Yo‘lda",completed:"Yakunlangan",cancelled:"Bekor qilingan"};
  if(!orders.length)return send(chatId,"Hozircha buyurtmalaringiz yo‘q.",{reply_markup:{inline_keyboard:[[{text:"👤 Profilim",callback_data:"profile:home"},{text:"🛍 Do‘kon",web_app:{url:site()}}]]}});
  const lines=orders.map(o=>"• "+o.id+" — "+(labels[o.status]||o.status)+" — "+Number(o.total||0).toFixed(2)+" "+(o.currency||"TRY")+"\n  "+new Date(o.createdAt).toLocaleDateString("uz-UZ")).join("\n");
  return send(chatId,"📦 BUYURTMALARIM\n\n"+lines,{reply_markup:{inline_keyboard:[[{text:"👤 Profilim",callback_data:"profile:home"},{text:"✉️ Support",callback_data:"support:message"}]]}});
}
async function showHome(chatId) {
  const raw=await redis("GET",userKey(chatId));
  if(!raw)return showProfileOptions(chatId);
  try{return showProfileDashboard(chatId,JSON.parse(raw))}catch{return showProfileOptions(chatId)}
}
async function updateOnboarding(token, patch) {
  const raw = await redis("GET", onboardKey(token));
  if (!raw) return;
  const current = JSON.parse(raw);
  await redis("SET", onboardKey(token), JSON.stringify({ ...current, ...patch }), "EX", 1800);
}
async function begin(chatId, token) {
  if(token.startsWith("link_")){
    const linkToken=token.slice(5);if(!/^[a-f0-9]{48}$/.test(linkToken))return send(chatId,"Telegram bog‘lash havolasi noto‘g‘ri.");
    const linkRaw=await redis("GET","orif:tg:link:"+linkToken);if(!linkRaw)return send(chatId,"Bog‘lash havolasi eskirgan. Ilovadan yangi havola oling.");
    const link=JSON.parse(linkRaw),identifier=String(link.identifier||"");
    const accountKey=identifier.startsWith("telegram:")?userKey(identifier.slice(9)):"orif:user:"+Buffer.from(identifier.toLowerCase()).toString("base64url");
    const accountRaw=await redis("GET",accountKey);if(!accountRaw)return send(chatId,"Orif Store hisobi topilmadi. Ilovaga qaytib qayta urinib ko‘ring.");
    const user=JSON.parse(accountRaw),existingRaw=await redis("GET",userKey(chatId));
    if(user.telegramId&&String(user.telegramId)!==String(chatId))return send(chatId,"Bu Orif Store hisobiga boshqa Telegram akkaunti bog‘langan.");
    if(existingRaw){let linked;try{linked=JSON.parse(existingRaw)}catch{}if(linked&&linked.email&&user.email&&String(linked.email).toLowerCase()!==String(user.email).toLowerCase())return send(chatId,"Bu Telegram akkaunti boshqa Orif Store hisobiga allaqachon bog‘langan.");}
    user.telegramId=String(chatId);user.telegramUsername=String((await redis("GET","orif:tg:username:"+chatId))||"");
    user.profile=user.profile||{};user.profile.telegramConnectedAt=new Date().toISOString();user.profile.feedbackReminders=user.profile.feedbackReminders===true;
    await redis("SET",accountKey,JSON.stringify(user));await redis("SET",userKey(chatId),JSON.stringify(user));await redis("DEL","orif:tg:link:"+linkToken);
    return send(chatId,"Telegram hisobingiz Orif Store profilingizga muvaffaqiyatli bog‘landi. Avtomatik baholash eslatmalarini olishni xohlaysizmi?",{reply_markup:{inline_keyboard:[[{text:"🔔 Ha, har 2 kunda",callback_data:"feedback:reminders:on"},{text:"Hozircha yo‘q",callback_data:"feedback:reminders:off"}],[{text:"⭐ Hozir baholash",callback_data:"feedback:rating:5"}]]}});
  }
  if (!/^[a-f0-9]{48}$/.test(token)) {
    await send(chatId, "Orif Store ro‘yxatdan o‘tishni saytdan boshlang: " + site());
    return;
  }
  const raw = await redis("GET", onboardKey(token));
  if (!raw) {
    await send(chatId, "Bu ro‘yxatdan o‘tish havolasi eskirgan. Saytga qaytib, Telegram orqali kirishni qayta bosing.");
    return;
  }
  const onboard = JSON.parse(raw);
  if (onboard.purpose !== "quick_login" && onboard.purpose !== "restore") {
    const priorAccount = await redis("GET", userKey(String(chatId)));
    if (priorAccount) {
      await updateOnboarding(token, { status: "already_registered", telegramId: String(chatId) });
      await send(chatId, "Bu Telegram hisobida Orif Store profili allaqachon mavjud. Yangi profil ochmang — saytga qaytib «Profilni tiklash» orqali profilingizni oching: " + site());
      return;
    }
  }
  if (onboard.purpose === "quick_login" || onboard.purpose === "restore") {
    if (onboard.status !== "waiting") {
      await send(chatId, "Bu profilni tiklash havolasi allaqachon ishlatilgan. Saytda yangi kod so‘rang.");
      return;
    }
    const telegramId = String(chatId);
    const existingUser = await redis("GET", userKey(telegramId));
    if (!existingUser) {
      await updateOnboarding(token, { status: "no_account", telegramId });
      await send(chatId, "Bu Telegram hisobida Orif Store profili topilmadi. Avval saytda «Yangi profil yaratish» usulini tanlang.");
      return;
    }
    const user = JSON.parse(existingUser);
    const profile = user.profile || {};
    const complete = Boolean(profile.firstName && profile.lastName && profile.phone && profile.country && profile.city && profile.address);
    if (!complete) {
      const state = {
        token,
        step: "firstName",
        mode: onboard.purpose,
        existingUser: user,
        profile: { ...profile },
        consent: { privacy: Boolean(profile.consent?.privacy), terms: Boolean(profile.consent?.terms) },
        chatId: String(chatId),
        username: user.username || ""
      };
      await putState(chatId, state);
      await updateOnboarding(token, { status: "collecting", telegramId, purpose: onboard.purpose });
      await send(chatId, "Hisobingiz topildi, lekin profil ma’lumotlari to‘liq emas. Kirishni davom ettirish uchun ularni to‘ldiring.\n\n1/7. Ismingizni kiriting:", { reply_markup: keyboard([]) });
      return;
    }
    await redis("DEL", chatKey(chatId));
    await updateOnboarding(token, { status: "authenticated", telegramId });
    await send(chatId, "Telegram hisobingiz tasdiqlandi. Orif Store saytiga qayting — profilingizga avtomatik kirasiz.");
  }
  if (onboard.status !== "waiting") {
    await send(chatId, "Bu ro‘yxatdan o‘tish sessiyasi allaqachon ishlatilmoqda. Saytga qayting.");
    return;
  }
  const state = { token, step: "firstName", profile: {}, consent: { privacy: false, terms: false }, chatId: String(chatId) };
  await putState(chatId, state);
  await updateOnboarding(token, { status: "collecting", chatId: String(chatId) });
  await send(chatId, "Orif Store ro‘yxatdan o‘tish.\n\n1/7. Ismingizni kiriting:", { reply_markup: keyboard([]) });
}
async function finishProfile(chatId, state) {
  const telegramId = String(chatId);
  const profile = state.profile;
  const existing = state.existingUser || {};
  const priorConsent = existing.profile?.consent || {};
  const consentAccepted = state.consent?.privacy && state.consent?.terms;
  const user = {
    ...existing,
    authProvider: "telegram",
    telegramId,
    name: [profile.firstName, profile.lastName].filter(Boolean).join(" "),
    username: state.username || existing.username || "",
    profile: {
      ...profile,
      firstName: profile.firstName,
      lastName: profile.lastName,
      phone: profile.phone,
      country: profile.country,
      city: profile.city,
      address: profile.address,
      location: profile.location || null,
      consent: consentAccepted ? {
        privacy: true,
        terms: true,
        version: "2026-12-29-telegram-v1",
        acceptedAt: new Date().toISOString()
      } : priorConsent,
      updatedAt: new Date().toISOString()
    },
    createdAt: existing.createdAt || new Date().toISOString()
  };
  await redis("SET", userKey(telegramId), JSON.stringify(user));
  await updateOnboarding(state.token, { status: "authenticated", telegramId });
  await putState(chatId, { ...state, step: "complete" });
  return showProfileDashboard(chatId, user);
}
async function saveBotFeedback(chatId, rating, comment) {
  const key="orif:store:feedback",raw=await redis("GET",key),items=raw?JSON.parse(raw):[];
  const userRaw=await redis("GET",userKey(chatId));let user={};try{user=userRaw?JSON.parse(userRaw):{}}catch{}
  const item={id:sha(String(chatId)+Date.now()+String(Math.random())).slice(0,24),rating,comment:String(comment||"").slice(0,1200),source:"telegram",user:"telegram:"+chatId,name:String(user.name||user.username||"Telegram foydalanuvchi").slice(0,120),telegramId:String(chatId),createdAt:new Date().toISOString()};
  items.unshift(item);await redis("SET",key,JSON.stringify(items.slice(0,1000)));
  const admin=ADMIN_TELEGRAM_ID;await redis("SET","orif:store:admin_chat_id",ADMIN_TELEGRAM_ID);
  if(admin)await telegram("sendMessage",{chat_id:admin,text:"ORIF STORE — YANGI BAHO\n"+"⭐".repeat(rating)+" ("+rating+"/5)\nFoydalanuvchi: "+item.name+"\nTelegram ID: "+chatId+"\nManba: Telegram bot\nIzoh: "+(item.comment||"Izoh qoldirilmagan")+"\nSana: "+item.createdAt,disable_web_page_preview:true});
  return item;
}
async function setFeedbackReminder(chatId, enabled) {
  const key=userKey(chatId),raw=await redis("GET",key);
  if(!raw)return send(chatId,"Avtomatik baholash eslatmasini yoqish uchun avval Telegram bot orqali Orif Store hisobingizga kiring.");
  const user=JSON.parse(raw);user.profile=user.profile||{};user.profile.feedbackReminders=enabled;
  if(!enabled)delete user.profile.lastFeedbackReminderAt;
  await redis("SET",key,JSON.stringify(user));
  return send(chatId,enabled?"Har 2 kunda baholash eslatmasi yuboriladi. To‘xtatish: /feedback_off":"Baholash eslatmalari o‘chirildi.");
}

const ADMIN_TELEGRAM_ID = "8817695651";
const isBotAdmin = (chatId) => String(chatId) === ADMIN_TELEGRAM_ID;
async function scanRedisKeys(pattern, limit = 1000) {
  let cursor = "0", keys = [], guard = 0;
  do {
    const result = await redis("SCAN", cursor, "MATCH", pattern, "COUNT", "100");
    cursor = String(result?.[0] || "0");
    keys.push(...(result?.[1] || []));
    guard++;
  } while (cursor !== "0" && guard < 50 && keys.length < limit);
  return [...new Set(keys)].slice(0, limit);
}
async function getAdminStats() {
  const userKeys = await scanRedisKeys("orif:user:*", 2000);
  const unique = new Set(), users = [];
  for (const key of userKeys) {
    const raw = await redis("GET", key);
    if (!raw) continue;
    try {
      const user = JSON.parse(raw);
      const identity = String(user.email || (user.telegramId ? "tg:" + user.telegramId : key));
      if (!unique.has(identity)) { unique.add(identity); users.push(user); }
    } catch {}
  }
  const ordersRaw = await redis("GET", "orif:store:orders");
  const orders = ordersRaw ? JSON.parse(ordersRaw) : [];
  const feedbackRaw = await redis("GET", "orif:store:feedback");
  const feedback = feedbackRaw ? JSON.parse(feedbackRaw) : [];
  const completed = orders.filter(x => x.status === "completed");
  const revenue = completed.reduce((sum, x) => sum + Number(x.total || 0), 0);
  const average = feedback.length ? feedback.reduce((sum, x) => sum + Number(x.rating || 0), 0) / feedback.length : 0;
  const today = new Date(); today.setHours(0,0,0,0);
  const todayUsers = users.filter(x => x.createdAt && new Date(x.createdAt).getTime() >= today.getTime()).length;
  const todayOrders = orders.filter(x => x.createdAt && new Date(x.createdAt).getTime() >= today.getTime()).length;
  return { users: users.length, todayUsers, orders: orders.length, todayOrders, completed: completed.length, revenue, currency: completed[0]?.currency || orders[0]?.currency || "TRY", feedback: feedback.length, average };
}
async function adminCommand(chatId, text) {
  if (!isBotAdmin(chatId)) return false;
  const [command, ...parts] = text.split(/\s+/);
  if (command === "/admin" || command === "/panel") {
    await redis("SET", "orif:store:admin_chat_id", ADMIN_TELEGRAM_ID);
    await send(chatId, "🛡 ORIF STORE — ADMIN PANEL\nKerakli bo‘limni tanlang:", { reply_markup: { inline_keyboard: [
      [{text:"📊 Statistika",callback_data:"admin:stats"},{text:"👥 Foydalanuvchilar",callback_data:"admin:users"}],
      [{text:"📦 Buyurtmalar",callback_data:"admin:orders"},{text:"⭐ Baholar va izohlar",callback_data:"admin:reviews"}],
      [{text:"🔎 ID orqali topish",callback_data:"admin:user"},{text:"✉️ Shaxsiy xabar",callback_data:"admin:send"}],
      [{text:"📣 Ommaviy xabar",callback_data:"admin:broadcast"},{text:"🔄 Yangilash",callback_data:"admin:home"}]
    ] } });
    return true;
  }
  if (command === "/stats") {
    const s = await getAdminStats();
    await send(chatId, "ORIF STORE — STATISTIKA\n\nFoydalanuvchilar: " + s.users + "\nBugun ro‘yxatdan o‘tgan: " + s.todayUsers + "\nBuyurtmalar: " + s.orders + "\nBugungi buyurtmalar: " + s.todayOrders + "\nYakunlangan buyurtmalar: " + s.completed + "\nYakunlangan tushum: " + s.revenue.toFixed(2) + " " + s.currency + "\nBaholar: " + s.feedback + "\nO‘rtacha baho: " + s.average.toFixed(2) + "/5");
    return true;
  }
  if (command === "/users") {
    const s = await getAdminStats();
    await send(chatId, "Jami ro‘yxatdagi foydalanuvchilar: " + s.users + "\nBugun qo‘shilgan: " + s.todayUsers);
    return true;
  }
  if (command === "/orders") {
    const raw = await redis("GET", "orif:store:orders"), orders = raw ? JSON.parse(raw) : [];
    const recent = orders.slice(0, 10);
    await send(chatId, "OXIRGI BUYURTMALAR (" + orders.length + " ta)\n\n" + (recent.length ? recent.map(o => [o.id, o.name || "Nomsiz", o.total + " " + (o.currency || ""), "Holat: " + o.status].join("\n")).join("\n\n") : "Hozircha buyurtma yo‘q."));
    return true;
  }
  if (command === "/reviews") {
    const raw = await redis("GET", "orif:store:feedback"), items = raw ? JSON.parse(raw) : [];
    await send(chatId, "OXIRGI BAHOLAR (" + items.length + " ta)\n\n" + (items.slice(0, 10).map(x => "⭐".repeat(Number(x.rating)||0) + " — " + (x.name || "Foydalanuvchi") + "\n" + (x.comment || "Izoh yo‘q") + "\n" + (x.createdAt || "")).join("\n\n") || "Hozircha baho yo‘q."));
    return true;
  }
  if (command === "/user") {
    const targetId = String(parts[0] || "").replace(/[^\d]/g, "");
    if (!targetId) { await send(chatId, "Foydalanish: /user TELEGRAM_ID"); return true; }
    const raw = await redis("GET", userKey(targetId));
    if (!raw) { await send(chatId, "Bu Telegram ID bilan bog‘langan foydalanuvchi topilmadi."); return true; }
    const user = JSON.parse(raw), profile = user.profile || {};
    const ordersRaw = await redis("GET", "orif:store:orders"), orders = ordersRaw ? JSON.parse(ordersRaw) : [];
    const mine = orders.filter(o => String(o.user || "").endsWith(targetId));
    await send(chatId, "FOYDALANUVCHI\n\nIsm: " + (user.name || "—") + "\nTelegram ID: " + targetId + "\nUsername: " + (user.username ? "@" + user.username : "—") + "\nEmail: " + (user.email || "—") + "\nTelefon: " + (profile.phone || "—") + "\nMamlakat/shahar: " + [profile.country, profile.city].filter(Boolean).join(", ") + "\nBuyurtmalar: " + mine.length + "\nRo‘yxatdan o‘tgan: " + (user.createdAt || "—"));
    return true;
  }
  if (command === "/send" || command === "/broadcast") {
    await send(chatId, "Xabar yaratish uchun admin paneldagi tugmalardan foydalaning. Yuborish faqat yakuniy tasdiq tugmasidan keyin amalga oshadi.");
    return true;
  }
  return false;
}

async function handleMessage(message) {
  const chatId = message.chat?.id;
  if (!chatId || message.chat?.type !== "private") return;
  const text = String(message.text || "").trim();
  if (await adminCommand(chatId, text)) return;
  if (text === "🌐 Til / Language" || text === "/lang" || text === "/language") return languageMenu(chatId);

  if (text === "/id") return send(chatId, "Sizning Telegram chat ID: " + chatId + "\nBu raqamni Orif Store admin paneli → Sozlamalar bo‘limiga kiriting.");
  if (text.startsWith("/start")) {
    const token = text.split(/\s+/)[1] || "";
    if(message.from?.username)await redis("SET","orif:tg:username:"+chatId,String(message.from.username),"EX",31536000);
    if(token)return begin(chatId,token);
    return showHome(chatId);
  }
  if(text==="/profile"||text==="👤 Profilim"||text==="Profilim"){const current=await getState(chatId);if(current?.step==="support_message")await redis("DEL",chatKey(chatId));return showHome(chatId);}
  if(text==="/support"||text==="✉️ Support"){await putState(chatId,{step:"support_message"});return send(chatId,"Adminga yubormoqchi bo‘lgan xabaringizni yozing. Bekor qilish uchun /profile yozing.");}
  const state = await getState(chatId);
  if(state?.step==="support_message"){
    if(!text||text.length<2||text.length>3000)return send(chatId,"Xabar 2–3000 belgi oralig‘ida bo‘lishi kerak. Qayta yuboring.");
    const rawUser=await redis("GET",userKey(chatId));let customer={};try{customer=rawUser?JSON.parse(rawUser):{}}catch{}
    const username=message.from?.username?"@"+message.from.username:"username yo‘q";
    await telegram("sendMessage",{chat_id:ADMIN_TELEGRAM_ID,text:"📩 ORIF STORE SUPPORT XABARI\n\nFoydalanuvchi: "+(customer.name||message.from?.first_name||"Noma’lum")+"\nTelegram: "+username+"\nID: "+chatId+"\n\n"+text+"\n\nJavob berish: /admin → ✉️ Shaxsiy xabar → "+chatId});
    await redis("DEL",chatKey(chatId));
    return send(chatId,"Xabaringiz adminga yuborildi. Javob Telegram orqali keladi.",{reply_markup:{inline_keyboard:[[{text:"👤 Profilim",callback_data:"profile:home"}]]}});
  }
  if (isBotAdmin(chatId) && state?.step === "admin_user_lookup") {
    const id = text.replace(/[^\d]/g,"");
    await redis("DEL",chatKey(chatId));
    return adminCommand(chatId,"/user "+id);
  }
  if (isBotAdmin(chatId) && state?.step === "admin_send_id") {
    const id = text.replace(/[^\d]/g,"");
    if (!id) return send(chatId,"ID raqamini faqat raqamlar bilan yuboring.");
    if (id === ADMIN_TELEGRAM_ID || !await redis("GET",userKey(id))) return send(chatId,"Foydalanuvchi topilmadi yoki o‘z ID raqamingiz kiritildi. Boshqa ID yuboring.");
    await putState(chatId,{step:"admin_compose_media",target:"single",targetId:id,media:null});
    return send(chatId,"1/3 — Rasm yoki video yuboring. Media bo‘lmasa «O‘tkazib yuborish»ni bosing.",{reply_markup:{inline_keyboard:[[{text:"⏭ O‘tkazib yuborish",callback_data:"admin:skip-media"},{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]}});
  }
  if (isBotAdmin(chatId) && state?.step === "admin_broadcast") {
    await putState(chatId,{step:"admin_compose_media",target:"broadcast",media:null});
    return send(chatId,"1/3 — Ommaviy e’lon uchun rasm yoki video yuboring. Media bo‘lmasa «O‘tkazib yuborish»ni bosing.",{reply_markup:{inline_keyboard:[[{text:"⏭ O‘tkazib yuborish",callback_data:"admin:skip-media"},{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]}});
  }
  if (isBotAdmin(chatId) && state?.step === "admin_compose_media") {
    let media=null;
    if(message.photo?.length)media={type:"photo",fileId:message.photo[message.photo.length-1].file_id};
    else if(message.video?.file_id)media={type:"video",fileId:message.video.file_id};
    else if(text.toLowerCase()!=="o‘tkazib yuborish"&&text.toLowerCase()!=="otkazib yuborish")return send(chatId,"Rasm yoki video yuboring, yoki «O‘tkazib yuborish» tugmasini bosing.");
    state.media=media;state.step="admin_compose_text";await putState(chatId,state);
    return send(chatId,"2/3 — Xabar matnini yozing. Matn rasm/video ostida ko‘rinadi.",{reply_markup:{inline_keyboard:[[{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]}});
  }
  if (isBotAdmin(chatId) && state?.step === "admin_compose_text") {
    if(!text||text.length>700)return send(chatId,"Matn bo‘sh bo‘lmasin va 700 belgidan oshmasin (media preview uchun joy qoldiriladi).");
    state.message=text;state.step="admin_compose_button";await putState(chatId,state);
    return send(chatId,"3/3 — Tugma uchun «Tugma nomi | https://havola» formatida yuboring. Tugma kerak bo‘lmasa «O‘tkazib yuborish»ni bosing.",{reply_markup:{inline_keyboard:[[{text:"⏭ Tugmasiz davom etish",callback_data:"admin:skip-button"},{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]}});
  }
  if (isBotAdmin(chatId) && state?.step === "admin_compose_edit_text") {
    if(!text||text.length>700)return send(chatId,"Matn bo‘sh bo‘lmasin va 700 belgidan oshmasin.");
    state.message=text;state.step="admin_compose_confirm";await putState(chatId,state);
    const markup={inline_keyboard:[...(state.button?[[{text:state.button.text,url:state.button.url}]]:[]),[{text:"✏️ Matnni tahrirlash",callback_data:"admin:edit-text"}],[{text:"📨 Yuborish",callback_data:"admin:confirm-send"},{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]};
    const preview="👁 XABAR KO‘RINISHI\n\n"+state.message+"\n\nQabul qiluvchi: "+(state.target==="broadcast"?"Ommaviy e’lon · "+(state.targetCount||0)+" ta chat":"Telegram ID "+state.targetId)+"\n\nFaqat «📨 Yuborish»ni bossangiz jo‘natiladi.";
    if(state.media?.type==="photo")return telegram("sendPhoto",{chat_id:chatId,photo:state.media.fileId,caption:preview,reply_markup:markup});
    if(state.media?.type==="video")return telegram("sendVideo",{chat_id:chatId,video:state.media.fileId,caption:preview,reply_markup:markup});
    return send(chatId,preview,{reply_markup:markup});
  }
  if (isBotAdmin(chatId) && state?.step === "admin_compose_button") {
    let button=null;
    if(text.toLowerCase()!=="o‘tkazib yuborish"&&text.toLowerCase()!=="otkazib yuborish"){
      const bits=text.split("|").map(x=>x.trim()),url=bits[1]||"";
      if(bits.length<2||!/^https:\/\//i.test(url))return send(chatId,"Format: Tugma nomi | https://example.com");
      button={text:bits[0].slice(0,50)||"Batafsil",url};
    }
    state.button=button;state.step="admin_compose_confirm";await putState(chatId,state);
    const total=state.target==="broadcast"?(await scanRedisKeys("orif:user:telegram:*",1000)).filter(k=>k.slice("orif:user:telegram:".length)!==ADMIN_TELEGRAM_ID).length:1;
    state.targetCount=total;await putState(chatId,state);
    const markup={inline_keyboard:[...(button?[[{text:button.text,url:button.url}]]:[]),[{text:"✏️ Matnni tahrirlash",callback_data:"admin:edit-text"}],[{text:"📨 Yuborish",callback_data:"admin:confirm-send"},{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]};
    const preview="👁 XABAR KO‘RINISHI\n\n"+state.message+"\n\nQabul qiluvchi: "+(state.target==="broadcast"?"Ommaviy e’lon · "+total+" ta chat":"Telegram ID "+state.targetId)+"\n\nFaqat «📨 Yuborish»ni bossangiz jo‘natiladi.";
    if(state.media?.type==="photo")return telegram("sendPhoto",{chat_id:chatId,photo:state.media.fileId,caption:preview,reply_markup:markup});
    if(state.media?.type==="video")return telegram("sendVideo",{chat_id:chatId,video:state.media.fileId,caption:preview,reply_markup:markup});
    return send(chatId,preview,{reply_markup:markup});
  }
  if(text==="/feedback_off")return setFeedbackReminder(chatId,false);
  if(text==="/feedback_on")return setFeedbackReminder(chatId,true);
  if((!state||state.step==="complete")&&(text==="/feedback"||text==="⭐ Baholash")){
    await putState(chatId,{step:"feedback_rating",feedbackRating:0});
    return send(chatId,"Orif Store xizmatini 1 dan 5 gacha baholang:",{reply_markup:{inline_keyboard:[[{text:"⭐",callback_data:"feedback:rating:1"},{text:"⭐⭐",callback_data:"feedback:rating:2"},{text:"⭐⭐⭐",callback_data:"feedback:rating:3"},{text:"⭐⭐⭐⭐",callback_data:"feedback:rating:4"},{text:"⭐⭐⭐⭐⭐",callback_data:"feedback:rating:5"}],[{text:"🔔 Har 2 kunda eslatma",callback_data:"feedback:reminders:on"},{text:"🔕 Eslatmani o‘chirish",callback_data:"feedback:reminders:off"}]]}});
  }
  if(state?.step==="feedback_comment"){
    if(text.length>1200)return send(chatId,"Izoh 1200 belgidan oshmasin. Qayta yuboring.");
    await saveBotFeedback(chatId,Number(state.feedbackRating),text.toLowerCase()==="skip"||text.toLowerCase()==="o‘tkazib yuborish"?"":text);
    await redis("DEL",chatKey(chatId));
    return send(chatId,"Bahoyingiz uchun rahmat! Fikringiz Orif Store jamoasiga yuborildi.");
  }
  if (!state) return showHome(chatId);
  if (state.step === "complete") return showHome(chatId);
  const profile = state.profile || {};
  if (state.step === "firstName") {
    if (text.length < 2 || text.length > 80) return send(chatId, "Ism kamida 2 ta, ko‘pi bilan 80 ta belgidan iborat bo‘lsin. Qayta kiriting:");
    profile.firstName = text; state.profile = profile; state.step = "lastName"; await putState(chatId, state);
    return send(chatId, "2/7. Familiyangizni kiriting:");
  }
  if (state.step === "lastName") {
    if (text.length < 2 || text.length > 80) return send(chatId, "Familiya kamida 2 ta, ko‘pi bilan 80 ta belgidan iborat bo‘lsin. Qayta kiriting:");
    profile.lastName = text; state.profile = profile; state.step = "phone"; await putState(chatId, state);
    return send(chatId, "3/7. Telefon raqamingizni pastdagi tugma orqali yuboring. Bu raqam Telegram hisobingizga tegishli bo‘lishi kerak.", { reply_markup: keyboard([[{ text: "Telefon raqamimni yuborish", request_contact: true }]]) });
  }
  if (state.step === "phone") {
    const contact = message.contact;
    if (!contact || String(contact.user_id) !== String(chatId)) return send(chatId, "Iltimos, faqat o‘zingizning telefon raqamingizni Telegram tugmasi orqali yuboring.", { reply_markup: keyboard([[{ text: "Telefon raqamimni yuborish", request_contact: true }]]) });
    profile.phone = String(contact.phone_number || "").slice(0, 30);
    state.profile = profile; state.step = "country"; await putState(chatId, state);
    return send(chatId, "4/7. Mamlakatingizni kiriting (masalan, Türkiye):", { reply_markup: { remove_keyboard: true } });
  }
  if (state.step === "country") {
    if (text.length < 2 || text.length > 80) return send(chatId, "Mamlakat nomini to‘g‘ri kiriting:");
    profile.country = text; state.profile = profile; state.step = "city"; await putState(chatId, state);
    return send(chatId, "5/7. Shahar yoki tumanni kiriting:");
  }
  if (state.step === "city") {
    if (text.length < 2 || text.length > 100) return send(chatId, "Shahar yoki tuman nomini to‘g‘ri kiriting:");
    profile.city = text; state.profile = profile; state.step = "address"; await putState(chatId, state);
    return send(chatId, "6/7. To‘liq yetkazib berish manzilingizni kiriting (ko‘cha, uy, xonadon va mo‘ljal):");
  }
  if (state.step === "address") {
    if (text.length < 5 || text.length > 500) return send(chatId, "Manzil kamida 5 ta belgidan iborat bo‘lsin. Qayta kiriting:");
    profile.address = text; state.profile = profile; state.step = "location"; await putState(chatId, state);
    return send(chatId, "7/7. GPS joylashuvingizni yuborishingiz mumkin (ixtiyoriy). Yoki «O‘tkazib yuborish» deb yozing.", { reply_markup: keyboard([[{ text: "Joylashuvni yuborish", request_location: true }], [{ text: "O‘tkazib yuborish" }]]) });
  }
  if (state.step === "location") {
    if (message.location) {
      profile.location = { latitude: message.location.latitude, longitude: message.location.longitude };
    } else if (text.toLowerCase() !== "o‘tkazib yuborish" && text.toLowerCase() !== "o'tkazib yuborish") {
      return send(chatId, "GPS ixtiyoriy. Joylashuv tugmasini bosing yoki «O‘tkazib yuborish» deb yozing.");
    }
    state.profile = profile;
    if ((state.mode === "quick_login" || state.mode === "restore") && state.consent?.privacy && state.consent?.terms) {
      await putState(chatId, state);
      await send(chatId, "Profil ma’lumotlari yangilandi. Kirish kodi tayyorlanmoqda…", { reply_markup: { remove_keyboard: true } });
      return finishProfile(chatId, state);
    }
    state.step = "consent"; await putState(chatId, state);
    return send(chatId, "Profilni yaratishdan oldin quyidagi hujjatlarni o‘qing va ikkala rozilikni alohida bering:\n\nMaxfiylik: " + site() + "/privacy\nFoydalanish shartlari: " + site() + "/terms", {
      reply_markup: { inline_keyboard: [
        [{ text: "Maxfiylik siyosatiga roziman", callback_data: "consent:privacy" }],
        [{ text: "Foydalanish shartlariga roziman", callback_data: "consent:terms" }]
      ] }
    });
  }
  if (state.step === "consent") return send(chatId, "Ikkala hujjatga ham alohida tugmalar orqali rozilik bering.");
}
async function handleCallback(query) {
  const chatId = query.message?.chat?.id;
  const data = String(query.data || "");
  await telegram("answerCallbackQuery", { callback_query_id: query.id });
  if (!chatId) return;
  if (data.startsWith("admin:")) {
    if (!isBotAdmin(chatId)) return;
    await redis("SET", "orif:store:admin_chat_id", ADMIN_TELEGRAM_ID);
    const action = data.slice(6);
    if(action==="skip-media"||action==="skip-button"){
      const state=await getState(chatId);
      if(!state)return send(chatId,"Xabar yaratish sessiyasi topilmadi.");
      if(action==="skip-media"&&state.step==="admin_compose_media"){state.media=null;state.step="admin_compose_text";await putState(chatId,state);return send(chatId,"2/3 — Xabar matnini yozing.",{reply_markup:{inline_keyboard:[[{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]}})}
      if(action==="skip-button"&&state.step==="admin_compose_button"){state.button=null;state.step="admin_compose_confirm";await putState(chatId,state);const total=state.target==="broadcast"?(await scanRedisKeys("orif:user:telegram:*",1000)).filter(k=>k.slice("orif:user:telegram:".length)!==ADMIN_TELEGRAM_ID).length:1;state.targetCount=total;await putState(chatId,state);const preview="👁 XABAR KO‘RINISHI\n\n"+state.message+"\n\nQabul qiluvchi: "+(state.target==="broadcast"?"Ommaviy e’lon · "+total+" ta chat":"Telegram ID "+state.targetId)+"\n\nFaqat «📨 Yuborish»ni bossangiz jo‘natiladi.";const markup={inline_keyboard:[[{text:"✏️ Matnni tahrirlash",callback_data:"admin:edit-text"}],[{text:"📨 Yuborish",callback_data:"admin:confirm-send"},{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]};if(state.media?.type==="photo")return telegram("sendPhoto",{chat_id:chatId,photo:state.media.fileId,caption:preview,reply_markup:markup});if(state.media?.type==="video")return telegram("sendVideo",{chat_id:chatId,video:state.media.fileId,caption:preview,reply_markup:markup});return send(chatId,preview,{reply_markup:markup})}
    }
    if(action==="edit-text"){const state=await getState(chatId);if(!state||state.step!=="admin_compose_confirm")return send(chatId,"Tahrirlash uchun xabar topilmadi.");state.step="admin_compose_edit_text";await putState(chatId,state);return send(chatId,"Yangi matnni yuboring. Qolgan media va tugma saqlanadi.",{reply_markup:{inline_keyboard:[[{text:"❌ Bekor qilish",callback_data:"admin:cancel-compose"}]]}})}
    if(action==="cancel-compose"){await redis("DEL",chatKey(chatId));return send(chatId,"Xabar yaratish bekor qilindi. Hech kimga xabar yuborilmadi.")}
    if(action==="confirm-send"){
      const state=await getState(chatId);
      if(!state||state.step!=="admin_compose_confirm")return send(chatId,"Tasdiqlash uchun tayyor xabar topilmadi.");
      await redis("DEL",chatKey(chatId));
      const targets=state.target==="broadcast"?(await scanRedisKeys("orif:user:telegram:*",1000)).map(k=>k.slice("orif:user:telegram:".length)).filter(id=>id!==ADMIN_TELEGRAM_ID):[state.targetId];
      let sent=0,failed=0;
      for(const targetId of targets){try{if(state.media?.type==="photo")await telegram("sendPhoto",{chat_id:targetId,photo:state.media.fileId,caption:state.message,reply_markup:state.button?{inline_keyboard:[[{text:state.button.text,url:state.button.url}]]}:undefined});else if(state.media?.type==="video")await telegram("sendVideo",{chat_id:targetId,video:state.media.fileId,caption:state.message,reply_markup:state.button?{inline_keyboard:[[{text:state.button.text,url:state.button.url}]]}:undefined});else await telegram("sendMessage",{chat_id:targetId,text:state.message,disable_web_page_preview:true,reply_markup:state.button?{inline_keyboard:[[{text:state.button.text,url:state.button.url}]]}:undefined});sent++}catch{failed++}}
      if(state.target==="broadcast"){const raw=await redis("GET","orif:store:news"),items=raw?JSON.parse(raw):[];items.unshift({id:sha(String(Date.now())+state.message).slice(0,20),message:state.message,button:state.button||null,media:state.media||null,createdAt:new Date().toISOString()});await redis("SET","orif:store:news",JSON.stringify(items.slice(0,100)))}
      return send(chatId,"Yuborish yakunlandi.\nYuborildi: "+sent+"\nXatolik: "+failed+"\nJami: "+targets.length);
    }
    if (action === "home") return adminCommand(chatId, "/admin");
    if (action === "stats") return adminCommand(chatId, "/stats");
    if (action === "users") return adminCommand(chatId, "/users");
    if (action === "orders") return adminCommand(chatId, "/orders");
    if (action === "reviews") return adminCommand(chatId, "/reviews");
    if (action === "user") { await putState(chatId,{step:"admin_user_lookup"}); return send(chatId,"🔎 Foydalanuvchining Telegram ID raqamini yuboring."); }
    if (action === "send") { await putState(chatId,{step:"admin_send_id"}); return send(chatId,"✉️ Xabar yuboriladigan foydalanuvchining Telegram ID raqamini yuboring."); }
    if (action === "broadcast") { await putState(chatId,{step:"admin_broadcast"}); return send(chatId,"📣 Barcha bot foydalanuvchilariga yuboriladigan xabar matnini yuboring."); }
  }
  if (data.startsWith("lang:")) {
    const selected = data.slice(5);
    if (!Object.prototype.hasOwnProperty.call(languageNames, selected)) return;
    await redis("SET", "orif:tg:lang:" + chatId, selected, "EX", 31536000);
    return send(chatId, "Til tanlandi: " + languageNames[selected] + ". O‘zgartirish uchun 🌐 Til / Language tugmasini bosing.");
  }
  if(data.startsWith("feedback:reminders:")){
    const enabled=data.endsWith(":on");return setFeedbackReminder(chatId,enabled);
  }
  if(data.startsWith("feedback:rating:")){
    const rating=Number(data.split(":")[2]);if(!Number.isInteger(rating)||rating<1||rating>5)return;
    await putState(chatId,{step:"feedback_comment",feedbackRating:rating});
    return send(chatId,"Siz "+rating+"/5 yulduz tanladingiz. Qisqa izoh yozing yoki izohsiz yuborish uchun skip deb yozing.");
  }
  if(data.startsWith("profile:")){
    const action=data.slice(8),raw=await redis("GET",userKey(chatId));let user=null;try{user=raw?JSON.parse(raw):null}catch{}
    if(action==="home")return user?showProfileDashboard(chatId,user):showProfileOptions(chatId);
    if(action==="restore"){
      if(user)return showProfileDashboard(chatId,user);
      return send(chatId,"Bu Telegram hisobiga bog‘langan profil topilmadi. Agar profilingiz Google orqali yaratilgan bo‘lsa, Google orqali kiring. Telegram profilini yaratish uchun quyidagi tugmani bosing.",{reply_markup:{inline_keyboard:[
        [{text:"🔵 Google orqali kirish",url:site()+"/?openAuth=1"}],
        [{text:"📝 Telegramda profil yaratish",callback_data:"profile:create"}]
      ]}});
    }
    if(action==="create"){
      if(user)return send(chatId,"Bu Telegram hisobida profil allaqachon mavjud. Yangi profil yaratilmadi.",{reply_markup:{inline_keyboard:[[{text:"👤 Mening profilim",callback_data:"profile:home"}]]}});
      await putState(chatId,{step:"firstName",profile:{},consent:{privacy:false,terms:false},chatId:String(chatId),username:String(await redis("GET","orif:tg:username:"+chatId)||"")});
      return send(chatId,"Orif Store — yangi profil yaratish.\n\n1/7. Ismingizni kiriting:",{reply_markup:keyboard([])});
    }
    if(action==="orders")return user?showUserOrders(chatId,user):showProfileOptions(chatId);
    if(action==="feedback")return send(chatId,"Orif Store xizmatini 1 dan 5 gacha baholang:",{reply_markup:{inline_keyboard:[[{text:"⭐",callback_data:"feedback:rating:1"},{text:"⭐⭐",callback_data:"feedback:rating:2"},{text:"⭐⭐⭐",callback_data:"feedback:rating:3"},{text:"⭐⭐⭐⭐",callback_data:"feedback:rating:4"},{text:"⭐⭐⭐⭐⭐",callback_data:"feedback:rating:5"}]]}});
    if(action==="language")return languageMenu(chatId);
  }
  if(data==="support:message"){await putState(chatId,{step:"support_message"});return send(chatId,"Adminga yubormoqchi bo‘lgan xabaringizni yozing. Bekor qilish uchun /profile yozing.");}
  if (!data.startsWith("consent:")) return;
  const state = await getState(chatId);
  if (!state || state.step !== "consent") return send(chatId, "Ro‘yxatdan o‘tish sessiyasi topilmadi. Saytdan qayta boshlang.");
  const which = data.split(":")[1];
  if (which !== "privacy" && which !== "terms") return;
  state.consent[which] = true;
  await putState(chatId, state);
  if (state.consent.privacy && state.consent.terms) {
    await send(chatId, "Ikkala rozilik ham qayd etildi. Tasdiqlash kodi tayyorlanmoqda…", { reply_markup: { remove_keyboard: true } });
    return finishProfile(chatId, state);
  }
  return send(chatId, which === "privacy" ? "Maxfiylik siyosatiga rozilik qayd etildi. Endi foydalanish shartlariga ham rozilik bering." : "Foydalanish shartlariga rozilik qayd etildi. Endi maxfiylik siyosatiga ham rozilik bering.");
}
export default async function handler(req, res) {
  try {
    if (req.method === "GET" && new URL(req.url, site()).searchParams.get("setup") === "1") {
      if (!env("BOT_TOKEN")) { res.statusCode = 503; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ ok: false, error: "BOT_TOKEN missing" })); }
      const secret = sha(env("BOT_TOKEN"));
      const result = await telegram("setWebhook", {
        url: site() + "/api/telegram-webhook",
        secret_token: secret,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false
      });
      res.statusCode = 200; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ ok: true, webhook: result }));
    }
    if (req.method !== "POST") { res.statusCode = 405; return res.end(JSON.stringify({ ok: false })); }
    const expected = sha(env("BOT_TOKEN"));
    const supplied = String(req.headers["x-telegram-bot-api-secret-token"] || "");
    if (!env("BOT_TOKEN") || supplied !== expected) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false })); }
    let raw = typeof req.body === "object" && req.body !== null ? JSON.stringify(req.body) : "";
    if (!raw) { for await (const chunk of req) raw += chunk.toString("utf8"); }
    if (raw.length > 100000) { res.statusCode = 413; return res.end(JSON.stringify({ ok: false })); }
    const update = JSON.parse(raw || "{}");
    if (update.message) await handleMessage(update.message);
    if (update.callback_query) await handleCallback(update.callback_query);
    res.statusCode = 200; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ ok: true }));
  } catch (error) {
    console.error("Telegram webhook error:", error.message);
    res.statusCode = 500; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ ok: false }));
  }
}
