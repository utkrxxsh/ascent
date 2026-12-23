// Dropbox sync for Ascent: sign-in (PKCE, no secret), a small Dropbox client, optional passphrase
// encryption of the journal and notes, a merge of two copies of the data, and the sync run itself.
// Everything that touches the network or the photo store is passed in, so it can be tested.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.AscentSync = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const C = () => globalThis.crypto;

  /* ---------- small helpers ---------- */
  const toB64 = bytes => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64url = bytes => toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const union = (...lists) => [...new Set([].concat(...lists.map(l => l || [])))];
  const stable = v => JSON.stringify(v, (k, x) =>
    (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x));

  /* ---------- PKCE ---------- */
  function randomString(n = 64) {
    const a = new Uint8Array(n);
    C().getRandomValues(a);
    return b64url(a).slice(0, n);
  }
  async function challengeFor(verifier) {
    return b64url(new Uint8Array(await C().subtle.digest('SHA-256', enc.encode(verifier))));
  }

  /* ---------- encryption of the sensitive text ---------- */
  const DAY_FIELDS = ['q1', 'q2', 'q3', 'q4', 'journal', 'win', 'line'];
  const REVIEW_FIELDS = ['well', 'slipped', 'focus'];
  const isEnc = v => typeof v === 'string' && v.startsWith('enc1:');

  async function deriveKey(passphrase, salt, iterations = 200000) {
    const base = await C().subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return C().subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }
  const exportKey = async key => toB64(new Uint8Array(await C().subtle.exportKey('raw', key)));
  const importKey = b64 => C().subtle.importKey('raw', fromB64(b64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);

  async function encryptText(key, text) {
    const iv = C().getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await C().subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
    return `enc1:${toB64(iv)}:${toB64(ct)}`;
  }
  async function decryptText(key, s) {
    const [, iv, ct] = s.split(':');
    return dec.decode(await C().subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct)));
  }

  // A new encryption setup: a random salt, the key from the passphrase, and a check value to catch a wrong passphrase.
  async function newEncryption(passphrase, iterations = 200000) {
    const salt = C().getRandomValues(new Uint8Array(16));
    const key = await deriveKey(passphrase, salt, iterations);
    return { key, info: { salt: toB64(salt), iter: iterations, check: await encryptText(key, 'ascent-ok') } };
  }
  // Opens an existing setup with a passphrase. Returns the key, or null when the passphrase is wrong.
  async function openEncryption(passphrase, info) {
    const key = await deriveKey(passphrase, fromB64(info.salt), info.iter);
    try { return (await decryptText(key, info.check)) === 'ascent-ok' ? key : null; } catch { return null; }
  }

  // Applies fn to every sensitive string: journal answers, the win, the one line, the why, the plan text, review text and old pause notes.
  async function mapSensitive(data, fn) {
    const out = JSON.parse(JSON.stringify(data));
    for (const d of Object.values(out.days || {})) {
      for (const f of DAY_FIELDS) if (typeof d[f] === 'string' && d[f]) d[f] = await fn(d[f]);
    }
    if (out.settings && typeof out.settings.why === 'string' && out.settings.why) out.settings.why = await fn(out.settings.why);
    const plan = out.settings && out.settings.plan;
    if (plan && typeof plan === 'object') {
      for (const area of Object.values(plan)) {
        for (const f of ['why', 'iff', 'min']) if (area && typeof area[f] === 'string' && area[f]) area[f] = await fn(area[f]);
      }
    }
    for (const r of Object.values(out.reviews || {})) {
      for (const f of REVIEW_FIELDS) if (typeof r[f] === 'string' && r[f]) r[f] = await fn(r[f]);
    }
    for (const u of out.urges || []) if (typeof u.note === 'string' && u.note) u.note = await fn(u.note);
    return out;
  }
  const encryptData = (key, data) => mapSensitive(data, s => (isEnc(s) ? s : encryptText(key, s)));
  const decryptData = (key, data) => mapSensitive(data, s => (isEnc(s) ? decryptText(key, s) : s));

  /* ---------- merging two copies ---------- */
  const emptyMeta = () => ({ t: {}, tOther: 0, deleted: [] });
  const emptyData = () => ({ days: {}, settings: {}, reviews: {}, urges: [], photos: {}, meta: emptyMeta() });
  const normalize = d => {
    const o = Object.assign(emptyData(), d || {});
    o.meta = Object.assign(emptyMeta(), o.meta || {});
    o.meta.t = o.meta.t || {};
    o.meta.deleted = o.meta.deleted || [];
    return o;
  };
  const bundleEmpty = d => !Object.keys(d.settings).length && !Object.keys(d.reviews).length && !d.urges.length;

  // Per day, the copy edited last wins. Settings, reviews and pause notes travel together and the newer set wins.
  // Photos are the union of both sides minus anything deleted on either side.
  function merge(localIn, remoteIn) {
    const a = normalize(localIn), b = normalize(remoteIn);
    const days = {}, t = {};
    new Set([...Object.keys(a.days), ...Object.keys(b.days)]).forEach(date => {
      const ta = a.meta.t[date] || 0, tb = b.meta.t[date] || 0;
      const takeRemote = date in b.days && (!(date in a.days) || tb > ta);
      days[date] = takeRemote ? b.days[date] : a.days[date];
      t[date] = Math.max(ta, tb);
    });
    const tOther = Math.max(a.meta.tOther, b.meta.tOther);
    const remoteBundle = b.meta.tOther > a.meta.tOther || (a.meta.tOther === b.meta.tOther && bundleEmpty(a) && !bundleEmpty(b));
    const src = remoteBundle ? b : a;
    const deleted = union(a.meta.deleted, b.meta.deleted);
    const photos = {};
    new Set([...Object.keys(a.photos), ...Object.keys(b.photos)]).forEach(date => {
      const ids = union(a.photos[date], b.photos[date]).filter(id => !deleted.includes(id));
      if (ids.length) photos[date] = ids;
    });
    return { days, settings: src.settings, reviews: src.reviews, urges: src.urges, photos, meta: { t, tOther, deleted } };
  }

  /* ---------- Dropbox client ---------- */
  const argHeader = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));

  function createDropbox({ fetch, appKey, redirectUri, tokens, onTokens = () => {} }) {
    let t = tokens || null;
    const api = 'https://api.dropboxapi.com', content = 'https://content.dropboxapi.com';

    async function tokenRequest(params) {
      const res = await fetch(api + '/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString(),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const e = new Error(body.error_description || body.error || 'Dropbox sign-in failed');
        e.status = res.status; e.code = body.error;
        throw e;
      }
      return body;
    }
    const apiError = async res => {
      const text = await res.text().catch(() => '');
      const e = new Error(`Dropbox said ${res.status}: ${text.slice(0, 160)}`);
      e.status = res.status;
      return e;
    };

    function authUrl({ state, challenge }) {
      return 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({
        client_id: appKey, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
        token_access_type: 'offline', redirect_uri: redirectUri, state,
      }).toString();
    }
    async function exchangeCode(code, verifier) {
      const b = await tokenRequest({ code, grant_type: 'authorization_code', client_id: appKey, code_verifier: verifier, redirect_uri: redirectUri });
      t = { access: b.access_token, refresh: b.refresh_token, expires: Date.now() + (b.expires_in || 14400) * 1000, account: b.account_id };
      onTokens(t);
      return t;
    }
    async function refresh() {
      if (!t || !t.refresh) throw new Error('not connected to Dropbox');
      const b = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: appKey });
      t = Object.assign({}, t, { access: b.access_token, expires: Date.now() + (b.expires_in || 14400) * 1000 });
      onTokens(t);
    }
    async function request(url, init, retried) {
      if (!t) throw new Error('not connected to Dropbox');
      if (Date.now() > t.expires - 60000) await refresh();
      const res = await fetch(url, Object.assign({}, init, { headers: Object.assign({}, init.headers, { Authorization: 'Bearer ' + t.access }) }));
      if (res.status === 401 && !retried) { await refresh(); return request(url, init, true); }
      return res;
    }

    async function upload(path, bytes) {
      const res = await request(content + '/2/files/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': argHeader({ path, mode: 'overwrite', mute: true }) }, body: bytes,
      });
      if (!res.ok) throw await apiError(res);
    }
    async function download(path) {
      const res = await request(content + '/2/files/download', { method: 'POST', headers: { 'Dropbox-API-Arg': argHeader({ path }) } });
      if (res.status === 409) return null;
      if (!res.ok) throw await apiError(res);
      return new Uint8Array(await res.arrayBuffer());
    }
    async function list(path) {
      const names = [];
      let res = await request(api + '/2/files/list_folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, limit: 2000 }) });
      for (;;) {
        if (res.status === 409) return names;
        if (!res.ok) throw await apiError(res);
        const b = await res.json();
        (b.entries || []).forEach(e => names.push(e.name));
        if (!b.has_more) return names;
        res = await request(api + '/2/files/list_folder/continue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cursor: b.cursor }) });
      }
    }
    async function remove(path) {
      const res = await request(api + '/2/files/delete_v2', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) });
      if (!res.ok && res.status !== 409) throw await apiError(res);
    }
    return { authUrl, exchangeCode, refresh, upload, download, list, remove, tokens: () => t };
  }

  /* ---------- one sync run ---------- */
  const stripDoc = d => ({ days: d.days, settings: d.settings, reviews: d.reviews, urges: d.urges, photos: d.photos, meta: d.meta });

  // local: the current data. encryption: { key, info } when the journal should be encrypted, or null.
  // io: { hasPhoto, getPhoto, putPhoto, removePhoto } with photos as Uint8Array.
  // Returns { status: 'ok', merged, changedLocal, pushed, pulled } or { status: 'needs-passphrase', info }.
  async function runSync({ dropbox, local, encryption, io }) {
    const raw = await dropbox.download('/data.json');
    let remote = null, info = null, key = encryption ? encryption.key : null;
    if (raw) {
      const doc = JSON.parse(dec.decode(raw));
      if (doc.enc) {
        info = doc.enc;
        if (!key || !encryption || encryption.info.salt !== doc.enc.salt) return { status: 'needs-passphrase', info: doc.enc };
        remote = normalize(await decryptData(key, doc));
      } else remote = normalize(doc);
    }
    const merged = merge(local, remote || emptyData());
    const changedLocal = stable(stripDoc(merged)) !== stable(stripDoc(normalize(local)));

    const remoteNames = new Set(await dropbox.list('/photos'));
    let pushed = 0, pulled = 0;
    const ids = [].concat(...Object.values(merged.photos));
    for (const id of ids) {
      const name = id + '.jpg', has = await io.hasPhoto(id);
      if (has && !remoteNames.has(name)) { await dropbox.upload('/photos/' + name, await io.getPhoto(id)); pushed++; }
      else if (!has && remoteNames.has(name)) {
        const bytes = await dropbox.download('/photos/' + name);
        if (bytes) { await io.putPhoto(id, bytes); pulled++; }
      }
    }
    for (const id of merged.meta.deleted) {
      if (remoteNames.has(id + '.jpg')) await dropbox.remove('/photos/' + id + '.jpg');
      if (await io.hasPhoto(id)) await io.removePhoto(id);
    }

    // Switching encryption on after a plain upload must rewrite the file, even when the data itself is unchanged.
    const same = remote && !(encryption && !info) && stable(stripDoc(merged)) === stable(stripDoc(remote));
    const useEnc = info ? { key, info } : encryption;
    if (!same) {
      const body = useEnc ? await encryptData(useEnc.key, merged) : merged;
      const doc = Object.assign({ v: 1, updated: Date.now(), enc: useEnc ? useEnc.info : null }, stripDoc(body));
      await dropbox.upload('/data.json', enc.encode(JSON.stringify(doc)));
    }
    return { status: 'ok', merged, changedLocal, pushed, pulled };
  }

  // Steps and sleep dropped into /health-inbox by an iPhone Shortcut, one file per day named YYYY-MM-DD.json.
  // Each readable file is removed after it is read. Returns { 'YYYY-MM-DD': { steps?, sleep? } } with checked numbers only.
  async function readHealthInbox(dropbox) {
    const out = {};
    for (const name of await dropbox.list('/health-inbox')) {
      const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(name);
      if (!m) continue;
      const bytes = await dropbox.download('/health-inbox/' + name);
      if (!bytes) continue;
      let o;
      try { o = JSON.parse(dec.decode(bytes)); } catch { continue; }
      const dot = v => (typeof v === 'string' ? Number(v.replace(',', '.')) : v);
      const steps = typeof o.steps === 'string' ? Number(o.steps.replace(/[,\s]/g, '')) : o.steps;
      const mins = dot(o.sleepMin), hrs = dot(o.sleep);
      const rec = {};
      if (Number.isFinite(steps) && steps >= 0 && steps <= 200000) rec.steps = Math.round(steps);
      const sleep = Number.isFinite(mins) ? mins / 60 : hrs;
      if (Number.isFinite(sleep) && sleep > 0 && sleep <= 24) rec.sleep = Math.round(sleep * 2) / 2;
      if (Object.keys(rec).length) out[m[1]] = rec;
      await dropbox.remove('/health-inbox/' + name);
    }
    return out;
  }

  return {
    readHealthInbox,
    randomString, challengeFor, newEncryption, openEncryption, exportKey, importKey, encryptText, decryptText,
    encryptData, decryptData, merge, normalize, emptyData, emptyMeta, createDropbox, runSync, stable, isEnc,
  };
});
