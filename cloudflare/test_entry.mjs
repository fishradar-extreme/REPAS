import assert from 'node:assert/strict';import entry from './entry.mjs';
const base='https://repas-api.repas-cloud.workers.dev', env={PRODUCTION_ONLY:'yes',PRODUCTION_ORIGIN:base,ASSETS:{fetch:async r=>new Response(new URL(r.url).pathname)}};
let n=0;async function check(path,status,opts={},origin=base, e=env){const r=await entry.fetch(new Request(origin+path,opts),e);assert.equal(r.status,status);n++;return r;}
let r=await check('/',200);assert.equal(await r.text(),'/index.html');assert.equal(r.headers.get('referrer-policy'),'no-referrer');
await check('/food.html',200);await check('/private/access.json',404);await check('/wrangler.json',404);await check('/food.js',405,{method:'POST'});await check('/',403,{},'https://repas-api.test.workers.dev');await check('/',403,{headers:{Origin:'https://other.example'}});await check('/',403,{},base,{...env,PRODUCTION_ONLY:'no'});await check('/health',503);console.log('PASS '+n+' tests routage et isolation production.');
