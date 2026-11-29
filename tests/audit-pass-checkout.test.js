const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'); const vm=require('node:vm'); const ts=require('typescript');
test('staging audit pass checkout keeps the selected audit and binds the purchaser',async()=>{
 const source=ts.transpileModule(fs.readFileSync('app/api/audit/pass-checkout/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}}; let created;
 const mocks={'next/server':{NextResponse:{json:Response.json}},'@/lib/supabase/stripe':{stripe:{prices:{retrieve:async()=>({livemode:false,active:true,currency:'usd',type:'one_time'})},checkout:{sessions:{create:async args=>{created=args;return {url:'https://checkout.stripe.com/test'}}}}}},'@/lib/audit/server':{requireAuditEnvironment(){return false},sameOrigin(){},identity:async()=>({user:{id:'owner'}}),ownedAudit:async()=>({user_id:'owner',status:'completed'})},'@/lib/gravitas-workspace':{isValidResumeTarget:x=>x.startsWith('/audit/')}};
 vm.runInNewContext(source,{module,exports:module.exports,require:name=>mocks[name]||require(name),process:{env:{DAY_PASS_ANALYSIS_LIMIT_ENABLED:'true',STRIPE_DAY_PASS_PRICE_ID:'price_test',NEXT_PUBLIC_APP_URL:'https://staging.example'}},URL});
 const target='/audit/00000000-0000-4000-8000-000000000001/remediate?page=0&finding=1&report=summary';
 const response=await module.exports.POST({json:async()=>({resumeTarget:target})});assert.equal(response.status,200);assert.equal(created.success_url,'https://staging.example'+target+'&pass_checkout={CHECKOUT_SESSION_ID}');assert.equal(created.cancel_url,'https://staging.example'+target);assert.equal(created.metadata.reader_side_pass_owner,'owner');assert.equal(created.client_reference_id,'owner');
});
test('a sandbox payment return remains a safe login destination',()=>{
 const source=ts.transpileModule(fs.readFileSync('lib/gravitas-workspace.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};vm.runInNewContext(source,{module,exports:module.exports,require:name=>name==='@/lib/document-upload'?{}:require(name)});
 const {isValidResumeTarget}=module.exports;
 const path='/audit/00000000-0000-4000-8000-000000000001/remediate?page=0&finding=1&report=summary';
 assert.equal(isValidResumeTarget(path+'&pass_checkout=cs_test_abc123'),true);
 assert.equal(isValidResumeTarget(path+'&pass_checkout=cs_test_abc123&next=https://evil.example'),false);
 assert.equal(isValidResumeTarget(path+'&pass_checkout=cs_live_abc123'),true);
});
test('live pass checkout accepts only a live Stripe price',async()=>{
 const source=ts.transpileModule(fs.readFileSync('app/api/audit/pass-checkout/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};let priceLive=false;let amount=1900;let created=0;
 const mocks={'next/server':{NextResponse:{json:Response.json}},'@/lib/supabase/stripe':{stripe:{prices:{retrieve:async()=>({livemode:priceLive,active:true,currency:'usd',type:'one_time',unit_amount:amount})},checkout:{sessions:{create:async()=>{created++;return {url:'https://checkout.stripe.com/live'}}}}}},'@/lib/audit/server':{requireAuditEnvironment(){return true},sameOrigin(){},identity:async()=>({user:{id:'owner'}}),ownedAudit:async()=>({user_id:'owner',status:'completed'})},'@/lib/gravitas-workspace':{isValidResumeTarget:x=>x.startsWith('/audit/')}};
 vm.runInNewContext(source,{module,exports:module.exports,require:name=>mocks[name]||require(name),process:{env:{DAY_PASS_ANALYSIS_LIMIT_ENABLED:'true',STRIPE_DAY_PASS_PRICE_ID:'price_live',NEXT_PUBLIC_APP_URL:'https://multirrupt.ai'}},URL});
 const req={json:async()=>({resumeTarget:'/audit/00000000-0000-4000-8000-000000000001/remediate?page=0'})};
 assert.equal((await module.exports.POST(req)).status,400);assert.equal(created,0);
 priceLive=true;assert.equal((await module.exports.POST(req)).status,400);assert.equal(created,0);
 amount=2900;assert.equal((await module.exports.POST(req)).status,200);assert.equal(created,1);
});
