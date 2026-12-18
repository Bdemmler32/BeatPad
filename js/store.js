/* BeatPad — IndexedDB storage for autosave and saved kits */
(function () {
'use strict';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!window.indexedDB) { rej(new Error('no-idb')); return; }
    const r = indexedDB.open('beatpad', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('project')) d.createObjectStore('project');
      if (!d.objectStoreNames.contains('kits')) d.createObjectStore('kits', {keyPath: 'id', autoIncrement: true});
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store), req = fn(s);
    t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  }));
}
window.Store = {
  get: (store, key) => tx(store, 'readonly', s => s.get(key)),
  put: (store, val, key) => tx(store, 'readwrite', s => key === undefined ? s.put(val) : s.put(val, key)),
  del: (store, key) => tx(store, 'readwrite', s => s.delete(key)),
  all: store => tx(store, 'readonly', s => s.getAll()),
};
})();
