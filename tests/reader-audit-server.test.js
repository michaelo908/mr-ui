/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');const path=require('node:path');
function harness(){
 const state={user:{id:'owner'},cookie:null,row:null,claim:null,captures:0,fetches:0,downloads:[],sub:{livemode:false,status:'active',id:'sub_1',items:{data:[{price:{id:'price_test'},current_period_start:100,current_period_end:Math.floor(Date.now()/1000)+3600}]}},access:{user:{id:'owner'},lifecycle:{state:'subscriber',subscriptionPaidThrough:new Date(Date.now()+7200000).toISOString()}},writes:[]};
 const db={from(table){const q={select(){return q;},eq(){return q;},is(){return q;},maybeSingle:async()=>({data:table==='subscriptions'?{stripe_subscription_id:'sub_1'}:state.row}),upsert:async value=>{state.writes.push(value);return {error:null};}};return q;},storage:{from(){return {download:async key=>{state.downloads.push(key);return {data:{text:async()=>'{"title":"saved homepage"}'},error:null}}}}},rpc:async()=>({data:state.claim,error:null})};
 const module={exports:{}};
 const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib/audit/server.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 function localRequire(name){
  if(name==='server-only')return {};
  if(name==='next/headers')return {cookies:async()=>({get:()=>state.cookie?{value:state.cookie}:undefined,set:(_name,value)=>{state.cookie=value;}})};
  if(name==='@supabase/supabase-js')return {createClient:()=>db};
  if(name==='@/lib/supabase/server')return {createClient:async()=>({auth:{getUser:async()=>({data:{user:state.user}})}})};
  if(name==='@/lib/supabase/stripe')return {stripe:{subscriptions:{retrieve:async()=>state.sub}}};
  if(name==='@/lib/lifecycle-server')return {authenticatedLifecycle:async()=>state.access};
  if(name==='./contracts')return require('../lib/audit/contracts.ts');
  if(name==='@/lib/viewport-capture')return {captureRenderedPage:async()=>{state.captures++;throw Error('unexpected capture');}};
  if(name==='@/lib/signals/server')return {recordSignal:async()=>true};
  return require(name);
 }
 vm.runInNewContext(source,{module,exports:module.exports,require:localRequire,URL,Date,Response,Request,console,crypto:require('node:crypto').webcrypto,process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://gglalhqmdnbdygcxasyd.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test',STRIPE_PRICE_ID:'price_test',SIGNALS_RATE_LIMIT_SECRET:'test-rate-secret'}},fetch:async()=>{state.fetches++;throw Error('unexpected fetch');},AbortSignal});
 return {state,api:module.exports};
}
test('an owned report cannot be opened by another signed-in account',async()=>{const {state,api}=harness();state.row={id:'00000000-0000-4000-8000-000000000001',user_id:'someone-else',anonymous_hash:null};await assert.rejects(()=>api.ownedAudit(state.row.id),/not found/);state.row.user_id='owner';assert.equal((await api.ownedAudit(state.row.id)).user_id,'owner');});
test('the originating browser capability can reopen its signed-in report after session renewal',async()=>{const {state,api}=harness();state.user=null;state.cookie='a'.repeat(64);state.row={id:'00000000-0000-4000-8000-000000000001',user_id:'owner',anonymous_hash:require('node:crypto').createHash('sha256').update(state.cookie).digest('hex')};assert.equal((await api.ownedAudit(state.row.id)).user_id,'owner');});
test('a new audit identity creates one opaque browser recovery capability',async()=>{const {state,api}=harness();const actor=await api.identity(true);assert.equal(actor.createdBrowserCapability,true);assert.match(actor.token,/^[a-f0-9]{64}$/);assert.equal(state.cookie,actor.token);assert.equal((await api.identity(true)).createdBrowserCapability,false);});
test('a busy or completed job never triggers another capture or model request',async()=>{const {state,api}=harness();await api.advance({id:'job',kind:'mini',urls:['https://example.com/'],step:0});assert.equal(state.captures,0);assert.equal(state.fetches,0);});
test('a carried comprehensive audit reads the completed mini homepage source',async()=>{const {state,api}=harness();const source=await api.getSource({id:'full-audit',kind:'comprehensive',source_audit_id:'homepage-mini',parent_id:null,urls:['https://example.com/']},0);assert.equal(source.title,'saved homepage');assert.deepEqual(state.downloads,['homepage-mini/0.json']);});
test('subscription allowance is tied to the paid current period',async()=>{const {state,api}=harness();const key=await api.entitlement('owner','comprehensive');assert.ok(key.startsWith('subscription:sub_1:100:'));assert.equal(state.writes.length,1);state.access.lifecycle.subscriptionPaidThrough=new Date(Date.now()-1000).toISOString();await assert.rejects(()=>api.entitlement('owner','comprehensive'),/paid billing period/);});
test('inactive subscriptions and add-ons cannot mint subscription allowances',async()=>{const {state,api}=harness();state.sub.status='past_due';await assert.rejects(()=>api.entitlement('owner','comprehensive'),/billing period/);await assert.rejects(()=>api.entitlement('owner','readiness'),/Purchase AI/);assert.equal(state.writes.length,0);});
test('cross-origin audit requests are rejected',()=>{const {api}=harness();assert.throws(()=>api.sameOrigin(new Request('https://staging.example/api/audit',{headers:{origin:'https://other.example'}})),/origin/);api.sameOrigin(new Request('https://staging.example/api/audit',{headers:{origin:'https://staging.example'}}));});

test('free attempts cannot exhaust paid assessment buckets',()=>{const {api}=harness();const req=new Request('https://staging.example/api/audit',{headers:{'x-vercel-forwarded-for':'192.0.2.1'}});const mini=api.rateBuckets(req,'owner','hash','mini');const paid=api.rateBuckets(req,'owner','hash','comprehensive');const readiness=api.rateBuckets(req,'owner','hash','readiness');assert.equal(mini.length,2);assert.equal(paid.length,2);assert.ok(paid.every(x=>!mini.includes(x)));assert.ok(readiness.every(x=>!paid.includes(x)&&!mini.includes(x)));assert.deepEqual(api.rateBuckets(req,'owner','hash','comprehensive'),paid);});
