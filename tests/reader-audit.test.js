/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeUrls,
  stageBudget,
  BUDGETS,
  matchingDiscoverySource,
  joinPageContext, splitPageContext, normalizePageContexts,
} = require("../lib/audit/contracts.ts");
test("video context survives storage separately from reader intent and is bounded", () => {
  const video = "An explanation. ".repeat(450);
  const stored = normalizePageContexts([joinPageContext("Warm readers", video)], ["https://example.com/"])[0];
  assert.deepEqual(splitPageContext(stored), { reader: "Warm readers", video: video.trim() });
  const noIntent = normalizePageContexts([joinPageContext("", "A transcript.")], ["https://example.com/"])[0];
  assert.equal(splitPageContext(noIntent).video, "A transcript.");
  assert.throws(() => normalizePageContexts([joinPageContext("", "a".repeat(10001))], ["https://example.com/"]));
});
test("a Discovery Audit is carried only for the same homepage and owner", () => {
  const source = { id: "mini", user_id: "owner", kind: "mini", status: "completed", result: {}, source_keys: ["saved"], urls: ["https://example.com/"] };
  assert.equal(matchingDiscoverySource(source, "owner", "https://example.com/"), "mini");
  assert.equal(matchingDiscoverySource(source, "owner", "https://other.example/"), null);
  assert.throws(() => matchingDiscoverySource(source, "another-user", "https://example.com/"));
  assert.throws(() => matchingDiscoverySource({ ...source, source_keys: [] }, "owner", "https://example.com/"));
});
test("audit scope accepts only explicit URLs including the homepage", () => {
  assert.deepEqual(
    normalizeUrls(
      ["example.com", "https://example.com/about#team"],
      "comprehensive",
    ),
    ["https://example.com/", "https://example.com/about"],
  );
  assert.deepEqual(normalizeUrls(["https://example.com/en-au/"], "mini"), ["https://example.com/en-au/"]);
  assert.throws(() =>
    normalizeUrls(
      ["https://example.com/", "https://example.com/"],
      "comprehensive",
    ),
  );
  assert.throws(() =>
    normalizeUrls(
      ["https://example.com/", "https://example.com/about"],
      "mini",
    ),
  );
  assert.throws(() =>
    normalizeUrls(Array(6).fill("https://example.com/"), "comprehensive"),
  );
  assert.throws(() => normalizeUrls(["file:///etc/passwd"], "mini"));
  assert.throws(() =>
    normalizeUrls(["https://user:pass@example.com/"], "mini"),
  );
});
test("five-page stages stay within total token and retry allowances", () => {
  for (let n = 1; n <= 5; n++) {
    const p = stageBudget("comprehensive", n, false),
      s = stageBudget("comprehensive", n, true);
    assert.ok(p.input * n + s.input <= BUDGETS.comprehensive.input);
    assert.ok(p.output * n + s.output <= BUDGETS.comprehensive.output);
    assert.ok(
      2 *
        ((p.input * 10 + p.output * 50 + 18000) * n +
          s.input * 10 +
          s.output * 50) <=
        BUDGETS.comprehensive.reserve,
    );
  }
  const m = stageBudget("mini", 1, false);
  assert.ok(2 * (m.input * 10 + m.output * 50 + 18000) <= BUDGETS.mini.reserve);
});
test("Discovery sampling preserves the opening and reaches the end of the captured area", () => {
  const { calculateDiscoveryPositions } = require("../lib/sources.ts");
  const positions = calculateDiscoveryPositions(24000, 800, 16);
  assert.equal(positions.length, 16);
  assert.deepEqual(positions.slice(0, 3), [0, 800, 1600]);
  assert.equal(positions.at(-1), 23200);
  assert.ok(positions.every((p, i) => i === 0 || p > positions[i - 1]));
  assert.deepEqual(calculateDiscoveryPositions(800, 800, 8), [0]);
});
test("audit metrics retain unknown failure cost and correlate only identified visitors", () => {
  const { auditMetrics } = require("../lib/audit/metrics.ts");
  const events = [
    {
      signal_name: "audit.completed",
      verified: true,
      visitor_id: "v1",
      properties: { audit_kind: "mini" },
    },
    {
      signal_name: "audit.purchased",
      verified: true,
      visitor_id: "v1",
      properties: { audit_kind: "comprehensive" },
    },
    {
      signal_name: "audit.completed",
      verified: true,
      visitor_id: "v2",
      properties: { audit_kind: "mini" },
    },
    {
      signal_name: "audit.purchased",
      verified: true,
      visitor_id: null,
      properties: { audit_kind: "comprehensive" },
    },
  ];
  const result = auditMetrics(events, [
    {
      reserved_microusd: 263000,
      actual_microusd: null,
      metrics: {},
      reader_audits: { kind: "mini" },
    },
    {
      reserved_microusd: 263000,
      actual_microusd: 100000,
      metrics: { input_tokens: 1000, output_tokens: 100 },
      reader_audits: { kind: "mini" },
    },
  ]);
  assert.equal(result.conversion, 0.5);
  assert.equal(result.activity[0].completed, 2);
  assert.equal(result.activity[1].purchased, 2);
  assert.equal(result.costs[0].cost, 0.363);
  assert.equal(result.costs[0].uncertain, 1);
});

test("audit activity counts verified events by audit type", () => {
  const { auditMetrics } = require("../lib/audit/metrics.ts");
  const signal = (name, kind, verified = true) => ({ signal_name: name, verified, properties: { audit_kind: kind } });
  const result = auditMetrics([signal("audit.started", "mini"), signal("audit.completed", "mini"), signal("audit.failed", "mini"), signal("audit.failed", "mini"), signal("audit.remediation_opened", "comprehensive"), signal("audit.started", "mini", false)], []);
  assert.deepEqual(result.activity[0], { kind: "mini", purchased: 0, started: 1, completed: 1, failed: 2, handoffs: 0 });
  assert.equal(result.activity[1].handoffs, 1);
});

test("owner test completions are excluded from customer metrics but costs remain", () => {
  const { auditMetrics } = require("../lib/audit/metrics.ts");
  const result = auditMetrics([{signal_name:'audit.completed',verified:true,visitor_id:'owner',properties:{audit_kind:'mini',owner_test:true}},{signal_name:'audit.completed',verified:true,visitor_id:'customer',properties:{audit_kind:'mini'}}], [{reserved_microusd:100000,actual_microusd:100000,metrics:{},reader_audits:{kind:'mini'}}]);
  assert.equal(result.ownerTests, 1);
  assert.equal(result.activity[0].completed, 1);
  assert.equal(result.miniVisitors, 1);
  assert.equal(result.costs[0].cost, 0.1);
});

test("readiness HTML observations preserve technical uncertainty and do not follow links", () => {
 const {supportingHtmlEvidence}=require("../lib/audit/html-evidence.ts");
 const result=supportingHtmlEvidence('<h1>Clear purpose</h1><meta name="robots" content="noindex"><script>"<h1>Fake heading</h1>"</script><script type="application/ld+json">{}</script>',200,'text/html');
 assert.match(result,/H1: Clear purpose/);assert.match(result,/robots: noindex/);assert.doesNotMatch(result,/Fake heading/);assert.match(result,/accuracy not verified/);assert.match(result,/crawler-specific responses.*not tested/);
});
