
(function(){
"use strict";
const START=new Date("2027-02-08T00:00:00+03:00"),EID=new Date("2027-03-09T00:00:00+03:00");
const $=id=>document.getElementById(id),storeUrl="https://www.orif.store/";
const copy={
uz:{eyebrow:"ORIF STORE · RAMAZON 1448",title:"Ramazon muborak bo‘lsin",subtitle:"Sabr, mehr va ezgulik oyini Orif Store bilan kutib oling.",before:"Ramazon boshlanishiga qoldi",during:"Ramazon davom etmoqda · Hayitgacha",after:"Ramazon hayiti muborak!",days:"KUN",hours:"SOAT",minutes:"DAQIQA",seconds:"SONIYA",start:"1-Ramazon · 8-fevral",qadr:"Qadr kechasi · 5-mart oqshomi",eid:"Ramazon hayiti · 9-mart",share:"☾ Ramazon tabrigini ulashish",note:"Sana Turkiya Diyanet taqvimiga asoslangan. Mahalliy hilol e’lonini tekshiring.",imsak:"Saharlik tugashi (Imsak)",iftar:"Iftor (Shom)",locationTitle:"Saharlik va iftor vaqtlari",locationText:"Shahar va mamlakatni kiriting. Vaqtlar hisob-kitob asosida ko‘rsatiladi.",city:"Shahar",country:"Mamlakat",load:"Vaqtlarni ko‘rsatish",loading:"Yuklanmoqda…",timeHint:"Hisoblangan vaqtlar. Mahalliy masjid yoki Diyanet jadvali bilan solishtiring.",timeError:"Vaqtlarni yuklab bo‘lmadi. Shahar nomini tekshirib, qayta urinib ko‘ring.",timeLoaded:"Vaqtlar yangilandi.",iftarLeft:"Iftorgacha qoldi",iftarPassed:"Bugungi iftor vaqti o‘tdi.",copied:"Havola nusxalandi.",shareError:"Ulashish imkoni bo‘lmadi."},
tg:{eyebrow:"ORIF STORE · РАМАЗОН 1448",title:"Рамазон муборак бошад",subtitle:"Моҳи сабр, меҳрубонӣ ва некӯкориро бо Orif Store пешвоз гиред.",before:"То оғози Рамазон мондааст",during:"Рамазон идома дорад · То иди Фитр",after:"Иди Фитр муборак!",days:"РӮЗ",hours:"СОАТ",minutes:"ДАҚИҚА",seconds:"СОНИЯ",start:"1-уми Рамазон · 8 феврал",qadr:"Шаби Қадр · шоми 5 март",eid:"Иди Фитр · 9 март",share:"☾ Табрики Рамазонро фиристед",note:"Сана аз тақвими Диёнати Туркия гирифта шудааст. Эълони маҳаллии моҳи навро санҷед.",imsak:"Анҷоми саҳархӯрӣ (Имсок)",iftar:"Ифтор (Шом)",locationTitle:"Вақти саҳарӣ ва ифтор",locationText:"Шаҳр ва кишварро ворид кунед. Вақтҳо аз рӯи ҳисоб нишон дода мешаванд.",city:"Шаҳр",country:"Кишвар",load:"Нишон додани вақт",loading:"Бор шуда истодааст…",timeHint:"Вақтҳои ҳисобшуда. Бо ҷадвали масҷиди маҳаллӣ муқоиса кунед.",timeError:"Вақтҳоро бор кардан нашуд. Номи шаҳрро санҷед.",timeLoaded:"Вақтҳо нав шуданд.",iftarLeft:"То ифтор мондааст",iftarPassed:"Вақти ифтори имрӯз гузашт.",copied:"Пайванд нусхабардорӣ шуд.",shareError:"Мубодила имкон нашуд."},
ru:{eyebrow:"ORIF STORE · РАМАДАН 1448",title:"Благословенного Рамадана",subtitle:"Встречайте месяц терпения, доброты и благих дел вместе с Orif Store.",before:"До начала Рамадана осталось",during:"Рамадан продолжается · До Ураза-байрама",after:"С праздником Ураза-байрам!",days:"ДНЕЙ",hours:"ЧАСОВ",minutes:"МИНУТ",seconds:"СЕКУНД",start:"1-й день · 8 февраля",qadr:"Ночь предопределения · вечер 5 марта",eid:"Ураза-байрам · 9 марта",share:"☾ Поделиться поздравлением",note:"Дата основана на календаре Диянета Турции. Проверьте местное объявление о луне.",imsak:"Окончание сухура (Имсак)",iftar:"Ифтар (Магриб)",locationTitle:"Время сухура и ифтара",locationText:"Введите город и страну. Время рассчитывается по выбранному методу.",city:"Город",country:"Страна",load:"Показать время",loading:"Загрузка…",timeHint:"Расчётное время. Сверьте с расписанием местной мечети.",timeError:"Не удалось загрузить время. Проверьте название города.",timeLoaded:"Время обновлено.",iftarLeft:"До ифтара осталось",iftarPassed:"Сегодняшнее время ифтара прошло.",copied:"Ссылка скопирована.",shareError:"Не удалось поделиться."},
tr:{eyebrow:"ORIF STORE · RAMAZAN 1448",title:"Ramazanınız mübarek olsun",subtitle:"Sabır, iyilik ve paylaşma ayını Orif Store ile karşılayın.",before:"Ramazan'ın başlamasına kalan süre",during:"Ramazan devam ediyor · Bayrama kalan süre",after:"Ramazan Bayramınız mübarek olsun!",days:"GÜN",hours:"SAAT",minutes:"DAKİKA",seconds:"SANİYE",start:"1 Ramazan · 8 Şubat",qadr:"Kadir Gecesi · 5 Mart akşamı",eid:"Ramazan Bayramı · 9 Mart",share:"☾ Ramazan tebriğini paylaş",note:"Tarih Türkiye Diyanet takvimine dayanmaktadır. Yerel hilal duyurusunu kontrol edin.",imsak:"Sahur bitişi (İmsak)",iftar:"İftar (Akşam)",locationTitle:"İmsak ve iftar vakitleri",locationText:"Şehir ve ülke girin. Vakitler hesaplama yöntemiyle gösterilir.",city:"Şehir",country:"Ülke",load:"Vakitleri göster",loading:"Yükleniyor…",timeHint:"Hesaplanan vakitlerdir. Yerel cami veya Diyanet takvimiyle karşılaştırın.",timeError:"Vakitler yüklenemedi. Şehir adını kontrol edip tekrar deneyin.",timeLoaded:"Vakitler güncellendi.",iftarLeft:"İftara kalan süre",iftarPassed:"Bugünün iftar vakti geçti.",copied:"Bağlantı kopyalandı.",shareError:"Paylaşılamadı."},
en:{eyebrow:"ORIF STORE · RAMADAN 1448",title:"Wishing you a blessed Ramadan",subtitle:"Welcome a month of patience, kindness and generosity with Orif Store.",before:"Time until Ramadan begins",during:"Ramadan is underway · Time until Eid",after:"Eid al-Fitr Mubarak!",days:"DAYS",hours:"HOURS",minutes:"MINUTES",seconds:"SECONDS",start:"1 Ramadan · 8 February",qadr:"Laylat al-Qadr · evening of 5 March",eid:"Eid al-Fitr · 9 March",share:"☾ Share a Ramadan greeting",note:"Date follows Türkiye's Diyanet calendar. Check your local moon-sighting announcement.",imsak:"Suhoor ends (Imsak)",iftar:"Iftar (Maghrib)",locationTitle:"Suhoor and iftar times",locationText:"Enter a city and country. Times are calculated estimates.",city:"City",country:"Country",load:"Show prayer times",loading:"Loading…",timeHint:"Calculated times. Please compare with your local mosque timetable.",timeError:"Could not load times. Check the city name and try again.",timeLoaded:"Prayer times updated.",iftarLeft:"Time until iftar",iftarPassed:"Today's iftar time has passed.",copied:"Link copied.",shareError:"Could not share."},
ar:{eyebrow:"ORIF STORE · رمضان ١٤٤٨",title:"رمضان مبارك",subtitle:"نستقبل شهر الصبر والرحمة والخير مع Orif Store.",before:"الوقت المتبقي حتى بداية رمضان",during:"رمضان مستمر · الوقت المتبقي للعيد",after:"عيد فطر مبارك!",days:"يوم",hours:"ساعة",minutes:"دقيقة",seconds:"ثانية",start:"١ رمضان · ٨ فبراير",qadr:"ليلة القدر · مساء ٥ مارس",eid:"عيد الفطر · ٩ مارس",share:"☾ شارك تهنئة رمضان",note:"التاريخ وفق تقويم ديانت التركي. يرجى التحقق من إعلان رؤية الهلال المحلي.",imsak:"نهاية السحور (الإمساك)",iftar:"الإفطار (المغرب)",locationTitle:"مواقيت السحور والإفطار",locationText:"أدخل المدينة والدولة. الأوقات تقديرية حسب طريقة الحساب.",city:"المدينة",country:"الدولة",load:"عرض المواقيت",loading:"جارٍ التحميل…",timeHint:"أوقات محسوبة. يرجى مقارنتها بجدول المسجد المحلي.",timeError:"تعذر تحميل المواقيت. تحقق من اسم المدينة وحاول مجدداً.",timeLoaded:"تم تحديث المواقيت.",iftarLeft:"الوقت المتبقي للإفطار",iftarPassed:"انتهى وقت إفطار اليوم.",copied:"تم نسخ الرابط.",shareError:"تعذرت المشاركة."}
};
let lang="uz",prayerData=null,prayerDay="",refreshDay="";
.ramadan-promotions{width:min(1180px,calc(100% - 36px));margin:18px auto 8px;padding:20px 22px;border:1px solid #d7e9df;border-radius:22px;background:linear-gradient(120deg,#fff 0%,#f0faf4 58%,#fff8e8 100%);box-shadow:0 12px 35px #0b352d0b}
.ramadan-promo-head{display:flex;align-items:center;justify-content:space-between;gap:14px}.ramadan-promo-kicker{font-size:11px;font-weight:900;letter-spacing:1.7px;color:#98712a}.ramadan-promo-head h2{margin:5px 0;font-size:clamp(21px,3vw,28px);color:#0b352d}.ramadan-promo-head p{margin:0;color:#627469;font-size:13px}.ramadan-promo-link{flex:0 0 auto;padding:11px 14px;border-radius:12px;background:#0b352d;color:#fff;font-weight:800;font-size:13px}.ramadan-promo-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:15px}.ramadan-promo-card{padding:14px;border:1px solid #dce9df;border-radius:15px;background:#fff}.ramadan-promo-card strong{display:block;color:#0b352d;font-size:15px}.ramadan-promo-card p{margin:5px 0;color:#647469;font-size:12px}.ramadan-promo-code{display:inline-block;margin-top:7px;padding:5px 9px;border:1px dashed #b18a43;border-radius:8px;color:#85601f;font-weight:900;letter-spacing:1px}.ramadan-promo-empty{grid-column:1/-1;padding:16px;border:1px dashed #cbdccf;border-radius:14px;color:#68796c;background:#ffffffa8;font-size:13px}@media(max-width:650px){.ramadan-promotions{width:calc(100% - 24px);padding:16px;margin-top:12px}.ramadan-promo-head{align-items:flex-start;flex-direction:column}.ramadan-promo-link{width:100%;text-align:center}.ramadan-promo-list{grid-template-columns:1fr}}

function words(){return copy[lang]||copy.uz}
function set(id,value){const el=$(id);if(el)el.textContent=value}
function fmt(n){return String(Math.max(0,n)).padStart(2,"0")}
function getLanguage(){const el=$("language");return el&&copy[el.value]?el.value:"uz"}
function renderLanguage(){
 lang=getLanguage();const w=words();
 document.querySelectorAll("[data-rm]").forEach(el=>{const k=el.dataset.rm;if(w[k])el.textContent=w[k]});
 const city=$("rmCity"),country=$("rmCountry"),load=$("rmLoadTimes");
 if(city)city.placeholder=w.city;if(country)country.placeholder=w.country;if(load)load.textContent=w.load;
 const root=$("ramadanCampaign");if(root)root.setAttribute("aria-label",w.eyebrow);
}
function mount(){
 if(!$("ramadanCampaign")){
  const hero=document.querySelector("main .hero");if(!hero){document.body.classList.add("ramadan-mode");const theme=document.querySelector('meta[name="theme-color"]');if(theme)theme.setAttribute("content","#0b352d");return;}
  const promo=document.createElement("section");promo.className="ramadan-promotions";promo.id="ramadanPromotions";promo.setAttribute("aria-labelledby","rmPromoTitle");
  promo.innerHTML='<div class="ramadan-promo-head"><div><span class="ramadan-promo-kicker">ORIF STORE · RAMAZON</span><h2 id="rmPromoTitle">Aksiyalar va maxsus takliflar</h2><p>Ramazon uchun mavjud chegirmalar va promo-kodlar shu yerda.</p></div><a class="ramadan-promo-link" href="#products">Mahsulotlarni ko‘rish <span aria-hidden="true">↗</span></a></div><div class="ramadan-promo-list" id="rmPromoList" aria-live="polite"><div class="ramadan-promo-empty">Faol aksiyalar tekshirilmoqda…</div></div>';
  hero.insertAdjacentElement("beforebegin",promo);
  loadPromotions();
  const section=document.createElement("section");section.className="ramadan-campaign";section.id="ramadanCampaign";
  section.innerHTML=[
   '<div class="ramadan-topline"><span class="ramadan-symbols" aria-hidden="true">☾ ✦ 🏮</span><span data-rm="eyebrow"></span></div>',
   '<h2 data-rm="title"></h2><p data-rm="subtitle"></p><div class="ramadan-stage" id="rmStage" aria-live="polite"></div>',
   '<div class="ramadan-timer" role="timer" aria-live="off"><div class="ramadan-timebox"><span class="ramadan-digit" id="rmDays">00</span><span class="ramadan-unit" data-rm="days"></span></div>',
   '<div class="ramadan-timebox"><span class="ramadan-digit" id="rmHours">00</span><span class="ramadan-unit" data-rm="hours"></span></div>',
   '<div class="ramadan-timebox"><span class="ramadan-digit" id="rmMinutes">00</span><span class="ramadan-unit" data-rm="minutes"></span></div>',
   '<div class="ramadan-timebox"><span class="ramadan-digit" id="rmSeconds">00</span><span class="ramadan-unit" data-rm="seconds"></span></div></div>',
   '<div class="ramadan-dates"><span class="ramadan-date-pill" data-rm="start"></span><span class="ramadan-date-pill" data-rm="qadr"></span><span class="ramadan-date-pill" data-rm="eid"></span></div>',
   '<div class="ramadan-actions"><button class="btn ramadan-share" id="rmShare" type="button" data-rm="share"></button></div><p class="ramadan-note" data-rm="note"></p>',
   '<div class="ramadan-prayer"><h3 data-rm="locationTitle"></h3><p data-rm="locationText"></p>',
   '<div class="ramadan-location-form"><input id="rmCity" type="text" maxlength="80" value="Bodrum" autocomplete="address-level2" aria-label="City">',
   '<input id="rmCountry" type="text" maxlength="80" value="Turkey" autocomplete="country-name" aria-label="Country"><button class="btn light" id="rmLoadTimes" type="button" data-rm="load"></button></div>',
   '<div class="ramadan-prayer-times"><div class="ramadan-prayer-time"><span data-rm="imsak"></span><strong id="rmImsak">—</strong></div>',
   '<div class="ramadan-prayer-time"><span data-rm="iftar"></span><strong id="rmIftar">—</strong></div></div><p class="ramadan-prayer-hint" id="rmPrayerHint" aria-live="polite"></p></div>'
  ].join("");
  promo.insertAdjacentElement("afterend",section);
 }
 document.body.classList.add("ramadan-mode");
 const theme=document.querySelector('meta[name="theme-color"]');if(theme)theme.setAttribute("content","#0b352d");
 renderLanguage();tick();
 $("rmShare")?.addEventListener("click",shareGreeting);
 $("rmLoadTimes")?.addEventListener("click",()=>loadPrayerTimes(false));
 const langEl=$("language");if(langEl)langEl.addEventListener("change",renderLanguage);
 setInterval(tick,1000);
}

async function loadPromotions(){
 const host=$("rmPromoList");if(!host)return;
 try{
  const response=await fetch("/api/commerce?action=promotions",{headers:{Accept:"application/json"},credentials:"same-origin"});
  if(!response.ok)throw new Error("Promotions endpoint unavailable");
  const payload=await response.json();
  const items=Array.isArray(payload)?payload:(payload.promotions||payload.items||payload.data||[]);
  const now=Date.now();
  const active=items.filter(p=>p&&p.active!==false&&p.enabled!==false&&(!p.startsAt||Date.parse(p.startsAt)<=now)&&(!p.endsAt||Date.parse(p.endsAt)>=now));
  if(!active.length){host.innerHTML='<div class="ramadan-promo-empty">Hozircha faol aksiya yo‘q. Yangi takliflar paydo bo‘lsa, shu bo‘limda ko‘rasiz.</div>';return;}
  host.replaceChildren();
  active.slice(0,6).forEach(p=>{
   const card=document.createElement("article");card.className="ramadan-promo-card";
   const title=document.createElement("strong");title.textContent=String(p.title||p.name||"Maxsus taklif");
   const desc=document.createElement("p");desc.textContent=String(p.description||p.details||"Orif Store maxsus taklifi");
   card.append(title,desc);
   if(p.code){const code=document.createElement("span");code.className="ramadan-promo-code";code.textContent=String(p.code);card.append(code)}
   host.append(card);
  });
 }catch(error){host.innerHTML='<div class="ramadan-promo-empty">Aksiyalar bo‘limi tayyor. Faol promo-kodlar savdo tizimi bilan ulangach shu yerda ko‘rinadi.</div>';}
}
function tick(){
 const now=new Date();let target=null,stage;
 if(now<START){target=START;stage=words().before}
 else if(now<EID){target=EID;const day=Math.floor((now-START)/86400000)+1;stage=words().during+" · "+day}
 else{stage=words().after}
 set("rmStage",stage);
 const left=target?Math.max(0,target-now):0;
 set("rmDays",fmt(Math.floor(left/86400000)));set("rmHours",fmt(Math.floor(left%86400000/3600000)));
 set("rmMinutes",fmt(Math.floor(left%3600000/60000)));set("rmSeconds",fmt(Math.floor(left%60000/1000)));
 const nowDay=now.getFullYear()+"-"+fmt(now.getMonth()+1)+"-"+fmt(now.getDate());
 if(prayerData&&prayerDay===nowDay)updateIftarCountdown(now);
 if(prayerData&&refreshDay!==nowDay){refreshDay=nowDay;loadPrayerTimes(true)}
}
async function shareGreeting(){
 const w=words(),payload={title:"Orif Store · Ramadan",text:w.title+" — "+w.subtitle+" "+storeUrl,url:storeUrl};
 try{if(navigator.share)await navigator.share(payload);else if(navigator.clipboard){await navigator.clipboard.writeText(payload.text);set("rmPrayerHint",w.copied)}else throw new Error("share unavailable")}
 catch(e){if(e&&e.name!=="AbortError")set("rmPrayerHint",w.shareError)}
}
function cleanTime(value){return String(value||"").split(" ")[0].trim()}
async function loadPrayerTimes(silent){
 const city=$("rmCity")?.value.trim()||"Bodrum",country=$("rmCountry")?.value.trim()||"Turkey";
 const button=$("rmLoadTimes"),w=words();if(!city||!country){set("rmPrayerHint",w.timeError);return}
 if(button){button.disabled=true;button.textContent=w.loading}
 try{
  const method=/turkey|türkiye|turkiye/i.test(country)?"13":"1";
  const cacheKey="orif_ramadan_prayer_"+city.toLowerCase()+"_"+country.toLowerCase();
  const now=new Date(),day=now.getFullYear()+"-"+fmt(now.getMonth()+1)+"-"+fmt(now.getDate());let data=null;
  try{const cached=JSON.parse(localStorage.getItem(cacheKey)||"null");if(cached&&cached.day===day&&Date.now()-cached.savedAt<6*60*60*1000)data=cached.data}catch(e){}
  if(!data){
   const params=new URLSearchParams({city:city,country:country,method:method}),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
   let response;try{response=await fetch("https://api.aladhan.com/v1/timingsByCity?"+params.toString(),{signal:controller.signal,headers:{Accept:"application/json"}})}finally{clearTimeout(timeout)}
   if(!response.ok)throw new Error("Prayer time service unavailable");
   const json=await response.json();if(json.code!==200||!json.data||!json.data.timings)throw new Error("Prayer times unavailable");
   data=json.data;try{localStorage.setItem(cacheKey,JSON.stringify({day:day,savedAt:Date.now(),data:data}))}catch(e){}
  }
  const timings=data.timings||data;prayerData={imsak:cleanTime(timings.Imsak||timings.Fajr),iftar:cleanTime(timings.Maghrib||timings.Sunset),timeZone:data.meta?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone};prayerDay=day;refreshDay=day;
  set("rmImsak",prayerData.imsak||"—");set("rmIftar",prayerData.iftar||"—");updateIftarCountdown(new Date());
  if(!silent)set("rmPrayerHint",w.timeLoaded+" "+w.timeHint);
 }catch(error){if(!silent)set("rmPrayerHint",w.timeError)}
 finally{if(button){button.disabled=false;button.textContent=words().load}}
}
function updateIftarCountdown(now){
 if(!prayerData||!prayerData.iftar)return;
 const parts=prayerData.iftar.split(":").map(Number);if(parts.length<2||!Number.isFinite(parts[0])||!Number.isFinite(parts[1]))return;
 const zone=prayerData.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
 const wallParts=new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(now);
 const part=Object.fromEntries(wallParts.map(x=>[x.type,x.value]));
 const wall=Date.UTC(Number(part.year),Number(part.month)-1,Number(part.day),parts[0],parts[1],0);
 const offsetParts=new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date(wall));
 const offsetValues=Object.fromEntries(offsetParts.map(x=>[x.type,x.value]));
 const represented=Date.UTC(Number(offsetValues.year),Number(offsetValues.month)-1,Number(offsetValues.day),Number(offsetValues.hour),Number(offsetValues.minute),Number(offsetValues.second));
 const iftar=new Date(wall-(represented-wall));
 if(now>=iftar){set("rmPrayerHint",words().iftarPassed);return}
 const ms=iftar-now,h=Math.floor(ms/3600000),m=Math.floor(ms%3600000/60000),s=Math.floor(ms%60000/1000);
 set("rmPrayerHint",words().iftarLeft+": "+fmt(h)+":"+fmt(m)+":"+fmt(s));
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();
