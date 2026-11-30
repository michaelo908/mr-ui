const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;

test('checkout records an opt-in only for an explicit true choice', async () => {
  const module = { exports: {} }, choices = [];
  const server = { requireAuditEnvironment() {}, sameOrigin() {}, identity: async () => ({ user: { id: 'owner' } }), auditVisitor: () => null };
  const stripe = { checkout: { sessions: { create: async input => { choices.push(input.metadata.reader_side_updates); return { url: 'https://example.com' }; } } } };
  const mocks = { 'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } }, '@/lib/audit/server': server, '@/lib/supabase/stripe': { stripe }, '@/lib/audit/pricing': { miniUpgradeCoupon: async () => null } };
  vm.runInNewContext(compile('app/api/audit/checkout/route.ts'), { module, exports: module.exports, require: name => mocks[name], process: { env: { NEXT_PUBLIC_APP_URL: 'https://example.com' } } });
  for (const readerUpdates of [true, false, undefined, 'true']) {
    const result = await module.exports.POST({ json: async () => ({ kind: 'mini', requestId: '12345678-1234-1234-1234-123456789abc', readerUpdates }) });
    assert.equal(result.status, 200);
  }
  assert.deepEqual(choices, ['yes', 'no', 'no', 'no']);
});

async function webhook(updates, marketingMode) {
  const contacts = [];
  const event = { id: 'evt_test', type: 'checkout.session.completed', livemode: false, created: 1796000000,
    data: { object: { id: 'cs_test', metadata: { reader_side_updates: updates }, customer_details: { email: 'test@example.test' } } } };
  class Stripe { constructor() { this.webhooks = { constructEvent: () => event }; } }
  const db = { rpc: async name => ({ data: name === 'claim_stripe_webhook_event' ? 'claimed' : name === 'claim_stripe_webhook_side_effect' ? true : null }) };
  const mocks = { '@/lib/day-pass-prices': {}, '@/lib/audit/payments': { fulfilAuditPayment: async () => true }, '@/lib/audit/server': {}, '@/lib/signals/jump-in-purchase': {}, stripe: Stripe, resend: {}, 'next/headers': { headers: async () => ({ get: () => 'test' }) }, 'next/server': { after() {}, NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } }, '@supabase/supabase-js': { createClient: () => db }, '@/lib/signals/server': {}, '@/lib/meta-capi': {}, '@/lib/signals/contracts': {}, '@/lib/mailchimp': { addMailchimpLead: async input => contacts.push(input) }, '@/lib/transactional-emails': {}, '@/lib/lifecycle': {}, '@/lib/lifecycle-server': {} };
  const module = { exports: {} };
  vm.runInNewContext(compile('app/api/stripe/webhook/route.ts'), { module, exports: module.exports, require: name => mocks[name], process: { env: { AUDIT_MARKETING_MODE: marketingMode } }, Date, console });
  const result = await module.exports.POST({ text: async () => 'test' });
  return { result, contacts };
}

test('marketing enrollment requires both consent and enabled delivery', async () => {
  for (const [updates, mode, expected] of [['yes', 'live', 1], ['no', 'live', 0], [undefined, 'live', 0], ['yes', 'test', 0]]) {
    const { result, contacts } = await webhook(updates, mode);
    assert.equal(result.status, 200);
    assert.equal(contacts.length, expected);
    if (expected) assert.equal(contacts[0].consentTag, 'reader_side_updates_consent_2026_11_29');
  }
});
