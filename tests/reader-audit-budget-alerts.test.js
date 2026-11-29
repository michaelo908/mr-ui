const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const transpile = path => ts.transpileModule(fs.readFileSync(path,'utf8'), { compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022} }).outputText;
function load(source, mocks, env) { const module={exports:{}}; vm.runInNewContext(source,{module,exports:module.exports,require:n=>mocks[n]||require(n),process:{env},Date,URL,crypto:require('node:crypto').webcrypto,console}); return module.exports; }
const budget=load(transpile('lib/audit/budget.ts'),{},{});
test('capacity uses the higher independent reservation, not their sum',()=>{
  assert.equal(budget.budgetSnapshot({reserved_microusd:100000000,execution_microusd:175000000},'250').percent,70);
  assert.equal(budget.budgetSnapshot({reserved_microusd:225000000,execution_microusd:100000000},'250').percent,90);
  assert.equal(budget.budgetSnapshot(null,'250').percent,0);
  assert.equal(budget.budgetSnapshot(null,'300'),null);
});
test('thresholds send once, and a failed delivery can retry',async()=>{
  let amount=174999999, fail=false; const states=new Map(), emails=[];
  const db={ from(table){ if(table==='reader_audit_daily_budget') return {select(){return this},eq(){return this},async maybeSingle(){return {data:{reserved_microusd:amount,execution_microusd:0}}}}; return {update(value){this.value=value;return this},eq(key,value){if(key==='threshold')this.threshold=value;if(key==='lease') { states.set(this.threshold,this.value.status); return Promise.resolve({error:null}); } return this}}; }, async rpc(_,args){if(states.get(args.p_threshold)==='sent')return {data:false};states.set(args.p_threshold,'sending');return {data:true}} };
  class Resend { constructor(){this.emails={send:async (message,options)=>{emails.push({message,options});return {error:fail?{}:null}}} } }
  const env={AUDIT_BUDGET_ALERT_MODE:'test',AUDIT_ENVIRONMENT:'staging',AUDIT_BUDGET_ALERT_EMAIL:'owner@example.com',RESEND_API_KEY:'x',NEXT_PUBLIC_APP_URL:'https://example.com',AUDIT_DAILY_USD:'250'};
  const service=load(transpile('lib/audit/budget-alerts.ts'),{'server-only':{},resend:{Resend},'./server':{auditAdmin:()=>db},'./budget':budget},env);
  await service.checkAuditBudgetAlerts(); assert.equal(emails.length,0);
  amount=175000000; await service.checkAuditBudgetAlerts(); await service.checkAuditBudgetAlerts(); assert.equal(emails.length,1); assert.match(emails[0].message.text,/not actual spending/);
  amount=225000000; fail=true; await service.checkAuditBudgetAlerts(); assert.equal(states.get(90),'pending'); fail=false; await service.checkAuditBudgetAlerts(); assert.equal(states.get(90),'sent'); assert.equal(emails[1].options.idempotencyKey,emails[2].options.idempotencyKey);
  env.AUDIT_ENVIRONMENT='live'; await service.checkAuditBudgetAlerts(); assert.equal(emails.length,3);
});
