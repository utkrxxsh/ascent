const test = require('node:test');
const assert = require('node:assert');
const S = require('./sync.js');

const bytes = s => new TextEncoder().encode(s);
const text = b => new TextDecoder().decode(b);
const APP_KEY = 'testappkey', REDIRECT = 'https://utkrxxsh.github.io/ascent/';

// An in-memory stand-in for the Dropbox endpoints this app uses.
function mockDropbox() {
  const files = new Map(); // path (lower case) -> Uint8Array
  const st = { access: 'A0', refreshes: 0, calls: [], expireNext: false };
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  async function fetch(url, init = {}) {
    const u = new URL(url);
    st.calls.push(u.pathname);
    if (u.pathname === '/oauth2/token') {
      const p = new URLSearchParams(init.body);
      if (p.get('client_id') !== APP_KEY) return json({ error: 'invalid_client' }, 400);
      if (p.get('grant_type') === 'authorization_code') {
        if (p.get('code') !== 'good-code' || !p.get('code_verifier') || p.get('redirect_uri') !== REDIRECT) return json({ error: 'invalid_grant', error_description: 'bad code' }, 400);
        st.access = 'A1';
        return json({ access_token: 'A1', refresh_token: 'R1', expires_in: 14400, account_id: 'dbid:1' });
      }
      if (p.get('grant_type') === 'refresh_token' && p.get('refresh_token') === 'R1') {
        st.refreshes++; st.access = 'A' + (st.refreshes + 1);
        return json({ access_token: st.access, expires_in: 14400 });
      }
      return json({ error: 'invalid_grant' }, 400);
    }
    if ((init.headers || {}).Authorization !== 'Bearer ' + st.access) return json({ error: 'expired_access_token' }, 401);
    const arg = (init.headers || {})['Dropbox-API-Arg'] ? JSON.parse(init.headers['Dropbox-API-Arg']) : null;
    if (u.pathname === '/2/files/upload') { files.set(arg.path.toLowerCase(), new Uint8Array(init.body)); return json({ name: arg.path }); }
    if (u.pathname === '/2/files/download') {
      const f = files.get(arg.path.toLowerCase());
      return f ? new Response(f, { status: 200 }) : json({ error_summary: 'path/not_found/.' }, 409);
    }
    if (u.pathname === '/2/files/list_folder') {
      const body = JSON.parse(init.body), prefix = body.path.toLowerCase() + '/';
      st.lastPrefix = prefix;
      const names = [...files.keys()].filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
      if (!names.length) return json({ error_summary: 'path/not_found/.' }, 409);
      return json({ entries: names.slice(0, 2).map(name => ({ name })), has_more: names.length > 2, cursor: 'c' + 2, _all: names });
    }
    if (u.pathname === '/2/files/list_folder/continue') {
      const prefix = st.lastPrefix;
      const names = [...files.keys()].filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
      return json({ entries: names.slice(2).map(name => ({ name })), has_more: false });
    }
    if (u.pathname === '/2/files/delete_v2') {
      const p = JSON.parse(init.body).path.toLowerCase();
      return files.delete(p) ? json({ metadata: {} }) : json({ error_summary: 'path_lookup/not_found/.' }, 409);
    }
    return json({ error: 'unknown ' + u.pathname }, 404);
  }
  return { fetch, files, st };
}

function device(server, tokens) {
  const photos = new Map();
  let saved = tokens;
  const dropbox = S.createDropbox({ fetch: server.fetch, appKey: APP_KEY, redirectUri: REDIRECT, tokens, onTokens: t => { saved = t; } });
  const io = {
    hasPhoto: async id => photos.has(id), getPhoto: async id => photos.get(id), putPhoto: async (id, b) => { photos.set(id, b); }, removePhoto: async id => { photos.delete(id); },
  };
  return { dropbox, io, photos, tokens: () => saved };
}

test('PKCE challenge matches the RFC 7636 example', async () => {
  assert.strictEqual(await S.challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const v = S.randomString(64);
  assert.strictEqual(v.length, 64);
  assert.match(v, /^[A-Za-z0-9_-]+$/);
});

test('encryption: round trip, wrong passphrase, key export, and only sensitive text is touched', async () => {
  const { key, info } = await S.newEncryption('correct horse', 1000);
  assert.ok(await S.openEncryption('correct horse', info));
  assert.strictEqual(await S.openEncryption('wrong', info), null);
  const data = {
    days: { '2026-12-23': { mood: 4, q1: 'felt low <b>', q2: '', journal: 'old', win: 'ran', topic: 'graphs', wNote: 'felt strong' } },
    settings: { why: 'be steady', goals: { workouts: 4 } },
    reviews: { '2026-12-21': { well: 'a', slipped: 'b', focus: 'c' } },
    urges: [{ note: 'unsent text', held: true }], photos: {}, meta: S.emptyMeta(),
  };
  const sealed = await S.encryptData(key, data);
  const d = sealed.days['2026-12-23'];
  assert.ok(S.isEnc(d.q1) && S.isEnc(d.journal) && S.isEnc(d.win));
  assert.strictEqual(d.mood, 4);
  assert.strictEqual(d.q2, '');
  assert.strictEqual(d.topic, 'graphs');
  assert.ok(S.isEnc(sealed.settings.why) && sealed.settings.goals.workouts === 4);
  assert.ok(S.isEnc(sealed.reviews['2026-12-21'].focus) && S.isEnc(sealed.urges[0].note));
  assert.ok(!JSON.stringify(sealed).includes('felt low') && !JSON.stringify(sealed).includes('unsent text'));
  assert.deepStrictEqual(await S.decryptData(key, sealed), data);
  const again = await S.importKey(await S.exportKey(key));
  assert.deepStrictEqual(await S.decryptData(again, sealed), data);
  assert.notStrictEqual((await S.encryptData(key, data)).days['2026-12-23'].q1, d.q1); // random IV each time
});

test('merge: newer edit per day wins, other days are kept, photos union minus deletions', () => {
  const local = {
    days: { '2026-12-20': { mood: 2 }, '2026-12-21': { mood: 3 } }, settings: { why: 'old' }, reviews: {}, urges: [],
    photos: { '2026-12-21': ['p1'] }, meta: { t: { '2026-12-20': 100, '2026-12-21': 500 }, tOther: 10, deleted: [] },
  };
  const remote = {
    days: { '2026-12-21': { mood: 5 }, '2026-12-22': { mood: 1 } }, settings: { why: 'new' }, reviews: {}, urges: [],
    photos: { '2026-12-21': ['p2', 'p3'] }, meta: { t: { '2026-12-21': 400, '2026-12-22': 300 }, tOther: 20, deleted: ['p3'] },
  };
  const m = S.merge(local, remote);
  assert.deepStrictEqual(m.days, { '2026-12-20': { mood: 2 }, '2026-12-21': { mood: 3 }, '2026-12-22': { mood: 1 } });
  assert.strictEqual(m.settings.why, 'new');
  assert.deepStrictEqual(m.photos, { '2026-12-21': ['p1', 'p2'] });
  assert.deepStrictEqual(m.meta.t, { '2026-12-20': 100, '2026-12-21': 500, '2026-12-22': 300 });
  assert.strictEqual(m.meta.tOther, 20);
  assert.deepStrictEqual(m.meta.deleted, ['p3']);
  const flipped = S.merge(remote, local);
  assert.deepStrictEqual(flipped.days, m.days);
  assert.deepStrictEqual(S.merge(local, null).days, local.days);
  assert.deepStrictEqual(S.merge(S.emptyData(), remote).days, remote.days);
});

test('Dropbox client: sign-in URL, code exchange, refresh, retry on 401, and files', async () => {
  const server = mockDropbox();
  let saved = null;
  const db = S.createDropbox({ fetch: server.fetch, appKey: APP_KEY, redirectUri: REDIRECT, onTokens: t => { saved = t; } });
  const url = new URL(db.authUrl({ state: 'st', challenge: 'ch' }));
  assert.strictEqual(url.origin + url.pathname, 'https://www.dropbox.com/oauth2/authorize');
  assert.strictEqual(url.searchParams.get('token_access_type'), 'offline');
  assert.strictEqual(url.searchParams.get('code_challenge_method'), 'S256');
  assert.strictEqual(url.searchParams.get('redirect_uri'), REDIRECT);
  await assert.rejects(() => db.exchangeCode('bad', 'v'), /bad code/);
  await db.exchangeCode('good-code', 'verifier');
  assert.strictEqual(saved.refresh, 'R1');
  await db.upload('/data.json', bytes('hello'));
  assert.strictEqual(text(await db.download('/data.json')), 'hello');
  assert.strictEqual(await db.download('/missing.json'), null);
  assert.deepStrictEqual(await db.list('/photos'), []);
  for (const n of ['a', 'b', 'c', 'd']) await db.upload(`/photos/${n}.jpg`, bytes(n));
  assert.deepStrictEqual((await db.list('/photos')).sort(), ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']); // paged
  await db.remove('/photos/a.jpg');
  await db.remove('/photos/not-there.jpg');
  assert.ok(!server.files.has('/photos/a.jpg'));
  server.st.access = 'ROTATED'; // the server stops accepting the old access token
  assert.strictEqual(text(await db.download('/data.json')), 'hello');
  assert.strictEqual(server.st.refreshes, 1);
  saved.expires = Date.now() - 1; // expired: refreshed before the call
  const db2 = S.createDropbox({ fetch: server.fetch, appKey: APP_KEY, redirectUri: REDIRECT, tokens: saved, onTokens: t => { saved = t; } });
  server.st.access = 'A' + (server.st.refreshes + 2);
  assert.strictEqual(text(await db2.download('/data.json')), 'hello');
  assert.strictEqual(server.st.refreshes, 2);
});

test('two phones: entries, photos, deletions and an encrypted journal stay in step', async () => {
  const server = mockDropbox();
  const tok = { access: 'A0', refresh: 'R1', expires: Date.now() + 3.6e6, account: 'x' };
  const one = device(server, tok), two = device(server, tok);
  const enc1 = await S.newEncryption('pass phrase', 1000);

  let a = { days: { '2026-12-22': { mood: 3, q1: 'secret one' } }, settings: { why: 'my reason' }, reviews: {}, urges: [], photos: { '2026-12-22': ['2026-12-22-aaaa'] }, meta: { t: { '2026-12-22': 1000 }, tOther: 1000, deleted: [] } };
  one.photos.set('2026-12-22-aaaa', Uint8Array.from([255, 216, 1]));
  let r = await S.runSync({ dropbox: one.dropbox, local: a, encryption: enc1, io: one.io });
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.pushed, 1);
  const stored = text(server.files.get('/data.json'));
  assert.ok(!stored.includes('secret one') && !stored.includes('my reason'), 'journal text must not be readable in Dropbox');
  assert.ok(stored.includes('"mood":3'));
  assert.ok(server.files.has('/photos/2026-12-22-aaaa.jpg'));

  // a new phone with nothing on it must ask for the passphrase before it can read anything
  let b = S.emptyData();
  r = await S.runSync({ dropbox: two.dropbox, local: b, encryption: null, io: two.io });
  assert.strictEqual(r.status, 'needs-passphrase');
  const info = r.info;
  assert.strictEqual(await S.openEncryption('wrong', info), null);
  const key2 = await S.openEncryption('pass phrase', info);
  r = await S.runSync({ dropbox: two.dropbox, local: b, encryption: { key: key2, info }, io: two.io });
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.merged.days['2026-12-22'].q1, 'secret one');
  assert.strictEqual(r.merged.settings.why, 'my reason');
  assert.strictEqual(r.changedLocal, true);
  assert.strictEqual(r.pulled, 1);
  assert.deepStrictEqual(Array.from(two.photos.get('2026-12-22-aaaa')), [255, 216, 1]);
  b = r.merged;

  // phone two edits a day and adds a photo, phone one edits another day
  b.days['2026-12-23'] = { mood: 5, q2: 'two wrote this' }; b.meta.t['2026-12-23'] = 2000;
  b.photos['2026-12-23'] = ['2026-12-23-bbbb']; two.photos.set('2026-12-23-bbbb', Uint8Array.from([255, 216, 2]));
  a.days['2026-12-22'] = { mood: 4, q1: 'edited on one' }; a.meta.t['2026-12-22'] = 3000;
  await S.runSync({ dropbox: two.dropbox, local: b, encryption: { key: key2, info }, io: two.io });
  r = await S.runSync({ dropbox: one.dropbox, local: a, encryption: enc1, io: one.io });
  a = r.merged;
  assert.strictEqual(a.days['2026-12-23'].q2, 'two wrote this');
  assert.strictEqual(a.days['2026-12-22'].q1, 'edited on one');
  assert.ok(one.photos.has('2026-12-23-bbbb'));
  assert.strictEqual(r.pulled, 1);

  // a photo deleted on phone one disappears from Dropbox and from phone two
  one.photos.delete('2026-12-22-aaaa');
  a.photos['2026-12-22'] = a.photos['2026-12-22'].filter(id => id !== '2026-12-22-aaaa');
  a.meta.deleted.push('2026-12-22-aaaa');
  await S.runSync({ dropbox: one.dropbox, local: a, encryption: enc1, io: one.io });
  assert.ok(!server.files.has('/photos/2026-12-22-aaaa.jpg'));
  r = await S.runSync({ dropbox: two.dropbox, local: b, encryption: { key: key2, info }, io: two.io });
  assert.ok(!two.photos.has('2026-12-22-aaaa'));
  assert.ok(!(r.merged.photos['2026-12-22'] || []).includes('2026-12-22-aaaa'));

  // nothing changed: a second run uploads nothing new
  const before = server.st.calls.filter(c => c === '/2/files/upload').length;
  await S.runSync({ dropbox: two.dropbox, local: r.merged, encryption: { key: key2, info }, io: two.io });
  assert.strictEqual(server.st.calls.filter(c => c === '/2/files/upload').length, before);
});

test('without encryption the file is plain, and turning encryption on rewrites it', async () => {
  const server = mockDropbox();
  const tok = { access: 'A0', refresh: 'R1', expires: Date.now() + 3.6e6 };
  const d = device(server, tok);
  const data = { days: { '2026-12-22': { q1: 'plain words' } }, settings: {}, reviews: {}, urges: [], photos: {}, meta: { t: { '2026-12-22': 5 }, tOther: 0, deleted: [] } };
  await S.runSync({ dropbox: d.dropbox, local: data, encryption: null, io: d.io });
  assert.ok(text(server.files.get('/data.json')).includes('plain words'));
  const e = await S.newEncryption('later', 1000);
  await S.runSync({ dropbox: d.dropbox, local: data, encryption: e, io: d.io });
  assert.ok(!text(server.files.get('/data.json')).includes('plain words'));
});

test('one line and plan text are encrypted and restored', async () => {
  const { key } = await S.newEncryption('pass-phrase-1', 1000);
  const data = { days: { '2026-12-23': { line: 'secret line', mood: 3, feelings: ['Calm'] } },
    settings: { plan: { workout: { why: 'secret why', iff: 'secret iff', min: 'secret min' } } }, reviews: {}, urges: [], photos: {}, meta: { t: {}, tOther: 0, deleted: [] } };
  const sealed = await S.encryptData(key, data);
  assert.ok(S.isEnc(sealed.days['2026-12-23'].line) && S.isEnc(sealed.settings.plan.workout.why) && S.isEnc(sealed.settings.plan.workout.min));
  assert.deepStrictEqual(sealed.days['2026-12-23'].feelings, ['Calm']);
  assert.ok(!JSON.stringify(sealed).includes('secret'));
  assert.deepStrictEqual(await S.decryptData(key, sealed), data);
});

test('health inbox: reads checked numbers, ignores junk, removes what it read', async () => {
  const server = mockDropbox();
  const db = S.createDropbox({ fetch: server.fetch, appKey: APP_KEY, redirectUri: REDIRECT, onTokens: () => {} });
  await db.exchangeCode('good-code', 'verifier');
  assert.deepStrictEqual(await S.readHealthInbox(db), {});
  await db.upload('/health-inbox/2026-12-23.json', bytes('{"steps":"8,421","sleepMin":432}'));
  await db.upload('/health-inbox/2026-12-22.json', bytes('{"steps":7000,"sleep":7.3}'));
  await db.upload('/health-inbox/2026-12-21.json', bytes('{"steps":-5,"sleep":99}'));
  await db.upload('/health-inbox/2026-12-20.json', bytes('not json'));
  await db.upload('/health-inbox/notes.txt', bytes('x'));
  const got = await S.readHealthInbox(db);
  assert.deepStrictEqual(got, { '2026-12-23': { steps: 8421, sleep: 7 }, '2026-12-22': { steps: 7000, sleep: 7.5 } });
  assert.deepStrictEqual((await db.list('/health-inbox')).sort(), ['2026-12-20.json', 'notes.txt']);
});
