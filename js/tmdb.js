/* Cliente TMDB: idioma con respaldo (es-MX → es-ES → en), normalización y overrides */
(function () {
  const C = window.APP_CONFIG;
  const BASE = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/';
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function api(path, params = {}) {
    const auth = (C.TMDB_AUTH || '').trim();
    if (!auth) throw new Error('NO_KEY');
    const url = new URL(BASE + path);
    const headers = { accept: 'application/json' };
    if (auth.startsWith('eyJ')) headers.Authorization = 'Bearer ' + auth;
    else url.searchParams.set('api_key', auth);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    for (let i = 0; i < 3; i++) {
      const r = await fetch(url, { headers });
      if (r.status === 429) { await sleep(1200 * (i + 1)); continue; }
      if (r.status === 401) throw new Error('BAD_KEY');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }
    throw new Error('RATE');
  }

  /* ---------- Idioma: es-MX → es-ES → en ---------- */
  const STEPS_TXT = [['es', 'MX'], ['es', 'ES'], ['en', 'US'], ['en', null]];
  const STEPS_IMG = [['es', 'MX'], ['es', 'ES'], ['es', ''], ['en', 'US'], ['en', null]];

  function byLang(arr, get, steps) {
    for (const [l, r] of steps) {
      const m = arr.filter(x => {
        const k = get(x);
        return k.l === l && (r === null || (k.r || '') === r);
      });
      if (m.length) return m;
    }
    return [];
  }
  const best = a => a.slice().sort((x, y) => (y.vote_average - x.vote_average) || (y.vote_count - x.vote_count))[0];

  function pickText(translations, field) {
    const ok = (translations || []).filter(t => t.data && String(t.data[field] || '').trim());
    const m = byLang(ok, t => ({ l: t.iso_639_1, r: t.iso_3166_1 }), STEPS_TXT);
    return m.length ? String(m[0].data[field]).trim() : '';
  }
  function pickImage(arr, allowNeutral) {
    arr = arr || [];
    const m = byLang(arr.filter(x => x.iso_639_1), x => ({ l: x.iso_639_1, r: x.iso_3166_1 }), STEPS_IMG);
    if (m.length) return best(m).file_path;
    if (allowNeutral) {
      const n = arr.filter(x => !x.iso_639_1);
      if (n.length) return best(n).file_path;
    }
    return '';
  }
  function pickBackdrop(arr, fallback) {
    arr = arr || [];
    const n = arr.filter(x => !x.iso_639_1);          // sin texto: lo mejor para fondo
    if (n.length) return best(n).file_path;
    return pickImage(arr, false) || fallback || '';
  }

  /* ---------- Clasificación por edad ---------- */
  const CERT = {
    MX: { A: 'TP', AA: '7+', B: '12+', B15: '15+', C: '18+', D: '18+' },
    ES: { A: 'TP', TP: 'TP', APTA: 'TP', '0': 'TP', '7': '7+', '12': '12+', '16': '16+', '18': '18+' },
    US: { G: 'TP', PG: '7+', 'PG-13': '13+', R: '17+', 'NC-17': '18+', 'TV-Y': 'TP', 'TV-Y7': '7+', 'TV-G': 'TP', 'TV-PG': '10+', 'TV-14': '14+', 'TV-MA': '18+' }
  };
  function certLabel(country, raw) {
    raw = String(raw || '').trim();
    if (!raw) return '';
    const map = CERT[country] || {};
    if (map[raw]) return map[raw];
    if (/^\d+\+?$/.test(raw)) return raw.endsWith('+') ? raw : raw + '+';
    return '';
  }
  function pickRating(d, type) {
    for (const c of C.CERT_COUNTRIES) {
      let raw = '';
      if (type === 'movie') {
        const e = (d.release_dates?.results || []).find(r => r.iso_3166_1 === c);
        raw = (e?.release_dates || []).map(x => x.certification).find(Boolean) || '';
      } else {
        raw = (d.content_ratings?.results || []).find(r => r.iso_3166_1 === c)?.rating || '';
      }
      const l = certLabel(c, raw);
      if (l) return l;
    }
    return '';
  }

  /* ---------- Géneros ---------- */
  async function fetchGenres() {
    const out = {};
    for (const lang of ['es-MX', 'es-ES', 'en-US']) {
      out[lang] = {};
      for (const type of ['movie', 'tv']) {
        try {
          const r = await api(`/genre/${type}/list`, { language: lang });
          (r.genres || []).forEach(g => { if (g.name) out[lang][g.id] = g.name; });
        } catch (e) {
          if (e.message === 'NO_KEY' || e.message === 'BAD_KEY') throw e;
        }
      }
    }
    return out;
  }
  function genreNames(ids, dicts) {
    return ids.map(id => {
      for (const l of ['es-MX', 'es-ES', 'en-US']) {
        const n = dicts?.[l]?.[id];
        if (n) return n;
      }
      return null;
    }).filter(Boolean);
  }

  /* ---------- Entradas del catálogo ---------- */
  function normalizeEntry(e) {
    if (typeof e === 'string') e = /^tt\d+$/.test(e) ? { imdb: e } : { search: e };
    e = Object.assign({}, e);
    if (e.imdb) e.entryKey = e.imdb;
    else if (e.tmdb) e.entryKey = `${e.type || 'movie'}:${e.tmdb}`;
    else e.entryKey = `s:${e.search}|${e.year || ''}|${e.type || 'movie'}`;
    return e;
  }
  function normalizeCatalog(c) {
    c = c || {};
    return {
      hero: (c.hero || []).map(normalizeEntry),
      library: (c.library || []).map(normalizeEntry),
      channels: (c.channels || []).map(ch => ({ id: String(ch.id || ''), name: ch.name || '', logo: ch.logo || '' })).filter(ch => ch.id),
      rows: (c.rows || []).map(r => ({
        title: r.title || '',
        top10: !!r.top10,
        items: (r.items || []).map(normalizeEntry)
      }))
    };
  }

  async function resolveEntry(e) {
    if (e.tmdb) return { type: e.type || 'movie', id: e.tmdb };
    if (e.imdb) {
      const r = await api(`/find/${e.imdb}`, { external_source: 'imdb_id', language: 'en-US' });
      const mv = r.movie_results?.[0], tv = r.tv_results?.[0];
      if (e.type === 'tv' && tv) return { type: 'tv', id: tv.id };
      if (e.type === 'movie' && mv) return { type: 'movie', id: mv.id };
      if (mv) return { type: 'movie', id: mv.id };
      if (tv) return { type: 'tv', id: tv.id };
      return null;
    }
    if (e.search) {
      const type = e.type || 'movie';
      const p = { query: e.search, language: 'en-US', include_adult: 'false' };
      if (e.year) p[type === 'tv' ? 'first_air_date_year' : 'year'] = e.year;
      const r = await api(`/search/${type}`, p);
      return r.results?.[0] ? { type, id: r.results[0].id } : null;
    }
    return null;
  }

  function hash(o) {
    const s = JSON.stringify(o);
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return String(h);
  }

  async function fetchSeasons(id, list) {
    const nums = (list || []).filter(s => s.season_number > 0 && (s.episode_count > 0 || s.air_date)).map(s => s.season_number);
    if (!nums.length) return [];
    const langs = ['es-MX', 'es-ES', 'en-US'];
    const res = {};
    for (const lang of langs) {
      res[lang] = {};
      for (let i = 0; i < nums.length; i += 18) {
        const chunk = nums.slice(i, i + 18);
        try {
          const r = await api(`/tv/${id}`, { language: lang, append_to_response: chunk.map(n => 'season/' + n).join(',') });
          chunk.forEach(n => { if (r['season/' + n]) res[lang][n] = r['season/' + n]; });
        } catch (e) { if (e.message === 'NO_KEY' || e.message === 'BAD_KEY') throw e; }
      }
    }
    const generic = /^(episodio|episode|cap[ií]tulo)\s*\d+$/i;
    return nums.map(n => {
      const base = res['en-US'][n] || res['es-MX'][n] || res['es-ES'][n];
      if (!base) return null;
      const episodes = (base.episodes || []).map(be => {
        let title = '', overview = '';
        for (const l of langs) {
          const se = (res[l][n]?.episodes || []).find(x => x.episode_number === be.episode_number);
          if (!se) continue;
          const t = String(se.name || '').trim();
          if (!title && t && !generic.test(t)) title = t;
          const o = String(se.overview || '').trim();
          if (!overview && o) overview = o;
        }
        return { n: be.episode_number, title, overview, still: be.still_path || '', runtime: be.runtime || 0, air: be.air_date || '' };
      });
      return { n, episodes };
    }).filter(Boolean);
  }

  async function fetchItem(entry, dicts, opts = {}) {
    const ref = await resolveEntry(entry);
    if (!ref) return null;
    const append = ref.type === 'movie'
      ? 'translations,images,release_dates,external_ids,videos'
      : 'translations,images,content_ratings,external_ids,videos';
    const d = await api(`/${ref.type}/${ref.id}`, {
      language: 'en-US',
      append_to_response: append,
      include_image_language: 'es,en,null',
      include_video_language: 'es,en'
    });
    const tr = d.translations?.translations || [];
    const isMovie = ref.type === 'movie';

    let title = pickText(tr, isMovie ? 'title' : 'name');
    let overview = pickText(tr, 'overview');
    const tagline = pickText(tr, 'tagline');
    if (!title && d.original_language === 'en') title = (isMovie ? d.original_title : d.original_name) || '';

    const date = d.release_date || d.first_air_date || '';
    const vids = (d.videos?.results || []).filter(v => v.site === 'YouTube' && /Trailer|Teaser/.test(v.type));
    const vm = byLang(vids.filter(v => v.iso_639_1), v => ({ l: v.iso_639_1, r: v.iso_3166_1 }), STEPS_TXT);
    const vid = vm.find(v => v.type === 'Trailer' && v.official) || vm.find(v => v.type === 'Trailer') || vm[0];

    const imdb = d.external_ids?.imdb_id || entry.imdb || '';
    const genreIds = (d.genres || []).map(g => g.id);
    let seasonsData = [];
    const seasonNums = isMovie ? [] : (d.seasons || []).filter(s => s.season_number > 0 && (s.episode_count > 0 || s.air_date)).map(s => s.season_number);
    const seasonsPending = !isMovie && opts.seasons === false;
    if (!isMovie && !seasonsPending) {
      try { seasonsData = await fetchSeasons(ref.id, d.seasons); }
      catch (e) { if (e.message === 'NO_KEY' || e.message === 'BAD_KEY') throw e; }
    }
    const item = {
      id: imdb || `${ref.type}:${ref.id}`,
      entryKey: entry.entryKey,
      imdb, tmdb: d.id, type: ref.type,
      title, overview, tagline,
      year: date.slice(0, 4), release: date,
      runtime: isMovie ? (d.runtime || 0) : (d.episode_run_time?.[0] || 0),
      seasons: isMovie ? 0 : (d.number_of_seasons || 0),
      genreIds, genres: genreNames(genreIds, dicts),
      rating: pickRating(d, ref.type),
      poster: pickImage(d.images?.posters, C.ALLOW_NEUTRAL_IMAGES),
      backdrop: pickBackdrop(d.images?.backdrops, d.backdrop_path),
      logo: pickImage(d.images?.logos, false),
      trailer: vid ? vid.key : '',
      vote: d.vote_average || 0,
      votes: d.vote_count || 0,
      seasonsData, seasonsPending, seasonNums
    };
    item.hash = hash(item);
    return item;
  }

  /* ---------- Overrides (el JSON manda sobre la API) ---------- */
  function imgOf(ov, key, size, apiPath, manual) {
    if (ov && key in ov && ov[key] !== null) {
      const v = ov[key];
      if (!v) return '';
      if (/^(https?:)?\/\//.test(v) || !v.startsWith('/')) return v; // URL o ruta relativa
      return IMG + size + v;                                          // ruta TMDB (/abc.jpg)
    }
    if (!apiPath) return '';
    return manual ? apiPath : IMG + size + apiPath;
  }

  function effective(item, all) {
    const ov = (all && (all[item.id] || (item.imdb && all[item.imdb]))) || {};
    const g = k => (k in ov && ov[k] !== null) ? ov[k] : item[k];
    const trailer = (ov.trailer !== undefined && ov.trailer !== null) ? ov.trailer : item.trailer;
    return {
      id: item.id, imdb: item.imdb, type: item.type, entryKey: item.entryKey,
      addedAt: item.addedAt, initial: item.initial, release: String(g('release') || ''), vote: Number(g('vote')) || 0, votes: Number(g('votes')) || 0,
      ov,
      hidden: !!ov.hidden,
      title: String(g('title') || ''),
      overview: String(g('overview') || ''),
      tagline: String(g('tagline') || ''),
      year: String(g('year') || ''),
      runtime: Number(g('runtime')) || 0,
      seasons: Number(g('seasons')) || 0,
      genres: Array.isArray(g('genres')) ? g('genres').filter(Boolean) : [],
      rating: String(g('rating') || ''),
      poster: imgOf(ov, 'poster', C.IMG.poster, item.poster, item.manual),
      backdrop: imgOf(ov, 'backdrop', C.IMG.backdrop, item.backdrop, item.manual),
      logo: imgOf(ov, 'logo', C.IMG.logo, item.logo, item.manual),
      trailer: trailer ? (/^https?:/.test(trailer) ? trailer : 'https://www.youtube.com/watch?v=' + trailer) : '',
      seasonsData: item.seasonsData || [],
      watch: ov.watch || item.watch || '',
      manual: !!item.manual, category: String(item.category || ''), order: item.order || 0, carousel: item.carousel,
      ad: !!ov.ad
    };
  }

  /* Temporadas/episodios ya combinados con overrides (ov.episodes["1x3"] = "url" o {watch,title,overview,runtime,still}) */
  function seasonsOf(it) {
    return (it.seasonsData || []).map(s => ({
      n: s.n,
      episodes: s.episodes.map(e => {
        const raw = it.ov && it.ov.episodes && it.ov.episodes[s.n + 'x' + e.n];
        const o = typeof raw === 'string' ? { watch: raw } : (raw || {});
        const g = k => (k in o && o[k] !== null) ? o[k] : e[k];
        return {
          n: e.n, s: s.n, title: String(g('title') || ''), overview: String(g('overview') || ''),
          runtime: Number(g('runtime')) || 0, still: imgOf(o, 'still', C.IMG.still, e.still), watch: o.watch || ''
        };
      })
    })).filter(s => s.episodes.length);
  }

  /* Canales: no existen en IMDb/TMDB, se escriben a mano en data/channels.json */
  function channelItems(raw) {
    const arr = Array.isArray(raw) ? raw : ((raw && raw.channels) || []);
    return arr.filter(c => c && c.id && c.name).map(c => {
      const it = {
        id: 'ch:' + c.id, entryKey: 'ch:' + c.id, imdb: '', tmdb: 0, type: 'channel', manual: true,
        title: String(c.name), overview: String(c.overview || ''), tagline: '', year: String(c.year || ''), release: String(c.release || (c.year ? c.year + '-01-01' : '')),
        runtime: 0, seasons: 0, genreIds: [], genres: Array.isArray(c.genres) ? c.genres : [],
        rating: String(c.rating || ''), poster: c.poster || '', backdrop: c.backdrop || '', logo: c.logo || '',
        trailer: c.trailer || '', vote: Number(c.vote) || 0, votes: Number(c.votes) || 0, seasonsData: [], category: String(c.category || ''),
        watch: c.watch || '', order: Number(c.order) || 0, carousel: c.carousel
      };
      it.hash = hash(it);
      return it;
    });
  }

  window.TMDB = { hash, channelItems, fetchSeasons, fetchGenres, fetchItem, normalizeCatalog, normalizeEntry, effective, seasonsOf };
})();
