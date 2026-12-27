/* Sincronización en dos partes:
   1) 'main'  → datos de todos los títulos + SOLO posters de las filas visibles + backdrop/logo únicamente
                de los elementos en el Hero o carruseles (la app arranca ultra rápido).
   2) runRest → en segundo plano: temporadas/episodios, imágenes de episodios y todos los backdrops/logos
                del resto del catálogo.
   'all'      → todo junto (botón del logo: compara y actualiza solo lo nuevo). */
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

  async function cacheImages(urls, onProgress, prune) {
    if (!('caches' in window)) return;
    const cache = await caches.open(IMG_CACHE);
    const wanted = new Set(urls.map(abs));
    if (prune) for (const req of await cache.keys()) if (!wanted.has(req.url)) await cache.delete(req);
    
    // Filtra y deja SOLO las imágenes que aún NO existen en el dispositivo
    const todo = [];
    for (const u of wanted) if (!(await cache.match(u, { ignoreVary: true }))) todo.push(u);
    
    let done = 0;
    onProgress(0, todo.length);
    await pool(todo, C.CONCURRENCY, async u => {
      try {
        const r = await fetch(u, { mode: 'cors' });
        if (r.ok) await cache.put(u, r);
      } catch (e) {
        // Respaldo para servidores externos (ej. logos de canales) que bloquean CORS
        try {
          const rOpaque = await fetch(u, { mode: 'no-cors' });
          if (rOpaque) await cache.put(u, rOpaque);
        } catch (err) { /* imagen no disponible: se omite */ }
      }
      done++;
      onProgress(done, todo.length);
    });
  }

  function cleanOverrides(o) {
    const out = {};
    Object.keys(o || {}).forEach(k => { if (!k.startsWith('_')) out[k] = o[k]; });
    return out;
  }

  async function readSources() {
    const [rawCat, rawOv] = await Promise.all([
      getJSON('data/catalog.json'),
      getJSON('data/overrides.json').catch(() => ({}))
    ]);
    let chRaw = {};
    try { chRaw = await getJSON('data/channels.json'); } catch (e) { /* sin canales */ }
    return { catalog: TMDB.normalizeCatalog(rawCat), overrides: cleanOverrides(rawOv), chItems: TMDB.channelItems(chRaw) };
  }

  /* Descarga completa de recursos (usada en segundo plano 'runRest' y en sincronización 'all') */
  function urlsOf(raws, overrides, stills) {
    const urls = new Set();
    raws.forEach(raw => {
      const e = TMDB.effective(raw, overrides);
      [e.poster, e.backdrop, e.logo].forEach(u => u && urls.add(u));
      if (stills && C.CACHE_EPISODE_STILLS) TMDB.seasonsOf(e).forEach(s => s.episodes.forEach(x => x.still && urls.add(x.still)));
    });
    return urls;
  }

  const rehash = n => { const { hash, addedAt, initial, ...rest } = n; return TMDB.hash(rest); };

  /* Carga inicial selectiva ('main'):
     - Filas visibles: descarga únicamente el 'poster'.
     - Hero y Carruseles activos: descarga 'poster', 'backdrop' y 'logo'. */
  function getMainUrls(all, catalog, overrides) {
    const eff = all.map(raw => TMDB.effective(raw, overrides));
    const byEntry = new Map(eff.map(e => [e.entryKey, e]));
    const urls = new Set();

    const addPosterOnly = e => {
      if (e && !e.hidden && e.poster) urls.add(e.poster);
    };

    const addCarouselAssets = e => {
      if (!e || e.hidden) return;
      if (e.poster) urls.add(e.poster);
      if (e.backdrop) urls.add(e.backdrop);
      if (e.logo) urls.add(e.logo);
    };

    // 1. Hero principal (Carrusel de Inicio)
    catalog.hero.forEach(en => addCarouselAssets(byEntry.get(en.entryKey)));

    // 2. Filas visibles en Inicio (solo poster)
    catalog.rows.forEach(r => r.items.forEach(en => addPosterOnly(byEntry.get(en.entryKey))));

    // 3. Pestañas (Series, Películas, Canales)
    const carOn = e => {
      const v = ('carousel' in e.ov && e.ov.carousel !== null) ? e.ov.carousel : e.carousel;
      return v !== undefined && v !== null && v !== false;
    };

    ['tv', 'movie', 'channel'].forEach(type => {
      const list = eff.filter(e => e.type === type && !e.hidden);
      list.sort((a, b) => (b.release || '').localeCompare(a.release || '') || a.order - b.order);

      // Primera fila visible de cada categoría -> solo poster
      list.slice(0, C.ROW_LIMIT).forEach(addPosterOnly);

      // Elementos que aparecen en el carrusel de esa categoría -> poster + backdrop + logo
      list.filter(carOn).forEach(addCarouselAssets);
    });

    return urls;
  }

  async function run({ first, phase = 'all', onProgress = () => {} }) {
    const main = phase === 'main';
    const { catalog, overrides, chItems } = await readSources();

    onProgress('Preparando…', 2);
    const genres = await TMDB.fetchGenres();
    await cacheFonts();

    const entries = new Map();
    [...catalog.hero, ...catalog.rows.flatMap(r => r.items), ...(catalog.library || [])].forEach(e => entries.set(e.entryKey, e));
    const list = [...entries.values()];
    const keys = new Set([...entries.keys(), ...chItems.map(c => c.entryKey)]);
    const existing = new Map((await DB.all()).map(i => [i.entryKey, i]));

    const span = main ? 50 : 75;
    let done = 0, added = 0, updated = 0, failed = 0;
    const toPut = [], toDel = [];
    onProgress(`Descargando catálogo… 0/${list.length}`, 5);
    await pool(list, C.CONCURRENCY, async e => {
      try {
        const n = await TMDB.fetchItem(e, genres, { seasons: !main });
        if (!n) failed++;
        else {
          const old = existing.get(e.entryKey);
          if (main && old && old.seasonsData && old.seasonsData.length) { n.seasonsData = old.seasonsData; n.seasonsPending = false; n.hash = rehash(n); }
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
      onProgress(`Descargando catálogo… ${done}/${list.length}`, 5 + span * done / Math.max(list.length, 1));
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

    let urls;
    if (main) urls = getMainUrls(all, catalog, overrides);
    else urls = urlsOf(all, overrides, true);

    const base = 5 + span;
    onProgress('Guardando imágenes principales…', base);
    await cacheImages([...urls], (d, t) => onProgress(`Guardando imágenes… ${d}/${t}`, base + (100 - base) * d / Math.max(t, 1)), !main);

    await DB.set('catalog', catalog);
    await DB.set('overrides', overrides);
    await DB.set('genres', genres);
    await DB.set('lastSync', Date.now());
    await DB.set('synced', true);
    await DB.set('phase2', !main);
    onProgress('Listo', 100);
    return { added, updated, removed: removed.length, failed, total: all.length };
  }

  /* Segunda parte (segundo plano): temporadas, episodios y el resto de portadas/fondos/logos */
  async function runRest({ onProgress = () => {} } = {}) {
    const overrides = (await DB.get('overrides')) || {};
    let items = await DB.all();
    const pending = items.filter(i => i.type === 'tv' && i.seasonsPending);
    const w1 = pending.length ? 40 : 0;
    let ok = true, done = 0;
    onProgress('Descargando temporadas…', 0);
    await pool(pending, 2, async it => {
      try {
        const sd = await TMDB.fetchSeasons(it.tmdb, (it.seasonNums || []).map(n => ({ season_number: n, episode_count: 1 })));
        it.seasonsData = sd; it.seasonsPending = false; it.hash = rehash(it);
        await DB.putMany([it]);
      } catch (e) {
        if (e.message === 'NO_KEY' || e.message === 'BAD_KEY') throw e;
        ok = false;
      }
      done++;
      onProgress('Descargando temporadas…', w1 * done / pending.length);
    });
    items = await DB.all();
    const urls = urlsOf(items, overrides, true);
    await cacheImages([...urls], (d, t) => onProgress('Guardando imágenes…', w1 + (100 - w1) * d / Math.max(t, 1)), true);
