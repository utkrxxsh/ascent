const test = require('node:test');
const assert = require('node:assert');
const K = require('./lock.js');

test('a PIN is checked, never stored', async () => {
  const cfg = await K.makeLock('2468', 1000);
  assert.strictEqual(await K.verify('2468', cfg), true);
  assert.strictEqual(await K.verify('2469', cfg), false);
  assert.strictEqual(await K.verify('', cfg), false);
  assert.strictEqual(await K.verify(2468, cfg), false);
  assert.strictEqual(cfg.len, 4);
  assert.ok(!JSON.stringify(cfg).includes('2468'));
  assert.deepStrictEqual([cfg.after, cfg.fails, cfg.until], [60, 0, 0]);
});

test('the same PIN gets a different salt and hash each time', async () => {
  const a = await K.makeLock('1357', 1000), b = await K.makeLock('1357', 1000);
  assert.notStrictEqual(a.salt, b.salt);
  assert.notStrictEqual(a.hash, b.hash);
  assert.strictEqual(await K.verify('1357', b), true);
});

test('only 4 to 8 digits are accepted', async () => {
  for (const bad of ['123', '123456789', 'abcd', '12 34', '', null]) assert.strictEqual(K.validPin(bad), false, String(bad));
  for (const ok of ['1234', '12345678', '0000']) assert.strictEqual(K.validPin(ok), true, ok);
  await assert.rejects(() => K.makeLock('12'), /4 to 8 digits/);
});

test('wrong guesses are slowed down', () => {
  assert.deepStrictEqual([0, 1, 4].map(K.delayFor), [0, 0, 0]);
  assert.deepStrictEqual([5, 6, 7].map(n => K.delayFor(n) / 1000), [30, 60, 120]);
  assert.strictEqual(K.delayFor(50) / 1000, 600);
});
