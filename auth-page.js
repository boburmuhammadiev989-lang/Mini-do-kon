(()=> {
const $=id=>document.getElementById(id);
const endpoint="/api/auth?action=";
let identifier="", telegramToken="", pollTimer=null, pollCount=0, waitTimer=null;
const mode=location.pathname.includes("register")?"register":"login";
const setMessage=(s,bad=false)=>{const el=$("message");el.textContent=s;el.style.color=bad?"#b42318":"#256b3d"};
async function request(action,method="GET",body){
 const r=await fetch(endpoint+action,{method,credentials:"same-origin",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
 const d=await r.json().catch(()=>({error:"Server javobi noto‘g‘ri."}));
 if(!r.ok)throw new Error(d.error||"So‘rov bajarilmadi.");
 return d;
}
function showCode(who){identifier=who;$("telegramPanel").hidden=true;$("codePanel").hidden=false;$("code1").focus();if(waitTimer){clearInterval(waitTimer);waitTimer=null;}}
let resendInterval=null;
function cooldown(seconds=60){
 if(resendInterval)clearInterval(resendInterval);
 const btn=$("sendCode");let left=Math.max(1,Number(seconds)||60);btn.disabled=true;
 const tick=()=>{btn.textContent="Qayta yuborish ("+left+"s)";if(left<=0){clearInterval(resendInterval);resendInterval=null;btn.disabled=false;btn.textContent="Kodni qayta yuborish";return;}left--;};
 tick();resendInterval=setInterval(tick,1000);
}
function codeValue(){return [1,2,3,4,5,6].map(n=>$("code"+n).value).join("");}
const codeInputs=[1,2,3,4,5,6].map(n=>$("code"+n));
codeInputs.forEach((el,i)=>{
 el.addEventListener("input",()=>{el.value=el.value.replace(/\D/g,"").slice(-1);if(el.value&&i<5)codeInputs[i+1].focus();});
 el.addEventListener("keydown",e=>{if(e.key==="Backspace"&&!el.value&&i>0)codeInputs[i-1].focus();if(e.key==="ArrowLeft"&&i>0)codeInputs[i-1].focus();if(e.key==="ArrowRight"&&i<5)codeInputs[i+1].focus();});
 el.addEventListener("paste",e=>{const digits=(e.clipboardData?.getData("text")||"").replace(/\D/g,"").slice(0,6);if(!digits)return;e.preventDefault();digits.split("").forEach((d,j)=>codeInputs[j].value=d);codeInputs[Math.min(digits.length,5)].focus();});
});
function stopPolling(){if(pollTimer){clearInterval(pollTimer);pollTimer=null;}if(waitTimer){clearInterval(waitTimer);waitTimer=null;}}
function startWaitCountdown(){let left=60;const el=$("waitTimer");if(!el)return;el.textContent="Kodni kutish: 60 soniya";if(waitTimer)clearInterval(waitTimer);waitTimer=setInterval(()=>{left--;if(left>0){el.textContent="Kodni kutish: "+left+" soniya";}else{clearInterval(waitTimer);waitTimer=null;el.textContent="60 soniya o‘tdi. Botdagi barcha savollarni yakunlang — kutish davom etadi."; }},1000);}
async function pollTelegram(kind){
 try{
  const d=await request("telegram-status&token="+encodeURIComponent(telegramToken));
  if(d.status==="authenticated"){
   stopPolling();
   $("telegramPanel").hidden=true;
   $("codePanel").hidden=true;
   setMessage("Telegram hisobingiz tasdiqlandi. Orif Store profilingiz ochilmoqda…");
   location.replace("/?auth=success");
  } else if(d.status==="otp_sent"){
   stopPolling();showCode("telegram:"+d.telegramId);
   setMessage(kind==="quick"?"Telegram kodingiz yuborildi. 6 xonali kodni kiriting.":"Telegram botdagi ro‘yxatdan o‘tish tugadi. Bot yuborgan 6 xonali kodni kiriting.");
  } else if(d.status==="already_registered"){
   stopPolling();$("telegramChoices").hidden=false;$("botLink").hidden=true;
   setMessage("Bu Telegram hisobida profil allaqachon mavjud. «Profilni tiklash» tugmasidan foydalaning.",true);
  } else if(d.status==="no_account"){
   stopPolling();$("telegramChoices").hidden=false;$("botLink").hidden=true;
   setMessage("Bu Telegram hisobida profil topilmadi. Agar profilingiz bo‘lmasa, yangi profil yarating.",true);
  } else if(d.status==="expired"||d.status==="failed"){
   stopPolling();$("telegramChoices").hidden=false;$("botLink").hidden=true;
   setMessage("Telegram sessiyasi tugadi. Qayta boshlang.",true);
  }
 }catch(e){stopPolling();setMessage(e.message,true);}
}
async function beginTelegramFlow(kind){
 const btn=$(kind==="register"?"telegramRegister":"telegramQuickLogin");
 // Open a blank tab synchronously inside the click gesture so mobile browsers
 // do not block the Telegram deep link after the network request completes.
 const botWindow=window.open("about:blank","_blank");
 btn.disabled=true;
 $("telegramChoices").hidden=true;
 $("botLink").hidden=false;
 setMessage(kind==="register"?"Telegram orqali yangi profil yaratish boshlanmoqda…":"Telegram hisobingiz tekshirilmoqda…");
 try{
  const action=kind==="register"?"telegram-start":"telegram-quick-start";
  const d=await request(action,"POST",{});
  telegramToken=d.token;pollCount=0;
  $("botLink").href=d.botUrl;
  if(botWindow&&!botWindow.closed)botWindow.location.href=d.botUrl;
  $("telegramPanel").hidden=false;
  $("copyStartCommand").hidden=false;
  $("startCommand").hidden=false;
  $("startCommand").textContent="Agar Telegram’da Start tugmasi chiqmasa, bot chatiga quyidagi buyruqni yuboring: /start "+d.token;
  setMessage(kind==="register"
   ?"Botni oching, profil savollariga javob bering va ikkala hujjatga rozilik bildiring. Kod botga yuboriladi."
   :"Botni oching va Start tugmasini bosing. Agar Telegram hisobingiz Orif Store profiliga ulangan bo‘lsa, 6 xonali kod yuboriladi.");
  stopPolling();
  startWaitCountdown();
  pollTimer=setInterval(async()=>{
   pollCount++;
   await pollTelegram(kind);
   if(pollCount>300){stopPolling();setMessage("Kutish vaqti tugadi. Telegram orqali qayta urinib ko‘ring.",true);}
  },2000);
 }catch(e){
  if(botWindow&&!botWindow.closed)botWindow.close();
  $("telegramChoices").hidden=false;
  $("botLink").hidden=true;
  setMessage(e.message,true);
 }finally{btn.disabled=false;}
}
$("telegram").addEventListener("click",()=>{
 stopPolling();
 $("telegramPanel").hidden=false;
 $("telegramChoices").hidden=false;
 $("botLink").hidden=true;
 setMessage("Telegram orqali yangi profil yarating yoki avvalgi profilingizni tiklang.");
});
$("telegramRegister").addEventListener("click",()=>beginTelegramFlow("register"));
$("telegramQuickLogin").addEventListener("click",()=>beginTelegramFlow("quick"));
$("copyStartCommand").addEventListener("click",async()=>{
 const command="/start "+telegramToken;
 try{
  await navigator.clipboard.writeText(command);
  setMessage("Start buyrug‘i nusxalandi. Uni @Playingshop_bot chatiga yuboring.");
 }catch{
  $("startCommand").textContent="Nusxalash imkoni bo‘lmadi. Buyruqni qo‘lda yuboring: "+command;
  setMessage("Bot chatiga yuqoridagi /start buyrug‘ini yuboring.");
 }
});
$("sendCode").addEventListener("click",async()=>{
 const email=$("email").value.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setMessage("Email manzilini to‘g‘ri kiriting.",true);return;}
 try{const d=await request("send-otp","POST",{email,purpose:mode});showCode(email);cooldown(d.retryAfter||60);setMessage("Emailingizga 6 xonali kod yuborildi.");}
 catch(e){setMessage(e.message,true);}
});
$("verify").addEventListener("click",async()=>{
 const code=codeValue();
 if(!identifier||code.length!==6){setMessage("6 xonali kodni to‘liq kiriting.",true);return;}
 $("verify").disabled=true;
 try{await request("verify-otp","POST",{identifier,code});stopPolling();setMessage("Tasdiqlandi. Do‘konga yo‘naltirilmoqda…");location.href="/?auth=success";}
 catch(e){setMessage(e.message,true);}
 finally{$("verify").disabled=false;}
});
$("restart").addEventListener("click",()=>{stopPolling();telegramToken="";identifier="";$("telegramPanel").hidden=false;$("telegramChoices").hidden=false;$("botLink").hidden=true;$("copyStartCommand").hidden=true;$("startCommand").hidden=true;$("codePanel").hidden=true;if(waitTimer){clearInterval(waitTimer);waitTimer=null;}codeInputs.forEach(el=>el.value="");setMessage("Telegram usulini tanlang.");});
$("google").addEventListener("click",()=>{location.href="/api/auth?action=google-start&intent="+mode;});
const initialEmail=new URLSearchParams(location.search).get("email");if(initialEmail&&initialEmail.length<=254) $("email").value=initialEmail;
$("copyCode").addEventListener("click",async()=>{const code=codeValue();if(code.length!==6){setMessage("Avval 6 xonali kodni kiriting.",true);return;}try{await navigator.clipboard.writeText(code);setMessage("Tasdiqlash kodi nusxalandi.");}catch{setMessage("Nusxalash imkoni bo‘lmadi. Kodni belgilang va qo‘lda nusxalang.",true);}});
const urlError=new URLSearchParams(location.search).get("error");
if(urlError==="already_registered")setMessage("Bu hisob allaqachon mavjud. Ro‘yxatdan qayta o‘tish shart emas — «Kirish» orqali hisobingizga kiring.",true);
if(urlError==="no_account")setMessage("Bu Google email bilan hisob topilmadi. Avval «Ro‘yxatdan o‘tish» bo‘limidan hisob yarating.",true);
if(urlError==="signup_limit")setMessage("Bugungi yangi hisob yaratish limiti tugadi. Ertaga qayta urinib ko‘ring.",true);
document.title=mode==="register"?"Ro‘yxatdan o‘tish — Orif Store":"Hisobga kirish — Orif Store";
$("heading").textContent=mode==="register"?"Orif Store’da ro‘yxatdan o‘ting":"Orif Store hisobiga kiring";
$("intro").textContent=mode==="register"?"Hisob yaratish uchun Google, Telegram yoki email usulini tanlang. Telegram orqali ro‘yxatdan o‘tishda ma’lumotlaringiz botda bosqichma-bosqich olinadi.":"Google, Telegram yoki email orqali hisobingizga kiring.";
$("switchLink").href=mode==="register"?"/login":"/register";
$("switchLink").textContent=mode==="register"?"Hisobingiz bormi? Kirish":"Hisobingiz yo‘qmi? Ro‘yxatdan o‘tish";
})();