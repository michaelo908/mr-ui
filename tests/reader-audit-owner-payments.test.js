const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/audit/metrics.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { module: mod, exports: mod.exports });
const payment = (properties, extra = {}) => ({ signal_name: 'audit.purchased', verified: true, is_test: true, properties, ...extra });
test('owner live payment events stay separate from customer activity', () => {
  const rows = [
    payment({ owner_test: true, audit_kind: 'mini', amount_total: 500 }),
    payment({ owner_test: true, audit_kind: 'comprehensive', amount_total: 5400 }),
    payment({ owner_test: false, audit_kind: 'mini', amount_total: 500 }, { is_test: false }),
    payment({ owner_test: true, audit_kind: 'mini', amount_total: 500 }, { verified: false }),
    payment({ owner_test: true, audit_kind: 'mini', amount_total: '500' }),
  ];
  const owners = mod.exports.ownerAuditPayments(rows);
  assert.equal(owners.count, 2);
  assert.equal(owners.grossUsd, 59);
  const metrics = mod.exports.auditMetrics(rows, []);
  assert.equal(metrics.activity.find(row => row.kind === 'mini').purchased, 1);
  assert.equal(metrics.activity.find(row => row.kind === 'comprehensive').purchased, 0);
});
