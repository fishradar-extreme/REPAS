import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker,{hash,sealPlanning} from './worker.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;');db.exec(readFileSync('schema.sql','utf8'));
const DB={prepare(sql){const stmt=db.prepare(sql);function bind(...args){return {all:async()=>({results:stmt.all(...args)}),first:async()=>stmt.get(...args),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}}),execute:()=>({meta:{changes:Number(stmt.run(...args).changes)}})};}return {...bind(),bind};},async batch(statements){db.exec('BEGIN');try{const result=statements.map(x=>x.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
const team='a'.repeat(64),admin='c'.repeat(64),env={DB,PRODUCTION_ONLY:'yes',PRODUCTION_ORIGIN:'https://repas-api.repas-cloud.workers.dev',PROFILE_ENCRYPTION_KEY:'b'.repeat(64),TEAM_INVITATION_HASH:await hash(team),ADMIN_CODE_HASH:await hash(admin)};
let state=JSON.parse(readFileSync('demo.json','utf8'));db.prepare('INSERT INTO planning(id,encrypted_data,revision,mutation_id) VALUES(1,?,0,?)').run(await sealPlanning(state,env),'seed');for(const p of state.participants)db.prepare('INSERT INTO members(id,display_name,token_hash) VALUES(?,?,?)').run(p.id,p.name,p.id);
let count=0;
async function call(path,method='GET',token=null,data=undefined,host='https://repas-api.repas-cloud.workers.dev'){let headers={};if(token)headers.Authorization='Bearer '+token;if(data!==undefined)headers['Content-Type']='application/json';const r=await worker.fetch(new Request(host+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}),env);return [r.status,await r.json()];}
async function check(label,promise,status,fn=()=>{}){const [actual,data]=await promise;assert.equal(actual,status,label+': '+JSON.stringify(data));fn(data);console.log('PASS '+label);count++;return data;}
db.exec(readFileSync('pin_schema.sql','utf8'));
await check('pin setup forbidden to team',call('/v2/admin/pin','POST',team,{pin:'5938'}),403);
await check('pin setup anonymous denied',call('/v2/admin/pin','POST',null,{pin:'5938'}),401);
await check('invalid pin rejected',call('/v2/admin/pin','POST',admin,{pin:'123'}),400);
const first=await check('initial pin setup',call('/v2/admin/pin','POST',admin,{pin:'5938'}),200);
assert.equal(first.token.length,64);assert.notEqual(db.prepare('SELECT verifier FROM admin_pin').get().verifier,'5938');
await check('pin session admin',call('/v2/admin/check','GET',first.token),200);
await check('pin login anonymous refused',call('/v2/admin/login','POST',null,{pin:'5938'}),401);
await check('wrong pin rejected',call('/v2/admin/login','POST',team,{pin:'5939'}),403);
const login=await check('correct pin login',call('/v2/admin/login','POST',team,{pin:'5938'}),200);
await check('session reads planning',call('/v2/planning','GET',login.token),200);
await check('session changes planning',call('/v2/planning','PUT',login.token,{revision:0,state}),200);
await check('forged session rejected',call('/v2/admin/check','GET',login.token.slice(0,-1)+(login.token.endsWith('0')?'1':'0')),401);
const changed=await check('pin changed by admin',call('/v2/admin/pin','POST',login.token,{pin:'8472'}),200);
await check('old session revoked',call('/v2/admin/check','GET',login.token),401);
await check('new session valid',call('/v2/admin/check','GET',changed.token),200);
await check('old pin rejected',call('/v2/admin/login','POST',team,{pin:'5938'}),403);
await check('new pin accepted',call('/v2/admin/login','POST',team,{pin:'8472'}),200);
await check('fifth attempt',call('/v2/admin/login','POST',team,{pin:'0000'}),403);
await check('global limit enforced',call('/v2/admin/login','POST',team,{pin:'8472'}),429);
await check('recovery remains valid',call('/v2/admin/check','GET',admin),200);
db.prepare('UPDATE admin_pin_attempts SET started=started-901').run();
const renewed=await check('budget resets after window',call('/v2/admin/login','POST',team,{pin:'8472'}),200);
const originalNow=Date.now;try{Date.now=()=>originalNow()+9*3600*1000;await check('session expires',call('/v2/admin/check','GET',renewed.token),401);}finally{Date.now=originalNow;}
console.log('PASS '+count+' tests PIN (SQLite simulation)');db.close();
