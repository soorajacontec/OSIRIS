/* ═══════════════════════════════════════════════════════════════
   attachments.js — photos / scans on records + QR labels
   Loaded AFTER shared.js. Wraps a few shared.js globals (oM, cM, api,
   loadAll, rAssets, rInv, view*) instead of editing their bodies.
   Files are resized in the browser (max 1600px JPEG) before upload.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // ── Config ───────────────────────────────────────────────────
  const KINDS = {
    asset:   ['photo', 'warranty card', 'invoice', 'other'],
    service: ['before', 'after', 'invoice', 'report', 'other'],
    item:    ['photo', 'delivery note', 'other'],
    quote:   ['quote', 'invoice', 'PO', 'other'],
    request: ['receipt', 'delivery note', 'other'],
  };
  // modal id → entity type + getter of the record id being edited (null = new record)
  const MODALS = {
    'm-asset':   { type: 'asset',   id: () => eaId },
    'm-svc':     { type: 'service', id: () => evId },
    'm-additem': { type: 'item',    id: () => eiId },
    'm-quote':   { type: 'quote',   id: () => eqId },
    'm-req':     { type: 'request', id: () => null },
  };
  // POST endpoints whose new record should receive the queued files
  const POST_PATHS = { '/api/assets': 'asset', '/api/service-records': 'service', '/api/items': 'item', '/api/quotations': 'quote', '/api/requests': 'request' };
  const VIEWS = { viewAsset: 'asset', viewItem: 'item', viewSvc: 'service', viewQuote: 'quote' };
  const PAGE_FOR = { asset: 'assets.html', item: 'inventory.html' };
  const MAX_PX = 1600, MAX_BYTES = 6 * 1024 * 1024;

  const state = { pending: [], pendingType: null, summary: {} };
  const q = (s, r) => (r || document).querySelector(s);
  const E = s => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const fileUrl = id => withToken(API + '/api/attachments/' + id + '/file');
  const note = (m, t) => (typeof toast === 'function' ? toast(m, t || 'info') : alert(m));

  // ── Deep link from a scanned QR code:  page.html#qr=asset:<id> ──
  // If the user isn't logged in yet, remember the link and resume after login.
  (function early() {
    if (/^#qr=/.test(location.hash) && !sessionStorage.getItem('ffc_cu')) sessionStorage.setItem('osiris_qr_next', location.href);
    const next = sessionStorage.getItem('osiris_qr_next');
    if (next && sessionStorage.getItem('ffc_cu') && sessionStorage.getItem('osiris_token')) {
      sessionStorage.removeItem('osiris_qr_next');
      try { const u = new URL(next); if (u.origin === location.origin && u.pathname !== location.pathname) location.replace(next); } catch (e) { /* ignore */ }
    }
  })();
  function resolveDeepLink() {
    const m = /^#qr=(asset|item):(.+)$/.exec(location.hash); if (!m) return;
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      const list = m[1] === 'asset' ? (db.assets || []) : (db.items || []);
      if (list.some(x => x.id === m[2])) {
        clearInterval(t);
        history.replaceState(null, '', location.pathname + location.search);
        (m[1] === 'asset' ? viewAsset : viewItem)(m[2]);
      } else if (tries > 40) { clearInterval(t); if (list.length) note('Scanned record not found (deleted?)', 'error'); }
    }, 250);
  }

  // ── Styles ───────────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = `
  .att-box{margin-top:14px;border:1px dashed var(--dim);border-radius:10px;padding:10px;background:var(--surface)}
  .att-box.drag{border-color:var(--accent);background:rgba(59,130,246,.08)}
  .att-h{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;font-size:.78rem;font-weight:600}
  .att-h select{background:var(--card);border:1px solid var(--border);color:var(--text);border-radius:6px;padding:4px 6px;font-size:.72rem}
  .att-grid{display:flex;flex-wrap:wrap;gap:8px}
  .att-t{position:relative;width:84px;height:84px;border-radius:8px;overflow:hidden;border:1px solid var(--border);background:var(--card);cursor:pointer;display:flex;align-items:center;justify-content:center}
  .att-t img{width:100%;height:100%;object-fit:cover}
  .att-t .k{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.65);color:#fff;font-size:.56rem;text-align:center;padding:1px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .att-t .x{position:absolute;top:2px;right:2px;width:18px;height:18px;border-radius:50%;border:none;background:rgba(239,68,68,.9);color:#fff;font-size:.65rem;cursor:pointer;line-height:18px;padding:0}
  .att-empty{font-size:.72rem;color:var(--muted)}
  .att-thumb{width:34px;height:34px;border-radius:6px;object-fit:cover;vertical-align:middle;margin-right:8px;border:1px solid var(--border);cursor:zoom-in}
  .att-badge{font-size:.62rem;color:var(--muted);margin-left:4px}
  #att-lb{position:fixed;inset:0;background:rgba(0,0,0,.88);z-index:99999;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;cursor:zoom-out}
  #att-lb img{max-width:94vw;max-height:84vh;border-radius:8px}
  #att-lb .c{color:#cbd5e1;font-size:.8rem}`;
  document.head.appendChild(css);

  // ── Image prep (resize/compress in the browser) ──────────────
  async function prepFile(f) {
    if (f.type === 'application/pdf') {
      if (f.size > MAX_BYTES) throw new Error(f.name + ': PDF larger than 6 MB');
      return f;
    }
    if (!/^image\//.test(f.type)) throw new Error(f.name + ': only images or PDF allowed');
    let bmp;
    try { bmp = await createImageBitmap(f); }
    catch (e) { throw new Error(f.name + ': cannot read this image format (use JPEG/PNG/WebP)'); }
    const sc = Math.min(1, MAX_PX / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) throw new Error(f.name + ': image conversion failed');
    const name = (f.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg' });
  }

  async function upload(type, id, kind, files) {
    const fd = new FormData();
    fd.append('entity_type', type); fd.append('entity_id', id); fd.append('kind', kind);
    files.forEach(f => fd.append('files', f, f.name));
    const r = await fetch(API + '/api/attachments', { method: 'POST', body: fd });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Upload failed');
    return d;
  }

  // ── Lightbox ─────────────────────────────────────────────────
  function lightbox(a) {
    if (a.mime === 'application/pdf') { window.open(fileUrl(a.id), '_blank'); return; }
    const d = document.createElement('div'); d.id = 'att-lb';
    d.innerHTML = `<img src="${fileUrl(a.id)}" alt=""><div class="c">${E(a.kind)} · ${E(a.filename || '')} · click anywhere to close</div>`;
    d.onclick = () => d.remove(); document.body.appendChild(d);
  }

  // ── Edit-modal widget ────────────────────────────────────────
  async function renderBox(box, type, id) {
    const grid = q('.att-grid', box); grid.innerHTML = '';
    if (!id) {
      if (!state.pending.length) grid.innerHTML = '<span class="att-empty">No files yet. They will be uploaded when you save.</span>';
      state.pending.forEach((p, i) => {
        const t = document.createElement('div'); t.className = 'att-t';
        t.innerHTML = (p.file.type === 'application/pdf' ? '<span style="font-size:1.6rem">📄</span>' : `<img src="${p.url}" alt="">`) + `<span class="k">${E(p.kind)}</span><button type="button" class="x" title="Remove">✕</button>`;
        q('.x', t).onclick = e => { e.stopPropagation(); URL.revokeObjectURL(p.url); state.pending.splice(i, 1); renderBox(box, type, id); };
        grid.appendChild(t);
      });
      return;
    }
    grid.innerHTML = '<span class="att-empty">Loading…</span>';
    try {
      const list = await api('GET', `/api/attachments?entity_type=${type}&entity_id=${encodeURIComponent(id)}`);
      grid.innerHTML = list.length ? '' : '<span class="att-empty">No files attached yet.</span>';
      list.forEach(a => {
        const t = document.createElement('div'); t.className = 'att-t'; t.title = `${a.filename || ''} — ${a.created_by || ''}`;
        t.innerHTML = (a.mime === 'application/pdf' ? '<span style="font-size:1.6rem">📄</span>' : `<img src="${fileUrl(a.id)}" alt="" loading="lazy">`) + `<span class="k">${E(a.kind)}</span><button type="button" class="x" title="Delete">✕</button>`;
        t.onclick = () => lightbox(a);
        q('.x', t).onclick = async e => {
          e.stopPropagation(); if (!confirm('Delete this attachment?')) return;
          try { await api('DELETE', '/api/attachments/' + a.id); await refreshSummaries(); renderBox(box, type, id); } catch (er) { note(er.message, 'error'); }
        };
        grid.appendChild(t);
      });
    } catch (e) { grid.innerHTML = `<span class="att-empty">${E(e.message)}</span>`; }
  }

  function mountBox(modalId) {
    const cfg = MODALS[modalId], modal = document.getElementById(modalId); if (!cfg || !modal) return;
    const body = q('.mb', modal); if (!body) return;
    let box = q('.att-box', modal);
    if (!box) {
      box = document.createElement('div'); box.className = 'att-box';
      box.innerHTML = `<div class="att-h"><span>📎 Photos &amp; Files</span>
        <select class="att-kind">${KINDS[cfg.type].map(k => `<option>${E(k)}</option>`).join('')}</select>
        <button type="button" class="btn bg bs att-cam">📷 Take photo</button>
        <button type="button" class="btn bg bs att-pick">🖼️ Add files</button>
        ${cfg.type === 'asset' || cfg.type === 'item' ? '<button type="button" class="btn bg bs att-lbl">🏷️ QR label</button>' : ''}
        <input type="file" class="att-in-cam" accept="image/*" capture="environment" hidden>
        <input type="file" class="att-in-pick" accept="image/*,application/pdf" multiple hidden></div>
        <div class="att-grid"></div>`;
      body.appendChild(box);
      const handle = async files => {
        files = [...files]; if (!files.length) return;
        const kind = q('.att-kind', box).value, id = cfg.id();
        try {
          const prepped = []; for (const f of files) prepped.push(await prepFile(f));
          if (id) { await upload(cfg.type, id, kind, prepped); await refreshSummaries(); note(prepped.length + ' file(s) attached', 'success'); }
          else { prepped.forEach(f => state.pending.push({ file: f, kind, url: URL.createObjectURL(f) })); state.pendingType = cfg.type; }
        } catch (e) { note(e.message, 'error'); }
        renderBox(box, cfg.type, cfg.id());
      };
      q('.att-cam', box).onclick = () => q('.att-in-cam', box).click();
      q('.att-pick', box).onclick = () => q('.att-in-pick', box).click();
      ['.att-in-cam', '.att-in-pick'].forEach(s => q(s, box).onchange = e => { handle(e.target.files); e.target.value = ''; });
      const lbl = q('.att-lbl', box);
      if (lbl) lbl.onclick = () => { const id = cfg.id(); if (!id) return note('Save the record first, then print its label', 'info'); printLabels(cfg.type, [id]); };
      box.addEventListener('dragover', e => { e.preventDefault(); box.classList.add('drag'); });
      box.addEventListener('dragleave', () => box.classList.remove('drag'));
      box.addEventListener('drop', e => { e.preventDefault(); box.classList.remove('drag'); handle(e.dataTransfer.files); });
    }
    renderBox(box, cfg.type, cfg.id());
  }
  function clearPending() { state.pending.forEach(p => URL.revokeObjectURL(p.url)); state.pending = []; state.pendingType = null; }

  // ── Read-only gallery inside the view modal ──────────────────
  async function appendGallery(type, id) {
    const body = document.getElementById('view-modal-body'); if (!body) return;
    const old = q('#att-view', body); if (old) old.remove();
    try {
      const list = await api('GET', `/api/attachments?entity_type=${type}&entity_id=${encodeURIComponent(id)}`);
      if (!list.length || !body.isConnected) return;
      const w = document.createElement('div'); w.id = 'att-view'; w.style.cssText = 'grid-column:1/-1;margin-top:6px';
      w.innerHTML = '<label style="font-size:.7rem;color:var(--muted)">📎 Attachments</label><div class="att-grid" style="margin-top:6px"></div>';
      list.forEach(a => {
        const t = document.createElement('div'); t.className = 'att-t';
        t.innerHTML = (a.mime === 'application/pdf' ? '<span style="font-size:1.6rem">📄</span>' : `<img src="${fileUrl(a.id)}" alt="" loading="lazy">`) + `<span class="k">${E(a.kind)}</span>`;
        t.onclick = () => lightbox(a); q('.att-grid', w).appendChild(t);
      });
      body.appendChild(w);
    } catch (e) { /* gallery is optional */ }
  }

  // ── Thumbnails / counts in the list tables ───────────────────
  async function refreshSummaries() {
    const types = []; if (document.getElementById('astb')) types.push('asset'); if (document.getElementById('itb')) types.push('item');
    for (const t of types) { try { state.summary[t] = await api('GET', '/api/attachments/summary?entity_type=' + t); } catch (e) { /* ignore */ } }
    decorate();
  }
  function decorateBody(tbodyId, type, fnName) {
    const tb = document.getElementById(tbodyId); if (!tb) return;
    const sum = state.summary[type] || {};
    tb.querySelectorAll('tr[onclick]').forEach(tr => {
      const m = new RegExp(fnName + "\\('([^']+)'\\)").exec(tr.getAttribute('onclick') || ''); if (!m) return;
      const td = tr.firstElementChild; if (!td) return;
      while (td.querySelector('.att-thumb,.att-badge')) td.querySelector('.att-thumb,.att-badge').remove();
      const s = sum[m[1]]; if (!s) return;
      if (s.cover) {
        const im = document.createElement('img'); im.className = 'att-thumb'; im.loading = 'lazy'; im.src = fileUrl(s.cover);
        im.onclick = e => { e.stopPropagation(); lightbox({ id: s.cover, mime: 'image/jpeg', kind: 'photo' }); };
        td.insertBefore(im, td.firstChild);
      }
      const st = td.querySelector('strong'); if (st && s.count) { const b = document.createElement('span'); b.className = 'att-badge'; b.textContent = '📎' + s.count; st.after(b); }
    });
  }
  function decorate() { decorateBody('astb', 'asset', 'viewAsset'); decorateBody('itb', 'item', 'viewItem'); }

  // ── QR labels ────────────────────────────────────────────────
  function printLabels(type, ids) {
    const list = type === 'asset' ? (db.assets || []) : (db.items || []);
    const rows = ids.map(id => list.find(x => x.id === id)).filter(Boolean);
    if (!rows.length) return note('Nothing to print', 'error');
    if (rows.length > 200) return note('Max 200 labels at a time — filter the list first', 'error');
    const w = window.open('', '_blank'); if (!w) return note('Allow pop-ups to print labels', 'error');
    const page = PAGE_FOR[type];
    const cells = rows.map(r => {
      const url = location.origin + '/' + page + '#qr=' + type + ':' + r.id;
      const code = type === 'asset' ? (r.tag || '') : (r.sku || '');
      return `<div class="l"><img src="${withToken(API + '/api/qr?text=' + encodeURIComponent(url))}" alt=""><div class="t"><b>${E(r.name)}</b><span>${E(code)}</span><small>${type === 'asset' ? E(r.loc || '') : E(r.category || '')}</small></div></div>`;
    }).join('');
    w.document.write(`<!doctype html><title>QR Labels</title><style>
      @page{margin:8mm}body{margin:0;font-family:Arial,sans-serif}
      .g{display:grid;grid-template-columns:repeat(3,62mm);gap:3mm}
      .l{width:62mm;height:30mm;border:1px dashed #999;border-radius:2mm;display:flex;align-items:center;gap:2mm;padding:2mm;box-sizing:border-box;break-inside:avoid;overflow:hidden}
      .l img{width:24mm;height:24mm;flex:none}.t{display:flex;flex-direction:column;min-width:0;font-size:8pt;line-height:1.25}
      .t b{font-size:9pt;word-break:break-word;max-height:14mm;overflow:hidden}.t span{font-family:monospace}.t small{color:#555}
      @media screen{body{padding:10px}.bar{margin-bottom:10px}}@media print{.bar{display:none}}</style>
      <div class="bar"><button onclick="print()">🖨️ Print</button> ${rows.length} label(s) · 62×30 mm · scan opens the record in OSIRIS</div><div class="g">${cells}</div>`);
    w.document.close();
    const imgs = [...w.document.images]; let n = 0;
    const done = () => { if (++n >= imgs.length) setTimeout(() => w.print(), 200); };
    imgs.forEach(i => i.complete ? done() : (i.onload = i.onerror = done));
  }
  function idsFromBody(tbodyId, fnName) {
    const tb = document.getElementById(tbodyId); if (!tb) return [];
    return [...tb.querySelectorAll('tr[onclick]')].map(tr => (new RegExp(fnName + "\\('([^']+)'\\)").exec(tr.getAttribute('onclick') || '') || [])[1]).filter(Boolean);
  }
  function addToolbarButtons() {
    [['rAssets(', 'asset', 'astb', 'viewAsset'], ['rInv(', 'item', 'itb', 'viewItem']].forEach(([sig, type, tb, fn]) => {
      const inp = [...document.querySelectorAll('input.local-search')].find(i => (i.getAttribute('oninput') || '').startsWith(sig));
      if (!inp || inp.parentElement.querySelector('.att-lbl-all')) return;
      const b = document.createElement('button'); b.className = 'btn bg bs att-lbl-all'; b.textContent = '🏷️ QR Labels'; b.title = 'Print QR labels for the rows currently listed';
      b.onclick = () => printLabels(type, idsFromBody(tb, fn));
      inp.parentElement.insertBefore(b, inp);
    });
  }

  // ── Hook shared.js globals ───────────────────────────────────
  function wrap(name, fn) { if (typeof window[name] === 'function') { const o = window[name]; window[name] = function () { return fn(o, arguments, this); }; } }

  wrap('oM', (o, a) => { const r = o.apply(null, a); if (MODALS[a[0]]) mountBox(a[0]); return r; });
  wrap('cM', (o, a) => { const r = o.apply(null, a); if (MODALS[a[0]]) clearPending(); return r; });
  wrap('api', async (o, a) => {
    const [method, path] = a;
    const type = method === 'POST' ? POST_PATHS[path] : null;
    const queued = type && state.pendingType === type && state.pending.length ? state.pending.slice() : null;
    const res = await o.apply(null, a);
    if (queued && res && res.id) {
      state.pending = []; state.pendingType = null;
      try {
        const byKind = {}; queued.forEach(p => (byKind[p.kind] = byKind[p.kind] || []).push(p.file));
        for (const k of Object.keys(byKind)) await upload(type, res.id, k, byKind[k]);
        queued.forEach(p => URL.revokeObjectURL(p.url));
        refreshSummaries();
      } catch (e) { note('Record saved, but attachments failed: ' + e.message, 'error'); }
    }
    return res;
  });
  wrap('loadAll', async (o, a) => { const r = await o.apply(null, a); refreshSummaries(); return r; });
  wrap('rAssets', (o, a) => { const r = o.apply(null, a); decorateBody('astb', 'asset', 'viewAsset'); return r; });
  wrap('rInv', (o, a) => { const r = o.apply(null, a); decorateBody('itb', 'item', 'viewItem'); return r; });
  Object.keys(VIEWS).forEach(n => wrap(n, (o, a) => { const r = o.apply(null, a); appendGallery(VIEWS[n], a[0]); return r; }));

  window.Attach = { printLabels, refreshSummaries };
  document.addEventListener('DOMContentLoaded', () => { addToolbarButtons(); resolveDeepLink(); });
  if (document.readyState !== 'loading') { addToolbarButtons(); resolveDeepLink(); }
})();
