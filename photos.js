// Photo storage for Ascent. Images are resized, then kept as Blobs in the browser's IndexedDB,
// because localStorage is far too small for photos. Falls back to memory where IndexedDB is missing.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.AscentPhotos = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  const DB_NAME = 'ascent-photos', STORE = 'photos';
  const memory = new Map();
  let opened = null;

  function open() {
    if (typeof root.indexedDB === 'undefined') return Promise.resolve(null);
    if (!opened) {
      opened = new Promise((resolve, reject) => {
        const req = root.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return opened;
  }

  function run(db, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function put(id, blob) {
    const db = await open();
    if (!db) { memory.set(id, blob); return; }
    await run(db, 'readwrite', s => s.put(blob, id));
  }
  async function get(id) {
    const db = await open();
    return db ? run(db, 'readonly', s => s.get(id)) : memory.get(id);
  }
  async function remove(id) {
    const db = await open();
    if (!db) { memory.delete(id); return; }
    await run(db, 'readwrite', s => s.delete(id));
  }

  // Scales the longest side down to maxDim and re-encodes as JPEG. Keeps phone photos near 200 KB.
  async function compress(file, maxDim = 1280, quality = 0.8) {
    const viaImage = () => new Promise((resolve, reject) => {
      const img = new root.Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('could not read the photo')); };
      img.src = url;
    });
    let bitmap;
    if (typeof root.createImageBitmap === 'function') {
      try { bitmap = await root.createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch (_) { bitmap = await viaImage(); }
    } else {
      bitmap = await viaImage();
    }
    const w = bitmap.naturalWidth || bitmap.width, h = bitmap.naturalHeight || bitmap.height, scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = root.document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    return new Promise((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('could not encode the photo'))), 'image/jpeg', quality));
  }

  const toDataURL = blob => new Promise((resolve, reject) => {
    const r = new root.FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  const fromDataURL = async url => (await root.fetch(url)).blob();

  return { put, get, remove, compress, toDataURL, fromDataURL };
});
