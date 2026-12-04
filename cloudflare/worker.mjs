import foodWorker from './food_worker.mjs';
import {isPinSession,pinRoute} from './pin_auth.mjs';
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
export const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const key=env=>crypto.subtle.importKey('raw',unhex(env.PROFILE_ENCRYPTION_KEY),'AES-GCM',false,['encrypt','decrypt']);
export async function sealPlanning(state,env){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('REPAS-PLANNING-V2')},await key(env),enc.encode(JSON.stringify(state)));return 'v2.'+hex(iv)+'.'+hex(data);}
async function openPlanning(value,env){if(!/^v2\.[a-f0-9]{24}\.[a-f0-9]{32,}$/.test(value))throw Error('cipher');const [,iv,data]=value.split('.');return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:enc.encode('REPAS-PLANNING-V2')},await key(env),unhex(data))));}
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x,max=200)=>typeof x==='string'&&x.length<=max&&!/[\x00-\x1f]/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const only=(x,keys)=>obj(x)&&Object.keys(x).every(k=>keys.includes(k));
const uniq=a=>new Set(a.map(x=>x.id)).size===a.length;
const rows=(a,fn,max=2000)=>Array.isArray(a)&&a.length<=max&&a.every(fn)&&uniq(a);
function validate(s){
 if(!only(s,['startDate','splitMeals','participants','absences','closures','specialEvents','overrides','dessertOverrides'])||!date(s.startDate)||typeof s.splitMeals!=='boolean')return false;
 if(!rows(s.participants,p=>only(p,['id','name','color'])&&id(p.id)&&text(p.name)&&p.name.trim()&&typeof p.color==='string'&&/^#[a-f0-9]{6}$/i.test(p.color),100))return false;
 const ids=new Set(s.participants.map(p=>p.id));
 if(!rows(s.absences,a=>only(a,['id','personId','startDate','endDate','reason'])&&id(a.id)&&ids.has(a.personId)&&date(a.startDate)&&date(a.endDate)&&a.startDate<=a.endDate&&text(a.reason,500)))return false;
 if(!rows(s.closures,a=>only(a,['id','startDate','endDate','reason'])&&id(a.id)&&date(a.startDate)&&date(a.endDate)&&a.startDate<=a.endDate&&text(a.reason,500)))return false;
 if(!rows(s.specialEvents,a=>only(a,['id','date','title','pauseRotation','icon'])&&id(a.id)&&date(a.date)&&text(a.title,500)&&typeof a.pauseRotation==='boolean'&&(!Object.hasOwn(a,'icon')||(text(a.icon,128)&&!/[<>&]/.test(a.icon)))))return false;
 return [s.overrides,s.dessertOverrides].every(m=>obj(m)&&Object.keys(m).length<=2000&&Object.entries(m).every(([d,p])=>date(d)&&ids.has(p)));
}
async function input(req){if(!(req.headers.get('content-type')||'').startsWith('application/json')||!req.body)throw Error('body');const reader=req.body.getReader(), chunks=[];let n=0;while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>300000){await reader.cancel();throw Error('size');}chunks.push(value);}const all=new Uint8Array(n);let i=0;for(const c of chunks){all.set(c,i);i+=c.length;}return JSON.parse(dec.decode(all));}
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname,origin=req.headers.get('Origin');
 const h={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
 const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:h});
 // Production is restricted to the exact HTTPS hostname.
 if(env.PRODUCTION_ONLY!=='yes'||url.origin!==env.PRODUCTION_ORIGIN||url.protocol!=='https:'||!/^https:\/\/repas-api\.repas-cloud\.workers\.dev$/.test(env.PRODUCTION_ORIGIN||''))return reply(403,{error:'production_only'});
 if(origin&&origin!==url.origin)return reply(403,{error:'origin'});
 if(req.method==='OPTIONS')return reply(405,{error:'method'});
 try{
 if(!env.DB||![env.PROFILE_ENCRYPTION_KEY,env.TEAM_INVITATION_HASH,env.ADMIN_CODE_HASH].every(validHash))return reply(503,{error:'not_ready'});
 if(path==='/health'&&req.method==='GET'){const row=await env.DB.prepare('SELECT revision FROM planning WHERE id=1').first();return reply(row?200:503,{status:row?'ok':'not_ready',version:'2.0.0',demo:false});}
 if(path.startsWith('/v1/'))return foodWorker.fetch(req,env);
 const auth=req.headers.get('Authorization')||'';if(!/^Bearer [a-f0-9]{64}$/.test(auth))return reply(401,{error:'unauthorized'});
 const token=auth.slice(7),digest=await hash(token),team=digest===env.TEAM_INVITATION_HASH,admin=digest===env.ADMIN_CODE_HASH||(!team&&await isPinSession(env,token));
 const absenceWrite=path==='/v2/absences'&&req.method==='PUT';
 let member=null;
 if(absenceWrite&&!admin){
  if(team)return reply(403,{error:'identity_required'});
  member=await env.DB.prepare('SELECT m.id FROM device_sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.team_hash=? AND m.active=1').bind(digest,env.TEAM_INVITATION_HASH).first();
  if(!member)return reply(401,{error:'unauthorized'});
 }
 if(!admin&&!team&&!member)return reply(401,{error:'unauthorized'});
 if(['/v2/admin/login','/v2/admin/pin'].includes(path))return await pinRoute(path,req,env,admin,team,reply,input);
 if(path==='/v2/admin/check'&&req.method==='GET')return admin?reply(200,{admin:true}):reply(403,{error:'admin_required'});
 if(!['/v2/planning','/v2/absences'].includes(path))return reply(404,{error:'not_found'});
 if(path==='/v2/planning'&&req.method==='PUT'&&!admin)return reply(403,{error:'admin_required'});
 const row=await env.DB.prepare('SELECT encrypted_data,revision FROM planning WHERE id=1').first();if(!row)return reply(503,{error:'not_initialized'});
 const current=await openPlanning(row.encrypted_data,env);
 if(path==='/v2/planning'&&req.method==='GET')return reply(200,{state:current,revision:row.revision});
 if(req.method!=='PUT')return reply(405,{error:'method'});
 let data;try{data=await input(req);}catch{return reply(400,{error:'invalid_body'});}
 if(!obj(data)||!Number.isSafeInteger(data.revision)||data.revision<0)return reply(400,{error:'invalid_revision'});
 if(data.revision!==row.revision)return reply(409,{error:'conflict'});
 let next;if(path==='/v2/absences'){if(!only(data,['revision','absences']))return reply(400,{error:'invalid_body'});next={...current,absences:data.absences};}
 else{if(!only(data,['revision','state']))return reply(400,{error:'invalid_body'});next=data.state;}
 if(!validate(next))return reply(400,{error:'invalid_state'});
 if(member){
  const others=xs=>xs.filter(a=>a.personId!==member.id).map(a=>[a.id,a.personId,a.startDate,a.endDate,a.reason]);
  if(JSON.stringify(others(current.absences))!==JSON.stringify(others(next.absences)))return reply(403,{error:'own_absences_only'});
 }
 const mutation=random(),cipher=await sealPlanning(next,env);
 const update=env.DB.prepare('UPDATE planning SET encrypted_data=?,revision=revision+1,mutation_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=1 AND revision=?').bind(cipher,mutation,row.revision);
 let changes;
 if(path==='/v2/planning'){
  // D1 batch is atomic; guards ensure losing CAS never changes roster.
  const roster=JSON.stringify(next.participants.map(p=>({id:p.id,name:p.name,token:random()})));
  const upsert=env.DB.prepare(`INSERT INTO members(id,display_name,token_hash,active) SELECT json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.token'),1 FROM json_each(?) WHERE EXISTS(SELECT 1 FROM planning WHERE id=1 AND mutation_id=?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name,active=1`).bind(roster,mutation);
  const revoke=env.DB.prepare(`DELETE FROM device_sessions WHERE member_id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND EXISTS(SELECT 1 FROM planning WHERE id=1 AND mutation_id=?)`).bind(roster,mutation);
  const deactivate=env.DB.prepare(`UPDATE members SET active=0 WHERE id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND EXISTS(SELECT 1 FROM planning WHERE id=1 AND mutation_id=?)`).bind(roster,mutation);
  const result=await env.DB.batch([update,upsert,revoke,deactivate]);changes=result[0].meta.changes;
  }else if(member){
  changes=(await env.DB.prepare('UPDATE planning SET encrypted_data=?,revision=revision+1,mutation_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM device_sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.team_hash=? AND m.id=? AND m.active=1)').bind(cipher,mutation,row.revision,digest,env.TEAM_INVITATION_HASH,member.id).run()).meta.changes;
 }else changes=(await update.run()).meta.changes;
 return changes===1?reply(200,{ok:true,revision:row.revision+1}):reply(409,{error:'conflict'});
 }catch{return reply(500,{error:'internal_error'});}
}};
