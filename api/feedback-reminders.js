const env=k=>process.env[k]||"";
async function redis(...command){
 const url=env("UPSTASH_REDIS_REST_URL")||env("KV_REST_API_URL"),token=env("UPSTASH_REDIS_REST_TOKEN")||env("KV_REST_API_TOKEN");
 if(!url||!token)throw new Error("Redis is not configured");
 const response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(command)});
 if(!response.ok)throw new Error("Redis request failed");const data=await response.json();if(data.error)throw new Error("Redis operation failed");return data.result;
}
export default async function handler(req,res){
 try{
  if(req.method!=="GET"){res.statusCode=405;return res.end("Method not allowed")}
  const secret=String(req.headers.authorization||"").replace(/^Bearer\\s+/i,"");
  if(!env("CRON_SECRET")||secret!==env("CRON_SECRET")){res.statusCode=401;return res.end("Unauthorized")}
  if(!env("BOT_TOKEN")){res.statusCode=503;return res.end("Bot is not configured")}
  let cursor="0",keys=[],guard=0;
  do{const scan=await redis("SCAN",cursor,"MATCH","orif:user:telegram:*","COUNT","100");cursor=String(scan?.[0]||"0");keys.push(...(scan?.[1]||[]));guard++}while(cursor!=="0"&&guard<20);
  let sent=0,failed=0,skipped=0;const now=Date.now();
  for(const key of [...new Set(keys)].slice(0,500)){
   const raw=await redis("GET",key);if(!raw){skipped++;continue}
   let user;try{user=JSON.parse(raw)}catch{skipped++;continue}
   if(user.profile?.feedbackReminders!==true){skipped++;continue}
   const last=Date.parse(user.profile.lastFeedbackReminderAt||"")||0;
   if(now-last<48*60*60*1000){skipped++;continue}
   const chat=key.slice("orif:user:telegram:".length);
   try{
    const response=await fetch("https://api.telegram.org/bot"+env("BOT_TOKEN")+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,text:"Orif Store’dan qisqa savol: xizmatimizni qanday baholaysiz? ⭐\\nBaholash uchun /feedback buyrug‘ini bosing. Xabarlarni to‘xtatish: /feedback_off",disable_web_page_preview:true})});
    const result=await response.json();if(!response.ok||!result.ok){failed++;continue}
    user.profile.lastFeedbackReminderAt=new Date(now).toISOString();await redis("SET",key,JSON.stringify(user));sent++;
   }catch{failed++}
  }
  res.statusCode=200;res.setHeader("Content-Type","application/json");return res.end(JSON.stringify({ok:true,sent,failed,skipped}));
 }catch(error){console.error("Feedback reminder cron:",error.message);res.statusCode=500;return res.end("Cron failed")}
}
