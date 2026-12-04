// REPAS Cloud V1.1 - invitation commune, sessions individuelles. Aucun secret dans ce fichier.

const FIELDS = ['allergies','intolerances','dislikes','diet'];
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2,'0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g), x => parseInt(x,16));
const isKey = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const digest = async s => hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function key(env) { return crypto.subtle.importKey('raw',unhex(env.PROFILE_ENCRYPTION_KEY),'AES-GCM',false,['encrypt','decrypt']); }
async function seal(value,id,env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('REPAS-V1:'+id)},await key(env),enc.encode(JSON.stringify(value)));
  return 'v1.'+hex(iv)+'.'+hex(data);
}
async function unseal(value,id,env) {
  if(value === null) return null;
  if(!/^v1\.[a-f0-9]{24}\.[a-f0-9]{32,}$/.test(value)) throw Error('cipher');
  const [,iv,data] = value.split('.');
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:enc.encode('REPAS-V1:'+id)},await key(env),unhex(data))));
}
async function body(req) {
  if(!(req.headers.get('content-type')||'').toLowerCase().startsWith('application/json')) throw Error('input');
  if(!req.body) throw Error('input');
  const reader=req.body.getReader(); let total=0, pieces=[];
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>16384){await reader.cancel();throw Error('input');}pieces.push(value);}
  const bytes=new Uint8Array(total);let offset=0;for(const p of pieces){bytes.set(p,offset);offset+=p.length;}
  return JSON.parse(dec.decode(bytes));
}
export default {
 async fetch(req,env){
  const origin=req.headers.get('Origin');
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};

  const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers});
  if(origin&&origin!==env.PRODUCTION_ORIGIN)return reply(403,{error:'origin_not_allowed'});
  const url=new URL(req.url), path=url.pathname;
  if(req.method==='OPTIONS'){
   if(!origin)return reply(400,{error:'origin_required'});
   return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Max-Age':'600'}});
  }
  try{
   if(path==='/health'&&req.method==='GET'){
    if(!env.DB||!isKey(env.PROFILE_ENCRYPTION_KEY)||!isKey(env.TEAM_INVITATION_HASH))return reply(503,{status:'not_ready'});
    await env.DB.prepare('SELECT id, token_hash FROM members LIMIT 0').all();
    await env.DB.prepare('SELECT member_id, encrypted_data, revision FROM food_profiles LIMIT 0').all();
    await env.DB.prepare('SELECT token_hash, member_id, team_hash FROM device_sessions LIMIT 0').all();
    return reply(200,{status:'ok',version:'1.1.0'});
   }
   if(!env.DB||!isKey(env.PROFILE_ENCRYPTION_KEY)||!isKey(env.TEAM_INVITATION_HASH))return reply(503,{error:'not_ready'});
   const auth=req.headers.get('Authorization')||'';
   if(!/^Bearer [a-f0-9]{64}$/.test(auth))return reply(401,{error:'unauthorized'});
   const hash=await digest(auth.slice(7));
   if(path==='/v1/team' || path==='/v1/activate') {
    if(hash!==env.TEAM_INVITATION_HASH)return reply(401,{error:'unauthorized'});
    if(path==='/v1/team'&&req.method==='GET'){
     const {results}=await env.DB.prepare('SELECT id, display_name FROM members WHERE active=1 ORDER BY display_name').all();
     return reply(200,{members:results});
    }
    if(path==='/v1/activate'&&req.method==='POST'){
     let input;try{input=await body(req);}catch{return reply(400,{error:'invalid_body'});}
     if(!input||typeof input.member_id!=='string'||input.member_id.length>200||Object.keys(input).length!==1)return reply(400,{error:'invalid_member'});
     const token=hex(crypto.getRandomValues(new Uint8Array(32)));
     const sessionHash=await digest(token);
     const result=await env.DB.prepare(`INSERT INTO device_sessions(token_hash,member_id,team_hash)
       SELECT ?,id,? FROM members WHERE id=? AND active=1`).bind(sessionHash,env.TEAM_INVITATION_HASH,input.member_id).run();
     if(result.meta.changes!==1)return reply(404,{error:'member_unavailable'});
     return reply(201,{token,member_id:input.member_id});
    }
    return reply(405,{error:'method_not_allowed'});
   }
   const member=await env.DB.prepare(`SELECT m.id,m.display_name FROM device_sessions s JOIN members m ON m.id=s.member_id
     WHERE s.token_hash=? AND s.team_hash=? AND m.active=1`).bind(hash,env.TEAM_INVITATION_HASH).first();
   if(!member)return reply(401,{error:'unauthorized'});
   if(path==='/v1/session'&&req.method==='DELETE'){
    await env.DB.prepare('DELETE FROM device_sessions WHERE token_hash=?').bind(hash).run();
    return reply(200,{ok:true});
   }
   if(path==='/v1/me'&&req.method==='GET')return reply(200,{member});
   if(path==='/v1/profiles'&&req.method==='GET'){
    const {results}=await env.DB.prepare('SELECT m.id, m.display_name, p.encrypted_data, COALESCE(p.revision,0) AS revision, p.updated_at FROM members m LEFT JOIN food_profiles p ON p.member_id=m.id WHERE m.active=1 ORDER BY m.display_name').all();
    const profiles=await Promise.all(results.map(async p=>({id:p.id,display_name:p.display_name,revision:p.revision,updated_at:p.updated_at,profile:await unseal(p.encrypted_data,p.id,env)})));
    return reply(200,{me:member.id,profiles});
   }
   if(path==='/v1/me/profile'&&['PUT','DELETE'].includes(req.method)){
    let input;try{input=await body(req);}catch{return reply(400,{error:'invalid_body'});}
    if(!input||typeof input!=='object'||Array.isArray(input)||!Number.isSafeInteger(input.revision)||input.revision<0)return reply(400,{error:'invalid_revision'});
    let data=null;
    if(req.method==='PUT'){
     if(Object.keys(input).some(k=>!['revision','consent',...FIELDS].includes(k))||input.consent!==true||FIELDS.some(k=>typeof input[k]!=='string'||input[k].length>1000)||!FIELDS.some(k=>input[k].trim()))return reply(400,{error:'invalid_profile'});
     data=await seal(Object.fromEntries(FIELDS.map(k=>[k,input[k].trim()])),member.id,env);
    }else if(Object.keys(input).some(k=>k!=='revision'))return reply(400,{error:'invalid_body'});
    // Auth checked again in the write itself; revision prevents lost updates.
    const result=await env.DB.prepare(`INSERT INTO food_profiles(member_id,encrypted_data,revision,updated_at)
      SELECT id, ?, 1, CURRENT_TIMESTAMP FROM members WHERE id=? AND active=1 AND EXISTS(SELECT 1 FROM device_sessions WHERE member_id=members.id AND token_hash=? AND team_hash=?)
      AND (?=0 OR EXISTS(SELECT 1 FROM food_profiles WHERE member_id=?))
      ON CONFLICT(member_id) DO UPDATE SET encrypted_data=excluded.encrypted_data,
      revision=food_profiles.revision+1,updated_at=CURRENT_TIMESTAMP WHERE food_profiles.revision=?`)
      .bind(data,member.id,hash,env.TEAM_INVITATION_HASH,input.revision,member.id,input.revision).run();
    if(result.meta.changes!==1)return reply(409,{error:'conflict_or_revoked'});
    return reply(200,{ok:true,revision:input.revision+1});
   }
   return reply(404,{error:'not_found'});
  }catch{return reply(500,{error:'internal_error'});}
 }
};
