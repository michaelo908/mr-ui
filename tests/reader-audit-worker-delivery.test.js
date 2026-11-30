const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('background completion triggers delivery, while unfinished work does not', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/worker/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  let status = 'running';
  const delivered = [];
  const job = { id: 'audit-1', status: 'queued' };
  const query = { select() { return this; }, or() { return this; }, order() { return this; }, limit() { return this; }, eq() { return this; }, async maybeSingle() { return { data: job, error: null }; }, async single() { return { data: { ...job, status }, error: null }; } };
  const mocks = { '@/lib/audit/budget-alerts': { checkAuditBudgetAlerts: async () => {} }, 'next/server': { NextResponse: { json: (body, options) => ({ body, options }) } }, '@/lib/audit/server': { requireAuditEnvironment() {}, auditAdmin: () => ({ from: () => query }), advance: async () => {} }, '@/lib/audit/delivery': { deliverReaderAudit: async audit => delivered.push(audit) } };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name] || require(name), process: { env: { MR_API_KEY: 'test-key' } }, Buffer, Date, console });
  const req = { headers: { get: () => 'test-key' } };
  await module.exports.POST(req);
  assert.equal(delivered.length, 0);
  status = 'completed';
  const result = await module.exports.POST(req);
  assert.equal(result.body.worked, true);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].id, job.id);
});

test('idle worker retries an eligible delivery without advancing an audit', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/worker/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const calls = [];
  const pending = { select() { return this; }, or() { return this; }, order() { return this; }, limit() { return this; }, async maybeSingle() { return { data: null, error: null }; } };
  const deliveries = { select() { return this; }, lt(key, value) { calls.push([key,value]); return this; }, or(value) { calls.push(value); return this; }, order() { return this; }, limit() { return this; }, async maybeSingle() { return { data: { audit_id: 'audit-1' }, error: null }; } };
  const audit = { select() { return this; }, eq() { return this; }, async single() { return { data: { id: 'audit-1', status: 'completed' }, error: null }; } };
  let auditQueries = 0;
  const mocks = { '@/lib/audit/budget-alerts': { checkAuditBudgetAlerts: async () => {} }, 'next/server': { NextResponse: { json: body => ({ body }) } }, '@/lib/audit/server': { requireAuditEnvironment() {}, auditAdmin: () => ({ from: table => table === 'reader_audit_deliveries' ? deliveries : (++auditQueries === 1 ? pending : audit) }), advance: async () => { throw Error('Should not advance'); } }, '@/lib/audit/delivery': { deliverReaderAudit: async job => calls.push(job.id) } };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name] || require(name), process: { env: { MR_API_KEY: 'test-key', AUDIT_DELIVERY_MODE: 'live', RESEND_API_KEY: 'test', NEXT_PUBLIC_APP_URL: 'https://example.com', STRIPE_SECRET_KEY: 'sk_live_placeholder' } }, Buffer, Date, console });
  await module.exports.POST({ headers: { get: () => 'test-key' } });
  assert.ok(calls.some(call => Array.isArray(call) && call[0] === 'attempts' && call[1] === 5));
  assert.ok(calls.some(call => typeof call === 'string' && call.includes('lease_until.lt.')));
  assert.ok(calls.includes('audit-1'));
});

test('worker leaves delivery queued while email configuration is unavailable', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/worker/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const pending = { select() { return this; }, or() { return this; }, order() { return this; }, limit() { return this; }, async maybeSingle() { return { data: null, error: null }; } };
  const mocks = { '@/lib/audit/budget-alerts': { checkAuditBudgetAlerts: async () => {} }, 'next/server': { NextResponse: { json: body => ({ body }) } }, '@/lib/audit/server': { requireAuditEnvironment() {}, auditAdmin: () => ({ from: table => { if (table !== 'reader_audits') throw Error('Queue should not be polled without email configuration'); return pending; } }) }, '@/lib/audit/delivery': { deliverReaderAudit: async () => { throw Error('Should not send'); } } };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name] || require(name), process: { env: { MR_API_KEY: 'test-key', AUDIT_DELIVERY_MODE: 'live' } }, Buffer, Date, console });
  const result = await module.exports.POST({ headers: { get: () => 'test-key' } });
  assert.equal(result.body.worked, false);
});
