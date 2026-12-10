const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('new audit checkouts use the customer-facing product names', async () => {
  const source = ts.transpileModule(fs.readFileSync('app/api/audit/checkout/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const names = [];
  const server = { requireAuditEnvironment() {}, sameOrigin() {}, identity: async () => ({ user: { id: 'owner' } }), auditVisitor: () => null };
  const stripe = { checkout: { sessions: { create: async input => { assert.equal(input.metadata.reader_campaign_utm, 'reader-side-search'); names.push(input.line_items[0].price_data.product_data.name); return { url: 'https://example.com' }; } } } };
  const NextResponse = { json: (body, options) => ({ body, status: options?.status || 200 }) };
  vm.runInNewContext(source, { module, exports: module.exports, process: { env: { NEXT_PUBLIC_APP_URL: 'https://example.com' } }, require: name => name === '@/lib/signals/reader-campaign' ? { readerCampaignTouch: campaign => ({ utmCampaign: campaign }) } : name === 'next/server' ? { NextResponse } : name === '@/lib/audit/server' ? server : name === '@/lib/supabase/stripe' ? { stripe } : name === '@/lib/audit/pricing' ? { miniUpgradeCoupon: async () => null } : require(name) });
  for (const kind of ['mini', 'comprehensive']) {
    const result = await module.exports.POST({ json: async () => ({ kind, readerCampaign: { visitorId: '12345678-1234-4234-8234-123456789abc', campaign: 'reader-side-search' }, requestId: '12345678-1234-1234-1234-123456789abc' }) });
    assert.equal(result.status, 200);
  }
  assert.deepEqual(names, ['Reader Discovery Audit', 'Reader Side Comprehensive Audit']);
});
