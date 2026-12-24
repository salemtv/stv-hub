/* Reproductor interno: <video> (mp4/webm/HLS) o iframe (YouTube/Vimeo/otros) */
(function () {
  'use strict';
  const C = window.APP_CONFIG;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ms = n => `<span class="ms" aria-hidden="true">${n}</span>`;
  let cur = null;

  function classify(src) {
    src = String(src || '').trim();
    let m = /^[\w-]{11}$/.exec(src);
    if (!m) m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(src);
    if (m) return { kind: 'iframe', yt: true, url: `https://www.youtube-nocookie.com/embed/${m[1]}?autoplay=1&rel=0&playsinline=1&enablejsapi=1`, raw: `https://www.youtube.com/watch?v=${m[1]}` };
    const v = /vimeo\.com\/(?:video\/)?(\d+)/.exec(src);
    if (v) return { kind: 'iframe', url: `https://player.vimeo.com/video/${v[1]}?autoplay=1`, raw: src };
    if (/\.m3u8(\?|#|$)/i.test(src)) return { kind: 'hls', url: src, raw: src };
    if (/\.(mp4|webm|ogv|ogg|mov|m4v|mkv)(\?|#|$)/i.test(src)) return { kind: 'video', url: src, raw: src };
    return { kind: 'iframe', url: src, raw: src };
  }
  function fmt(t) {
    if (!isFinite(t)) t = 0;
    t = Math.max(0, Math.floor(t));
    const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  const loadScript = u => new Promise((res, rej) => {
    if (window.Hls) return res();
    const s = document.createElement('script'); s.src = u; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });

  function open(root, { title, rating, src, onBack }) {
    close();
    const own = C.PLAYER_ENABLED !== false;   // false: solo el panel + el video externo incrustado
    let k = classify(src);
    if (!own && k.kind !== 'iframe') k = { kind: 'iframe', url: k.url, raw: k.raw };
    const video = k.kind !== 'iframe';
    root.innerHTML =
      `<section class="player${video ? '' : ' is-frame'}">` +
      `<div class="p-stage"></div>${own ? '<div class="p-spin"></div>' : ''}` +
      (video ? '' : '<div class="p-hot"></div>') +
      `<div class="p-top"><button class="pbtn focusable" data-p="back" aria-label="Atrás">${ms('arrow_back')}</button>` +
      (rating ? `<div class="p-age">${esc(rating)}</div>` : '') +
      `<h1 class="p-title">${esc(title)}</h1><span class="sp"></span>` +
      `<button class="pbtn focusable" data-p="reload" aria-label="Recargar video" title="Recargar video">${ms('refresh')}</button></div>` +
      `<div class="p-msg" hidden></div>` +
      (video ? `<div class="p-bottom"><div class="p-bar"><span id="pcur">0:00</span>` +
        `<input type="range" class="p-seek focusable" min="0" max="1000" value="0" step="1" aria-label="Progreso"><span id="prem">-0:00</span></div>` +
        `<div class="p-ctrls"><button class="pbtn focusable" data-p="toggle" aria-label="Reproducir o pausar">${ms('pause')}</button>` +
        `<button class="pbtn focusable" data-p="back10" aria-label="Retroceder 10 s">${ms('replay_10')}</button>` +
        `<button class="pbtn focusable" data-p="fwd10" aria-label="Adelantar 10 s">${ms('forward_10')}</button><span class="sp"></span>` +
        `<button class="pbtn focusable" data-p="mute" aria-label="Sonido">${ms('volume_up')}</button>` +
        `<button class="pbtn focusable" data-p="full" aria-label="Pantalla completa">${ms('fullscreen')}</button></div></div>` : '') +
      '</section>';
    const el = root.querySelector('.player');
    cur = { el, k, onBack, own, hls: null, idleT: 0, ytPlay: true, seeking: false, src };
    el.addEventListener('click', onClick);
    el.addEventListener('pointermove', showUi);
    el.addEventListener('pointerdown', showUi);
    const hot = el.querySelector('.p-hot'); if (hot) hot.addEventListener('pointerenter', showUi);
    const seek = el.querySelector('.p-seek');
    if (seek) {
      seek.addEventListener('input', () => {
        const v = vid(); cur.seeking = true;
        if (v && v.duration) v.currentTime = v.duration * seek.value / 1000;
      });
      seek.addEventListener('change', () => { cur.seeking = false; });
    }
    document.addEventListener('fullscreenchange', fsChange);
    mount(0);
    showUi();
  }

  const vid = () => cur && cur.el.querySelector('video');
  const $in = s => cur && cur.el.querySelector(s);
  const spin = on => { const s = $in('.p-spin'); if (s) s.style.display = on ? 'block' : 'none'; };
  const setIcon = (sel, name) => { const b = $in(sel + ' .ms'); if (b) b.textContent = name; };

  function showMsg() {
    if (!cur) return;
    spin(false);
    const m = $in('.p-msg');
    m.hidden = false;
    m.innerHTML = `${ms('error')}<p>No se pudo reproducir este video.</p><div class="p-msg-b">` +
      `<button class="btn primary focusable" data-p="reload">${ms('refresh')}<span>Reintentar</span></button>` +
      `<a class="btn focusable" href="${esc(cur.k.raw)}" target="_blank" rel="noopener">${ms('open_in_new')}<span>Abrir en pestaña nueva</span></a></div>`;
    if (document.body.classList.contains('kb')) { const b = m.querySelector('.btn'); b && b.focus(); }
  }

  function mount(at) {
    const st = $in('.p-stage'); const k = cur.k;
    const m = $in('.p-msg'); m.hidden = true; m.innerHTML = '';
    spin(true);
    if (k.kind === 'iframe') {
      st.innerHTML = `<iframe allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title=""></iframe>`;
      const f = st.querySelector('iframe');
      f.addEventListener('load', () => spin(false));
      f.src = k.url;
      cur.ytPlay = true;
      return;
    }
    st.innerHTML = '<video playsinline preload="auto"></video>';
    const v = st.querySelector('video');
    v.addEventListener('waiting', () => spin(true));
    v.addEventListener('playing', () => { spin(false); setIcon('[data-p="toggle"]', 'pause'); showUi(); });
    v.addEventListener('canplay', () => spin(false));
    v.addEventListener('pause', () => { setIcon('[data-p="toggle"]', 'play_arrow'); showUi(); });
    v.addEventListener('ended', () => { setIcon('[data-p="toggle"]', 'play_arrow'); showUi(); });
    v.addEventListener('loadedmetadata', () => { if (at) { try { v.currentTime = at; } catch (e) {} } });
    v.addEventListener('timeupdate', () => {
      const cu = $in('#pcur'), re = $in('#prem'), sk = $in('.p-seek');
      cur.el.classList.toggle('live', !isFinite(v.duration));
      if (cu) cu.textContent = fmt(v.currentTime);
      if (re) re.textContent = '-' + fmt((v.duration || 0) - v.currentTime);
      if (sk && !cur.seeking && v.duration) sk.value = Math.round(v.currentTime / v.duration * 1000);
    });
    v.addEventListener('error', showMsg);
    if (k.kind === 'hls') {
      if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = k.url;
      else loadScript(C.HLS_JS_URL).then(() => {
        if (!cur || !window.Hls || !Hls.isSupported()) return showMsg();
        const h = new Hls(); cur.hls = h;
        h.loadSource(k.url); h.attachMedia(v);
        h.on(Hls.Events.ERROR, (e, d) => { if (d && d.fatal) showMsg(); });
      }).catch(showMsg);
    } else v.src = k.url;
    const p = v.play(); if (p && p.catch) p.catch(() => { spin(false); setIcon('[data-p="toggle"]', 'play_arrow'); });
  }

  function reload() {
    if (!cur) return;
    const v = vid(); const at = v ? v.currentTime : 0;
    if (cur.hls) { try { cur.hls.destroy(); } catch (e) {} cur.hls = null; }
    mount(at);
  }
  function toggle() {
    if (cur && !cur.own) return;
    const v = vid();
    if (v) { if (v.paused) v.play().catch(() => {}); else v.pause(); }
    else if (cur && cur.k.yt) {
      const f = $in('iframe');
      if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: cur.ytPlay ? 'pauseVideo' : 'playVideo', args: [] }), '*');
      cur.ytPlay = !cur.ytPlay;
    }
  }
  function seekBy(d) { const v = vid(); if (v && v.duration) v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + d)); }
  function fsChange() { setIcon('[data-p="full"]', cur && document.fullscreenElement === cur.el ? 'fullscreen_exit' : 'fullscreen'); }
  function full() {
    const root = document.documentElement;
    if (document.fullscreenElement === cur.el) {
      if (root.requestFullscreen) root.requestFullscreen().catch(() => document.exitFullscreen && document.exitFullscreen());
      return;
    }
    if (cur.el.requestFullscreen) cur.el.requestFullscreen().catch(() => {});
    else { const v = vid(); if (v && v.webkitEnterFullscreen) v.webkitEnterFullscreen(); }
  }
  function onClick(e) {
    const b = e.target.closest('[data-p]');
    if (!b) { if (!e.target.closest('.p-top,.p-bottom,.p-msg') && vid()) toggle(); return; }
    const a = b.dataset.p;
    if (a === 'back') cur.onBack && cur.onBack();
    else if (a === 'reload') reload();
    else if (a === 'toggle') toggle();
    else if (a === 'back10') seekBy(-10);
    else if (a === 'fwd10') seekBy(10);
    else if (a === 'mute') { const v = vid(); if (v) { v.muted = !v.muted; setIcon('[data-p="mute"]', v.muted ? 'volume_off' : 'volume_up'); } }
    else if (a === 'full') full();
  }

  function showUi() {
    if (!cur) return;
    cur.el.classList.remove('idle');
    clearTimeout(cur.idleT);
    cur.idleT = setTimeout(() => {
      if (!cur) return;
      const v = vid();
      if (v && v.paused) return;
      if (cur.el.querySelector('.p-msg:not([hidden])')) return;
      cur.el.classList.add('idle');
      const a = document.activeElement; if (a && cur.el.contains(a)) a.blur();
    }, 3800);
  }

  /* Teclado / control remoto. Devuelve true si la tecla fue atendida aquí. */
  function key(e) {
    if (!cur) return false;
    const k = e.key, a = document.activeElement;
    const wasIdle = cur.el.classList.contains('idle');
    showUi();
    const arrow = k.startsWith('Arrow');
    if (arrow) document.body.classList.add('kb');
    if (k === 'MediaPlayPause' || k === 'MediaPlay' || k === 'MediaPause') { toggle(); return true; }
    if (k === 'MediaRewind') { seekBy(-10); return true; }
    if (k === 'MediaFastForward') { seekBy(10); return true; }
    const onBtn = a && (a.tagName === 'BUTTON' || a.tagName === 'A');
    if (k === ' ') { if (onBtn) return false; toggle(); return true; }
    if (k === 'Enter') { if (onBtn || (a && a.tagName === 'INPUT')) return false; toggle(); return true; }
    if (!arrow) return false;
    if (wasIdle) return true;
    const inCtl = a && a !== document.body && cur.el.contains(a);
    const isRange = a && a.classList && a.classList.contains('p-seek');
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      if (cur.k.kind === 'iframe') return false;
      if (isRange || !inCtl) { seekBy(k === 'ArrowLeft' ? -10 : 10); return true; }
      return false;
    }
    if (!inCtl) {
      const t = k === 'ArrowDown' && vid() ? $in('[data-p="toggle"]') : $in('[data-p="back"]');
      if (t) t.focus();
      return true;
    }
    return false;
  }

  function close() {
    if (!cur) return;
    clearTimeout(cur.idleT);
    document.removeEventListener('fullscreenchange', fsChange);
    try { cur.hls && cur.hls.destroy(); } catch (e) {}
    const v = vid();
    if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
    if (document.fullscreenElement === cur.el && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    cur = null;
  }

  window.Player = { open, close, key, active: () => !!cur };
})();
