const test = require('node:test');
const assert = require('node:assert');
const Z = require('./zip.js');

const bytes = s => new TextEncoder().encode(s);

test('crc32 matches the standard check value', () => {
  assert.strictEqual(Z.crc32(bytes('123456789')), 0xCBF43926);
  assert.strictEqual(Z.crc32(new Uint8Array(0)), 0);
});

test('zip round trip keeps names and bytes, including binary, empty and unicode', () => {
  const bin = Uint8Array.from({ length: 5000 }, (_, i) => (i * 37) % 256);
  const files = [
    { name: 'ascent-data.json', data: bytes('{"days":{}}') },
    { name: 'photos/2026-12-23/2026-12-23-abc.jpg', data: bin },
    { name: 'empty.txt', data: new Uint8Array(0) },
    { name: 'notes/caf\u00E9 \u{1F4AA}.txt', data: bytes('hello') },
  ];
  const back = Z.readZip(Z.makeZip(files));
  assert.deepStrictEqual(back.map(f => f.name), files.map(f => f.name));
  back.forEach((f, i) => assert.deepStrictEqual(Array.from(f.data), Array.from(files[i].data)));
});

test('a damaged zip is refused', () => {
  const zip = Z.makeZip([{ name: 'a.txt', data: bytes('hello world') }]);
  const bad = zip.slice();
  bad[30 + 5] ^= 0xFF; // flip a byte of the stored data
  assert.throws(() => Z.readZip(bad), /damaged/);
  assert.throws(() => Z.readZip(bytes('not a zip at all, just text')), /not a zip/);
});

test('writes a zip that other tools can open', () => {
  const zip = Z.makeZip([{ name: 'a.txt', data: bytes('hello') }, { name: 'dir/b.bin', data: Uint8Array.from([1, 2, 3, 4]) }]);
  require('node:fs').writeFileSync(process.env.ZIP_OUT || require('node:os').tmpdir() + '/ascent-test.zip', zip);
});
