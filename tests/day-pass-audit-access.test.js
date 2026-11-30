const test = require('node:test');
const assert = require('node:assert/strict');
const { canWorkOnAudit } = require('../lib/audit/editor-access.ts');
test('audit editing accepts subscribers and enabled active passes only', () => {
  assert.equal(canWorkOnAudit('subscriber', false), true);
  assert.equal(canWorkOnAudit('subscriber', true), true);
  assert.equal(canWorkOnAudit('day_pass', true), true);
  assert.equal(canWorkOnAudit('day_pass', false), false);
  assert.equal(canWorkOnAudit('jump_in', true), false);
  assert.equal(canWorkOnAudit('expired', true), false);
});
