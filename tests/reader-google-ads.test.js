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

function browser(hostname, landing, initialConsent) {
  const { readFileSync } = require("node:fs");
  const { runInNewContext } = require("node:vm");
  const ts = require("typescript");
  const integration = require("../lib/google-ads-purchase.ts");
  const storage = new Map([["readerSideGoogleAdsConsentV1", initialConsent]]);
  const scripts = [];
  const dryRuns = [];
  const requests = [];
  const effects = [];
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
    document: { createElement: () => ({}), head: { append: (element) => scripts.push(element) } },
    fetch: async (url) => {
      requests.push(url);
      return { status: 200, json: async () => ({ transaction_id: "pi_paid", value: 5, currency: "USD" }) };
    },
    require: (name) => ({
      "react/jsx-runtime": { jsx() {}, jsxs() {} },
      react: { useEffect: (effect) => effects.push(effect), useSyncExternalStore: (_, snapshot) => snapshot() },
      "@/lib/google-ads-purchase": {
        ...integration,
        googleAdsMode: (host) => host === "www.multirrupt.ai" ? "live" : integration.googleAdsMode(host),
      },
    })[name],
  });
  return {
    window, scripts, dryRuns, requests,
    render() {
      module.exports.default({ landing });
      effects.shift()();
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
  assert.equal(configurations[0][2].page_location, "https://www.multirrupt.ai/reader-side?gclid=example");
});

test("staging purchase stays local and repeated renders produce one event", async () => {
  const staging = browser("gravitas-staging.multirrupt.ai", false, "granted");
  staging.render();
  staging.render();
  await new Promise(setImmediate);
  assert.equal(staging.scripts.length, 0);
  assert.equal(staging.window.dataLayer, undefined);
  assert.deepEqual(staging.dryRuns, [{ transaction_id: "pi_paid", value: 5, currency: "USD" }]);

  const denied = browser("gravitas-staging.multirrupt.ai", false, "denied");
  denied.render();
  assert.deepEqual(denied.requests, []);
});
