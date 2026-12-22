/* IndexedDB: items (catálogo descargado) y meta (catálogo, overrides, estado) */
(function () {
  const NAME = 'cinemahub', VER = 1;
  let _db;
  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('items', { keyPath: 'id' });
        d.createObjectStore('meta');
      };
      r.onsuccess = () => { _db = r.result; res(_db); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      const rq = fn(s);
      if (rq) rq.onsuccess = () => { out = rq.result; };
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error);
    }));
  }
  window.DB = {
    all: () => tx('items', 'readonly', s => s.getAll()),
    putMany: arr => tx('items', 'readwrite', s => { arr.forEach(x => s.put(x)); }),
    del: ids => tx('items', 'readwrite', s => { ids.forEach(i => s.delete(i)); }),
    get: k => tx('meta', 'readonly', s => s.get(k)),
    set: (k, v) => tx('meta', 'readwrite', s => { s.put(v, k); })
  };
})();
