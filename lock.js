// PIN lock helpers. The PIN is never stored: only a salted PBKDF2 hash of it, plus the PIN length
// so the keypad knows when to check. This is a screen lock, not encryption of the data.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AscentLock = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const enc = new TextEncoder();
  const C = () => globalThis.crypto;
  const toB64 = bytes => btoa(String.fromCharCode.apply(null, bytes));
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function hashPin(pin, salt, iterations) {
    const base = await C().subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await C().subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, 256);
    return toB64(new Uint8Array(bits));
  }

  const validPin = pin => typeof pin === 'string' && /^[0-9]{4,8}$/.test(pin);

  async function makeLock(pin, iterations = 150000) {
    if (!validPin(pin)) throw new Error('A PIN is 4 to 8 digits.');
    const salt = C().getRandomValues(new Uint8Array(16));
    return { salt: toB64(salt), iter: iterations, hash: await hashPin(pin, salt, iterations), len: pin.length, after: 60, fails: 0, until: 0 };
  }

  async function verify(pin, cfg) {
    if (!cfg || typeof pin !== 'string') return false;
    return (await hashPin(pin, fromB64(cfg.salt), cfg.iter)) === cfg.hash;
  }

  // Five free tries, then 30 seconds, doubling with every further miss, up to 10 minutes.
  const delayFor = fails => (fails < 5 ? 0 : Math.min(600, 30 * 2 ** (fails - 5)) * 1000);

  return { makeLock, verify, delayFor, validPin };
});
