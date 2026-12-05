-- ═══════════════════════════════════════════════════════════════
--  FFC IT Management Platform — PostgreSQL Schema v3
--  Module 1: Osiris  — IT Consumables
--  Module 2: AssetCare — Asset Service & Maintenance
-- ═══════════════════════════════════════════════════════════════

DROP TABLE IF EXISTS activity         CASCADE;
DROP TABLE IF EXISTS service_records  CASCADE;
DROP TABLE IF EXISTS assets           CASCADE;
DROP TABLE IF EXISTS movements        CASCADE;
DROP TABLE IF EXISTS requests         CASCADE;
DROP TABLE IF EXISTS items            CASCADE;
DROP TABLE IF EXISTS suppliers        CASCADE;
DROP TABLE IF EXISTS software_keys    CASCADE;
DROP TABLE IF EXISTS quotations       CASCADE;
DROP TABLE IF EXISTS quote_approvers  CASCADE;
DROP TABLE IF EXISTS sim_cards              CASCADE;
DROP TABLE IF EXISTS broadband_connections  CASCADE;
DROP TABLE IF EXISTS special_renewals       CASCADE;
DROP TABLE IF EXISTS info_library           CASCADE;
DROP TABLE IF EXISTS sim_library            CASCADE;
DROP TABLE IF EXISTS completed_works        CASCADE;
-- ── SUPPLIERS ──────────────────────────────────────────────────
CREATE TABLE suppliers (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name       TEXT NOT NULL,
  contact    TEXT, email TEXT, phone TEXT, category TEXT,
  lead_days  INTEGER DEFAULT 7,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── ITEMS ──────────────────────────────────────────────────────
CREATE TABLE items (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name        TEXT NOT NULL, sku TEXT, category TEXT NOT NULL,
  qty         INTEGER NOT NULL DEFAULT 0,
  min_qty     INTEGER NOT NULL DEFAULT 0,
  unit        TEXT NOT NULL DEFAULT 'pcs',
  cost        NUMERIC(10,2) DEFAULT 0,
  supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
  notes       TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── STOCK MOVEMENTS ────────────────────────────────────────────
CREATE TABLE movements (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  item_name  TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('in','out','adj')),
  qty        INTEGER NOT NULL,
  ref        TEXT, user_name TEXT NOT NULL, user_role TEXT, notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── STOCK REQUESTS ─────────────────────────────────────────────
CREATE TABLE requests (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  item_id     TEXT REFERENCES items(id) ON DELETE SET NULL,
  item_name   TEXT NOT NULL, qty INTEGER NOT NULL,
  priority    TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  due_date    DATE, notes TEXT, requester TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  resolved_by TEXT, resolved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── ASSETS ─────────────────────────────────────────────────────
CREATE TABLE assets (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name              TEXT NOT NULL,
  asset_tag         TEXT UNIQUE,
  category          TEXT NOT NULL,
  asset_type        TEXT, brand TEXT, model TEXT, serial_no TEXT,
  location          TEXT, department TEXT, assigned_to TEXT,
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','under_maintenance','retired','disposed')),
  purchase_date     DATE, purchase_cost NUMERIC(10,2) DEFAULT 0,
  warranty_expiry   DATE, next_service_date DATE, notes TEXT,
  created_by        TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- ── SERVICE RECORDS ────────────────────────────────────────────
CREATE TABLE service_records (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  asset_id          TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  asset_name        TEXT NOT NULL, asset_tag TEXT,
  service_type      TEXT NOT NULL CHECK (service_type IN (
                      'preventive','corrective','inspection',
                      'upgrade','calibration','repair','other')),
  priority          TEXT NOT NULL DEFAULT 'medium'
                    CHECK (priority IN ('low','medium','high','critical')),
  status            TEXT NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open','in_progress','completed','cancelled')),
  scheduled_date    DATE, started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
  next_service_date DATE,
  technician        TEXT, reported_by TEXT, approved_by TEXT,
  problem_desc      TEXT, work_done TEXT, parts_used TEXT,
  labour_cost       NUMERIC(10,2) DEFAULT 0,
  parts_cost        NUMERIC(10,2) DEFAULT 0,
  total_cost        NUMERIC(10,2) GENERATED ALWAYS AS (labour_cost + parts_cost) STORED,
  downtime_hours    NUMERIC(6,2) DEFAULT 0,
  sla_hours         INTEGER DEFAULT 24,
  sla_breached      BOOLEAN DEFAULT FALSE,
  ref_no            TEXT, notes TEXT, created_by TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- ── SOFTWARE KEYS ──────────────────────────────────────────────
CREATE TABLE software_keys (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  software_name     TEXT NOT NULL,
  version           TEXT,
  license_key       TEXT NOT NULL,
  category          TEXT NOT NULL,
  assigned_machine  TEXT,
  assigned_user     TEXT,
  purchase_date     DATE,
  expiry_date       DATE,
  purchase_loc      TEXT,
  supplier          TEXT,
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'expired', 'revoked')),
  notes             TEXT,
  created_by        TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

-- ── ACTIVITY LOG ───────────────────────────────────────────────
CREATE TABLE activity (
  id         SERIAL PRIMARY KEY,
  module     TEXT DEFAULT 'stock',
  message    TEXT NOT NULL, icon TEXT, user_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── INDEXES ────────────────────────────────────────────────────
CREATE INDEX idx_items_category    ON items(category);
CREATE INDEX idx_movements_item    ON movements(item_id);
CREATE INDEX idx_movements_created ON movements(created_at DESC);
CREATE INDEX idx_requests_status   ON requests(status);
CREATE INDEX idx_assets_category   ON assets(category);
CREATE INDEX idx_assets_status     ON assets(status);
CREATE INDEX idx_service_asset     ON service_records(asset_id);
CREATE INDEX idx_service_status    ON service_records(status);
CREATE INDEX idx_service_created   ON service_records(created_at DESC);
CREATE INDEX idx_software_category ON software_keys(category);
CREATE INDEX idx_software_status   ON software_keys(status);
CREATE INDEX idx_activity_created  ON activity(created_at DESC);
CREATE INDEX idx_activity_module   ON activity(module);

-- ── QUOTATIONS ─────────────────────────────────────────────────
CREATE TABLE quotations (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  quote_number          TEXT NOT NULL,
  supplier              TEXT NOT NULL,
  quote_date            DATE,
  quote_subject         TEXT,
  location              TEXT,
  po_number             TEXT,
  po_created_date       DATE,
  po_status             TEXT DEFAULT 'Pending'
                        CHECK (po_status IN ('Pending', 'Approved', 'Issued', 'Delivered', 'Cancelled')),
  approval_pending_from TEXT,
  approval_position     TEXT,
  approval_branch       TEXT,
  approval_dept         TEXT,
  finance_doc_status    TEXT DEFAULT 'Pending'
                        CHECK (finance_doc_status IN ('Pending', 'Submitted', 'Processed', 'Rejected')),
  supplier_status       TEXT DEFAULT 'Waiting'
                        CHECK (supplier_status IN ('Waiting', 'Not Send', 'Send', 'Rejected', 'Hold')),
  notes                 TEXT,
  created_by            TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_quotations_status  ON quotations(po_status);
CREATE INDEX idx_quotations_created ON quotations(created_at DESC);

-- ── QUOTE APPROVERS ────────────────────────────────────────────
CREATE TABLE quote_approvers (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name       TEXT NOT NULL,
  position   TEXT,
  email      TEXT,
  branch     TEXT,
  department TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_quote_approvers_name ON quote_approvers(name);

-- ── SOFTWARE & APPS ────────────────────────────────────────────
CREATE TABLE software_apps (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name                  TEXT NOT NULL,
  publisher             TEXT,
  category              TEXT,
  website               TEXT,
  notes                 TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_software_apps_name ON software_apps(name);

-- ═══════════════════════════════════════════════════════════════
--  AUTH & USER MANAGEMENT
-- ═══════════════════════════════════════════════════════════════

-- ── USER CONFIG (core auth table) ─────────────────────────────
CREATE TABLE IF NOT EXISTS user_config (
  user_id               TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  role                  TEXT NOT NULL,
  color                 TEXT DEFAULT '#64748b',

  -- ── Authentication ──────────────────────────────────────────
  password              TEXT NOT NULL,
  must_change_password  BOOLEAN NOT NULL DEFAULT TRUE,
  password_changed_at   TIMESTAMPTZ,
  password_history      TEXT[] DEFAULT ARRAY[]::TEXT[],   -- last 5 password hashes

  -- ── Access control ──────────────────────────────────────────
  modules               TEXT[] DEFAULT ARRAY['stock'],
  is_admin              BOOLEAN NOT NULL DEFAULT FALSE,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,

  -- ── Profile ─────────────────────────────────────────────────
  email                 TEXT,
  phone                 TEXT,
  branch                TEXT,
  department            TEXT,
  avatar_color          TEXT DEFAULT '#64748b',

  -- ── Login tracking ──────────────────────────────────────────
  last_login_at         TIMESTAMPTZ,
  last_login_ip         TEXT,
  login_count           INTEGER NOT NULL DEFAULT 0,
  failed_attempts       INTEGER NOT NULL DEFAULT 0,
  locked_until          TIMESTAMPTZ,          -- NULL = not locked
  last_failed_at        TIMESTAMPTZ,

  -- ── Audit ───────────────────────────────────────────────────
  created_by            TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for user_config
CREATE INDEX IF NOT EXISTS idx_uc_role      ON user_config(role);
CREATE INDEX IF NOT EXISTS idx_uc_active    ON user_config(is_active);
CREATE INDEX IF NOT EXISTS idx_uc_email     ON user_config(email);
CREATE INDEX IF NOT EXISTS idx_uc_locked    ON user_config(locked_until);

-- ── USER SESSIONS (login audit trail) ─────────────────────────
CREATE TABLE IF NOT EXISTS user_sessions (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id       TEXT NOT NULL REFERENCES user_config(user_id) ON DELETE CASCADE,
  user_name     TEXT NOT NULL,
  event         TEXT NOT NULL CHECK (event IN (
                  'login','logout','password_change','failed_login',
                  'account_locked','account_unlocked','pw_reset_by_admin'
                )),
  ip_address    TEXT,
  user_agent    TEXT,
  detail        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user    ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_event   ON user_sessions(event);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON user_sessions(created_at DESC);

-- ── USER PERMISSIONS (fine-grained per-module actions) ─────────
CREATE TABLE IF NOT EXISTS user_permissions (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id    TEXT NOT NULL REFERENCES user_config(user_id) ON DELETE CASCADE,
  module     TEXT NOT NULL,
  can_view   BOOLEAN NOT NULL DEFAULT TRUE,
  can_create BOOLEAN NOT NULL DEFAULT TRUE,
  can_edit   BOOLEAN NOT NULL DEFAULT TRUE,
  can_delete BOOLEAN NOT NULL DEFAULT FALSE,
  can_export BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, module)
);
CREATE INDEX IF NOT EXISTS idx_perm_user   ON user_permissions(user_id);
CREATE INDEX IF NOT EXISTS idx_perm_module ON user_permissions(module);

-- ── SEED USERS ────────────────────────────────────────────────
-- NOTE: must_change_password = TRUE for ALL users including Super Admin
--       Super Admin default password: admin@123 (must change on first login)
INSERT INTO user_config (
  user_id, name, role, color, password,
  modules, is_admin, must_change_password,
  email, branch, department, created_by
) VALUES
  ('u0','Super Admin','System Administrator','#ef4444','admin@123',
   ARRAY['stock','asset','key','quote','purchase','telecom','work','task'], TRUE, TRUE,
   NULL, 'Head Office', 'IT', 'system')
ON CONFLICT (user_id) DO NOTHING;

-- ── DEFAULT PERMISSIONS ────────────────────────────────────────
-- Super Admin: full access to all modules
INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_export, can_approve)
SELECT 'u0', m, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE
FROM unnest(ARRAY['stock','asset','key','quote','purchase','telecom','work','task','admin']) AS m
ON CONFLICT (user_id, module) DO NOTHING;

-- ── PURCHASE REQUESTS ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchase_requests (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  pr_number             TEXT NOT NULL,
  request_date          DATE DEFAULT CURRENT_DATE,
  requested_by          TEXT,
  department            TEXT,
  item_description      TEXT NOT NULL,
  category              TEXT,
  quantity              INTEGER DEFAULT 1,
  estimated_cost        NUMERIC(12,2) DEFAULT 0,
  supplier              TEXT,
  priority              TEXT DEFAULT 'Medium',
  status                TEXT DEFAULT 'Draft',
  approved_by           TEXT,
  approval_date         DATE,
  po_number             TEXT,
  expected_delivery     DATE,
  received_date         DATE,
  notes                 TEXT,
  created_by            TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_pr_status ON purchase_requests(status);
CREATE INDEX idx_pr_created ON purchase_requests(created_at DESC);


-- ── WORK ORDERS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS work_orders (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  ref_no            TEXT UNIQUE,               -- auto-generated WO-YYYYMMDD-NNN
  work_description  TEXT NOT NULL,
  assigned_to       TEXT NOT NULL,
  approvals         TEXT,
  permits           TEXT,
  quote_ref         TEXT,
  contact_name      TEXT,
  contact_number    TEXT,
  contact_email     TEXT,
  status            TEXT NOT NULL DEFAULT 'Running'
                    CHECK (status IN ('Running','Suspend','Closed')),
  assigned_date     DATE,
  due_date          DATE,
  schedule_time     TIMESTAMPTZ,
  notes             TEXT,
  created_by        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wo_status  ON work_orders(status);
CREATE INDEX IF NOT EXISTS idx_wo_due     ON work_orders(due_date);
CREATE INDEX IF NOT EXISTS idx_wo_sched   ON work_orders(schedule_time);
CREATE INDEX IF NOT EXISTS idx_wo_created ON work_orders(created_at DESC);

-- ── PROJECTS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS projects (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  project_ref       TEXT UNIQUE,               -- auto-generated PRJ-YYYYMMDD-NNN
  name              TEXT NOT NULL,
  description       TEXT,
  client            TEXT,
  department        TEXT,
  branch            TEXT,
  assigned_to       TEXT,
  priority          TEXT NOT NULL DEFAULT 'medium'
                    CHECK (priority IN ('low','medium','high','critical')),
  status            TEXT NOT NULL DEFAULT 'On Paper'
                    CHECK (status IN ('On Paper','On Going','Completed')),
  start_date        DATE,
  due_date          DATE,
  completed_date    DATE,
  budget            NUMERIC(12,2) DEFAULT 0,
  notes             TEXT,
  created_by        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_proj_status  ON projects(status);
CREATE INDEX IF NOT EXISTS idx_proj_due     ON projects(due_date);
CREATE INDEX IF NOT EXISTS idx_proj_created ON projects(created_at DESC);

CREATE TABLE IF NOT EXISTS project_followups (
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
CREATE INDEX IF NOT EXISTS idx_pfu_project ON project_followups(project_id);
CREATE INDEX IF NOT EXISTS idx_pfu_date    ON project_followups(followup_date);
CREATE INDEX IF NOT EXISTS idx_pfu_done    ON project_followups(is_done);

-- ── SIM CARDS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim_cards (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id       TEXT NOT NULL,
  customer_name     TEXT NOT NULL,
  service_number    TEXT NOT NULL,
  sim_number        TEXT,
  plan              TEXT,
  addon_plans       TEXT,
  employee_name     TEXT,
  employee_id       TEXT,
  branch            TEXT,
  department        TEXT,
  issue_date        DATE,
  sr_number         TEXT,
  qid               TEXT,
  account           TEXT,
  remarks           TEXT,
  status            TEXT DEFAULT 'Active' CHECK (status IN ('Active', 'Parking', 'Terminated', 'Re issue', 'Lost', 'Duplicate')),
  created_by        TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_sim_cards_customer ON sim_cards(customer_id);
CREATE INDEX idx_sim_cards_created ON sim_cards(created_at DESC);

-- ── BROADBAND CONNECTIONS ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS broadband_connections (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  connection_ref    TEXT UNIQUE,               -- auto-generated BC-YYYYMMDD-NNN
  provider          TEXT NOT NULL,
  account_number    TEXT,
  service_number    TEXT,
  connection_type   TEXT NOT NULL DEFAULT 'Fiber'
                    CHECK (connection_type IN ('Fiber','DSL','Cable','Wireless','Leased Line','Other')),
  plan_name         TEXT,
  bandwidth_down    INTEGER DEFAULT 0,         -- Mbps
  bandwidth_up      INTEGER DEFAULT 0,         -- Mbps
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

-- ── TASKS ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tasks (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title        TEXT NOT NULL,
  description  TEXT,
  task_type    TEXT NOT NULL DEFAULT 'daily'
               CHECK (task_type IN ('daily','weekly','monthly')),
  priority     TEXT NOT NULL DEFAULT 'medium'
               CHECK (priority IN ('low','medium','high','critical')),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','in_progress','completed','rejected')),
  assigned_to  TEXT,
  department   TEXT,
  due_date     DATE,
  completed_at TIMESTAMPTZ,
  notes        TEXT,
  remarks      TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tasks_status   ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_type     ON tasks(task_type);
CREATE INDEX IF NOT EXISTS idx_tasks_due      ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_created  ON tasks(created_at DESC);

CREATE TABLE IF NOT EXISTS url_creds (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  url          TEXT NOT NULL,
  website      TEXT,
  company      TEXT,
  server       TEXT,
  link_up_date DATE,
  remarks      TEXT,
  status       TEXT NOT NULL DEFAULT 'Up'
               CHECK (status IN ('Up','Down')),
  created_by   TEXT DEFAULT 'System',
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_urlcreds_status  ON url_creds(status);
CREATE INDEX IF NOT EXISTS idx_urlcreds_created ON url_creds(created_at DESC);

-- ── SUPPORT REMINDERS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS support_reminders (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title       TEXT NOT NULL,
  notes       TEXT,
  remind_at   DATE NOT NULL,
  remind_time TEXT DEFAULT NULL,
  priority    TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  ticket_ref  TEXT,
  assigned_to TEXT,
  is_done     BOOLEAN DEFAULT false,
  created_by  TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_suprem_done    ON support_reminders(is_done);
CREATE INDEX IF NOT EXISTS idx_suprem_remind  ON support_reminders(remind_at);
CREATE INDEX IF NOT EXISTS idx_suprem_created ON support_reminders(created_at DESC);

-- ── APP SETTINGS (global key-value store for template & report configs) ─
CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── MISC ITEMS ──────────────────────────────────────────────────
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

-- ── CARDS ────────────────────────────────────────────────────────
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

-- ── DISMANTLING ITEMS (Archive module) ──────────────────────────
CREATE TABLE IF NOT EXISTS dismantling_items (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  item_name       TEXT NOT NULL,
  category        TEXT DEFAULT 'Hardware',
  description     TEXT,
  condition_state TEXT DEFAULT 'Fair' CHECK (condition_state IN ('Good','Fair','Poor','Scrap')),
  location        TEXT,
  assigned_to     TEXT,
  dismantle_date  DATE,
  reason          TEXT,
  status          TEXT DEFAULT 'Pending' CHECK (status IN ('Pending','In Progress','Completed','Disposed')),
  barcode         TEXT,
  serial_number   TEXT,
  asset_code      TEXT,
  mfd             TEXT,
  notes           TEXT,
  created_by      TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dis_status  ON dismantling_items(status);
CREATE INDEX IF NOT EXISTS idx_dis_created ON dismantling_items(created_at DESC);

-- ── TAPE DRIVES (Archive module) ────────────────────────────────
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

-- ── HARD DISKS (Archive module) ──────────────────────────────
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

-- ── SPECIAL RENEWALS — Vehicle Tracking System GPS ──────────────
CREATE TABLE IF NOT EXISTS special_renewals (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  gps_id                TEXT,
  vehicle               TEXT NOT NULL,
  sim_number            TEXT,
  connection            TEXT,
  department            TEXT,
  number                TEXT,
  reference             TEXT,
  status                TEXT DEFAULT 'Active' CHECK (status IN ('Active','Inactive','Expired')),
  amount                NUMERIC(10,2) DEFAULT 0,
  activated_date        DATE,
  remaining_renewal_date DATE,
  notes                 TEXT,
  created_by            TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sr_vehicle ON special_renewals(vehicle);
CREATE INDEX IF NOT EXISTS idx_sr_status  ON special_renewals(status);
CREATE INDEX IF NOT EXISTS idx_sr_created ON special_renewals(created_at DESC);

-- ── INFO LIBRARY — SIM Numbers & Reference Data ──────────────
CREATE TABLE IF NOT EXISTS info_library (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  item_type             TEXT NOT NULL DEFAULT 'SIM' CHECK (item_type IN ('SIM', 'Device', 'Network', 'Other')),
  sim_number            TEXT,
  provider              TEXT,
  connection_type       TEXT,
  phone_number          TEXT,
  device_assigned       TEXT,
  department            TEXT,
  plan_type             TEXT,
  plan_cost             NUMERIC(10,2) DEFAULT 0,
  activation_date       DATE,
  expiry_date           DATE,
  status                TEXT DEFAULT 'Active' CHECK (status IN ('Active','Inactive','Expired','Suspended')),
  data_limit            TEXT,
  monthly_limit         TEXT,
  notes                 TEXT,
  created_by            TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_il_type    ON info_library(item_type);
CREATE INDEX IF NOT EXISTS idx_il_sim     ON info_library(sim_number);
CREATE INDEX IF NOT EXISTS idx_il_status  ON info_library(status);
CREATE INDEX IF NOT EXISTS idx_il_created ON info_library(created_at DESC);

CREATE TABLE IF NOT EXISTS sim_library (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  service_number    TEXT NOT NULL UNIQUE,
  showroom          TEXT,
  department        TEXT,
  employee          TEXT,
  emp_id            TEXT,
  plan              TEXT,
  operator          TEXT,
  amount            NUMERIC(10,2) DEFAULT 0,
  last_user         TEXT,
  change_date       DATE,
  activated_date    DATE,
  status            TEXT DEFAULT 'Active' CHECK (status IN ('Active','Inactive','Suspended')),
  notes             TEXT,
  created_by        TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sl_service ON sim_library(service_number);
CREATE INDEX IF NOT EXISTS idx_sl_showroom ON sim_library(showroom);
CREATE INDEX IF NOT EXISTS idx_sl_emp ON sim_library(employee);
CREATE INDEX IF NOT EXISTS idx_sl_status ON sim_library(status);
CREATE INDEX IF NOT EXISTS idx_sl_created ON sim_library(created_at DESC);

-- ── COMPLETED WORKS (Info Library) ────────────────────────────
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

-- One row per attached PDF — supports multiple attachments per work record.
-- (completed_works.file_* columns above are legacy/unused now, kept for
-- backward compatibility; the boot migration moves any old single-file
-- data here automatically.)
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

