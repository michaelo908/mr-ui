const test = require('node:test');
const assert = require('node:assert/strict');
const { hasAuditOwnerAccess } = require('../lib/audit/owner-access.ts');
test('owner access requires the configured and verified account', () => {
  const previous = process.env.AUDIT_OWNER_TEST_EMAIL;
  try {
    delete process.env.AUDIT_OWNER_TEST_EMAIL;
    const owner = { email: 'owner@example.com', email_confirmed_at: '2026-01-01' };
    assert.equal(hasAuditOwnerAccess(owner), false);
    process.env.AUDIT_OWNER_TEST_EMAIL = ' OWNER@example.com ';
    assert.equal(hasAuditOwnerAccess(owner), true);
    assert.equal(hasAuditOwnerAccess({ ...owner, email_confirmed_at: null }), false);
    assert.equal(hasAuditOwnerAccess({ ...owner, email: 'other@example.com' }), false);
    assert.equal(hasAuditOwnerAccess(null), false);
  } finally {
    if (previous === undefined) delete process.env.AUDIT_OWNER_TEST_EMAIL;
    else process.env.AUDIT_OWNER_TEST_EMAIL = previous;
  }
});
