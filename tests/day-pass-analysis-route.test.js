const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('pass analysis reserves and completes once, failed analysis is released, rewrites do not reserve', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/mr/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} }, calls = [];
  let response = Response.json({output:'analysis'});
  const db = { rpc: async (name, args) => { calls.push([name,args]); return { data: true, error: null }; } };
  const mocks = { 'next/server': { NextResponse: { json: Response.json } }, '@/lib/lifecycle-server': { authenticatedLifecycle: async () => ({user:{id:'owner'},lifecycle:{state:'day_pass'}}) }, '@/lib/mr-request': { handleMrRequest: async () => response }, '@supabase/supabase-js': { createClient: () => db } };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name] || require(name), process: { env: { DAY_PASS_ANALYSIS_LIMIT_ENABLED:'true', NEXT_PUBLIC_SUPABASE_URL:'x', SUPABASE_SERVICE_ROLE_KEY:'x' } }, console });
  const request = (body) => new Request('https://example.com', {method:'POST',headers:{'x-gravitas-analysis-id':'00000000-0000-4000-8000-000000000001'},body:JSON.stringify(body)});
  await module.exports.POST(request({}));
  assert.equal(calls[0][0], 'reserve_day_pass_analysis');
  assert.equal(calls[1][1].p_success, true);
  calls.length = 0; response = Response.json({error:'failed'}, {status:502});
  await module.exports.POST(request({}));
  assert.equal(calls[1][1].p_success, false);
  calls.length = 0; response = Response.json({output:'rewrite'});
  await module.exports.POST(request({requestKind:'alternate-rewrite'}));
  assert.equal(calls.length, 0);
});

test('a subscriber bypasses pass accounting even when the limit is enabled', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/mr/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const mocks = { 'next/server': { NextResponse: { json: Response.json } }, '@/lib/lifecycle-server': { authenticatedLifecycle: async () => ({ user: { id: 'subscriber' }, lifecycle: { state: 'subscriber' } }) }, '@/lib/mr-request': { handleMrRequest: async () => Response.json({ output: 'analysis' }) }, '@supabase/supabase-js': { createClient: () => { throw Error('Subscriber should not consume a pass'); } } };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name] || require(name), process: { env: { DAY_PASS_ANALYSIS_LIMIT_ENABLED:'true' } }, console });
  const response = await module.exports.POST(new Request('https://example.com', { method:'POST', body:'{}' }));
  assert.equal(response.status, 200);
});
