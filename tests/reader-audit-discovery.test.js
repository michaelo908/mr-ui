const test = require('node:test');
const assert = require('node:assert/strict');
const { discoverPages } = require('../lib/audit/discover.ts');

test('page discovery rejects internal and credential-bearing addresses', async () => {
  for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/', 'http://10.0.0.1/', 'http://user:pass@example.com/', 'file:///etc/passwd', 'http://localhost/']) {
    await assert.rejects(() => discoverPages(url));
  }
});
