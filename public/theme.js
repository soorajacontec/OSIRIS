/* theme.js — dark/light switch + Documentation button in the top bar (and on the login screen). */
(function () {
  'use strict';
  const KEY = 'osiris_theme', root = document.documentElement;
  const SUN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const BOOK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M8 7h7M8 11h5"/></svg>';
  const isLight = () => root.getAttribute('data-theme') === 'light';
  function paint() {
    document.querySelectorAll('.tb-theme').forEach(b => {
      b.innerHTML = isLight() ? MOON : SUN;
      b.title = isLight() ? 'Switch to dark mode' : 'Switch to light mode';
      b.setAttribute('aria-label', b.title);
    });
  }
  function toggle() {
    if (isLight()) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', 'light');
    try { localStorage.setItem(KEY, isLight() ? 'light' : 'dark'); } catch (e) { /* ignore */ }
    paint();
  }
  function build() {
    const wrap = document.createElement('div'); wrap.className = 'tb-actions';
    const t = document.createElement('button'); t.type = 'button'; t.className = 'tb-btn tb-theme'; t.onclick = toggle;
    const d = document.createElement('a'); d.className = 'tb-btn'; d.href = 'docs.html'; d.target = '_blank'; d.rel = 'noopener'; d.title = 'Documentation'; d.setAttribute('aria-label', 'Documentation'); d.innerHTML = BOOK;
    wrap.append(t, d); return wrap;
  }
  function init() {
    const bar = document.querySelector('.topbar');
    if (bar && !bar.querySelector('.tb-actions')) bar.appendChild(build());
    else if (!bar && document.getElementById('ls') && !document.querySelector('.tb-actions')) { const w = build(); w.classList.add('tb-floating'); document.body.appendChild(w); }
    paint();
  }
  window.OsirisTheme = { toggle };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
