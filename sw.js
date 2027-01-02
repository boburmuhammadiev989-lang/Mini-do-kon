const CACHE="orif-store-v7";
const PRODUCT_CACHE="orif-store-products-v1";
const CORE=["/","/register","/login","/delete-account","/about","/support","/privacy","/terms","/auth-page.js","/logo.svg","/muhammadiev.svg","/favicon-96.png","/favicon.ico","/icon-192.png","/apple-touch-icon.png","/og-image.svg","/manifest.webmanifest","/ramadan.css?v=20270102","/ramadan.js?v=20270102"];
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE&&key!==PRODUCT_CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
async function cachePublicProducts(request){
 const cache=await caches.open(PRODUCT_CACHE);
 const cached=await cache.match(request);
 const savedAt=Number(cached?.headers.get("x-orif-cache-time")||0);
 if(cached&&Date.now()-savedAt<20000)return cached;
 try{
  const response=await fetch(request);
  if(response.ok){
   const headers=new Headers(response.headers);
   headers.set("x-orif-cache-time",String(Date.now()));
   const body=await response.clone().arrayBuffer();
   await cache.put(request,new Response(body,{status:response.status,statusText:response.statusText,headers}));
  }
  return response;
 }catch(error){
  if(cached)return cached;
  throw error;
 }
}
self.addEventListener("fetch",event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=="GET"||url.origin!==location.origin)return;
 if(url.pathname==="/api/store"&&url.searchParams.get("action")==="products"){
  event.respondWith(cachePublicProducts(event.request));
  return;
 }
 if(url.pathname.startsWith("/api/"))return;
 event.respondWith(fetch(event.request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy))}
  return response;
 }).catch(()=>caches.match(event.request).then(response=>response||caches.match("/"))));
});
