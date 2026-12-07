const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;

async function deliver(status, price, type='checkout.session.completed') {
  const sent=[]; const effects=[];
  const event={id:'evt_test',type,livemode:false,created:1796000000,data:{object:{id:'cs_test',payment_status:status,metadata:{},customer_details:{email:'reader@example.test'}}}};
  class Stripe {constructor(){this.webhooks={constructEvent:()=>event};this.checkout={sessions:{listLineItems:async()=>({data:[{price:{id:price}}]})}};}}
  const db={rpc:async(name,args)=>{if(name==='claim_stripe_webhook_event')return {data:'claimed'}; if(name==='claim_stripe_webhook_side_effect'){effects.push(args.p_effect_key);return {data:true}};return {data:null}}};
  const mocks={'@/lib/day-pass-prices':{isDayPassPrice:()=>false},'@/lib/audit/payments':{fulfilAuditPayment:async()=>false},'@/lib/audit/server':{},'@/lib/signals/jump-in-purchase':{readJumpInPurchaseReference:()=>null},stripe:Stripe,resend:{Resend:class{constructor(){this.emails={send:async(x)=>{sent.push(x);return {error:null}}}}}},'next/headers':{headers:async()=>({get:()=> 'signature'})},'next/server':{after:()=>{},NextResponse:{json:Response.json}},'@supabase/supabase-js':{createClient:()=>db},'@/lib/signals/server':{},'@/lib/meta-capi':{},'@/lib/signals/contracts':{},'@/lib/mailchimp':{},'@/lib/transactional-emails':{},'@/lib/lifecycle':{},'@/lib/lifecycle-server':{}};
  const mod={exports:{}};
  vm.runInNewContext(compile('app/api/stripe/webhook/route.ts'),{module:mod,exports:mod.exports,require:name=>mocks[name],process:{env:{STRIPE_HIDDEN_CAMPAIGN_PRICE_ID:'price_book',RESEND_API_KEY:'test'}},Response,Date,console});
  const response=await mod.exports.POST({text:async()=> 'event'});
  return {status:response.status,sent,effects};
}
test('paid ebook sends one delivery email; unpaid and unrelated purchases do not',async()=>{
  const paid=await deliver('paid','price_book');assert.equal(paid.status,200);assert.equal(paid.sent.length,1);assert.match(paid.sent[0].text,/hidden-campaign\.pdf/);assert.deepEqual(paid.effects,['email:ebook:cs_test']);
  assert.equal((await deliver('unpaid','price_book')).sent.length,0);
  assert.equal((await deliver('paid','price_other')).sent.length,0);
  assert.equal((await deliver('paid','price_book','checkout.session.async_payment_succeeded')).sent.length,1);
});
