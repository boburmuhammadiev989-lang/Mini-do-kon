import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
const env = k => process.env[k] || "";
const site = () => (env("SITE_URL") || "https://www.orif.store").replace(/\/$/,"");
const b64 = s => Buffer.from(s).toString("base64url");
const cookies = req => Object.fromEntries(String(req.headers.cookie||"").split(";").map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf("=");return [x.slice(0,i),decodeURIComponent(x.slice(i+1))]}));
function session(req){
 const token=cookies(req).orif_session, secret=env("SESSION_SECRET"); if(!token||!secret)return null;
 const [payload,sig]=token.split("."); if(!payload||!sig)return null;
 const expected=createHmac("sha256",secret).update(payload).digest("base64url");
 const a=Buffer.from(sig),b=Buffer.from(expected); if(a.length!==b.length||!timingSafeEqual(a,b))return null;
 try{const p=JSON.parse(Buffer.from(payload,"base64url").toString());return p.exp>Date.now()/1000?p:null}catch{return null}
}
async function redis(...cmd){
 const url=env("UPSTASH_REDIS_REST_URL")||env("KV_REST_API_URL"),token=env("UPSTASH_REDIS_REST_TOKEN")||env("KV_REST_API_TOKEN");
 if(!url||!token)throw Error("Storage is not configured");
 const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(cmd)});
 const j=await r.json();if(!r.ok||j.error)throw Error("Storage operation failed");return j.result;
}
async function read(req){if(req.body&&typeof req.body==="object")return req.body;if(typeof req.body==="string")return JSON.parse(req.body||"{}");let s="";for await(const c of req){s+=c.toString();if(s.length>30000)throw Error("Too large")}return JSON.parse(s||"{}")}
const json=(res,status,data,cache="no-store")=>{res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control",cache);res.end(JSON.stringify(data))};
const clean=(v,n=300)=>String(v??"").trim().slice(0,n);
const isAdmin=email=>(env("ADMIN_EMAILS")||"muhammadievorif775@gmail.com").split(",").map(x=>x.trim().toLowerCase()).includes(String(email||"").toLowerCase());
function adminUnlocked(req,current){
 const token=cookies(req).orif_admin,secret=env("SESSION_SECRET");
 if(!token||!secret||!current)return false;
 const [payload,sig]=token.split(".");
 if(!payload||!sig)return false;
 const expected=createHmac("sha256",secret).update(payload).digest("base64url");
 const a=Buffer.from(sig),b=Buffer.from(expected);
 if(a.length!==b.length||!timingSafeEqual(a,b))return false;
 try{const p=JSON.parse(Buffer.from(payload,"base64url").toString());return p.scope==="admin"&&p.sub===current.sub&&p.exp>Date.now()/1000&&isAdmin(p.sub)}catch{return false}
}
async function allProducts(){const raw=await redis("GET","orif:store:products");return raw?JSON.parse(raw):[]}


const UPDATE_ORDER_STATUS_LUA = `
local ordersRaw = redis.call('GET', KEYS[1])
local orders = ordersRaw and cjson.decode(ordersRaw) or {}
local productsRaw = redis.call('GET', KEYS[2])
local products = productsRaw and cjson.decode(productsRaw) or {}
local order = nil
for _, item in ipairs(orders) do if item.id == ARGV[1] then order = item break end end
if not order then return 'ORDER_MISSING' end
local previous = order.status
local nextStatus = ARGV[2]
if previous == nextStatus then return cjson.encode({same = true, order = order, previous = previous}) end
if previous == 'cancelled' and nextStatus ~= 'cancelled' then return 'CANCELLED_FINAL' end
if nextStatus == 'cancelled' and previous ~= 'cancelled' and not order.stockRestoredAt then
  for _, line in ipairs(order.items or {}) do
    for _, product in ipairs(products) do
      if product.id == line.id then product.stock = math.max(0, math.floor(tonumber(product.stock) or 0) + math.floor(tonumber(line.quantity) or 0)) break end
    end
  end
  order.stockRestoredAt = ARGV[3]
  redis.call('SET', KEYS[2], cjson.encode(products))
end
order.status = nextStatus
order.updatedAt = ARGV[3]
redis.call('SET', KEYS[1], cjson.encode(orders))
local eventsRaw = redis.call('GET', KEYS[3])
local events = eventsRaw and cjson.decode(eventsRaw) or {}
table.insert(events, {status = nextStatus, previous = previous, note = 'Buyurtma holati yangilandi', at = ARGV[3], by = ARGV[4]})
while #events > 100 do table.remove(events, 1) end
redis.call('SET', KEYS[3], cjson.encode(events))
return cjson.encode({same = false, order = order, previous = previous})
`;

const COMMIT_ORDER_LUA = `
local productsRaw = redis.call('GET', KEYS[1])
local products = productsRaw and cjson.decode(productsRaw) or {}
local ordersRaw = redis.call('GET', KEYS[2])
local orders = ordersRaw and cjson.decode(ordersRaw) or {}
local order = cjson.decode(ARGV[1])
for _, existing in ipairs(orders) do
  if existing.id == order.id then return 'ORDER_EXISTS' end
end
for _, line in ipairs(order.items or {}) do
  local found = false
  for _, product in ipairs(products) do
    if product.id == line.id and product.active ~= false then
      found = true
      local stock = math.floor(tonumber(product.stock) or 0)
      local quantity = math.floor(tonumber(line.quantity) or 0)
      if tonumber(product.price) ~= tonumber(line.price) or (product.currency or 'TRY') ~= (line.currency or 'TRY') then return 'PRODUCT_CHANGED' end
      if quantity < 1 or stock < quantity then return 'OUT_OF_STOCK' end
      product.stock = stock - quantity
      break
    end
  end
  if not found then return 'PRODUCT_MISSING' end
end
local discount = 0
local updatedPromos = nil
local promoCode = ARGV[2]
if promoCode ~= '' then
  local promoRaw = redis.call('GET', KEYS[3])
  local promos = promoRaw and cjson.decode(promoRaw) or {}
  local promo = nil
  for _, candidate in ipairs(promos) do if candidate.code == promoCode then promo = candidate break end end
  if not promo or promo.active == false then return 'PROMO_INVALID' end
  local nowIso = ARGV[4]
  if promo.startsAt and promo.startsAt ~= cjson.null and nowIso < promo.startsAt then return 'PROMO_INVALID' end
  if promo.endsAt and promo.endsAt ~= cjson.null and nowIso > promo.endsAt then return 'PROMO_INVALID' end
  if promo.currency and promo.currency ~= order.currency then return 'PROMO_INVALID' end
  if tonumber(order.subtotal) < (tonumber(promo.minimumSubtotal) or 0) then return 'PROMO_INVALID' end
  local limit = tonumber(promo.usageLimit) or 0
  if limit > 0 and (tonumber(promo.usedCount) or 0) >= limit then return 'PROMO_INVALID' end
  local usedBy = promo.usedBy or {}
  for _, user in ipairs(usedBy) do if user == ARGV[3] then return 'PROMO_INVALID' end end
  local rawDiscount
  if promo.type == 'fixed' then rawDiscount = tonumber(promo.value) or 0
  else rawDiscount = (tonumber(order.subtotal) or 0) * (tonumber(promo.value) or 0) / 100 end
  discount = math.floor(math.min(tonumber(order.subtotal) or 0, math.max(0, rawDiscount)) * 100 + 0.5) / 100
  if math.abs(discount - (tonumber(order.discount) or 0)) > 0.009 then return 'PROMO_CHANGED' end
  promo.usedCount = (tonumber(promo.usedCount) or 0) + 1
  table.insert(usedBy, ARGV[3])
  promo.usedBy = usedBy
  updatedPromos = promos
else
  if (tonumber(order.discount) or 0) ~= 0 then return 'PROMO_CHANGED' end
end
local deliveryRaw = redis.call('GET', KEYS[5])
local delivery = deliveryRaw and cjson.decode(deliveryRaw) or {zones = {}, freeAbove = 0, currency = order.currency}
local zones = delivery.zones or {}
local hasActive = false
local selected = nil
for _, zone in ipairs(zones) do
  if zone.active ~= false then
    hasActive = true
    if string.lower(tostring(zone.country or '')) == string.lower(tostring(order.country or '')) and (not zone.city or zone.city == cjson.null or zone.city == '' or string.lower(tostring(zone.city)) == string.lower(tostring(order.city or ''))) then selected = zone break end
  end
end
local fee = 0
if hasActive then
  if not selected or (delivery.currency or 'TRY') ~= order.currency then return 'DELIVERY_CHANGED' end
  local freeAbove = tonumber(delivery.freeAbove) or 0
  if not (freeAbove > 0 and (tonumber(order.subtotal) or 0) - discount >= freeAbove) then fee = tonumber(selected.fee) or 0 end
end
if math.abs(fee - (tonumber(order.deliveryFee) or 0)) > 0.009 then return 'DELIVERY_CHANGED' end
order.discount = discount
order.total = math.max(0, (tonumber(order.subtotal) or 0) - discount + fee)
local event = {status = 'new', note = 'Buyurtma yaratildi', at = order.createdAt, by = 'system'}
table.insert(orders, 1, order)
if updatedPromos then redis.call('SET', KEYS[3], cjson.encode(updatedPromos)) end
redis.call('SET', KEYS[1], cjson.encode(products))
redis.call('SET', KEYS[2], cjson.encode(orders))
redis.call('SET', KEYS[4], cjson.encode({event}))
return 'OK'
`;

async function saveProducts(a){await redis("SET","orif:store:products",JSON.stringify(a))}
async function notifyAdmin(message){
 try{const chat=env('ADMIN_TELEGRAM_CHAT_ID')||env('ADMIN_CHAT_ID')||await redis('GET','orif:store:admin_chat_id');if(!chat||!env('BOT_TOKEN'))return false;const r=await fetch('https://api.telegram.org/bot'+env('BOT_TOKEN')+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:message,disable_web_page_preview:true})});return r.ok}catch{return false}
}
async function notifyCustomer(identifier,message){
 try{
  const key=String(identifier||"").startsWith("telegram:")?"orif:user:telegram:"+String(identifier).slice(9):"orif:user:"+b64(String(identifier||"").toLowerCase());
  const raw=await redis("GET",key);if(!raw)return false;const user=JSON.parse(raw);
  if(key.startsWith("orif:user:telegram:")){
   const chat=key.slice("orif:user:telegram:".length);const r=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:message})});return r.ok;
  }
  if(user.email&&env("RESEND_API_KEY")&&env("MAIL_FROM")){
   const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+env("RESEND_API_KEY"),"Content-Type":"application/json"},body:JSON.stringify({from:env("MAIL_FROM"),to:[user.email],subject:"Orif Store — buyurtma holati",text:message})});return r.ok;
  }
 }catch{}return false;
}
async function sendUserMessage(key,target,message){
 if(key.startsWith("orif:user:telegram:")){
  const chat=key.slice("orif:user:telegram:".length);const r=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:message})});return r.ok;
 }
 if(target.email&&env("RESEND_API_KEY")&&env("MAIL_FROM")){
  const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+env("RESEND_API_KEY"),"Content-Type":"application/json"},body:JSON.stringify({from:env("MAIL_FROM"),to:[target.email],subject:"Orif Store xabari",text:message})});return r.ok;
 }
 return false;
}
async function scanUsers(){let cursor='0',keys=[],guard=0;do{const r=await redis('SCAN',cursor,'MATCH','orif:user:*','COUNT','100');cursor=String(r&&r[0]||'0');keys.push(...(r&&r[1]||[]));guard++}while(cursor!=='0'&&guard<20);const out=[];for(const key of [...new Set(keys)].slice(0,500)){const raw=await redis('GET',key);if(!raw)continue;try{const u=JSON.parse(raw);out.push({id:key,email:u.email||'',name:u.name||'',provider:u.authProvider||'email',telegramId:u.telegramId||'',phone:u.profile&&u.profile.phone||'',createdAt:u.createdAt||''})}catch{}}return out}
export default async function handler(req,res){
 try{
  const origin=req.headers.origin;
  if(origin && ![site(),"https://orif.store","https://www.orif.store"].includes(origin)) return json(res,403,{error:"So‘rov manbasi tasdiqlanmadi."});
  const u=new URL(req.url,site()), action=u.searchParams.get("action")||"products", s=session(req), body=["POST","PUT","PATCH","DELETE"].includes(req.method)?await read(req):{};
  if(req.method==="GET"&&action==="products"){
   const all=await allProducts();const active=all.filter(p=>p.active!==false);
   return json(res,200,{products:active.sort((a,b)=>(b.createdAt||"").localeCompare(a.createdAt||""))},"public, max-age=0, s-maxage=20, stale-while-revalidate=60");
  }
  if(req.method==="GET"&&action==="admin-products"){
   if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});
   const all=await allProducts();
   return json(res,200,{products:all.sort((a,b)=>(b.createdAt||"").localeCompare(a.createdAt||""))});
  }
  if(action==="admin"){
   if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});
   return json(res,200,{ok:true,admin:true});
  }
  if(action==="products"&&["POST","PUT","DELETE"].includes(req.method)){
   if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Mahsulotlarni boshqarish uchun admin huquqi kerak."});
   let items=await allProducts();
   if(req.method==="POST"){
    const name=clean(body.name,120),price=Number(body.price);
    if(name.length<2||!Number.isFinite(price)||price<0)return json(res,400,{error:"Mahsulot nomi va narxini tekshiring."});
    const p={id:randomUUID(),name,description:clean(body.description,1500),category:clean(body.category,80)||"Boshqa",price,currency:clean(body.currency,5)||"TRY",image:clean(body.image,1000),categoryImage:clean(body.categoryImage,1000),images:Array.isArray(body.images)?body.images.slice(0,8).map(x=>clean(x,1000)):[],sku:clean(body.sku,64),comparePrice:body.comparePrice===undefined||body.comparePrice===""?null:Math.max(0,Number(body.comparePrice)||0),brand:clean(body.brand,100),tags:Array.isArray(body.tags)?body.tags.slice(0,15).map(x=>clean(x,40)):[],featured:body.featured===true,stock:Math.max(0,Math.floor(Number(body.stock)||0)),active:body.active!==false,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    items.unshift(p);await saveProducts(items);await notifyAdmin("YANGI MAHSULOT\n"+p.name+"\nKategoriya: "+p.category+"\nNarx: "+p.price+" "+p.currency);return json(res,201,{product:p});
   }
   const id=clean(body.id||u.searchParams.get("id"),80),i=items.findIndex(p=>p.id===id);if(i<0)return json(res,404,{error:"Mahsulot topilmadi."});
   if(req.method==="DELETE"){const removed=items[i];items.splice(i,1);await saveProducts(items);await notifyAdmin("MAHSULOT O‘CHIRILDI\n"+removed.name);return json(res,200,{ok:true})}
   const old=items[i],price=body.price===undefined?old.price:Number(body.price);
   if(!Number.isFinite(price)||price<0)return json(res,400,{error:"Narx noto‘g‘ri."});
   items[i]={...old,name:body.name===undefined?old.name:clean(body.name,120),description:body.description===undefined?old.description:clean(body.description,1500),category:body.category===undefined?old.category:clean(body.category,80),price,currency:body.currency===undefined?old.currency:clean(body.currency,5),image:body.image===undefined?old.image:clean(body.image,1000),categoryImage:body.categoryImage===undefined?old.categoryImage:clean(body.categoryImage,1000),images:body.images===undefined?old.images:(Array.isArray(body.images)?body.images.slice(0,8).map(x=>clean(x,1000)):[]),sku:body.sku===undefined?old.sku:clean(body.sku,64),comparePrice:body.comparePrice===undefined?old.comparePrice:(body.comparePrice===""?null:Math.max(0,Number(body.comparePrice)||0)),brand:body.brand===undefined?old.brand:clean(body.brand,100),tags:body.tags===undefined?old.tags:(Array.isArray(body.tags)?body.tags.slice(0,15).map(x=>clean(x,40)):[]),featured:body.featured===undefined?old.featured:body.featured===true,stock:body.stock===undefined?old.stock:Math.max(0,Math.floor(Number(body.stock)||0)),active:body.active===undefined?old.active:body.active===true,updatedAt:new Date().toISOString()};
   await saveProducts(items);await notifyAdmin("MAHSULOT YANGILANDI\n"+items[i].name+"\nNarx: "+items[i].price+" "+items[i].currency+"\nQoldiq: "+items[i].stock);return json(res,200,{product:items[i]});
  }
  if(action==="orders"&&req.method==="POST"){
   if(!s)return json(res,401,{error:"Buyurtma berish uchun hisobga kiring."});
   const lines=Array.isArray(body.items)?body.items.slice(0,40):[];if(!lines.length)return json(res,400,{error:"Savatcha bo‘sh."});
   const products=await allProducts(),orderLines=[];
   for(const line of lines){const p=products.find(x=>x.id===line.id&&x.active!==false);const qty=Math.max(1,Math.min(20,Math.floor(Number(line.quantity)||1)));if(!p)return json(res,400,{error:"Mahsulot topilmadi yoki mavjud emas."});if(p.stock<qty)return json(res,400,{error:p.name+" uchun ombordagi qoldiq yetarli emas."});orderLines.push({id:p.id,name:p.name,price:p.price,currency:p.currency,quantity:qty,image:p.image})}
   const profileRaw=await redis("GET",s.sub.startsWith("telegram:")?"orif:user:telegram:"+s.sub.slice(9):"orif:user:"+b64(s.sub.toLowerCase()));
   const user=profileRaw?JSON.parse(profileRaw):{};
   const id="OS-"+Date.now().toString(36).toUpperCase()+"-"+randomUUID().slice(0,5).toUpperCase();
   const currency=orderLines[0].currency||"TRY";
   if(orderLines.some(x=>(x.currency||"TRY")!==currency))return json(res,400,{error:"Bitta buyurtmada turli valyutadagi mahsulotlarni birlashtirib bo‘lmaydi."});
   const subtotal=orderLines.reduce((n,x)=>n+x.price*x.quantity,0);
   const promoCode=clean(body.promoCode,32).toUpperCase();
   let discount=0,promo=null;
   if(promoCode){
    const promosRaw=await redis("GET","orif:store:promotions"),promos=promosRaw?JSON.parse(promosRaw):[];
    promo=promos.find(x=>x.code===promoCode);
    if(!promo||promo.active===false)return json(res,400,{error:"Promokod faol emas yoki topilmadi."});
    const now=Date.now();
    if(promo.startsAt&&now<Date.parse(promo.startsAt))return json(res,400,{error:"Promokod hali boshlanmagan."});
    if(promo.endsAt&&now>Date.parse(promo.endsAt))return json(res,400,{error:"Promokod muddati tugagan."});
    if(promo.currency&&promo.currency!==currency)return json(res,400,{error:"Promokod valyutasi mos emas."});
    if(subtotal<Number(promo.minimumSubtotal||0))return json(res,400,{error:"Minimal buyurtma summasi bajarilmadi."});
    if(Number(promo.usageLimit||0)>0&&Number(promo.usedCount||0)>=Number(promo.usageLimit))return json(res,409,{error:"Promokod foydalanish limiti tugagan."});
    if(Array.isArray(promo.usedBy)&&promo.usedBy.includes(s.sub))return json(res,409,{error:"Bu promokoddan avval foydalangansiz."});
    const rawDiscount=promo.type==="fixed"?Number(promo.value):subtotal*Number(promo.value)/100;
    discount=Math.max(0,Math.min(subtotal,Math.round(rawDiscount*100)/100));
   }
   const country=clean(body.country,80),city=clean(body.city,80);
   const deliveryRaw=await redis("GET","orif:store:delivery_settings"),deliveryCfg=deliveryRaw?JSON.parse(deliveryRaw):{zones:[],freeAbove:0,currency};
   const zones=Array.isArray(deliveryCfg.zones)?deliveryCfg.zones:[];
   let deliveryFee=0,deliveryEta=null;
   if(zones.some(z=>z.active!==false)){
    const zone=zones.find(z=>z.active!==false&&String(z.country||"").toLocaleLowerCase()===country.toLocaleLowerCase()&&(!z.city||String(z.city).toLocaleLowerCase()===city.toLocaleLowerCase()));
    if(!zone)return json(res,400,{error:"Bu mamlakat yoki shahar uchun yetkazib berish tarifi mavjud emas."});
    if((deliveryCfg.currency||"TRY")!==currency)return json(res,400,{error:"Yetkazib berish tarifi buyurtma valyutasiga mos emas."});
    const free=Number(deliveryCfg.freeAbove)>0&&subtotal-discount>=Number(deliveryCfg.freeAbove);
    deliveryFee=free?0:Number(zone.fee)||0;
    deliveryEta={minDays:Number(zone.etaMinDays)||0,maxDays:Number(zone.etaMaxDays)||0};
   }
   const paymentMethod=body.paymentMethod==="card_online"?"card_online":"cash_on_delivery";const cfgRaw=await redis("GET","orif:store:payment_settings"),cfg=cfgRaw?JSON.parse(cfgRaw):{};if(paymentMethod==="card_online"&&cfg.cardPaymentsReady!==true)return json(res,409,{error:"Onlayn karta to‘lovi hali ulanmagan. Naqd to‘lovni tanlang."});
   const order={id,user:s.sub,name:clean(user.name||body.name,120),phone:clean(user.profile?.phone||body.phone,30),address:clean(user.profile?.address||body.address,500),country,city,items:orderLines,subtotal,discount,promoCode:promoCode||null,deliveryFee,deliveryEta,total:Math.max(0,subtotal-discount+deliveryFee),currency,status:"new",paymentStatus:"unpaid",paymentMethod,createdAt:new Date().toISOString()};
   if(!order.name||!order.phone||!order.address)return json(res,400,{error:"Buyurtma uchun profilga ism, telefon va manzil kiriting."});
   const committed=await redis("EVAL",COMMIT_ORDER_LUA,"5","orif:store:products","orif:store:orders","orif:store:promotions","orif:store:order_events:"+id,"orif:store:delivery_settings",JSON.stringify(order),promoCode,s.sub,new Date().toISOString());
   if(committed!=="OK"){
    const messages={OUT_OF_STOCK:"Mahsulot qoldig‘i buyurtma berish vaqtida o‘zgardi. Savatchani yangilang.",PRODUCT_CHANGED:"Mahsulot narxi yoki valyutasi o‘zgardi. Buyurtmani qayta tekshiring.",PRODUCT_MISSING:"Mahsulot endi mavjud emas.",PROMO_INVALID:"Promokod limiti yoki shartlari o‘zgardi. Promokodni qayta tekshiring.",PROMO_CHANGED:"Promokod chegirmasi o‘zgardi. Buyurtmani qayta hisoblang.",DELIVERY_CHANGED:"Yetkazib berish tarifi o‘zgardi. Manzil va summani qayta tekshiring.",ORDER_EXISTS:"Bu buyurtma avval qayd etilgan."};
    return json(res,committed==="OUT_OF_STOCK"||committed==="PRODUCT_CHANGED"||committed==="DELIVERY_CHANGED"||committed==="PROMO_CHANGED"?409:400,{error:messages[committed]||"Buyurtmani xavfsiz saqlash imkoni bo‘lmadi."});
   }
   const amountText="Oraliq summa: "+subtotal+" "+currency+"\nChegirma: "+discount+" "+currency+"\nYetkazib berish: "+deliveryFee+" "+currency;
   await notifyAdmin("YANGI BUYURTMA\n"+order.id+"\n"+order.name+"\n"+order.phone+"\n"+order.address+"\n"+order.items.map(x=>x.name+" x "+x.quantity).join("\n")+"\n"+amountText+"\nJami: "+order.total+" "+order.currency+"\nTo‘lov: "+order.paymentMethod);
   return json(res,201,{order});
  }
  if(action==="orders"&&req.method==="GET"){
   if(!s)return json(res,401,{error:"Hisobga kiring."});const raw=await redis("GET","orif:store:orders"),orders=raw?JSON.parse(raw):[];
   return json(res,200,{orders:adminUnlocked(req,s)&&isAdmin(s.sub)?orders:orders.filter(o=>o.user===s.sub)});
  }
  if(action==="order-status"&&req.method==="PATCH"){
   if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});
   const raw=await redis("GET","orif:store:orders"),orders=raw?JSON.parse(raw):[],o=orders.find(x=>x.id===clean(body.id,80));
    const allowed=["new","confirmed","shipped","completed","cancelled"];if(!allowed.includes(body.status))return json(res,400,{error:"Status noto‘g‘ri."});
    const id=clean(body.id,80),updatedAt=new Date().toISOString();
    const rawResult=await redis("EVAL",UPDATE_ORDER_STATUS_LUA,"3","orif:store:orders","orif:store:products","orif:store:order_events:"+id,id,body.status,updatedAt,s.sub);
    if(rawResult==="ORDER_MISSING")return json(res,404,{error:"Buyurtma topilmadi."});
    if(rawResult==="CANCELLED_FINAL")return json(res,409,{error:"Bekor qilingan buyurtmani qayta ochib bo‘lmaydi. Yangi buyurtma yarating."});
    const result=typeof rawResult==="string"?JSON.parse(rawResult):rawResult,updatedOrder=result.order,previous=result.previous;
    if(!result.same){await notifyAdmin("BUYURTMA HOLATI O‘ZGARDI\n"+updatedOrder.id+"\n"+previous+" → "+updatedOrder.status);await notifyCustomer(updatedOrder.user,"Orif Store buyurtmangiz holati yangilandi.\nBuyurtma: "+updatedOrder.id+"\nYangi holat: "+updatedOrder.status);}
    return json(res,200,{order:updatedOrder});
  }
  if(action==="payment-capabilities"&&req.method==="GET"){const raw=await redis("GET","orif:store:payment_settings"),cfg=raw?JSON.parse(raw):{};return json(res,200,{cardsEnabled:cfg.cardPaymentsReady===true,cardPaymentsReady:cfg.cardPaymentsReady===true,checkoutEnabled:true,methods:cfg.cardPaymentsReady===true?["cash_on_delivery","card_online"]:["cash_on_delivery"],providers:["iyzico","Stripe"],message:"Karta to‘lovi faqat provayder to‘liq ulangach yoqiladi."})}
  if(action==="admin-users"&&req.method==="GET"){if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});return json(res,200,{users:await scanUsers()})}
  if(action==="admin-user-action"&&req.method==="POST"){
   if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});
   const key=clean(body.id,220),kind=clean(body.action,20);
   if(!key.startsWith("orif:user:"))return json(res,400,{error:"Foydalanuvchi ID noto‘g‘ri."});
   if(kind==="delete"){
    const raw=await redis("GET",key);if(!raw)return json(res,404,{error:"Foydalanuvchi topilmadi."});
    const target=JSON.parse(raw);if(isAdmin(target.email)||key==="orif:user:"+b64(String(s.sub).toLowerCase()))return json(res,403,{error:"Admin hisobini bu bo‘limdan o‘chirib bo‘lmaydi."});
    await redis("DEL",key);await notifyAdmin("FOYDALANUVCHI O‘CHIRILDI\n"+(target.email||target.name||key));return json(res,200,{ok:true});
   }
   if(kind==="message"){
    const raw=await redis("GET",key);if(!raw)return json(res,404,{error:"Foydalanuvchi topilmadi."});
    const target=JSON.parse(raw),msg=clean(body.message,3500);if(!msg)return json(res,400,{error:"Xabar bo‘sh."});
    if(!await sendUserMessage(key,target,msg))return json(res,502,{error:"Xabar yuborilmadi. Foydalanuvchining aloqa kanali yoki server sozlamasini tekshiring."});
    return json(res,200,{ok:true,channel:key.startsWith("orif:user:telegram:")?"telegram":"email"});
   }
   return json(res,400,{error:"Amal noto‘g‘ri."});
  }
  if(action==="admin-broadcast"&&req.method==="POST"){
   if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});
   const msg=clean(body.message,2500);if(!msg)return json(res,400,{error:"Xabar bo‘sh."});
   const users=await scanUsers();let sent=0,failed=0;
   for(const user of users){if(user.id==="orif:user:"+b64(String(s.sub).toLowerCase()))continue;const raw=await redis("GET",user.id);if(!raw){failed++;continue;}let target;try{target=JSON.parse(raw)}catch{failed++;continue;}if(await sendUserMessage(user.id,target,msg))sent++;else failed++;}
   await notifyAdmin("OMMAVIY XABAR YUBORILDI\nYuborildi: "+sent+"\nXatolik: "+failed);
   return json(res,200,{ok:true,sent,failed,total:users.length});
  }
  if(action==="admin-settings"&&req.method==="GET"){if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});const chat=await redis("GET","orif:store:admin_chat_id"),raw=await redis("GET","orif:store:payment_settings"),cfg=raw?JSON.parse(raw):{};return json(res,200,{adminChatId:chat||"",provider:cfg.provider||"iyzico",cardPaymentsReady:false})}
  if(action==="admin-settings"&&req.method==="POST"){if(!s||!isAdmin(s.sub)||!adminUnlocked(req,s))return json(res,403,{error:"Admin huquqi kerak."});const chat=clean(body.adminChatId,40);if(chat&&!/^-?\d+$/.test(chat))return json(res,400,{error:"Telegram chat ID noto‘g‘ri."});if(chat)await redis("SET","orif:store:admin_chat_id",chat);const provider=body.provider==="Stripe"?"Stripe":"iyzico";await redis("SET","orif:store:payment_settings",JSON.stringify({provider,cardPaymentsReady:false,updatedAt:new Date().toISOString()}));return json(res,200,{ok:true,provider,cardPaymentsReady:false})}
  if(action==="news-media"&&req.method==="GET"){
   const id=clean(u.searchParams.get("id"),40),raw=await redis("GET","orif:store:news"),items=raw?JSON.parse(raw):[],item=items.find(x=>x.id===id);
   if(!item?.media?.fileId||!["photo","video"].includes(item.media.type))return json(res,404,{error:"Media topilmadi."});
   const tg=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/getFile?file_id="+encodeURIComponent(item.media.fileId));
   const meta=await tg.json();if(!tg.ok||!meta.ok||!meta.result?.file_path)return json(res,502,{error:"Media olinmadi."});
   const file=await fetch("https://api.telegram.org/file/bot"+env("BOT_TOKEN")+"/"+meta.result.file_path);
   if(!file.ok)return json(res,502,{error:"Media yuklanmadi."});
   res.statusCode=200;res.setHeader("Content-Type",file.headers.get("content-type")||(item.media.type==="photo"?"image/jpeg":"video/mp4"));res.setHeader("Cache-Control","public, max-age=3600");res.end(Buffer.from(await file.arrayBuffer()));return;
  }
  if(action==="news"&&req.method==="GET"){
   const raw=await redis("GET","orif:store:news"),items=raw?JSON.parse(raw):[];
   return json(res,200,{news:items.slice(0,50).map(x=>({id:x.id,message:x.message,button:x.button||null,mediaType:x.media?.type||null,createdAt:x.createdAt}))},"public, max-age=0, s-maxage=30, stale-while-revalidate=60");
  }
  if(action==="feedback"&&req.method==="POST"){
   if(!s)return json(res,401,{error:"Baholash uchun hisobga kiring."});
   const rating=Math.floor(Number(body.rating)),comment=clean(body.comment,1200);
   if(!Number.isInteger(rating)||rating<1||rating>5)return json(res,400,{error:"1 dan 5 gacha yulduz tanlang."});
   const key="orif:store:feedback",raw=await redis("GET",key),items=raw?JSON.parse(raw):[];
   const identity=s.sub, userKey=identity.startsWith("telegram:")?"orif:user:telegram:"+identity.slice(9):"orif:user:"+b64(identity.toLowerCase());
   const userRaw=await redis("GET",userKey),target=userRaw?JSON.parse(userRaw):{};
   const item={id:randomUUID(),rating,comment,source:"app",user:identity,name:clean(target.name||target.email||"Foydalanuvchi",120),createdAt:new Date().toISOString()};
   items.unshift(item);await redis("SET",key,JSON.stringify(items.slice(0,1000)));
   const chat="8817695651";
   let notified=false;
   if(chat&&env("BOT_TOKEN")){const msg="ORIF STORE — YANGI BAHO\n"+ "⭐".repeat(rating)+" ("+rating+"/5)\nFoydalanuvchi: "+item.name+"\nManba: Ilova\nIzoh: "+(comment||"Izoh qoldirilmagan")+"\nSana: "+item.createdAt;const r=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:msg,disable_web_page_preview:true})});notified=r.ok;}
   return json(res,201,{ok:true,notified});
  }
  if(action==="feedback-reminders"&&req.method==="GET"){
   const secret=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
   if(!env("CRON_SECRET")||secret!==env("CRON_SECRET"))return json(res,401,{error:"Unauthorized"});
   let cursor="0",keys=[],guard=0;
   do{const scan=await redis("SCAN",cursor,"MATCH","orif:user:telegram:*","COUNT","100");cursor=String(scan?.[0]||"0");keys.push(...(scan?.[1]||[]));guard++;}while(cursor!=="0"&&guard<20);
   let sent=0,failed=0,skipped=0;const now=Date.now();
   for(const key of [...new Set(keys)].slice(0,500)){const raw=await redis("GET",key);if(!raw){skipped++;continue;}let target;try{target=JSON.parse(raw)}catch{skipped++;continue;}
    if(target.profile?.feedbackReminders!==true){skipped++;continue;}
    const last=Number(target.profile?.lastFeedbackReminderAt||0);if(now-last<48*60*60*1000){skipped++;continue;}
    const chat=key.slice("orif:user:telegram:".length);
    try{const r=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:"Orif Store’dan qisqa savol: xizmatimizni qanday baholaysiz? ⭐\nBaholash uchun /feedback buyrug‘ini bosing. Xabarlarni to‘xtatish: /feedback_off",disable_web_page_preview:true})});const data=await r.json();if(!r.ok||!data.ok){failed++;continue;}target.profile.lastFeedbackReminderAt=new Date(now).toISOString();await redis("SET",key,JSON.stringify(target));sent++;}catch{failed++;}
   }
   return json(res,200,{ok:true,sent,failed,skipped});
  }
  if(action==="favorites"&&req.method==="GET"){if(!s)return json(res,401,{error:"Hisobga kiring."});const raw=await redis("GET","orif:store:favorites:"+b64(s.sub));return json(res,200,{ids:raw?JSON.parse(raw):[]})}
  if(action==="favorites"&&req.method==="POST"){if(!s)return json(res,401,{error:"Hisobga kiring."});const id=clean(body.id,80),key="orif:store:favorites:"+b64(s.sub),raw=await redis("GET",key),ids=raw?JSON.parse(raw):[];const next=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];await redis("SET",key,JSON.stringify(next));return json(res,200,{ids:next})}
  return json(res,404,{error:"Endpoint topilmadi."});
 }catch(e){console.error("store api",e.message);return json(res,500,{error:"Server xatosi. Redis va server sozlamalarini tekshiring."})}
}
