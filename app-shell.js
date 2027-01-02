(() => {
"use strict";
const $=id=>document.getElementById(id);
const labels={home:["⌂","Bosh sahifa"],catalog:["▦","Katalog"],favorites:["♡","Sevimlilar"],cart:["🛒","Savatcha"],profile:["♙","Profilim"],settings:["⚙","Sozlamalar"]};
const routeIds=["appPageHome","appPageCatalog","appPageFavorites","appPageProfile","appPageSettings"];
const pageFor={home:"appPageHome",catalog:"appPageCatalog",favorites:"appPageFavorites",profile:"appPageProfile",settings:"appPageSettings"};
let deferredInstallPrompt=null;
function move(el,parent){if(el&&parent&&el.parentElement!==parent)parent.appendChild(el)}
function navigate(page,historyUpdate=true){
 if(page==="cart"){$("cartBtn")?.click();return}
 const id=pageFor[page]||pageFor.home;if(!$(id))return;
 routeIds.forEach(x=>$(x)?.classList.toggle("is-active",x===id));
 document.querySelectorAll("[data-app-page]").forEach(b=>b.classList.toggle("active",b.dataset.appPage===page));
 if(historyUpdate)history.replaceState({appPage:page},"",page==="home"?"/":"/#"+page);
 window.scrollTo({top:0,behavior:"instant"});
}
function buildShell(){
 const main=document.querySelector("main.wrap");if(!main||$("appViews"))return;
 const views=document.createElement("div");views.id="appViews";
 const pages={};Object.keys(pageFor).forEach(k=>{pages[k]=document.createElement("section");pages[k].id=pageFor[k];pages[k].className="app-screen";views.appendChild(pages[k])});
 move($("ramadanPromotions"),pages.home);move($("ramadanCampaign"),pages.home);
 move(main.querySelector(".hero"),pages.home);move($("newYearCampaign"),pages.home);$("newYearCampaign")?.remove();$(".santa-float")?.remove();
 move(main.querySelector("#follow"),pages.home);move(main.querySelector(".ad-slot"),pages.home);
 move($("catalog"),pages.catalog);move($("favoritesPage"),pages.favorites);move($("profilePage"),pages.profile);
 move($("about"),pages.settings);move($("support"),pages.settings);
 main.prepend(views);
 pages.home.insertAdjacentHTML("afterbegin",'<div class="app-home-heading"><span class="app-kicker">ORIF STORE</span><h2>Bugungi takliflar</h2><p>Yangi mahsulotlar va aksiyalarni bir joyda ko‘ring.</p></div>');
 const cat=$("catalog"),head=cat?.querySelector(".section-head");
 if(head){const back=document.createElement("button");back.type="button";back.className="app-back";back.textContent="← Bosh sahifa";back.addEventListener("click",()=>navigate("home"));head.prepend(back)}
 pages.settings.insertAdjacentHTML("beforeend",'<div class="app-settings-heading"><span class="app-kicker">ORIF STORE</span><h2>Sozlamalar</h2><p>Ilova ko‘rinishi va foydalanish sozlamalari.</p></div>'+
 '<div class="app-settings-list">'+
 '<section class="app-setting-card"><div><strong>Til</strong><p>Ilova tilini o‘zgartirish</p></div><select id="appLanguage" class="field" aria-label="Ilova tili"><option value="uz">O‘zbekcha</option><option value="tg">Тоҷикӣ</option><option value="ru">Русский</option><option value="tr">Türkçe</option><option value="en">English</option><option value="ar">العربية</option></select></section>'+
 '<section class="app-setting-card"><div><strong>Tungi ko‘rinish</strong><p>Ilova ranglarini qorong‘i rejimga o‘tkazish</p></div><button id="appThemeToggle" class="app-setting-action" type="button">Yoqish</button></section>'+
 '<section class="app-setting-card"><div><strong>Bildirishnomalar</strong><p>Do‘kon yangiliklari uchun brauzer bildirishnomalari</p></div><button id="appNotificationToggle" class="app-setting-action" type="button">Yoqish</button></section>'+
 '<section class="app-setting-card"><div><strong>Ilovani o‘rnatish</strong><p>Orif Store’ni telefon bosh ekraniga qo‘shish</p></div><button id="appInstall" class="app-setting-action" type="button">O‘rnatish</button></section>'+
 '<a class="app-setting-card app-setting-link" href="/privacy"><div><strong>Maxfiylik siyosati</strong><p>Ma’lumotlar va maxfiylik</p></div><span>›</span></a>'+
 '<a class="app-setting-card app-setting-link" href="/terms"><div><strong>Foydalanish shartlari</strong><p>Do‘kondan foydalanish qoidalari</p></div><span>›</span></a>'+
 '<button class="app-setting-card app-setting-link" id="appAboutLink" type="button"><div><strong>Ilova haqida</strong><p>Orif Store va versiya ma’lumoti</p></div><span>›</span></button>'+
 '<a class="app-setting-card app-setting-link" href="https://t.me/muhammadiev_678" target="_blank" rel="noopener"><div><strong>Yordam va support</strong><p>Telegram orqali bog‘lanish</p></div><span>↗</span></a>'+
 '<p class="app-settings-note" id="appSettingsNote" aria-live="polite"></p></div>'+
 '<div class="app-settings-about" id="appSettingsAbout" hidden><strong>ORIF STORE</strong><p>Ko‘p tilli onlayn do‘kon.</p><small>Ilova versiyasi: 1.0.0</small></div>');
 const nav=document.querySelector(".bottom-nav");
 if(nav){nav.innerHTML=Object.entries(labels).map(([key,v])=>'<button type="button" data-app-page="'+key+'" class="'+(key==="home"?"active":"")+'"><span>'+v[0]+'</span>'+v[1]+'</button>').join("");nav.setAttribute("aria-label","Ilova navigatsiyasi")}
 $("appLanguage").value=$("language")?.value||"uz";
 bindSettings();bindNavigation();bindCategoryNavigation();bindProductNavigation();
 applyTheme(localStorage.getItem("orif_app_theme")==="dark");navigate("home",false);
}
function bindNavigation(){
 document.addEventListener("click",e=>{
  const btn=e.target.closest("[data-app-page]");
  if(btn){e.preventDefault();e.stopImmediatePropagation();navigate(btn.dataset.appPage);return}
  const link=e.target.closest('a[href="#catalog"],a[href="/#catalog"]');
  if(link){e.preventDefault();e.stopImmediatePropagation();navigate("catalog")}
 },true);
 document.addEventListener("click",e=>{if(e.target.closest("#cartBtn"))setTimeout(()=>$("cartModal")?.classList.add("app-fullscreen-modal"),0)},true);
 window.addEventListener("popstate",()=>{const p=location.hash.slice(1);navigate(pageFor[p]?p:"home",false)});
}
function bindCategoryNavigation(){
 const host=$("categories");if(!host)return;
 host.addEventListener("click",e=>{
  const chip=e.target.closest("[data-cat]");if(!chip)return;
  const value=decodeURIComponent(chip.dataset.cat||"all");
  setTimeout(()=>{const h=$("catalog")?.querySelector("h2");if(h)h.textContent=value==="all"?"Mahsulotlar katalogi":value;navigate("catalog")},0);
 },true);
}
function bindProductNavigation(){
 document.addEventListener("click",e=>{
  if(e.target.closest("[data-view]"))setTimeout(()=>$("productQuickView")?.classList.add("app-fullscreen-modal"),0);
  if(e.target.closest("#checkoutBtn"))setTimeout(()=>$("checkoutModal")?.classList.add("app-fullscreen-modal"),0);
 },true);
}
function applyTheme(dark){
 document.body.classList.toggle("app-dark",dark);
 const b=$("appThemeToggle");if(b)b.textContent=dark?"O‘chirish":"Yoqish";
 try{localStorage.setItem("orif_app_theme",dark?"dark":"light")}catch(e){}
}
function bindSettings(){
 $("appLanguage")?.addEventListener("change",e=>{const l=$("language");if(l){l.value=e.target.value;l.dispatchEvent(new Event("change",{bubbles:true}))}try{localStorage.setItem("orif_lang",e.target.value)}catch(err){}});
 $("appThemeToggle")?.addEventListener("click",()=>applyTheme(!document.body.classList.contains("app-dark")));
 $("appNotificationToggle")?.addEventListener("click",async()=>{const n=$("appSettingsNote");if(!("Notification"in window)){n.textContent="Bu qurilma bildirishnomalarni qo‘llamaydi.";return}try{const p=await Notification.requestPermission();n.textContent=p==="granted"?"Bildirishnomalarga ruxsat berildi.":"Bildirishnoma ruxsati berilmadi."}catch(e){n.textContent="Bildirishnoma sozlamasini ochib bo‘lmadi."}});
 $("appInstall")?.addEventListener("click",async()=>{const n=$("appSettingsNote");if(deferredInstallPrompt){deferredInstallPrompt.prompt();await deferredInstallPrompt.userChoice;deferredInstallPrompt=null}else n.textContent="Brauzer menyusidan “Bosh ekranga qo‘shish”ni tanlang."});
 $("appAboutLink")?.addEventListener("click",()=>{const p=$("appSettingsAbout");p.hidden=!p.hidden});
 window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredInstallPrompt=e});
}
document.addEventListener("DOMContentLoaded",buildShell,{once:true});if(document.readyState!=="loading")buildShell();
window.addEventListener("load",()=>["cartModal","checkoutModal"].forEach(id=>{const el=$(id);if(el)new MutationObserver(()=>{if(el.classList.contains("open"))el.classList.add("app-fullscreen-modal")}).observe(el,{attributes:true,attributeFilter:["class"]})}));
})();