const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync('lib/day-pass-prices.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const moduleObject = { exports: {} };
vm.runInNewContext(source, { module: moduleObject, exports: moduleObject.exports });
const { isDayPassPrice } = moduleObject.exports;

test('current and explicitly configured previous pass prices are recognised', () => {
  assert.equal(isDayPassPrice('price_new', 'price_new', 'price_old'), true);
  assert.equal(isDayPassPrice('price_old', 'price_new', 'price_old'), true);
  assert.equal(isDayPassPrice('price_other', 'price_new', 'price_old'), false);
  assert.equal(isDayPassPrice('price_old', 'price_new'), false);
  assert.equal(isDayPassPrice(null, 'price_new', 'price_old'), false);
});
