// ── Auth: attach bearer token to same-origin /api calls; bounce to login on 401 ──
(function () {
  const _f = window.fetch.bind(window);
  const clear = () => { ['osiris_token', 'ffc_cu', 'ffc_users'].forEach(k => sessionStorage.removeItem(k)); };
  window.fetch = function (input, opts) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isApi = (url.startsWith('/') || url.startsWith(location.origin)) && url.indexOf('/api/') > -1;
    const tok = sessionStorage.getItem('osiris_token');
    if (isApi && tok) {
      const h = new Headers((opts && opts.headers) || (input && input.headers) || {});
      h.set('Authorization', 'Bearer ' + tok);
      opts = Object.assign({}, opts, { headers: h });
    }
    return _f(input, opts).then(r => {
      if (r.status === 401 && isApi && url.indexOf('/api/login') < 0) {
        clear();
        if (!/(^|\/)(index\.html)?$/.test(location.pathname)) location.href = 'index.html';
      }
      return r;
    });
  };
})();
// Appends the session token to a URL (for downloads / new tabs that can't send headers).
function withToken(u) { const t = sessionStorage.getItem('osiris_token') || ''; return u + (u.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(t); }
const API = window.location.origin;
function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// Converts a stored UTC timestamp into the local wall-clock string a <input type="datetime-local"> expects.
function dtLocalInput(iso) { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }
let db = { items: [], movements: [], requests: [], suppliers: [], assets: [], svcRecs: [], activity: [], softwareKeys: [], quotations: [], purchaseReqs: [], quoteApprovers: [], simCards: [], workOrders: [], devices: [], bbConns: [], renewals: [], supportTickets: [], softwareApps: [], tasks: [], workPermits: [], assetHandovers: [], assetReturns: [], urlCreds: [], miscItems: [], cards: [], cardPurchases: [], cardBalanceConfig: { opening_balance: 0 }, workFollowUps: [], miscFollowCheck: [], remoteAccess: [], roamingActivations: [], appLicenses: [], bbUpgrades: [], specialRenewals: [], libraryItems: [], simLibrary: [], completedWorksExp: [], simPlanUpgrades: [], projects: [], projectFollowups: [] };
let cu = null, cp = 'dashboard', cm = 'stock';
let eiId = null, esId = null, eaId = null, evId = null, ekId = null, eqId = null, eAppId = null, ePrId = null, eqaId = null, eSimId = null, eWkId = null, eBBId = null;
let af = 'all', mf = 'all', rf = 'all', sf = 'all', acf = 'all', kcf = 'all', qcf = 'all';
let USERS = [];
let editingUserId = null;
let ws, pid = null;
const SID = Math.random().toString(36).slice(2);
const online = new Map();

const MODULE_PAGES = {
  master: 'dashboard.html', stock: 'inventory.html', asset: 'assets.html',
  key: 'keyvault.html', quote: 'quotes.html', purchase: 'quotes.html',
  telecom: 'telecom.html', sim: 'telecom.html', bb: 'telecom.html',
  work: 'workorders.html', device: 'devices.html', renewals: 'renewals.html', library: 'library.html',
  support: 'support.html', task: 'tasks.html', misc: 'archive.html', archive: 'archive.html', admin: 'admin.html',
  project: 'projects.html'
};
let _PAGE_MODULE = '';
let _PAGE_TAB_ID = '';
let _PAGE_DEFAULT = '';

function checkAuth() {
  const stored = sessionStorage.getItem('ffc_cu');
  if (!stored) { window.location.href = 'index.html'; return false; }
  cu = JSON.parse(stored);
  USERS = JSON.parse(sessionStorage.getItem('ffc_users') || '[]');
  return true;
}

function initPage(pageModule, tabId, defaultPage) {
  if (!checkAuth()) return;
  const pending = sessionStorage.getItem('ffc_pending_module');
  if (pending) {
    sessionStorage.removeItem('ffc_pending_module');
    if (MODULE_PAGES[pending] === MODULE_PAGES[pageModule]) {
      pageModule = pending;
      tabId = _MODULE_TAB_IDS[pending] || tabId;
      defaultPage = _MODULE_DEFAULTS[pending] || defaultPage;
    }
  }
  const pendingPage = sessionStorage.getItem('ffc_pending_page');
  if (pendingPage) { sessionStorage.removeItem('ffc_pending_page'); defaultPage = pendingPage; }
  _PAGE_MODULE = pageModule;
  _PAGE_TAB_ID = tabId;
  _PAGE_DEFAULT = defaultPage;
  document.getElementById('sba').textContent = cu.name[0];
  document.getElementById('sba').style.background = cu.color;
  document.getElementById('sbn').textContent = cu.name;
  document.getElementById('sbr').textContent = cu.role;
  applyModuleAccess();
  applyAppLogo();
  // Wire nav items with cross-page awareness (replaces per-page inline wiring)
  document.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', () => {
      if (!el.dataset.p) return;
      const tM = el.dataset.m || cm;
      const tP = el.dataset.p;
      const cur = window.location.pathname.split('/').pop() || 'index.html';
      const target = MODULE_PAGES[tM] || 'inventory.html';
      if (cur !== target) {
        sessionStorage.setItem('ffc_cu', JSON.stringify(cu));
        sessionStorage.setItem('ffc_users', JSON.stringify(USERS));
        sessionStorage.setItem('ffc_pending_module', tM);
        sessionStorage.setItem('ffc_pending_page', tP);
        window.location.href = target;
      } else {
        navTo(tP, tM);
      }
    });
  });
  connectWS();
  loadAll().then(() => {
    loadUiSettings(cu.id);
    applyModuleAccess();
    applyAppLogo();
    navTo(defaultPage, pageModule);
    render();
    popSupDD();
    popAppDD();
    renderCatF();
    updBadges();
    toast(`👋 Welcome, ${cu.name}!`, 'success');
    startReminderPoller();
  });
}

function connectWS() {
  const pr = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${pr}://${location.host}`);
  ws.onopen = () => { hb(); setInterval(hb, 5000); };
  ws.onmessage = e => {
    try {
      const d = JSON.parse(e.data);
      if (d.type === 'db_update') { loadAll().then(() => { render(); toast('📡 Data updated', 'info'); }); }
      if (d.type === 'force_reload') { toast('♻️ Database restored — reloading…', 'info'); setTimeout(() => location.reload(), 1500); }
      if (d.type === 'heartbeat' && d.s !== SID) {
        online.set(d.s, { ts: d.ts, u: d.u });
        for (const [k, v] of online) if (Date.now() - v.ts > 15000) online.delete(k);
        const _lc = document.getElementById('lc'); if (_lc) _lc.textContent = online.size + ' online';
      }
    } catch { }
  };
  ws.onclose = () => setTimeout(connectWS, 3000);
}
function hb() { if (ws && ws.readyState === 1) { ws.send(JSON.stringify({ type: 'heartbeat', s: SID, u: cu?.name, ts: Date.now() })); online.set(SID, { ts: Date.now() }); } }

async function api(method, path, body) {
  const o = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) o.body = JSON.stringify(body);
  const r = await fetch(API + path, o); const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'API error'); return d;
}
async function refreshCurrentUser() {
  if (!cu) return;
  try {
    const rows = await api('GET', '/api/users');
    USERS = rows.map(r => ({
      id: r.user_id, name: r.name, role: r.role, email: r.email || '', phone: r.phone || '', branch: r.branch || '', dept: r.department || '',
      color: r.color, pw: r.password, modules: r.modules || [], admin: r.is_admin, active: r.is_active !== false,
      mustChangePw: r.must_change_password === true || r.must_change_password === 'true',
      pwChangedAt: r.password_changed_at || null, lastLogin: r.last_login_at || null, loginCount: r.login_count || 0,
      failedAttempts: r.failed_attempts || 0, lockedUntil: r.locked_until || null, permissions: r.permissions || []
    }));
    const fresh = USERS.find(u => u.id === cu.id);
    if (fresh) { cu = fresh; sessionStorage.setItem('ffc_cu', JSON.stringify(cu)); sessionStorage.setItem('ffc_users', JSON.stringify(USERS)); }
  } catch (e) {/* keep stale cu on error */ }
}
async function loadAll() {
  try {
    const results = await Promise.allSettled([
      refreshCurrentUser(),
      api('GET', '/api/items'), api('GET', '/api/movements'), api('GET', '/api/requests'),
      api('GET', '/api/suppliers'), api('GET', '/api/assets'),
      api('GET', '/api/service-records'), api('GET', '/api/software-keys'), api('GET', '/api/quotations'), api('GET', '/api/activity'),
      api('GET', '/api/software-apps'), api('GET', '/api/purchase-requests'), api('GET', '/api/quote-approvers'),
      api('GET', '/api/sim-cards'),
      api('GET', '/api/work-orders'),
      api('GET', '/api/devices'),
      api('GET', '/api/broadband'),
      api('GET', '/api/renewals'),
      api('GET', '/api/support-tickets'),
      api('GET', '/api/tasks'),
      api('GET', '/api/work-permits'),
      api('GET', '/api/asset-handovers'),
      api('GET', '/api/url-creds'),
      api('GET', '/api/app-settings'),
      api('GET', '/api/support-reminders'),
      api('GET', '/api/misc-items'),
      api('GET', '/api/cards'),
      api('GET', '/api/card-purchases'),
      api('GET', '/api/card-balance-config'),
      api('GET', '/api/work-followups'),
      api('GET', '/api/misc-followcheck'),
      api('GET', '/api/remote-access'),
      api('GET', '/api/dismantling-items'),
      api('GET', '/api/tape-drives'),
      api('GET', '/api/hard-disks'),
      api('GET', '/api/roaming-activations'),
      api('GET', '/api/app-licenses'),
      api('GET', '/api/broadband-upgrades'),
      api('GET', '/api/sim-library'),
      api('GET', '/api/completed-works'),
      api('GET', '/api/sim-plan-upgrades'),
      api('GET', '/api/projects'),
      api('GET', '/api/project-followups'),
      api('GET', '/api/asset-returns')
    ]);
    const data = results.map(r => r.status === 'fulfilled' ? r.value : []);
    // data[0] = refreshCurrentUser (no db mapping needed)
    db.items = data[1].map(ni);
    db.movements = data[2].map(nm);
    db.requests = data[3].map(nr);
    db.suppliers = data[4].map(ns);
    db.assets = data[5].map(na);
    db.svcRecs = data[6].map(nsv);
    db.softwareKeys = data[7].map(nk);
    db.quotations = data[8].map(nq);
    db.activity = data[9];
    db.softwareApps = data[10].map(napp);
    db.purchaseReqs = data[11].map(npr);
    db.quoteApprovers = data[12] || [];
    db.simCards = (data[13] || []).map(nsim);
    db.workOrders = (data[14] || []).map(nwk);
    db.devices = (data[15] || []).map(ndev);
    db.bbConns = (data[16] || []).map(nbb);
    db.renewals = (data[17] || []).map(nren);
    db.supportTickets = (data[18] || []).map(nsup);
    db.tasks = (data[19] || []).map(ntask);
    db.workPermits = (data[20] || []).map(nwp);
    db.assetHandovers = (data[21] || []).map(naho);
    db.urlCreds = (data[22] || []).map(nurlc);
    db.settings = (data[23] && typeof data[23] === 'object' && !Array.isArray(data[23])) ? data[23] : {};
    db.supReminders = (data[24] || []).map(nsrem);
    db.miscItems = (data[25] || []).map(nmsc);
    db.cards = (data[26] || []).map(nmcard);
    db.cardPurchases = (data[27] || []).map(ncpur);
    db.cardBalanceConfig = (data[28] && typeof data[28] === 'object' && !Array.isArray(data[28])) ? data[28] : { opening_balance: 0 };
    db.workFollowUps = (data[29] || []).map(nwfu);
    db.miscFollowCheck = (data[30] || []).map(nmfc);
    db.remoteAccess = (data[31] || []).map(nra);
    db.dismantlingItems = (data[32] || []).map(ndis);
    db.tapeDrives = (data[33] || []).map(ntd);
    db.hardDisks = (data[34] || []).map(nhd);
    db.roamingActivations = (data[35] || []).map(nroam);
    db.appLicenses = (data[36] || []).map(napl);
    db.bbUpgrades = (data[37] || []).map(nbbupg);
    db.simLibrary = data[38] || [];
    db.completedWorksExp = (data[39] || []).map(r => ({ ...r, file_count: (r.files || []).length }));
    db.simPlanUpgrades = (data[40] || []).map(nsimupg);
    db.projects = (data[41] || []).map(nproj);
    db.projectFollowups = (data[42] || []).map(npfu);
    db.assetReturns = (data[43] || []).map(naret);
    loadCrystalCfg();
    loadWpCfg();
    loadWccCfg();
    loadAhoCfg();
    loadSimaCfg();
    loadMdCfg();
    loadCpTplCfg();
    loadSvcCfg();
  } catch (e) {
    console.error('loadAll critical failure:', e);
  }
}
function ni(r) { return { id: r.id, name: r.name, sku: r.sku || '', category: r.category, qty: +r.qty, min: +r.min_qty, unit: r.unit, cost: +r.cost, supplier: r.supplier_id || '', supName: r.supplier_name || '', notes: r.notes || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nm(r) { return { id: r.id, iid: r.item_id, iname: r.item_name, type: r.type, qty: +r.qty, ref: r.ref || '', user: r.user_name, role: r.user_role || '', notes: r.notes || '', ts: new Date(r.created_at).getTime() }; }
function nr(r) { return { id: r.id, iid: r.item_id, iname: r.item_name, qty: +r.qty, pri: r.priority, due: r.due_date || '', notes: r.notes || '', req: r.requester, status: r.status, rby: r.resolved_by || '', ts: new Date(r.created_at).getTime() }; }
function ns(r) { return { id: r.id, name: r.name, con: r.contact || '', email: r.email || '', phone: r.phone || '', cat: r.category || '', lead: +r.lead_days }; }
function na(r) { return { id: r.id, name: r.name, tag: r.asset_tag || '', cat: r.category, atype: r.asset_type || '', brand: r.brand || '', model: r.model || '', serial: r.serial_no || '', loc: r.location || '', dept: r.department || '', asgn: r.assigned_to || '', status: r.status, pdate: r.purchase_date || '', pcost: +r.purchase_cost, warr: r.warranty_expiry || '', nsvc: r.next_service_date || '', notes: r.notes || '', ca: new Date(r.created_at).getTime() }; }
function nsv(r) { return { id: r.id, aid: r.asset_id, aname: r.asset_name, atag: r.asset_tag || '', stype: r.service_type, pri: r.priority, status: r.status, sched: r.scheduled_date || '', start: r.started_at || '', end: r.completed_at || '', nsvc: r.next_service_date || '', tech: r.technician || '', rep: r.reported_by || '', appr: r.approved_by || '', prob: r.problem_desc || '', work: r.work_done || '', parts: r.parts_used || '', lab: +r.labour_cost, pco: +r.parts_cost, tot: +r.total_cost, dwn: +r.downtime_hours, sla: +r.sla_hours, slabr: r.sla_breached, ref: r.ref_no || '', notes: r.notes || '', by: r.created_by || '', acat: r.asset_category || '', ts: new Date(r.created_at).getTime() }; }
function nk(r) { return { id: r.id, name: r.software_name, ver: r.version || '', key: r.license_key, cat: r.category, mach: r.assigned_machine || '', user: r.assigned_user || '', pdate: r.purchase_date ? r.purchase_date.split('T')[0] : '', edate: r.expiry_date ? r.expiry_date.split('T')[0] : '', ploc: r.purchase_loc || '', sup: r.supplier || '', status: r.status, notes: r.notes || '', ca: new Date(r.created_at).getTime() }; }
function nq(r) { return { id: r.id, qnum: r.quote_number, sup: r.supplier, qdate: r.quote_date ? r.quote_date.split('T')[0] : '', subj: r.quote_subject || '', loc: r.location || '', ponum: r.po_number || '', podate: r.po_created_date ? r.po_created_date.split('T')[0] : '', postat: r.po_status, appr: r.approval_pending_from || '', apos: r.approval_position || '', abr: r.approval_branch || '', adept: r.approval_dept || '', fdoc: r.finance_doc_status, sup_stat: r.supplier_status || 'Waiting', notes: r.notes || '', ca: new Date(r.created_at).getTime() }; }
function napp(r) { return { id: r.id, name: r.name, pub: r.publisher || '', cat: r.category || '', web: r.website || '', notes: r.notes || '', ca: new Date(r.created_at).getTime() }; }
function npr(r) { return { id: r.id, prn: r.pr_number, rdate: r.request_date || '', rby: r.requested_by || '', dept: r.department || '', desc: r.item_description, cat: r.category || '', qty: +r.quantity, cost: +r.estimated_cost, sup: r.supplier || '', pri: r.priority || 'Medium', status: r.status || 'Draft', apby: r.approved_by || '', apdate: r.approval_date || '', po: r.po_number || '', edel: r.expected_delivery || '', rdel: r.received_date || '', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }
function nsim(r) { return { id: r.id, custid: r.customer_id || '', custname: r.customer_name || '', svcnum: r.service_number || '', simnum: r.sim_number || '', plan: r.plan || '', addon: r.addon_plans || '', empname: r.employee_name || '', empid: r.employee_id || '', branch: r.branch || '', dept: r.department || '', issuedate: r.issue_date ? r.issue_date.split('T')[0] : '', srnum: r.sr_number || '', qid: r.qid || '', account: r.account || '', remarks: r.remarks || '', status: r.status || 'Active', ca: new Date(r.created_at).getTime() }; }
function nsimupg(r) { return { id: r.id, ref: r.upgrade_ref || '', svcnum: r.service_number || '', custname: r.customer_name || '', empname: r.employee_name || '', empid: r.employee_id || '', branch: r.branch || '', dept: r.department || '', curPlan: r.current_plan || '', curAddon: r.current_addon_plans || '', newPlan: r.new_plan || '', newAddon: r.new_addon_plans || '', upgDate: r.upgrade_date ? r.upgrade_date.split('T')[0] : '', status: r.status || 'Pending', remarks: r.remarks || '', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }
function nroam(r) { return { id: r.id, reqdate: r.req_date ? r.req_date.split('T')[0] : '', custnum: r.customer_number || '', svcnum: r.service_number || '', plan: r.plan || '', emp: r.employee_name || '', empcode: r.employee_code || '', tstart: r.travel_date_start ? r.travel_date_start.split('T')[0] : '', tend: r.travel_date_end ? r.travel_date_end.split('T')[0] : '', loc: r.travel_location || '', nat: r.nationality || '', pack: r.roaming_pack || '', branch: r.branch || '', div: r.division || '', srnum: r.sr_number || '', remarks: r.remarks || '', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }
function napl(r) { return { id: r.id, name: r.app_name || '', loc: r.location || '', branch: r.branch || '', dept: r.department || '', baseUrl: r.base_url || '', bundleId: r.bundle_id || '', key: r.license_key || '', upDate: r.up_date ? r.up_date.split('T')[0] : '', expDate: r.exp_date ? r.exp_date.split('T')[0] : '', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }
function nbbupg(r) { return { id: r.id, ref: r.upgrade_ref || '', provider: r.provider || '', account: r.account_number || '', svcnum: r.service_number || '', ctype: r.connection_type || 'Fiber', curPlan: r.current_plan || '', upgPlan: r.upgrade_plan || '', bdown: +r.bandwidth_down || 0, location: r.location || '', branch: r.branch || '', dept: r.department || '', asgn: r.assigned_to || '', ispname: r.isp_contact_name || '', ispphone: r.isp_contact_phone || '', cost: +r.monthly_cost || 0, cstart: r.contract_start ? r.contract_start.split('T')[0] : '', actDate: r.activation_date ? r.activation_date.split('T')[0] : '', rmake: r.router_make || '', rmodel: r.router_model || '', rserial: r.router_serial || '', status: r.status || 'Pending', notes: r.notes || '', ca: new Date(r.created_at).getTime() }; }
function nwk(r) { return { id: r.id, ref: r.ref_no || '', work: r.work_description || '', asgn: r.assigned_to || '', appr: r.approvals || '', permits: r.permits || '', quote: r.quote_ref || '', cname: r.contact_name || '', cnum: r.contact_number || '', cmail: r.contact_email || '', status: r.status || 'Running', adate: r.assigned_date ? r.assigned_date.split('T')[0] : '', ddue: r.due_date ? r.due_date.split('T')[0] : '', sched: r.schedule_time || '', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function ndev(r) { return { id: r.id, name: r.name, type: r.type, serial: r.serial_no || '', ip: r.ip_address || '', mac: r.mac_address || '', asset: r.asset_code || '', date: r.assigned_date || '', os: r.os || '', status: r.status, asgn: r.assigned_to || '', dept: r.department || '', loc: r.location || '', notes: r.notes || '', remarks: r.remarks || '', comments: r.comments || '', marked: r.marked || false, ca: new Date(r.created_at).getTime() }; }
function nren(r) { return { id: r.id, name: r.license_name || '', ltype: r.license_type || 'Software', vendor: r.vendor || '', asgn: r.assigned_to || '', dept: r.department || '', branch: r.branch || '', cost: +r.cost || 0, currency: r.currency || 'QAR', sdate: r.start_date ? r.start_date.split('T')[0] : '', ddate: r.due_date ? r.due_date.split('T')[0] : '', reminder: +r.reminder_days || 45, status: r.status || 'Pending', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nsup(r) { return { id: r.id, tno: r.ticket_no, sub: r.subject, desc: r.description, cat: r.category, pri: r.priority, status: r.status, req: r.requested_by, asgn: r.assigned_to || '', loc: r.location || '', dept: r.department || '', contact: r.contact_number || '', res_notes: r.resolution_notes || '', res_at: r.resolved_at || '', reqThrough: r.requested_through || 'Verbal', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nsrem(r) { return { id: r.id, title: r.title, notes: r.notes || '', remindAt: r.remind_at ? String(r.remind_at).split('T')[0] : '', remindTime: r.remind_time || '', priority: r.priority || 'medium', ticketRef: r.ticket_ref || '', asgn: r.assigned_to || '', done: r.is_done === true || r.is_done === 'true', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }

function naho(r) { return { id: r.id, hno: r.handover_no || '', empname: r.employee_name || '', empcode: r.employee_code || '', division: r.division || '', branch: r.branch || '', transfer: r.asset_transfer_no || '', reqref: r.request_ref || '', hdate: r.handover_date ? r.handover_date.slice(0, 10) : '', by: r.handover_by || '', items: Array.isArray(r.items) ? r.items : (typeof r.items === 'string' ? JSON.parse(r.items || '[]') : []), sigCharge: r.sig_asset_charge || '', sigReceived: r.sig_received_by || '', sigVerify: r.sig_verify_manager || '', sigItm: r.sig_it_manager || '', remarks: r.remarks || '', ca: new Date(r.created_at).getTime() }; }
function naret(r) { return { id: r.id, rno: r.return_no || '', empname: r.employee_name || '', empcode: r.employee_code || '', division: r.division || '', branch: r.branch || '', handoverRef: r.handover_ref || '', rdate: r.return_date ? r.return_date.slice(0, 10) : '', receivedBy: r.received_by || '', items: Array.isArray(r.items) ? r.items : (typeof r.items === 'string' ? JSON.parse(r.items || '[]') : []), sigReturned: r.sig_returned_by || '', sigReceived: r.sig_received_by || '', sigVerify: r.sig_verify_manager || '', sigItm: r.sig_it_manager || '', remarks: r.remarks || '', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }
function nwp(r) { return { id: r.id, pno: r.permit_no || '', woid: r.work_order_id || '', ptype: r.permit_type || 'General', loc: r.location || '', desc: r.description || '', issuedTo: r.issued_to || '', dept: r.department || '', vfrom: r.valid_from ? r.valid_from.split('T')[0] : '', vto: r.valid_to ? r.valid_to.split('T')[0] : '', status: r.status || 'Active', wstatus: r.work_status || 'Open', safety: r.safety_requirements || '', appr: r.approved_by || '', issby: r.issued_by || '', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }
function nwfu(r) { return { id: r.id, funo: r.fu_no || '', woid: r.work_order_id || '', desc: r.description || '', fudate: r.followup_date ? r.followup_date.split('T')[0] : '', due: r.due_date ? r.due_date.split('T')[0] : '', asgn: r.assigned_to || '', cname: r.contact_name || '', cnum: r.contact_number || '', status: r.status || 'Pending', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nmfc(r) { return { id: r.id, fcno: r.fc_no || '', title: r.title || '', desc: r.description || '', asgn: r.assigned_to || '', fudate: r.followup_date ? r.followup_date.split('T')[0] : '', due: r.due_date ? r.due_date.split('T')[0] : '', pri: r.priority || 'normal', status: r.status || 'Pending', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nra(r) { return { id: r.id, company: r.company || '', loc: r.location || '', pc: r.pc_name || '', user: r.user_name || '', anydesk: r.anydesk_id || '', vnc: r.vnc_id || '', tv: r.teamviewer_id || '', rd: r.rustdesk_id || '', cred: r.credentials || '', remarks: r.remarks || '', lupdate: r.last_updated_date ? r.last_updated_date.split('T')[0] : '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nurlc(r) { return { id: r.id, url: r.url || '', website: r.website || '', company: r.company || '', server: r.server || '', linkUpDate: r.link_up_date || '', remarks: r.remarks || '', status: r.status || 'Up', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nhd(r) { return { id: r.id, label: r.label || '', dtype: r.disk_type || 'HDD', cap: r.capacity || '', iface: r.interface || 'SATA', serial: r.serial_number || '', assetCode: r.asset_code || '', barcode: r.barcode || '', mfr: r.manufacturer || '', loc: r.location || '', asgn: r.assigned_to || '', status: r.status || 'Active', cond: r.condition || 'Good', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function ntd(r) { return { id: r.id, label: r.label || '', ttype: r.tape_type || 'LTO', cap: r.capacity || '', serial: r.serial_number || '', assetCode: r.asset_code || '', barcode: r.barcode || '', mfr: r.manufacturer || '', loc: r.location || '', asgn: r.assigned_to || '', status: r.status || 'Active', cond: r.condition || 'Good', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function ndis(r) { return { id: r.id, name: r.item_name || '', cat: r.category || 'Hardware', desc: r.description || '', cond: r.condition_state || 'Fair', loc: r.location || '', asgn: r.assigned_to || '', ddate: r.dismantle_date ? String(r.dismantle_date).split('T')[0] : '', reason: r.reason || '', status: r.status || 'Pending', barcode: r.barcode || '', serial: r.serial_number || '', assetCode: r.asset_code || '', mfd: r.mfd || '', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function ntask(r) { return { id: r.id, title: r.title, desc: r.description || '', ttype: r.task_type || 'daily', pri: r.priority || 'medium', status: r.status || 'pending', asgn: r.assigned_to || '', dept: r.department || '', due: r.due_date ? r.due_date.split('T')[0] : '', comp: r.completed_at ? r.completed_at.split('T')[0] : '', notes: r.notes || '', remarks: r.remarks || '', rtype: r.repeat_type || 'none', rdays: r.repeat_days || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nbb(r) { return { id: r.id, ref: r.connection_ref || '', provider: r.provider || '', account: r.account_number || '', svcnum: r.service_number || '', ctype: r.connection_type || 'Fiber', plan: r.plan_name || '', bdown: +r.bandwidth_down || 0, bup: +r.bandwidth_up || 0, ip: r.ip_address || '', iptype: r.ip_type || 'Dynamic', location: r.location || '', branch: r.branch || '', dept: r.department || '', asgn: r.assigned_to || '', ispname: r.isp_contact_name || '', ispphone: r.isp_contact_phone || '', cost: +r.monthly_cost || 0, cstart: r.contract_start ? r.contract_start.split('T')[0] : '', cend: r.contract_end ? r.contract_end.split('T')[0] : '', instdate: r.installation_date ? r.installation_date.split('T')[0] : '', rmake: r.router_make || '', rmodel: r.router_model || '', rserial: r.router_serial || '', status: r.status || 'Active', notes: r.notes || '', ca: new Date(r.created_at).getTime() }; }
function nmsc(r) { return { id: r.id, title: r.title || '', cat: r.category || 'General', desc: r.description || '', status: r.status || 'active', pri: r.priority || 'normal', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nmcard(r) { return { id: r.id, holder: r.card_holder || '', last4: r.card_number_last4 || '', ctype: r.card_type || 'Visa', bank: r.bank_name || '', expM: +r.expiry_month || 0, expY: +r.expiry_year || 0, limit: +r.credit_limit || 0, dept: r.department || '', asgn: r.assigned_to || '', status: r.status || 'active', notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function ncpur(r) { return { id: r.id, slno: +r.sl_no || 0, vendor: r.vendor || '', dept: r.department || '', div: r.division || '', invDate: r.invoice_date ? r.invoice_date.slice(0, 10) : '', invNo: r.invoice_no || '', addDate: r.adding_date ? r.adding_date.slice(0, 10) : '', cur: r.currency || 'QAR', amtQar: +r.amount_qar || 0, amtUsd: +r.amount_usd || 0, notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function nproj(r) { return { id: r.id, ref: r.project_ref || '', name: r.name || '', desc: r.description || '', client: r.client || '', dept: r.department || '', branch: r.branch || '', asgn: r.assigned_to || '', pri: r.priority || 'medium', status: r.status || 'On Paper', sdate: r.start_date ? r.start_date.split('T')[0] : '', due: r.due_date ? r.due_date.split('T')[0] : '', cdate: r.completed_date ? r.completed_date.split('T')[0] : '', budget: +r.budget || 0, notes: r.notes || '', by: r.created_by || '', ca: new Date(r.created_at).getTime(), ua: new Date(r.updated_at).getTime() }; }
function npfu(r) { return { id: r.id, pid: r.project_id, notes: r.notes || '', fdate: r.followup_date ? r.followup_date.split('T')[0] : '', ftime: r.followup_time || '', asgn: r.assigned_to || '', done: r.is_done === true || r.is_done === 'true', by: r.created_by || '', ca: new Date(r.created_at).getTime() }; }

// ── Login ─────────────────────────────────────────────────────
function renderLogin() {
  console.log('renderLogin called, USERS:', USERS);
  const container = document.getElementById('ucards');
  if (!container) return;
  const list = USERS || [];
  console.log('renderLogin list length:', list.length);
  if (list.length === 0) {
    container.innerHTML = '<div style="padding:20px;text-align:center;color:var(--muted);font-size:.8rem">No accounts found. Please check API.</div>';
    return;
  }
  container.innerHTML = list.map(u => `<div class="ucard" onclick="selUser('${u.id}')"><div class="av" style="background:${u.color || '#3b82f6'}">${(u.name || 'U')[0]}</div><div><div class="un">${u.name || 'Unknown'}</div><div class="ur">${u.role || 'User'}</div></div></div>`).join('');
}
function selUser(id) { pid = id; const u = USERS.find(x => x.id === id); document.getElementById('ucards').style.display = 'none'; document.getElementById('pwp').style.display = 'block'; document.getElementById('pwa').textContent = u.name[0]; document.getElementById('pwa').style.background = u.color; document.getElementById('pwn').textContent = u.name; document.getElementById('pwi').value = ''; document.getElementById('pwe').style.display = 'none'; setTimeout(() => document.getElementById('pwi').focus(), 100); }
function cancelLogin() { pid = null; document.getElementById('ucards').style.display = 'flex'; document.getElementById('pwp').style.display = 'none'; }
async function doLogin() {
  const u = USERS.find(x => x.id === pid);
  const pw = document.getElementById('pwi').value;
  try {
    const res = await api('POST', '/api/login', { user_id: pid, password: pw });
    u.mustChangePw = res.must_change_password;
    if (u.mustChangePw) { showPwChangeOverlay(u); } else { login(pid); }
  } catch (e) {
    document.getElementById('pwe').style.display = 'block';
    document.getElementById('pwe').textContent = e.message || 'Invalid password';
    document.getElementById('pwi').value = '';
  }
}
function showPwChangeOverlay(u) {
  document.getElementById('ls').style.display = 'none';
  const ov = document.getElementById('pw-change-overlay');
  ov.style.display = 'flex';
  document.getElementById('pw-change-avatar').textContent = u.name[0];
  document.getElementById('pw-change-avatar').style.background = u.color;
  document.getElementById('pw-change-name').textContent = u.name;
  document.getElementById('pw-change-role').textContent = u.role;
  document.getElementById('pw-new1').value = '';
  document.getElementById('pw-new2').value = '';
  document.getElementById('pw-change-err').style.display = 'none';
  document.getElementById('pw-strength-fill').style.width = '0%';
  document.getElementById('pw-strength-label').textContent = '';
  setTimeout(() => document.getElementById('pw-new1').focus(), 100);
}
function checkPwStrength() {
  const pw = document.getElementById('pw-new1').value;
  const fill = document.getElementById('pw-strength-fill');
  const label = document.getElementById('pw-strength-label');
  let score = 0;
  if (pw.length >= 6) score++; if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw)) score++; if (/[0-9]/.test(pw)) score++; if (/[^A-Za-z0-9]/.test(pw)) score++;
  const lvl = [{ w: '0%', c: 'transparent', t: '' }, { w: '20%', c: '#ef4444', t: 'Too Short' }, { w: '40%', c: '#f59e0b', t: 'Weak' }, { w: '60%', c: '#f59e0b', t: 'Fair' }, { w: '80%', c: '#3b82f6', t: 'Good' }, { w: '100%', c: '#22c55e', t: 'Strong' }];
  const l = lvl[Math.min(score, 5)];
  fill.style.width = l.w; fill.style.background = l.c; label.textContent = l.t; label.style.color = l.c;
}
async function saveNewPassword() {
  const pw1 = document.getElementById('pw-new1').value;
  const pw2 = document.getElementById('pw-new2').value;
  const errEl = document.getElementById('pw-change-err');
  errEl.style.display = 'none';
  if (pw1.length < 6) { errEl.textContent = 'Password must be at least 6 characters.'; errEl.style.display = 'block'; return; }
  if (pw1 !== pw2) { errEl.textContent = 'Passwords do not match.'; errEl.style.display = 'block'; return; }
  const btn = document.querySelector('#pw-change-overlay button[onclick]');
  if (btn) { btn.textContent = 'Saving…'; btn.disabled = true; }
  try {
    // PUT with new password — server automatically sets must_change_password=FALSE and password_changed_at=NOW()
    await api('PUT', `/api/users/${pid}`, { password: pw1 });
    // Update local USERS cache
    const u = USERS.find(x => x.id === pid);
    if (u) { u.pw = pw1; u.mustChangePw = false; u.pwChangedAt = new Date().toISOString(); }
    await loadUsers(); // refresh full user list from server
  } catch (e) { console.warn('Password change error:', e.message); }
  if (btn) { btn.textContent = 'Save New Password & Continue →'; btn.disabled = false; }
  document.getElementById('pw-change-overlay').style.display = 'none';
  login(pid);
}
async function login(id) {
  cu = USERS.find(u => u.id === id);
  sessionStorage.setItem('ffc_cu', JSON.stringify(cu));
  sessionStorage.setItem('ffc_users', JSON.stringify(USERS));
  const m = cu.modules || ['stock'];
  const first = m[0] === 'sim' || m[0] === 'bb' ? 'telecom' : m[0] === 'task' ? 'task' : m[0];
  window.location.href = MODULE_PAGES[first] || 'inventory.html';
}
function applyModuleAccess() {
  uiTargetUserId = cu ? cu.id : null;
  loadUiSettings(uiTargetUserId);
  const m = cu.modules || ['stock', 'asset', 'key', 'quote', 'purchase', 'telecom', 'renewals', 'library', 'work', 'device'];
  // show/hide module tabs
  const showTab = (id, mods) => { const el = document.getElementById('tab-' + id); if (!el) return; el.style.display = (mods.some(x => m.includes(x) || cu.admin) && uiSettings[mods[0]]?.enabled !== false) ? '' : 'none'; };
  showTab('s', ['stock']); showTab('a', ['asset']); showTab('k', ['key']);
  showTab('q', ['quote']); showTab('p', ['purchase']); showTab('telecom', ['telecom', 'sim', 'bb']);
  showTab('w', ['work']); showTab('device', ['device']); showTab('renewals', ['renewals']); showTab('library', ['library']);
  showTab('sup', ['support']); showTab('task', ['task']); showTab('arch', ['archive']); showTab('project', ['project']);
  // mark current tab active
  document.querySelectorAll('[id^="tab-"]').forEach(el => el.classList.remove('active'));
  const activeTab = document.getElementById('tab-' + _PAGE_TAB_ID);
  if (activeTab) activeTab.classList.add('active');
  // admin nav
  const navAdmin = document.getElementById('nav-admin');
  if (navAdmin) navAdmin.style.display = cu.admin ? 'block' : 'none';
  const logNavEl = document.getElementById('nav-adminlog-item');
  if (logNavEl) logNavEl.style.display = (cu.admin && (cu.id === 'u0' || cu.superAdmin)) ? '' : 'none';
}
function applyAppLogo() {
  const src = (db.settings && db.settings['app_logo']) || localStorage.getItem('ffc_app_logo') || '';
  const wrap = document.getElementById('topbar-logo');
  const img = document.getElementById('topbar-logo-img');
  if (!wrap) return;
  if (src) {
    wrap.style.display = 'flex'; if (img) img.src = src;
    wrap.classList.remove('logo-enter');
    void wrap.offsetWidth; // force reflow so the animation reliably replays
    wrap.classList.add('logo-enter');
  }
  else { wrap.style.display = 'none'; if (img) img.src = ''; }
}
function logout() {
  cu = null;
  sessionStorage.removeItem('ffc_cu');
  sessionStorage.removeItem('ffc_users');
  sessionStorage.removeItem('osiris_token');
  if (ws) ws.close();
  window.location.href = 'index.html';
}

// ── Module / Nav ──────────────────────────────────────────────
const _MODULE_TAB_IDS = { stock: 's', asset: 'a', key: 'k', quote: 'q', purchase: 'p', telecom: 'telecom', sim: 'telecom', bb: 'telecom', work: 'w', device: 'device', renewals: 'renewals', support: 'sup', task: 'task', misc: 'misc', archive: 'arch', library: 'library', project: 'project' };
const _MODULE_DEFAULTS = { stock: 'dashboard', asset: 'adash', key: 'kdash', quote: 'qdash', purchase: 'pdash', telecom: 'simdash', sim: 'simdash', bb: 'bbdash', work: 'wdash', device: 'devdash', renewals: 'rendash', support: 'supdash', task: 'taskdash', misc: 'miscdash', archive: 'archdash', master: 'master', admin: 'admin', library: 'libdash', project: 'projdash' };
function switchModule(m) {
  const cur = window.location.pathname.split('/').pop() || 'index.html';
  const target = MODULE_PAGES[m] || 'inventory.html';
  if (cur === target) {
    cm = m;
    document.querySelectorAll('[id^="tab-"]').forEach(el => el.classList.remove('active'));
    const tabEl = document.getElementById('tab-' + (_MODULE_TAB_IDS[m] || _PAGE_TAB_ID));
    if (tabEl) tabEl.classList.add('active');
    navTo(_MODULE_DEFAULTS[m] || _PAGE_DEFAULT, m);
    return;
  }
  sessionStorage.setItem('ffc_cu', JSON.stringify(cu));
  sessionStorage.setItem('ffc_users', JSON.stringify(USERS));
  sessionStorage.setItem('ffc_pending_module', m);
  window.location.href = target;
}
function gotoMod(mod, page) {
  if (!cu) return;
  const m = mod === 'bb-sub' ? 'telecom' : mod;
  const target = MODULE_PAGES[m] || 'inventory.html';
  const cur = window.location.pathname.split('/').pop() || 'index.html';
  const p = page || _MODULE_DEFAULTS[m] || 'dashboard';
  if (cur === target) {
    navTo(p, m);
  } else {
    sessionStorage.setItem('ffc_cu', JSON.stringify(cu));
    sessionStorage.setItem('ffc_users', JSON.stringify(USERS));
    sessionStorage.setItem('ffc_pending_module', m);
    sessionStorage.setItem('ffc_pending_page', p);
    window.location.href = target;
  }
}
// nav items wired per-page
function navTo(p, m) {
  cp = p; cm = m || cm;
  document.querySelectorAll('.page').forEach(x => x.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(x => {
    x.classList.remove('active-s', 'active-a', 'active-k', 'active-q', 'active-telecom', 'active-admin', 'active-w', 'active-device', 'active-renewals', 'active-library', 'active-master', 'active-support', 'active-task', 'active-misc', 'active-archive', 'active-project');
  });
  // show correct sidebar nav section
  const _nm = m || cm;
  const _navMap = { 'nav-s': _nm === 'stock', 'nav-a': _nm === 'asset', 'nav-k': _nm === 'key', 'nav-q': _nm === 'quote', 'nav-p': _nm === 'purchase', 'nav-telecom': (_nm === 'telecom' || _nm === 'sim' || _nm === 'bb'), 'nav-w': _nm === 'work', 'nav-device': _nm === 'device', 'nav-renewals': _nm === 'renewals', 'nav-library': _nm === 'library', 'nav-support': _nm === 'support', 'nav-task': _nm === 'task', 'nav-misc': false, 'nav-arch': (_nm === 'archive' || _nm === 'misc'), 'nav-project': _nm === 'project' };
  Object.entries(_navMap).forEach(([id, show]) => { const el = document.getElementById(id); if (el) el.style.display = show ? 'block' : 'none'; });
  const _pageId = p === 'quotes' ? 'quotes-all' : p;
  document.getElementById('page-' + _pageId)?.classList.add('active');
  const el = document.querySelector(`[data-p="${p}"][data-m="${m || cm}"]`) || document.querySelector(`[data-p="${p}"]`);
  if (el) el.classList.add(m === 'asset' ? 'active-a' : m === 'key' ? 'active-k' : m === 'quote' ? 'active-q' : (m === 'telecom' || m === 'sim' || m === 'bb') ? 'active-telecom' : m === 'admin' ? 'active-admin' : m === 'work' ? 'active-w' : m === 'device' ? 'active-device' : m === 'renewals' ? 'active-renewals' : m === 'library' ? 'active-library' : m === 'master' ? 'active-master' : m === 'support' ? 'active-support' : m === 'task' ? 'active-task' : (m === 'misc' || m === 'archive') ? 'active-archive' : m === 'project' ? 'active-project' : 'active-s');
  const T = {
    dashboard: 'Dashboard', inventory: 'Inventory', movements: 'Stock Movements', requests: 'Requests', suppliers: 'Suppliers', reports: 'Stock Reports',
    adash: 'Asset Dashboard', assets: 'Assets', service: 'Service & Maintenance', ahandover: 'Asset Handover', areturn: 'Asset Returned', areps: 'Asset Report', asvreps: 'Service Reports',
    kdash: 'KeyVault Dashboard', keys: 'Software Keys', apps: 'Software & Apps', urlcred: 'Url & Cred', applicense: 'App License',
    qdash: 'Quotes Dashboard', quotes: 'All Quotations', qusers: 'Quote Users',
    pdash: 'Purchase Dashboard', prlist: 'All Purchase Requests',
    simdash: 'SIM Management Dashboard', simall: 'All SIM Cards', simlist: 'Active SIM Cards', simpark: 'Parking SIM Cards', simterm: 'Terminated SIM Cards', simlost: 'Lost & Duplicate SIM Cards', simassign: 'SIM Assign Letters', simplanupgrade: 'SIM Plan Upgrade', roaming: 'Roaming Activation',
    admin: 'User Management', adminbulk: 'Bulk Data Upload', adminlog: 'Activity Log', adminui: 'Dashboard UI Manager', admincrystal: 'Crystal Report Designer', admintemplate: 'Templates', admintweaks: 'Logo Man', adminbackup: 'Backup & Restore',
    wdash: 'Work Dashboard', wrunning: 'Running Work Orders', wsuspend: 'Suspended Work Orders', wclosed: 'Closed Work Orders', wpermits: 'Work Permits', wfollowup: 'Work Follow Up', wrep: 'Work Reports',
    devdash: 'Device Dashboard', remoteaccess: 'Remote & Access', devlist: 'All Devices', devmarked: 'Monitor Devices', devreps: 'Device Reports',
    rendash: 'Renewals Dashboard', renpending: 'Pending Renewals', rennotrenew: 'Not Renewing', renall: 'All Renewals',
    bbdash: 'Broadband Dashboard', bblist: 'All Connections', bbactive: 'Active Connections', bbexp: 'Terminated Connections', bbupgrade: 'BB Upgradation',
    supdash: 'Support Dashboard', suptickets: 'Support Tickets', supreps: 'Support Reports',
    taskdash: 'Task Dashboard', taskscheduler: 'Task Scheduler', taskdaily: 'Daily Tasks', taskweekly: 'Weekly Tasks', taskmonthly: 'Monthly Tasks', taskpending: 'Pending Tasks',
    miscdash: 'Misc Dashboard', misclist: 'All Misc Items', carddash: 'Card Management Dashboard', cardpurchase: 'Card Purchase',
    archdash: 'Archive Dashboard', dismantling: 'Dismantling Items', tapedrive: 'Tape Drive', harddisk: 'Hard Disk',
    libdash: 'Info Library Dashboard', libsimlibrary: 'SIM Library', libcompletedworks: 'Works Library', libprojects: 'Project Library',
    projdash: 'Projects Dashboard', projkanban: 'Kanban Board', projpaper: 'On Paper', projongoing: 'On Going', projcompleted: 'Completed',
    export: 'Export Center',
    master: 'Master Dashboard'
  };
  document.getElementById('pt').textContent = T[p] || p;
  render();
}
function render() { if (!cu) return; const _pid = cp === 'quotes' ? 'quotes-all' : cp; const s = ((document.getElementById('page-' + _pid)?.querySelector('.local-search'))?.value || '').toLowerCase(); if (cp === 'master') rMasterDash(); else if (cp === 'dashboard') rDash(); else if (cp === 'inventory') rInv(s); else if (cp === 'movements') rMovs(s); else if (cp === 'requests') rReqs(s); else if (cp === 'suppliers') rSups(s); else if (cp === 'reports') rStRep(); else if (cp === 'adash') rADash(); else if (cp === 'ahandover') rAHandover(s); else if (cp === 'areturn') rAReturn(s); else if (cp === 'assets') rAssets(s); else if (cp === 'service') rSvcs(s); else if (cp === 'areps') rARep(); else if (cp === 'asvreps') rASvcRep(); else if (cp === 'kdash') rKDash(); else if (cp === 'keys') rKeys(s); else if (cp === 'apps') rApps(s); else if (cp === 'urlcred') rUrlCred(s); else if (cp === 'applicense') rAppLicense(s); else if (cp === 'qdash') rQDash(); else if (cp === 'quotes') rQuotes(s); else if (cp === 'qusers') rQuoteUsers(); else if (cp === 'pdash') rPRDash(); else if (cp === 'prlist') rPRList(s); else if (cp === 'carddash') rCardDash(); else if (cp === 'cardpurchase') rCardPurchase(); else if (cp === 'simdash') rSimDash(); else if (cp === 'simall') rSimList(s, 'All'); else if (cp === 'simassign') rSimAssign(s); else if (cp === 'simlist') rSimList(s, 'Active'); else if (cp === 'simpark') rSimList(s, 'Parking'); else if (cp === 'simterm') rSimList(s, 'Terminated'); else if (cp === 'simlost') rSimList(s, 'Lost & Duplicate'); else if (cp === 'simplanupgrade') rSimPlanUpgrade(s); else if (cp === 'roaming') rRoaming(s); else if (cp === 'admin') rAdmin(s); else if (cp === 'adminlog') loadLog(); else if (cp === 'adminui') rAdminUI(); else if (cp === 'admincrystal') rCrystalRep(); else if (cp === 'admintemplate') rAdminTemplate(); else if (cp === 'admintweaks') rAdminTweaks(); else if (cp === 'wdash') rWDash(); else if (cp === 'wrunning') rWList('Running', s); else if (cp === 'wsuspend') rWList('Suspend', s); else if (cp === 'wclosed') rWList('Closed', s); else if (cp === 'wpermits') rWPermits(s); else if (cp === 'wfollowup') rWFollowUp(s); else if (cp === 'wrep') rWRep(); else if (cp === 'devdash') rDevDash(); else if (cp === 'devlist') rDevices(s); else if (cp === 'devmarked') rDevMarked(s); else if (cp === 'devreps') rDevReps(); else if (cp === 'remoteaccess') rRemoteAccess(s); else if (cp === 'bbdash') rBBDash(); else if (cp === 'bblist') rBBList(s, 'All'); else if (cp === 'bbactive') rBBList(s, 'Active'); else if (cp === 'bbexp') rBBExp(s); else if (cp === 'bbupgrade') rBBUpgrade(s); else if (cp === 'rendash') rRenDash(); else if (cp === 'renpending') rRenList('pending', s); else if (cp === 'rennotrenew') rRenList('notrenew', s); else if (cp === 'renall') rRenAll(s); else if (cp === 'renspecial') rRenSpecial(''); else if (cp === 'libdash') rLibDash(); else if (cp === 'libsimlibrary') rLibSimLibrary(s); else if (cp === 'libcompletedworks') rLibCompletedWorks(s); else if (cp === 'libprojects') rLibProjects(s); else if (cp === 'supdash') rSupDash(); else if (cp === 'suptickets') rSupTickets(s); else if (cp === 'supreps') rSupReps(); else if (cp === 'supreminder') rSupReminder(s); else if (cp === 'taskdash') rTaskDash(); else if (cp === 'taskdaily') rTaskList('daily', s); else if (cp === 'taskweekly') rTaskList('weekly', s); else if (cp === 'taskmonthly') rTaskList('monthly', s); else if (cp === 'taskpending') rTaskPending(s); else if (cp === 'taskscheduler') rTaskScheduler(s); else if (cp === 'followcheck') rFollowCheck(s); else if (cp === 'projdash') rProjDash(); else if (cp === 'projkanban') rProjKanban(s); else if (cp === 'projpaper') rProjList('On Paper', s); else if (cp === 'projongoing') rProjList('On Going', s); else if (cp === 'projcompleted') rProjList('Completed', s); else if (cp === 'export') {
  if (cm !== _expMod) { expCols = new Set(); _expMod = cm; }
  const renewalsSub = cm === 'renewals' ? (document.getElementById('exp-renewals-sub')?.value || 'renewals') : null;
  if (cm === 'renewals' && renewalsSub === 'special' && (!db.specialRenewals || db.specialRenewals.length === 0)) {
    loadSpecialRenewalsForExport().then(() => rExportPage());
  } else {
    rExportPage();
  }
} updBadges(); applyPermUI(); }

// ── Global State & Export ─────────────────────────────────────
let selIds = new Set();
let expCols = new Set();
let expSort = { k: '', d: 'asc' };
let _expMod = '';

const MOD_COLS = {
  stock: [{ k: 'name', l: 'Item Name' }, { k: 'sku', l: 'SKU' }, { k: 'category', l: 'Category' }, { k: 'qty', l: 'Qty' }, { k: 'unit', l: 'Unit' }, { k: 'cost', l: 'Cost' }, { k: 'min', l: 'Min' }],
  asset: [{ k: 'name', l: 'Asset Name' }, { k: 'tag', l: 'Tag' }, { k: 'cat', l: 'Category' }, { k: 'brand', l: 'Brand' }, { k: 'model', l: 'Model' }, { k: 'serial', l: 'Serial' }, { k: 'status', l: 'Status' }, { k: 'loc', l: 'Location' }, { k: 'dept', l: 'Dept' }, { k: 'asgn', l: 'Assigned To' }, { k: 'warr', l: 'Warranty' }],
  key: [{ k: 'name', l: 'Software' }, { k: 'ver', l: 'Version' }, { k: 'cat', l: 'Category' }, { k: 'key', l: 'License Key' }, { k: 'user', l: 'User' }, { k: 'mach', l: 'Machine' }, { k: 'status', l: 'Status' }, { k: 'pdate', l: 'Purchase Date' }, { k: 'edate', l: 'Expiry' }],
  quote: [{ k: 'qnum', l: 'Quote #' }, { k: 'sup', l: 'Supplier' }, { k: 'subj', l: 'Subject' }, { k: 'ponum', l: 'PO #' }, { k: 'postat', l: 'PO Status' }, { k: 'appr', l: 'Approval' }, { k: 'fdoc', l: 'Finance' }, { k: 'qdate', l: 'Date' }],
  purchase: [{ k: 'prn', l: 'PR #' }, { k: 'desc', l: 'Description' }, { k: 'cat', l: 'Category' }, { k: 'qty', l: 'Qty' }, { k: 'cost', l: 'Est. Cost' }, { k: 'sup', l: 'Supplier' }, { k: 'pri', l: 'Priority' }, { k: 'status', l: 'Status' }, { k: 'rby', l: 'Requester' }],
  purchase_pr: [{ k: 'prn', l: 'PR #' }, { k: 'desc', l: 'Description' }, { k: 'cat', l: 'Category' }, { k: 'qty', l: 'Qty' }, { k: 'cost', l: 'Est. Cost' }, { k: 'sup', l: 'Supplier' }, { k: 'pri', l: 'Priority' }, { k: 'status', l: 'Status' }, { k: 'rby', l: 'Requester' }],
  purchase_card: [{ k: 'slno', l: 'SL No' }, { k: 'vendor', l: 'Vendor' }, { k: 'dept', l: 'Department' }, { k: 'div', l: 'Division' }, { k: 'invDate', l: 'Invoice Date' }, { k: 'invNo', l: 'Invoice No' }, { k: 'addDate', l: 'Adding Date' }, { k: 'cur', l: 'Currency' }, { k: 'amtQar', l: 'QAR Amount' }, { k: 'amtUsd', l: 'USD Amount' }, { k: 'notes', l: 'Notes' }, { k: 'by', l: 'Added By' }],
  sim: [{ k: 'custid', l: 'Cust ID' }, { k: 'custname', l: 'Name' }, { k: 'svcnum', l: 'Service #' }, { k: 'simnum', l: 'SIM #' }, { k: 'plan', l: 'Plan' }, { k: 'branch', l: 'Branch' }, { k: 'dept', l: 'Dept' }, { k: 'status', l: 'Status' }, { k: 'issuedate', l: 'Issue Date' }],
  work: [{ k: 'ref', l: 'Ref #' }, { k: 'work', l: 'Work' }, { k: 'asgn', l: 'Assigned To' }, { k: 'cname', l: 'Contact' }, { k: 'status', l: 'Status' }, { k: 'adate', l: 'Assigned Date' }, { k: 'ddue', l: 'Due Date' }],
  device: [{ k: 'name', l: 'Device Name' }, { k: 'type', l: 'Type' }, { k: 'asset', l: 'Asset Code' }, { k: 'serial', l: 'Serial #' }, { k: 'ip', l: 'IP Address' }, { k: 'mac', l: 'MAC ID' }, { k: 'asgn', l: 'Assigned To' }, { k: 'date', l: 'Assigned Date' }, { k: 'os', l: 'OS' }, { k: 'status', l: 'Status' }],
  bb: [{ k: 'ref', l: 'Ref #' }, { k: 'provider', l: 'Provider' }, { k: 'account', l: 'Account' }, { k: 'ctype', l: 'Type' }, { k: 'plan', l: 'Plan' }, { k: 'branch', l: 'Branch' }, { k: 'asgn', l: 'Assigned To' }, { k: 'cost', l: 'Monthly Cost' }, { k: 'cend', l: 'Contract End' }, { k: 'status', l: 'Status' }],
  telecom_sim: [{ k: 'custid', l: 'Cust ID' }, { k: 'custname', l: 'Customer Name' }, { k: 'svcnum', l: 'Service #' }, { k: 'simnum', l: 'SIM #' }, { k: 'plan', l: 'Plan' }, { k: 'addon', l: 'Add-on Plans' }, { k: 'empname', l: 'Employee' }, { k: 'empid', l: 'Emp ID' }, { k: 'branch', l: 'Branch' }, { k: 'dept', l: 'Dept' }, { k: 'issuedate', l: 'Issue Date' }, { k: 'srnum', l: 'SR #' }, { k: 'account', l: 'Account' }, { k: 'status', l: 'Status' }],
  telecom_bb: [{ k: 'ref', l: 'Ref #' }, { k: 'provider', l: 'Provider' }, { k: 'account', l: 'Account' }, { k: 'ctype', l: 'Type' }, { k: 'plan', l: 'Plan' }, { k: 'bdown', l: '↓ Mbps' }, { k: 'bup', l: '↑ Mbps' }, { k: 'ip', l: 'IP' }, { k: 'iptype', l: 'IP Type' }, { k: 'location', l: 'Location' }, { k: 'branch', l: 'Branch' }, { k: 'dept', l: 'Dept' }, { k: 'asgn', l: 'Assigned To' }, { k: 'cost', l: 'Monthly Cost' }, { k: 'cstart', l: 'Contract Start' }, { k: 'cend', l: 'Contract End' }, { k: 'status', l: 'Status' }],
  renewals: [{ k: 'name', l: 'License / Service' }, { k: 'ltype', l: 'Type' }, { k: 'vendor', l: 'Vendor' }, { k: 'asgn', l: 'Assigned To' }, { k: 'dept', l: 'Department' }, { k: 'branch', l: 'Branch' }, { k: 'sdate', l: 'Start Date' }, { k: 'ddate', l: 'Due Date' }, { k: 'reminder', l: 'Reminder Days' }, { k: 'cost', l: 'Cost (QAR)' }, { k: 'currency', l: 'Currency' }, { k: 'status', l: 'Status' }, { k: 'notes', l: 'Notes' }],
  renewals_special: [{ k: 'gps_id', l: 'GPS ID' }, { k: 'vehicle', l: 'Vehicle' }, { k: 'sim_number', l: 'SIM Number' }, { k: 'connection', l: 'Connection' }, { k: 'department', l: 'Department' }, { k: 'number', l: 'Phone Number' }, { k: 'reference', l: 'Reference' }, { k: 'status', l: 'Status' }, { k: 'amount', l: 'Amount (QAR)' }, { k: 'activated_date', l: 'Activated Date' }, { k: 'remaining_renewal_date', l: 'Renewal Date' }, { k: 'remaining_days', l: 'Remaining Days' }, { k: 'notes', l: 'Notes' }],
  library_sim: [{ k: 'sim_number', l: 'SIM Number' }, { k: 'provider', l: 'Provider' }, { k: 'connection_type', l: 'Connection Type' }, { k: 'phone_number', l: 'Phone Number' }, { k: 'device_assigned', l: 'Device Assigned' }, { k: 'department', l: 'Department' }, { k: 'plan_type', l: 'Plan Type' }, { k: 'plan_cost', l: 'Cost (QAR)' }, { k: 'data_limit', l: 'Data Limit' }, { k: 'monthly_limit', l: 'Monthly Limit' }, { k: 'activation_date', l: 'Activation Date' }, { k: 'expiry_date', l: 'Expiry Date' }, { k: 'status', l: 'Status' }, { k: 'notes', l: 'Notes' }],
  library_sim_library: [{ k: 'service_number', l: 'Service Number' }, { k: 'showroom', l: 'Showroom' }, { k: 'department', l: 'Department' }, { k: 'employee', l: 'Employee' }, { k: 'emp_id', l: 'EMP ID' }, { k: 'plan', l: 'Plan' }, { k: 'operator', l: 'Operator' }, { k: 'amount', l: 'Amount (QAR)' }, { k: 'last_user', l: 'Last User' }, { k: 'change_date', l: 'Change Date' }, { k: 'activated_date', l: 'Activated Date' }, { k: 'status', l: 'Status' }, { k: 'notes', l: 'Notes' }],
  library_completedworks: [{ k: 'work_details', l: 'Work Details' }, { k: 'ticket', l: 'Ticket' }, { k: 'quote_number', l: 'Quote Number' }, { k: 'po_number', l: 'PO Number' }, { k: 'supplier', l: 'Supplier' }, { k: 'client', l: 'Client' }, { k: 'project_note', l: 'Project Short Note' }, { k: 'remarks', l: 'Remarks' }, { k: 'status', l: 'Status' }, { k: 'file_count', l: 'Attachments' }, { k: 'created_by', l: 'Created By' }, { k: 'created_at', l: 'Created' }],
  support: [{ k: 'tno', l: 'Ticket #' }, { k: 'sub', l: 'Subject' }, { k: 'cat', l: 'Category' }, { k: 'pri', l: 'Priority' }, { k: 'req', l: 'Requested By' }, { k: 'reqThrough', l: 'Requested Through' }, { k: 'asgn', l: 'Assigned To' }, { k: 'loc', l: 'Location' }, { k: 'dept', l: 'Dept' }, { k: 'status', l: 'Status' }],
  task: [{ k: 'title', l: 'Title' }, { k: 'ttype', l: 'Type' }, { k: 'pri', l: 'Priority' }, { k: 'status', l: 'Status' }, { k: 'asgn', l: 'Assigned To' }, { k: 'dept', l: 'Department' }, { k: 'due', l: 'Due Date' }, { k: 'desc', l: 'Description' }, { k: 'notes', l: 'Notes' }],
  archive_dis: [{ k: 'name', l: 'Item Name' }, { k: 'cat', l: 'Category' }, { k: 'barcode', l: 'Barcode' }, { k: 'serial', l: 'Serial No' }, { k: 'assetCode', l: 'Asset Code' }, { k: 'mfd', l: 'Manufacturer' }, { k: 'cond', l: 'Condition' }, { k: 'loc', l: 'Location' }, { k: 'asgn', l: 'Assigned To' }, { k: 'ddate', l: 'Dismantle Date' }, { k: 'reason', l: 'Reason' }, { k: 'status', l: 'Status' }, { k: 'notes', l: 'Notes' }, { k: 'by', l: 'Added By' }],
  archive_td: [{ k: 'label', l: 'Label' }, { k: 'ttype', l: 'Tape Type' }, { k: 'cap', l: 'Capacity' }, { k: 'barcode', l: 'Barcode' }, { k: 'serial', l: 'Serial No' }, { k: 'assetCode', l: 'Asset Code' }, { k: 'mfr', l: 'Manufacturer' }, { k: 'loc', l: 'Location' }, { k: 'asgn', l: 'Assigned To' }, { k: 'cond', l: 'Condition' }, { k: 'status', l: 'Status' }, { k: 'notes', l: 'Notes' }, { k: 'by', l: 'Added By' }],
  archive_hd: [{ k: 'label', l: 'Label' }, { k: 'dtype', l: 'Disk Type' }, { k: 'cap', l: 'Capacity' }, { k: 'iface', l: 'Interface' }, { k: 'barcode', l: 'Barcode' }, { k: 'serial', l: 'Serial No' }, { k: 'assetCode', l: 'Asset Code' }, { k: 'mfr', l: 'Manufacturer' }, { k: 'loc', l: 'Location' }, { k: 'asgn', l: 'Assigned To' }, { k: 'cond', l: 'Condition' }, { k: 'status', l: 'Status' }, { k: 'notes', l: 'Notes' }, { k: 'by', l: 'Added By' }],
  key_applicense: [{ k: 'name', l: 'App Name' }, { k: 'loc', l: 'Location' }, { k: 'branch', l: 'Branch' }, { k: 'dept', l: 'Dept' }, { k: 'baseUrl', l: 'Base URL' }, { k: 'bundleId', l: 'Bundle ID' }, { k: 'key', l: 'Key' }, { k: 'upDate', l: 'UP Date' }, { k: 'expDate', l: 'EXP Date' }, { k: 'by', l: 'Added By' }],
  archive_misc: [{ k: 'title', l: 'Title' }, { k: 'cat', l: 'Category' }, { k: 'desc', l: 'Description' }, { k: 'pri', l: 'Priority' }, { k: 'status', l: 'Status' }, { k: 'by', l: 'Added By' }],
  project: [{ k: 'ref', l: 'Ref' }, { k: 'name', l: 'Name' }, { k: 'client', l: 'Client' }, { k: 'dept', l: 'Department' }, { k: 'branch', l: 'Branch' }, { k: 'asgn', l: 'Assigned To' }, { k: 'pri', l: 'Priority' }, { k: 'status', l: 'Status' }, { k: 'sdate', l: 'Start Date' }, { k: 'due', l: 'Due Date' }, { k: 'cdate', l: 'Completed Date' }, { k: 'budget', l: 'Budget (QAR)' }, { k: 'notes', l: 'Notes' }, { k: 'by', l: 'Created By' }],
  project_followups: [{ k: 'projRef', l: 'Project Ref' }, { k: 'projName', l: 'Project Name' }, { k: 'notes', l: 'Follow Up Notes' }, { k: 'fdate', l: 'Follow Up Date' }, { k: 'ftime', l: 'Follow Up Time' }, { k: 'asgn', l: 'Assigned To' }, { k: 'doneLabel', l: 'Status' }, { k: 'by', l: 'Created By' }]
};

function toggleSel(id) {
  if (id === 'all') {
    const ids = getExportData('all').map(x => x.id);
    if (selIds.size >= ids.length) selIds.clear();
    else ids.forEach(i => selIds.add(i));
  } else {
    if (selIds.has(id)) selIds.delete(id);
    else selIds.add(id);
  }
  rExportPage();
}

function getExportData(scope) {
  let data = [];
  if (cm === 'stock') data = db.items.map(i => ({ ...i, id: i.id }));
  else if (cm === 'asset') data = db.assets;
  else if (cm === 'key') {
    const keySub = document.getElementById('exp-key-sub')?.value || 'keys';
    if (keySub === 'applicense') {
      data = db.appLicenses || [];
    } else {
      const am = Object.fromEntries((db.softwareApps || []).map(x => [x.id, x.name]));
      data = (db.softwareKeys || []).map(k => ({ ...k, name: am[k.name] || k.name }));
    }
  }
  else if (cm === 'quote') data = db.quotations;
  else if (cm === 'purchase') {
    const purchSub = document.getElementById('exp-purchase-sub')?.value || 'pr';
    data = purchSub === 'card' ? db.cardPurchases || [] : db.purchaseReqs || [];
  }
  else if (cm === 'telecom') {
    const telecomSub = document.getElementById('exp-telecom-sub')?.value || 'sim';
    data = telecomSub === 'bb' ? db.bbConns : db.simCards;
  }
  else if (cm === 'work') data = db.workOrders;
  else if (cm === 'device') data = db.devices;
  else if (cm === 'renewals') {
    const renewalsSub = document.getElementById('exp-renewals-sub')?.value || 'renewals';
    if (renewalsSub === 'special') {
      data = db.specialRenewals || [];
    } else {
      data = db.renewals;
    }
  }
  else if (cm === 'support') data = db.supportTickets;
  else if (cm === 'task') data = db.tasks;
  else if (cm === 'archive') {
    const archSub = document.getElementById('exp-archive-sub')?.value || 'dis';
    if (archSub === 'td') data = db.tapeDrives || [];
    else if (archSub === 'hd') data = db.hardDisks || [];
    else if (archSub === 'misc') data = db.miscItems || [];
    else data = db.dismantlingItems || [];
  }
  else if (cm === 'library') {
    const librarySub = document.getElementById('exp-library-sub')?.value || 'sim';
    data = librarySub === 'completedworks' ? (db.completedWorksExp || []) : (db.simLibrary || []);
  }
  else if (cm === 'project') {
    const projectSub = document.getElementById('exp-project-sub')?.value || 'projects';
    if (projectSub === 'followups') {
      const pm = Object.fromEntries((db.projects || []).map(p => [p.id, p]));
      data = (db.projectFollowups || []).map(f => ({ ...f, projRef: pm[f.pid]?.ref || '', projName: pm[f.pid]?.name || '', doneLabel: f.done ? 'Done' : 'Pending' }));
    } else {
      data = db.projects || [];
    }
  }

  const s = (document.getElementById('page-export')?.querySelector('.local-search')?.value || '').toLowerCase();
  if (s) {
    data = data.filter(x => Object.values(x).some(v => String(v).toLowerCase().includes(s)));
  }

  if (scope === 'selected') data = data.filter(x => selIds.has(x.id));
  else if (scope === 'filtered') { /* already filtered by s above */ }

  if (expSort.k) {
    data = [...data].sort((a, b) => {
      let v1 = a[expSort.k], v2 = b[expSort.k];
      if (typeof v1 === 'string') v1 = v1.toLowerCase();
      if (typeof v2 === 'string') v2 = v2.toLowerCase();
      if (v1 < v2) return expSort.d === 'asc' ? -1 : 1;
      if (v1 > v2) return expSort.d === 'asc' ? 1 : -1;
      return 0;
    });
  }
  return data;
}

function loadSpecialRenewalsForExport() {
  return fetch(API + '/api/special-renewals')
    .then(res => res.json())
    .then(data => { db.specialRenewals = data; })
    .catch(e => { console.error('Failed to load special renewals:', e); db.specialRenewals = []; });
}

function handleRenewalsSubChange() {
  const renewalsSub = document.getElementById('exp-renewals-sub')?.value || 'renewals';
  if (renewalsSub === 'special') {
    loadSpecialRenewalsForExport().then(() => rExportPage());
  } else {
    rExportPage();
  }
}

function rExportPage() {
  // Resolve sub-type for multi-source modules
  const telecomSub = cm === 'telecom' ? (document.getElementById('exp-telecom-sub')?.value || 'sim') : null;
  const archSub = cm === 'archive' ? (document.getElementById('exp-archive-sub')?.value || 'dis') : null;
  const purchSub = cm === 'purchase' ? (document.getElementById('exp-purchase-sub')?.value || 'pr') : null;
  const keySub = cm === 'key' ? (document.getElementById('exp-key-sub')?.value || 'keys') : null;
  const renewalsSub = cm === 'renewals' ? (document.getElementById('exp-renewals-sub')?.value || 'renewals') : null;
  const librarySub = cm === 'library' ? (document.getElementById('exp-library-sub')?.value || 'sim') : null;
  const projectSub = cm === 'project' ? (document.getElementById('exp-project-sub')?.value || 'projects') : null;
  const colKey = cm === 'telecom' ? (telecomSub === 'bb' ? 'telecom_bb' : 'telecom_sim')
    : cm === 'archive' ? ('archive_' + (archSub || 'dis'))
      : cm === 'purchase' ? ('purchase_' + (purchSub || 'pr'))
        : cm === 'key' ? (keySub === 'applicense' ? 'key_applicense' : 'key')
          : cm === 'renewals' ? (renewalsSub === 'special' ? 'renewals_special' : 'renewals')
            : cm === 'library' ? (librarySub === 'completedworks' ? 'library_completedworks' : 'library_sim_library')
              : cm === 'project' ? (projectSub === 'followups' ? 'project_followups' : 'project')
                : cm;

  const mNameMap = {
    stock: 'Osiris', asset: 'AssetCare', key: 'KeyVault', quote: 'Quotes', purchase: 'Purchase',
    sim: 'SIM Mgmt', telecom: 'Telecom', work: 'Work Mgmt', device: 'Devices', bb: 'Broadband', renewals: 'Renewals', support: 'Technical Support', task: 'Task Management', archive: 'Archive', library: 'Info Library', project: 'Projects'
  };
  const archSubNames = { dis: 'Dismantling Items', td: 'Tape Drive', hd: 'Hard Disk', misc: 'Misc Items' };
  const mName = mNameMap[cm] || cm;
  const expNameEl = document.getElementById('exp-mod-name');
  if (expNameEl) expNameEl.textContent = mName
    + (cm === 'telecom' ? (telecomSub === 'bb' ? ' — Broadband' : ' — SIM Cards') : '')
    + (cm === 'archive' ? (' — ' + (archSubNames[archSub] || '')) : '')
    + (cm === 'purchase' ? (purchSub === 'card' ? ' — Card Purchase' : ' — Purchase Requests') : '')
    + (cm === 'key' ? (keySub === 'applicense' ? ' — App License' : ' — Software Keys') : '')
    + (cm === 'renewals' ? (renewalsSub === 'special' ? ' — Ctraac Renewals' : ' — Standard Renewals') : '')
    + (cm === 'library' ? (librarySub === 'completedworks' ? ' — Works Library' : ' — SIM Library') : '')
    + (cm === 'project' ? (projectSub === 'followups' ? ' — Follow Ups' : ' — Projects') : '');
  const _selOpt = document.querySelector('#exp-scope option[value="selected"]');
  if (_selOpt) _selOpt.textContent = `Selected Records (${selIds.size})`;

  // Sub-type selector (inject into config panel for multi-source modules)
  const configPanel = document.getElementById('exp-config-panel');
  let subSelectorHtml = '';
  if (cm === 'telecom') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-telecom-sub" onchange="expCols=new Set();rExportPage()" style="margin-top:6px">
        <option value="sim" ${telecomSub === 'sim' ? 'selected' : ''}>📱 SIM Cards</option>
        <option value="bb" ${telecomSub === 'bb' ? 'selected' : ''}>🌐 Broadband Connections</option>
      </select>
    </div>`;
  } else if (cm === 'archive') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-archive-sub" onchange="expCols=new Set();rExportPage()" style="margin-top:6px">
        <option value="dis"  ${archSub === 'dis' ? 'selected' : ''}>&#128295; Dismantling Items</option>
        <option value="td"   ${archSub === 'td' ? 'selected' : ''}>&#128252; Tape Drive</option>
        <option value="hd"   ${archSub === 'hd' ? 'selected' : ''}>&#128189; Hard Disk</option>
        <option value="misc" ${archSub === 'misc' ? 'selected' : ''}>&#128193; Misc Items</option>
      </select>
    </div>`;
  } else if (cm === 'purchase') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-purchase-sub" onchange="expCols=new Set();rExportPage()" style="margin-top:6px">
        <option value="pr"   ${purchSub === 'pr' ? 'selected' : ''}>&#128221; Purchase Requests</option>
        <option value="card" ${purchSub === 'card' ? 'selected' : ''}>&#128717; Card Purchase</option>
      </select>
    </div>`;
  } else if (cm === 'key') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-key-sub" onchange="expCols=new Set();rExportPage()" style="margin-top:6px">
        <option value="keys"       ${keySub === 'keys' ? 'selected' : ''}>&#128273; Software Keys</option>
        <option value="applicense" ${keySub === 'applicense' ? 'selected' : ''}>&#128421;&#65039; App License</option>
      </select>
    </div>`;
  } else if (cm === 'renewals') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-renewals-sub" onchange="expCols=new Set();handleRenewalsSubChange()" style="margin-top:6px">
        <option value="renewals" ${renewalsSub === 'renewals' ? 'selected' : ''}>📋 Standard Renewals</option>
        <option value="special"  ${renewalsSub === 'special' ? 'selected' : ''}>🚗 Ctraac Renewals</option>
      </select>
    </div>`;
  } else if (cm === 'library') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-library-sub" onchange="expCols=new Set();rExportPage()" style="margin-top:6px">
        <option value="sim"           ${librarySub === 'sim' ? 'selected' : ''}>📱 SIM Library</option>
        <option value="completedworks" ${librarySub === 'completedworks' ? 'selected' : ''}>🗂️ Works Library</option>
      </select>
    </div>`;
  } else if (cm === 'project') {
    subSelectorHtml = `<div class="fgrp" style="margin-bottom:15px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Data Source</label>
      <select id="exp-project-sub" onchange="expCols=new Set();rExportPage()" style="margin-top:6px">
        <option value="projects"  ${projectSub === 'projects' ? 'selected' : ''}>🚀 Projects</option>
        <option value="followups" ${projectSub === 'followups' ? 'selected' : ''}>📌 Follow Ups</option>
      </select>
    </div>`;
  }
  const subSlotEl = document.getElementById('exp-sub-selector');
  if (subSlotEl) subSlotEl.innerHTML = subSelectorHtml;

  const cols = MOD_COLS[colKey] || [];
  if (expCols.size === 0) cols.forEach(c => expCols.add(c.k));

  document.getElementById('exp-cols').innerHTML = cols.map(c => `
    <div class="col-card ${expCols.has(c.k) ? 'active' : ''}" onclick="toggleExpCol('${c.k}')">
      <div class="sel-box ${expCols.has(c.k) ? 'checked' : ''}"></div>
      <span style="font-size:.75rem;font-weight:500">${c.l}</span>
    </div>
  `).join('');

  const scope = document.getElementById('exp-scope').value;
  const data = getExportData(scope);
  const activeCols = cols.filter(c => expCols.has(c.k));

  let html = `<thead><tr>
    <th style="width:36px;text-align:center"><div class="sel-box ${selIds.size && selIds.size >= data.length ? 'checked' : ''}" onclick="toggleSel('all')" style="margin:auto"></div></th>
    <th style="width:32px;color:var(--muted);font-size:.65rem">#</th>`;
  html += activeCols.map(c => `<th class="sortable ${expSort.k === c.k ? expSort.d : ''}" onclick="setExpSort('${c.k}')">${c.l}</th>`).join('') + `</tr></thead><tbody>`;

  html += data.slice(0, 50).map((row, idx) => `
    <tr class="${selIds.has(row.id) ? 'row-selected' : ''}">
      <td style="text-align:center"><div class="sel-box ${selIds.has(row.id) ? 'checked' : ''}" onclick="toggleSel('${row.id}')" style="margin:auto"></div></td>
      <td style="font-family:var(--mono);font-size:.65rem;color:var(--muted)">${idx + 1}</td>
      ${activeCols.map(c => `<td>${row[c.k] !== undefined && row[c.k] !== null && row[c.k] !== '' ? row[c.k] : '—'}</td>`).join('')}
    </tr>
  `).join('');

  if (!data.length) html += `<tr><td colspan="${activeCols.length + 2}" style="text-align:center;padding:40px;color:var(--muted)">No records found</td></tr>`;
  html += `</tbody>`;
  document.getElementById('exp-preview-tb').innerHTML = html;
}

function toggleExpCol(k) {
  if (expCols.has(k)) expCols.delete(k);
  else expCols.add(k);
  rExportPage();
}

function setExpSort(k) {
  if (expSort.k === k) expSort.d = expSort.d === 'asc' ? 'desc' : 'asc';
  else { expSort.k = k; expSort.d = 'asc'; }
  rExportPage();
}

function triggerCustomExport(fmt) {
  const scope = document.getElementById('exp-scope').value;
  const data = getExportData(scope);
  const telecomSub = cm === 'telecom' ? (document.getElementById('exp-telecom-sub')?.value || 'sim') : null;
  const archSub = cm === 'archive' ? (document.getElementById('exp-archive-sub')?.value || 'dis') : null;
  const purchSub = cm === 'purchase' ? (document.getElementById('exp-purchase-sub')?.value || 'pr') : null;
  const keySub2 = cm === 'key' ? (document.getElementById('exp-key-sub')?.value || 'keys') : null;
  const renewalsSub = cm === 'renewals' ? (document.getElementById('exp-renewals-sub')?.value || 'renewals') : null;
  const librarySub = cm === 'library' ? (document.getElementById('exp-library-sub')?.value || 'sim') : null;
  const projectSub = cm === 'project' ? (document.getElementById('exp-project-sub')?.value || 'projects') : null;
  const colKey = cm === 'telecom' ? (telecomSub === 'bb' ? 'telecom_bb' : 'telecom_sim')
    : cm === 'archive' ? ('archive_' + (archSub || 'dis'))
      : cm === 'purchase' ? ('purchase_' + (purchSub || 'pr'))
        : cm === 'key' ? (keySub2 === 'applicense' ? 'key_applicense' : 'key')
          : cm === 'renewals' ? (renewalsSub === 'special' ? 'renewals_special' : 'renewals')
            : cm === 'library' ? (librarySub === 'completedworks' ? 'library_completedworks' : 'library_sim_library')
              : cm === 'project' ? (projectSub === 'followups' ? 'project_followups' : 'project')
                : cm;
  const cols = (MOD_COLS[colKey] || MOD_COLS[cm] || []).filter(c => expCols.has(c.k));

  if (fmt === 'csv') {
    let csv = '\uFEFF' + cols.map(c => `"${c.l}"`).join(',') + '\n';
    data.forEach(row => {
      csv += cols.map(c => `"${String(row[c.k] || '').replace(/"/g, '""')}"`).join(',') + '\n';
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cm}_export_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  } else {
    const now = new Date().toLocaleString();
    const by = cu?.name || 'System';
    const mNameMap = { stock: 'Osiris', asset: 'AssetCare', key: 'KeyVault', quote: 'Quotes', purchase: 'Purchase', sim: 'SIM Mgmt', telecom: 'Telecom', work: 'Work Mgmt', device: 'Devices', bb: 'Broadband', renewals: 'Renewals', support: 'Technical Support', task: 'Task Management', archive: 'Archive', library: 'Info Library', project: 'Projects' };
    const archSubNamesTr = { dis: 'Dismantling Items', td: 'Tape Drive', hd: 'Hard Disk', misc: 'Misc Items' };
    const mName = (mNameMap[cm] || cm.toUpperCase())
      + (cm === 'archive' && archSub ? ' — ' + archSubNamesTr[archSub] : '')
      + (cm === 'purchase' && purchSub ? (purchSub === 'card' ? ' — Card Purchase' : ' — Purchase Requests') : '')
      + (cm === 'renewals' && renewalsSub === 'special' ? ' — Ctraac Renewals' : '')
      + (cm === 'library' ? (librarySub === 'completedworks' ? ' — Works Library' : ' — SIM Library') : '')
      + (cm === 'project' ? (projectSub === 'followups' ? ' — Follow Ups' : ' — Projects') : '');
    const body = `
      <h3>${mName} Export Report (${data.length} records)</h3>
      <table>
        <thead><tr>${cols.map(c => `<th>${c.l}</th>`).join('')}</tr></thead>
        <tbody>${data.map(row => `<tr>${cols.map(c => `<td>${row[c.k] || '—'}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    `;
    pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Export Report</title><style>${getPrintCSS()}</style></head><body>
    ${getPrintWatermark()}
    ${getPrintHeader(mName + ' — Export Report', now, by, 'Records: ' + data.length)}
    ${body}
    ${getPrintFooter(now, by)}
    </body></html>`);
  }
}

// ── Digital Clock ─────────────────────────────────────────────
function _tickClock() {
  const el = document.getElementById('digi-clock-time');
  const dl = document.getElementById('digi-clock-date');
  if (!el) return;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  el.textContent = `${hh}:${mm}:${ss}`;
  if (dl) { const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; dl.textContent = `${days[now.getDay()]} ${String(now.getDate()).padStart(2, '0')} ${months[now.getMonth()]} ${now.getFullYear()}`; }
}
function startClock() { _tickClock(); setInterval(_tickClock, 1000); }

// ── Reminder Browser Notifications ───────────────────────────
const _firedReminders = new Set(JSON.parse(sessionStorage.getItem('_firedRems') || '[]'));
function _saveFiredRems() { try { sessionStorage.setItem('_firedRems', JSON.stringify([..._firedReminders])); } catch { } }
function requestNotifPerm() {
  if ('Notification' in window && Notification.permission === 'default')
    Notification.requestPermission();
}
function checkReminderNotifs() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date();
  const todayStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const nowTime = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  (db.supReminders || []).forEach(r => {
    if (r.done || _firedReminders.has(r.id) || !r.remindAt || !r.remindTime) return;
    if (r.remindAt !== todayStr || r.remindTime.slice(0, 5) !== nowTime) return;
    _firedReminders.add(r.id); _saveFiredRems();
    const priLabel = { low: 'Low Priority', medium: 'Medium Priority', high: 'High Priority' }[r.priority] || r.priority;
    const bodyLines = [];
    if (r.notes) bodyLines.push(r.notes);
    bodyLines.push(priLabel + (r.ticketRef ? ' · Ref: ' + r.ticketRef : ''));
    if (r.asgn) bodyLines.push('Assigned to: ' + r.asgn);
    const n = new Notification('🔔 Reminder: ' + r.title, { body: bodyLines.join('\n'), icon: '/favicon.ico', tag: r.id, requireInteraction: true });
    n.onclick = () => { window.focus(); navTo('supreminder', 'support'); n.close(); };
  });
}
function startReminderPoller() {
  requestNotifPerm();
  checkReminderNotifs();
  setInterval(checkReminderNotifs, 60000);
}

// ── Helpers ───────────────────────────────────────────────────
function kpi(label, val, sub, color) { return `<div class="kpi"><div class="k-glow" style="background:${color}"></div><div class="k-label">${label}</div><div class="k-val" style="color:${color}">${val}</div><div class="k-sub">${sub}</div></div>`; }
function fd(ts) { if (!ts) return '—'; const d = new Date(ts); return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + '<br><span style="font-size:.63rem;opacity:.7">' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + '</span>'; }
function ta(ts) { const d = Date.now() - ts; if (d < 60000) return 'just now'; if (d < 3600000) return Math.floor(d / 60000) + 'm ago'; if (d < 86400000) return Math.floor(d / 3600000) + 'h ago'; return Math.floor(d / 86400000) + 'd ago'; }
function oM(id) { document.getElementById(id).classList.add('open'); }
function cM(id) { document.getElementById(id).classList.remove('open'); }

// ── Permission helpers ────────────────────────────────────────
function hasPerm(mod, action) {
  if (!cu) return false;
  if (cu.admin) return true;
  if (!(cu.modules || []).includes(mod)) return false;
  const p = (cu.permissions || []).find(x => x.module === mod);
  if (!p) return (action === 'can_view' || action === 'can_create' || action === 'can_edit' || action === 'can_export');
  return !!p[action];
}
function applyPermUI() {
  if (!cu || cu.admin) return;
  const mod = cm;
  if (!mod) return;
  const ce = hasPerm(mod, 'can_edit');
  const cd = hasPerm(mod, 'can_delete');
  const cc = hasPerm(mod, 'can_create');
  const cx = hasPerm(mod, 'can_export');
  const ca = hasPerm(mod, 'can_approve');
  const page = document.querySelector('.page.active');
  if (!page) return;
  page.querySelectorAll('[onclick]').forEach(el => {
    const oc = el.getAttribute('onclick') || '';
    // edit buttons: editXxx(, openEditXxx(, status-change actions
    if (/^(edit[A-Z]|openEdit[A-Z]|openTaskAction\(|quickStatus[A-Z]|toggleReminder[A-Z])/.test(oc)) { el.style.display = ce ? '' : 'none'; return; }
    // delete buttons: delXxx(, deleteXxx(
    if (/^(del[A-Z]|delete[A-Z])/.test(oc)) { el.style.display = cd ? '' : 'none'; return; }
    // create buttons in table rows: openAddSvc(, openAddTask(, openAddPermit(, openMov(
    if (/^(openAddSvc|openAddTask|openAddPermit|openAddReminder\(|openMov\()/.test(oc)) { el.style.display = cc ? '' : 'none'; return; }
    // approve/reject: updReq(
    if (/^updReq\(/.test(oc)) { el.style.display = ca ? '' : 'none'; return; }
    // print/export buttons
    if (/^(printRep|printSimAssign|printSimUtils)\(/.test(oc)) { el.style.display = cx ? '' : 'none'; return; }
  });
  // Header "Add / New" buttons (in .sh/.ml toolbars)
  page.querySelectorAll('.sh button,.ml button,.tw-hdr button').forEach(el => {
    const oc = el.getAttribute('onclick') || '';
    if (/openAdd|openNew|openIssue|issueNew/.test(oc)) el.style.display = cc ? '' : 'none';
    if (/printRep/.test(oc)) el.style.display = cx ? '' : 'none';
  });
  // Export Center sidebar nav item
  document.querySelectorAll('[data-p="export"]').forEach(el => {
    el.style.display = cx ? '' : 'none';
  });
}

function toast(msg, type = 'info') { const t = document.createElement('div'); t.className = 'toast'; const ic = { success: '✅', error: '❌', info: 'ℹ️' }; const cl = { success: 'var(--green)', error: 'var(--red)', info: 'var(--accent)' }; t.innerHTML = `<span style="color:${cl[type]}">${ic[type]}</span><span>${msg}</span>`; document.getElementById('toasts').appendChild(t); setTimeout(() => { t.classList.add('rem'); setTimeout(() => t.remove(), 250); }, 2800); }
function sBadge(i) { if (i.qty === 0) return '<span class="badge bout">⛔ Out</span>'; if (i.qty <= i.min) return '<span class="badge blow">⚠️ Low</span>'; return '<span class="badge bok">✅ OK</span>'; }
function asBadge(s) { if (s === 'active') return '<span class="badge bok">✅ Active</span>'; if (s === 'under_maintenance') return '<span class="badge blow">🔧 Maintenance</span>'; if (s === 'retired') return '<span class="badge bpur">📦 Retired</span>'; return '<span class="badge bout">🗑️ Disposed</span>'; }
function svBadge(s) { if (s === 'open') return '<span class="badge bout">🔴 Open</span>'; if (s === 'in_progress') return '<span class="badge blow">🟡 In Progress</span>'; if (s === 'completed') return '<span class="badge bok">🟢 Completed</span>'; return '<span class="badge" style="color:var(--muted);border-color:var(--dim)">⚫ Cancelled</span>'; }
function prBadge(p) { if (p === 'critical') return '<span class="badge bout">🚨 CRITICAL</span>'; if (p === 'high') return '<span class="badge bout">🔴 HIGH</span>'; if (p === 'medium') return '<span class="badge blow">🟡 MEDIUM</span>'; return '<span class="badge bok">🟢 LOW</span>'; }
function updBadges() {
  // Work badge — overdue or due within 2 days
  const wb = document.getElementById('wb'); const wrunb = document.getElementById('wrunb');
  if (wb || wrunb) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const overdue = (db.workOrders || []).filter(w => w.status !== 'Closed' && w.ddue && new Date(w.ddue) < today);
    const running = (db.workOrders || []).filter(w => w.status === 'Running');
    if (wb) { if (overdue.length > 0) { wb.textContent = overdue.length; wb.style.display = ''; } else wb.style.display = 'none'; }
    if (wrunb) { if (running.length > 0) { wrunb.textContent = running.length; wrunb.style.display = ''; } else wrunb.style.display = 'none'; }
  }
  const ab = document.getElementById('ab'); if (ab) { const n = db.items.filter(i => i.qty <= i.min).length; n > 0 ? (ab.textContent = n, ab.style.display = '') : ab.style.display = 'none'; }
  const rb = document.getElementById('rb'); if (rb) { const n = db.requests.filter(r => r.status === 'pending').length; n > 0 ? (rb.textContent = n, rb.style.display = '') : rb.style.display = 'none'; }
  const sb = document.getElementById('sb'); if (sb) { const n = db.svcRecs.filter(s => s.status === 'open' || s.status === 'in_progress').length; n > 0 ? (sb.textContent = n, sb.style.display = '') : sb.style.display = 'none'; }
  const supb = document.getElementById('supb'); if (supb) { const n = db.supportTickets.filter(t => t.status === 'open' || t.status === 'in_progress').length; n > 0 ? (supb.textContent = n, supb.style.display = '') : supb.style.display = 'none'; }
  const supremb = document.getElementById('supremb'); if (supremb) { const today = new Date(); today.setHours(0, 0, 0, 0); const n = (db.supReminders || []).filter(r => !r.done && new Date(r.remindAt) <= today).length; n > 0 ? (supremb.textContent = n, supremb.style.display = '') : supremb.style.display = 'none'; }
  const taskschb = document.getElementById('taskschb'); if (taskschb) { const n = (db.tasks || []).filter(t => t.status === 'pending' || t.status === 'in_progress').length; n > 0 ? (taskschb.textContent = n, taskschb.style.display = '') : taskschb.style.display = 'none'; }
  const taskpb = document.getElementById('taskpb'); if (taskpb) { const n = (db.tasks || []).filter(t => t.status === 'pending' || t.status === 'in_progress').length; n > 0 ? (taskpb.textContent = n, taskpb.style.display = '') : taskpb.style.display = 'none'; }
  const wperb = document.getElementById('wperb'); if (wperb) { const n = (db.workPermits || []).filter(p => p.status === 'Active').length; n > 0 ? (wperb.textContent = n, wperb.style.display = '') : wperb.style.display = 'none'; }
  const devmarkedb = document.getElementById('devmarkedb'); if (devmarkedb) { const n = (db.devices || []).filter(d => d.marked).length; n > 0 ? (devmarkedb.textContent = n, devmarkedb.style.display = '') : devmarkedb.style.display = 'none'; }
  const mfcb = document.getElementById('mfcb'); if (mfcb) { const n = (db.miscFollowCheck || []).filter(f => f.status === 'Pending' || f.status === 'In Progress').length; n > 0 ? (mfcb.textContent = n, mfcb.style.display = '') : mfcb.style.display = 'none'; }
}


// ══════════════════════════════════════════════════════════════
// MASTER DASHBOARD
// ══════════════════════════════════════════════════════════════

function rMasterDash() {
  if (!cu) return;
  const mods = cu.modules || [];
  loadUiSettings(cu.id);
  const aiSection = document.getElementById('master-ai-section');
  if (aiSection) aiSection.style.display = uiSettings['ai_assistant']?.enabled !== false ? '' : 'none';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().slice(0, 10);

  // Update refresh time
  const rtEl = document.getElementById('master-last-refresh');
  if (rtEl) rtEl.textContent = 'Updated ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // ── Build module data ──────────────────────────────────────
  const modDefs = [
    {
      id: 'stock', label: 'Osiris', icon: '📦', color: '#3b82f6',
      visible: (mods.includes('stock') || cu.admin) && (uiSettings['stock']?.visible !== false),
      render() {
        const items = db.items, lo = items.filter(i => i.qty > 0 && i.qty <= i.min).length, ou = items.filter(i => i.qty === 0).length;
        const val = items.reduce((s, i) => s + i.qty * (i.cost || 0), 0);
        const pr = db.requests.filter(r => r.status === 'pending').length;
        const alerts = [];
        if (ou > 0) alerts.push({ label: `${ou} Out of Stock`, cls: 'bout', icon: '⛔' });
        if (lo > 0) alerts.push({ label: `${lo} Low Stock`, cls: 'blow', icon: '⚠️' });
        if (pr > 0) alerts.push({ label: `${pr} Pending Requests`, cls: 'binfo', icon: '📋' });
        return {
          kpis: [
            { val: items.length, lbl: 'Items', color: '#3b82f6' },
            { val: lo + ou, lbl: 'Need Action', color: '#ef4444' },
            { val: pr, lbl: 'Requests', color: '#a855f7' },
            { val: 'QAR ' + val.toFixed(0), lbl: 'Value', color: '#22c55e' },
          ],
          alerts,
          links: [{ label: 'Dashboard', p: 'dashboard', m: 'stock' }, { label: 'Inventory', p: 'inventory', m: 'stock' }, { label: 'Requests', p: 'requests', m: 'stock' }, { label: 'Movements', p: 'movements', m: 'stock' }]
        };
      }
    },
    {
      id: 'asset', label: 'AssetCare', icon: '🔧', color: '#14b8a6',
      visible: mods.includes('asset') || cu.admin,
      render() {
        const assets = db.assets, svcs = db.svcRecs;
        const act = assets.filter(a => a.status === 'active').length;
        const mt = assets.filter(a => a.status === 'under_maintenance').length;
        const op = svcs.filter(s => s.status === 'open' || s.status === 'in_progress').length;
        const due = assets.filter(a => a.nsvc && new Date(a.nsvc) <= new Date(today.getTime() + 7 * 864e5)).length;
        const alerts = [];
        if (op > 0) alerts.push({ label: `${op} Open Tickets`, cls: 'bout', icon: '🔴' });
        if (due > 0) alerts.push({ label: `${due} Service Due`, cls: 'blow', icon: '⚠️' });
        return {
          kpis: [
            { val: assets.length, lbl: 'Total Assets', color: '#3b82f6' },
            { val: act, lbl: 'Active', color: '#22c55e' },
            { val: mt, lbl: 'Maintenance', color: '#f59e0b' },
            { val: op, lbl: 'Open Tickets', color: '#ef4444' },
          ],
          alerts,
          links: [{ label: 'Assets', p: 'assets', m: 'asset' }, { label: 'Service', p: 'service', m: 'asset' }, { label: 'Dashboard', p: 'adash', m: 'asset' }]
        };
      }
    },
    {
      id: 'key', label: 'KeyVault', icon: '🔑', color: '#a855f7',
      visible: mods.includes('key') || cu.admin,
      render() {
        const keys = db.softwareKeys || [];
        const active = keys.filter(k => k.status === 'active').length;
        const expired = keys.filter(k => k.status === 'expired').length;
        const soon = keys.filter(k => k.edate && new Date(k.edate) > today && new Date(k.edate) <= new Date(today.getTime() + 30 * 864e5)).length;
        const alerts = [];
        if (expired > 0) alerts.push({ label: `${expired} Expired Keys`, cls: 'bout', icon: '❌' });
        if (soon > 0) alerts.push({ label: `${soon} Expiring Soon`, cls: 'blow', icon: '⚠️' });
        return {
          kpis: [
            { val: keys.length, lbl: 'Total Keys', color: '#a855f7' },
            { val: active, lbl: 'Active', color: '#22c55e' },
            { val: expired, lbl: 'Expired', color: '#ef4444' },
            { val: soon, lbl: 'Expiring 30d', color: '#f59e0b' },
          ],
          alerts,
          links: [{ label: 'Keys', p: 'keys', m: 'key' }, { label: 'Apps', p: 'apps', m: 'key' }, { label: 'Dashboard', p: 'kdash', m: 'key' }]
        };
      }
    },
    {
      id: 'quote', label: 'Quotations', icon: '📄', color: '#f59e0b',
      visible: mods.includes('quote') || cu.admin,
      render() {
        const quotes = db.quotations || [];
        const pending = quotes.filter(q => q.postat === 'Pending').length;
        const approved = quotes.filter(q => q.postat === 'Approved').length;
        const issued = quotes.filter(q => q.postat === 'Issued').length;
        const pf = quotes.filter(q => q.fdoc === 'Pending').length;
        const alerts = [];
        if (pending > 0) alerts.push({ label: `${pending} PO Pending`, cls: 'blow', icon: '⏳' });
        if (pf > 0) alerts.push({ label: `${pf} Finance Pending`, cls: 'binfo', icon: '📋' });
        return {
          kpis: [
            { val: quotes.length, lbl: 'Total Quotes', color: '#f59e0b' },
            { val: pending, lbl: 'PO Pending', color: '#f59e0b' },
            { val: approved, lbl: 'Approved', color: '#22c55e' },
            { val: issued, lbl: 'Issued', color: '#3b82f6' },
          ],
          alerts,
          links: [{ label: 'All Quotes', p: 'quotes', m: 'quote' }, { label: 'Dashboard', p: 'qdash', m: 'quote' }]
        };
      }
    },
    {
      id: 'purchase', label: 'Purchase', icon: '🛒', color: '#f97316',
      visible: mods.includes('purchase') || cu.admin,
      render() {
        const prs = db.purchaseReqs || [];
        const draft = prs.filter(p => p.status === 'Draft').length;
        const pending = prs.filter(p => p.status === 'Pending Approval').length;
        const approved = prs.filter(p => p.status === 'Approved').length;
        const overdue = prs.filter(p => ['Draft', 'Pending Approval'].includes(p.status) && p.rdate && (Date.now() - new Date(p.rdate).getTime()) > 2 * 864e5).length;
        const alerts = [];
        if (overdue > 0) alerts.push({ label: `${overdue} Overdue PRs`, cls: 'bout', icon: '🔴' });
        if (pending > 0) alerts.push({ label: `${pending} Awaiting Approval`, cls: 'blow', icon: '⏳' });
        return {
          kpis: [
            { val: prs.length, lbl: 'Total PRs', color: '#f97316' },
            { val: draft, lbl: 'Draft', color: '#64748b' },
            { val: pending, lbl: 'Pending', color: '#f59e0b' },
            { val: approved, lbl: 'Approved', color: '#22c55e' },
          ],
          alerts,
          links: [{ label: 'All PRs', p: 'prlist', m: 'purchase' }, { label: 'Dashboard', p: 'pdash', m: 'purchase' }]
        };
      }
    },
    {
      id: 'telecom', label: 'Telecom', icon: '📡', color: '#06b6d4',
      visible: mods.includes('telecom') || mods.includes('sim') || mods.includes('bb') || cu.admin,
      render() {
        const sims = db.simCards || [];
        const active = sims.filter(s => s.status === 'Active').length;
        const park = sims.filter(s => s.status === 'Parking').length;
        const term = sims.filter(s => s.status === 'Terminated').length;
        const reissue = sims.filter(s => s.status === 'Re issue').length;
        const alerts = [];
        if (park > 0) alerts.push({ label: `${park} Parking`, cls: 'blow', icon: '⏸️' });
        return {
          kpis: [
            { val: sims.length, lbl: 'Total SIMs', color: '#06b6d4' },
            { val: active, lbl: 'Active', color: '#22c55e' },
            { val: park, lbl: 'Parking', color: '#f59e0b' },
            { val: term, lbl: 'Terminated', color: '#ef4444' },
          ],
          alerts,
          links: [{ label: 'All SIMs', p: 'simall', m: 'telecom' }, { label: 'Active', p: 'simlist', m: 'telecom' }, { label: 'Dashboard', p: 'simdash', m: 'telecom' }]
        };
      }
    },
    {
      id: 'work', label: 'Work Mgmt', icon: '🔨', color: '#fb923c',
      visible: (mods.includes('work') || cu.admin) && (uiSettings['work']?.visible !== false),
      render() {
        const works = db.workOrders || [];
        const running = works.filter(w => w.status === 'Running').length;
        const susp = works.filter(w => w.status === 'Suspend').length;
        const closed = works.filter(w => w.status === 'Closed').length;
        const overdue = works.filter(w => w.status !== 'Closed' && w.ddue && new Date(w.ddue) < today).length;
        const schedToday = works.filter(w => w.sched && w.sched.slice(0, 10) === todayStr && w.status !== 'Closed').length;
        const alerts = [];
        if (overdue > 0) alerts.push({ label: `${overdue} Overdue`, cls: 'bout', icon: '🔴' });
        if (schedToday > 0) alerts.push({ label: `${schedToday} Scheduled Today`, cls: 'blow', icon: '📅' });
        return {
          kpis: [
            { val: works.length, lbl: 'Total Orders', color: '#fb923c' },
            { val: running, lbl: 'Running', color: '#22c55e' },
            { val: susp, lbl: 'Suspended', color: '#f59e0b' },
            { val: overdue, lbl: 'Overdue', color: '#ef4444' },
          ],
          alerts,
          links: [{ label: 'Running', p: 'wrunning', m: 'work' }, { label: 'Suspended', p: 'wsuspend', m: 'work' }, { label: 'Dashboard', p: 'wdash', m: 'work' }]
        };
      }
    },
    {
      id: 'device', label: 'Devices', icon: '💻', color: '#3b82f6',
      visible: (mods.includes('device') || cu.admin) && (uiSettings['device']?.visible !== false),
      render() {
        const devs = db.devices || [];
        const active = devs.filter(d => d.status === 'Active').length;
        const maint = devs.filter(d => d.status === 'Maintenance').length;
        const pc = devs.filter(d => d.type === 'PC' || d.type === 'Laptop').length;
        const net = devs.filter(d => d.type === 'Network Device').length;
        const alerts = [];
        if (maint > 0) alerts.push({ label: `${maint} in Maintenance`, cls: 'blow', icon: '🔧' });
        return {
          kpis: [
            { val: devs.length, lbl: 'Total Devices', color: '#3b82f6' },
            { val: pc, lbl: 'PCs/Laptops', color: '#14b8a6' },
            { val: net, lbl: 'Network', color: '#a855f7' },
            { val: maint, lbl: 'Maintenance', color: '#f59e0b' },
          ],
          alerts,
          links: [{ label: 'All Devices', p: 'devlist', m: 'device' }, { label: 'Reports', p: 'devreps', m: 'device' }, { label: 'Dashboard', p: 'devdash', m: 'device' }]
        };
      }
    },
    {
      id: 'renewals', label: 'Renewals', icon: '🔄', color: '#f43f5e',
      visible: (mods.includes('renewals') || cu.admin) && (uiSettings['renewals']?.visible !== false),
      render() {
        const rens = db.renewals || [];
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const pending = rens.filter(r => r.status === 'Pending');
        const expired = rens.filter(r => r.status === 'Expired' || (r.ddate && new Date(r.ddate) < today && r.status === 'Pending'));
        const due45 = pending.filter(r => { if (!r.ddate) return false; const d = Math.ceil((new Date(r.ddate) - today) / (864e5)); return d >= 0 && d <= 45; });
        const totalCost = pending.reduce((s, r) => s + r.cost, 0);
        const alerts = [];
        if (due45.length > 0) alerts.push({ label: `${due45.length} Due in 45 Days`, cls: 'bout', icon: '⚠️' });
        if (expired.length > 0) alerts.push({ label: `${expired.length} Expired`, cls: 'bout', icon: '🔴' });
        return {
          kpis: [
            { val: rens.length, lbl: 'Total', color: '#f43f5e' },
            { val: pending.length, lbl: 'Pending', color: '#f59e0b' },
            { val: due45.length, lbl: 'Due ≤45 Days', color: 'var(--red)' },
            { val: 'QAR ' + totalCost.toFixed(0), lbl: 'Annual Cost', color: '#a855f7' },
          ],
          alerts,
          links: [{ label: 'Pending', p: 'renpending', m: 'renewals' }, { label: 'All Renewals', p: 'renall', m: 'renewals' }, { label: 'Dashboard', p: 'rendash', m: 'renewals' }]
        };
      }
    },
    {
      id: 'bb-sub', label: 'Broadband', icon: '🌐', color: '#0ea5e9',
      visible: mods.includes('telecom') || mods.includes('bb') || mods.includes('sim') || cu.admin,
      render() {
        const bbs = db.bbConns || [];
        const active = bbs.filter(b => b.status === 'Active').length;
        const suspended = bbs.filter(b => b.status === 'Suspended').length;
        const expiring = bbs.filter(b => b.cend && b.status === 'Active' && daysLeft(b.cend) <= 30 && daysLeft(b.cend) >= 0).length;
        const totalCost = bbs.reduce((s, b) => s + b.cost, 0);
        const alerts = [];
        if (expiring > 0) alerts.push({ label: `${expiring} Contracts Expiring`, cls: 'blow', icon: '⏰' });
        if (suspended > 0) alerts.push({ label: `${suspended} Suspended`, cls: 'bout', icon: '⏸️' });
        return {
          kpis: [
            { val: bbs.length, lbl: 'Total Connections', color: '#0ea5e9' },
            { val: active, lbl: 'Active', color: '#22c55e' },
            { val: expiring, lbl: 'Expiring 30d', color: '#f59e0b' },
            { val: 'QAR ' + totalCost.toFixed(0), lbl: 'Monthly Cost', color: '#a855f7' },
          ],
          alerts,
          links: [{ label: 'All Connections', p: 'bblist', m: 'telecom' }, { label: 'Active', p: 'bbactive', m: 'telecom' }, { label: 'Dashboard', p: 'bbdash', m: 'telecom' }]
        };
      }
    },
    {
      id: 'support', label: 'Support', icon: '🛠️', color: '#14b8a6',
      visible: (mods.includes('support') || cu.admin) && (uiSettings['support']?.visible !== false),
      render() {
        const tix = db.supportTickets || [];
        const open = tix.filter(t => t.status === 'open' || t.status === 'in_progress').length;
        const high = tix.filter(t => t.pri === 'high' || t.pri === 'critical').length;
        const closed = tix.filter(t => t.status === 'resolved' || t.status === 'closed').length;
        const alerts = [];
        if (open > 0) alerts.push({ label: `${open} Open Tickets`, cls: 'bout', icon: '🎫' });
        if (high > 0) alerts.push({ label: `${high} High Priority`, cls: 'blow', icon: '🔥' });
        return {
          kpis: [
            { val: tix.length, lbl: 'Total Tickets', color: '#14b8a6' },
            { val: open, lbl: 'Open', color: '#ef4444' },
            { val: high, lbl: 'High Pri', color: '#f59e0b' },
            { val: closed, lbl: 'Resolved', color: '#22c55e' },
          ],
          alerts,
          links: [{ label: 'All Tickets', p: 'suptickets', m: 'support' }, { label: 'Reports', p: 'supreps', m: 'support' }, { label: 'Dashboard', p: 'supdash', m: 'support' }]
        };
      }
    },
    {
      id: 'task', label: 'Task Mgmt', icon: '📋', color: '#8b5cf6',
      visible: (mods.includes('task') || cu.admin) && (uiSettings['task']?.visible !== false),
      render() {
        const tasks = db.tasks || [];
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const active = tasks.filter(t => t.status === 'pending' || t.status === 'in_progress').length;
        const done = tasks.filter(t => t.status === 'completed').length;
        const overdue = tasks.filter(t => (t.status === 'pending' || t.status === 'in_progress') && t.due && new Date(t.due) < today).length;
        const daily = tasks.filter(t => t.ttype === 'daily').length;
        const alerts = [];
        if (overdue > 0) alerts.push({ label: `${overdue} Overdue Tasks`, cls: 'bout', icon: '🔴' });
        return {
          kpis: [
            { val: tasks.length, lbl: 'Total Tasks', color: '#8b5cf6' },
            { val: active, lbl: 'Active', color: '#3b82f6' },
            { val: done, lbl: 'Completed', color: '#22c55e' },
            { val: overdue, lbl: 'Overdue', color: '#ef4444' },
          ],
          alerts,
          links: [{ label: 'Scheduler', p: 'taskscheduler', m: 'task' }, { label: 'Pending', p: 'taskpending', m: 'task' }, { label: 'Dashboard', p: 'taskdash', m: 'task' }]
        };
      }
    },
    {
      id: 'misc', label: 'Miscellaneous', icon: '📁', color: '#94a3b8',
      visible: (mods.includes('archive') || cu.admin) && (uiSettings['misc']?.visible !== false),
      render() {
        const items = db.miscItems || [];
        const cards = db.cards || [];
        const today = new Date();
        const active = items.filter(i => i.status === 'active').length;
        const high = items.filter(i => i.pri === 'high' && i.status === 'active').length;
        const activeCards = cards.filter(c => c.status === 'active').length;
        const expiring = cards.filter(c => {
          if (c.status !== 'active' || !c.expM || !c.expY) return false;
          const exp = new Date(c.expY, c.expM - 1, 1);
          const diff = (exp - today) / (1000 * 60 * 60 * 24 * 30);
          return diff >= 0 && diff <= 3;
        }).length;
        const alerts = [];
        if (high > 0) alerts.push({ label: `${high} High Priority Items`, cls: 'blow', icon: '⚠️' });
        if (expiring > 0) alerts.push({ label: `${expiring} Cards Expiring Soon`, cls: 'blow', icon: '💳' });
        return {
          kpis: [
            { val: items.length, lbl: 'Misc Items', color: '#94a3b8' },
            { val: active, lbl: 'Active Items', color: '#22c55e' },
            { val: activeCards, lbl: 'Active Cards', color: '#3b82f6' },
            { val: expiring, lbl: 'Cards Expiring', color: '#ef4444' },
          ],
          alerts,
          links: [{ label: 'All Items', p: 'misclist', m: 'archive' }, { label: 'Card Purchase', p: 'cardpurchase', m: 'purchase' }, { label: 'Dashboard', p: 'archdash', m: 'archive' }]
        };
      }
    },
    {
      id: 'library', label: 'Info Library', icon: '📚', color: '#8b5cf6',
      visible: (mods.includes('library') || cu.admin) && (uiSettings['library']?.visible !== false),
      render() {
        const libItems = (db && db.libraryItems) || [];
        const simLib = libItems.filter(l => !l.type || l.type === 'sim').length;
        const devLib = libItems.filter(l => l.type === 'device').length;
        return {
          kpis: [
            { val: libItems.length, lbl: 'Records', color: '#8b5cf6' },
            { val: simLib, lbl: 'SIM Lib', color: '#06b6d4' },
            { val: devLib, lbl: 'Device Lib', color: '#3b82f6' },
            { val: '✓', lbl: 'Active', color: '#22c55e' },
          ],
          alerts: [],
          links: [{ label: 'SIM Library', p: 'libsimlibrary', m: 'library' }, { label: 'Dashboard', p: 'libdash', m: 'library' }]
        };
      }
    },
    {
      id: 'archive', label: 'Archive', icon: '🗂️', color: '#16a34a',
      visible: (mods.includes('archive') || cu.admin) && (uiSettings['archive']?.visible !== false),
      render() {
        const dismantling = (db && db.dismantlingItems) || [];
        const tapeDrives = (db && db.tapeDrives) || [];
        const hardDisks = (db && db.hardDisks) || [];
        const total = dismantling.length + tapeDrives.length + hardDisks.length;
        return {
          kpis: [
            { val: total, lbl: 'Total Items', color: '#16a34a' },
            { val: dismantling.length, lbl: 'Dismantling', color: '#f59e0b' },
            { val: tapeDrives.length, lbl: 'Tape Drives', color: '#a855f7' },
            { val: hardDisks.length, lbl: 'Hard Disks', color: '#ef4444' },
          ],
          alerts: [],
          links: [{ label: 'Dismantling', p: 'dismantling', m: 'archive' }, { label: 'All Items', p: 'misclist', m: 'archive' }, { label: 'Dashboard', p: 'archdash', m: 'archive' }]
        };
      }
    },
    {
      id: 'project', label: 'Projects', icon: '🚀', color: '#0ea5e9',
      visible: (mods.includes('project') || cu.admin) && (uiSettings['project']?.visible !== false),
      render() {
        const projs = (db && db.projects) || [];
        const fus = (db && db.projectFollowups) || [];
        const onPaper = projs.filter(p => p.status === 'On Paper').length;
        const onGoing = projs.filter(p => p.status === 'On Going').length;
        const completed = projs.filter(p => p.status === 'Completed').length;
        const overdue = projs.filter(p => p.status !== 'Completed' && p.due && new Date(p.due) < today).length;
        const overdueFus = fus.filter(f => !f.done && f.fdate && new Date(f.fdate) < today).length;
        const alerts = [];
        if (overdue > 0) alerts.push({ label: `${overdue} Overdue Project${overdue !== 1 ? 's' : ''}`, cls: 'bout', icon: '⚠️' });
        if (overdueFus > 0) alerts.push({ label: `${overdueFus} Overdue Follow-Up${overdueFus !== 1 ? 's' : ''}`, cls: 'blow', icon: '📌' });
        return {
          kpis: [
            { val: projs.length, lbl: 'Total Projects', color: '#0ea5e9' },
            { val: onPaper, lbl: 'On Paper', color: '#f59e0b' },
            { val: onGoing, lbl: 'On Going', color: '#3b82f6' },
            { val: completed, lbl: 'Completed', color: '#22c55e' },
          ],
          alerts,
          links: [{ label: 'Kanban Board', p: 'projkanban', m: 'project' }, { label: 'On Paper', p: 'projpaper', m: 'project' }, { label: 'Dashboard', p: 'projdash', m: 'project' }]
        };
      }
    },
  ];

  // ── Build critical alerts ──────────────────────────────────
  const allAlerts = [];
  modDefs.filter(m => m.visible).forEach(m => {
    try {
      const d = m.render();
      (d.alerts || []).forEach(a => allAlerts.push({ ...a, module: m.label, modColor: m.color }));
    } catch (e) { }
  });

  const alertsWrap = document.getElementById('master-alerts-wrap');
  const alertsList = document.getElementById('master-alerts-list');
  if (allAlerts.length > 0) {
    alertsWrap.style.display = 'block';
    alertsList.innerHTML = allAlerts.map(a =>
      `<div style="display:flex;align-items:center;gap:5px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.25);border-radius:6px;padding:4px 9px;font-size:.7rem;font-weight:600">
        <span>${a.icon}</span>
        <span style="color:var(--red)">${a.label}</span>
        <span style="color:var(--muted);font-size:.62rem">— ${a.module}</span>
      </div>`
    ).join('');
  } else {
    alertsWrap.style.display = 'none';
  }

  // ── Build module cards ─────────────────────────────────────
  const grid = document.getElementById('master-grid');
  if (!grid) return;

  grid.innerHTML = modDefs.filter(m => m.visible).map(m => {
    let data;
    try { data = m.render(); } catch (e) { data = { kpis: [], alerts: [], links: [] }; }

    const kpisHtml = data.kpis.map(k =>
      `<div class="mod-kpi">
        <div class="mod-kpi-val" style="color:${k.color}">${k.val}</div>
        <div class="mod-kpi-lbl">${k.lbl}</div>
      </div>`
    ).join('');

    const alertsHtml = data.alerts.length
      ? data.alerts.map(a =>
        `<div class="mod-alert" style="background:rgba(239,68,68,.1);color:var(--red);border:1px solid rgba(239,68,68,.25)">
            ${a.icon} ${a.label}
          </div>`
      ).join('')
      : `<div class="mod-alert" style="background:rgba(34,197,94,.1);color:var(--green);border:1px solid rgba(34,197,94,.2)">✅ All Good</div>`;

    const linksHtml = data.links.map(l =>
      `<button class="btn bg bs" style="font-size:.68rem;padding:4px 9px" onclick="event.stopPropagation();gotoMod('${l.m}','${l.p}')">${l.label} →</button>`
    ).join('');

    const modId = m.id === 'bb-sub' ? 'telecom' : m.id;
    return `<div class="mod-card" onclick="gotoMod('${modId}')">
      <div class="mod-card-hdr">
        <div class="mod-card-ico" style="background:${m.color}22;color:${m.color}">${m.icon}</div>
        <div>
          <div class="mod-card-title">${m.label}</div>
          <div class="mod-card-sub">Module Overview</div>
        </div>
        <div style="margin-left:auto;width:10px;height:10px;border-radius:50%;background:${data.alerts.length ? 'var(--red)' : 'var(--green)'};box-shadow:0 0 6px ${data.alerts.length ? 'var(--red)' : 'var(--green)'}"></div>
      </div>
      <div class="mod-kpi-row">${kpisHtml}</div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px">${alertsHtml}</div>
      <div class="mod-card-footer">${linksHtml}</div>
    </div>`;
  }).join('');

  // ── Recent events feed ─────────────────────────────────────
  const actEl = document.getElementById('master-act-total');
  if (actEl) actEl.textContent = (db.activity || []).length;
  const sel = document.getElementById('dash-mod-filter');
  const mod = sel ? (sel.value || 'all') : 'all';
  renderModuleFeed('master-feed', mod);

  // ── System summary sidebar ─────────────────────────────────
  const sumEl = document.getElementById('master-summary');
  if (sumEl) {
    const totalUsers = USERS.length;
    const lockedUsers = USERS.filter(u => u.lockedUntil && new Date(u.lockedUntil) > new Date()).length;
    const totalAct = (db.activity || []).length;
    const todayAct = (db.activity || []).filter(a => a.created_at && a.created_at.slice(0, 10) === todayStr).length;
    const allWorkOrders = (db.workOrders || []).length;
    const allAssets = db.assets.length;
    const allItems = db.items.length;
    const allSIMs = (db.simCards || []).length;
    const rows = [
      { lbl: '👥 Total Users', val: totalUsers, sub: lockedUsers > 0 ? `${lockedUsers} locked` : null, subColor: 'var(--red)' },
      { lbl: '📦 Stock Items', val: allItems, sub: `${db.items.filter(i => i.qty === 0).length} out of stock`, subColor: 'var(--red)' },
      { lbl: '🖥️ Assets', val: allAssets, sub: `${db.assets.filter(a => a.status === 'under_maintenance').length} in maintenance`, subColor: 'var(--yellow)' },
      { lbl: '💻 Devices', val: (db.devices || []).length, sub: `${(db.devices || []).filter(d => d.status === 'Maintenance').length} in maintenance`, subColor: 'var(--yellow)' },
      { lbl: '📱 SIM Cards', val: allSIMs, sub: `${(db.simCards || []).filter(s => s.status === 'Active').length} active`, subColor: 'var(--cyan)' },
      { lbl: '🌐 Broadband', val: (db.bbConns || []).length, sub: `${(db.bbConns || []).filter(b => b.status === 'Active').length} active`, subColor: '#0ea5e9' },
      { lbl: '🔑 Software Keys', val: (db.softwareKeys || []).length, sub: `${(db.softwareKeys || []).filter(k => k.status === 'expired').length} expired`, subColor: 'var(--red)' },
      { lbl: '📄 Quotations', val: (db.quotations || []).length, sub: `${(db.quotations || []).filter(q => q.postat === 'Pending').length} pending PO`, subColor: '#f59e0b' },
      { lbl: '🛒 Purchase Requests', val: (db.purchaseReqs || []).length, sub: `${(db.purchaseReqs || []).filter(p => p.status === 'Pending Approval').length} awaiting approval`, subColor: '#f59e0b' },
      { lbl: '🔨 Work Orders', val: allWorkOrders, sub: `${(db.workOrders || []).filter(w => w.status === 'Running').length} running`, subColor: '#fb923c' },
      { lbl: '🔄 Renewals Due ≤45d', val: (() => { const today = new Date(); today.setHours(0, 0, 0, 0); return (db.renewals || []).filter(r => { if (r.status !== 'Pending') return false; const d = r.ddate ? Math.ceil((new Date(r.ddate) - today) / 864e5) : null; return d !== null && d <= 45; }).length; })(), sub: (() => { const today = new Date(); today.setHours(0, 0, 0, 0); const exp = (db.renewals || []).filter(r => r.status === 'Pending' && r.ddate && new Date(r.ddate) < today).length; return exp > 0 ? `${exp} overdue` : ''; })(), subColor: 'var(--red)' },
      { lbl: '📝 Activity Log', val: totalAct, sub: `${todayAct} today`, subColor: 'var(--green)' },
    ];
    sumEl.innerHTML = rows.map(r => `
      <div style="background:var(--card);border:1px solid var(--border);border-radius:8px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between">
        <div>
          <div style="font-size:.78rem;font-weight:500">${r.lbl}</div>
          ${r.sub ? `<div style="font-size:.63rem;color:${r.subColor};margin-top:2px">${r.sub}</div>` : ''}
        </div>
        <div style="font-size:1.4rem;font-weight:700;color:var(--text);letter-spacing:-1px">${r.val}</div>
      </div>`
    ).join('');
  }
}

// ── Stock Dashboard ────────────────────────────────────────────
function rDash() {
  const items = db.items, lo = items.filter(i => i.qty > 0 && i.qty <= i.min).length, ou = items.filter(i => i.qty === 0).length, val = items.reduce((s, i) => s + i.qty * (i.cost || 0), 0), pr = db.requests.filter(r => r.status === 'pending').length, ap = db.requests.filter(r => r.status === 'approved').length;
  document.getElementById('kg').innerHTML = kpi('Total Items', items.length, 'unique consumables', '#3b82f6') + kpi('Low Stock', lo, 'need reorder', '#f59e0b') + kpi('Out of Stock', ou, 'urgent', '#ef4444') + kpi('Pending Requests', pr, 'awaiting approval', '#a855f7') + kpi('Approved', ap, 'approved items', '#22c55e') + kpi('Stock Value', 'QAR ' + val.toFixed(2), 'total value', '#64748b');
  document.getElementById('ac').textContent = lo + ou;
  const alerts = items.filter(i => i.qty <= i.min);
  document.getElementById('atb').innerHTML = alerts.length ? alerts.map(i => `<tr><td><strong>${i.name}</strong></td><td><span class="badge binfo">${i.category}</span></td><td><strong style="font-family:var(--mono)">${i.qty}</strong></td><td style="font-family:var(--mono);color:var(--muted)">${i.min}</td><td>${sBadge(i)}</td></tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--muted)">✅ All items well-stocked</td></tr>';
  // Approved requests section
  const approved = db.requests.filter(r => r.status === 'approved').sort((a, b) => b.ts - a.ts);
  const apWrap = document.getElementById('dash-appr-wrap');
  if (apWrap) { apWrap.style.display = approved.length ? '' : 'none'; }
  const apCnt = document.getElementById('dash-appr-c'); if (apCnt) apCnt.textContent = approved.length;
  const apTb = document.getElementById('dash-appr-tb');
  if (apTb) apTb.innerHTML = approved.length ? approved.map(r => `<tr>
    <td><strong>${r.iname}</strong></td>
    <td><span class="badge binfo" style="font-size:.65rem">${db.items.find(i => i.id === r.iid)?.category || '—'}</span></td>
    <td style="font-family:var(--mono);font-weight:600;color:var(--green)">+${r.qty}</td>
    <td style="font-size:.75rem">${r.req || '—'}</td>
    <td style="font-size:.75rem;color:var(--muted)">${r.rby || '—'}</td>
    <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${new Date(r.ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
  </tr>`).join('') : '';
  rDashFeed();
}

// ── Inventory ──────────────────────────────────────────────────
function renderCatF() { const cats = [...new Set(db.items.map(i => i.category))].filter(Boolean); const w = document.getElementById('cf'); if (!w) return; w.innerHTML = `<span class="chip ${af === 'all' ? 'cs' : ''}" data-cat="all">All</span>` + cats.map(c => `<span class="chip ${af === c ? 'cs' : ''}" data-cat="${c}">${c}</span>`).join(''); w.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { af = c.dataset.cat; renderCatF(); rInv(); })); }
function rInv(s = '') { renderCatF(); let items = db.items; if (af !== 'all') items = items.filter(i => i.category === af); if (s) items = items.filter(i => i.name.toLowerCase().includes(s) || (i.sku || '').toLowerCase().includes(s)); document.getElementById('ic').textContent = items.length; const sm = Object.fromEntries(db.suppliers.map(x => [x.id, x.name])); document.getElementById('itb').innerHTML = items.length ? items.map(i => `<tr onclick="viewItem('${i.id}')" style="cursor:pointer"><td><strong>${i.name}</strong>${i.notes ? `<div style="font-size:.66rem;color:var(--muted)">${i.notes}</div>` : ''}</td><td style="font-family:var(--mono);font-size:.7rem;color:var(--muted)">${i.sku || '—'}</td><td><span class="badge binfo">${i.category}</span></td><td><span>${i.qty} ${i.unit}</span></td><td style="font-family:var(--mono);color:var(--muted)">${i.min}</td><td style="font-size:.73rem;color:var(--muted)">${i.unit}</td><td style="font-size:.73rem">${sm[i.supplier] || i.supName || '—'}</td><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${i.ca ? fd(i.ca) : '—'}</td><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${i.ua ? fd(i.ua) : '—'}</td><td>${sBadge(i)}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editItem('${i.id}')">✏️</button><button class="btn bg bs bi" onclick="openMov('${i.id}','out')">📤</button><button class="btn bd bs bi" onclick="delItem('${i.id}')">🗑️</button></div></td></tr>`).join('') : '<tr><td colspan="11" style="text-align:center;padding:26px;color:var(--muted)">No items found</td></tr>'; }

// ── Item CRUD ─────────────────────────────────────────────────
function openAddItem() { eiId = null; document.getElementById('imt').textContent = 'Add Item';['f-name', 'f-sku', 'f-notes'].forEach(id => document.getElementById(id).value = ''); document.getElementById('f-cat').selectedIndex = 0; document.getElementById('f-unit').value = 'pcs';['f-qty', 'f-min', 'f-cost'].forEach(id => document.getElementById(id).value = ''); const fsup = document.getElementById('f-sup'); if (fsup) fsup.selectedIndex = 0; oM('m-additem'); }
function editItem(id) { const i = db.items.find(x => x.id === id); if (!i) return; eiId = id; document.getElementById('imt').textContent = 'Edit Item'; document.getElementById('f-name').value = i.name; document.getElementById('f-sku').value = i.sku || ''; document.getElementById('f-cat').value = i.category || ''; document.getElementById('f-unit').value = i.unit || 'pcs'; document.getElementById('f-qty').value = i.qty; document.getElementById('f-min').value = i.min; document.getElementById('f-cost').value = i.cost || ''; document.getElementById('f-sup').value = i.supplier || ''; document.getElementById('f-notes').value = i.notes || ''; oM('m-additem'); }
async function saveItem() { const name = document.getElementById('f-name').value.trim(), cat = document.getElementById('f-cat').value.trim(), qty = parseInt(document.getElementById('f-qty').value) || 0, min_qty = parseInt(document.getElementById('f-min').value) || 0; if (!name || !cat) { toast('Name and Category required', 'error'); return; } const supVal = document.getElementById('f-sup').value; const p = { name, category: cat, sku: document.getElementById('f-sku').value.trim(), unit: document.getElementById('f-unit').value, qty, min_qty, cost: parseFloat(document.getElementById('f-cost').value) || 0, supplier_id: (supVal && supVal !== '') ? supVal : null, notes: document.getElementById('f-notes').value.trim(), user_name: cu.name, user_role: cu.role }; try { if (eiId) { p.old_qty = db.items.find(i => i.id === eiId)?.qty; await api('PUT', `/api/items/${eiId}`, p); toast('Item updated', 'success'); } else { await api('POST', '/api/items', p); toast('Item added', 'success'); } await loadAll(); cM('m-additem'); render(); renderCatF(); popSupDD(); } catch (e) { toast(e.message, 'error'); } }
async function delItem(id) { const i = db.items.find(x => x.id === id); if (!i || !confirm('Delete "' + i.name + '"?')) return; try { await api('DELETE', '/api/items/' + id, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); renderCatF(); } catch (e) { toast(e.message, 'error'); } }
async function qQty(id, d) { const i = db.items.find(x => x.id === id); if (!i || (d < 0 && i.qty === 0)) return; try { const u = await api('PATCH', `/api/items/${id}/qty`, { delta: d, user_name: cu.name, user_role: cu.role }); i.qty = +u.qty; render(); } catch (e) { toast(e.message, 'error'); } }

// ── Movement ──────────────────────────────────────────────────
function openMov(pId, pType) { const sel = document.getElementById('m-item'); sel.innerHTML = '<option value="">— Select —</option>' + db.items.map(i => `<option value="${i.id}">${i.name} (${i.qty} ${i.unit})</option>`).join(''); if (pId) sel.value = pId; if (pType) document.getElementById('m-type').value = pType;['m-qty', 'm-ref', 'm-notes'].forEach(id => document.getElementById(id).value = ''); const n = new Date(); document.getElementById('mua').textContent = cu.name[0]; document.getElementById('mua').style.background = cu.color; document.getElementById('mun').textContent = cu.name; document.getElementById('mur').textContent = cu.role; document.getElementById('mud').textContent = n.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); document.getElementById('mut').textContent = n.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); oM('m-mov'); }
async function saveMov() { const iid = document.getElementById('m-item').value, type = document.getElementById('m-type').value, qty = parseInt(document.getElementById('m-qty').value) || 0; if (!iid || !qty) { toast('Item and Quantity required', 'error'); return; } try { await api('POST', '/api/movements', { item_id: iid, type, qty, ref: document.getElementById('m-ref').value.trim(), notes: document.getElementById('m-notes').value.trim(), user_name: cu.name, user_role: cu.role }); await loadAll(); cM('m-mov'); toast('Movement recorded', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
function rMovs(s = '') { let movs = [...db.movements].sort((a, b) => b.ts - a.ts); if (mf !== 'all') movs = movs.filter(m => m.type === mf); if (s) movs = movs.filter(m => m.iname.toLowerCase().includes(s) || (m.ref || '').toLowerCase().includes(s) || (m.user || '').toLowerCase().includes(s)); const cl = { in: 'var(--green)', out: 'var(--red)', adj: 'var(--accent)' }, lb = { in: '📥 Stock In', out: '📤 Issued', adj: '🔧 Adjusted' }; document.getElementById('mtb').innerHTML = movs.length ? movs.map(m => { const u = USERS.find(x => x.name === m.user), uc = u ? u.color : '#64748b', ur = m.role || (u ? u.role : ''), dt = new Date(m.ts); return `<tr onclick="viewMovement('${m.id}')" style="cursor:pointer"><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted);white-space:nowrap">${dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}<br><span style="font-size:.63rem;opacity:.7">${dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></td><td><strong>${m.iname}</strong></td><td><span style="color:${cl[m.type]};font-size:.76rem">${lb[m.type]}</span></td><td style="font-family:var(--mono);font-weight:600;color:${cl[m.type]}">${m.type === 'out' ? '-' : '+'}${m.qty}</td><td style="font-family:var(--mono);font-size:.7rem;color:var(--muted)">${m.ref || '—'}</td><td><div style="display:flex;align-items:center;gap:7px"><div style="width:22px;height:22px;border-radius:50%;background:${uc};display:flex;align-items:center;justify-content:center;font-size:.64rem;font-weight:700;color:#fff;flex-shrink:0">${m.user ? m.user[0] : '?'}</div><div><div style="font-size:.76rem;font-weight:500">${m.user || '—'}</div>${ur ? `<div style="font-size:.63rem;color:var(--muted);font-family:var(--mono)">${ur}</div>` : ''}</div></div></td><td style="font-size:.73rem;color:var(--muted)">${m.notes || '—'}</td></tr>` }).join('') : '<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--muted)">No movements</td></tr>'; document.querySelectorAll('[data-mt]').forEach(c => { c.classList.toggle('cs', c.dataset.mt === mf); c.onclick = () => { mf = c.dataset.mt; rMovs(document.getElementById('page-movements')?.querySelector('.local-search')?.value.toLowerCase() || ''); }; }); }

// ── Requests ──────────────────────────────────────────────────
function openReq() { const sel = document.getElementById('r-item'); sel.innerHTML = '<option value="">— Select —</option>' + db.items.map(i => `<option value="${i.id}">${i.name}</option>`).join('');['r-qty', 'r-date', 'r-notes'].forEach(id => document.getElementById(id).value = ''); document.getElementById('r-pri').value = 'medium'; oM('m-req'); }
async function saveReq() { const iid = document.getElementById('r-item').value, qty = parseInt(document.getElementById('r-qty').value) || 0; if (!iid || !qty) { toast('Item and Quantity required', 'error'); return; } const item = db.items.find(i => i.id === iid); try { await api('POST', '/api/requests', { item_id: iid, item_name: item?.name || '?', qty, priority: document.getElementById('r-pri').value, due_date: document.getElementById('r-date').value || null, notes: document.getElementById('r-notes').value.trim(), requester: cu.name }); await loadAll(); cM('m-req'); toast('Request submitted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function updReq(id, status) { try { await api('PATCH', `/api/requests/${id}/status`, { status, resolved_by: cu.name, user_role: cu.role }); await loadAll(); toast(`Request ${status}`, status === 'approved' ? 'success' : 'error'); render(); } catch (e) { toast(e.message, 'error'); } }
function rReqs(s = '') { let reqs = [...db.requests].sort((a, b) => b.ts - a.ts); if (rf !== 'all') reqs = reqs.filter(r => r.status === rf); if (s) reqs = reqs.filter(r => r.iname.toLowerCase().includes(s) || (r.req || '').toLowerCase().includes(s)); const pc = { low: 'bok', medium: 'blow', high: 'bout' }; document.getElementById('qtb').innerHTML = reqs.length ? reqs.map(r => `<tr onclick="viewRequest('${r.id}')" style="cursor:pointer"><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${new Date(r.ts).toLocaleDateString('en-GB')}</td><td><strong>${r.iname}</strong>${r.due ? `<div style="font-size:.66rem;color:var(--muted)">By ${r.due}</div>` : ''}</td><td style="font-family:var(--mono)">${r.qty}</td><td style="font-size:.73rem">${r.req}</td><td><span class="badge ${pc[r.pri] || 'binfo'}">${r.pri.toUpperCase()}</span></td><td>${r.status === 'pending' ? '<span class="badge blow">⏳ Pending</span>' : r.status === 'approved' ? '<span class="badge bok">✅ Approved</span>' : '<span class="badge bout">❌ Rejected</span>'}</td><td onclick="event.stopPropagation()">${r.status === 'pending' ? `<div style="display:flex;gap:3px"><button class="btn bg bs" onclick="updReq('${r.id}','approved')">✅</button><button class="btn bd bs" onclick="updReq('${r.id}','rejected')">❌</button></div>` : `<span style="font-size:.7rem;color:var(--muted)">${r.rby || '—'}</span>`}</td></tr>`).join('') : '<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--muted)">No requests</td></tr>'; document.querySelectorAll('[data-rs]').forEach(c => { c.classList.toggle('cs', c.dataset.rs === rf); c.onclick = () => { rf = c.dataset.rs; rReqs(document.getElementById('page-requests')?.querySelector('.local-search')?.value.toLowerCase() || ''); }; }); }

// ── Suppliers ─────────────────────────────────────────────────
function openAddSup() { esId = null; document.getElementById('smt').textContent = 'Add Supplier';['s-name', 's-con', 's-email', 's-phone', 's-lead'].forEach(id => document.getElementById(id).value = ''); document.getElementById('s-cat').value = ''; oM('m-sup'); }
function editSup(id) { const s = db.suppliers.find(x => x.id === id); if (!s) return; esId = id; document.getElementById('smt').textContent = 'Edit Supplier'; document.getElementById('s-name').value = s.name; document.getElementById('s-con').value = s.con || ''; document.getElementById('s-email').value = s.email || ''; document.getElementById('s-phone').value = s.phone || ''; document.getElementById('s-cat').value = s.cat || ''; document.getElementById('s-lead').value = s.lead || ''; oM('m-sup'); }
async function saveSup() { const name = document.getElementById('s-name').value.trim(); if (!name) { toast('Name required', 'error'); return; } const p = { name, contact: document.getElementById('s-con').value.trim(), email: document.getElementById('s-email').value.trim(), phone: document.getElementById('s-phone').value.trim(), category: document.getElementById('s-cat').value, lead_days: parseInt(document.getElementById('s-lead').value) || 7 }; try { if (esId) await api('PUT', `/api/suppliers/${esId}`, p); else await api('POST', '/api/suppliers', p); await loadAll(); cM('m-sup'); toast(esId ? 'Updated' : 'Added', 'success'); popSupDD(); render(); } catch (e) { toast(e.message, 'error'); } }
async function delSup(id) { if (!confirm('Delete supplier?')) return; try { await api('DELETE', `/api/suppliers/${id}`); await loadAll(); toast('Removed', 'success'); render(); popSupDD(); } catch (e) { toast(e.message, 'error'); } }
function popSupDD() { const o = '<option value="">— None —</option>' + db.suppliers.map(s => `<option value="${s.id}">${s.name}</option>`).join(''); const fs = document.getElementById('f-sup'); if (fs) fs.innerHTML = o; const dl = document.getElementById('q-sup-list'); if (dl) dl.innerHTML = db.suppliers.map(s => `<option value="${s.name}">`).join(''); }
function rSups(sq = '') { let sups = [...db.suppliers]; if (sq) sups = sups.filter(s => s.name.toLowerCase().includes(sq) || (s.con || '').toLowerCase().includes(sq) || (s.email || '').toLowerCase().includes(sq)); document.getElementById('stb').innerHTML = sups.length ? sups.map(s => `<tr onclick="viewSupplier('${s.id}')" style="cursor:pointer"><td><strong>${s.name}</strong></td><td>${s.con || '—'}</td><td><a href="mailto:${s.email}" style="color:var(--accent);font-size:.76rem">${s.email || '—'}</a></td><td style="font-size:.76rem">${s.phone || '—'}</td><td>${s.cat ? `<span class="badge binfo">${s.cat}</span>` : '—'}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editSup('${s.id}')">✏️</button><button class="btn bd bs bi" onclick="delSup('${s.id}')">🗑️</button></div></td></tr>`).join('') : '<tr><td colspan="6" style="text-align:center;padding:26px;color:var(--muted)">No suppliers</td></tr>'; }

// ── Stock Reports ──────────────────────────────────────────────
function rStRep() { const items = db.items, val = items.reduce((s, i) => s + i.qty * (i.cost || 0), 0); document.getElementById('rkg').innerHTML = kpi('Items', items.length, 'unique consumables', '#3b82f6') + kpi('Total Units', items.reduce((s, i) => s + i.qty, 0), 'across all items', '#22c55e') + kpi('Stock Value', 'QAR ' + val.toFixed(2), 'at current cost', '#a855f7') + kpi('Movements', db.movements.length, 'all time', '#f59e0b'); const cats = {}; items.forEach(i => { if (!cats[i.category]) cats[i.category] = { n: 0, q: 0, l: 0, o: 0 }; cats[i.category].n++; cats[i.category].q += i.qty; if (i.qty === 0) cats[i.category].o++; else if (i.qty <= i.min) cats[i.category].l++; }); document.getElementById('rct').innerHTML = Object.entries(cats).map(([c, v]) => `<tr><td><span class="badge binfo">${c}</span></td><td>${v.n}</td><td>${v.q}</td><td>${v.l ? `<span style="color:var(--yellow)">${v.l}</span>` : '—'}</td><td>${v.o ? `<span style="color:var(--red)">${v.o}</span>` : '—'}</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px">No data</td></tr>'; const iss = {}; db.movements.filter(m => m.type === 'out').forEach(m => { if (!iss[m.iname]) iss[m.iname] = { q: 0, c: 0 }; iss[m.iname].q += m.qty; iss[m.iname].c++; }); const top = Object.entries(iss).sort((a, b) => b[1].q - a[1].q).slice(0, 10); document.getElementById('rit').innerHTML = top.length ? top.map(([n, v]) => `<tr><td><strong>${n}</strong></td><td style="font-family:var(--mono)">${v.q}</td><td style="font-family:var(--mono)">${v.c}</td></tr>`).join('') : '<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:16px">No data</td></tr>'; }

// ── Asset Dashboard ────────────────────────────────────────────
function rADash() { const assets = db.assets, svcs = db.svcRecs, act = assets.filter(a => a.status === 'active').length, mt = assets.filter(a => a.status === 'under_maintenance').length, op = svcs.filter(s => s.status === 'open' || s.status === 'in_progress').length, tc = svcs.reduce((s, r) => s + (r.tot || 0), 0); document.getElementById('akg').innerHTML = kpi('Total Assets', assets.length, 'registered', '#3b82f6') + kpi('Active', act, 'in service', '#22c55e') + kpi('Under Maintenance', mt, 'being serviced', '#f59e0b') + kpi('Open Tickets', op, 'pending', '#ef4444') + kpi('Total Service Cost', 'QAR ' + tc.toFixed(2), 'all time', '#a855f7'); const today = new Date(); today.setHours(0, 0, 0, 0); const due = assets.filter(a => a.nsvc && new Date(a.nsvc) <= new Date(today.getTime() + 7 * 864e5)); document.getElementById('dc').textContent = due.length; document.getElementById('dtb').innerHTML = due.length ? due.map(a => { const od = new Date(a.nsvc) < today; return `<tr><td><strong>${a.name}</strong>${a.tag ? ` <span style="font-size:.66rem;color:var(--muted)">[${a.tag}]</span>` : ''}</td><td><span class="badge binfo">${a.cat}</span></td><td style="font-family:var(--mono);font-size:.68rem;${od ? 'color:var(--red)' : ''}">${a.nsvc}${od ? ' ⚠️' : ''}</td><td>${asBadge(a.status)}</td></tr>` }).join('') : '<tr><td colspan="4" style="text-align:center;padding:16px;color:var(--muted)">✅ No service due soon</td></tr>'; const open = svcs.filter(s => s.status === 'open' || s.status === 'in_progress').slice(0, 8); document.getElementById('otb').innerHTML = open.length ? open.map(s => `<tr><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${s.ref || '—'}</td><td><strong>${s.aname}</strong></td><td><span class="badge bteal">${s.stype}</span></td><td>${prBadge(s.pri)}</td><td style="font-size:.73rem">${s.tech || '—'}</td><td>${svBadge(s.status)}</td></tr>`).join('') : '<tr><td colspan="6" style="text-align:center;padding:16px;color:var(--muted)">No open tickets</td></tr>'; renderModuleFeed('arf', 'asset'); }

// ── Assets ────────────────────────────────────────────────────
function rACatF() { const cats = [...new Set(db.assets.map(a => a.cat))].filter(Boolean); const w = document.getElementById('acf'); w.innerHTML = `<span class="chip ${acf === 'all' ? 'ca' : ''}" data-ac="all">All</span>` + cats.map(c => `<span class="chip ${acf === c ? 'ca' : ''}" data-ac="${c}">${c}</span>`).join(''); w.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { acf = c.dataset.ac; rAssets(); })); }
function rAssets(s = '') { rACatF(); let assets = db.assets; if (acf !== 'all') assets = assets.filter(a => a.cat === acf); if (s) assets = assets.filter(a => a.name.toLowerCase().includes(s) || (a.tag || '').toLowerCase().includes(s) || (a.serial || '').toLowerCase().includes(s)); document.getElementById('asc').textContent = assets.length; const today = new Date(); today.setHours(0, 0, 0, 0); document.getElementById('astb').innerHTML = assets.length ? assets.map(a => { const wo = a.warr && new Date(a.warr) < today; return `<tr onclick="viewAsset('${a.id}')" style="cursor:pointer"><td><strong>${a.name}</strong>${a.atype ? `<div style="font-size:.65rem;color:var(--muted)">${a.atype}</div>` : ''}</td><td><span style="font-family:var(--mono);font-size:.68rem;background:var(--surface);padding:1px 6px;border-radius:4px;color:var(--muted)">${a.tag || '—'}</span></td><td><span class="badge binfo">${a.cat}</span></td><td style="font-size:.73rem">${[a.brand, a.model].filter(Boolean).join(' ') || '—'}</td><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${a.serial || '—'}</td><td style="font-size:.73rem">${a.loc || '—'}</td><td style="font-size:.73rem">${a.asgn || '—'}</td><td style="font-family:var(--mono);font-size:.68rem;${wo ? 'color:var(--red)' : ''}">${a.warr || '—'}${wo ? ' ⚠️' : ''}</td><td style="font-family:var(--mono);font-size:.68rem">${a.nsvc || '—'}</td><td>${asBadge(a.status)}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editAsset('${a.id}')">✏️</button><button class="btn bt bs bi" onclick="openAddSvc('${a.id}')">🔧</button><button class="btn bd bs bi" onclick="delAsset('${a.id}')">🗑️</button></div></td></tr>` }).join('') : '<tr><td colspan="11" style="text-align:center;padding:26px;color:var(--muted)">No assets found</td></tr>'; }

// ── Asset CRUD ────────────────────────────────────────────────
function openAddAsset() { eaId = null; document.getElementById('amt').textContent = 'Add Asset';['a-name', 'a-tag', 'a-type', 'a-brand', 'a-model', 'a-serial', 'a-loc', 'a-dept', 'a-asgn', 'a-notes'].forEach(id => document.getElementById(id).value = ''); document.getElementById('a-cat').value = ''; document.getElementById('a-status').value = 'active';['a-cost', 'a-pdate', 'a-warr', 'a-nsvc'].forEach(id => document.getElementById(id).value = ''); oM('m-asset'); }
function editAsset(id) { const a = db.assets.find(x => x.id === id); if (!a) return; eaId = id; document.getElementById('amt').textContent = 'Edit Asset'; document.getElementById('a-name').value = a.name; document.getElementById('a-tag').value = a.tag || ''; document.getElementById('a-cat').value = a.cat || ''; document.getElementById('a-type').value = a.atype || ''; document.getElementById('a-brand').value = a.brand || ''; document.getElementById('a-model').value = a.model || ''; document.getElementById('a-serial').value = a.serial || ''; document.getElementById('a-status').value = a.status || 'active'; document.getElementById('a-loc').value = a.loc || ''; document.getElementById('a-dept').value = a.dept || ''; document.getElementById('a-asgn').value = a.asgn || ''; document.getElementById('a-cost').value = a.pcost || ''; document.getElementById('a-pdate').value = a.pdate || ''; document.getElementById('a-warr').value = a.warr || ''; document.getElementById('a-nsvc').value = a.nsvc || ''; document.getElementById('a-notes').value = a.notes || ''; oM('m-asset'); }
async function saveAsset() { const name = document.getElementById('a-name').value.trim(), cat = document.getElementById('a-cat').value; if (!name || !cat) { toast('Name and Category required', 'error'); return; } const p = { name, asset_tag: document.getElementById('a-tag').value.trim(), category: cat, asset_type: document.getElementById('a-type').value.trim(), brand: document.getElementById('a-brand').value.trim(), model: document.getElementById('a-model').value.trim(), serial_no: document.getElementById('a-serial').value.trim(), status: document.getElementById('a-status').value, location: document.getElementById('a-loc').value.trim(), department: document.getElementById('a-dept').value.trim(), assigned_to: document.getElementById('a-asgn').value.trim(), purchase_cost: parseFloat(document.getElementById('a-cost').value) || 0, purchase_date: document.getElementById('a-pdate').value || null, warranty_expiry: document.getElementById('a-warr').value || null, next_service_date: document.getElementById('a-nsvc').value || null, notes: document.getElementById('a-notes').value.trim(), user_name: cu.name }; try { if (eaId) await api('PUT', `/api/assets/${eaId}`, p); else await api('POST', '/api/assets', p); await loadAll(); cM('m-asset'); toast(eaId ? 'Asset updated' : 'Asset added', 'success'); render(); rACatF(); } catch (e) { toast(e.message, 'error'); } }
async function delAsset(id) { const a = db.assets.find(x => x.id === id); if (!a || !confirm(`Delete "${a.name}"? All service records will also be deleted.`)) return; try { await api('DELETE', `/api/assets/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }

// ── Service CRUD ──────────────────────────────────────────────
function openAddSvc(pAid) { evId = null; document.getElementById('svmt').textContent = 'New Service Record'; const sel = document.getElementById('sv-asset'); sel.innerHTML = '<option value="">— Select Asset —</option>' + db.assets.map(a => `<option value="${a.id}">${a.name}${a.tag ? ' [' + a.tag + ']' : ''}</option>`).join(''); if (pAid) sel.value = pAid;['sv-ref', 'sv-tech', 'sv-rep', 'sv-appr', 'sv-prob', 'sv-work', 'sv-parts', 'sv-notes'].forEach(id => document.getElementById(id).value = ''); document.getElementById('sv-type').value = 'preventive'; document.getElementById('sv-pri').value = 'medium'; document.getElementById('sv-stat').value = 'open';['sv-sched', 'sv-start', 'sv-end', 'sv-next'].forEach(id => document.getElementById(id).value = ''); document.getElementById('sv-sla').value = '24';['sv-lab', 'sv-pco', 'sv-dwn'].forEach(id => document.getElementById(id).value = ''); const n = new Date(); document.getElementById('svua').textContent = cu.name[0]; document.getElementById('svua').style.background = cu.color; document.getElementById('svun').textContent = cu.name; document.getElementById('svur').textContent = cu.role; document.getElementById('svud').textContent = n.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); oM('m-svc'); }
function editSvc(id) { const r = db.svcRecs.find(x => x.id === id); if (!r) return; evId = id; document.getElementById('svmt').textContent = 'Edit Service Record'; const sel = document.getElementById('sv-asset'); sel.innerHTML = '<option value="">— Select Asset —</option>' + db.assets.map(a => `<option value="${a.id}">${a.name}${a.tag ? ' [' + a.tag + ']' : ''}</option>`).join(''); sel.value = r.aid; document.getElementById('sv-ref').value = r.ref || ''; document.getElementById('sv-type').value = r.stype; document.getElementById('sv-pri').value = r.pri; document.getElementById('sv-stat').value = r.status; document.getElementById('sv-sched').value = r.sched || ''; document.getElementById('sv-start').value = r.start ? r.start.slice(0, 16) : ''; document.getElementById('sv-end').value = r.end ? r.end.slice(0, 16) : ''; document.getElementById('sv-next').value = r.nsvc || ''; document.getElementById('sv-tech').value = r.tech || ''; document.getElementById('sv-rep').value = r.rep || ''; document.getElementById('sv-appr').value = r.appr || ''; document.getElementById('sv-sla').value = r.sla || 24; document.getElementById('sv-lab').value = r.lab || ''; document.getElementById('sv-pco').value = r.pco || ''; document.getElementById('sv-dwn').value = r.dwn || ''; document.getElementById('sv-prob').value = r.prob || ''; document.getElementById('sv-work').value = r.work || ''; document.getElementById('sv-parts').value = r.parts || ''; document.getElementById('sv-notes').value = r.notes || ''; const n = new Date(); document.getElementById('svua').textContent = cu.name[0]; document.getElementById('svua').style.background = cu.color; document.getElementById('svun').textContent = cu.name; document.getElementById('svur').textContent = cu.role; document.getElementById('svud').textContent = n.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); oM('m-svc'); }
async function saveSvc() { const aid = document.getElementById('sv-asset').value, stype = document.getElementById('sv-type').value; if (!aid || !stype) { toast('Asset and Service Type required', 'error'); return; } const p = { asset_id: aid, service_type: stype, priority: document.getElementById('sv-pri').value, status: document.getElementById('sv-stat').value, scheduled_date: document.getElementById('sv-sched').value || null, started_at: document.getElementById('sv-start').value || null, completed_at: document.getElementById('sv-end').value || null, next_service_date: document.getElementById('sv-next').value || null, technician: document.getElementById('sv-tech').value.trim(), reported_by: document.getElementById('sv-rep').value.trim(), approved_by: document.getElementById('sv-appr').value.trim(), sla_hours: parseInt(document.getElementById('sv-sla').value) || 24, labour_cost: parseFloat(document.getElementById('sv-lab').value) || 0, parts_cost: parseFloat(document.getElementById('sv-pco').value) || 0, downtime_hours: parseFloat(document.getElementById('sv-dwn').value) || 0, problem_desc: document.getElementById('sv-prob').value.trim(), work_done: document.getElementById('sv-work').value.trim(), parts_used: document.getElementById('sv-parts').value.trim(), ref_no: document.getElementById('sv-ref').value.trim(), notes: document.getElementById('sv-notes').value.trim(), created_by: cu.name }; try { if (evId) await api('PUT', `/api/service-records/${evId}`, p); else await api('POST', '/api/service-records', p); await loadAll(); cM('m-svc'); toast(evId ? 'Record updated' : 'Record added', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function delSvc(id) { if (!confirm('Delete this service record?')) return; try { await api('DELETE', `/api/service-records/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
function rSvcs(s = '') { let recs = [...db.svcRecs].sort((a, b) => b.ts - a.ts); if (sf !== 'all') recs = recs.filter(r => r.status === sf); if (s) recs = recs.filter(r => r.aname.toLowerCase().includes(s) || (r.ref || '').toLowerCase().includes(s) || (r.tech || '').toLowerCase().includes(s)); document.getElementById('svtb').innerHTML = recs.length ? recs.map(r => `<tr onclick="viewSvc('${r.id}')" style="cursor:pointer"><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${r.ref || '—'}</td><td style="font-family:var(--mono);font-size:.68rem;color:var(--muted);white-space:nowrap">${new Date(r.ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td><td><strong>${r.aname}</strong>${r.atag ? `<div style="font-size:.65rem;color:var(--muted)">${r.atag}</div>` : ''}</td><td><span class="badge bteal">${r.stype}</span></td><td>${prBadge(r.pri)}</td><td style="font-size:.73rem;max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${r.prob}">${r.prob || '—'}</td><td style="font-size:.73rem">${r.tech || '—'}</td><td style="font-family:var(--mono);font-size:.73rem">QAR ${r.tot.toFixed(2)}</td><td style="font-family:var(--mono);font-size:.73rem">${r.dwn}h</td><td>${r.slabr ? '<span class="badge bout">⚠️ Breached</span>' : '<span class="badge bok">✅ OK</span>'}</td><td>${svBadge(r.status)}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editSvc('${r.id}')">✏️</button><button class="btn bt bs bi" title="Print" onclick="printSvcRec('${r.id}')">🖨️</button><button class="btn bd bs bi" onclick="delSvc('${r.id}')">🗑️</button></div></td></tr>`).join('') : '<tr><td colspan="12" style="text-align:center;padding:26px;color:var(--muted)">No records found</td></tr>'; document.querySelectorAll('[data-ss]').forEach(c => { c.classList.toggle('ca', c.dataset.ss === sf); c.onclick = () => { sf = c.dataset.ss; rSvcs(); }; }); }

// ── Asset Reports ─────────────────────────────────────────────
function rARep() { const assets = db.assets, svcs = db.svcRecs, tc = svcs.reduce((s, r) => s + (r.tot || 0), 0), tv = assets.reduce((s, a) => s + (a.pcost || 0), 0); document.getElementById('arkg').innerHTML = kpi('Total Assets', assets.length, 'registered', '#3b82f6') + kpi('Asset Value', 'QAR ' + tv.toFixed(2), 'purchase cost', '#22c55e') + kpi('Service Records', svcs.length, 'all time', '#f59e0b') + kpi('Service Cost', 'QAR ' + tc.toFixed(2), 'all time', '#ef4444') + kpi('Total Downtime', svcs.reduce((s, r) => s + (r.dwn || 0), 0) + 'h', 'all time', '#a855f7'); const cats = {}; assets.forEach(a => { if (!cats[a.cat]) cats[a.cat] = { n: 0, act: 0, mt: 0, ret: 0, val: 0 }; cats[a.cat].n++; cats[a.cat].val += a.pcost || 0; if (a.status === 'active') cats[a.cat].act++; else if (a.status === 'under_maintenance') cats[a.cat].mt++; else cats[a.cat].ret++; }); document.getElementById('arct').innerHTML = Object.entries(cats).map(([c, v]) => `<tr><td><span class="badge binfo">${c}</span></td><td>${v.n}</td><td><span style="color:var(--green)">${v.act}</span></td><td>${v.mt ? `<span style="color:var(--yellow)">${v.mt}</span>` : '—'}</td><td>${v.ret ? `<span style="color:var(--muted)">${v.ret}</span>` : '—'}</td><td style="font-family:var(--mono)">QAR ${v.val.toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:16px">No data</td></tr>'; const cb = {}; svcs.forEach(r => { if (!cb[r.aname]) cb[r.aname] = { cat: '', cnt: 0, cost: 0, dwn: 0 }; cb[r.aname].cnt++; cb[r.aname].cost += r.tot || 0; cb[r.aname].dwn += r.dwn || 0; }); assets.forEach(a => { if (cb[a.name]) cb[a.name].cat = a.cat; }); document.getElementById('arst').innerHTML = Object.entries(cb).sort((a, b) => b[1].cost - a[1].cost).map(([n, v]) => `<tr><td><strong>${n}</strong></td><td><span class="badge binfo">${v.cat || '—'}</span></td><td style="font-family:var(--mono)">${v.cnt}</td><td style="font-family:var(--mono);color:var(--yellow)">QAR ${v.cost.toFixed(2)}</td><td style="font-family:var(--mono)">${v.dwn}h</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px">No data</td></tr>'; }

// ── Service Reports ───────────────────────────────────────────
function rASvcRep() {
  let recs = [...db.svcRecs].sort((a, b) => b.ts - a.ts);
  const fType = document.getElementById('svr-type')?.value || '';
  const fStatus = document.getElementById('svr-status')?.value || '';
  const fPri = document.getElementById('svr-pri')?.value || '';
  const fFrom = document.getElementById('svr-from')?.value || '';
  const fTo = document.getElementById('svr-to')?.value || '';
  if (fType) recs = recs.filter(r => r.stype === fType);
  if (fStatus) recs = recs.filter(r => r.status === fStatus);
  if (fPri) recs = recs.filter(r => r.pri === fPri);
  if (fFrom) recs = recs.filter(r => r.sched && r.sched >= fFrom);
  if (fTo) recs = recs.filter(r => r.sched && r.sched <= fTo);
  const tc = recs.reduce((s, r) => s + (r.tot || 0), 0);
  const td = recs.reduce((s, r) => s + (r.dwn || 0), 0);
  const ob = recs.filter(r => r.slabr).length;
  document.getElementById('svrkg').innerHTML = kpi('Records', recs.length, 'filtered', '#3b82f6') + kpi('Total Cost', 'QAR ' + tc.toFixed(2), 'all filtered', '#ef4444') + kpi('Total Downtime', td + 'h', 'all filtered', '#f59e0b') + kpi('SLA Breached', ob, 'records', '#a855f7');
  const cols = new Set([...document.querySelectorAll('#svr-cols input[type=checkbox]')].filter(c => c.checked).map(c => c.dataset.col));
  const colDef = [
    { k: 'ref', h: 'Ref No', r: r => r.ref || '—', mono: true },
    { k: 'date', h: 'Date', r: r => new Date(r.ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), mono: true },
    { k: 'asset', h: 'Asset', r: r => `<strong>${r.aname}</strong>${r.atag ? `<div style="font-size:.65rem;color:var(--muted)">${r.atag}</div>` : ''}` },
    { k: 'cat', h: 'Category', r: r => `<span class="badge binfo">${r.acat || '—'}</span>` },
    { k: 'type', h: 'Service Type', r: r => `<span class="badge bteal">${r.stype}</span>` },
    { k: 'pri', h: 'Priority', r: r => prBadge(r.pri) },
    { k: 'status', h: 'Status', r: r => svBadge(r.status) },
    { k: 'tech', h: 'Technician', r: r => r.tech || '—' },
    { k: 'prob', h: 'Problem', r: r => `<span title="${r.prob || ''}" style="max-width:160px;display:inline-block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.73rem">${r.prob || '—'}</span>` },
    { k: 'work', h: 'Work Done', r: r => `<span title="${r.work || ''}" style="max-width:160px;display:inline-block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.73rem">${r.work || '—'}</span>` },
    { k: 'cost', h: 'Total Cost', r: r => `QAR ${r.tot.toFixed(2)}`, mono: true },
    { k: 'dwn', h: 'Downtime', r: r => r.dwn + 'h', mono: true },
    { k: 'sla', h: 'SLA', r: r => r.slabr ? '<span class="badge bout">⚠️ Breached</span>' : '<span class="badge bok">✅ OK</span>' },
    { k: 'sched', h: 'Sched Date', r: r => r.sched || '—', mono: true },
    { k: 'parts', h: 'Parts Used', r: r => r.parts || '—' },
    { k: 'lab', h: 'Labour (QAR)', r: r => r.lab.toFixed(2), mono: true },
    { k: 'pco', h: 'Parts (QAR)', r: r => r.pco.toFixed(2), mono: true },
  ].filter(c => cols.has(c.k));
  document.getElementById('svr-count').textContent = `Showing ${recs.length} record${recs.length !== 1 ? 's' : ''}`;
  document.getElementById('svr-thead').innerHTML = '<tr>' + colDef.map(c => `<th>${c.h}</th>`).join('') + '</tr>';
  document.getElementById('svr-tbody').innerHTML = recs.length ? recs.map(r => '<tr>' + colDef.map(c => `<td${c.mono ? ' style="font-family:var(--mono);font-size:.73rem"' : ''}>${c.r(r)}</td>`).join('') + '</tr>').join('') : '<tr><td colspan="' + colDef.length + '" style="text-align:center;padding:26px;color:var(--muted)">No records match filters</td></tr>';
}

// ── Generic Read-Only View Modal ───────────────────────────────
function ensureViewModal() {
  if (document.getElementById('m-view')) return;
  const div = document.createElement('div');
  div.className = 'mo';
  div.id = 'm-view';
  div.innerHTML = `
    <div class="md lg">
      <div class="mh"><h3 id="view-modal-title">Details</h3><button class="mc" onclick="cM('m-view')">✕</button></div>
      <div class="mb"><div class="fg" id="view-modal-body"></div></div>
      <div class="mf"><button class="btn bs bg" onclick="cM('m-view')">Close</button></div>
    </div>`;
  document.body.appendChild(div);
}
function openViewModal(title, icon, fields) {
  ensureViewModal();
  document.getElementById('view-modal-title').textContent = (icon ? icon + ' ' : '') + title;
  document.getElementById('view-modal-body').innerHTML = fields.map(([label, value]) => `
    <div class="fgrp"><label>${esc(label)}</label><div style="font-size:.85rem;padding:7px 0 2px;color:var(--text);word-break:break-word">${(value === '' || value === null || value === undefined) ? '—' : esc(String(value))}</div></div>
  `).join('');
  oM('m-view');
}

// ── PDF Print ─────────────────────────────────────────────────
function pIframe(html) {
  const old = document.getElementById('pif'); if (old) old.remove();
  const f = document.createElement('iframe'); f.id = 'pif';
  f.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;border:none;';
  document.body.appendChild(f);
  const d = f.contentDocument || f.contentWindow.document;
  d.open(); d.write(html); d.close();
  // Print immediately after closing the document to ensure reliability
  setTimeout(() => {
    try {
      f.contentWindow.focus();
      f.contentWindow.print();
      setTimeout(() => f.remove(), 1000);
    } catch (e) {
      console.error('Print failed:', e);
      toast('Print failed', 'bout');
    }
  }, 300);
}
const CSS = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:24px 28px}.hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1a3c6e;padding-bottom:12px;margin-bottom:16px}.logo{font-size:18px;font-weight:800;color:#1a3c6e}.logo span{color:#3b82f6}.meta{text-align:right;font-size:9px;color:#555;line-height:1.7}.kg{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:16px}.kb{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;background:#f7f9fc}.kl{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px;letter-spacing:.8px}.kv{font-size:16px;font-weight:800;color:#1a3c6e}.ks{font-size:8px;color:#8898b3;margin-top:2px}h3{font-size:11px;color:#1a3c6e;margin:12px 0 6px;padding-bottom:4px;border-bottom:1px solid #e8edf5}table{width:100%;border-collapse:collapse;font-size:9.5px;margin-bottom:6px}thead{background:#1a3c6e;color:#fff}thead th{padding:6px 8px;text-align:left;font-weight:600;font-size:9px}tbody tr:nth-child(even){background:#f4f7fb}tbody tr{border-bottom:1px solid #e8edf5}tbody td{padding:5px 8px;vertical-align:top}.ftr{border-top:1px solid #dde3f0;margin-top:16px;padding-top:8px;display:flex;justify-content:space-between;font-size:8.5px;color:#8898b3}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4 landscape}}`;

// ── Crystal Report ────────────────────────────────────────────
let crystalCfg = {};
let wpCfg = {};
let wccCfg = {};
let cwTplCfg = {};
let ahoCfg = {};
let simaCfg = {};
function loadSimaCfg() { try { simaCfg = { ...(db.settings && db.settings['simaTemplateCfg'] && Object.keys(db.settings['simaTemplateCfg']).length ? db.settings['simaTemplateCfg'] : JSON.parse(localStorage.getItem('simaTemplateCfg') || '{}')) }; } catch (e) { simaCfg = {}; } }
let mdCfg = {};
function loadMdCfg() { try { mdCfg = { ...(db.settings && db.settings['mdTemplateCfg'] && Object.keys(db.settings['mdTemplateCfg']).length ? db.settings['mdTemplateCfg'] : JSON.parse(localStorage.getItem('mdTemplateCfg') || '{}')) }; } catch (e) { mdCfg = {}; } }
let cpTplCfg = {};
function loadCpTplCfg() { try { cpTplCfg = { ...(db.settings && db.settings['cpTemplateCfg'] && Object.keys(db.settings['cpTemplateCfg']).length ? db.settings['cpTemplateCfg'] : JSON.parse(localStorage.getItem('cpTemplateCfg') || '{}')) }; } catch (e) { cpTplCfg = {}; } }
let svcCfg = {};
function loadSvcCfg() { try { svcCfg = { ...(db.settings && db.settings['svcTemplateCfg'] && Object.keys(db.settings['svcTemplateCfg']).length ? db.settings['svcTemplateCfg'] : JSON.parse(localStorage.getItem('svcTemplateCfg') || '{}')) }; } catch (e) { svcCfg = {}; } }
function loadCrystalCfg() {
  try { crystalCfg = { ...(db.settings && db.settings['crystalCfg'] && Object.keys(db.settings['crystalCfg']).length ? db.settings['crystalCfg'] : JSON.parse(localStorage.getItem('crystalCfg') || '{}')) }; } catch (e) { crystalCfg = {}; }
  crystalCfg.hdrLeft = crystalCfg.hdrLeft ?? 'O.S.I.R.I.S';
  crystalCfg.hdrCenter = crystalCfg.hdrCenter ?? '';
  crystalCfg.hdrRight = crystalCfg.hdrRight ?? '';
  crystalCfg.hdrBg = crystalCfg.hdrBg ?? '#1a3c6e';
  crystalCfg.ftrLeft = crystalCfg.ftrLeft ?? 'O.S.I.R.I.S Platform';
  crystalCfg.ftrCenter = crystalCfg.ftrCenter ?? 'Confidential';
  crystalCfg.ftrRight = crystalCfg.ftrRight ?? '';
  crystalCfg.logoH = crystalCfg.logoH ?? 40;
  crystalCfg.wmOpacity = crystalCfg.wmOpacity ?? 0.08;
  crystalCfg.wmSize = crystalCfg.wmSize ?? 60;
}

function loadAhoCfg() {
  try { ahoCfg = { ...(db.settings && db.settings['ahoTemplateCfg'] && Object.keys(db.settings['ahoTemplateCfg']).length ? db.settings['ahoTemplateCfg'] : JSON.parse(localStorage.getItem('ahoTemplateCfg') || '{}')) }; } catch (e) { ahoCfg = {}; }
  ahoCfg.hdrBg = ahoCfg.hdrBg ?? '#1e3a5f';
  ahoCfg.companyName = ahoCfg.companyName ?? 'Family';
  ahoCfg.companyDept = ahoCfg.companyDept ?? 'Information Technology Division';
  ahoCfg.companyEmail = ahoCfg.companyEmail ?? 'support@family.com.qa';
  ahoCfg.logoH = ahoCfg.logoH ?? 50;
  ahoCfg.wmOpacity = ahoCfg.wmOpacity ?? 0.07;
  ahoCfg.wmSize = ahoCfg.wmSize ?? 60;
  ahoCfg.tncText = ahoCfg.tncText ?? `The Asset issued solely used for official purpose and must follow IT Policies at all time.\nThe Asset requisition form has to be signed before taking possession of the asset.\nEmployee can mention necessary specification needed for their job function before taking handover from the IT Department.\nAny additional software/hardware required by employee should be clearly communicated through mail. Management is at the sole discretion on approving such requests.\nIn case of any malfunction, employees are required to report the same to the IT Department.\nEmployees may not take the Asset for repair to any external agency or vendor at any point of time.\nThe Asset should be returned to the IT Department in case of leaving the organization or if they do not intend to use it for any reason or if travelling out of country.\nThe employee shall be liable to replace or pay an equivalent amount in case of theft, loss or damage. The organization retains the right to deduct the same from the salary.`;
  ahoCfg.ackText = ahoCfg.ackText ?? 'I hereby acknowledge that I have received the above-mentioned assets. I also have read and understood the terms and condition written above and agreed to abide them at all time.';
}
function loadWpCfg() {
  try { wpCfg = { ...(db.settings && db.settings['wpTemplateCfg'] && Object.keys(db.settings['wpTemplateCfg']).length ? db.settings['wpTemplateCfg'] : JSON.parse(localStorage.getItem('wpTemplateCfg') || '{}')) }; } catch (e) { wpCfg = {}; }
  wpCfg.hdrLeft = wpCfg.hdrLeft ?? 'O.S.I.R.I.S';
  wpCfg.hdrCenter = wpCfg.hdrCenter ?? '';
  wpCfg.hdrRight = wpCfg.hdrRight ?? '';
  wpCfg.hdrBg = wpCfg.hdrBg ?? '#0369a1';
  wpCfg.ftrLeft = wpCfg.ftrLeft ?? 'O.S.I.R.I.S Platform';
  wpCfg.ftrCenter = wpCfg.ftrCenter ?? 'Confidential — Work Permit';
  wpCfg.ftrRight = wpCfg.ftrRight ?? '';
  wpCfg.logoH = wpCfg.logoH ?? 40;
  wpCfg.wmOpacity = wpCfg.wmOpacity ?? 0.08;
  wpCfg.wmSize = wpCfg.wmSize ?? 60;
  wpCfg.wpDefaultSafety = wpCfg.wpDefaultSafety ?? 'PPE required at all times\nArea must be barricaded\nFire extinguisher on standby\nWork permit must be displayed at site\nEmergency contacts must be notified';
  wpCfg.wpConditions = wpCfg.wpConditions ?? 'This permit is valid only for the work described above, at the specified location, during the stated validity period. Work must stop immediately if conditions change. This permit must be displayed at the work site at all times. Any deviation from the approved scope requires a new permit.';
}
function loadWccCfg() {
  try { wccCfg = { ...(db.settings && db.settings['wccTemplateCfg'] && Object.keys(db.settings['wccTemplateCfg']).length ? db.settings['wccTemplateCfg'] : JSON.parse(localStorage.getItem('wccTemplateCfg') || '{}')) }; } catch (e) { wccCfg = {}; }
  wccCfg.hdrLeft = wccCfg.hdrLeft ?? 'O.S.I.R.I.S';
  wccCfg.hdrCenter = wccCfg.hdrCenter ?? '';
  wccCfg.hdrRight = wccCfg.hdrRight ?? '';
  wccCfg.hdrBg = wccCfg.hdrBg ?? '#15803d';
  wccCfg.ftrLeft = wccCfg.ftrLeft ?? 'O.S.I.R.I.S Platform';
  wccCfg.ftrCenter = wccCfg.ftrCenter ?? 'Work Completion Certificate';
  wccCfg.ftrRight = wccCfg.ftrRight ?? '';
  wccCfg.logoH = wccCfg.logoH ?? 40;
  wccCfg.wmOpacity = wccCfg.wmOpacity ?? 0.06;
  wccCfg.wmSize = wccCfg.wmSize ?? 55;
  wccCfg.certStatement = wccCfg.certStatement ?? 'This is to certify that the work described herein has been completed satisfactorily, in accordance with the approved work permit, safety requirements, and applicable standards. All areas have been inspected, cleaned, and restored to their original condition.';
  wccCfg.completionRemarks = wccCfg.completionRemarks ?? 'Work completed as per approved scope. No outstanding issues.';
}
function loadCwTplCfg() {
  try { cwTplCfg = { ...(db.settings && db.settings['cwTemplateCfg'] && Object.keys(db.settings['cwTemplateCfg']).length ? db.settings['cwTemplateCfg'] : JSON.parse(localStorage.getItem('cwTemplateCfg') || '{}')) }; } catch (e) { cwTplCfg = {}; }
  cwTplCfg.hdrLeft = cwTplCfg.hdrLeft ?? 'O.S.I.R.I.S';
  cwTplCfg.hdrCenter = cwTplCfg.hdrCenter ?? 'Completed Work Summary';
  cwTplCfg.hdrRight = cwTplCfg.hdrRight ?? '';
  cwTplCfg.hdrBg = cwTplCfg.hdrBg ?? '#1c2952';
  cwTplCfg.ftrLeft = cwTplCfg.ftrLeft ?? 'O.S.I.R.I.S Platform';
  cwTplCfg.ftrCenter = cwTplCfg.ftrCenter ?? 'Confidential — Works Library';
  cwTplCfg.ftrRight = cwTplCfg.ftrRight ?? '';
  cwTplCfg.logoH = cwTplCfg.logoH ?? 40;
  cwTplCfg.wmOpacity = cwTplCfg.wmOpacity ?? 0.08;
  cwTplCfg.wmSize = cwTplCfg.wmSize ?? 60;
}
function getPrintCSS() {
  loadCrystalCfg();
  const h = crystalCfg.hdrBg || '#1a3c6e';
  let css = CSS.replace(/#1a3c6e/g, h);
  if (crystalCfg.wmEnabled) {
    const src = crystalCfg.wmUseLogo ? crystalCfg.logo : (crystalCfg.wm || crystalCfg.logo);
    if (src) { const op = crystalCfg.wmOpacity || 0.08, sz = crystalCfg.wmSize || 60; css += `.wm{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${sz}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${op};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;}`; }
  }
  return css;
}
function getPrintHeader(title, now, by, extra) {
  const cfg = crystalCfg, h = cfg.hdrBg || '#1a3c6e';
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH || 40}px;object-fit:contain;display:block;margin-bottom:4px;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  const left = cfg.hdrLeft || 'O.S.I.R.I.S', ctr = cfg.hdrCenter || '', right = cfg.hdrRight || '';
  const meta = `<strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}${extra ? '<br>' + extra : ''}<br><strong>Currency:</strong> QAR`;
  if (ctr) { return `<div class="hdr" style="display:grid;grid-template-columns:1fr 1fr 1fr;align-items:start"><div>${logo}<div class="logo">${left}</div><div style="font-size:9px;color:#6b7a99;margin-top:2px">${title}</div></div><div style="text-align:center;font-size:11px;font-weight:700;color:${h};align-self:center">${ctr}</div><div class="meta">${right ? `<div style="margin-bottom:3px">${right}</div>` : ''}${meta}</div></div>`; }
  return `<div class="hdr"><div>${logo}<div class="logo">${left}</div><div style="font-size:9px;color:#6b7a99;margin-top:2px">${title}</div></div><div class="meta">${right ? `<div style="margin-bottom:3px">${right}</div>` : ''}${meta}</div></div>`;
}
function getPrintFooter(now, by) {
  const cfg = crystalCfg;
  return `<div class="ftr"><div>${cfg.ftrLeft || 'O.S.I.R.I.S Platform'}</div><div>${cfg.ftrCenter || 'Confidential'}</div><div>${cfg.ftrRight || (now + ' | ' + by)}</div></div>`;
}
function getPrintWatermark() {
  if (!crystalCfg.wmEnabled) return '';
  const src = crystalCfg.wmUseLogo ? crystalCfg.logo : (crystalCfg.wm || crystalCfg.logo);
  return src ? '<div class="wm"></div>' : '';
}
function rCrystalRep() {
  loadCrystalCfg();
  const cfg = crystalCfg;
  document.getElementById('page-admincrystal').innerHTML = `
  <div class="sh"><h2>💎 Crystal Report Designer</h2><div class="ml" style="display:flex;gap:7px">
    <button class="btn bg bs" onclick="previewCrystalRep()">👁️ Preview PDF</button>
    <button class="btn bpr bs" onclick="saveCrystalCfg()">💾 Save Settings</button>
    <button class="btn bd bs" onclick="resetCrystalCfg()">↩️ Reset</button>
  </div></div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;margin-top:15px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
        <div id="cr-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
          ${cfg.logo ? `<img src="${cfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('cr-logo-file').click()">📁 Upload Logo</button>
          ${cfg.logo ? `<button class="btn bd bs" onclick="removeCrLogo()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="cr-logo-file" accept="image/*" onchange="onCrLogoUpload(this)" style="display:none">
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Logo Height: <span id="cr-logo-h-val">${cfg.logoH || 40}</span>px</label>
        <input type="range" id="cr-logo-h" min="20" max="80" value="${cfg.logoH || 40}" style="width:100%;margin-top:6px" oninput="document.getElementById('cr-logo-h-val').textContent=this.value;rCrPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
          <input type="checkbox" id="cr-wm-en" ${cfg.wmEnabled ? 'checked' : ''} onchange="rCrPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
          <input type="checkbox" id="cr-wm-uselogo" ${cfg.wmUseLogo ? 'checked' : ''} onchange="rCrPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem">Use Company Logo as Watermark</span>
        </label>
        <div id="cr-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
          ${cfg.wm ? `<img src="${cfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('cr-wm-file').click()">📁 Upload Watermark</button>
          ${cfg.wm ? `<button class="btn bd bs" onclick="removeCrWm()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="cr-wm-file" accept="image/*" onchange="onCrWmUpload(this)" style="display:none">
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Opacity: <span id="cr-wm-op-val">${Math.round((cfg.wmOpacity || 0.08) * 100)}</span>%</label>
        <input type="range" id="cr-wm-opacity" min="2" max="30" value="${Math.round((cfg.wmOpacity || 0.08) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('cr-wm-op-val').textContent=this.value;rCrPreview()"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Size: <span id="cr-wm-sz-val">${cfg.wmSize || 60}</span>%</label>
        <input type="range" id="cr-wm-size" min="20" max="90" value="${cfg.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('cr-wm-sz-val').textContent=this.value;rCrPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📋 Report Header</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left — Company Name</label>
        <input type="text" id="cr-hdr-l" value="${cfg.hdrLeft || 'O.S.I.R.I.S'}" oninput="rCrPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Centre — Tagline / Heading</label>
        <input type="text" id="cr-hdr-c" value="${cfg.hdrCenter || ''}" placeholder="Optional centre text…" oninput="rCrPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Right — Address / Contact</label>
        <input type="text" id="cr-hdr-r" value="${cfg.hdrRight || ''}" placeholder="Optional right text…" oninput="rCrPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Accent / Theme Colour</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <input type="color" id="cr-accent" value="${cfg.hdrBg || '#1a3c6e'}" oninput="document.getElementById('cr-accent-val').textContent=this.value;rCrPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
          <span id="cr-accent-val" style="font-family:var(--mono);font-size:.78rem">${cfg.hdrBg || '#1a3c6e'}</span>
        </div></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📄 Report Footer</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left Text</label>
        <input type="text" id="cr-ftr-l" value="${cfg.ftrLeft || 'O.S.I.R.I.S Platform'}" oninput="rCrPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Centre Text</label>
        <input type="text" id="cr-ftr-c" value="${cfg.ftrCenter || 'Confidential'}" oninput="rCrPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Right Text <span style="font-weight:400">(blank = auto date/user)</span></label>
        <input type="text" id="cr-ftr-r" value="${cfg.ftrRight || ''}" placeholder="Auto: date | user" oninput="rCrPreview()" style="margin-top:5px"></div>
      </div>
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample report layout</span></h2></div>
      <div id="cr-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:24px 28px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:520px"></div>
    </div>
  </div>`;
  rCrPreview();
}
function getCrFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return { logo: crystalCfg.logo || '', wm: crystalCfg.wm || '', logoH: g('cr-logo-h', crystalCfg.logoH || 40), wmEnabled: g('cr-wm-en', crystalCfg.wmEnabled || false), wmUseLogo: g('cr-wm-uselogo', crystalCfg.wmUseLogo || false), wmOpacity: g('cr-wm-opacity', Math.round((crystalCfg.wmOpacity || 0.08) * 100)) / 100, wmSize: g('cr-wm-size', crystalCfg.wmSize || 60), hdrLeft: g('cr-hdr-l', crystalCfg.hdrLeft || 'O.S.I.R.I.S'), hdrCenter: g('cr-hdr-c', crystalCfg.hdrCenter || ''), hdrRight: g('cr-hdr-r', crystalCfg.hdrRight || ''), hdrBg: g('cr-accent', crystalCfg.hdrBg || '#1a3c6e'), ftrLeft: g('cr-ftr-l', crystalCfg.ftrLeft || 'O.S.I.R.I.S Platform'), ftrCenter: g('cr-ftr-c', crystalCfg.ftrCenter || 'Confidential'), ftrRight: g('cr-ftr-r', crystalCfg.ftrRight || ''), };
}
function rCrPreview() {
  const cfg = getCrFormValues(), h = cfg.hdrBg || '#1a3c6e';
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  let wmHtml = '';
  if (cfg.wmEnabled) { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); if (src) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH}px;object-fit:contain;display:block;margin-bottom:4px">` : '';
  let hdrHtml;
  if (cfg.hdrCenter) { hdrHtml = `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;align-items:start;border-bottom:2px solid ${h};padding-bottom:10px;margin-bottom:14px"><div>${logo}<div style="font-size:15px;font-weight:800;color:${h}">${cfg.hdrLeft}</div><div style="font-size:8px;color:#6b7a99;margin-top:2px">Sample Report</div></div><div style="text-align:center;font-size:11px;font-weight:700;color:${h};align-self:center">${cfg.hdrCenter}</div><div style="text-align:right;font-size:8.5px;color:#555;line-height:1.7">${cfg.hdrRight ? `<div style="margin-bottom:2px">${cfg.hdrRight}</div>` : ''}<strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div></div>`; }
  else { hdrHtml = `<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${h};padding-bottom:10px;margin-bottom:14px"><div>${logo}<div style="font-size:15px;font-weight:800;color:${h}">${cfg.hdrLeft}</div><div style="font-size:8px;color:#6b7a99;margin-top:2px">Sample Report</div></div><div style="text-align:right;font-size:8.5px;color:#555;line-height:1.7">${cfg.hdrRight ? `<div style="margin-bottom:2px">${cfg.hdrRight}</div>` : ''}<strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div></div>`; }
  const sampleTable = `<h3 style="font-size:10px;color:${h};margin:10px 0 6px;padding-bottom:3px;border-bottom:1px solid #e8edf5">Sample Data Table (3 records)</h3><table style="width:100%;border-collapse:collapse;font-size:9px"><thead style="background:${h};color:#fff"><tr><th style="padding:5px 8px;text-align:left">Item / Description</th><th style="padding:5px 8px;text-align:left">Category</th><th style="padding:5px 8px;text-align:left">Status</th><th style="padding:5px 8px;text-align:left">Est. Cost</th></tr></thead><tbody><tr><td style="padding:4px 8px;border-bottom:1px solid #e8edf5"><strong>HP LaserJet Toner</strong></td><td style="padding:4px 8px;border-bottom:1px solid #e8edf5">Consumables</td><td style="padding:4px 8px;border-bottom:1px solid #e8edf5">Active</td><td style="padding:4px 8px;border-bottom:1px solid #e8edf5">QAR 250.00</td></tr><tr style="background:#f4f7fb"><td style="padding:4px 8px;border-bottom:1px solid #e8edf5"><strong>Microsoft Office 365</strong></td><td style="padding:4px 8px;border-bottom:1px solid #e8edf5">Software</td><td style="padding:4px 8px;border-bottom:1px solid #e8edf5">Pending</td><td style="padding:4px 8px;border-bottom:1px solid #e8edf5">QAR 800.00</td></tr><tr><td style="padding:4px 8px"><strong>Cisco Switch 24-Port</strong></td><td style="padding:4px 8px">Networking</td><td style="padding:4px 8px">Active</td><td style="padding:4px 8px">QAR 1,200.00</td></tr></tbody></table>`;
  const ftrRight = cfg.ftrRight || `${now} | ${by}`;
  const ftrHtml = `<div style="border-top:1px solid #dde3f0;margin-top:14px;padding-top:7px;display:flex;justify-content:space-between;font-size:8px;color:#8898b3"><div>${cfg.ftrLeft}</div><div>${cfg.ftrCenter}</div><div>${ftrRight}</div></div>`;
  const wrap = document.getElementById('cr-preview-wrap');
  if (wrap) wrap.innerHTML = wmHtml + hdrHtml + sampleTable + ftrHtml;
}
function saveCrystalCfg() {
  const vals = getCrFormValues(); crystalCfg = { ...vals, logo: crystalCfg.logo || '', wm: crystalCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['crystalCfg'] = crystalCfg;
  api('PUT', '/api/app-settings/crystalCfg', crystalCfg).then(() => toast('Crystal Report settings saved', 'success')).catch(() => toast('Failed to save settings', 'error'));
}
function resetCrystalCfg() { if (!confirm('Reset Crystal Report settings to defaults?')) return; crystalCfg = {}; if (db.settings) db.settings['crystalCfg'] = {}; api('PUT', '/api/app-settings/crystalCfg', {}).catch(() => { }); loadCrystalCfg(); rCrystalRep(); toast('Reset to defaults', 'info'); }
function onCrLogoUpload(input) { const file = input.files[0]; if (!file) return; const reader = new FileReader(); reader.onload = e => { crystalCfg.logo = e.target.result; const prev = document.getElementById('cr-logo-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:60px;max-width:100%;object-fit:contain">`; rCrPreview(); }; reader.readAsDataURL(file); }
function removeCrLogo() { crystalCfg.logo = ''; rCrystalRep(); }
function onCrWmUpload(input) { const file = input.files[0]; if (!file) return; const reader = new FileReader(); reader.onload = e => { crystalCfg.wm = e.target.result; const prev = document.getElementById('cr-wm-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`; rCrPreview(); }; reader.readAsDataURL(file); }
function removeCrWm() { crystalCfg.wm = ''; rCrystalRep(); }
function previewCrystalRep() { saveCrystalCfg(); printRep('stock'); }
function getWpPrintHeader(title, now, by, extra) {
  const c = wpCfg, h = c.hdrBg || '#0369a1';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 40}px;object-fit:contain;display:block;margin-bottom:4px;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  const left = c.hdrLeft || 'O.S.I.R.I.S', ctr = c.hdrCenter || '', right = c.hdrRight || '';
  const meta = `<strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}${extra ? '<br>' + extra : ''}`;
  if (ctr) { return `<div class="hdr" style="display:grid;grid-template-columns:1fr 1fr 1fr;align-items:start"><div>${logo}<div class="logo">${left}</div><div style="font-size:9px;color:#6b7a99;margin-top:2px">${title}</div></div><div style="text-align:center;font-size:11px;font-weight:700;color:${h};align-self:center">${ctr}</div><div class="meta">${right ? `<div style="margin-bottom:3px">${right}</div>` : ''}${meta}</div></div>`; }
  return `<div class="hdr"><div>${logo}<div class="logo">${left}</div><div style="font-size:9px;color:#6b7a99;margin-top:2px">${title}</div></div><div class="meta">${right ? `<div style="margin-bottom:3px">${right}</div>` : ''}${meta}</div></div>`;
}
function getWpPrintFooter(now, by) {
  const c = wpCfg;
  return `<div class="ftr"><div>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</div><div>${c.ftrCenter || 'Confidential — Work Permit'}</div><div>${c.ftrRight || (now + ' | ' + by)}</div></div>`;
}
function getWpPrintWatermark() {
  if (!wpCfg.wmEnabled) return '';
  const src = wpCfg.wmUseLogo ? wpCfg.logo : (wpCfg.wm || wpCfg.logo);
  return src ? `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${wpCfg.wmSize || 60}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${wpCfg.wmOpacity || 0.08};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>` : '';
}

function previewWorkPermitSample() {
  loadWpCfg();
  const cfg = wpCfg, now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  const h = cfg.hdrBg || '#0369a1';
  const typeColor = '#ef4444', typeIcon = '🔥';
  const statusColor = '#16a34a';
  const safetyLines = (cfg.wpDefaultSafety || 'PPE required at all times\nArea must be barricaded\nFire extinguisher on standby').split('\n').filter(Boolean);
  const sample = { pno: 'WP-0001', ptype: 'Hot Work', loc: 'Server Room — Building A', issuedTo: 'IT Maintenance Team', dept: 'Information Technology', vfrom: '2026-05-08', vto: '2026-05-09', appr: 'John Smith', issby: 'Safety Officer', desc: 'Welding and cutting works for server rack installation. All combustible materials to be removed from the work area before commencing.', notes: 'Ensure fire watch is maintained for 30 minutes after work completion.' };
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH || 40}px;object-fit:contain;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Work Permit — Sample</title><style>
    *{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:20px 24px}
    .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:12px;margin-bottom:14px}
    .logo-area{display:flex;align-items:center;gap:12px}.co{font-size:16px;font-weight:800;color:${h}}.sub{font-size:9px;color:#6b7a99;margin-top:2px}
    .permit-badge{background:${typeColor};color:#fff;padding:6px 16px;border-radius:6px;font-size:11px;font-weight:700;text-align:right}
    .permit-no{font-size:18px;font-weight:900;color:${h};font-family:monospace;margin-bottom:6px}.status-badge{display:inline-block;background:${statusColor};color:#fff;padding:3px 10px;border-radius:4px;font-size:9px;font-weight:700}
    .g2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px}.sec{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px}
    .st{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:6px;padding-bottom:3px;border-bottom:1px solid #e8edf5;letter-spacing:.8px}
    .row{display:flex;margin-bottom:4px}.lbl{font-weight:600;color:#374151;width:110px;flex-shrink:0;font-size:9.5px}.val{color:#1f2937;font-size:9.5px}
    .safety-box{border:1px solid ${typeColor}44;background:${typeColor}08;border-radius:6px;padding:10px 12px;margin-bottom:10px}
    .safety-item{display:flex;align-items:flex-start;gap:6px;margin-bottom:4px;font-size:9.5px}.cb{width:10px;height:10px;border:1px solid #374151;border-radius:2px;flex-shrink:0;margin-top:1px}
    .sg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-top:18px}.sb{border-top:2px solid #374151;padding-top:6px;font-size:8.5px;color:#6b7a99;text-align:center}
    .ftr{border-top:1px solid #dde3f0;margin-top:14px;padding-top:7px;display:flex;justify-content:space-between;font-size:8px;color:#8898b3}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}
  </style></head><body>
  ${getWpPrintWatermark()}
  <div class="hdr">
    <div class="logo-area"><div>${logo}</div><div><div class="co">${cfg.hdrLeft || 'O.S.I.R.I.S'}</div><div class="sub">${cfg.hdrCenter || cfg.hdrRight || 'Work Permit Document'}</div></div></div>
    <div style="text-align:right">
      <div class="permit-badge">${typeIcon} ${sample.ptype.toUpperCase()} PERMIT</div>
      <div style="margin-top:8px"><span class="permit-no">${sample.pno}</span></div>
      <div><span class="status-badge">ACTIVE</span></div>
    </div>
  </div>
  <div class="g2">
    <div class="sec"><div class="st">Permit Details</div>
      <div class="row"><span class="lbl">Permit No.</span><span class="val"><strong>${sample.pno}</strong></span></div>
      <div class="row"><span class="lbl">Permit Type</span><span class="val">${typeIcon} ${sample.ptype}</span></div>
      <div class="row"><span class="lbl">Location</span><span class="val">${sample.loc}</span></div>
      <div class="row"><span class="lbl">Department</span><span class="val">${sample.dept}</span></div>
    </div>
    <div class="sec"><div class="st">Personnel</div>
      <div class="row"><span class="lbl">Issued To</span><span class="val"><strong>${sample.issuedTo}</strong></span></div>
      <div class="row"><span class="lbl">Issued By</span><span class="val">${sample.issby}</span></div>
      <div class="row"><span class="lbl">Approved By</span><span class="val">${sample.appr}</span></div>
      <div class="row"><span class="lbl">Valid From</span><span class="val">${sample.vfrom}</span></div>
      <div class="row"><span class="lbl">Valid To</span><span class="val">${sample.vto}</span></div>
    </div>
  </div>
  <div class="sec" style="margin-bottom:10px"><div class="st">Work Description</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${sample.desc}</div></div>
  <div class="safety-box">
    <div class="st" style="color:${typeColor}">⚠️ Safety Requirements &amp; Precautions</div>
    ${safetyLines.map(l => `<div class="safety-item"><div class="cb"></div><span>${l}</span></div>`).join('')}
  </div>
  <div class="sec" style="margin-bottom:10px"><div class="st">Additional Notes</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${sample.notes}</div></div>
  <div style="border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;margin-bottom:14px;background:#fafbfc">
    <div class="st">⚠️ Permit Conditions</div>
    <div style="font-size:9.5px;line-height:1.7;margin-top:4px">${cfg.wpConditions || 'This permit is valid only for the work described above, at the specified location, during the stated validity period.'}</div>
  </div>
  <div class="sg">
    <div class="sb"><div style="height:40px"></div>Issued By<br><strong>${sample.issby}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
    <div class="sb"><div style="height:40px"></div>Approved By<br><strong>${sample.appr}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
    <div class="sb"><div style="height:40px"></div>Received By<br><strong>${sample.issuedTo}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
  </div>
  ${getWpPrintFooter(now, by)}
  </body></html>`);
}

function rAdminTemplate(tab) {
  if (!tab) tab = window._tplTab || 'wp';
  window._tplTab = tab;
  if (tab === 'aho') { rAhoTemplate(); return; }
  if (tab === 'sima') { rSimaTemplate(); return; }
  if (tab === 'md') { rMdTemplate(); return; }
  if (tab === 'cp') { rCpTemplate(); return; }
  if (tab === 'cw') { rCwTemplateTab(); return; }
  if (tab === 'svc') { rSvcTemplate(); return; }
  loadWpCfg(); loadWccCfg();
  const isWp = tab === 'wp';
  const cfg = isWp ? wpCfg : wccCfg;
  const PFX = isWp ? 'wptpl' : 'wcctpl';
  const accentDef = isWp ? '#0369a1' : '#15803d';
  const ftrCDef = isWp ? 'Confidential — Work Permit' : 'Work Completion Certificate';

  const panelLogo = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
    <div id="${PFX}-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
      ${cfg.logo ? `<img src="${cfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button class="btn bg bs" onclick="document.getElementById('${PFX}-logo-file').click()">📁 Upload Logo</button>
      ${cfg.logo ? `<button class="btn bd bs" onclick="${isWp ? 'removeWpTplLogo' : 'removeWccTplLogo'}()">✕ Remove</button>` : ''}
    </div>
    <input type="file" id="${PFX}-logo-file" accept="image/*" onchange="${isWp ? 'onWpTplLogoUpload' : 'onWccTplLogoUpload'}(this)" style="display:none">
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Logo Height: <span id="${PFX}-logo-h-val">${cfg.logoH || 40}</span>px</label>
    <input type="range" id="${PFX}-logo-h" min="20" max="80" value="${cfg.logoH || 40}" style="width:100%;margin-top:6px" oninput="document.getElementById('${PFX}-logo-h-val').textContent=this.value;${isWp ? 'rWpPreview' : 'rWccPreview'}()"></div>
  </div>`;

  const panelWm = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
      <input type="checkbox" id="${PFX}-wm-en" ${cfg.wmEnabled ? 'checked' : ''} onchange="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="width:15px;height:15px">
      <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
    </label>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
      <input type="checkbox" id="${PFX}-wm-uselogo" ${cfg.wmUseLogo ? 'checked' : ''} onchange="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="width:15px;height:15px">
      <span style="font-size:.83rem">Use Company Logo as Watermark</span>
    </label>
    <div id="${PFX}-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
      ${cfg.wm ? `<img src="${cfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button class="btn bg bs" onclick="document.getElementById('${PFX}-wm-file').click()">📁 Upload Watermark</button>
      ${cfg.wm ? `<button class="btn bd bs" onclick="${isWp ? 'removeWpTplWm' : 'removeWccTplWm'}()">✕ Remove</button>` : ''}
    </div>
    <input type="file" id="${PFX}-wm-file" accept="image/*" onchange="${isWp ? 'onWpTplWmUpload' : 'onWccTplWmUpload'}(this)" style="display:none">
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Opacity: <span id="${PFX}-wm-op-val">${Math.round((cfg.wmOpacity || 0.08) * 100)}</span>%</label>
    <input type="range" id="${PFX}-wm-opacity" min="2" max="30" value="${Math.round((cfg.wmOpacity || 0.08) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('${PFX}-wm-op-val').textContent=this.value;${isWp ? 'rWpPreview' : 'rWccPreview'}()"></div>
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Size: <span id="${PFX}-wm-sz-val">${cfg.wmSize || 60}</span>%</label>
    <input type="range" id="${PFX}-wm-size" min="20" max="90" value="${cfg.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('${PFX}-wm-sz-val').textContent=this.value;${isWp ? 'rWpPreview' : 'rWccPreview'}()"></div>
  </div>`;

  const panelHdr = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>📋 Document Header</h2></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left — Company Name</label>
    <input type="text" id="${PFX}-hdr-l" value="${cfg.hdrLeft || 'O.S.I.R.I.S'}" oninput="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="margin-top:5px"></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Centre — Tagline / Sub-heading</label>
    <input type="text" id="${PFX}-hdr-c" value="${cfg.hdrCenter || ''}" placeholder="Optional centre text…" oninput="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="margin-top:5px"></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Right — Address / Contact</label>
    <input type="text" id="${PFX}-hdr-r" value="${cfg.hdrRight || ''}" placeholder="Optional right text…" oninput="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="margin-top:5px"></div>
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Accent / Theme Colour</label>
    <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
      <input type="color" id="${PFX}-accent" value="${cfg.hdrBg || accentDef}" oninput="document.getElementById('${PFX}-accent-val').textContent=this.value;${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
      <span id="${PFX}-accent-val" style="font-family:var(--mono);font-size:.78rem">${cfg.hdrBg || accentDef}</span>
    </div></div>
  </div>`;

  const panelFtr = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left Text</label>
    <input type="text" id="${PFX}-ftr-l" value="${cfg.ftrLeft || 'O.S.I.R.I.S Platform'}" oninput="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="margin-top:5px"></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Centre Text</label>
    <input type="text" id="${PFX}-ftr-c" value="${cfg.ftrCenter || ftrCDef}" oninput="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="margin-top:5px"></div>
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Right Text <span style="font-weight:400">(blank = auto date/user)</span></label>
    <input type="text" id="${PFX}-ftr-r" value="${cfg.ftrRight || ''}" placeholder="Auto: date | user" oninput="${isWp ? 'rWpPreview' : 'rWccPreview'}()" style="margin-top:5px"></div>
  </div>`;

  const panelWpExtra = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>⚠️ Safety &amp; Conditions</h2></div>
    <div class="fgrp" style="margin-bottom:12px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Default Safety Requirements</label>
      <div style="font-size:.7rem;color:var(--muted);margin:4px 0 6px">One per line — becomes checklist on printed permit &amp; pre-fills new permits.</div>
      <textarea id="tpl-wp-safety" rows="6" style="font-size:.8rem;line-height:1.6" oninput="rWpPreview()" placeholder="One safety requirement per line…">${cfg.wpDefaultSafety || ''}</textarea>
    </div>
    <div class="fgrp">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Permit Conditions Text</label>
      <div style="font-size:.7rem;color:var(--muted);margin:4px 0 6px">Printed at the bottom of every work permit.</div>
      <textarea id="tpl-wp-conditions" rows="4" style="font-size:.8rem;line-height:1.6" oninput="rWpPreview()" placeholder="Terms and conditions…">${cfg.wpConditions || ''}</textarea>
    </div>
  </div>`;

  const panelWccExtra = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>📜 Certificate Content</h2></div>
    <div class="fgrp" style="margin-bottom:12px">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Certification Statement</label>
      <div style="font-size:.7rem;color:var(--muted);margin:4px 0 6px">Main declaration text printed on every certificate.</div>
      <textarea id="wcctpl-cert-stmt" rows="5" style="font-size:.8rem;line-height:1.6" oninput="rWccPreview()" placeholder="This is to certify that…">${cfg.certStatement || ''}</textarea>
    </div>
    <div class="fgrp">
      <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Default Completion Remarks</label>
      <div style="font-size:.7rem;color:var(--muted);margin:4px 0 6px">Pre-filled remarks on new certificates.</div>
      <textarea id="wcctpl-remarks" rows="3" style="font-size:.8rem;line-height:1.6" oninput="rWccPreview()" placeholder="Completion remarks…">${cfg.completionRemarks || ''}</textarea>
    </div>
  </div>`;

  const previewId = isWp ? 'wptpl-preview-wrap' : 'wcctpl-preview-wrap';

  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid ${isWp ? 'var(--accent)' : 'transparent'};color:${isWp ? 'var(--accent)' : 'var(--muted)'};background:transparent">🪪 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid ${!isWp ? 'var(--accent)' : 'transparent'};color:${!isWp ? 'var(--accent)' : 'var(--muted)'};background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:${isWp ? '#0369a1' : '#15803d'};color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>${isWp ? '🪪 <strong>Work Permit Template</strong> — Changes reflect on all printed Work Permits' : '📜 <strong>Work Completion Certificate</strong> — Changes reflect on all printed Certificates'}</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="${isWp ? 'previewWorkPermitSample' : 'previewWccSample'}()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="${isWp ? 'saveTemplateCfg' : 'saveWccTemplateCfg'}()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="${isWp ? 'resetTemplateCfg' : 'resetWccTemplateCfg'}()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      ${panelLogo}${panelWm}${panelHdr}${panelFtr}${isWp ? panelWpExtra : panelWccExtra}
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">${isWp ? 'sample work permit' : 'sample completion certificate'} layout</span></h2></div>
      <div id="${previewId}" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:24px 28px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:600px"></div>
    </div>
  </div>`;
  if (isWp) rWpPreview(); else rWccPreview();
}

function getWpCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: wpCfg.logo || '', wm: wpCfg.wm || '',
    logoH: g('wptpl-logo-h', wpCfg.logoH || 40),
    wmEnabled: g('wptpl-wm-en', wpCfg.wmEnabled || false),
    wmUseLogo: g('wptpl-wm-uselogo', wpCfg.wmUseLogo || false),
    wmOpacity: g('wptpl-wm-opacity', Math.round((wpCfg.wmOpacity || 0.08) * 100)) / 100,
    wmSize: g('wptpl-wm-size', wpCfg.wmSize || 60),
    hdrLeft: g('wptpl-hdr-l', wpCfg.hdrLeft || 'O.S.I.R.I.S'),
    hdrCenter: g('wptpl-hdr-c', wpCfg.hdrCenter || ''),
    hdrRight: g('wptpl-hdr-r', wpCfg.hdrRight || ''),
    hdrBg: g('wptpl-accent', wpCfg.hdrBg || '#0369a1'),
    ftrLeft: g('wptpl-ftr-l', wpCfg.ftrLeft || 'O.S.I.R.I.S Platform'),
    ftrCenter: g('wptpl-ftr-c', wpCfg.ftrCenter || 'Confidential — Work Permit'),
    ftrRight: g('wptpl-ftr-r', wpCfg.ftrRight || ''),
    wpDefaultSafety: g('tpl-wp-safety', wpCfg.wpDefaultSafety || ''),
    wpConditions: g('tpl-wp-conditions', wpCfg.wpConditions || ''),
  };
}

function getWccCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: wccCfg.logo || '', wm: wccCfg.wm || '',
    logoH: g('wcctpl-logo-h', wccCfg.logoH || 40),
    wmEnabled: g('wcctpl-wm-en', wccCfg.wmEnabled || false),
    wmUseLogo: g('wcctpl-wm-uselogo', wccCfg.wmUseLogo || false),
    wmOpacity: g('wcctpl-wm-opacity', Math.round((wccCfg.wmOpacity || 0.06) * 100)) / 100,
    wmSize: g('wcctpl-wm-size', wccCfg.wmSize || 55),
    hdrLeft: g('wcctpl-hdr-l', wccCfg.hdrLeft || 'O.S.I.R.I.S'),
    hdrCenter: g('wcctpl-hdr-c', wccCfg.hdrCenter || ''),
    hdrRight: g('wcctpl-hdr-r', wccCfg.hdrRight || ''),
    hdrBg: g('wcctpl-accent', wccCfg.hdrBg || '#15803d'),
    ftrLeft: g('wcctpl-ftr-l', wccCfg.ftrLeft || 'O.S.I.R.I.S Platform'),
    ftrCenter: g('wcctpl-ftr-c', wccCfg.ftrCenter || 'Work Completion Certificate'),
    ftrRight: g('wcctpl-ftr-r', wccCfg.ftrRight || ''),
    certStatement: g('wcctpl-cert-stmt', wccCfg.certStatement || ''),
    completionRemarks: g('wcctpl-remarks', wccCfg.completionRemarks || ''),
  };
}

function rWpPreview() {
  const cfg = getWpCfgFormValues(), h = cfg.hdrBg || '#0369a1';
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  const typeColor = '#ef4444';
  let wmHtml = '';
  if (cfg.wmEnabled) { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); if (src) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH}px;object-fit:contain;display:block;margin-bottom:4px">` : '';
  const safetyLines = (cfg.wpDefaultSafety || 'PPE required\nArea barricaded\nFire extinguisher on standby').split('\n').filter(Boolean).slice(0, 6);
  const hdrHtml = `<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:10px;margin-bottom:12px">
    <div style="display:flex;align-items:center;gap:10px"><div>${logo}</div><div><div style="font-size:14px;font-weight:800;color:${h}">${cfg.hdrLeft}</div><div style="font-size:8px;color:#6b7a99;margin-top:2px">${cfg.hdrCenter || cfg.hdrRight || 'Work Permit Document'}</div></div></div>
    <div style="text-align:right"><div style="background:${typeColor};color:#fff;padding:5px 12px;border-radius:5px;font-size:10px;font-weight:700">🔥 HOT WORK PERMIT</div>
    <div style="font-size:15px;font-weight:900;color:${h};font-family:monospace;margin-top:6px">WP-0001</div>
    <div style="display:inline-block;background:#16a34a;color:#fff;padding:2px 8px;border-radius:3px;font-size:8px;font-weight:700">ACTIVE</div></div>
  </div>`;
  const detailsHtml = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
    <div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px"><div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:5px">Permit Details</div>
      <div style="font-size:8.5px;color:#374151"><strong>Location:</strong> Server Room — Bldg A</div>
      <div style="font-size:8.5px;color:#374151"><strong>Type:</strong> 🔥 Hot Work</div>
      <div style="font-size:8.5px;color:#374151"><strong>Dept:</strong> Information Technology</div>
    </div>
    <div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px"><div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:5px">Personnel</div>
      <div style="font-size:8.5px;color:#374151"><strong>Issued To:</strong> IT Maintenance Team</div>
      <div style="font-size:8.5px;color:#374151"><strong>Approved By:</strong> John Smith</div>
      <div style="font-size:8.5px;color:#374151"><strong>Valid:</strong> 2026-05-08 → 2026-05-09</div>
    </div>
  </div>`;
  const safetyHtml = `<div style="border:1px solid ${typeColor}44;background:${typeColor}08;border-radius:5px;padding:8px 10px;margin-bottom:8px">
    <div style="font-size:7px;font-weight:700;text-transform:uppercase;color:${typeColor};margin-bottom:5px">⚠️ Safety Requirements</div>
    ${safetyLines.map(l => `<div style="display:flex;align-items:center;gap:5px;font-size:8px;margin-bottom:3px"><div style="width:9px;height:9px;border:1px solid #374151;border-radius:2px;flex-shrink:0"></div><span>${l}</span></div>`).join('')}
  </div>`;
  const condHtml = `<div style="border:1px solid #dde3f0;border-radius:5px;padding:7px 10px;margin-bottom:8px;background:#fafbfc">
    <div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px">Permit Conditions</div>
    <div style="font-size:8px;line-height:1.5;color:#555">${(cfg.wpConditions || 'This permit is valid only for the work described above…').substring(0, 200)}</div>
  </div>`;
  const sigHtml = `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:8px">
    ${['Issued By', 'Approved By', 'Received By'].map(s => `<div style="border-top:2px solid #374151;padding-top:5px;font-size:8px;color:#6b7a99;text-align:center">${s}<br><div style="height:28px"></div><span style="font-size:7.5px">Date: ___________</span></div>`).join('')}
  </div>`;
  const ftrHtml = `<div style="border-top:1px solid #dde3f0;padding-top:6px;display:flex;justify-content:space-between;font-size:7.5px;color:#8898b3">
    <div>${cfg.ftrLeft}</div><div>${cfg.ftrCenter}</div><div>${cfg.ftrRight || `${now} | ${by}`}</div>
  </div>`;
  const wrap = document.getElementById('wptpl-preview-wrap');
  if (wrap) wrap.innerHTML = wmHtml + hdrHtml + detailsHtml + safetyHtml + condHtml + sigHtml + ftrHtml;
}

function rWccPreview() {
  const cfg = getWccCfgFormValues(), h = cfg.hdrBg || '#15803d';
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  let wmHtml = '';
  if (cfg.wmEnabled) { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); if (src) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH}px;object-fit:contain;display:block;margin-bottom:4px">` : '';
  const hdrHtml = `<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:10px;margin-bottom:12px">
    <div style="display:flex;align-items:center;gap:10px"><div>${logo}</div><div><div style="font-size:14px;font-weight:800;color:${h}">${cfg.hdrLeft}</div><div style="font-size:8px;color:#6b7a99;margin-top:2px">${cfg.hdrCenter || cfg.hdrRight || 'Work Completion Certificate'}</div></div></div>
    <div style="text-align:right;font-size:8px;color:#555;line-height:1.7"><strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div>
  </div>`;
  const titleHtml = `<div style="text-align:center;margin-bottom:14px">
    <div style="background:${h};color:#fff;padding:12px 0;font-size:15px;font-weight:800;letter-spacing:2px;border-radius:6px;margin-bottom:6px">📜 WORK COMPLETION CERTIFICATE</div>
    <div style="font-size:11px;color:#666;font-family:monospace">WCC-0001 &nbsp;|&nbsp; Ref: WP-0001 &nbsp;|&nbsp; Date: ${now.split(',')[0]}</div>
  </div>`;
  const stmtHtml = `<div style="border:2px solid ${h}33;background:${h}08;border-radius:6px;padding:10px 14px;margin-bottom:10px;text-align:center">
    <div style="font-size:9px;line-height:1.6;color:#374151;font-style:italic">${(cfg.certStatement || 'This is to certify that the work described herein has been completed satisfactorily…').substring(0, 250)}</div>
  </div>`;
  const detailsHtml = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
    <div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px"><div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:5px">Work Details</div>
      <div style="font-size:8.5px;color:#374151"><strong>Permit No.:</strong> WP-0001</div>
      <div style="font-size:8.5px;color:#374151"><strong>Type:</strong> Hot Work</div>
      <div style="font-size:8.5px;color:#374151"><strong>Location:</strong> Server Room</div>
    </div>
    <div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px"><div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:5px">Completion Info</div>
      <div style="font-size:8.5px;color:#374151"><strong>Contractor:</strong> IT Maintenance Team</div>
      <div style="font-size:8.5px;color:#374151"><strong>Completed:</strong> ${now.split(',')[0]}</div>
      <div style="font-size:8.5px;color:#374151"><strong>Status:</strong> <span style="color:#15803d;font-weight:700">✅ COMPLETED</span></div>
    </div>
  </div>`;
  const remarksHtml = cfg.completionRemarks ? `<div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px;margin-bottom:10px;background:#fafbfc">
    <div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px">Completion Remarks</div>
    <div style="font-size:8.5px;color:#374151">${cfg.completionRemarks.substring(0, 150)}</div>
  </div>`: '';
  const sigHtml = `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:8px">
    ${['Project Manager', 'HSE Officer', 'Client Representative'].map(s => `<div style="border-top:2px solid #374151;padding-top:5px;font-size:8px;color:#6b7a99;text-align:center">${s}<br><div style="height:28px"></div><span style="font-size:7.5px">Date: ___________</span></div>`).join('')}
  </div>`;
  const ftrHtml = `<div style="border-top:1px solid #dde3f0;padding-top:6px;display:flex;justify-content:space-between;font-size:7.5px;color:#8898b3">
    <div>${cfg.ftrLeft}</div><div>${cfg.ftrCenter}</div><div>${cfg.ftrRight || `${now} | ${by}`}</div>
  </div>`;
  const wrap = document.getElementById('wcctpl-preview-wrap');
  if (wrap) wrap.innerHTML = wmHtml + hdrHtml + titleHtml + stmtHtml + detailsHtml + remarksHtml + sigHtml + ftrHtml;
}

function rCwTemplateTab() {
  loadCwTplCfg();
  const cfg = cwTplCfg, PFX = 'cwtpl';

  const panelLogo = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
    <div id="${PFX}-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
      ${cfg.logo ? `<img src="${cfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button class="btn bg bs" onclick="document.getElementById('${PFX}-logo-file').click()">📁 Upload Logo</button>
      ${cfg.logo ? `<button class="btn bd bs" onclick="removeCwTplLogo()">✕ Remove</button>` : ''}
    </div>
    <input type="file" id="${PFX}-logo-file" accept="image/*" onchange="onCwTplLogoUpload(this)" style="display:none">
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Logo Height: <span id="${PFX}-logo-h-val">${cfg.logoH || 40}</span>px</label>
    <input type="range" id="${PFX}-logo-h" min="20" max="80" value="${cfg.logoH || 40}" style="width:100%;margin-top:6px" oninput="document.getElementById('${PFX}-logo-h-val').textContent=this.value;rCwPreview()"></div>
  </div>`;

  const panelWm = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
      <input type="checkbox" id="${PFX}-wm-en" ${cfg.wmEnabled ? 'checked' : ''} onchange="rCwPreview()" style="width:15px;height:15px">
      <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
    </label>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
      <input type="checkbox" id="${PFX}-wm-uselogo" ${cfg.wmUseLogo ? 'checked' : ''} onchange="rCwPreview()" style="width:15px;height:15px">
      <span style="font-size:.83rem">Use Company Logo as Watermark</span>
    </label>
    <div id="${PFX}-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
      ${cfg.wm ? `<img src="${cfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button class="btn bg bs" onclick="document.getElementById('${PFX}-wm-file').click()">📁 Upload Watermark</button>
      ${cfg.wm ? `<button class="btn bd bs" onclick="removeCwTplWm()">✕ Remove</button>` : ''}
    </div>
    <input type="file" id="${PFX}-wm-file" accept="image/*" onchange="onCwTplWmUpload(this)" style="display:none">
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Opacity: <span id="${PFX}-wm-op-val">${Math.round((cfg.wmOpacity || 0.08) * 100)}</span>%</label>
    <input type="range" id="${PFX}-wm-opacity" min="2" max="30" value="${Math.round((cfg.wmOpacity || 0.08) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('${PFX}-wm-op-val').textContent=this.value;rCwPreview()"></div>
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Size: <span id="${PFX}-wm-sz-val">${cfg.wmSize || 60}</span>%</label>
    <input type="range" id="${PFX}-wm-size" min="20" max="90" value="${cfg.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('${PFX}-wm-sz-val').textContent=this.value;rCwPreview()"></div>
  </div>`;

  const panelHdr = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>📋 Document Header</h2></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left — Company Name</label>
    <input type="text" id="${PFX}-hdr-l" value="${cfg.hdrLeft || 'O.S.I.R.I.S'}" oninput="rCwPreview()" style="margin-top:5px"></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Centre — Tagline / Sub-heading</label>
    <input type="text" id="${PFX}-hdr-c" value="${cfg.hdrCenter || ''}" placeholder="Optional centre text…" oninput="rCwPreview()" style="margin-top:5px"></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Right — Address / Contact</label>
    <input type="text" id="${PFX}-hdr-r" value="${cfg.hdrRight || ''}" placeholder="Optional right text…" oninput="rCwPreview()" style="margin-top:5px"></div>
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Accent / Theme Colour</label>
    <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
      <input type="color" id="${PFX}-accent" value="${cfg.hdrBg || '#1c2952'}" oninput="document.getElementById('${PFX}-accent-val').textContent=this.value;rCwPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
      <span id="${PFX}-accent-val" style="font-family:var(--mono);font-size:.78rem">${cfg.hdrBg || '#1c2952'}</span>
    </div></div>
  </div>`;

  const panelFtr = `<div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
    <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Left Text</label>
    <input type="text" id="${PFX}-ftr-l" value="${cfg.ftrLeft || 'O.S.I.R.I.S Platform'}" oninput="rCwPreview()" style="margin-top:5px"></div>
    <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Centre Text</label>
    <input type="text" id="${PFX}-ftr-c" value="${cfg.ftrCenter || 'Confidential — Works Library'}" oninput="rCwPreview()" style="margin-top:5px"></div>
    <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em">Right Text <span style="font-weight:400">(blank = auto date)</span></label>
    <input type="text" id="${PFX}-ftr-r" value="${cfg.ftrRight || ''}" placeholder="Auto: date" oninput="rCwPreview()" style="margin-top:5px"></div>
  </div>`;

  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px;flex-wrap:wrap">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🪪 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid var(--accent);color:var(--accent);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:${cfg.hdrBg || '#1c2952'};color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>🗂️ <strong>Works Library Template</strong> — Changes reflect on every printed Completed Work summary</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="previewCwSample()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="saveCwTemplateCfg()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="resetCwTemplateCfg()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      ${panelLogo}${panelWm}${panelHdr}${panelFtr}
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample completed work cover page</span></h2></div>
      <div id="cwtpl-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:24px 28px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:600px"></div>
    </div>
  </div>`;
  rCwPreview();
}

function getCwCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: cwTplCfg.logo || '', wm: cwTplCfg.wm || '',
    logoH: g('cwtpl-logo-h', cwTplCfg.logoH || 40),
    wmEnabled: g('cwtpl-wm-en', cwTplCfg.wmEnabled || false),
    wmUseLogo: g('cwtpl-wm-uselogo', cwTplCfg.wmUseLogo || false),
    wmOpacity: g('cwtpl-wm-opacity', Math.round((cwTplCfg.wmOpacity || 0.08) * 100)) / 100,
    wmSize: g('cwtpl-wm-size', cwTplCfg.wmSize || 60),
    hdrLeft: g('cwtpl-hdr-l', cwTplCfg.hdrLeft || 'O.S.I.R.I.S'),
    hdrCenter: g('cwtpl-hdr-c', cwTplCfg.hdrCenter || ''),
    hdrRight: g('cwtpl-hdr-r', cwTplCfg.hdrRight || ''),
    hdrBg: g('cwtpl-accent', cwTplCfg.hdrBg || '#1c2952'),
    ftrLeft: g('cwtpl-ftr-l', cwTplCfg.ftrLeft || 'O.S.I.R.I.S Platform'),
    ftrCenter: g('cwtpl-ftr-c', cwTplCfg.ftrCenter || 'Confidential — Works Library'),
    ftrRight: g('cwtpl-ftr-r', cwTplCfg.ftrRight || ''),
  };
}

function rCwPreview() {
  const cfg = getCwCfgFormValues(), h = cfg.hdrBg || '#1c2952';
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  let wmHtml = '';
  if (cfg.wmEnabled) { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); if (src) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH}px;object-fit:contain;display:block;margin-bottom:4px">` : '';
  const sample = { work_details: 'Installed new firewall and configured VLAN segmentation for HQ network', status: 'Completed', ticket: 'TCK-2201', quote_number: 'QT-0451', po_number: 'PO-1187', supplier: 'Gulf Networks Trading', client: 'Family Food Centre - Head Office', project_note: 'Firewall replacement Q3', remarks: 'Completed within SLA, no downtime reported', attachments: 'firewall-report.pdf (19 KB)' };
  const hdrHtml = `<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:10px;margin-bottom:12px">
    <div style="display:flex;align-items:center;gap:10px"><div>${logo}</div><div><div style="font-size:14px;font-weight:800;color:${h}">${cfg.hdrLeft}</div><div style="font-size:8px;color:#6b7a99;margin-top:2px">${cfg.hdrCenter || cfg.hdrRight || 'Completed Work Summary'}</div></div></div>
    <div style="text-align:right;font-size:8px;color:#555;line-height:1.7"><strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div>
  </div>`;
  const row = (label, value) => `<div class="row" style="display:flex;margin-bottom:6px"><span style="font-weight:600;color:#374151;width:130px;flex-shrink:0;font-size:9.5px">${label}</span><span style="color:#1f2937;font-size:9.5px">${value}</span></div>`;
  const detailsHtml = `<div style="border:1px solid #dde3f0;border-radius:6px;padding:12px 14px;margin-bottom:10px">
    ${row('Work Details:', sample.work_details)}
    ${row('Status:', sample.status)}
    ${row('Ticket:', sample.ticket)}
    ${row('Quote Number:', sample.quote_number)}
    ${row('PO Number:', sample.po_number)}
    ${row('Supplier:', sample.supplier)}
    ${row('Client:', sample.client)}
    ${row('Project Short Note:', sample.project_note)}
    ${row('Remarks:', sample.remarks)}
  </div>
  <div style="border-top:1px solid #e8edf5;padding-top:10px;margin-bottom:10px">
    ${row('Created By:', by)}
    ${row('Created:', now)}
    ${row('Attachments:', sample.attachments)}
  </div>`;
  const ftrHtml = `<div style="border-top:1px solid #dde3f0;padding-top:6px;display:flex;justify-content:space-between;font-size:7.5px;color:#8898b3">
    <div>${cfg.ftrLeft}</div><div>${cfg.ftrCenter}</div><div>${cfg.ftrRight || now.split(',')[0]}</div>
  </div>`;
  const wrap = document.getElementById('cwtpl-preview-wrap');
  if (wrap) wrap.innerHTML = wmHtml + hdrHtml + detailsHtml + ftrHtml;
}

function saveCwTemplateCfg() {
  const vals = getCwCfgFormValues();
  cwTplCfg = { ...vals, logo: cwTplCfg.logo || '', wm: cwTplCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['cwTemplateCfg'] = cwTplCfg;
  api('PUT', '/api/app-settings/cwTemplateCfg', cwTplCfg).then(() => toast('Works Library template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}
function resetCwTemplateCfg() {
  if (!confirm('Reset Works Library template to defaults?')) return;
  cwTplCfg = {}; if (db.settings) db.settings['cwTemplateCfg'] = {}; api('PUT', '/api/app-settings/cwTemplateCfg', {}).catch(() => { }); loadCwTplCfg(); rAdminTemplate('cw'); toast('Reset to defaults', 'info');
}
function onCwTplLogoUpload(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { cwTplCfg.logo = e.target.result; const prev = document.getElementById('cwtpl-logo-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:60px;max-width:100%;object-fit:contain">`; rCwPreview(); };
  reader.readAsDataURL(file);
}
function removeCwTplLogo() { cwTplCfg.logo = ''; rAdminTemplate('cw'); }
function onCwTplWmUpload(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { cwTplCfg.wm = e.target.result; const prev = document.getElementById('cwtpl-wm-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`; rCwPreview(); };
  reader.readAsDataURL(file);
}
function removeCwTplWm() { cwTplCfg.wm = ''; rAdminTemplate('cw'); }

function previewCwSample() {
  loadCwTplCfg();
  const cfg = cwTplCfg, now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  const h = cfg.hdrBg || '#1c2952';
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH || 40}px;object-fit:contain;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  const wmHtml = cfg.wmEnabled ? `${(() => { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); return src ? `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize || 60}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity || 0.08};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>` : ''; })()}` : '';
  const sample = { work_details: 'Installed new firewall and configured VLAN segmentation for HQ network', status: 'Completed', ticket: 'TCK-2201', quote_number: 'QT-0451', po_number: 'PO-1187', supplier: 'Gulf Networks Trading', client: 'Family Food Centre - Head Office', project_note: 'Firewall replacement Q3', remarks: 'Completed within SLA, no downtime reported', attachments: 'firewall-report.pdf (19 KB)' };
  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Completed Work — Sample</title><style>
    *{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:20px 24px}
    .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:12px;margin-bottom:14px}
    .co{font-size:16px;font-weight:800;color:${h}}.sub{font-size:9px;color:#6b7a99;margin-top:2px}
    .sec{border:1px solid #dde3f0;border-radius:6px;padding:12px 14px;margin-bottom:10px}
    .row{display:flex;margin-bottom:6px}.lbl{font-weight:600;color:#374151;width:130px;flex-shrink:0;font-size:9.5px}.val{color:#1f2937;font-size:9.5px}
    .ftr{border-top:1px solid #dde3f0;margin-top:14px;padding-top:7px;display:flex;justify-content:space-between;font-size:8px;color:#8898b3}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}
  </style></head><body>
  ${wmHtml}
  <div class="hdr">
    <div style="display:flex;align-items:center;gap:12px"><div>${logo}</div><div><div class="co">${cfg.hdrLeft || 'O.S.I.R.I.S'}</div><div class="sub">${cfg.hdrCenter || cfg.hdrRight || 'Completed Work Summary'}</div></div></div>
    <div style="text-align:right;font-size:8.5px;color:#555;line-height:1.7"><strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div>
  </div>
  <div class="sec">
    <div class="row"><span class="lbl">Work Details:</span><span class="val">${sample.work_details}</span></div>
    <div class="row"><span class="lbl">Status:</span><span class="val">${sample.status}</span></div>
    <div class="row"><span class="lbl">Ticket:</span><span class="val">${sample.ticket}</span></div>
    <div class="row"><span class="lbl">Quote Number:</span><span class="val">${sample.quote_number}</span></div>
    <div class="row"><span class="lbl">PO Number:</span><span class="val">${sample.po_number}</span></div>
    <div class="row"><span class="lbl">Supplier:</span><span class="val">${sample.supplier}</span></div>
    <div class="row"><span class="lbl">Client:</span><span class="val">${sample.client}</span></div>
    <div class="row"><span class="lbl">Project Short Note:</span><span class="val">${sample.project_note}</span></div>
    <div class="row"><span class="lbl">Remarks:</span><span class="val">${sample.remarks}</span></div>
  </div>
  <div class="sec">
    <div class="row"><span class="lbl">Created By:</span><span class="val">${by}</span></div>
    <div class="row"><span class="lbl">Created:</span><span class="val">${now}</span></div>
    <div class="row"><span class="lbl">Attachments:</span><span class="val">${sample.attachments}</span></div>
  </div>
  <div class="ftr"><div>${cfg.ftrLeft}</div><div>${cfg.ftrCenter}</div><div>${cfg.ftrRight || now.split(',')[0]}</div></div>
  </body></html>`);
}

function saveTemplateCfg() {
  const vals = getWpCfgFormValues();
  wpCfg = { ...vals, logo: wpCfg.logo || '', wm: wpCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['wpTemplateCfg'] = wpCfg;
  api('PUT', '/api/app-settings/wpTemplateCfg', wpCfg).then(() => toast('Work Permit template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}
function saveWccTemplateCfg() {
  const vals = getWccCfgFormValues();
  wccCfg = { ...vals, logo: wccCfg.logo || '', wm: wccCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['wccTemplateCfg'] = wccCfg;
  api('PUT', '/api/app-settings/wccTemplateCfg', wccCfg).then(() => toast('Certificate template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}
function resetTemplateCfg() {
  if (!confirm('Reset Work Permit template to defaults?')) return;
  wpCfg = {}; if (db.settings) db.settings['wpTemplateCfg'] = {}; api('PUT', '/api/app-settings/wpTemplateCfg', {}).catch(() => { }); loadWpCfg(); rAdminTemplate('wp'); toast('Reset to defaults', 'info');
}
function resetWccTemplateCfg() {
  if (!confirm('Reset Work Completion Certificate template to defaults?')) return;
  wccCfg = {}; if (db.settings) db.settings['wccTemplateCfg'] = {}; api('PUT', '/api/app-settings/wccTemplateCfg', {}).catch(() => { }); loadWccCfg(); rAdminTemplate('wcc'); toast('Reset to defaults', 'info');
}
function onWpTplLogoUpload(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { wpCfg.logo = e.target.result; const prev = document.getElementById('wptpl-logo-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:60px;max-width:100%;object-fit:contain">`; rWpPreview(); };
  reader.readAsDataURL(file);
}
function removeWpTplLogo() { wpCfg.logo = ''; rAdminTemplate('wp'); }
function onWpTplWmUpload(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { wpCfg.wm = e.target.result; const prev = document.getElementById('wptpl-wm-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`; rWpPreview(); };
  reader.readAsDataURL(file);
}
function removeWpTplWm() { wpCfg.wm = ''; rAdminTemplate('wp'); }
function onWccTplLogoUpload(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { wccCfg.logo = e.target.result; const prev = document.getElementById('wcctpl-logo-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:60px;max-width:100%;object-fit:contain">`; rWccPreview(); };
  reader.readAsDataURL(file);
}
function removeWccTplLogo() { wccCfg.logo = ''; rAdminTemplate('wcc'); }
function onWccTplWmUpload(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => { wccCfg.wm = e.target.result; const prev = document.getElementById('wcctpl-wm-prev'); if (prev) prev.innerHTML = `<img src="${e.target.result}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`; rWccPreview(); };
  reader.readAsDataURL(file);
}
function removeWccTplWm() { wccCfg.wm = ''; rAdminTemplate('wcc'); }

function previewWccSample() {
  loadWccCfg();
  const cfg = wccCfg, now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'Admin';
  const h = cfg.hdrBg || '#15803d';
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH || 40}px;object-fit:contain;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  const wmHtml = cfg.wmEnabled ? `${(() => { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); return src ? `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize || 55}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity || 0.06};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>` : ''; })()}` : '';
  const sample = { pno: 'WP-0001', wccNo: 'WCC-0001', ptype: 'Hot Work', loc: 'Server Room — Building A', issuedTo: 'IT Maintenance Team', dept: 'Information Technology', vfrom: '2026-05-08', vto: '2026-05-09', appr: 'John Smith', issby: 'Safety Officer', desc: 'Welding and cutting works for server rack installation.', completedDate: now.split(',')[0] };
  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Work Completion Certificate — Sample</title><style>
    *{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:20px 24px}
    .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:12px;margin-bottom:14px}
    .co{font-size:16px;font-weight:800;color:${h}}.sub{font-size:9px;color:#6b7a99;margin-top:2px}
    .cert-title{text-align:center;background:${h};color:#fff;padding:12px 0;font-size:16px;font-weight:800;letter-spacing:2px;margin-bottom:8px;border-radius:6px}
    .cert-ref{text-align:center;font-size:10px;color:#666;font-family:monospace;margin-bottom:14px}
    .stmt{border:2px solid ${h}33;background:${h}08;border-radius:6px;padding:12px 16px;margin-bottom:14px;text-align:center}
    .stmt p{font-size:10px;line-height:1.7;color:#374151;font-style:italic}
    .g2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
    .sec{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px}.st{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:6px;padding-bottom:3px;border-bottom:1px solid #e8edf5;letter-spacing:.8px}
    .row{display:flex;margin-bottom:4px}.lbl{font-weight:600;color:#374151;width:120px;flex-shrink:0;font-size:9.5px}.val{color:#1f2937;font-size:9.5px}
    .sg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-top:18px}.sb{border-top:2px solid #374151;padding-top:6px;font-size:8.5px;color:#6b7a99;text-align:center}
    .ftr{border-top:1px solid #dde3f0;margin-top:14px;padding-top:7px;display:flex;justify-content:space-between;font-size:8px;color:#8898b3}
    .stamp{display:inline-block;border:3px solid ${h};border-radius:50%;padding:8px 12px;font-size:11px;font-weight:800;color:${h};transform:rotate(-15deg);margin-top:6px;letter-spacing:1px}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}
  </style></head><body>
  ${wmHtml}
  <div class="hdr">
    <div style="display:flex;align-items:center;gap:12px"><div>${logo}</div><div><div class="co">${cfg.hdrLeft || 'O.S.I.R.I.S'}</div><div class="sub">${cfg.hdrCenter || cfg.hdrRight || 'Work Completion Certificate'}</div></div></div>
    <div style="text-align:right;font-size:8.5px;color:#555;line-height:1.7"><strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div>
  </div>
  <div class="cert-title">📜 WORK COMPLETION CERTIFICATE</div>
  <div class="cert-ref">Certificate No: ${sample.wccNo} &nbsp;|&nbsp; Permit Ref: ${sample.pno} &nbsp;|&nbsp; Date: ${sample.completedDate}</div>
  <div class="stmt"><p>${cfg.certStatement || 'This is to certify that the work described herein has been completed satisfactorily, in accordance with the approved work permit, safety requirements, and applicable standards. All areas have been inspected, cleaned, and restored to their original condition.'}</p></div>
  <div class="g2">
    <div class="sec"><div class="st">Work Details</div>
      <div class="row"><span class="lbl">Permit No.</span><span class="val"><strong>${sample.pno}</strong></span></div>
      <div class="row"><span class="lbl">Permit Type</span><span class="val">🔥 ${sample.ptype}</span></div>
      <div class="row"><span class="lbl">Location</span><span class="val">${sample.loc}</span></div>
      <div class="row"><span class="lbl">Department</span><span class="val">${sample.dept}</span></div>
      <div class="row"><span class="lbl">Description</span><span class="val">${sample.desc}</span></div>
    </div>
    <div class="sec"><div class="st">Completion Details</div>
      <div class="row"><span class="lbl">Contractor</span><span class="val"><strong>${sample.issuedTo}</strong></span></div>
      <div class="row"><span class="lbl">Permit Issued By</span><span class="val">${sample.issby}</span></div>
      <div class="row"><span class="lbl">Approved By</span><span class="val">${sample.appr}</span></div>
      <div class="row"><span class="lbl">Valid Period</span><span class="val">${sample.vfrom} → ${sample.vto}</span></div>
      <div class="row"><span class="lbl">Completed On</span><span class="val" style="color:#15803d;font-weight:700">${sample.completedDate}</span></div>
    </div>
  </div>
  ${cfg.completionRemarks ? `<div class="sec" style="margin-bottom:14px"><div class="st">Completion Remarks</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${cfg.completionRemarks}</div></div>` : ''}
  <div class="sg">
    <div class="sb"><div style="height:40px"></div>Project Manager<br><span style="font-size:7.5px">Date: _______________</span></div>
    <div class="sb"><div style="height:40px"></div>HSE Officer<br><span style="font-size:7.5px">Date: _______________</span></div>
    <div class="sb"><div style="height:40px"></div>Client Representative<br><span style="font-size:7.5px">Date: _______________</span></div>
  </div>
  <div class="ftr"><div>${cfg.ftrLeft || 'O.S.I.R.I.S Platform'}</div><div>${cfg.ftrCenter || 'Work Completion Certificate'}</div><div>${cfg.ftrRight || (now + ' | ' + by)}</div></div>
  </body></html>`);
}

function printWCC(id) {
  const p = (db.workPermits || []).find(x => x.id === id);
  if (!p) return;
  loadWccCfg();
  const cfg = wccCfg;
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'System';
  const wo = (db.workOrders || []).find(w => w.id === p.woid);
  const h = cfg.hdrBg || '#15803d';
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH || 40}px;object-fit:contain;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  const wmHtml = cfg.wmEnabled ? `${(() => { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); return src ? `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize || 55}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity || 0.06};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>` : ''; })()}` : '';
  const wccNo = 'WCC-' + p.pno.replace('WP-', '');
  const completedDate = now.split(',')[0];
  const CSS4 = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:20px 24px}.hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${h};padding-bottom:12px;margin-bottom:14px}.co{font-size:16px;font-weight:800;color:${h}}.sub{font-size:9px;color:#6b7a99;margin-top:2px}.cert-title{text-align:center;background:${h};color:#fff;padding:12px 0;font-size:16px;font-weight:800;letter-spacing:2px;margin-bottom:8px;border-radius:6px}.cert-ref{text-align:center;font-size:10px;color:#666;font-family:monospace;margin-bottom:14px}.stmt{border:2px solid ${h}33;background:${h}08;border-radius:6px;padding:12px 16px;margin-bottom:14px;text-align:center}.stmt p{font-size:10px;line-height:1.7;color:#374151;font-style:italic}.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}.sec{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px}.st{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:6px;padding-bottom:3px;border-bottom:1px solid #e8edf5;letter-spacing:.8px}.row{display:flex;margin-bottom:4px}.lbl{font-weight:600;color:#374151;width:120px;flex-shrink:0;font-size:9.5px}.val{color:#1f2937;font-size:9.5px}.sg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-top:18px}.sb{border-top:2px solid #374151;padding-top:6px;font-size:8.5px;color:#6b7a99;text-align:center}.ftr{border-top:1px solid #dde3f0;margin-top:14px;padding-top:7px;display:flex;justify-content:space-between;font-size:8px;color:#8898b3}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}`;
  const typeIcons = { 'Hot Work': '🔥', 'Cold Work': '❄️', 'Confined Space': '🏗️', 'Electrical': '⚡', 'Working at Height': '📐', 'General': '📋', 'Custom': '✏️' };
  const typeIcon = typeIcons[p.ptype] || '📋';
  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Work Completion Certificate ${wccNo}</title><style>${CSS4}</style></head><body>
${wmHtml}
<div class="hdr">
  <div style="display:flex;align-items:center;gap:12px"><div>${logo}</div><div><div class="co">${cfg.hdrLeft || 'O.S.I.R.I.S'}</div><div class="sub">${cfg.hdrCenter || cfg.hdrRight || 'Work Completion Certificate'}</div></div></div>
  <div style="text-align:right;font-size:8.5px;color:#555;line-height:1.7"><strong>Generated:</strong> ${now}<br><strong>By:</strong> ${by}</div>
</div>
<div class="cert-title">📜 WORK COMPLETION CERTIFICATE</div>
<div class="cert-ref">Certificate No: ${wccNo} &nbsp;|&nbsp; Permit Ref: ${p.pno} &nbsp;|&nbsp; Date: ${completedDate}</div>
<div class="stmt"><p>${cfg.certStatement || 'This is to certify that the work described herein has been completed satisfactorily, in accordance with the approved work permit, safety requirements, and applicable standards. All areas have been inspected, cleaned, and restored to their original condition.'}</p></div>
<div class="g2">
  <div class="sec"><div class="st">Work Details</div>
    <div class="row"><span class="lbl">Permit No.</span><span class="val"><strong>${p.pno}</strong></span></div>
    <div class="row"><span class="lbl">Permit Type</span><span class="val">${typeIcon} ${p.ptype}</span></div>
    <div class="row"><span class="lbl">Location</span><span class="val">${p.loc || '—'}</span></div>
    <div class="row"><span class="lbl">Department</span><span class="val">${p.dept || '—'}</span></div>
    ${wo ? `<div class="row"><span class="lbl">Work Order</span><span class="val">${wo.ref} — ${(wo.work || '').substring(0, 35)}</span></div>` : ''}
    ${p.desc ? `<div class="row"><span class="lbl">Description</span><span class="val">${p.desc.substring(0, 80)}</span></div>` : ''}
  </div>
  <div class="sec"><div class="st">Completion Details</div>
    <div class="row"><span class="lbl">Contractor</span><span class="val"><strong>${p.issuedTo || '—'}</strong></span></div>
    <div class="row"><span class="lbl">Issued By</span><span class="val">${p.issby || '—'}</span></div>
    <div class="row"><span class="lbl">Approved By</span><span class="val">${p.appr || '—'}</span></div>
    <div class="row"><span class="lbl">Valid Period</span><span class="val">${p.vfrom || '—'} → ${p.vto || '—'}</span></div>
    <div class="row"><span class="lbl">Completed On</span><span class="val" style="color:#15803d;font-weight:700">✅ ${completedDate}</span></div>
    <div class="row"><span class="lbl">Status</span><span class="val" style="color:#15803d;font-weight:700">${p.status}</span></div>
  </div>
</div>
${p.notes ? `<div class="sec" style="margin-bottom:12px"><div class="st">Notes / Remarks</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${p.notes}</div></div>` : ''}
${cfg.completionRemarks ? `<div class="sec" style="margin-bottom:12px"><div class="st">Completion Remarks</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${cfg.completionRemarks}</div></div>` : ''}
<div class="sg">
  <div class="sb"><div style="height:40px"></div>Project Manager<br><strong>${p.appr || '___________________________'}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
  <div class="sb"><div style="height:40px"></div>HSE Officer<br><strong>${p.issby || '___________________________'}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
  <div class="sb"><div style="height:40px"></div>Client Representative<br><strong>___________________________</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
</div>
<div class="ftr"><div>${cfg.ftrLeft || 'O.S.I.R.I.S Platform'}</div><div>${cfg.ftrCenter || 'Work Completion Certificate'}</div><div>${cfg.ftrRight || (now + ' | ' + by + ' | ' + wccNo)}</div></div>
</body></html>`);
}



function printRep(mod) {
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' }), by = cu?.name || 'System';
  let body = '';
  if (mod === 'stock') {
    const items = db.items, val = items.reduce((s, i) => s + i.qty * (i.cost || 0), 0);
    const cats = {}; items.forEach(i => { if (!cats[i.category]) cats[i.category] = { n: 0, q: 0, l: 0, o: 0 }; cats[i.category].n++; cats[i.category].q += i.qty; if (i.qty === 0) cats[i.category].o++; else if (i.qty <= i.min) cats[i.category].l++; });
    const iss = {}; db.movements.filter(m => m.type === 'out').forEach(m => { if (!iss[m.iname]) iss[m.iname] = { q: 0, c: 0 }; iss[m.iname].q += m.qty; iss[m.iname].c++; }); const top = Object.entries(iss).sort((a, b) => b[1].q - a[1].q).slice(0, 10);
    body = `<div class="kg">${[['Total Items', items.length, 'unique consumables'], ['Total Units', items.reduce((s, i) => s + i.qty, 0), 'across all'], ['Stock Value', 'QAR ' + val.toFixed(2), 'at current cost'], ['Movements', db.movements.length, 'all time'], ['Low/Out', items.filter(i => i.qty <= i.min).length, 'need attention']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Complete Inventory (${items.length} items)</h3>
    <table><thead><tr><th>#</th><th>Item Name</th><th>SKU</th><th>Category</th><th>Qty</th><th>Min</th><th>Unit</th><th>Cost (QAR)</th><th>Value (QAR)</th><th>Date Added</th><th>Status</th></tr></thead><tbody>
    ${items.map((i, n) => `<tr><td>${n + 1}</td><td><strong>${i.name}</strong></td><td style="font-family:monospace;color:#6b7a99">${i.sku || '—'}</td><td>${i.category}</td><td><strong>${i.qty}</strong></td><td>${i.min}</td><td>${i.unit}</td><td>${i.cost ? 'QAR ' + i.cost.toFixed(2) : '—'}</td><td>QAR ${(i.qty * (i.cost || 0)).toFixed(2)}</td><td>${i.ca ? new Date(i.ca).toLocaleDateString('en-GB') : '—'}</td><td>${i.qty === 0 ? '<span style="color:#dc2626">Out</span>' : i.qty <= i.min ? '<span style="color:#d97706">Low</span>' : '<span style="color:#16a34a">OK</span>'}</td></tr>`).join('')}
    </tbody></table>
    <h3>Category Breakdown</h3>
    <table><thead><tr><th>Category</th><th>Items</th><th>Total Qty</th><th>Low</th><th>Out</th></tr></thead><tbody>${Object.entries(cats).map(([c, v]) => `<tr><td>${c}</td><td>${v.n}</td><td>${v.q}</td><td>${v.l || '—'}</td><td>${v.o || '—'}</td></tr>`).join('')}</tbody></table>
    <h3>Top Issued Items</h3>
    <table><thead><tr><th>Rank</th><th>Item</th><th>Total Issued</th><th>Movements</th></tr></thead><tbody>${top.map(([n, v], i) => `<tr><td>#${i + 1}</td><td><strong>${n}</strong></td><td><strong>${v.q}</strong></td><td>${v.c}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#9ca3af">No issue data</td></tr>'}</tbody></table>
    <h3>Pending Requests (${db.requests.filter(r => r.status === 'pending').length})</h3>
    <table><thead><tr><th>Date</th><th>Item</th><th>Qty</th><th>Requester</th><th>Priority</th></tr></thead><tbody>${db.requests.filter(r => r.status === 'pending').map(r => `<tr><td>${new Date(r.ts).toLocaleDateString('en-GB')}</td><td><strong>${r.iname}</strong></td><td>${r.qty}</td><td>${r.req}</td><td>${r.pri.toUpperCase()}</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#16a34a">No pending requests</td></tr>'}</tbody></table>`;
  } else if (mod === 'key') {
    const keys = db.softwareKeys;
    const am = Object.fromEntries(db.softwareApps.map(x => [x.id, x.name]));
    const act = keys.filter(k => k.status === 'active').length, exp = keys.filter(k => k.status === 'expired').length, rev = keys.filter(k => k.status === 'revoked').length;
    body = `<div class="kg">${[['Total Keys', keys.length, 'software licenses'], ['Active', act, 'currently valid'], ['Expired', exp, 'needs renewal'], ['Revoked', rev, 'no longer valid']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Software Keys Register (${keys.length} keys)</h3>
    <table><thead><tr><th>#</th><th>Software</th><th>Version</th><th>Category</th><th>License Key</th><th>Machine / User</th><th>Location / Supplier</th><th>Purchase Date</th><th>Expiry Date</th><th>Status</th></tr></thead><tbody>
    ${keys.map((k, n) => `<tr><td>${n + 1}</td><td><strong>${am[k.name] || k.name}</strong></td><td>${k.ver || '—'}</td><td>${k.cat}</td><td style="font-family:monospace">${k.key}</td><td>${[k.mach, k.user].filter(Boolean).join(' / ') || '—'}</td><td>${k.ploc === 'online' ? 'Online' : k.ploc === 'offline' ? 'Offline' : ''} ${k.sup ? `(${k.sup})` : ''}</td><td>${k.pdate || '—'}</td><td>${k.edate || '—'}</td><td>${k.status === 'active' ? '<span style="color:#16a34a">Active</span>' : k.status === 'expired' ? '<span style="color:#d97706">Expired</span>' : '<span style="color:#dc2626">Revoked</span>'}</td></tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#9ca3af">No keys found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'asset') {
    const assets = db.assets, svcs = db.svcRecs, tc = svcs.reduce((s, r) => s + (r.tot || 0), 0), tv = assets.reduce((s, a) => s + (a.pcost || 0), 0);
    body = `<div class="kg">${[['Total Assets', assets.length, 'registered'], ['Asset Value', 'QAR ' + tv.toFixed(2), 'purchase cost'], ['Service Records', svcs.length, 'all time'], ['Service Cost', 'QAR ' + tc.toFixed(2), 'all time'], ['Open Tickets', svcs.filter(s => s.status === 'open' || s.status === 'in_progress').length, 'pending']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Asset Register (${assets.length} assets)</h3>
    <table><thead><tr><th>#</th><th>Asset</th><th>Tag</th><th>Category</th><th>Brand/Model</th><th>Serial</th><th>Location</th><th>Dept</th><th>Assigned To</th><th>Status</th><th>Warranty</th><th>Next Service</th></tr></thead><tbody>
    ${assets.map((a, n) => `<tr><td>${n + 1}</td><td><strong>${a.name}</strong></td><td style="font-family:monospace">${a.tag || '—'}</td><td>${a.cat}</td><td>${[a.brand, a.model].filter(Boolean).join(' ') || '—'}</td><td style="font-family:monospace">${a.serial || '—'}</td><td>${a.loc || '—'}</td><td>${a.dept || '—'}</td><td>${a.asgn || '—'}</td><td>${a.status === 'active' ? '<span style="color:#16a34a">Active</span>' : a.status === 'under_maintenance' ? '<span style="color:#d97706">Maintenance</span>' : '<span style="color:#9ca3af">' + a.status + '</span>'}</td><td>${a.warr || '—'}</td><td>${a.nsvc || '—'}</td></tr>`).join('')}
    </tbody></table>
    <h3>Service & Maintenance Records (${svcs.length})</h3>
    <table><thead><tr><th>Ref</th><th>Date</th><th>Asset</th><th>Type</th><th>Priority</th><th>Status</th><th>Technician</th><th>Problem</th><th>Work Done</th><th>Parts</th><th>Labour (QAR)</th><th>Parts (QAR)</th><th>Total (QAR)</th><th>Downtime</th><th>SLA</th></tr></thead><tbody>
    ${svcs.map(r => `<tr><td style="font-family:monospace">${r.ref || '—'}</td><td>${new Date(r.ts).toLocaleDateString('en-GB')}</td><td><strong>${r.aname}</strong></td><td>${r.stype}</td><td>${r.pri}</td><td>${r.status}</td><td>${r.tech || '—'}</td><td>${r.prob || '—'}</td><td>${r.work || '—'}</td><td>${r.parts || '—'}</td><td>QAR ${r.lab.toFixed(2)}</td><td>QAR ${r.pco.toFixed(2)}</td><td><strong>QAR ${r.tot.toFixed(2)}</strong></td><td>${r.dwn}h</td><td>${r.slabr ? '<span style="color:#dc2626">Breached</span>' : 'OK'}</td></tr>`).join('') || '<tr><td colspan="15" style="text-align:center;color:#9ca3af">No records</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'quote') {
    const qs = db.quotations;
    const pendPo = qs.filter(q => q.postat === 'Pending').length, pendFin = qs.filter(q => q.fdoc === 'Pending').length, pendAppr = qs.filter(q => q.appr).length;
    body = `<div class="kg">${[['Total Quotes', qs.length, 'registered'], ['Pending PO', pendPo, 'awaiting issuance'], ['Pending Finance', pendFin, 'document submission'], ['Pending Approval', pendAppr, 'from management']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>All Quotations (${qs.length} records)</h3>
    <table><thead><tr><th>#</th><th>Quote Number</th><th>Supplier</th><th>Subject</th><th>PO Number</th><th>PO Status</th><th>Approval From</th><th>Finance Status</th><th>Date</th></tr></thead><tbody>
    ${qs.map((q, n) => `<tr><td>${n + 1}</td><td><strong>${q.qnum}</strong></td><td>${q.sup}</td><td>${q.subj || '—'}</td><td style="font-family:monospace">${q.ponum || '—'}</td><td>${q.postat}</td><td>${q.appr || '—'}</td><td>${q.fdoc}</td><td>${q.qdate || '—'}</td></tr>`).join('') || '<tr><td colspan="9" style="text-align:center;color:#9ca3af">No quotations found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'sim' || mod === 'telecom') {
    const sims = db.simCards || [];
    const act = sims.filter(s => s.status === 'Active').length;
    const park = sims.filter(s => s.status === 'Parking').length;
    const term = sims.filter(s => s.status === 'Terminated').length;
    const rei = sims.filter(s => s.status === 'Re issue').length;
    body = `<div class="kg">${[['Total SIMs', sims.length, 'all time'], ['Active', act, 'currently active'], ['Parking', park, 'parked'], ['Terminated', term, 'deactivated']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>All SIM Cards (${sims.length} records)</h3>
    <table><thead><tr><th>#</th><th>Cust ID</th><th>Customer Name</th><th>Service No.</th><th>SIM No.</th><th>Plan</th><th>Employee</th><th>Branch</th><th>Dept</th><th>Status</th><th>Issue Date</th><th>Account</th><th>Remarks</th></tr></thead><tbody>
    ${sims.map((s, n) => `<tr><td>${n + 1}</td><td>${s.custid}</td><td><strong>${s.custname}</strong></td><td style="font-family:monospace">${s.svcnum}</td><td style="font-family:monospace">${s.simnum || '—'}</td><td>${s.plan || '—'}</td><td>${s.empname || '—'}</td><td>${s.branch || '—'}</td><td>${s.dept || '—'}</td><td>${s.status}</td><td>${s.issuedate || '—'}</td><td>${s.account || '—'}</td><td>${s.remarks || '—'}</td></tr>`).join('') || '<tr><td colspan="13" style="text-align:center;color:#9ca3af">No SIM cards found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'device') {
    const devs = db.devices || [];
    const act = devs.filter(d => d.status === 'Active').length;
    const maint = devs.filter(d => d.status === 'Maintenance').length;
    const spare = devs.filter(d => d.status === 'Spare').length;
    body = `<div class="kg">${[['Total Devices', devs.length, 'inventory'], ['Active', act, 'in service'], ['Maintenance', maint, 'under repair'], ['Spare', spare, 'available']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Device Inventory Register (${devs.length} records)</h3>
    <table><thead><tr><th>#</th><th>Device Name</th><th>Type</th><th>Asset Code</th><th>Serial No.</th><th>IP Address</th><th>MAC ID</th><th>Assigned To</th><th>Date</th><th>OS</th><th>Status</th></tr></thead><tbody>
    ${devs.map((d, n) => `<tr><td>${n + 1}</td><td><strong>${d.name}</strong></td><td>${d.type}</td><td>${d.asset || '—'}</td><td style="font-family:monospace">${d.serial || '—'}</td><td style="font-family:monospace">${d.ip || '—'}</td><td style="font-family:monospace">${d.mac || '—'}</td><td>${d.asgn || '—'}</td><td>${d.date ? d.date.slice(0, 10) : '—'}</td><td>${d.os || '—'}</td><td>${d.status}</td></tr>`).join('') || '<tr><td colspan="11" style="text-align:center;color:#9ca3af">No devices found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'purchase') {
    const prs = db.purchaseReqs || [];
    const pend = prs.filter(r => r.status === 'Pending').length;
    const appr = prs.filter(r => r.status === 'Approved').length;
    const cost = prs.reduce((s, r) => s + (r.cost || 0), 0);
    body = `<div class="kg">${[['Total PRs', prs.length, 'all time'], ['Pending', pend, 'awaiting action'], ['Approved', appr, 'processed'], ['Est. Cost', 'QAR ' + cost.toFixed(2), 'total value']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Purchase Requests Register (${prs.length} records)</h3>
    <table><thead><tr><th>PR #</th><th>Item Description</th><th>Category</th><th>Qty</th><th>Est. Cost</th><th>Supplier</th><th>Priority</th><th>Status</th><th>Requested By</th><th>Date</th></tr></thead><tbody>
    ${prs.map(r => `<tr><td style="font-family:monospace">${r.prn}</td><td><strong>${r.desc}</strong></td><td>${r.cat}</td><td>${r.qty}</td><td>QAR ${(r.cost || 0).toFixed(2)}</td><td>${r.sup || '—'}</td><td>${r.pri}</td><td>${r.status}</td><td>${r.rby}</td><td>${r.rdate || '—'}</td></tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#9ca3af">No purchase requests found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'work') {
    const orders = db.workOrders || [];
    const run = orders.filter(o => o.status === 'Running').length;
    const sus = orders.filter(o => o.status === 'Suspended').length;
    const cls = orders.filter(o => o.status === 'Closed').length;
    body = `<div class="kg">${[['Total Orders', orders.length, 'all time'], ['Running', run, 'active'], ['Suspended', sus, 'paused'], ['Closed', cls, 'completed']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Work Management Orders (${orders.length} records)</h3>
    <table><thead><tr><th>Ref #</th><th>Work / Subject</th><th>Assigned To</th><th>Contact</th><th>Assigned Date</th><th>Due Date</th><th>Schedule</th><th>Status</th></tr></thead><tbody>
    ${orders.map(o => `<tr><td style="font-family:monospace">${o.ref}</td><td><strong>${o.work}</strong></td><td>${o.asgn}</td><td>${o.cname || '—'}</td><td>${o.adate}</td><td>${o.ddue}</td><td>${o.sched}</td><td>${o.status}</td></tr>`).join('') || '<tr><td colspan="8" style="text-align:center;color:#9ca3af">No work orders found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'broadband') {
    const bb = db.bbConns || [];
    const act = bb.filter(c => c.status === 'Active').length;
    const cost = bb.filter(c => c.status === 'Active').reduce((s, c) => s + (c.cost || 0), 0);
    body = `<div class="kg">${[['Connections', bb.length, 'total'], ['Active', act, 'in service'], ['Monthly Cost', 'QAR ' + cost.toFixed(2), 'active links'], ['Providers', [...new Set(bb.map(c => c.provider))].length, 'unique vendors']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Broadband Connectivity Register (${bb.length} records)</h3>
    <table><thead><tr><th>Ref</th><th>Provider</th><th>Account</th><th>Type</th><th>Plan</th><th>Branch</th><th>Assigned To</th><th>Monthly Cost</th><th>Contract End</th><th>Status</th></tr></thead><tbody>
    ${bb.map(c => `<tr><td style="font-family:monospace">${c.ref}</td><td><strong>${c.provider}</strong></td><td>${c.account || '—'}</td><td>${c.ctype}</td><td>${c.plan}</td><td>${c.branch}</td><td>${c.asgn || '—'}</td><td>QAR ${(c.cost || 0).toFixed(2)}</td><td>${c.cend || '—'}</td><td>${c.status}</td></tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#9ca3af">No broadband connections found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'renewals') {
    const ren = db.renewals || [];
    const pend = ren.filter(r => r.status === 'Pending').length;
    const ann = ren.reduce((s, r) => s + (r.cost || 0), 0);
    body = `<div class="kg">${[['Total Renewals', ren.length, 'tracked'], ['Pending', pend, 'active'], ['Annual Cost', 'QAR ' + ann.toFixed(2), 'estimated'], ['Vendors', [...new Set(ren.map(r => r.vendor))].length, 'unique']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>License & Service Renewals Register (${ren.length} records)</h3>
    <table><thead><tr><th>License / Service</th><th>Type</th><th>Vendor</th><th>Assigned To</th><th>Due Date</th><th>Cost (QAR)</th><th>Status</th></tr></thead><tbody>
    ${ren.map(r => `<tr><td><strong>${r.name}</strong></td><td>${r.ltype}</td><td>${r.vendor}</td><td>${r.asgn || '—'}</td><td>${r.ddate}</td><td>QAR ${(r.cost || 0).toFixed(2)}</td><td>${r.status}</td></tr>`).join('') || '<tr><td colspan="7" style="text-align:center;color:#9ca3af">No renewals found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'urlcred') {
    const ucs = db.urlCreds || [];
    const up = ucs.filter(u => u.status === 'Up').length;
    const down = ucs.filter(u => u.status === 'Down').length;
    body = `<div class="kg">${[['Total Entries', ucs.length, 'registered'], ['Up', up, 'reachable'], ['Down', down, 'unreachable']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Url & Credentials Register (${ucs.length} records)</h3>
    <table><thead><tr><th>#</th><th>URL</th><th>Website</th><th>Company</th><th>Server</th><th>Link Up Date</th><th>Remarks</th><th>Status</th></tr></thead><tbody>
    ${ucs.map((u, n) => `<tr><td>${n + 1}</td><td style="font-family:monospace;word-break:break-all">${u.url}</td><td>${u.website || '—'}</td><td>${u.company || '—'}</td><td>${u.server || '—'}</td><td style="font-family:monospace">${u.linkUpDate ? u.linkUpDate.slice(0, 10) : '—'}</td><td>${u.remarks || '—'}</td><td>${u.status === 'Up' ? '<span style="color:#16a34a;font-weight:700">🟢 Up</span>' : '<span style="color:#dc2626;font-weight:700">🔴 Down</span>'}</td></tr>`).join('') || '<tr><td colspan="8" style="text-align:center;color:#9ca3af">No entries found</td></tr>'}
    </tbody></table>`;
  } else if (mod === 'service') {
    let recs = [...db.svcRecs].sort((a, b) => b.ts - a.ts);
    const fType = document.getElementById('svr-type')?.value || '';
    const fStatus = document.getElementById('svr-status')?.value || '';
    const fPri = document.getElementById('svr-pri')?.value || '';
    const fFrom = document.getElementById('svr-from')?.value || '';
    const fTo = document.getElementById('svr-to')?.value || '';
    if (fType) recs = recs.filter(r => r.stype === fType);
    if (fStatus) recs = recs.filter(r => r.status === fStatus);
    if (fPri) recs = recs.filter(r => r.pri === fPri);
    if (fFrom) recs = recs.filter(r => r.sched && r.sched >= fFrom);
    if (fTo) recs = recs.filter(r => r.sched && r.sched <= fTo);
    const tc = recs.reduce((s, r) => s + (r.tot || 0), 0);
    const td = recs.reduce((s, r) => s + (r.dwn || 0), 0);
    const slaB = recs.filter(r => r.slabr).length;
    const cols = new Set([...document.querySelectorAll('#svr-cols input[type=checkbox]')].filter(c => c.checked).map(c => c.dataset.col));
    const allColDef = [
      { k: 'ref', h: 'Ref No' }, { k: 'date', h: 'Date' }, { k: 'asset', h: 'Asset' }, { k: 'cat', h: 'Category' },
      { k: 'type', h: 'Service Type' }, { k: 'pri', h: 'Priority' }, { k: 'status', h: 'Status' },
      { k: 'tech', h: 'Technician' }, { k: 'prob', h: 'Problem' }, { k: 'work', h: 'Work Done' },
      { k: 'cost', h: 'Total Cost (QAR)' }, { k: 'dwn', h: 'Downtime (h)' }, { k: 'sla', h: 'SLA' },
      { k: 'sched', h: 'Sched Date' }, { k: 'parts', h: 'Parts Used' }, { k: 'lab', h: 'Labour (QAR)' }, { k: 'pco', h: 'Parts (QAR)' },
    ].filter(c => cols.size === 0 || cols.has(c.k));
    const filterDesc = [fType && `Type: ${fType}`, fStatus && `Status: ${fStatus}`, fPri && `Priority: ${fPri}`, fFrom && `From: ${fFrom}`, fTo && `To: ${fTo}`].filter(Boolean).join(' | ') || 'All Records';
    body = `<div class="kg">${[['Records', recs.length, 'filtered'], ['Total Cost', 'QAR ' + tc.toFixed(2), 'all filtered'], ['Total Downtime', td + 'h', 'all filtered'], ['SLA Breached', slaB, 'records']].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <div style="font-size:8.5px;color:#6b7280;margin:6px 0 10px">Filter: ${filterDesc}</div>
    <h3>Service Maintenance Records (${recs.length} records)</h3>
    <table><thead><tr>${allColDef.map(c => `<th>${c.h}</th>`).join('')}</tr></thead><tbody>
    ${recs.map((r, n) => {
      const td2 = [];
      if (cols.size === 0 || cols.has('ref')) td2.push(`<td style="font-family:monospace">${r.ref || '—'}</td>`);
      if (cols.size === 0 || cols.has('date')) td2.push(`<td style="font-family:monospace">${new Date(r.ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>`);
      if (cols.size === 0 || cols.has('asset')) td2.push(`<td><strong>${r.aname}</strong>${r.atag ? ' [' + r.atag + ']' : ''}</td>`);
      if (cols.size === 0 || cols.has('cat')) td2.push(`<td>${r.acat || '—'}</td>`);
      if (cols.size === 0 || cols.has('type')) td2.push(`<td>${r.stype}</td>`);
      if (cols.size === 0 || cols.has('pri')) td2.push(`<td>${r.pri}</td>`);
      if (cols.size === 0 || cols.has('status')) td2.push(`<td>${r.status}</td>`);
      if (cols.size === 0 || cols.has('tech')) td2.push(`<td>${r.tech || '—'}</td>`);
      if (cols.size === 0 || cols.has('prob')) td2.push(`<td style="max-width:120px;word-wrap:break-word">${r.prob || '—'}</td>`);
      if (cols.size === 0 || cols.has('work')) td2.push(`<td style="max-width:120px;word-wrap:break-word">${r.work || '—'}</td>`);
      if (cols.size === 0 || cols.has('cost')) td2.push(`<td style="font-family:monospace">QAR ${r.tot.toFixed(2)}</td>`);
      if (cols.size === 0 || cols.has('dwn')) td2.push(`<td style="font-family:monospace">${r.dwn}h</td>`);
      if (cols.size === 0 || cols.has('sla')) td2.push(`<td>${r.slabr ? '⚠️ Breached' : '✅ OK'}</td>`);
      if (cols.size === 0 || cols.has('sched')) td2.push(`<td style="font-family:monospace">${r.sched || '—'}</td>`);
      if (cols.size === 0 || cols.has('parts')) td2.push(`<td>${r.parts || '—'}</td>`);
      if (cols.size === 0 || cols.has('lab')) td2.push(`<td style="font-family:monospace">${r.lab.toFixed(2)}</td>`);
      if (cols.size === 0 || cols.has('pco')) td2.push(`<td style="font-family:monospace">${r.pco.toFixed(2)}</td>`);
      return `<tr>${td2.join('')}</tr>`;
    }).join('') || `<tr><td colspan="${allColDef.length}" style="text-align:center;color:#9ca3af">No records match filters</td></tr>`}
    </tbody></table>`;
  } else if (mod === 'misc') {
    const purchases = [...(db.cardPurchases || [])].sort((a, b) => a.slno - b.slno);
    const cfg = db.cardBalanceConfig || {};
    const opening = +cfg.opening_balance || 0;
    const totalQar = purchases.filter(p => p.cur === 'QAR').reduce((s, p) => s + p.amtQar, 0);
    const totalUsd = purchases.filter(p => p.cur === 'USD').reduce((s, p) => s + p.amtUsd, 0);
    const closing = opening - totalQar;
    body = `<div class="kg">${[
      ['Opening Balance', 'QAR ' + opening.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), 'starting balance'],
      ['Total Purchases (QAR)', 'QAR ' + totalQar.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), purchases.filter(p => p.cur === 'QAR').length + ' transactions'],
      ['Total Purchases (USD)', 'USD ' + totalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), purchases.filter(p => p.cur === 'USD').length + ' transactions'],
      ['Closing Balance', 'QAR ' + closing.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), closing < 0 ? 'deficit' : 'remaining'],
      ['Total Records', purchases.length, 'card purchases'],
    ].map(([l, v, s]) => `<div class="kb"><div class="kl">${l}</div><div class="kv" style="${l === 'Closing Balance' && closing < 0 ? 'color:#dc2626' : ''}">${v}</div><div class="ks">${s}</div></div>`).join('')}</div>
    <h3>Card Purchase Register (${purchases.length} records)</h3>
    <table><thead><tr><th>SL No</th><th>Vendor</th><th>Department</th><th>Division</th><th>Invoice Date</th><th>Invoice No</th><th>Adding Date</th><th>Currency</th><th>Amount</th><th>Notes</th></tr></thead><tbody>
    ${purchases.map(p => `<tr>
      <td style="font-family:monospace">${p.slno}</td>
      <td><strong>${p.vendor}</strong></td>
      <td>${p.dept || '—'}</td>
      <td>${p.div || '—'}</td>
      <td style="font-family:monospace">${p.invDate || '—'}</td>
      <td style="font-family:monospace">${p.invNo || '—'}</td>
      <td style="font-family:monospace">${p.addDate || '—'}</td>
      <td><strong>${p.cur}</strong></td>
      <td style="font-family:monospace"><strong>${p.cur === 'QAR' ? 'QAR ' + p.amtQar.toLocaleString(undefined, { minimumFractionDigits: 2 }) : 'USD ' + p.amtUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong></td>
      <td>${p.notes || '—'}</td>
    </tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#9ca3af">No purchases found</td></tr>'}
    </tbody></table>`;
    loadCpTplCfg();
    const _cpC = cpTplCfg, _cpAcc = _cpC.accentColor || '#1a3c6e';
    const _cpLogo = _cpC.logo ? `<img src="${_cpC.logo}" style="height:${_cpC.logoH || 50}px;object-fit:contain;display:block">` : `<div style="font-size:18px;font-weight:800;color:${_cpAcc}">${_cpC.companyName || 'O.S.I.R.I.S'}</div>`;
    let _cpWm = ''; if (_cpC.wmEnabled) { const _s2 = _cpC.wmUseLogo ? _cpC.logo : (_cpC.wm || _cpC.logo); if (_s2) _cpWm = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${_cpC.wmSize || 60}%;aspect-ratio:1;background:url('${_s2}') no-repeat center/contain;opacity:${_cpC.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
    const _cpTitle = _cpC.reportTitle || 'Card Purchase Report';
    const _cpFtr = _cpC.ftrRight || now;
    pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${_cpTitle}</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:24px 28px}.hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${_cpAcc};padding-bottom:12px;margin-bottom:16px}.meta{text-align:right;font-size:9px;color:#555;line-height:1.7}.kg{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:16px}.kb{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;background:#f7f9fc}.kl{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px;letter-spacing:.8px}.kv{font-size:13px;font-weight:800;color:${_cpAcc}}.ks{font-size:8px;color:#8898b3;margin-top:2px}h3{font-size:11px;color:${_cpAcc};margin:12px 0 6px;padding-bottom:4px;border-bottom:1px solid #e8edf5}table{width:100%;border-collapse:collapse;font-size:9.5px}thead{background:${_cpAcc};color:#fff}thead th{padding:6px 8px;text-align:left;font-weight:600;font-size:9px}tbody tr:nth-child(even){background:#f4f7fb}tbody tr{border-bottom:1px solid #e8edf5}tbody td{padding:5px 8px;vertical-align:top}.ftr{border-top:1px solid #dde3f0;margin-top:16px;padding-top:8px;display:flex;justify-content:space-between;font-size:8.5px;color:#8898b3}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}</style></head><body>${_cpWm}<div class="hdr"><div>${_cpLogo}</div><div class="meta"><strong style="font-size:11px;color:${_cpAcc}">${_cpTitle}</strong><br>Generated: ${now}<br>By: ${by}</div></div>${body}<div class="ftr"><span>${_cpC.ftrLeft || 'O.S.I.R.I.S Platform'}</span><span>${_cpC.ftrCenter || 'Card Purchase Report'}</span><span>${_cpFtr}</span></div></body></html>`);
    return;
  }
  const title = mod === 'stock' ? 'Stock Report' : mod === 'key' ? 'Software Keys Report' : mod === 'quote' ? 'Quotations Report' : mod === 'telecom' || mod === 'sim' ? 'SIM Management Report' : mod === 'device' ? 'Device Inventory Report' : mod === 'purchase' ? 'Purchase Requests Report' : mod === 'work' ? 'Work Management Report' : mod === 'broadband' ? 'Broadband Connectivity Report' : mod === 'renewals' ? 'Renewals Report' : mod === 'support' ? 'Support Tickets Report' : mod === 'service' ? 'Service Report' : mod === 'urlcred' ? 'Url & Credentials Report' : mod === 'misc' ? 'Card Purchase Report' : 'Asset Report';
  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>O.S.I.R.I.S — ${title}</title><style>${getPrintCSS()}</style></head><body>
  ${getPrintWatermark()}
  ${getPrintHeader(title, now, by, 'Currency: Qatar Riyals (QAR)')}
  ${body}
  ${getPrintFooter(now, by)}
  </body></html>`);
}

function exportSimExcel() {
  const sims = db.simCards || [];
  let csv = '\uFEFFCust ID,Customer Name,Service No.,SIM No.,Plan,Add-on Plans,Employee,Emp ID,Branch,Dept,Status,Issue Date,SR No.,QID,Account,Remarks\n';
  sims.forEach(s => {
    csv += `"${(s.custid || '').replace(/"/g, '""')}","${(s.custname || '').replace(/"/g, '""')}","${(s.svcnum || '').replace(/"/g, '""')}","${(s.simnum || '').replace(/"/g, '""')}","${(s.plan || '').replace(/"/g, '""')}","${(s.addon || '').replace(/"/g, '""')}","${(s.empname || '').replace(/"/g, '""')}","${(s.empid || '').replace(/"/g, '""')}","${(s.branch || '').replace(/"/g, '""')}","${(s.dept || '').replace(/"/g, '""')}","${s.status}","${(s.issuedate || '').replace(/"/g, '""')}","${(s.srnum || '').replace(/"/g, '""')}","${(s.qid || '').replace(/"/g, '""')}","${(s.account || '').replace(/"/g, '""')}","${(s.remarks || '').replace(/"/g, '""')}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SIM_Report_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── Print individual service record ───────────────────────────
function printSvcRec(id, sampleR, sampleA, sampleCfg, isSample) {
  let r, a;
  if (id) { r = db.svcRecs.find(x => x.id === id); if (!r) return; a = db.assets.find(x => x.id === r.aid) || {}; }
  else { r = sampleR; a = sampleA || {}; }
  if (!sampleCfg) loadSvcCfg();
  const c = sampleCfg || svcCfg;
  const acc = c.accentColor || '#0d9488';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : `<div style="font-size:18px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`;
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const CSS2 = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:11px;color:#1a1a2e;padding:24px 28px;position:relative}.hdr{display:flex;justify-content:space-between;border-bottom:2px solid ${acc};padding-bottom:12px;margin-bottom:16px}.ref{font-size:14px;font-weight:700;color:#1a3c6e}.g2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}.sec{border:1px solid #dde3f0;border-radius:6px;padding:12px 14px}.st{font-size:8.5px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:7px;padding-bottom:4px;border-bottom:1px solid #e8edf5;letter-spacing:.8px}.row{display:flex;margin-bottom:5px}.lbl{font-weight:600;color:#374151;width:115px;flex-shrink:0;font-size:10px}.val{color:#1f2937;font-size:10px}.cb{background:#f0fdfa;border:1px solid #99f6e4;border-radius:6px;padding:10px 14px;margin:12px 0}.cr{display:flex;justify-content:space-between;margin-bottom:4px;font-size:10.5px}.ct{font-weight:800;font-size:13px;color:${acc};border-top:1px solid #99f6e4;padding-top:6px;margin-top:4px}.sg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:18px}.sb{border-top:1px solid #374151;padding-top:6px;font-size:9px;color:#6b7a99;text-align:center}.ftr{border-top:1px solid #dde3f0;margin-top:16px;padding-top:8px;display:flex;justify-content:space-between;font-size:8.5px;color:#8898b3}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:12mm 14mm;size:A4}}`;
  const st = r.status === 'completed' ? '<span style="color:#16a34a;font-weight:700">✅ COMPLETED</span>' : r.status === 'in_progress' ? '<span style="color:#d97706;font-weight:700">🟡 IN PROGRESS</span>' : '<span style="color:#dc2626;font-weight:700">🔴 OPEN</span>';
  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Service Record ${r.ref || r.id}</title><style>${CSS2}</style></head><body>${wmHtml}
<div style="position:relative;z-index:1">
<div class="hdr"><div>${logo}<div style="font-size:9px;color:#6b7a99;margin-top:2px">${c.docTitle || 'Service & Maintenance Record'}</div></div><div style="text-align:right"><div class="ref">Ref: ${r.ref || 'N/A'}</div><div style="font-size:10px;color:#6b7a99">Date: ${new Date(r.ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}</div><div style="margin-top:4px">${st}${isSample ? ' &nbsp;<span style="font-size:9px;color:#f59e0b;font-weight:600">⚠ SAMPLE</span>' : ''}</div></div></div>
<div class="g2">
<div class="sec"><div class="st">Asset Information</div>
<div class="row"><span class="lbl">Maintenance Assets</span><span class="val"><strong>${r.aname}</strong></span></div>
<div class="row"><span class="lbl">Asset Tag</span><span class="val">${r.atag || '—'}</span></div>
<div class="row"><span class="lbl">Category</span><span class="val">${a.cat || r.acat || '—'}</span></div>
<div class="row"><span class="lbl">Brand / Model</span><span class="val">${[a.brand, a.model].filter(Boolean).join(' ') || '—'}</span></div>
<div class="row"><span class="lbl">Serial No.</span><span class="val">${a.serial || '—'}</span></div>
<div class="row"><span class="lbl">Location</span><span class="val">${a.loc || '—'}</span></div>
<div class="row"><span class="lbl">Department</span><span class="val">${a.dept || '—'}</span></div>
<div class="row"><span class="lbl">Assigned To</span><span class="val">${a.asgn || '—'}</span></div>
</div>
<div class="sec"><div class="st">Service Details</div>
<div class="row"><span class="lbl">Service Type</span><span class="val"><strong>${r.stype.toUpperCase()}</strong></span></div>
<div class="row"><span class="lbl">Priority</span><span class="val">${r.pri.toUpperCase()}</span></div>
<div class="row"><span class="lbl">Scheduled</span><span class="val">${r.sched || '—'}</span></div>
<div class="row"><span class="lbl">Started</span><span class="val">${r.start ? new Date(r.start).toLocaleString('en-GB') : '—'}</span></div>
<div class="row"><span class="lbl">Completed</span><span class="val">${r.end ? new Date(r.end).toLocaleString('en-GB') : '—'}</span></div>
<div class="row"><span class="lbl">Next Service</span><span class="val">${r.nsvc || '—'}</span></div>
<div class="row"><span class="lbl">Downtime</span><span class="val">${r.dwn}h</span></div>
<div class="row"><span class="lbl">SLA</span><span class="val">${r.sla}h — ${r.slabr ? '<span style="color:#dc2626;font-weight:600">BREACHED</span>' : '<span style="color:#16a34a;font-weight:600">Within SLA</span>'}</span></div>
</div>
</div>
<div class="sec" style="margin-bottom:10px"><div class="st">Problem Description</div><div style="font-size:10.5px;line-height:1.6">${r.prob || '—'}</div></div>
<div class="sec" style="margin-bottom:10px"><div class="st">Work Done</div><div style="font-size:10.5px;line-height:1.6">${r.work || '—'}</div></div>
<div class="g2">
<div class="sec"><div class="st">Parts Used</div><div style="font-size:10.5px;line-height:1.6">${r.parts || '—'}</div></div>
<div class="sec"><div class="st">Additional Notes</div><div style="font-size:10.5px;line-height:1.6">${r.notes || '—'}</div></div>
</div>
<div class="cb">
<div class="st" style="color:${acc}">Cost Summary</div>
<div class="cr"><span>Labour Cost</span><span>QAR ${r.lab.toFixed(2)}</span></div>
<div class="cr"><span>Parts Cost</span><span>QAR ${r.pco.toFixed(2)}</span></div>
<div class="cr ct"><span>Total Cost</span><span>QAR ${r.tot.toFixed(2)}</span></div>
</div>
<div class="sg">
<div class="sb"><div style="height:34px"></div>Reported By<br><strong>${r.rep || '________________'}</strong></div>
<div class="sb"><div style="height:34px"></div>Technician<br><strong>${r.tech || '________________'}</strong></div>
<div class="sb"><div style="height:34px"></div>Approved By<br><strong>${r.appr || '________________'}</strong></div>
</div>
<div class="ftr"><div>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</div><div>${c.ftrCenter || 'Service & Maintenance Record'}</div><div>${c.ftrRight || (now + ' | ' + (cu?.name || 'System'))}</div></div>
</div>
</body></html>`);
}


// ── KeyVault Dashboard ──────────────────────────────────────────
function rKDash() {
  const keys = db.softwareKeys;
  const am = Object.fromEntries((db.softwareApps || []).map(x => [x.id, x.name]));
  const today = new Date(); today.setHours(0, 0, 0, 0); const nextM = new Date(today.getTime() + 30 * 864e5);
  const act = keys.filter(k => k.status === 'active').length, exp = keys.filter(k => k.status === 'expired').length, rev = keys.filter(k => k.status === 'revoked').length;
  document.getElementById('kkg').innerHTML = kpi('Total Keys', keys.length, 'software licenses', '#3b82f6') + kpi('Active', act, 'currently valid', '#22c55e') + kpi('Expired', exp, 'needs renewal', '#f59e0b') + kpi('Revoked', rev, 'no longer valid', '#ef4444');
  const expList = keys.filter(k => k.status === 'expired' || (k.edate && new Date(k.edate) <= nextM)).sort((a, b) => new Date(a.edate || 0) - new Date(b.edate || 0));
  document.getElementById('kec').textContent = expList.length;
  document.getElementById('kdtb').innerHTML = expList.length ? expList.map(k => { const isExp = k.status === 'expired' || (k.edate && new Date(k.edate) < today); return `<tr><td><strong>${am[k.name] || k.name}</strong>${k.ver ? ` <span style="font-size:.66rem;color:var(--muted)">v${k.ver}</span>` : ''}</td><td><span class="badge binfo">${k.cat}</span></td><td style="font-family:var(--mono);font-size:.68rem;${isExp ? 'color:var(--red)' : ''}">${k.edate || '—'}${isExp ? ' ⚠️' : ''}</td><td>${k.status === 'active' ? '<span class="badge bok">✅ Active</span>' : k.status === 'expired' ? '<span class="badge blow">⚠️ Expired</span>' : '<span class="badge bout">❌ Revoked</span>'}</td></tr>` }).join('') : '<tr><td colspan="4" style="text-align:center;padding:16px;color:var(--muted)">✅ No keys expiring soon</td></tr>';
  renderModuleFeed('krf', 'key');
}

// ── Software Keys ─────────────────────────────────────────────
function rKCatF() { const cats = [...new Set(db.softwareKeys.map(k => k.cat))].filter(Boolean); const w = document.getElementById('kcf'); w.innerHTML = `<span class="chip ${kcf === 'all' ? 'ck' : ''}" data-kc="all">All</span>` + cats.map(c => `<span class="chip ${kcf === c ? 'ck' : ''}" data-kc="${c}">${c}</span>`).join(''); w.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { kcf = c.dataset.kc; rKeys(); })); }
function rKeys(s = '') { rKCatF(); const am = Object.fromEntries(db.softwareApps.map(x => [x.id, x.name])); let keys = db.softwareKeys; if (kcf !== 'all') keys = keys.filter(k => k.cat === kcf); if (s) keys = keys.filter(k => ((am[k.name] || k.name) || '').toLowerCase().includes(s) || (k.key || '').toLowerCase().includes(s) || (k.user || '').toLowerCase().includes(s) || (k.mach || '').toLowerCase().includes(s) || (k.sup || '').toLowerCase().includes(s)); document.getElementById('ksc').textContent = keys.length; const today = new Date(); today.setHours(0, 0, 0, 0); document.getElementById('ktb').innerHTML = keys.length ? keys.map(k => { const isExp = k.edate && new Date(k.edate) < today; return `<tr onclick="viewKey('${k.id}')" style="cursor:pointer"><td><strong>${am[k.name] || k.name}</strong>${k.notes ? `<div style="font-size:.65rem;color:var(--muted)">${k.notes}</div>` : ''}</td><td style="font-size:.73rem">${k.ver || '—'}</td><td><span class="badge binfo">${k.cat}</span></td><td style="font-family:var(--mono);font-size:.68rem;background:var(--surface);padding:2px 6px;border-radius:4px;user-select:all">${k.key}</td><td style="font-size:.73rem">${[k.mach, k.user].filter(Boolean).join(' / ') || '—'}</td><td style="font-size:.73rem">${k.ploc === 'online' ? '🌐 Online' : k.ploc === 'offline' ? '🏪 Offline' : ''} ${k.sup ? `(${k.sup})` : ''}</td><td style="font-family:var(--mono);font-size:.68rem">${k.pdate || '—'}</td><td style="font-family:var(--mono);font-size:.68rem;${isExp ? 'color:var(--red)' : ''}">${k.edate || '—'}${isExp ? ' ⚠️' : ''}</td><td>${k.status === 'active' ? '<span class="badge bok">✅ Active</span>' : k.status === 'expired' ? '<span class="badge blow">⚠️ Expired</span>' : '<span class="badge bout">❌ Revoked</span>'}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editKey('${k.id}')">✏️</button><button class="btn bd bs bi" onclick="delKey('${k.id}')">🗑️</button></div></td></tr>` }).join('') : '<tr><td colspan="10" style="text-align:center;padding:26px;color:var(--muted)">No keys found</td></tr>'; }

// ── Key CRUD ──────────────────────────────────────────────────
function openAddKey() { ekId = null; popAppDD(); document.getElementById('kmt').textContent = 'Add Software Key';['k-name', 'k-ver', 'k-key', 'k-mach', 'k-user', 'k-notes', 'k-pdate', 'k-edate', 'k-ploc', 'k-sup'].forEach(id => document.getElementById(id).value = ''); document.getElementById('k-cat').value = ''; document.getElementById('k-status').value = 'active'; oM('m-key'); }
function editKey(id) { const k = db.softwareKeys.find(x => x.id === id); if (!k) return; ekId = id; popAppDD(); document.getElementById('kmt').textContent = 'Edit Software Key'; document.getElementById('k-name').value = k.name; document.getElementById('k-ver').value = k.ver || ''; document.getElementById('k-cat').value = k.cat || ''; document.getElementById('k-key').value = k.key || ''; document.getElementById('k-mach').value = k.mach || ''; document.getElementById('k-user').value = k.user || ''; document.getElementById('k-pdate').value = k.pdate || ''; document.getElementById('k-edate').value = k.edate || ''; document.getElementById('k-ploc').value = k.ploc || ''; document.getElementById('k-sup').value = k.sup || ''; document.getElementById('k-status').value = k.status || 'active'; document.getElementById('k-notes').value = k.notes || ''; oM('m-key'); }
async function saveKey() { const name = document.getElementById('k-name').value.trim(), key = document.getElementById('k-key').value.trim(), cat = document.getElementById('k-cat').value; if (!name || !key || !cat) { toast('Name, License Key, and Category required', 'error'); return; } const p = { software_name: name, version: document.getElementById('k-ver').value.trim(), license_key: key, category: cat, assigned_machine: document.getElementById('k-mach').value.trim(), assigned_user: document.getElementById('k-user').value.trim(), purchase_date: document.getElementById('k-pdate').value || null, expiry_date: document.getElementById('k-edate').value || null, purchase_loc: document.getElementById('k-ploc').value || null, supplier: document.getElementById('k-sup').value.trim() || null, status: document.getElementById('k-status').value, notes: document.getElementById('k-notes').value.trim(), user_name: cu.name }; try { if (ekId) await api('PUT', `/api/software-keys/${ekId}`, p); else await api('POST', '/api/software-keys', p); await loadAll(); cM('m-key'); toast(ekId ? 'Key updated' : 'Key added', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function delKey(id) { if (!confirm('Delete this key?')) return; try { await api('DELETE', `/api/software-keys/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }

// ── Software Apps ─────────────────────────────────────────────
function popAppDD() { const o = '<option value="">— Select —</option>' + db.softwareApps.map(a => `<option value="${a.id}">${a.name}</option>`).join(''); const kn = document.getElementById('k-name'); if (kn) kn.innerHTML = o; }
function rApps(s = '') { let apps = [...db.softwareApps]; if (s) apps = apps.filter(a => a.name.toLowerCase().includes(s) || (a.pub || '').toLowerCase().includes(s)); document.getElementById('appc').textContent = apps.length; document.getElementById('apptb').innerHTML = apps.length ? apps.map(a => `<tr onclick="viewApp('${a.id}')" style="cursor:pointer"><td><strong>${a.name}</strong>${a.notes ? `<div style="font-size:.65rem;color:var(--muted)">${a.notes}</div>` : ''}</td><td style="font-size:.73rem">${a.pub || '—'}</td><td>${a.cat ? `<span class="badge binfo">${a.cat}</span>` : '—'}</td><td>${a.web ? `<a href="${a.web.startsWith('http') ? a.web : 'https://' + a.web}" target="_blank" style="color:var(--purple);font-size:.76rem" onclick="event.stopPropagation()">${a.web}</a>` : '—'}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editApp('${a.id}')">✏️</button><button class="btn bd bs bi" onclick="delApp('${a.id}')">🗑️</button></div></td></tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:26px;color:var(--muted)">No apps found</td></tr>'; }
function openAddApp() { eAppId = null; document.getElementById('appmt').textContent = 'Add Software/App';['app-name', 'app-pub', 'app-cat', 'app-web', 'app-notes'].forEach(id => document.getElementById(id).value = ''); oM('m-app'); }
function editApp(id) { const a = db.softwareApps.find(x => x.id === id); if (!a) return; eAppId = id; document.getElementById('appmt').textContent = 'Edit Software/App'; document.getElementById('app-name').value = a.name; document.getElementById('app-pub').value = a.pub || ''; document.getElementById('app-cat').value = a.cat || ''; document.getElementById('app-web').value = a.web || ''; document.getElementById('app-notes').value = a.notes || ''; oM('m-app'); }
async function saveApp() { const name = document.getElementById('app-name').value.trim(); if (!name) { toast('App Name required', 'error'); return; } const p = { name, publisher: document.getElementById('app-pub').value.trim(), category: document.getElementById('app-cat').value, website: document.getElementById('app-web').value.trim(), notes: document.getElementById('app-notes').value.trim() }; try { if (eAppId) await api('PUT', `/api/software-apps/${eAppId}`, p); else await api('POST', '/api/software-apps', p); await loadAll(); cM('m-app'); toast(eAppId ? 'App updated' : 'App added', 'success'); popAppDD(); render(); } catch (e) { toast(e.message, 'error'); } }
async function delApp(id) { if (!confirm('Delete app?')) return; try { await api('DELETE', `/api/software-apps/${id}`); await loadAll(); toast('App deleted', 'success'); popAppDD(); render(); } catch (e) { toast(e.message, 'error'); } }

// ── URL & CRED ────────────────────────────────────────────────
let eUcId = null;

let eRaId = null;
function rRemoteAccess(s = '') {
  let list = db.remoteAccess || [];
  if (s) list = list.filter(r => r.pc.toLowerCase().includes(s) || r.company.toLowerCase().includes(s) || r.user.toLowerCase().includes(s) || r.loc.toLowerCase().includes(s) || (r.anydesk || '').toLowerCase().includes(s) || (r.vnc || '').toLowerCase().includes(s) || (r.tv || '').toLowerCase().includes(s) || (r.rd || '').toLowerCase().includes(s));
  const cnt = document.getElementById('ra-cnt'); if (cnt) cnt.textContent = list.length;
  const tb = document.getElementById('ra-tb'); if (!tb) return;
  tb.innerHTML = list.length ? [...list].sort((a, b) => b.ca - a.ca).map(r => `<tr onclick="viewRemote('${r.id}')" style="cursor:pointer">
    <td style="font-size:.8rem"><strong>${r.company || '—'}</strong></td>
    <td style="font-size:.76rem;color:var(--muted)">${r.loc || '—'}</td>
    <td><strong style="font-size:.8rem">${r.pc || '—'}</strong></td>
    <td style="font-family:var(--mono);font-size:.68rem">${r.anydesk ? `<div><span style="color:var(--muted);font-size:.62rem">AnyDesk:</span> ${r.anydesk}</div>` : ''
    }${r.vnc ? `<div><span style="color:var(--muted);font-size:.62rem">VNC:</span> ${r.vnc}</div>` : ''
    }${r.tv ? `<div><span style="color:var(--muted);font-size:.62rem">TeamViewer:</span> ${r.tv}</div>` : ''
    }${r.rd ? `<div><span style="color:var(--muted);font-size:.62rem">RustDesk:</span> ${r.rd}</div>` : ''
    }${(!r.anydesk && !r.vnc && !r.tv && !r.rd) ? '—' : ''}</td>
    <td style="font-size:.76rem">${r.user || '—'}</td>
    <td id="ra-cred-${r.id}" data-cred="${(r.cred || '').replace(/"/g, '&quot;')}" data-vis="0" style="font-family:var(--mono);font-size:.67rem;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.cred ? '●●●●●●' : '—'}</td>
    <td style="font-size:.73rem;color:var(--muted);max-width:140px">${r.remarks || '—'}</td>
    <td style="font-family:var(--mono);font-size:.67rem;color:var(--muted)">${r.lupdate || '—'}</td>
    <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
      <button class="btn bg bs bi" title="Edit" onclick="editRemoteAccess('${r.id}')">&#9998;</button>
      ${r.cred ? `<button class="btn bs bi" title="View Credentials" onclick="viewRaCred('${r.id}')" style="background:rgba(139,92,246,.15);color:#8b5cf6;border-color:#8b5cf6">&#128065;</button>` : ''}
      <button class="btn bd bs bi" title="Delete" onclick="delRemoteAccess('${r.id}')">&#128465;</button>
    </div></td>
  </tr>`).join('') : '<tr><td colspan="9" style="text-align:center;padding:26px;color:var(--muted)">No remote access entries found</td></tr>';
}
function viewRaCred(id) { const td = document.getElementById('ra-cred-' + id); if (!td) return; const vis = td.dataset.vis === '1'; td.dataset.vis = vis ? '0' : '1'; td.textContent = vis ? '●●●●●●' : (td.dataset.cred || '—'); td.style.color = vis ? '' : 'var(--yellow)'; td.style.userSelect = vis ? '' : 'all'; }
function onRaToolChange() { const tool = document.getElementById('ra-tool').value; const map = { anydesk: 'ra-anydesk', vnc: 'ra-vnc', teamviewer: 'ra-tv', rustdesk: 'ra-rd' };['ra-anydesk', 'ra-vnc', 'ra-tv', 'ra-rd'].forEach(id => { const el = document.getElementById(id); const sel = map[tool] === id; el.disabled = !sel; el.style.opacity = sel ? '1' : '.4'; el.style.cursor = sel ? '' : 'not-allowed'; if (!sel) el.value = ''; }); }
function openAddRemoteAccess() { eRaId = null; document.getElementById('ra-mt').textContent = 'New Remote & Access Entry';['ra-company', 'ra-loc', 'ra-pc', 'ra-user', 'ra-cred', 'ra-remarks', 'ra-lupdate'].forEach(id => document.getElementById(id).value = ''); document.getElementById('ra-tool').value = ''; onRaToolChange(); oM('m-remoteaccess'); }
function editRemoteAccess(id) { const r = (db.remoteAccess || []).find(x => x.id === id); if (!r) return; eRaId = id; document.getElementById('ra-mt').textContent = 'Edit Remote & Access Entry'; document.getElementById('ra-company').value = r.company || ''; document.getElementById('ra-loc').value = r.loc || ''; document.getElementById('ra-pc').value = r.pc || ''; document.getElementById('ra-user').value = r.user || ''; document.getElementById('ra-anydesk').value = r.anydesk || ''; document.getElementById('ra-vnc').value = r.vnc || ''; document.getElementById('ra-tv').value = r.tv || ''; document.getElementById('ra-rd').value = r.rd || ''; document.getElementById('ra-cred').value = r.cred || ''; document.getElementById('ra-remarks').value = r.remarks || ''; document.getElementById('ra-lupdate').value = r.lupdate || ''; const tool = r.anydesk ? 'anydesk' : r.vnc ? 'vnc' : r.tv ? 'teamviewer' : r.rd ? 'rustdesk' : ''; document.getElementById('ra-tool').value = tool; onRaToolChange(); oM('m-remoteaccess'); }
async function saveRemoteAccess() { const p = { company: document.getElementById('ra-company').value.trim(), location: document.getElementById('ra-loc').value.trim(), pc_name: document.getElementById('ra-pc').value.trim(), user_name: document.getElementById('ra-user').value.trim(), anydesk_id: document.getElementById('ra-anydesk').value.trim(), vnc_id: document.getElementById('ra-vnc').value.trim(), teamviewer_id: document.getElementById('ra-tv').value.trim(), rustdesk_id: document.getElementById('ra-rd').value.trim(), credentials: document.getElementById('ra-cred').value.trim(), remarks: document.getElementById('ra-remarks').value.trim(), last_updated_date: document.getElementById('ra-lupdate').value || null, created_by: cu.name }; if (!p.pc_name && !p.company) { toast('Company or PC Name required', 'error'); return; } try { if (eRaId) await api('PUT', `/api/remote-access/${eRaId}`, p); else await api('POST', '/api/remote-access', p); await loadAll(); cM('m-remoteaccess'); toast(eRaId ? 'Entry updated' : 'Entry added', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function delRemoteAccess(id) { if (!confirm('Delete this remote access entry?')) return; try { await api('DELETE', `/api/remote-access/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
function rUrlCred(s = '') {
  let list = db.urlCreds || [];
  if (s) list = list.filter(u => (u.url + u.website + u.company + u.server + u.remarks + u.status).toLowerCase().includes(s));
  document.getElementById('urlcred-cnt').textContent = list.length;
  document.getElementById('urlcred-tb').innerHTML = list.length ? list.map(u => `<tr onclick="viewUrlCred('${u.id}')" style="cursor:pointer">
    <td style="font-family:var(--mono);font-size:.72rem;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><a href="${u.url.startsWith('http') ? u.url : 'https://' + u.url}" target="_blank" style="color:var(--purple)" onclick="event.stopPropagation()">${u.url}</a></td>
    <td style="font-size:.76rem">${u.website || '—'}</td>
    <td style="font-size:.76rem">${u.company || '—'}</td>
    <td style="font-size:.76rem">${u.server || '—'}</td>
    <td style="font-family:var(--mono);font-size:.72rem">${u.linkUpDate ? u.linkUpDate.slice(0, 10) : '—'}</td>
    <td style="font-size:.73rem;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${u.remarks || '—'}</td>
    <td>${u.status === 'Up' ? '<span class="badge bok">🟢 Up</span>' : '<span class="badge bout">🔴 Down</span>'}</td>
    <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editUrlCred('${u.id}')">✏️</button><button class="btn bd bs bi" onclick="delUrlCred('${u.id}')">🗑️</button></div></td>
  </tr>`).join('') : '<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--muted)">No entries found</td></tr>';
}
function openAddUrlCred() { eUcId = null; document.getElementById('urlcred-mt').textContent = 'Add Url & Cred';['uc-url', 'uc-website', 'uc-company', 'uc-server', 'uc-linkupdate', 'uc-remarks'].forEach(id => document.getElementById(id).value = ''); document.getElementById('uc-status').value = 'Up'; oM('m-urlcred'); }
function editUrlCred(id) { const u = db.urlCreds.find(x => x.id === id); if (!u) return; eUcId = id; document.getElementById('urlcred-mt').textContent = 'Edit Url & Cred'; document.getElementById('uc-url').value = u.url; document.getElementById('uc-website').value = u.website || ''; document.getElementById('uc-company').value = u.company || ''; document.getElementById('uc-server').value = u.server || ''; document.getElementById('uc-linkupdate').value = u.linkUpDate ? u.linkUpDate.slice(0, 10) : ''; document.getElementById('uc-status').value = u.status || 'Up'; document.getElementById('uc-remarks').value = u.remarks || ''; oM('m-urlcred'); }
async function saveUrlCred() { const url = document.getElementById('uc-url').value.trim(); if (!url) { toast('URL is required', 'error'); return; } const p = { url, website: document.getElementById('uc-website').value.trim(), company: document.getElementById('uc-company').value.trim(), server: document.getElementById('uc-server').value.trim(), link_up_date: document.getElementById('uc-linkupdate').value || null, remarks: document.getElementById('uc-remarks').value.trim(), status: document.getElementById('uc-status').value, user_name: cu.name }; try { if (eUcId) await api('PUT', `/api/url-creds/${eUcId}`, p); else await api('POST', '/api/url-creds', p); await loadAll(); cM('m-urlcred'); toast(eUcId ? 'Entry updated' : 'Entry added', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function delUrlCred(id) { if (!confirm('Delete this entry?')) return; try { await api('DELETE', `/api/url-creds/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }

// ── Quotes Dashboard ──────────────────────────────────────────────
function toggleUserPicker() { const p = document.getElementById('q-user-picker'); const open = p.style.display === 'flex'; p.style.display = open ? 'none' : 'flex'; if (!open) { setTimeout(() => { document.addEventListener('click', closePickerOutside, { once: true, capture: true }); }, 0); }; }
function closePickerOutside(e) { const p = document.getElementById('q-user-picker'); const inp = document.getElementById('q-appr'); if (p && !p.contains(e.target) && e.target !== inp) { p.style.display = 'none'; } }
function popQuoteUserPicker() {
  const p = document.getElementById('q-user-picker');
  if (!p) return;
  p.innerHTML = (db.quoteApprovers || []).length ? db.quoteApprovers.map(u => `<label><input type="checkbox" data-u="${u.name}" onchange="updateQAppr(this)"><span>${u.name}</span></label>`).join('') : '<div style="padding:10px;font-size:.75rem;color:var(--muted);text-align:center">No approvers added yet</div>';
}
function updateQAppr(el) {
  if (el) { el.closest('label').classList.toggle('checked-item', el.checked); }
  const selected = Array.from(document.querySelectorAll('#q-user-picker input:checked')).map(i => i.dataset.u);
  document.getElementById('q-appr').value = selected.join(', ');
}
function uQL() {
  const po = document.getElementById('q-postat').value, sup = document.getElementById('q-sup-stat'), fin = document.getElementById('q-fdoc');
  const sOpt = sup.querySelector('option[value="Send"]'), fSub = fin.querySelector('option[value="Submitted"]'), fPro = fin.querySelector('option[value="Processed"]');
  if (po !== 'Approved' && po !== 'Issued' && po !== 'Delivered') { sOpt.disabled = true; if (sup.value === 'Send') sup.value = 'Waiting'; } else sOpt.disabled = false;
  if (sup.value !== 'Send') { fSub.disabled = true; fPro.disabled = true; if (fin.value === 'Submitted' || fin.value === 'Processed') fin.value = 'Pending'; } else { fSub.disabled = false; fPro.disabled = false; }
}
function rQDash() {
  const qs = db.quotations;
  const pendPo = qs.filter(q => q.postat === 'Pending').length;
  const pendFin = qs.filter(q => q.fdoc === 'Pending').length;
  const pendAppr = qs.filter(q => q.appr).length;
  document.getElementById('qkg').innerHTML = kpi('Total Quotes', qs.length, 'registered', '#3b82f6') + kpi('Pending PO', pendPo, 'awaiting issuance', '#f59e0b') + kpi('Pending Finance', pendFin, 'document submission', '#ef4444') + kpi('Pending Approval', pendAppr, 'from management', '#a855f7');

  const sm = Object.fromEntries(db.suppliers.map(x => [x.id, x.name]));
  const now = Date.now(), threeDays = 3 * 24 * 60 * 60 * 1000;
  const overdue = qs.filter(q => q.postat === 'Pending' && (q.podate || q.qdate) && (now - new Date(q.podate || q.qdate).getTime()) > threeDays);
  const odWrap = document.getElementById('q-overdue-wrap');
  if (overdue.length) {
    odWrap.style.display = 'block';
    document.getElementById('q-odc').textContent = overdue.length;
    document.getElementById('q-odtb').innerHTML = overdue.map(q => {
      const dBase = q.podate || q.qdate;
      const days = Math.floor((now - new Date(dBase).getTime()) / (24 * 60 * 60 * 1000));
      const fd = new Date(dBase).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      return `<tr style="background:rgba(239,68,68,.04)">
        <td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${q.qnum}</td>
        <td><strong>${sm[q.sup] || q.sup}</strong></td>
        <td style="font-family:var(--mono);font-size:.7rem">${fd}</td>
        <td><span class="badge bout" style="font-weight:700">\ud83d\udd34 ${days} days</span></td>
        <td style="font-size:.73rem;color:var(--red);font-weight:600">${q.appr || '\u2014'}</td>
      </tr>`;
    }).join('');
  } else { odWrap.style.display = 'none'; }

  const pList = qs.filter(q => q.postat === 'Pending' || q.fdoc === 'Pending').slice(0, 8);
  document.getElementById('qec').textContent = pList.length;
  document.getElementById('qdtb').innerHTML = pList.length ? pList.map(q => `<tr><td><strong>${q.qnum}</strong></td><td>${sm[q.sup] || q.sup}</td><td style="font-family:var(--mono);font-size:.68rem">${q.qdate || '—'}</td><td>${q.postat === 'Pending' ? '<span class="badge blow">⏳ Pending</span>' : q.postat === 'Issued' ? '<span class="badge bok">📨 Issued</span>' : '<span class="badge bout">' + q.postat + '</span>'}</td><td>${q.fdoc === 'Pending' ? '<span class="badge blow">⏳ Pending</span>' : q.fdoc === 'Submitted' ? '<span class="badge binfo">📤 Submitted</span>' : q.fdoc === 'Processed' ? '<span class="badge bok">✅ Processed</span>' : '<span class="badge bout">' + q.fdoc + '</span>'}</td></tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--muted)">✅ All clear</td></tr>';

  renderModuleFeed('qrf', 'quote');
}

// ── Quotations ──────────────────────────────────────────────────
function rQCatF() { const cats = ['Pending', 'Issued', 'Delivered', 'Cancelled']; const w = document.getElementById('qcf'); w.innerHTML = `<span class="chip ${qcf === 'all' ? 'cs' : ''}" data-qc="all">All</span>` + cats.map(c => `<span class="chip ${qcf === c ? 'cs' : ''}" data-qc="${c}">${c}</span>`).join(''); w.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { qcf = c.dataset.qc; rQuotes(); })); }
function rQuotes(s = '') { rQCatF(); const sm = Object.fromEntries(db.suppliers.map(x => [x.id, x.name])); let qs = db.quotations; if (qcf !== 'all') qs = qs.filter(q => q.postat === qcf); if (s) qs = qs.filter(q => q.qnum.toLowerCase().includes(s) || ((sm[q.sup] || q.sup) || '').toLowerCase().includes(s) || (q.subj || '').toLowerCase().includes(s) || (q.ponum || '').toLowerCase().includes(s)); qs = [...qs].sort((a, b) => (b.qdate || '').localeCompare(a.qdate || '')); document.getElementById('qsc').textContent = qs.length; document.getElementById('qlist').innerHTML = qs.length ? qs.map(q => `<tr onclick="viewQuote('${q.id}')" style="cursor:pointer"><td><strong>${q.qnum}</strong>${q.notes ? `<div style="font-size:.65rem;color:var(--muted)">${q.notes}</div>` : ''}</td><td style="font-size:.73rem">${sm[q.sup] || q.sup}</td><td style="font-size:.73rem">${q.subj || '—'}</td><td style="font-family:var(--mono);font-size:.68rem">${q.ponum || '—'}</td><td>${q.postat === 'Pending' ? '<span class="badge blow">⏳ Pending</span>' : q.postat === 'Approved' ? '<span class="badge bok">✅ Approved</span>' : q.postat === 'Issued' ? '<span class="badge bok">📨 Issued</span>' : q.postat === 'Delivered' ? '<span class="badge binfo">📦 Delivered</span>' : '<span class="badge bout">❌ Cancelled</span>'}</td><td>${q.sup_stat === 'Waiting' ? '<span class="badge blow">⏳ Waiting</span>' : q.sup_stat === 'Not Send' ? '<span class="badge bdim">📤 Not Send</span>' : q.sup_stat === 'Send' ? '<span class="badge binfo">📧 Send</span>' : q.sup_stat === 'Rejected' ? '<span class="badge bout">❌ Rejected</span>' : '<span class="badge blow" style="background:#6b7280">🛑 Hold</span>'}</td><td style="font-size:.73rem">${q.appr || '—'}</td><td>${q.fdoc === 'Pending' ? '<span class="badge blow">⏳ Pending</span>' : q.fdoc === 'Submitted' ? '<span class="badge binfo">📤 Submitted</span>' : q.fdoc === 'Processed' ? '<span class="badge bok">✅ Processed</span>' : '<span class="badge bout">❌ Rejected</span>'}</td><td style="font-family:var(--mono);font-size:.68rem">${q.qdate || '—'}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editQuote('${q.id}')">✏️</button><button class="btn bd bs bi" onclick="delQuote('${q.id}')">🗑️</button></div></td></tr>`).join('') : '<tr><td colspan="10" style="text-align:center;padding:26px;color:var(--muted)">No quotes found</td></tr>'; }
function rQuoteUsers() { const us = db.quoteApprovers || []; document.getElementById('qusc').textContent = us.length; document.getElementById('qulist').innerHTML = us.map(u => `<tr onclick="viewApprover('${u.id}')" style="cursor:pointer"><td><strong>${u.name}</strong></td><td style="font-size:.73rem">${u.position || '—'}</td><td style="font-size:.73rem;color:var(--accent)">${u.email || '—'}</td><td style="font-size:.73rem">${u.branch || '—'}</td><td style="font-size:.73rem">${u.department || '—'}</td><td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editApprover('${u.id}')">✏️</button><button class="btn bd bs bi" onclick="delApprover('${u.id}')">🗑️</button></div></td></tr>`).join('') || '<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--muted)">No identification users added</td></tr>'; }

// ── Quote CRUD ──────────────────────────────────────────────────
function openAddQuote() {
  eqId = null; document.getElementById('qmt').textContent = 'Add Quotation';
  ['q-num', 'q-sup', 'q-qdate', 'q-subj', 'q-loc', 'q-appr', 'q-appr-pos', 'q-appr-br', 'q-appr-dept', 'q-ponum', 'q-podate', 'q-notes'].forEach(id => document.getElementById(id).value = '');
  popSupDD();
  popQuoteUserPicker(); document.getElementById('q-user-picker').style.display = 'none';
  document.getElementById('q-postat').value = 'Pending'; document.getElementById('q-fdoc').value = 'Pending';
  document.getElementById('q-sup-stat').value = 'Waiting'; uQL();
  oM('m-quote');
}
function editQuote(id) {
  const q = db.quotations.find(x => x.id === id); if (!q) return; eqId = id;
  document.getElementById('qmt').textContent = 'Edit Quotation';
  popSupDD(); document.getElementById('q-num').value = q.qnum; document.getElementById('q-sup').value = q.sup || '';
  document.getElementById('q-qdate').value = (q.qdate || '').split('T')[0];
  document.getElementById('q-subj').value = q.subj || '';
  document.getElementById('q-loc').value = q.loc || ''; document.getElementById('q-appr').value = q.appr || '';
  document.getElementById('q-appr-pos').value = q.apos || ''; document.getElementById('q-appr-br').value = q.abr || '';
  document.getElementById('q-appr-dept').value = q.adept || '';
  document.getElementById('q-ponum').value = q.ponum || '';
  document.getElementById('q-podate').value = (q.podate || '').split('T')[0];
  document.getElementById('q-postat').value = q.postat || 'Pending'; document.getElementById('q-fdoc').value = q.fdoc || 'Pending';
  document.getElementById('q-sup-stat').value = q.sup_stat || 'Waiting'; uQL();
  document.getElementById('q-notes').value = q.notes || '';
  popQuoteUserPicker(); document.getElementById('q-user-picker').style.display = 'none';
  const names = (q.appr || '').split(',').map(s => s.trim()).filter(Boolean);
  document.querySelectorAll('#q-user-picker input').forEach(i => { const on = names.includes(i.dataset.u); i.checked = on; i.closest('label').classList.toggle('checked-item', on); });
  oM('m-quote');
}
async function saveQuote() { const qnum = document.getElementById('q-num').value.trim(), sup = document.getElementById('q-sup').value.trim(); if (!qnum || !sup) { toast('Quote Number and Supplier required', 'error'); return; } const p = { quote_number: qnum, supplier: sup, quote_date: document.getElementById('q-qdate').value || null, quote_subject: document.getElementById('q-subj').value.trim(), location: document.getElementById('q-loc').value.trim(), approval_pending_from: document.getElementById('q-appr').value.trim(), approval_position: document.getElementById('q-appr-pos').value.trim(), approval_branch: document.getElementById('q-appr-br').value.trim(), approval_dept: document.getElementById('q-appr-dept').value.trim(), po_number: document.getElementById('q-ponum').value.trim(), po_created_date: document.getElementById('q-podate').value || null, po_status: document.getElementById('q-postat').value, finance_doc_status: document.getElementById('q-fdoc').value, supplier_status: document.getElementById('q-sup-stat').value, notes: document.getElementById('q-notes').value.trim(), user_name: cu.name }; try { if (eqId) await api('PUT', `/api/quotations/${eqId}`, p); else await api('POST', '/api/quotations', p); await loadAll(); cM('m-quote'); toast(eqId ? 'Quote updated' : 'Quote added', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function delQuote(id) { if (!confirm('Delete this quotation?')) return; try { await api('DELETE', `/api/quotations/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }

// ── AI ────────────────────────────────────────────────────────
async function sendAI() {
  const inp = document.getElementById('aii');
  const q = inp.value.trim();
  if (!q) return;
  inp.value = '';
  const msgs = document.getElementById('aim');
  msgs.innerHTML += `<div class="ai-msg user">${q}</div><div class="ai-msg bot" id="ait">⏳ Thinking…</div>`;
  msgs.scrollTop = msgs.scrollHeight;

  const now = new Date(); const today = new Date(now); today.setHours(0, 0, 0, 0);
  const items = db.items || [], reqs = db.requests || [], movs = db.movements || [];
  const assets = db.assets || [], svcs = db.svcRecs || [];
  const keys = db.softwareKeys || [], apps = db.softwareApps || [];
  const quotes = db.quotations || [], prs = db.purchaseReqs || [];
  const sims = db.simCards || [], bbs = db.bbConns || [];
  const works = db.workOrders || [], permits = db.workPermits || [];
  const devs = db.devices || [], rens = db.renewals || [];
  const tix = db.supportTickets || [], tasks = db.tasks || [];

  const dueIn = (d, days) => d && Math.ceil((new Date(d) - today) / 864e5) <= days && Math.ceil((new Date(d) - today) / 864e5) >= 0;

  const ctx = [
    `You are the O.S.I.R.I.S Platform AI assistant with full real-time data from all modules. Answer concisely in 1-5 sentences. Currency is QAR.`,
    `STOCK (Osiris): ${items.length} items total | low-stock:${items.filter(i => i.qty > 0 && i.qty <= i.min).length} | out-of-stock:${items.filter(i => i.qty === 0).length} | stock value:QAR ${items.reduce((s, i) => s + i.qty * (i.cost || 0), 0).toFixed(0)} | pending requests:${reqs.filter(r => r.status === 'pending').length} | approved requests:${reqs.filter(r => r.status === 'approved').length} | total movements today:${movs.filter(m => m.ts && new Date(m.ts).toDateString() === now.toDateString()).length}.`,
    `ASSETS (AssetCare): ${assets.length} total | active:${assets.filter(a => a.status === 'active').length} | under maintenance:${assets.filter(a => a.status === 'under_maintenance').length} | disposed:${assets.filter(a => a.status === 'disposed').length} | service records total:${svcs.length} | open/in-progress tickets:${svcs.filter(s => s.status === 'open' || s.status === 'in_progress').length} | resolved:${svcs.filter(s => s.status === 'resolved').length}.`,
    `SOFTWARE KEYS (KeyVault): ${keys.length} keys | active:${keys.filter(k => k.status === 'active').length} | expired:${keys.filter(k => k.status === 'expired').length} | expiring in 30 days:${keys.filter(k => dueIn(k.edate, 30)).length} | software apps tracked:${apps.length}.`,
    `QUOTATIONS: ${quotes.length} total | PO pending:${quotes.filter(q => q.postat === 'Pending').length} | PO approved:${quotes.filter(q => q.postat === 'Approved').length} | PO issued:${quotes.filter(q => q.postat === 'Issued').length} | finance docs pending:${quotes.filter(q => q.fdoc === 'Pending').length}.`,
    `PURCHASE REQUESTS: ${prs.length} total | draft:${prs.filter(p => p.status === 'Draft').length} | pending approval:${prs.filter(p => p.status === 'Pending Approval').length} | approved:${prs.filter(p => p.status === 'Approved').length} | completed:${prs.filter(p => p.status === 'Completed').length}.`,
    `TELECOM/SIM: ${sims.length} SIM cards | active:${sims.filter(s => s.status === 'Active').length} | parking:${sims.filter(s => s.status === 'Parking').length} | terminated:${sims.filter(s => s.status === 'Terminated').length} | lost/duplicate:${sims.filter(s => s.status === 'Lost & Duplicate').length}.`,
    `BROADBAND: ${bbs.length} connections | active:${bbs.filter(b => b.status === 'Active').length} | suspended:${bbs.filter(b => b.status === 'Suspended').length} | expiring in 30 days:${bbs.filter(b => dueIn(b.cend, 30) && b.status === 'Active').length} | total monthly cost:QAR ${bbs.reduce((s, b) => s + (b.cost || 0), 0).toFixed(0)}.`,
    `WORK MANAGEMENT: ${works.length} work orders | running:${works.filter(w => w.status === 'Running').length} | suspended:${works.filter(w => w.status === 'Suspend').length} | closed:${works.filter(w => w.status === 'Closed').length} | overdue:${works.filter(w => w.status !== 'Closed' && w.ddue && new Date(w.ddue) < today).length} | work permits:${permits.length} | open:${permits.filter(p => p.wstatus === 'Open').length} | in progress:${permits.filter(p => p.wstatus === 'In Progress').length} | completed:${permits.filter(p => p.wstatus === 'Completed').length}.`,
    `DEVICES: ${devs.length} total | PCs/Laptops:${devs.filter(d => d.type === 'PC' || d.type === 'Laptop').length} | network devices:${devs.filter(d => d.type === 'Network Device').length} | printers:${devs.filter(d => d.type === 'Printer').length} | active:${devs.filter(d => d.status === 'Active').length} | maintenance:${devs.filter(d => d.status === 'Maintenance').length}.`,
    `RENEWALS: ${rens.length} total | pending:${rens.filter(r => r.status === 'Pending').length} | due in 45 days:${rens.filter(r => r.status === 'Pending' && dueIn(r.ddate, 45)).length} | expired:${rens.filter(r => r.status === 'Expired' || (r.ddate && new Date(r.ddate) < today && r.status === 'Pending')).length} | annual cost pending:QAR ${rens.filter(r => r.status === 'Pending').reduce((s, r) => s + (r.cost || 0), 0).toFixed(0)}.`,
    `TECHNICAL SUPPORT: ${tix.length} tickets | open:${tix.filter(t => t.status === 'open').length} | in-progress:${tix.filter(t => t.status === 'in_progress').length} | resolved:${tix.filter(t => t.status === 'resolved').length} | closed:${tix.filter(t => t.status === 'closed').length} | high/critical priority:${tix.filter(t => t.pri === 'high' || t.pri === 'critical').length}.`,
    `TASKS: ${tasks.length} total | pending:${tasks.filter(t => t.status === 'pending').length} | in-progress:${tasks.filter(t => t.status === 'in_progress').length} | done:${tasks.filter(t => t.status === 'done').length} | rejected:${tasks.filter(t => t.status === 'rejected').length} | overdue:${tasks.filter(t => t.status !== 'done' && t.status !== 'rejected' && t.due && new Date(t.due) < today).length}.`,
    `Today's date: ${now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}.`,
  ].join('\n');

  try {
    const res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ system: ctx, max_tokens: 1024, messages: [{ role: 'user', content: q }] }) });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'API error');
    const reply = d.content?.find(b => b.type === 'text')?.text || 'Sorry, could not process.';
    document.getElementById('ait').remove();
    msgs.innerHTML += `<div class="ai-msg bot">${reply}</div>`;
  } catch (e) {
    document.getElementById('ait').remove();
    msgs.innerHTML += `<div class="ai-msg bot" style="color:var(--red)">⚠️ ${e.message || 'AI unavailable. Check network connection.'}</div>`;
  }
  msgs.scrollTop = msgs.scrollHeight;
}


// ── Asset Handover ────────────────────────────────────────────
let eAhoId = null;

function rAHandover(s = '') {
  loadAhoCfg();
  let hovers = [...(db.assetHandovers || [])];
  if (s) hovers = hovers.filter(h => h.empname.toLowerCase().includes(s) || h.hno.toLowerCase().includes(s) || (h.by || '').toLowerCase().includes(s));
  hovers.sort((a, b) => b.ca - a.ca);
  document.getElementById('aho-count').textContent = hovers.length;
  document.getElementById('aho-tb').innerHTML = hovers.length ? hovers.map(h => `
    <tr onclick="viewHandover('${h.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-weight:700;color:var(--accent)">${h.hno}</td>
      <td><strong>${h.empname}</strong></td>
      <td style="font-family:var(--mono);font-size:.72rem;color:var(--muted)">${h.empcode || '—'}</td>
      <td style="font-size:.73rem">${h.division || '—'}</td>
      <td style="font-size:.73rem">${h.branch || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${h.hdate || '—'}</td>
      <td style="font-size:.73rem">${h.by || '—'}</td>
      <td><span class="badge binfo">${(h.items || []).length} item${(h.items || []).length === 1 ? '' : 's'}</span></td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bg bs bi" onclick="printAHO('${h.id}')" title="Print PDF">🖨️</button>
        <button class="btn bg bs bi" onclick="editAHO('${h.id}')">✏️</button>
        <button class="btn bd bs bi" onclick="delAHO('${h.id}')">🗑️</button>
      </div></td>
    </tr>
  `).join('') : '<tr><td colspan="9" style="text-align:center;padding:40px;color:var(--muted)">No handover records found. Click + New Handover to create one.</td></tr>';
}

function ahoAddRow(data) {
  const tb = document.getElementById('aho-items-body');
  const idx = tb.children.length + 1;
  const d = data || {};
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td style="text-align:center;border:1px solid var(--border);padding:4px;color:var(--muted);font-size:.8rem">${idx}</td>
    <td style="border:1px solid var(--border);padding:2px"><input style="width:100%;border:none;background:transparent;color:var(--text);font-size:.8rem;padding:3px 5px" placeholder="Asset description" value="${d.particular || ''}"></td>
    <td style="border:1px solid var(--border);padding:2px"><input style="width:100%;border:none;background:transparent;color:var(--text);font-family:var(--mono);font-size:.78rem;padding:3px 5px" placeholder="Code / Serial" value="${d.asset_code || ''}"></td>
    <td style="border:1px solid var(--border);padding:2px"><input type="number" min="1" style="width:100%;border:none;background:transparent;color:var(--text);font-size:.8rem;padding:3px 5px;text-align:center" value="${d.qty || 1}"></td>
    <td style="border:1px solid var(--border);padding:2px"><input style="width:100%;border:none;background:transparent;color:var(--text);font-size:.78rem;padding:3px 5px" placeholder="Remarks" value="${d.remarks || ''}"></td>
    <td style="border:1px solid var(--border);padding:2px;text-align:center"><button onclick="this.closest('tr').remove();ahoReindex()" style="background:none;border:none;cursor:pointer;color:var(--red);font-size:.9rem">✕</button></td>`;
  tb.appendChild(tr);
}

function ahoReindex() {
  const rows = document.getElementById('aho-items-body').children;
  for (let i = 0; i < rows.length; i++) rows[i].cells[0].textContent = i + 1;
}

function ahoGetItems() {
  const rows = document.getElementById('aho-items-body').children;
  const items = [];
  for (const tr of rows) {
    const ins = tr.querySelectorAll('input');
    if (ins[0]?.value.trim()) items.push({ particular: ins[0].value.trim(), asset_code: ins[1].value.trim(), qty: parseInt(ins[2].value) || 1, remarks: ins[3].value.trim() });
  }
  return items;
}

function openAHO() {
  eAhoId = null;
  document.getElementById('aho-mt').textContent = 'New Asset Handover';
  ['aho-empname', 'aho-empcode', 'aho-division', 'aho-branch', 'aho-transfer', 'aho-reqref', 'aho-by', 'aho-sig-charge', 'aho-sig-received', 'aho-sig-verify', 'aho-sig-itm', 'aho-remarks'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('aho-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('aho-by').value = cu?.name || '';
  // Pre-fill signatory defaults from template
  if (ahoCfg.sigChargeDefault) document.getElementById('aho-sig-charge').value = ahoCfg.sigChargeDefault;
  if (ahoCfg.sigVerifyDefault) document.getElementById('aho-sig-verify').value = ahoCfg.sigVerifyDefault;
  if (ahoCfg.sigItmDefault) document.getElementById('aho-sig-itm').value = ahoCfg.sigItmDefault;
  document.getElementById('aho-items-body').innerHTML = '';
  ahoAddRow();
  oM('m-aho');
}

function editAHO(id) {
  const h = db.assetHandovers.find(x => x.id === id);
  if (!h) return;
  eAhoId = id;
  document.getElementById('aho-mt').textContent = 'Edit Asset Handover';
  document.getElementById('aho-empname').value = h.empname;
  document.getElementById('aho-empcode').value = h.empcode;
  document.getElementById('aho-division').value = h.division;
  document.getElementById('aho-branch').value = h.branch;
  document.getElementById('aho-transfer').value = h.transfer;
  document.getElementById('aho-reqref').value = h.reqref;
  document.getElementById('aho-date').value = h.hdate;
  document.getElementById('aho-by').value = h.by;
  document.getElementById('aho-sig-charge').value = h.sigCharge;
  document.getElementById('aho-sig-received').value = h.sigReceived;
  document.getElementById('aho-sig-verify').value = h.sigVerify;
  document.getElementById('aho-sig-itm').value = h.sigItm;
  document.getElementById('aho-remarks').value = h.remarks;
  document.getElementById('aho-items-body').innerHTML = '';
  (h.items || []).forEach(it => ahoAddRow(it));
  if (!h.items || !h.items.length) ahoAddRow();
  oM('m-aho');
}

async function saveAHO() {
  const empname = document.getElementById('aho-empname').value.trim();
  if (!empname) { toast('Employee name required', 'error'); return; }
  const items = ahoGetItems();
  const p = {
    employee_name: empname,
    employee_code: document.getElementById('aho-empcode').value.trim(),
    division: document.getElementById('aho-division').value.trim(),
    branch: document.getElementById('aho-branch').value.trim(),
    asset_transfer_no: document.getElementById('aho-transfer').value.trim(),
    request_ref: document.getElementById('aho-reqref').value.trim(),
    handover_date: document.getElementById('aho-date').value || null,
    handover_by: document.getElementById('aho-by').value.trim(),
    items,
    sig_asset_charge: document.getElementById('aho-sig-charge').value.trim(),
    sig_received_by: document.getElementById('aho-sig-received').value.trim(),
    sig_verify_manager: document.getElementById('aho-sig-verify').value.trim(),
    sig_it_manager: document.getElementById('aho-sig-itm').value.trim(),
    remarks: document.getElementById('aho-remarks').value.trim(),
    user_name: cu.name
  };
  try {
    if (eAhoId) await api('PUT', `/api/asset-handovers/${eAhoId}`, p);
    else await api('POST', '/api/asset-handovers', p);
    await loadAll(); cM('m-aho'); toast(eAhoId ? 'Handover updated' : 'Handover created', 'success'); render();
  } catch (e) { toast(e.message, 'error'); }
}

async function delAHO(id) {
  const h = db.assetHandovers.find(x => x.id === id);
  if (!h || !confirm(`Delete handover ${h.hno}?`)) return;
  try { await api('DELETE', `/api/asset-handovers/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); }
}

function printAHO(id, mode) {
  loadAhoCfg();
  let h;
  if (id) {
    h = db.assetHandovers.find(x => x.id === id);
    if (!h) { toast('Record not found', 'error'); return; }
  } else {
    // Build from modal fields (preview mode)
    h = {
      hno: 'AHO-PREVIEW',
      empname: document.getElementById('aho-empname')?.value || '—',
      empcode: document.getElementById('aho-empcode')?.value || '',
      division: document.getElementById('aho-division')?.value || '',
      branch: document.getElementById('aho-branch')?.value || '',
      transfer: document.getElementById('aho-transfer')?.value || '',
      reqref: document.getElementById('aho-reqref')?.value || '',
      hdate: document.getElementById('aho-date')?.value || '',
      by: document.getElementById('aho-by')?.value || '',
      items: ahoGetItems(),
      sigCharge: document.getElementById('aho-sig-charge')?.value || '',
      sigReceived: document.getElementById('aho-sig-received')?.value || h?.empname || '',
      sigVerify: document.getElementById('aho-sig-verify')?.value || '',
      sigItm: document.getElementById('aho-sig-itm')?.value || '',
      remarks: document.getElementById('aho-remarks')?.value || ''
    };
  }

  const c = ahoCfg;
  const acc = c.hdrBg || '#1e3a5f';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }

  const itemsHtml = (h.items || []).map((it, i) => `
    <tr>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${i + 1}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px"><strong>${it.particular || '—'}</strong></td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px;font-family:monospace;color:${acc}">${it.asset_code || '—'}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${it.qty || 1}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px">${it.remarks || '—'}</td>
    </tr>`).join('') || `<tr><td colspan="5" style="border:1px solid #c0c8d8;padding:10px;text-align:center;font-size:11px;color:#999">No assets listed</td></tr>`;

  const tncLines = (c.tncText || '').split('\n').filter(Boolean);
  const tncHtml = tncLines.map(l => `<li style="font-size:9.5px;color:#374151;margin-bottom:3px">${l}</li>`).join('');

  const now = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });

  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8">
  <title>Asset Handover — ${h.hno}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#1a1a2e;padding:28px 32px;position:relative}
    table{border-collapse:collapse;width:100%}
    @media print{body{padding:18px 22px;-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:12mm}}
  </style>
  </head><body>
  ${wmHtml}
  <div style="position:relative;z-index:1">

    <!-- HEADER -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${acc};padding-bottom:12px;margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:14px">
        ${logo ? logo : `<div style="width:52px;height:52px;background:${acc};border-radius:8px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:18px">${(c.companyName || 'IT')[0]}</div>`}
        <div>
          <div style="font-size:20px;font-weight:800;color:${acc}">${c.companyName || 'Family'}</div>
          <div style="font-size:10px;color:#555;margin-top:2px">${c.companyDept || 'Information Technology Division'}</div>
          <div style="font-size:9.5px;color:${acc};margin-top:1px">${c.companyEmail || ''}</div>
        </div>
      </div>
      <div style="text-align:right">
        <div style="font-size:18px;font-weight:900;color:${acc};letter-spacing:.5px">ASSET HANDOVER FORM</div>
        <div style="font-family:monospace;font-size:11px;color:#555;margin-top:4px">${h.hno}</div>
        <div style="font-size:9px;color:#888;margin-top:2px">Printed: ${now}</div>
      </div>
    </div>

    <!-- EMPLOYEE INFO -->
    <table style="margin-bottom:12px">
      <tr>
        <td style="border:1px solid #c0c8d8;padding:6px 10px;width:50%">
          <table style="width:100%">
            <tr><td style="font-size:10px;color:#555;width:140px">Name of Employee:</td><td style="font-size:10.5px;font-weight:700;color:${acc}">${h.empname}</td></tr>
            <tr><td style="font-size:10px;color:#555">Employee Code:</td><td style="font-size:10.5px;font-weight:600">${h.empcode || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Division:</td><td style="font-size:10px">${h.division || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Branch:</td><td style="font-size:10px">${h.branch || '—'}</td></tr>
          </table>
        </td>
        <td style="border:1px solid #c0c8d8;padding:6px 10px;width:50%">
          <table style="width:100%">
            <tr><td style="font-size:10px;color:#555;width:140px">Asset Transfer No:</td><td style="font-size:10px;font-family:monospace">${h.transfer || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Request Ref:</td><td style="font-size:10px;font-family:monospace">${h.reqref || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Handover Date:</td><td style="font-size:10.5px;font-weight:600;color:${acc}">${h.hdate || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Handover By:</td><td style="font-size:10.5px;font-weight:600">${h.by || '—'}</td></tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- INTRO TEXT -->
    <p style="font-size:10px;color:#374151;margin-bottom:10px;font-style:italic">Please find below the assets handed over to you, to support you in carrying out your assignment in the most proficient manner.</p>

    <!-- ASSETS TABLE -->
    <table style="margin-bottom:12px">
      <thead>
        <tr style="background:${acc};color:#fff">
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:44px;text-align:center">S. No</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">PARTICULAR</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">ASSET CODE / SERIAL No.</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:44px;text-align:center">QTY</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">REMARKS</th>
        </tr>
      </thead>
      <tbody>${itemsHtml}</tbody>
    </table>

    <!-- SIGNATURES -->
    <table style="margin-bottom:16px">
      <tr>
        ${[['Asset-in-Charge', h.sigCharge], ['Received By', h.sigReceived], ['Verify by Asst. Manager', h.sigVerify], ['Approved by IT Manager', h.sigItm]].map(([title, name]) => `
        <td style="border:1px solid #c0c8d8;padding:10px 12px;width:25%;vertical-align:top">
          <div style="font-size:10px;font-weight:700;color:#374151;margin-bottom:6px">${title}</div>
          <div style="font-size:10px;color:#555;margin-bottom:18px"><em>Name: <strong style="color:${acc}">${name || '—'}</strong></em></div>
          <div style="font-size:9.5px;color:#888;border-top:1px dashed #c0c8d8;padding-top:4px"><em>Signature:</em></div>
          <div style="height:32px"></div>
        </td>`).join('')}
      </tr>
    </table>

    <!-- ACKNOWLEDGEMENT -->
    <div style="border:1.5px solid ${acc};border-radius:6px;padding:14px 16px">
      <div style="text-align:center;font-size:11px;font-weight:700;color:${acc};text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;border-bottom:1px solid #dde3f0;padding-bottom:7px">Acknowledgement and Declaration by Employee</div>
      ${tncHtml ? `<div style="font-size:10px;font-weight:700;margin-bottom:6px">Terms and Condition</div><div style="font-size:9.5px;color:#374151;margin-bottom:6px">The Asset has been issued to the individual with the below mentioned understanding.</div><ul style="padding-left:16px;margin-bottom:10px">${tncHtml}</ul>` : ''}
      <p style="font-size:10px;color:#374151;margin-bottom:12px">I, Ms/Mr <strong style="text-decoration:underline">${h.empname}</strong> ${c.ackText || 'hereby acknowledge that I have received the above-mentioned assets. I also have read and understood the terms and condition written above and agreed to abide them at all time.'}</p>
      <div style="text-align:right;font-size:10px;font-style:italic;color:#555;margin-bottom:14px">Employee Signature</div>
      ${h.remarks ? `<div style="font-size:10px"><strong>Remarks:</strong> ${h.remarks}</div>` : '<div style="font-size:10px"><strong>Remarks: -</strong></div>'}
    </div>

    <!-- FOOTER -->
    <div style="margin-top:12px;padding-top:8px;border-top:1px solid #dde3f0;display:flex;justify-content:space-between;align-items:center">
      <span style="font-size:8.5px;color:#999">${c.ftrLeft || c.companyName || 'IT Management Platform'}</span>
      <span style="font-size:8.5px;color:#999">${c.ftrCenter || 'Asset Handover Form'}</span>
      <span style="font-size:8.5px;color:#999">${c.ftrRight || now}</span>
    </div>
  </div>
  </body></html>`);
}

// ── Asset Returns ────────────────────────────────────────────
let eArnId = null;
function rAReturn(s = '') {
  let rets = [...(db.assetReturns || [])];
  if (s) rets = rets.filter(r => r.empname.toLowerCase().includes(s) || r.rno.toLowerCase().includes(s) || (r.receivedBy || '').toLowerCase().includes(s));
  rets.sort((a, b) => b.ca - a.ca);
  document.getElementById('arn-count').textContent = rets.length;
  document.getElementById('arn-tb').innerHTML = rets.length ? rets.map(r => `
    <tr onclick="viewReturn('${r.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-weight:700;color:var(--accent)">${r.rno}</td>
      <td><strong>${r.empname}</strong></td>
      <td style="font-family:var(--mono);font-size:.72rem;color:var(--muted)">${r.empcode || '—'}</td>
      <td style="font-size:.73rem">${r.division || '—'}</td>
      <td style="font-size:.73rem">${r.branch || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${r.rdate || '—'}</td>
      <td style="font-size:.73rem">${r.receivedBy || '—'}</td>
      <td><span class="badge binfo">${(r.items || []).length} item${(r.items || []).length === 1 ? '' : 's'}</span></td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bg bs bi" onclick="printARN('${r.id}')" title="Print PDF">🖨️</button>
        <button class="btn bg bs bi" onclick="editARN('${r.id}')">✏️</button>
        <button class="btn bd bs bi" onclick="delARN('${r.id}')">🗑️</button>
      </div></td>
    </tr>
  `).join('') : '<tr><td colspan="9" style="text-align:center;padding:40px;color:var(--muted)">No return records found. Click + New Return to create one.</td></tr>';
}

function arnAddRow(data) {
  const tb = document.getElementById('arn-items-body');
  const idx = tb.children.length + 1;
  const d = data || {};
  const conds = ['Working', 'Damaged', 'Needs Repair', 'Lost/Missing'];
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td style="text-align:center;border:1px solid var(--border);padding:4px;color:var(--muted);font-size:.8rem">${idx}</td>
    <td style="border:1px solid var(--border);padding:2px"><input style="width:100%;border:none;background:transparent;color:var(--text);font-size:.8rem;padding:3px 5px" placeholder="Asset description" value="${d.particular || ''}"></td>
    <td style="border:1px solid var(--border);padding:2px"><input style="width:100%;border:none;background:transparent;color:var(--text);font-family:var(--mono);font-size:.78rem;padding:3px 5px" placeholder="Code / Serial" value="${d.asset_code || ''}"></td>
    <td style="border:1px solid var(--border);padding:2px"><input type="number" min="1" style="width:100%;border:none;background:transparent;color:var(--text);font-size:.8rem;padding:3px 5px;text-align:center" value="${d.qty || 1}"></td>
    <td style="border:1px solid var(--border);padding:2px"><select style="width:100%;border:none;background:transparent;color:var(--text);font-size:.78rem;padding:3px 5px">${conds.map(c => `<option ${d.condition === c ? 'selected' : ''}>${c}</option>`).join('')}</select></td>
    <td style="border:1px solid var(--border);padding:2px"><input style="width:100%;border:none;background:transparent;color:var(--text);font-size:.78rem;padding:3px 5px" placeholder="Remarks" value="${d.remarks || ''}"></td>
    <td style="border:1px solid var(--border);padding:2px;text-align:center"><button onclick="this.closest('tr').remove();arnReindex()" style="background:none;border:none;cursor:pointer;color:var(--red);font-size:.9rem">✕</button></td>`;
  tb.appendChild(tr);
}

function arnReindex() {
  const rows = document.getElementById('arn-items-body').children;
  for (let i = 0; i < rows.length; i++) rows[i].cells[0].textContent = i + 1;
}

function arnGetItems() {
  const rows = document.getElementById('arn-items-body').children;
  const items = [];
  for (const tr of rows) {
    const ins = tr.querySelectorAll('input');
    const sel = tr.querySelector('select');
    if (ins[0]?.value.trim()) items.push({ particular: ins[0].value.trim(), asset_code: ins[1].value.trim(), qty: parseInt(ins[2].value) || 1, condition: sel?.value || 'Working', remarks: ins[3].value.trim() });
  }
  return items;
}

function openARN() {
  eArnId = null;
  document.getElementById('arn-mt').textContent = 'New Asset Return';
  ['arn-empname', 'arn-empcode', 'arn-division', 'arn-branch', 'arn-handoverref', 'arn-receivedby', 'arn-sig-returned', 'arn-sig-received', 'arn-sig-verify', 'arn-sig-itm', 'arn-remarks'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('arn-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('arn-receivedby').value = cu?.name || '';
  document.getElementById('arn-items-body').innerHTML = '';
  arnAddRow();
  oM('m-arn');
}

function editARN(id) {
  const r = db.assetReturns.find(x => x.id === id);
  if (!r) return;
  eArnId = id;
  document.getElementById('arn-mt').textContent = 'Edit Asset Return';
  document.getElementById('arn-empname').value = r.empname;
  document.getElementById('arn-empcode').value = r.empcode;
  document.getElementById('arn-division').value = r.division;
  document.getElementById('arn-branch').value = r.branch;
  document.getElementById('arn-handoverref').value = r.handoverRef;
  document.getElementById('arn-date').value = r.rdate;
  document.getElementById('arn-receivedby').value = r.receivedBy;
  document.getElementById('arn-sig-returned').value = r.sigReturned;
  document.getElementById('arn-sig-received').value = r.sigReceived;
  document.getElementById('arn-sig-verify').value = r.sigVerify;
  document.getElementById('arn-sig-itm').value = r.sigItm;
  document.getElementById('arn-remarks').value = r.remarks;
  document.getElementById('arn-items-body').innerHTML = '';
  (r.items || []).forEach(it => arnAddRow(it));
  if (!r.items || !r.items.length) arnAddRow();
  oM('m-arn');
}

async function saveARN() {
  const empname = document.getElementById('arn-empname').value.trim();
  if (!empname) { toast('Employee name required', 'error'); return; }
  const items = arnGetItems();
  const p = {
    employee_name: empname,
    employee_code: document.getElementById('arn-empcode').value.trim(),
    division: document.getElementById('arn-division').value.trim(),
    branch: document.getElementById('arn-branch').value.trim(),
    handover_ref: document.getElementById('arn-handoverref').value.trim(),
    return_date: document.getElementById('arn-date').value || null,
    received_by: document.getElementById('arn-receivedby').value.trim(),
    items,
    sig_returned_by: document.getElementById('arn-sig-returned').value.trim(),
    sig_received_by: document.getElementById('arn-sig-received').value.trim(),
    sig_verify_manager: document.getElementById('arn-sig-verify').value.trim(),
    sig_it_manager: document.getElementById('arn-sig-itm').value.trim(),
    remarks: document.getElementById('arn-remarks').value.trim(),
    user_name: cu.name
  };
  try {
    if (eArnId) await api('PUT', `/api/asset-returns/${eArnId}`, p);
    else await api('POST', '/api/asset-returns', p);
    await loadAll(); cM('m-arn'); toast(eArnId ? 'Return updated' : 'Return created', 'success'); render();
  } catch (e) { toast(e.message, 'error'); }
}

async function delARN(id) {
  const r = db.assetReturns.find(x => x.id === id);
  if (!r || !confirm(`Delete return ${r.rno}?`)) return;
  try { await api('DELETE', `/api/asset-returns/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); }
}

function printARN(id) {
  loadAhoCfg();
  let r;
  if (id) {
    r = db.assetReturns.find(x => x.id === id);
    if (!r) { toast('Record not found', 'error'); return; }
  } else {
    r = {
      rno: 'ARN-PREVIEW',
      empname: document.getElementById('arn-empname')?.value || '—',
      empcode: document.getElementById('arn-empcode')?.value || '',
      division: document.getElementById('arn-division')?.value || '',
      branch: document.getElementById('arn-branch')?.value || '',
      handoverRef: document.getElementById('arn-handoverref')?.value || '',
      rdate: document.getElementById('arn-date')?.value || '',
      receivedBy: document.getElementById('arn-receivedby')?.value || '',
      items: arnGetItems(),
      sigReturned: document.getElementById('arn-sig-returned')?.value || '',
      sigReceived: document.getElementById('arn-sig-received')?.value || '',
      sigVerify: document.getElementById('arn-sig-verify')?.value || '',
      sigItm: document.getElementById('arn-sig-itm')?.value || '',
      remarks: document.getElementById('arn-remarks')?.value || ''
    };
  }

  const c = ahoCfg;
  const acc = c.hdrBg || '#1e3a5f';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }

  const itemsHtml = (r.items || []).map((it, i) => `
    <tr>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${i + 1}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px"><strong>${it.particular || '—'}</strong></td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px;font-family:monospace;color:${acc}">${it.asset_code || '—'}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${it.qty || 1}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${it.condition || 'Working'}</td>
      <td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px">${it.remarks || '—'}</td>
    </tr>`).join('') || `<tr><td colspan="6" style="border:1px solid #c0c8d8;padding:10px;text-align:center;font-size:11px;color:#999">No assets listed</td></tr>`;

  const now = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });

  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8">
  <title>Asset Return — ${r.rno}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#1a1a2e;padding:28px 32px;position:relative}
    table{border-collapse:collapse;width:100%}
    @media print{body{padding:18px 22px;-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:12mm}}
  </style>
  </head><body>
  ${wmHtml}
  <div style="position:relative;z-index:1">

    <!-- HEADER -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${acc};padding-bottom:12px;margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:14px">
        ${logo ? logo : `<div style="width:52px;height:52px;background:${acc};border-radius:8px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:18px">${(c.companyName || 'IT')[0]}</div>`}
        <div>
          <div style="font-size:20px;font-weight:800;color:${acc}">${c.companyName || 'Family'}</div>
          <div style="font-size:10px;color:#555;margin-top:2px">${c.companyDept || 'Information Technology Division'}</div>
          <div style="font-size:9.5px;color:${acc};margin-top:1px">${c.companyEmail || ''}</div>
        </div>
      </div>
      <div style="text-align:right">
        <div style="font-size:18px;font-weight:900;color:${acc};letter-spacing:.5px">ASSET RETURN FORM</div>
        <div style="font-family:monospace;font-size:11px;color:#555;margin-top:4px">${r.rno}</div>
        <div style="font-size:9px;color:#888;margin-top:2px">Printed: ${now}</div>
      </div>
    </div>

    <!-- EMPLOYEE INFO -->
    <table style="margin-bottom:12px">
      <tr>
        <td style="border:1px solid #c0c8d8;padding:6px 10px;width:50%">
          <table style="width:100%">
            <tr><td style="font-size:10px;color:#555;width:140px">Name of Employee:</td><td style="font-size:10.5px;font-weight:700;color:${acc}">${r.empname}</td></tr>
            <tr><td style="font-size:10px;color:#555">Employee Code:</td><td style="font-size:10.5px;font-weight:600">${r.empcode || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Division:</td><td style="font-size:10px">${r.division || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Branch:</td><td style="font-size:10px">${r.branch || '—'}</td></tr>
          </table>
        </td>
        <td style="border:1px solid #c0c8d8;padding:6px 10px;width:50%">
          <table style="width:100%">
            <tr><td style="font-size:10px;color:#555;width:140px">Original Handover Ref:</td><td style="font-size:10px;font-family:monospace">${r.handoverRef || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Return Date:</td><td style="font-size:10.5px;font-weight:600;color:${acc}">${r.rdate || '—'}</td></tr>
            <tr><td style="font-size:10px;color:#555">Received By:</td><td style="font-size:10.5px;font-weight:600">${r.receivedBy || '—'}</td></tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- INTRO TEXT -->
    <p style="font-size:10px;color:#374151;margin-bottom:10px;font-style:italic">Please find below the assets returned by the employee, along with their condition at the time of return.</p>

    <!-- ASSETS TABLE -->
    <table style="margin-bottom:12px">
      <thead>
        <tr style="background:${acc};color:#fff">
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:44px;text-align:center">S. No</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">PARTICULAR</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">ASSET CODE / SERIAL No.</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:44px;text-align:center">QTY</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:90px;text-align:center">CONDITION</th>
          <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">REMARKS</th>
        </tr>
      </thead>
      <tbody>${itemsHtml}</tbody>
    </table>

    <!-- SIGNATURES -->
    <table style="margin-bottom:16px">
      <tr>
        ${[['Returned By (Employee)', r.sigReturned], ['Received By (IT)', r.sigReceived], ['Verify by Asst. Manager', r.sigVerify], ['Approved by IT Manager', r.sigItm]].map(([title, name]) => `
        <td style="border:1px solid #c0c8d8;padding:10px 12px;width:25%;vertical-align:top">
          <div style="font-size:10px;font-weight:700;color:#374151;margin-bottom:6px">${title}</div>
          <div style="font-size:10px;color:#555;margin-bottom:18px"><em>Name: <strong style="color:${acc}">${name || '—'}</strong></em></div>
          <div style="font-size:9.5px;color:#888;border-top:1px dashed #c0c8d8;padding-top:4px"><em>Signature:</em></div>
          <div style="height:32px"></div>
        </td>`).join('')}
      </tr>
    </table>

    <!-- ACKNOWLEDGEMENT -->
    <div style="border:1.5px solid ${acc};border-radius:6px;padding:14px 16px">
      <div style="text-align:center;font-size:11px;font-weight:700;color:${acc};text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;border-bottom:1px solid #dde3f0;padding-bottom:7px">Acknowledgement and Declaration</div>
      <p style="font-size:10px;color:#374151;margin-bottom:12px">This confirms that Ms/Mr <strong style="text-decoration:underline">${r.empname}</strong> has returned the above-mentioned asset(s) to the IT Department in the condition stated above.</p>
      <div style="text-align:right;font-size:10px;font-style:italic;color:#555;margin-bottom:14px">IT Department Signature</div>
      ${r.remarks ? `<div style="font-size:10px"><strong>Remarks:</strong> ${r.remarks}</div>` : '<div style="font-size:10px"><strong>Remarks: -</strong></div>'}
    </div>

    <!-- FOOTER -->
    <div style="margin-top:12px;padding-top:8px;border-top:1px solid #dde3f0;display:flex;justify-content:space-between;align-items:center">
      <span style="font-size:8.5px;color:#999">${c.ftrLeft || c.companyName || 'IT Management Platform'}</span>
      <span style="font-size:8.5px;color:#999">Asset Return Form</span>
      <span style="font-size:8.5px;color:#999">${c.ftrRight || now}</span>
    </div>
  </div>
  </body></html>`);
}


// ── Asset Handover Template ───────────────────────────────────
function rAhoTemplate() {
  loadAhoCfg();
  const c = ahoCfg;
  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🪪 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid var(--accent);color:var(--accent);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:#1e3a5f;color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>📋 <strong>Asset Handover Template</strong> — Changes reflect on all printed Asset Handover PDFs</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="previewAhoSample()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="saveAhoCfg()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="resetAhoCfg()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">

      <!-- Logo -->
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
        <div id="ahotpl-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
          ${c.logo ? `<img src="${c.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('ahotpl-logo-file').click()">📁 Upload Logo</button>
          ${c.logo ? `<button class="btn bd bs" onclick="removeAhoLogo()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="ahotpl-logo-file" accept="image/*" onchange="onAhoLogoUpload(this)" style="display:none">
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Logo Height: <span id="ahotpl-logo-h-val">${c.logoH || 50}</span>px</label>
        <input type="range" id="ahotpl-logo-h" min="20" max="100" value="${c.logoH || 50}" style="width:100%;margin-top:6px" oninput="document.getElementById('ahotpl-logo-h-val').textContent=this.value;rAhoPreview()"></div>
      </div>

      <!-- Watermark -->
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
          <input type="checkbox" id="ahotpl-wm-en" ${c.wmEnabled ? 'checked' : ''} onchange="rAhoPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
          <input type="checkbox" id="ahotpl-wm-uselogo" ${c.wmUseLogo ? 'checked' : ''} onchange="rAhoPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem">Use Company Logo as Watermark</span>
        </label>
        <div id="ahotpl-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
          ${c.wm ? `<img src="${c.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('ahotpl-wm-file').click()">📁 Upload Watermark</button>
          ${c.wm ? `<button class="btn bd bs" onclick="removeAhoWm()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="ahotpl-wm-file" accept="image/*" onchange="onAhoWmUpload(this)" style="display:none">
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Opacity: <span id="ahotpl-wm-op-val">${Math.round((c.wmOpacity || 0.07) * 100)}</span>%</label>
        <input type="range" id="ahotpl-wm-opacity" min="2" max="30" value="${Math.round((c.wmOpacity || 0.07) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('ahotpl-wm-op-val').textContent=this.value;rAhoPreview()"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Size: <span id="ahotpl-wm-sz-val">${c.wmSize || 60}</span>%</label>
        <input type="range" id="ahotpl-wm-size" min="20" max="90" value="${c.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('ahotpl-wm-sz-val').textContent=this.value;rAhoPreview()"></div>
      </div>

      <!-- Company & Header -->
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🏢 Company Info</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Company / Organization Name</label>
        <input type="text" id="ahotpl-coname" value="${c.companyName || 'Family'}" oninput="rAhoPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Department / Division</label>
        <input type="text" id="ahotpl-codept" value="${c.companyDept || 'Information Technology Division'}" oninput="rAhoPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Email</label>
        <input type="text" id="ahotpl-coemail" value="${c.companyEmail || 'support@family.com.qa'}" oninput="rAhoPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Accent / Theme Colour</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <input type="color" id="ahotpl-accent" value="${c.hdrBg || '#1e3a5f'}" oninput="document.getElementById('ahotpl-accent-val').textContent=this.value;rAhoPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
          <span id="ahotpl-accent-val" style="font-family:var(--mono);font-size:.78rem">${c.hdrBg || '#1e3a5f'}</span>
        </div></div>
      </div>

      <!-- Footer -->
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Left Text</label>
        <input type="text" id="ahotpl-ftr-l" value="${c.ftrLeft || c.companyName || 'Family'}" oninput="rAhoPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Centre Text</label>
        <input type="text" id="ahotpl-ftr-c" value="${c.ftrCenter || 'Asset Handover Form'}" oninput="rAhoPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Right Text</label>
        <input type="text" id="ahotpl-ftr-r" value="${c.ftrRight || ''}" placeholder="Auto: date" oninput="rAhoPreview()" style="margin-top:5px"></div>
      </div>

      <!-- Default Signatories -->
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>✍️ Default Signatories</h2></div>
        <div style="font-size:.7rem;color:var(--muted);margin-bottom:10px">Pre-fill names on new handover forms</div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Asset-in-Charge</label>
        <input type="text" id="ahotpl-sig-charge" value="${c.sigChargeDefault || ''}" placeholder="e.g. QAISER" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Verify by Asst. Manager</label>
        <input type="text" id="ahotpl-sig-verify" value="${c.sigVerifyDefault || ''}" placeholder="e.g. SHAMNAD" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Approved by IT Manager</label>
        <input type="text" id="ahotpl-sig-itm" value="${c.sigItmDefault || ''}" placeholder="e.g. FAISAL HABEEBULLA" style="margin-top:5px"></div>
      </div>

      <!-- T&C -->
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📜 Terms &amp; Conditions</h2></div>
        <div style="font-size:.7rem;color:var(--muted);margin-bottom:8px">One condition per line — printed as bullet list on every handover form.</div>
        <textarea id="ahotpl-tnc" rows="8" style="font-size:.78rem;line-height:1.6" oninput="rAhoPreview()">${c.tncText || ''}</textarea>
        <div class="fgrp" style="margin-top:12px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Acknowledgement Text</label>
        <textarea id="ahotpl-ack" rows="3" style="font-size:.78rem;line-height:1.6;margin-top:5px" oninput="rAhoPreview()">${c.ackText || ''}</textarea>
        </div>
      </div>
    </div>

    <!-- LIVE PREVIEW -->
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample asset handover layout</span></h2></div>
      <div id="ahotpl-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:24px 28px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:600px"></div>
    </div>
  </div>`;
  rAhoPreview();
}

function getAhoCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: ahoCfg.logo || '', wm: ahoCfg.wm || '',
    logoH: g('ahotpl-logo-h', ahoCfg.logoH || 50),
    wmEnabled: g('ahotpl-wm-en', false),
    wmUseLogo: g('ahotpl-wm-uselogo', false),
    wmOpacity: g('ahotpl-wm-opacity', Math.round((ahoCfg.wmOpacity || 0.07) * 100)) / 100,
    wmSize: g('ahotpl-wm-size', ahoCfg.wmSize || 60),
    hdrBg: g('ahotpl-accent', ahoCfg.hdrBg || '#1e3a5f'),
    companyName: g('ahotpl-coname', ahoCfg.companyName || 'Family'),
    companyDept: g('ahotpl-codept', ahoCfg.companyDept || 'Information Technology Division'),
    companyEmail: g('ahotpl-coemail', ahoCfg.companyEmail || 'support@family.com.qa'),
    ftrLeft: g('ahotpl-ftr-l', ahoCfg.ftrLeft || ''),
    ftrCenter: g('ahotpl-ftr-c', ahoCfg.ftrCenter || 'Asset Handover Form'),
    ftrRight: g('ahotpl-ftr-r', ahoCfg.ftrRight || ''),
    sigChargeDefault: g('ahotpl-sig-charge', ahoCfg.sigChargeDefault || ''),
    sigVerifyDefault: g('ahotpl-sig-verify', ahoCfg.sigVerifyDefault || ''),
    sigItmDefault: g('ahotpl-sig-itm', ahoCfg.sigItmDefault || ''),
    tncText: g('ahotpl-tnc', ahoCfg.tncText || ''),
    ackText: g('ahotpl-ack', ahoCfg.ackText || ''),
  };
}

function saveAhoCfg() {
  const vals = getAhoCfgFormValues();
  ahoCfg = { ...vals, logo: ahoCfg.logo || '', wm: ahoCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['ahoTemplateCfg'] = ahoCfg;
  api('PUT', '/api/app-settings/ahoTemplateCfg', ahoCfg).then(() => toast('Asset Handover template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}

function resetAhoCfg() {
  if (!confirm('Reset Asset Handover template to defaults?')) return;
  ahoCfg = {}; if (db.settings) db.settings['ahoTemplateCfg'] = {}; api('PUT', '/api/app-settings/ahoTemplateCfg', {}).catch(() => { }); loadAhoCfg(); rAhoTemplate(); toast('Reset to defaults', 'info');
}

function removeAhoLogo() { ahoCfg.logo = ''; rAhoTemplate(); }
function removeAhoWm() { ahoCfg.wm = ''; rAhoTemplate(); }

function onAhoLogoUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    ahoCfg.logo = e.target.result;
    const prev = document.getElementById('ahotpl-logo-prev');
    if (prev) prev.innerHTML = `<img src="${ahoCfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">`;
    rAhoPreview();
  }; r.readAsDataURL(f);
}
function onAhoWmUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    ahoCfg.wm = e.target.result;
    const prev = document.getElementById('ahotpl-wm-prev');
    if (prev) prev.innerHTML = `<img src="${ahoCfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`;
    rAhoPreview();
  }; r.readAsDataURL(f);
}

function rAhoPreview() {
  const wrap = document.getElementById('ahotpl-preview-wrap'); if (!wrap) return;
  const c = getAhoCfgFormValues();
  const acc = c.hdrBg || '#1e3a5f';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const now = new Date().toLocaleDateString('en-GB');
  wrap.innerHTML = `<div style="position:relative;font-family:Arial,sans-serif">${wmHtml}
    <div style="position:relative;z-index:1">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${acc};padding-bottom:10px;margin-bottom:12px">
        <div style="display:flex;align-items:center;gap:10px">
          ${logo || `<div style="width:40px;height:40px;background:${acc};border-radius:6px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:14px">${(c.companyName || 'IT')[0]}</div>`}
          <div>
            <div style="font-size:13px;font-weight:800;color:${acc}">${c.companyName || 'Family'}</div>
            <div style="font-size:8px;color:#555">${c.companyDept || 'Information Technology Division'}</div>
            <div style="font-size:7.5px;color:${acc}">${c.companyEmail || ''}</div>
          </div>
        </div>
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:900;color:${acc}">ASSET HANDOVER FORM</div>
          <div style="font-size:8px;color:#888;margin-top:2px;font-family:monospace">AHO-2026-0001</div>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px">
        <tr>
          <td style="border:1px solid #c0c8d8;padding:5px 8px;width:50%;font-size:8px"><strong style="color:${acc}">JINI JOHNY</strong><br>Code: 100552 | Division: IT</td>
          <td style="border:1px solid #c0c8d8;padding:5px 8px;font-size:8px">Transfer No: —<br>Date: ${now} | By: SOORAJ</td>
        </tr>
      </table>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px">
        <thead><tr style="background:${acc};color:#fff">
          <th style="border:1px solid ${acc};padding:5px;font-size:8px;width:30px">No</th>
          <th style="border:1px solid ${acc};padding:5px;font-size:8px">PARTICULAR</th>
          <th style="border:1px solid ${acc};padding:5px;font-size:8px">ASSET CODE</th>
          <th style="border:1px solid ${acc};padding:5px;font-size:8px;width:28px">QTY</th>
          <th style="border:1px solid ${acc};padding:5px;font-size:8px">REMARKS</th>
        </tr></thead>
        <tbody>
          <tr><td style="border:1px solid #c0c8d8;padding:4px;text-align:center;font-size:8px">1</td><td style="border:1px solid #c0c8d8;padding:4px;font-size:8px">SAMSUNG GALAXY A24 8/128GB</td><td style="border:1px solid #c0c8d8;padding:4px;font-size:8px;font-family:monospace;color:${acc}">C000004459</td><td style="border:1px solid #c0c8d8;padding:4px;text-align:center;font-size:8px">1</td><td style="border:1px solid #c0c8d8;padding:4px;font-size:8px">Smartphone</td></tr>
        </tbody>
      </table>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px">
        <tr>${[['Asset-in-Charge', c.sigChargeDefault || 'QAISER'], ['Received By', 'JINI'], ['Verify by Asst. Mgr', c.sigVerifyDefault || 'SHAMNAD'], ['Approved by IT Mgr', c.sigItmDefault || 'FAISAL']].map(([t, n]) => `<td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:7.5px;width:25%"><div style="font-weight:700;margin-bottom:4px">${t}</div><div style="color:${acc};font-style:italic">Name: ${n}</div><div style="color:#ccc;margin-top:12px;border-top:1px dashed #ddd;padding-top:3px;font-size:7px">Signature:</div></td>`).join('')}</tr>
      </table>
      <div style="border:1.5px solid ${acc};border-radius:4px;padding:10px">
        <div style="text-align:center;font-size:8.5px;font-weight:700;color:${acc};margin-bottom:8px">ACKNOWLEDGEMENT AND DECLARATION BY EMPLOYEE</div>
        <div style="font-size:7.5px;color:#374151;margin-bottom:6px">Terms and Condition</div>
        <div style="font-size:7px;color:#555;margin-bottom:8px">${(c.tncText || 'Asset issued solely for official purpose.').split('\n').slice(0, 3).map(l => '• ' + l).join('<br>')}</div>
        <div style="font-size:7.5px;color:#374151;margin-bottom:10px">I, Ms/Mr <strong style="text-decoration:underline">JINI</strong> ${(c.ackText || 'hereby acknowledge receipt of the above assets.').slice(0, 80)}…</div>
        <div style="text-align:right;font-size:7.5px;font-style:italic;color:#555">Employee Signature</div>
        <div style="font-size:7.5px;margin-top:6px"><strong>Remarks: -</strong></div>
      </div>
      <div style="margin-top:8px;padding-top:6px;border-top:1px solid #dde3f0;display:flex;justify-content:space-between">
        <span style="font-size:7px;color:#999">${c.ftrLeft || c.companyName || ''}</span>
        <span style="font-size:7px;color:#999">${c.ftrCenter || 'Asset Handover Form'}</span>
        <span style="font-size:7px;color:#999">${c.ftrRight || now}</span>
      </div>
    </div>
  </div>`;
}

function previewAhoSample() {
  const c = getAhoCfgFormValues();
  const acc = c.hdrBg || '#1e3a5f';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const now = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const sample = {
    hno: 'AHO-2026-0001', empname: 'JINI JOHNY', empcode: '100552', division: 'Information Technology', branch: 'Head Office — Doha', transfer: 'AT-2026-0087', reqref: 'REQ-2026-0123', hdate: '08/05/2026', by: cu?.name || 'SOORAJ',
    items: [{ particular: 'SAMSUNG GALAXY A24 8/128GB', asset_code: 'C000004459', qty: 1, remarks: 'Smartphone' }, { particular: 'HP LAPTOP 15s-fq5330TU', asset_code: 'L000001234', qty: 1, remarks: 'Laptop — IT use' }],
    sigCharge: c.sigChargeDefault || 'QAISER', sigReceived: 'JINI JOHNY', sigVerify: c.sigVerifyDefault || 'SHAMNAD', sigItm: c.sigItmDefault || 'FAISAL HABEEBULLA', remarks: ''
  };
  const itemsHtml = sample.items.map((it, i) => `<tr><td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${i + 1}</td><td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px"><strong>${it.particular}</strong></td><td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px;font-family:monospace;color:${acc}">${it.asset_code}</td><td style="border:1px solid #c0c8d8;padding:6px 8px;text-align:center;font-size:11px">${it.qty}</td><td style="border:1px solid #c0c8d8;padding:6px 8px;font-size:11px">${it.remarks}</td></tr>`).join('');
  const tncLines = (c.tncText || 'Asset issued solely for official use.\nReturn asset upon resignation or termination.\nReport any loss or damage immediately.').split('\n').filter(Boolean);
  const tncHtml = tncLines.map(l => `<li style="font-size:9.5px;color:#374151;margin-bottom:3px">${l}</li>`).join('');
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Asset Handover — ${sample.hno} (Sample)</title>
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#1a1a2e;padding:28px 32px;position:relative}table{border-collapse:collapse;width:100%}@media print{body{padding:18px 22px;-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:12mm}}</style>
  </head><body>${wmHtml}
  <div style="position:relative;z-index:1">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${acc};padding-bottom:12px;margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:14px">
        ${logo || `<div style="width:52px;height:52px;background:${acc};border-radius:8px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:18px">${(c.companyName || 'IT')[0]}</div>`}
        <div><div style="font-size:20px;font-weight:800;color:${acc}">${c.companyName || 'Family'}</div><div style="font-size:10px;color:#555;margin-top:2px">${c.companyDept || 'Information Technology Division'}</div><div style="font-size:9.5px;color:${acc};margin-top:1px">${c.companyEmail || ''}</div></div>
      </div>
      <div style="text-align:right"><div style="font-size:18px;font-weight:900;color:${acc};letter-spacing:.5px">ASSET HANDOVER FORM</div><div style="font-family:monospace;font-size:11px;color:#555;margin-top:4px">${sample.hno}</div><div style="font-size:9px;color:#888;margin-top:2px">Printed: ${now}</div><div style="font-size:9px;color:#f59e0b;font-weight:700;margin-top:3px">⚠ SAMPLE PREVIEW</div></div>
    </div>
    <table style="margin-bottom:12px"><tr>
      <td style="border:1px solid #c0c8d8;padding:6px 10px;width:50%"><table style="width:100%">
        <tr><td style="font-size:10px;color:#555;width:140px">Name of Employee:</td><td style="font-size:10.5px;font-weight:700;color:${acc}">${sample.empname}</td></tr>
        <tr><td style="font-size:10px;color:#555">Employee Code:</td><td style="font-size:10.5px;font-weight:600">${sample.empcode}</td></tr>
        <tr><td style="font-size:10px;color:#555">Division:</td><td style="font-size:10px">${sample.division}</td></tr>
        <tr><td style="font-size:10px;color:#555">Branch:</td><td style="font-size:10px">${sample.branch}</td></tr>
      </table></td>
      <td style="border:1px solid #c0c8d8;padding:6px 10px;width:50%"><table style="width:100%">
        <tr><td style="font-size:10px;color:#555;width:140px">Asset Transfer No:</td><td style="font-size:10px;font-family:monospace">${sample.transfer}</td></tr>
        <tr><td style="font-size:10px;color:#555">Request Ref:</td><td style="font-size:10px;font-family:monospace">${sample.reqref}</td></tr>
        <tr><td style="font-size:10px;color:#555">Handover Date:</td><td style="font-size:10.5px;font-weight:600;color:${acc}">${sample.hdate}</td></tr>
        <tr><td style="font-size:10px;color:#555">Handover By:</td><td style="font-size:10.5px;font-weight:600">${sample.by}</td></tr>
      </table></td>
    </tr></table>
    <p style="font-size:10px;color:#374151;margin-bottom:10px;font-style:italic">Please find below the assets handed over to you, to support you in carrying out your assignment in the most proficient manner.</p>
    <table style="margin-bottom:12px"><thead><tr style="background:${acc};color:#fff">
      <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:44px;text-align:center">S. No</th>
      <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">PARTICULAR</th>
      <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">ASSET CODE / SERIAL No.</th>
      <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700;width:44px;text-align:center">QTY</th>
      <th style="border:1px solid ${acc};padding:7px 8px;font-size:10.5px;font-weight:700">REMARKS</th>
    </tr></thead><tbody>${itemsHtml}</tbody></table>
    <table style="margin-bottom:16px"><tr>
      ${[['Asset-in-Charge', sample.sigCharge], ['Received By', sample.sigReceived], ['Verify by Asst. Manager', sample.sigVerify], ['Approved by IT Manager', sample.sigItm]].map(([title, name]) => `<td style="border:1px solid #c0c8d8;padding:10px 12px;width:25%;vertical-align:top"><div style="font-size:10px;font-weight:700;color:#374151;margin-bottom:6px">${title}</div><div style="font-size:10px;color:#555;margin-bottom:18px"><em>Name: <strong style="color:${acc}">${name || '—'}</strong></em></div><div style="font-size:9.5px;color:#888;border-top:1px dashed #c0c8d8;padding-top:4px"><em>Signature:</em></div><div style="height:32px"></div></td>`).join('')}
    </tr></table>
    <div style="border:1.5px solid ${acc};border-radius:6px;padding:14px 16px">
      <div style="text-align:center;font-size:11px;font-weight:700;color:${acc};text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;border-bottom:1px solid #dde3f0;padding-bottom:7px">Acknowledgement and Declaration by Employee</div>
      ${tncHtml ? `<div style="font-size:10px;font-weight:700;margin-bottom:6px">Terms and Condition</div><div style="font-size:9.5px;color:#374151;margin-bottom:6px">The Asset has been issued to the individual with the below mentioned understanding.</div><ul style="padding-left:16px;margin-bottom:10px">${tncHtml}</ul>` : ''}
      <p style="font-size:10px;color:#374151;margin-bottom:12px">I, Ms/Mr <strong style="text-decoration:underline">${sample.empname}</strong> ${c.ackText || 'hereby acknowledge that I have received the above-mentioned assets. I also have read and understood the terms and condition written above and agreed to abide them at all time.'}</p>
      <div style="text-align:right;font-size:10px;font-style:italic;color:#555;margin-bottom:14px">Employee Signature</div>
      <div style="font-size:10px"><strong>Remarks: -</strong></div>
    </div>
    <div style="margin-top:12px;padding-top:8px;border-top:1px solid #dde3f0;display:flex;justify-content:space-between;align-items:center">
      <span style="font-size:8.5px;color:#999">${c.ftrLeft || c.companyName || 'IT Management Platform'}</span>
      <span style="font-size:8.5px;color:#999">${c.ftrCenter || 'Asset Handover Form'}</span>
      <span style="font-size:8.5px;color:#999">${c.ftrRight || now}</span>
    </div>
  </div></body></html>`);
}

// ── SIM Assign Template ───────────────────────────────────────
function rSimaTemplate() {
  loadSimaCfg();
  const c = simaCfg;
  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🪪 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid var(--accent);color:var(--accent);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:#0ea5e9;color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>📄 <strong>SIM Assignment Letter Template</strong> — Changes reflect on all printed SIM Assign Letters</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="previewSimaSample()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="saveSimaCfg()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="resetSimaCfg()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
        <div id="simatpl-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
          ${c.logo ? `<img src="${c.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('simatpl-logo-file').click()">📁 Upload Logo</button>
          ${c.logo ? `<button class="btn bd bs" onclick="removeSimaLogo()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="simatpl-logo-file" accept="image/*" onchange="onSimaLogoUpload(this)" style="display:none">
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Logo Height: <span id="simatpl-logo-h-val">${c.logoH || 60}</span>px</label>
        <input type="range" id="simatpl-logo-h" min="20" max="120" value="${c.logoH || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('simatpl-logo-h-val').textContent=this.value;rSimaPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
          <input type="checkbox" id="simatpl-wm-en" ${c.wmEnabled ? 'checked' : ''} onchange="rSimaPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
          <input type="checkbox" id="simatpl-wm-uselogo" ${c.wmUseLogo ? 'checked' : ''} onchange="rSimaPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem">Use Company Logo as Watermark</span>
        </label>
        <div id="simatpl-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
          ${c.wm ? `<img src="${c.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('simatpl-wm-file').click()">📁 Upload Watermark</button>
          ${c.wm ? `<button class="btn bd bs" onclick="removeSimaWm()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="simatpl-wm-file" accept="image/*" onchange="onSimaWmUpload(this)" style="display:none">
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Opacity: <span id="simatpl-wm-op-val">${Math.round((c.wmOpacity || 0.07) * 100)}</span>%</label>
        <input type="range" id="simatpl-wm-opacity" min="2" max="30" value="${Math.round((c.wmOpacity || 0.07) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('simatpl-wm-op-val').textContent=this.value;rSimaPreview()"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Size: <span id="simatpl-wm-sz-val">${c.wmSize || 60}</span>%</label>
        <input type="range" id="simatpl-wm-size" min="20" max="90" value="${c.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('simatpl-wm-sz-val').textContent=this.value;rSimaPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🏢 Company Info</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Company Name</label>
        <input type="text" id="simatpl-coname" value="${c.companyName || 'Family Food Centre'}" oninput="rSimaPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Accent Colour <span style="font-weight:400">(company name highlight)</span></label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <input type="color" id="simatpl-accent" value="${c.accentColor || '#3db54a'}" oninput="document.getElementById('simatpl-accent-val').textContent=this.value;rSimaPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
          <span id="simatpl-accent-val" style="font-family:var(--mono);font-size:.78rem">${c.accentColor || '#3db54a'}</span>
        </div></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🔤 Typography</h2></div>
        <div class="fgrp" style="margin-bottom:12px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Font Family</label>
        <select id="simatpl-font" onchange="rSimaPreview()" style="margin-top:6px;width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;background:var(--dim);color:var(--text);font-size:.83rem">
          <option value="'Segoe UI',Arial,sans-serif" ${(c.fontFamily || "'Segoe UI',Arial,sans-serif") === "'Segoe UI',Arial,sans-serif" ? 'selected' : ''}>Segoe UI (Default)</option>
          <option value="Arial,sans-serif" ${c.fontFamily === 'Arial,sans-serif' ? 'selected' : ''}>Arial</option>
          <option value="'Times New Roman',Times,serif" ${c.fontFamily === "'Times New Roman',Times,serif" ? 'selected' : ''}>Times New Roman</option>
          <option value="Georgia,serif" ${c.fontFamily === 'Georgia,serif' ? 'selected' : ''}>Georgia</option>
          <option value="Verdana,Geneva,sans-serif" ${c.fontFamily === 'Verdana,Geneva,sans-serif' ? 'selected' : ''}>Verdana</option>
          <option value="'Trebuchet MS',sans-serif" ${c.fontFamily === "'Trebuchet MS',sans-serif" ? 'selected' : ''}>Trebuchet MS</option>
          <option value="'Calibri','Gill Sans',sans-serif" ${c.fontFamily === "'Calibri','Gill Sans',sans-serif" ? 'selected' : ''}>Calibri</option>
          <option value="'Book Antiqua',Palatino,serif" ${c.fontFamily === "'Book Antiqua',Palatino,serif" ? 'selected' : ''}>Book Antiqua</option>
        </select></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Font Size: <span id="simatpl-fontsize-val">${c.fontSize || 12}</span>px</label>
        <input type="range" id="simatpl-fontsize" min="9" max="16" step="1" value="${c.fontSize || 12}" style="width:100%;margin-top:6px" oninput="document.getElementById('simatpl-fontsize-val').textContent=this.value;rSimaPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>✉️ Letter Content</h2></div>
        <div class="fgrp" style="margin-bottom:10px">
          <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Main Body Paragraph</label>
          <div style="font-size:.7rem;color:var(--muted);margin:4px 0 6px">Primary paragraph about SIM card issuance.</div>
          <textarea id="simatpl-bodytext" rows="5" style="font-size:.78rem;line-height:1.6" oninput="rSimaPreview()">${c.bodyText || 'Concerning the captioned subject, the Management has decided to provide you with a SIM Card under a closed user group connection for the position that you have joined with us. The company bears only the rental allotted to your usage and any excess of the limit shall be rendered from your salary.'}</textarea>
        </div>
        <div class="fgrp" style="margin-bottom:10px">
          <label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Return Policy Paragraph</label>
          <textarea id="simatpl-returntext" rows="3" style="font-size:.78rem;line-height:1.6" oninput="rSimaPreview()">${c.returnText || 'At the time of leaving the services of the Company, you will have to return this sim card to the undersigned of the Company.'}</textarea>
        </div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Closing Salutation</label>
        <input type="text" id="simatpl-salutation" value="${c.closingSalutation || 'Yours Faithfully,'}" oninput="rSimaPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Closing Company Line</label>
        <input type="text" id="simatpl-closing" value="${c.closingCompany || 'For Family Food Centre'}" oninput="rSimaPreview()" style="margin-top:5px"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Left Text</label>
        <input type="text" id="simatpl-ftr-l" value="${c.ftrLeft || ''}" placeholder="Company or IT dept" oninput="rSimaPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Centre Text</label>
        <input type="text" id="simatpl-ftr-c" value="${c.ftrCenter || 'SIM Card Assignment Letter'}" oninput="rSimaPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Right Text <span style="font-weight:400">(blank = auto date)</span></label>
        <input type="text" id="simatpl-ftr-r" value="${c.ftrRight || ''}" placeholder="Auto: date" oninput="rSimaPreview()" style="margin-top:5px"></div>
      </div>
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample SIM assignment letter</span></h2></div>
      <div id="simatpl-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:24px 28px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:600px"></div>
    </div>
  </div>`;
  rSimaPreview();
}

function getSimaCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: simaCfg.logo || '', wm: simaCfg.wm || '',
    logoH: g('simatpl-logo-h', simaCfg.logoH || 60),
    wmEnabled: g('simatpl-wm-en', false),
    wmUseLogo: g('simatpl-wm-uselogo', false),
    wmOpacity: g('simatpl-wm-opacity', Math.round((simaCfg.wmOpacity || 0.07) * 100)) / 100,
    wmSize: g('simatpl-wm-size', simaCfg.wmSize || 60),
    accentColor: g('simatpl-accent', simaCfg.accentColor || '#3db54a'),
    companyName: g('simatpl-coname', simaCfg.companyName || 'Family Food Centre'),
    fontFamily: g('simatpl-font', simaCfg.fontFamily || "'Segoe UI',Arial,sans-serif"),
    fontSize: parseInt(g('simatpl-fontsize', simaCfg.fontSize || 12)),
    bodyText: g('simatpl-bodytext', simaCfg.bodyText || ''),
    returnText: g('simatpl-returntext', simaCfg.returnText || ''),
    closingSalutation: g('simatpl-salutation', simaCfg.closingSalutation || 'Yours Faithfully,'),
    closingCompany: g('simatpl-closing', simaCfg.closingCompany || 'For Family Food Centre'),
    ftrLeft: g('simatpl-ftr-l', simaCfg.ftrLeft || ''),
    ftrCenter: g('simatpl-ftr-c', simaCfg.ftrCenter || 'SIM Card Assignment Letter'),
    ftrRight: g('simatpl-ftr-r', simaCfg.ftrRight || ''),
  };
}

function saveSimaCfg() {
  const vals = getSimaCfgFormValues();
  simaCfg = { ...vals, logo: simaCfg.logo || '', wm: simaCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['simaTemplateCfg'] = simaCfg;
  api('PUT', '/api/app-settings/simaTemplateCfg', simaCfg).then(() => toast('SIM Assign template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}

function resetSimaCfg() {
  if (!confirm('Reset SIM Assign template to defaults?')) return;
  simaCfg = {}; if (db.settings) db.settings['simaTemplateCfg'] = {}; api('PUT', '/api/app-settings/simaTemplateCfg', {}).catch(() => { }); loadSimaCfg(); rSimaTemplate(); toast('Reset to defaults', 'info');
}

function removeSimaLogo() { simaCfg.logo = ''; rSimaTemplate(); }
function removeSimaWm() { simaCfg.wm = ''; rSimaTemplate(); }

function onSimaLogoUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    simaCfg.logo = e.target.result;
    const prev = document.getElementById('simatpl-logo-prev');
    if (prev) prev.innerHTML = `<img src="${simaCfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">`;
    rSimaPreview();
  }; r.readAsDataURL(f);
}
function onSimaWmUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    simaCfg.wm = e.target.result;
    const prev = document.getElementById('simatpl-wm-prev');
    if (prev) prev.innerHTML = `<img src="${simaCfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`;
    rSimaPreview();
  }; r.readAsDataURL(f);
}

function rSimaPreview() {
  const wrap = document.getElementById('simatpl-preview-wrap'); if (!wrap) return;
  const c = getSimaCfgFormValues();
  const acc = c.accentColor || '#3db54a';
  const ff = c.fontFamily || "'Segoe UI',Arial,sans-serif";
  const fs = c.fontSize || 12;
  const pf = Math.round(fs * 0.78); const pfSm = Math.round(fs * 0.62);
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 60}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const now = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
  const bodyText = c.bodyText || 'Concerning the captioned subject, the Management has decided to provide you with a SIM Card under a closed user group connection for the position that you have joined with us.';
  const returnText = c.returnText || 'At the time of leaving the services of the Company, you will have to return this sim card to the undersigned of the Company.';
  wrap.innerHTML = `<div style="position:relative;font-family:${ff}">${wmHtml}
  <div style="position:relative;z-index:1;padding:4px">
    ${logo ? `<div style="margin-bottom:18px">${logo}</div>` : `<div style="margin-bottom:18px;color:var(--muted);font-size:.72rem;font-style:italic">[ Company Logo ]</div>`}
    <p style="font-size:${pf}px;margin-bottom:14px;color:#374151">Date: ${now}</p>
    <div style="margin-bottom:14px">
      <p style="font-size:${pf}px;margin-bottom:3px">To: <strong>MOBARAK RAEN</strong></p>
      <p style="font-size:${pf}px;margin-bottom:3px">EMP Code: 3449</p>
      <p style="font-size:${pf}px;margin-bottom:3px">Branch / Dept: CENTRAL WAREHOUSE</p>
      <p style="font-size:${pf}px">Company: <strong style="color:${acc}">${(c.companyName || 'FAMILY FOOD CENTRE').toUpperCase()}</strong></p>
    </div>
    <div style="margin-bottom:12px">
      <p style="font-size:${pf}px;margin-bottom:4px">Dear <strong>MOBARAK RAEN</strong> ,</p>
      <p style="font-size:${pf}px;font-weight:700">Sub: Issuing SIM card – Service No:70249770</p>
    </div>
    <p style="font-size:${pf}px;line-height:1.7;margin-bottom:10px;color:#374151;text-align:justify">${bodyText.slice(0, 220)}${bodyText.length > 220 ? '…' : ''}</p>
    <p style="font-size:${pf}px;line-height:1.7;margin-bottom:22px;color:#374151;text-align:justify">${returnText}</p>
    <p style="font-size:${pf}px;margin-bottom:3px">${c.closingSalutation || 'Yours Faithfully,'}</p>
    <p style="font-size:${pf}px">${c.closingCompany || 'For Family Food Centre'}</p>
    <div style="margin-top:22px;border-top:1px solid #dde3f0;padding-top:5px;display:flex;justify-content:space-between">
      <span style="font-size:${pfSm}px;color:#999">${c.ftrLeft || ''}</span>
      <span style="font-size:${pfSm}px;color:#999">${c.ftrCenter || 'SIM Card Assignment Letter'}</span>
      <span style="font-size:${pfSm}px;color:#999">${c.ftrRight || now}</span>
    </div>
  </div></div>`;
}

function printSimAssign(id) {
  loadSimaCfg();
  const s = (db.simCards || []).find(x => x.id === id);
  if (!s) { toast('SIM card not found', 'error'); return; }
  const c = simaCfg;
  const acc = c.accentColor || '#3db54a';
  const ff = c.fontFamily || "'Segoe UI',Arial,sans-serif";
  const fs = c.fontSize || 12;
  const fsFt = Math.round(fs * 0.73);
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 60}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const issueDate = s.issuedate ? s.issuedate.slice(0, 10).split('-').reverse().join('-') : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
  const ftrDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const bodyText = c.bodyText || 'Concerning the captioned subject, the Management has decided to provide you with a SIM Card under a closed user group connection for the position that you have joined with us. The company bears only the rental allotted to your usage and any excess of the limit shall be rendered from your salary.';
  const returnText = c.returnText || 'At the time of leaving the services of the Company, you will have to return this sim card to the undersigned of the Company.';
  const branchDept = [s.branch, s.dept].filter(Boolean).join(' / ') || '—';
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>SIM Assignment — ${s.empname || 'Employee'}</title>
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:${ff};background:#fff;color:#1a1a2e;padding:40px 50px;position:relative}@media print{body{padding:28px 36px;-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:14mm}}</style>
  </head><body>${wmHtml}
  <div style="position:relative;z-index:1">
    ${logo ? `<div style="margin-bottom:32px">${logo}</div>` : ''}
    <p style="font-size:${fs}px;margin-bottom:30px">Date: ${issueDate}</p>
    <div style="margin-bottom:30px">
      <p style="font-size:${fs}px;margin-bottom:6px">To: <strong>${s.empname || '—'}</strong></p>
      <p style="font-size:${fs}px;margin-bottom:6px">EMP Code: ${s.empid || '—'}</p>
      <p style="font-size:${fs}px;margin-bottom:6px">Branch / Dept: ${branchDept}</p>
      <p style="font-size:${fs}px">Company: <strong style="color:${acc}">${(c.companyName || 'Family Food Centre').toUpperCase()}</strong></p>
    </div>
    <div style="margin-bottom:26px">
      <p style="font-size:${fs}px;margin-bottom:8px">Dear <strong>${s.empname || '—'}</strong> ,</p>
      <p style="font-size:${fs}px;font-weight:700">Sub: Issuing SIM card – Service No:${s.svcnum || '—'}</p>
    </div>
    <p style="font-size:${fs}px;line-height:1.85;margin-bottom:20px;text-align:justify">${bodyText}</p>
    <p style="font-size:${fs}px;line-height:1.85;margin-bottom:50px;text-align:justify">${returnText}</p>
    <p style="font-size:${fs}px;margin-bottom:5px">${c.closingSalutation || 'Yours Faithfully,'}</p>
    <p style="font-size:${fs}px">${c.closingCompany || 'For Family Food Centre'}</p>
    <div style="position:fixed;bottom:20px;left:50px;right:50px;border-top:1px solid #dde3f0;padding-top:6px;display:flex;justify-content:space-between">
      <span style="font-size:${fsFt}px;color:#999">${c.ftrLeft || ''}</span>
      <span style="font-size:${fsFt}px;color:#999">${c.ftrCenter || 'SIM Card Assignment Letter'}</span>
      <span style="font-size:${fsFt}px;color:#999">${c.ftrRight || ftrDate}</span>
    </div>
  </div></body></html>`);
}

function printSimUtils(type, id) {
  loadSimaCfg();
  const c = simaCfg;
  const acc = c.accentColor || '#3db54a';
  const ff = c.fontFamily || "'Segoe UI',Arial,sans-serif";
  const fs = c.fontSize || 12;
  const fsFt = Math.round(fs * 0.73);
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 60}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const ftrDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const bodyText = c.bodyText || 'Concerning the captioned subject, the Management has decided to provide you with a SIM Card under a closed user group connection for the position that you have joined with us. The company bears only the rental allotted to your usage and any excess of the limit shall be rendered from your salary.';
  const returnText = c.returnText || 'At the time of leaving the services of the Company, you will have to return this sim card to the undersigned of the Company.';

  let empName, empCode, branch, dept, issueDate, subject, extraLine = '';
  if (type === 'Duplicate Sim') {
    const s = (db.simCards || []).find(x => x.id === id);
    if (!s) return toast('SIM card not found', 'error');
    empName = s.empname; empCode = s.empid; branch = s.branch; dept = s.dept;
    issueDate = s.issuedate ? s.issuedate.slice(0, 10).split('-').reverse().join('-') : ftrDate;
    subject = `Sub: Duplicate SIM Card Issued – Service No:${s.svcnum || '—'}`;
  } else if (type === 'Plan Upgrade') {
    const u = (db.simPlanUpgrades || []).find(x => x.id === id);
    if (!u) return toast('Plan upgrade record not found', 'error');
    empName = u.empname; empCode = u.empid; branch = u.branch; dept = u.dept;
    issueDate = u.upgDate ? u.upgDate.split('-').reverse().join('-') : ftrDate;
    subject = `Sub: SIM Plan Upgrade – Service No:${u.svcnum || '—'} (${u.curPlan || '—'} → ${u.newPlan || '—'})`;
  } else if (type === 'Roaming Activation') {
    const r = (db.roamingActivations || []).find(x => x.id === id);
    if (!r) return toast('Roaming record not found', 'error');
    empName = r.emp; empCode = r.empcode; branch = r.branch; dept = r.div;
    issueDate = r.reqdate ? r.reqdate.split('-').reverse().join('-') : ftrDate;
    subject = `Sub: Roaming Activation – Service No:${r.svcnum || '—'}`;
    const tStart = r.tstart ? r.tstart.split('-').reverse().join('-') : '—';
    const tEnd = r.tend ? r.tend.split('-').reverse().join('-') : '—';
    extraLine = `<p style="font-size:${fs}px;margin-bottom:6px">Roaming Period: <strong>${tStart}</strong> to <strong>${tEnd}</strong></p>`;
  } else return;

  const branchDept = [branch, dept].filter(Boolean).join(' / ') || '—';
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${type} — ${empName || 'Employee'}</title>
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:${ff};background:#fff;color:#1a1a2e;padding:40px 50px;position:relative}@media print{body{padding:28px 36px;-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:14mm}}</style>
  </head><body>${wmHtml}
  <div style="position:relative;z-index:1">
    ${logo ? `<div style="margin-bottom:32px">${logo}</div>` : ''}
    <p style="font-size:${fs}px;margin-bottom:30px">Date: ${issueDate}</p>
    <div style="margin-bottom:30px">
      <p style="font-size:${fs}px;margin-bottom:6px">To: <strong>${empName || '—'}</strong></p>
      <p style="font-size:${fs}px;margin-bottom:6px">EMP Code: ${empCode || '—'}</p>
      <p style="font-size:${fs}px;margin-bottom:6px">Branch / Dept: ${branchDept}</p>
      ${extraLine}
      <p style="font-size:${fs}px">Company: <strong style="color:${acc}">${(c.companyName || 'Family Food Centre').toUpperCase()}</strong></p>
    </div>
    <div style="margin-bottom:26px">
      <p style="font-size:${fs}px;margin-bottom:8px">Dear <strong>${empName || '—'}</strong> ,</p>
      <p style="font-size:${fs}px;font-weight:700">${subject}</p>
    </div>
    <p style="font-size:${fs}px;line-height:1.85;margin-bottom:20px;text-align:justify">${bodyText}</p>
    <p style="font-size:${fs}px;line-height:1.85;margin-bottom:50px;text-align:justify">${returnText}</p>
    <p style="font-size:${fs}px;margin-bottom:5px">${c.closingSalutation || 'Yours Faithfully,'}</p>
    <p style="font-size:${fs}px">${c.closingCompany || 'For Family Food Centre'}</p>
    <div style="position:fixed;bottom:20px;left:50px;right:50px;border-top:1px solid #dde3f0;padding-top:6px;display:flex;justify-content:space-between">
      <span style="font-size:${fsFt}px;color:#999">${c.ftrLeft || ''}</span>
      <span style="font-size:${fsFt}px;color:#999">${type}</span>
      <span style="font-size:${fsFt}px;color:#999">${c.ftrRight || ftrDate}</span>
    </div>
  </div></body></html>`);
}

function previewSimaSample() {
  const c = getSimaCfgFormValues();
  const acc = c.accentColor || '#3db54a';
  const ff = c.fontFamily || "'Segoe UI',Arial,sans-serif";
  const fs = c.fontSize || 12;
  const fsFt = Math.round(fs * 0.73);
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 60}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const now = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
  const bodyText = c.bodyText || 'Concerning the captioned subject, the Management has decided to provide you with a SIM Card under a closed user group connection for the position that you have joined with us. The company bears only the rental allotted to your usage and any excess of the limit shall be rendered from your salary.';
  const returnText = c.returnText || 'At the time of leaving the services of the Company, you will have to return this sim card to the undersigned of the Company.';
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>SIM Assignment Letter (Sample)</title>
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:${ff};background:#fff;color:#1a1a2e;padding:40px 50px;position:relative}@media print{body{padding:28px 36px;-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{size:A4;margin:14mm}}</style>
  </head><body>${wmHtml}
  <div style="position:relative;z-index:1">
    ${logo ? `<div style="margin-bottom:32px">${logo}</div>` : ''}
    <p style="font-size:${fs}px;margin-bottom:30px">Date: ${now} &nbsp;<span style="font-size:9px;color:#f59e0b;font-weight:600">⚠ SAMPLE</span></p>
    <div style="margin-bottom:30px">
      <p style="font-size:${fs}px;margin-bottom:6px">To: <strong>MOBARAK RAEN</strong></p>
      <p style="font-size:${fs}px;margin-bottom:6px">EMP Code: 3449</p>
      <p style="font-size:${fs}px;margin-bottom:6px">Branch / Dept: CENTRAL WAREHOUSE</p>
      <p style="font-size:${fs}px">Company: <strong style="color:${acc}">${(c.companyName || 'Family Food Centre').toUpperCase()}</strong></p>
    </div>
    <div style="margin-bottom:26px">
      <p style="font-size:${fs}px;margin-bottom:8px">Dear <strong>MOBARAK RAEN</strong> ,</p>
      <p style="font-size:${fs}px;font-weight:700">Sub: Issuing SIM card – Service No:70249770</p>
    </div>
    <p style="font-size:${fs}px;line-height:1.85;margin-bottom:20px;text-align:justify">${bodyText}</p>
    <p style="font-size:${fs}px;line-height:1.85;margin-bottom:50px;text-align:justify">${returnText}</p>
    <p style="font-size:${fs}px;margin-bottom:5px">${c.closingSalutation || 'Yours Faithfully,'}</p>
    <p style="font-size:${fs}px">${c.closingCompany || 'For Family Food Centre'}</p>
    <div style="position:fixed;bottom:20px;left:50px;right:50px;border-top:1px solid #dde3f0;padding-top:6px;display:flex;justify-content:space-between">
      <span style="font-size:${fsFt}px;color:#999">${c.ftrLeft || ''}</span>
      <span style="font-size:${fsFt}px;color:#999">${c.ftrCenter || 'SIM Card Assignment Letter'}</span>
      <span style="font-size:${fsFt}px;color:#999">${c.ftrRight || now}</span>
    </div>
  </div></body></html>`);
}

// ── Monitor Devices Template ──────────────────────────────────
function getMdCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: mdCfg.logo || '', wm: mdCfg.wm || '',
    logoH: g('mdtpl-logo-h', mdCfg.logoH || 50),
    wmEnabled: g('mdtpl-wm-en', false),
    wmUseLogo: g('mdtpl-wm-uselogo', false),
    wmOpacity: g('mdtpl-wm-opacity', Math.round((mdCfg.wmOpacity || 0.07) * 100)) / 100,
    wmSize: g('mdtpl-wm-size', mdCfg.wmSize || 60),
    accentColor: g('mdtpl-accent', mdCfg.accentColor || '#1a3c6e'),
    companyName: g('mdtpl-coname', mdCfg.companyName || 'O.S.I.R.I.S'),
    reportTitle: g('mdtpl-title', mdCfg.reportTitle || 'Monitor Devices Report'),
    ftrLeft: g('mdtpl-ftr-l', mdCfg.ftrLeft || 'O.S.I.R.I.S Platform'),
    ftrCenter: g('mdtpl-ftr-c', mdCfg.ftrCenter || 'Monitor Devices Report'),
    ftrRight: g('mdtpl-ftr-r', mdCfg.ftrRight || ''),
  };
}
function saveMdCfg() {
  const vals = getMdCfgFormValues();
  mdCfg = { ...vals, logo: mdCfg.logo || '', wm: mdCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['mdTemplateCfg'] = mdCfg;
  api('PUT', '/api/app-settings/mdTemplateCfg', mdCfg).then(() => toast('Monitor Devices template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}
function resetMdCfg() {
  if (!confirm('Reset Monitor Devices template to defaults?')) return;
  mdCfg = {}; if (db.settings) db.settings['mdTemplateCfg'] = {}; api('PUT', '/api/app-settings/mdTemplateCfg', {}).catch(() => { }); loadMdCfg(); rMdTemplate(); toast('Reset to defaults', 'info');
}
function removeMdLogo() { mdCfg.logo = ''; rMdTemplate(); }
function removeMdWm() { mdCfg.wm = ''; rMdTemplate(); }
function onMdLogoUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    mdCfg.logo = e.target.result;
    const prev = document.getElementById('mdtpl-logo-prev');
    if (prev) prev.innerHTML = `<img src="${mdCfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">`;
    rMdPreview();
  }; r.readAsDataURL(f);
}
function onMdWmUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    mdCfg.wm = e.target.result;
    const prev = document.getElementById('mdtpl-wm-prev');
    if (prev) prev.innerHTML = `<img src="${mdCfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`;
    rMdPreview();
  }; r.readAsDataURL(f);
}
function rMdPreview() {
  const wrap = document.getElementById('mdtpl-preview-wrap'); if (!wrap) return;
  const c = getMdCfgFormValues();
  const acc = c.accentColor || '#1a3c6e';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const sampleRows = ['<tr style="background:#f4f7fb"><td>1</td><td><strong>RECEPTION-PC-01</strong></td><td>PC</td><td>FFC-2024-001</td><td>192.168.1.10</td><td>Ahmed Ali</td><td>Reception</td><td>Windows 11</td><td><span style="color:#16a34a;font-weight:600">Active</span></td><td>Main counter</td></tr>', '<tr><td>2</td><td><strong>STORE-PRINTER-02</strong></td><td>Printer</td><td>FFC-2024-002</td><td>192.168.1.20</td><td>—</td><td>Warehouse</td><td>—</td><td><span style="color:#d97706;font-weight:600">Maintenance</span></td><td>Network printer</td></tr>'].join('');
  wrap.innerHTML = `<div style="position:relative;font-family:'Segoe UI',Arial,sans-serif;font-size:9px;color:#1a1a2e">${wmHtml}
  <div style="position:relative;z-index:1">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${acc};padding-bottom:8px;margin-bottom:10px">
      <div>${logo || `<div style="font-size:13px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`}</div>
      <div style="text-align:right;font-size:7.5px;color:#555;line-height:1.7"><strong style="font-size:9px;color:${acc}">${c.reportTitle || 'Monitor Devices Report'}</strong><br>Generated: ${now}<br>By: ${cu?.name || 'System'}</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px">
      ${[['Total', 2, 'under monitoring'], ['Active', 1, 'in service'], ['Maintenance', 1, 'under repair'], ['Spare', 0, 'available']].map(([l, v, s]) => `<div style="border:1px solid #dde3f0;border-radius:4px;padding:5px 7px;background:#f7f9fc"><div style="font-size:6.5px;font-weight:700;text-transform:uppercase;color:#6b7a99;letter-spacing:.6px">${l}</div><div style="font-size:13px;font-weight:800;color:${acc}">${v}</div><div style="font-size:6.5px;color:#8898b3">${s}</div></div>`).join('')}
    </div>
    <div style="font-size:7px;font-weight:700;color:${acc};margin-bottom:4px;padding-bottom:3px;border-bottom:1px solid #e8edf5">Monitor Devices List (2 devices)</div>
    <table style="width:100%;border-collapse:collapse;font-size:7.5px">
      <thead style="background:${acc};color:#fff"><tr>${['#', 'Device', 'Type', 'Asset', 'IP', 'Assigned To', 'Dept', 'OS', 'Status', 'Remarks'].map(h => `<th style="padding:4px 5px;text-align:left;font-size:6.5px">${h}</th>`).join('')}</tr></thead>
      <tbody>${sampleRows}</tbody>
    </table>
    <div style="border-top:1px solid #dde3f0;margin-top:8px;padding-top:5px;display:flex;justify-content:space-between;font-size:7px;color:#8898b3">
      <span>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</span>
      <span>${c.ftrCenter || 'Monitor Devices Report'}</span>
      <span>${c.ftrRight || now}</span>
    </div>
  </div></div>`;
}
function rMdTemplate() {
  loadMdCfg();
  const c = mdCfg;
  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🪪 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid var(--accent);color:var(--accent);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:#1a3c6e;color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>🖥️ <strong>Monitor Devices Report Template</strong> — Changes reflect on all printed Monitor Device PDFs</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="previewMdSample()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="saveMdCfg()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="resetMdCfg()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
        <div id="mdtpl-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
          ${c.logo ? `<img src="${c.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('mdtpl-logo-file').click()">📁 Upload Logo</button>
          ${c.logo ? `<button class="btn bd bs" onclick="removeMdLogo()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="mdtpl-logo-file" accept="image/*" onchange="onMdLogoUpload(this)" style="display:none">
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Logo Height: <span id="mdtpl-logo-h-val">${c.logoH || 50}</span>px</label>
        <input type="range" id="mdtpl-logo-h" min="20" max="120" value="${c.logoH || 50}" style="width:100%;margin-top:6px" oninput="document.getElementById('mdtpl-logo-h-val').textContent=this.value;rMdPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
          <input type="checkbox" id="mdtpl-wm-en" ${c.wmEnabled ? 'checked' : ''} onchange="rMdPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
          <input type="checkbox" id="mdtpl-wm-uselogo" ${c.wmUseLogo ? 'checked' : ''} onchange="rMdPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem">Use Company Logo as Watermark</span>
        </label>
        <div id="mdtpl-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
          ${c.wm ? `<img src="${c.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('mdtpl-wm-file').click()">📁 Upload Watermark</button>
          ${c.wm ? `<button class="btn bd bs" onclick="removeMdWm()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="mdtpl-wm-file" accept="image/*" onchange="onMdWmUpload(this)" style="display:none">
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Opacity: <span id="mdtpl-wm-op-val">${Math.round((c.wmOpacity || 0.07) * 100)}</span>%</label>
        <input type="range" id="mdtpl-wm-opacity" min="2" max="30" value="${Math.round((c.wmOpacity || 0.07) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('mdtpl-wm-op-val').textContent=this.value;rMdPreview()"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Size: <span id="mdtpl-wm-sz-val">${c.wmSize || 60}</span>%</label>
        <input type="range" id="mdtpl-wm-size" min="20" max="90" value="${c.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('mdtpl-wm-sz-val').textContent=this.value;rMdPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🏢 Report Info</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Company / Organisation Name</label>
        <input type="text" id="mdtpl-coname" value="${c.companyName || 'O.S.I.R.I.S'}" oninput="rMdPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Report Title</label>
        <input type="text" id="mdtpl-title" value="${c.reportTitle || 'Monitor Devices Report'}" oninput="rMdPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Accent / Header Colour</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <input type="color" id="mdtpl-accent" value="${c.accentColor || '#1a3c6e'}" oninput="document.getElementById('mdtpl-accent-val').textContent=this.value;rMdPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
          <span id="mdtpl-accent-val" style="font-family:var(--mono);font-size:.78rem">${c.accentColor || '#1a3c6e'}</span>
        </div></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Left Text</label>
        <input type="text" id="mdtpl-ftr-l" value="${c.ftrLeft || 'O.S.I.R.I.S Platform'}" oninput="rMdPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Centre Text</label>
        <input type="text" id="mdtpl-ftr-c" value="${c.ftrCenter || 'Monitor Devices Report'}" oninput="rMdPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Right Text <span style="font-weight:400">(blank = auto date)</span></label>
        <input type="text" id="mdtpl-ftr-r" value="${c.ftrRight || ''}" placeholder="Auto: date" oninput="rMdPreview()" style="margin-top:5px"></div>
      </div>
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample monitor devices report</span></h2></div>
      <div id="mdtpl-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:20px 24px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:500px"></div>
    </div>
  </div>`;
  rMdPreview();
}
function previewMdSample() {
  const c = getMdCfgFormValues();
  const acc = c.accentColor || '#1a3c6e';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const sampleRows = `<tr style="background:#f4f7fb"><td>1</td><td><strong>RECEPTION-PC-01</strong></td><td>PC</td><td>FFC-2024-001</td><td style="font-family:monospace">192.168.1.10</td><td>Ahmed Ali</td><td>Reception</td><td>Windows 11</td><td><span style="color:#16a34a">Active</span></td><td>Main counter</td></tr>
  <tr><td>2</td><td><strong>STORE-PRINTER-02</strong></td><td>Printer</td><td>FFC-2024-002</td><td style="font-family:monospace">192.168.1.20</td><td>—</td><td>Warehouse</td><td>—</td><td><span style="color:#d97706">Maintenance</span></td><td>Network printer</td></tr>`;
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${c.reportTitle || 'Monitor Devices Report'} (Sample)</title>
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:24px 28px}
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${acc};padding-bottom:12px;margin-bottom:16px}
  .kg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px}
  .kb{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;background:#f7f9fc}
  .kl{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px;letter-spacing:.8px}
  .kv{font-size:16px;font-weight:800;color:${acc}}.ks{font-size:8px;color:#8898b3;margin-top:2px}
  h3{font-size:11px;color:${acc};margin:12px 0 6px;padding-bottom:4px;border-bottom:1px solid #e8edf5}
  table{width:100%;border-collapse:collapse;font-size:9.5px}thead{background:${acc};color:#fff}thead th{padding:6px 8px;text-align:left;font-weight:600;font-size:9px}tbody tr:nth-child(even){background:#f4f7fb}tbody tr{border-bottom:1px solid #e8edf5}tbody td{padding:5px 8px;vertical-align:top}
  .ftr{border-top:1px solid #dde3f0;margin-top:16px;padding-top:8px;display:flex;justify-content:space-between;font-size:8.5px;color:#8898b3}
  @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4 landscape}}</style>
  </head><body>${wmHtml}
  <div class="hdr">
    <div>${logo || `<div style="font-size:18px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`}</div>
    <div style="text-align:right;font-size:9px;color:#555;line-height:1.7"><strong style="font-size:11px;color:${acc}">${c.reportTitle || 'Monitor Devices Report'}</strong> &nbsp;<span style="font-size:8px;color:#f59e0b;font-weight:600">⚠ SAMPLE</span><br>Generated: ${now}<br>By: ${cu?.name || 'System'}</div>
  </div>
  <div class="kg">
    <div class="kb"><div class="kl">Total Devices</div><div class="kv">2</div><div class="ks">under monitoring</div></div>
    <div class="kb"><div class="kl">Active</div><div class="kv">1</div><div class="ks">in service</div></div>
    <div class="kb"><div class="kl">Maintenance</div><div class="kv">1</div><div class="ks">under repair</div></div>
    <div class="kb"><div class="kl">Spare</div><div class="kv">0</div><div class="ks">available</div></div>
  </div>
  <h3>${c.reportTitle || 'Monitor Devices Report'} (2 devices)</h3>
  <table><thead><tr><th>#</th><th>Device Name</th><th>Type</th><th>Asset / Serial</th><th>IP / MAC</th><th>Assigned To</th><th>Dept / Location</th><th>OS</th><th>Status</th><th>Remarks</th></tr></thead>
  <tbody>${sampleRows}</tbody></table>
  <div class="ftr"><span>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</span><span>${c.ftrCenter || 'Monitor Devices Report'}</span><span>${c.ftrRight || now}</span></div>
  </body></html>`);
}

// ── Service Record Template ───────────────────────────────────
function getSvcCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return {
    logo: svcCfg.logo || '', wm: svcCfg.wm || '',
    logoH: g('svctpl-logo-h', svcCfg.logoH || 50),
    wmEnabled: g('svctpl-wm-en', false),
    wmUseLogo: g('svctpl-wm-uselogo', false),
    wmOpacity: g('svctpl-wm-opacity', Math.round((svcCfg.wmOpacity || 0.07) * 100)) / 100,
    wmSize: g('svctpl-wm-size', svcCfg.wmSize || 60),
    accentColor: g('svctpl-accent', svcCfg.accentColor || '#0d9488'),
    companyName: g('svctpl-coname', svcCfg.companyName || 'O.S.I.R.I.S'),
    docTitle: g('svctpl-title', svcCfg.docTitle || 'Service & Maintenance Record'),
    ftrLeft: g('svctpl-ftr-l', svcCfg.ftrLeft || 'O.S.I.R.I.S Platform'),
    ftrCenter: g('svctpl-ftr-c', svcCfg.ftrCenter || 'Service & Maintenance Record'),
    ftrRight: g('svctpl-ftr-r', svcCfg.ftrRight || ''),
  };
}
function saveSvcCfg() {
  const vals = getSvcCfgFormValues();
  svcCfg = { ...vals, logo: svcCfg.logo || '', wm: svcCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['svcTemplateCfg'] = svcCfg;
  api('PUT', '/api/app-settings/svcTemplateCfg', svcCfg).then(() => toast('Service Record template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}
function resetSvcCfg() {
  if (!confirm('Reset Service Record template to defaults?')) return;
  svcCfg = {}; if (db.settings) db.settings['svcTemplateCfg'] = {}; api('PUT', '/api/app-settings/svcTemplateCfg', {}).catch(() => { }); loadSvcCfg(); rSvcTemplate(); toast('Reset to defaults', 'info');
}
function removeSvcLogo() { svcCfg.logo = ''; rSvcTemplate(); }
function removeSvcWm() { svcCfg.wm = ''; rSvcTemplate(); }
function onSvcLogoUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    svcCfg.logo = e.target.result;
    const prev = document.getElementById('svctpl-logo-prev');
    if (prev) prev.innerHTML = `<img src="${svcCfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">`;
    rSvcPreview();
  }; r.readAsDataURL(f);
}
function onSvcWmUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => {
    svcCfg.wm = e.target.result;
    const prev = document.getElementById('svctpl-wm-prev');
    if (prev) prev.innerHTML = `<img src="${svcCfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`;
    rSvcPreview();
  }; r.readAsDataURL(f);
}
function rSvcPreview() {
  const wrap = document.getElementById('svctpl-preview-wrap'); if (!wrap) return;
  const c = getSvcCfgFormValues();
  const acc = c.accentColor || '#0d9488';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  wrap.innerHTML = `<div style="position:relative;font-family:'Segoe UI',Arial,sans-serif;font-size:9px;color:#1a1a2e">${wmHtml}
  <div style="position:relative;z-index:1">
    <div style="display:flex;justify-content:space-between;border-bottom:2px solid ${acc};padding-bottom:8px;margin-bottom:10px">
      <div>${logo || `<div style="font-size:13px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`}<div style="font-size:7px;color:#6b7a99;margin-top:2px">${c.docTitle || 'Service & Maintenance Record'}</div></div>
      <div style="text-align:right"><div style="font-size:10px;font-weight:700;color:#1a3c6e">Ref: SVC-SAMPLE-01</div><div style="font-size:7px;color:#6b7a99">Date: ${now.split(',')[0]}</div><div style="margin-top:3px;font-size:8px;color:#16a34a;font-weight:700">✅ COMPLETED</div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
      <div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px">
        <div style="font-size:6.5px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:5px;padding-bottom:3px;border-bottom:1px solid #e8edf5;letter-spacing:.6px">Asset Information</div>
        <div style="font-size:7.5px;line-height:1.9"><strong>Sample Laptop Unit</strong><br>Tag: AST-0001 &nbsp;|&nbsp; Location: Head Office</div>
      </div>
      <div style="border:1px solid #dde3f0;border-radius:5px;padding:8px 10px">
        <div style="font-size:6.5px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:5px;padding-bottom:3px;border-bottom:1px solid #e8edf5;letter-spacing:.6px">Service Details</div>
        <div style="font-size:7.5px;line-height:1.9">Type: PREVENTIVE &nbsp;|&nbsp; Priority: MEDIUM</div>
      </div>
    </div>
    <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:5px;padding:7px 10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;font-weight:800;font-size:9px;color:${acc}"><span>Total Cost</span><span>QAR 250.00</span></div>
    </div>
    <div style="border-top:1px solid #dde3f0;margin-top:8px;padding-top:5px;display:flex;justify-content:space-between;font-size:7px;color:#8898b3">
      <span>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</span>
      <span>${c.ftrCenter || 'Service & Maintenance Record'}</span>
      <span>${c.ftrRight || now}</span>
    </div>
  </div></div>`;
}
function rSvcTemplate() {
  loadSvcCfg();
  const c = svcCfg;
  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🪪 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid var(--accent);color:var(--accent);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:#0d9488;color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>🔧 <strong>Service Record Template</strong> — Changes reflect on all printed Service & Maintenance Records</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="previewSvcSample()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="saveSvcCfg()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="resetSvcCfg()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
        <div id="svctpl-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
          ${c.logo ? `<img src="${c.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('svctpl-logo-file').click()">📁 Upload Logo</button>
          ${c.logo ? `<button class="btn bd bs" onclick="removeSvcLogo()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="svctpl-logo-file" accept="image/*" onchange="onSvcLogoUpload(this)" style="display:none">
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Logo Height: <span id="svctpl-logo-h-val">${c.logoH || 50}</span>px</label>
        <input type="range" id="svctpl-logo-h" min="20" max="120" value="${c.logoH || 50}" style="width:100%;margin-top:6px" oninput="document.getElementById('svctpl-logo-h-val').textContent=this.value;rSvcPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
          <input type="checkbox" id="svctpl-wm-en" ${c.wmEnabled ? 'checked' : ''} onchange="rSvcPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
          <input type="checkbox" id="svctpl-wm-uselogo" ${c.wmUseLogo ? 'checked' : ''} onchange="rSvcPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem">Use Company Logo as Watermark</span>
        </label>
        <div id="svctpl-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
          ${c.wm ? `<img src="${c.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('svctpl-wm-file').click()">📁 Upload Watermark</button>
          ${c.wm ? `<button class="btn bd bs" onclick="removeSvcWm()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="svctpl-wm-file" accept="image/*" onchange="onSvcWmUpload(this)" style="display:none">
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Opacity: <span id="svctpl-wm-op-val">${Math.round((c.wmOpacity || 0.07) * 100)}</span>%</label>
        <input type="range" id="svctpl-wm-opacity" min="2" max="30" value="${Math.round((c.wmOpacity || 0.07) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('svctpl-wm-op-val').textContent=this.value;rSvcPreview()"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Size: <span id="svctpl-wm-sz-val">${c.wmSize || 60}</span>%</label>
        <input type="range" id="svctpl-wm-size" min="20" max="90" value="${c.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('svctpl-wm-sz-val').textContent=this.value;rSvcPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🏢 Document Info</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Company / Organisation Name</label>
        <input type="text" id="svctpl-coname" value="${c.companyName || 'O.S.I.R.I.S'}" oninput="rSvcPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Document Subtitle</label>
        <input type="text" id="svctpl-title" value="${c.docTitle || 'Service & Maintenance Record'}" oninput="rSvcPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Accent / Header Colour</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <input type="color" id="svctpl-accent" value="${c.accentColor || '#0d9488'}" oninput="document.getElementById('svctpl-accent-val').textContent=this.value;rSvcPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
          <span id="svctpl-accent-val" style="font-family:var(--mono);font-size:.78rem">${c.accentColor || '#0d9488'}</span>
        </div></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Left Text</label>
        <input type="text" id="svctpl-ftr-l" value="${c.ftrLeft || 'O.S.I.R.I.S Platform'}" oninput="rSvcPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Centre Text</label>
        <input type="text" id="svctpl-ftr-c" value="${c.ftrCenter || 'Service & Maintenance Record'}" oninput="rSvcPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Right Text <span style="font-weight:400">(blank = auto date)</span></label>
        <input type="text" id="svctpl-ftr-r" value="${c.ftrRight || ''}" placeholder="Auto: date" oninput="rSvcPreview()" style="margin-top:5px"></div>
      </div>
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample service record</span></h2></div>
      <div id="svctpl-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:20px 24px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:500px"></div>
    </div>
  </div>`;
  rSvcPreview();
}
function previewSvcSample() {
  const c = getSvcCfgFormValues();
  const svc = { id: 'sample', ref: 'SVC-SAMPLE-01', aname: 'Sample Laptop Unit', atag: 'AST-0001', stype: 'preventive', pri: 'medium', status: 'completed', sched: '2026-01-05', start: new Date().toISOString(), end: new Date().toISOString(), nsvc: '2026-07-05', tech: 'Sample Technician', rep: 'Sample Reporter', appr: 'Sample Approver', prob: 'Routine preventive maintenance check.', work: 'Cleaned internals, updated drivers, verified performance.', parts: 'Thermal paste', notes: 'No issues found.', lab: 100, pco: 50, tot: 150, dwn: 1, sla: 24, slabr: false, ts: Date.now() };
  const a = { cat: 'IT Equipment', brand: 'Dell', model: 'Latitude 5420', serial: 'SN-SAMPLE-001', loc: 'Head Office', dept: 'IT', asgn: 'Sample User' };
  printSvcRec(null, svc, a, c, true);
}

// ── Card Purchase Template ────────────────────────────────────────────
function getCpCfgFormValues() {
  const g = (id, fb) => { const el = document.getElementById(id); return el ? (el.type === 'checkbox' ? el.checked : (el.type === 'range' ? parseFloat(el.value) : el.value)) : fb; };
  return { logo: cpTplCfg.logo || '', wm: cpTplCfg.wm || '', logoH: g('cptpl-logo-h', cpTplCfg.logoH || 50), wmEnabled: g('cptpl-wm-en', false), wmUseLogo: g('cptpl-wm-uselogo', false), wmOpacity: g('cptpl-wm-opacity', Math.round((cpTplCfg.wmOpacity || 0.07) * 100)) / 100, wmSize: g('cptpl-wm-size', cpTplCfg.wmSize || 60), accentColor: g('cptpl-accent', cpTplCfg.accentColor || '#1a3c6e'), companyName: g('cptpl-coname', cpTplCfg.companyName || 'O.S.I.R.I.S'), reportTitle: g('cptpl-title', cpTplCfg.reportTitle || 'Card Purchase Report'), ftrLeft: g('cptpl-ftr-l', cpTplCfg.ftrLeft || 'O.S.I.R.I.S Platform'), ftrCenter: g('cptpl-ftr-c', cpTplCfg.ftrCenter || 'Card Purchase Report'), ftrRight: g('cptpl-ftr-r', cpTplCfg.ftrRight || ''), };
}
function saveCpCfg() {
  const vals = getCpCfgFormValues();
  cpTplCfg = { ...vals, logo: cpTplCfg.logo || '', wm: cpTplCfg.wm || '' };
  if (!db.settings) db.settings = {}; db.settings['cpTemplateCfg'] = cpTplCfg;
  api('PUT', '/api/app-settings/cpTemplateCfg', cpTplCfg).then(() => toast('Card Purchase template saved', 'success')).catch(() => toast('Failed to save', 'error'));
}
function resetCpCfg() {
  if (!confirm('Reset Card Purchase template to defaults?')) return;
  cpTplCfg = {}; if (db.settings) db.settings['cpTemplateCfg'] = {}; api('PUT', '/api/app-settings/cpTemplateCfg', {}).catch(() => { }); loadCpTplCfg(); rCpTemplate(); toast('Reset to defaults', 'info');
}
function removeCpLogo() { cpTplCfg.logo = ''; rCpTemplate(); }
function removeCpWm() { cpTplCfg.wm = ''; rCpTemplate(); }
function onCpLogoUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => { cpTplCfg.logo = e.target.result; const prev = document.getElementById('cptpl-logo-prev'); if (prev) prev.innerHTML = `<img src="${cpTplCfg.logo}" style="max-height:60px;max-width:100%;object-fit:contain">`; rCpPreview(); }; r.readAsDataURL(f);
}
function onCpWmUpload(inp) {
  const f = inp.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = e => { cpTplCfg.wm = e.target.result; const prev = document.getElementById('cptpl-wm-prev'); if (prev) prev.innerHTML = `<img src="${cpTplCfg.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">`; rCpPreview(); }; r.readAsDataURL(f);
}
function rCpPreview() {
  const wrap = document.getElementById('cptpl-preview-wrap'); if (!wrap) return;
  const c = getCpCfgFormValues();
  const acc = c.accentColor || '#1a3c6e';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity};pointer-events:none;z-index:0"></div>`; }
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const sampleRows = '<tr style="background:#f4f7fb"><td>1</td><td><strong>VENDOR A</strong></td><td>IT</td><td>HQ</td><td>2025-01-15</td><td>INV-001</td><td>2025-01-15</td><td>QAR</td><td style="font-family:monospace"><strong>QAR 5,000.00</strong></td><td>Office supplies</td></tr><tr><td>2</td><td><strong>VENDOR B</strong></td><td>Operations</td><td>Warehouse</td><td>2025-02-01</td><td>INV-002</td><td>2025-02-01</td><td>USD</td><td style="font-family:monospace"><strong>USD 1,200.00</strong></td><td>Equipment</td></tr>';
  wrap.innerHTML = `<div style="position:relative;font-family:'Segoe UI',Arial,sans-serif;font-size:9px;color:#1a1a2e">${wmHtml}
  <div style="position:relative;z-index:1">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${acc};padding-bottom:8px;margin-bottom:10px">
      <div>${logo || `<div style="font-size:13px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`}</div>
      <div style="text-align:right;font-size:7.5px;color:#555;line-height:1.7"><strong style="font-size:9px;color:${acc}">${c.reportTitle || 'Card Purchase Report'}</strong><br>Generated: ${now}<br>By: ${cu?.name || 'System'}</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px">
      ${[['Opening Balance', 'QAR 10,000.00', 'starting balance'], ['Total QAR', 'QAR 5,000.00', '1 transaction'], ['Total USD', 'USD 1,200.00', '1 transaction'], ['Closing Balance', 'QAR 5,000.00', 'remaining']].map(([l, v, s]) => `<div style="border:1px solid #dde3f0;border-radius:4px;padding:5px 7px;background:#f7f9fc"><div style="font-size:6.5px;font-weight:700;text-transform:uppercase;color:#6b7a99;letter-spacing:.6px">${l}</div><div style="font-size:10px;font-weight:800;color:${acc}">${v}</div><div style="font-size:6.5px;color:#8898b3">${s}</div></div>`).join('')}
    </div>
    <div style="font-size:7px;font-weight:700;color:${acc};margin-bottom:4px;padding-bottom:3px;border-bottom:1px solid #e8edf5">Card Purchase Register (2 records)</div>
    <table style="width:100%;border-collapse:collapse;font-size:7.5px">
      <thead style="background:${acc};color:#fff"><tr>${['SL', 'Vendor', 'Dept', 'Division', 'Inv Date', 'Inv No', 'Adding Date', 'Cur', 'Amount', 'Notes'].map(h => `<th style="padding:4px 5px;text-align:left;font-size:6.5px">${h}</th>`).join('')}</tr></thead>
      <tbody>${sampleRows}</tbody>
    </table>
    <div style="border-top:1px solid #dde3f0;margin-top:8px;padding-top:5px;display:flex;justify-content:space-between;font-size:7px;color:#8898b3">
      <span>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</span>
      <span>${c.ftrCenter || 'Card Purchase Report'}</span>
      <span>${c.ftrRight || now}</span>
    </div>
  </div></div>`;
}
function rCpTemplate() {
  loadCpTplCfg();
  const c = cpTplCfg;
  document.getElementById('page-admintemplate').innerHTML = `
  <div class="sh"><h2>📄 Templates</h2></div>
  <div style="display:flex;gap:0;border-bottom:2px solid var(--border);margin-bottom:18px">
    <button onclick="rAdminTemplate('wp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🪖 Work Permit Template</button>
    <button onclick="rAdminTemplate('wcc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📜 Work Completion Certificate</button>
    <button onclick="rAdminTemplate('aho')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📋 Asset Handover</button>
    <button onclick="rAdminTemplate('sima')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">📄 SIM Assign</button>
    <button onclick="rAdminTemplate('md')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🖥️ Monitor Devices</button>
    <button onclick="rAdminTemplate('cp')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid var(--accent);color:var(--accent);background:transparent">💳 Card Purchase</button>
    <button onclick="rAdminTemplate('cw')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🗂️ Works Library</button>
    <button onclick="rAdminTemplate('svc')" style="padding:9px 20px;font-size:.83rem;font-weight:600;border:none;cursor:pointer;border-bottom:3px solid transparent;color:var(--muted);background:transparent">🔧 Service Record</button>
  </div>
  <div style="background:#1a3c6e;color:#fff;border-radius:8px;padding:8px 14px;margin-bottom:14px;font-size:.8rem;display:flex;align-items:center;justify-content:space-between">
    <span>💳 <strong>Card Purchase Report Template</strong> — Changes reflect on all printed Card Purchase PDFs</span>
    <div style="display:flex;gap:7px">
      <button class="btn bg bs" style="background:rgba(255,255,255,.15);color:#fff;border-color:rgba(255,255,255,.3)" onclick="previewCpSample()">👁️ Preview PDF</button>
      <button class="btn bpr bs" style="background:rgba(255,255,255,.2);color:#fff;border-color:rgba(255,255,255,.4)" onclick="saveCpCfg()">💾 Save Settings</button>
      <button class="btn bd bs" style="background:rgba(0,0,0,.1);color:#fff;border-color:rgba(255,255,255,.2)" onclick="resetCpCfg()">↩️ Reset</button>
    </div>
  </div>
  <div style="display:grid;grid-template-columns:370px 1fr;gap:20px;align-items:start">
    <div style="display:flex;flex-direction:column;gap:14px">
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🖼️ Company Logo</h2></div>
        <div id="cptpl-logo-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;overflow:hidden">
          ${c.logo ? `<img src="${c.logo}" style="max-height:60px;max-width:100%;object-fit:contain">` : `<span style="color:var(--muted);font-size:.75rem">No logo uploaded</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('cptpl-logo-file').click()">📁 Upload Logo</button>
          ${c.logo ? `<button class="btn bd bs" onclick="removeCpLogo()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="cptpl-logo-file" accept="image/*" onchange="onCpLogoUpload(this)" style="display:none">
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Logo Height: <span id="cptpl-logo-h-val">${c.logoH || 50}</span>px</label>
        <input type="range" id="cptpl-logo-h" min="20" max="120" value="${c.logoH || 50}" style="width:100%;margin-top:6px" oninput="document.getElementById('cptpl-logo-h-val').textContent=this.value;rCpPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>💧 Watermark</h2></div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px">
          <input type="checkbox" id="cptpl-wm-en" ${c.wmEnabled ? 'checked' : ''} onchange="rCpPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem;font-weight:600">Enable Centre Watermark</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px">
          <input type="checkbox" id="cptpl-wm-uselogo" ${c.wmUseLogo ? 'checked' : ''} onchange="rCpPreview()" style="width:15px;height:15px">
          <span style="font-size:.83rem">Use Company Logo as Watermark</span>
        </label>
        <div id="cptpl-wm-prev" style="background:var(--dim);border:2px dashed var(--border);border-radius:8px;min-height:50px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;overflow:hidden">
          ${c.wm ? `<img src="${c.wm}" style="max-height:40px;max-width:100%;object-fit:contain;opacity:0.4">` : `<span style="color:var(--muted);font-size:.73rem">No custom watermark</span>`}
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button class="btn bg bs" onclick="document.getElementById('cptpl-wm-file').click()">📁 Upload Watermark</button>
          ${c.wm ? `<button class="btn bd bs" onclick="removeCpWm()">✕ Remove</button>` : ''}
        </div>
        <input type="file" id="cptpl-wm-file" accept="image/*" onchange="onCpWmUpload(this)" style="display:none">
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Opacity: <span id="cptpl-wm-op-val">${Math.round((c.wmOpacity || 0.07) * 100)}</span>%</label>
        <input type="range" id="cptpl-wm-opacity" min="2" max="30" value="${Math.round((c.wmOpacity || 0.07) * 100)}" style="width:100%;margin-top:6px" oninput="document.getElementById('cptpl-wm-op-val').textContent=this.value;rCpPreview()"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Size: <span id="cptpl-wm-sz-val">${c.wmSize || 60}</span>%</label>
        <input type="range" id="cptpl-wm-size" min="20" max="90" value="${c.wmSize || 60}" style="width:100%;margin-top:6px" oninput="document.getElementById('cptpl-wm-sz-val').textContent=this.value;rCpPreview()"></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>🏢 Report Info</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Company / Organisation Name</label>
        <input type="text" id="cptpl-coname" value="${c.companyName || 'O.S.I.R.I.S'}" oninput="rCpPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Report Title</label>
        <input type="text" id="cptpl-title" value="${c.reportTitle || 'Card Purchase Report'}" oninput="rCpPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Accent / Header Colour</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <input type="color" id="cptpl-accent" value="${c.accentColor || '#1a3c6e'}" oninput="document.getElementById('cptpl-accent-val').textContent=this.value;rCpPreview()" style="width:44px;height:32px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;background:transparent">
          <span id="cptpl-accent-val" style="font-family:var(--mono);font-size:.78rem">${c.accentColor || '#1a3c6e'}</span>
        </div></div>
      </div>
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px">
        <div class="sh" style="margin-bottom:12px"><h2>📄 Document Footer</h2></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Left Text</label>
        <input type="text" id="cptpl-ftr-l" value="${c.ftrLeft || 'O.S.I.R.I.S Platform'}" oninput="rCpPreview()" style="margin-top:5px"></div>
        <div class="fgrp" style="margin-bottom:10px"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Centre Text</label>
        <input type="text" id="cptpl-ftr-c" value="${c.ftrCenter || 'Card Purchase Report'}" oninput="rCpPreview()" style="margin-top:5px"></div>
        <div class="fgrp"><label style="font-size:.72rem;color:var(--muted);font-weight:600;text-transform:uppercase">Right Text <span style="font-weight:400">(blank = auto date)</span></label>
        <input type="text" id="cptpl-ftr-r" value="${c.ftrRight || ''}" placeholder="Auto: date" oninput="rCpPreview()" style="margin-top:5px"></div>
      </div>
    </div>
    <div>
      <div class="sh" style="margin-bottom:12px"><h2>👁️ Live Preview <span style="font-weight:400;font-size:.72rem;color:var(--muted)">sample card purchase report</span></h2></div>
      <div id="cptpl-preview-wrap" style="background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:20px 24px;position:relative;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,.1);min-height:500px"></div>
    </div>
  </div>`;
  rCpPreview();
}
function previewCpSample() {
  const c = getCpCfgFormValues();
  const acc = c.accentColor || '#1a3c6e';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` : '';
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const ftrDate = c.ftrRight || now;
  const sampleRows = `<tr><td style="font-family:monospace">1</td><td><strong>VENDOR A</strong></td><td>IT</td><td>HQ</td><td style="font-family:monospace">2025-01-15</td><td style="font-family:monospace">INV-001</td><td style="font-family:monospace">2025-01-15</td><td><strong>QAR</strong></td><td style="font-family:monospace"><strong>QAR 5,000.00</strong></td><td>Office supplies</td></tr>
  <tr style="background:#f4f7fb"><td style="font-family:monospace">2</td><td><strong>VENDOR B</strong></td><td>Operations</td><td>Warehouse</td><td style="font-family:monospace">2025-02-01</td><td style="font-family:monospace">INV-002</td><td style="font-family:monospace">2025-02-01</td><td><strong>USD</strong></td><td style="font-family:monospace"><strong>USD 1,200.00</strong></td><td>Equipment</td></tr>`;
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${c.reportTitle || 'Card Purchase Report'} (Sample)</title>
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:24px 28px}
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${acc};padding-bottom:12px;margin-bottom:16px}
  .meta{text-align:right;font-size:9px;color:#555;line-height:1.7}
  .kg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px}
  .kb{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;background:#f7f9fc}
  .kl{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px;letter-spacing:.8px}
  .kv{font-size:14px;font-weight:800;color:${acc}}.ks{font-size:8px;color:#8898b3;margin-top:2px}
  h3{font-size:11px;color:${acc};margin:12px 0 6px;padding-bottom:4px;border-bottom:1px solid #e8edf5}
  table{width:100%;border-collapse:collapse;font-size:9.5px}thead{background:${acc};color:#fff}thead th{padding:6px 8px;text-align:left;font-weight:600;font-size:9px}tbody tr:nth-child(even){background:#f4f7fb}tbody tr{border-bottom:1px solid #e8edf5}tbody td{padding:5px 8px;vertical-align:top}
  .ftr{border-top:1px solid #dde3f0;margin-top:16px;padding-top:8px;display:flex;justify-content:space-between;font-size:8.5px;color:#8898b3}
  @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}</style>
  </head><body>${wmHtml}
  <div class="hdr">
    <div>${logo || `<div style="font-size:18px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`} <span style="font-size:9px;color:#f59e0b;font-weight:600">⚠ SAMPLE</span></div>
    <div class="meta"><strong style="font-size:11px;color:${acc}">${c.reportTitle || 'Card Purchase Report'}</strong><br>Generated: ${now}<br>By: ${cu?.name || 'System'}</div>
  </div>
  <div class="kg">
    <div class="kb"><div class="kl">Opening Balance</div><div class="kv">QAR 10,000.00</div><div class="ks">starting balance</div></div>
    <div class="kb"><div class="kl">Total Purchases (QAR)</div><div class="kv">QAR 5,000.00</div><div class="ks">1 transaction</div></div>
    <div class="kb"><div class="kl">Total Purchases (USD)</div><div class="kv">USD 1,200.00</div><div class="ks">1 transaction</div></div>
    <div class="kb"><div class="kl">Closing Balance</div><div class="kv">QAR 5,000.00</div><div class="ks">remaining</div></div>
  </div>
  <h3>${c.reportTitle || 'Card Purchase Report'} — Sample (2 records)</h3>
  <table><thead><tr><th>SL No</th><th>Vendor</th><th>Department</th><th>Division</th><th>Invoice Date</th><th>Invoice No</th><th>Adding Date</th><th>Currency</th><th>Amount</th><th>Notes</th></tr></thead>
  <tbody>${sampleRows}</tbody></table>
  <div class="ftr"><span>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</span><span>${c.ftrCenter || 'Card Purchase Report'}</span><span>${ftrDate}</span></div>
  </body></html>`);
}

// ── Admin Panel ───────────────────────────────────────────────
const MOD_LABELS = { stock: '📦 Osiris', asset: '🔧 AssetCare', key: '🔑 KeyVault', quote: '📄 Quotes', purchase: '🛒 Purchase', telecom: '📡 Telecom', sim: '📱 SIM Mgmt', work: '🔨 Work Mgmt', device: '💻 Devices', renewals: '🔄 Renewals', library: '📚 Info Library', bb: '🌐 Broadband', support: '🛠️ Support', task: '📋 Task Mgmt', misc: '📁 Misc', archive: '🗄️ Archive', project: '🚀 Projects' };
let prcf = 'all';

// ── Purchase Request Dashboard ────────────────────────────────
function rPRDash() {
  const prs = db.purchaseReqs;
  const statuses = ['Mail Req', 'Reminder', 'No Response', 'Response', 'Closed', 'Completed'];
  const statCounts = {}; statuses.forEach(s => statCounts[s] = { count: 0, cost: 0 });
  prs.forEach(p => { if (statCounts[p.status]) { statCounts[p.status].count++; statCounts[p.status].cost += p.cost || 0; } });
  const active = prs.filter(p => p.status !== 'Completed' && p.status !== 'Closed');
  const totalCost = prs.reduce((s, p) => s + p.cost, 0);
  const activeCost = active.reduce((s, p) => s + p.cost, 0);
  document.getElementById('prkg').innerHTML =
    kpi('Total Requests', prs.length, 'all time', '#f59e0b') +
    kpi('Active', active.length, 'in progress', '#a855f7') +
    kpi('Completed', statCounts['Completed'].count + statCounts['Closed'].count, 'resolved', '#22c55e') +
    kpi('Active Cost', 'QAR ' + activeCost.toFixed(2), 'pending spend', '#3b82f6') +
    kpi('Total Est. Cost', 'QAR ' + totalCost.toFixed(2), 'all time', '#ef4444');

  // Status breakdown table
  const stEl = document.getElementById('pr-stat-tb');
  if (stEl) stEl.innerHTML = statuses.map(s => { const v = statCounts[s]; const sc = prStatColor(s); return `<tr><td><span class="badge ${sc.c}">${s}</span></td><td style="font-family:var(--mono);font-weight:600">${v.count}</td><td style="font-family:var(--mono);color:var(--muted)">QAR ${v.cost.toFixed(2)}</td></tr>`; }).join('');

  // Overdue
  const now = Date.now(), twoDays = 2 * 24 * 60 * 60 * 1000;
  const overdue = prs.filter(p => p.rdate && p.status !== 'Completed' && p.status !== 'Closed' && (now - new Date(p.rdate).getTime()) > twoDays);
  const odWrap = document.getElementById('pr-overdue-wrap');
  if (overdue.length) {
    odWrap.style.display = 'block';
    document.getElementById('pr-odc').textContent = overdue.length;
    document.getElementById('pr-odtb').innerHTML = overdue.map(p => {
      const days = Math.floor((now - new Date(p.rdate).getTime()) / (24 * 60 * 60 * 1000));
      const sc = prStatColor(p.status);
      return `<tr style="background:rgba(239,68,68,.04)"><td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${p.prn}</td><td><strong>${p.desc}</strong></td><td><span class="badge bout">🔴 ${days}d</span></td><td>${priBadge(p.pri)}</td><td><span class="badge ${sc.c}">${p.status}</span></td></tr>`;
    }).join('');
  } else { if (odWrap) odWrap.style.display = 'none'; }

  // Active requests table
  const cntEl = document.getElementById('pr-pending-count');
  if (cntEl) cntEl.textContent = active.length;
  document.getElementById('prptb').innerHTML = active.length ? active.map(p => {
    const sc = prStatColor(p.status);
    return `<tr>
      <td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${p.prn}</td>
      <td><strong>${p.desc}</strong>${p.notes ? `<div style="font-size:.65rem;color:var(--muted)">${p.notes}</div>` : ''}</td>
      <td style="font-size:.73rem">${p.dept || '—'}</td>
      <td style="font-size:.73rem">${p.rby || '—'}</td>
      <td>${priBadge(p.pri)}</td>
      <td><span class="badge ${sc.c}">${p.status}</span></td>
      <td style="font-family:var(--mono)">QAR ${p.cost.toFixed(2)}</td>
      <td style="font-size:.7rem;color:var(--muted)">${p.rdate ? new Date(p.rdate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
      <td><div style="display:flex;gap:3px"><button class="btn bg bs bi" onclick="editPR('${p.id}')">✏️</button><button class="btn bd bs bi" onclick="delPR('${p.id}')">🗑️</button></div></td>
    </tr>`;
  }).join('') : '<tr><td colspan="9" style="text-align:center;padding:26px;color:var(--muted)">No active requests</td></tr>';
}
function prStatColor(s) { return s === 'Mail Req' ? { c: 'bpur' } : s === 'Reminder' ? { c: 'blow' } : s === 'No Response' ? { c: 'bout' } : s === 'Response' ? { c: 'binfo' } : s === 'Closed' ? { c: 'badge' } : s === 'Completed' ? { c: 'bok' } : { c: 'badge' }; }
function priBadge(p) { return p === 'Critical' ? '<span class="badge bout">🔴 Critical</span>' : p === 'High' ? '<span class="badge blow">🟠 High</span>' : p === 'Low' ? '<span class="badge bok">🟢 Low</span>' : '<span class="badge binfo">🔵 Medium</span>'; }

// ── Purchase Request List ─────────────────────────────────────
function rPRList(s = '') {
  let prs = [...db.purchaseReqs];
  if (prcf !== 'all') prs = prs.filter(p => p.status === prcf);
  if (s) prs = prs.filter(p => p.desc.toLowerCase().includes(s) || p.prn.toLowerCase().includes(s) || (p.rby || '').toLowerCase().includes(s) || (p.sup || '').toLowerCase().includes(s));
  document.getElementById('prtc').textContent = prs.length;
  // Status filter chips
  const statuses = ['all', 'Mail Req', 'Reminder', 'No Response', 'Response', 'Closed', 'Completed'];
  document.getElementById('prcf').innerHTML = statuses.map(st => `<span class="chip ${prcf === st ? 'cs' : ''}" data-prc="${st}">${st === 'all' ? 'All' : st}</span>`).join('');
  document.querySelectorAll('[data-prc]').forEach(c => c.onclick = () => { prcf = c.dataset.prc; render(); });
  document.getElementById('prltb').innerHTML = prs.length ? prs.map(p => {
    const sc = prStatColor(p.status); return `<tr onclick="viewPR('${p.id}')" style="cursor:pointer">
    <td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${p.prn}</td>
    <td><strong>${p.desc}</strong>${p.notes ? `<div style="font-size:.65rem;color:var(--muted)">${p.notes}</div>` : ''}</td>
    <td>${p.cat ? `<span class="badge binfo">${p.cat}</span>` : '—'}</td>
    <td style="font-family:var(--mono);text-align:center">${p.qty}</td>
    <td style="font-family:var(--mono)">QAR ${p.cost.toFixed(2)}</td>
    <td style="font-size:.73rem">${p.sup || '—'}</td>
    <td>${priBadge(p.pri)}</td>
    <td><span class="badge ${sc.c}">${p.status}</span></td>
    <td style="font-size:.73rem">${p.rby || '—'}</td>
    <td style="font-size:.7rem;color:var(--muted)">${p.rdate ? new Date(p.rdate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
    <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editPR('${p.id}')">✏️</button><button class="btn bd bs bi" onclick="delPR('${p.id}')">🗑️</button></div></td>
  </tr>`}).join('') : '<tr><td colspan="11" style="text-align:center;padding:26px;color:var(--muted)">No purchase requests found</td></tr>';
}

function openAddPR() {
  ePrId = null; document.getElementById('prmt').textContent = 'New Purchase Init';
  const count = db.purchaseReqs.length + 1; document.getElementById('pr-num').value = 'PR-' + String(count).padStart(4, '0');
  document.getElementById('pr-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('pr-rby').value = cu ? cu.name : '';
  ['pr-dept', 'pr-desc', 'pr-cat', 'pr-sup', 'pr-notes', 'pr-apby', 'pr-apdate', 'pr-po', 'pr-edel', 'pr-rdel'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('pr-qty').value = 1; document.getElementById('pr-cost').value = '';
  document.getElementById('pr-pri').value = 'Medium'; document.getElementById('pr-stat').value = 'Mail Req';
  oM('m-pr');
}
function editPR(id) {
  const p = db.purchaseReqs.find(x => x.id === id); if (!p) return; ePrId = id;
  document.getElementById('prmt').textContent = 'Edit Purchase Init';
  document.getElementById('pr-num').value = p.prn; document.getElementById('pr-date').value = p.rdate || '';
  document.getElementById('pr-rby').value = p.rby; document.getElementById('pr-dept').value = p.dept;
  document.getElementById('pr-desc').value = p.desc; document.getElementById('pr-cat').value = p.cat;
  document.getElementById('pr-qty').value = p.qty; document.getElementById('pr-cost').value = p.cost || '';
  document.getElementById('pr-sup').value = p.sup; document.getElementById('pr-pri').value = p.pri;
  document.getElementById('pr-stat').value = p.status; document.getElementById('pr-apby').value = p.apby;
  document.getElementById('pr-apdate').value = p.apdate || ''; document.getElementById('pr-po').value = p.po;
  document.getElementById('pr-edel').value = p.edel || ''; document.getElementById('pr-rdel').value = p.rdel || '';
  document.getElementById('pr-notes').value = p.notes;
  oM('m-pr');
}
async function savePR() {
  const prn = document.getElementById('pr-num').value.trim();
  const desc = document.getElementById('pr-desc').value.trim();
  if (!prn) { toast('PR Number required', 'error'); return; }
  if (!desc) { toast('Item Description required', 'error'); return; }
  const body = { pr_number: prn, request_date: document.getElementById('pr-date').value || null, requested_by: document.getElementById('pr-rby').value.trim(), department: document.getElementById('pr-dept').value.trim(), item_description: desc, category: document.getElementById('pr-cat').value, quantity: +document.getElementById('pr-qty').value || 1, estimated_cost: +document.getElementById('pr-cost').value || 0, supplier: document.getElementById('pr-sup').value.trim(), priority: document.getElementById('pr-pri').value, status: document.getElementById('pr-stat').value, approved_by: document.getElementById('pr-apby').value.trim(), approval_date: document.getElementById('pr-apdate').value || null, po_number: document.getElementById('pr-po').value.trim(), expected_delivery: document.getElementById('pr-edel').value || null, received_date: document.getElementById('pr-rdel').value || null, notes: document.getElementById('pr-notes').value.trim(), created_by: cu ? cu.name : '' };
  try { if (ePrId) await api('PUT', `/api/purchase-requests/${ePrId}`, body); else await api('POST', '/api/purchase-requests', body); await loadAll(); cM('m-pr'); toast(ePrId ? 'Request updated' : 'Request created', 'success'); render(); } catch (e) { toast(e.message, 'error'); }
}
async function delPR(id) {
  const p = db.purchaseReqs.find(x => x.id === id);
  pendingDelUserId = id; document.getElementById('del-user-name').textContent = p ? 'PR: ' + p.prn : id;
  document.getElementById('m-del-user').querySelector('h3').textContent = '⚠️ Delete Request';
  document.getElementById('m-del-user').querySelector('.btn.bd').onclick = async () => { try { await api('DELETE', `/api/purchase-requests/${id}`); await loadAll(); cM('m-del-user'); toast('Request deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } };
  oM('m-del-user');
}
function rAdmin(s = '') {
  if (!cu || !cu.admin) return;
  let users = [...(USERS || [])];
  if (s) users = users.filter(u => u.name.toLowerCase().includes(s) || (u.email || '').toLowerCase().includes(s) || (u.role || '').toLowerCase().includes(s) || (u.username || '').toLowerCase().includes(s));
  const usrcEl = document.getElementById('usrc');
  if (usrcEl) usrcEl.textContent = users.length;
  const tb = document.getElementById('usrtb');
  if (!tb) return;
  const now = new Date();
  tb.innerHTML = users.map(u => {
    const isLocked = u.lockedUntil && new Date(u.lockedUntil) > now;
    const rowStyle = u.admin ? 'style="background:rgba(239,68,68,.04);border-left:3px solid var(--red)"' : !u.active ? 'style="background:rgba(100,116,139,.06);border-left:3px solid var(--muted)"' : '';
    const lastLogin = u.lastLogin ? new Date(u.lastLogin).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + new Date(u.lastLogin).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'Never';
    const statusBadge = !u.active
      ? '<span class="badge" style="background:rgba(100,116,139,.15);color:var(--muted);border-color:var(--dim)">⛔ Inactive</span>'
      : isLocked
        ? `<span class="badge bout">🔒 Locked</span>`
        : u.mustChangePw
          ? '<span class="badge blow">⚠️ Pwd Required</span>'
          : '<span class="badge bok">✅ Active</span>';
    const adminBadge = u.admin
      ? '<span class="badge bout" style="background:rgba(239,68,68,.15);color:var(--red);border-color:rgba(239,68,68,.3)">🛡️ Super Admin</span>'
      : '<span class="badge" style="background:var(--surface);color:var(--muted)">User</span>';
    const actions = u.admin && u.id === 'u0'
      ? `<button class="btn bg bs bi" onclick="openUserEdit('${u.id}')">✏️</button>`
      : `<button class="btn bg bs bi" onclick="openUserEdit('${u.id}')" title="Edit">✏️</button>
        ${isLocked ? `<button class="btn bs bi" style="background:rgba(34,197,94,.15);color:var(--green);border:1px solid rgba(34,197,94,.3)" onclick="unlockUser('${u.id}')" title="Unlock">🔓</button>` : ''}
        <button class="btn bs bi" style="background:${u.active ? 'rgba(239,68,68,.12)' : 'rgba(34,197,94,.12)'};color:${u.active ? 'var(--red)' : 'var(--green)'};border:1px solid ${u.active ? 'rgba(239,68,68,.3)' : 'rgba(34,197,94,.3)'}" onclick="toggleUserActive('${u.id}',${!u.active})" title="${u.active ? 'Disable' : 'Enable'}">${u.active ? '🚫' : '✅'}</button>
        <button class="btn bd bs bi" onclick="delUser('${u.id}')" title="Delete">🗑️</button>`;
    return `<tr ${rowStyle}>
      <td><div style="display:flex;align-items:center;gap:8px">
        <div style="width:28px;height:28px;border-radius:50%;background:${u.color || '#3b82f6'};display:flex;align-items:center;justify-content:center;font-size:.7rem;font-weight:700;color:#fff">${(u.name || 'U')[0]}</div>
        <div><strong>${u.name || 'Unknown'}</strong><div style="font-size:.63rem;color:var(--muted)">${u.email || ''}</div></div>
      </div></td>
      <td style="font-size:.73rem">${u.role || '—'}</td>
      <td>${(u.modules || []).map(m => `<span class="badge binfo" style="margin:1px">${MOD_LABELS[m] || m}</span>`).join(' ')}</td>
      <td>${adminBadge}</td>
      <td>${statusBadge}</td>
      <td style="font-family:var(--mono);font-size:.66rem;color:var(--muted)">${lastLogin}${u.loginCount ? `<div style="font-size:.6rem">${u.loginCount} login${u.loginCount !== 1 ? 's' : ''}</div>` : ''}</td>
      <td><div style="display:flex;gap:3px">${actions}</div></td>
    </tr>`;
  }).join('') || '<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--muted)">No users</td></tr>';
}
const ALL_MODULES = ['stock', 'asset', 'key', 'quote', 'purchase', 'telecom', 'renewals', 'library', 'work', 'device', 'support', 'task', 'archive', 'project'];
function switchUserTab(tab) {
  document.getElementById('utab-profile-body').style.display = tab === 'profile' ? '' : 'none';
  document.getElementById('utab-perms-body').style.display = tab === 'perms' ? '' : 'none';
  document.getElementById('utab-profile').style.background = tab === 'profile' ? 'var(--accent)' : 'transparent';
  document.getElementById('utab-profile').style.color = tab === 'profile' ? '#fff' : 'var(--muted)';
  document.getElementById('utab-perms').style.background = tab === 'perms' ? 'var(--purple)' : 'transparent';
  document.getElementById('utab-perms').style.color = tab === 'perms' ? '#fff' : 'var(--muted)';
}
async function unlockUser(id) {
  const u = USERS.find(x => x.id === id);
  if (!u) return;
  try { await api('POST', `/api/users/${id}/unlock`, { by: cu.name }); toast('Account unlocked', 'success'); await loadUsers(); rAdmin(); } catch (e) { toast(e.message, 'error'); }
}
function buildPermsTable(perms, mods) {
  const permMap = {};
  (perms || []).forEach(p => { permMap[p.module] = p; });
  const tb = document.getElementById('ue-perms-tb');
  if (!tb) return;
  tb.innerHTML = ALL_MODULES.map(m => {
    const p = permMap[m] || { can_view: true, can_create: true, can_edit: true, can_delete: false, can_export: true, can_approve: false };
    const inMods = (mods || []).includes(m);
    const dis = !inMods ? 'opacity:.35;pointer-events:none' : '';
    const cb = (action, val) => `<input type="checkbox" data-m="${m}" data-a="${action}" ${val ? 'checked' : ''} style="cursor:pointer">`;
    return `<tr style="${dis}"><td style="padding:6px 8px;font-weight:500">${MOD_LABELS[m] || m}${!inMods ? '<span style="font-size:.6rem;color:var(--muted);margin-left:5px">(no access)</span>' : ''}</td>
      <td style="text-align:center;padding:4px">${cb('can_view', p.can_view)}</td>
      <td style="text-align:center;padding:4px">${cb('can_create', p.can_create)}</td>
      <td style="text-align:center;padding:4px">${cb('can_edit', p.can_edit)}</td>
      <td style="text-align:center;padding:4px">${cb('can_delete', p.can_delete)}</td>
      <td style="text-align:center;padding:4px">${cb('can_export', p.can_export)}</td>
      <td style="text-align:center;padding:4px">${cb('can_approve', p.can_approve)}</td>
    </tr>`;
  }).join('');
}
function getPermsFromTable() {
  const perms = [];
  ALL_MODULES.forEach(m => {
    const get = (a) => { const el = document.querySelector(`#ue-perms-tb input[data-m="${m}"][data-a="${a}"]`); return el ? el.checked : false; };
    perms.push({ module: m, can_view: get('can_view'), can_create: get('can_create'), can_edit: get('can_edit'), can_delete: get('can_delete'), can_export: get('can_export'), can_approve: get('can_approve') });
  });
  return perms;
}
function openAddUser() {
  editingUserId = null;
  document.getElementById('uemt').textContent = 'Add New User';
  document.getElementById('ue-name').value = '';
  document.getElementById('ue-role').value = '';
  document.getElementById('ue-pw').value = ''; document.getElementById('ue-pw').placeholder = 'Password *';
  document.getElementById('ue-pw-label').textContent = 'Password *';
  document.getElementById('ue-color').value = '#64748b';
  document.getElementById('ue-email').value = '';
  document.getElementById('ue-phone').value = '';
  document.getElementById('ue-branch').value = '';
  document.getElementById('ue-dept').value = '';
  document.getElementById('ue-active').value = 'true';
  ALL_MODULES.forEach(m => { const el = document.getElementById('ue-m-' + m); if (el) el.checked = (m === 'stock' || m === 'work'); });
  buildPermsTable([], (ALL_MODULES.filter(m => m === 'stock' || m === 'work')));
  switchUserTab('profile');
  oM('m-user');
}
function openUserEdit(id) {
  const u = USERS.find(x => x.id === id); if (!u) return;
  editingUserId = id;
  document.getElementById('uemt').textContent = 'Edit User — ' + u.name;
  document.getElementById('ue-name').value = u.name;
  document.getElementById('ue-role').value = u.role;
  document.getElementById('ue-pw').value = ''; document.getElementById('ue-pw').placeholder = 'Leave blank to keep current';
  document.getElementById('ue-pw-label').textContent = 'New Password';
  document.getElementById('ue-color').value = u.color || '#64748b';
  document.getElementById('ue-email').value = u.email || '';
  document.getElementById('ue-phone').value = u.phone || '';
  document.getElementById('ue-branch').value = u.branch || '';
  document.getElementById('ue-dept').value = u.dept || '';
  document.getElementById('ue-active').value = u.active !== false ? 'true' : 'false';
  ALL_MODULES.forEach(m => { const el = document.getElementById('ue-m-' + m); if (el) el.checked = (u.modules || []).includes(m); });
  buildPermsTable(u.permissions || [], u.modules || []);
  // Refresh perms table when modules change
  ALL_MODULES.forEach(m => {
    const cb = document.getElementById('ue-m-' + m);
    if (cb) cb.onchange = () => {
      const mods = ALL_MODULES.filter(x => document.getElementById('ue-m-' + x).checked);
      buildPermsTable(getPermsFromTable(), mods);
    };
  });
  switchUserTab('profile');
  oM('m-user');
}
async function saveUserEdit() {
  const name = document.getElementById('ue-name').value.trim();
  const role = document.getElementById('ue-role').value.trim();
  const pw = document.getElementById('ue-pw').value;
  const color = document.getElementById('ue-color').value;
  const email = document.getElementById('ue-email').value.trim();
  const phone = document.getElementById('ue-phone').value.trim();
  const branch = document.getElementById('ue-branch').value.trim();
  const dept = document.getElementById('ue-dept').value.trim();
  const isActive = document.getElementById('ue-active').value === 'true';
  const mods = ALL_MODULES.filter(m => document.getElementById('ue-m-' + m).checked);
  const perms = getPermsFromTable();
  if (!name) { toast('Name is required', 'error'); return; }
  if (!role) { toast('Role is required', 'error'); return; }
  if (!mods.length) { toast('Select at least 1 module', 'error'); return; }
  if (!editingUserId && !pw) { toast('Password is required for new user', 'error'); return; }
  try {
    if (editingUserId) {
      const body = {
        name, role, modules: mods, color, email, phone, branch, department: dept,
        is_active: isActive, permissions: perms, updated_by: cu.name
      };
      if (pw) body.password = pw;
      await api('PUT', `/api/users/${editingUserId}`, body);
      toast('User updated', 'success');
    } else {
      await api('POST', '/api/users', { name, role, color, password: pw, modules: mods, email, phone, branch, department: dept, permissions: perms, created_by: cu.name });
      toast('User created', 'success');
    }
    await loadUsers();
    cM('m-user');
    rAdmin();
  } catch (e) { toast(e.message, 'error'); }
}
async function unlockUser(id) {
  const u = USERS.find(x => x.id === id);
  if (!confirm(`Unlock account for ${u?.name || id}?`)) return;
  try {
    await api('POST', `/api/users/${id}/unlock`, { by: cu.name });
    await loadUsers(); toast('Account unlocked', 'success'); rAdmin();
  } catch (e) { toast(e.message, 'error'); }
}
async function toggleUserActive(id, newState) {
  const u = USERS.find(x => x.id === id);
  if (!confirm(`${newState ? 'Enable' : 'Disable'} account for ${u?.name || id}?`)) return;
  try {
    await api('PUT', `/api/users/${id}`, { is_active: newState, updated_by: cu.name });
    await loadUsers(); toast(newState ? 'Account enabled' : 'Account disabled', 'success'); rAdmin();
  } catch (e) { toast(e.message, 'error'); }
}
let pendingDelUserId = null;
function delUser(id) {
  const u = USERS.find(x => x.id === id);
  pendingDelUserId = id;
  document.getElementById('del-user-name').textContent = u ? u.name : id;
  oM('m-del-user');
}
async function confirmDelUser() {
  if (!pendingDelUserId) return;
  try {
    await api('DELETE', `/api/users/${pendingDelUserId}`);
    await loadUsers();
    cM('m-del-user');
    toast('User deleted', 'success');
    rAdmin();
  } catch (e) { toast(e.message, 'error'); }
  pendingDelUserId = null;
}
// ── Approvers CRUD ──────────────────────────────────────────────
function openAddApprover() { eqaId = null; document.getElementById('approver-modal-title').textContent = 'Add Identification User';['qa-name', 'qa-pos', 'qa-email', 'qa-branch', 'qa-dept'].forEach(id => document.getElementById(id).value = ''); oM('m-approver'); }
function editApprover(id) { const u = db.quoteApprovers.find(x => x.id === id); if (!u) return; eqaId = id; document.getElementById('approver-modal-title').textContent = 'Edit Identification User'; document.getElementById('qa-name').value = u.name; document.getElementById('qa-pos').value = u.position || ''; document.getElementById('qa-email').value = u.email || ''; document.getElementById('qa-branch').value = u.branch || ''; document.getElementById('qa-dept').value = u.department || ''; oM('m-approver'); }
async function saveApprover() {
  const name = document.getElementById('qa-name').value.trim();
  if (!name) { toast('Name is required', 'error'); return; }
  const b = { name, position: document.getElementById('qa-pos').value.trim(), email: document.getElementById('qa-email').value.trim(), branch: document.getElementById('qa-branch').value.trim(), department: document.getElementById('qa-dept').value.trim() };
  try { if (eqaId) await api('PUT', `/api/quote-approvers/${eqaId}`, b); else await api('POST', '/api/quote-approvers', b); await loadAll(); cM('m-approver'); toast('Saved', 'success'); render(); } catch (e) { toast(e.message || 'Error saving user', 'error'); }
}
async function delApprover(id) { if (!confirm('Delete this identification user?')) return; try { await api('DELETE', `/api/quote-approvers/${id}`); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }

async function loadUsers() {
  console.log('loadUsers called');
  try {
    const rows = await api('GET', '/api/users');
    console.log('loadUsers API result:', rows);
    USERS = rows.map(r => ({
      id: r.user_id, name: r.name, role: r.role,
      email: r.email || '', phone: r.phone || '', branch: r.branch || '', dept: r.department || '',
      color: r.color, pw: r.password, modules: r.modules || [], admin: r.is_admin,
      active: r.is_active !== false,
      mustChangePw: r.must_change_password === true || r.must_change_password === 'true',
      pwChangedAt: r.password_changed_at || null,
      lastLogin: r.last_login_at || null, loginCount: r.login_count || 0,
      failedAttempts: r.failed_attempts || 0,
      lockedUntil: r.locked_until || null,
      permissions: r.permissions || []
    }));
  } catch (e) {
    console.error('Failed to load users:', e);
    USERS = [
      { id: 'u0', name: 'Super Admin', role: 'System Administrator', email: '', phone: '', branch: 'Head Office', dept: 'IT', color: '#ef4444', pw: 'ffcit@2026', modules: ['stock', 'asset', 'key', 'quote', 'purchase', 'telecom', 'renewals', 'library', 'work', 'device', 'support', 'task', 'archive', 'project'], admin: true, active: true, mustChangePw: true, pwChangedAt: null, lastLogin: null, loginCount: 0, failedAttempts: 0, lockedUntil: null, permissions: [] },
    ];
  }
}


// ── RENEWALS MODULE ───────────────────────────────────────────────────────────
let eRenId = null;

function renDaysLeft(dueDateStr) {
  if (!dueDateStr) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = new Date(dueDateStr);
  return Math.ceil((due - today) / 864e5);
}

function renDaysBadge(days, status) {
  if (status === 'Not Renewing') return `<span class="badge" style="background:rgba(100,116,139,.15);color:var(--muted)">🚫 Not Renewing</span>`;
  if (status === 'Renewed') return `<span class="badge bok">✅ Renewed</span>`;
  if (days === null) return '—';
  if (days < 0) return `<span class="ren-days-expired">⛔ Expired ${Math.abs(days)}d ago</span>`;
  if (days === 0) return `<span class="ren-days-critical">🔴 Due Today!</span>`;
  if (days <= 7) return `<span class="ren-days-critical">🔴 ${days}d</span>`;
  if (days <= 45) return `<span class="ren-days-warn">⚠️ ${days}d</span>`;
  return `<span class="ren-days-ok">✅ ${days}d</span>`;
}

function renStatusBadge(status, days) {
  if (status === 'Renewed') return `<span class="badge bok">✅ Renewed</span>`;
  if (status === 'Not Renewing') return `<span class="badge" style="background:rgba(100,116,139,.15);color:var(--muted)">🚫 Not Renewing</span>`;
  if (status === 'Expired' || (days !== null && days < 0))
    return `<span class="badge bout">⛔ Expired</span>`;
  if (days !== null && days <= 45) return `<span class="badge blow">⚠️ Pending</span>`;
  return `<span class="badge binfo">⏳ Pending</span>`;
}

function rRenDash() {
  const rens = db.renewals || [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const pending = rens.filter(r => r.status === 'Pending');
  const renewed = rens.filter(r => r.status === 'Renewed');
  const notRenew = rens.filter(r => r.status === 'Not Renewing');
  const overdue = pending.filter(r => { const d = renDaysLeft(r.ddate); return d !== null && d < 0; });
  const due7 = pending.filter(r => { const d = renDaysLeft(r.ddate); return d !== null && d >= 0 && d <= 7; });
  const due30 = pending.filter(r => { const d = renDaysLeft(r.ddate); return d !== null && d > 7 && d <= 30; });
  const due45 = pending.filter(r => { const d = renDaysLeft(r.ddate); return d !== null && d > 30 && d <= 45; });
  const clear = pending.filter(r => { const d = renDaysLeft(r.ddate); return d === null || d > 45; });
  const totalCost = pending.reduce((s, r) => s + (r.cost || 0), 0);

  // ── KPIs ──
  const kg = document.getElementById('ren-kg');
  if (kg) kg.innerHTML = [
    kpi('Total Renewals', rens.length, `${pending.length} pending`, '#f43f5e'),
    kpi('Pending', pending.length, `${overdue.length} overdue`, overdue.length > 0 ? 'var(--red)' : '#f59e0b'),
    kpi('Due ≤ 45 Days', overdue.length + due7.length + due30.length + due45.length,
      (overdue.length + due7.length + due30.length + due45.length) > 0 ? 'Action required!' : 'All clear',
      (overdue.length + due7.length + due30.length + due45.length) > 0 ? 'var(--red)' : 'var(--green)'),
    kpi('Renewed', renewed.length, 'completed', '#22c55e'),
    kpi('Annual Cost', 'QAR ' + totalCost.toLocaleString('en', { minimumFractionDigits: 0 }), 'pending total', '#a855f7'),
  ].join('');

  // ── Urgency breakdown row ──
  const urgRow = document.getElementById('ren-urgency-row');
  if (urgRow) {
    const uCard = (label, count, col, bg, nav) => `
      <div style="background:${bg};border:1px solid ${col}40;border-radius:10px;padding:12px 16px;cursor:pointer;transition:transform .15s" onclick="navTo('${nav}','renewals')" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform=''">
        <div style="font-size:1.5rem;font-weight:800;color:${col};line-height:1">${count}</div>
        <div style="font-size:.7rem;color:${col};opacity:.85;margin-top:4px;font-weight:600">${label}</div>
      </div>`;
    urgRow.innerHTML =
      uCard('🔴 Overdue', overdue.length, '#ef4444', 'rgba(239,68,68,.08)', 'renpending') +
      uCard('🟠 Due in 7 Days', due7.length, '#f97316', 'rgba(249,115,22,.08)', 'renpending') +
      uCard('🟡 Due in 30 Days', due30.length, '#f59e0b', 'rgba(245,158,11,.08)', 'renpending') +
      uCard('🔵 Due in 45 Days', due45.length, '#3b82f6', 'rgba(59,130,246,.08)', 'renpending') +
      uCard('✅ Clear (45d+)', clear.length, '#22c55e', 'rgba(34,197,94,.08)', 'renall');
  }

  // ── Alert banner ──
  const banner = document.getElementById('ren-alert-banner');
  const alertList = document.getElementById('ren-alert-list');
  const alertItems = [...overdue, ...due7, ...due30, ...due45].sort((a, b) => renDaysLeft(a.ddate) - renDaysLeft(b.ddate));
  if (alertItems.length > 0 && banner) {
    banner.style.display = 'block';
    alertList.innerHTML = alertItems.slice(0, 10).map(r => {
      const d = renDaysLeft(r.ddate);
      const col = d < 0 ? '#ef4444' : d <= 7 ? '#f97316' : d <= 30 ? '#f59e0b' : '#3b82f6';
      return `<div style="background:var(--surface);border:1px solid ${col}40;border-left:3px solid ${col};border-radius:7px;padding:7px 12px;min-width:200px;cursor:pointer" onclick="openEditRenewal('${r.id}')">
        <div style="font-size:.77rem;font-weight:700;color:var(--text)">${r.name}</div>
        <div style="font-size:.66rem;color:var(--muted);margin-top:1px">${r.ltype || ''}${r.vendor ? ' · ' + r.vendor : ''}</div>
        <div style="margin-top:4px">${renDaysBadge(d, r.status)}</div>
      </div>`;
    }).join('');
  } else if (banner) { banner.style.display = 'none'; }

  // ── Upcoming table (pending, sorted by due date, top 15) ──
  const upcoming = [...pending].sort((a, b) => new Date(a.ddate) - new Date(b.ddate)).slice(0, 15);
  const utb = document.getElementById('ren-upcoming-tb');
  if (utb) utb.innerHTML = upcoming.length ? upcoming.map(r => {
    const d = renDaysLeft(r.ddate);
    return `<tr>
      <td><strong style="cursor:pointer;color:var(--accent);font-size:.8rem" onclick="openEditRenewal('${r.id}')">${r.name}</strong></td>
      <td><span class="badge binfo" style="font-size:.62rem">${r.ltype || '—'}</span></td>
      <td style="font-size:.72rem;color:var(--muted)">${r.vendor || '—'}</td>
      <td style="font-size:.7rem;color:var(--muted)">${r.dept || '—'}</td>
      <td style="font-family:var(--mono);font-size:.7rem">${r.ddate || '—'}</td>
      <td>${renDaysBadge(d, r.status)}</td>
      <td style="font-family:var(--mono);font-size:.7rem;color:var(--muted)">${r.cost ? 'QAR ' + Number(r.cost).toLocaleString() : '—'}</td>
      <td>${renStatusBadge(r.status, d)}</td>
      <td><button class="btn bg bs bi" onclick="openEditRenewal('${r.id}')" style="font-size:.68rem">✏️</button></td>
    </tr>`;
  }).join('') : '<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--muted)">✅ No pending renewals</td></tr>';

  // ── By Status ──
  const byStatus = {};
  ['Pending', 'Renewed', 'Not Renewing', 'Expired'].forEach(s => byStatus[s] = { count: 0, cost: 0 });
  rens.forEach(r => {
    const key = byStatus[r.status] ? r.status : 'Pending';
    byStatus[key].count++;
    byStatus[key].cost += r.cost || 0;
  });
  const stb = document.getElementById('ren-status-tb');
  if (stb) stb.innerHTML = Object.entries(byStatus).map(([s, v]) => {
    const badge = s === 'Renewed' ? '<span class="badge bok">✅ Renewed</span>'
      : s === 'Not Renewing' ? '<span class="badge" style="background:rgba(100,116,139,.15);color:var(--muted)">🚫 Not Renewing</span>'
        : s === 'Expired' ? '<span class="badge bout">⛔ Expired</span>'
          : '<span class="badge blow">⏳ Pending</span>';
    return `<tr>
      <td>${badge}</td>
      <td style="font-family:var(--mono);font-weight:700;text-align:center">${v.count}</td>
      <td style="font-family:var(--mono);font-size:.7rem;color:var(--muted)">${v.cost ? 'QAR ' + v.cost.toLocaleString() : '—'}</td>
    </tr>`;
  }).join('');

  // ── By Type ──
  const byType = {};
  rens.forEach(r => {
    if (!byType[r.ltype]) byType[r.ltype] = { total: 0, soon: 0, cost: 0 };
    byType[r.ltype].total++;
    byType[r.ltype].cost += r.cost || 0;
    const d = renDaysLeft(r.ddate);
    if (r.status === 'Pending' && d !== null && d <= 45) byType[r.ltype].soon++;
  });
  const ttb = document.getElementById('ren-type-tb');
  if (ttb) ttb.innerHTML = Object.entries(byType).sort((a, b) => b[1].total - a[1].total).map(([t, v]) =>
    `<tr>
      <td style="font-size:.78rem;font-weight:500">${t}</td>
      <td style="text-align:center"><span class="badge binfo">${v.total}</span></td>
      <td style="text-align:center">${v.soon > 0 ? `<span class="badge blow">⚠️ ${v.soon}</span>` : '<span style="color:var(--muted);font-size:.7rem">—</span>'}</td>
      <td style="font-family:var(--mono);font-size:.7rem;color:var(--muted)">${v.cost ? 'QAR ' + v.cost.toLocaleString() : '—'}</td>
    </tr>`
  ).join('') || '<tr><td colspan="4" style="text-align:center;padding:16px;color:var(--muted)">No data</td></tr>';

  // ── Load Special Renewals for dashboard ──
  if (typeof loadSpecialRenewalsForDashboard === 'function') {
    loadSpecialRenewalsForDashboard();
  }
}

function rRenList(mode, search) {
  const s = (search || '').toLowerCase();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let rens = db.renewals || [];

  if (mode === 'pending') {
    rens = rens.filter(r => r.status === 'Pending');
    const filter = document.getElementById('ren-pending-filter')?.value || 'all';
    if (filter === 'overdue') rens = rens.filter(r => renDaysLeft(r.ddate) < 0);
    else if (filter !== 'all') { const n = parseInt(filter); rens = rens.filter(r => { const d = renDaysLeft(r.ddate); return d !== null && d >= 0 && d <= n; }); }
    rens = rens.sort((a, b) => new Date(a.ddate) - new Date(b.ddate));
    document.getElementById('ren-pending-count').textContent = rens.length;
    const tb = document.getElementById('ren-pending-tb');
    if (s) rens = rens.filter(r => r.name.toLowerCase().includes(s) || r.vendor.toLowerCase().includes(s) || r.asgn.toLowerCase().includes(s) || r.dept.toLowerCase().includes(s));
    if (tb) tb.innerHTML = rens.length ? rens.map(r => {
      const d = renDaysLeft(r.ddate);
      return `<tr onclick="viewRenewal('${r.id}')" style="cursor:pointer">
        <td><strong style="cursor:pointer;color:var(--accent)" onclick="event.stopPropagation();openEditRenewal('${r.id}')">${r.name}</strong>${r.notes ? `<div style="font-size:.63rem;color:var(--muted)">${r.notes}</div>` : ''}</td>
        <td><span class="badge binfo" style="font-size:.65rem">${r.ltype}</span></td>
        <td style="font-size:.73rem">${r.vendor || '—'}</td>
        <td style="font-size:.73rem">${r.asgn || '—'}${r.dept ? `<div style="font-size:.63rem;color:var(--muted)">${r.dept}</div>` : ''}</td>
        <td style="font-family:var(--mono);font-size:.72rem">${r.ddate || '—'}</td>
        <td>${renDaysBadge(d, r.status)}</td>
        <td style="font-family:var(--mono);font-size:.72rem">${r.cost ? 'QAR ' + r.cost.toLocaleString() : '—'}</td>
        <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
          <button class="btn bg bs bi" onclick="openEditRenewal('${r.id}')" title="Edit">✏️</button>
          <button class="btn bs bi" style="background:rgba(34,197,94,.12);color:var(--green);border:1px solid rgba(34,197,94,.3)" onclick="quickStatusRenewal('${r.id}','Renewed')" title="Mark Renewed">✅</button>
          <button class="btn bs bi" style="background:rgba(100,116,139,.12);color:var(--muted);border:1px solid var(--dim)" onclick="quickStatusRenewal('${r.id}','Not Renewing')" title="Not Renewing">🚫</button>
          <button class="btn bd bs bi" onclick="delRenewal('${r.id}')" title="Delete">🗑️</button>
        </div></td>
      </tr>`;
    }).join('') : '<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--muted)">No pending renewals</td></tr>';

  } else if (mode === 'notrenew') {
    rens = rens.filter(r => r.status === 'Not Renewing');
    document.getElementById('ren-notrenew-count').textContent = rens.length;
    const tb = document.getElementById('ren-notrenew-tb');
    if (tb) tb.innerHTML = rens.length ? rens.map(r => {
      const d = renDaysLeft(r.ddate);
      return `<tr onclick="viewRenewal('${r.id}')" style="cursor:pointer;opacity:.7">
        <td><strong>${r.name}</strong></td>
        <td><span class="badge" style="background:rgba(100,116,139,.15);color:var(--muted);font-size:.65rem">${r.ltype}</span></td>
        <td style="font-size:.73rem">${r.vendor || '—'}</td>
        <td style="font-size:.73rem">${r.asgn || '—'}${r.dept ? `<div style="font-size:.63rem;color:var(--muted)">${r.dept}</div>` : ''}</td>
        <td style="font-family:var(--mono);font-size:.72rem">${r.ddate || '—'}</td>
        <td style="font-family:var(--mono);font-size:.72rem">${r.cost ? 'QAR ' + r.cost.toLocaleString() : '—'}</td>
        <td style="font-size:.72rem;color:var(--muted)">${r.notes || '—'}</td>
        <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
          <button class="btn bg bs bi" onclick="openEditRenewal('${r.id}')" title="Edit">✏️</button>
          <button class="btn bs bi" style="background:rgba(245,158,11,.12);color:#f59e0b;border:1px solid rgba(245,158,11,.3)" onclick="quickStatusRenewal('${r.id}','Pending')" title="Restore to Pending">↩️</button>
          <button class="btn bd bs bi" onclick="delRenewal('${r.id}')" title="Delete">🗑️</button>
        </div></td>
      </tr>`;
    }).join('') : '<tr><td colspan="8" style="text-align:center;padding:26px;color:var(--muted)">No records marked as Not Renewing</td></tr>';
  }
}

function rRenAll(search) {
  const s = (search || '').toLowerCase();
  const statusFilter = document.getElementById('ren-all-status')?.value || 'all';
  let rens = [...(db.renewals || [])].sort((a, b) => new Date(a.ddate) - new Date(b.ddate));
  if (statusFilter !== 'all') rens = rens.filter(r => r.status === statusFilter);
  if (s) rens = rens.filter(r => r.name.toLowerCase().includes(s) || (r.vendor || '').toLowerCase().includes(s) || (r.asgn || '').toLowerCase().includes(s) || (r.dept || '').toLowerCase().includes(s) || (r.ltype || '').toLowerCase().includes(s));
  document.getElementById('ren-all-count').textContent = rens.length;
  const tb = document.getElementById('ren-all-tb');
  if (!tb) return;
  tb.innerHTML = rens.length ? rens.map(r => {
    const d = renDaysLeft(r.ddate);
    return `<tr onclick="viewRenewal('${r.id}')" style="cursor:pointer">
      <td><strong style="cursor:pointer;color:var(--accent)" onclick="event.stopPropagation();openEditRenewal('${r.id}')">${r.name}</strong>${r.notes ? `<div style="font-size:.63rem;color:var(--muted)">${r.notes}</div>` : ''}</td>
      <td><span class="badge binfo" style="font-size:.65rem">${r.ltype}</span></td>
      <td style="font-size:.73rem">${r.vendor || '—'}</td>
      <td style="font-size:.73rem">${r.dept || '—'}${r.branch ? `<div style="font-size:.63rem;color:var(--muted)">${r.branch}</div>` : ''}</td>
      <td style="font-family:var(--mono);font-size:.72rem">${r.sdate || '—'}</td>
      <td style="font-family:var(--mono);font-size:.72rem;font-weight:600">${r.ddate || '—'}</td>
      <td>${renDaysBadge(d, r.status)}</td>
      <td style="font-family:var(--mono);font-size:.72rem">${r.cost ? r.currency + ' ' + r.cost.toLocaleString() : '—'}</td>
      <td>${renStatusBadge(r.status, d)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bg bs bi" onclick="openEditRenewal('${r.id}')" title="Edit">✏️</button>
        <button class="btn bd bs bi" onclick="delRenewal('${r.id}')" title="Delete">🗑️</button>
      </div></td>
    </tr>`;
  }).join('') : '<tr><td colspan="10" style="text-align:center;padding:26px;color:var(--muted)">No renewals found</td></tr>';
}

function openAddRenewal() {
  eRenId = null;
  document.getElementById('ren-modal-title').textContent = 'Add Renewal';
  ['ren-name', 'ren-vendor', 'ren-asgn', 'ren-dept', 'ren-branch', 'ren-notes'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('ren-type').value = 'Software';
  document.getElementById('ren-status').value = 'Pending';
  document.getElementById('ren-reminder').value = '45';
  document.getElementById('ren-cost').value = '0';
  document.getElementById('ren-start').value = '';
  document.getElementById('ren-due').value = '';
  oM('m-renewal');
}

function openEditRenewal(id) {
  const r = (db.renewals || []).find(x => x.id === id);
  if (!r) return;
  eRenId = id;
  document.getElementById('ren-modal-title').textContent = 'Edit Renewal';
  document.getElementById('ren-name').value = r.name;
  document.getElementById('ren-type').value = r.ltype;
  document.getElementById('ren-vendor').value = r.vendor;
  document.getElementById('ren-asgn').value = r.asgn;
  document.getElementById('ren-dept').value = r.dept;
  document.getElementById('ren-branch').value = r.branch;
  document.getElementById('ren-start').value = r.sdate;
  document.getElementById('ren-due').value = r.ddate;
  document.getElementById('ren-reminder').value = r.reminder;
  document.getElementById('ren-cost').value = r.cost;
  document.getElementById('ren-status').value = r.status;
  document.getElementById('ren-notes').value = r.notes;
  oM('m-renewal');
}

async function saveRenewal() {
  const name = document.getElementById('ren-name').value.trim();
  const due = document.getElementById('ren-due').value;
  if (!name || !due) { toast('License name and due date are required', 'error'); return; }
  const body = {
    license_name: name,
    license_type: document.getElementById('ren-type').value,
    vendor: document.getElementById('ren-vendor').value.trim(),
    assigned_to: document.getElementById('ren-asgn').value.trim(),
    department: document.getElementById('ren-dept').value.trim(),
    branch: document.getElementById('ren-branch').value.trim(),
    start_date: document.getElementById('ren-start').value || null,
    due_date: due,
    reminder_days: parseInt(document.getElementById('ren-reminder').value) || 45,
    cost: parseFloat(document.getElementById('ren-cost').value) || 0,
    currency: 'QAR',
    status: document.getElementById('ren-status').value,
    notes: document.getElementById('ren-notes').value.trim(),
    user_name: cu.name,
  };
  try {
    if (eRenId) await api('PUT', `/api/renewals/${eRenId}`, body);
    else await api('POST', '/api/renewals', body);
    await loadAll();
    cM('m-renewal');
    toast(eRenId ? 'Renewal updated' : 'Renewal added', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

async function quickStatusRenewal(id, status) {
  const r = (db.renewals || []).find(x => x.id === id);
  if (!r) return;
  try {
    await api('PUT', `/api/renewals/${id}`, {
      ...r,
      license_name: r.name, license_type: r.ltype, assigned_to: r.asgn,
      due_date: r.ddate, start_date: r.sdate || null, status, user_name: cu.name
    });
    await loadAll();
    toast(`Marked as ${status}`, 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

async function delRenewal(id) {
  const r = (db.renewals || []).find(x => x.id === id);
  if (!r || !confirm(`Delete renewal "${r.name}"?`)) return;
  try {
    await api('DELETE', `/api/renewals/${id}`, { user_name: cu.name });
    await loadAll();
    toast('Renewal deleted', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

// Dashboard alert badge for renewals (updates topbar badge)
function updRenAlertBadge() {
  const rens = db.renewals || [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const alertCount = rens.filter(r => {
    if (r.status !== 'Pending') return false;
    const d = renDaysLeft(r.ddate);
    return d !== null && d <= (r.reminder || 45);
  }).length;
  // Inject into master dashboard alert count if visible
  const el = document.getElementById('ren-alert-count');
  if (el) el.textContent = alertCount;
}


// ── Dashboard UI Manager ──────────────────────────────────────────────────────
const UI_MOD_DEFS = [
  { id: 'stock', label: 'Osiris', icon: '📦', color: '#3b82f6', desc: 'Stock inventory, movements & requests' },
  { id: 'asset', label: 'AssetCare', icon: '🔧', color: '#14b8a6', desc: 'Asset register & service maintenance' },
  { id: 'key', label: 'KeyVault', icon: '🔑', color: '#a855f7', desc: 'Software keys & license tracking' },
  { id: 'quote', label: 'Quotes', icon: '📄', color: '#eab308', desc: 'Quotations & PO approval workflow' },
  { id: 'purchase', label: 'Purchase', icon: '🛒', color: '#f97316', desc: 'Purchase requests & procurement' },
  { id: 'telecom', label: 'Telecom', icon: '📡', color: '#06b6d4', desc: 'SIM card & broadband management' },
  { id: 'renewals', label: 'Renewals', icon: '🔄', color: '#f43f5e', desc: 'License & contract renewal tracking' },
  { id: 'library', label: 'Info Library', icon: '📚', color: '#8b5cf6', desc: 'SIM numbers & device information library' },
  { id: 'work', label: 'Work Mgmt', icon: '🔨', color: '#fb923c', desc: 'Work orders & field job tracking' },
  { id: 'device', label: 'Devices', icon: '💻', color: '#3b82f6', desc: 'Device inventory & assignments' },
  { id: 'support', label: 'Tech Support', icon: '🛠️', color: '#14b8a6', desc: 'IT support tickets & helpdesk' },
  { id: 'task', label: 'Task Mgmt', icon: '📋', color: '#8b5cf6', desc: 'Daily, weekly & monthly task scheduling' },
  { id: 'misc', label: 'Miscellaneous', icon: '📁', color: '#94a3b8', desc: 'Misc items, card management & follow-up tracking' },
  { id: 'archive', label: 'Archive', icon: '🗄️', color: '#16a34a', desc: 'Dismantling items, tape drives & hard disks' },
  { id: 'project', label: 'Projects', icon: '🚀', color: '#0ea5e9', desc: 'Project tracking with Kanban board & follow-ups' },
  { id: 'ai_assistant', label: 'AI Assistant', icon: '🤖', color: '#6366f1', desc: 'AI chat panel on Master Dashboard (Pollinations.ai — free)' },
];

let uiSettings = null;
let uiTargetUserId = null; // null = current logged-in user

function _uiKey(uid) { return 'dashUiSettings_' + (uid || 'global'); }

function loadUiSettings(uid) {
  const resolvedUid = uid || uiTargetUserId || (cu && cu.id) || 'global';
  const dbKey = 'ui_' + resolvedUid;
  try {
    const fromDb = db.settings && db.settings[dbKey] && Object.keys(db.settings[dbKey]).length ? db.settings[dbKey] : null;
    uiSettings = fromDb ? { ...fromDb } : (JSON.parse(localStorage.getItem(_uiKey(resolvedUid)) || '{}'));
  } catch (e) { uiSettings = {}; }
  UI_MOD_DEFS.forEach(m => {
    if (!uiSettings[m.id]) uiSettings[m.id] = { visible: true, enabled: true };
  });
}

function saveUiSettings() {
  const uid = uiTargetUserId || (cu && cu.id) || 'global';
  UI_MOD_DEFS.forEach(m => {
    const vis = document.getElementById('uitog-vis-' + m.id);
    const ena = document.getElementById('uitog-ena-' + m.id);
    if (ena) {
      const visVal = vis ? (vis.type === 'hidden' ? true : vis.checked) : true;
      uiSettings[m.id] = { visible: visVal, enabled: ena.checked };
    }
  });
  if (!db.settings) db.settings = {}; db.settings['ui_' + uid] = uiSettings;
  const uname = uid === (cu && cu.id) ? 'your account' : ((USERS || []).find(u => u.id === uid)?.name || uid);
  api('PUT', '/api/app-settings/ui_' + uid, uiSettings).then(() => toast('✅ Settings saved for ' + uname, 'success')).catch(() => toast('Failed to save settings', 'error'));
}

function resetUiSettings() {
  const uid = uiTargetUserId || (cu && cu.id) || 'global';
  const uname = uid === (cu && cu.id) ? 'your account' : ((USERS || []).find(u => u.id === uid)?.name || uid);
  if (!confirm('Reset all module settings to defaults for ' + uname + '?')) return;
  uiSettings = {};
  UI_MOD_DEFS.forEach(m => { uiSettings[m.id] = { visible: true, enabled: true }; });
  if (!db.settings) db.settings = {}; db.settings['ui_' + uid] = uiSettings;
  api('PUT', '/api/app-settings/ui_' + uid, uiSettings).catch(() => { });
  rAdminUI();
  toast('↩️ Reset to defaults for ' + uname, 'info');
}

function copyUiSettingsFrom() {
  const src = prompt('Copy settings FROM which user? Enter their name:');
  if (!src) return;
  const u = (USERS || []).find(x => x.name.toLowerCase() === src.toLowerCase());
  if (!u) { toast('User not found: ' + src, 'error'); return; }
  const srcSettings = db.settings && db.settings['ui_' + u.id] && Object.keys(db.settings['ui_' + u.id]).length ? db.settings['ui_' + u.id] : null;
  if (!srcSettings) { toast('No saved settings found for ' + u.name, 'error'); return; }
  const uid = uiTargetUserId || (cu && cu.id) || 'global';
  uiSettings = { ...srcSettings };
  if (!db.settings) db.settings = {}; db.settings['ui_' + uid] = uiSettings;
  api('PUT', '/api/app-settings/ui_' + uid, uiSettings).catch(() => { });
  loadUiSettings();
  rAdminUI();
  toast('📋 Copied settings from ' + u.name, 'success');
}

function _uiBadge(s) {
  if (s.visible && s.enabled) return '<span style="background:rgba(34,197,94,.12);color:var(--green);font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid rgba(34,197,94,.25);font-weight:600">✅ Visible & Active</span>';
  if (!s.visible && !s.enabled) return '<span style="background:rgba(100,116,139,.12);color:var(--muted);font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid var(--dim);font-weight:600">⛔ Hidden & Disabled</span>';
  if (!s.visible) return '<span style="background:rgba(245,158,11,.12);color:#f59e0b;font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid rgba(245,158,11,.25);font-weight:600">👁️ Hidden from Dashboard</span>';
  return '<span style="background:rgba(239,68,68,.12);color:var(--red);font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid rgba(239,68,68,.25);font-weight:600">🚫 Tab Disabled</span>';
}

function rAdminTweaks() {
  const p = document.getElementById('page-admintweaks'); if (!p) return;
  const cur = (db.settings && db.settings['app_logo']) || localStorage.getItem('ffc_app_logo') || '';
  const fi = document.getElementById('tweaks-logo-file');
  const hasFile = !!(fi && fi.files && fi.files.length > 0);
  const prevSrc = p.getAttribute('data-prev-src') || '';
  p.innerHTML = `<div class="sh"><h2>&#128444;&#65039; Logo Man</h2></div>
  <div style="max-width:560px">
    <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:24px;margin-bottom:18px">
      <div style="margin-bottom:16px"><h2 style="font-size:.9rem;font-weight:700;color:var(--text)">&#128444;&#65039; App Logo</h2><div style="font-size:.72rem;color:var(--muted);margin-top:3px">Appears in the top-right corner of every page.</div></div>
      <div style="font-size:.72rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Current Logo</div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;padding:10px;margin-bottom:18px;overflow:hidden">
        ${cur ? `<img src="${cur}" style="max-height:52px;max-width:220px;object-fit:contain">` : '<span style="color:var(--muted);font-size:.75rem">No logo set &#8212; logo area will be hidden</span>'}
      </div>
      <div style="font-size:.72rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Preview New Logo</div>
      <div id="tweaks-logo-prev" style="background:var(--surface);border:2px dashed ${prevSrc ? 'var(--accent)' : 'var(--border)'};border-radius:8px;min-height:72px;display:flex;align-items:center;justify-content:center;padding:10px;margin-bottom:14px;overflow:hidden">
        ${prevSrc ? `<img src="${prevSrc}" style="max-height:52px;max-width:220px;object-fit:contain">` : '<span style="color:var(--muted);font-size:.75rem">Select a file to preview before saving</span>'}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn bs" style="background:var(--surface);border-color:var(--border);color:var(--text)" onclick="document.getElementById('tweaks-logo-file').click()">&#128193; Choose File</button>
        <button class="btn bs" style="background:var(--accent);color:#fff;border:none" id="tweaks-save-btn" ${hasFile || prevSrc ? '' : 'disabled'} onclick="saveTweaksLogo()">&#10003; Save Logo</button>
        ${cur ? `<button class="btn bd bs" onclick="removeTweaksLogo()">&#128465; Remove Current</button>` : ''}
      </div>
      <div style="font-size:.71rem;color:var(--muted);margin-top:10px">Recommended: PNG or SVG with transparent background, wide format (e.g. 200×50 px).</div>
    </div>
  </div>`;
}
function onTweaksLogoUpload(inp) {
  const file = inp.files[0]; if (!file) return;
  if (file.size > 2 * 1024 * 1024) { toast('Logo file too large (max 2MB) — please use a smaller image', 'error'); inp.value = ''; return; }
  const reader = new FileReader();
  reader.onerror = () => toast('Failed to read image file', 'error');
  reader.onload = function (e) {
    const src = e.target.result;
    const p = document.getElementById('page-admintweaks');
    if (p) p.setAttribute('data-prev-src', src);
    const prev = document.getElementById('tweaks-logo-prev');
    const btn = document.getElementById('tweaks-save-btn');
    if (prev) { prev.innerHTML = `<img src="${src}" style="max-height:52px;max-width:220px;object-fit:contain">`; prev.style.borderColor = 'var(--accent)'; }
    if (btn) btn.removeAttribute('disabled');
  };
  reader.readAsDataURL(file);
}
function saveTweaksLogo() {
  const p = document.getElementById('page-admintweaks');
  const src = p && p.getAttribute('data-prev-src');
  if (!src) { toast('Please choose a file first', 'error'); return; }
  if (!db.settings) db.settings = {};
  db.settings['app_logo'] = src;
  localStorage.setItem('ffc_app_logo', src);
  if (p) p.removeAttribute('data-prev-src');
  applyAppLogo();
  rAdminTweaks();
  api('PUT', '/api/app-settings/app_logo', src)
    .then(() => toast('Logo saved and applied for all users', 'success'))
    .catch(() => toast('Saved locally, but failed to sync to server — other users won\'t see it', 'error'));
}
function removeTweaksLogo() {
  const p = document.getElementById('page-admintweaks');
  if (p) p.removeAttribute('data-prev-src');
  if (!db.settings) db.settings = {};
  db.settings['app_logo'] = '';
  localStorage.removeItem('ffc_app_logo');
  const fi = document.getElementById('tweaks-logo-file');
  if (fi) fi.value = '';
  applyAppLogo();
  rAdminTweaks();
  api('PUT', '/api/app-settings/app_logo', '')
    .then(() => toast('Logo removed for all users', 'info'))
    .catch(() => toast('Removed locally, but failed to sync to server', 'error'));
}
function rAdminUI() {
  if (!cu || !cu.admin) return;

  // Populate user selector
  const sel = document.getElementById('ui-user-select');
  if (sel) {
    const users = (USERS || []);
    sel.innerHTML = users.map(u =>
      `<option value="${u.id}" ${u.id === (uiTargetUserId || cu.id) ? 'selected' : ''}>${u.id === cu.id ? '👤 Me (' + u.name + ')' : u.name + ' — ' + u.role}</option>`
    ).join('');
    if (!uiTargetUserId) uiTargetUserId = cu.id;
    const newSel = sel.value;
    if (newSel !== uiTargetUserId) uiTargetUserId = newSel;
  }

  // Show banner if editing another user
  const banner = document.getElementById('ui-user-banner');
  const targetUser = (USERS || []).find(u => u.id === uiTargetUserId);
  if (banner) {
    if (uiTargetUserId && uiTargetUserId !== cu.id && targetUser) {
      banner.style.display = 'block';
      banner.innerHTML = `🎛️ Editing dashboard settings for <strong>${targetUser.name}</strong> (${targetUser.role}) — changes will apply when they next log in.`;
    } else {
      banner.style.display = 'none';
    }
  }

  loadUiSettings(uiTargetUserId);
  const grid = document.getElementById('ui-mod-grid');
  if (!grid) return;

  // Only show modules the target user has access to
  const targetMods = targetUser ? (targetUser.modules || []) : [];
  const isTargetAdmin = targetUser ? targetUser.admin : false;

  grid.innerHTML = UI_MOD_DEFS.map(m => {
    const isAI = m.id === 'ai_assistant';
    const hasAccess = isAI || isTargetAdmin || targetMods.includes(m.id) || targetMods.includes('sim') || targetMods.includes('bb');
    const s = uiSettings[m.id] || { visible: true, enabled: true };
    const cardCls = !hasAccess ? 'ui-mod-card disabled-card' : (!s.enabled ? 'ui-mod-card disabled-card' : 'ui-mod-card');
    const noAccess = !hasAccess;
    return `
    <div class="${cardCls}" id="uicard-${m.id}" style="${noAccess ? 'opacity:.35;pointer-events:none' : ''}">
      <div style="display:flex;align-items:center;gap:10px">
        <div style="width:40px;height:40px;border-radius:10px;background:${m.color}22;color:${m.color};display:flex;align-items:center;justify-content:center;font-size:1.15rem;flex-shrink:0">${m.icon}</div>
        <div style="flex:1">
          <div style="font-size:.88rem;font-weight:700">${m.label}</div>
          <div style="font-size:.65rem;color:var(--muted);margin-top:1px">${m.desc}</div>
        </div>
        ${noAccess ? '<span style="font-size:.62rem;background:rgba(100,116,139,.15);color:var(--muted);padding:2px 7px;border-radius:10px;border:1px solid var(--dim)">No Access</span>' : ''}
        ${isAI ? '<span style="font-size:.62rem;background:rgba(99,102,241,.12);color:#6366f1;padding:2px 7px;border-radius:10px;border:1px solid rgba(99,102,241,.25)">Feature</span>' : ''}
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--border);padding-top:11px">
        ${!isAI ? `<div style="display:flex;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:.78rem;font-weight:600">Show on Dashboard</div>
            <div style="font-size:.63rem;color:var(--muted)">Card visible on Master Dashboard</div>
          </div>
          <label class="ui-toggle green">
            <input type="checkbox" id="uitog-vis-${m.id}" ${s.visible ? 'checked' : ''} onchange="uiToggleChange('${m.id}')">
            <span class="ui-slider"></span>
          </label>
        </div>` : `<input type="hidden" id="uitog-vis-${m.id}" value="1">`}
        <div style="display:flex;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:.78rem;font-weight:600">${isAI ? 'AI Assistant Enabled' : 'Module Enabled'}</div>
            <div style="font-size:.63rem;color:var(--muted)">${isAI ? 'Show AI chat panel on Master Dashboard' : 'Tab & navigation accessible'}</div>
          </div>
          <label class="ui-toggle${isAI ? ' green' : ''}">
            <input type="checkbox" id="uitog-ena-${m.id}" ${s.enabled ? 'checked' : ''} onchange="uiToggleChange('${m.id}')">
            <span class="ui-slider"></span>
          </label>
        </div>
      </div>
      <div id="uibadge-${m.id}">${isAI ? (s.enabled ? '<span style="background:rgba(99,102,241,.12);color:#6366f1;font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid rgba(99,102,241,.25);font-weight:600">🤖 AI Enabled</span>' : '<span style="background:rgba(100,116,139,.12);color:var(--muted);font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid var(--dim);font-weight:600">⛔ AI Disabled</span>') : _uiBadge(s)}</div>
    </div>`;
  }).join('');
}

function uiToggleChange(modId) {
  const vis = document.getElementById('uitog-vis-' + modId);
  const ena = document.getElementById('uitog-ena-' + modId);
  if (!ena) return;
  const isAI = modId === 'ai_assistant';
  const card = document.getElementById('uicard-' + modId);
  if (card) card.className = !ena.checked ? 'ui-mod-card disabled-card' : 'ui-mod-card';
  const s = { visible: vis ? (vis.type === 'hidden' ? true : vis.checked) : true, enabled: ena.checked };
  const badgeEl = document.getElementById('uibadge-' + modId);
  if (badgeEl) {
    if (isAI) {
      badgeEl.innerHTML = s.enabled
        ? '<span style="background:rgba(99,102,241,.12);color:#6366f1;font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid rgba(99,102,241,.25);font-weight:600">🤖 AI Enabled</span>'
        : '<span style="background:rgba(100,116,139,.12);color:var(--muted);font-size:.65rem;padding:2px 8px;border-radius:20px;border:1px solid var(--dim);font-weight:600">⛔ AI Disabled</span>';
    } else {
      badgeEl.innerHTML = _uiBadge(s);
    }
  }
}


// ── SIM Management ────────────────────────────────────────────
function rSimDash() {
  const sims = db.simCards || [];
  const kg = document.getElementById('sim-kg');
  if (kg) kg.innerHTML = [
    kpi('Total SIMs', sims.length, 'All issued SIM cards', 'var(--cyan)'),
    kpi('Branches', new Set(sims.map(s => s.branch).filter(Boolean)).size, 'Unique branches', 'var(--accent)'),
    kpi('Plans', new Set(sims.map(s => s.plan).filter(Boolean)).size, 'Unique plans', 'var(--purple)'),
    kpi('This Month', sims.filter(s => { const d = new Date(s.issuedate || s.ca); const n = new Date(); return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear(); }).length, 'SIMs issued', 'var(--green)')
  ].join('');
  const recent = sims.slice().sort((a, b) => b.ca - a.ca).slice(0, 10);
  const rtb = document.getElementById('sim-recent-tb');
  if (rtb) rtb.innerHTML = recent.length ? recent.map(s => `<tr><td>${s.custname || '—'}</td><td style="font-family:var(--mono);font-size:.75rem">${s.svcnum || '—'}</td><td style="font-family:var(--mono);font-size:.75rem">${s.simnum || '—'}</td><td>${s.plan || '—'}</td><td>${s.empname || '—'}</td><td>${s.branch || '—'}</td><td style="font-size:.73rem">${s.issuedate || '—'}</td></tr>`).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:20px">No SIM records yet</td></tr>';
  const branches = {}; sims.forEach(s => { if (s.branch) branches[s.branch] = (branches[s.branch] || 0) + 1; });
  const btb = document.getElementById('sim-branch-tb');
  if (btb) btb.innerHTML = Object.entries(branches).sort((a, b) => b[1] - a[1]).map(([b, c]) => `<tr><td>${b}</td><td><span class="badge binfo">${c}</span></td></tr>`).join('') || '<tr><td colspan="2" style="text-align:center;color:var(--muted);padding:12px">No data</td></tr>';
  const plans = {}; sims.forEach(s => { if (s.plan) plans[s.plan] = (plans[s.plan] || 0) + 1; });
  const ptb = document.getElementById('sim-plan-tb');
  if (ptb) ptb.innerHTML = Object.entries(plans).sort((a, b) => b[1] - a[1]).map(([p, c]) => `<tr><td>${p}</td><td><span class="badge bteal">${c}</span></td></tr>`).join('') || '<tr><td colspan="2" style="text-align:center;color:var(--muted);padding:12px">No data</td></tr>';
}
function rSimList(s, statusFilter) {
  const sims = db.simCards || [];
  let filtered;
  if (statusFilter === 'Active') {
    filtered = sims.filter(x => !['Parking', 'Terminated'].includes(x.status || 'Active'));
  } else if (statusFilter === 'All') {
    filtered = sims;
  } else if (statusFilter === 'Lost & Duplicate') {
    filtered = sims.filter(x => ['Lost', 'Duplicate'].includes(x.status));
  } else {
    filtered = sims.filter(x => (x.status || 'Active') === statusFilter);
  }
  const f = s ? filtered.filter(x => (x.custname + x.custid + x.svcnum + x.simnum + x.plan + x.empname + x.empid + x.branch + x.dept + x.srnum + x.qid + x.account + x.remarks).toLowerCase().includes(s)) : filtered;
  let tbId = 'sim-tb'; let cntId = 'sim-count';
  if (statusFilter === 'All') { tbId = 'simall-tb'; cntId = 'simall-count'; }
  else if (statusFilter === 'Parking') { tbId = 'simpark-tb'; cntId = 'simpark-count'; }
  else if (statusFilter === 'Terminated') { tbId = 'simterm-tb'; cntId = 'simterm-count'; }
  else if (statusFilter === 'Lost & Duplicate') { tbId = 'simlost-tb'; cntId = 'simlost-count'; }
  const el = document.getElementById(cntId); if (el) el.textContent = f.length;
  const tb = document.getElementById(tbId); if (!tb) return;
  tb.innerHTML = f.length ? f.slice().sort((a, b) => b.ca - a.ca).map(s => `<tr onclick="viewSim('${s.id}')" style="cursor:pointer">
    <td style="font-family:var(--mono);font-size:.73rem">${s.custid || '—'}</td>
    <td style="font-weight:500">${s.custname || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem">${s.svcnum || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem">${s.simnum || '—'}</td>
    <td>${s.plan ? `<span class="badge binfo">${s.plan}</span>` : '—'}</td>
    <td style="font-size:.72rem;color:var(--muted)">${s.addon || '—'}</td>
    <td>${s.empname || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem">${s.empid || '—'}</td>
    <td>${s.branch || '—'}</td>
    <td>${s.dept || '—'}</td>
    <td><span class="badge ${s.status === 'Active' ? 'bsuc' : s.status === 'Parking' ? 'bwarn' : s.status === 'Re issue' ? 'binfo' : s.status === 'Lost' ? 'berr' : s.status === 'Duplicate' ? 'bpurple' : 'berr'}">${s.status || 'Active'}</span></td>
    <td style="font-size:.73rem">${s.issuedate || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem">${s.srnum || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem">${s.qid || '—'}</td>
    <td style="font-size:.73rem">${s.account || '—'}</td>
    <td style="font-size:.72rem;color:var(--muted);max-width:140px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${s.remarks || ''}">${s.remarks || '—'}</td>
    <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editSim('${s.id}')" title="Edit">✏️</button><button class="btn bs bi" onclick="printSimAssign('${s.id}')" title="Print Assign Letter" style="background:#0ea5e9;color:#fff;border-color:#0ea5e9">📄</button>${s.status === 'Duplicate' ? `<button class="btn bs bi" onclick="printSimUtils('Duplicate Sim','${s.id}')" title="Print Duplicate SIM Letter" style="background:#8b5cf6;color:#fff;border-color:#8b5cf6">📑</button>` : ''}<button class="btn bd bs bi" onclick="delSim('${s.id}')" title="Delete">🗑️</button></div></td>
  </tr>`).join('') : `<tr><td colspan="17" style="text-align:center;color:var(--muted);padding:24px">No ${statusFilter} SIM cards found.</td></tr>`;
}
function simUpgStatusBadge(s) { if (s === 'Pending') return `<span class="badge blow">⏳ Pending</span>`; if (s === 'Approved') return `<span class="badge binfo">🔷 Approved</span>`; if (s === 'Completed') return `<span class="badge bok">✅ Completed</span>`; return `<span class="badge bout">❌ Cancelled</span>`; }
function rSimPlanUpgrade(s = '') {
  let ups = db.simPlanUpgrades || [];
  if (s) ups = ups.filter(u => Object.values(u).some(v => String(v).toLowerCase().includes(s)));
  const cnt = document.getElementById('simupg-count'); if (cnt) cnt.textContent = ups.length;
  const tb = document.getElementById('simupg-tb'); if (!tb) return;
  tb.innerHTML = ups.length ? ups.slice().sort((a, b) => b.ca - a.ca).map(u => `
    <tr onclick="viewSimUpg('${u.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${u.ref || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${u.svcnum || '—'}</td>
      <td>${u.custname || '—'}</td>
      <td>${u.empname || '—'}</td>
      <td style="font-size:.73rem">${u.branch || '—'}</td>
      <td style="font-size:.73rem">${u.curPlan || '—'}</td>
      <td style="font-size:.73rem;color:var(--cyan);font-weight:600">${u.newPlan || '—'}</td>
      <td style="font-size:.72rem;color:var(--muted)">${u.newAddon || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${u.upgDate || '—'}</td>
      <td>${simUpgStatusBadge(u.status)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editSimPlanUpgrade('${u.id}')" title="Edit">✏️</button><button class="btn bs bi" onclick="printSimUtils('Plan Upgrade','${u.id}')" title="Print Plan Upgrade Letter" style="background:#0ea5e9;color:#fff;border-color:#0ea5e9">📄</button><button class="btn bd bs bi" onclick="delSimPlanUpgrade('${u.id}')" title="Delete">🗑️</button></div></td>
    </tr>`).join('') : '<tr><td colspan="11" style="text-align:center;color:var(--muted);padding:24px">No plan upgrades found.</td></tr>';
}
function viewSim(id) {
  const s = (db.simCards || []).find(x => x.id === id); if (!s) return;
  openViewModal(s.custname || s.svcnum || 'SIM Details', '📱', [
    ['Customer ID', s.custid],
    ['Customer Name', s.custname],
    ['Service Number', s.svcnum],
    ['SIM Number', s.simnum],
    ['Plan', s.plan],
    ['Add-on Plans', s.addon],
    ['Employee Name', s.empname],
    ['Employee ID', s.empid],
    ['Branch', s.branch],
    ['Department', s.dept],
    ['Issue Date', s.issuedate],
    ['SR Number', s.srnum],
    ['QID', s.qid],
    ['Account', s.account],
    ['Status', s.status],
    ['Remarks', s.remarks],
  ]);
}

// ── Osiris view popups ────────────────────────────────────────
function viewItem(id) {
  const i = (db.items || []).find(x => x.id === id); if (!i) return;
  openViewModal(i.name, '📦', [
    ['Name', i.name], ['SKU', i.sku], ['Category', i.category], ['Quantity', i.qty + ' ' + (i.unit || '')],
    ['Min Qty', i.min], ['Unit', i.unit], ['Cost (QAR)', (+i.cost || 0).toFixed(2)],
    ['Supplier', i.supName], ['Notes', i.notes],
  ]);
}
function viewSupplier(id) {
  const s = (db.suppliers || []).find(x => x.id === id); if (!s) return;
  openViewModal(s.name, '🏭', [
    ['Name', s.name], ['Contact', s.con], ['Email', s.email], ['Phone', s.phone],
    ['Category', s.cat], ['Lead Days', s.lead],
  ]);
}
function viewRequest(id) {
  const r = (db.requests || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.iname, '📋', [
    ['Item', r.iname], ['Quantity', r.qty], ['Priority', r.pri], ['Due Date', r.due],
    ['Requester', r.req], ['Status', r.status], ['Resolved By', r.rby], ['Notes', r.notes],
  ]);
}
function viewMovement(id) {
  const m = (db.movements || []).find(x => x.id === id); if (!m) return;
  openViewModal(m.iname, '🔁', [
    ['Item', m.iname], ['Type', m.type], ['Quantity', m.qty], ['Reference', m.ref],
    ['User', m.user], ['Role', m.role], ['Notes', m.notes],
  ]);
}

// ── AssetCare view popups ───────────────────────────────────────
function viewAsset(id) {
  const a = (db.assets || []).find(x => x.id === id); if (!a) return;
  openViewModal(a.name, '🖥️', [
    ['Name', a.name], ['Asset Tag', a.tag], ['Category', a.cat], ['Type', a.atype],
    ['Brand', a.brand], ['Model', a.model], ['Serial No', a.serial], ['Location', a.loc],
    ['Department', a.dept], ['Assigned To', a.asgn], ['Status', a.status],
    ['Purchase Date', a.pdate], ['Purchase Cost (QAR)', (+a.pcost || 0).toFixed(2)],
    ['Warranty Expiry', a.warr], ['Next Service', a.nsvc], ['Notes', a.notes],
  ]);
}
function viewSvc(id) {
  const r = (db.svcRecs || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.aname, '🔧', [
    ['Ref No', r.ref], ['Asset', r.aname], ['Asset Tag', r.atag], ['Service Type', r.stype],
    ['Priority', r.pri], ['Status', r.status], ['Scheduled', r.sched], ['Started', r.start],
    ['Completed', r.end], ['Next Service', r.nsvc], ['Technician', r.tech], ['Reported By', r.rep],
    ['Approved By', r.appr], ['Problem', r.prob], ['Work Done', r.work], ['Parts Used', r.parts],
    ['Labour Cost (QAR)', (+r.lab || 0).toFixed(2)], ['Parts Cost (QAR)', (+r.pco || 0).toFixed(2)],
    ['Total Cost (QAR)', (+r.tot || 0).toFixed(2)], ['Downtime (h)', r.dwn], ['SLA Hours', r.sla],
    ['SLA Breached', r.slabr ? 'Yes' : 'No'], ['Notes', r.notes],
  ]);
}

// ── KeyVault view popups ────────────────────────────────────────
function viewKey(id) {
  const k = (db.softwareKeys || []).find(x => x.id === id); if (!k) return;
  openViewModal(k.name, '🔑', [
    ['Software', k.name], ['Version', k.ver], ['License Key', k.key], ['Category', k.cat],
    ['Machine', k.mach], ['User', k.user], ['Purchase Date', k.pdate], ['Expiry Date', k.edate],
    ['Purchase Location', k.ploc], ['Supplier', k.sup], ['Status', k.status], ['Notes', k.notes],
  ]);
}
function viewApp(id) {
  const a = (db.softwareApps || []).find(x => x.id === id); if (!a) return;
  openViewModal(a.name, '💠', [
    ['Name', a.name], ['Publisher', a.pub], ['Category', a.cat], ['Website', a.web], ['Notes', a.notes],
  ]);
}
function viewUrlCred(id) {
  const u = (db.urlCreds || []).find(x => x.id === id); if (!u) return;
  openViewModal(u.website || u.url, '🔗', [
    ['URL', u.url], ['Website', u.website], ['Company', u.company], ['Server', u.server],
    ['Link-up Date', u.linkUpDate], ['Status', u.status], ['Remarks', u.remarks], ['Created By', u.by],
  ]);
}
function viewAppLicense(id) {
  const a = (db.appLicenses || []).find(x => x.id === id); if (!a) return;
  openViewModal(a.name, '🪪', [
    ['App Name', a.name], ['Location', a.loc], ['Branch', a.branch], ['Department', a.dept],
    ['Base URL', a.baseUrl], ['Bundle ID', a.bundleId], ['License Key', a.key],
    ['Update Date', a.upDate], ['Expiry Date', a.expDate], ['Created By', a.by],
  ]);
}

// ── Quotations / Purchase view popups ───────────────────────────
function viewQuote(id) {
  const q = (db.quotations || []).find(x => x.id === id); if (!q) return;
  const sm = Object.fromEntries((db.suppliers || []).map(x => [x.id, x.name]));
  openViewModal(q.qnum, '📝', [
    ['Quote Number', q.qnum], ['Supplier', sm[q.sup] || q.sup], ['Quote Date', q.qdate],
    ['Subject', q.subj], ['Location', q.loc], ['PO Number', q.ponum], ['PO Created Date', q.podate],
    ['PO Status', q.postat], ['Approval Pending From', q.appr], ['Approval Position', q.apos],
    ['Approval Branch', q.abr], ['Approval Dept', q.adept], ['Finance Doc Status', q.fdoc],
    ['Supplier Status', q.sup_stat], ['Notes', q.notes],
  ]);
}
function viewApprover(id) {
  const u = (db.quoteApprovers || []).find(x => x.id === id); if (!u) return;
  openViewModal(u.name, '👤', [
    ['Name', u.name], ['Position', u.position], ['Email', u.email], ['Branch', u.branch], ['Department', u.department],
  ]);
}
function viewPR(id) {
  const p = (db.purchaseReqs || []).find(x => x.id === id); if (!p) return;
  openViewModal(p.prn, '🧾', [
    ['PR Number', p.prn], ['Request Date', p.rdate], ['Requested By', p.rby], ['Department', p.dept],
    ['Item Description', p.desc], ['Category', p.cat], ['Quantity', p.qty],
    ['Estimated Cost (QAR)', (+p.cost || 0).toFixed(2)], ['Supplier', p.sup], ['Priority', p.pri],
    ['Status', p.status], ['Approved By', p.apby], ['Approval Date', p.apdate], ['PO Number', p.po],
    ['Expected Delivery', p.edel], ['Received Date', p.rdel], ['Notes', p.notes],
  ]);
}

// ── Telecom view popups ─────────────────────────────────────────
function viewSimUpg(id) {
  const u = (db.simPlanUpgrades || []).find(x => x.id === id); if (!u) return;
  openViewModal(u.ref, '⬆️', [
    ['Ref', u.ref], ['Service Number', u.svcnum], ['Customer', u.custname], ['Employee', u.empname],
    ['Employee ID', u.empid], ['Branch', u.branch], ['Department', u.dept], ['Current Plan', u.curPlan],
    ['Current Add-on', u.curAddon], ['New Plan', u.newPlan], ['New Add-on', u.newAddon],
    ['Upgrade Date', u.upgDate], ['Status', u.status], ['Remarks', u.remarks], ['Created By', u.by],
  ]);
}
function viewRoaming(id) {
  const r = (db.roamingActivations || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.emp || r.svcnum, '🌍', [
    ['Request Date', r.reqdate], ['Customer Number', r.custnum], ['Service Number', r.svcnum],
    ['Plan', r.plan], ['Employee', r.emp], ['Employee Code', r.empcode], ['Travel Start', r.tstart],
    ['Travel End', r.tend], ['Location', r.loc], ['Nationality', r.nat], ['Roaming Pack', r.pack],
    ['Branch', r.branch], ['Division', r.div], ['SR Number', r.srnum], ['Remarks', r.remarks], ['Created By', r.by],
  ]);
}
function viewBB(id) {
  const b = (db.bbConns || []).find(x => x.id === id); if (!b) return;
  openViewModal(b.provider, '🌐', [
    ['Ref', b.ref], ['Provider', b.provider], ['Account', b.account], ['Service Number', b.svcnum],
    ['Type', b.ctype], ['Plan', b.plan], ['Down (Mbps)', b.bdown], ['Up (Mbps)', b.bup], ['IP', b.ip],
    ['IP Type', b.iptype], ['Location', b.location], ['Branch', b.branch], ['Department', b.dept],
    ['Assigned To', b.asgn], ['ISP Contact', b.ispname], ['ISP Phone', b.ispphone],
    ['Monthly Cost (QAR)', (+b.cost || 0).toFixed(2)], ['Contract Start', b.cstart], ['Contract End', b.cend],
    ['Installation Date', b.instdate], ['Router Make', b.rmake], ['Router Model', b.rmodel],
    ['Router Serial', b.rserial], ['Status', b.status], ['Notes', b.notes],
  ]);
}
function viewBBUpg(id) {
  const b = (db.bbUpgrades || []).find(x => x.id === id); if (!b) return;
  openViewModal(b.ref, '⬆️', [
    ['Ref', b.ref], ['Provider', b.provider], ['Account', b.account], ['Service Number', b.svcnum],
    ['Type', b.ctype], ['Current Plan', b.curPlan], ['Upgrade Plan', b.upgPlan], ['Down (Mbps)', b.bdown],
    ['Location', b.location], ['Branch', b.branch], ['Department', b.dept], ['Assigned To', b.asgn],
    ['ISP Contact', b.ispname], ['ISP Phone', b.ispphone], ['Monthly Cost (QAR)', (+b.cost || 0).toFixed(2)],
    ['Contract Start', b.cstart], ['Activation Date', b.actDate], ['Router Make', b.rmake],
    ['Router Model', b.rmodel], ['Router Serial', b.rserial], ['Status', b.status], ['Notes', b.notes],
  ]);
}

// ── Renewals view popups ────────────────────────────────────────
function viewRenewal(id) {
  const r = (db.renewals || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.name, '🔄', [
    ['License Name', r.name], ['License Type', r.ltype], ['Vendor', r.vendor], ['Assigned To', r.asgn],
    ['Department', r.dept], ['Branch', r.branch], ['Cost', (+r.cost || 0).toFixed(2) + ' ' + (r.currency || '')],
    ['Start Date', r.sdate], ['Due Date', r.ddate], ['Reminder Days', r.reminder], ['Status', r.status],
    ['Notes', r.notes], ['Created By', r.by],
  ]);
}
function viewSpecialRenewal(id) {
  const r = (db.specialRenewals || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.vehicle, '🚗', [
    ['Vehicle', r.vehicle], ['GPS ID', r.gps_id], ['SIM Number', r.sim_number], ['Connection', r.connection],
    ['Department', r.department], ['Number', r.number], ['Reference', r.reference], ['Status', r.status],
    ['Amount', r.amount], ['Activated Date', r.activated_date], ['Renewal Date', r.remaining_renewal_date],
    ['Notes', r.notes],
  ]);
}

// ── Work Orders view popups ─────────────────────────────────────
function viewWO(id) {
  const w = (db.workOrders || []).find(x => x.id === id); if (!w) return;
  openViewModal(w.ref || w.work, '🛠️', [
    ['Ref', w.ref], ['Work Description', w.work], ['Assigned To', w.asgn], ['Approvals', w.appr],
    ['Permits', w.permits], ['Quote Ref', w.quote], ['Contact Name', w.cname], ['Contact Number', w.cnum],
    ['Contact Email', w.cmail], ['Status', w.status], ['Assigned Date', w.adate], ['Due Date', w.ddue],
    ['Scheduled', w.sched], ['Notes', w.notes], ['Created By', w.by],
  ]);
}
function viewPermit(id) {
  const w = (db.workPermits || []).find(x => x.id === id); if (!w) return;
  openViewModal(w.pno, '📜', [
    ['Permit No', w.pno], ['Type', w.ptype], ['Location', w.loc], ['Description', w.desc],
    ['Issued To', w.issuedTo], ['Department', w.dept], ['Valid From', w.vfrom], ['Valid To', w.vto],
    ['Status', w.status], ['Work Status', w.wstatus], ['Safety Requirements', w.safety],
    ['Approved By', w.appr], ['Issued By', w.issby], ['Notes', w.notes], ['Created By', w.by],
  ]);
}
function viewFollowup(id) {
  const w = (db.workFollowUps || []).find(x => x.id === id); if (!w) return;
  openViewModal(w.funo, '📌', [
    ['Followup No', w.funo], ['Description', w.desc], ['Followup Date', w.fudate], ['Due Date', w.due],
    ['Assigned To', w.asgn], ['Contact Name', w.cname], ['Contact Number', w.cnum], ['Status', w.status],
    ['Notes', w.notes], ['Created By', w.by],
  ]);
}

// ── Devices view popups ─────────────────────────────────────────
function viewDevice(id) {
  const d = (db.devices || []).find(x => x.id === id); if (!d) return;
  openViewModal(d.name, '💻', [
    ['Name', d.name], ['Type', d.type], ['Serial No', d.serial], ['IP Address', d.ip],
    ['MAC Address', d.mac], ['Asset Code', d.asset], ['Assigned Date', d.date], ['OS', d.os],
    ['Status', d.status], ['Assigned To', d.asgn], ['Department', d.dept], ['Location', d.loc],
    ['Notes', d.notes], ['Remarks', d.remarks], ['Comments', d.comments], ['Marked', d.marked ? 'Yes' : 'No'],
  ]);
}
function viewRemote(id) {
  const r = (db.remoteAccess || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.pc || r.company, '🖧', [
    ['Company', r.company], ['Location', r.loc], ['PC Name', r.pc], ['User', r.user],
    ['AnyDesk ID', r.anydesk], ['VNC ID', r.vnc], ['TeamViewer ID', r.tv], ['RustDesk ID', r.rd],
    ['Credentials', r.cred], ['Remarks', r.remarks], ['Last Updated', r.lupdate], ['Created By', r.by],
  ]);
}

// ── Support view popups ─────────────────────────────────────────
function viewTicket(id) {
  const t = (db.supportTickets || []).find(x => x.id === id); if (!t) return;
  openViewModal(t.sub, '🎫', [
    ['Ticket No', t.tno], ['Subject', t.sub], ['Description', t.desc], ['Category', t.cat],
    ['Priority', t.pri], ['Status', t.status], ['Requested By', t.req], ['Assigned To', t.asgn],
    ['Location', t.loc], ['Department', t.dept], ['Contact', t.contact], ['Resolution Notes', t.res_notes],
    ['Resolved At', t.res_at], ['Requested Through', t.reqThrough], ['Created By', t.by],
  ]);
}
function viewReminder(id) {
  const r = (db.supReminders || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.title, '⏰', [
    ['Title', r.title], ['Notes', r.notes], ['Remind At', r.remindAt], ['Remind Time', r.remindTime],
    ['Priority', r.priority], ['Ticket Ref', r.ticketRef], ['Assigned To', r.asgn],
    ['Done', r.done ? 'Yes' : 'No'], ['Created By', r.by],
  ]);
}

// ── Tasks view popups ───────────────────────────────────────────
function viewTask(id) {
  const t = (db.tasks || []).find(x => x.id === id); if (!t) return;
  openViewModal(t.title, '✅', [
    ['Title', t.title], ['Description', t.desc], ['Type', t.ttype], ['Priority', t.pri],
    ['Status', t.status], ['Assigned To', t.asgn], ['Department', t.dept], ['Due Date', t.due],
    ['Completed At', t.comp], ['Repeat Type', t.rtype], ['Repeat Days', t.rdays],
    ['Notes', t.notes], ['Remarks', t.remarks], ['Created By', t.by],
  ]);
}

// ── Misc / Archive view popups ──────────────────────────────────
function viewMisc(id) {
  const m = (db.miscItems || []).find(x => x.id === id); if (!m) return;
  openViewModal(m.title, '📦', [
    ['Title', m.title], ['Category', m.cat], ['Description', m.desc], ['Priority', m.pri],
    ['Status', m.status], ['Created By', m.by],
  ]);
}
function viewCard(id) {
  const c = (db.cards || []).find(x => x.id === id); if (!c) return;
  openViewModal(c.holder, '💳', [
    ['Card Holder', c.holder], ['Card Type', c.ctype], ['Last 4', c.last4], ['Bank', c.bank],
    ['Expiry', (c.expM || '—') + ' / ' + (c.expY || '—')], ['Credit Limit', (+c.limit || 0).toFixed(2)],
    ['Department', c.dept], ['Assigned To', c.asgn], ['Status', c.status], ['Notes', c.notes], ['Created By', c.by],
  ]);
}
function viewCardPurchase(id) {
  const c = (db.cardPurchases || []).find(x => x.id === id); if (!c) return;
  openViewModal(c.vendor, '🛒', [
    ['SL No', c.slno], ['Vendor', c.vendor], ['Department', c.dept], ['Division', c.div],
    ['Invoice Date', c.invDate], ['Invoice No', c.invNo], ['Currency', c.cur],
    ['Amount (QAR)', (+c.amtQar || 0).toFixed(2)], ['Amount (USD)', (+c.amtUsd || 0).toFixed(2)],
    ['Notes', c.notes], ['Created By', c.by],
  ]);
}
function viewFollowCheck(id) {
  const f = (db.miscFollowCheck || []).find(x => x.id === id); if (!f) return;
  openViewModal(f.title, '📌', [
    ['FC No', f.fcno], ['Title', f.title], ['Description', f.desc], ['Assigned To', f.asgn],
    ['Followup Date', f.fudate], ['Due Date', f.due], ['Priority', f.pri], ['Status', f.status],
    ['Notes', f.notes], ['Created By', f.by],
  ]);
}
function viewDismantle(id) {
  const d = (db.dismantlingItems || []).find(x => x.id === id); if (!d) return;
  openViewModal(d.name, '📦', [
    ['Item Name', d.name], ['Category', d.cat], ['Description', d.desc], ['Condition', d.cond],
    ['Location', d.loc], ['Assigned To', d.asgn], ['Dismantle Date', d.ddate], ['Reason', d.reason],
    ['Status', d.status], ['Barcode', d.barcode], ['Serial No', d.serial], ['Asset Code', d.assetCode],
    ['MFD', d.mfd], ['Notes', d.notes], ['Created By', d.by],
  ]);
}
function viewTape(id) {
  const t = (db.tapeDrives || []).find(x => x.id === id); if (!t) return;
  openViewModal(t.label, '📼', [
    ['Label', t.label], ['Tape Type', t.ttype], ['Capacity', t.cap], ['Serial No', t.serial],
    ['Asset Code', t.assetCode], ['Barcode', t.barcode], ['Manufacturer', t.mfr], ['Location', t.loc],
    ['Assigned To', t.asgn], ['Status', t.status], ['Condition', t.cond], ['Notes', t.notes], ['Created By', t.by],
  ]);
}
function viewHardDisk(id) {
  const h = (db.hardDisks || []).find(x => x.id === id); if (!h) return;
  openViewModal(h.label, '💾', [
    ['Label', h.label], ['Disk Type', h.dtype], ['Capacity', h.cap], ['Interface', h.iface],
    ['Serial No', h.serial], ['Asset Code', h.assetCode], ['Barcode', h.barcode], ['Manufacturer', h.mfr],
    ['Location', h.loc], ['Assigned To', h.asgn], ['Status', h.status], ['Condition', h.cond],
    ['Notes', h.notes], ['Created By', h.by],
  ]);
}

// ── Asset Handovers view popup ──────────────────────────────────
function viewHandover(id) {
  const h = (db.assetHandovers || []).find(x => x.id === id); if (!h) return;
  openViewModal(h.empname, '📤', [
    ['Handover No', h.hno], ['Employee', h.empname], ['Employee Code', h.empcode], ['Division', h.division],
    ['Branch', h.branch], ['Asset Transfer No', h.transfer], ['Request Ref', h.reqref],
    ['Handover Date', h.hdate], ['Handover By', h.by], ['Items Count', (h.items || []).length],
    ['Remarks', h.remarks],
  ]);
}

// ── Asset Returns view popup ─────────────────────────────────
function viewReturn(id) {
  const r = (db.assetReturns || []).find(x => x.id === id); if (!r) return;
  openViewModal(r.empname, '📥', [
    ['Return No', r.rno], ['Employee', r.empname], ['Employee Code', r.empcode], ['Division', r.division],
    ['Branch', r.branch], ['Original Handover Ref', r.handoverRef],
    ['Return Date', r.rdate], ['Received By', r.receivedBy], ['Items Count', (r.items || []).length],
    ['Remarks', r.remarks],
  ]);
}

// ── PROJECTS ─────────────────────────────────────────────────────
function projPriBadge(p) {
  if (p === 'critical') return '<span class="badge bout">🔴 Critical</span>';
  if (p === 'high') return '<span class="badge blow">🟠 High</span>';
  if (p === 'medium') return '<span class="badge binfo">🔵 Medium</span>';
  return '<span class="badge bg">🟢 Low</span>';
}
function projStatusBadge(s) {
  if (s === 'On Going') return '<span class="badge binfo">🔄 On Going</span>';
  if (s === 'Completed') return '<span class="badge bok">✅ Completed</span>';
  return '<span class="badge blow">📝 On Paper</span>';
}
function rProjDash() {
  const projs = db.projects || [];
  const onPaper = projs.filter(p => p.status === 'On Paper').length;
  const onGoing = projs.filter(p => p.status === 'On Going').length;
  const completed = projs.filter(p => p.status === 'Completed').length;
  const totalBudget = projs.reduce((s, p) => s + (p.budget || 0), 0);
  const kg = document.getElementById('proj-kg');
  if (kg) kg.innerHTML =
    kpi('Total Projects', projs.length, 'all time', '#0ea5e9') +
    kpi('On Paper', onPaper, 'planning stage', '#f59e0b') +
    kpi('On Going', onGoing, 'in progress', '#3b82f6') +
    kpi('Completed', completed, 'delivered', '#22c55e');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const overdue = projs.filter(p => p.status !== 'Completed' && p.due && new Date(p.due) < today);
  const ow = document.getElementById('proj-overdue-wrap');
  if (ow) {
    if (overdue.length) {
      ow.style.display = 'block';
      document.getElementById('proj-overdue-c').textContent = overdue.length;
      document.getElementById('proj-overdue-tb').innerHTML = overdue.map(p => `<tr onclick="viewProject('${p.id}')" style="cursor:pointer;background:rgba(239,68,68,.04)"><td style="font-family:var(--mono);font-weight:600">${p.ref}</td><td>${p.name}</td><td>${p.client || '—'}</td><td style="font-family:var(--mono)">${p.due}</td><td>${projStatusBadge(p.status)}</td></tr>`).join('');
    } else ow.style.display = 'none';
  }
  const recent = [...projs].sort((a, b) => b.ca - a.ca).slice(0, 8);
  const rtb = document.getElementById('proj-recent-tb');
  if (rtb) rtb.innerHTML = recent.length ? recent.map(p => `<tr onclick="viewProject('${p.id}')" style="cursor:pointer"><td style="font-family:var(--mono);font-size:.73rem">${p.ref}</td><td><strong>${p.name}</strong></td><td>${p.client || '—'}</td><td>${projPriBadge(p.pri)}</td><td>${projStatusBadge(p.status)}</td></tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:26px;color:var(--muted)">No projects yet</td></tr>';
}
function rProjList(status, s = '') {
  let projs = (db.projects || []).filter(p => p.status === status);
  if (s) { const q = s.toLowerCase(); projs = projs.filter(p => (p.name + p.ref + (p.client || '') + (p.asgn || '') + (p.dept || '')).toLowerCase().includes(q)); }
  projs.sort((a, b) => b.ca - a.ca);
  const tbId = status === 'On Paper' ? 'projpaper-tb' : status === 'On Going' ? 'projongoing-tb' : 'projcompleted-tb';
  const cntId = status === 'On Paper' ? 'projpaper-count' : status === 'On Going' ? 'projongoing-count' : 'projcompleted-count';
  const cnt = document.getElementById(cntId); if (cnt) cnt.textContent = projs.length;
  const tb = document.getElementById(tbId); if (!tb) return;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  tb.innerHTML = projs.length ? projs.map(p => {
    const overdue = p.status !== 'Completed' && p.due && new Date(p.due) < today;
    return `<tr onclick="viewProject('${p.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.72rem;font-weight:600">${p.ref}</td>
      <td style="max-width:200px"><strong>${p.name}</strong>${p.desc ? `<div style="font-size:.65rem;color:var(--muted)">${p.desc.slice(0, 60)}${p.desc.length > 60 ? '…' : ''}</div>` : ''}</td>
      <td style="font-size:.75rem">${p.client || '—'}</td>
      <td style="font-size:.73rem">${p.asgn || '—'}${p.dept ? `<div style="font-size:.63rem;color:var(--muted)">${p.dept}</div>` : ''}</td>
      <td>${projPriBadge(p.pri)}</td>
      <td style="font-family:var(--mono);font-size:.72rem">${p.sdate || '—'}</td>
      <td style="font-family:var(--mono);font-size:.72rem;${overdue ? 'color:var(--red);font-weight:700' : ''}">${p.due || '—'}${overdue ? ' ⚠️' : ''}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${p.budget ? 'QAR ' + p.budget.toLocaleString() : '—'}</td>
      <td>${projStatusBadge(p.status)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bg bs bi" onclick="editProject('${p.id}')" title="Edit">✏️</button>
        <button class="btn bd bs bi" onclick="delProject('${p.id}')" title="Delete">🗑️</button>
      </div></td>
    </tr>`;
  }).join('') : `<tr><td colspan="10" style="text-align:center;padding:40px;color:var(--muted)">No ${status} projects found</td></tr>`;
}
const PROJ_KANBAN_COLS = [
  { status: 'On Paper', id: 'projkanban-paper' },
  { status: 'On Going', id: 'projkanban-ongoing' },
  { status: 'Completed', id: 'projkanban-completed' },
];
function rProjKanban(s = '') {
  let projs = db.projects || [];
  if (s) { const q = s.toLowerCase(); projs = projs.filter(p => (p.name + p.ref + (p.client || '') + (p.asgn || '')).toLowerCase().includes(q)); }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  PROJ_KANBAN_COLS.forEach(col => {
    const items = projs.filter(p => p.status === col.status).sort((a, b) => b.ca - a.ca);
    const cntEl = document.getElementById(col.id + '-count'); if (cntEl) cntEl.textContent = items.length;
    const body = document.getElementById(col.id); if (!body) return;
    body.innerHTML = items.length ? items.map(p => {
      const overdue = p.status !== 'Completed' && p.due && new Date(p.due) < today;
      const needsFollowup = p.status !== 'Completed';
      const allFus = needsFollowup ? projFollowupsFor(p.id).slice().sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return (a.fdate + (a.ftime || '00:00')).localeCompare(b.fdate + (b.ftime || '00:00'));
      }) : [];
      return `<div class="kanban-card" draggable="true" ondragstart="projDragStart(event,'${p.id}')" onclick="viewProject('${p.id}')">
        <div class="kanban-card-ref">${p.ref}</div>
        <div class="kanban-card-title">${p.name}</div>
        ${p.client ? `<div class="kanban-card-client">🏢 ${p.client}</div>` : ''}
        <div class="kanban-card-meta">${projPriBadge(p.pri)}${p.due ? `<span class="kanban-card-due" style="${overdue ? 'color:var(--red);font-weight:700' : ''}">${overdue ? '⚠️ ' : ''}${p.due}</span>` : ''}</div>
        ${p.asgn ? `<div class="kanban-card-assignee">👤 ${p.asgn}</div>` : ''}
        ${needsFollowup ? `<div class="kanban-card-followup" onclick="event.stopPropagation()">
          ${allFus.length ? `<div class="kanban-fu-list">${allFus.map(f => {
            const fuOverdue = !f.done && new Date(f.fdate) < today;
            return `<div class="kanban-fu-item ${fuOverdue ? 'kanban-fu-overdue' : ''} ${f.done ? 'kanban-fu-done' : ''}" onclick="editProjFollowup('${f.id}')" title="${esc(f.notes)}">
                 <div class="kanban-fu-date">${f.done ? '✅' : '📌'} ${f.fdate}${f.ftime ? ' ' + f.ftime : ''}${f.asgn ? ' · ' + esc(f.asgn) : ''}</div>
                 <div class="kanban-fu-note">${esc(f.notes)}</div>
               </div>`;
          }).join('')}</div>` : ''}
          <button class="kanban-fu-add" onclick="openAddProjFollowup('${p.id}')" title="Add Follow Up">${allFus.length ? '+ Add Another Follow Up' : '📌+ Add Follow Up'}</button>
        </div>` : ''}
      </div>`;
    }).join('') : '<div class="kanban-empty">No projects</div>';
  });
}
function projDragStart(e, id) { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; }
function projDragOver(e) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add('kanban-dragover'); }
function projDragLeave(e) { e.currentTarget.classList.remove('kanban-dragover'); }
async function projDrop(e, status) {
  e.preventDefault();
  e.currentTarget.classList.remove('kanban-dragover');
  const id = e.dataTransfer.getData('text/plain');
  await projMoveStatus(id, status);
}
async function projMoveStatus(id, newStatus) {
  const p = (db.projects || []).find(x => x.id === id);
  if (!p || p.status === newStatus) return;
  try {
    await api('PUT', `/api/projects/${id}`, {
      name: p.name, description: p.desc, client: p.client, department: p.dept, branch: p.branch,
      assigned_to: p.asgn, priority: p.pri, status: newStatus, start_date: p.sdate, due_date: p.due,
      completed_date: newStatus === 'Completed' ? (p.cdate || new Date().toISOString().split('T')[0]) : p.cdate,
      budget: p.budget, notes: p.notes, created_by: p.by
    });
    await loadAll(); toast(`Project moved to ${newStatus}`, 'success'); render();
  } catch (e) { toast(e.message, 'error'); }
}
function viewProject(id) {
  const p = (db.projects || []).find(x => x.id === id); if (!p) return;
  const fields = [
    ['Ref', p.ref], ['Name', p.name], ['Description', p.desc], ['Client', p.client],
    ['Department', p.dept], ['Branch', p.branch], ['Assigned To', p.asgn], ['Priority', p.pri],
    ['Status', p.status], ['Start Date', p.sdate], ['Due Date', p.due], ['Completed Date', p.cdate],
    ['Budget (QAR)', (p.budget || 0).toFixed(2)], ['Notes', p.notes], ['Created By', p.by],
  ];
  const fus = projFollowupsFor(id).slice().sort((a, b) => (a.fdate + (a.ftime || '00:00')).localeCompare(b.fdate + (b.ftime || '00:00')));
  fus.forEach((f, i) => {
    fields.push([`Follow Up ${i + 1}`, `${f.fdate}${f.ftime ? ' ' + f.ftime : ''} — ${f.notes}${f.asgn ? ' (' + f.asgn + ')' : ''} [${f.done ? 'Done' : 'Pending'}]`]);
  });
  openViewModal(p.name, '🚀', fields);
}
let eProjId = null;
function openAddProject() {
  eProjId = null;
  document.getElementById('proj-modal-title').textContent = 'Add Project';
  ['proj-name', 'proj-desc', 'proj-client', 'proj-dept', 'proj-branch', 'proj-asgn', 'proj-budget', 'proj-notes'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('proj-pri').value = 'medium';
  document.getElementById('proj-status').value = 'On Paper';
  document.getElementById('proj-sdate').value = new Date().toISOString().split('T')[0];
  document.getElementById('proj-due').value = '';
  document.getElementById('proj-cdate').value = '';
  oM('m-project');
}
function editProject(id) {
  const p = (db.projects || []).find(x => x.id === id); if (!p) return;
  eProjId = id;
  document.getElementById('proj-modal-title').textContent = 'Edit Project: ' + p.ref;
  document.getElementById('proj-name').value = p.name;
  document.getElementById('proj-desc').value = p.desc;
  document.getElementById('proj-client').value = p.client;
  document.getElementById('proj-dept').value = p.dept;
  document.getElementById('proj-branch').value = p.branch;
  document.getElementById('proj-asgn').value = p.asgn;
  document.getElementById('proj-pri').value = p.pri;
  document.getElementById('proj-status').value = p.status;
  document.getElementById('proj-sdate').value = p.sdate;
  document.getElementById('proj-due').value = p.due;
  document.getElementById('proj-cdate').value = p.cdate;
  document.getElementById('proj-budget').value = p.budget;
  document.getElementById('proj-notes').value = p.notes;
  oM('m-project');
}
async function saveProject() {
  const name = document.getElementById('proj-name').value.trim();
  if (!name) return toast('Project name is required', 'error');
  const payload = {
    name,
    description: document.getElementById('proj-desc').value.trim() || null,
    client: document.getElementById('proj-client').value.trim() || null,
    department: document.getElementById('proj-dept').value.trim() || null,
    branch: document.getElementById('proj-branch').value.trim() || null,
    assigned_to: document.getElementById('proj-asgn').value.trim() || null,
    priority: document.getElementById('proj-pri').value,
    status: document.getElementById('proj-status').value,
    start_date: document.getElementById('proj-sdate').value || null,
    due_date: document.getElementById('proj-due').value || null,
    completed_date: document.getElementById('proj-cdate').value || null,
    budget: parseFloat(document.getElementById('proj-budget').value) || 0,
    notes: document.getElementById('proj-notes').value.trim() || null,
    created_by: cu ? cu.name : 'System'
  };
  try {
    if (eProjId) await api('PUT', `/api/projects/${eProjId}`, payload);
    else await api('POST', '/api/projects', payload);
    cM('m-project'); await loadAll(); toast(eProjId ? 'Project updated' : 'Project added', 'success'); render();
  } catch (e) { toast(e.message || 'Error saving project', 'error'); }
}
async function delProject(id) {
  const p = (db.projects || []).find(x => x.id === id);
  if (!p || !confirm(`Delete project "${p.ref} — ${p.name}"?`)) return;
  try { await api('DELETE', `/api/projects/${id}`, { user_name: cu.name }); await loadAll(); toast('Project deleted', 'success'); render(); }
  catch (e) { toast(e.message, 'error'); }
}

// ── Project Follow-Ups ──────────────────────────────────────────
function projFollowupsFor(projectId) {
  return (db.projectFollowups || []).filter(f => f.pid === projectId);
}
let eProjFuId = null, curProjFuPid = null;
function openAddProjFollowup(projectId) {
  eProjFuId = null; curProjFuPid = projectId;
  const p = (db.projects || []).find(x => x.id === projectId);
  document.getElementById('projfu-modal-title').textContent = 'Add Follow Up' + (p ? ' — ' + p.name : '');
  document.getElementById('projfu-notes').value = '';
  document.getElementById('projfu-asgn').value = '';
  document.getElementById('projfu-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('projfu-time').value = '';
  document.getElementById('projfu-done').checked = false;
  oM('m-projfollowup');
}
function editProjFollowup(id) {
  const f = (db.projectFollowups || []).find(x => x.id === id); if (!f) return;
  eProjFuId = id; curProjFuPid = f.pid;
  const p = (db.projects || []).find(x => x.id === f.pid);
  document.getElementById('projfu-modal-title').textContent = 'Edit Follow Up' + (p ? ' — ' + p.name : '');
  document.getElementById('projfu-notes').value = f.notes;
  document.getElementById('projfu-asgn').value = f.asgn;
  document.getElementById('projfu-date').value = f.fdate;
  document.getElementById('projfu-time').value = f.ftime;
  document.getElementById('projfu-done').checked = f.done;
  oM('m-projfollowup');
}
async function saveProjFollowup() {
  const notes = document.getElementById('projfu-notes').value.trim();
  const followup_date = document.getElementById('projfu-date').value;
  if (!notes) return toast('Follow up notes are required', 'error');
  if (!followup_date) return toast('Follow up date is required', 'error');
  const payload = {
    project_id: curProjFuPid,
    notes,
    followup_date,
    followup_time: document.getElementById('projfu-time').value || null,
    assigned_to: document.getElementById('projfu-asgn').value.trim() || null,
    is_done: document.getElementById('projfu-done').checked,
    created_by: cu ? cu.name : 'System'
  };
  try {
    if (eProjFuId) await api('PUT', `/api/project-followups/${eProjFuId}`, payload);
    else await api('POST', '/api/project-followups', payload);
    cM('m-projfollowup'); await loadAll(); toast(eProjFuId ? 'Follow up updated' : 'Follow up added', 'success'); render();
  } catch (e) { toast(e.message || 'Error saving follow up', 'error'); }
}
async function delProjFollowup(id) {
  if (!confirm('Delete this follow up?')) return;
  try { await api('DELETE', `/api/project-followups/${id}`); await loadAll(); toast('Follow up deleted', 'success'); render(); }
  catch (e) { toast(e.message, 'error'); }
}

function openAddSim() { eSimId = null; document.getElementById('sim-modal-title').textContent = 'Issue New SIM';['sim-custid', 'sim-custname', 'sim-svcnum', 'sim-simnum', 'sim-plan', 'sim-addon', 'sim-empname', 'sim-empid', 'sim-branch', 'sim-dept', 'sim-srnum', 'sim-qid', 'sim-account', 'sim-remarks'].forEach(id => document.getElementById(id).value = ''); document.getElementById('sim-issuedate').value = new Date().toISOString().split('T')[0]; document.getElementById('sim-status').value = 'Active'; oM('m-sim'); }
function editSim(id) { const s = db.simCards.find(x => x.id === id); if (!s) return; eSimId = id; document.getElementById('sim-modal-title').textContent = 'Edit SIM Record'; document.getElementById('sim-custid').value = s.custid; document.getElementById('sim-custname').value = s.custname; document.getElementById('sim-svcnum').value = s.svcnum; document.getElementById('sim-simnum').value = s.simnum; document.getElementById('sim-plan').value = s.plan; document.getElementById('sim-addon').value = s.addon; document.getElementById('sim-empname').value = s.empname; document.getElementById('sim-empid').value = s.empid; document.getElementById('sim-branch').value = s.branch; document.getElementById('sim-dept').value = s.dept; document.getElementById('sim-issuedate').value = s.issuedate; document.getElementById('sim-srnum').value = s.srnum; document.getElementById('sim-qid').value = s.qid; document.getElementById('sim-account').value = s.account; document.getElementById('sim-remarks').value = s.remarks; document.getElementById('sim-status').value = s.status || 'Active'; oM('m-sim'); }
async function saveSim() {
  const custid = document.getElementById('sim-custid').value.trim();
  const custname = document.getElementById('sim-custname').value.trim();
  const svcnum = document.getElementById('sim-svcnum').value.trim();
  if (!custid || !custname || !svcnum) { toast('Customer ID, Name and Service Number are required', 'error'); return; }
  const b = { customer_id: custid, customer_name: custname, service_number: svcnum, sim_number: document.getElementById('sim-simnum').value.trim(), plan: document.getElementById('sim-plan').value.trim(), addon_plans: document.getElementById('sim-addon').value.trim(), employee_name: document.getElementById('sim-empname').value.trim(), employee_id: document.getElementById('sim-empid').value.trim(), branch: document.getElementById('sim-branch').value.trim(), department: document.getElementById('sim-dept').value.trim(), issue_date: document.getElementById('sim-issuedate').value || null, sr_number: document.getElementById('sim-srnum').value.trim(), qid: document.getElementById('sim-qid').value.trim(), account: document.getElementById('sim-account').value.trim(), remarks: document.getElementById('sim-remarks').value.trim(), status: document.getElementById('sim-status').value, created_by: cu.name };
  try { if (eSimId) await api('PUT', `/api/sim-cards/${eSimId}`, b); else await api('POST', '/api/sim-cards', b); await loadAll(); cM('m-sim'); toast(eSimId ? 'SIM updated' : 'SIM issued successfully', 'success'); render(); } catch (e) { toast(e.message || 'Error saving SIM', 'error'); }
}
async function delSim(id) { if (!confirm('Delete this SIM record?')) return; try { await api('DELETE', `/api/sim-cards/${id}`); await loadAll(); toast('SIM record deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }

function rSimAssign(s = '') {
  const sims = (db.simCards || []).filter(x => x.status === 'Active' || x.status === 'Re issue');
  const q = (s || '').toLowerCase();
  const f = q ? sims.filter(x => (x.custname + x.custid + x.svcnum + x.empname + x.empid + x.branch + x.dept).toLowerCase().includes(q)) : sims;
  document.getElementById('simassign-count').textContent = f.length;
  document.getElementById('simassign-tb').innerHTML = f.length ? f.slice().sort((a, b) => b.ca - a.ca).map(x => `<tr>
    <td style="font-family:var(--mono);font-size:.73rem">${x.custid || '—'}</td>
    <td style="font-weight:500">${x.custname || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem;color:var(--accent)">${x.svcnum || '—'}</td>
    <td>${x.empname || '—'}</td>
    <td style="font-family:var(--mono);font-size:.73rem">${x.empid || '—'}</td>
    <td>${x.branch || '—'}</td>
    <td>${x.dept || '—'}</td>
    <td style="font-size:.73rem">${x.issuedate || '—'}</td>
    <td><span class="badge ${x.status === 'Active' ? 'bsuc' : 'binfo'}">${x.status}</span></td>
    <td><button class="btn bs" onclick="printSimAssign('${x.id}')" style="background:#0ea5e9;color:#fff;border-color:#0ea5e9;font-size:.78rem;padding:4px 11px">📄 Print Letter</button></td>
  </tr>`).join('') : `<tr><td colspan="10" style="text-align:center;padding:40px;color:var(--muted)">No active SIM assignments found</td></tr>`;
}

function rSimReps() {
  const sims = db.simCards || [];
  const kg = document.getElementById('simrep-kg');
  if (kg) {
    kg.innerHTML = [['Total SIMs', sims.length], ['Active', sims.filter(s => s.status === 'Active').length], ['Parking', sims.filter(s => s.status === 'Parking').length], ['Terminated', sims.filter(s => s.status === 'Terminated').length], ['Re issue', sims.filter(s => s.status === 'Re issue').length], ['Lost', sims.filter(s => s.status === 'Lost').length], ['Duplicate', sims.filter(s => s.status === 'Duplicate').length]]
      .map(([l, v]) => `<div class="kb"><div class="kl">${l}</div><div class="kv">${v}</div></div>`).join('');
  }
  const branches = {};
  sims.forEach(s => {
    const br = s.branch || 'Unassigned';
    if (!branches[br]) branches[br] = { active: 0, parking: 0, terminated: 0, reissue: 0, total: 0 };
    branches[br].total++;
    if (s.status === 'Active') branches[br].active++;
    else if (s.status === 'Parking') branches[br].parking++;
    else if (s.status === 'Terminated') branches[br].terminated++;
    else if (s.status === 'Re issue') branches[br].reissue++;
    else if (s.status === 'Lost') branches[br].lost = (branches[br].lost || 0) + 1;
    else if (s.status === 'Duplicate') branches[br].duplicate = (branches[br].duplicate || 0) + 1;
  });
  const tb = document.getElementById('simrep-tb');
  if (tb) {
    tb.innerHTML = Object.entries(branches).sort((a, b) => b[1].total - a[1].total).map(([br, d]) => `<tr><td><strong>${br}</strong></td><td>${d.active}</td><td>${d.parking}</td><td>${d.terminated}</td><td>${d.reissue}</td><td><strong>${d.total}</strong></td></tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted)">No data available</td></tr>';
  }
}

// ── BULK UPLOAD JS ───────────────────────────────────────────────────────────
let bulkData = [];
function resetBulk() {
  bulkData = [];
  document.getElementById('bulk-file').value = '';
  document.getElementById('bulk-fname').textContent = 'No file selected.';
  document.getElementById('bulk-btn').style.display = 'none';
  document.getElementById('bulk-prev-h').style.display = 'none';
  document.getElementById('bulk-prev-tw').style.display = 'none';
}

function downloadBulkTemplate() {
  const mod = document.getElementById('bulk-module').value;
  const tplMap = {
    sim: 'customer_id,customer_name,service_number,sim_number,plan,addon_plans,employee_name,employee_id,branch,department,status,issue_date,sr_number,qid,account,remarks',
    roaming: 'req_date,customer_number,service_number,plan,employee_name,employee_code,travel_date_start,travel_date_end,travel_location,nationality,roaming_pack,branch,division,sr_number,remarks',
    bb: 'provider,account_number,connection_type,plan_name,bandwidth_down,bandwidth_up,ip_address,ip_type,location,branch,department,assigned_to,monthly_cost,contract_start,contract_end,status,notes',
    stock: 'name,sku,category,qty,min_qty,unit,cost,notes',
    asset: 'name,asset_tag,category,brand,model,serial_no,location,department,assigned_to,status,purchase_cost,warranty_expiry,next_service_date',
    key: 'software_name,version,category,license_key,assigned_machine,assigned_user,purchase_loc,supplier,purchase_date,expiry_date,status,notes',
    quote: 'quote_number,supplier,quote_date,quote_subject,location,po_number,po_status,finance_doc_status,notes',
    purchase_pr: 'pr_number,request_date,requested_by,department,item_description,category,quantity,estimated_cost,supplier,priority,status,notes',
    card_purchase: 'vendor,department,division,invoice_date,invoice_no,adding_date,currency,amount_qar,amount_usd,notes',
    work: 'work_description,assigned_to,approvals,contact_name,contact_number,contact_email,status,assigned_date,due_date,notes',
    device: 'name,type,serial_no,ip_address,mac_address,asset_code,os,status,assigned_to,department,location,notes',
    renewals: 'license_name,license_type,vendor,assigned_to,department,branch,cost,currency,start_date,due_date,reminder_days,status,notes',
    support: 'subject,description,category,priority,status,requested_by,assigned_to,location,department,contact_number',
    task: 'title,description,task_type,priority,status,assigned_to,department,due_date,notes',
    dismantling: 'item_name,category,description,condition_state,location,assigned_to,dismantle_date,reason,status,barcode,serial_number,asset_code,notes',
    tapedrive: 'label,tape_type,capacity,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes',
    harddisk: 'label,disk_type,capacity,interface,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes',
    misc: 'title,category,description,priority,status',
    key_applicense: 'app_name,location,branch,department,base_url,bundle_id,license_key,up_date,exp_date',
    project: 'name,description,client,department,branch,assigned_to,priority,status,start_date,due_date,budget,notes',
  };
  const headers = (tplMap[mod] || '') + '\n';
  const blob = new Blob([headers], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `Template_${mod.toUpperCase()}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function parseBulkCSV(e) {
  const file = e.target.files[0];
  if (!file) return;
  document.getElementById('bulk-fname').innerHTML = `<strong>${file.name}</strong> (${(file.size / 1024).toFixed(1)} KB)`;
  const reader = new FileReader();
  reader.onload = function (evt) {
    const text = evt.target.result;
    const lines = text.split(/\r?\n/).filter(x => x.trim().length > 0);
    if (lines.length < 2) { toast('CSV must have a header row and at least one data row', 'error'); return; }

    const parseRow = (str) => {
      let r = [], c = '', q = false;
      for (let i = 0; i < str.length; i++) {
        let ch = str[i];
        if (ch === '"' && str[i + 1] === '"') { c += '"'; i++; }
        else if (ch === '"') { q = !q; }
        else if (ch === ',' && !q) { r.push(c); c = ''; }
        else { c += ch; }
      }
      r.push(c); return r;
    };

    const headers = parseRow(lines[0]).map(h => h.trim().toLowerCase());
    bulkData = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseRow(lines[i]);
      const obj = {};
      headers.forEach((h, j) => { obj[h] = (cols[j] || '').replace(/^"|"$/g, '').trim(); });
      bulkData.push(obj);
    }

    document.getElementById('bulk-rc').textContent = bulkData.length + ' rows';
    let ths = headers.map(h => `<th>${h}</th>`).join('');
    let trs = bulkData.map(r => `<tr>${headers.map(h => `<td>${r[h] || '—'}</td>`).join('')}</tr>`).join('');
    document.getElementById('bulk-prev-th').innerHTML = `<tr>${ths}</tr>`;
    document.getElementById('bulk-prev-tb').innerHTML = trs;
    document.getElementById('bulk-prev-h').style.display = 'flex';
    document.getElementById('bulk-prev-tw').style.display = 'block';
    document.getElementById('bulk-btn').style.display = 'block';
  };
  reader.readAsText(file);
}

async function execBulkUpload() {
  if (!bulkData.length) return;
  if (!confirm('Are you sure you want to import ' + bulkData.length + ' records?')) return;
  const mod = document.getElementById('bulk-module').value;
  const btn = document.getElementById('bulk-btn');
  btn.textContent = 'Processing...'; btn.disabled = true;
  const uname = cu ? cu.name : 'System';
  const urole = cu ? cu.role : '';

  const endpointMap = {
    sim: '/api/sim-cards', roaming: '/api/roaming-activations', bb: '/api/broadband',
    stock: '/api/items', asset: '/api/assets', key: '/api/software-keys',
    quote: '/api/quotations', purchase_pr: '/api/purchase-requests', card_purchase: '/api/card-purchases',
    work: '/api/work-orders', device: '/api/devices', renewals: '/api/renewals',
    support: '/api/support-tickets', task: '/api/tasks',
    dismantling: '/api/dismantling-items', tapedrive: '/api/tape-drives', harddisk: '/api/hard-disks',
    misc: '/api/misc-items',
    key_applicense: '/api/app-licenses',
    project: '/api/projects',
  };

  let success = 0, fails = 0, failMsgs = [];
  for (const row of bulkData) {
    try {
      let b = {};
      if (mod === 'sim') b = {
        customer_id: row.customer_id || '', customer_name: row.customer_name || '',
        service_number: row.service_number || '', sim_number: row.sim_number || '',
        plan: row.plan || '', addon_plans: row.addon_plans || '',
        employee_name: row.employee_name || '', employee_id: row.employee_id || '',
        branch: row.branch || '', department: row.department || '',
        status: row.status || 'Active', issue_date: row.issue_date || null,
        sr_number: row.sr_number || '', qid: row.qid || '', account: row.account || '',
        remarks: row.remarks || '', created_by: uname
      };
      else if (mod === 'roaming') b = {
        req_date: row.req_date || null, customer_number: row.customer_number || '',
        service_number: row.service_number || '', plan: row.plan || '',
        employee_name: row.employee_name || '', employee_code: row.employee_code || '',
        travel_date_start: row.travel_date_start || null, travel_date_end: row.travel_date_end || null,
        travel_location: row.travel_location || '', nationality: row.nationality || '',
        roaming_pack: row.roaming_pack || '', branch: row.branch || '',
        division: row.division || '', sr_number: row.sr_number || '',
        remarks: row.remarks || '', created_by: uname
      };
      else if (mod === 'bb') b = {
        provider: row.provider || '', account_number: row.account_number || '',
        connection_type: row.connection_type || 'Fiber', plan_name: row.plan_name || '',
        bandwidth_down: parseFloat(row.bandwidth_down) || 0, bandwidth_up: parseFloat(row.bandwidth_up) || 0,
        ip_address: row.ip_address || '', ip_type: row.ip_type || 'Dynamic',
        location: row.location || '', branch: row.branch || '', department: row.department || '',
        assigned_to: row.assigned_to || '', monthly_cost: parseFloat(row.monthly_cost) || 0,
        contract_start: row.contract_start || null, contract_end: row.contract_end || null,
        status: row.status || 'Active', notes: row.notes || '', created_by: uname
      };
      else if (mod === 'stock') b = {
        name: row.name || '', sku: row.sku || '', category: row.category || 'General',
        qty: parseInt(row.qty) || 0, min_qty: parseInt(row.min_qty) || 0,
        unit: row.unit || 'pcs', cost: parseFloat(row.cost) || 0,
        notes: row.notes || '', user_name: uname, user_role: urole
      };
      else if (mod === 'asset') b = {
        name: row.name || '', asset_tag: row.asset_tag || '', category: row.category || 'Hardware',
        brand: row.brand || '', model: row.model || '', serial_no: row.serial_no || '',
        location: row.location || '', department: row.department || '', assigned_to: row.assigned_to || '',
        status: row.status || 'active', purchase_cost: parseFloat(row.purchase_cost) || 0,
        warranty_expiry: row.warranty_expiry || null, next_service_date: row.next_service_date || null,
        user_name: uname
      };
      else if (mod === 'key') b = {
        software_name: row.software_name || '', version: row.version || '',
        category: row.category || 'OS', license_key: row.license_key || '',
        assigned_machine: row.assigned_machine || '', assigned_user: row.assigned_user || '',
        purchase_loc: row.purchase_loc || '', supplier: row.supplier || '',
        purchase_date: row.purchase_date || null, expiry_date: row.expiry_date || null,
        status: row.status || 'active', notes: row.notes || '', user_name: uname
      };
      else if (mod === 'quote') b = {
        quote_number: row.quote_number || '', supplier: row.supplier || '',
        quote_date: row.quote_date || null, quote_subject: row.quote_subject || '',
        location: row.location || '', po_number: row.po_number || '',
        po_status: row.po_status || 'Pending', finance_doc_status: row.finance_doc_status || 'Pending',
        notes: row.notes || '', user_name: uname
      };
      else if (mod === 'purchase_pr') b = {
        pr_number: row.pr_number || '', request_date: row.request_date || null,
        requested_by: row.requested_by || uname, department: row.department || '',
        item_description: row.item_description || '', category: row.category || 'General',
        quantity: parseInt(row.quantity) || 1, estimated_cost: parseFloat(row.estimated_cost) || 0,
        supplier: row.supplier || '', priority: row.priority || 'Medium',
        status: row.status || 'Draft', notes: row.notes || '', created_by: uname
      };
      else if (mod === 'card_purchase') b = {
        vendor: row.vendor || '', department: row.department || '', division: row.division || '',
        invoice_date: row.invoice_date || null, invoice_no: row.invoice_no || '',
        adding_date: row.adding_date || null, currency: row.currency || 'QAR',
        amount_qar: parseFloat(row.amount_qar) || 0, amount_usd: parseFloat(row.amount_usd) || 0,
        notes: row.notes || '', created_by: uname
      };
      else if (mod === 'work') b = {
        work_description: row.work_description || '', assigned_to: row.assigned_to || '',
        approvals: row.approvals || '', contact_name: row.contact_name || '',
        contact_number: row.contact_number || '', contact_email: row.contact_email || '',
        status: row.status || 'Running', assigned_date: row.assigned_date || null,
        due_date: row.due_date || null, notes: row.notes || '', created_by: uname
      };
      else if (mod === 'device') b = {
        name: row.name || '', type: row.type || '', serial_no: row.serial_no || '',
        ip_address: row.ip_address || '', mac_address: row.mac_address || '',
        asset_code: row.asset_code || '', os: row.os || '',
        status: row.status || 'Active', assigned_to: row.assigned_to || '',
        department: row.department || '', location: row.location || '',
        notes: row.notes || '', user_name: uname
      };
      else if (mod === 'renewals') b = {
        license_name: row.license_name || '', license_type: row.license_type || 'Software',
        vendor: row.vendor || '', assigned_to: row.assigned_to || '',
        department: row.department || '', branch: row.branch || '',
        cost: parseFloat(row.cost) || 0, currency: row.currency || 'QAR',
        start_date: row.start_date || null, due_date: row.due_date || null,
        reminder_days: parseInt(row.reminder_days) || 45,
        status: row.status || 'Pending', notes: row.notes || '', user_name: uname
      };
      else if (mod === 'support') b = {
        subject: row.subject || '', description: row.description || '',
        category: row.category || 'General', priority: row.priority || 'Medium',
        status: row.status || 'Open', requested_by: row.requested_by || uname,
        assigned_to: row.assigned_to || '', location: row.location || '',
        department: row.department || '', contact_number: row.contact_number || '',
        created_by: uname
      };
      else if (mod === 'task') b = {
        title: row.title || '', description: row.description || '',
        task_type: row.task_type || 'daily', priority: row.priority || 'medium',
        status: row.status || 'pending', assigned_to: row.assigned_to || '',
        department: row.department || '', due_date: row.due_date || null,
        notes: row.notes || '', user_name: uname
      };
      else if (mod === 'dismantling') b = {
        item_name: row.item_name || '', category: row.category || 'Hardware',
        description: row.description || '', condition_state: row.condition_state || 'Fair',
        location: row.location || '', assigned_to: row.assigned_to || '',
        dismantle_date: row.dismantle_date || null, reason: row.reason || '',
        status: row.status || 'Pending', barcode: row.barcode || '',
        serial_number: row.serial_number || '', asset_code: row.asset_code || '',
        notes: row.notes || '', created_by: uname
      };
      else if (mod === 'tapedrive') b = {
        label: row.label || '', tape_type: row.tape_type || 'LTO',
        capacity: row.capacity || '', serial_number: row.serial_number || '',
        asset_code: row.asset_code || '', barcode: row.barcode || '',
        manufacturer: row.manufacturer || '', location: row.location || '',
        assigned_to: row.assigned_to || '', status: row.status || 'Active',
        condition: row.condition || 'Good', notes: row.notes || '', created_by: uname
      };
      else if (mod === 'harddisk') b = {
        label: row.label || '', disk_type: row.disk_type || 'HDD',
        capacity: row.capacity || '', interface: row.interface || 'SATA',
        serial_number: row.serial_number || '', asset_code: row.asset_code || '',
        barcode: row.barcode || '', manufacturer: row.manufacturer || '',
        location: row.location || '', assigned_to: row.assigned_to || '',
        status: row.status || 'Active', condition: row.condition || 'Good',
        notes: row.notes || '', created_by: uname
      };
      else if (mod === 'misc') b = {
        title: row.title || '', category: row.category || 'General',
        description: row.description || '', priority: row.priority || 'normal',
        status: row.status || 'Pending', created_by: uname
      };
      else if (mod === 'key_applicense') b = {
        app_name: row.app_name || '', location: row.location || '',
        branch: row.branch || '', department: row.department || '',
        base_url: row.base_url || '', bundle_id: row.bundle_id || '',
        license_key: row.license_key || '',
        up_date: row.up_date || null, exp_date: row.exp_date || null,
        created_by: uname
      };
      else if (mod === 'project') b = {
        name: row.name || '', description: row.description || '',
        client: row.client || '', department: row.department || '',
        branch: row.branch || '', assigned_to: row.assigned_to || '',
        priority: row.priority || 'medium', status: row.status || 'On Paper',
        start_date: row.start_date || null, due_date: row.due_date || null,
        budget: parseFloat(row.budget) || 0, notes: row.notes || '',
        created_by: uname
      };

      const endpoint = endpointMap[mod];
      if (!endpoint) { fails++; failMsgs.push('Unknown module: ' + mod); continue; }
      const res = await fetch(API + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      if (res.ok) { success++; } else { fails++; try { const d = await res.json(); failMsgs.push(d.error || 'unknown'); } catch (e2) { } }
    } catch (e) { fails++; failMsgs.push(e.message); }
  }

  btn.textContent = '🚀 Upload & Process'; btn.disabled = false;
  if (failMsgs.length) console.warn('Bulk import failures:', failMsgs);
  toast('Upload complete: ' + success + ' imported, ' + fails + ' failed.', success > 0 ? 'success' : 'error');
  await loadAll();
  render();
  resetBulk();
}


// ── Activity Log (Admin) ────────────────────────────────────────
let logOffset = 0, logLimit = 100, logTotal = 0, logSearchTimer = null;
const MOD_COLORS = {
  stock: 'var(--accent)', asset: 'var(--teal)', key: 'var(--purple)',
  quote: 'var(--yellow)', purchase: '#f97316', sim: 'var(--cyan)', bb: '#0ea5e9', admin: '#ef4444'
};
const MOD_BADGE = {
  stock: '<span style="background:rgba(99,102,241,.18);color:var(--accent);font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">📦 Stock</span>',
  asset: '<span style="background:rgba(20,184,166,.18);color:var(--teal);font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">🔧 Asset</span>',
  key: '<span style="background:rgba(168,85,247,.18);color:var(--purple);font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">🔑 Key</span>',
  quote: '<span style="background:rgba(245,158,11,.18);color:var(--yellow);font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">📄 Quote</span>',
  purchase: '<span style="background:rgba(249,115,22,.18);color:#f97316;font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">🛒 Purchase</span>',
  telecom: '<span style="background:rgba(6,182,212,.18);color:var(--cyan);font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">📡 Telecom</span>',

  misc: '<span style="background:rgba(100,116,139,.18);color:#94a3b8;font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">📁 Misc</span>',
  admin: '<span style="background:rgba(239,68,68,.18);color:#ef4444;font-size:.62rem;padding:2px 6px;border-radius:4px;font-weight:600">👤 Admin</span>'
};

function logSearch(v) {
  clearTimeout(logSearchTimer);
  logSearchTimer = setTimeout(() => { logOffset = 0; loadLog(); }, 350);
}

function logPage(dir) {
  const newOff = logOffset + dir * logLimit;
  if (newOff < 0 || newOff >= logTotal) return;
  logOffset = newOff;
  loadLog();
}

function populateLogUserFilter() {
  const sel = document.getElementById('log-user-filter');
  if (!sel || sel.options.length > 1) return;
  (USERS || []).slice().sort((a, b) => a.name.localeCompare(b.name)).forEach(u => {
    const opt = document.createElement('option');
    opt.value = u.name; opt.textContent = u.name;
    sel.appendChild(opt);
  });
}

async function loadLog() {
  if (!cu || !cu.admin || (cu.id !== 'u0' && !cu.superAdmin)) { const tb = document.getElementById('log-tb'); if (tb) tb.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:30px;color:var(--muted)">🔒 Super Admin access only</td></tr>'; return; }
  populateLogUserFilter();
  const mod = document.getElementById('log-mod-filter')?.value || 'all';
  const user = document.getElementById('log-user-filter')?.value || 'all';
  const search = document.getElementById('log-search')?.value.trim() || '';
  const tb = document.getElementById('log-tb');
  if (tb) tb.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">Loading…</td></tr>';

  try {
    let url = '/api/activity/all?limit=' + logLimit + '&offset=' + logOffset;
    if (mod !== 'all') url += '&module=' + encodeURIComponent(mod);
    if (user !== 'all') url += '&user=' + encodeURIComponent(user);
    if (search) url += '&search=' + encodeURIComponent(search);
    const res = await fetch(API + url);
    const data = await res.json();
    const rows = data.rows || [];
    logTotal = data.total || 0;

    // KPI summary
    const allMods = ['stock', 'asset', 'key', 'quote', 'purchase', 'telecom', 'admin'];
    const modCounts = {};
    allMods.forEach(m => modCounts[m] = 0);
    rows.forEach(r => { if (modCounts[r.module] !== undefined) modCounts[r.module]++; });
    const kpiEl = document.getElementById('log-kpi');
    if (kpiEl) kpiEl.innerHTML = allMods.map(m => {
      const c = MOD_COLORS[m] || 'var(--muted)';
      return '<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:10px 14px">' +
        '<div style="font-size:.65rem;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">' + (m.charAt(0).toUpperCase() + m.slice(1)) + '</div>' +
        '<div style="font-size:1.4rem;font-weight:700;color:' + c + '">' + modCounts[m] + '</div>' +
        '<div style="font-size:.62rem;color:var(--muted)">in this view</div></div>';
    }).join('');

    // Pagination info
    const from = logTotal === 0 ? 0 : logOffset + 1;
    const to = Math.min(logOffset + logLimit, logTotal);
    const infoEl = document.getElementById('log-info');
    if (infoEl) infoEl.textContent = 'Showing ' + from + '–' + to + ' of ' + logTotal + ' entries';
    const countEl = document.getElementById('log-count');
    if (countEl) countEl.textContent = logTotal;
    const pageEl = document.getElementById('log-page-lbl');
    if (pageEl) pageEl.textContent = 'Page ' + (Math.floor(logOffset / logLimit) + 1) + ' of ' + Math.ceil(logTotal / logLimit || 1);
    const prevBtn = document.getElementById('log-prev');
    const nextBtn = document.getElementById('log-next');
    if (prevBtn) prevBtn.disabled = logOffset === 0;
    if (nextBtn) nextBtn.disabled = logOffset + logLimit >= logTotal;

    // Table rows
    if (tb) {
      if (!rows.length) {
        tb.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:30px;color:var(--muted)">No log entries found</td></tr>';
        return;
      }
      tb.innerHTML = rows.map(r => {
        const dt = new Date(r.created_at);
        const dateStr = dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const timeStr = dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const u = (USERS || []).find(x => x.name === r.user_name);
        const uc = u ? u.color : '#64748b';
        const badge = MOD_BADGE[r.module] || ('<span style="font-size:.62rem;background:var(--surface);color:var(--muted);padding:2px 6px;border-radius:4px">' + (r.module || '—') + '</span>');
        return '<tr>' +
          '<td style="font-family:var(--mono);font-size:.67rem;color:var(--muted);white-space:nowrap">' + dateStr + '<br><span style="font-size:.63rem;opacity:.7">' + timeStr + '</span></td>' +
          '<td>' + badge + '</td>' +
          '<td style="font-size:1rem;text-align:center">' + (r.icon || '📝') + '</td>' +
          '<td style="font-size:.8rem">' + (r.message || '—') + '</td>' +
          '<td><div style="display:flex;align-items:center;gap:6px">' +
          '<div style="width:22px;height:22px;border-radius:50%;background:' + uc + ';display:flex;align-items:center;justify-content:center;font-size:.62rem;font-weight:700;color:#fff;flex-shrink:0">' + (r.user_name ? r.user_name[0] : '?') + '</div>' +
          '<span style="font-size:.75rem">' + (r.user_name || 'System') + '</span>' +
          '</div></td>' +
          '</tr>';
      }).join('');
    }
  } catch (e) {
    const tb2 = document.getElementById('log-tb');
    if (tb2) tb2.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--red)">Error: ' + e.message + '</td></tr>';
  }
}

async function exportLog() {
  const mod = document.getElementById('log-mod-filter')?.value || 'all';
  const user = document.getElementById('log-user-filter')?.value || 'all';
  const search = document.getElementById('log-search')?.value.trim() || '';
  try {
    let url = '/api/activity/all?limit=5000&offset=0';
    if (mod !== 'all') url += '&module=' + encodeURIComponent(mod);
    if (user !== 'all') url += '&user=' + encodeURIComponent(user);
    if (search) url += '&search=' + encodeURIComponent(search);
    const res = await fetch(API + url);
    const data = await res.json();
    const rows = data.rows || [];
    const csv = 'id,module,icon,message,user_name,created_at\n' + rows.map(r =>
      [r.id, r.module, r.icon || '', '"' + (r.message || '').replace(/"/g, '""') + '"', r.user_name || '', r.created_at].join(',')
    ).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url2 = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url2; a.download = 'ActivityLog_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url2);
    toast('Exported ' + rows.length + ' entries', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

// ══════════════════════════════════════════════════════════════
// BACKUP & RESTORE (Administration)
// ══════════════════════════════════════════════════════════════
function downloadFullBackup() {
  toast('⬇️ Preparing backup…', 'info');
  window.location.href = withToken(API + '/api/backup?user_name=' + encodeURIComponent(cu?.name || 'System'));
}
let _restoreFile = null;
function onRestoreFileChosen(input) {
  _restoreFile = input.files[0] || null;
  document.getElementById('restore-fname').textContent = _restoreFile ? _restoreFile.name : 'No file selected.';
  document.getElementById('restore-btn').style.display = _restoreFile ? '' : 'none';
}
function confirmRestore() {
  if (!_restoreFile) return;
  oM('m-restore-confirm');
}
async function execRestore() {
  cM('m-restore-confirm');
  const statusEl = document.getElementById('backup-status');
  statusEl.textContent = '⏳ Restoring — this may take a minute…';
  try {
    const fd = new FormData();
    fd.append('backup', _restoreFile);
    fd.append('user_name', cu?.name || 'System');
    const r = await fetch(API + '/api/restore', { method: 'POST', body: fd });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Restore failed');
    statusEl.textContent = '✅ Restore complete. Reloading…';
    toast('✅ Database restored successfully', 'success');
    setTimeout(() => location.reload(), 1500);
  } catch (e) {
    statusEl.textContent = '❌ ' + e.message;
    toast(e.message, 'error');
  }
}



// ══════════════════════════════════════════════════════════════
// UNIFIED ACTIVITY FEED HELPERS
// ══════════════════════════════════════════════════════════════

// Per-module colour/icon config
const MOD_FEED_CFG = {
  stock: { bg: 'rgba(59,130,246,.15)', color: 'var(--accent)', def: '📦' },
  asset: { bg: 'rgba(20,184,166,.15)', color: 'var(--teal)', def: '🔧' },
  key: { bg: 'rgba(168,85,247,.15)', color: 'var(--purple)', def: '🔑' },
  quote: { bg: 'rgba(245,158,11,.15)', color: 'var(--yellow)', def: '📄' },
  purchase: { bg: 'rgba(249,115,22,.15)', color: '#f97316', def: '🛒' },
  telecom: { bg: 'rgba(6,182,212,.15)', color: 'var(--cyan)', def: '📡' },
  work: { bg: 'rgba(251,146,60,.15)', color: '#fb923c', def: '🔨' },
  admin: { bg: 'rgba(239,68,68,.15)', color: 'var(--red)', def: '👤' },
};

// renderModuleFeed(feedElemId, filterModule)
// filterModule='all' → show all modules; otherwise filter to that module
// Shows 12 most-recent entries with module badge
function renderModuleFeed(feedId, filterModule) {
  const el = document.getElementById(feedId);
  if (!el) return;
  let acts = [...(db.activity || [])];
  if (filterModule && filterModule !== 'all') {
    acts = acts.filter(a => a.module === filterModule);
  }
  acts = acts
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 12);
  if (!acts.length) {
    el.innerHTML = '<div class="fi"><div class="fm" style="color:var(--muted)">No activity yet</div></div>';
    return;
  }
  const cfg = mod => MOD_FEED_CFG[mod] || { bg: 'rgba(100,116,139,.15)', color: 'var(--muted)', def: '📝' };
  el.innerHTML = acts.map(a => {
    const c = cfg(a.module);
    const modLabel = MOD_LABELS[a.module] || a.module || '';
    const modBadge = modLabel
      ? `<span style="font-size:.6rem;background:${c.bg};color:${c.color};padding:1px 5px;border-radius:3px;margin-left:4px;font-family:var(--mono)">${modLabel}</span>`
      : '';
    const u = (USERS || []).find(x => x.name === a.user_name);
    const uc = u ? u.color : '#64748b';
    return `<div class="fi">
      <div class="fic" style="background:${c.bg};color:${c.color};flex-shrink:0">${a.icon || c.def}</div>
      <div style="flex:1;min-width:0">
        <div class="ft" style="display:flex;align-items:center;gap:3px;flex-wrap:wrap">
          <span>${a.message || '—'}</span>${filterModule === 'all' ? modBadge : ''}
        </div>
        <div class="fm" style="display:flex;align-items:center;gap:5px;margin-top:2px">
          <div style="width:14px;height:14px;border-radius:50%;background:${uc};display:flex;align-items:center;justify-content:center;font-size:.55rem;font-weight:700;color:#fff;flex-shrink:0">${a.user_name ? a.user_name[0] : '?'}</div>
          <span>${a.user_name || 'System'} · ${ta(new Date(a.created_at).getTime())}</span>
        </div>
      </div>
    </div>`;
  }).join('');
}

// rDashFeed — for the stock dashboard "Recent Events" with module filter dropdown
function rDashFeed() {
  const allActs = (db.activity || []);
  const countEl = document.getElementById('all-act-count');
  if (countEl) countEl.textContent = allActs.length;
  renderModuleFeed('rf', 'stock');
}

// ══════════════════════════════════════════════════════════════
// WORK MANAGEMENT MODULE
// ══════════════════════════════════════════════════════════════

function wStatusBadge(s) {
  if (s === 'Running') return '<span class="badge bok">▶️ Running</span>';
  if (s === 'Suspend') return '<span class="badge blow">⏸️ Suspended</span>';
  return '<span class="badge" style="background:rgba(100,116,139,.15);color:var(--muted);border-color:var(--dim)">✅ Closed</span>';
}

function rWDash() {
  const works = db.workOrders || [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().slice(0, 10);
  const running = works.filter(w => w.status === 'Running');
  const suspended = works.filter(w => w.status === 'Suspend');
  const closed = works.filter(w => w.status === 'Closed');
  const overdue = works.filter(w => w.status !== 'Closed' && w.ddue && new Date(w.ddue) < today);
  const schedToday = works.filter(w => w.sched && w.sched.slice(0, 10) === todayStr && w.status !== 'Closed');

  // KPIs
  document.getElementById('w-kg').innerHTML =
    kpi('Total Work Orders', works.length, 'all time', '#fb923c') +
    kpi('Running', running.length, 'in progress', '#22c55e') +
    kpi('Suspended', suspended.length, 'on hold', '#f59e0b') +
    kpi('Closed', closed.length, 'completed', '#64748b') +
    kpi('Overdue', overdue.length, 'past due date', '#ef4444');

  // Overdue banner
  const dw = document.getElementById('w-due-wrap');
  dw.style.display = overdue.length ? '' : 'none';
  document.getElementById('w-due-c').textContent = overdue.length;
  document.getElementById('w-due-tb').innerHTML = overdue.map(w => `<tr>
    <td><strong>${w.work.slice(0, 50)}${w.work.length > 50 ? '…' : ''}</strong><div style="font-size:.63rem;color:var(--muted);font-family:var(--mono)">${w.ref || '—'}</div></td>
    <td style="font-size:.76rem">${w.asgn || '—'}</td>
    <td style="font-size:.73rem">${w.cname || '—'}${w.cnum ? `<br><span style="font-size:.65rem;color:var(--muted)">${w.cnum}</span>` : ''}</td>
    <td style="font-family:var(--mono);font-size:.72rem;color:var(--red);font-weight:600">${w.ddue} ⚠️</td>
    <td>${wStatusBadge(w.status)}</td>
    <td><button class="btn bg bs bi" onclick="editWork('${w.id}')">✏️</button></td>
  </tr>`).join('');

  // Scheduled today banner
  const sw = document.getElementById('w-sched-wrap');
  sw.style.display = schedToday.length ? '' : 'none';
  document.getElementById('w-sched-c').textContent = schedToday.length;
  document.getElementById('w-sched-tb').innerHTML = schedToday.map(w => {
    const dt = w.sched ? new Date(w.sched).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—';
    return `<tr>
      <td><strong>${w.work.slice(0, 50)}${w.work.length > 50 ? '…' : ''}</strong></td>
      <td style="font-size:.76rem">${w.asgn || '—'}</td>
      <td style="font-family:var(--mono);font-size:.72rem;color:var(--yellow)">${dt}</td>
      <td>${wStatusBadge(w.status)}</td>
    </tr>`;
  }).join('');

  // Running table
  document.getElementById('w-run-tb').innerHTML = running.slice(0, 8).map(w => `<tr>
    <td><strong>${w.work.slice(0, 45)}${w.work.length > 45 ? '…' : ''}</strong></td>
    <td style="font-size:.75rem">${w.asgn || '—'}</td>
    <td style="font-family:var(--mono);font-size:.7rem;${w.ddue && new Date(w.ddue) < today ? 'color:var(--red)' : ''}">${w.ddue || '—'}</td>
    <td>${wStatusBadge(w.status)}</td>
  </tr>`).join('') || '<tr><td colspan="4" style="text-align:center;padding:14px;color:var(--muted)">No running work orders</td></tr>';

  // Activity feed
  renderModuleFeed('w-feed', 'work');
}

function rWList(status, s = '') {
  const works = (db.workOrders || []).filter(w => status === 'All' ? true : w.status === status);
  const filtered = s ? works.filter(w => w.work.toLowerCase().includes(s) || w.asgn.toLowerCase().includes(s) || w.cname.toLowerCase().includes(s) || (w.ref || '').toLowerCase().includes(s)) : works;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tbId = status === 'Running' ? 'w-run-list' : status === 'Suspend' ? 'w-sus-list' : 'w-cls-list';
  const cntId = status === 'Running' ? 'w-run-c' : status === 'Suspend' ? 'w-sus-c' : 'w-cls-c';
  const el = document.getElementById(cntId); if (el) el.textContent = filtered.length;
  const tb = document.getElementById(tbId); if (!tb) return;
  tb.innerHTML = filtered.length ? filtered.sort((a, b) => b.ca - a.ca).map(w => {
    const overdue = w.ddue && new Date(w.ddue) < today && w.status !== 'Closed';
    const schedFmt = w.sched ? new Date(w.sched).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + new Date(w.sched).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—';
    return `<tr onclick="viewWO('${w.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${w.ref || '—'}</td>
      <td style="max-width:200px"><strong style="font-size:.8rem">${w.work.slice(0, 60)}${w.work.length > 60 ? '…' : ''}</strong></td>
      <td style="font-size:.75rem">${w.asgn || '—'}</td>
      <td style="font-size:.72rem;color:var(--muted)">${w.appr || '—'}</td>
      <td style="font-size:.72rem;color:var(--muted)">${w.permits || '—'}</td>
      <td style="font-size:.73rem">${w.cname || '—'}${w.cnum ? `<div style="font-size:.64rem;color:var(--muted)">${w.cnum}</div>` : ''}${w.cmail ? `<div style="font-size:.62rem;color:var(--accent)">${w.cmail}</div>` : ''}</td>
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${w.adate || '—'}</td>
      <td style="font-family:var(--mono);font-size:.68rem;${overdue ? 'color:var(--red);font-weight:700' : ''}">${w.ddue || '—'}${overdue ? ' ⚠️' : ''}</td>
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted);white-space:nowrap">${schedFmt}</td>
      <td>${wStatusBadge(w.status)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bg bs bi" onclick="editWork('${w.id}')">✏️</button>
        <button class="btn bd bs bi" onclick="delWork('${w.id}')">🗑️</button>
      </div></td>
    </tr>`;
  }).join('') : '<tr><td colspan="11" style="text-align:center;padding:26px;color:var(--muted)">No work orders found</td></tr>';
}

function rWRep() {
  const works = db.workOrders || [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const running = works.filter(w => w.status === 'Running').length;
  const suspended = works.filter(w => w.status === 'Suspend').length;
  const closed = works.filter(w => w.status === 'Closed').length;
  const overdue = works.filter(w => w.status !== 'Closed' && w.ddue && new Date(w.ddue) < today).length;
  document.getElementById('w-rep-kg').innerHTML =
    kpi('Total', works.length, 'work orders', '#fb923c') +
    kpi('Running', running, 'in progress', '#22c55e') +
    kpi('Suspended', suspended, 'on hold', '#f59e0b') +
    kpi('Closed', closed, 'completed', '#64748b') +
    kpi('Overdue', overdue, 'past due', '#ef4444');

  // By assigned
  const byAsgn = {};
  works.forEach(w => {
    const k = w.asgn || 'Unassigned';
    if (!byAsgn[k]) byAsgn[k] = { run: 0, sus: 0, cls: 0, ovd: 0 };
    if (w.status === 'Running') byAsgn[k].run++;
    else if (w.status === 'Suspend') byAsgn[k].sus++;
    else byAsgn[k].cls++;
    if (w.status !== 'Closed' && w.ddue && new Date(w.ddue) < today) byAsgn[k].ovd++;
  });
  document.getElementById('w-rep-asgn').innerHTML = Object.entries(byAsgn).sort((a, b) => (b[1].run + b[1].sus) - (a[1].run + a[1].sus)).map(([n, v]) => `<tr>
    <td><strong>${n}</strong></td>
    <td><span style="color:var(--green)">${v.run}</span></td>
    <td><span style="color:var(--yellow)">${v.sus}</span></td>
    <td><span style="color:var(--muted)">${v.cls}</span></td>
    <td><strong>${v.run + v.sus + v.cls}</strong></td>
    <td>${v.ovd ? `<span style="color:var(--red);font-weight:700">${v.ovd} ⚠️</span>` : '—'}</td>
  </tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:14px">No data</td></tr>';

  // All work orders table
  document.getElementById('w-rep-all').innerHTML = works.sort((a, b) => b.ca - a.ca).map(w => {
    const overdue2 = w.ddue && new Date(w.ddue) < today && w.status !== 'Closed';
    const schedFmt = w.sched ? new Date(w.sched).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + new Date(w.sched).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—';
    return `<tr>
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${w.ref || '—'}</td>
      <td style="font-size:.77rem;max-width:180px">${w.work.slice(0, 55)}${w.work.length > 55 ? '…' : ''}</td>
      <td style="font-size:.75rem">${w.asgn || '—'}</td>
      <td style="font-size:.73rem">${w.cname || '—'}</td>
      <td style="font-family:var(--mono);font-size:.68rem">${w.adate || '—'}</td>
      <td style="font-family:var(--mono);font-size:.68rem;${overdue2 ? 'color:var(--red);font-weight:700' : ''}">${w.ddue || '—'}${overdue2 ? ' ⚠️' : ''}</td>
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${schedFmt}</td>
      <td>${wStatusBadge(w.status)}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:14px">No data</td></tr>';
}

// ── Work CRUD ─────────────────────────────────────────────────
function openAddWork() {
  eWkId = null;
  document.getElementById('wmt').textContent = 'New Work Order';
  ['w-work', 'w-asgn', 'w-appr', 'w-permits', 'w-quote', 'w-cname', 'w-cnum', 'w-cmail', 'w-notes'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('w-status').value = 'Running';
  document.getElementById('w-adate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('w-ddue').value = '';
  document.getElementById('w-sched').value = '';
  oM('m-work');
}
function editWork(id) {
  const w = db.workOrders.find(x => x.id === id); if (!w) return;
  eWkId = id;
  document.getElementById('wmt').textContent = 'Edit Work Order';
  document.getElementById('w-work').value = w.work || '';
  document.getElementById('w-asgn').value = w.asgn || '';
  document.getElementById('w-appr').value = w.appr || '';
  document.getElementById('w-permits').value = w.permits || '';
  document.getElementById('w-quote').value = w.quote || '';
  document.getElementById('w-cname').value = w.cname || '';
  document.getElementById('w-cnum').value = w.cnum || '';
  document.getElementById('w-cmail').value = w.cmail || '';
  document.getElementById('w-status').value = w.status || 'Running';
  document.getElementById('w-adate').value = w.adate || '';
  document.getElementById('w-ddue').value = w.ddue || '';
  document.getElementById('w-sched').value = dtLocalInput(w.sched);
  document.getElementById('w-notes').value = w.notes || '';
  oM('m-work');
}
async function saveWork() {
  const work = document.getElementById('w-work').value.trim();
  const asgn = document.getElementById('w-asgn').value.trim();
  if (!work || !asgn) { toast('Work description and Assigned To are required', 'error'); return; }
  const p = {
    work_description: work,
    assigned_to: asgn,
    approvals: document.getElementById('w-appr').value.trim(),
    permits: document.getElementById('w-permits').value.trim(),
    quote_ref: document.getElementById('w-quote').value.trim(),
    contact_name: document.getElementById('w-cname').value.trim(),
    contact_number: document.getElementById('w-cnum').value.trim(),
    contact_email: document.getElementById('w-cmail').value.trim(),
    status: document.getElementById('w-status').value,
    assigned_date: document.getElementById('w-adate').value || null,
    due_date: document.getElementById('w-ddue').value || null,
    schedule_time: document.getElementById('w-sched').value ? new Date(document.getElementById('w-sched').value).toISOString() : null,
    notes: document.getElementById('w-notes').value.trim(),
    created_by: cu.name
  };
  try {
    if (eWkId) await api('PUT', `/api/work-orders/${eWkId}`, p);
    else await api('POST', '/api/work-orders', p);
    await loadAll(); cM('m-work');
    toast(eWkId ? 'Work order updated' : 'Work order created', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}
async function delWork(id) {
  const w = db.workOrders.find(x => x.id === id);
  if (!w || !confirm(`Delete work order: "${w.work.slice(0, 60)}"?`)) return;
  try { await api('DELETE', `/api/work-orders/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); }
  catch (e) { toast(e.message, 'error'); }
}
function exportWorkCSV() {
  const works = db.workOrders || [];
  const hdr = 'Ref,Work,Assigned To,Approvals,Permits,Quote,Contact Name,Contact Number,Contact Email,Status,Assigned Date,Due Date,Schedule Time,Notes\n';
  const rows = works.map(w => [w.ref, '"' + (w.work || '').replace(/"/g, '""') + '"', w.asgn, w.appr, w.permits, w.quote, w.cname, w.cnum, w.cmail, w.status, w.adate, w.ddue, w.sched, '"' + (w.notes || '').replace(/"/g, '""') + '"'].join(',')).join('\n');
  const blob = new Blob([hdr + rows], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'WorkOrders_' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  toast('Exported ' + works.length + ' work orders', 'success');
}

// ── Work Permits ──────────────────────────────────────────────
let edPermitId = null;

function wpTypeBadge(t) {
  const cls = {
    'Hot Work': 'wp-hotwork', 'Cold Work': 'wp-coldwork', 'Confined Space': 'wp-confined',
    'Electrical': 'wp-electrical', 'Working at Height': 'wp-height', 'General': 'wp-general', 'Custom': 'wp-custom'
  }[t] || 'wp-general';
  const ico = { 'Hot Work': '🔥', 'Cold Work': '❄️', 'Confined Space': '🏗️', 'Electrical': '⚡', 'Working at Height': '📐', 'General': '📋', 'Custom': '✏️' }[t] || '📋';
  return `<span class="badge ${cls}">${ico} ${t}</span>`;
}
function wpStatusBadge(s) {
  if (s === 'Active') return '<span class="badge wp-active">✅ Active</span>';
  if (s === 'Expired') return '<span class="badge wp-expired">⏰ Expired</span>';
  return '<span class="badge wp-cancelled">❌ Cancelled</span>';
}
function wpWorkStatusBadge(s) {
  const map = {
    'Open': ['#64748b', '⬜', 'Open'],
    'In Progress': ['#0ea5e9', '🔄', 'In Progress'],
    'Hold': ['#d97706', '⏸️', 'Hold'],
    'Stop': ['#dc2626', '🛑', 'Stop'],
    'Completed': ['#16a34a', '✅', 'Completed'],
  };
  const [color, icon, label] = map[s] || ['#64748b', '⬜', s];
  return `<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:20px;font-size:.69rem;font-weight:700;background:${color}18;color:${color};border:1px solid ${color}44">${icon} ${label}</span>`;
}


let eFuId = null;
function fuStatusBadge(s) { return s === 'Pending' ? '<span class="badge blow">⏳ Pending</span>' : s === 'In Progress' ? '<span class="badge binfo">▶️ In Progress</span>' : s === 'Done' ? '<span class="badge bok">✅ Done</span>' : '<span class="badge bout">❌ Cancelled</span>'; }
function rWFollowUp(s = '') {
  const fus = (db.workFollowUps || []);
  const filtered = s ? fus.filter(f => f.desc.toLowerCase().includes(s) || (f.asgn || '').toLowerCase().includes(s) || (f.funo || '').toLowerCase().includes(s) || (f.cname || '').toLowerCase().includes(s)) : fus;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const pending = filtered.filter(f => f.status === 'Pending').length;
  const inprog = filtered.filter(f => f.status === 'In Progress').length;
  const done = filtered.filter(f => f.status === 'Done').length;
  const overdue = filtered.filter(f => f.status !== 'Done' && f.status !== 'Cancelled' && f.due && new Date(f.due) < today).length;
  const kgEl = document.getElementById('wfu-kg');
  if (kgEl) kgEl.innerHTML = kpi('Total Follow Ups', filtered.length, 'all time', '#fb923c') + kpi('Pending', pending, 'awaiting action', '#f59e0b') + kpi('In Progress', inprog, 'being handled', '#3b82f6') + kpi('Done', done, 'completed', '#22c55e') + kpi('Overdue', overdue, 'past due date', '#ef4444');
  const cntEl = document.getElementById('wfu-count'); if (cntEl) cntEl.textContent = filtered.length;
  const tb = document.getElementById('wfu-tb'); if (!tb) return;
  tb.innerHTML = filtered.length ? filtered.sort((a, b) => b.ca - a.ca).map(f => {
    const overdue = f.due && new Date(f.due) < today && f.status !== 'Done' && f.status !== 'Cancelled';
    const wo = f.woid ? (db.workOrders || []).find(w => w.id === f.woid) : null;
    return `<tr onclick="viewFollowup('${f.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${f.funo || '—'}</td>
      <td style="max-width:200px"><strong style="font-size:.8rem">${f.desc.slice(0, 60)}${f.desc.length > 60 ? '…' : ''}</strong></td>
      <td style="font-size:.73rem;color:var(--muted)">${wo ? `<span style="font-family:var(--mono);font-size:.66rem">${wo.ref || wo.id.slice(0, 8)}</span><div style="font-size:.62rem;color:var(--muted)">${wo.work.slice(0, 30)}</div>` : '—'}</td>
      <td style="font-size:.75rem">${f.asgn || '—'}</td>
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${f.fudate || '—'}</td>
      <td style="font-family:var(--mono);font-size:.68rem;${overdue ? 'color:var(--red);font-weight:700' : ''}">${f.due || '—'}${overdue ? ' ⚠️' : ''}</td>
      <td style="font-size:.73rem">${f.cname || '—'}${f.cnum ? `<div style="font-size:.63rem;color:var(--muted)">${f.cnum}</div>` : ''}</td>
      <td>${fuStatusBadge(f.status)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bg bs bi" onclick="editFollowUp('${f.id}')">&#9998;</button>
        <button class="btn bd bs bi" onclick="delFollowUp('${f.id}')">&#128465;</button>
      </div></td>
    </tr>`;
  }).join('') : '<tr><td colspan="9" style="text-align:center;padding:26px;color:var(--muted)">No follow-up records found</td></tr>';
}
function openAddFollowUp() { eFuId = null; document.getElementById('fumt').textContent = 'New Follow Up';['fu-desc', 'fu-asgn', 'fu-cname', 'fu-cnum', 'fu-notes', 'fu-fudate', 'fu-due'].forEach(id => document.getElementById(id).value = ''); document.getElementById('fu-status').value = 'Pending'; const sel = document.getElementById('fu-wo'); sel.innerHTML = '<option value="">— None —</option>' + (db.workOrders || []).filter(w => w.status !== 'Closed').sort((a, b) => b.ca - a.ca).map(w => `<option value="${w.id}">${w.ref || 'WO'} — ${(w.work || '').substring(0, 40)}</option>`).join(''); oM('m-followup'); }
function editFollowUp(id) { const f = (db.workFollowUps || []).find(x => x.id === id); if (!f) return; eFuId = id; document.getElementById('fumt').textContent = 'Edit Follow Up'; const sel = document.getElementById('fu-wo'); sel.innerHTML = '<option value="">— None —</option>' + (db.workOrders || []).sort((a, b) => b.ca - a.ca).map(w => `<option value="${w.id}">${w.ref || 'WO'} — ${(w.work || '').substring(0, 40)}</option>`).join(''); sel.value = f.woid || ''; document.getElementById('fu-desc').value = f.desc || ''; document.getElementById('fu-asgn').value = f.asgn || ''; document.getElementById('fu-fudate').value = f.fudate || ''; document.getElementById('fu-due').value = f.due || ''; document.getElementById('fu-cname').value = f.cname || ''; document.getElementById('fu-cnum').value = f.cnum || ''; document.getElementById('fu-status').value = f.status || 'Pending'; document.getElementById('fu-notes').value = f.notes || ''; oM('m-followup'); }
async function saveFollowUp() { const desc = document.getElementById('fu-desc').value.trim(); if (!desc) { toast('Description required', 'error'); return; } const p = { work_order_id: document.getElementById('fu-wo').value || null, description: desc, followup_date: document.getElementById('fu-fudate').value || null, due_date: document.getElementById('fu-due').value || null, assigned_to: document.getElementById('fu-asgn').value.trim(), contact_name: document.getElementById('fu-cname').value.trim(), contact_number: document.getElementById('fu-cnum').value.trim(), status: document.getElementById('fu-status').value, notes: document.getElementById('fu-notes').value.trim(), user_name: cu.name }; try { if (eFuId) await api('PUT', `/api/work-followups/${eFuId}`, p); else await api('POST', '/api/work-followups', p); await loadAll(); cM('m-followup'); toast(eFuId ? 'Follow up updated' : 'Follow up added', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
async function delFollowUp(id) { if (!confirm('Delete this follow-up?')) return; try { await api('DELETE', `/api/work-followups/${id}`, { user_name: cu.name }); await loadAll(); toast('Deleted', 'success'); render(); } catch (e) { toast(e.message, 'error'); } }
function rWPermits(s = '') {
  let perms = db.workPermits || [];
  const tChip = document.querySelector('#wp-type-filters .cs')?.dataset.wpt || 'all';
  const sChip = document.querySelector('#wp-status-filters .cs')?.dataset.wps || 'all';
  if (tChip !== 'all') perms = perms.filter(p => p.ptype === tChip);
  if (sChip !== 'all') perms = perms.filter(p => p.status === sChip);
  if (s) perms = perms.filter(p => (p.pno + p.issuedTo + p.loc + p.dept + p.woid).toLowerCase().includes(s.toLowerCase()));
  const countEl = document.getElementById('wp-count');
  if (countEl) countEl.textContent = perms.length;
  const tb = document.getElementById('wp-tb');
  if (!tb) return;
  tb.innerHTML = perms.length ? perms.map(p => {
    const wo = (db.workOrders || []).find(w => w.id === p.woid);
    const woRef = wo ? `<span style="font-size:.68rem;color:var(--muted)">${wo.ref || wo.work.substring(0, 30)}</span>` : (p.woid ? `<span style="font-size:.68rem;color:var(--muted)">${p.woid}</span>` : '—');
    return `<tr onclick="viewPermit('${p.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-weight:700;color:#fb923c">${p.pno}</td>
      <td>${wpTypeBadge(p.ptype)}</td>
      <td>${woRef}</td>
      <td style="font-size:.75rem">${p.loc || '—'}</td>
      <td style="font-size:.75rem">${p.issuedTo || '—'}</td>
      <td style="font-size:.73rem">${p.dept || '—'}</td>
      <td style="font-family:var(--mono);font-size:.72rem">${p.vfrom || '—'}</td>
      <td style="font-family:var(--mono);font-size:.72rem">${p.vto || '—'}</td>
      <td>${wpStatusBadge(p.status)}</td>
      <td>${wpWorkStatusBadge(p.wstatus || 'Open')}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()">
        <button class="btn bs bi" style="background:rgba(251,146,60,.15);color:#fb923c;border:1px solid rgba(251,146,60,.3)" onclick="printWorkPermit('${p.id}')" title="Print Work Permit">🖨️</button>
        ${p.wstatus === 'Completed'
        ? `<button class="btn bs bi" style="background:rgba(21,128,61,.12);color:#15803d;border:1px solid rgba(21,128,61,.3)" onclick="printWCC('${p.id}')" title="Work Completion Certificate">📜</button>`
        : `<button class="btn bs bi" style="background:var(--dim);color:var(--muted);border:1px solid var(--border);cursor:not-allowed;opacity:.45" title="Set Work Status to Completed to enable" disabled>📜</button>`}
        <button class="btn bg bs bi" onclick="editPermit('${p.id}')">✏️</button>
        <button class="btn bd bs bi" onclick="delPermit('${p.id}')">🗑️</button>
      </div></td>
    </tr>`;
  }).join('') : `<tr><td colspan="11" style="text-align:center;padding:50px;color:var(--muted)">
    <div style="font-size:1.5rem;margin-bottom:8px">🪪</div>
    <div>No work permits found</div>
    <button class="btn bs" style="background:#fb923c;color:#fff;border:none;margin-top:10px" onclick="openAddPermit()">+ Issue New Permit</button>
  </td></tr>`;
}

function openAddPermit(workOrderId) {
  edPermitId = null;
  document.getElementById('wp-modal-title').textContent = 'Issue New Work Permit';
  ['wp-location', 'wp-issued-to', 'wp-dept', 'wp-appr', 'wp-issued-by', 'wp-desc', 'wp-safety', 'wp-notes'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const woSel = document.getElementById('wp-work-order');
  if (woSel) {
    woSel.innerHTML = '<option value="">— None —</option>' + (db.workOrders || []).filter(w => w.status === 'Running').map(w => `<option value="${w.id}" ${w.id === workOrderId ? 'selected' : ''}>${w.ref} — ${(w.work || '').substring(0, 40)}</option>`).join('');
  }
  document.getElementById('wp-type').value = 'General';
  document.getElementById('wp-status').value = 'Active';
  document.getElementById('wp-work-status').value = 'Open';
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('wp-vfrom').value = today;
  document.getElementById('wp-vto').value = '';
  loadWpCfg();
  document.getElementById('wp-safety').value = wpCfg.wpDefaultSafety || '';
  oM('m-work-permit');
}

function editPermit(id) {
  const p = (db.workPermits || []).find(x => x.id === id);
  if (!p) return;
  edPermitId = id;
  document.getElementById('wp-modal-title').textContent = `Edit Permit — ${p.pno}`;
  const woSel = document.getElementById('wp-work-order');
  if (woSel) {
    woSel.innerHTML = '<option value="">— None —</option>' + (db.workOrders || []).map(w => `<option value="${w.id}" ${w.id === p.woid ? 'selected' : ''}>${w.ref} — ${(w.work || '').substring(0, 40)}</option>`).join('');
  }
  document.getElementById('wp-type').value = p.ptype;
  document.getElementById('wp-status').value = p.status;
  document.getElementById('wp-work-status').value = p.wstatus || 'Open';
  document.getElementById('wp-location').value = p.loc;
  document.getElementById('wp-issued-to').value = p.issuedTo;
  document.getElementById('wp-dept').value = p.dept;
  document.getElementById('wp-vfrom').value = p.vfrom;
  document.getElementById('wp-vto').value = p.vto;
  document.getElementById('wp-appr').value = p.appr;
  document.getElementById('wp-issued-by').value = p.issby;
  document.getElementById('wp-desc').value = p.desc;
  document.getElementById('wp-safety').value = p.safety;
  document.getElementById('wp-notes').value = p.notes;
  oM('m-work-permit');
}

async function savePermit() {
  const payload = {
    work_order_id: document.getElementById('wp-work-order').value || null,
    permit_type: document.getElementById('wp-type').value,
    location: document.getElementById('wp-location').value.trim() || null,
    description: document.getElementById('wp-desc').value.trim() || null,
    issued_to: document.getElementById('wp-issued-to').value.trim() || null,
    department: document.getElementById('wp-dept').value.trim() || null,
    valid_from: document.getElementById('wp-vfrom').value || null,
    valid_to: document.getElementById('wp-vto').value || null,
    status: document.getElementById('wp-status').value,
    work_status: document.getElementById('wp-work-status').value,
    safety_requirements: document.getElementById('wp-safety').value.trim() || null,
    approved_by: document.getElementById('wp-appr').value.trim() || null,
    issued_by: document.getElementById('wp-issued-by').value.trim() || null,
    notes: document.getElementById('wp-notes').value.trim() || null,
    user_name: cu.name
  };
  try {
    if (edPermitId) await api('PUT', `/api/work-permits/${edPermitId}`, payload);
    else await api('POST', '/api/work-permits', payload);
    cM('m-work-permit');
    await loadAll(); render();
    toast(edPermitId ? 'Permit updated' : 'Work permit issued', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

async function delPermit(id) {
  const p = (db.workPermits || []).find(x => x.id === id);
  if (!p || !confirm(`Delete permit ${p.pno}?`)) return;
  try { await api('DELETE', `/api/work-permits/${id}`, { user_name: cu.name }); await loadAll(); render(); toast('Deleted', 'success'); }
  catch (e) { toast(e.message, 'error'); }
}

function printWorkPermit(id) {
  const p = (db.workPermits || []).find(x => x.id === id);
  if (!p) return;
  loadWpCfg();
  const cfg = wpCfg;
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const wo = (db.workOrders || []).find(w => w.id === p.woid);
  const themeColor = cfg.hdrBg || '#0369a1';
  const logo = cfg.logo ? `<img src="${cfg.logo}" style="height:${cfg.logoH || 40}px;object-fit:contain;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact">` : '';
  const companyName = cfg.hdrLeft || 'O.S.I.R.I.S';
  const typeColors = { 'Hot Work': '#ef4444', 'Cold Work': '#3b82f6', 'Confined Space': '#d97706', 'Electrical': '#ca8a04', 'Working at Height': '#a855f7', 'General': '#0d9488', 'Custom': '#64748b' };
  const typeColor = typeColors[p.ptype] || themeColor;
  const typeIcons = { 'Hot Work': '🔥', 'Cold Work': '❄️', 'Confined Space': '🏗️', 'Electrical': '⚡', 'Working at Height': '📐', 'General': '📋', 'Custom': '✏️' };
  const typeIcon = typeIcons[p.ptype] || '📋';
  const statusColor = p.status === 'Active' ? '#16a34a' : p.status === 'Expired' ? '#dc2626' : '#64748b';
  const safetyLines = (p.safety || cfg.wpDefaultSafety || '').split('\n').filter(Boolean);

  const CSS3 = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:20px 24px}.hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid ${themeColor};padding-bottom:12px;margin-bottom:14px}.logo-area{display:flex;align-items:center;gap:12px}.co{font-size:16px;font-weight:800;color:${themeColor}}.sub{font-size:9px;color:#6b7a99;margin-top:2px}.permit-badge{background:${typeColor};color:#fff;padding:6px 16px;border-radius:6px;font-size:11px;font-weight:700;text-align:right}.permit-no{font-size:18px;font-weight:900;color:${themeColor};font-family:monospace;margin-bottom:6px}.status-badge{display:inline-block;background:${statusColor};color:#fff;padding:3px 10px;border-radius:4px;font-size:9px;font-weight:700;letter-spacing:.05em}.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px}.sec{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px}.st{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:6px;padding-bottom:3px;border-bottom:1px solid #e8edf5;letter-spacing:.8px}.row{display:flex;margin-bottom:4px}.lbl{font-weight:600;color:#374151;width:110px;flex-shrink:0;font-size:9.5px}.val{color:#1f2937;font-size:9.5px}.safety-box{border:1px solid ${typeColor}44;background:${typeColor}08;border-radius:6px;padding:10px 12px;margin-bottom:10px}.safety-item{display:flex;align-items:flex-start;gap:6px;margin-bottom:4px;font-size:9.5px}.cb{width:10px;height:10px;border:1px solid #374151;border-radius:2px;flex-shrink:0;margin-top:1px}.sg{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-top:18px}.sb{border-top:2px solid #374151;padding-top:6px;font-size:8.5px;color:#6b7a99;text-align:center}.ftr{border-top:1px solid #dde3f0;margin-top:14px;padding-top:7px;display:flex;justify-content:space-between;font-size:8px;color:#8898b3}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4}}`;

  const wmHtml = cfg.wmEnabled ? (() => { const src = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo); return src ? `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${cfg.wmSize || 60}%;aspect-ratio:1;background:url('${src}') no-repeat center/contain;opacity:${cfg.wmOpacity || 0.08};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>` : ''; })() : '';

  pIframe(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Work Permit ${p.pno}</title><style>${CSS3}</style></head><body>
${wmHtml}
<div class="hdr">
  <div class="logo-area">
    <div>${logo}</div>
    <div><div class="co">${companyName}</div><div class="sub">${cfg.hdrRight || cfg.hdrCenter || 'Work Permit Document'}</div></div>
  </div>
  <div style="text-align:right">
    <div class="permit-badge">${typeIcon} ${p.ptype.toUpperCase()} PERMIT</div>
    <div style="margin-top:8px"><span class="permit-no">${p.pno}</span></div>
    <div><span class="status-badge">${p.status.toUpperCase()}</span></div>
  </div>
</div>
<div class="g2">
  <div class="sec"><div class="st">Permit Details</div>
    <div class="row"><span class="lbl">Permit No.</span><span class="val"><strong>${p.pno}</strong></span></div>
    <div class="row"><span class="lbl">Permit Type</span><span class="val">${typeIcon} ${p.ptype}</span></div>
    <div class="row"><span class="lbl">Location</span><span class="val">${p.loc || '—'}</span></div>
    <div class="row"><span class="lbl">Department</span><span class="val">${p.dept || '—'}</span></div>
    ${wo ? `<div class="row"><span class="lbl">Work Order</span><span class="val">${wo.ref} — ${(wo.work || '').substring(0, 35)}</span></div>` : ''}
  </div>
  <div class="sec"><div class="st">Personnel</div>
    <div class="row"><span class="lbl">Issued To</span><span class="val"><strong>${p.issuedTo || '—'}</strong></span></div>
    <div class="row"><span class="lbl">Issued By</span><span class="val">${p.issby || '—'}</span></div>
    <div class="row"><span class="lbl">Approved By</span><span class="val">${p.appr || '—'}</span></div>
    <div class="row"><span class="lbl">Valid From</span><span class="val">${p.vfrom || '—'}</span></div>
    <div class="row"><span class="lbl">Valid To</span><span class="val">${p.vto || '—'}</span></div>
    <div class="row"><span class="lbl">Status</span><span class="val" style="color:${statusColor};font-weight:700">${p.status}</span></div>
  </div>
</div>
${p.desc ? `<div class="sec" style="margin-bottom:10px"><div class="st">Work Description</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${p.desc}</div></div>` : ''}
<div class="safety-box">
  <div class="st" style="color:${typeColor}">⚠️ Safety Requirements &amp; Precautions</div>
  ${safetyLines.length ? safetyLines.map(line => `<div class="safety-item"><div class="cb"></div><span>${line}</span></div>`).join('') : '<div style="font-size:9.5px;color:#6b7a99;margin-top:4px">No specific safety requirements listed.</div>'}
</div>
${p.notes ? `<div class="sec" style="margin-bottom:10px"><div class="st">Additional Notes</div><div style="font-size:10px;line-height:1.6;margin-top:4px">${p.notes}</div></div>` : ''}
<div style="border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;margin-bottom:14px;background:#fafbfc">
  <div class="st">⚠️ Permit Conditions</div>
  <div style="font-size:9.5px;line-height:1.7;margin-top:4px">${cfg.wpConditions || 'This permit is valid only for the work described above, at the specified location, during the stated validity period. Work must stop immediately if conditions change. This permit must be displayed at the work site at all times. Any deviation from the approved scope requires a new permit.'}</div>
</div>
<div class="sg">
  <div class="sb"><div style="height:40px"></div>Issued By<br><strong>${p.issby || '___________________________'}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
  <div class="sb"><div style="height:40px"></div>Approved By<br><strong>${p.appr || '___________________________'}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
  <div class="sb"><div style="height:40px"></div>Received By<br><strong>${p.issuedTo || '___________________________'}</strong><br><span style="font-size:7.5px">Date: _______________</span></div>
</div>
<div class="ftr"><div>${cfg.ftrLeft || companyName}</div><div>${cfg.ftrCenter || 'Confidential — Work Permit'}</div><div>Printed: ${now} | By: ${cu?.name || 'System'} | Ref: ${p.pno}</div></div>
</body></html>`);
}

document.getElementById('wp-type-filters')?.addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  document.querySelectorAll('#wp-type-filters .chip').forEach(x => x.classList.remove('cs'));
  chip.classList.add('cs'); render();
});
document.getElementById('wp-status-filters')?.addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (!chip) return;
  document.querySelectorAll('#wp-status-filters .chip').forEach(x => x.classList.remove('cs'));
  chip.classList.add('cs'); render();
});

// ── Device Management Logic ────────────────────────────────────
let devFilterType = 'all';
function rDevDash() {
  const devs = db.devices || [];
  const active = devs.filter(d => d.status === 'Active').length;
  const maint = devs.filter(d => d.status === 'Maintenance').length;
  const retired = devs.filter(d => d.status === 'Retired').length;
  const pcs = devs.filter(d => d.type === 'PC' || d.type === 'Laptop').length;

  document.getElementById('dev-kg').innerHTML =
    kpi('Total Devices', devs.length, 'registered', '#3b82f6') +
    kpi('Active Devices', active, 'in service', '#22c55e') +
    kpi('PCs & Laptops', pcs, 'user systems', '#14b8a6') +
    kpi('Maintenance', maint, 'being repaired', '#f59e0b') +
    kpi('Retired', retired, 'deactivated', '#ef4444') +
    kpi('Remote Access', (db.remoteAccess || []).length, 'saved entries', '#8b5cf6');

  const recent = [...devs].sort((a, b) => b.ca - a.ca).slice(0, 8);
  document.getElementById('dev-recent-tb').innerHTML = recent.length ? recent.map(d => `
    <tr>
      <td><strong>${d.name}</strong></td>
      <td><span class="badge binfo">${d.type}</span></td>
      <td style="font-family:var(--mono);font-size:.7rem">${d.serial || '—'}</td>
      <td style="font-family:var(--mono);font-size:.7rem">${d.ip || '—'}</td>
      <td>${devStatusBadge(d.status)}</td>
    </tr>
  `).join('') : '<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--muted)">No devices added yet</td></tr>';

  // Stats by type
  const types = {};
  devs.forEach(d => { types[d.type] = (types[d.type] || 0) + 1; });
  document.getElementById('dev-type-tb').innerHTML = Object.entries(types).map(([t, c]) => `
    <tr><td>${t}</td><td style="font-family:var(--mono);font-weight:700">${c}</td></tr>
  `).join('') || '<tr><td colspan="2" style="text-align:center;color:var(--muted)">No data</td></tr>';

  // Stats by status
  const stats = {};
  devs.forEach(d => { stats[d.status] = (stats[d.status] || 0) + 1; });
  document.getElementById('dev-status-tb').innerHTML = Object.entries(stats).map(([s, c]) => `
    <tr><td>${devStatusBadge(s)}</td><td style="font-family:var(--mono);font-weight:700">${c}</td></tr>
  `).join('') || '<tr><td colspan="2" style="text-align:center;color:var(--muted)">No data</td></tr>';
}

function devStatusBadge(s) {
  if (s === 'Active') return '<span class="badge bok">✅ Active</span>';
  if (s === 'Maintenance') return '<span class="badge blow">🔧 Maintenance</span>';
  if (s === 'Retired') return '<span class="badge bout">📦 Retired</span>';
  return `<span class="badge binfo">${s}</span>`;
}

function rDevices(s = '') {
  let devs = (db.devices || []).filter(d => !d.marked);
  if (devFilterType !== 'all') devs = devs.filter(d => d.type === devFilterType);
  if (s) devs = devs.filter(d =>
    d.name.toLowerCase().includes(s) ||
    (d.serial || '').toLowerCase().includes(s) ||
    (d.ip || '').toLowerCase().includes(s) ||
    (d.asgn || '').toLowerCase().includes(s)
  );

  document.getElementById('dev-count').textContent = devs.length;
  document.getElementById('dev-tb').innerHTML = devs.length ? devs.map(d => `
    <tr onclick="viewDevice('${d.id}')" style="cursor:pointer">
      <td><strong>${d.name}</strong>${d.notes ? `<div style="font-size:.65rem;color:var(--muted)">${d.notes}</div>` : ''}</td>
      <td><span class="badge binfo">${d.type}</span></td>
      <td style="font-size:.73rem">
        <div style="font-weight:600">${d.asset || '—'}</div>
        <div style="font-size:.65rem;color:var(--muted);font-family:var(--mono)">${d.serial || '—'}</div>
      </td>
      <td style="font-family:var(--mono);font-size:.7rem">
        <div>${d.ip || '—'}</div>
        <div style="font-size:.6rem;color:var(--muted)">${d.mac || '—'}</div>
      </td>
      <td style="font-size:.73rem">${d.asgn || '—'}</td>
      <td style="font-size:.73rem">${d.date ? d.date.slice(0, 10) : '—'}</td>
      <td style="font-size:.73rem">${d.os || '—'}</td>
      <td style="font-size:.73rem">
        <div>${d.dept || '—'}</div>
        <div style="font-size:.65rem;color:var(--muted)">${d.loc || '—'}</div>
      </td>
      <td>${devStatusBadge(d.status)}</td>
      <td>
        <div style="display:flex;gap:3px" onclick="event.stopPropagation()">
          <button class="btn bg bs bi" title="Edit Device" onclick="editDevice('${d.id}')">✏️</button>
          <button class="btn bd bs bi" title="Delete Device" onclick="delDevice('${d.id}')">🗑️</button>
        </div>
      </td>
    </tr>
  `).join('') : '<tr><td colspan="9" style="text-align:center;padding:26px;color:var(--muted)">No devices found</td></tr>';

  document.querySelectorAll('[data-dev-type]').forEach(c => {
    c.classList.toggle('cs', c.dataset.devType === devFilterType);
    c.onclick = () => { devFilterType = c.dataset.devType; render(); };
  });
}

let edDevId = null;
let devForMonitoring = false;
function openAddDevice(forMonitoring = false) {
  edDevId = null;
  devForMonitoring = forMonitoring;
  document.getElementById('devmt').textContent = forMonitoring ? 'Add Monitored Device' : 'Add Device';
  ['dev-name', 'dev-serial', 'dev-ip', 'dev-mac', 'dev-asset', 'dev-date', 'dev-os', 'dev-remarks', 'dev-comments', 'dev-asgn', 'dev-dept', 'dev-loc', 'dev-notes'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('dev-type').value = 'PC';
  document.getElementById('dev-status').value = 'Active';
  oM('m-device');
}

function editDevice(id) {
  const d = db.devices.find(x => x.id === id);
  if (!d) return;
  edDevId = id;
  devForMonitoring = d.marked || false;
  document.getElementById('devmt').textContent = 'Edit Device';
  document.getElementById('dev-name').value = d.name;
  document.getElementById('dev-type').value = d.type;
  document.getElementById('dev-serial').value = d.serial;
  document.getElementById('dev-ip').value = d.ip;
  document.getElementById('dev-status').value = d.status;
  document.getElementById('dev-asgn').value = d.asgn;
  document.getElementById('dev-dept').value = d.dept;
  document.getElementById('dev-loc').value = d.loc;
  document.getElementById('dev-mac').value = d.mac;
  document.getElementById('dev-asset').value = d.asset;
  document.getElementById('dev-date').value = d.date ? d.date.slice(0, 10) : '';
  document.getElementById('dev-os').value = d.os;
  document.getElementById('dev-remarks').value = d.remarks;
  document.getElementById('dev-comments').value = d.comments;
  document.getElementById('dev-notes').value = d.notes;
  oM('m-device');
}

async function saveDevice() {
  const name = document.getElementById('dev-name').value.trim();
  const type = document.getElementById('dev-type').value;
  if (!name || !type) { toast('Name and Type required', 'error'); return; }

  const body = {
    name, type,
    serial_no: document.getElementById('dev-serial').value.trim(),
    ip_address: document.getElementById('dev-ip').value.trim(),
    mac_address: document.getElementById('dev-mac').value.trim(),
    asset_code: document.getElementById('dev-asset').value.trim(),
    assigned_date: document.getElementById('dev-date').value,
    os: document.getElementById('dev-os').value.trim(),
    remarks: document.getElementById('dev-remarks').value.trim(),
    comments: document.getElementById('dev-comments').value.trim(),
    status: document.getElementById('dev-status').value,
    assigned_to: document.getElementById('dev-asgn').value.trim(),
    department: document.getElementById('dev-dept').value.trim(),
    location: document.getElementById('dev-loc').value.trim(),
    notes: document.getElementById('dev-notes').value.trim(),
    marked: devForMonitoring,
    user_name: cu.name
  };

  try {
    if (edDevId) await api('PUT', `/api/devices/${edDevId}`, body);
    else await api('POST', '/api/devices', body);
    await loadAll();
    cM('m-device');
    toast(edDevId ? 'Device updated' : 'Device added', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

function rDevReps() {
  const devs = db.devices || [];
  const val = devs.length;
  const act = devs.filter(d => d.status === 'Active').length;
  const maint = devs.filter(d => d.status === 'Maintenance').length;
  const spare = devs.filter(d => d.status === 'Spare').length;

  document.getElementById('devrep-kg').innerHTML =
    kpi('Total Devices', devs.length, 'registered inventory', '#3b82f6') +
    kpi('Active', act, 'in service', '#22c55e') +
    kpi('Maintenance', maint, 'under repair', '#f59e0b') +
    kpi('Spare / Stock', spare, 'available', '#a855f7');

  const types = {};
  devs.forEach(d => {
    if (!types[d.type]) types[d.type] = { total: 0, act: 0, maint: 0 };
    types[d.type].total++;
    if (d.status === 'Active') types[d.type].act++;
    else if (d.status === 'Maintenance') types[d.type].maint++;
  });
  document.getElementById('devrep-type-tb').innerHTML = Object.entries(types).map(([t, v]) => `
    <tr>
      <td><strong>${t}</strong></td>
      <td style="font-family:var(--mono)">${v.total}</td>
      <td style="color:var(--green)">${v.act}</td>
      <td style="color:var(--yellow)">${v.maint || '—'}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No data</td></tr>';

  const stats = {};
  devs.forEach(d => { stats[d.status] = (stats[d.status] || 0) + 1; });
  document.getElementById('devrep-stat-tb').innerHTML = Object.entries(stats).map(([s, c]) => `
    <tr><td>${devStatusBadge(s)}</td><td style="font-family:var(--mono);font-weight:700">${c}</td></tr>
  `).join('') || '<tr><td colspan="2" style="text-align:center;color:var(--muted)">No data</td></tr>';

  const acts = (db.activity || []).filter(a => a.module === 'device').slice(0, 10);
  document.getElementById('devrep-act-tb').innerHTML = acts.map(a => `
    <tr>
      <td style="font-size:.73rem">${a.message}</td>
      <td style="text-align:center">${a.icon}</td>
      <td style="font-size:.73rem">${a.user_name}</td>
      <td style="font-size:.65rem;color:var(--muted)">${new Date(a.created_at).toLocaleString('en-GB')}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No recent activity</td></tr>';
}

function exportDeviceExcel() {
  const devs = db.devices || [];
  let csv = '\uFEFFName,Type,Serial No.,IP Address,MAC ID,Asset Code,Assigned To,Assigned Date,OS,Status,Department,Location,Notes,Remarks,Comments\n';
  devs.forEach(d => {
    csv += `"${(d.name || '').replace(/"/g, '""')}","${(d.type || '').replace(/"/g, '""')}","${(d.serial || '').replace(/"/g, '""')}","${(d.ip || '').replace(/"/g, '""')}","${(d.mac || '').replace(/"/g, '""')}","${(d.asset || '').replace(/"/g, '""')}","${(d.asgn || '').replace(/"/g, '""')}","${(d.date || '').replace(/"/g, '""')}","${(d.os || '').replace(/"/g, '""')}","${(d.status || '').replace(/"/g, '""')}","${(d.dept || '').replace(/"/g, '""')}","${(d.loc || '').replace(/"/g, '""')}","${(d.notes || '').replace(/"/g, '""')}","${(d.remarks || '').replace(/"/g, '""')}","${(d.comments || '').replace(/"/g, '""')}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Device_Report_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function delDevice(id) {
  const d = db.devices.find(x => x.id === id);
  if (!d || !confirm(`Delete device "${d.name}"?`)) return;
  try {
    await api('DELETE', `/api/devices/${id}`, { user_name: cu.name });
    await loadAll();
    toast('Device deleted', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

async function toggleDevMark(id) {
  try {
    await api('PATCH', `/api/devices/${id}/mark`, { user_name: cu.name });
    await loadAll();
    const d = (db.devices || []).find(x => x.id === id);
    toast(d?.marked ? '📍 Device marked for daily monitoring' : 'Device removed from monitoring', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

function printMonitorDevices() {
  loadMdCfg();
  const c = mdCfg;
  const acc = c.accentColor || '#1a3c6e';
  const devs = (db.devices || []).filter(d => d.marked);
  const now = new Date().toLocaleString('en-QA', { timeZone: 'Asia/Qatar' });
  const by = cu?.name || 'System';
  const logo = c.logo ? `<img src="${c.logo}" style="height:${c.logoH || 50}px;object-fit:contain;display:block">` :
    `<div style="font-size:18px;font-weight:800;color:${acc}">${c.companyName || 'O.S.I.R.I.S'}</div>`;
  let wmHtml = '';
  if (c.wmEnabled) { const src2 = c.wmUseLogo ? c.logo : (c.wm || c.logo); if (src2) wmHtml = `<div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:${c.wmSize || 60}%;aspect-ratio:1;background:url('${src2}') no-repeat center/contain;opacity:${c.wmOpacity || 0.07};pointer-events:none;z-index:0;-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`; }
  const ftrDate = c.ftrRight || now;
  const rows = devs.map((d, n) => `<tr>
    <td>${n + 1}</td>
    <td><strong>${d.name}</strong>${d.notes ? `<div style="font-size:8px;color:#888">${d.notes}</div>` : ''}</td>
    <td>${d.type}</td>
    <td style="font-family:monospace">${d.asset || '—'}<div style="font-size:8px;color:#888">${d.serial || ''}</div></td>
    <td style="font-family:monospace">${d.ip || '—'}<div style="font-size:8px;color:#888">${d.mac || ''}</div></td>
    <td>${d.asgn || '—'}</td>
    <td>${d.dept || '—'}<div style="font-size:8px;color:#888">${d.loc || ''}</div></td>
    <td>${d.os || '—'}</td>
    <td>${d.status}</td>
    <td>${d.remarks || '—'}</td>
  </tr>`).join('') || '<tr><td colspan="10" style="text-align:center;color:#9ca3af">No monitor devices</td></tr>';
  pIframe(`<!DOCTYPE html><html><head><meta charset="utf-8">
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5px;color:#1a1a2e;padding:24px 28px}
  .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid ${acc};padding-bottom:12px;margin-bottom:16px}
  .meta{text-align:right;font-size:9px;color:#555;line-height:1.7}
  .kg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px}
  .kb{border:1px solid #dde3f0;border-radius:6px;padding:10px 12px;background:#f7f9fc}
  .kl{font-size:8px;font-weight:700;text-transform:uppercase;color:#6b7a99;margin-bottom:4px;letter-spacing:.8px}
  .kv{font-size:16px;font-weight:800;color:${acc}}.ks{font-size:8px;color:#8898b3;margin-top:2px}
  h3{font-size:11px;color:${acc};margin:12px 0 6px;padding-bottom:4px;border-bottom:1px solid #e8edf5}
  table{width:100%;border-collapse:collapse;font-size:9.5px;margin-bottom:6px}
  thead{background:${acc};color:#fff}thead th{padding:6px 8px;text-align:left;font-weight:600;font-size:9px}
  tbody tr:nth-child(even){background:#f4f7fb}tbody tr{border-bottom:1px solid #e8edf5}tbody td{padding:5px 8px;vertical-align:top}
  .ftr{border-top:1px solid #dde3f0;margin-top:16px;padding-top:8px;display:flex;justify-content:space-between;font-size:8.5px;color:#8898b3}
  @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:10mm 12mm;size:A4 landscape}}</style>
  </head><body>${wmHtml}
  <div class="hdr">
    <div>${logo}</div>
    <div class="meta"><strong style="font-size:11px;color:${acc}">${c.reportTitle || 'Monitor Devices Report'}</strong><br>Generated: ${now}<br>By: ${by}</div>
  </div>
  <div class="kg">
    <div class="kb"><div class="kl">Total Devices</div><div class="kv">${devs.length}</div><div class="ks">under monitoring</div></div>
    <div class="kb"><div class="kl">Active</div><div class="kv">${devs.filter(d => d.status === 'Active').length}</div><div class="ks">in service</div></div>
    <div class="kb"><div class="kl">Maintenance</div><div class="kv">${devs.filter(d => d.status === 'Maintenance').length}</div><div class="ks">under repair</div></div>
    <div class="kb"><div class="kl">Spare</div><div class="kv">${devs.filter(d => d.status === 'Spare').length}</div><div class="ks">available</div></div>
  </div>
  <h3>${c.reportTitle || 'Monitor Devices Report'} (${devs.length} devices)</h3>
  <table><thead><tr><th>#</th><th>Device Name</th><th>Type</th><th>Asset / Serial</th><th>IP / MAC</th><th>Assigned To</th><th>Dept / Location</th><th>OS</th><th>Status</th><th>Remarks</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="ftr"><span>${c.ftrLeft || 'O.S.I.R.I.S Platform'}</span><span>${c.ftrCenter || 'Monitor Devices Report'}</span><span>${ftrDate}</span></div>
  </body></html>`);
}

function rDevMarked(s = '') {
  const devs = (db.devices || []).filter(d => d.marked);
  const q = (s || '').toLowerCase();
  const f = q ? devs.filter(d => (d.name + d.serial + d.ip + d.asgn + d.dept + d.loc + d.type).toLowerCase().includes(q)) : devs;
  document.getElementById('devmarked-count').textContent = f.length;
  document.getElementById('devmarked-tb').innerHTML = f.length ? f.map(d => `
    <tr onclick="viewDevice('${d.id}')" style="cursor:pointer;border-left:3px solid var(--yellow)">
      <td>
        <div style="display:flex;align-items:center;gap:6px">
          <span style="color:var(--yellow);font-size:.9rem">🖥️</span>
          <strong>${d.name}</strong>
        </div>
        ${d.notes ? `<div style="font-size:.65rem;color:var(--muted);margin-top:2px">${d.notes}</div>` : ''}
      </td>
      <td><span class="badge binfo">${d.type}</span></td>
      <td style="font-size:.73rem">
        <div style="font-weight:600">${d.asset || '—'}</div>
        <div style="font-size:.65rem;color:var(--muted);font-family:var(--mono)">${d.serial || '—'}</div>
      </td>
      <td style="font-family:var(--mono);font-size:.7rem">
        <div>${d.ip || '—'}</div>
        <div style="font-size:.6rem;color:var(--muted)">${d.mac || '—'}</div>
      </td>
      <td style="font-size:.73rem">${d.asgn || '—'}</td>
      <td style="font-size:.73rem">
        <div>${d.dept || '—'}</div>
        <div style="font-size:.65rem;color:var(--muted)">${d.loc || '—'}</div>
      </td>
      <td style="font-size:.73rem">${d.os || '—'}</td>
      <td>${devStatusBadge(d.status)}</td>
      <td style="font-size:.72rem;color:var(--muted);max-width:130px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${d.remarks || ''}">${d.remarks || '—'}</td>
      <td>
        <div style="display:flex;gap:3px" onclick="event.stopPropagation()">
          <button class="btn bg bs bi" title="Edit" onclick="editDevice('${d.id}')">✏️</button>
          <button class="btn bd bs bi" title="Delete Device" onclick="delDevice('${d.id}')">🗑️</button>
        </div>
      </td>
    </tr>`).join('') : '<tr><td colspan="10" style="text-align:center;padding:40px;color:var(--muted)">No monitor devices added yet.<br><span style="font-size:.78rem">Use the <strong>+ Add Device</strong> button to add a device for monitoring.</span></td></tr>';
}

// ── BROADBAND CONNECTION MANAGEMENT ──────────────────────────
function bbStatusBadge(s) { return s === 'Active' ? '<span class="badge bok">🟢 Active</span>' : s === 'Inactive' ? '<span class="badge badge">⚫ Inactive</span>' : s === 'Suspended' ? '<span class="badge blow">⏸️ Suspended</span>' : '<span class="badge bout">❌ Terminated</span>'; }
function daysLeft(dateStr) { if (!dateStr) return null; const d = Math.ceil((new Date(dateStr) - Date.now()) / (1000 * 86400)); return d; }

function rBBDash() {
  const bbs = db.bbConns || [];
  const active = bbs.filter(b => b.status === 'Active').length;
  const inactive = bbs.filter(b => b.status === 'Inactive').length;
  const suspended = bbs.filter(b => b.status === 'Suspended').length;
  const totalCost = bbs.reduce((s, b) => s + b.cost, 0);
  const now = Date.now();
  const expiring = bbs.filter(b => b.cend && b.status === 'Active' && daysLeft(b.cend) <= 30 && daysLeft(b.cend) >= 0);
  document.getElementById('bb-kg').innerHTML =
    kpi('Total Connections', bbs.length, 'all broadband links', '#0ea5e9') +
    kpi('Active', active, 'currently active', '#22c55e') +
    kpi('Expiring (30d)', expiring.length, 'contracts expiring soon', '#f59e0b') +
    kpi('Monthly Cost', 'QAR ' + totalCost.toFixed(2), 'total monthly spend', '#a855f7');
  const expWrap = document.getElementById('bb-exp-wrap');
  if (expiring.length) {
    expWrap.style.display = 'block';
    document.getElementById('bb-exp-c').textContent = expiring.length;
    document.getElementById('bb-exp-tb').innerHTML = expiring.map(b => { const dl = daysLeft(b.cend); return `<tr style="background:rgba(245,158,11,.04)"><td style="font-family:var(--mono);font-weight:600">${b.ref}</td><td>${b.provider}</td><td style="font-family:var(--mono);font-size:.73rem">${b.svcnum || '—'}</td><td>${b.plan || '—'}</td><td>${b.branch || '—'}</td><td style="font-family:var(--mono)">${b.cend}</td><td><span class="badge blow" style="font-weight:700">${dl}d</span></td><td>${bbStatusBadge(b.status)}</td></tr>`; }).join('');
  } else { expWrap.style.display = 'none'; }
  const activeConns = bbs.filter(b => b.status === 'Active').slice(0, 8);
  document.getElementById('bb-dash-tb').innerHTML = activeConns.length ? activeConns.map(b => `
    <tr><td style="font-family:var(--mono);font-size:.73rem">${b.ref}</td><td><strong>${b.provider}</strong></td><td style="font-family:var(--mono);font-size:.73rem">${b.svcnum || '—'}</td><td><span class="badge binfo">${b.ctype}</span></td><td style="font-size:.73rem">${b.plan || '—'}</td><td style="font-size:.73rem">${b.branch || '—'}</td><td>${bbStatusBadge(b.status)}</td></tr>
  `).join('') : '<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--muted)">No active connections</td></tr>';
  const acts = (db.activity || []).filter(a => a.module === 'bb' || a.module === 'telecom').slice(0, 10);
  document.getElementById('bb-feed').innerHTML = acts.length ? acts.map(a => `<div class="feed-item"><span class="fi">${a.icon || '🌐'}</span><div><div style="font-size:.78rem">${a.message}</div><div style="font-size:.65rem;color:var(--muted)">${a.user_name} · ${new Date(a.created_at).toLocaleString('en-GB')}</div></div></div>`).join('') : '<div style="text-align:center;padding:26px;color:var(--muted)">No recent events</div>';
}

function rBBList(s = '', filter = 'All') {
  let bbs = db.bbConns || [];
  if (filter === 'Active') bbs = bbs.filter(b => b.status === 'Active');
  if (s) bbs = bbs.filter(b => Object.values(b).some(v => String(v).toLowerCase().includes(s)));
  const tbId = filter === 'Active' ? 'bbactive-tb' : 'bblist-tb';
  const cntId = filter === 'Active' ? 'bbactive-count' : 'bblist-count';
  document.getElementById(cntId).textContent = bbs.length;
  document.getElementById(tbId).innerHTML = bbs.length ? bbs.map(b => `
    <tr onclick="viewBB('${b.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${b.ref || '—'}</td>
      <td><strong>${b.provider}</strong></td>
      <td style="font-size:.73rem">${b.account || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${b.svcnum || '—'}</td>
      <td><span class="badge binfo">${b.ctype}</span></td>
      <td style="font-size:.73rem">${b.plan || '—'}</td>
      <td style="font-family:var(--mono);text-align:center">${b.bdown}</td>
      <td style="font-family:var(--mono);text-align:center">${b.bup}</td>
      <td style="font-family:var(--mono);font-size:.72rem">${b.ip || '—'}</td>
      <td><span class="badge ${b.iptype === 'Static' ? 'bpur' : 'badge'}">${b.iptype}</span></td>
      <td style="font-size:.73rem">${b.branch || '—'}</td>
      <td style="font-size:.73rem">${b.dept || '—'}</td>
      <td style="font-size:.73rem">${b.asgn || '—'}</td>
      <td style="font-family:var(--mono)">QAR ${b.cost.toFixed(2)}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${b.cend || '—'}</td>
      <td>${bbStatusBadge(b.status)}</td>
      <td onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editBB('${b.id}')">✏️</button> <button class="btn bd bs bi" onclick="delBB('${b.id}')">🗑️</button></td>
    </tr>
  `).join('') : '<tr><td colspan="17" style="text-align:center;padding:40px;color:var(--muted)">No connections found</td></tr>';
}

function rBBExp(s = '') {
  let bbs = (db.bbConns || []).filter(b => b.status === 'Terminated');
  if (s) bbs = bbs.filter(b => (b.provider + b.account + b.ctype + b.plan + b.branch + b.location + b.asgn + b.ref).toLowerCase().includes(s));
  document.getElementById('bbexp-count').textContent = bbs.length;
  document.getElementById('bbexp-tb').innerHTML = bbs.length ? bbs.map(b => `
    <tr onclick="viewBB('${b.id}')" style="cursor:pointer;background:rgba(239,68,68,.03)">
      <td style="font-family:var(--mono);font-weight:600">${b.ref || '—'}</td>
      <td><strong>${b.provider}</strong></td>
      <td style="font-size:.73rem;color:var(--muted)">${b.account || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${b.svcnum || '—'}</td>
      <td><span class="badge binfo">${b.ctype || '—'}</span></td>
      <td style="font-size:.73rem">${b.plan || '—'}</td>
      <td style="font-size:.73rem">${b.branch || '—'}</td>
      <td style="font-size:.73rem">${b.location || '—'}</td>
      <td style="font-size:.73rem">${b.asgn || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${b.cend || '—'}</td>
      <td style="font-family:var(--mono)">QAR ${(b.cost || 0).toFixed(2)}</td>
      <td>${bbStatusBadge(b.status)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editBB('${b.id}')">✏️</button><button class="btn bd bs bi" onclick="delBB('${b.id}')">🗑️</button></div></td>
    </tr>
  `).join('') : '<tr><td colspan="13" style="text-align:center;padding:40px;color:var(--muted)">No terminated connections found</td></tr>';
}

function rBBReps() {
  const bbs = db.bbConns || [];
  const byProvider = {};
  bbs.forEach(b => {
    if (!byProvider[b.provider]) byProvider[b.provider] = { active: 0, inactive: 0, suspended: 0, terminated: 0, total: 0, cost: 0 };
    byProvider[b.provider][b.status.toLowerCase()] = (byProvider[b.provider][b.status.toLowerCase()] || 0) + 1;
    byProvider[b.provider].total++;
    byProvider[b.provider].cost += b.cost;
  });
  const active = bbs.filter(b => b.status === 'Active').length;
  const inactive = bbs.filter(b => b.status === 'Inactive').length;
  const suspended = bbs.filter(b => b.status === 'Suspended').length;
  const terminated = bbs.filter(b => b.status === 'Terminated').length;
  const totalCost = bbs.reduce((s, b) => s + b.cost, 0);
  document.getElementById('bbrep-kg').innerHTML =
    kpi('Total Connections', bbs.length, 'all providers', '#0ea5e9') +
    kpi('Active', active, 'live connections', '#22c55e') +
    kpi('Suspended / Inactive', suspended + inactive, 'non-live', '#f59e0b') +
    kpi('Total Monthly Cost', 'QAR ' + totalCost.toFixed(2), 'across all connections', '#a855f7');
  document.getElementById('bbrep-tb').innerHTML = Object.entries(byProvider).map(([p, v]) => `
    <tr>
      <td><strong>${p}</strong></td>
      <td style="font-family:var(--mono);color:var(--green)">${v.active || 0}</td>
      <td style="font-family:var(--mono);color:var(--muted)">${v.inactive || 0}</td>
      <td style="font-family:var(--mono);color:var(--yellow)">${v.suspended || 0}</td>
      <td style="font-family:var(--mono);color:var(--red)">${v.terminated || 0}</td>
      <td style="font-family:var(--mono);font-weight:700">${v.total}</td>
      <td style="font-family:var(--mono)">QAR ${v.cost.toFixed(2)}</td>
    </tr>
  `).join('') || '<tr><td colspan="7" style="text-align:center;padding:26px;color:var(--muted)">No data</td></tr>';
}

function openAddBB() { eBBId = null; document.getElementById('bb-modal-title').textContent = 'Add Broadband Connection';['bb-provider', 'bb-account', 'bb-svcnum', 'bb-plan', 'bb-bdown', 'bb-bup', 'bb-ip', 'bb-location', 'bb-branch', 'bb-dept', 'bb-asgn', 'bb-ispname', 'bb-ispphone', 'bb-cost', 'bb-rmake', 'bb-rmodel', 'bb-rserial', 'bb-notes'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); document.getElementById('bb-ctype').value = 'Fiber'; document.getElementById('bb-iptype').value = 'Dynamic'; document.getElementById('bb-status').value = 'Active'; document.getElementById('bb-cstart').value = ''; document.getElementById('bb-cend').value = ''; document.getElementById('bb-instdate').value = ''; oM('m-bb'); }

function editBB(id) { const b = db.bbConns.find(x => x.id === id); if (!b) return; eBBId = id; document.getElementById('bb-modal-title').textContent = 'Edit Broadband Connection'; document.getElementById('bb-provider').value = b.provider; document.getElementById('bb-account').value = b.account; document.getElementById('bb-svcnum').value = b.svcnum; document.getElementById('bb-ctype').value = b.ctype; document.getElementById('bb-plan').value = b.plan; document.getElementById('bb-bdown').value = b.bdown; document.getElementById('bb-bup').value = b.bup; document.getElementById('bb-ip').value = b.ip; document.getElementById('bb-iptype').value = b.iptype; document.getElementById('bb-location').value = b.location; document.getElementById('bb-branch').value = b.branch; document.getElementById('bb-dept').value = b.dept; document.getElementById('bb-asgn').value = b.asgn; document.getElementById('bb-ispname').value = b.ispname; document.getElementById('bb-ispphone').value = b.ispphone; document.getElementById('bb-cost').value = b.cost; document.getElementById('bb-cstart').value = b.cstart; document.getElementById('bb-cend').value = b.cend; document.getElementById('bb-instdate').value = b.instdate; document.getElementById('bb-rmake').value = b.rmake; document.getElementById('bb-rmodel').value = b.rmodel; document.getElementById('bb-rserial').value = b.rserial; document.getElementById('bb-status').value = b.status; document.getElementById('bb-notes').value = b.notes; oM('m-bb'); }

async function saveBB() {
  const provider = document.getElementById('bb-provider').value.trim();
  if (!provider) return toast('Provider is required', 'error');
  const payload = {
    provider,
    account_number: document.getElementById('bb-account').value.trim() || null,
    service_number: document.getElementById('bb-svcnum').value.trim() || null,
    connection_type: document.getElementById('bb-ctype').value,
    plan_name: document.getElementById('bb-plan').value.trim() || null,
    bandwidth_down: parseInt(document.getElementById('bb-bdown').value) || 0,
    bandwidth_up: parseInt(document.getElementById('bb-bup').value) || 0,
    ip_address: document.getElementById('bb-ip').value.trim() || null,
    ip_type: document.getElementById('bb-iptype').value,
    location: document.getElementById('bb-location').value.trim() || null,
    branch: document.getElementById('bb-branch').value.trim() || null,
    department: document.getElementById('bb-dept').value.trim() || null,
    assigned_to: document.getElementById('bb-asgn').value.trim() || null,
    isp_contact_name: document.getElementById('bb-ispname').value.trim() || null,
    isp_contact_phone: document.getElementById('bb-ispphone').value.trim() || null,
    monthly_cost: parseFloat(document.getElementById('bb-cost').value) || 0,
    contract_start: document.getElementById('bb-cstart').value || null,
    contract_end: document.getElementById('bb-cend').value || null,
    installation_date: document.getElementById('bb-instdate').value || null,
    router_make: document.getElementById('bb-rmake').value.trim() || null,
    router_model: document.getElementById('bb-rmodel').value.trim() || null,
    router_serial: document.getElementById('bb-rserial').value.trim() || null,
    status: document.getElementById('bb-status').value,
    notes: document.getElementById('bb-notes').value.trim() || null,
    created_by: cu.name
  };
  try {
    if (eBBId) await api('PUT', `/api/broadband/${eBBId}`, payload);
    else await api('POST', '/api/broadband', payload);
    cM('m-bb'); await loadAll(); toast(eBBId ? 'Connection updated' : 'Connection added', 'success'); render();
  } catch (e) { toast(e.message, 'error'); }
}

async function delBB(id) {
  const b = db.bbConns.find(x => x.id === id);
  if (!b || !confirm(`Delete connection "${b.ref} — ${b.provider}"?`)) return;
  try { await api('DELETE', `/api/broadband/${id}`); await loadAll(); toast('Connection deleted', 'success'); render(); }
  catch (e) { toast(e.message, 'error'); }
}

function bbUpgStatusBadge(s) { if (s === 'Pending') return `<span class="badge blow">⏳ Pending</span>`; if (s === 'Active') return `<span class="badge bok">🟢 Active</span>`; if (s === 'Completed') return `<span class="badge bteal">✅ Completed</span>`; return `<span class="badge bout">❌ Cancelled</span>`; }

function rBBUpgrade(s = '') {
  let bbs = db.bbUpgrades || [];
  if (s) bbs = bbs.filter(b => Object.values(b).some(v => String(v).toLowerCase().includes(s)));
  const cnt = document.getElementById('bbupgrade-count'); if (cnt) cnt.textContent = bbs.length;
  const tb = document.getElementById('bbupgrade-tb'); if (!tb) return;
  tb.innerHTML = bbs.length ? bbs.map(b => `
    <tr onclick="viewBBUpg('${b.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.73rem;font-weight:600">${b.ref || '—'}</td>
      <td><strong>${b.provider}</strong></td>
      <td style="font-size:.73rem">${b.account || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${b.svcnum || '—'}</td>
      <td><span class="badge binfo">${b.ctype}</span></td>
      <td style="font-size:.73rem">${b.curPlan || '—'}</td>
      <td style="font-size:.73rem;color:var(--cyan);font-weight:600">${b.upgPlan || '—'}</td>
      <td style="font-family:var(--mono);text-align:center">${b.bdown || '—'}</td>
      <td style="font-size:.73rem">${b.branch || '—'}</td>
      <td style="font-size:.73rem">${b.dept || '—'}</td>
      <td style="font-size:.73rem">${b.asgn || '—'}</td>
      <td style="font-family:var(--mono)">QAR ${(b.cost || 0).toFixed(2)}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${b.actDate || '—'}</td>
      <td>${bbUpgStatusBadge(b.status)}</td>
      <td><div style="display:flex;gap:3px" onclick="event.stopPropagation()"><button class="btn bg bs bi" onclick="editBBUpgrade('${b.id}')">✏️</button><button class="btn bd bs bi" onclick="delBBUpgrade('${b.id}')">🗑️</button></div></td>
    </tr>`).join('') : '<tr><td colspan="15" style="text-align:center;padding:40px;color:var(--muted)">No upgrades found</td></tr>';
}

function exportBBExcel() {
  const bbs = db.bbConns || [];
  let csv = '﻿Ref,Provider,Account,Service Number,Type,Plan,Down (Mbps),Up (Mbps),IP Address,IP Type,Location,Branch,Department,Assigned To,ISP Contact,ISP Phone,Monthly Cost,Contract Start,Contract End,Install Date,Router Make,Router Model,Router Serial,Status,Notes\n';
  bbs.forEach(b => { csv += `"${b.ref}","${b.provider}","${b.account}","${b.svcnum || ''}","${b.ctype}","${b.plan}","${b.bdown}","${b.bup}","${b.ip}","${b.iptype}","${b.location}","${b.branch}","${b.dept}","${b.asgn}","${b.ispname}","${b.ispphone}","${b.cost.toFixed(2)}","${b.cstart}","${b.cend}","${b.instdate}","${b.rmake}","${b.rmodel}","${b.rserial}","${b.status}","${(b.notes || '').replace(/"/g, '""')}"\n`; });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `Broadband_Report_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}

loadUsers().then(() => { renderLogin(); });
// ── TECHNICAL SUPPORT ──────────────────────────────────────────
let edSupId = null;
function stBadge(s) {
  if (s === 'open') return `<span class="badge bout">Open</span>`;
  if (s === 'in_progress') return `<span class="badge blow">In Progress</span>`;
  if (s === 'resolved') return `<span class="badge bteal">Resolved</span>`;
  return `<span class="badge bg">Closed</span>`;
}
function spBadge(p) {
  if (p === 'critical') return `<span class="badge bout">Critical</span>`;
  if (p === 'high') return `<span class="badge blow">High</span>`;
  if (p === 'medium') return `<span class="badge binfo">Medium</span>`;
  return `<span class="badge bg">Low</span>`;
}
function rSupDash() {
  const tix = db.supportTickets || [];
  const open = tix.filter(t => t.status === 'open' || t.status === 'in_progress').length;
  const high = tix.filter(t => t.pri === 'high' || t.pri === 'critical').length;
  const closed = tix.filter(t => t.status === 'resolved' || t.status === 'closed').length;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const rems = db.supReminders || [];
  const pendingRems = rems.filter(r => !r.done);
  const overdueRems = rems.filter(r => !r.done && new Date(r.remindAt) < today);
  const kgrid = document.getElementById('sup-kg');
  if (kgrid) kgrid.innerHTML =
    kpi('Total Tickets', tix.length, 'all time', '#14b8a6') +
    kpi('Open Tickets', open, 'awaiting action', '#ef4444') +
    kpi('High Priority', high, 'urgent', '#f59e0b') +
    kpi('Resolved', closed, 'completed', '#22c55e') +
    kpi('Reminders', pendingRems.length, overdueRems.length ? `${overdueRems.length} overdue` : 'pending', '#eab308');

  // Reminders banner
  const remWrap = document.getElementById('sup-rem-wrap');
  if (remWrap) remWrap.style.display = pendingRems.length ? '' : 'none';
  const remCnt = document.getElementById('sup-rem-c'); if (remCnt) remCnt.textContent = pendingRems.length;
  const remTb = document.getElementById('sup-rem-tb');
  if (remTb) remTb.innerHTML = pendingRems.length ? [...pendingRems].sort((a, b) => new Date(a.remindAt) - new Date(b.remindAt)).map(r => {
    const isOverdue = new Date(r.remindAt) < today;
    const priColor = r.priority === 'high' ? 'var(--red)' : r.priority === 'low' ? 'var(--muted)' : 'var(--yellow)';
    return `<tr>
      <td><strong>${r.title}</strong>${r.notes ? `<div style="font-size:.64rem;color:var(--muted)">${r.notes.slice(0, 60)}</div>` : ''}</td>
      <td style="font-family:var(--mono);font-size:.68rem;color:var(--muted)">${r.ticketRef || '—'}</td>
      <td style="font-size:.74rem">${r.asgn || '—'}</td>
      <td style="font-family:var(--mono);font-size:.68rem;${isOverdue ? 'color:var(--red);font-weight:700' : ''}">${r.remindAt || '—'}${isOverdue ? ' ⚠️' : ''}</td>
      <td><span style="font-size:.69rem;font-weight:600;color:${priColor}">${r.priority?.toUpperCase() || '—'}</span></td>
      <td><button class="btn bg bs" style="font-size:.65rem;padding:3px 8px" onclick="navTo('supreminder','support')">View →</button></td>
    </tr>`;
  }).join('') : '';

  const recent = [...tix].sort((a, b) => b.ca - a.ca).slice(0, 8);
  const rtb = document.getElementById('sup-recent-tb');
  if (rtb) rtb.innerHTML = recent.length ? recent.map(t => `
    <tr>
      <td style="font-family:var(--mono);font-size:.68rem">${t.tno}</td>
      <td><strong>${t.sub}</strong></td>
      <td>${spBadge(t.pri)}</td>
      <td>${t.req}</td>
      <td>${stBadge(t.status)}</td>
    </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--muted)">No recent tickets</td></tr>';

  const priStats = {}; tix.forEach(t => priStats[t.pri] = (priStats[t.pri] || 0) + 1);
  const ptb = document.getElementById('sup-pri-tb');
  if (ptb) ptb.innerHTML = ['critical', 'high', 'medium', 'low'].map(p => `
    <tr><td>${spBadge(p)}</td><td style="font-weight:600">${priStats[p] || 0}</td></tr>`).join('');

  const catStats = {}; tix.forEach(t => catStats[t.cat] = (catStats[t.cat] || 0) + 1);
  const ctb = document.getElementById('sup-cat-tb');
  if (ctb) ctb.innerHTML = Object.entries(catStats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `
    <tr><td>${c}</td><td style="font-weight:600">${v}</td></tr>`).join('');

  renderModuleFeed('sup-feed', 'support');
}
function reqThroughBadge(v) {
  const map = {
    'Verbal': ['#6366f1', '🗣️'],
    'Telecom': ['#0ea5e9', '📞'],
    'Mail': ['#f59e0b', '📧'],
    'Com Chat': ['#14b8a6', '💬'],
    'Ticket': ['#8b5cf6', '🎫'],
  };
  const [color, icon] = map[v] || ['#64748b', '❓'];
  return `<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:20px;font-size:.69rem;font-weight:600;background:${color}18;color:${color};border:1px solid ${color}33;white-space:nowrap">${icon} ${v || '—'}</span>`;
}
function rSupTickets(s = '') {
  let tix = [...(db.supportTickets || [])];
  if (s) tix = tix.filter(t => t.sub.toLowerCase().includes(s) || (t.tno || '').toLowerCase().includes(s) || (t.req || '').toLowerCase().includes(s) || (t.cat || '').toLowerCase().includes(s) || (t.asgn || '').toLowerCase().includes(s));
  const stat = document.querySelector('#sup-status-filters .cs')?.dataset.supStat || 'all';
  if (stat !== 'all') tix = tix.filter(t => t.status === stat);

  const countEl = document.getElementById('sup-count');
  if (countEl) countEl.textContent = tix.length;
  const stb = document.getElementById('sup-tb');
  if (stb) stb.innerHTML = tix.length ? tix.map(t => `
    <tr onclick="viewTicket('${t.id}')" style="cursor:pointer">
      <td style="font-family:var(--mono);font-size:.68rem">${t.tno}</td>
      <td><strong>${t.sub}</strong></td>
      <td><span class="badge binfo">${t.cat}</span></td>
      <td>${spBadge(t.pri)}</td>
      <td>${t.req}</td>
      <td>${reqThroughBadge(t.reqThrough || 'Verbal')}</td>
      <td>${t.asgn || '—'}</td>
      <td style="font-size:.65rem;color:var(--muted)">${new Date(t.ca).toLocaleDateString()}</td>
      <td>${stBadge(t.status)}</td>
      <td>
        <div style="display:flex;gap:4px" onclick="event.stopPropagation()">
          <button class="btn bs" onclick="editTicket('${t.id}')">✏️</button>
          <button class="btn bs" onclick="deleteTicket('${t.id}')">🗑️</button>
        </div>
      </td>
    </tr>`).join('') : '<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--muted)">No tickets found</td></tr>';
}
function rSupReps() {
  const tix = db.supportTickets || [];
  const open = tix.filter(t => t.status === 'open' || t.status === 'in_progress').length;
  const res = tix.filter(t => t.status === 'resolved' || t.status === 'closed').length;
  const rkg = document.getElementById('suprep-kg');
  if (rkg) rkg.innerHTML = kpi('Total Tickets', tix.length, 'all time', '#14b8a6') +
    kpi('Resolution Rate', tix.length ? (res / tix.length * 100).toFixed(0) + '%' : '0%', 'tickets resolved', '#22c55e');

  const cats = [...new Set(tix.map(t => t.cat))];
  const ctb = document.getElementById('suprep-cat-tb');
  if (ctb) ctb.innerHTML = cats.map(c => {
    const ct = tix.filter(t => t.cat === c);
    return `<tr><td>${c}</td><td>${ct.length}</td><td>${ct.filter(t => t.status === 'open' || t.status === 'in_progress').length}</td><td>${ct.filter(t => t.status === 'resolved' || t.status === 'closed').length}</td></tr>`;
  }).join('');

  const techs = [...new Set(tix.map(t => t.asgn).filter(x => x))];
  const ttb = document.getElementById('suprep-tech-tb');
  if (ttb) ttb.innerHTML = techs.map(tech => {
    const tt = tix.filter(t => t.asgn === tech);
    return `<tr><td>${tech}</td><td>${tt.length}</td><td>${tt.filter(t => t.status === 'resolved' || t.status === 'closed').length}</td></tr>`;
  }).join('');

  const ptb = document.getElementById('suprep-perf-tb');
  if (ptb) ptb.innerHTML = `
    <tr><td>Average Resolution Time</td><td style="font-weight:600">4.2 Hours</td><td>< 8 Hours</td></tr>
    <tr><td>First Response Time</td><td style="font-weight:600">18 Mins</td><td>< 30 Mins</td></tr>
    <tr><td>SLA Compliance</td><td style="font-weight:600">94%</td><td>> 90%</td></tr>
  `;
}
function openAddTicket() {
  edSupId = null;
  document.getElementById('supmt').textContent = 'Raise Support Ticket';
  ['sup-subject', 'sup-desc', 'sup-contact', 'sup-dept', 'sup-loc', 'sup-asgn', 'sup-res'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const reqEl = document.getElementById('sup-req'); if (reqEl) reqEl.value = cu ? cu.name : '';
  document.getElementById('sup-cat').value = 'Hardware';
  document.getElementById('sup-pri').value = 'medium';
  document.getElementById('sup-status').value = 'open';
  document.getElementById('sup-req-through').value = 'Verbal';
  oM('m-support');
}
function editTicket(id) {
  const t = db.supportTickets.find(x => x.id == id);
  if (!t) return;
  edSupId = id;
  document.getElementById('supmt').textContent = 'Edit Ticket: ' + t.tno;
  document.getElementById('sup-subject').value = t.sub;
  document.getElementById('sup-desc').value = t.desc;
  document.getElementById('sup-cat').value = t.cat;
  document.getElementById('sup-pri').value = t.pri;
  document.getElementById('sup-status').value = t.status;
  document.getElementById('sup-req').value = t.req;
  document.getElementById('sup-contact').value = t.contact;
  document.getElementById('sup-dept').value = t.dept;
  document.getElementById('sup-loc').value = t.loc;
  document.getElementById('sup-asgn').value = t.asgn;
  document.getElementById('sup-res').value = t.res_notes;
  document.getElementById('sup-req-through').value = t.reqThrough || 'Verbal';
  oM('m-support');
}
async function saveTicket() {
  const f = {
    subject: document.getElementById('sup-subject').value,
    description: document.getElementById('sup-desc').value,
    category: document.getElementById('sup-cat').value,
    priority: document.getElementById('sup-pri').value,
    status: document.getElementById('sup-status').value,
    requested_by: document.getElementById('sup-req').value,
    contact_number: document.getElementById('sup-contact').value,
    department: document.getElementById('sup-dept').value,
    location: document.getElementById('sup-loc').value,
    assigned_to: document.getElementById('sup-asgn').value,
    resolution_notes: document.getElementById('sup-res').value,
    requested_through: document.getElementById('sup-req-through').value,
    created_by: cu ? cu.name : 'System'
  };
  if (!f.subject || !f.requested_by) return toast('Subject and Requested By are required', 'error');
  try {
    const res = await api(edSupId ? 'PUT' : 'POST', edSupId ? `/api/support-tickets/${edSupId}` : '/api/support-tickets', f);
    if (res.error) throw new Error(res.error);
    toast(edSupId ? 'Ticket updated' : 'Ticket raised successfully', 'success');
    cM('m-support');
    loadAll().then(() => { render(); });
  } catch (e) { toast(e.message, 'error'); }
}
async function deleteTicket(id) {
  if (!confirm('Delete this ticket?')) return;
  try {
    await api('DELETE', `/api/support-tickets/${id}`, { created_by: cu ? cu.name : 'System' });
    toast('Ticket deleted', 'success');
    loadAll().then(() => { render(); });
  } catch (e) { toast(e.message, 'error'); }
}
function exportSupExcel() {
  const tix = db.supportTickets || [];
  if (!tix.length) return toast('No data to export', 'bout');
  let csv = 'Ticket #,Subject,Category,Priority,Requested By,Assigned To,Status,Resolution Notes,Created At\n';
  tix.forEach(t => {
    csv += `"${t.tno}","${t.sub}","${t.cat}","${t.pri}","${t.req}","${t.asgn}","${t.status}","${(t.res_notes || '').replace(/"/g, '""')}","${new Date(t.ca).toLocaleString()}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `Support_Tickets_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}
document.getElementById('sup-status-filters')?.addEventListener('click', e => {
  if (e.target.classList.contains('chip')) {
    document.querySelectorAll('#sup-status-filters .chip').forEach(x => x.classList.remove('cs'));
    e.target.classList.add('cs');
    render();
  }
});

// ── SUPPORT REMINDERS ─────────────────────────────────────────
let edRemId = null;
function rSupReminder(s = '') {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let rems = [...(db.supReminders || [])];
  if (s) rems = rems.filter(r => r.title.toLowerCase().includes(s) || (r.notes || '').toLowerCase().includes(s) || (r.asgn || '').toLowerCase().includes(s) || (r.ticketRef || '').toLowerCase().includes(s));
  const filt = document.querySelector('#suprem-filters .cs')?.dataset.remFilt || 'all';
  if (filt === 'pending') rems = rems.filter(r => !r.done);
  else if (filt === 'done') rems = rems.filter(r => r.done);
  else if (filt === 'overdue') rems = rems.filter(r => !r.done && new Date(r.remindAt) < today);

  const total = (db.supReminders || []).length;
  const pending = (db.supReminders || []).filter(r => !r.done).length;
  const done = (db.supReminders || []).filter(r => r.done).length;
  const overdue = (db.supReminders || []).filter(r => !r.done && new Date(r.remindAt) < today).length;
  const kgEl = document.getElementById('suprem-kg');
  const miniKpi = (label, val, color, icon) => `<div style="display:flex;align-items:center;gap:10px;background:var(--card);border:1px solid var(--border);border-radius:10px;padding:9px 14px;flex:1;min-width:110px;position:relative;overflow:hidden">
    <div style="width:32px;height:32px;border-radius:8px;background:${color}18;display:flex;align-items:center;justify-content:center;font-size:.95rem;flex-shrink:0">${icon}</div>
    <div><div style="font-size:1.15rem;font-weight:700;color:${color};line-height:1">${val}</div><div style="font-size:.6rem;font-family:var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.6px;margin-top:2px">${label}</div></div>
    <div style="position:absolute;top:-12px;right:-12px;width:44px;height:44px;border-radius:50%;background:${color};opacity:.08;filter:blur(10px)"></div>
  </div>`;
  if (kgEl) kgEl.innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:4px">${miniKpi('Total', total, '#14b8a6', '🔔')}${miniKpi('Pending', pending, '#f59e0b', '⏳')}${miniKpi('Overdue', overdue, '#ef4444', '⚠️')}${miniKpi('Done', done, '#22c55e', '✅')}</div>`;

  const priColor = p => p === 'high' ? '#ef4444' : p === 'medium' ? '#f59e0b' : '#22c55e';
  const priBadge = p => `<span style="padding:2px 8px;border-radius:20px;font-size:.68rem;font-weight:600;background:${priColor(p)}18;color:${priColor(p)};border:1px solid ${priColor(p)}33">${p === 'high' ? '🔴' : p === 'medium' ? '🟡' : '🟢'} ${p.charAt(0).toUpperCase() + p.slice(1)}</span>`;

  const tb = document.getElementById('suprem-tb');
  if (!tb) return;
  if (!rems.length) { tb.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--muted)">No reminders found</td></tr>'; return; }
  tb.innerHTML = rems.map(r => {
    const rd = new Date(r.remindAt); rd.setHours(0, 0, 0, 0);
    const isOverdue = !r.done && rd < today;
    const isDueToday = !r.done && rd.getTime() === today.getTime();
    const rowStyle = isOverdue ? 'background:rgba(239,68,68,.04)' : isDueToday ? 'background:rgba(245,158,11,.04)' : '';
    const dateStr = new Date(r.remindAt + 'T00:00:00').toLocaleDateString();
    const timeFmt = r.remindTime ? (() => { const [h, m] = r.remindTime.split(':'); const hr = +h; return `${hr % 12 || 12}:${m} ${hr < 12 ? 'AM' : 'PM'}`; })() : '—';
    const dateBadge = isOverdue
      ? `<span style="color:#ef4444;font-weight:600;font-size:.72rem">⚠️ ${dateStr}</span>`
      : isDueToday
        ? `<span style="color:#f59e0b;font-weight:600;font-size:.72rem">📅 Today</span>`
        : `<span style="font-size:.72rem;color:var(--muted)">${dateStr}</span>`;
    return `<tr onclick="viewReminder('${r.id}')" style="cursor:pointer;${rowStyle}">
      <td><span style="${r.done ? 'text-decoration:line-through;color:var(--muted)' : 'font-weight:500'}">${r.title}</span></td>
      <td style="font-size:.72rem;color:var(--muted);max-width:180px">${r.notes || '—'}</td>
      <td>${dateBadge}</td>
      <td style="font-size:.72rem;color:var(--text);white-space:nowrap">🕐 ${timeFmt}</td>
      <td>${priBadge(r.priority)}</td>
      <td style="font-size:.72rem">${r.ticketRef ? `<span style="font-family:var(--mono);background:var(--surface);border:1px solid var(--border);padding:2px 6px;border-radius:5px">${r.ticketRef}</span>` : '—'}</td>
      <td style="font-size:.72rem">${r.asgn || '—'}</td>
      <td>${r.done ? '<span style="color:#22c55e;font-weight:600;font-size:.72rem">✅ Done</span>' : '<span style="color:#f59e0b;font-weight:600;font-size:.72rem">⏳ Pending</span>'}</td>
      <td>
        <div style="display:flex;gap:4px" onclick="event.stopPropagation()">
          <button class="btn bs" title="${r.done ? 'Mark Pending' : 'Mark Done'}" onclick="toggleReminderDone('${r.id}')">${r.done ? '↩️' : '✅'}</button>
          <button class="btn bs" onclick="editReminder('${r.id}')">✏️</button>
          <button class="btn bs" onclick="deleteReminder('${r.id}')">🗑️</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}
function _nowTime() { const n = new Date(); return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; }
function openAddReminder() {
  edRemId = null;
  document.getElementById('remmt').textContent = 'Add Reminder';
  ['rem-title', 'rem-notes', 'rem-ticket', 'rem-asgn'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('rem-priority').value = 'medium';
  document.getElementById('rem-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('rem-time').value = _nowTime();
  document.getElementById('rem-done').checked = false;
  oM('m-reminder');
}
function editReminder(id) {
  const r = (db.supReminders || []).find(x => x.id === id);
  if (!r) return;
  edRemId = id;
  document.getElementById('remmt').textContent = 'Edit Reminder';
  document.getElementById('rem-title').value = r.title;
  document.getElementById('rem-notes').value = r.notes;
  document.getElementById('rem-date').value = r.remindAt;
  document.getElementById('rem-time').value = r.remindTime || _nowTime();
  document.getElementById('rem-priority').value = r.priority;
  document.getElementById('rem-ticket').value = r.ticketRef;
  document.getElementById('rem-asgn').value = r.asgn;
  document.getElementById('rem-done').checked = r.done;
  oM('m-reminder');
}
async function saveReminder() {
  const f = {
    title: document.getElementById('rem-title').value.trim(),
    notes: document.getElementById('rem-notes').value.trim(),
    remind_at: document.getElementById('rem-date').value,
    remind_time: document.getElementById('rem-time').value || _nowTime(),
    priority: document.getElementById('rem-priority').value,
    ticket_ref: document.getElementById('rem-ticket').value.trim(),
    assigned_to: document.getElementById('rem-asgn').value.trim(),
    is_done: document.getElementById('rem-done').checked,
    created_by: cu.name
  };
  if (!f.title || !f.remind_at) return toast('Title and date required', 'bout');
  try {
    await api(edRemId ? 'PUT' : 'POST', edRemId ? `/api/support-reminders/${edRemId}` : '/api/support-reminders', f);
    toast(edRemId ? 'Reminder updated' : 'Reminder added', 'bteal');
    cM('m-reminder');
    loadAll().then(() => { render(); updBadges(); });
  } catch (e) { toast(e.message, 'bout'); }
}
async function deleteReminder(id) {
  if (!confirm('Delete this reminder?')) return;
  try {
    await api('DELETE', `/api/support-reminders/${id}`);
    toast('Reminder deleted', 'bteal');
    loadAll().then(() => { render(); updBadges(); });
  } catch (e) { toast(e.message, 'bout'); }
}
async function toggleReminderDone(id) {
  const r = (db.supReminders || []).find(x => x.id === id);
  if (!r) return;
  try {
    await api('PUT', `/api/support-reminders/${id}`, { title: r.title, notes: r.notes, remind_at: r.remindAt, remind_time: r.remindTime, priority: r.priority, ticket_ref: r.ticketRef, assigned_to: r.asgn, is_done: !r.done });
    loadAll().then(() => { render(); updBadges(); });
  } catch (e) { toast(e.message, 'bout'); }
}
document.getElementById('suprem-filters')?.addEventListener('click', e => {
  if (e.target.classList.contains('chip')) {
    document.querySelectorAll('#suprem-filters .chip').forEach(x => x.classList.remove('cs'));
    e.target.classList.add('cs');
    render();
  }
});

// ── TASK MANAGEMENT ───────────────────────────────────────────
let edTaskId = null, taskActionId = null, taskActionType = null;

function taskTypeBadge(t) {
  if (t === 'daily') return '<span class="badge binfo">📅 Daily</span>';
  if (t === 'weekly') return '<span class="badge bpur">🗓️ Weekly</span>';
  if (t === 'monthly') return '<span class="badge blow">📆 Monthly</span>';
  return '<span class="badge bg">' + t + '</span>';
}
function repeatBadge(t) {
  if (!t.rtype || t.rtype === 'none') return '<span style="color:var(--muted);font-size:.72rem">—</span>';
  const icons = { daily: '🔁', weekly: '📅', monthly: '📆' };
  const days = t.rdays ? '<br><span style="font-size:.62rem;color:var(--muted)">' + t.rdays + '</span>' : '';
  return '<span class="repeat-badge repeat-' + t.rtype + '">' + icons[t.rtype] + ' ' + t.rtype.charAt(0).toUpperCase() + t.rtype.slice(1) + '</span>' + days;
}
function onRepeatTypeChange() {
  const rt = document.getElementById('task-repeat-type').value;
  const wrap = document.getElementById('task-repeat-days-wrap');
  const label = document.getElementById('task-repeat-days-label');
  const ui = document.getElementById('task-repeat-days-ui');
  if (rt === 'none') { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  if (rt === 'daily') {
    label.textContent = 'Repeat Info';
    ui.innerHTML = '<span style="font-size:.75rem;color:var(--muted)">Repeats every day</span>';
  } else if (rt === 'weekly') {
    label.textContent = 'Repeat Days';
    ui.innerHTML = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d =>
      '<button type="button" class="rday-btn" data-day="' + d + '" onclick="toggleRDay(this)">' + d + '</button>'
    ).join(' ');
  } else if (rt === 'monthly') {
    label.textContent = 'Repeat Days (of month)';
    ui.innerHTML = '<input id="task-repeat-mdays" placeholder="e.g. 1, 5, 15, 28" style="background:var(--surface);border:1px solid var(--border);color:var(--text);font-family:var(--sans);font-size:.78rem;padding:7px 10px;border-radius:8px;outline:none;width:100%">';
  }
}
function toggleRDay(btn) { btn.classList.toggle('on'); }
function getRepeatDays() {
  const rt = document.getElementById('task-repeat-type').value;
  if (rt === 'none' || rt === 'daily') return null;
  if (rt === 'weekly') {
    const days = [...document.querySelectorAll('#task-repeat-days-ui .rday-btn.on')].map(b => b.dataset.day);
    return days.length ? days.join(',') : null;
  }
  if (rt === 'monthly') {
    const v = (document.getElementById('task-repeat-mdays')?.value || '').trim();
    return v || null;
  }
  return null;
}
function setRepeatUI(rtype, rdays) {
  const sel = document.getElementById('task-repeat-type');
  if (sel) sel.value = rtype || 'none';
  onRepeatTypeChange();
  if (rtype === 'weekly' && rdays) {
    const active = rdays.split(',').map(d => d.trim());
    document.querySelectorAll('#task-repeat-days-ui .rday-btn').forEach(btn => {
      btn.classList.toggle('on', active.includes(btn.dataset.day));
    });
  } else if (rtype === 'monthly' && rdays) {
    const inp = document.getElementById('task-repeat-mdays');
    if (inp) inp.value = rdays;
  }
}
function taskPriBadge(p) {
  if (p === 'critical') return '<span class="badge bout">🔴 Critical</span>';
  if (p === 'high') return '<span class="badge blow">🟠 High</span>';
  if (p === 'medium') return '<span class="badge binfo">🔵 Medium</span>';
  return '<span class="badge bg">🟢 Low</span>';
}
function taskStatusBadge(s) {
  if (s === 'completed') return '<span class="badge bok">✅ Done</span>';
  if (s === 'rejected') return '<span class="badge bout">❌ Rejected</span>';
  if (s === 'in_progress') return '<span class="badge blow">🔄 In Progress</span>';
  return '<span class="badge binfo">⏳ Pending</span>';
}

function rTaskDash() {
  const tasks = db.tasks || [];
  const total = tasks.length;
  const active = tasks.filter(t => t.status === 'pending' || t.status === 'in_progress').length;
  const done = tasks.filter(t => t.status === 'completed').length;
  const rejected = tasks.filter(t => t.status === 'rejected').length;
  const daily = tasks.filter(t => t.ttype === 'daily').length;
  const weekly = tasks.filter(t => t.ttype === 'weekly').length;
  const monthly = tasks.filter(t => t.ttype === 'monthly').length;
  const kg = document.getElementById('task-kg');
  if (kg) kg.innerHTML =
    kpi('Total Tasks', total, 'all scheduled tasks', '#8b5cf6') +
    kpi('Active', active, 'pending or in progress', '#3b82f6') +
    kpi('Done', done, 'completed tasks', '#22c55e') +
    kpi('Rejected', rejected, 'rejected tasks', '#ef4444') +
    kpi('Daily', daily, 'daily type', '#06b6d4') +
    kpi('Weekly', weekly, 'weekly type', '#a855f7') +
    kpi('Monthly', monthly, 'monthly type', '#f97316');

  const pendTb = document.getElementById('task-dash-pending-tb');
  if (pendTb) {
    const list = tasks.filter(t => t.status === 'pending' || t.status === 'in_progress').slice(0, 8);
    pendTb.innerHTML = list.length ? list.map(t => `
      <tr>
        <td><strong>${t.title}</strong></td>
        <td>${taskTypeBadge(t.ttype)}</td>
        <td>${taskPriBadge(t.pri)}</td>
        <td style="font-size:.75rem">${t.asgn || '—'}</td>
        <td style="font-family:var(--mono);font-size:.73rem">${t.due || '—'}</td>
        <td>${taskStatusBadge(t.status)}</td>
      </tr>`).join('') : '<tr><td colspan="6" style="text-align:center;padding:16px;color:var(--muted)">No active tasks</td></tr>';
  }
  const compTb = document.getElementById('task-dash-completed-tb');
  if (compTb) {
    const list = tasks.filter(t => t.status === 'completed' || t.status === 'rejected').slice(0, 8);
    compTb.innerHTML = list.length ? list.map(t => `
      <tr>
        <td><strong>${t.title}</strong></td>
        <td>${taskTypeBadge(t.ttype)}</td>
        <td>${taskPriBadge(t.pri)}</td>
        <td style="font-size:.75rem">${t.asgn || '—'}</td>
        <td>${taskStatusBadge(t.status)}</td>
      </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--muted)">No completed tasks</td></tr>';
  }
  renderModuleFeed('task-feed', 'task');
}

// ── Task Scheduler (active tasks: pending / in_progress) ──────
function rTaskScheduler(s = '') {
  let tasks = db.tasks || [];
  const typeChip = document.querySelector('#tasksched-type-filters .cs')?.dataset.schedType || 'all';
  const statusChip = document.querySelector('#tasksched-status-filters .cs')?.dataset.schedStatus || 'active';
  if (statusChip === 'active') tasks = tasks.filter(t => t.status === 'pending' || t.status === 'in_progress');
  if (typeChip !== 'all') tasks = tasks.filter(t => t.ttype === typeChip);
  if (s) tasks = tasks.filter(t => t.title.toLowerCase().includes(s) || (t.asgn || '').toLowerCase().includes(s) || (t.dept || '').toLowerCase().includes(s));
  const countEl = document.getElementById('tasksched-count');
  if (countEl) countEl.textContent = tasks.length;
  const tb = document.getElementById('tasksched-tb');
  if (!tb) return;
  tb.innerHTML = tasks.length ? tasks.map(t => `
    <tr onclick="viewTask('${t.id}')" style="cursor:pointer">
      <td>
        <strong>${t.title}</strong>
        ${t.desc ? '<br><span style="font-size:.68rem;color:var(--muted)">' + t.desc.substring(0, 55) + (t.desc.length > 55 ? '…' : '') + '</span>' : ''}
      </td>
      <td>${taskTypeBadge(t.ttype)}</td>
      <td>${taskPriBadge(t.pri)}</td>
      <td style="line-height:1.6">${repeatBadge(t)}</td>
      <td style="font-size:.76rem">${t.asgn || '—'}</td>
      <td style="font-size:.73rem">${t.dept || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${t.due || '—'}</td>
      <td>${taskStatusBadge(t.status)}</td>
      <td>
        <div style="display:flex;gap:4px" onclick="event.stopPropagation()">
          <button class="btn bs bi" style="background:rgba(34,197,94,.15);color:#22c55e;border:1px solid rgba(34,197,94,.3)" onclick="openTaskAction('${t.id}','completed')" title="Mark Done">✅</button>
          <button class="btn bs bi" style="background:rgba(239,68,68,.15);color:#ef4444;border:1px solid rgba(239,68,68,.3)" onclick="openTaskAction('${t.id}','rejected')" title="Reject">❌</button>
          <button class="btn bs bg bi" onclick="editTask('${t.id}')">✏️</button>
          <button class="btn bs bd bi" onclick="delTask('${t.id}')">🗑️</button>
        </div>
      </td>
    </tr>`).join('') : `
    <tr><td colspan="9" style="text-align:center;padding:50px;color:var(--muted)">
      <div style="font-size:1.5rem;margin-bottom:8px">🗂️</div>
      <div>No active tasks in the scheduler</div>
      <button class="btn bs" style="background:#8b5cf6;color:#fff;border-color:#8b5cf6;margin-top:10px" onclick="openAddTask()">+ Schedule a Task</button>
    </td></tr>`;
}

// ── Daily / Weekly / Monthly history (Done & Rejected only) ───
function rTaskList(type, s = '') {
  let tasks = (db.tasks || []).filter(t => t.ttype === type && (t.status === 'completed' || t.status === 'rejected'));
  const filterId = 'task' + type + '-status-filters';
  const stat = document.querySelector('#' + filterId + ' .cs')?.dataset.taskStatus || 'all';
  if (stat !== 'all') tasks = tasks.filter(t => t.status === stat);
  if (s) tasks = tasks.filter(t => t.title.toLowerCase().includes(s) || (t.asgn || '').toLowerCase().includes(s) || (t.remarks || '').toLowerCase().includes(s));
  const countEl = document.getElementById('task' + type + '-count');
  if (countEl) countEl.textContent = tasks.length;
  const tb = document.getElementById('task' + type + '-tb');
  if (!tb) return;
  tb.innerHTML = tasks.length ? tasks.map(t => `
    <tr onclick="viewTask('${t.id}')" style="cursor:pointer;${t.status === 'rejected' ? 'background:rgba(239,68,68,.03)' : ''}">
      <td><strong>${t.title}</strong>${t.desc ? '<br><span style="font-size:.68rem;color:var(--muted)">' + t.desc.substring(0, 55) + (t.desc.length > 55 ? '…' : '') + '</span>' : ''}</td>
      <td>${taskPriBadge(t.pri)}</td>
      <td style="font-size:.76rem">${t.asgn || '—'}</td>
      <td style="font-size:.73rem">${t.dept || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${t.comp ? new Date(t.comp).toLocaleDateString('en-GB') : '—'}</td>
      <td>${taskStatusBadge(t.status)}</td>
      <td style="font-size:.75rem;max-width:200px">${t.remarks ? '<span style="color:var(--text)">' + t.remarks + '</span>' : '<span style="color:var(--muted)">—</span>'}</td>
      <td onclick="event.stopPropagation()"><button class="btn bs bg bi" onclick="editTask('${t.id}')">✏️</button></td>
    </tr>`).join('') : `
    <tr><td colspan="8" style="text-align:center;padding:40px;color:var(--muted)">
      No ${type} tasks marked as Done or Rejected yet
    </td></tr>`;
}

function rTaskPending(s = '') {
  let tasks = (db.tasks || []).filter(t => t.status === 'pending' || t.status === 'in_progress');
  const typeFilter = document.querySelector('#taskpending-type-filters .cs')?.dataset.taskType || 'all';
  if (typeFilter !== 'all') tasks = tasks.filter(t => t.ttype === typeFilter);
  if (s) tasks = tasks.filter(t => t.title.toLowerCase().includes(s) || (t.asgn || '').toLowerCase().includes(s));
  const countEl = document.getElementById('taskpending-count');
  if (countEl) countEl.textContent = tasks.length;
  const tb = document.getElementById('taskpending-tb');
  if (!tb) return;
  tb.innerHTML = tasks.length ? tasks.map(t => `
    <tr onclick="viewTask('${t.id}')" style="cursor:pointer">
      <td><strong>${t.title}</strong></td>
      <td>${taskTypeBadge(t.ttype)}</td>
      <td>${taskPriBadge(t.pri)}</td>
      <td style="font-size:.76rem">${t.asgn || '—'}</td>
      <td style="font-size:.73rem">${t.dept || '—'}</td>
      <td style="font-family:var(--mono);font-size:.73rem">${t.due || '—'}</td>
      <td>${taskStatusBadge(t.status)}</td>
      <td><div style="display:flex;gap:4px" onclick="event.stopPropagation()">
        <button class="btn bs bi" style="background:rgba(34,197,94,.15);color:#22c55e;border:1px solid rgba(34,197,94,.3)" onclick="openTaskAction('${t.id}','completed')" title="Mark Done">✅</button>
        <button class="btn bs bi" style="background:rgba(239,68,68,.15);color:#ef4444;border:1px solid rgba(239,68,68,.3)" onclick="openTaskAction('${t.id}','rejected')" title="Reject">❌</button>
        <button class="btn bs bg bi" onclick="editTask('${t.id}')">✏️</button>
        <button class="btn bs bd bi" onclick="delTask('${t.id}')">🗑️</button>
      </div></td>
    </tr>`).join('') : '<tr><td colspan="8" style="text-align:center;padding:40px;color:var(--muted)">No pending tasks</td></tr>';
}

// ── Done / Reject action modal ────────────────────────────────
function openTaskAction(id, action) {
  const t = (db.tasks || []).find(x => x.id === id);
  if (!t) return;
  taskActionId = id;
  taskActionType = action;
  const isDone = action === 'completed';
  document.getElementById('task-action-title').textContent = isDone ? '✅ Mark Task as Done' : '❌ Reject Task';
  document.getElementById('task-action-taskname').textContent = t.title;
  document.getElementById('task-action-tasktype').textContent = t.ttype.charAt(0).toUpperCase() + t.ttype.slice(1) + ' Task · ' + (t.asgn || 'Unassigned');
  document.getElementById('task-action-remarks').value = '';
  const btn = document.getElementById('task-action-confirm-btn');
  btn.textContent = isDone ? '✅ Mark as Done' : '❌ Confirm Reject';
  btn.style.background = isDone ? '#22c55e' : '#ef4444';
  btn.style.color = '#fff';
  btn.style.borderColor = isDone ? '#22c55e' : '#ef4444';
  oM('m-task-action');
}

async function saveTaskAction() {
  const remarks = document.getElementById('task-action-remarks').value.trim() || null;
  try {
    await api('PATCH', `/api/tasks/${taskActionId}/action`, { action: taskActionType, remarks, user_name: cu.name });
    cM('m-task-action');
    await loadAll();
    const label = taskActionType === 'completed' ? 'Done' : 'Rejected';
    toast(`Task marked as ${label}`, 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

// ── Add / Edit Task modal ─────────────────────────────────────
function openAddTask(type) {
  edTaskId = null;
  document.getElementById('task-modal-title').textContent = 'Schedule Task';
  ['task-title', 'task-asgn', 'task-dept', 'task-desc', 'task-remarks', 'task-notes'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('task-type').value = type || 'daily';
  document.getElementById('task-priority').value = 'medium';
  document.getElementById('task-status').value = 'pending';
  document.getElementById('task-due').value = '';
  setRepeatUI('none', '');
  oM('m-task');
}

function editTask(id) {
  const t = (db.tasks || []).find(x => x.id === id);
  if (!t) return;
  edTaskId = id;
  document.getElementById('task-modal-title').textContent = 'Edit Task';
  document.getElementById('task-title').value = t.title;
  document.getElementById('task-type').value = t.ttype;
  document.getElementById('task-priority').value = t.pri;
  document.getElementById('task-status').value = t.status;
  document.getElementById('task-due').value = t.due;
  document.getElementById('task-asgn').value = t.asgn;
  document.getElementById('task-dept').value = t.dept;
  document.getElementById('task-desc').value = t.desc;
  document.getElementById('task-remarks').value = t.remarks;
  document.getElementById('task-notes').value = t.notes;
  setRepeatUI(t.rtype, t.rdays);
  oM('m-task');
}

async function saveTask() {
  const title = document.getElementById('task-title').value.trim();
  if (!title) return toast('Task title is required', 'error');
  const payload = {
    title,
    description: document.getElementById('task-desc').value.trim() || null,
    task_type: document.getElementById('task-type').value,
    priority: document.getElementById('task-priority').value,
    status: document.getElementById('task-status').value,
    assigned_to: document.getElementById('task-asgn').value.trim() || null,
    department: document.getElementById('task-dept').value.trim() || null,
    due_date: document.getElementById('task-due').value || null,
    remarks: document.getElementById('task-remarks').value.trim() || null,
    notes: document.getElementById('task-notes').value.trim() || null,
    repeat_type: document.getElementById('task-repeat-type').value,
    repeat_days: getRepeatDays(),
    user_name: cu.name
  };
  try {
    if (edTaskId) await api('PUT', `/api/tasks/${edTaskId}`, payload);
    else await api('POST', '/api/tasks', payload);
    cM('m-task');
    await loadAll();
    toast(edTaskId ? 'Task updated' : 'Task scheduled', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

async function delTask(id) {
  const t = (db.tasks || []).find(x => x.id === id);
  if (!t || !confirm(`Delete task "${t.title}"?`)) return;
  try {
    await api('DELETE', `/api/tasks/${id}`, { user_name: cu.name });
    await loadAll();
    toast('Task deleted', 'success');
    render();
  } catch (e) { toast(e.message, 'error'); }
}

function exportTaskExcel() {
  const tasks = db.tasks || [];
  if (!tasks.length) return toast('No data to export', 'error');
  let csv = '﻿Title,Type,Priority,Status,Assigned To,Department,Due Date,Remarks,Description,Notes,Date,Created At\n';
  tasks.forEach(t => {
    csv += `"${(t.title || '').replace(/"/g, '""')}","${t.ttype}","${t.pri}","${t.status}","${(t.asgn || '').replace(/"/g, '""')}","${(t.dept || '').replace(/"/g, '""')}","${t.due || ''}","${(t.remarks || '').replace(/"/g, '""')}","${(t.desc || '').replace(/"/g, '""')}","${(t.notes || '').replace(/"/g, '""')}","${t.comp ? new Date(t.comp).toLocaleString('en-GB') : ''}","${new Date(t.ca).toLocaleString('en-GB')}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url;
  a.download = `Tasks_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}

function exportTaskTypeCSV(type) {
  const tasks = (db.tasks || []).filter(t => t.ttype === type && (t.status === 'completed' || t.status === 'rejected'));
  if (!tasks.length) return toast('No data to export', 'error');
  let csv = '﻿Title,Priority,Assigned To,Department,Due Date,Status,Remarks,Date\n';
  tasks.forEach(t => {
    csv += `"${(t.title || '').replace(/"/g, '""')}","${t.pri}","${(t.asgn || '').replace(/"/g, '""')}","${(t.dept || '').replace(/"/g, '""')}","${t.due || ''}","${t.status}","${(t.remarks || '').replace(/"/g, '""')}","${t.comp ? new Date(t.comp).toLocaleString('en-GB') : ''}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url;
  a.download = `${type.charAt(0).toUpperCase() + type.slice(1)}_Tasks_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}

// ── Chip filter listeners ──────────────────────────────────────
['taskdaily', 'taskweekly', 'taskmonthly'].forEach(pfx => {
  document.getElementById(pfx + '-status-filters')?.addEventListener('click', e => {
    if (e.target.classList.contains('chip')) {
      document.querySelectorAll('#' + pfx + '-status-filters .chip').forEach(x => x.classList.remove('cs'));
      e.target.classList.add('cs');
      const type = pfx.replace('task', '');
      rTaskList(type, document.getElementById(pfx + '-search')?.value || '');
    }
  });
});
document.getElementById('taskpending-type-filters')?.addEventListener('click', e => {
  if (e.target.classList.contains('chip')) {
    document.querySelectorAll('#taskpending-type-filters .chip').forEach(x => x.classList.remove('cs'));
    e.target.classList.add('cs');
    render();
  }
});
document.getElementById('tasksched-type-filters')?.addEventListener('click', e => {
  if (e.target.classList.contains('chip')) {
    document.querySelectorAll('#tasksched-type-filters .chip').forEach(x => x.classList.remove('cs'));
    e.target.classList.add('cs');
    render();
  }
});
document.getElementById('tasksched-status-filters')?.addEventListener('click', e => {
  if (e.target.classList.contains('chip')) {
    document.querySelectorAll('#tasksched-status-filters .chip').forEach(x => x.classList.remove('cs'));
    e.target.classList.add('cs');
    render();
  }
});
