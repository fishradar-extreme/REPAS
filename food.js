(() => {
'use strict';
const $=id=>document.getElementById(id), fields=['allergies','intolerances','dislikes','diet'], labels=['Allergies','Intolérances','N’aime pas','Régime'];
const store='repas_food_invitation_v2', base='https://api.jsonbin.io/v3/b/', encoder=new TextEncoder(), decoder=new TextDecoder();
const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a))), un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
let snapshot=null, cfg=null, key=null, records=new Map(), busy=false, identity="", rememberIdentity=false;
try{snapshot=JSON.parse(sessionStorage.getItem('repas_food_attendance_v1')||'null');}catch(_){}
const binOk=s=>typeof s==='string'&&/^[a-f0-9]{24}$/i.test(s);
if(snapshot&&binOk(snapshot.bin)) $('back').href='index.html?bin='+encodeURIComponent(snapshot.bin)+(snapshot.guest?'&mode=guest':'');
const roster=Array.isArray(snapshot?.roster)?snapshot.roster:[];
function status(s){$('status').textContent=s; $('profile-status').textContent=s;}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function failure(reason,retry=false){const e=new Error(reason);e.retryable=retry;return e;}
function availability(){const n=[...records.values()].filter(r=>r.ok).length;return n+' / '+cfg.slots.length+' fiches accessibles.';}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function parseInvite(raw){
 if(!raw.startsWith('REPAS2.')||raw.length>30000)throw Error('Invitation invalide');
 const c=JSON.parse(decoder.decode(un64(raw.slice(7))));
 if(c.v!==2||!binOk(c.planning)||c.planning!==snapshot?.bin||typeof c.access!=='string'||!c.access||c.access.length>300||un64(c.secret).length!==32||!Array.isArray(c.slots)||!c.slots.length||c.slots.length>100)throw Error('Invitation invalide ou autre planning');
 const ids=new Set(), bins=new Set();for(const p of c.slots){if(typeof p.id!=='string'||!p.id||!binOk(p.bin)||p.bin===c.planning||ids.has(p.id)||bins.has(p.bin))throw Error('Invitation invalide');ids.add(p.id);bins.add(p.bin);}
 return c;
}
function slotFor(id){return cfg.slots.find(p=>p.id===id);}
function identityKey(){return 'repas_food_identity_v1:'+cfg.planning;}
function validIdentity(id){return !!cfg&&typeof id==='string'&&roster.some(p=>p.id===id)&&!!slotFor(id);}
function ownId(){return validIdentity(identity)?identity:'';}
function ownName(){return roster.find(p=>p.id===ownId())?.name||'';}
function showIdentity(){const name=ownName();$('identity-label').textContent=name?'Ma fiche : '+name:'Choisis ton prénom pour modifier ta fiche.';$('editor-identity').textContent=name?'Modification de la fiche de '+name:'';}
function forgetIdentity(){if(cfg){try{localStorage.removeItem(identityKey());}catch(_){}}identity='';rememberIdentity=false;}
function restoreIdentity(raw,remember){identity='';rememberIdentity=false;try{const same=localStorage.getItem(store)===raw;if(remember&&same){const saved=localStorage.getItem(identityKey());if(validIdentity(saved))identity=saved;else localStorage.removeItem(identityKey());}else localStorage.removeItem(identityKey());rememberIdentity=remember;}catch(_){}showIdentity();}
function beginEditor(){if(!ownId())return;$('identity-picker').hidden=true;$('editor').hidden=false;$('edit-status').textContent='';showIdentity();fill();$('editor').scrollIntoView({block:'start'});$('allergies').focus({preventScroll:true});}

const aad=(slot)=>encoder.encode('REPAS-food-v2:'+cfg.planning+':'+slot.id+':'+slot.bin);
async function seal(slot,p){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(slot)},key,encoder.encode(JSON.stringify(p)));return {kind:'repas-food-v2',iv:b64(iv),data:b64(data)};}
async function open(slot,r){if(r?.kind!=='repas-food-v2')throw Error('Format non reconnu');if(r.empty===true&&!r.data&&!r.iv)return null;const p=JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(r.iv),additionalData:aad(slot)},key,un64(r.data))));if(p===null)return null;if(!p||p.id!==slot.id||p.consent!==true||!fields.every(f=>typeof p[f]==='string'&&p[f].length<=500))throw Error('Fiche invalide');return p;}
async function request(slot,method='GET',body){
 if(!slot||slot.bin===cfg.planning)throw Error('Stockage interdit');const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const headers={'X-Access-Key':cfg.access};if(method==='PUT'){headers['Content-Type']='application/json';headers['X-Bin-Versioning']='false';}
 let r;try{r=await fetch(base+slot.bin+(method==='GET'?'/latest':''),{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});}catch(e){throw failure(e.name==='AbortError'?'Délai réseau dépassé':'Échec réseau / CORS',true);}
 if(!r.ok)throw failure('JSONBin HTTP '+r.status,r.status===429||r.status>=500||r.status===408);
 try{return (await r.json()).record;}catch(e){throw failure(e.name==='AbortError'?'Délai réseau dépassé':'Réponse JSON illisible',e.name==='AbortError');}
 }finally{clearTimeout(timer);}
}
async function readSlot(slot){
 let record;for(let attempt=0;attempt<3;attempt++){
  try{record=await request(slot);break;}catch(e){if(!e.retryable||attempt===2)throw e;await sleep(1200*(attempt+1));}
 }
 try{return await open(slot,record);}catch(_){throw failure('Format ou déchiffrement invalide');}
}
async function load(){
 records.clear();const slots=cfg.slots.slice();
 for(let i=0;i<slots.length;i++){
  const slot=slots[i];status('Lecture des fiches : '+(i+1)+' / '+slots.length+'…');
  try{records.set(slot.id,{ok:true,p:await readSlot(slot)});}catch(e){records.set(slot.id,{ok:false,error:e.message});}
  if(i+1<slots.length)await sleep(650);
 }
}
function card(p){const e=node('article','','entry');e.append(node('h3',p.name));const r=records.get(p.id);if(!r?.ok){e.append(node('p','Fiche indisponible : '+(r?.error||'non configurée')+'.'));return e;}if(!r.p){e.append(node('p','Profil non renseigné.'));return e;}fields.forEach((f,i)=>e.append(node('p',labels[i]+' : '+(r.p[f].trim()||'Non renseigné'),i===0?'allergy':'')));return e;}
function render(){ $('team').replaceChildren();$('summary').replaceChildren();$('coverage').textContent='';roster.forEach(p=>$('team').append(card(p)));const fresh=snapshot?.synced===true&&Date.now()-snapshot.at>=0&&Date.now()-snapshot.at<900000&&Array.isArray(snapshot.present);if(!fresh){$('attendance').textContent='Présences non vérifiées : actualiser le planning puis rouvrir cette page.';return;}if(snapshot.closed){$('attendance').textContent='Vendredi fermé selon le planning.';return;} $('attendance').textContent='Vendredi '+snapshot.date+' — '+snapshot.present.length+' présents selon le planning.';let n=0;for(const p of snapshot.present){$('summary').append(card(p));if(records.get(p.id)?.p?.allergies.trim())n++;}$('coverage').textContent=n+' / '+snapshot.present.length+' participants ont renseigné les allergies. Consulter les autres.';}
function fill(){const id=ownId(),r=records.get(id);for(const f of fields)$(f).value=r?.p?.[f]||'';$('consent').checked=false;const ready=!!r?.ok&&!busy;$('save').disabled=!ready;$('remove').disabled=!ready;selectedStatus();}
function selectedStatus(){if(!ownId()){$('profile-availability').textContent='Choisis ton prénom pour modifier ta fiche.';return;}const r=records.get(ownId());$('profile-availability').textContent=r?.ok?'Fiche accessible : publication autorisée après consentement.':'Publication bloquée : '+(r?.error||'fiche indisponible')+'. Utilise Actualiser puis vérifie la fiche.';}
function closeEditor(){ $('editor').hidden=true;$('profile').reset();fill();$('profile-status').textContent='';}
function lock(){$('edit-status').textContent='';identity='';rememberIdentity=false;$('identity-picker').hidden=true;cfg=null;key=null;records.clear();$('private').hidden=true;$('editor').hidden=true;$('login').hidden=false;$('profile').reset();$('invite').value='';$('team').replaceChildren();$('summary').replaceChildren();$('person').replaceChildren();$('coverage').textContent='';$('attendance').textContent='';}
async function run(fn){if(busy)return;busy=true;document.querySelectorAll('button,select').forEach(b=>b.disabled=true);try{await fn();}catch(e){status(e.message||'Opération non confirmée.');}finally{busy=false;document.querySelectorAll('button,select').forEach(b=>b.disabled=false);if(cfg){const ok=!!records.get(ownId())?.ok;$('save').disabled=!ok;$('remove').disabled=!ok;}}}
async function login(raw,remember){if(!crypto.subtle)throw Error('HTTPS ou localhost requis');if(!roster.length)throw Error('Retourne au planning et actualise la liste des participants.');cfg=parseInvite(raw);key=await crypto.subtle.importKey('raw',un64(cfg.secret),{name:'AES-GCM'},false,['encrypt','decrypt']);await load();if(![...records.values()].some(r=>r.ok)){const reason=[...new Set([...records.values()].map(r=>r.error))].join(' ; ');lock();throw Error('Aucune fiche accessible : '+reason+'. Réessaie plus tard.');}$('person').replaceChildren();const placeholder=node('option','Choisir mon prénom');placeholder.value='';$('person').append(placeholder);for(const p of roster.filter(p=>slotFor(p.id))){const o=node('option',p.name);o.value=p.id;$('person').append(o);}if($('person').options.length<2){lock();throw Error('Aucun participant configuré.');}$('person').value='';$('identity-picker').hidden=true;$('editor').hidden=true;restoreIdentity(raw,remember);$('login').hidden=true;$('private').hidden=false;$('invite').value='';if(remember){try{localStorage.setItem(store,raw);}catch(_){rememberIdentity=false;status('Invitation non mémorisée.');}}else{try{localStorage.removeItem(store);}catch(_){}}fill();render();status(availability());}
$('login-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{try{await login($('invite').value.trim(),$('remember').checked);}catch(e){lock();throw e;}});});
$('edit').addEventListener('click',()=>{if(!cfg||busy)return;if(ownId()){beginEditor();return;}$('identity-picker').hidden=false;$('person').value='';$('person').focus();});
$('identity-cancel').addEventListener('click',()=>{$('identity-picker').hidden=true;$('person').value='';$('edit').focus();});
$('identity-confirm').addEventListener('click',()=>{if(!cfg||busy||ownId())return;const id=$('person').value;if(!validIdentity(id)){$('edit-status').textContent='Choisis ton prénom.';return;}const name=roster.find(p=>p.id===id).name;if(!confirm('Confirmer ton prénom : '+name+' ?'))return;identity=id;if(rememberIdentity){try{localStorage.setItem(identityKey(),id);}catch(_){$('edit-status').textContent='Prénom non mémorisé sur cet appareil.';}}$('person').value='';beginEditor();});
$('cancel-edit').addEventListener('click',()=>{closeEditor();$('edit').focus();});
async function write(p){const id=ownId();if(!id||(p!==null&&p.id!==id))throw Error('Modification limitée à ta fiche.');const slot=slotFor(id);if(!records.get(id)?.ok)throw Error('Fiche indisponible : actualiser avant modification.');const previous=records.get(id).p;const latest=await open(slot,await request(slot));if(JSON.stringify(previous)!==JSON.stringify(latest)){records.set(id,{ok:true,p:latest});fill();render();throw Error('Fiche modifiée ailleurs : vérifie puis réessaie.');}await request(slot,'PUT',await seal(slot,p));const confirmed=await open(slot,await request(slot));if(JSON.stringify(confirmed)!==JSON.stringify(p))throw Error('Écriture non confirmée : actualiser.');records.set(id,{ok:true,p:confirmed});fill();render();status(p?'Fiche publiée.':'Fiche retirée de la version active.');}
$('profile').addEventListener('submit',async e=>{e.preventDefault();if(!ownId()||!$('consent').checked||busy||$('editor').hidden)return;let published=false;await run(async()=>{const p={id:ownId(),consent:true,updated:new Date().toISOString()};fields.forEach(f=>p[f]=$(f).value.trim());if(!fields.some(f=>p[f]))throw Error('Renseigne au moins un champ.');if(!confirm('Publier la fiche pour '+ownName()+' ?'))return;await write(p);closeEditor();$('edit-status').textContent='Fiche publiée et vérifiée.';published=true;});if(published)$('edit').focus();});
$('remove').addEventListener('click',()=>{if(ownId()&&!busy&&!$('editor').hidden&&confirm('Retirer ta fiche ?'))run(async()=>{await write(null);closeEditor();$('edit-status').textContent='Fiche retirée de la version active.';});});$('refresh').addEventListener('click',()=>run(async()=>{await load();fill();render();status('Actualisation terminée. '+availability());}));$('logout').addEventListener('click',()=>{forgetIdentity();try{localStorage.removeItem(store);}catch(_){}lock();status('Invitation oubliée sur cet appareil.');});
$('roster').addEventListener('click',()=>{if(!binOk(snapshot?.bin)||!roster.length||!snapshot.synced||Date.now()-snapshot.at<0||Date.now()-snapshot.at>=900000){status('Retourne au planning et actualise depuis le Cloud avant export.');return;}const url=URL.createObjectURL(new Blob([JSON.stringify({planning:snapshot.bin,participants:roster},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='repas-participants.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);});
window.addEventListener('pagehide',lock);window.addEventListener('pageshow',e=>{if(e.persisted){lock();resume();}});
if(!snapshot?.synced||!roster.length){status('Planning non vérifié : retourne au planning, actualise depuis le Cloud, puis rouvre cette page.');}
function resume(){try{const saved=localStorage.getItem(store);if(saved){$('login').hidden=true;status('Vérification des fiches de l’équipe…');run(async()=>{try{await login(saved,true);}catch(e){lock();throw e;}});return;}}catch(_){}$('login').hidden=false;}
resume();
})();
