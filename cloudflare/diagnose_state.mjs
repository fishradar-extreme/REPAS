// Reports only fixed schema labels, row indices and rule names. Never values.
export function diagnoseState(s){
 const errors=[];const add=(path,rule)=>errors.push(path+' : '+rule);
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const text=(x,max=200)=>typeof x==='string'&&x.length<=max&&!/[\x00-\x1f]/.test(x);
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
 const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 const keys=(x,allowed,p)=>{if(!obj(x)){add(p,'objet attendu');return false;}if(Object.keys(x).some(k=>!allowed.includes(k)))add(p,'champ supplementaire');return true;};
 const test=(ok,p,r)=>{if(!ok)add(p,r);};
 const rows=(a,allowed,p,max,fn)=>{if(!Array.isArray(a)){add(p,'tableau attendu');return;}test(a.length<=max,p,'limite de lignes');const seen=new Set();a.forEach((v,i)=>{const q=p+'['+(i+1)+']';if(!keys(v,allowed,q))return;test(id(v.id),q+'.id','format identifiant');test(!seen.has(v.id),q+'.id','identifiant duplique');seen.add(v.id);fn(v,q);});};
 if(!keys(s,['startDate','splitMeals','participants','absences','closures','specialEvents','overrides','dessertOverrides'],'planning'))return errors;
 test(date(s.startDate),'startDate','date ISO invalide');test(typeof s.splitMeals==='boolean','splitMeals','booleen attendu');
 rows(s.participants,['id','name','color'],'participants',100,(p,q)=>{test(text(p.name)&&!!p.name.trim(),q+'.name','texte vide, longueur ou caracteres de controle');test(typeof p.color==='string'&&/^#[a-f0-9]{6}$/i.test(p.color),q+'.color','couleur hexadecimale a 6 chiffres attendue');});
 const ids=new Set(Array.isArray(s.participants)?s.participants.filter(obj).map(p=>p.id):[]);
 const period=(a,q)=>{test(date(a.startDate),q+'.startDate','date ISO invalide');test(date(a.endDate),q+'.endDate','date ISO invalide ou absente');test(a.startDate<=a.endDate,q,'ordre des dates');test(text(a.reason,500),q+'.reason','texte manquant, longueur ou caracteres de controle');};
 rows(s.absences,['id','personId','startDate','endDate','reason'],'absences',2000,(a,q)=>{test(ids.has(a.personId),q+'.personId','participant inconnu');period(a,q);});
 rows(s.closures,['id','startDate','endDate','reason'],'closures',2000,period);
 rows(s.specialEvents,['id','date','title','pauseRotation','icon'],'specialEvents',2000,(a,q)=>{test(date(a.date),q+'.date','date ISO invalide');test(text(a.title,500),q+'.title','texte manquant, longueur ou caracteres de controle');test(typeof a.pauseRotation==='boolean',q+'.pauseRotation','booleen attendu');if(Object.hasOwn(a,'icon'))test(text(a.icon,128)&&!/[<>&]/.test(a.icon),q+'.icon','texte simple de 128 caracteres maximum attendu');});
 for(const field of ['overrides','dessertOverrides']){const m=s[field];if(!obj(m)){add(field,'objet attendu');continue;}test(Object.keys(m).length<=2000,field,'limite de lignes');Object.entries(m).forEach(([d,p],i)=>{const q=field+'['+(i+1)+']';test(date(d),q,'date ISO invalide');test(ids.has(p),q,'participant inconnu');});}
 return errors;
}
