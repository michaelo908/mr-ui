const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('session verification runs after the auth listener releases its lock', async () => {
  let effect, listener, locked = false, callsWhileLocked = 0;
  const timers = [];
  const win = { location: { search: '?next=%2Faudit%2Fexample', hash: '', href: '' }, localStorage: { getItem: () => null }, setTimeout: fn => timers.push(fn) };
  const client = { auth: {
    getUser: async () => { if (locked) callsWhileLocked++; return { data: { user: locked ? null : { id: 'verified' } } }; },
    onAuthStateChange: fn => { listener = fn; return { data: { subscription: { unsubscribe() {} } } }; },
  } };
  const react = { useMemo: fn => fn(), useState: x => [x, () => {}], useEffect: fn => { effect = fn; } };
  const mods = { react, 'react/jsx-runtime': { jsx: () => null, jsxs: () => null }, 'next/link': { default: () => null },
    '@/lib/supabase/client': { createClient: () => client },
    '@/lib/gravitas-workspace': { GRAVITAS_RESUME_MARKER_KEY: 'resume', GRAVITAS_RESUME_TARGET: '/jump-in', isValidResumeTarget: s => s === '/audit/example' },
    '@/lib/acquisition-funnels': { JUMP_IN_CONSENT_DISCLOSURE: '' } };
  const code = ts.transpileModule(fs.readFileSync('app/login/page.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const moduleObject = { exports: {} };
  vm.runInNewContext(code, { module: moduleObject, exports: moduleObject.exports, require: name => { if (!(name in mods)) throw Error(name); return mods[name]; }, window: win, URLSearchParams, process, console });
  moduleObject.exports.default();
  const cleanup = effect();
  await Promise.resolve(); await Promise.resolve();
  win.location.href = '';
  locked = true;
  const returned = listener('SIGNED_IN', { user: { id: 'verified' } });
  assert.equal(returned, undefined);
  assert.equal(callsWhileLocked, 0);
  assert.equal(timers.length, 1);
  locked = false;
  timers[0]();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(win.location.href, '/audit/example');
  cleanup();
});
