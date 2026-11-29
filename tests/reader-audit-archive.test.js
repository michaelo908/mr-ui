const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('only the signed-in owner can remove or restore a completed audit', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/[id]/archive/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const audit = { id: 'audit', user_id: 'owner', status: 'completed' };
  let update;
  const chain = { eq: () => chain, in: () => chain, select: () => chain, maybeSingle: async () => ({ data: { id: 'audit' }, error: null }) };
  const server = { requireAuditEnvironment() {}, sameOrigin() {}, identity: async () => ({ user: { id: 'owner' } }), ownedAudit: async () => audit, auditAdmin: () => ({ from: () => ({ update: value => { update = value; return chain; } }) }) };
  const NextResponse = { json: (body, options) => ({ body, status: options?.status || 200 }) };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => name === 'next/server' ? { NextResponse } : name === '@/lib/audit/server' ? server : require(name), Date });
  const req = archived => ({ json: async () => ({ archived }) });
  const params = { params: Promise.resolve({ id: 'audit' }) };
  assert.equal((await module.exports.POST(req(true), params)).status, 200);
  assert.equal(typeof update.archived_at, 'string');
  assert.equal((await module.exports.POST(req(false), params)).status, 200);
  assert.equal(update.archived_at, null);
  audit.user_id = 'other';
  assert.equal((await module.exports.POST(req(true), params)).status, 400);
  audit.user_id = 'owner'; audit.status = 'running';
  assert.equal((await module.exports.POST(req(true), params)).status, 400);
});
