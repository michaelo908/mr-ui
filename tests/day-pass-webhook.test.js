const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function compile(file) {
  return ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
}
const priceModule = { exports: {} };
vm.runInNewContext(compile('lib/day-pass-prices.ts'), { module: priceModule, exports: priceModule.exports });

async function deliver(priceId) {
  const grants = [];
  const event = { id: 'evt_test', type: 'checkout.session.completed', livemode: false,
    created: 1796000000, data: { object: { id: 'cs_test', metadata: {}, customer_details: { email: 'test@example.test' } } } };
  class Stripe {
    constructor() {
      this.webhooks = { constructEvent: () => event };
      this.checkout = { sessions: { listLineItems: async () => ({ data: [{ price: { id: priceId } }] }) } };
    }
  }
  const db = { auth: { admin: { listUsers: async () => ({ data: { users: [{ id: 'user', email: 'test@example.test' }] } }) } },
    rpc: async (name, args) => {
      if (name === 'claim_stripe_webhook_event') return { data: 'claimed' };
      if (name === 'grant_gravitas_day_pass') { grants.push(args); return { data: [{ applied: true, expires_at: '2026-12-02T00:00:00Z' }] }; }
      if (name === 'claim_stripe_webhook_side_effect') return { data: false };
      return { data: null };
    } };
  const mocks = {
    '@/lib/google-ads-server': { recordGoogleAdsLinkPayment: async () => {} },
    '@/lib/day-pass-prices': priceModule.exports,
    '@/lib/audit/payments': { fulfilAuditPayment: async () => false },
    '@/lib/audit/server': { requireAuditEnvironment: () => false },
    '@/lib/signals/jump-in-purchase': { readJumpInPurchaseReference: () => null },
    stripe: Stripe, resend: { Resend: class {} },
    'next/headers': { headers: async () => ({ get: () => 'test-signature' }) },
    'next/server': { after: () => {}, NextResponse: { json: Response.json } },
    '@supabase/supabase-js': { createClient: () => db },
    '@/lib/signals/server': {}, '@/lib/meta-capi': {}, '@/lib/signals/contracts': {},
    '@/lib/mailchimp': {}, '@/lib/transactional-emails': {}, '@/lib/lifecycle': {}, '@/lib/lifecycle-server': {},
  };
  const mod = { exports: {} };
  vm.runInNewContext(compile('app/api/stripe/webhook/route.ts'), {
    module: mod, exports: mod.exports, require: name => { if (!(name in mocks)) throw Error(name); return mocks[name]; },
    process: { env: { STRIPE_DAY_PASS_PRICE_ID: 'price_new', STRIPE_PREVIOUS_DAY_PASS_PRICE_ID: 'price_old' } },
    Response, Date, console,
  });
  const response = await mod.exports.POST({ text: async () => 'test-event' });
  return { status: response.status, grants };
}

test('webhook grants passes for new and previous prices only', async () => {
  for (const price of ['price_new', 'price_old']) {
    const result = await deliver(price);
    assert.equal(result.status, 200);
    assert.equal(result.grants.length, 1);
    assert.equal(result.grants[0].p_user_id, 'user');
  }
  const unrelated = await deliver('price_other');
  assert.equal(unrelated.status, 200);
  assert.equal(unrelated.grants.length, 0);
});
