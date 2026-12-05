// ═══════════════════════════════════════════════════════════════
//  FFC IT Management Platform
//  Module 1: Osiris  — IT Consumables
//  Module 2: AssetCare — Asset Service & Maintenance
//  Module 3: KeyVault  — Software & Key Management
//  Node.js + Express + PostgreSQL + WebSocket
// ═══════════════════════════════════════════════════════════════
require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const compression = require('compression');
const { Pool } = require('pg');
const http    = require('http');
const { WebSocketServer } = require('ws');
const path    = require('path');
const bcrypt  = require('bcryptjs');
const crypto  = require('crypto');
const helmet  = require('helmet');
const rateLimit = require('express-rate-limit');
const multer  = require('multer');
const os      = require('os');
const fsp     = require('fs/promises');
const { execFile } = require('child_process');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const app    = express();
const server = http.createServer(app);

// ── WebSocket ─────────────────────────────────────────────────
const wss = new WebSocketServer({ server });
function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(c => { if (c.readyState === 1) c.send(msg); });
}
wss.on('connection', ws => {
  ws.on('message', msg => { try { broadcast(JSON.parse(msg)); } catch {} });
  ws.send(JSON.stringify({ type: 'connected', ts: Date.now() }));
});

// ── PostgreSQL pool ───────────────────────────────────────────
// Capped small: on a 1GB RAM host, Postgres itself is tuned for ~20
// connections (see docker-compose.yml) — keep the app pool well under that.
const DB_HOST     = process.env.DB_HOST     || 'localhost';
const DB_PORT     = process.env.DB_PORT     || '5432';
const DB_NAME     = process.env.DB_NAME     || 'osiris';
const DB_USER     = process.env.DB_USER     || 'postgres';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const pool = new Pool({
  host:     DB_HOST,
  port:     parseInt(DB_PORT),
  database: DB_NAME,
  user:     DB_USER,
  password: DB_PASSWORD,
  max:                  parseInt(process.env.DB_POOL_MAX || '5'),
  idleTimeoutMillis:    30000,
  connectionTimeoutMillis: 5000,
});
pool.on('error', err => console.error('PostgreSQL error:', err));

// ── Middleware ────────────────────────────────────────────────
app.use(compression());
// Security headers (CSP left off: the UI uses inline scripts/styles and Google Fonts).
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, hsts: false }));
// CORS: same-origin only unless CORS_ORIGIN is set (comma-separated list, or * to allow all).
const _cors = (process.env.CORS_ORIGIN || '').trim();
app.use(cors({ origin: !_cors ? false : _cors === '*' ? '*' : _cors.split(',').map(x => x.trim()) }));
// strict:false so a bare JSON primitive (e.g. the app-logo data-URL string)
// is accepted, not just objects/arrays. limit:4mb because this is the ONE
// json parser that actually runs — body-parser skips re-parsing once a
// prior middleware has already consumed the body, so any smaller/larger
// limit set on a route-specific express.json() below is dead code; this
// global limit is what template/logo saves (base64 images) are bound by.
app.use(express.json({ strict: false, limit: '4mb' }));
// HTML/JS/CSS must revalidate on every load (ETag still gives cheap 304s), otherwise
// browsers keep running stale pages after a deploy (e.g. an old login screen).
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, file) => { if (/\.(html|js|css)$/i.test(file)) res.setHeader('Cache-Control', 'no-cache'); }
}));

// ── Authentication (signed bearer token) ──────────────────────
// Token = base64url(payload).HMAC-SHA256. Sent as "Authorization: Bearer <token>"
// (or ?token= for browser downloads). Set SESSION_SECRET so sessions survive restarts.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.warn('⚠️   SESSION_SECRET not set — logins will be invalidated on every restart');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
function signToken(u) {
  const payload = Buffer.from(JSON.stringify({ id: u.user_id, name: u.name, admin: !!u.is_admin, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function verifyToken(t) {
  if (!t || typeof t !== 'string') return null;
  const [payload, sig] = t.split('.');
  if (!payload || !sig) return null;
  const good = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const d = JSON.parse(Buffer.from(payload, 'base64url').toString()); return d.exp > Date.now() ? d : null; } catch { return null; }
}
const PUBLIC_API = new Set(['/health', '/login', '/login-logo']);
app.use('/api', (req, res, next) => {
  if (PUBLIC_API.has(req.path)) return next();
  const h = req.headers.authorization || '';
  const user = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : req.query.token);
  if (!user) return res.status(401).json({ error: 'Authentication required' });
  req.auth = user;
  next();
});
function requireAdmin(req, res, next) {
  if (!req.auth?.admin) return res.status(403).json({ error: 'Administrator access required' });
  next();
}
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' } });
app.use('/api/login', loginLimiter);
// Admin-only routes
app.post('/api/users', requireAdmin);
app.delete('/api/users/:id', requireAdmin);
app.post('/api/users/:id/unlock', requireAdmin);
app.get('/api/backup', requireAdmin);
app.use('/api/backup', requireAdmin);                 // config, run, verify, files…
app.put('/api/banner', requireAdmin);
// Keep these settings away from the generic (any-user) app-settings writer.
app.put('/api/app-settings/:key', (req, res, next) => {
  if (['banner', 'backup_cfg', 'backup_log'].includes(req.params.key) && !req.auth.admin) return res.status(403).json({ error: 'Administrator access required' });
  next();
});
app.post('/api/restore', requireAdmin);
// A user may edit only their own record (e.g. change password); admins may edit anyone.
app.put('/api/users/:id', (req, res, next) => {
  if (req.auth.admin) return next();
  if (req.auth.id !== req.params.id) return res.status(403).json({ error: 'Not allowed' });
  req.body = { password: req.body?.password, updated_by: req.auth.name }; // self-service: password only
  next();
});

// ── Health ────────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', db: 'connected', ts: new Date().toISOString() }); }
  catch (e) { res.status(500).json({ status: 'error', message: e.message }); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE 1 — OSIRIS
// ═══════════════════════════════════════════════════════════════

// Suppliers
app.get('/api/suppliers', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM suppliers ORDER BY name')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/suppliers', async (req, res) => {
  const { name, contact, email, phone, category, lead_days } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO suppliers(name,contact,email,phone,category,lead_days) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [name, contact||null, email||null, phone||null, category||null, lead_days||7]);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'🏭',$2)",
      ['Supplier added: ' + name, req.body.user_name||'System']);
    broadcast({ type: 'db_update', table: 'suppliers', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/suppliers/:id', async (req, res) => {
  const { name, contact, email, phone, category, lead_days } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE suppliers SET name=$1,contact=$2,email=$3,phone=$4,category=$5,lead_days=$6 WHERE id=$7 RETURNING *`,
      [name, contact||null, email||null, phone||null, category||null, lead_days||7, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'✏️',$2)",
      ['Supplier updated: ' + (rows[0].name||''), req.body.user_name||'System']);
    broadcast({ type: 'db_update', table: 'suppliers', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/suppliers/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM suppliers WHERE id=$1', [req.params.id]);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'🗑️',$2)",
      ['Supplier deleted (ID: ' + req.params.id + ')', req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'suppliers', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Items
app.get('/api/items', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT i.*,s.name AS supplier_name FROM items i LEFT JOIN suppliers s ON s.id=i.supplier_id ORDER BY i.name`);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/items', async (req, res) => {
  const { name,sku,category,qty,min_qty,unit,cost,supplier_id,notes,user_name,user_role } = req.body;
  if (!name||!category) return res.status(400).json({ error: 'name and category required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO items(name,sku,category,qty,min_qty,unit,cost,supplier_id,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [name,sku||null,category,qty||0,min_qty||0,unit||'pcs',cost||0,supplier_id||null,notes||null]);
    const item = rows[0];
    if ((qty||0)>0) await client.query(
      `INSERT INTO movements(item_id,item_name,type,qty,ref,user_name,user_role,notes) VALUES($1,$2,'in',$3,'INIT',$4,$5,'Initial stock')`,
      [item.id,item.name,qty,user_name||'System',user_role||null]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'📦',$2)`,
      [`Added · ${name}`, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'items', ts: Date.now() });
    res.status(201).json(item);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});
app.put('/api/items/:id', async (req, res) => {
  const { name,sku,category,qty,min_qty,unit,cost,supplier_id,notes,user_name,user_role,old_qty } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE items SET name=$1,sku=$2,category=$3,qty=$4,min_qty=$5,unit=$6,cost=$7,supplier_id=$8,notes=$9,updated_at=NOW() WHERE id=$10 RETURNING *`,
      [name,sku||null,category,qty||0,min_qty||0,unit||'pcs',cost||0,supplier_id||null,notes||null,req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const item = rows[0];
    if (old_qty!==undefined && old_qty!==(qty||0)) await client.query(
      `INSERT INTO movements(item_id,item_name,type,qty,ref,user_name,user_role,notes) VALUES($1,$2,'adj',$3,'EDIT',$4,$5,'Manual edit')`,
      [item.id,item.name,Math.abs((qty||0)-(old_qty||0)),user_name||'System',user_role||null]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'✏️',$2)`,
      [`Updated · ${name}`, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'items', ts: Date.now() });
    res.json(item);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});
app.delete('/api/items/:id', async (req, res) => {
  const user_name = req.body?.user_name || req.query?.user || 'System';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT name FROM items WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM items WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'🗑️',$2)`,
      [`Deleted · ${rows[0].name}`, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'items', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});
app.patch('/api/items/:id/qty', async (req, res) => {
  const { delta, user_name, user_role } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE items SET qty=GREATEST(0,qty+$1),updated_at=NOW() WHERE id=$2 RETURNING *`,
      [delta||0, req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const item = rows[0];
    await client.query(
      `INSERT INTO movements(item_id,item_name,type,qty,ref,user_name,user_role,notes) VALUES($1,$2,$3,$4,'QUICK',$5,$6,'Quick adjustment')`,
      [item.id,item.name,delta>0?'in':'out',Math.abs(delta),user_name||'System',user_role||null]);
    await client.query("INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'⚡',$2)",
      ['Quick qty ' + (delta > 0 ? '+' : '') + delta + ' on ' + item.name, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'items', ts: Date.now() });
    res.json(item);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// Movements
app.get('/api/movements', async (req, res) => {
  try {
    const { type } = req.query;
    let q = 'SELECT * FROM movements'; const p = [];
    if (type && type!=='all') { q+=' WHERE type=$1'; p.push(type); }
    q+=' ORDER BY created_at DESC LIMIT 500';
    res.json((await pool.query(q,p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/movements', async (req, res) => {
  const { item_id, type, qty, ref, user_name, user_role, notes } = req.body;
  if (!item_id||!type||!qty) return res.status(400).json({ error: 'item_id, type, qty required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: ir } = await client.query('SELECT * FROM items WHERE id=$1 FOR UPDATE', [item_id]);
    if (!ir.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Item not found' }); }
    const item = ir[0];
    if (type==='out'&&qty>item.qty) { await client.query('ROLLBACK'); return res.status(400).json({ error: `Insufficient stock. Only ${item.qty} available.` }); }
    const newQty = type==='in' ? item.qty+qty : type==='out' ? item.qty-qty : Math.max(0,item.qty);
    await client.query('UPDATE items SET qty=$1,updated_at=NOW() WHERE id=$2', [newQty,item_id]);
    const { rows } = await client.query(
      `INSERT INTO movements(item_id,item_name,type,qty,ref,user_name,user_role,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [item_id,item.name,type,qty,ref||null,user_name||'System',user_role||null,notes||null]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,$2,$3)`,
      [`${type==='in'?'Stock In':type==='out'?'Issued':'Adjusted'} × ${qty} · ${item.name}`,
       type==='in'?'📥':type==='out'?'📤':'🔧', user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'movements', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// Requests
app.get('/api/requests', async (req, res) => {
  try {
    const { status } = req.query;
    let q = 'SELECT * FROM requests'; const p = [];
    if (status&&status!=='all') { q+=' WHERE status=$1'; p.push(status); }
    q+=' ORDER BY created_at DESC';
    res.json((await pool.query(q,p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/requests', async (req, res) => {
  const { item_id, item_name, qty, priority, due_date, notes, requester } = req.body;
  if (!item_id||!item_name||!qty) return res.status(400).json({ error: 'item_id, item_name and qty required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO requests(item_id,item_name,qty,priority,due_date,notes,requester) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [item_id,item_name,qty,priority||'medium',due_date||null,notes||null,requester||'Unknown']);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'📋',$2)`,
      [`Request: ${item_name} × ${qty}`, requester||'System']);
    broadcast({ type: 'db_update', table: 'requests', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.patch('/api/requests/:id/status', async (req, res) => {
  const { status, resolved_by, user_role } = req.body;
  if (!['approved','rejected'].includes(status)) return res.status(400).json({ error: 'invalid status' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE requests SET status=$1,resolved_by=$2,resolved_at=NOW() WHERE id=$3 RETURNING *`,
      [status, resolved_by||'System', req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const r = rows[0];
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,$2,$3)`,
      [`Request ${status} · ${r.item_name}`, status==='approved'?'✅':'❌', resolved_by||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'requests', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE 2 — ASSETCARE
// ═══════════════════════════════════════════════════════════════

// Assets
app.get('/api/assets', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM assets ORDER BY name')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/assets', async (req, res) => {
  const { name,asset_tag,category,asset_type,brand,model,serial_no,location,department,
          assigned_to,status,purchase_date,purchase_cost,warranty_expiry,next_service_date,notes,user_name } = req.body;
  if (!name||!category) return res.status(400).json({ error: 'name and category required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO assets(name,asset_tag,category,asset_type,brand,model,serial_no,location,department,
       assigned_to,status,purchase_date,purchase_cost,warranty_expiry,next_service_date,notes,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [name,asset_tag||null,category,asset_type||null,brand||null,model||null,serial_no||null,
       location||null,department||null,assigned_to||null,status||'active',
       purchase_date||null,purchase_cost||0,warranty_expiry||null,next_service_date||null,notes||null,user_name||'System']);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🖥️',$2)`,
      [`Asset Added · ${name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'assets', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.put('/api/assets/:id', async (req, res) => {
  const { name,asset_tag,category,asset_type,brand,model,serial_no,location,department,
          assigned_to,status,purchase_date,purchase_cost,warranty_expiry,next_service_date,notes,user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE assets SET name=$1,asset_tag=$2,category=$3,asset_type=$4,brand=$5,model=$6,serial_no=$7,
       location=$8,department=$9,assigned_to=$10,status=$11,purchase_date=$12,purchase_cost=$13,
       warranty_expiry=$14,next_service_date=$15,notes=$16,updated_at=NOW() WHERE id=$17 RETURNING *`,
      [name,asset_tag||null,category,asset_type||null,brand||null,model||null,serial_no||null,
       location||null,department||null,assigned_to||null,status||'active',
       purchase_date||null,purchase_cost||0,warranty_expiry||null,next_service_date||null,notes||null,req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'✏️',$2)`,
      [`Asset Updated · ${name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'assets', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/assets/:id', async (req, res) => {
  const { user_name } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT name FROM assets WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM assets WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🗑️',$2)`,
      [`Asset Deleted · ${rows[0].name}`, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'assets', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// Service Records
app.get('/api/service-records', async (req, res) => {
  try {
    const { asset_id, status } = req.query;
    let q = `SELECT sr.*,a.location,a.department,a.brand,a.model,a.serial_no,a.category AS asset_category
             FROM service_records sr LEFT JOIN assets a ON a.id=sr.asset_id`;
    const p = []; const conds = [];
    if (asset_id) { conds.push(`sr.asset_id=$${p.length+1}`); p.push(asset_id); }
    if (status&&status!=='all') { conds.push(`sr.status=$${p.length+1}`); p.push(status); }
    if (conds.length) q += ' WHERE '+conds.join(' AND ');
    q += ' ORDER BY sr.created_at DESC';
    res.json((await pool.query(q,p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/service-records', async (req, res) => {
  const { asset_id,service_type,priority,status,scheduled_date,started_at,completed_at,
          next_service_date,technician,reported_by,approved_by,problem_desc,work_done,
          parts_used,labour_cost,parts_cost,downtime_hours,sla_hours,ref_no,notes,created_by } = req.body;
  if (!asset_id||!service_type) return res.status(400).json({ error: 'asset_id and service_type required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: ar } = await client.query('SELECT name,asset_tag FROM assets WHERE id=$1', [asset_id]);
    if (!ar.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Asset not found' }); }
    const asset = ar[0];
    let sla_breached = false;
    if (status==='completed'&&started_at&&completed_at&&sla_hours) {
      sla_breached = (new Date(completed_at)-new Date(started_at))/3600000 > sla_hours;
    }
    const { rows } = await client.query(
      `INSERT INTO service_records(asset_id,asset_name,asset_tag,service_type,priority,status,
       scheduled_date,started_at,completed_at,next_service_date,technician,reported_by,approved_by,
       problem_desc,work_done,parts_used,labour_cost,parts_cost,downtime_hours,sla_hours,sla_breached,
       ref_no,notes,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING *`,
      [asset_id,asset.name,asset.asset_tag||null,service_type,priority||'medium',status||'open',
       scheduled_date||null,started_at||null,completed_at||null,next_service_date||null,
       technician||null,reported_by||null,approved_by||null,problem_desc||null,work_done||null,
       parts_used||null,labour_cost||0,parts_cost||0,downtime_hours||0,sla_hours||24,
       sla_breached,ref_no||null,notes||null,created_by||'System']);
    if (next_service_date) await client.query(
      'UPDATE assets SET next_service_date=$1,updated_at=NOW() WHERE id=$2', [next_service_date,asset_id]);
    if (status==='in_progress') await client.query(
      "UPDATE assets SET status='under_maintenance',updated_at=NOW() WHERE id=$1", [asset_id]);
    else if (status==='completed') await client.query(
      "UPDATE assets SET status='active',updated_at=NOW() WHERE id=$1", [asset_id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🔧',$2)`,
      [`Service ${service_type} · ${asset.name}`, created_by||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'service_records', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});
app.put('/api/service-records/:id', async (req, res) => {
  const { service_type,priority,status,scheduled_date,started_at,completed_at,next_service_date,
          technician,reported_by,approved_by,problem_desc,work_done,parts_used,labour_cost,
          parts_cost,downtime_hours,sla_hours,ref_no,notes,created_by } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: sr } = await client.query('SELECT asset_id,asset_name FROM service_records WHERE id=$1', [req.params.id]);
    if (!sr.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    let sla_breached = false;
    if (status==='completed'&&started_at&&completed_at&&sla_hours)
      sla_breached = (new Date(completed_at)-new Date(started_at))/3600000 > sla_hours;
    const { rows } = await client.query(
      `UPDATE service_records SET service_type=$1,priority=$2,status=$3,scheduled_date=$4,started_at=$5,
       completed_at=$6,next_service_date=$7,technician=$8,reported_by=$9,approved_by=$10,problem_desc=$11,
       work_done=$12,parts_used=$13,labour_cost=$14,parts_cost=$15,downtime_hours=$16,sla_hours=$17,
       sla_breached=$18,ref_no=$19,notes=$20,updated_at=NOW() WHERE id=$21 RETURNING *`,
      [service_type,priority||'medium',status||'open',scheduled_date||null,started_at||null,
       completed_at||null,next_service_date||null,technician||null,reported_by||null,approved_by||null,
       problem_desc||null,work_done||null,parts_used||null,labour_cost||0,parts_cost||0,
       downtime_hours||0,sla_hours||24,sla_breached,ref_no||null,notes||null,req.params.id]);
    if (status==='in_progress') await client.query(
      "UPDATE assets SET status='under_maintenance',updated_at=NOW() WHERE id=$1", [sr[0].asset_id]);
    else if (status==='completed'||status==='cancelled') await client.query(
      "UPDATE assets SET status='active',updated_at=NOW() WHERE id=$1", [sr[0].asset_id]);
    if (next_service_date) await client.query(
      'UPDATE assets SET next_service_date=$1,updated_at=NOW() WHERE id=$2', [next_service_date,sr[0].asset_id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🔧',$2)`,
      [`Service Updated · ${sr[0].asset_name}`, created_by||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'service_records', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});
app.delete('/api/service-records/:id', async (req, res) => {
  const { user_name } = req.body;
  try {
    const { rows } = await pool.query('SELECT asset_name FROM service_records WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM service_records WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🗑️',$2)`,
      [`Service Deleted · ${rows[0].asset_name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'service_records', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE 3 — KEYVAULT
// ═══════════════════════════════════════════════════════════════

// Software Apps
app.get('/api/software-apps', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM software_apps ORDER BY name')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/software-apps', async (req, res) => {
  const { name, publisher, category, website, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO software_apps (name, publisher, category, website, notes)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [name, publisher, category, website, notes]
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'💾',$2)",
      ['App added: ' + name, req.body.user_name||'System']);
    broadcast({ type: 'db_update', table: 'software_apps', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/software-apps/:id', async (req, res) => {
  const { name, publisher, category, website, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  try {
    const { rows } = await pool.query(
      `UPDATE software_apps SET name=$1, publisher=$2, category=$3, website=$4, notes=$5, updated_at=NOW()
       WHERE id=$6 RETURNING *`,
      [name, publisher, category, website, notes, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'✏️',$2)",
      ['App updated: ' + name, req.body.user_name||'System']);
    broadcast({ type: 'db_update', table: 'software_apps', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/software-apps/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM software_apps WHERE id=$1', [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🗑️',$2)",
      ['App deleted (ID: ' + req.params.id + ')', req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'software_apps', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Software Keys
app.get('/api/software-keys', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM software_keys ORDER BY software_name')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/software-keys', async (req, res) => {
  const { software_name, version, license_key, category, assigned_machine, assigned_user,
          purchase_date, expiry_date, purchase_loc, supplier, status, notes, user_name } = req.body;
  if (!software_name || !license_key || !category) return res.status(400).json({ error: 'software_name, license_key, and category required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO software_keys(software_name, version, license_key, category, assigned_machine, assigned_user,
       purchase_date, expiry_date, purchase_loc, supplier, status, notes, created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [software_name, version||null, license_key, category, assigned_machine||null, assigned_user||null,
       purchase_date||null, expiry_date||null, purchase_loc||null, supplier||null, status||'active', notes||null, user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🔑',$2)`,
      [`Key Added · ${software_name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'software_keys', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/software-keys/:id', async (req, res) => {
  const { software_name, version, license_key, category, assigned_machine, assigned_user,
          purchase_date, expiry_date, purchase_loc, supplier, status, notes, user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE software_keys SET software_name=$1, version=$2, license_key=$3, category=$4, assigned_machine=$5,
       assigned_user=$6, purchase_date=$7, expiry_date=$8, purchase_loc=$9, supplier=$10, status=$11, notes=$12, updated_at=NOW() WHERE id=$13 RETURNING *`,
      [software_name, version||null, license_key, category, assigned_machine||null, assigned_user||null,
       purchase_date||null, expiry_date||null, purchase_loc||null, supplier||null, status||'active', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'✏️',$2)`,
      [`Key Updated · ${software_name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'software_keys', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/software-keys/:id', async (req, res) => {
  const { user_name } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT software_name FROM software_keys WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM software_keys WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🗑️',$2)`,
      [`Key Deleted · ${rows[0].software_name}`, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'software_keys', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE 4 — QUOTATIONS
// ═══════════════════════════════════════════════════════════════

app.get('/api/quotations', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM quotations ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/quotations', async (req, res) => {
  const { quote_number, supplier, quote_date, quote_subject, location, po_number, po_created_date, po_status, approval_pending_from, approval_position, approval_branch, approval_dept, finance_doc_status, supplier_status, notes, user_name } = req.body;
  if (!quote_number || !supplier) return res.status(400).json({ error: 'quote_number and supplier required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO quotations(quote_number, supplier, quote_date, quote_subject, location, po_number, po_created_date, po_status, approval_pending_from, approval_position, approval_branch, approval_dept, finance_doc_status, supplier_status, notes, created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [quote_number, supplier, quote_date||null, quote_subject||null, location||null, po_number||null, po_created_date||null, po_status||'Pending', approval_pending_from||null, approval_position||null, approval_branch||null, approval_dept||null, finance_doc_status||'Pending', supplier_status||'Waiting', notes||null, user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('quote',$1,'📄',$2)`,
      [`Quotation Added · ${quote_number}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'quotations', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/quotations/:id', async (req, res) => {
  const { quote_number, supplier, quote_date, quote_subject, location, po_number, po_created_date, po_status, approval_pending_from, approval_position, approval_branch, approval_dept, finance_doc_status, supplier_status, notes, user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE quotations SET quote_number=$1, supplier=$2, quote_date=$3, quote_subject=$4, location=$5, po_number=$6, po_created_date=$7, po_status=$8, approval_pending_from=$9, approval_position=$10, approval_branch=$11, approval_dept=$12, finance_doc_status=$13, supplier_status=$14, notes=$15, updated_at=NOW() WHERE id=$16 RETURNING *`,
      [quote_number, supplier, quote_date||null, quote_subject||null, location||null, po_number||null, po_created_date||null, po_status||'Pending', approval_pending_from||null, approval_position||null, approval_branch||null, approval_dept||null, finance_doc_status||'Pending', supplier_status||'Waiting', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('quote',$1,'✏️',$2)`,
      [`Quotation Updated · ${quote_number}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'quotations', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/quotations/:id', async (req, res) => {
  const { user_name } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT quote_number FROM quotations WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM quotations WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('quote',$1,'🗑️',$2)`,
      [`Quotation Deleted · ${rows[0].quote_number}`, user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'quotations', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE 5 — DEVICE MANAGEMENT
// ═══════════════════════════════════════════════════════════════

app.get('/api/devices', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM devices ORDER BY name')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/devices', async (req, res) => {
  const { name, type, serial_no, ip_address, mac_address, asset_code, assigned_date, os, status, assigned_to, department, location, notes, remarks, comments, marked, user_name } = req.body;
  if (!name || !type) return res.status(400).json({ error: 'name and type required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO devices (name, type, serial_no, ip_address, mac_address, asset_code, assigned_date, os, status, assigned_to, department, location, notes, remarks, comments, marked, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING *`,
      [name, type, serial_no||null, ip_address||null, mac_address||null, asset_code||null, assigned_date||null, os||null, status||'Active', assigned_to||null, department||null, location||null, notes||null, remarks||null, comments||null, marked||false, user_name||'System']
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('device',$1,'💻',$2)",
      [`Device added: ${name} (${type})`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'devices', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/devices/:id', async (req, res) => {
  const { name, type, serial_no, ip_address, mac_address, asset_code, assigned_date, os, status, assigned_to, department, location, notes, remarks, comments, marked, user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE devices SET name=$1, type=$2, serial_no=$3, ip_address=$4, mac_address=$5, asset_code=$6, assigned_date=$7, os=$8, status=$9, assigned_to=$10, department=$11, location=$12, notes=$13, remarks=$14, comments=$15, marked=$16, updated_at=NOW()
       WHERE id=$17 RETURNING *`,
      [name, type, serial_no||null, ip_address||null, mac_address||null, asset_code||null, assigned_date||null, os||null, status||'Active', assigned_to||null, department||null, location||null, notes||null, remarks||null, comments||null, marked!==undefined?marked:false, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('device',$1,'✏️',$2)",
      [`Device updated: ${name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'devices', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/devices/:id', async (req, res) => {
  const { user_name } = req.body;
  try {
    const { rows } = await pool.query('SELECT name FROM devices WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM devices WHERE id=$1', [req.params.id]);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('device',$1,'🗑️',$2)",
      [`Device deleted: ${rows[0].name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'devices', ts: Date.now() });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/devices/:id/mark', async (req, res) => {
  const { user_name } = req.body;
  try {
    const cur = await pool.query('SELECT marked, name FROM devices WHERE id=$1', [req.params.id]);
    if (!cur.rows.length) return res.status(404).json({ error: 'Not found' });
    const newMarked = !cur.rows[0].marked;
    const { rows } = await pool.query(
      'UPDATE devices SET marked=$1, updated_at=NOW() WHERE id=$2 RETURNING *',
      [newMarked, req.params.id]
    );
    const action = newMarked ? 'marked for monitoring' : 'removed from monitoring';
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('device',$1,'📍',$2)",
      [`Device ${action}: ${cur.rows[0].name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'devices', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Activity — recent (dashboard widgets)
app.get('/api/activity', async (req, res) => {
  try {
    const { module } = req.query;
    let q = 'SELECT * FROM activity'; const p = [];
    if (module&&module!=='all') { q+=' WHERE module=$1'; p.push(module); }
    q += ' ORDER BY created_at DESC LIMIT 50';
    res.json((await pool.query(q,p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Activity — full log with pagination, module filter, search
app.get('/api/activity/all', async (req, res) => {
  try {
    const { module, search, user, limit = 200, offset = 0 } = req.query;
    const conds = []; const p = [];
    if (module && module !== 'all') { conds.push('module=$' + (p.length+1)); p.push(module); }
    if (user && user !== 'all') { conds.push('user_name=$' + (p.length+1)); p.push(user); }
    if (search) {
      conds.push('(message ILIKE $' + (p.length+1) + ' OR user_name ILIKE $' + (p.length+2) + ')');
      p.push('%'+search+'%', '%'+search+'%');
    }
    let q = 'SELECT * FROM activity';
    if (conds.length) q += ' WHERE ' + conds.join(' AND ');
    const countQ = 'SELECT COUNT(*) FROM activity' + (conds.length ? ' WHERE ' + conds.join(' AND ') : '');
    const [rows, countRow] = await Promise.all([
      pool.query(q + ' ORDER BY created_at DESC LIMIT $' + (p.length+1) + ' OFFSET $' + (p.length+2), [...p, parseInt(limit), parseInt(offset)]),
      pool.query(countQ, p)
    ]);
    res.json({ rows: rows.rows, total: parseInt(countRow.rows[0].count) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Special Renewals — Vehicle Tracking System GPS ────────────
function addRemainingDays(rows) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return rows.map(r => {
    const obj = Object.assign({}, r);
    obj.remaining_days = r.remaining_renewal_date ? Math.floor((new Date(r.remaining_renewal_date) - today) / (1000 * 60 * 60 * 24)) : null;
    return obj;
  });
}

app.get('/api/special-renewals', async (req, res) => {
  try {
    const rows = (await pool.query('SELECT * FROM special_renewals ORDER BY remaining_renewal_date ASC')).rows;
    res.json(addRemainingDays(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/special-renewals/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM special_renewals WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(addRemainingDays(rows)[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/special-renewals', async (req, res) => {
  const { gps_id, vehicle, sim_number, connection, department, number, reference, status, amount, activated_date, remaining_renewal_date, notes, created_by } = req.body;
  if (!vehicle || !remaining_renewal_date) return res.status(400).json({ error: 'Vehicle and renewal date required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO special_renewals (gps_id, vehicle, sim_number, connection, department, number, reference, status, amount, activated_date, remaining_renewal_date, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [gps_id||null, vehicle, sim_number||null, connection||null, department||null, number||null, reference||null, status||'Active', amount||0, activated_date||null, remaining_renewal_date, notes||null, created_by]
    );
    const result = addRemainingDays(rows)[0];
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('renewals',$1,'🚗',$2)",
      ['GPS Renewal added: ' + vehicle, created_by||'System']);
    res.status(201).json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/special-renewals/:id', async (req, res) => {
  const { gps_id, vehicle, sim_number, connection, department, number, reference, status, amount, activated_date, remaining_renewal_date, notes } = req.body;
  if (!vehicle || !remaining_renewal_date) return res.status(400).json({ error: 'Vehicle and renewal date required' });
  try {
    const { rows } = await pool.query(
      `UPDATE special_renewals SET gps_id=$1, vehicle=$2, sim_number=$3, connection=$4, department=$5, number=$6, reference=$7, status=$8, amount=$9, activated_date=$10, remaining_renewal_date=$11, notes=$12, updated_at=NOW()
       WHERE id=$13 RETURNING *`,
      [gps_id||null, vehicle, sim_number||null, connection||null, department||null, number||null, reference||null, status||'Active', amount||0, activated_date||null, remaining_renewal_date, notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const result = addRemainingDays(rows)[0];
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/special-renewals/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM special_renewals WHERE id=$1 RETURNING *', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('renewals',$1,'🗑️',$2)",
      ['GPS Renewal deleted: ' + rows[0].vehicle, 'System']);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Info Library — SIM Numbers & Reference Data ────────────────
app.get('/api/info-library', async (req, res) => {
  try {
    const { type = 'all' } = req.query;
    let q = 'SELECT * FROM info_library';
    const p = [];
    if (type && type !== 'all') {
      q += ' WHERE item_type = $1';
      p.push(type);
    }
    q += ' ORDER BY created_at DESC';
    res.json((await pool.query(q, p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/info-library/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM info_library WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/info-library', async (req, res) => {
  const { item_type, sim_number, provider, connection_type, phone_number, device_assigned, department, plan_type, plan_cost, activation_date, expiry_date, status, data_limit, monthly_limit, notes, created_by } = req.body;
  if (!sim_number) return res.status(400).json({ error: 'SIM number required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO info_library (item_type, sim_number, provider, connection_type, phone_number, device_assigned, department, plan_type, plan_cost, activation_date, expiry_date, status, data_limit, monthly_limit, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [item_type||'SIM', sim_number, provider||null, connection_type||null, phone_number||null, device_assigned||null, department||null, plan_type||null, plan_cost||0, activation_date||null, expiry_date||null, status||'Active', data_limit||null, monthly_limit||null, notes||null, created_by]
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('library',$1,'📚',$2)",
      ['Info added: ' + sim_number, created_by||'System']);
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/info-library/:id', async (req, res) => {
  const { item_type, sim_number, provider, connection_type, phone_number, device_assigned, department, plan_type, plan_cost, activation_date, expiry_date, status, data_limit, monthly_limit, notes } = req.body;
  if (!sim_number) return res.status(400).json({ error: 'SIM number required' });
  try {
    const { rows } = await pool.query(
      `UPDATE info_library SET item_type=$1, sim_number=$2, provider=$3, connection_type=$4, phone_number=$5, device_assigned=$6, department=$7, plan_type=$8, plan_cost=$9, activation_date=$10, expiry_date=$11, status=$12, data_limit=$13, monthly_limit=$14, notes=$15, updated_at=NOW()
       WHERE id=$16 RETURNING *`,
      [item_type||'SIM', sim_number, provider||null, connection_type||null, phone_number||null, device_assigned||null, department||null, plan_type||null, plan_cost||0, activation_date||null, expiry_date||null, status||'Active', data_limit||null, monthly_limit||null, notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/info-library/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM info_library WHERE id=$1 RETURNING *', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('library',$1,'🗑️',$2)",
      ['Info deleted: ' + rows[0].sim_number, 'System']);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── SIM Library ───────────────────────────────────────────────
app.get('/api/sim-library', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM sim_library ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Specific sim-library routes (must come before :id) ───────
app.get('/api/sim-library/available-numbers', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT s.service_number, s.customer_name, s.sim_number, s.plan, s.branch, s.employee_name, s.employee_id, s.department
      FROM sim_cards s
      WHERE s.service_number NOT IN (SELECT service_number FROM sim_library WHERE service_number IS NOT NULL)
      ORDER BY s.customer_name, s.service_number
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/sim-library/lookup/:serviceNumber', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM sim_cards WHERE service_number = $1 LIMIT 1',
      [req.params.serviceNumber]
    );
    if (!rows.length) return res.json({ found: false });
    const sim = rows[0];
    res.json({
      found: true,
      data: {
        employee: sim.employee_name || null,
        emp_id: sim.employee_id || null,
        plan: sim.plan || null,
        department: sim.department || null,
        phone_number: sim.sim_number || null,
        showroom: sim.branch || null
      }
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/sim-library/sim-details/:serviceNumber', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM sim_cards WHERE service_number = $1 LIMIT 1',
      [req.params.serviceNumber]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Generic :id route (must come after specific routes) ──────
app.get('/api/sim-library/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM sim_library WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/sim-library', async (req, res) => {
  const { service_number, showroom, department, employee, emp_id, plan, operator, amount, last_user, change_date, activated_date, status, notes, created_by } = req.body;
  if (!service_number) return res.status(400).json({ error: 'Service number required' });
  try {
    // Check for duplicate service number
    const { rows: existing } = await pool.query('SELECT id FROM sim_library WHERE service_number = $1', [service_number]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Duplicate service number - already exists in library' });
    }

    const { rows } = await pool.query(
      `INSERT INTO sim_library (service_number, showroom, department, employee, emp_id, plan, operator, amount, last_user, change_date, activated_date, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [service_number, showroom||null, department||null, employee||null, emp_id||null, plan||null, operator||null, amount||0, last_user||null, change_date||null, activated_date||null, status||'Active', notes||null, created_by]
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('library',$1,'📱',$2)",
      ['SIM Library added: ' + service_number, created_by||'System']);
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/sim-library/:id', async (req, res) => {
  const { service_number, showroom, department, employee, emp_id, plan, operator, amount, last_user, change_date, activated_date, status, notes } = req.body;
  if (!service_number) return res.status(400).json({ error: 'Service number required' });
  try {
    const { rows } = await pool.query(
      `UPDATE sim_library SET service_number=$1, showroom=$2, department=$3, employee=$4, emp_id=$5, plan=$6, operator=$7, amount=$8, last_user=$9, change_date=$10, activated_date=$11, status=$12, notes=$13, updated_at=NOW()
       WHERE id=$14 RETURNING *`,
      [service_number, showroom||null, department||null, employee||null, emp_id||null, plan||null, operator||null, amount||0, last_user||null, change_date||null, activated_date||null, status||'Active', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/sim-library/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM sim_library WHERE id=$1 RETURNING *', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('library',$1,'🗑️',$2)",
      ['SIM Library deleted: ' + rows[0].service_number, 'System']);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Completed Works (Info Library) ────────────────────────────
// Up to 10 PDFs per upload batch, 20MB raw cap per file (pre-compression).
const cwUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 10 } });

// Recompresses a PDF via Ghostscript (image downsampling + stream recompression).
// Falls back to the original buffer if Ghostscript is unavailable or fails,
// or if compression didn't actually shrink the file — never blocks the upload.
async function compressPdf(buffer) {
  const tag = Date.now() + '_' + Math.random().toString(36).slice(2);
  const inPath  = path.join(os.tmpdir(), `cw_in_${tag}.pdf`);
  const outPath = path.join(os.tmpdir(), `cw_out_${tag}.pdf`);
  try {
    await fsp.writeFile(inPath, buffer);
    await new Promise((resolve, reject) => {
      execFile('gs', [
        '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dPDFSETTINGS=/ebook',
        '-dNOPAUSE', '-dQUIET', '-dBATCH', `-sOutputFile=${outPath}`, inPath
      ], { timeout: 30000 }, (err) => err ? reject(err) : resolve());
    });
    const compressed = await fsp.readFile(outPath);
    return (compressed.length > 0 && compressed.length < buffer.length) ? compressed : buffer;
  } catch (e) {
    console.warn('PDF compression skipped (using original):', e.message);
    return buffer;
  } finally {
    fsp.unlink(inPath).catch(() => {});
    fsp.unlink(outPath).catch(() => {});
  }
}

const CW_COLS = `cw.id,cw.work_details,cw.ticket,cw.quote_number,cw.po_number,cw.supplier,cw.client,cw.project_note,cw.remarks,cw.status,cw.created_by,cw.created_at,cw.updated_at`;
const CW_FILES_AGG = `COALESCE((SELECT json_agg(json_build_object('id',f.id,'file_name',f.file_name,'file_size',f.file_size,'original_size',f.original_size) ORDER BY f.created_at)
  FROM completed_work_files f WHERE f.work_id = cw.id), '[]'::json) AS files`;

async function compressAndStoreFiles(workId, files) {
  for (const file of files || []) {
    if (file.mimetype !== 'application/pdf') throw Object.assign(new Error('Only PDF files are allowed'), { status: 400 });
    const originalSize = file.size;
    const fileData = await compressPdf(file.buffer);
    await pool.query(
      `INSERT INTO completed_work_files(work_id,file_name,file_data,file_size,original_size) VALUES($1,$2,$3,$4,$5)`,
      [workId, file.originalname, fileData, fileData.length, originalSize]
    );
  }
}

app.get('/api/completed-works', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT ${CW_COLS}, ${CW_FILES_AGG} FROM completed_works cw ORDER BY cw.created_at DESC`);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/completed-work-files/:fileId', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT file_name,file_data FROM completed_work_files WHERE id=$1', [req.params.fileId]);
    if (!rows.length || !rows[0].file_data) return res.status(404).json({ error: 'File not found' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${(rows[0].file_name || 'document.pdf').replace(/"/g, '')}"`);
    res.send(rows[0].file_data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/completed-work-files/:fileId', async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM completed_work_files WHERE id=$1 RETURNING id', [req.params.fileId]);
    if (!rows.length) return res.status(404).json({ error: 'File not found' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Wraps text to fit maxWidth, returning an array of lines.
function wrapPdfText(text, font, size, maxWidth) {
  const words = String(text || '—').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (font.widthOfTextAtSize(test, size) > maxWidth && cur) { lines.push(cur); cur = w; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

// Parses a #rrggbb string into 0-1 floats for pdf-lib's rgb(). Falls back
// to the app's default navy accent if missing/malformed.
function hexToRgb01(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return { r: 0.11, g: 0.16, b: 0.32 };
  return { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 };
}

// Embeds a base64 data-URL image (PNG or JPEG) into a pdf-lib document.
// Returns null (rather than throwing) if the URL is missing or unusable,
// so a bad/missing logo never breaks PDF generation.
async function embedDataUrlImage(doc, dataUrl) {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(dataUrl || '');
  if (!m) return null;
  try {
    const buf = Buffer.from(m[2], 'base64');
    return /png/i.test(m[1]) ? await doc.embedPng(buf) : await doc.embedJpg(buf);
  } catch (e) { return null; }
}

// Builds a details "cover page" PDF for a Completed Works record — styled
// per the saved Works Library template (logo, watermark, header/footer
// text, accent colour) — then appends every page of each stored
// attachment after it: one combined, print-ready PDF document.
async function buildCompletedWorkPrintPdf(r, cfg = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const M = 50, PAGE_W = 595.28, PAGE_H = 841.89, LABEL_W = 130, VALUE_W = PAGE_W - M - LABEL_W - M;
  const acc = hexToRgb01(cfg.hdrBg);
  const accentColor = rgb(acc.r, acc.g, acc.b);
  const coverPage = doc.addPage([PAGE_W, PAGE_H]);
  let page = coverPage;
  let y = PAGE_H - M;

  const ensureRoom = (needed) => { if (y - needed < M) { page = doc.addPage([PAGE_W, PAGE_H]); y = PAGE_H - M; } };

  // Watermark — drawn first so it sits behind everything else on the cover.
  if (cfg.wmEnabled) {
    const wmSrc = cfg.wmUseLogo ? cfg.logo : (cfg.wm || cfg.logo);
    const wmImg = await embedDataUrlImage(doc, wmSrc);
    if (wmImg) {
      const wmW = PAGE_W * ((cfg.wmSize || 60) / 100);
      const wmH = wmW * (wmImg.height / wmImg.width);
      coverPage.drawImage(wmImg, { x: (PAGE_W - wmW) / 2, y: (PAGE_H - wmH) / 2, width: wmW, height: wmH, opacity: cfg.wmOpacity ?? 0.08 });
    }
  }

  // Header — logo + company name/tagline, accent-coloured rule beneath.
  let titleX = M;
  const logoImg = await embedDataUrlImage(doc, cfg.logo);
  if (logoImg) {
    const logoH = cfg.logoH || 40;
    const logoW = logoH * (logoImg.width / logoImg.height);
    coverPage.drawImage(logoImg, { x: M, y: y - logoH + 11, width: logoW, height: logoH });
    titleX = M + logoW + 12;
  }
  coverPage.drawText(cfg.hdrLeft || 'O.S.I.R.I.S', { x: titleX, y, size: 15, font: bold, color: accentColor });
  coverPage.drawText(cfg.hdrCenter || cfg.hdrRight || 'Completed Work Summary', { x: titleX, y: y - 15, size: 8.5, font, color: rgb(0.42, 0.48, 0.6) });
  y -= 26;
  coverPage.drawLine({ start: { x: M, y }, end: { x: PAGE_W - M, y }, thickness: 1, color: accentColor });
  y -= 26;

  const field = (label, value) => {
    const lines = wrapPdfText(value, font, 10.5, VALUE_W);
    ensureRoom(lines.length * 15 + 10);
    page.drawText(label, { x: M, y, size: 10.5, font: bold, color: rgb(0.3, 0.3, 0.3) });
    lines.forEach((line, i) => page.drawText(line, { x: M + LABEL_W, y: y - i * 15, size: 10.5, font, color: rgb(0, 0, 0) }));
    y -= lines.length * 15 + 10;
  };

  field('Work Details:', r.work_details);
  field('Status:', r.status);
  field('Ticket:', r.ticket);
  field('Quote Number:', r.quote_number);
  field('PO Number:', r.po_number);
  field('Supplier:', r.supplier);
  field('Client:', r.client);
  field('Project Short Note:', r.project_note);
  field('Remarks:', r.remarks);
  y -= 10;
  ensureRoom(15);
  page.drawLine({ start: { x: M, y }, end: { x: PAGE_W - M, y }, thickness: 0.5, color: rgb(0.7, 0.7, 0.7) });
  y -= 20;
  field('Created By:', r.created_by);
  field('Created:', r.created_at ? new Date(r.created_at).toLocaleString('en-GB') : '—');
  field('Attachments:', r.files && r.files.length
    ? r.files.map(f => `${f.file_name} (${f.file_size ? (f.file_size / 1024).toFixed(0) + ' KB' : ''})`).join(', ')
    : 'No attachments');

  // Footer — only on the cover page(s) we generate, never drawn over
  // merged attachment content.
  const ftrY = 34;
  coverPage.drawLine({ start: { x: M, y: ftrY + 14 }, end: { x: PAGE_W - M, y: ftrY + 14 }, thickness: 0.5, color: rgb(0.85, 0.85, 0.85) });
  const ftrLeft = cfg.ftrLeft || 'O.S.I.R.I.S Platform';
  const ftrCenter = cfg.ftrCenter || 'Confidential — Works Library';
  const ftrRight = cfg.ftrRight || new Date().toLocaleDateString('en-GB');
  coverPage.drawText(ftrLeft, { x: M, y: ftrY, size: 7.5, font, color: rgb(0.53, 0.53, 0.53) });
  coverPage.drawText(ftrCenter, { x: (PAGE_W - font.widthOfTextAtSize(ftrCenter, 7.5)) / 2, y: ftrY, size: 7.5, font, color: rgb(0.53, 0.53, 0.53) });
  coverPage.drawText(ftrRight, { x: PAGE_W - M - font.widthOfTextAtSize(ftrRight, 7.5), y: ftrY, size: 7.5, font, color: rgb(0.53, 0.53, 0.53) });

  for (const f of r.files || []) {
    if (!f.file_data) continue;
    try {
      const attachDoc = await PDFDocument.load(f.file_data, { ignoreEncryption: true });
      const copiedPages = await doc.copyPages(attachDoc, attachDoc.getPageIndices());
      copiedPages.forEach(p => doc.addPage(p));
    } catch (e) {
      ensureRoom(20);
      page.drawText(`(${f.file_name || 'attachment'} could not be embedded — download it separately)`, { x: M, y, size: 9, font, color: rgb(0.6, 0, 0) });
      y -= 15;
    }
  }

  return doc.save();
}

app.get('/api/completed-works/:id/print', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM completed_works WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const { rows: files } = await pool.query(
      'SELECT id,file_name,file_size,file_data FROM completed_work_files WHERE work_id=$1 ORDER BY created_at', [req.params.id]
    );
    const { rows: cfgRows } = await pool.query(`SELECT value FROM app_settings WHERE key='cwTemplateCfg'`);
    const cfg = cfgRows[0]?.value || {};
    const pdfBytes = await buildCompletedWorkPrintPdf({ ...rows[0], files }, cfg);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="completed-work.pdf"');
    res.send(Buffer.from(pdfBytes));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/completed-works', cwUpload.array('files', 10), async (req, res) => {
  const { work_details, ticket, quote_number, po_number, supplier, client, project_note, remarks, status, created_by } = req.body;
  if (!work_details) return res.status(400).json({ error: 'Work details required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO completed_works(work_details,ticket,quote_number,po_number,supplier,client,project_note,remarks,status,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [work_details, ticket || null, quote_number || null, po_number || null, supplier || null, client || null,
       project_note || null, remarks || null, status || 'Completed', created_by || 'System']
    );
    const workId = rows[0].id;
    await compressAndStoreFiles(workId, req.files);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('library',$1,'✅',$2)",
      ['Completed Work added: ' + work_details, created_by || 'System']);
    const { rows: full } = await pool.query(`SELECT ${CW_COLS}, ${CW_FILES_AGG} FROM completed_works cw WHERE cw.id=$1`, [workId]);
    res.status(201).json(full[0]);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

app.put('/api/completed-works/:id', cwUpload.array('files', 10), async (req, res) => {
  const { work_details, ticket, quote_number, po_number, supplier, client, project_note, remarks, status } = req.body;
  if (!work_details) return res.status(400).json({ error: 'Work details required' });
  try {
    const { rows } = await pool.query(
      `UPDATE completed_works SET work_details=$1,ticket=$2,quote_number=$3,po_number=$4,supplier=$5,client=$6,
       project_note=$7,remarks=$8,status=$9,updated_at=NOW() WHERE id=$10 RETURNING id`,
      [work_details, ticket || null, quote_number || null, po_number || null, supplier || null, client || null,
       project_note || null, remarks || null, status || 'Completed', req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await compressAndStoreFiles(req.params.id, req.files); // adds any newly-selected files; existing ones untouched
    const { rows: full } = await pool.query(`SELECT ${CW_COLS}, ${CW_FILES_AGG} FROM completed_works cw WHERE cw.id=$1`, [req.params.id]);
    res.json(full[0]);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

app.delete('/api/completed-works/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM completed_works WHERE id=$1 RETURNING work_details', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('library',$1,'🗑️',$2)",
      ['Completed Work deleted: ' + rows[0].work_details, 'System']);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Purchase Requests ─────────────────────────────────────────
app.get('/api/purchase-requests', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM purchase_requests ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/purchase-requests', async (req, res) => {
  const { pr_number, request_date, requested_by, department, item_description, category, quantity, estimated_cost, supplier, priority, status, approved_by, approval_date, po_number, expected_delivery, received_date, notes, created_by } = req.body;
  if (!pr_number || !item_description) return res.status(400).json({ error: 'PR number and item description required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO purchase_requests (pr_number, request_date, requested_by, department, item_description, category, quantity, estimated_cost, supplier, priority, status, approved_by, approval_date, po_number, expected_delivery, received_date, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
      [pr_number, request_date||null, requested_by, department, item_description, category, quantity||1, estimated_cost||0, supplier, priority||'Medium', status||'Draft', approved_by, approval_date||null, po_number, expected_delivery||null, received_date||null, notes, created_by]
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('purchase',$1,'🛒',$2)",
      ['PR raised: ' + pr_number + ' — ' + item_description, requested_by||created_by||'System']);
    broadcast({ type: 'db_update', table: 'purchase_requests', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/purchase-requests/:id', async (req, res) => {
  const { id } = req.params;
  const f = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE purchase_requests SET pr_number=$1, request_date=$2, requested_by=$3, department=$4, item_description=$5, category=$6, quantity=$7, estimated_cost=$8, supplier=$9, priority=$10, status=$11, approved_by=$12, approval_date=$13, po_number=$14, expected_delivery=$15, received_date=$16, notes=$17, updated_at=NOW()
       WHERE id=$18 RETURNING *`,
      [f.pr_number, f.request_date||null, f.requested_by, f.department, f.item_description, f.category, f.quantity||1, f.estimated_cost||0, f.supplier, f.priority, f.status, f.approved_by, f.approval_date||null, f.po_number, f.expected_delivery||null, f.received_date||null, f.notes, id]
    );
    if (!rows.length) return res.status(404).json({ error: 'not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('purchase',$1,'✏️',$2)",
      ['PR updated: ' + (rows[0].pr_number||id) + ' → ' + (f.status||''), f.requested_by||f.created_by||'System']);
    broadcast({ type: 'db_update', table: 'purchase_requests', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/purchase-requests/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM purchase_requests WHERE id=$1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('purchase',$1,'🗑️',$2)",
      ['PR deleted (ID: ' + req.params.id + ')', req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'purchase_requests', ts: Date.now() });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── User Config (auto-migrate + API) ──────────────────────────
async function ensureUserConfig() {

  // ── 1. Core user_config table ────────────────────────────────
  const ucExists = await pool.query(`SELECT to_regclass('public.user_config')`);
  if (!ucExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE user_config (
        user_id               TEXT PRIMARY KEY,
        name                  TEXT NOT NULL,
        role                  TEXT NOT NULL,
        color                 TEXT DEFAULT '#64748b',
        password              TEXT NOT NULL,
        must_change_password  BOOLEAN NOT NULL DEFAULT TRUE,
        password_changed_at   TIMESTAMPTZ,
        password_history      TEXT[] DEFAULT ARRAY[]::TEXT[],
        modules               TEXT[] DEFAULT ARRAY['stock'],
        is_admin              BOOLEAN NOT NULL DEFAULT FALSE,
        is_active             BOOLEAN NOT NULL DEFAULT TRUE,
        email                 TEXT,
        phone                 TEXT,
        branch                TEXT,
        department            TEXT,
        avatar_color          TEXT DEFAULT '#64748b',
        last_login_at         TIMESTAMPTZ,
        last_login_ip         TEXT,
        login_count           INTEGER NOT NULL DEFAULT 0,
        failed_attempts       INTEGER NOT NULL DEFAULT 0,
        locked_until          TIMESTAMPTZ,
        last_failed_at        TIMESTAMPTZ,
        created_by            TEXT,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX idx_uc_role   ON user_config(role);
      CREATE INDEX idx_uc_active ON user_config(is_active);
      CREATE INDEX idx_uc_email  ON user_config(email);
      CREATE INDEX idx_uc_locked ON user_config(locked_until);

      INSERT INTO user_config (user_id,name,role,color,password,modules,is_admin,must_change_password,email,branch,department,created_by) VALUES
        ('u0','Super Admin','System Administrator','#ef4444','admin@123',ARRAY['stock','asset','key','quote','purchase','telecom','renewals','library','work','device','support','task','archive'],TRUE,TRUE,NULL,'Head Office','IT','system');
    `);
    console.log('✅  user_config table created and seeded');
  } else {
    // ── Migrate existing user_config to new columns ───────────
    const migrations = [
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS email TEXT`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS phone TEXT`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS branch TEXT`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS department TEXT`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS avatar_color TEXT DEFAULT '#64748b'`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT TRUE`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS password_history TEXT[] DEFAULT ARRAY[]::TEXT[]`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS last_login_ip TEXT`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS last_failed_at TIMESTAMPTZ`,
      `ALTER TABLE user_config ADD COLUMN IF NOT EXISTS created_by TEXT`,
    ];
    for (const sql of migrations) { try { await pool.query(sql); } catch(e) {} }

    // ── Remove legacy seeded users u1–u4 (keep only Super Admin) ─
    try {
      await pool.query(`DELETE FROM user_config WHERE user_id IN ('u1','u2','u3','u4')`);
      console.log('✅  Legacy users u1–u4 removed');
    } catch(e) { console.warn('Legacy user removal:', e.message); }

    // ── Ensure Super Admin password is admin@123 (standardise) ──
    try {
      await pool.query(`
        UPDATE user_config
        SET password = 'admin@123',
            must_change_password = TRUE,
            password_changed_at = NULL,
            updated_at = NOW()
        WHERE user_id = 'u0'
          AND password_changed_at IS NULL
      `);
      console.log('✅  Super Admin password standardised to admin@123');
    } catch(e) { console.warn('Super Admin pw update:', e.message); }

    // ── Ensure Super Admin has all modules including work ─────────
    try {
      await pool.query(`
        UPDATE user_config
        SET modules = ARRAY['stock','asset','key','quote','purchase','telecom','renewals','library','work','device','support','task','archive'],
            updated_at = NOW()
        WHERE user_id = 'u0'
      `);
    } catch(e) {}

    // ── must_change_password sanity fix ───────────────────────────
    await pool.query(`UPDATE user_config SET must_change_password=TRUE WHERE must_change_password IS NULL OR (must_change_password=FALSE AND password_changed_at IS NULL)`);
    console.log('✅  user_config migrated');
  }

  // ── 2. user_sessions table ───────────────────────────────────
  const sessExists = await pool.query(`SELECT to_regclass('public.user_sessions')`);
  if (!sessExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE user_sessions (
        id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        user_id     TEXT NOT NULL REFERENCES user_config(user_id) ON DELETE CASCADE,
        user_name   TEXT NOT NULL,
        event       TEXT NOT NULL CHECK (event IN ('login','logout','password_change','failed_login','account_locked','account_unlocked','pw_reset_by_admin')),
        ip_address  TEXT,
        user_agent  TEXT,
        detail      TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX idx_sessions_user    ON user_sessions(user_id);
      CREATE INDEX idx_sessions_event   ON user_sessions(event);
      CREATE INDEX idx_sessions_created ON user_sessions(created_at DESC);
    `);
    console.log('✅  user_sessions table created');
  }

  // ── 3. user_permissions table ────────────────────────────────
  const permExists = await pool.query(`SELECT to_regclass('public.user_permissions')`);
  if (!permExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE user_permissions (
        id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        user_id     TEXT NOT NULL REFERENCES user_config(user_id) ON DELETE CASCADE,
        module      TEXT NOT NULL,
        can_view    BOOLEAN NOT NULL DEFAULT TRUE,
        can_create  BOOLEAN NOT NULL DEFAULT TRUE,
        can_edit    BOOLEAN NOT NULL DEFAULT TRUE,
        can_delete  BOOLEAN NOT NULL DEFAULT FALSE,
        can_export  BOOLEAN NOT NULL DEFAULT FALSE,
        can_approve BOOLEAN NOT NULL DEFAULT FALSE,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, module)
      );
      CREATE INDEX idx_perm_user   ON user_permissions(user_id);
      CREATE INDEX idx_perm_module ON user_permissions(module);

      -- Seed Super Admin permissions only
      INSERT INTO user_permissions (user_id,module,can_view,can_create,can_edit,can_delete,can_export,can_approve)
      SELECT 'u0',m,TRUE,TRUE,TRUE,TRUE,TRUE,TRUE FROM unnest(ARRAY['stock','asset','key','quote','purchase','telecom','renewals','library','work','device','support','task','archive','admin']) AS m ON CONFLICT DO NOTHING;
    `);
    console.log('✅  user_permissions table created and seeded');
  }

  // ── 4. Other tables ──────────────────────────────────────────
  const prExists = await pool.query(`SELECT to_regclass('public.purchase_requests')`);
  if (!prExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE purchase_requests (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        pr_number TEXT NOT NULL, request_date DATE DEFAULT CURRENT_DATE,
        requested_by TEXT, department TEXT, item_description TEXT NOT NULL,
        category TEXT, quantity INTEGER DEFAULT 1, estimated_cost NUMERIC(12,2) DEFAULT 0,
        supplier TEXT, priority TEXT DEFAULT 'Medium', status TEXT DEFAULT 'Draft',
        approved_by TEXT, approval_date DATE, po_number TEXT,
        expected_delivery DATE, received_date DATE, notes TEXT, created_by TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_pr_status ON purchase_requests(status);
      CREATE INDEX idx_pr_created ON purchase_requests(created_at DESC);
    `);
    console.log('✅  purchase_requests table created');
  }

  const qaExists = await pool.query(`SELECT to_regclass('public.quote_approvers')`);
  if (!qaExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE quote_approvers (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        name TEXT NOT NULL, position TEXT, email TEXT, branch TEXT, department TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_quote_approvers_name ON quote_approvers(name);
    `);
    console.log('✅  quote_approvers table created');
  }

  // ── 5. Quotation column migrations ───────────────────────────
  try {
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS approval_position TEXT`);
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS approval_branch TEXT`);
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS approval_dept TEXT`);
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS supplier_status TEXT DEFAULT 'Waiting'`);
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS quote_subject TEXT`);
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS location TEXT`);
    await pool.query(`ALTER TABLE quotations ADD COLUMN IF NOT EXISTS po_created_date DATE`);
  } catch(e) {}

  // ── 6. sim_cards ─────────────────────────────────────────────
  const simTableCheck = await pool.query(`SELECT to_regclass('public.sim_cards')`);
  if (!simTableCheck.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE sim_cards (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        customer_id TEXT NOT NULL, customer_name TEXT NOT NULL, service_number TEXT NOT NULL,
        sim_number TEXT, plan TEXT, addon_plans TEXT, employee_name TEXT, employee_id TEXT,
        branch TEXT, department TEXT, issue_date DATE, sr_number TEXT, qid TEXT, account TEXT,
        remarks TEXT, status TEXT DEFAULT 'Active', created_by TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_sim_cards_customer ON sim_cards(customer_id);
      CREATE INDEX idx_sim_cards_created  ON sim_cards(created_at DESC);
    `);
    console.log('✅  sim_cards table created');
  }
  try { await pool.query(`ALTER TABLE sim_cards ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Active'`); } catch(e) {}
  try { await pool.query(`ALTER TABLE sim_cards ADD COLUMN IF NOT EXISTS account TEXT`); } catch(e) {}
  try { await pool.query(`ALTER TABLE sim_cards ADD COLUMN IF NOT EXISTS remarks TEXT`); } catch(e) {}
  try {
    await pool.query(`ALTER TABLE sim_cards DROP CONSTRAINT IF EXISTS sim_cards_status_check`);
    await pool.query(`ALTER TABLE sim_cards ADD CONSTRAINT sim_cards_status_check CHECK (status IN ('Active', 'Parking', 'Terminated', 'Re issue', 'Lost', 'Duplicate'))`);
  } catch(e) {}

  // ── 6b. sim_plan_upgrades ────────────────────────────────────
  const simUpgTableCheck = await pool.query(`SELECT to_regclass('public.sim_plan_upgrades')`);
  if (!simUpgTableCheck.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE sim_plan_upgrades (
        id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        upgrade_ref           TEXT UNIQUE,
        service_number        TEXT NOT NULL,
        customer_name         TEXT,
        employee_name         TEXT,
        employee_id           TEXT,
        branch                TEXT,
        department            TEXT,
        current_plan          TEXT,
        current_addon_plans   TEXT,
        new_plan              TEXT NOT NULL,
        new_addon_plans       TEXT,
        upgrade_date          DATE,
        status                TEXT DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Completed', 'Cancelled')),
        remarks               TEXT,
        created_by            TEXT,
        created_at            TIMESTAMPTZ DEFAULT NOW(),
        updated_at            TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_simupg_service ON sim_plan_upgrades(service_number);
      CREATE INDEX idx_simupg_status  ON sim_plan_upgrades(status);
      CREATE INDEX idx_simupg_created ON sim_plan_upgrades(created_at DESC);
    `);
    console.log('✅  sim_plan_upgrades table created');
  }

  // ── 7. roaming_activations ───────────────────────────────────
  const roamingTableCheck = await pool.query(`SELECT to_regclass('public.roaming_activations')`);
  if (!roamingTableCheck.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE roaming_activations (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        req_date DATE, customer_number TEXT, service_number TEXT NOT NULL,
        plan TEXT, employee_name TEXT, employee_code TEXT,
        travel_date_start DATE, travel_date_end DATE,
        travel_location TEXT, nationality TEXT, roaming_pack TEXT,
        branch TEXT, division TEXT, sr_number TEXT, remarks TEXT,
        created_by TEXT, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_roaming_created ON roaming_activations(created_at DESC);
    `);
    console.log('✅  roaming_activations table created');
  }

  // ── 8. app_licenses ──────────────────────────────────────────
  const appLicTableCheck = await pool.query(`SELECT to_regclass('public.app_licenses')`);
  if (!appLicTableCheck.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE app_licenses (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        app_name TEXT NOT NULL,
        location TEXT, branch TEXT, department TEXT,
        base_url TEXT, bundle_id TEXT, license_key TEXT,
        up_date DATE, exp_date DATE,
        created_by TEXT, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_app_licenses_created ON app_licenses(created_at DESC);
    `);
    console.log('✅  app_licenses table created');
  }

  // ── 9. Fix legacy module names in activity log ───────────────
  try { await pool.query(`UPDATE activity SET module='key' WHERE module='keyvault'`); } catch(e) {}

  // ── Password Hashing Migration ────────────────────────────────
  try {
    const { rows } = await pool.query(`SELECT user_id, password FROM user_config`);
    for (const row of rows) {
      if (row.password && !row.password.startsWith('$2a$') && !row.password.startsWith('$2b$')) {
        const hashedPassword = await bcrypt.hash(row.password, 10);
        await pool.query(`UPDATE user_config SET password=$1 WHERE user_id=$2`, [hashedPassword, row.user_id]);
        console.log(`✅ Hashed password for user ${row.user_id}`);
      }
    }
  } catch(e) { console.warn('Password hashing migration warning:', e.message); }

  try {
    // Add 'work' and 'device' to Super Admin if missing
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'work'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('work' = ANY(modules))
    `);
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'device'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('device' = ANY(modules))
    `);
    // Add 'work' to all non-admin users who already have 'stock' or 'asset' access
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'work'), updated_at = NOW()
      WHERE is_admin = FALSE
        AND NOT ('work' = ANY(modules))
        AND ('stock' = ANY(modules) OR 'asset' = ANY(modules))
    `);
    // Seed permissions for any user who now has 'work' or 'device' but no permission row yet
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'work',
        TRUE, TRUE, TRUE,
        CASE WHEN uc.is_admin THEN TRUE ELSE FALSE END,
        TRUE,
        CASE WHEN uc.is_admin THEN TRUE ELSE FALSE END
      FROM user_config uc
      WHERE 'work' = ANY(uc.modules)
        AND NOT EXISTS (
          SELECT 1 FROM user_permissions p
          WHERE p.user_id = uc.user_id AND p.module = 'work'
        )
    `);
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'device',
        TRUE, TRUE, TRUE,
        CASE WHEN uc.is_admin THEN TRUE ELSE FALSE END,
        TRUE,
        CASE WHEN uc.is_admin THEN TRUE ELSE FALSE END
      FROM user_config uc
      WHERE 'device' = ANY(uc.modules)
        AND NOT EXISTS (
          SELECT 1 FROM user_permissions p
          WHERE p.user_id = uc.user_id AND p.module = 'device'
        )
    `);
    console.log('✅  work/device module migrations applied to existing users');
  } catch(e) { console.warn('work module migration warning:', e.message); }

  // ── 8. work_orders table ─────────────────────────────────────
  const woExists = await pool.query(`SELECT to_regclass('public.work_orders')`);
  if (!woExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE work_orders (
        id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        ref_no           TEXT UNIQUE,
        work_description TEXT NOT NULL,
        assigned_to      TEXT NOT NULL,
        approvals        TEXT,
        permits          TEXT,
        quote_ref        TEXT,
        contact_name     TEXT,
        contact_number   TEXT,
        contact_email    TEXT,
        status           TEXT NOT NULL DEFAULT 'Running' CHECK (status IN ('Running','Suspend','Closed')),
        assigned_date    DATE,
        due_date         DATE,
        schedule_time    TIMESTAMPTZ,
        notes            TEXT,
        created_by       TEXT,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX idx_wo_status  ON work_orders(status);
      CREATE INDEX idx_wo_due     ON work_orders(due_date);
      CREATE INDEX idx_wo_sched   ON work_orders(schedule_time);
      CREATE INDEX idx_wo_created ON work_orders(created_at DESC);
    `);
    console.log('✅  work_orders table created');
  }

  // ── 8b. projects table ───────────────────────────────────────
  const projExists = await pool.query(`SELECT to_regclass('public.projects')`);
  if (!projExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE projects (
        id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        project_ref      TEXT UNIQUE,
        name             TEXT NOT NULL,
        description      TEXT,
        client           TEXT,
        department       TEXT,
        branch           TEXT,
        assigned_to      TEXT,
        priority         TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
        status           TEXT NOT NULL DEFAULT 'On Paper' CHECK (status IN ('On Paper','On Going','Completed')),
        start_date       DATE,
        due_date         DATE,
        completed_date   DATE,
        budget           NUMERIC(12,2) DEFAULT 0,
        notes            TEXT,
        created_by       TEXT,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX idx_proj_status  ON projects(status);
      CREATE INDEX idx_proj_due     ON projects(due_date);
      CREATE INDEX idx_proj_created ON projects(created_at DESC);
    `);
    console.log('✅  projects table created');
  }

  // ── 8c. project_followups table ──────────────────────────────
  const pfuExists = await pool.query(`SELECT to_regclass('public.project_followups')`);
  if (!pfuExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE project_followups (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        notes         TEXT NOT NULL,
        followup_date DATE NOT NULL,
        followup_time TEXT,
        assigned_to   TEXT,
        is_done       BOOLEAN DEFAULT false,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_pfu_project ON project_followups(project_id);
      CREATE INDEX idx_pfu_date    ON project_followups(followup_date);
      CREATE INDEX idx_pfu_done    ON project_followups(is_done);
    `);
    console.log('✅  project_followups table created');
  }

  // ── 9. devices table ─────────────────────────────────────────
  const devExists = await pool.query(`SELECT to_regclass('public.devices')`);
  if (!devExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE devices (
        id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        name        TEXT NOT NULL,
        type        TEXT NOT NULL,
        serial_no   TEXT,
        ip_address  TEXT,
        status      TEXT DEFAULT 'Active',
        assigned_to TEXT,
        department  TEXT,
        location    TEXT,
        notes       TEXT,
        remarks     TEXT,
        comments    TEXT,
        mac_address TEXT,
        asset_code  TEXT,
        assigned_date DATE,
        os          TEXT,
        created_by  TEXT,
        created_at  TIMESTAMPTZ DEFAULT NOW(),
        updated_at  TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_dev_type    ON devices(type);
      CREATE INDEX idx_dev_status  ON devices(status);
      CREATE INDEX idx_dev_created ON devices(created_at DESC);
    `);
    console.log('✅  devices table created');
  }
  try { await pool.query(`ALTER TABLE devices ADD COLUMN IF NOT EXISTS mac_address TEXT`); } catch(e) {}
  try { await pool.query(`ALTER TABLE devices ADD COLUMN IF NOT EXISTS asset_code TEXT`); } catch(e) {}
  try { await pool.query(`ALTER TABLE devices ADD COLUMN IF NOT EXISTS assigned_date DATE`); } catch(e) {}
  try { await pool.query(`ALTER TABLE devices ADD COLUMN IF NOT EXISTS os TEXT`); } catch(e) {}
  try { await pool.query(`ALTER TABLE devices ADD COLUMN IF NOT EXISTS comments TEXT`); } catch(e) {}
  try { await pool.query(`ALTER TABLE devices ADD COLUMN IF NOT EXISTS marked BOOLEAN DEFAULT FALSE`); } catch(e) {}

  // ── 10. support_tickets table ────────────────────────────────
  const supExists = await pool.query(`SELECT to_regclass('public.support_tickets')`);
  if (!supExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE support_tickets (
        id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        ticket_no        TEXT UNIQUE,
        subject          TEXT NOT NULL,
        description      TEXT,
        category         TEXT DEFAULT 'Hardware',
        priority         TEXT DEFAULT 'Medium',
        status           TEXT DEFAULT 'Open',
        requested_by     TEXT,
        assigned_to      TEXT,
        location         TEXT,
        department       TEXT,
        contact_number   TEXT,
        resolution_notes TEXT,
        resolved_at      TIMESTAMPTZ,
        created_by       TEXT,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX idx_sup_status  ON support_tickets(status);
      CREATE INDEX idx_sup_priority ON support_tickets(priority);
      CREATE INDEX idx_sup_created ON support_tickets(created_at DESC);
    `);
    console.log('✅  support_tickets table created');
  }

  // ── support_tickets: add requested_through column ─────────────
  try {
    await pool.query(`ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS requested_through TEXT DEFAULT 'Verbal' CHECK (requested_through IN ('Verbal','Telecom','Mail','Com Chat','Ticket'))`);
    console.log('✅  support_tickets requested_through column ready');
  } catch(e) { console.warn('support_tickets requested_through migration:', e.message); }

  // ── 12. renewals table ──────────────────────────────────────
  const renExists = await pool.query(`SELECT to_regclass('public.renewals')`);
  if (!renExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE renewals (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        license_name  TEXT NOT NULL,
        license_type  TEXT NOT NULL DEFAULT 'Software',
        vendor        TEXT,
        assigned_to   TEXT,
        department    TEXT,
        branch        TEXT,
        cost          NUMERIC(12,2) DEFAULT 0,
        currency      TEXT DEFAULT 'QAR',
        start_date    DATE,
        due_date      DATE NOT NULL,
        reminder_days INTEGER DEFAULT 45,
        status        TEXT DEFAULT 'Pending',
        notes         TEXT,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_ren_due     ON renewals(due_date);
      CREATE INDEX idx_ren_status  ON renewals(status);
      CREATE INDEX idx_ren_created ON renewals(created_at DESC);
    `);
    console.log('✅  renewals table created');
  }
  try { await pool.query(`ALTER TABLE renewals ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'QAR'`); } catch(e) {}
  try { await pool.query(`ALTER TABLE renewals ADD COLUMN IF NOT EXISTS branch TEXT`); } catch(e) {}
  try { await pool.query(`ALTER TABLE renewals ADD COLUMN IF NOT EXISTS reminder_days INTEGER DEFAULT 45`); } catch(e) {}

  // Renewals module migration
  try {
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'renewals'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('renewals' = ANY(modules))
    `);
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'renewals', TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
      FROM user_config uc
      WHERE is_admin = TRUE
        AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = uc.user_id AND p.module = 'renewals')
    `);
    console.log('✅  renewals module migrations applied');
  } catch(e) { console.warn('renewals migration warning:', e.message); }

  // Support module migration
  try {
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'support'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('support' = ANY(modules))
    `);
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'support', TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
      FROM user_config uc
      WHERE 'support' = ANY(uc.modules)
        AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = uc.user_id AND p.module = 'support')
    `);
  } catch(e) {}

  // ── 11. broadband_connections table ──────────────────────────
  const bbExists = await pool.query(`SELECT to_regclass('public.broadband_connections')`);
  if (!bbExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE broadband_connections (
        id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        connection_ref    TEXT UNIQUE,
        provider          TEXT NOT NULL,
        account_number    TEXT,
        service_number    TEXT,
        connection_type   TEXT NOT NULL DEFAULT 'Fiber'
                          CHECK (connection_type IN ('Fiber','DSL','Cable','Wireless','Leased Line','Other')),
        plan_name         TEXT,
        bandwidth_down    INTEGER DEFAULT 0,
        bandwidth_up      INTEGER DEFAULT 0,
        ip_address        TEXT,
        ip_type           TEXT DEFAULT 'Dynamic' CHECK (ip_type IN ('Static','Dynamic')),
        location          TEXT,
        branch            TEXT,
        department        TEXT,
        assigned_to       TEXT,
        isp_contact_name  TEXT,
        isp_contact_phone TEXT,
        monthly_cost      NUMERIC(10,2) DEFAULT 0,
        contract_start    DATE,
        contract_end      DATE,
        installation_date DATE,
        router_make       TEXT,
        router_model      TEXT,
        router_serial     TEXT,
        status            TEXT NOT NULL DEFAULT 'Active'
                          CHECK (status IN ('Active','Inactive','Suspended','Terminated')),
        notes             TEXT,
        created_by        TEXT,
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_bb_status  ON broadband_connections(status);
      CREATE INDEX idx_bb_created ON broadband_connections(created_at DESC);
      CREATE INDEX idx_bb_expiry  ON broadband_connections(contract_end);
    `);
    console.log('✅  broadband_connections table created');
  }
  try { await pool.query(`ALTER TABLE broadband_connections ADD COLUMN IF NOT EXISTS service_number TEXT`); } catch(e) {}

  // ── 12. broadband_upgrades table ──────────────────────────────
  const bbUpgExists = await pool.query(`SELECT to_regclass('public.broadband_upgrades')`);
  if (!bbUpgExists.rows[0].to_regclass) {
    await pool.query(`
      CREATE TABLE broadband_upgrades (
        id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        upgrade_ref       TEXT UNIQUE,
        provider          TEXT NOT NULL,
        account_number    TEXT,
        service_number    TEXT,
        connection_type   TEXT DEFAULT 'Fiber',
        current_plan      TEXT,
        upgrade_plan      TEXT,
        bandwidth_down    INTEGER DEFAULT 0,
        location          TEXT,
        branch            TEXT,
        department        TEXT,
        assigned_to       TEXT,
        isp_contact_name  TEXT,
        isp_contact_phone TEXT,
        monthly_cost      NUMERIC(10,2) DEFAULT 0,
        contract_start    DATE,
        activation_date   DATE,
        router_make       TEXT,
        router_model      TEXT,
        router_serial     TEXT,
        status            TEXT DEFAULT 'Pending',
        notes             TEXT,
        created_by        TEXT,
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX idx_bbupg_status  ON broadband_upgrades(status);
      CREATE INDEX idx_bbupg_created ON broadband_upgrades(created_at DESC);
    `);
    console.log('✅  broadband_upgrades table created');
  }
  try { await pool.query(`ALTER TABLE broadband_upgrades ADD COLUMN IF NOT EXISTS service_number TEXT`); } catch(e) {}

  // Broadband module migration for existing admins
  try {
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'telecom'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('telecom' = ANY(modules))
    `);
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'telecom', TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
      FROM user_config uc
      WHERE is_admin = TRUE
        AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = uc.user_id AND p.module = 'telecom')
    `);
    console.log('✅  broadband module migrations applied');
  } catch(e) { console.warn('broadband module migration warning:', e.message); }

  // ── Task repeat columns migration ────────────────────────────
  try {
    await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS repeat_type TEXT DEFAULT 'none' CHECK (repeat_type IN ('none','daily','weekly','monthly'))`);
    await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS repeat_days TEXT`);
    console.log('✅  task repeat columns ready');
  } catch(e) { console.warn('task repeat migration:', e.message); }

  // ── Work Permits table ───────────────────────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS work_permits (
        id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        permit_no           TEXT UNIQUE,
        work_order_id       TEXT,
        permit_type         TEXT NOT NULL DEFAULT 'General'
                            CHECK (permit_type IN ('Hot Work','Cold Work','Confined Space','Electrical','Working at Height','General','Custom')),
        location            TEXT,
        description         TEXT,
        issued_to           TEXT,
        department          TEXT,
        valid_from          DATE,
        valid_to            DATE,
        status              TEXT NOT NULL DEFAULT 'Active'
                            CHECK (status IN ('Active','Expired','Cancelled')),
        safety_requirements TEXT,
        approved_by         TEXT,
        issued_by           TEXT,
        notes               TEXT,
        created_by          TEXT,
        created_at          TIMESTAMPTZ DEFAULT NOW(),
        updated_at          TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_wp_status    ON work_permits(status);
      CREATE INDEX IF NOT EXISTS idx_wp_type      ON work_permits(permit_type);
      CREATE INDEX IF NOT EXISTS idx_wp_created   ON work_permits(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wp_workorder ON work_permits(work_order_id);
    `);
    console.log('✅  work_permits table ready');
  } catch(e) { console.warn('work_permits migration:', e.message); }

  // ── work_permits: add work_status column ─────────────────────
  try {
    await pool.query(`ALTER TABLE work_permits ADD COLUMN IF NOT EXISTS work_status TEXT NOT NULL DEFAULT 'Open' CHECK (work_status IN ('Open','In Progress','Hold','Stop','Completed'))`);
    console.log('✅  work_permits work_status column ready');
  } catch(e) { console.warn('work_permits work_status migration:', e.message); }

  // ── work_followups table ──────────────────────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS work_followups (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        fu_no         TEXT UNIQUE,
        work_order_id TEXT,
        description   TEXT NOT NULL,
        followup_date DATE,
        due_date      DATE,
        assigned_to   TEXT,
        contact_name  TEXT,
        contact_number TEXT,
        status        TEXT NOT NULL DEFAULT 'Pending'
                      CHECK (status IN ('Pending','In Progress','Done','Cancelled')),
        notes         TEXT,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_wfu_status  ON work_followups(status);
      CREATE INDEX IF NOT EXISTS idx_wfu_due     ON work_followups(due_date);
      CREATE INDEX IF NOT EXISTS idx_wfu_created ON work_followups(created_at DESC);
    `);
    console.log('✅  work_followups table ready');
  } catch(e) { console.warn('work_followups migration:', e.message); }

  // ── misc_followcheck table ────────────────────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS misc_followcheck (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        fc_no         TEXT UNIQUE,
        title         TEXT NOT NULL,
        description   TEXT,
        assigned_to   TEXT,
        followup_date DATE,
        due_date      DATE,
        priority      TEXT NOT NULL DEFAULT 'normal'
                      CHECK (priority IN ('high','normal','low')),
        status        TEXT NOT NULL DEFAULT 'Pending'
                      CHECK (status IN ('Pending','In Progress','Done','Cancelled')),
        notes         TEXT,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_mfc_status  ON misc_followcheck(status);
      CREATE INDEX IF NOT EXISTS idx_mfc_due     ON misc_followcheck(due_date);
      CREATE INDEX IF NOT EXISTS idx_mfc_created ON misc_followcheck(created_at DESC);
    `);
    console.log('✅  misc_followcheck table ready');
  } catch(e) { console.warn('misc_followcheck migration:', e.message); }

  // ── Task module access migration ──────────────────────────────
  try {
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'task'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('task' = ANY(modules))
    `);
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'task', TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
      FROM user_config uc
      WHERE 'task' = ANY(uc.modules)
        AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = uc.user_id AND p.module = 'task')
    `);
    console.log('✅  task module access ready');
  } catch(e) { console.warn('task module migration:', e.message); }

  // ── Asset Handovers table ────────────────────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS asset_handovers (
        id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        handover_no       TEXT UNIQUE,
        employee_name     TEXT NOT NULL,
        employee_code     TEXT,
        division          TEXT,
        branch            TEXT,
        asset_transfer_no TEXT,
        request_ref       TEXT,
        handover_date     DATE,
        handover_by       TEXT,
        items             JSONB DEFAULT '[]',
        sig_asset_charge  TEXT,
        sig_received_by   TEXT,
        sig_verify_manager TEXT,
        sig_it_manager    TEXT,
        remarks           TEXT,
        created_by        TEXT,
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_aho_date ON asset_handovers(handover_date DESC);
      CREATE INDEX IF NOT EXISTS idx_aho_emp  ON asset_handovers(employee_name);
    `);
    console.log('\u2705  asset_handovers table ready');
  } catch(e) { console.warn('asset_handovers migration:', e.message); }

  // \u2500\u2500 Asset Returns table \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS asset_returns (
        id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        return_no         TEXT UNIQUE,
        employee_name     TEXT NOT NULL,
        employee_code     TEXT,
        division          TEXT,
        branch            TEXT,
        handover_ref      TEXT,
        return_date       DATE,
        received_by       TEXT,
        items             JSONB DEFAULT '[]',
        sig_returned_by   TEXT,
        sig_received_by   TEXT,
        sig_verify_manager TEXT,
        sig_it_manager    TEXT,
        remarks           TEXT,
        created_by        TEXT,
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_arn_date ON asset_returns(return_date DESC);
      CREATE INDEX IF NOT EXISTS idx_arn_emp  ON asset_returns(employee_name);
    `);
    console.log('\u2705  asset_returns table ready');
  } catch(e) { console.warn('asset_returns migration:', e.message); }

  // \u2500\u2500 misc_items table \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS misc_items (
        id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        title       TEXT NOT NULL,
        category    TEXT DEFAULT 'General',
        description TEXT,
        status      TEXT DEFAULT 'active' CHECK (status IN ('active','archived')),
        priority    TEXT DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
        created_by  TEXT,
        created_at  TIMESTAMPTZ DEFAULT NOW(),
        updated_at  TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_misc_status   ON misc_items(status);
      CREATE INDEX IF NOT EXISTS idx_misc_created  ON misc_items(created_at DESC);
    `);
    console.log('\u2705  misc_items table ready');
  } catch(e) { console.warn('misc_items migration:', e.message); }

  // \u2500\u2500 cards table \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cards (
        id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        card_holder         TEXT NOT NULL,
        card_type           TEXT DEFAULT 'Visa' CHECK (card_type IN ('Visa','Mastercard','Amex','Discover','Other')),
        card_number_last4   TEXT,
        bank_name           TEXT,
        credit_limit        NUMERIC(15,2) DEFAULT 0,
        expiry_month        SMALLINT CHECK (expiry_month BETWEEN 1 AND 12),
        expiry_year         SMALLINT,
        department          TEXT,
        assigned_to         TEXT,
        status              TEXT DEFAULT 'active' CHECK (status IN ('active','expired','cancelled','blocked')),
        notes               TEXT,
        created_by          TEXT,
        created_at          TIMESTAMPTZ DEFAULT NOW(),
        updated_at          TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_cards_status  ON cards(status);
      CREATE INDEX IF NOT EXISTS idx_cards_created ON cards(created_at DESC);
    `);
    console.log('\u2705  cards table ready');
  } catch(e) { console.warn('cards migration:', e.message); }
  // card_purchases table
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS card_purchases (
        id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        sl_no        INTEGER GENERATED ALWAYS AS IDENTITY,
        vendor       TEXT NOT NULL,
        department   TEXT,
        division     TEXT,
        invoice_date DATE,
        invoice_no   TEXT,
        adding_date  DATE DEFAULT CURRENT_DATE,
        currency     TEXT DEFAULT 'QAR' CHECK (currency IN ('QAR','USD')),
        amount_qar   NUMERIC(15,2) DEFAULT 0,
        amount_usd   NUMERIC(15,2) DEFAULT 0,
        notes        TEXT,
        created_by   TEXT,
        created_at   TIMESTAMPTZ DEFAULT NOW(),
        updated_at   TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_cpurch_created ON card_purchases(created_at DESC);
    `);
    console.log('\u2705  card_purchases table ready');
  } catch(e) { console.warn('card_purchases migration:', e.message); }

  // card_balance_config table
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS card_balance_config (
        id              INTEGER PRIMARY KEY DEFAULT 1,
        opening_balance NUMERIC(15,2) DEFAULT 0,
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      );
      INSERT INTO card_balance_config (id, opening_balance) VALUES (1, 0) ON CONFLICT DO NOTHING;
    `);
    console.log('\u2705  card_balance_config ready');
  } catch(e) { console.warn('card_balance_config migration:', e.message); }


  // \u2500\u2500 misc module access for admins \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  try {
    await pool.query(`
      UPDATE user_config
      SET modules = array_append(modules, 'misc'), updated_at = NOW()
      WHERE is_admin = TRUE AND NOT ('misc' = ANY(modules))
    `);
    await pool.query(`
      INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
      SELECT uc.user_id, 'misc', TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
      FROM user_config uc
      WHERE 'misc' = ANY(uc.modules)
        AND NOT EXISTS (SELECT 1 FROM user_permissions p WHERE p.user_id = uc.user_id AND p.module = 'misc')
    `);
    console.log('\u2705  misc module access ready');
  } catch(e) { console.warn('misc module migration:', e.message); }

  // ── remote_access table ───────────────────────────────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS remote_access (
        id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        company         TEXT,
        location        TEXT,
        pc_name         TEXT,
        user_name       TEXT,
        anydesk_id      TEXT,
        vnc_id          TEXT,
        teamviewer_id   TEXT,
        rustdesk_id     TEXT,
        credentials     TEXT,
        remarks         TEXT,
        last_updated_date DATE,
        created_by      TEXT,
        created_at      TIMESTAMPTZ DEFAULT NOW(),
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_ra_company ON remote_access(company);
      CREATE INDEX IF NOT EXISTS idx_ra_created ON remote_access(created_at DESC);
    `);
    console.log('\u2705  remote_access table ready');
  } catch(e) { console.warn('remote_access migration:', e.message); }

  // ── dismantling_items table (Archive module) ──────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS dismantling_items (
        id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        item_name       TEXT NOT NULL,
        category        TEXT DEFAULT 'Hardware',
        description     TEXT,
        condition_state TEXT DEFAULT 'Fair'
                        CHECK (condition_state IN ('Good','Fair','Poor','Scrap')),
        location        TEXT,
        assigned_to     TEXT,
        dismantle_date  DATE,
        reason          TEXT,
        status          TEXT DEFAULT 'Pending'
                        CHECK (status IN ('Pending','In Progress','Completed','Disposed')),
        notes           TEXT,
        created_by      TEXT,
        created_at      TIMESTAMPTZ DEFAULT NOW(),
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_dis_status  ON dismantling_items(status);
      CREATE INDEX IF NOT EXISTS idx_dis_created ON dismantling_items(created_at DESC);
    `);
    console.log('✅  dismantling_items table ready');
  } catch(e) { console.warn('dismantling_items migration:', e.message); }

  // ── dismantling_items: add barcode/serial/asset_code/mfd columns ──
  const disCols = [
    `ALTER TABLE dismantling_items ADD COLUMN IF NOT EXISTS barcode TEXT`,
    `ALTER TABLE dismantling_items ADD COLUMN IF NOT EXISTS serial_number TEXT`,
    `ALTER TABLE dismantling_items ADD COLUMN IF NOT EXISTS asset_code TEXT`,
    `ALTER TABLE dismantling_items ADD COLUMN IF NOT EXISTS mfd TEXT`,
  ];
  for (const q of disCols) { try { await pool.query(q); } catch(e) {} }
  console.log('✅  dismantling_items extra columns ready');

  // ── tape_drives table (Archive module) ───────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tape_drives (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        label         TEXT NOT NULL,
        tape_type     TEXT DEFAULT 'LTO',
        capacity      TEXT,
        serial_number TEXT,
        asset_code    TEXT,
        barcode       TEXT,
        manufacturer  TEXT,
        location      TEXT,
        assigned_to   TEXT,
        status        TEXT DEFAULT 'Active' CHECK (status IN ('Active','In Use','Stored','Damaged','Disposed')),
        condition     TEXT DEFAULT 'Good'   CHECK (condition  IN ('Good','Fair','Poor','Scrap')),
        notes         TEXT,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_td_status  ON tape_drives(status);
      CREATE INDEX IF NOT EXISTS idx_td_created ON tape_drives(created_at DESC);
    `);
    console.log('✅  tape_drives table ready');
  } catch(e) { console.warn('tape_drives migration:', e.message); }

  // ── hard_disks table (Archive module) ────────────────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hard_disks (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        label         TEXT NOT NULL,
        disk_type     TEXT DEFAULT 'HDD',
        capacity      TEXT,
        interface     TEXT DEFAULT 'SATA',
        serial_number TEXT,
        asset_code    TEXT,
        barcode       TEXT,
        manufacturer  TEXT,
        location      TEXT,
        assigned_to   TEXT,
        status        TEXT DEFAULT 'Active' CHECK (status IN ('Active','In Use','Stored','Damaged','Disposed')),
        condition     TEXT DEFAULT 'Good'   CHECK (condition  IN ('Good','Fair','Poor','Scrap')),
        notes         TEXT,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_hd_status  ON hard_disks(status);
      CREATE INDEX IF NOT EXISTS idx_hd_created ON hard_disks(created_at DESC);
    `);
    console.log('✅  hard_disks table ready');
  } catch(e) { console.warn('hard_disks migration:', e.message); }

  // ── completed_works table (Info Library module) ──────────────
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS completed_works (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        work_details  TEXT NOT NULL,
        ticket        TEXT,
        quote_number  TEXT,
        po_number     TEXT,
        supplier      TEXT,
        client        TEXT,
        project_note  TEXT,
        remarks       TEXT,
        status        TEXT DEFAULT 'Completed' CHECK (status IN ('Completed','In Progress','Pending','On Hold')),
        file_name     TEXT,
        file_data     BYTEA,
        file_size     INTEGER,
        original_size INTEGER,
        created_by    TEXT,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        updated_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_cw_status  ON completed_works(status);
      CREATE INDEX IF NOT EXISTS idx_cw_created ON completed_works(created_at DESC);
    `);
    console.log('✅  completed_works table ready');
  } catch(e) { console.warn('completed_works migration:', e.message); }

  // ── completed_work_files table (multiple attachments per work) ──
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS completed_work_files (
        id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        work_id       TEXT NOT NULL REFERENCES completed_works(id) ON DELETE CASCADE,
        file_name     TEXT,
        file_data     BYTEA,
        file_size     INTEGER,
        original_size INTEGER,
        created_at    TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_cwf_work ON completed_work_files(work_id);
    `);
    // One-time move of any legacy single-file data into the new child
    // table, then clear the old columns so this becomes a no-op after
    // the first run (idempotent — safe to run on every boot).
    const { rows: legacy } = await pool.query(
      `SELECT id, file_name, file_data, file_size, original_size FROM completed_works WHERE file_data IS NOT NULL`
    );
    for (const r of legacy) {
      await pool.query(
        `INSERT INTO completed_work_files(work_id,file_name,file_data,file_size,original_size) VALUES($1,$2,$3,$4,$5)`,
        [r.id, r.file_name, r.file_data, r.file_size, r.original_size]
      );
      await pool.query(
        `UPDATE completed_works SET file_name=NULL,file_data=NULL,file_size=NULL,original_size=NULL WHERE id=$1`,
        [r.id]
      );
    }
    if (legacy.length) console.log(`✅  completed_work_files: migrated ${legacy.length} legacy attachment(s)`);
    console.log('✅  completed_work_files table ready');
  } catch(e) { console.warn('completed_work_files migration:', e.message); }
}

// ── Helper: log user session event ───────────────────────────
async function logSession(user_id, user_name, event, detail='', req=null) {
  try {
    const ip = req ? (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || null) : null;
    const ua = req ? (req.headers['user-agent'] || null) : null;
    await pool.query(
      `INSERT INTO user_sessions (user_id, user_name, event, ip_address, user_agent, detail) VALUES ($1,$2,$3,$4,$5,$6)`,
      [user_id, user_name, event, ip, ua, detail]
    );
  } catch(e) { console.error('logSession error:', e.message); }
}

// ── GET /api/users — full user list ─────────────────────────
app.get('/api/users', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        uc.user_id, uc.name, uc.role, uc.email, uc.phone, uc.branch, uc.department,
        uc.color, uc.modules, uc.is_admin,
        COALESCE(uc.must_change_password, TRUE) AS must_change_password,
        uc.password_changed_at, uc.is_active,
        uc.last_login_at, uc.login_count, uc.failed_attempts,
        uc.locked_until, uc.created_by, uc.created_at, uc.updated_at,
        COALESCE(
          json_agg(json_build_object(
            'module', p.module,
            'can_view', p.can_view, 'can_create', p.can_create,
            'can_edit', p.can_edit, 'can_delete', p.can_delete,
            'can_export', p.can_export, 'can_approve', p.can_approve
          )) FILTER (WHERE p.module IS NOT NULL),
          '[]'::json
        ) AS permissions
      FROM user_config uc
      LEFT JOIN user_permissions p ON p.user_id = uc.user_id
      GROUP BY uc.user_id
      ORDER BY uc.user_id
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/users/:id — single user ────────────────────────
app.get('/api/users/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT uc.*, COALESCE(must_change_password, TRUE) AS must_change_password,
        COALESCE(
          json_agg(json_build_object(
            'module', p.module,
            'can_view', p.can_view, 'can_create', p.can_create,
            'can_edit', p.can_edit, 'can_delete', p.can_delete,
            'can_export', p.can_export, 'can_approve', p.can_approve
          )) FILTER (WHERE p.module IS NOT NULL), '[]'::json
        ) AS permissions
      FROM user_config uc
      LEFT JOIN user_permissions p ON p.user_id = uc.user_id
      WHERE uc.user_id = $1
      GROUP BY uc.user_id
    `, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    delete rows[0].password;
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── POST /api/login — authenticate + track login ────────────
app.post('/api/login', async (req, res) => {
  const { user_id, password } = req.body;
  if (!user_id || !password) return res.status(400).json({ error: 'user_id and password required' });
  try {
    const { rows } = await pool.query(
      `SELECT user_id, name, role, color, password, modules, is_admin,
              COALESCE(must_change_password, TRUE) AS must_change_password,
              is_active, failed_attempts, locked_until
       FROM user_config WHERE user_id=$1 OR lower(name)=lower($1) ORDER BY (user_id=$1) DESC LIMIT 1`, [String(user_id)]
    );
    if (!rows.length) return res.status(401).json({ error: 'Invalid username or password' });
    const u = rows[0];

    // Account disabled
    if (!u.is_active) return res.status(403).json({ error: 'Account is disabled. Contact administrator.' });

    // Account locked?
    if (u.locked_until && new Date(u.locked_until) > new Date()) {
      const mins = Math.ceil((new Date(u.locked_until) - new Date()) / 60000);
      await logSession(u.user_id, u.name, 'failed_login', `Locked account attempt`, req);
      return res.status(423).json({ error: `Account locked. Try again in ${mins} minute(s).`, locked: true, locked_until: u.locked_until });
    }

    // Wrong password
    const match = await bcrypt.compare(password, u.password);
    if (!match) {
      const newFails = (u.failed_attempts || 0) + 1;
      const lockUntil = newFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await pool.query(
        `UPDATE user_config SET failed_attempts=$1, last_failed_at=NOW(), locked_until=$2, updated_at=NOW() WHERE user_id=$3`,
        [newFails, lockUntil, u.user_id]
      );
      await logSession(u.user_id, u.name, newFails >= 5 ? 'account_locked' : 'failed_login',
        `Failed attempt ${newFails}`, req);
      if (newFails >= 5) {
        return res.status(423).json({ error: 'Too many failed attempts. Account locked for 15 minutes.', locked: true });
      }
      return res.status(401).json({ error: `Invalid password. ${5 - newFails} attempt(s) remaining.`, remaining: 5 - newFails });
    }

    // Success — reset failed attempts, update login stats
    await pool.query(
      `UPDATE user_config SET
         failed_attempts=0, locked_until=NULL, last_failed_at=NULL,
         last_login_at=NOW(), login_count=login_count+1,
         last_login_ip=$1, updated_at=NOW()
       WHERE user_id=$2`,
      [req.headers['x-forwarded-for'] || req.socket?.remoteAddress || null, u.user_id]
    );
    await logSession(u.user_id, u.name, 'login', `Login successful`, req);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'🔐',$2)",
      [`Login: ${u.name} (${u.role})`, u.name]);

    res.json({
      user_id: u.user_id, name: u.name, role: u.role,
      color: u.color, modules: u.modules, is_admin: u.is_admin,
      must_change_password: u.must_change_password,
      token: signToken(u)
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── PUT /api/users/:id — update user ────────────────────────
app.put('/api/users/:id', async (req, res) => {
  const { id } = req.params;
  const { password, modules, role, name, color, email, phone, branch, department,
          must_change_password, is_active, permissions, updated_by } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sets = []; const vals = []; let i = 1;
    if (password !== undefined) {
      const hashedPassword = await bcrypt.hash(password, 10);
      sets.push(`password=$${i++}`); vals.push(hashedPassword);
      sets.push(`password_changed_at=NOW()`);
      sets.push(`must_change_password=FALSE`);
      sets.push(`failed_attempts=0`);
      sets.push(`locked_until=NULL`);
    }
    if (modules !== undefined)              { sets.push(`modules=$${i++}`); vals.push(modules); }
    if (role !== undefined)                 { sets.push(`role=$${i++}`); vals.push(role); }
    if (name !== undefined)                 { sets.push(`name=$${i++}`); vals.push(name); }
    if (color !== undefined)                { sets.push(`color=$${i++}`); vals.push(color); }
    if (email !== undefined)                { sets.push(`email=$${i++}`); vals.push(email); }
    if (phone !== undefined)                { sets.push(`phone=$${i++}`); vals.push(phone); }
    if (branch !== undefined)               { sets.push(`branch=$${i++}`); vals.push(branch); }
    if (department !== undefined)           { sets.push(`department=$${i++}`); vals.push(department); }
    if (must_change_password !== undefined && password === undefined) { sets.push(`must_change_password=$${i++}`); vals.push(must_change_password); }
    if (is_active !== undefined)            { sets.push(`is_active=$${i++}`); vals.push(is_active); }
    if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
    sets.push(`updated_at=NOW()`);
    vals.push(id);
    const { rows } = await client.query(
      `UPDATE user_config SET ${sets.join(',')} WHERE user_id=$${i}
       RETURNING user_id, name, role, email, phone, branch, department, color, password,
                 modules, is_admin, is_active,
                 COALESCE(must_change_password, TRUE) AS must_change_password,
                 password_changed_at, last_login_at, login_count, failed_attempts, locked_until`, vals
    );
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'user not found' }); }

    // Update permissions if provided
    if (permissions && Array.isArray(permissions)) {
      for (const p of permissions) {
        await client.query(`
          INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve, updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
          ON CONFLICT (user_id, module) DO UPDATE SET
            can_view=$3, can_create=$4, can_edit=$5, can_delete=$6, can_export=$7, can_approve=$8, updated_at=NOW()`,
          [id, p.module, !!p.can_view, !!p.can_create, !!p.can_edit, !!p.can_delete, !!p.can_export, !!p.can_approve]
        );
      }
    }

    // Log pw reset by admin
    if (password !== undefined) {
      await logSession(id, rows[0].name, 'pw_reset_by_admin', `Reset by ${updated_by||'Admin'}`);
    }

    await client.query("INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'👤',$2)",
      ['User updated: ' + (rows[0].name||id), updated_by||'Admin']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'user_config', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── POST /api/users — create user ───────────────────────────
app.post('/api/users', async (req, res) => {
  const { name, role, color, password, modules, email, phone, branch, department,
          permissions, created_by } = req.body;
  if (!name || !password) return res.status(400).json({ error: 'name and password required' });
  const user_id = 'u' + Date.now().toString(36);
  const hashedPassword = await bcrypt.hash(password, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO user_config
         (user_id, name, role, email, phone, branch, department, color, password,
          modules, is_admin, must_change_password, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,TRUE,$11)
       RETURNING user_id, name, role, email, phone, branch, department, color, password,
                 modules, is_admin, is_active,
                 COALESCE(must_change_password, TRUE) AS must_change_password`,
      [user_id, name, role||'User', email||null, phone||null, branch||null, department||null,
       color||'#64748b', hashedPassword, modules||['stock'], created_by||null]
    );

    // Seed default permissions
    const mods = modules || ['stock'];
    for (const m of mods) {
      await client.query(`
        INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
        VALUES ($1,$2,TRUE,TRUE,TRUE,FALSE,FALSE,FALSE) ON CONFLICT DO NOTHING`, [user_id, m]);
    }
    // Override with provided permissions
    if (permissions && Array.isArray(permissions)) {
      for (const p of permissions) {
        await client.query(`
          INSERT INTO user_permissions (user_id,module,can_view,can_create,can_edit,can_delete,can_export,can_approve,updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
          ON CONFLICT (user_id,module) DO UPDATE SET
            can_view=$3,can_create=$4,can_edit=$5,can_delete=$6,can_export=$7,can_approve=$8,updated_at=NOW()`,
          [user_id, p.module, !!p.can_view, !!p.can_create, !!p.can_edit, !!p.can_delete, !!p.can_export, !!p.can_approve]
        );
      }
    }

    await client.query("INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'👤',$2)",
      [`User created: ${name} (${role||'User'})`, created_by||name]);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'user_config', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── DELETE /api/users/:id ─────────────────────────────────────
app.delete('/api/users/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM user_config WHERE user_id=$1 AND is_admin=FALSE`, [id]
    );
    if (!rowCount) return res.status(404).json({ error: 'user not found or is protected admin' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'🗑️',$2)",
      [`User deleted (ID: ${id})`, req.body?.updated_by||'Admin']);
    broadcast({ type: 'db_update', table: 'user_config', ts: Date.now() });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── POST /api/users/:id/unlock — admin unlock account ────────
app.post('/api/users/:id/unlock', async (req, res) => {
  const { id } = req.params;
  try {
    const { rows } = await pool.query(
      `UPDATE user_config SET locked_until=NULL, failed_attempts=0, updated_at=NOW()
       WHERE user_id=$1 RETURNING name`, [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'user not found' });
    await logSession(id, rows[0].name, 'account_unlocked', `Unlocked by ${req.body?.by||'Admin'}`);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'🔓',$2)",
      [`Account unlocked: ${rows[0].name}`, req.body?.by||'Admin']);
    broadcast({ type: 'db_update', table: 'user_config', ts: Date.now() });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/users/:id/sessions — login history ──────────────
app.get('/api/users/:id/sessions', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, event, ip_address, detail, created_at
       FROM user_sessions WHERE user_id=$1
       ORDER BY created_at DESC LIMIT 50`, [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── GET /api/permissions/:id — get user permissions ──────────
app.get('/api/permissions/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT module, can_view, can_create, can_edit, can_delete, can_export, can_approve
       FROM user_permissions WHERE user_id=$1 ORDER BY module`, [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE — WORK MANAGEMENT
// ═══════════════════════════════════════════════════════════════

// Helper: generate sequential ref_no like WO-20260504-001
async function genWorkRef() {
  const prefix = 'WO-' + new Date().toISOString().slice(0,10).replace(/-/g,'');
  const { rows } = await pool.query(
    `SELECT ref_no FROM work_orders WHERE ref_no LIKE $1 ORDER BY ref_no DESC LIMIT 1`,
    [prefix + '%']
  );
  const seq = rows.length ? parseInt(rows[0].ref_no.slice(-3)) + 1 : 1;
  return prefix + '-' + String(seq).padStart(3,'0');
}

app.get('/api/work-orders', async (req, res) => {
  try {
    const { status } = req.query;
    let q = 'SELECT * FROM work_orders';
    const p = [];
    if (status && status !== 'all') { q += ' WHERE status=$1'; p.push(status); }
    q += ' ORDER BY created_at DESC';
    res.json((await pool.query(q, p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/work-orders', async (req, res) => {
  const { work_description, assigned_to, approvals, permits, quote_ref,
          contact_name, contact_number, contact_email, status,
          assigned_date, due_date, schedule_time, notes, created_by } = req.body;
  if (!work_description || !assigned_to)
    return res.status(400).json({ error: 'work_description and assigned_to required' });
  try {
    const ref_no = await genWorkRef();
    const { rows } = await pool.query(`
      INSERT INTO work_orders
        (ref_no, work_description, assigned_to, approvals, permits, quote_ref,
         contact_name, contact_number, contact_email, status,
         assigned_date, due_date, schedule_time, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [ref_no, work_description, assigned_to, approvals||null, permits||null, quote_ref||null,
       contact_name||null, contact_number||null, contact_email||null, status||'Running',
       assigned_date||null, due_date||null, schedule_time||null, notes||null, created_by||'System']
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'🔨',$2)",
      [`Work Order Created · ${ref_no} — ${work_description.slice(0,50)}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'work_orders', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/work-orders/:id', async (req, res) => {
  const { work_description, assigned_to, approvals, permits, quote_ref,
          contact_name, contact_number, contact_email, status,
          assigned_date, due_date, schedule_time, notes, created_by } = req.body;
  try {
    const { rows } = await pool.query(`
      UPDATE work_orders SET
        work_description=$1, assigned_to=$2, approvals=$3, permits=$4, quote_ref=$5,
        contact_name=$6, contact_number=$7, contact_email=$8, status=$9,
        assigned_date=$10, due_date=$11, schedule_time=$12, notes=$13, updated_at=NOW()
      WHERE id=$14 RETURNING *`,
      [work_description, assigned_to, approvals||null, permits||null, quote_ref||null,
       contact_name||null, contact_number||null, contact_email||null, status||'Running',
       assigned_date||null, due_date||null, schedule_time||null, notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'✏️',$2)",
      [`Work Order Updated · ${rows[0].ref_no} → ${status}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'work_orders', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/work-orders/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT ref_no, work_description FROM work_orders WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM work_orders WHERE id=$1', [req.params.id]);
    await client.query("INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'🗑️',$2)",
      [`Work Order Deleted · ${rows[0].ref_no}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'work_orders', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── Work Orders: due-today summary (for dashboard) ────────────
app.get('/api/work-orders/overdue', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT * FROM work_orders
      WHERE status != 'Closed' AND due_date < CURRENT_DATE
      ORDER BY due_date ASC
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── PROJECTS ────────────────────────────────────────────────────
async function genProjectRef() {
  const prefix = 'PRJ-' + new Date().toISOString().slice(0,10).replace(/-/g,'');
  const { rows } = await pool.query(
    `SELECT project_ref FROM projects WHERE project_ref LIKE $1 ORDER BY project_ref DESC LIMIT 1`,
    [prefix + '%']
  );
  const seq = rows.length ? parseInt(rows[0].project_ref.slice(-3)) + 1 : 1;
  return prefix + '-' + String(seq).padStart(3,'0');
}

app.get('/api/projects', async (req, res) => {
  try {
    const { status } = req.query;
    let q = 'SELECT * FROM projects';
    const p = [];
    if (status && status !== 'all') { q += ' WHERE status=$1'; p.push(status); }
    q += ' ORDER BY created_at DESC';
    res.json((await pool.query(q, p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/projects', async (req, res) => {
  const { name, description, client, department, branch, assigned_to, priority,
          status, start_date, due_date, completed_date, budget, notes, created_by } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  try {
    const project_ref = await genProjectRef();
    const { rows } = await pool.query(`
      INSERT INTO projects
        (project_ref, name, description, client, department, branch, assigned_to, priority,
         status, start_date, due_date, completed_date, budget, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [project_ref, name, description||null, client||null, department||null, branch||null,
       assigned_to||null, priority||'medium', status||'On Paper', start_date||null,
       due_date||null, completed_date||null, budget||0, notes||null, created_by||'System']
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('project',$1,'🚀',$2)",
      [`Project Created · ${project_ref} — ${name}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'projects', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/projects/:id', async (req, res) => {
  const { name, description, client, department, branch, assigned_to, priority,
          status, start_date, due_date, completed_date, budget, notes, created_by } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  try {
    const { rows } = await pool.query(`
      UPDATE projects SET
        name=$1, description=$2, client=$3, department=$4, branch=$5, assigned_to=$6,
        priority=$7, status=$8, start_date=$9, due_date=$10, completed_date=$11,
        budget=$12, notes=$13, updated_at=NOW()
      WHERE id=$14 RETURNING *`,
      [name, description||null, client||null, department||null, branch||null, assigned_to||null,
       priority||'medium', status||'On Paper', start_date||null, due_date||null,
       completed_date||null, budget||0, notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('project',$1,'✏️',$2)",
      [`Project Updated · ${rows[0].project_ref} → ${status}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'projects', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/projects/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT project_ref, name FROM projects WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM projects WHERE id=$1', [req.params.id]);
    await client.query("INSERT INTO activity(module,message,icon,user_name) VALUES('project',$1,'🗑️',$2)",
      [`Project Deleted · ${rows[0].project_ref}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'projects', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── PROJECT FOLLOW-UPS ─────────────────────────────────────────
app.get('/api/project-followups', async (req, res) => {
  try {
    const { project_id } = req.query;
    let q = 'SELECT * FROM project_followups';
    const p = [];
    if (project_id) { q += ' WHERE project_id=$1'; p.push(project_id); }
    q += ' ORDER BY followup_date ASC, followup_time ASC';
    res.json((await pool.query(q, p)).rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/project-followups', async (req, res) => {
  const { project_id, notes, followup_date, followup_time, assigned_to, is_done, created_by } = req.body;
  if (!project_id || !notes || !followup_date) return res.status(400).json({ error: 'project_id, notes and followup_date are required' });
  try {
    const { rows: pr } = await pool.query('SELECT project_ref, name FROM projects WHERE id=$1', [project_id]);
    if (!pr.length) return res.status(404).json({ error: 'Project not found' });
    const { rows } = await pool.query(
      `INSERT INTO project_followups (project_id, notes, followup_date, followup_time, assigned_to, is_done, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [project_id, notes, followup_date, followup_time || null, assigned_to || null, is_done === true, created_by || 'System']
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('project',$1,'📌',$2)",
      [`Follow Up Added · ${pr[0].project_ref} — ${pr[0].name}`, created_by || 'System']);
    broadcast({ type: 'db_update', table: 'project_followups', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/project-followups/:id', async (req, res) => {
  const { notes, followup_date, followup_time, assigned_to, is_done, created_by } = req.body;
  if (!notes || !followup_date) return res.status(400).json({ error: 'notes and followup_date are required' });
  try {
    const { rows } = await pool.query(
      `UPDATE project_followups SET notes=$1, followup_date=$2, followup_time=$3, assigned_to=$4, is_done=$5, updated_at=NOW()
       WHERE id=$6 RETURNING *`,
      [notes, followup_date, followup_time || null, assigned_to || null, is_done === true, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    broadcast({ type: 'db_update', table: 'project_followups', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/project-followups/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM project_followups WHERE id=$1 RETURNING *', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    broadcast({ type: 'db_update', table: 'project_followups', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/quote-approvers', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM quote_approvers ORDER BY name')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/quote-approvers', async (req, res) => {
  const { name, position, email, branch, department } = req.body;
  try {
    const { rows } = await pool.query(
      'INSERT INTO quote_approvers (name, position, email, branch, department) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [name, position, email, branch, department]
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('quote',$1,'👤',$2)",
      ['Approver added: ' + name, req.body.user_name||'System']);
    broadcast({ type: 'db_update', table: 'quote_approvers', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/quote-approvers/:id', async (req, res) => {
  const { id } = req.params;
  const { name, position, email, branch, department } = req.body;
  try {
    const { rows } = await pool.query(
      'UPDATE quote_approvers SET name=$1, position=$2, email=$3, branch=$4, department=$5, updated_at=NOW() WHERE id=$6 RETURNING *',
      [name, position, email, branch, department, id]
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('quote',$1,'✏️',$2)",
      ['Approver updated: ' + name, req.body.user_name||'System']);
    broadcast({ type: 'db_update', table: 'quote_approvers', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/quote-approvers/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM quote_approvers WHERE id=$1', [id]);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('quote',$1,'🗑️',$2)",
      ['Approver deleted (ID: ' + id + ')', req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'quote_approvers', ts: Date.now() });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── SIM MANAGEMENT ─────────────────────────────────────────────

app.get('/api/sim-cards', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM sim_cards ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/sim-cards', async (req, res) => {
  const { customer_id, customer_name, service_number, sim_number, plan, addon_plans, employee_name, employee_id, branch, department, issue_date, sr_number, qid, account, remarks, status, created_by } = req.body;
  if (!customer_id || !customer_name || !service_number) return res.status(400).json({ error: 'customer_id, customer_name, service_number required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO sim_cards (customer_id, customer_name, service_number, sim_number, plan, addon_plans, employee_name, employee_id, branch, department, issue_date, sr_number, qid, account, remarks, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [customer_id, customer_name, service_number, sim_number||null, plan||null, addon_plans||null, employee_name||null, employee_id||null, branch||null, department||null, issue_date||null, sr_number||null, qid||null, account||null, remarks||null, status||'Active', created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'📱',$2)`,
      [`SIM Issued · ${service_number}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'sim_cards', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/sim-cards/:id', async (req, res) => {
  const { customer_id, customer_name, service_number, sim_number, plan, addon_plans, employee_name, employee_id, branch, department, issue_date, sr_number, qid, account, remarks, status, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE sim_cards SET customer_id=$1, customer_name=$2, service_number=$3, sim_number=$4, plan=$5, addon_plans=$6, employee_name=$7, employee_id=$8, branch=$9, department=$10, issue_date=$11, sr_number=$12, qid=$13, account=$14, remarks=$15, status=$16, updated_at=NOW() WHERE id=$17 RETURNING *`,
      [customer_id, customer_name, service_number, sim_number||null, plan||null, addon_plans||null, employee_name||null, employee_id||null, branch||null, department||null, issue_date||null, sr_number||null, qid||null, account||null, remarks||null, status||'Active', req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'✏️',$2)`,
      [`SIM Updated · ${service_number}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'sim_cards', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/sim-cards/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT service_number FROM sim_cards WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM sim_cards WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🗑️',$2)`,
      [`SIM Deleted · ${rows[0].service_number}`, 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'sim_cards', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── SIM PLAN UPGRADE ───────────────────────────────────────────
app.get('/api/sim-plan-upgrades', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM sim_plan_upgrades ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/sim-plan-upgrades', async (req, res) => {
  const { service_number, customer_name, employee_name, employee_id, branch, department,
    current_plan, current_addon_plans, new_plan, new_addon_plans, upgrade_date, status, remarks, created_by } = req.body;
  if (!service_number || !new_plan) return res.status(400).json({ error: 'service_number and new_plan are required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const { rows: cntRows } = await client.query(`SELECT COUNT(*) FROM sim_plan_upgrades WHERE upgrade_ref LIKE $1`, [`SU-${today}-%`]);
    const seq = String(parseInt(cntRows[0].count) + 1).padStart(3, '0');
    const ref = `SU-${today}-${seq}`;
    const { rows } = await client.query(
      `INSERT INTO sim_plan_upgrades (upgrade_ref, service_number, customer_name, employee_name, employee_id, branch, department, current_plan, current_addon_plans, new_plan, new_addon_plans, upgrade_date, status, remarks, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [ref, service_number, customer_name || null, employee_name || null, employee_id || null, branch || null, department || null, current_plan || null, current_addon_plans || null, new_plan, new_addon_plans || null, upgrade_date || null, status || 'Pending', remarks || null, created_by || 'System']
    );
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'⬆️',$2)`,
      [`SIM Plan Upgrade · ${ref} · ${service_number} → ${new_plan}`, created_by || 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'sim_plan_upgrades', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

app.put('/api/sim-plan-upgrades/:id', async (req, res) => {
  const { service_number, customer_name, employee_name, employee_id, branch, department,
    current_plan, current_addon_plans, new_plan, new_addon_plans, upgrade_date, status, remarks, created_by } = req.body;
  if (!service_number || !new_plan) return res.status(400).json({ error: 'service_number and new_plan are required' });
  try {
    const { rows } = await pool.query(
      `UPDATE sim_plan_upgrades SET service_number=$1, customer_name=$2, employee_name=$3, employee_id=$4, branch=$5, department=$6, current_plan=$7, current_addon_plans=$8, new_plan=$9, new_addon_plans=$10, upgrade_date=$11, status=$12, remarks=$13, updated_at=NOW() WHERE id=$14 RETURNING *`,
      [service_number, customer_name || null, employee_name || null, employee_id || null, branch || null, department || null, current_plan || null, current_addon_plans || null, new_plan, new_addon_plans || null, upgrade_date || null, status || 'Pending', remarks || null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'✏️',$2)`,
      [`SIM Plan Upgrade Updated · ${rows[0].upgrade_ref} · ${service_number}`, created_by || 'System']);
    broadcast({ type: 'db_update', table: 'sim_plan_upgrades', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/sim-plan-upgrades/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT upgrade_ref, service_number FROM sim_plan_upgrades WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM sim_plan_upgrades WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🗑️',$2)`,
      [`SIM Plan Upgrade Deleted · ${rows[0].upgrade_ref} · ${rows[0].service_number}`, 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'sim_plan_upgrades', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── ROAMING ACTIVATIONS ──────────────────────────────────────
app.get('/api/roaming-activations', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM roaming_activations ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/roaming-activations', async (req, res) => {
  const { req_date, customer_number, service_number, plan, employee_name, employee_code, travel_date_start, travel_date_end, travel_location, nationality, roaming_pack, branch, division, sr_number, remarks, created_by } = req.body;
  if (!service_number) return res.status(400).json({ error: 'service_number required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO roaming_activations (req_date, customer_number, service_number, plan, employee_name, employee_code, travel_date_start, travel_date_end, travel_location, nationality, roaming_pack, branch, division, sr_number, remarks, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [req_date||null, customer_number||null, service_number, plan||null, employee_name||null, employee_code||null, travel_date_start||null, travel_date_end||null, travel_location||null, nationality||null, roaming_pack||null, branch||null, division||null, sr_number||null, remarks||null, created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🌐',$2)`,
      [`Roaming Activated · ${service_number}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'roaming_activations', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/roaming-activations/:id', async (req, res) => {
  const { req_date, customer_number, service_number, plan, employee_name, employee_code, travel_date_start, travel_date_end, travel_location, nationality, roaming_pack, branch, division, sr_number, remarks, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE roaming_activations SET req_date=$1, customer_number=$2, service_number=$3, plan=$4, employee_name=$5, employee_code=$6, travel_date_start=$7, travel_date_end=$8, travel_location=$9, nationality=$10, roaming_pack=$11, branch=$12, division=$13, sr_number=$14, remarks=$15, updated_at=NOW() WHERE id=$16 RETURNING *`,
      [req_date||null, customer_number||null, service_number, plan||null, employee_name||null, employee_code||null, travel_date_start||null, travel_date_end||null, travel_location||null, nationality||null, roaming_pack||null, branch||null, division||null, sr_number||null, remarks||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'✏️',$2)`,
      [`Roaming Updated · ${service_number}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'roaming_activations', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/roaming-activations/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT service_number FROM roaming_activations WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM roaming_activations WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🗑️',$2)`,
      [`Roaming Deleted · ${rows[0].service_number}`, 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'roaming_activations', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── APP LICENSES ─────────────────────────────────────────────
app.get('/api/app-licenses', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM app_licenses ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/app-licenses', async (req, res) => {
  const { app_name, location, branch, department, base_url, bundle_id, license_key, up_date, exp_date, created_by } = req.body;
  if (!app_name) return res.status(400).json({ error: 'app_name required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO app_licenses (app_name, location, branch, department, base_url, bundle_id, license_key, up_date, exp_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [app_name, location||null, branch||null, department||null, base_url||null, bundle_id||null, license_key||null, up_date||null, exp_date||null, created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🔑',$2)`,
      [`App License Added · ${app_name}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'app_licenses', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/app-licenses/:id', async (req, res) => {
  const { app_name, location, branch, department, base_url, bundle_id, license_key, up_date, exp_date, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE app_licenses SET app_name=$1, location=$2, branch=$3, department=$4, base_url=$5, bundle_id=$6, license_key=$7, up_date=$8, exp_date=$9, updated_at=NOW() WHERE id=$10 RETURNING *`,
      [app_name, location||null, branch||null, department||null, base_url||null, bundle_id||null, license_key||null, up_date||null, exp_date||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'✏️',$2)`,
      [`App License Updated · ${app_name}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'app_licenses', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/app-licenses/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT app_name FROM app_licenses WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM app_licenses WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🗑️',$2)`,
      [`App License Deleted · ${rows[0].app_name}`, 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'app_licenses', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── SUPPORT TICKETS ───────────────────────────────────────────

app.get('/api/support-tickets', async (req, res) => {
  try { res.json((await pool.query('SELECT * FROM support_tickets ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/support-tickets', async (req, res) => {
  const { subject, description, category, priority, status, requested_by, assigned_to, location, department, contact_number, resolution_notes, resolved_at, requested_through, created_by } = req.body;
  if (!subject) return res.status(400).json({ error: 'subject required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: countRows } = await client.query(`SELECT count(*) FROM support_tickets`);
    const tnum = 'TK-' + (parseInt(countRows[0].count) + 1001);
    const { rows } = await client.query(
      `INSERT INTO support_tickets (ticket_no, subject, description, category, priority, status, requested_by, assigned_to, location, department, contact_number, resolution_notes, resolved_at, requested_through, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [tnum, subject, description||null, category||'Hardware', priority||'Medium', status||'Open', requested_by||null, assigned_to||null, location||null, department||null, contact_number||null, resolution_notes||null, resolved_at||null, requested_through||'Verbal', created_by||'System']
    );
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('support',$1,'🎫',$2)`,
      [`Ticket Created · ${tnum}`, created_by||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'support_tickets', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

app.put('/api/support-tickets/:id', async (req, res) => {
  const { subject, description, category, priority, status, requested_by, assigned_to, location, department, contact_number, resolution_notes, resolved_at, requested_through, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE support_tickets SET subject=$1, description=$2, category=$3, priority=$4, status=$5, requested_by=$6, assigned_to=$7, location=$8, department=$9, contact_number=$10, resolution_notes=$11, resolved_at=$12, requested_through=$13, updated_at=NOW() WHERE id=$14 RETURNING *`,
      [subject, description||null, category||'Hardware', priority||'Medium', status||'Open', requested_by||null, assigned_to||null, location||null, department||null, contact_number||null, resolution_notes||null, resolved_at||null, requested_through||'Verbal', req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('support',$1,'✏️',$2)`,
      [`Ticket Updated · ${rows[0].ticket_no}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'support_tickets', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/support-tickets/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT ticket_no FROM support_tickets WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM support_tickets WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('support',$1,'🗑️',$2)`,
      [`Ticket Deleted · ${rows[0].ticket_no}`, 'System']);
    broadcast({ type: 'db_update', table: 'support_tickets', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── BROADBAND CONNECTION MANAGEMENT ────────────────────────────

app.get('/api/broadband', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM broadband_connections ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/broadband', async (req, res) => {
  const { provider, account_number, service_number, connection_type, plan_name, bandwidth_down, bandwidth_up, ip_address, ip_type, location, branch, department, assigned_to, isp_contact_name, isp_contact_phone, monthly_cost, contract_start, contract_end, installation_date, router_make, router_model, router_serial, status, notes, created_by } = req.body;
  if (!provider) return res.status(400).json({ error: 'provider required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: cntRows } = await client.query(`SELECT COUNT(*) FROM broadband_connections WHERE connection_ref LIKE $1`, [`BC-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-%`]);
    const seq = String(parseInt(cntRows[0].count) + 1).padStart(3, '0');
    const ref = `BC-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${seq}`;
    const { rows } = await client.query(
      `INSERT INTO broadband_connections (connection_ref, provider, account_number, service_number, connection_type, plan_name, bandwidth_down, bandwidth_up, ip_address, ip_type, location, branch, department, assigned_to, isp_contact_name, isp_contact_phone, monthly_cost, contract_start, contract_end, installation_date, router_make, router_model, router_serial, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) RETURNING *`,
      [ref, provider, account_number||null, service_number||null, connection_type||'Fiber', plan_name||null, bandwidth_down||0, bandwidth_up||0, ip_address||null, ip_type||'Dynamic', location||null, branch||null, department||null, assigned_to||null, isp_contact_name||null, isp_contact_phone||null, monthly_cost||0, contract_start||null, contract_end||null, installation_date||null, router_make||null, router_model||null, router_serial||null, status||'Active', notes||null, created_by||'System']
    );
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🌐',$2)`,
      [`Connection Added · ${ref} · ${provider}`, created_by||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'broadband_connections', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

app.put('/api/broadband/:id', async (req, res) => {
  const { provider, account_number, service_number, connection_type, plan_name, bandwidth_down, bandwidth_up, ip_address, ip_type, location, branch, department, assigned_to, isp_contact_name, isp_contact_phone, monthly_cost, contract_start, contract_end, installation_date, router_make, router_model, router_serial, status, notes, created_by } = req.body;
  if (!provider) return res.status(400).json({ error: 'provider required' });
  try {
    const { rows } = await pool.query(
      `UPDATE broadband_connections SET provider=$1, account_number=$2, service_number=$3, connection_type=$4, plan_name=$5, bandwidth_down=$6, bandwidth_up=$7, ip_address=$8, ip_type=$9, location=$10, branch=$11, department=$12, assigned_to=$13, isp_contact_name=$14, isp_contact_phone=$15, monthly_cost=$16, contract_start=$17, contract_end=$18, installation_date=$19, router_make=$20, router_model=$21, router_serial=$22, status=$23, notes=$24, updated_at=NOW() WHERE id=$25 RETURNING *`,
      [provider, account_number||null, service_number||null, connection_type||'Fiber', plan_name||null, bandwidth_down||0, bandwidth_up||0, ip_address||null, ip_type||'Dynamic', location||null, branch||null, department||null, assigned_to||null, isp_contact_name||null, isp_contact_phone||null, monthly_cost||0, contract_start||null, contract_end||null, installation_date||null, router_make||null, router_model||null, router_serial||null, status||'Active', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'✏️',$2)`,
      [`Connection Updated · ${rows[0].connection_ref} · ${provider}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'broadband_connections', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/broadband/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT connection_ref, provider FROM broadband_connections WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM broadband_connections WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🗑️',$2)`,
      [`Connection Deleted · ${rows[0].connection_ref} · ${rows[0].provider}`, 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'broadband_connections', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});


// ── BROADBAND UPGRADES ────────────────────────────────────────────────────────

app.get('/api/broadband-upgrades', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM broadband_upgrades ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/broadband-upgrades', async (req, res) => {
  const { provider, account_number, service_number, connection_type, current_plan, upgrade_plan, bandwidth_down,
    location, branch, department, assigned_to, isp_contact_name, isp_contact_phone,
    monthly_cost, contract_start, activation_date, router_make, router_model, router_serial,
    status, notes, created_by } = req.body;
  if (!provider) return res.status(400).json({ error: 'Provider is required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const today = new Date().toISOString().slice(0,10).replace(/-/g,'');
    const { rows: cntRows } = await client.query(`SELECT COUNT(*) FROM broadband_upgrades WHERE upgrade_ref LIKE $1`, [`BU-${today}-%`]);
    const seq = String(parseInt(cntRows[0].count) + 1).padStart(3,'0');
    const ref = `BU-${today}-${seq}`;
    const { rows } = await client.query(
      `INSERT INTO broadband_upgrades (upgrade_ref,provider,account_number,service_number,connection_type,current_plan,upgrade_plan,bandwidth_down,location,branch,department,assigned_to,isp_contact_name,isp_contact_phone,monthly_cost,contract_start,activation_date,router_make,router_model,router_serial,status,notes,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING *`,
      [ref,provider,account_number||null,service_number||null,connection_type||'Fiber',current_plan||null,upgrade_plan||null,bandwidth_down||0,location||null,branch||null,department||null,assigned_to||null,isp_contact_name||null,isp_contact_phone||null,monthly_cost||0,contract_start||null,activation_date||null,router_make||null,router_model||null,router_serial||null,status||'Pending',notes||null,created_by||'System']
    );
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'⬆️',$2)`,
      [`BB Upgrade Added · ${ref} · ${provider}`, created_by||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'broadband_upgrades', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

app.put('/api/broadband-upgrades/:id', async (req, res) => {
  const { provider, account_number, service_number, connection_type, current_plan, upgrade_plan, bandwidth_down,
    location, branch, department, assigned_to, isp_contact_name, isp_contact_phone,
    monthly_cost, contract_start, activation_date, router_make, router_model, router_serial,
    status, notes, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE broadband_upgrades SET provider=$1,account_number=$2,service_number=$3,connection_type=$4,current_plan=$5,upgrade_plan=$6,bandwidth_down=$7,location=$8,branch=$9,department=$10,assigned_to=$11,isp_contact_name=$12,isp_contact_phone=$13,monthly_cost=$14,contract_start=$15,activation_date=$16,router_make=$17,router_model=$18,router_serial=$19,status=$20,notes=$21,updated_at=NOW() WHERE id=$22 RETURNING *`,
      [provider,account_number||null,service_number||null,connection_type||'Fiber',current_plan||null,upgrade_plan||null,bandwidth_down||0,location||null,branch||null,department||null,assigned_to||null,isp_contact_name||null,isp_contact_phone||null,monthly_cost||0,contract_start||null,activation_date||null,router_make||null,router_model||null,router_serial||null,status||'Pending',notes||null,req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'✏️',$2)`,
      [`BB Upgrade Updated · ${rows[0].upgrade_ref} · ${provider}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'broadband_upgrades', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/broadband-upgrades/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT upgrade_ref, provider FROM broadband_upgrades WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM broadband_upgrades WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('telecom',$1,'🗑️',$2)`,
      [`BB Upgrade Deleted · ${rows[0].upgrade_ref} · ${rows[0].provider}`, 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'broadband_upgrades', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── RENEWALS ──────────────────────────────────────────────────────────────────
app.get('/api/renewals', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM renewals ORDER BY due_date ASC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/renewals', async (req, res) => {
  const { license_name, license_type, vendor, assigned_to, department, branch,
          cost, currency, start_date, due_date, reminder_days, status, notes, user_name } = req.body;
  if (!license_name || !due_date) return res.status(400).json({ error: 'license_name and due_date required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO renewals (license_name, license_type, vendor, assigned_to, department, branch,
        cost, currency, start_date, due_date, reminder_days, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [license_name, license_type||'Software', vendor||null, assigned_to||null, department||null,
       branch||null, cost||0, currency||'QAR', start_date||null, due_date,
       reminder_days||45, status||'Pending', notes||null, user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('renewals',$1,'🔄',$2)`,
      [`Renewal added: ${license_name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'renewals', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/renewals/:id', async (req, res) => {
  const { license_name, license_type, vendor, assigned_to, department, branch,
          cost, currency, start_date, due_date, reminder_days, status, notes, user_name } = req.body;
  if (!license_name || !due_date) return res.status(400).json({ error: 'license_name and due_date required' });
  try {
    const { rows } = await pool.query(
      `UPDATE renewals SET license_name=$1, license_type=$2, vendor=$3, assigned_to=$4,
        department=$5, branch=$6, cost=$7, currency=$8, start_date=$9, due_date=$10,
        reminder_days=$11, status=$12, notes=$13, updated_at=NOW()
       WHERE id=$14 RETURNING *`,
      [license_name, license_type||'Software', vendor||null, assigned_to||null, department||null,
       branch||null, cost||0, currency||'QAR', start_date||null, due_date,
       reminder_days||45, status||'Pending', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('renewals',$1,'✏️',$2)`,
      [`Renewal updated: ${license_name}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'renewals', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/renewals/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT license_name FROM renewals WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM renewals WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('renewals',$1,'🗑️',$2)`,
      [`Renewal deleted: ${rows[0].license_name}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'renewals', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE — WORK PERMITS
// ═══════════════════════════════════════════════════════════════

app.get('/api/work-permits', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM work_permits ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/work-permits', async (req, res) => {
  const { work_order_id, permit_type, location, description, issued_to, department, valid_from, valid_to, safety_requirements, approved_by, issued_by, notes, work_status, user_name } = req.body;
  try {
    const { rows: cnt } = await pool.query('SELECT COUNT(*) FROM work_permits');
    const permit_no = 'WP-' + String(parseInt(cnt[0].count) + 1).padStart(4, '0');
    const { rows } = await pool.query(
      `INSERT INTO work_permits (permit_no, work_order_id, permit_type, location, description, issued_to, department, valid_from, valid_to, safety_requirements, approved_by, issued_by, notes, work_status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [permit_no, work_order_id||null, permit_type||'General', location||null, description||null,
       issued_to||null, department||null, valid_from||null, valid_to||null,
       safety_requirements||null, approved_by||null, issued_by||null, notes||null, work_status||'Open', user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'🪪',$2)`,
      [`Work Permit issued: ${permit_no} (${permit_type||'General'})`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'work_permits', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/work-permits/:id', async (req, res) => {
  const { work_order_id, permit_type, location, description, issued_to, department, valid_from, valid_to, status, safety_requirements, approved_by, issued_by, notes, work_status, user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE work_permits SET work_order_id=$1, permit_type=$2, location=$3, description=$4,
       issued_to=$5, department=$6, valid_from=$7, valid_to=$8, status=$9,
       safety_requirements=$10, approved_by=$11, issued_by=$12, notes=$13, work_status=$14, updated_at=NOW()
       WHERE id=$15 RETURNING *`,
      [work_order_id||null, permit_type||'General', location||null, description||null,
       issued_to||null, department||null, valid_from||null, valid_to||null, status||'Active',
       safety_requirements||null, approved_by||null, issued_by||null, notes||null, work_status||'Open', req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'🪪',$2)`,
      [`Work Permit updated: ${rows[0].permit_no}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'work_permits', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/work-permits/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT permit_no FROM work_permits WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM work_permits WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'🗑️',$2)`,
      [`Work Permit deleted: ${rows[0].permit_no}`, req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'work_permits', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Work Follow-Ups ──────────────────────────────────────────
app.get('/api/work-followups', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM work_followups ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/work-followups', async (req, res) => {
  const { work_order_id, description, followup_date, due_date, assigned_to, contact_name, contact_number, status, notes, user_name } = req.body;
  if (!description) return res.status(400).json({ error: 'Description required' });
  try {
    const { rows: cnt } = await pool.query('SELECT COUNT(*) FROM work_followups');
    const fu_no = 'FU-' + String(parseInt(cnt[0].count) + 1).padStart(4, '0');
    const { rows } = await pool.query(
      `INSERT INTO work_followups (fu_no, work_order_id, description, followup_date, due_date, assigned_to, contact_name, contact_number, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [fu_no, work_order_id||null, description, followup_date||null, due_date||null,
       assigned_to||null, contact_name||null, contact_number||null, status||'Pending', notes||null, user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'📋',$2)`,
      [`Follow Up created: ${fu_no}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'work_followups', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/work-followups/:id', async (req, res) => {
  const { work_order_id, description, followup_date, due_date, assigned_to, contact_name, contact_number, status, notes, user_name } = req.body;
  if (!description) return res.status(400).json({ error: 'Description required' });
  try {
    const { rows } = await pool.query(
      `UPDATE work_followups SET work_order_id=$1, description=$2, followup_date=$3, due_date=$4,
       assigned_to=$5, contact_name=$6, contact_number=$7, status=$8, notes=$9, updated_at=NOW()
       WHERE id=$10 RETURNING *`,
      [work_order_id||null, description, followup_date||null, due_date||null,
       assigned_to||null, contact_name||null, contact_number||null, status||'Pending', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'📋',$2)`,
      [`Follow Up updated: ${rows[0].fu_no}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'work_followups', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/work-followups/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT fu_no FROM work_followups WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM work_followups WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('work',$1,'🗑️',$2)`,
      [`Follow Up deleted: ${rows[0].fu_no}`, req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'work_followups', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE — TASK MANAGEMENT
// ═══════════════════════════════════════════════════════════════

app.get('/api/tasks', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM tasks ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tasks', async (req, res) => {
  const { title, description, task_type, priority, status, assigned_to, department, due_date, notes, remarks, repeat_type, repeat_days, user_name } = req.body;
  if (!title) return res.status(400).json({ error: 'title required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO tasks (title, description, task_type, priority, status, assigned_to, department, due_date, notes, remarks, repeat_type, repeat_days, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [title, description||null, task_type||'daily', priority||'medium', status||'pending',
       assigned_to||null, department||null, due_date||null, notes||null, remarks||null,
       repeat_type||'none', repeat_days||null, user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('task',$1,'📋',$2)`,
      [`Task scheduled: ${title} (${task_type||'daily'})`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'tasks', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/tasks/:id', async (req, res) => {
  const { title, description, task_type, priority, status, assigned_to, department, due_date, notes, remarks, repeat_type, repeat_days, user_name } = req.body;
  if (!title) return res.status(400).json({ error: 'title required' });
  const isDone = status === 'completed' || status === 'rejected';
  try {
    const { rows } = await pool.query(
      `UPDATE tasks SET title=$1, description=$2, task_type=$3, priority=$4, status=$5,
        assigned_to=$6, department=$7, due_date=$8, notes=$9, remarks=$10,
        repeat_type=$11, repeat_days=$12,
        completed_at=${isDone ? 'COALESCE(completed_at, NOW())' : 'NULL'},
        updated_at=NOW() WHERE id=$13 RETURNING *`,
      [title, description||null, task_type||'daily', priority||'medium', status||'pending',
       assigned_to||null, department||null, due_date||null, notes||null, remarks||null,
       repeat_type||'none', repeat_days||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const icon = status==='completed'?'✅':status==='rejected'?'❌':'✏️';
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('task',$1,$2,$3)`,
      [`Task ${status}: ${title}`, icon, user_name||'System']);
    broadcast({ type: 'db_update', table: 'tasks', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Helper: calculate the next due date for a repeating task
function calcNextDue(due_date, repeat_type, repeat_days) {
  const base = due_date ? new Date(due_date) : new Date();
  base.setUTCHours(0, 0, 0, 0);

  if (repeat_type === 'daily') {
    const next = new Date(base);
    next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString().slice(0, 10);
  }

  if (repeat_type === 'weekly') {
    if (repeat_days) {
      const dayMap = { Sun:0, Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6 };
      const active = repeat_days.split(',').map(d => dayMap[d.trim()]).filter(d => d !== undefined).sort((a,b)=>a-b);
      if (active.length) {
        const next = new Date(base);
        next.setUTCDate(next.getUTCDate() + 1);
        for (let i = 0; i < 8; i++) {
          if (active.includes(next.getUTCDay())) return next.toISOString().slice(0, 10);
          next.setUTCDate(next.getUTCDate() + 1);
        }
      }
    }
    const next = new Date(base);
    next.setUTCDate(next.getUTCDate() + 7);
    return next.toISOString().slice(0, 10);
  }

  if (repeat_type === 'monthly') {
    if (repeat_days) {
      const days = repeat_days.split(',').map(d => parseInt(d.trim())).filter(d => !isNaN(d) && d >= 1 && d <= 31).sort((a,b)=>a-b);
      if (days.length) {
        const next = new Date(base);
        next.setUTCDate(next.getUTCDate() + 1);
        for (let i = 0; i < 40; i++) {
          if (days.includes(next.getUTCDate())) return next.toISOString().slice(0, 10);
          next.setUTCDate(next.getUTCDate() + 1);
        }
      }
    }
    const next = new Date(base);
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next.toISOString().slice(0, 10);
  }

  return null;
}

// Quick status action (Done / Reject with remarks)
app.patch('/api/tasks/:id/action', async (req, res) => {
  const { action, remarks, user_name } = req.body;
  if (!['completed','rejected'].includes(action)) return res.status(400).json({ error: 'action must be completed or rejected' });
  try {
    const { rows } = await pool.query(
      `UPDATE tasks SET status=$1, remarks=$2, completed_at=COALESCE(completed_at, NOW()), updated_at=NOW()
       WHERE id=$3 RETURNING *`,
      [action, remarks||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const t = rows[0];
    const icon = action==='completed'?'✅':'❌';
    const label = action==='completed'?'Done':'Rejected';
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('task',$1,$2,$3)`,
      [`Task marked ${label}: ${t.title}`, icon, user_name||'System']);

    // Auto-repeat: create next pending instance for scheduled tasks
    if (t.repeat_type && t.repeat_type !== 'none') {
      const nextDue = calcNextDue(t.due_date, t.repeat_type, t.repeat_days);
      await pool.query(
        `INSERT INTO tasks (title, description, task_type, priority, status, assigned_to, department,
           due_date, notes, repeat_type, repeat_days, created_by)
         VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11)`,
        [t.title, t.description, t.task_type, t.priority, t.assigned_to, t.department,
         nextDue, t.notes, t.repeat_type, t.repeat_days, t.created_by||user_name||'System']
      );
      await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('task',$1,'🔄',$2)`,
        [`Auto-scheduled next ${t.repeat_type} task: ${t.title}`, user_name||'System']);
    }

    broadcast({ type: 'db_update', table: 'tasks', ts: Date.now() });
    res.json(t);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/tasks/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT title FROM tasks WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM tasks WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('task',$1,'🗑️',$2)`,
      [`Task deleted: ${rows[0].title}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'tasks', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});


// ── MISC ITEMS ────────────────────────────────────────────────
app.get('/api/misc-items', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM misc_items ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/misc-items', async (req, res) => {
  const { title, category = 'General', description, priority = 'normal', status = 'active', created_by } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO misc_items (title, category, description, priority, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [title, category, description || null, priority, status, created_by || 'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'📁',$2)`,
      [`Misc item added: ${title}`, created_by || 'System']);
    broadcast({ type: 'db_update', table: 'misc_items', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/misc-items/:id', async (req, res) => {
  const { title, category, description, priority, status, created_by } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });
  try {
    const { rows } = await pool.query(
      `UPDATE misc_items SET title=$1, category=$2, description=$3, priority=$4, status=$5, updated_at=NOW()
       WHERE id=$6 RETURNING *`,
      [title, category || 'General', description || null, priority || 'normal', status || 'active', req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'✏️',$2)`,
      [`Misc item updated: ${title}`, created_by || 'System']);
    broadcast({ type: 'db_update', table: 'misc_items', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/misc-items/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT title FROM misc_items WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM misc_items WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'🗑️',$2)`,
      [`Misc item deleted: ${rows[0].title}`, req.body?.user_name || 'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'misc_items', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── CARDS ──────────────────────────────────────────────────────
app.get('/api/cards', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM cards ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/cards', async (req, res) => {
  const { card_holder, card_type='Visa', card_number_last4, bank_name, credit_limit=0,
          expiry_month, expiry_year, department, assigned_to, status='active', notes, created_by } = req.body;
  if (!card_holder) return res.status(400).json({ error: 'Card holder name is required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO cards (card_holder,card_type,card_number_last4,bank_name,credit_limit,
         expiry_month,expiry_year,department,assigned_to,status,notes,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [card_holder,card_type,card_number_last4||null,bank_name||null,credit_limit,
       expiry_month||null,expiry_year||null,department||null,assigned_to||null,status,notes||null,created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'💳',$2)`,
      [`Card added: ${card_holder} (${card_type})`, created_by||'System']);
    broadcast({ type:'db_update', table:'cards', ts:Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/cards/:id', async (req, res) => {
  const { card_holder, card_type, card_number_last4, bank_name, credit_limit,
          expiry_month, expiry_year, department, assigned_to, status, notes, created_by } = req.body;
  if (!card_holder) return res.status(400).json({ error: 'Card holder name is required' });
  try {
    const { rows } = await pool.query(
      `UPDATE cards SET card_holder=$1,card_type=$2,card_number_last4=$3,bank_name=$4,credit_limit=$5,
         expiry_month=$6,expiry_year=$7,department=$8,assigned_to=$9,status=$10,notes=$11,updated_at=NOW()
       WHERE id=$12 RETURNING *`,
      [card_holder,card_type||'Visa',card_number_last4||null,bank_name||null,credit_limit||0,
       expiry_month||null,expiry_year||null,department||null,assigned_to||null,status||'active',notes||null,req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'✏️',$2)`,
      [`Card updated: ${card_holder}`, created_by||'System']);
    broadcast({ type:'db_update', table:'cards', ts:Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/cards/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT card_holder FROM cards WHERE id=$1', [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query('DELETE FROM cards WHERE id=$1', [req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'🗑️',$2)`,
      [`Card deleted: ${rows[0].card_holder}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type:'db_update', table:'cards', ts:Date.now() });
    res.json({ deleted: true });
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// ── CARD PURCHASES ────────────────────────────────────────────
app.get('/api/card-purchases', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM card_purchases ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/card-purchases', async (req, res) => {
  const { vendor, department, division, invoice_date, invoice_no,
          currency='QAR', amount_qar=0, amount_usd=0, notes, created_by } = req.body;
  if (!vendor) return res.status(400).json({ error: 'Vendor is required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO card_purchases (vendor,department,division,invoice_date,invoice_no,
         currency,amount_qar,amount_usd,notes,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [vendor, department||null, division||null,
       invoice_date||null, invoice_no||null,
       currency, amount_qar||0, amount_usd||0,
       notes||null, created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'🛒',$2)`,
      [`Card purchase added: ${vendor}`, created_by||'System']);
    broadcast({ type:'db_update', table:'card_purchases', ts:Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/card-purchases/:id', async (req, res) => {
  const { vendor, department, division, invoice_date, invoice_no,
          currency, amount_qar, amount_usd, notes, created_by } = req.body;
  if (!vendor) return res.status(400).json({ error: 'Vendor is required' });
  try {
    const { rows } = await pool.query(
      `UPDATE card_purchases SET vendor=$1,department=$2,division=$3,invoice_date=$4,
         invoice_no=$5,currency=$6,amount_qar=$7,amount_usd=$8,notes=$9,updated_at=NOW()
       WHERE id=$10 RETURNING *`,
      [vendor, department||null, division||null,
       invoice_date||null, invoice_no||null,
       currency||'QAR', amount_qar||0, amount_usd||0,
       notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'✏️',$2)`,
      [`Card purchase updated: ${vendor}`, created_by||'System']);
    broadcast({ type:'db_update', table:'card_purchases', ts:Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/card-purchases/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT vendor FROM card_purchases WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM card_purchases WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'🗑️',$2)`,
      [`Card purchase deleted: ${rows[0].vendor}`, req.body?.user_name||'System']);
    broadcast({ type:'db_update', table:'card_purchases', ts:Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── CARD BALANCE CONFIG ───────────────────────────────────────
app.get('/api/card-balance-config', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM card_balance_config WHERE id=1');
    res.json(rows[0] || { opening_balance: 0 });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/card-balance-config', async (req, res) => {
  const { opening_balance=0 } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO card_balance_config (id, opening_balance, updated_at) VALUES (1,$1,NOW())
       ON CONFLICT (id) DO UPDATE SET opening_balance=$1, updated_at=NOW() RETURNING *`,
      [opening_balance]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── MISC FOLLOW & CHECK ───────────────────────────────────────
app.get('/api/misc-followcheck', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM misc_followcheck ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/misc-followcheck', async (req, res) => {
  const { title, description, assigned_to, followup_date, due_date, priority, status, notes, user_name } = req.body;
  if (!title) return res.status(400).json({ error: 'Title required' });
  try {
    const { rows: cnt } = await pool.query('SELECT COUNT(*) FROM misc_followcheck');
    const fc_no = 'FC-' + String(parseInt(cnt[0].count) + 1).padStart(4, '0');
    const { rows } = await pool.query(
      `INSERT INTO misc_followcheck (fc_no, title, description, assigned_to, followup_date, due_date, priority, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [fc_no, title, description||null, assigned_to||null, followup_date||null, due_date||null,
       priority||'normal', status||'Pending', notes||null, user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'📋',$2)`,
      [`Follow & Check created: ${fc_no} — ${title}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'misc_followcheck', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/misc-followcheck/:id', async (req, res) => {
  const { title, description, assigned_to, followup_date, due_date, priority, status, notes, user_name } = req.body;
  if (!title) return res.status(400).json({ error: 'Title required' });
  try {
    const { rows } = await pool.query(
      `UPDATE misc_followcheck SET title=$1, description=$2, assigned_to=$3, followup_date=$4, due_date=$5,
       priority=$6, status=$7, notes=$8, updated_at=NOW() WHERE id=$9 RETURNING *`,
      [title, description||null, assigned_to||null, followup_date||null, due_date||null,
       priority||'normal', status||'Pending', notes||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'📋',$2)`,
      [`Follow & Check updated: ${rows[0].fc_no}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'misc_followcheck', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/misc-followcheck/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT fc_no, title FROM misc_followcheck WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM misc_followcheck WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('misc',$1,'🗑️',$2)`,
      [`Follow & Check deleted: ${rows[0].fc_no}`, req.body?.user_name||'System']);
    broadcast({ type: 'db_update', table: 'misc_followcheck', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── ASSET HANDOVERS ────────────────────────────────────────────
app.get('/api/asset-handovers', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM asset_handovers ORDER BY created_at DESC');
    res.json(rows);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/asset-handovers', async (req, res) => {
  const { employee_name, employee_code, division, branch, asset_transfer_no, request_ref,
          handover_date, handover_by, items, sig_asset_charge, sig_received_by,
          sig_verify_manager, sig_it_manager, remarks, user_name } = req.body;
  if (!employee_name) return res.status(400).json({ error: 'Employee name required' });
  try {
    const year = new Date().getFullYear();
    const prefix = `AHO-${year}-`;
    const lastRes = await pool.query(
      `SELECT handover_no FROM asset_handovers WHERE handover_no LIKE $1 ORDER BY handover_no DESC LIMIT 1`,
      [prefix + '%']
    );
    const seq = String((lastRes.rows.length ? parseInt(lastRes.rows[0].handover_no.slice(-4)) : 0) + 1).padStart(4,'0');
    const handover_no = prefix + seq;
    const { rows } = await pool.query(
      `INSERT INTO asset_handovers
        (handover_no,employee_name,employee_code,division,branch,asset_transfer_no,request_ref,
         handover_date,handover_by,items,sig_asset_charge,sig_received_by,sig_verify_manager,
         sig_it_manager,remarks,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING *`,
      [handover_no,employee_name,employee_code||'',division||'',branch||'',
       asset_transfer_no||'',request_ref||'',handover_date||null,handover_by||'',
       JSON.stringify(items||[]),sig_asset_charge||'',sig_received_by||'',
       sig_verify_manager||'',sig_it_manager||'',remarks||'',user_name||'']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'📋',$2)`,
      ['Created asset handover '+handover_no, user_name||'']);
    broadcast({ type:'db_update', table:'asset_handovers', ts:Date.now() });
    res.json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/asset-handovers/:id', async (req, res) => {
  const { employee_name, employee_code, division, branch, asset_transfer_no, request_ref,
          handover_date, handover_by, items, sig_asset_charge, sig_received_by,
          sig_verify_manager, sig_it_manager, remarks, user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE asset_handovers SET
        employee_name=$1,employee_code=$2,division=$3,branch=$4,asset_transfer_no=$5,
        request_ref=$6,handover_date=$7,handover_by=$8,items=$9,sig_asset_charge=$10,
        sig_received_by=$11,sig_verify_manager=$12,sig_it_manager=$13,remarks=$14,
        updated_at=NOW() WHERE id=$15 RETURNING *`,
      [employee_name,employee_code||'',division||'',branch||'',asset_transfer_no||'',
       request_ref||'',handover_date||null,handover_by||'',JSON.stringify(items||[]),
       sig_asset_charge||'',sig_received_by||'',sig_verify_manager||'',sig_it_manager||'',
       remarks||'',req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'✏️',$2)`,
      ['Updated asset handover '+rows[0].handover_no, user_name||'']);
    broadcast({ type:'db_update', table:'asset_handovers', ts:Date.now() });
    res.json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/asset-handovers/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT handover_no FROM asset_handovers WHERE id=$1',[req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM asset_handovers WHERE id=$1',[req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🗑️',$2)`,
      ['Deleted asset handover '+rows[0].handover_no, req.body.user_name||'System']);
    broadcast({ type:'db_update', table:'asset_handovers', ts:Date.now() });
    res.json({ deleted: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── ASSET RETURNS ────────────────────────────────────────────
app.get('/api/asset-returns', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM asset_returns ORDER BY created_at DESC');
    res.json(rows);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/asset-returns', async (req, res) => {
  const { employee_name, employee_code, division, branch, handover_ref,
          return_date, received_by, items, sig_returned_by, sig_received_by,
          sig_verify_manager, sig_it_manager, remarks, user_name } = req.body;
  if (!employee_name) return res.status(400).json({ error: 'Employee name required' });
  try {
    const year = new Date().getFullYear();
    const prefix = `ARN-${year}-`;
    const lastRes = await pool.query(
      `SELECT return_no FROM asset_returns WHERE return_no LIKE $1 ORDER BY return_no DESC LIMIT 1`,
      [prefix + '%']
    );
    const seq = String((lastRes.rows.length ? parseInt(lastRes.rows[0].return_no.slice(-4)) : 0) + 1).padStart(4,'0');
    const return_no = prefix + seq;
    const { rows } = await pool.query(
      `INSERT INTO asset_returns
        (return_no,employee_name,employee_code,division,branch,handover_ref,
         return_date,received_by,items,sig_returned_by,sig_received_by,sig_verify_manager,
         sig_it_manager,remarks,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [return_no,employee_name,employee_code||'',division||'',branch||'',
       handover_ref||'',return_date||null,received_by||'',
       JSON.stringify(items||[]),sig_returned_by||'',sig_received_by||'',
       sig_verify_manager||'',sig_it_manager||'',remarks||'',user_name||'']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'📥',$2)`,
      ['Created asset return '+return_no, user_name||'']);
    broadcast({ type:'db_update', table:'asset_returns', ts:Date.now() });
    res.json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/asset-returns/:id', async (req, res) => {
  const { employee_name, employee_code, division, branch, handover_ref,
          return_date, received_by, items, sig_returned_by, sig_received_by,
          sig_verify_manager, sig_it_manager, remarks, user_name } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE asset_returns SET
        employee_name=$1,employee_code=$2,division=$3,branch=$4,handover_ref=$5,
        return_date=$6,received_by=$7,items=$8,sig_returned_by=$9,
        sig_received_by=$10,sig_verify_manager=$11,sig_it_manager=$12,remarks=$13,
        updated_at=NOW() WHERE id=$14 RETURNING *`,
      [employee_name,employee_code||'',division||'',branch||'',handover_ref||'',
       return_date||null,received_by||'',JSON.stringify(items||[]),sig_returned_by||'',
       sig_received_by||'',sig_verify_manager||'',sig_it_manager||'',remarks||'',req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'✏️',$2)`,
      ['Updated asset return '+rows[0].return_no, user_name||'']);
    broadcast({ type:'db_update', table:'asset_returns', ts:Date.now() });
    res.json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/asset-returns/:id', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT return_no FROM asset_returns WHERE id=$1',[req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM asset_returns WHERE id=$1',[req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('asset',$1,'🗑️',$2)`,
      ['Deleted asset return '+rows[0].return_no, req.body.user_name||'System']);
    broadcast({ type:'db_update', table:'asset_returns', ts:Date.now() });
    res.json({ deleted: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════
//  MODULE — URL & CREDENTIALS
// ═══════════════════════════════════════════════════════════════

app.get('/api/url-creds', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM url_creds ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/url-creds', async (req, res) => {
  const { url, website, company, server, link_up_date, remarks, status, user_name } = req.body;
  if (!url) return res.status(400).json({ error: 'URL is required' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO url_creds(url, website, company, server, link_up_date, remarks, status, created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [url, website||null, company||null, server||null, link_up_date||null, remarks||null, status||'Up', user_name||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🔗',$2)`,
      [`URL Added · ${url}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'url_creds', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/url-creds/:id', async (req, res) => {
  const { url, website, company, server, link_up_date, remarks, status, user_name } = req.body;
  if (!url) return res.status(400).json({ error: 'URL is required' });
  try {
    const { rows } = await pool.query(
      `UPDATE url_creds SET url=$1, website=$2, company=$3, server=$4, link_up_date=$5,
       remarks=$6, status=$7, updated_at=NOW() WHERE id=$8 RETURNING *`,
      [url, website||null, company||null, server||null, link_up_date||null, remarks||null, status||'Up', req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'✏️',$2)`,
      [`URL Updated · ${url}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'url_creds', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/url-creds/:id', async (req, res) => {
  const { user_name } = req.body;
  try {
    const { rows } = await pool.query('SELECT url FROM url_creds WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM url_creds WHERE id=$1', [req.params.id]);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🗑️',$2)`,
      [`URL Deleted · ${rows[0].url}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'url_creds', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Remote Access ─────────────────────────────────────────────
app.get('/api/remote-access', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM remote_access ORDER BY created_at DESC')).rows); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/remote-access', async (req, res) => {
  const { company, location, pc_name, user_name, anydesk_id, vnc_id, teamviewer_id, rustdesk_id, credentials, remarks, last_updated_date, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO remote_access (company, location, pc_name, user_name, anydesk_id, vnc_id, teamviewer_id, rustdesk_id, credentials, remarks, last_updated_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [company||null, location||null, pc_name||null, user_name||null, anydesk_id||null, vnc_id||null, teamviewer_id||null, rustdesk_id||null, credentials||null, remarks||null, last_updated_date||null, created_by||'System']
    );
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🖥\uFE0F',$2)",
      [`Remote Access added: ${(pc_name||company||'Entry')}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'remote_access', ts: Date.now() });
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/remote-access/:id', async (req, res) => {
  const { company, location, pc_name, user_name, anydesk_id, vnc_id, teamviewer_id, rustdesk_id, credentials, remarks, last_updated_date, created_by } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE remote_access SET company=$1, location=$2, pc_name=$3, user_name=$4, anydesk_id=$5, vnc_id=$6, teamviewer_id=$7, rustdesk_id=$8, credentials=$9, remarks=$10, last_updated_date=$11, updated_at=NOW()
       WHERE id=$12 RETURNING *`,
      [company||null, location||null, pc_name||null, user_name||null, anydesk_id||null, vnc_id||null, teamviewer_id||null, rustdesk_id||null, credentials||null, remarks||null, last_updated_date||null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🖥\uFE0F',$2)",
      [`Remote Access updated: ${(pc_name||company||'Entry')}`, created_by||'System']);
    broadcast({ type: 'db_update', table: 'remote_access', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/remote-access/:id', async (req, res) => {
  const { user_name } = req.body;
  try {
    const { rows } = await pool.query('SELECT pc_name, company FROM remote_access WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    await pool.query('DELETE FROM remote_access WHERE id=$1', [req.params.id]);
    await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES('key',$1,'🗑️',$2)",
      [`Remote Access deleted: ${(rows[0].pc_name||rows[0].company||'Entry')}`, user_name||'System']);
    broadcast({ type: 'db_update', table: 'remote_access', ts: Date.now() });
    res.json({ deleted: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── AI Proxy — POST /api/ai (Pollinations.ai — completely free, no key) ──
app.post('/api/ai', express.json({ limit: '32kb' }), async (req, res) => {
  const { system, messages, max_tokens } = req.body;
  if (!messages || !Array.isArray(messages)) return res.status(400).json({ error: 'Invalid request body.' });
  const payload = {
    model: 'openai',
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      ...messages,
    ],
    temperature: 0.7,
    max_tokens: max_tokens || 1024,
  };
  try {
    const upstream = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!upstream.ok) {
      const err = await upstream.text();
      return res.status(upstream.status).json({ error: err || 'Pollinations API error' });
    }
    const data = await upstream.json();
    const text = data.choices?.[0]?.message?.content || 'No response generated.';
    // Return same shape the frontend expects
    res.json({ content: [{ type: 'text', text }] });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// ── Support Reminders ─────────────────────────────────────────────────
app.get('/api/support-reminders', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM support_reminders ORDER BY remind_at ASC, created_at DESC')).rows); }
  catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/support-reminders', async (req, res) => {
  try {
    const { title, notes, remind_at, remind_time, priority, ticket_ref, assigned_to, created_by } = req.body;
    if (!title || !remind_at) return res.status(400).json({ error: 'Title and remind date required' });
    const { rows } = await pool.query(
      `INSERT INTO support_reminders (title, notes, remind_at, remind_time, priority, ticket_ref, assigned_to, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [title, notes||null, remind_at, remind_time||null, priority||'medium', ticket_ref||null, assigned_to||null, created_by||'System']
    );
    broadcast({ type: 'db_update', table: 'support_reminders', ts: Date.now() });
    res.json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/support-reminders/:id', async (req, res) => {
  try {
    const { title, notes, remind_at, remind_time, priority, ticket_ref, assigned_to, is_done } = req.body;
    const { rows } = await pool.query(
      `UPDATE support_reminders SET title=$1, notes=$2, remind_at=$3, remind_time=$4, priority=$5, ticket_ref=$6, assigned_to=$7, is_done=$8, updated_at=NOW()
       WHERE id=$9 RETURNING *`,
      [title, notes||null, remind_at, remind_time||null, priority||'medium', ticket_ref||null, assigned_to||null, is_done||false, req.params.id]
    );
    broadcast({ type: 'db_update', table: 'support_reminders', ts: Date.now() });
    res.json(rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/support-reminders/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM support_reminders WHERE id=$1', [req.params.id]);
    broadcast({ type: 'db_update', table: 'support_reminders', ts: Date.now() });
    res.json({ deleted: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// Public: only the company logo, so the login page can show it before sign-in.
app.get('/api/login-logo', async (_req, res) => {
  try {
    const { rows } = await pool.query("SELECT value FROM app_settings WHERE key='app_logo'");
    let v = rows[0]?.value; if (typeof v !== 'string') v = '';
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(v)) v = '';
    res.json({ logo: v });
  } catch (e) { res.json({ logo: '' }); }
});
// ── App Settings — GET /api/app-settings, PUT /api/app-settings/:key ─
app.get('/api/app-settings', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT key, value FROM app_settings');
    const obj = {};
    rows.forEach(r => { obj[r.key] = r.value; });
    res.json(obj);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/app-settings/:key', express.json({ limit: '4mb' }), async (req, res) => {
  try {
    const { key } = req.params;
    const value = req.body;
    await pool.query(
      `INSERT INTO app_settings(key,value,updated_at) VALUES($1,$2::jsonb,NOW())
       ON CONFLICT(key) DO UPDATE SET value=$2::jsonb, updated_at=NOW()`,
      [key, JSON.stringify(value)]
    );
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// ── DISMANTLING ITEMS (Archive module) ────────────────────────
app.get('/api/dismantling-items', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM dismantling_items ORDER BY created_at DESC')).rows); }
  catch(e) { res.status(500).json({error:e.message}); }
});
app.post('/api/dismantling-items', async (req, res) => {
  const {item_name,category,description,condition_state,location,assigned_to,dismantle_date,reason,status,notes,barcode,serial_number,asset_code,mfd,created_by} = req.body;
  if(!item_name) return res.status(400).json({error:'Item name required'});
  try {
    const {rows} = await pool.query(
      `INSERT INTO dismantling_items (item_name,category,description,condition_state,location,assigned_to,dismantle_date,reason,status,notes,barcode,serial_number,asset_code,mfd,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [item_name,category||'Hardware',description||null,condition_state||'Fair',location||null,assigned_to||null,dismantle_date||null,reason||null,status||'Pending',notes||null,barcode||null,serial_number||null,asset_code||null,mfd||null,created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'🗄️',$2)`,
      [`Dismantling item added: ${item_name}`, created_by||'System']);
    broadcast({type:'db_update',table:'dismantling_items',ts:Date.now()});
    res.json(rows[0]);
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.put('/api/dismantling-items/:id', async (req, res) => {
  const {item_name,category,description,condition_state,location,assigned_to,dismantle_date,reason,status,notes,barcode,serial_number,asset_code,mfd,created_by} = req.body;
  if(!item_name) return res.status(400).json({error:'Item name required'});
  try {
    const {rows} = await pool.query(
      `UPDATE dismantling_items SET item_name=$1,category=$2,description=$3,condition_state=$4,location=$5,assigned_to=$6,dismantle_date=$7,reason=$8,status=$9,notes=$10,barcode=$11,serial_number=$12,asset_code=$13,mfd=$14,updated_at=NOW()
       WHERE id=$15 RETURNING *`,
      [item_name,category||'Hardware',description||null,condition_state||'Fair',location||null,assigned_to||null,dismantle_date||null,reason||null,status||'Pending',notes||null,barcode||null,serial_number||null,asset_code||null,mfd||null,req.params.id]
    );
    if(!rows.length) return res.status(404).json({error:'Not found'});
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'✏️',$2)`,
      [`Dismantling item updated: ${item_name}`, created_by||'System']);
    broadcast({type:'db_update',table:'dismantling_items',ts:Date.now()});
    res.json(rows[0]);
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.delete('/api/dismantling-items/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const {rows} = await client.query('SELECT item_name FROM dismantling_items WHERE id=$1',[req.params.id]);
    if(!rows.length){await client.query('ROLLBACK');return res.status(404).json({error:'Not found'});}
    await client.query('DELETE FROM dismantling_items WHERE id=$1',[req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'🗑️',$2)`,
      [`Dismantling item deleted: ${rows[0].item_name}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({type:'db_update',table:'dismantling_items',ts:Date.now()});
    res.json({deleted:true});
  } catch(e){await client.query('ROLLBACK');res.status(500).json({error:e.message});}
  finally{client.release();}
});

// ── TAPE DRIVES (Archive module) ──────────────────────────────
app.get('/api/tape-drives', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM tape_drives ORDER BY created_at DESC')).rows); }
  catch(e) { res.status(500).json({error:e.message}); }
});
app.post('/api/tape-drives', async (req, res) => {
  const {label,tape_type,capacity,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes,created_by} = req.body;
  if(!label) return res.status(400).json({error:'Label required'});
  try {
    const {rows} = await pool.query(
      `INSERT INTO tape_drives (label,tape_type,capacity,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [label,tape_type||'LTO',capacity||null,serial_number||null,asset_code||null,barcode||null,manufacturer||null,location||null,assigned_to||null,status||'Active',condition||'Good',notes||null,created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'📼',$2)`,
      [`Tape Drive added: ${label}`, created_by||'System']);
    broadcast({type:'db_update',table:'tape_drives',ts:Date.now()});
    res.json(rows[0]);
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.put('/api/tape-drives/:id', async (req, res) => {
  const {label,tape_type,capacity,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes,created_by} = req.body;
  if(!label) return res.status(400).json({error:'Label required'});
  try {
    const {rows} = await pool.query(
      `UPDATE tape_drives SET label=$1,tape_type=$2,capacity=$3,serial_number=$4,asset_code=$5,barcode=$6,manufacturer=$7,location=$8,assigned_to=$9,status=$10,condition=$11,notes=$12,updated_at=NOW()
       WHERE id=$13 RETURNING *`,
      [label,tape_type||'LTO',capacity||null,serial_number||null,asset_code||null,barcode||null,manufacturer||null,location||null,assigned_to||null,status||'Active',condition||'Good',notes||null,req.params.id]
    );
    if(!rows.length) return res.status(404).json({error:'Not found'});
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'✏️',$2)`,
      [`Tape Drive updated: ${label}`, created_by||'System']);
    broadcast({type:'db_update',table:'tape_drives',ts:Date.now()});
    res.json(rows[0]);
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.delete('/api/tape-drives/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const {rows} = await client.query('SELECT label FROM tape_drives WHERE id=$1',[req.params.id]);
    if(!rows.length){await client.query('ROLLBACK');return res.status(404).json({error:'Not found'});}
    await client.query('DELETE FROM tape_drives WHERE id=$1',[req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'🗑️',$2)`,
      [`Tape Drive deleted: ${rows[0].label}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({type:'db_update',table:'tape_drives',ts:Date.now()});
    res.json({deleted:true});
  } catch(e){await client.query('ROLLBACK');res.status(500).json({error:e.message});}
  finally{client.release();}
});

// ── HARD DISKS (Archive module) ───────────────────────────────
app.get('/api/hard-disks', async (_req, res) => {
  try { res.json((await pool.query('SELECT * FROM hard_disks ORDER BY created_at DESC')).rows); }
  catch(e) { res.status(500).json({error:e.message}); }
});
app.post('/api/hard-disks', async (req, res) => {
  const {label,disk_type,capacity,interface:iface,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes,created_by} = req.body;
  if(!label) return res.status(400).json({error:'Label required'});
  try {
    const {rows} = await pool.query(
      `INSERT INTO hard_disks (label,disk_type,capacity,interface,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [label,disk_type||'HDD',capacity||null,iface||'SATA',serial_number||null,asset_code||null,barcode||null,manufacturer||null,location||null,assigned_to||null,status||'Active',condition||'Good',notes||null,created_by||'System']
    );
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'💽',$2)`,
      [`Hard Disk added: ${label}`, created_by||'System']);
    broadcast({type:'db_update',table:'hard_disks',ts:Date.now()});
    res.json(rows[0]);
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.put('/api/hard-disks/:id', async (req, res) => {
  const {label,disk_type,capacity,interface:iface,serial_number,asset_code,barcode,manufacturer,location,assigned_to,status,condition,notes,created_by} = req.body;
  if(!label) return res.status(400).json({error:'Label required'});
  try {
    const {rows} = await pool.query(
      `UPDATE hard_disks SET label=$1,disk_type=$2,capacity=$3,interface=$4,serial_number=$5,asset_code=$6,barcode=$7,manufacturer=$8,location=$9,assigned_to=$10,status=$11,condition=$12,notes=$13,updated_at=NOW()
       WHERE id=$14 RETURNING *`,
      [label,disk_type||'HDD',capacity||null,iface||'SATA',serial_number||null,asset_code||null,barcode||null,manufacturer||null,location||null,assigned_to||null,status||'Active',condition||'Good',notes||null,req.params.id]
    );
    if(!rows.length) return res.status(404).json({error:'Not found'});
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'✏️',$2)`,
      [`Hard Disk updated: ${label}`, created_by||'System']);
    broadcast({type:'db_update',table:'hard_disks',ts:Date.now()});
    res.json(rows[0]);
  } catch(e) { res.status(500).json({error:e.message}); }
});
app.delete('/api/hard-disks/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const {rows} = await client.query('SELECT label FROM hard_disks WHERE id=$1',[req.params.id]);
    if(!rows.length){await client.query('ROLLBACK');return res.status(404).json({error:'Not found'});}
    await client.query('DELETE FROM hard_disks WHERE id=$1',[req.params.id]);
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('archive',$1,'🗑️',$2)`,
      [`Hard Disk deleted: ${rows[0].label}`, req.body?.user_name||'System']);
    await client.query('COMMIT');
    broadcast({type:'db_update',table:'hard_disks',ts:Date.now()});
    res.json({deleted:true});
  } catch(e){await client.query('ROLLBACK');res.status(500).json({error:e.message});}
  finally{client.release();}
});

// ═══════════════════════════════════════════════════════════════
// BACKUP & RESTORE (Administration) — whole-database snapshot via
// pg_dump/pg_restore. Covers every module's tables, users, permissions
// and settings in one file; restore replaces the entire database.
// ═══════════════════════════════════════════════════════════════
const backupUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 500 * 1024 * 1024 } });

// GET /api/backup — streams a full custom-format pg_dump of the database
app.get('/api/backup', async (req, res) => {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `itwm-backup-${ts}.dump`;
  const tmpPath = path.join(os.tmpdir(), `backup_${Date.now()}_${Math.random().toString(36).slice(2)}.dump`);
  execFile('pg_dump', [
    '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', DB_NAME, '-Fc', '-f', tmpPath
  ], { env: { ...process.env, PGPASSWORD: DB_PASSWORD }, maxBuffer: 1024 * 1024 * 50, timeout: 120000 },
  async (err, stdout, stderr) => {
    if (err) { console.error('pg_dump failed:', stderr || err.message); return res.status(500).json({ error: 'Backup failed: ' + (stderr || err.message) }); }
    try {
      await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'💾',$2)`,
        ['Full database backup downloaded', req.query.user_name || 'System']);
    } catch {}
    res.download(tmpPath, filename, dlErr => {
      fsp.unlink(tmpPath).catch(() => {});
      if (dlErr) console.error('Backup download error:', dlErr.message);
    });
  });
});

// POST /api/restore — restores the database from a pg_dump custom-format file,
// replacing all current data. Runs as a single transaction so a failed
// restore rolls back cleanly instead of leaving the database half-restored.
app.post('/api/restore', backupUpload.single('backup'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No backup file uploaded' });
  const filePath = req.file.path;
  const userName = req.body.user_name || 'System';
  execFile('pg_restore', [
    '--clean', '--if-exists', '--no-owner', '--no-privileges', '--single-transaction',
    '-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', DB_NAME, filePath
  ], { env: { ...process.env, PGPASSWORD: DB_PASSWORD }, maxBuffer: 1024 * 1024 * 50, timeout: 300000 },
  async (err, stdout, stderr) => {
    fsp.unlink(filePath).catch(() => {});
    if (err) { console.error('pg_restore failed:', stderr || err.message); return res.status(500).json({ error: 'Restore failed: ' + (stderr || err.message) }); }
    try {
      await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'♻️',$2)`,
        ['Database restored from backup', userName]);
    } catch {}
    broadcast({ type: 'force_reload', ts: Date.now() });
    res.json({ success: true });
  });
});

// ═══════════════════════════════════════════════════════════════
//  PERIODIC BACKUP + BACKUP VERIFICATION + HEADER BANNER (admin)
//  Scheduled dumps go to BACKUP_DIR (a Docker volume), are verified
//  right after creation, and old ones are pruned by retention count.
//  Config/log live in app_settings (backup_cfg, backup_log, banner).
// ═══════════════════════════════════════════════════════════════
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(os.tmpdir(), 'osiris-auto-backups');
const BK_DEFAULT = { enabled: false, interval_hours: 24, retention: 14 };
const BK_NAME = /^auto-[\w.\-]+\.dump$/;
let bkRunning = false;

async function getSetting(key, def) {
  try { const { rows } = await pool.query('SELECT value FROM app_settings WHERE key=$1', [key]); return rows.length ? rows[0].value : def; }
  catch { return def; }
}
async function putSetting(key, value) {
  await pool.query(`INSERT INTO app_settings(key,value,updated_at) VALUES($1,$2::jsonb,NOW())
                    ON CONFLICT(key) DO UPDATE SET value=$2::jsonb, updated_at=NOW()`, [key, JSON.stringify(value)]);
}
const execP = (cmd, args, opts) => new Promise(resolve =>
  execFile(cmd, args, { maxBuffer: 1024 * 1024 * 64, timeout: 600000, ...opts }, (err, stdout, stderr) => resolve({ err, stdout, stderr })));
const pgEnv = () => ({ ...process.env, PGPASSWORD: DB_PASSWORD });
function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256'); const s = require('fs').createReadStream(p);
    s.on('data', d => h.update(d)); s.on('end', () => resolve(h.digest('hex'))); s.on('error', reject);
  });
}

// Verify a dump file: (1) readable archive + table of contents,
// (2) every data block decompresses cleanly (full read to /dev/null),
// (3) essential tables are present, (4) optional SHA-256 match vs. the stored checksum.
async function verifyDump(file, expectedSha) {
  const out = { ok: false, checks: [], tables: 0, size: 0, sha256: null, verified_at: new Date().toISOString() };
  try {
    const st = await fsp.stat(file); out.size = st.size;
    if (st.size < 200) { out.checks.push({ name: 'File size', ok: false, detail: st.size + ' bytes — too small' }); return out; }
    out.checks.push({ name: 'File size', ok: true, detail: (st.size / 1024).toFixed(1) + ' KB' });
    out.sha256 = await sha256File(file);
    if (expectedSha) out.checks.push({ name: 'Checksum (SHA-256)', ok: out.sha256 === expectedSha, detail: out.sha256 === expectedSha ? 'matches the value recorded at backup time' : 'DIFFERENT from the value recorded at backup time — file changed or corrupted' });
    const toc = await execP('pg_restore', ['--list', file]);
    if (toc.err) { out.checks.push({ name: 'Archive structure', ok: false, detail: (toc.stderr || toc.err.message).slice(0, 300) }); return out; }
    const lines = toc.stdout.split('\n');
    const dataTables = lines.filter(l => /\bTABLE DATA\b/.test(l)).map(l => (l.match(/TABLE DATA public (\S+)/) || [])[1]).filter(Boolean);
    out.tables = dataTables.length;
    out.checks.push({ name: 'Archive structure', ok: true, detail: `${lines.filter(l => l && !l.startsWith(';')).length} objects, ${dataTables.length} tables with data` });
    const need = ['user_config', 'items', 'assets', 'app_settings'];
    const missing = need.filter(t => !dataTables.includes(t));
    out.checks.push({ name: 'Essential tables', ok: !missing.length, detail: missing.length ? 'missing: ' + missing.join(', ') : need.join(', ') + ' present' });
    const full = await execP('pg_restore', ['-f', '/dev/null', file]);
    out.checks.push({ name: 'Full data read', ok: !full.err, detail: full.err ? (full.stderr || full.err.message).slice(0, 300) : 'every data block read without errors' });
    const live = await pool.query("SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'");
    out.checks.push({ name: 'Tables vs live DB', ok: true, info: true, detail: `${out.tables} in backup / ${live.rows[0].n} in live database` });
    out.ok = out.checks.every(c => c.ok);
  } catch (e) { out.checks.push({ name: 'Verification', ok: false, detail: e.message }); }
  return out;
}

async function addBackupLog(entry) {
  const log = await getSetting('backup_log', []);
  const arr = Array.isArray(log) ? log : [];
  arr.unshift(entry);
  await putSetting('backup_log', arr.slice(0, 60));
}

async function runScheduledBackup(trigger, userName) {
  if (bkRunning) throw new Error('A backup is already running');
  bkRunning = true;
  const cfg = { ...BK_DEFAULT, ...(await getSetting('backup_cfg', {})) };
  try {
    await fsp.mkdir(BACKUP_DIR, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `auto-${ts}.dump`, file = path.join(BACKUP_DIR, name);
    const r = await execP('pg_dump', ['-h', DB_HOST, '-p', String(DB_PORT), '-U', DB_USER, '-d', DB_NAME, '-Fc', '-f', file], { env: pgEnv() });
    if (r.err) { await fsp.unlink(file).catch(() => {}); throw new Error((r.stderr || r.err.message).slice(0, 300)); }
    const sha = await sha256File(file);
    const v = await verifyDump(file, sha);
    const entry = { file: name, ts: new Date().toISOString(), trigger, by: userName || 'Scheduler', size: v.size, sha256: sha, ok: v.ok, tables: v.tables, checks: v.checks };
    await addBackupLog(entry);
    // retention: keep newest N auto backups
    const files = (await fsp.readdir(BACKUP_DIR)).filter(f => BK_NAME.test(f)).sort().reverse();
    for (const f of files.slice(Math.max(1, +cfg.retention || 14))) await fsp.unlink(path.join(BACKUP_DIR, f)).catch(() => {});
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'💾',$2)`,
      [`${trigger === 'schedule' ? 'Scheduled' : 'Manual'} backup ${v.ok ? 'completed & verified' : 'completed but FAILED verification'}: ${name}`, userName || 'Scheduler']).catch(() => {});
    return entry;
  } catch (e) {
    await addBackupLog({ file: null, ts: new Date().toISOString(), trigger, by: userName || 'Scheduler', ok: false, checks: [{ name: 'Backup', ok: false, detail: e.message }] }).catch(() => {});
    throw e;
  } finally { bkRunning = false; }
}

async function schedulerTick() {
  try {
    const cfg = { ...BK_DEFAULT, ...(await getSetting('backup_cfg', {})) };
    if (!cfg.enabled || bkRunning) return;
    const log = await getSetting('backup_log', []);
    // Also count manual "run now" backups as a recent backup.
    const lastAny = Array.isArray(log) ? log.find(l => l.file) : null;
    const ref = lastAny ? new Date(lastAny.ts).getTime() : 0;
    if (Date.now() - ref >= Math.max(1, +cfg.interval_hours || 24) * 3600 * 1000) await runScheduledBackup('schedule', 'Scheduler');
  } catch (e) { console.error('Scheduled backup failed:', e.message); }
}
setInterval(schedulerTick, 60 * 1000);
setTimeout(schedulerTick, 30 * 1000);

app.get('/api/backup/config', async (_req, res) => {
  const cfg = { ...BK_DEFAULT, ...(await getSetting('backup_cfg', {})) };
  const log = await getSetting('backup_log', []);
  let files = [];
  try {
    files = await Promise.all((await fsp.readdir(BACKUP_DIR)).filter(f => BK_NAME.test(f)).sort().reverse().map(async f => {
      const st = await fsp.stat(path.join(BACKUP_DIR, f)); const meta = (Array.isArray(log) ? log : []).find(l => l.file === f);
      return { file: f, size: st.size, mtime: st.mtime, ok: meta ? meta.ok : null, sha256: meta?.sha256 || null };
    }));
  } catch { /* dir not created yet */ }
  const lastAny = Array.isArray(log) ? log.find(l => l.file) : null;
  const next = cfg.enabled ? new Date((lastAny ? new Date(lastAny.ts).getTime() : Date.now()) + cfg.interval_hours * 3600 * 1000) : null;
  res.json({ config: cfg, files, log: Array.isArray(log) ? log.slice(0, 15) : [], next_run: next, running: bkRunning });
});
app.put('/api/backup/config', async (req, res) => {
  const b = req.body || {};
  const cfg = { enabled: !!b.enabled, interval_hours: Math.min(720, Math.max(1, parseInt(b.interval_hours) || 24)), retention: Math.min(60, Math.max(1, parseInt(b.retention) || 14)) };
  try {
    await putSetting('backup_cfg', cfg);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'⏱️',$2)`,
      [`Periodic backup ${cfg.enabled ? `enabled (every ${cfg.interval_hours}h, keep ${cfg.retention})` : 'disabled'}`, req.auth.name]);
    res.json(cfg);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/backup/run', async (req, res) => {
  try { res.json(await runScheduledBackup('manual', req.auth.name)); }
  catch (e) { res.status(500).json({ error: 'Backup failed: ' + e.message }); }
});
app.post('/api/backup/verify', async (req, res) => {
  const f = path.basename(String(req.body?.file || ''));
  if (!BK_NAME.test(f)) return res.status(400).json({ error: 'Invalid file name' });
  const file = path.join(BACKUP_DIR, f);
  try { await fsp.access(file); } catch { return res.status(404).json({ error: 'File not found' }); }
  const log = await getSetting('backup_log', []);
  const meta = (Array.isArray(log) ? log : []).find(l => l.file === f);
  const result = await verifyDump(file, meta?.sha256);
  await addBackupLog({ file: f, ts: new Date().toISOString(), trigger: 'verify', by: req.auth.name, size: result.size, sha256: meta?.sha256 || result.sha256, ok: result.ok, tables: result.tables, checks: result.checks });
  res.json(result);
});
// Verify any backup file (e.g. one you are about to restore) without restoring it.
app.post('/api/backup/verify-upload', backupUpload.single('backup'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try { res.json(await verifyDump(req.file.path)); }
  finally { fsp.unlink(req.file.path).catch(() => {}); }
});
app.get('/api/backup/files/:name', (req, res) => {
  const f = path.basename(req.params.name);
  if (!BK_NAME.test(f)) return res.status(400).json({ error: 'Invalid file name' });
  res.download(path.join(BACKUP_DIR, f), f, err => { if (err && !res.headersSent) res.status(404).json({ error: 'File not found' }); });
});
app.delete('/api/backup/files/:name', async (req, res) => {
  const f = path.basename(req.params.name);
  if (!BK_NAME.test(f)) return res.status(400).json({ error: 'Invalid file name' });
  await fsp.unlink(path.join(BACKUP_DIR, f)).catch(() => {});
  res.json({ success: true });
});

// ── Header banner (scrolling text in the top bar of every page) ──
const BANNER_DEFAULT = { enabled: false, text: '', color: '#f59e0b', speed: 'normal' };
app.get('/api/banner', async (_req, res) => res.json({ ...BANNER_DEFAULT, ...(await getSetting('banner', {})) }));
app.put('/api/banner', async (req, res) => {
  const b = req.body || {};
  const cfg = {
    enabled: !!b.enabled, text: String(b.text || '').slice(0, 500),
    color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : BANNER_DEFAULT.color,
    speed: ['slow', 'normal', 'fast'].includes(b.speed) ? b.speed : 'normal',
  };
  try {
    await putSetting('banner', cfg);
    await pool.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('admin',$1,'📢',$2)`, [`Header banner ${cfg.enabled ? 'enabled' : 'disabled'}`, req.auth.name]);
    broadcast({ type: 'db_update', table: 'banner', ts: Date.now() });
    res.json(cfg);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════
//  ATTACHMENTS (photos / scans) + QR labels
//  Stored as bytea in PostgreSQL so they ride along with the normal
//  pg_dump backups (nightly + Admin → Backup) — no extra volume needed.
// ═══════════════════════════════════════════════════════════════
const QRCode = require('qrcode');
const ATT_ENTITIES = { asset: 'assets', item: 'items', service: 'service_records', quote: 'quotations', request: 'requests' };
const ATT_MAX_BYTES = 6 * 1024 * 1024;
const ATT_MAX_PER_ENTITY = 30;
function sniffMime(b) {
  if (b.length > 4 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b.length > 8 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'image/png';
  if (b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (b.length > 5 && b.slice(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}
const attUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ATT_MAX_BYTES, files: 10 } });

async function ensureAttachments() {
  await pool.query(`CREATE TABLE IF NOT EXISTS attachments (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    entity_type TEXT NOT NULL,
    entity_id   TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'photo',
    filename    TEXT,
    mime        TEXT NOT NULL,
    size        INTEGER NOT NULL,
    data        BYTEA NOT NULL,
    created_by  TEXT,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments(entity_type, entity_id)`);
  // Remove an entity's attachments when the entity itself is deleted.
  await pool.query(`CREATE OR REPLACE FUNCTION attachments_cleanup() RETURNS trigger AS $$
    BEGIN DELETE FROM attachments WHERE entity_type = TG_ARGV[0] AND entity_id = OLD.id; RETURN OLD; END $$ LANGUAGE plpgsql`);
  for (const [type, table] of Object.entries(ATT_ENTITIES)) {
    await pool.query(`DROP TRIGGER IF EXISTS trg_att_cleanup ON ${table}`);
    await pool.query(`CREATE TRIGGER trg_att_cleanup AFTER DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION attachments_cleanup('${type}')`);
  }
}

// GET /api/attachments?entity_type=&entity_id=  → metadata only (no bytes)
app.get('/api/attachments', async (req, res) => {
  const { entity_type, entity_id } = req.query;
  if (!ATT_ENTITIES[entity_type] || !entity_id) return res.status(400).json({ error: 'entity_type and entity_id required' });
  try {
    const { rows } = await pool.query(
      `SELECT id, entity_type, entity_id, kind, filename, mime, size, created_by, created_at
         FROM attachments WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at`, [entity_type, entity_id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/attachments/summary?entity_type=  → { entity_id: { count, cover } } for list thumbnails
app.get('/api/attachments/summary', async (req, res) => {
  if (!ATT_ENTITIES[req.query.entity_type]) return res.status(400).json({ error: 'invalid entity_type' });
  try {
    const { rows } = await pool.query(
      `SELECT entity_id, COUNT(*)::int AS count,
              (ARRAY_AGG(id ORDER BY (mime LIKE 'image/%') DESC, created_at))[1] AS cover,
              BOOL_OR(mime LIKE 'image/%') AS has_image
         FROM attachments WHERE entity_type=$1 GROUP BY entity_id`, [req.query.entity_type]);
    const out = {};
    rows.forEach(r => { out[r.entity_id] = { count: r.count, cover: r.has_image ? r.cover : null }; });
    res.json(out);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/attachments/:id/file  (auth via header or ?token= so <img> works)
app.get('/api/attachments/:id/file', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT filename, mime, data FROM attachments WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const a = rows[0];
    res.set({ 'Content-Type': a.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400',
              'Content-Disposition': `inline; filename="${(a.filename || 'file').replace(/[^\w.\- ]/g, '_')}"`,
              'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" });
    res.send(a.data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/attachments  multipart: entity_type, entity_id, kind, user_name, files[]
app.post('/api/attachments', (req, res, next) => attUpload.array('files', 10)(req, res, err => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 6 MB)' : err.message });
  next();
}), async (req, res) => {
  const { entity_type, entity_id } = req.body;
  const kind = String(req.body.kind || 'photo').slice(0, 30);
  if (!ATT_ENTITIES[entity_type] || !entity_id) return res.status(400).json({ error: 'entity_type and entity_id required' });
  if (!req.files?.length) return res.status(400).json({ error: 'No files uploaded' });
  const client = await pool.connect();
  try {
    const ex = await client.query(`SELECT 1 FROM ${ATT_ENTITIES[entity_type]} WHERE id=$1`, [entity_id]);
    if (!ex.rows.length) return res.status(404).json({ error: 'Record not found' });
    const cnt = await client.query('SELECT COUNT(*)::int AS n FROM attachments WHERE entity_type=$1 AND entity_id=$2', [entity_type, entity_id]);
    if (cnt.rows[0].n + req.files.length > ATT_MAX_PER_ENTITY) return res.status(400).json({ error: `Max ${ATT_MAX_PER_ENTITY} attachments per record` });
    const who = req.auth?.name || 'System';
    await client.query('BEGIN');
    const saved = [];
    for (const f of req.files) {
      const mime = sniffMime(f.buffer);
      if (!mime) { await client.query('ROLLBACK'); return res.status(400).json({ error: `${f.originalname}: only JPEG, PNG, WebP or PDF allowed` }); }
      const r = await client.query(
        `INSERT INTO attachments(entity_type,entity_id,kind,filename,mime,size,data,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, kind, filename, mime, size`,
        [entity_type, entity_id, kind, Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 200), mime, f.size, f.buffer, who]);
      saved.push(r.rows[0]);
    }
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES($1,$2,'📎',$3)`,
      [entity_type === 'asset' || entity_type === 'service' ? 'asset' : entity_type === 'quote' ? 'quote' : 'stock',
       `${saved.length} attachment(s) added to ${entity_type}`, who]);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'attachments', ts: Date.now() });
    res.status(201).json(saved);
  } catch (e) { try { await client.query('ROLLBACK'); } catch {} res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

app.delete('/api/attachments/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM attachments WHERE id=$1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Not found' });
    broadcast({ type: 'db_update', table: 'attachments', ts: Date.now() });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/qr?text=...  → SVG QR code
app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '');
  if (!text || text.length > 500) return res.status(400).json({ error: 'text required (max 500 chars)' });
  try {
    const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=86400' }).send(svg);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Start ─────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
ensureUserConfig().then(ensureAttachments).then(() => {
  server.listen(PORT, () => {
    console.log(`\n✅  O.S.I.R.I.S  →  http://localhost:${process.env.PUBLIC_PORT || PORT}`);
    console.log(`📡  WebSocket        →  ws://localhost:${process.env.PUBLIC_PORT || PORT}`);
    console.log(`🗄️   PostgreSQL       →  ${process.env.DB_NAME}@${process.env.DB_HOST}\n`);
  });
}).catch(e => { console.error('Failed to init user_config:', e); process.exit(1); });
