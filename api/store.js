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
const json=(res,status,data)=>{res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data))};
const clean=(v,n=300)=>String(v??"").trim().slice(0,n);
const isAdmin=email=>(env("ADMIN_EMAILS")||"muhammadievorif775@gmail.com").split(",").map(x=>x.trim().toLowerCase()).includes(String(email||"").toLowerCase());
async function allProducts(){const raw=await redis("GET","orif:store:products");return raw?JSON.parse(raw):[]}
async function saveProducts(a){await redis("SET","orif:store:products",JSON.stringify(a))}
export default async function handler(req,res){
 try{
  const origin=req.headers.origin;
  if(origin && ![site(),"https://orif.store","https://www.orif.store"].includes(origin)) return json(res,403,{error:"So‘rov manbasi tasdiqlanmadi."});
  const u=new URL(req.url,site()), action=u.searchParams.get("action")||"products", s=session(req), body=["POST","PUT","PATCH","DELETE"].includes(req.method)?await read(req):{};
  if(req.method==="GET"&&action==="products"){
   const all=await allProducts();const active=all.filter(p=>p.active!==false);
   return json(res,200,{products:active.sort((a,b)=>(b.createdAt||"").localeCompare(a.createdAt||""))});
  }
  if(req.method==="GET"&&action==="admin-products"){
   if(!s||!isAdmin(s.sub))return json(res,403,{error:"Admin huquqi kerak."});
   const all=await allProducts();
   return json(res,200,{products:all.sort((a,b)=>(b.createdAt||"").localeCompare(a.createdAt||""))});
  }
  if(action==="admin"){
   if(!s||!isAdmin(s.sub))return json(res,403,{error:"Admin huquqi kerak."});
   return json(res,200,{ok:true,admin:true});
  }
  if(action==="products"&&["POST","PUT","DELETE"].includes(req.method)){
   if(!s||!isAdmin(s.sub))return json(res,403,{error:"Mahsulotlarni boshqarish uchun admin huquqi kerak."});
   let items=await allProducts();
   if(req.method==="POST"){
    const name=clean(body.name,120),price=Number(body.price);
    if(name.length<2||!Number.isFinite(price)||price<0)return json(res,400,{error:"Mahsulot nomi va narxini tekshiring."});
    const p={id:randomUUID(),name,description:clean(body.description,1500),category:clean(body.category,80)||"Boshqa",price,currency:clean(body.currency,5)||"TRY",image:clean(body.image,1000),images:Array.isArray(body.images)?body.images.slice(0,8).map(x=>clean(x,1000)):[],sku:clean(body.sku,64),comparePrice:body.comparePrice===undefined||body.comparePrice===""?null:Math.max(0,Number(body.comparePrice)||0),brand:clean(body.brand,100),tags:Array.isArray(body.tags)?body.tags.slice(0,15).map(x=>clean(x,40)):[],featured:body.featured===true,stock:Math.max(0,Math.floor(Number(body.stock)||0)),active:body.active!==false,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    items.unshift(p);await saveProducts(items);return json(res,201,{product:p});
   }
   const id=clean(body.id||u.searchParams.get("id"),80),i=items.findIndex(p=>p.id===id);if(i<0)return json(res,404,{error:"Mahsulot topilmadi."});
   if(req.method==="DELETE"){items.splice(i,1);await saveProducts(items);return json(res,200,{ok:true})}
   const old=items[i],price=body.price===undefined?old.price:Number(body.price);
   if(!Number.isFinite(price)||price<0)return json(res,400,{error:"Narx noto‘g‘ri."});
   items[i]={...old,name:body.name===undefined?old.name:clean(body.name,120),description:body.description===undefined?old.description:clean(body.description,1500),category:body.category===undefined?old.category:clean(body.category,80),price,currency:body.currency===undefined?old.currency:clean(body.currency,5),image:body.image===undefined?old.image:clean(body.image,1000),images:body.images===undefined?old.images:(Array.isArray(body.images)?body.images.slice(0,8).map(x=>clean(x,1000)):[]),sku:body.sku===undefined?old.sku:clean(body.sku,64),comparePrice:body.comparePrice===undefined?old.comparePrice:(body.comparePrice===""?null:Math.max(0,Number(body.comparePrice)||0)),brand:body.brand===undefined?old.brand:clean(body.brand,100),tags:body.tags===undefined?old.tags:(Array.isArray(body.tags)?body.tags.slice(0,15).map(x=>clean(x,40)):[]),featured:body.featured===undefined?old.featured:body.featured===true,stock:body.stock===undefined?old.stock:Math.max(0,Math.floor(Number(body.stock)||0)),active:body.active===undefined?old.active:body.active===true,updatedAt:new Date().toISOString()};
   await saveProducts(items);return json(res,200,{product:items[i]});
  }
  if(action==="orders"&&req.method==="POST"){
   if(!s)return json(res,401,{error:"Buyurtma berish uchun hisobga kiring."});
   const lines=Array.isArray(body.items)?body.items.slice(0,40):[];if(!lines.length)return json(res,400,{error:"Savatcha bo‘sh."});
   const products=await allProducts(),orderLines=[];
   for(const line of lines){const p=products.find(x=>x.id===line.id&&x.active!==false);const qty=Math.max(1,Math.min(20,Math.floor(Number(line.quantity)||1)));if(!p)return json(res,400,{error:"Mahsulot topilmadi yoki mavjud emas."});if(p.stock<qty)return json(res,400,{error:p.name+" uchun ombordagi qoldiq yetarli emas."});orderLines.push({id:p.id,name:p.name,price:p.price,currency:p.currency,quantity:qty,image:p.image})}
   const profileRaw=await redis("GET",s.sub.startsWith("telegram:")?"orif:user:telegram:"+s.sub.slice(9):"orif:user:"+b64(s.sub.toLowerCase()));
   const user=profileRaw?JSON.parse(profileRaw):{};
   const id="OS-"+Date.now().toString(36).toUpperCase()+"-"+randomUUID().slice(0,5).toUpperCase();
   const order={id,user:s.sub,name:clean(user.name||body.name,120),phone:clean(user.profile?.phone||body.phone,30),address:clean(user.profile?.address||body.address,500),items:orderLines,total:orderLines.reduce((n,x)=>n+x.price*x.quantity,0),currency:orderLines[0].currency,status:"new",paymentStatus:"unpaid",paymentMethod:"cash_or_contact",createdAt:new Date().toISOString()};
   if(!order.name||!order.phone||!order.address)return json(res,400,{error:"Buyurtma uchun profilga ism, telefon va manzil kiriting."});
   const old=await redis("GET","orif:store:orders"),orders=old?JSON.parse(old):[];orders.unshift(order);await redis("SET","orif:store:orders",JSON.stringify(orders));
   for(const line of orderLines){const p=products.find(x=>x.id===line.id);p.stock=Math.max(0,p.stock-line.quantity)}await saveProducts(products);
   return json(res,201,{order});
  }
  if(action==="orders"&&req.method==="GET"){
   if(!s)return json(res,401,{error:"Hisobga kiring."});const raw=await redis("GET","orif:store:orders"),orders=raw?JSON.parse(raw):[];
   return json(res,200,{orders:isAdmin(s.sub)?orders:orders.filter(o=>o.user===s.sub)});
  }
  if(action==="order-status"&&req.method==="PATCH"){
   if(!s||!isAdmin(s.sub))return json(res,403,{error:"Admin huquqi kerak."});
   const raw=await redis("GET","orif:store:orders"),orders=raw?JSON.parse(raw):[],o=orders.find(x=>x.id===clean(body.id,80));
   if(!o)return json(res,404,{error:"Buyurtma topilmadi."});const allowed=["new","confirmed","shipped","completed","cancelled"];if(!allowed.includes(body.status))return json(res,400,{error:"Status noto‘g‘ri."});o.status=body.status;o.updatedAt=new Date().toISOString();await redis("SET","orif:store:orders",JSON.stringify(orders));return json(res,200,{order:o});
  }
  if(action==="payment-capabilities"&&req.method==="GET")return json(res,200,{cardsEnabled:false,cardPaymentsReady:false,checkoutEnabled:true,methods:["cash_on_delivery","manual_contact"],providers:["iyzico","Stripe"],message:"Hozir buyurtma naqd yoki kelishilgan usulda rasmiylashtiriladi. Karta to‘lovi uchun merchant hisobi, server kalitlari, webhook imzosi va provayder checkout integratsiyasi kerak bo‘ladi. Karta raqami bu ilovada saqlanmaydi."});
  if(action==="favorites"&&req.method==="GET"){if(!s)return json(res,401,{error:"Hisobga kiring."});const raw=await redis("GET","orif:store:favorites:"+b64(s.sub));return json(res,200,{ids:raw?JSON.parse(raw):[]})}
  if(action==="favorites"&&req.method==="POST"){if(!s)return json(res,401,{error:"Hisobga kiring."});const id=clean(body.id,80),key="orif:store:favorites:"+b64(s.sub),raw=await redis("GET",key),ids=raw?JSON.parse(raw):[];const next=ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];await redis("SET",key,JSON.stringify(next));return json(res,200,{ids:next})}
  return json(res,404,{error:"Endpoint topilmadi."});
 }catch(e){console.error("store api",e.message);return json(res,500,{error:"Server xatosi. Redis va server sozlamalarini tekshiring."})}
}
