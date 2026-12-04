import api from './worker.mjs';
const stagePattern=/^https:\/\/repas-api\.repas-cloud\.workers\.dev$/;
export default {async fetch(req,env){
 const url=new URL(req.url);
 const secure={'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store','Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
 const plain=(status,message)=>new Response(message,{status,headers:{...secure,'Content-Type':'text/plain; charset=utf-8'}});
 if(env.PRODUCTION_ONLY!=='yes'||!stagePattern.test(env.PRODUCTION_ORIGIN||'')||url.origin!==env.PRODUCTION_ORIGIN)return plain(403,'Production uniquement');
 const origin=req.headers.get('Origin'); if(origin&&origin!==url.origin)return plain(403,'Origine refusee');
 let response;
 if(url.pathname==='/health'||/^\/v[12](\/|$)/.test(url.pathname))response=await api.fetch(req,env);
 else {
  if(!['GET','HEAD'].includes(req.method))return plain(405,'Methode refusee');
  if(!['/','/index.html','/food.html','/food.js','/food.css'].includes(url.pathname))return plain(404,'Introuvable');
  if(url.pathname==='/')url.pathname='/index.html';
  response=await env.ASSETS.fetch(new Request(url,req));
 }
 const headers=new Headers(response.headers); for(const [k,v] of Object.entries(secure))headers.set(k,v);
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}};
