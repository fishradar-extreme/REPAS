const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
const pinOk=p=>typeof p==='string'&&/^[0-9]{4,12}$/.test(p);
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
async function mac(env,message){const key=await crypto.subtle.importKey('raw',enc.encode(env.ADMIN_CODE_HASH),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,enc.encode(message)));}
const pinMac=(env,salt,pin)=>mac(env,'repas-pin-v1:'+salt+':'+pin);
const sessionMac=(env,salt,prefix)=>mac(env,'repas-admin-session-v1:'+salt+':'+prefix);
const now=()=>Math.floor(Date.now()/1000);
async function mint(env,salt){const prefix='ad091001'+(now()+8*3600).toString(16).padStart(8,'0')+random().slice(0,16);return prefix+(await sessionMac(env,salt,prefix)).slice(0,32);}
export async function isPinSession(env,token){if(!/^ad091001[a-f0-9]{56}$/.test(token)||parseInt(token.slice(8,16),16)<=now()||parseInt(token.slice(8,16),16)>now()+8*3600)return false;const row=await env.DB.prepare('SELECT salt FROM admin_pin WHERE id=1').first();return !!row&&equal(token.slice(32),(await sessionMac(env,row.salt,token.slice(0,32))).slice(0,32));}
export async function pinRoute(path,req,env,admin,team,reply,input){
 if(req.method!=='POST')return reply(405,{error:'method'});
 if(path==='/v2/admin/pin'&&!admin)return reply(403,{error:'admin_required'});
 if(path==='/v2/admin/login'&&!team)return reply(403,{error:'team_required'});
 let body;try{body=await input(req);}catch{return reply(400,{error:'invalid_body'});}
 if(!body||Object.keys(body).length!==1||!pinOk(body.pin))return reply(400,{error:'invalid_pin'});
 if(path==='/v2/admin/pin'){
  const salt=random(),verifier=await pinMac(env,salt,body.pin);
  await env.DB.prepare('INSERT INTO admin_pin(id,salt,verifier) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET salt=excluded.salt,verifier=excluded.verifier').bind(salt,verifier).run();
  return reply(200,{token:await mint(env,salt)});
 }
 // A single atomic shared budget: 5 attempts per 15-minute window, not per browser/IP.
 const t=now();const reservation=await env.DB.prepare('INSERT INTO admin_pin_attempts(id,started,attempts) VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET started=CASE WHEN started<=? THEN excluded.started ELSE started END,attempts=CASE WHEN started<=? THEN 1 ELSE attempts+1 END WHERE started<=? OR attempts<5 RETURNING attempts').bind(t,t-900,t-900,t-900).first();
 if(!reservation)return reply(429,{error:'too_many_attempts'});
 const row=await env.DB.prepare('SELECT salt,verifier FROM admin_pin WHERE id=1').first();
 if(!row||!equal(row.verifier,await pinMac(env,row.salt,body.pin)))return reply(403,{error:'invalid_pin'});
 return reply(200,{token:await mint(env,row.salt)});
}
