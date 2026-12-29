// Renders the real app.js against a stubbed browser and taps through the main screens.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const listeners = {};
const els = {};
const gen = () => ({
  innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, className: '', children: [], onclick: null,
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, addEventListener() {}, appendChild() {},
  remove() {}, click() {}, querySelectorAll: () => [], querySelector: () => null, getContext: () => new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}) }),
});
const view = { innerHTML: '', querySelectorAll: () => [], addEventListener: (n, f) => (listeners['view:' + n] = f) };
const nav = { querySelectorAll: () => [], addEventListener: (n, f) => (listeners['nav:' + n] = f) };
const store = new Map();
const ctx = {
  console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, URL, Blob, TextEncoder, TextDecoder, Promise, Date, Math, JSON, Object, Array, Set, Map, Number, String,
  URLSearchParams, Uint8Array, Response: typeof Response === 'undefined' ? undefined : Response, crypto: require('node:crypto').webcrypto, atob, btoa, fetch: async () => { throw new Error('offline'); },
  localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  navigator: {}, location: { origin: 'https://example.test', pathname: '/ascent/', search: '', href: '' }, history: { replaceState() {} },
  alert() {}, confirm: () => true, prompt: () => null,
  document: {
    querySelector: s => (s === '#view' ? view : s === 'nav' ? nav : els[s] || (els[s] = gen())),
    querySelectorAll: () => [], createElement: () => gen(), body: gen(), addEventListener() {}, visibilityState: 'visible',
  },
};
ctx.window = ctx; ctx.self = ctx; ctx.matchMedia = () => ({ matches: true }); ctx.scrollTo = () => {};
vm.createContext(ctx);
for (const f of ['logic.js', 'photos.js', 'zip.js', 'sync.js', 'lock.js', 'app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });

const run = code => vm.runInContext(code, ctx);
const go = t => listeners['nav:click']({ target: { closest: () => ({ dataset: { tab: t } }) } });
const clickRow = (field, value) => listeners['view:click']({ target: { id: '', closest: s => (s === '.row button[data-v]' ? { dataset: { v: value }, parentElement: { dataset: { f: field }, children: [] }, classList: { toggle() {}, remove() {}, add() {} } } : null) } });
const input = (dataset, value) => listeners['view:input']({ target: { dataset, value, type: 'text', closest: () => null } });
const has = (...needles) => needles.forEach(n => assert.ok(view.innerHTML.includes(n), 'missing: ' + n));
const hasNot = (...needles) => needles.forEach(n => assert.ok(!view.innerHTML.includes(n), 'unexpected: ' + n));
const reset = () => { run('db.days = {}; render()'); };

test('home renders with the strip, hero and skip card', () => {
  reset();
  has('class="strip"', 'class="ring"', '0/10', 'Not today', 'Light day', 'Day off', 'data-f="skip"');
  hasNot('undefined', 'NaN');
});

test('Active day card explains why the day counts', () => {
  reset();
  has('Not active yet', 'A workout, a run');
  run('db.days[cur()] = { runKm: 3, steps: 9000 }; render()');
  has('Active day', 'Run 3 km', '9,000 steps', 'activecard active');
  run('db.days[cur()] = { steps: 4500 }; render()');
  has('Light movement', '4,500 steps');
  go('home');
  has('Active days');
  hasNot('undefined', 'NaN');
});

test('Light day skips effort habits and keeps four guardrails', () => {
  reset();
  clickRow('skip', 'lite');
  assert.strictEqual(run('db.days[cur()].skip'), 'lite');
  has('Light day. Just sleep, eating, smoking and drinking.', '0/4', 'skip-lite', 'Sleep, eating, smoking and drinking still count');
  assert.ok(run('csv()').includes(',light,'));
  hasNot('undefined', 'NaN');
});

test('Day off shows a dash, never turns gold, and tapping again clears it', () => {
  reset();
  clickRow('skip', 'hard');
  assert.strictEqual(run('db.days[cur()].skip'), 'hard');
  has('Day off. Nothing is expected today.', 'skip-hard', 'A cigarette or drink you log still counts');
  hasNot('hero gold', 'NaN');
  assert.ok(run('csv()').includes(',off,'));
  clickRow('skip', 'hard');
  assert.strictEqual(run('db.days[cur()].skip'), undefined);
});

test('an old skip flag reads as a Light day', () => {
  reset();
  run('db.days[cur()] = { skip: true }; render()');
  has('Light day. Just sleep, eating, smoking and drinking.', 'skip-lite');
});

test('a done habit still counts on a Light day', () => {
  reset();
  run('db.days[cur()] = { skip: "lite", workout: "done", sleep: 8 }; render()');
  assert.deepStrictEqual(run('JSON.stringify(L.habitScore(db.days[cur()]))').includes('"total":4'), true);
});

test('steps are typed on Home and saved as a number', () => {
  reset();
  has('data-f="steps"', 'class="stepsin"', 'goal 8,000');
  hasNot('from your watch');
  input({ f: 'steps' }, '9,500');
  assert.strictEqual(run('db.days[cur()].steps'), 9500);
  input({ f: 'steps' }, '9500x');
  assert.strictEqual(run('db.days[cur()].steps'), 9500);
  input({ f: 'steps' }, '999999');
  assert.strictEqual(run('db.days[cur()].steps'), 9500);
  run('render()');
  has('value="9500"');
  assert.ok(run('csv()').includes('steps'));
  input({ f: 'steps' }, '8500');
  run('render()');
  has('1/10');
  go('motivation');
  has('Daily steps goal', 'data-s="stepGoal"');
  input({ s: 'stepGoal' }, '10000');
  assert.strictEqual(run('db.settings.stepGoal'), '10000');
  go('home');
  has('goal 10,000', '0/10');
  input({ s: 'stepGoal' }, '');
  run('delete db.settings.stepGoal; render()');
  has('goal 8,000');
  input({ f: 'steps' }, '');
  assert.strictEqual(run('db.days[cur()].steps'), undefined);
});

test('weight, feelings and one line are saved from the screens', () => {
  reset();
  go('workout');
  has('data-f="weight"', 'inputmode="decimal"');
  input({ f: 'weight' }, '72,46');
  assert.strictEqual(run('db.days[cur()].weight'), 72.5);
  go('motivation');
  has('Feeling (pick up to 3)', 'data-f="line"', 'in moods', 'Rough day mode');
  input({ f: 'line' }, 'ran 5k');
  assert.strictEqual(run('db.days[cur()].line'), 'ran 5k');
  go('home');
  has('Note: ran 5k');
});

test('the menu drawer holds weight, sync, health and lock cards', () => {
  run('openDrawer()');
  const html = run('drawerEl ? drawerEl.innerHTML : ""');
  ['Weight', 'Your name', 'Sync with Dropbox', 'App lock', 'Manual backup'].forEach(n => assert.ok(html.includes(n), 'drawer missing ' + n));
  run('closeDrawer()');
});
