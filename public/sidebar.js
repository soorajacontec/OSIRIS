/* sidebar.js — animated O.S.I.R.I.S mark (eye in a triangle) + collapse-to-icons toggle for the side panel. */
(function () {
  'use strict';
  const KEY = 'osiris_sb_collapsed';
  const MARK = `<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true" focusable="false">
    <g class="os-rays" stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round"><path d="M32 2.5v4M21.5 5.5l2 3.4M42.5 5.5l-2 3.4"/></g>
    <path class="os-tri" d="M32 12 58 56H6Z" fill="rgba(59,130,246,.13)" stroke="#60a5fa" stroke-width="3" stroke-linejoin="round" pathLength="100"/>
    <g class="os-eye"><path d="M19 43Q32 31 45 43Q32 55 19 43Z" fill="#0b0e14" stroke="#5eead4" stroke-width="2" stroke-linejoin="round"/>
      <g class="os-look"><circle cx="32" cy="43" r="5.6" fill="#38bdf8"/><circle cx="32" cy="43" r="2.7" fill="#0b0e14"/><circle cx="33.6" cy="41.2" r="1.2" fill="#fff"/></g></g>
  </svg>`;
  const css = document.createElement('style');
  css.textContent = `
  .os-mark{width:44px;height:44px;flex:none;cursor:pointer;filter:drop-shadow(0 0 6px rgba(96,165,250,.6));animation:osGlow 3.2s ease-in-out infinite}
  .os-tri{stroke-dasharray:100;animation:osDraw 1.6s ease-out both}
  .os-eye{transform-box:fill-box;transform-origin:center;animation:osBlink 5.5s infinite}
  .os-look{animation:osLook 7s ease-in-out infinite}
  .os-rays{animation:osRays 2.4s ease-in-out infinite}
  @keyframes osDraw{from{stroke-dashoffset:100;fill-opacity:0}to{stroke-dashoffset:0}}
  @keyframes osGlow{0%,100%{filter:drop-shadow(0 0 4px rgba(96,165,250,.45))}50%{filter:drop-shadow(0 0 11px rgba(94,234,212,.85))}}
  @keyframes osBlink{0%,91%,100%{transform:scaleY(1)}94%{transform:scaleY(.07)}}
  @keyframes osLook{0%,100%{transform:translate(0,0)}15%{transform:translate(-4px,0)}35%{transform:translate(4px,-1px)}55%{transform:translate(0,1px)}75%{transform:translate(-2px,0)}}
  @keyframes osRays{0%,100%{opacity:.25}50%{opacity:1}}
  @media (prefers-reduced-motion:reduce){.os-mark,.os-tri,.os-eye,.os-look,.os-rays{animation:none}}
  .sidebar-logo.os-row{display:flex;align-items:center;gap:11px}
  .sidebar-logo .os-txt{min-width:0}
  .lg-logo .os-mark{width:64px;height:64px;margin:0 auto 8px;display:block}
  .sb-toggle{width:34px;height:34px;flex:none;display:inline-flex;align-items:center;justify-content:center;background:var(--card);border:1px solid var(--border);border-radius:9px;color:#94a3b8;cursor:pointer;padding:0;transition:all .15s}
  .sb-toggle:hover{color:#e2e8f0;border-color:var(--accent);box-shadow:0 0 10px rgba(59,130,246,.35)}
  .sb-toggle svg{transition:transform .2s}
  html.sb-collapsed .sb-toggle svg{transform:scaleX(-1)}
  .sidebar{transition:width .2s ease,min-width .2s ease}
  /* ── collapsed: icons only ── */
  html.sb-collapsed .sidebar{width:68px;min-width:68px}
  html.sb-collapsed .sidebar-logo{padding:14px 0 10px;justify-content:center}
  html.sb-collapsed .sidebar-logo .os-txt{display:none}
  html.sb-collapsed #nav-master-top{padding:8px 10px 0!important}
  html.sb-collapsed #nav-master-btn{padding:6px 0!important;margin:0!important}
  html.sb-collapsed #nav-master-btn span+span{display:none}
  html.sb-collapsed .nav-section{font-size:0;padding:0;margin:8px 14px 4px;border-top:1px solid var(--border);height:0}
  html.sb-collapsed .nav-item{position:relative;justify-content:center;padding:4px 0;margin:2px 10px;gap:0}
  html.sb-collapsed .nav-item:not(#nav-master-btn)>span:not(.ico):not(.nbadge){display:none}
  html.sb-collapsed #nav-master-btn span:first-child{font-size:1.15rem}
  html.sb-collapsed .nav-item .ico{width:36px;height:36px;font-size:1.1rem;border-radius:10px}
  html.sb-collapsed .nav-item .nbadge{position:absolute;top:0;right:2px;margin:0;transform:scale(.8)}
  html.sb-collapsed .sidebar-footer{padding:10px 0}
  html.sb-collapsed .user-pill{justify-content:center;padding:6px 0;background:transparent}
  html.sb-collapsed .user-pill>div:not(.uavatar){display:none}
  html.sb-collapsed .user-pill .online-dot{display:none}`;
  document.head.appendChild(css);

  const root = document.documentElement;
  const setCollapsed = c => {
    root.classList.toggle('sb-collapsed', c);
    try { localStorage.setItem(KEY, c ? '1' : '0'); } catch (e) { /* ignore */ }
    const b = document.querySelector('.sb-toggle'); if (b) { b.setAttribute('aria-expanded', String(!c)); b.title = c ? 'Show full menu' : 'Hide menu text (icons only)'; }
  };
  try { if (localStorage.getItem(KEY) === '1') root.classList.add('sb-collapsed'); } catch (e) { /* ignore */ }

  function init() {
    // animated mark in the sidebar
    const logo = document.querySelector('.sidebar-logo');
    if (logo && !logo.querySelector('.os-mark')) {
      const txt = document.createElement('div'); txt.className = 'os-txt';
      while (logo.firstChild) txt.appendChild(logo.firstChild);
      const mark = document.createElement('div'); mark.className = 'os-mark'; mark.innerHTML = MARK; mark.setAttribute('role', 'button'); mark.title = 'About O.S.I.R.I.S';
      mark.onclick = () => window.OsirisAbout && OsirisAbout.open();
      logo.classList.add('os-row'); logo.append(mark, txt);
    }
    // same mark on the login screen
    const lg = document.querySelector('.lg-logo .big');
    if (lg && !document.querySelector('.lg-logo .os-mark')) {
      const m = document.createElement('div'); m.className = 'os-mark'; m.innerHTML = MARK; m.onclick = () => window.OsirisAbout && OsirisAbout.open(); lg.before(m);
    }
    // tooltips so icons stay identifiable when collapsed
    document.querySelectorAll('.sidebar .nav-item').forEach(n => { if (!n.title) { const t = [...n.querySelectorAll('span')].filter(s => !s.classList.contains('ico') && !s.classList.contains('nbadge')).map(s => s.textContent.trim()).join(' ').trim(); if (t) n.title = t; } });
    // toggle button at the start of the top bar
    const bar = document.querySelector('.topbar');
    if (bar && !bar.querySelector('.sb-toggle') && document.querySelector('.sidebar')) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sb-toggle'; b.setAttribute('aria-label', 'Toggle menu width');
      b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M16 10l-2.5 2 2.5 2"/></svg>';
      b.onclick = () => setCollapsed(!root.classList.contains('sb-collapsed'));
      bar.insertBefore(b, bar.firstChild);
    }
    setCollapsed(root.classList.contains('sb-collapsed'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
