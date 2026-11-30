const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('readiness uses owned saved pages even when the input form is empty', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  let reserved;
  const parent = { id: 'parent', user_id: 'user', kind: 'comprehensive', status: 'completed', urls: ['https://example.com/', 'https://example.com/about'], page_contexts: ['warm readers', ''] };
  const db = { rpc: async (_name, input) => { reserved = input; return { data: 'job', error: null }; } };
  const server = { auditOwnerAccess: async () => false, requireAuditEnvironment() {}, sameOrigin() {}, identity: async () => ({ user: { id: 'user' } }), ownedAudit: async id => id === 'parent' ? parent : { id: 'job' }, entitlementDetails: async () => ({ key: 'checkout:test', sourceAuditId: null }), auditAdmin: () => db, auditSignal: async () => {}, rateBuckets: () => [], publicAudit: x => x };
  const contracts = { BUDGETS: { readiness: { reserve: 2000000 }, mini: { reserve: 630000 } }, normalizeUrls: values => { if (values[0] === 'https://') throw Error('Invalid URL'); return values; }, normalizePageContexts: (_c, urls) => urls.map(() => ''), matchingDiscoverySource: () => null };
  const NextResponse = { json: (body, options) => ({ body, status: options?.status || 200, cookies: { set() {} } }) };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => name === 'next/server' ? { NextResponse } : name === '@/lib/audit/contracts' ? contracts : name === '@/lib/audit/server' ? server : require(name), process: { env: {} } });
  const req = { json: async () => ({ id: '12345678-1234-1234-1234-123456789abc', kind: 'readiness', urls: ['https://'], parentId: 'parent', checkout: 'test' }) };
  const result = await module.exports.POST(req);
  assert.equal(result.status, 200);
  assert.deepEqual(reserved.p_urls, parent.urls);
  assert.deepEqual(Array.from(reserved.p_contexts), parent.page_contexts);
});

test('included readiness accepts an owned completed Discovery Audit and binds its grant to that report', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const parent = { id: 'parent', user_id: 'user', kind: 'mini', status: 'completed', urls: ['https://example.com/'], page_contexts: ['warm audience'] };
  let grant, reserved;
  const db = { from: () => ({ upsert: async value => { grant = value; return { error: null }; } }), rpc: async (_name, input) => { reserved = input; return { data: 'job', error: null }; } };
  const server = { auditOwnerAccess: async () => false, requireAuditEnvironment() {}, sameOrigin() {}, identity: async () => ({ user: { id: 'user' } }), ownedAudit: async id => id === 'parent' ? parent : { id: 'job' }, entitlementDetails: async () => { throw Error('Unexpected purchase'); }, auditAdmin: () => db, auditSignal: async () => {}, rateBuckets: () => [], publicAudit: x => x };
  const contracts = { BUDGETS: { readiness: { reserve: 2000000 } } };
  const NextResponse = { json: (body, options) => ({ body, status: options?.status || 200, cookies: { set() {} } }) };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => name === 'next/server' ? { NextResponse } : name === '@/lib/audit/contracts' ? contracts : name === '@/lib/audit/server' ? server : require(name), process: { env: {} } });
  const req = { json: async () => ({ id: '12345678-1234-1234-1234-123456789abc', kind: 'readiness', parentId: 'parent' }) };
  const result = await module.exports.POST(req);
  assert.equal(result.status, 200);
  assert.equal(grant.entitlement_key, 'included-readiness:parent');
  assert.equal(grant.parent_id, 'parent');
  assert.equal(grant.user_id, 'user');
  assert.deepEqual(reserved.p_urls, parent.urls);
  parent.user_id = 'someone-else';
  assert.equal((await module.exports.POST(req)).status, 400);
});
