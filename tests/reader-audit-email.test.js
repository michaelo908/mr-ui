const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('audit delivery email contains a short escaped summary and an account login link', () => {
  const source = ts.transpileModule(fs.readFileSync('lib/transactional-emails.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, URL, Intl, Date });
  const id = '12345678-1234-1234-1234-123456789abc';
  const email = module.exports.readerAuditReadyEmail('https://example.com', id, 'Readers see <great> promise. Some details are unclear. A third sentence.');
  assert.match(email.html, /&lt;great&gt;/);
  assert.doesNotMatch(email.html, /A third sentence/);
  assert.match(email.text, /different from your payment email/i);
  assert.match(email.text, /no need to purchase again/i);
  const link = email.text.match(/https:\/\/\S+/)[0];
  assert.equal(new URL(link).searchParams.get('next'), `/audit?report=${id}`);
  assert.throws(() => module.exports.readerAuditReadyEmail('https://example.com', 'bad', 'Summary.'));
});

test('delivery is disabled by default and sends once for a completed owned checkout', async () => {
  const source = ts.transpileModule(fs.readFileSync('lib/audit/delivery.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const calls = [];
  const db = { from: () => ({ upsert: async () => ({ error: null }), update: value => ({ eq: () => ({ eq: async () => { calls.push(value.status); return { error: null }; } }) }) }), rpc: async () => ({ data: true, error: null }) };
  const env = { NEXT_PUBLIC_APP_URL: 'https://example.com', RESEND_API_KEY: 'test', STRIPE_SECRET_KEY: 'sk_live_placeholder' };
  const stripe = { checkout: { sessions: { retrieve: async () => ({ metadata: { user_id: 'owner' }, payment_status: 'paid', livemode: true, customer_details: { email: 'owner@example.com' } }) } } };
  class Resend { constructor() { this.emails = { send: async (message, options) => { assert.equal(message.from, 'Multirrupt <support@multirrupt.ai>'); calls.push(options.idempotencyKey); return { error: null }; } }; } }
  const requireMock = name => name === 'server-only' ? {} : name === 'resend' ? { Resend } : name === '@/lib/supabase/stripe' ? { stripe } : name === '@/lib/transactional-emails' ? { readerAuditReadyEmail: () => ({ subject: 'Ready', html: 'Ready', text: 'Ready' }) } : name === './server' ? { auditAdmin: () => db } : require(name);
  vm.runInNewContext(source, { module, exports: module.exports, require: requireMock, process: { env }, crypto: { randomUUID: () => 'lease' }, Date });
  const job = { id: 'id', status: 'completed', kind: 'mini', user_id: 'owner', result: { summary: 'Summary.' }, entitlement_key: 'checkout:session' };
  await module.exports.deliverReaderAudit(job);
  assert.equal(calls.length, 0);
  env.AUDIT_DELIVERY_MODE = 'test';
  env.AUDIT_DELIVERY_TEST_RECIPIENT = 'test@example.com';
  env.AUDIT_DELIVERY_TEST_AUDIT_ID = 'different-id';
  await module.exports.deliverReaderAudit(job);
  assert.equal(calls.length, 0);
  env.AUDIT_DELIVERY_MODE = 'live';
  await module.exports.deliverReaderAudit(job);
  assert.deepEqual(calls, ['reader-audit-id', 'sent']);
  stripe.checkout.sessions.retrieve = async () => ({ metadata: { user_id: 'owner' }, payment_status: 'paid', livemode: false });
  await assert.rejects(() => module.exports.deliverReaderAudit(job), /checkout does not match/);
  env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
  await assert.rejects(() => module.exports.deliverReaderAudit(job), /not configured/);
});

test('a completed report is queued when delivery configuration is missing and can be sent later', async () => {
  const source = ts.transpileModule(fs.readFileSync('lib/audit/delivery.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  let queued = false, sent = false;
  const db = { from: () => ({ upsert: async () => { queued = true; return { error: null }; }, update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }), rpc: async () => ({ data: true, error: null }) };
  const env = { AUDIT_DELIVERY_MODE: 'live', NEXT_PUBLIC_APP_URL: 'https://example.com', STRIPE_SECRET_KEY: 'sk_live_placeholder' };
  const stripe = { checkout: { sessions: { retrieve: async () => ({ metadata: { user_id: 'owner' }, payment_status: 'paid', livemode: true, customer_details: { email: 'owner@example.com' } }) } } };
  class Resend { constructor() { this.emails = { send: async () => { sent = true; return { error: null }; } }; } }
  const mocks = { 'server-only': {}, resend: { Resend }, '@/lib/supabase/stripe': { stripe }, '@/lib/transactional-emails': { readerAuditReadyEmail: () => ({ subject: 'Ready', html: 'Ready', text: 'Ready' }) }, './server': { auditAdmin: () => db } };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name] || require(name), process: { env }, crypto: { randomUUID: () => 'lease' }, Date });
  const job = { id: 'id', status: 'completed', kind: 'mini', user_id: 'owner', result: { summary: 'Summary.' }, entitlement_key: 'checkout:session' };
  await assert.rejects(() => module.exports.deliverReaderAudit(job), /not configured/);
  assert.equal(queued, true);
  assert.equal(sent, false);
  env.RESEND_API_KEY = 'restored';
  await module.exports.deliverReaderAudit(job);
  assert.equal(sent, true);
});
