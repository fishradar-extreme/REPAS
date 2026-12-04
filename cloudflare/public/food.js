(() => {
'use strict';
const API=location.origin;
const $=id=>document.getElementById(id), fields=['allergies','intolerances','dislikes','diet'], labels=['Allergies','Intolérances','N’aime pas','Régime'];
let snapshot=null;try{snapshot=JSON.parse(sessionStorage.getItem('repas_food_attendance_v1')||'null');}catch(_){}
$('back').href='index.html?mode=guest';
const inviteKey='repas_v2_prod_team', deviceKey='repas_v2_prod_device';
let group=null,token=null,me=null,members=[],records=new Map(),busy=false;
const status=s=>{$('status').textContent=s;$('profile-status').textContent=s;};
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function parse(raw){if(!/^[a-f0-9]{64}$/.test(raw))throw Error('Ouvre le lien invité REPAS.');return {token:raw};}
function saved(k){try{return localStorage.getItem(k);}catch(_){return null;}}
function save(k,v){try{localStorage.setItem(k,v);return true;}catch(_){return false;}}
function forget(k){try{localStorage.removeItem(k);}catch(_){}}
async function request(path,bearer,method='GET',data){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const h={Authorization:'Bearer '+bearer};if(data!==undefined)h['Content-Type']='application/json';
 const r=await fetch(API+path,{method,headers:h,body:data===undefined?undefined:JSON.stringify(data),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
 let b;try{b=await r.json();}catch(_){throw Error('Réponse serveur illisible.');}
 if(!r.ok){const e=Error(r.status===401?'Accès non autorisé.':r.status===409?'Fiche modifiée ailleurs : actualise avant de réessayer.':'Service indisponible (HTTP '+r.status+').');e.code=r.status;throw e;}return b;
 }finally{clearTimeout(timer);}
}
function own(){return records.get(me);}
function name(){return own()?.display_name||'';}
function fieldValue(profile,f){const v=profile?.[f];return typeof v==='string'?v.trim():'';}
function hasDetails(r){return fields.some(f=>fieldValue(r?.profile,f));}
function card(p){const r=records.get(p.id);if(!hasDetails(r))return null;const e=node('article','','entry');e.append(node('h3',p.name||p.display_name||r.display_name));fields.forEach((f,i)=>{const v=fieldValue(r.profile,f);if(v)e.append(node('p',labels[i]+' : '+v,i===0?'allergy':''));});return e;}
function appendCard(target,p){const e=card(p);if(!e)return false;target.append(e);return true;}
function render(){
 const team=$('team'),summary=$('summary');team.replaceChildren();summary.replaceChildren();$('coverage').textContent='';
 let shown=0;for(const p of records.values())if(appendCard(team,p))shown++;
 if(!shown)team.append(node('p','Aucune préférence alimentaire renseignée.'));
 else if(shown<records.size)team.append(node('p',(records.size-shown)+' fiche(s) sans information renseignée.'));
 const fresh=snapshot?.synced===true&&Date.now()-snapshot.at>=0&&Date.now()-snapshot.at<900000&&Array.isArray(snapshot.present);
 if(!fresh){$('attendance').textContent='Présences non vérifiées : actualise le planning puis rouvre cette page.';return;}
 if(snapshot.closed){$('attendance').textContent='Vendredi fermé selon le planning.';return;}
 $('attendance').textContent='Vendredi '+snapshot.date+' — '+snapshot.present.length+' présents selon le planning.';
 let n=0,displayed=0;for(const p of snapshot.present){if(appendCard(summary,p))displayed++;if(fieldValue(records.get(p.id)?.profile,'allergies'))n++;}
 if(!displayed)summary.append(node('p','Aucune préférence renseignée pour les participants présents.'));
 $('coverage').textContent=n+' / '+snapshot.present.length+' participants ont renseigné les allergies. Confirmer auprès des autres.';
}
function fill(){const r=own();for(const f of fields)$(f).value=r?.profile?.[f]||'';$('consent').checked=false;$('identity-label').textContent=name()?'Ma fiche : '+name():'Sélectionne ton prénom.';$('editor-identity').textContent='Modification de la fiche de '+name();$('profile-availability').textContent=r?'Fiche accessible.':'Fiche indisponible : actualise.';}
function close(){ $('editor').hidden=true;$('profile').reset();fill();$('profile-status').textContent='';}
function buttons(){document.querySelectorAll('button,select').forEach(b=>b.disabled=busy);$('edit').disabled=busy||!own();$('save').disabled=busy||!own();$('remove').disabled=busy||!own();$('refresh').disabled=busy||!token;}
async function run(fn){if(busy)return;busy=true;buttons();try{await fn();}catch(e){status(e.message||'Opération non confirmée.');}finally{busy=false;buttons();}}
async function load(){const b=await request('/v1/profiles',token);if(!Array.isArray(b.profiles)||!b.profiles.some(p=>p.id===b.me))throw Error('Réponse profils invalide.');me=b.me;records=new Map(b.profiles.map(p=>[p.id,p]));$('private').hidden=false;$('login').hidden=true;$('identity-picker').hidden=true;$('editor').hidden=true;fill();render();status(records.size+' / '+records.size+' fiches accessibles.');}
async function choose(){const b=await request('/v1/team',group.token);if(!Array.isArray(b.members)||!b.members.length)throw Error('Aucun collègue configuré.');members=b.members;records.clear();me=null;token=null;$('team').replaceChildren();$('summary').replaceChildren();$('attendance').textContent='Choisis ton prénom pour accéder aux profils.';$('coverage').textContent='';$('identity-label').textContent='Première utilisation sur cet appareil.';$('private').hidden=false;$('login').hidden=true;$('identity-picker').hidden=false;$('editor').hidden=true;$('person').replaceChildren();const ph=node('option','Choisir mon prénom');ph.value='';$('person').append(ph);for(const p of members){const o=node('option',p.display_name);o.value=p.id;$('person').append(o);}status('Choisis ton prénom une seule fois.');}
async function login(raw,remember){const previous=saved(inviteKey);group=parse(raw);if(previous!==raw)forget(deviceKey);if(remember)save(inviteKey,raw);else{forget(inviteKey);forget(deviceKey);}token=remember?saved(deviceKey):null;if(token&&/^[a-f0-9]{64}$/.test(token)){try{await load();return;}catch(e){if(e.code!==401)throw e;forget(deviceKey);}}await choose();}
$('login-form').addEventListener('submit',e=>{e.preventDefault();run(()=>login($('invite').value.trim(),$('remember').checked));});
$('identity-confirm').addEventListener('click',()=>run(async()=>{if(token)return;const id=$('person').value,p=members.find(x=>x.id===id);if(!p)throw Error('Choisis ton prénom.');if(!confirm('Confirmer ton prénom : '+p.display_name+' ?'))return;const b=await request('/v1/activate',group.token,'POST',{member_id:id});if(b.member_id!==id||!/^[a-f0-9]{64}$/.test(b.token))throw Error('Activation non confirmée.');token=b.token;if(saved(inviteKey))save(deviceKey,token);await load();}));
$('identity-cancel').addEventListener('click',()=>{$('private').hidden=true;$('login').hidden=false;});
$('edit').addEventListener('click',()=>{if(busy||!own())return;fill();$('editor').hidden=false;$('edit-status').textContent='';$('editor').scrollIntoView({block:'start'});});
$('cancel-edit').addEventListener('click',close);
async function write(method,p){if(!own())throw Error('Fiche inaccessible.');const id=me,revision=own().revision;const b=await request('/v1/me/profile',token,method,{revision,...p});if(b.ok!==true||b.revision!==revision+1)throw Error('Écriture non confirmée : actualise.');const result=await request('/v1/profiles',token);const record=result.profiles?.find(x=>x.id===id);if(result.me!==id||!record||record.revision!==b.revision||(method==='DELETE'?record.profile!==null:fields.some(f=>record.profile?.[f]!==p[f])))throw Error('Vérification non confirmée : actualise.');records=new Map(result.profiles.map(x=>[x.id,x]));render();close();$('edit-status').textContent=method==='PUT'?'Fiche publiée et vérifiée.':'Fiche retirée.';status($('edit-status').textContent);}
$('profile').addEventListener('submit',e=>{e.preventDefault();if(busy||!own()||$('editor').hidden||!$('consent').checked)return;run(async()=>{const p={consent:true};for(const f of fields)p[f]=$(f).value.trim();if(!fields.some(f=>p[f]))throw Error('Renseigne au moins un champ.');if(confirm('Publier ta fiche ?'))await write('PUT',p);});});
$('remove').addEventListener('click',()=>{if(!busy&&own()&&!$('editor').hidden&&confirm('Retirer ta fiche ?'))run(()=>write('DELETE',{}));});
$('refresh').addEventListener('click',()=>{if(!busy&&token&&($('editor').hidden||confirm('Actualiser et abandonner la saisie non enregistrée ?')))run(load);});
$('logout').addEventListener('click',()=>run(async()=>{if(!confirm('Oublier l’accès sur cet appareil ?'))return;let revoked=true;if(token){try{await request('/v1/session',token,'DELETE');}catch(_){revoked=false;}}forget(inviteKey);forget(deviceKey);token=null;me=null;group=null;records.clear();$('private').hidden=true;$('login').hidden=false;$('editor').hidden=true;$('profile').reset();$('invite').value='';$('team').replaceChildren();$('summary').replaceChildren();status(revoked?'Accès oublié. Rouvre le lien privé.':'Accès local oublié, révocation serveur non confirmée.');}));
$('remember').checked=true;const raw=saved(inviteKey);if(raw)run(()=>login(raw,true));else{$('login').hidden=false;status('Ouvre le nouveau lien privé REPAS pour accéder aux fiches.');buttons();}
})();
