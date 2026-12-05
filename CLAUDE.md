# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Quick Start

```bash
# Install dependencies (if not using Docker)
npm install

# Local development (requires PostgreSQL running)
npm run dev          # Runs server.js with hot-reload via nodemon

# Docker deployment (recommended for production)
docker compose up -d --build

# Stop services
docker compose down
```

## Architecture Overview

This is a single-server Express.js application serving a multi-module IT management platform. All backend logic is in `server.js` (currently ~1200 lines) and all frontend code is in the `public/` directory. The architecture is modular only at the conceptual level—there's no code separation between modules yet.

### Core Stack
- **Backend**: Node.js + Express + PostgreSQL (with pg driver)
- **Frontend**: Vanilla HTML/CSS/JavaScript (no build step)
- **Real-time**: WebSocket (ws library) for broadcasting DB changes
- **Security**: bcryptjs for password hashing (though auth is currently minimal)
- **DevOps**: Docker + Docker Compose for containerization

### Modules (Logical Organization)
1. **Osiris** — IT Consumables: suppliers, items, stock movements, requests/approvals
2. **AssetCare** — Asset Register: asset tracking, service records with SLA tracking
3. **KeyVault** — Software & Keys: app/key licensing management
4. **Quotations** — RFQ/quote workflow with multi-level approvals
5. **Telecom & Renewals** — SIM cards, broadband connections, software renewals

### Key Architectural Patterns

**Transactions for Data Integrity**: Operations that modify multiple tables use explicit transactions:
```javascript
const client = await pool.connect();
try {
  await client.query('BEGIN');
  // ...multiple operations...
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
} finally {
  client.release();
}
```
Always use transactions when:
- Creating an item also creates its initial movement
- Recording a movement requires updating item qty AND creating a movement record
- Service records need to update asset status

**WebSocket Broadcasting**: Every data-modifying endpoint broadcasts a message to all connected clients:
```javascript
broadcast({ type: 'db_update', table: 'items', ts: Date.now() });
```
This triggers the frontend to refresh that table. The frontend listens for these events in `shared.js`.

**Activity Logging**: Every action (create/update/delete) logs to the `activity` table with a user name and icon:
```javascript
await pool.query("INSERT INTO activity(module,message,icon,user_name) VALUES($1,$2,$3,$4)",
  ['stock', 'Item added: Widget', '📦', 'Faisal']);
```

**Row-Level Locking for Concurrency**: When multiple concurrent requests might modify the same item, use `FOR UPDATE`:
```javascript
const { rows } = await client.query('SELECT * FROM items WHERE id=$1 FOR UPDATE', [item_id]);
// Now safe to modify item.qty knowing no other transaction has it locked
```

## Database Schema

- **Schema file**: `schema.sql` — run automatically on first Docker container start
- **Version**: v3 (see schema.sql header)
- **Key tables**: `suppliers`, `items`, `movements`, `requests`, `assets`, `service_records`, `activity`, `software_apps`, `software_keys`, `quotations`, `sim_cards`, `broadband_connections`, `special_renewals`, `info_library`, `sim_library`
- **UUIDs**: All primary keys are text UUIDs (PostgreSQL's `gen_random_uuid()`)
- **Timestamps**: All tables have `created_at` and most have `updated_at`

## Frontend Structure

All frontend code is in `public/`:
- `index.html` — Entry point (6KB); loads all modules
- `dashboard.html`, `inventory.html`, `assets.html`, etc. — Module-specific UI (40–70KB each)
- `shared.js` — Shared logic (632KB): API calls, WebSocket listener, modal dialogs, data tables, routing
- `shared.css` — Styling for all modules (26KB)

**Frontend Pattern**: 
- Single page with module switching via `window.location.hash`
- `shared.js` provides `api` object with methods like `api.getItems()`, `api.createAsset()`
- WebSocket listener in `shared.js` auto-refreshes tables when data changes
- All module UI is loaded upfront and shown/hidden by hash change

## API Endpoints

All endpoints are REST over HTTP. Responses are JSON. WebSocket is separate (`/` upgrades to WS).

### Osiris
- `GET /api/items` — List all items with supplier names joined
- `POST /api/items` — Create item; transaction creates item + initial movement if qty > 0
- `PUT /api/items/:id` — Update item fields; if qty changed, creates adjustment movement
- `DELETE /api/items/:id` — Delete item; cascades to movements, requests
- `PATCH /api/items/:id/qty` — Quick qty adjust: delta-based (e.g., `delta: +5` or `-3`)
- `GET /api/movements` — List all movements; filter by `?type=in|out|adj`
- `POST /api/movements` — Record movement; updates item qty, checks stock availability
- `GET /api/requests` — List all requests; filter by `?status=pending|approved|rejected|all`
- `POST /api/requests` — Submit request for approval
- `PATCH /api/requests/:id/status` — Approve or reject request (status must be 'approved' or 'rejected')
- `GET /api/suppliers` — List suppliers
- `POST /api/suppliers`, `PUT /api/suppliers/:id`, `DELETE /api/suppliers/:id`

### AssetCare
- `GET /api/assets` — List all assets
- `POST /api/assets`, `PUT /api/assets/:id`, `DELETE /api/assets/:id`
- `GET /api/service-records` — List service records; filter by `?asset_id=X&status=open|in_progress|completed|all`
- `POST /api/service-records` — Create service record; calculates SLA breach and updates asset status
- `PUT /api/service-records/:id` — Update service record

### KeyVault, Quotations, Telecom (Abbreviated)
- `GET /api/software-apps`, `POST`, `PUT`, `DELETE` — Software app registry
- `GET /api/software-keys`, `POST`, `PUT`, `DELETE` — License key tracking
- `GET /api/quotations`, `POST`, `PUT`, `PATCH /api/quotations/:id/status`
- `GET /api/sim-cards`, `GET /api/broadband-connections`, etc.

### Shared
- `GET /api/activity` — Activity log; used by dashboard
- `GET /api/health` — DB connectivity check

## Development Commands

```bash
# Local development (requires DB)
npm run dev

# Production server (single process)
npm start

# Run tests (if added later)
npm test
```

## Common Modifications

### Adding a New Endpoint
1. Open `server.js`
2. Find the relevant module section (MODULE 1, 2, 3, etc.)
3. Add your route handler after the related endpoints
4. Use transactions if modifying multiple tables
5. Always add an activity log entry
6. Broadcast `{ type: 'db_update', table: 'your_table', ts: Date.now() }`

Example:
```javascript
app.post('/api/items/:id/archive', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'UPDATE items SET archived=true WHERE id=$1 RETURNING *',
      [req.params.id]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    await client.query(`INSERT INTO activity(module,message,icon,user_name) VALUES('stock',$1,'📦',$2)`,
      ['Item archived: ' + rows[0].name, req.body.user_name||'System']);
    await client.query('COMMIT');
    broadcast({ type: 'db_update', table: 'items', ts: Date.now() });
    res.json(rows[0]);
  } catch (e) { await client.query('ROLLBACK'); res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});
```

### Adding a Frontend Feature
1. Open the relevant module HTML (e.g., `inventory.html`)
2. Add UI elements (buttons, forms)
3. In `shared.js`, add/update `api.methodName()` to call your endpoint
4. In the module's event listeners, wire buttons to `api.methodName()`
5. Listen for WebSocket updates to refresh the table

### Adding a Database Table
1. Add `DROP TABLE IF EXISTS new_table CASCADE;` and table creation to `schema.sql`
2. Add endpoints to `server.js`
3. Add API methods to `shared.js`
4. Add UI in the relevant module HTML

### Updating TypeScript / Linting (Future)
Currently there's no TypeScript or linter. If you add them, they will run via hooks in `settings.json`.

## Environment & Deployment

### Local (Non-Docker)
Requires PostgreSQL running on localhost:5432. Create a `.env` file:
```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=osiris
DB_USER=osiris_user
DB_PASSWORD=your_password
CORS_ORIGIN=*
```

### Docker (Recommended)
Uses `docker-compose.yml` which orchestrates:
- **app** (Node.js): port 3000
- **osiris-db** (PostgreSQL): port 5432
- **pgadmin** (optional): port 5050

Environment variables are in `.env` (passwords/DB creds). Schema auto-runs on first start.

## Important Notes

- **Single File Backend**: `server.js` is 1200+ lines. For major new modules, consider refactoring into route files (e.g., `routes/osiris.js`) and a middleware layer.
- **Frontend Not Built**: No webpack/vite. JS and CSS are served as-is. Minify manually if size becomes an issue.
- **Auth**: `/api/login` returns a signed 12h bearer token (HMAC, `SESSION_SECRET`). A middleware in `server.js` requires it on every `/api/*` route except `/api/health` and `/api/login`; `shared.js` attaches it to all fetches. Admin-only: user create/delete/unlock, backup, restore. Non-admins may only change their own password. Per-module permissions are enforced in the UI only. Secrets live in `.env` (compose refuses to start without `DB_PASSWORD`). Nightly backups go to `./backups`; optional HTTPS via `docker compose --profile https up -d` (port 8339).
- **Attachments & QR labels**: `attachments` table (bytea, so photos are covered by the normal pg_dump backups). Routes: `GET/POST /api/attachments`, `GET /api/attachments/summary`, `GET /api/attachments/:id/file` (accepts `?token=` for `<img>`), `DELETE /api/attachments/:id`, `GET /api/qr?text=` (SVG). Entity types: asset, item, service, quote, request. The table is created by `ensureAttachments()` at startup (not schema.sql); delete-triggers remove orphans. Frontend: `public/attachments.js` (loaded after `shared.js` on every module page) wraps `oM/cM/api/loadAll/rAssets/rInv/view*` to add the upload widget, list thumbnails, QR labels and `#qr=asset:<id>` deep links. Images are resized client-side to 1600px JPEG; limit 6 MB, 30 files per record.
- **WebSocket Broadcasts All Tables**: Currently broadcasts only table name, not specific record changes. The frontend fetches the whole table. Scale limitations apply if table grows very large.
- **Decimal Precision**: Costs use `NUMERIC(10,2)`. Ensure all money values use `.toFixed(2)`.

- **Theme, Docs, Backup & Banner**: `public/theme.js` adds the dark/light toggle (`osiris_theme` in localStorage, `html[data-theme="light"]` overrides in shared.css) and a Documentation button linking to `public/docs.html`. `docs.html` is generated: edit `USER_GUIDE.md` (and the screenshot map in `tools/build_docs.py`), then run `python3 tools/build_docs.py` (needs `markdown`, `pillow`). Screenshots live in `public/docs/img/`. Admin → Backup & Restore also holds Periodic Backup (server scheduler, `/data/backups`, verification), and the scrolling Header Banner (`public/banner.js`, `/api/banner`).
