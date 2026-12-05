/* about.js — click the O.S.I.R.I.S title (login page or any sidebar) to see who built it and what it contains. */
(function () {
  'use strict';
  const CREATOR = 'SSK BLUM', EMAIL = 'soorajsknairqa@gmail.com';
  const MODULES = [
    ['📦', 'Osiris', 'IT consumables: suppliers, items, stock movements, requests and approvals'],
    ['🖥️', 'AssetCare', 'Asset register, service records with SLA tracking, handover and return'],
    ['🔑', 'KeyVault', 'Software applications and licence-key management'],
    ['🧾', 'Quotes', 'Quotation workflow with multi-level approvals'],
    ['🛒', 'Purchase', 'Purchase requests and follow-up'],
    ['📡', 'Telecom', 'SIM cards, broadband connections and plan upgrades'],
    ['🛠️', 'Work Management', 'Work orders, permits and follow-ups'],
    ['💻', 'Devices', 'Device inventory and assignments'],
    ['🗓️', 'Renewals', 'Software and special renewals with expiry tracking'],
    ['📚', 'Info Library', 'Reference information and completed-works records'],
    ['🎧', 'Technical Support', 'Support tickets and requests'],
    ['✅', 'Task Management', 'Tasks and assignments'],
    ['🗄️', 'Archive', 'Dismantled items, hard disks and archived records'],
    ['🚀', 'Projects', 'Projects and their follow-ups'],
    ['🛡️', 'Administration', 'Users and permissions, activity log, templates, logo, banner, backup and restore'],
  ];
  const FEATURES = ['Live updates across all users', 'Photos & scanned files on records', 'QR labels for assets and items', 'Activity log of every change', 'Scheduled, verified backups', 'Per-user module access'];
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const css = document.createElement('style');
  css.textContent = `
  .sidebar-logo .brand,.lg-logo .big{cursor:pointer}
  .sidebar-logo .brand:hover,.lg-logo .big:hover{opacity:.85}
  #osiris-about{position:fixed;inset:0;z-index:100000;background:rgba(5,8,14,.72);display:flex;align-items:center;justify-content:center;padding:16px;animation:abIn .18s ease-out}
  @keyframes abIn{from{opacity:0}to{opacity:1}}
  #osiris-about .ab{width:min(680px,100%);max-height:min(90vh,820px);overflow:auto;background:var(--card,#161c2a);border:1px solid var(--border,#1f2940);border-radius:14px;color:var(--text,#e2e8f0);font-family:var(--sans,'Outfit',sans-serif);box-shadow:0 24px 70px rgba(0,0,0,.55)}
  #osiris-about .abh{display:flex;align-items:flex-start;gap:12px;padding:22px 24px 16px;border-bottom:1px solid var(--border,#1f2940)}
  #osiris-about .abt{font-size:1.7rem;font-weight:700;letter-spacing:-1px;line-height:1.1}
  #osiris-about .abs{font-family:var(--mono,monospace);font-size:.62rem;color:var(--muted,#64748b);margin-top:5px;line-height:1.5}
  #osiris-about .abx{margin-left:auto;background:none;border:0;color:var(--muted,#64748b);font-size:1.1rem;cursor:pointer;padding:4px 8px;border-radius:6px}
  #osiris-about .abx:hover{background:rgba(255,255,255,.07);color:var(--text,#e2e8f0)}
  #osiris-about .abb{padding:18px 24px 24px}
  #osiris-about .abc{display:flex;gap:14px;align-items:center;background:var(--surface,#111520);border:1px solid var(--border,#1f2940);border-radius:10px;padding:14px 16px}
  #osiris-about .abav{width:44px;height:44px;border-radius:50%;background:var(--accent,#3b82f6);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:1rem;flex:none;color:#fff}
  #osiris-about .abl{font-size:.66rem;color:var(--muted,#64748b);letter-spacing:1px;text-transform:uppercase}
  #osiris-about .abn{font-size:1.05rem;font-weight:700}
  #osiris-about a{color:var(--accent,#3b82f6);text-decoration:none;font-size:.85rem;word-break:break-all}
  #osiris-about a:hover{text-decoration:underline}
  #osiris-about h4{margin:20px 0 8px;font-size:.72rem;letter-spacing:1.2px;text-transform:uppercase;color:var(--muted,#64748b);font-weight:600}
  #osiris-about p{font-size:.84rem;line-height:1.6;color:#cbd5e1;margin:0}
  #osiris-about .abg{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
  #osiris-about .abm{display:flex;gap:10px;align-items:flex-start;background:var(--surface,#111520);border:1px solid var(--border,#1f2940);border-radius:8px;padding:9px 11px}
  #osiris-about .abm i{font-style:normal;font-size:1.15rem;line-height:1.2}
  #osiris-about .abm b{font-size:.8rem;display:block}
  #osiris-about .abm span{font-size:.7rem;color:var(--muted,#94a3b8);line-height:1.4;display:block;margin-top:1px}
  #osiris-about .abf{display:flex;flex-wrap:wrap;gap:6px}
  #osiris-about .abf span{font-size:.72rem;background:rgba(59,130,246,.12);color:#93c5fd;border-radius:20px;padding:4px 10px}`;
  document.head.appendChild(css);

  let prevFocus = null;
  function close() {
    const el = document.getElementById('osiris-about'); if (!el) return;
    el.remove(); document.removeEventListener('keydown', onKey, true);
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  }
  function onKey(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
  function open() {
    if (document.getElementById('osiris-about')) return;
    prevFocus = document.activeElement;
    const w = document.createElement('div'); w.id = 'osiris-about';
    w.innerHTML = `<div class="ab" role="dialog" aria-modal="true" aria-labelledby="ab-t">
      <div class="abh"><div><div class="abt" id="ab-t">O.S.I.R.I.S</div><div class="abs">OPERATIONS SUPPORT INCIDENT RESOLUTION INFORMATION SYSTEM</div></div><button class="abx" type="button" aria-label="Close">✕</button></div>
      <div class="abb">
        <div class="abc"><div class="abav" aria-hidden="true">${e(CREATOR[0])}</div><div><div class="abl">Created by</div><div class="abn">${e(CREATOR)}</div><a href="mailto:${e(EMAIL)}">${e(EMAIL)}</a></div></div>
        <h4>About the application</h4>
        <p>O.S.I.R.I.S is a single, web-based IT management platform. It brings consumables, assets, licences, quotations, telecom, renewals, support and projects into one place, so every team works from the same live data.</p>
        <h4>Highlights</h4>
        <div class="abf">${FEATURES.map(f => `<span>${e(f)}</span>`).join('')}</div>
        <h4>Modules</h4>
        <div class="abg">${MODULES.map(m => `<div class="abm"><i aria-hidden="true">${m[0]}</i><div><b>${e(m[1])}</b><span>${e(m[2])}</span></div></div>`).join('')}</div>
      </div></div>`;
    w.addEventListener('click', ev => { if (ev.target === w || ev.target.closest('.abx')) close(); });
    document.body.appendChild(w);
    document.addEventListener('keydown', onKey, true);
    w.querySelector('.abx').focus();
  }
  document.addEventListener('click', ev => {
    const t = ev.target.closest && ev.target.closest('.sidebar-logo .brand, .lg-logo .big');
    if (t) { ev.preventDefault(); open(); }
  });
  window.OsirisAbout = { open, close };
})();
