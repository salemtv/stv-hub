/* Sincronización: descarga catálogo, compara con lo local y guarda solo lo nuevo/cambiado */
(function () {
  const C = window.APP_CONFIG;
  const IMG_CACHE = 'ch-img-v1';

  async function getJSON(u) {
    const r = await fetch(u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('No se pudo leer ' + u);
    return r.json();
  }
  async function pool(list, n, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(n, list.length) }, async () => {
      while (i < list.length) { const k = i++; await fn(list[k], k); }
    });
    await Promise.all(workers);
  }
  const abs = u => { try { return new URL(u, location.href).href; } catch { return u; } };

  async function cacheImages(urls, onProgress) {
    if (!('caches' in window)) return;
    const cache = await caches.open(IMG_CACHE);
    const wanted = new Set(urls.map(abs));
    // limpiar imágenes que ya no se usan
    for (const req of await cache.keys()) if (!wanted.has(req.url)) await cache.delete(req);
    const todo = [];
    for (const u of wanted) if (!(await cache.match(u, { ignoreVary: true }))) todo.push(u);
    let done = 0;
    await pool(todo, C.CONCURRENCY, async u => {
      try {
        const r = await fetch(u, { mode: 'cors' });
        if (r.ok) await cache.put(u, r);
      } catch (e) { /* imagen no disponible: se omite */ }
      done++;
      onProgress(done, todo.length);
    });
  }

  async function cacheFonts() {
    if (!('caches' in window)) return;
    try {
      const cache = await caches.open('ch-font');
      const cssUrl = C.ICON_FONT_CSS;
      let css;
      const hit = await cache.match(cssUrl, { ignoreVary: true });
      if (hit) css = await hit.clone().text();
      else {
        const f = await fetch(cssUrl, { mode: 'cors' });
        if (!f.ok) return;
        await cache.put(cssUrl, f.clone());
        css = await f.text();
      }
      for (const m of css.matchAll(/url\((https:[^)]+)\)/g)) {
        if (!(await cache.match(m[1], { ignoreVary: true }))) {
          const f = await fetch(m[1], { mode: 'cors' });
          if (f.ok) await cache.put(m[1], f);
        }
      }
    } catch (e) { /* sin conexión: se reintenta en la próxima sincronización */ }
  }

  function cleanOverrides(o) {
    const out = {};
    Object.keys(o || {}).forEach(k => { if (!k.startsWith('_')) out[k] = o[k]; });
    return out;
  }

  async function run({ first, onProgress = () => {} }) {
    const [rawCat, rawOv] = await Promise.all([
      getJSON('data/catalog.json'),
      getJSON('data/overrides.json').catch(() => ({}))
    ]);
    const catalog = TMDB.normalizeCatalog(rawCat);
    const overrides = cleanOverrides(rawOv);

    onProgress('Preparando…', 2);
    const genres = await TMDB.fetchGenres();
    await cacheFonts();

    const entries = new Map();
    [...catalog.hero, ...catalog.rows.flatMap(r => r.items)].forEach(e => entries.set(e.entryKey, e));
    const list = [...entries.values()];
    let chRaw = {};
    try { chRaw = await getJSON('data/channels.json'); } catch (e) { /* sin canales */ }
    const chItems = TMDB.channelItems(chRaw);
    const keys = new Set([...entries.keys(), ...chItems.map(c => c.entryKey)]);
    const existing = new Map((await DB.all()).map(i => [i.entryKey, i]));

    let done = 0, added = 0, updated = 0, failed = 0;
    const toPut = [], toDel = [];
    onProgress(`Descargando catálogo… 0/${list.length}`, 5);
    await pool(list, C.CONCURRENCY, async e => {
      try {
        const n = await TMDB.fetchItem(e, genres);
        if (!n) failed++;
        else {
          const old = existing.get(e.entryKey);
          if (!old) { n.addedAt = Date.now(); n.initial = !!first; toPut.push(n); added++; }
          else if (old.hash !== n.hash) {
            n.addedAt = old.addedAt; n.initial = old.initial;
            toPut.push(n); updated++;
            if (old.id !== n.id) toDel.push(old.id);
          }
        }
      } catch (err) {
        if (err.message === 'NO_KEY' || err.message === 'BAD_KEY') throw err;
        failed++;
      }
      done++;
      onProgress(`Descargando catálogo… ${done}/${list.length}`, 5 + 75 * done / list.length);
    });

    chItems.forEach(c => {
      const old = existing.get(c.entryKey);
      if (!old) { c.addedAt = Date.now(); c.initial = !!first; toPut.push(c); added++; }
      else if (old.hash !== c.hash) { c.addedAt = old.addedAt; c.initial = old.initial; toPut.push(c); updated++; }
    });
    const removed = [...existing.values()].filter(i => !keys.has(i.entryKey)).map(i => i.id);
    if (toPut.length) await DB.putMany(toPut);
    if (removed.length || toDel.length) await DB.del([...removed, ...toDel]);

    const all = await DB.all();
    if (!all.length) throw new Error('EMPTY');

    const urls = new Set();
    all.forEach(raw => {
      const e = TMDB.effective(raw, overrides);
      [e.poster, e.backdrop, e.logo].forEach(u => u && urls.add(u));
      if (C.CACHE_EPISODE_STILLS) TMDB.seasonsOf(e).forEach(s => s.episodes.forEach(x => x.still && urls.add(x.still)));
    });
    onProgress('Guardando imágenes para uso sin conexión…', 80);
    await cacheImages([...urls], (d, t) => onProgress(`Guardando imágenes… ${d}/${t}`, 80 + 20 * d / Math.max(t, 1)));

    await DB.set('catalog', catalog);
    await DB.set('overrides', overrides);
    await DB.set('genres', genres);
    await DB.set('lastSync', Date.now());
    await DB.set('synced', true);
    onProgress('Listo', 100);
    return { added, updated, removed: removed.length, failed, total: all.length };
  }

  window.Sync = { run };
})();
