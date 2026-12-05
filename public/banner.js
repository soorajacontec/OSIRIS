/* banner.js — scrolling announcement strip at the very top of every page (set in Administration → Backup & Restore). */
(function () {
  'use strict';
  const SPEED = { slow: 45, normal: 80, fast: 140 }; // px per second
  let last = '';
  const css = document.createElement('style');
  css.textContent = `#osiris-banner{flex-shrink:0;overflow:hidden;white-space:nowrap;height:30px;line-height:30px;font-size:.8rem;font-weight:600;letter-spacing:.2px;position:relative;z-index:5}
  #osiris-banner span{display:inline-block;padding-left:100%;animation:osBn linear infinite;will-change:transform}
  #osiris-banner:hover span{animation-play-state:paused}
  @keyframes osBn{to{transform:translateX(-100%)}}
  @media (prefers-reduced-motion:reduce){#osiris-banner span{animation:none;padding-left:12px}}`;
  document.head.appendChild(css);

  function apply(b) {
    const host = document.querySelector('.main') || document.body;
    let el = document.getElementById('osiris-banner');
    if (!b || !b.enabled || !String(b.text || '').trim()) { if (el) el.remove(); last = ''; return; }
    const key = JSON.stringify([b.text, b.color, b.speed]);
    if (el && key === last) return;
    last = key;
    if (!el) { el = document.createElement('div'); el.id = 'osiris-banner'; el.setAttribute('role', 'status'); host.insertBefore(el, host.firstChild); el.appendChild(document.createElement('span')); }
    const c = /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#f59e0b';
    const lum = (parseInt(c.slice(1, 3), 16) * 299 + parseInt(c.slice(3, 5), 16) * 587 + parseInt(c.slice(5, 7), 16) * 114) / 1000;
    el.style.background = c; el.style.color = lum > 150 ? '#111' : '#fff';
    const sp = el.firstChild; sp.textContent = '📢  ' + b.text;
    requestAnimationFrame(() => { sp.style.animationDuration = Math.max(8, sp.scrollWidth / (SPEED[b.speed] || SPEED.normal)).toFixed(1) + 's'; });
  }
  async function load() {
    if (!sessionStorage.getItem('osiris_token')) return;
    try { const r = await fetch('/api/banner'); if (r.ok) apply(await r.json()); } catch (e) { /* ignore */ }
  }
  window.OsirisBanner = { apply, load };
  // Re-check whenever shared.js reloads data (it does so on every DB broadcast) and every 5 min.
  if (typeof window.loadAll === 'function') { const o = window.loadAll; window.loadAll = async function () { const r = await o.apply(this, arguments); load(); return r; }; }
  setInterval(load, 300000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
})();
