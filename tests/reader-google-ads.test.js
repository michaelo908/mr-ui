const test = require("node:test");
const assert = require("node:assert/strict");
const { googleAdsMode, verifiedGoogleAdsPurchase } = require("../lib/google-ads-purchase.ts");

const paid = {
  livemode: true,
  mode: "payment",
  status: "complete",
  payment_status: "paid",
  payment_intent: "pi_abc123",
  currency: "usd",
  amount_total: 500,
  metadata: { user_id: "owner", reader_audit_kind: "mini" },
};

test("paid audit purchase uses Stripe amount, currency and PaymentIntent", () => {
  assert.deepEqual(verifiedGoogleAdsPurchase(paid, "owner", true), {
    transaction_id: "pi_abc123", value: 5, currency: "USD",
  });
  const discounted = {
    ...paid, amount_total: 5400,
    metadata: { ...paid.metadata, reader_audit_kind: "comprehensive" },
  };
  assert.equal(verifiedGoogleAdsPurchase(discounted, "owner", true).value, 54);
  assert.equal(verifiedGoogleAdsPurchase({ ...discounted, amount_total: 5900 }, "owner", true).value, 59);
  assert.equal(verifiedGoogleAdsPurchase({ ...paid, currency: "jpy" }, "owner", true).value, 500);
  assert.equal(verifiedGoogleAdsPurchase({ ...paid, currency: "kwd" }, "owner", true).value, 0.5);
});

test("rejects unsigned ownership claims, unfinished checkouts, unrelated products and wrong Stripe mode", () => {
  for (const change of [
    { payment_status: "unpaid" }, { payment_status: "no_payment_required" },
    { status: "expired" }, { status: "open" }, { mode: "subscription" },
    { livemode: false }, { currency: null }, { amount_total: 0 },
    { payment_intent: null }, { metadata: { user_id: "other", reader_audit_kind: "mini" } },
    { metadata: { user_id: "owner", reader_audit_kind: "readiness" } },
  ]) assert.equal(verifiedGoogleAdsPurchase({ ...paid, ...change }, "owner", true), null);

  assert.equal(verifiedGoogleAdsPurchase(paid, "owner", false), null);
  assert.ok(verifiedGoogleAdsPurchase({ ...paid, livemode: false }, "owner", false));
});

test("the production toggle cannot enable live sending from staging or a preview", () => {
  const previous = process.env.NEXT_PUBLIC_READER_GOOGLE_ADS;
  try {
    delete process.env.NEXT_PUBLIC_READER_GOOGLE_ADS;
    assert.equal(googleAdsMode("www.multirrupt.ai"), null);
    process.env.NEXT_PUBLIC_READER_GOOGLE_ADS = "true";
    assert.equal(googleAdsMode("www.multirrupt.ai"), "live");
    assert.equal(googleAdsMode("gravitas-staging.multirrupt.ai"), "dry-run");
    assert.equal(googleAdsMode("mr-ui-preview.vercel.app"), null);
    assert.equal(googleAdsMode("localhost"), null);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_READER_GOOGLE_ADS;
    else process.env.NEXT_PUBLIC_READER_GOOGLE_ADS = previous;
  }
});

function browser(hostname, landing, initialConsent, sharedStorage) {
  const { readFileSync } = require("node:fs");
  const { runInNewContext } = require("node:vm");
  const ts = require("typescript");
  const integration = require("../lib/google-ads-purchase.ts");
  const storage = sharedStorage ?? new Map([["readerSideGoogleAdsConsentV1", initialConsent]]);
  const scripts = [];
  const dryRuns = [];
  const requests = [];
  const effects = [];
  const document = Object.assign(new EventTarget(), { createElement: () => ({}), getElementById: () => ({}), head: { append: (element) => scripts.push(element) } });
  const window = new EventTarget();
  window.location = new URL(`https://${hostname}${landing ? "/reader-side?gclid=example" : "/audit?checkout=cs_test_example"}`);
  window.addEventListener("reader-google-ads-dry-run", (event) => dryRuns.push(event.detail));
  const module = { exports: {} };
  const source = ts.transpileModule(readFileSync("components/ReaderGoogleAds.tsx", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  runInNewContext(source, {
    module, exports: module.exports, window, Event, CustomEvent, URL, URLSearchParams, AbortController,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    document, process,
    fetch: async (url) => {
      requests.push(url);
      return { status: 200, json: async () => [{ transaction_id: "pi_paid", value: 5, currency: "USD" }] };
    },
    require: (name) => ({
      "react-dom": { createPortal: (content) => content },
      "react/jsx-runtime": { jsx() {}, jsxs() {} },
      "next/navigation": { usePathname: () => window.location.pathname, useSearchParams: () => window.location.searchParams },
      "@/lib/google-ads-link": { GOOGLE_ADS_CONSENT_KEY: "readerSideGoogleAdsConsentV1", GOOGLE_ADS_LINK_KEY: "googleAdsLink" },
      react: { useEffect: (effect) => effects.push(effect), useSyncExternalStore: (_, snapshot) => snapshot() },
      "@/lib/google-ads-purchase": {
        ...integration,
        googleAdsMode: (host) => host === "www.multirrupt.ai" ? "live" : integration.googleAdsMode(host),
      },
    })[name],
  });
  return {
    window, scripts, dryRuns, requests, storage,
    render() {
      module.exports.default({ landing });
      effects.splice(0).forEach((effect) => effect());
    },
  };
}

test("consent gates the Google tag and repeated renders configure it once", () => {
  const denied = browser("www.multirrupt.ai", true, "denied");
  denied.render();
  assert.equal(denied.scripts.length, 0);
  const allowed = browser("www.multirrupt.ai", true, "granted");
  allowed.render();
  allowed.render();
  assert.equal(allowed.scripts.length, 1);
  const configurations = allowed.window.dataLayer.filter((command) => command[0] === "config");
  assert.equal(configurations.length, 1);
  assert.equal(configurations[0][2].page_location, "https://www.multirrupt.ai/?gclid=example");
});

test("staging purchase stays local and repeated renders produce one event", async () => {
  const staging = browser("gravitas-staging.multirrupt.ai", false, "granted");
  staging.render();
  staging.render();
  await new Promise(setImmediate);
  assert.equal(staging.scripts.length, 0);
  assert.equal(staging.window.dataLayer, undefined);
  assert.deepEqual(staging.dryRuns, [{ transaction_id: "pi_paid", value: 5, currency: "USD" }]);

  const refreshed = browser("gravitas-staging.multirrupt.ai", false, "granted", staging.storage);
  refreshed.render();
  await new Promise(setImmediate);
  assert.deepEqual(refreshed.dryRuns, []);

  const denied = browser("gravitas-staging.multirrupt.ai", false, "denied");
  denied.render();
  assert.deepEqual(denied.requests, []);
});

test("server verifies Day Pass price and a subscription's first collected invoice payment", async () => {
  const { readFileSync } = require("node:fs");
  const { runInNewContext } = require("node:vm");
  const ts = require("typescript");
  const module = { exports: {} };
  const stripe = {
    checkout: { sessions: { listLineItems: async () => ({ data: [{ price: { id: price } }] }) } },
    invoices: { retrieve: async () => ({ id: "in_initial", livemode: false, status: "paid", billing_reason: reason }) },
    invoicePayments: { list: async () => ({ data: [{
      livemode: false, status: "paid", payment: { type, payment_intent: "pi_subscription" },
      amount_paid: 8700, currency: "usd",
    }] }) },
  };
  let price = "price_pass";
  let reason = "subscription_create";
  let type = "payment_intent";
  const source = ts.transpileModule(readFileSync("lib/google-ads-server.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(source, {
    module, exports: module.exports, process: { env: {
      STRIPE_DAY_PASS_PRICE_ID: "price_pass", STRIPE_PRICE_ID: "price_subscription",
    } },
    require: (name) => ({
      "server-only": {}, "node:crypto": require("node:crypto"),
      "@/lib/supabase/stripe": { stripe }, "@/lib/audit/server": {},
      "@/lib/day-pass-prices": require("../lib/day-pass-prices.ts"),
      "./google-ads-purchase": require("../lib/google-ads-purchase.ts"),
      "./google-ads-link": {},
    })[name],
  });
  const verify = module.exports.verifiedCheckoutConversions;
  const checkout = { ...paid, livemode: false, amount_total: 2900, metadata: { reader_side_pass_owner: "owner" } };
  assert.equal((await verify(checkout, false, "owner"))[0].value, 29);
  assert.equal((await verify(checkout, false, "other")).length, 0);
  assert.equal((await verify({ ...checkout, payment_status: "unpaid" }, false, "owner")).length, 0);
  assert.equal((await verify(checkout, true, "owner")).length, 0);

  price = "price_subscription";
  const subscription = { ...checkout, mode: "subscription", invoice: "in_initial", metadata: { user_id: "owner" } };
  assert.deepEqual((await verify(subscription, false, "owner"))[0], {
    transaction_id: "pi_subscription", value: 87, currency: "USD",
  });
  assert.equal((await verify(subscription, false)).length, 1);
  type = "payment_record";
  assert.equal((await verify(subscription, false, "owner")).length, 0);
  type = "payment_intent";
  reason = "subscription_cycle";
  assert.equal((await verify(subscription, false, "owner")).length, 0);
  price = "price_unrelated";
  assert.equal((await verify(checkout, false)).length, 0);
});
