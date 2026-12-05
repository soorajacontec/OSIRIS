/* admin-extras.js — Periodic Backup, Backup Verification and Banner controls (admin.html → Backup & Restore). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const E = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB';
  const fmtDt = d => d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

  // ── Periodic backup ──
  async function pbLoad() {
    try {
      const d = await api('GET', '/api/backup/config');
      $('pb-enabled').checked = !!d.config.enabled;
      $('pb-interval').value = String(d.config.interval_hours);
      if (![...$('pb-interval').options].some(o => o.value === String(d.config.interval_hours))) {
        const o = document.createElement('option'); o.value = o.textContent = d.config.interval_hours; $('pb-interval').appendChild(o); $('pb-interval').value = d.config.interval_hours;
      }
      $('pb-retention').value = d.config.retention;
      const last = d.log.find(l => l.file);
      $('pb-next').innerHTML = (d.config.enabled ? `⏭️ Next automatic backup: <b>${fmtDt(d.next_run)}</b>` : '⏸️ Periodic backup is <b>off</b>')
        + (last ? `<br>Last backup: ${fmtDt(last.ts)} — ${last.ok ? '✅ verified' : '❌ verification failed'}` : '<br>No backups made yet.');
      $('pb-files').innerHTML = d.files.length ? d.files.map(f => `<tr>
        <td style="font-family:var(--mono);font-size:.72rem">${E(f.file)}</td><td style="font-size:.74rem">${fmtDt(f.mtime)}</td><td style="font-size:.74rem">${fmtSize(f.size)}</td>
        <td>${f.ok === true ? '<span class="badge bok">✅ Verified</span>' : f.ok === false ? '<span class="badge bout">❌ Failed</span>' : '<span class="badge binfo">Not verified</span>'}</td>
        <td><div style="display:flex;gap:4px"><button class="btn bg bs" onclick="pbVerify('${E(f.file)}')">🔍 Verify</button><button class="btn bg bs" onclick="pbDownload('${E(f.file)}')">⬇️</button><button class="btn bd bs" onclick="pbDelete('${E(f.file)}')">🗑️</button></div></td></tr>`).join('')
        : '<tr><td colspan="5" style="color:var(--muted);text-align:center;padding:16px">No server-side backups yet — click “Run Backup Now” or enable the schedule.</td></tr>';
      $('pb-log').innerHTML = d.log.length ? d.log.map(l => `<tr><td style="font-size:.72rem">${fmtDt(l.ts)}</td><td style="font-size:.72rem">${E(l.trigger)}</td><td style="font-size:.72rem">${E(l.by || '')}</td><td style="font-family:var(--mono);font-size:.68rem">${E(l.file || '—')}</td><td style="font-size:.74rem">${l.ok ? '✅ OK' : '❌ ' + E((l.checks || []).filter(c => !c.ok).map(c => c.name + ': ' + c.detail).join('; ') || 'failed')}</td></tr>`).join('')
        : '<tr><td colspan="5" style="color:var(--muted)">Nothing logged yet.</td></tr>';
    } catch (e) { toast(e.message, 'error'); }
  }
  window.pbSave = async function () {
    try {
      await api('PUT', '/api/backup/config', { enabled: $('pb-enabled').checked, interval_hours: +$('pb-interval').value, retention: +$('pb-retention').value });
      toast('Schedule saved', 'success'); pbLoad();
    } catch (e) { toast(e.message, 'error'); }
  };
  window.pbRunNow = async function () {
    const b = $('pb-run'); b.disabled = true; b.textContent = '⏳ Backing up…';
    try { const r = await api('POST', '/api/backup/run'); toast(r.ok ? '✅ Backup created and verified' : '⚠️ Backup created but verification FAILED', r.ok ? 'success' : 'error'); showResult(r.file, { ok: r.ok, checks: r.checks }); }
    catch (e) { toast(e.message, 'error'); }
    b.disabled = false; b.textContent = '▶ Run Backup Now'; pbLoad();
  };
  function showResult(title, r) {
    $('pb-result').innerHTML = `<div style="border:1px solid ${r.ok ? 'var(--green)' : 'var(--red)'};border-radius:8px;padding:12px 14px;background:var(--surface)">
      <div style="font-weight:700;font-size:.85rem;margin-bottom:8px">${r.ok ? '✅ Backup is valid' : '❌ Verification FAILED'} <span style="font-weight:400;color:var(--muted);font-family:var(--mono);font-size:.72rem">${E(title || '')}</span></div>
      ${(r.checks || []).map(c => `<div style="font-size:.76rem;padding:2px 0">${c.info ? 'ℹ️' : c.ok ? '✔️' : '❌'} <b>${E(c.name)}</b> — <span style="color:var(--muted)">${E(c.detail)}</span></div>`).join('')}</div>`;
    $('pb-result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  window.pbVerify = async function (f) {
    $('pb-result').innerHTML = '<div style="color:var(--muted);font-size:.8rem">⏳ Verifying — reading the whole backup…</div>';
    try { const r = await api('POST', '/api/backup/verify', { file: f }); showResult(f, r); pbLoad(); } catch (e) { toast(e.message, 'error'); $('pb-result').innerHTML = ''; }
  };
  window.pbVerifyUpload = () => $('pb-verify-file').click();
  window.pbVerifyChosen = async function (inp) {
    const f = inp.files[0]; inp.value = ''; if (!f) return;
    $('pb-result').innerHTML = '<div style="color:var(--muted);font-size:.8rem">⏳ Uploading and verifying…</div>';
    try {
      const fd = new FormData(); fd.append('backup', f);
      const r = await fetch(API + '/api/backup/verify-upload', { method: 'POST', body: fd }); const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Verification failed'); showResult(f.name, d);
    } catch (e) { toast(e.message, 'error'); $('pb-result').innerHTML = ''; }
  };
  window.pbDownload = f => { window.location.href = withToken(API + '/api/backup/files/' + encodeURIComponent(f)); };
  window.pbDelete = async function (f) {
    if (!confirm('Delete ' + f + '?')) return;
    try { await api('DELETE', '/api/backup/files/' + encodeURIComponent(f)); pbLoad(); } catch (e) { toast(e.message, 'error'); }
  };

  // ── Banner ──
  function bnPreview() {
    const c = $('bn-color').value, p = $('bn-preview');
    const lum = (parseInt(c.slice(1, 3), 16) * 299 + parseInt(c.slice(3, 5), 16) * 587 + parseInt(c.slice(5, 7), 16) * 114) / 1000;
    p.style.background = c; p.style.color = lum > 150 ? '#111' : '#fff'; p.textContent = '📢  ' + ($('bn-text').value || 'Your message appears here');
  }
  async function bnLoad() {
    try { const b = await api('GET', '/api/banner'); $('bn-enabled').checked = !!b.enabled; $('bn-text').value = b.text || ''; $('bn-color').value = b.color; $('bn-speed').value = b.speed; bnPreview(); } catch (e) { /* ignore */ }
  }
  window.bnSave = async function () {
    if ($('bn-enabled').checked && !$('bn-text').value.trim()) return toast('Enter the banner text first', 'error');
    try {
      await api('PUT', '/api/banner', { enabled: $('bn-enabled').checked, text: $('bn-text').value.trim(), color: $('bn-color').value, speed: $('bn-speed').value });
      toast('Banner saved', 'success'); if (window.OsirisBanner) OsirisBanner.load();
    } catch (e) { toast(e.message, 'error'); }
  };
  ['bn-text', 'bn-color'].forEach(id => $(id) && $(id).addEventListener('input', bnPreview));

  function loadAllAdmin() { pbLoad(); bnLoad(); }
  if (typeof window.navTo === 'function') { const o = window.navTo; window.navTo = function (p) { const r = o.apply(this, arguments); if (p === 'adminbackup') loadAllAdmin(); return r; }; }
})();
