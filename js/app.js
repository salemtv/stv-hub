/* Cinema Hub — interfaz, navegación (táctil, mouse y control remoto) y arranque */
(function () {
  'use strict';
  const C = window.APP_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ms = (n, c = '') => `<span class="ms${c ? ' ' + c : ''}" aria-hidden="true">${n}</span>`;

  const S = {
    items: new Map(), byEntry: new Map(), catalog: { hero: [], rows: [] }, ov: {}, top10: new Set(),
    list: jget('cv_list', []), last: jget('cv_last', {}), seed: (Math.random() * 4294967296) >>> 0, n: 1, wx: 0,
    synced: false, syncing: false, bg: false, phase2: false, lq: '', seasonOf: {}, snap: {}, tok: 0, scroll: {}, focus: {}, heroId: null, key: '', nav: '',
    expanded: false, row: 0, wt: 0, modes: {}, season: 1, q: '', genre: '', detailId: ''
  };
  const view = $('#view');
  const isDesk = () => true; // una sola versión (pro) para todos los dispositivos
  const isTouch = () => matchMedia('(hover:none)').matches;
  const vkMQ = matchMedia('(min-width:1200px) and (orientation:landscape)');
  document.title = C.APP_NAME;

  /* ---------- Rail ---------- */
  const NAV = [['buscar', 'Buscar', 'search'], ['', 'Inicio', 'home'], ['peliculas', 'Películas', 'theaters'], ['series', 'Series', 'tv'], ['canales', 'Canales', 'settings_input_antenna'], ['lista', 'Mi lista', 'bookmark']];
  $('#rail').innerHTML =
    `<button id="logoBtn" class="logo-btn focusable" aria-label="Actualizar contenido" title="Actualizar contenido"><img src="icons/logo.png" alt=""></button>` +
    `<div class="navs">${NAV.map(([h, l, i]) => `<a class="nav focusable" href="#/${h}" data-nav="${h}" aria-label="${l}" title="${l}">${ms(i)}</a>`).join('')}</div>` +
    `<div id="bgdl" class="bgdl" hidden aria-hidden="true" title="Descargando contenido…">${ms('download')}<span class="pct">0%</span></div>`;
  const logoBtn = $('#logoBtn');
  const proBack = () => `<button class="ibtn pro-back focusable" data-act="back" aria-label="Atrás">${ms('arrow_back')}</button>`;

  /* ---------- Datos ---------- */
  function fmtRun(m) { const h = Math.floor(m / 60), r = m % 60; return h ? `${h}h ${r}m` : `${r}m`; }
  function badgeOf(it) {
    if (it.type === 'channel') return ('badge' in it.ov && it.ov.badge !== null) ? it.ov.badge : 'En vivo';
    if ('badge' in it.ov && it.ov.badge !== null) return it.ov.badge;
    const now = Date.now();
    if (!it.initial && it.addedAt && now - it.addedAt < C.JUST_ADDED_DAYS * 864e5) return 'Recién añadido';
    if (it.release) { const age = (now - new Date(it.release)) / 864e5; if (age <= C.NEW_DAYS && age >= -30) return 'Nuevo'; }
    return '';
  }
  function labelOf(it) {
    if ('label' in it.ov && it.ov.label !== null) return it.ov.label;
    if (it.release) { const age = (Date.now() - new Date(it.release)) / 864e5; if (age <= 120 && age >= -60) return 'Estreno'; }
    return '';
  }
  const isTop10 = it => ('top10' in it.ov && it.ov.top10 !== null) ? !!it.ov.top10 : S.top10.has(it.id);

  async function loadLocal() {
    const arr = await DB.all();
    S.ov = (await DB.get('overrides')) || {};
    S.catalog = (await DB.get('catalog')) || { hero: [], rows: [] };
    S.synced = !!(await DB.get('synced'));
    S.phase2 = !!(await DB.get('phase2'));
    S.items = new Map(); S.byEntry = new Map();
    arr.forEach(raw => { const e = TMDB.effective(raw, S.ov); S.items.set(e.id, e); S.byEntry.set(e.entryKey, e); });
    S.top10 = new Set();
    S.catalog.rows.filter(r => r.top10).forEach(r => r.items.forEach(en => { const it = S.byEntry.get(en.entryKey); if (it) S.top10.add(it.id); }));
  }
  const visible = () => [...S.items.values()].filter(x => !x.hidden);
  function homeRows() {
    return S.catalog.rows.map(r => ({ title: r.title, top10: r.top10, items: r.items.map(e => S.byEntry.get(e.entryKey)).filter(x => x && !x.hidden) })).filter(r => r.items.length);
  }
  /* Orden: "Todas..." por fecha (más reciente primero); el resto al azar con una semilla que se genera SOLO al cargar/refrescar la página */
  const byDate = (a, b) => (b.release || '').localeCompare(a.release || '') || (a.order || 0) - (b.order || 0);
  function shuffle(list, key) {
    let h = S.seed | 0;
    for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    let t = h >>> 0;
    const rnd = () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function genreRows(type) {
    const list = visible().filter(x => x.type === type);
    if (!list.length) return [];
    const map = new Map();
    list.forEach(x => x.genres.forEach(g => { if (!map.has(g)) map.set(g, []); map.get(g).push(x); }));
    const rows = [{ title: type === 'tv' ? 'Todas las series' : 'Todas las películas', items: list.slice().sort(byDate), all: { kind: type, key: '' } }];
    [...map].filter(([, a]) => a.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 10).forEach(([g, a]) => rows.push({ title: g, items: shuffle(a, type + ':' + g), all: { kind: type, key: g } }));
    return rows;
  }
  function related(it) {
    const g = new Set(it.genres);
    return visible().filter(x => x.id !== it.id && (x.type !== 'channel' || it.type === 'channel'))
      .map(x => ({ x, s: x.genres.filter(n => g.has(n)).length + (x.type === it.type ? .5 : 0) + (it.category && x.category === it.category ? 1 : 0) }))
      .filter(o => o.s >= 1).sort((a, b) => b.s - a.s || b.x.vote - a.x.vote).slice(0, 20).map(o => o.x);
  }
  /* Enlace de reproducción: siempre abre el panel de reproducción (#/play/...) */
  function playLink(it, s, e, trailer) {
    return `href="#/play/${encodeURIComponent(it.id)}${trailer ? '/trailer' : (s && e ? `/${s}x${e}` : '')}"`;
  }
  function resolveSource(it, s, e) {
    if (s && e) {
      const se = TMDB.seasonsOf(it).find(x => x.n === s);
      const ep = se && se.episodes.find(x => x.n === e);
      if (ep && ep.watch) return ep.watch;
    }
    return it.watch || '';
  }
  function firstEp(it) {
    const ss = TMDB.seasonsOf(it);
    for (const s of ss) for (const e of s.episodes) if (resolveSource(it, s.n, e.n)) return { s: s.n, e: e.n };
    return null;
  }

  /* ---------- Piezas ---------- */
  function card(it, row) {
    const b = badgeOf(it);
    const t10 = row && row.top10 && it.ov.top10 !== false;
    return `<a class="card focusable" href="#/t/${encodeURIComponent(it.id)}" data-id="${esc(it.id)}" aria-label="${esc(it.title)}">` +
      (it.poster ? `<img src="${esc(it.poster)}" alt="" loading="lazy" decoding="async">` :
        (it.type === 'channel' && it.logo ? `<span class="noimg chtile"><img src="${esc(it.logo)}" alt="" loading="lazy"><span>${esc(it.title)}</span></span>` : `<span class="noimg">${esc(it.title)}</span>`)) +
      (b ? `<span class="tag">${esc(b)}</span>` : '') + (t10 ? '<span class="t10">TOP10</span>' : '') + '</a>';
  }
  function moreTile(all, rest) {
    const href = `#/todo/${all.kind}` + (all.key ? '/' + encodeURIComponent(all.key) : '');
    return `<a class="card more-card focusable" href="${href}" aria-label="Ver todo, ${rest} más"><span class="mc-n">+${rest}</span><span class="mc-t">Ver todo</span></a>`;
  }
  function rowHtml(r) {
    let items = r.items, tile = '';
    if (r.all && items.length > C.ROW_LIMIT) { tile = moreTile(r.all, items.length - C.ROW_LIMIT); items = items.slice(0, C.ROW_LIMIT); }
    return `<section class="row"><h2>${r.logo ? `<img class="ch-logo" src="${esc(r.logo)}" alt="">` : ''}${esc(r.title)}</h2><div class="track">${items.map(it => card(it, r)).join('')}${tile}</div></section>`;
  }
  function epCard(it, e) {
    const ok = !!resolveSource(it, e.s, e.n);
    const body = `<span class="ep-img">${e.still ? `<img src="${esc(e.still)}" alt="" loading="lazy" decoding="async">` : ''}<span class="ep-n">E${e.n}</span>` +
      (ok ? ms('play_arrow', 'fill ep-play') : `<span class="ep-lock">${ms('lock')}<span>No disponible</span></span>`) + '</span>' +
      `<span class="ep-t">${esc(e.title)}</span><span class="ep-m">${e.runtime ? fmtRun(e.runtime) : ''}</span><span class="ep-o">${esc(e.overview)}</span>`;
    const at = `data-id="${esc(it.id)}" data-ep="${e.s}x${e.n}"`;
    return ok ? `<a class="ep focusable" ${playLink(it, e.s, e.n)} ${at}>${body}</a>`
      : `<button class="ep locked focusable" data-act="locked" aria-disabled="true" ${at}>${body}</button>`;
  }
  function titleBlock(it) {
    const inner = it.logo ? `<img class="logo" src="${esc(it.logo)}" alt="${esc(it.title)}" data-title="${esc(it.title)}">` : (it.title ? `<h1 class="title">${esc(it.title)}</h1>` : '');
    return `<div class="logo-box">${inner}</div>`;
  }
  function meta(it, detail, preview) {
    const p = [];
    if (isTop10(it)) p.push('<span class="t10chip">TOP 10</span>');
    if (it.rating && !preview) p.push(`<span class="age">${esc(it.rating)}</span>`);
    if (detail) {
      if (it.type === 'channel' && it.category) p.push(`<span>${esc(it.category)}</span>`);
      if (it.type === 'movie' && it.runtime) p.push(`<span>${fmtRun(it.runtime)}</span>`);
      else if (it.type === 'tv' && it.seasons) p.push(`<span>${it.seasons} ${it.seasons === 1 ? 'temporada' : 'temporadas'}</span>`);
      if (it.year) p.push(`<span>${esc(it.year)}</span>`);
      if (it.ad) p.push('<span class="ad">AD</span>');
    } else {
      if (it.year) p.push(`<span>${esc(it.year)}</span>`);
    }
    return p.join('');
  }
  function swapBg(wrap, url) {
    const tok = ++S.tok;
    if (!url) { wrap.querySelectorAll('.bgimg').forEach(x => x.classList.remove('on')); return; }
    const im = new Image();
    im.className = 'bgimg'; im.alt = ''; im.decoding = 'async';
    im.onload = () => {
      if (tok !== S.tok) return;
      wrap.insertBefore(im, wrap.querySelector('.shade'));
      requestAnimationFrame(() => {
        im.classList.add('on');
        wrap.querySelectorAll('.bgimg').forEach(x => { if (x !== im) { x.classList.remove('on'); setTimeout(() => x.remove(), 700); } });
      });
    };
    im.src = url;
  }
  /* Carrusel manual: lista de data/catalog.json "hero" + títulos con "carousel": true en overrides */
  function carouselList(kind) {
    const ok = x => kind === 'tv' ? x.type === 'tv' : kind === 'movie' ? x.type === 'movie' : kind === 'channels' ? x.type === 'channel' : true;
    const manual = (kind === 'home' || kind === 'tv' || kind === 'movie') ? S.catalog.hero.map(e => S.byEntry.get(e.entryKey)) : [];
    const car = x => ('carousel' in x.ov && x.ov.carousel !== null) ? x.ov.carousel : x.carousel;
    const on = x => car(x) !== undefined && car(x) !== null && car(x) !== false;
    const ord = x => typeof car(x) === 'number' ? car(x) : 999;
    const flagged = visible().filter(on).sort((a, b) => ord(a) - ord(b));
    const seen = new Set();
    let list = [...manual, ...flagged].filter(x => x && !x.hidden && ok(x) && !seen.has(x.id) && seen.add(x.id));
    if (!list.length) list = visible().filter(ok).sort((a, b) => b.vote - a.vote).slice(0, 5);
    return list;
  }
  /* "Drama", "Drama y comedia", "Drama, ciencia ficción y suspenso" (usa "e" antes de i-/hi-) */
  function genreText(list) {
    const g = list.map((x, i) => i ? x.charAt(0).toLowerCase() + x.slice(1) : x);
    if (g.length < 2) return g[0] || '';
    const last = g[g.length - 1];
    return g.slice(0, -1).join(', ') + (/^h?i(?![aeiou])/i.test(last) ? ' e ' : ' y ') + last;
  }
  function votesLine(it) {
    return `<div class="votes-line"><span class="score">★ ${it.vote.toFixed(1)}</span>` +
      (it.votes > 0 ? `<span class="votes">${it.votes.toLocaleString('es-MX')} votos</span>` : '') + '</div>';
  }
  /* Recorte exacto: la altura máxima del texto = líneas configuradas en CSS (-webkit-line-clamp), así no se ve el resto bajo los "..." */
  function fixClamp(root) {
    $$('.hero-info .overview', root || document).forEach(p => {
      const cs = getComputedStyle(p);
      const n = parseInt(cs.getPropertyValue('-webkit-line-clamp'), 10);
      if (!n) { p.style.maxHeight = ''; return; }
      const fs = parseFloat(cs.fontSize) || 16;
      p.style.maxHeight = Math.ceil(n * (parseFloat(cs.lineHeight) || fs * 1.2)) + 'px';
    });
  }
  function heroHtml(it, preview) {
    const l = labelOf(it), n = S.slides.length;
    const lab = l ? `<span class="label">${esc(l)}</span>` : '';   // sin contenido no se dibuja nada
    const gen = it.genres[0] ? `<span class="h-genres">${esc(it.genres[0])}</span>` : '';
    let bottom;
    if (preview) {
      const st = [];
      if (it.rating) st.push(`<span class="age">${esc(it.rating)}</span>`);
      if (it.vote > 0) st.push(`<span class="score">★ ${it.vote.toFixed(1)}</span>`);
      if (it.votes > 0) st.push(`<span class="votes">${it.votes.toLocaleString('es-MX')} votos</span>`);
      bottom = `<div class="hero-cta"><div class="hstats">${lab}${st.join('')}</div></div>`;
    } else {
      bottom = `<div class="hero-cta"><a class="btn primary focusable hero-btn" href="#/t/${encodeURIComponent(it.id)}">${ms('info')}<span>Ver Detalle</span></a>` +
        (n > 1 ? `<div class="dots">${S.slides.map((x, i) => `<button class="dot${i === S.si ? ' on' : ''}" data-act="slide" data-i="${i}" aria-label="Diapositiva ${i + 1}"></button>`).join('')}</div>` : '') + '</div>';
    }
    return titleBlock(it) + `<div class="meta">${preview ? '' : lab}${meta(it, !!preview, !!preview)}${gen}</div>` +
      `<p class="overview">${esc(it.overview)}</p>` + bottom;
  }
  function showSlide(i, fromUser) {
    const n = S.slides.length; if (!n) return;
    S.si = (i + n) % n;
    const it = S.slides[S.si], info = $('.hero-info'), wrap = $('.hero-bg');
    if (!info || !wrap) return;
    const hadFocus = document.activeElement && document.activeElement.classList.contains('hero-btn');
    S.heroId = it.id;
    swapBg(wrap, it.backdrop);
    info.innerHTML = heroHtml(it);
    fixClamp(info);
    info.classList.remove('in'); void info.offsetWidth; info.classList.add('in');
    if (hadFocus) { const b = $('.hero-btn'); if (b) b.focus({ preventScroll: true }); }
    if (fromUser) startRot();
  }
  function startRot() {
    clearInterval(S.rot);
    if (S.slides.length > 1) S.rot = setInterval(() => { if (!document.hidden && $('.hero-info')) showSlide(S.si + 1); }, 8000);
  }
  /* PC / TV / tablet con foco: el héroe muestra el título que tiene el borde blanco (sin botón ni puntos) */
  function previewHero(it) {
    const info = $('.hero-info'), wrap = $('.hero-bg');
    if (!info || !wrap || !it) return;
    S.preview = it.id; clearInterval(S.rot);
    swapBg(wrap, it.backdrop);
    info.innerHTML = heroHtml(it, true);
    fixClamp(info);
    info.classList.remove('in'); void info.offsetWidth; info.classList.add('in');
  }
  function endPreview() {
    if (!S.preview) return;
    S.preview = null; S.previewTouch = false;
    $$('.card.sel').forEach(c => c.classList.remove('sel'));
    if ($('.hero-info')) { showSlide(S.si); startRot(); }
  }
  function channelRows() {
    const list = visible().filter(x => x.type === 'channel').sort(byDate);
    if (!list.length) return [];
    const rows = [{ title: 'Todos los canales', items: list, all: { kind: 'channel', key: '' } }];
    const cats = new Map();
    list.forEach(x => { if (x.category) { if (!cats.has(x.category)) cats.set(x.category, []); cats.get(x.category).push(x); } });
    cats.forEach((items, title) => rows.push({ title, items: shuffle(items, 'channel:' + title), all: { kind: 'channel', key: title } }));
    return rows;
  }
  function setRow(i) {
    const vp = $('.rows'); if (!vp) return;
    const total = $$('.row', vp).length;
    S.row = Math.max(0, Math.min(Math.max(0, total - (S.n || 1)), i));
    vp.style.setProperty('--ri', S.row);
  }
  function ensureRow(j) {
    const n = S.n || 1;
    if (j < S.row) setRow(j); else if (j > S.row + n - 1) setRow(j - n + 1);
  }
  /* Cuántas categorías caben abajo (pantallas altas muestran 2 o más) */
  function fitRows() {
    const row = $('.row'); if (!row || !$('.rows')) return;
    const rh = row.offsetHeight || 1;
    const peek = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 2.6;
    S.n = Math.max(1, Math.floor((innerHeight * 0.62 - peek) / rh));
    document.documentElement.style.setProperty('--rows-n', S.n);
    setRow(S.row);
  }

  /* ---------- Vistas ---------- */
  const emptyState = (msg, back) => `<section class="page">${back ? `<div class="page-head">${proBack()}</div>` : ''}<p class="empty">${esc(msg)}</p></section>`;

  function renderBrowse(kind) {
    const rows = kind === 'tv' || kind === 'movie' ? genreRows(kind) : kind === 'channels' ? channelRows() : homeRows();
    if (!rows.length) { view.innerHTML = emptyState(kind === 'channels' ? 'Aún no hay canales. Agrégalos a mano en data/channels.json.' : 'No hay títulos en esta sección.'); return; }
    S.slides = carouselList(kind); S.si = 0;
    view.innerHTML = `<section class="browse"><div class="hero-bg"><div class="shade s1"></div><div class="shade s2"></div></div>` +
      `<button id="heroX" class="hero-x" hidden aria-label="Cerrar selección">${ms('close')}</button><div class="hero-info"></div><div class="rows" id="rows"><div class="rows-stack">${rows.map(rowHtml).join('')}</div></div></section>`;
    const vp = $('.rows'); vp.addEventListener('scroll', () => { vp.scrollTop = 0; vp.scrollLeft = 0; });
    fitRows();
    const m = S.focus[S.key];
    if (m) { const c = $(`.card[data-id="${CSS.escape(m.id)}"]`); if (c) ensureRow($$('.row').indexOf(c.closest('.row'))); }
    showSlide(0); startRot();
  }

  function renderDetail(id) {
    const it = S.items.get(id);
    if (!it || it.hidden) { view.innerHTML = emptyState('Este título no está disponible.', true); return; }
    S.expanded = false; S.detailId = id;
    if (S.returnMode !== id) delete S.seasonOf[id];
    const rel = related(it), ss = TMDB.seasonsOf(it), first = firstEp(it);
    const last = S.last[it.id];
    const cont = !!(last && ss.some(s => s.n === last.s && s.episodes.some(x => x.n === last.e)) && resolveSource(it, last.s, last.e));
    const fe = cont ? last : first;
    const canWatch = resolveSource(it, fe && fe.s, fe && fe.e);
    const watchLink = playLink(it, fe && fe.s, fe && fe.e);
    view.innerHTML =
      `<section class="detail" data-mode="info" data-eps="${ss.length ? 1 : 0}"><div class="hero-bg"><div class="shade s1"></div><div class="shade s2"></div></div>` +
      `<div class="d-main"><div class="d-top">${titleBlock(it)}<div class="d-full">` +
      (meta(it, true) ? `<div class="meta">${meta(it, true)}</div>` : '') +
      (it.tagline ? `<div class="tagline">${esc(it.tagline)}</div>` : '') +
      (it.overview ? '<p class="overview" id="ov"></p>' : '') +
      (it.genres.length ? `<div class="genres">${esc(genreText(it.genres))}</div>` : '') +
      (it.vote > 0 ? votesLine(it) : '') +
      `<div class="actions">${proBack()}` +
      (canWatch ? `<a class="btn primary focusable" ${watchLink}>${ms('play_arrow', 'fill')}<span>${cont ? `Continuar T${fe.s} E${fe.e}` : fe ? `Ver T${fe.s} E${fe.e}` : it.type === 'channel' ? 'Ver en vivo' : 'Ver ahora'}</span></a>` :
        `<button class="btn primary locked focusable" data-act="locked" aria-disabled="true">${ms('lock')}<span>No disponible</span></button>`) +
      `<button class="ibtn focusable" data-act="list" aria-label="Mi lista"></button>` +
      (it.trailer ? `<a class="ibtn focusable" ${playLink(it, 0, 0, true)} aria-label="Tráiler">${ms('movie')}</a>` : '') +
      `</div></div></div>` +
      `<div class="d-tabs">` + (ss.length ? `<button class="tab focusable" data-act="tab" data-tab="episodes" data-l="Episodios" data-c="Cerrar episodios">Episodios</button>` : '') +
      (rel.length ? `<button class="tab focusable" data-act="tab" data-tab="related" data-l="Quizá también te guste" data-c="Cerrar recomendaciones">Quizá también te guste</button>` : '') + `</div>` +
      `<div class="d-panel" id="dpanel" inert></div></div></section>`;
    S.heroId = it.id;
    swapBg($('.hero-bg'), it.backdrop);
    paintToggles(it);
    if (it.overview) requestAnimationFrame(() => fitOverview(it));
    setMode(S.returnMode === id ? (S.modes[id] || 'info') : 'info', true);
    S.returnMode = '';
  }
  function setMode(m, init) {
    const d = $('.detail'); const it = S.items.get(S.detailId); if (!d || !it) return;
    if (m === 'episodes' && d.dataset.eps !== '1') m = 'info';
    if (m === 'related' && !related(it).length) m = 'info';
    d.dataset.mode = m; S.modes[it.id] = m;
    $('.d-full').toggleAttribute('inert', isDesk() && m !== 'info');
    $$('.tab').forEach(t => { const on = t.dataset.tab === m; t.classList.toggle('active', on); t.textContent = on ? t.dataset.c : t.dataset.l; });
    const p = $('#dpanel');
    p.toggleAttribute('inert', m === 'info');
    if (m === 'related') p.innerHTML = `<div class="track">${related(it).map(x => card(x)).join('')}</div>`;
    else if (m === 'episodes') { p.innerHTML = episodesPanel(it); centerSeason(); }
    if (!init && m !== 'info' && document.body.classList.contains('kb')) {
      setTimeout(() => { const t = $('#dpanel .ep, #dpanel .card'); if (t) { t.focus({ preventScroll: true }); vis(t); } }, 60);
    }
  }
  function curSeason(it) {
    const ss = TMDB.seasonsOf(it); if (!ss.length) return null;
    const last = S.last[it.id];
    return ss.find(s => s.n === S.seasonOf[it.id]) || (last && ss.find(s => s.n === last.s)) || ss[0];
  }
  function epsHtml(it) {
    const cur = curSeason(it);
    return `<div class="track eps">${cur ? cur.episodes.map(e => epCard(it, e)).join('') : ''}</div>`;
  }
  function episodesPanel(it) {
    const ss = TMDB.seasonsOf(it); if (!ss.length) return '';
    const cur = curSeason(it);
    return (ss.length > 1 ? `<div class="seasons">${ss.map(s => `<button class="spill focusable${s.n === cur.n ? ' on' : ''}" data-act="season" data-s="${s.n}">Temporada ${s.n}</button>`).join('')}</div>` : '') + epsHtml(it);
  }
  function centerSeason() {
    const sc = $('#dpanel .seasons'), on = $('#dpanel .spill.on');
    if (!sc || !on) return;
    const a = sc.getBoundingClientRect(), b = on.getBoundingClientRect();
    sc.scrollLeft += (b.left + b.width / 2) - (a.left + a.width / 2);
  }
  function paintToggles(it) {
    const l = $('[data-act="list"]');
    if (l) l.innerHTML = S.list.includes(it.id) ? ms('check') : ms('add');
  }
  function fitOverview(it) {
    const p = $('#ov'); if (!p) return;
    const text = it.overview, lines = 2;
    p.textContent = text;
    if (S.expanded) { p.innerHTML = esc(text) + ' <button class="more focusable" data-act="more">Menos</button>'; return; }
    const lh = parseFloat(getComputedStyle(p).lineHeight) || 24, max = lh * lines + 2;
    if (p.offsetHeight <= max) return;
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      p.innerHTML = esc(text.slice(0, mid).trimEnd()) + '… <button class="more focusable">Más</button>';
      if (p.offsetHeight <= max) lo = mid; else hi = mid - 1;
    }
    p.innerHTML = esc(text.slice(0, lo).trimEnd()) + '… <button class="more focusable" data-act="more">Más</button>';
  }

  function renderPlay(r) {
    const it = S.items.get(r.id);
    if (!it) { view.innerHTML = emptyState('Este título no está disponible.', true); return; }
    let src = '', title = it.title;
    if (r.ep === 'trailer') { src = it.trailer; title += ' · Tráiler'; }
    else {
      const m = /^(\d+)x(\d+)$/.exec(r.ep || '');
      let sn = 0, en = 0;
      if (m) { sn = +m[1]; en = +m[2]; title += ` · T${sn} E${en}`; S.last[it.id] = { s: sn, e: en }; jset('cv_last', S.last); }
      src = resolveSource(it, sn, en);
    }
    if (!src) { toast('Este título aún no tiene video.'); if (history.length > 1) history.back(); else location.hash = '#/t/' + encodeURIComponent(it.id); return; }
    S.returnMode = r.id;
    Player.open(view, { title, rating: it.rating, src, onBack: goBack });
  }

  /* Ver todo (películas / series / canales, o un género / categoría) */
  function renderAll(r) {
    const kind = r.kind, key = r.key;
    let list = visible().filter(x => x.type === kind);
    if (key) list = list.filter(x => kind === 'channel' ? x.category === key : x.genres.includes(key));
    list = key ? shuffle(list, kind + ':' + key) : list.sort(byDate);
    const sub = kind === 'tv' ? 'Series' : kind === 'movie' ? 'Películas' : 'Canales';
    const title = key || (kind === 'tv' ? 'Todas las series' : kind === 'movie' ? 'Todas las películas' : 'Todos los canales');
    view.innerHTML = `<section class="page"><div class="page-head">${proBack()}<div>${key ? `<p class="s-sub">${sub}</p>` : ''}<h1 class="page-title">${esc(title)}</h1></div></div>` +
      (list.length ? `<div class="grid">${list.map(x => card(x)).join('')}</div>` : '<p class="empty">No hay títulos aquí.</p>') + '</section>';
  }

  /* Búsqueda */
  function sfield(id, val, t, ph) {
    return `<div class="sfield">${ms('search')}<input id="${id}" class="focusable" type="search" placeholder="${ph}" autocomplete="off" aria-label="${ph}" value="${esc(val)}">` +
      `<button class="sclear focusable" data-act="sclear" data-t="${t}" aria-label="Limpiar"${val ? '' : ' hidden'}>${ms('close')}</button></div>`;
  }
  function renderSearch() {
    const vk = vkMQ.matches; // teclado virtual solo en horizontal y >= 1200 px
    const cnt = new Map(); visible().forEach(x => x.genres.forEach(g => cnt.set(g, (cnt.get(g) || 0) + 1)));
    const genres = [...cnt].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(g => g[0]);
    const gbtns = genres.map(g => `<button class="gbtn focusable" data-act="genre" data-g="${esc(g)}">${esc(g)}<span class="gx">${ms('close')}</span></button>`).join('');
    const keys = 'abcdefghijklmnñopqrstuvwxyz1234567890'.split('').map(k => `<button class="key focusable" data-k="${k}">${k}</button>`).join('');
    view.innerHTML = `<section class="page search-page${vk ? ' vk' : ''}"><aside class="s-side">` +
      (vk ? `<div class="vkeys">${keys}</div><div class="vwide"><button class="key focusable" data-k="BACK" aria-label="Borrar">${ms('backspace')}</button><button class="key focusable" data-k="SPACE" aria-label="Espacio">${ms('space_bar')}</button><button class="key focusable" data-k="CLEAR" aria-label="Limpiar">${ms('delete')}</button></div><div class="glist">${gbtns}</div>` : '') +
      `</aside><div class="s-main">` +
      (vk ? `<h1 class="s-q">${ms('search')}<span id="qtxt"></span><button class="sclear focusable" data-act="sclear" data-t="search" aria-label="Limpiar" hidden>${ms('close')}</button></h1>` :
        `<div class="search">${sfield('q', S.q, 'search', 'Encuentra películas, series y más')}<button class="fbtn focusable" data-act="filter" aria-label="Filtrar por género">${ms('tune')}<span id="ftxt">Filtrar</span></button></div><div class="fpanel" id="fpanel" hidden>${gbtns}</div>`) +
      `<div id="res"></div></div></section>`;
    const q = $('#q');
    if (q) { q.addEventListener('input', () => { S.q = q.value; paintSearch(); }); if (!isTouch()) q.focus({ preventScroll: true }); }
    paintSearch();
  }
  function paintSearch() {
    const res = $('#res'); if (!res) return;
    const t = norm(S.q).trim();
    const qt = $('#qtxt');
    if (qt) { qt.textContent = S.q || 'Encuentra películas, series y más'; qt.classList.toggle('ph', !S.q); }
    $$('.sclear[data-t="search"]').forEach(b => { b.hidden = !S.q; });
    const ft = $('#ftxt'); if (ft) ft.textContent = S.genre || 'Filtrar';
    const fb = $('.fbtn'); if (fb) fb.classList.toggle('on', !!S.genre);
    $$('.gbtn').forEach(b => b.classList.toggle('on', b.dataset.g === S.genre));
    if (!t && !S.genre) {
      const pop = type => visible().filter(x => x.type === type).sort(byDate);
      const rows = [
        { title: 'Películas que no puedes perder', items: pop('movie'), all: { kind: 'movie', key: '' } },
        { title: 'Popular en series', items: pop('tv'), all: { kind: 'tv', key: '' } },
        { title: 'Canales destacados', items: pop('channel'), all: { kind: 'channel', key: '' } }
      ].filter(r => r.items.length);
      res.innerHTML = rows.length ? rows.map(rowHtml).join('') : '<p class="empty">Aún no hay títulos.</p>';
      return;
    }
    let list = visible();
    if (S.genre) list = list.filter(x => x.genres.includes(S.genre));
    if (t) list = list.filter(x => norm([x.title, x.genres.join(' '), x.year, x.imdb].join(' ')).includes(t));
    res.innerHTML = (S.genre ? `<h2 class="s-g">${esc(S.genre)}</h2>` : '') + (list.length ? `<div class="grid">${list.map(x => card(x)).join('')}</div>` : '<p class="empty">Sin resultados. Prueba con otro título o género.</p>');
  }

  const onVk = () => { if (parse().name === 'buscar') renderSearch(); };
  if (vkMQ.addEventListener) vkMQ.addEventListener('change', onVk); else if (vkMQ.addListener) vkMQ.addListener(onVk);

  function renderList() {
    view.innerHTML = `<section class="page"><div class="search">${sfield('lq', S.lq, 'list', 'Buscar en mi lista')}</div><div id="lres"></div></section>`;
    const q = $('#lq'); q.addEventListener('input', () => { S.lq = q.value; paintList(); });
    paintList();
  }
  function paintList() {
    const res = $('#lres'); if (!res) return;
    const t = norm(S.lq).trim();
    const all = S.list.map(id => S.items.get(id)).filter(x => x && !x.hidden);
    const list = t ? all.filter(x => norm([x.title, x.genres.join(' '), x.year].join(' ')).includes(t)) : all;
    const c = $('.sclear[data-t="list"]'); if (c) c.hidden = !S.lq;
    res.innerHTML = list.length ? `<div class="grid">${list.map(x => card(x)).join('')}</div>` :
      `<p class="empty">${all.length ? 'Sin resultados en tu lista.' : 'Aún no agregas nada. Abre un título y toca + para guardarlo aquí.'}</p>`;
  }

  /* ---------- Router ---------- */
  function parse() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    if (h.startsWith('t/')) return { name: 't', id: h.slice(2) };
    if (h.startsWith('todo/')) { const [, kind, ...rest] = h.split('/'); return { name: 'todo', kind, key: rest.join('/') }; }
    if (h.startsWith('play/')) { const [id, ep] = h.slice(5).split('/'); return { name: 'play', id, ep: ep || '' }; }
    const n = h.split('/')[0] || 'home';
    return { name: ['home', 'buscar', 'peliculas', 'series', 'canales', 'lista'].includes(n) ? n : 'home' };
  }
  /* Posición de cada pestaña: se conserva al entrar/salir de un artículo; al cambiar de pestaña vuelve al inicio */
  function takeSnap() {
    const m = $('.s-main');
    return { y: scrollY, row: S.row, si: S.si, main: m ? m.scrollTop : 0, tracks: $$('.track').map(t => t.scrollLeft) };
  }
  function applySnap(sn) {
    const st = $('.rows-stack');
    if (st) st.style.transition = 'none';
    if ($('.browse')) { if (sn.row) setRow(sn.row); if (sn.si && S.slides && S.slides.length > sn.si) showSlide(sn.si); }
    $$('.track').forEach((t, i) => { if (sn.tracks[i]) { t.style.scrollBehavior = 'auto'; t.scrollLeft = sn.tracks[i]; } });
    const m = $('.s-main'); if (m) m.scrollTop = sn.main;
    scrollTo(0, sn.y);
    if (st) { void st.offsetHeight; requestAnimationFrame(() => requestAnimationFrame(() => { st.style.transition = ''; })); }
  }
  function render(keepScroll) {
    try { renderRoute(keepScroll); }
    catch (err) {
      console.error(err);
      try { Player.close(); } catch (e) {}
      clearInterval(S.rot);
      view.innerHTML = `<section class="page"><p class="empty">Ocurrió un problema al mostrar esta pantalla.</p><div class="actions"><a class="btn primary focusable" href="#/">${ms('home')}<span>Ir al Inicio</span></a></div></section>`;
    }
  }
  function renderRoute(keepScroll) {
    const r = parse();
    const from = S.key;
    if (from && !/^(t\/|play\/)/.test(from)) S.snap[from] = takeSnap();
    if (r.name !== 't' && r.name !== 'play') S.returnMode = '';
    Player.close(); clearInterval(S.rot);
    const key = r.name === 't' ? 't/' + r.id : r.name === 'todo' ? 'todo/' + r.kind + '/' + (r.key || '') : r.name === 'play' ? 'play/' + r.id + '/' + (r.ep || '') : r.name;
    S.key = key; S.heroId = null; S.row = 0; S.preview = null; S.previewTouch = false; S.selMode = false;
    if (r.name === 'todo') S.nav = { tv: 'series', movie: 'peliculas', channel: 'canales' }[r.kind] || '';
    else if (r.name !== 't' && r.name !== 'play') S.nav = r.name === 'home' ? '' : r.name;
    document.body.dataset.view = r.name;
    $$('.nav').forEach(a => a.classList.toggle('active', a.dataset.nav === S.nav));
    if (r.name === 't') renderDetail(r.id);
    else if (r.name === 'play') renderPlay(r);
    else if (r.name === 'series') renderBrowse('tv');
    else if (r.name === 'peliculas') renderBrowse('movie');
    else if (r.name === 'canales') renderBrowse('channels');
    else if (r.name === 'todo') renderAll(r);
    else if (r.name === 'buscar') renderSearch();
    else if (r.name === 'lista') renderList();
    else renderBrowse('home');
    const restore = keepScroll || /^(t\/|play\/|todo\/)/.test(from || '');
    if (restore && S.snap[key]) applySnap(S.snap[key]); else { delete S.snap[key]; scrollTo(0, 0); }
    focusInitial();
  }

  /* ---------- Foco / control remoto ---------- */
  function focusInitial(force) {
    if (!force && !document.body.classList.contains('kb')) return;
    if (Player.active()) { const b = $('.player [data-p="back"]'); b && b.focus(); return; }
    const m = S.focus[S.key];
    let el = null;
    if (m) el = m.ep ? $(`.ep[data-id="${CSS.escape(m.id)}"][data-ep="${m.ep}"]`) : $(`.card[data-id="${CSS.escape(m.id)}"]`);
    el = el || $('.d-full .btn') || $('.d-full .ibtn:not(.pro-back)') || $('.search-page.vk .key') || $('.hero-btn') || $('.card') || $('#q') || $('.nav.active');
    if (el) { el.focus({ preventScroll: true }); vis(el); }
  }
  /* Alineación horizontal determinista de las filas: calcula posiciones absolutas (no depende de animaciones en curso
     ni de cómo ajuste el scroll-snap), así la última tarjeta —incluida "+N Ver todo"— siempre queda 100% visible con su margen final. */
  function alignTrack(tr, el) {
    const cs = getComputedStyle(tr);
    const lp = parseFloat(cs.paddingLeft) || 0, rp = parseFloat(cs.paddingRight) || 0;
    const a = tr.getBoundingClientRect(), b = el.getBoundingClientRect();
    const now = Date.now();
    const base = (tr._tx !== undefined && now - tr._tt < 700) ? tr._tx : tr.scrollLeft;   // posición a la que ya va el scroll
    const x = tr.scrollLeft + (b.left - a.left);                                          // posición del elemento dentro de la fila
    const view = tr.clientWidth, max = Math.max(0, tr.scrollWidth - view);
    const step = b.width + (parseFloat(cs.columnGap) || 0);
    let target = null;
    if (x - base < lp - 2) target = x - lp;
    else if (x - base + b.width > view - rp + 1) target = Math.ceil((x + b.width + rp - view) / step - 0.001) * step;
    if (target === null) return;
    target = Math.max(0, Math.min(max, Math.round(target)));
    tr._tx = target; tr._tt = now;
    tr.scrollTo({ left: target, behavior: 'smooth' });
  }
  function vis(el) {
    const tr = el.closest('.track,.seasons');
    if (tr) {
      if (tr.classList.contains('track')) alignTrack(tr, el);
      else {
        const cs = getComputedStyle(tr), a = tr.getBoundingClientRect(), b = el.getBoundingClientRect();
        const lp = parseFloat(cs.paddingLeft) || 0, rp = parseFloat(cs.paddingRight) || 0;
        if (b.left < a.left + lp - 2) tr.scrollBy({ left: b.left - a.left - lp, behavior: 'smooth' });
        else if (b.right > a.right - rp) tr.scrollBy({ left: b.right - a.right + rp, behavior: 'smooth' });
      }
    }
    const row = el.closest('.row');
    if (row && $('.browse')) { ensureRow($$('.row').indexOf(row)); return; }
    if ($('.detail') && isDesk()) return;
    if ($('.player')) return;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
  function move(dir) {
    const a = document.activeElement;
    const cur = a && a.classList && a.classList.contains('focusable') ? a : null;
    if (!cur) { focusInitial(true); return; }
    const c = cur.getBoundingClientRect();
    const scope = $('.player') ? $$('.player .focusable') : $$('.focusable');
    const strict = cur.matches('.card,.ep,.spill');
    let best = null, bs = Infinity;
    for (const el of scope) {
      if (el === cur || !el.getClientRects().length || el.closest('[inert]') || el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      const cx = (c.left + c.right) / 2, cy = (c.top + c.bottom) / 2, rx = (r.left + r.right) / 2, ry = (r.top + r.bottom) / 2;
      if (strict && (dir === 'left' || dir === 'right') && Math.abs(ry - cy) > c.height * .5 && !(dir === 'left' && el.closest('#rail'))) continue;
      let p, s;
      if (dir === 'right') { p = r.left - c.right; s = Math.abs(ry - cy); if (p < -c.width * .3) continue; }
      else if (dir === 'left') { p = c.left - r.right; s = Math.abs(ry - cy); if (p < -c.width * .3) continue; }
      else if (dir === 'down') { p = r.top - c.bottom; s = Math.abs(rx - cx); if (p < -c.height * .3) continue; }
      else { p = c.top - r.bottom; s = Math.abs(rx - cx); if (p < -c.height * .3) continue; }
      const score = Math.max(p, 0) + s * (dir === 'left' || dir === 'right' ? 2.5 : 1.2);
      if (score < bs) { bs = score; best = el; }
    }
    if (best) { best.focus({ preventScroll: true }); vis(best); }
    else if (dir === 'up' && cur.classList.contains('tab') && $('.detail') && $('.detail').dataset.mode !== 'info' && isDesk()) {
      setMode('info'); setTimeout(() => { const b = $('.d-full .btn') || $('.d-full .ibtn:not(.pro-back)'); b && b.focus({ preventScroll: true }); }, 60);
    }
  }
  function goBack() {
    if (S.selMode) { selClose(); return; }
    const r = parse();
    if (r.name === 't' && isDesk() && $('.detail') && $('.detail').dataset.mode !== 'info') { setMode('info'); return; }
    if (r.name === 't' || r.name === 'play' || r.name === 'todo') { if (history.length > 1) history.back(); else location.hash = r.name === 'play' ? '#/t/' + encodeURIComponent(r.id) : '#/'; }
    else if (r.name !== 'home') location.hash = '#/';
  }
  /* Navegación vertical entre categorías: usa el contenedor de filas (.row) directamente, sin depender de la geometría (clave en TV) */
  function moveVert(dir) {
    const a = document.activeElement;
    if (!a || !a.classList || !$('.browse')) return false;
    if (a.classList.contains('hero-btn')) {
      if (dir !== 'down') return false;
      const row = $$('.row')[S.row]; if (!row) return false;
      const all = [...row.querySelectorAll('.focusable')];
      const c = all.find(x => !x.classList.contains('gone') && !x.classList.contains('under')) || all[0];
      if (!c) return false;
      c.focus({ preventScroll: true }); vis(c); return true;
    }
    const row = a.closest('.row');
    if (!row || !a.matches('.card')) return false;
    const rows = $$('.row'), j = rows.indexOf(row) + (dir === 'down' ? 1 : -1);
    if (j >= rows.length) return true;   // última categoría: se queda
    if (j < 0) return false;             // primera categoría hacia arriba: botón del carrusel
    const ar = a.getBoundingClientRect(), cx = ar.left + ar.width / 2;
    let best = null, bd = Infinity;
    rows[j].querySelectorAll('.focusable').forEach(el => {
      const r = el.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - cx);
      if (d < bd) { bd = d; best = el; }
    });
    if (!best) return false;
    best.focus({ preventScroll: true }); vis(best); return true;
  }
  const DIRS = { ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down', Right: 'right', Left: 'left', Up: 'up', Down: 'down', 39: 'right', 37: 'left', 38: 'up', 40: 'down' };
  addEventListener('keydown', e => {
    if (Player.active() && Player.key(e)) { e.preventDefault(); return; }
    const inInput = e.target && e.target.tagName === 'INPUT' && e.target.type !== 'range';
    const vkOn = parse().name === 'buscar' && $('.search-page.vk') && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (vkOn) {
      if (/^[\p{L}\p{N}]$/u.test(e.key)) { S.q += e.key.toLowerCase(); paintSearch(); e.preventDefault(); return; }
      if (e.key === 'Backspace' && S.q) { S.q = S.q.slice(0, -1); paintSearch(); e.preventDefault(); return; }
    }
    const dir = DIRS[e.key] || DIRS[e.code] || DIRS[e.keyCode || e.which];
    if (dir) {
      if (inInput && (dir === 'left' || dir === 'right')) return;
      const ae = document.activeElement;
      if (ae && ae.classList && ae.classList.contains('hero-btn') && (dir === 'left' || dir === 'right')) {
        document.body.classList.add('kb'); e.preventDefault();
        if (dir === 'right') showSlide(S.si + 1, true); else if (S.si > 0) showSlide(S.si - 1, true); else move('left');
        return;
      }
      document.body.classList.add('kb'); e.preventDefault();
      if ((dir === 'up' || dir === 'down') && moveVert(dir)) return;
      move(dir); return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') document.body.classList.add('kb');
    const back = e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack' || e.key === 'XF86Back' || e.keyCode === 10009 || e.keyCode === 461 || (e.key === 'Backspace' && !inInput);
    if (back) { e.preventDefault(); goBack(); }
  });
  /* Táctil: mantener presionada una tarjeta activa el "modo borde blanco": cada toque selecciona un título
     y muestra su detalle en el carrusel (tocar el ya seleccionado lo abre). La X del carrusel lo cierra. */
  let lpT = 0, lpX = 0, lpY = 0, lpFired = false;
  const selX = on => { const x = $('#heroX'); if (x) x.hidden = !on; };
  function selectCard(c) {
    const it = S.items.get(c.dataset.id); if (!it) return;
    $$('.card.sel').forEach(x => x.classList.remove('sel'));
    c.classList.add('sel');
    previewHero(it); S.previewTouch = true;
  }
  function selClose() { S.selMode = false; selX(false); endPreview(); }
  addEventListener('pointerdown', e => {
    document.body.classList.remove('kb');
    clearTimeout(lpT); lpFired = false;
    if (!S.selMode) endPreview();
    const c = !S.selMode && e.pointerType !== 'mouse' && e.target.closest && e.target.closest('.card[data-id]');
    if (c && $('.browse')) {
      lpX = e.clientX; lpY = e.clientY;
      lpT = setTimeout(() => {
        lpFired = true; S.selMode = true; selX(true); selectCard(c);
        if (navigator.vibrate) navigator.vibrate(15);
      }, 450);
    }
  }, true);
  addEventListener('pointermove', e => { if (lpT && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 10) { clearTimeout(lpT); lpT = 0; } }, { passive: true });
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { clearTimeout(lpT); lpT = 0; }, true));
  document.addEventListener('click', e => {
    const c = e.target.closest && e.target.closest('.card[data-id]');
    if (lpFired && e.target.closest && e.target.closest('.card')) { e.preventDefault(); e.stopPropagation(); lpFired = false; return; }
    if (S.selMode && c && $('.browse') && !c.classList.contains('sel')) { e.preventDefault(); e.stopPropagation(); selectCard(c); }
  }, true);

  /* Sin zoom, sin selección, sin menú contextual ni arrastrar imágenes */
  const inField = el => { const t = el && (el.nodeType === 1 ? el : el.parentElement); return !!(t && t.closest && t.closest('input,textarea')); };
  document.addEventListener('contextmenu', e => { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('selectstart', e => { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', e => e.preventDefault());
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault()));
  addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '_', '0'].includes(e.key)) e.preventDefault(); });
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!el.classList) return;
    if ((el.classList.contains('card') || el.classList.contains('ep')) && el.dataset.id) S.focus[S.key] = { id: el.dataset.id, ep: el.dataset.ep || '' };
    clearTimeout(S.ht);
    const it = el.classList.contains('card') && el.dataset.id && S.items.get(el.dataset.id);
    if (it && $('.browse') && isDesk() && document.body.classList.contains('kb')) S.ht = setTimeout(() => previewHero(it), 90);
    else if (S.preview && !S.previewTouch) S.ht = setTimeout(endPreview, 60);
  });
  document.addEventListener('focusout', () => {
    if (!S.preview || S.previewTouch) return;
    clearTimeout(S.ht);
    S.ht = setTimeout(() => {
      const a = document.activeElement;
      if (!(a && a.classList && a.classList.contains('card') && a.dataset.id && $('.browse') && document.body.classList.contains('kb'))) endPreview();
    }, 120);
  });
  document.addEventListener('error', e => {
    const t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    if (t.classList.contains('logo')) { const h = document.createElement('h1'); h.className = 'title'; h.textContent = t.dataset.title || ''; t.replaceWith(h); }
    else t.style.visibility = 'hidden';
  }, true);

  /* Scroll mecanizado por filas: el carrusel superior nunca se tapa */
  /* Rueda del mouse / trackpad en TODA la pantalla (la escucha va en window, no en un contenedor):
     da igual dónde esté el cursor o dónde se hizo clic. Un movimiento de rueda = una categoría. */
  let wacc = 0, wlast = 0;
  window.addEventListener('wheel', e => {
    if (e.ctrlKey) return;                                   // el zoom está bloqueado por otro listener
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    const dx = e.deltaX * k, dy = e.deltaY * k;
    const tr = e.target.closest && e.target.closest('.track');
    if (tr && Math.abs(dx) > Math.abs(dy)) {                  // horizontal sobre un carrusel: una tarjeta por gesto
      e.preventDefault();
      const now = Date.now();
      if (now - S.wx < 260 || Math.abs(dx) < 8) return;
      S.wx = now;
      const c = tr.firstElementChild; if (!c) return;
      const step = c.getBoundingClientRect().width + (parseFloat(getComputedStyle(tr).columnGap) || 0);
      tr.scrollBy({ left: (dx > 0 ? 1 : -1) * step, behavior: 'smooth' });
      return;
    }
    if (!$('.browse') || Math.abs(dx) > Math.abs(dy)) return;
    e.preventDefault();
    const now = Date.now();
    if (now - S.wt < 380) { wacc = 0; wlast = now; return; } // ignora la inercia del trackpad
    if (now - wlast > 160 || (wacc && Math.sign(wacc) !== Math.sign(dy))) wacc = 0;
    wlast = now; wacc += dy;
    if (Math.abs(wacc) < 40) return;
    S.wt = now; wacc = 0;
    setRow(S.row + (dy > 0 ? 1 : -1));
  }, { passive: false });

  let hx0 = null, hy0 = 0;
  view.addEventListener('touchstart', e => { if (!e.target.closest('.hero-info')) return; hx0 = e.touches[0].clientX; hy0 = e.touches[0].clientY; }, { passive: true });
  view.addEventListener('touchend', e => {
    if (hx0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - hx0, dy = t.clientY - hy0; hx0 = null;
    if (!S.preview && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) showSlide(S.si + (dx < 0 ? 1 : -1), true);
  }, { passive: true });
  /* Táctil: deslizar arriba/abajo en CUALQUIER parte de la pantalla de categorías (carrusel incluido) mueve las categorías.
     La fila sigue al dedo y al soltar se acomoda en una fila; los gestos horizontales siguen siendo de los carruseles. */
  let tg = null;
  document.addEventListener('touchstart', e => {
    tg = null;
    if (!$('.browse') || e.touches.length !== 1) return;
    if (e.target.closest && e.target.closest('input,textarea,.hero-x')) return;
    const t = e.touches[0], row = $('.row');
    tg = { x: t.clientX, y: t.clientY, dy: 0, axis: '', base: S.row, t0: Date.now(), st: $('.rows-stack'), rh: row ? row.offsetHeight : 0 };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!tg) return;
    const t = e.touches[0], dx = t.clientX - tg.x, dy = t.clientY - tg.y;
    if (!tg.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      tg.axis = Math.abs(dy) > Math.abs(dx) * 1.2 ? 'y' : 'x';
      if (tg.axis === 'y' && tg.st) tg.st.style.transition = 'none';
    }
    if (tg.axis !== 'y' || !tg.st || !tg.rh) return;
    if (e.cancelable) e.preventDefault();
    tg.dy = dy;
    const max = Math.max(0, $$('.row', tg.st).length - (S.n || 1)) * tg.rh;
    const off = Math.max(0, Math.min(max, tg.base * tg.rh - dy));
    tg.st.style.transform = `translateY(${-off}px)`;
  }, { passive: false });
  const tEnd = () => {
    const g = tg; tg = null;
    if (!g || g.axis !== 'y' || !g.st) return;
    const v = Math.abs(g.dy) / Math.max(Date.now() - g.t0, 1);
    const step = (Math.abs(g.dy) > g.rh * 0.22 || (v > 0.5 && Math.abs(g.dy) > 24)) ? (g.dy < 0 ? 1 : -1) : 0;
    g.st.style.transition = ''; g.st.style.transform = '';
    setRow(g.base + step);
  };
  document.addEventListener('touchend', tEnd, { passive: true });
  document.addEventListener('touchcancel', tEnd, { passive: true });

  /* ---------- Acciones ---------- */
  view.addEventListener('click', e => {
    if (e.target.closest('#heroX')) { selClose(); return; }
    const kb = e.target.closest('[data-k]');
    if (kb) {
      const k = kb.dataset.k;
      if (k === 'BACK') S.q = S.q.slice(0, -1); else if (k === 'SPACE') S.q += ' '; else if (k === 'CLEAR') { S.q = ''; S.genre = ''; } else S.q += k;
      paintSearch(); return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, it = S.items.get(S.detailId);
    if (act === 'back') goBack();
    else if (act === 'locked') toast('Este contenido aún no tiene video disponible.');
    else if (act === 'slide') showSlide(+b.dataset.i, true);
    else if (act === 'genre') { S.genre = S.genre === b.dataset.g ? '' : b.dataset.g; const fp = $('#fpanel'); if (fp) fp.hidden = true; paintSearch(); }
    else if (act === 'filter') { const fp = $('#fpanel'); if (fp) fp.hidden = !fp.hidden; }
    else if (act === 'sclear') {
      const list = b.dataset.t === 'list', inp = $(list ? '#lq' : '#q');
      if (list) S.lq = ''; else S.q = '';
      if (inp) { inp.value = ''; if (!isTouch()) inp.focus({ preventScroll: true }); }
      if (list) paintList(); else paintSearch();
    }
    else if (act === 'tab') { const m = b.dataset.tab; setMode($('.detail').dataset.mode === m ? 'info' : m); }
    else if (act === 'season') { S.seasonOf[it.id] = +b.dataset.s; $$('#dpanel .spill').forEach(p => p.classList.toggle('on', p === b)); const old = $('#dpanel .eps'); if (old) old.outerHTML = epsHtml(it); }
    else if (act === 'more' && it) { S.expanded = !S.expanded; fitOverview(it); const m = $('.more'); if (m && document.body.classList.contains('kb')) m.focus({ preventScroll: true }); }
    else if (act === 'list' && it) { const i = S.list.indexOf(it.id); if (i < 0) S.list.push(it.id); else S.list.splice(i, 1); jset('cv_list', S.list); paintToggles(it); toast(i < 0 ? 'Agregado a Mi lista' : 'Quitado de Mi lista'); }
  });

  /* Cambiar de pestaña = volver al inicio de esa pestaña */
  $('#rail').addEventListener('click', e => {
    const n = e.target.closest('.nav'); if (!n) return;
    const name = n.dataset.nav || 'home';
    if (parse().name === name) { e.preventDefault(); return; }
    delete S.focus[name]; delete S.scroll[name]; delete S.snap[name];
  });

  /* Tarjetas que pasan por debajo de la barra: se atenúan */
  function markUnder(tr) {
    const a = tr.getBoundingClientRect(); if (!a.width) return;
    const sx = a.left + (parseFloat(getComputedStyle(tr).paddingLeft) || 0);
    for (const c of tr.children) {
      const l = c.getBoundingClientRect();
      c.classList.toggle('gone', l.right <= sx + 2);
      c.classList.toggle('under', l.left < sx - 2 && l.right > sx + 2);
    }
  }
  const refreshUnder = () => $$('.track').forEach(markUnder);
  view.addEventListener('scroll', e => { const t = e.target; if (t && t.classList && t.classList.contains('track')) markUnder(t); }, true);
  new MutationObserver(() => { cancelAnimationFrame(S.uf); S.uf = requestAnimationFrame(refreshUnder); }).observe(view, { childList: true, subtree: true });
  addEventListener('resize', () => { refreshUnder(); fitRows(); fixClamp(); });

  /* Pantalla completa al primer clic / tecla (como una app). Solo se solicita si de verdad hace falta. */
  let fsOut = 0, fsTry = 0;
  function isFull() {
    if (document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement) return true;
    try { if (matchMedia('(display-mode: fullscreen)').matches) return true; } catch (e) {}
    if (navigator.standalone) return true;
    // navegador a pantalla completa (F11, TV, modo quiosco): la ventana ocupa toda la pantalla
    return Math.abs(innerWidth - screen.width) <= 2 && Math.abs(innerHeight - screen.height) <= 2;
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(t => document.addEventListener(t, () => { if (!isFull()) fsOut = Date.now(); }));
  function goFull() {
    const now = Date.now();
    if (isFull() || now - fsOut < 1500 || now - fsTry < 4000) return;
    const el = document.documentElement;
    const f = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
    if (!f) return;
    fsTry = now;
    try { const r = f.call(el, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  }
  document.addEventListener('click', goFull, true);
  document.addEventListener('touchend', goFull, { capture: true, passive: true });
  document.addEventListener('keydown', e => { if (e.key === 'Enter') goFull(); }, true);

  /* ---------- Avisos ---------- */
  let tt;
  function toast(msg, ms2 = 3200) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); if (ms2) tt = setTimeout(() => t.classList.remove('on'), ms2);
  }
  function errMsg(e) {
    const m = e && e.message;
    if (m === 'NO_KEY') return 'Falta tu API Key de TMDB. Agrégala en js/config.js.';
    if (m === 'BAD_KEY') return 'La API Key de TMDB no es válida. Revisa js/config.js.';
    if (m === 'EMPTY') return 'No se pudo descargar ningún título. Revisa data/catalog.json y tu conexión.';
    if (e instanceof TypeError || !navigator.onLine) return 'Sin conexión a internet.';
    return 'No se pudo actualizar: ' + (m || 'error desconocido');
  }

  /* ---------- Sincronización ---------- */
  function bootProgress(text, pct) { $('#bootText').textContent = text; $('#bootBar').style.width = pct + '%'; }
  async function firstSync() {
    const boot = $('#boot');
    boot.classList.remove('off'); $('#bootRetry').hidden = true; $('.bar').style.visibility = 'visible';
    bootProgress('Preparando tu catálogo…', 2);
    S.syncing = true; logoBtn.classList.add('spin');
    try {
      await Sync.run({ first: true, phase: 'main', onProgress: bootProgress });
      await loadLocal();
      boot.classList.add('off');
      return true;
    } catch (e) {
      bootProgress(errMsg(e), 0); $('.bar').style.visibility = 'hidden';
      const rb = $('#bootRetry'); rb.hidden = false; rb.focus();
      return false;
    } finally { S.syncing = false; logoBtn.classList.remove('spin'); }
  }
  $('#bootRetry').addEventListener('click', async () => { if (S.bootFail) { location.reload(); return; } if (await firstSync()) { render(); if (!S.phase2) startRest(); } });

  async function refresh() {
    if (S.syncing) return;
    if (S.bg) { toast('Aún se está descargando el contenido…'); return; }
    if (!navigator.onLine) { toast('Sin conexión. Se muestra el contenido guardado.'); return; }
    S.syncing = true; logoBtn.classList.add('spin'); toast('Buscando novedades…', 0);
    try {
      const r = await Sync.run({ first: false, onProgress: () => {} });
      await loadLocal();
      const parts = [];
      if (r.added) parts.push(`${r.added} ${r.added === 1 ? 'nuevo' : 'nuevos'}`);
      if (r.updated) parts.push(`${r.updated} ${r.updated === 1 ? 'actualizado' : 'actualizados'}`);
      if (r.removed) parts.push(`${r.removed} ${r.removed === 1 ? 'eliminado' : 'eliminados'}`);
      toast(parts.length ? parts.join(' · ') : 'Todo está al día');
      if (parts.length && parse().name !== 'play') render(true);
    } catch (e) { toast(errMsg(e), 5000); }
    finally { S.syncing = false; logoBtn.classList.remove('spin'); }
  }
  logoBtn.addEventListener('click', refresh);

  /* ---------- Segunda parte de la descarga (segundo plano) ---------- */
  function showBg(p) {
    const el = $('#bgdl'); if (!el) return;
    const v = Math.max(0, Math.min(100, Math.round(p)));
    el.hidden = false; el.classList.remove('off');
    el.style.setProperty('--p', v + '%');
    $('.pct', el).textContent = v + '%';
  }
  function hideBg() {
    const el = $('#bgdl'); if (!el) return;
    el.classList.add('off');
    setTimeout(() => { el.hidden = true; el.classList.remove('off'); }, 450);
  }
  async function startRest() {
    if (S.bg || S.syncing || !navigator.onLine) return;
    S.bg = true; showBg(0);
    try {
      const r = await Sync.runRest({ onProgress: (t, p) => showBg(p) });
      S.phase2 = !!r.ok;
      await loadLocal();
      const n = parse().name;
      if (n !== 'play') {
        const it = S.items.get(S.detailId);
        if (n !== 't') render(true);
        else if (it && it.type === 'tv' && TMDB.seasonsOf(it).length && $('.detail') && $('.detail').dataset.eps === '0') render(true);
      }
    } catch (e) { /* se reintenta al abrir de nuevo */ }
    finally { S.bg = false; hideBg(); }
  }

  /* ---------- Arranque ---------- */
  async function boot() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    history.scrollRestoration = 'manual';
    try { history.replaceState(null, '', location.pathname + location.search + '#/'); } catch (e) { location.hash = '#/'; }
    addEventListener('hashchange', () => render());
    addEventListener('online', () => { if (!S.phase2 && S.items.size) startRest(); });
    await loadLocal();
    if (!S.synced || !S.items.size) { if (!(await firstSync())) return; }
    else $('#boot').classList.add('off');
    render();
    if (!S.phase2) startRest();
  }
  boot().catch(err => {
    console.error(err); S.bootFail = true;
    $('#boot').classList.remove('off');
    bootProgress('No se pudo iniciar la app (almacenamiento local). Intenta recargar.', 0);
    $('.bar').style.visibility = 'hidden';
    $('#bootRetry').hidden = false;
  });
})();
