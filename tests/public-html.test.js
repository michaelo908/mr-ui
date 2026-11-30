const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');

function setup(addresses, result = { status: 200, body: 'Hello' }) {
  let selected, requests = 0;
  const request = (_url, options, callback) => {
    requests++;
    options.lookup('site.example', {}, (_error, address, family) => { selected = { address, family }; });
    const req = new EventEmitter();
    req.destroy = error => { req.emit('error', error); req.emit('close'); };
    req.end = () => process.nextTick(() => {
      const res = new EventEmitter();
      res.statusCode = result.status;
      res.headers = { 'content-type': 'text/html', location: result.location };
      res.resume = () => req.emit('close');
      callback(res);
      if (result.status === 200) { res.emit('data', Buffer.from(result.body)); res.emit('end'); req.emit('close'); }
    });
    return req;
  };
  const source = ts.transpileModule(fs.readFileSync('lib/audit/public-html.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const mocks = { 'node:dns/promises': { lookup: async () => addresses }, 'node:http': { request }, 'node:https': { request }, 'node:net': require('node:net') };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => mocks[name], Buffer, URL, setTimeout, clearTimeout });
  return { api: module.exports, getSelected: () => selected, getRequests: () => requests };
}

test('pins the validated IPv4 or IPv6 address used for the connection', async () => {
  for (const candidate of [{address:'8.8.8.8',family:4}, {address:'2001:4860:4860::8888',family:6}]) {
    const h = setup([candidate]);
    const result = await h.api.fetchPublicHtml(new URL('https://site.example/'), 100, 1000, 'test');
    assert.equal(result.html, 'Hello');
    assert.deepEqual(h.getSelected(), candidate);
  }
});

test('rejects private, mapped and mixed DNS answers before connecting', async () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', 'fc00::1', '::ffff:127.0.0.1', '2001:db8::1', '2002:7f00:1::1', '2001::1']) {
    const h = setup([{address, family: address.includes(':') ? 6 : 4}]);
    await assert.rejects(() => h.api.fetchPublicHtml(new URL('https://site.example/'), 100, 1000, 'test'), /public webpage/);
    assert.equal(h.getRequests(), 0);
  }
  const h = setup([{address:'8.8.8.8',family:4}, {address:'10.0.0.1',family:4}]);
  await assert.rejects(() => h.api.fetchPublicHtml(new URL('https://site.example/'), 100, 1000, 'test'), /public webpage/);
  assert.equal(h.getRequests(), 0);
});

test('does not follow redirects and stops oversized responses', async () => {
  const redirect = setup([{address:'8.8.8.8',family:4}], {status:302, location:'http://127.0.0.1/'});
  const response = await redirect.api.fetchPublicHtml(new URL('https://site.example/'), 4, 1000, 'test');
  assert.equal(response.location, 'http://127.0.0.1/');
  assert.equal(redirect.getRequests(), 1);
  const large = setup([{address:'8.8.8.8',family:4}], {status:200, body:'12345'});
  await assert.rejects(() => large.api.fetchPublicHtml(new URL('https://site.example/'), 4, 1000, 'test'), /too large/);
});
