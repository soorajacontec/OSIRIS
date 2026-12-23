<div align="center">

# 👁️ O.S.I.R.I.S

### Operations Support · Incident Resolution · Information System

**One self-hosted platform for IT consumables, assets, licences, quotations, telecom, work orders, support and more.**

![Node](https://img.shields.io/badge/Node.js-20+-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white)
![No build step](https://img.shields.io/badge/Frontend-vanilla%20JS-F7DF1E?logo=javascript&logoColor=black)

<br>

<img src="public/docs/img/master-dashboard.webp" alt="O.S.I.R.I.S Master Dashboard" width="900">

</div>

---

## ✨ Highlights

| | |
|---|---|
| 🧩 **15 modules** | Consumables, assets, licences, quotes, purchasing, telecom, work orders, devices, renewals, library, support, tasks, archive, projects |
| ⚡ **Live updates** | WebSocket broadcasts refresh every open screen when data changes |
| 📷 **Photos & QR labels** | Attach photos/PDFs to records; print scannable asset & item labels |
| 💾 **Backup & verify** | One-click full backup, scheduled backups with retention, SHA-256 + restore-readiness verification |
| 📢 **Header banner** | Admin-set scrolling announcement across every page |
| 🌗 **Dark / light mode** | Remembered per browser, glow-style icons, collapsible sidebar |
| 📚 **Built-in docs** | Illustrated user guide at `/docs.html` (~84 screenshots, searchable) |
| 🔐 **Secure by default** | Signed 12-hour tokens, bcrypt, admin-only user/backup/restore, rate limiting, Helmet |
| 🐳 **Light footprint** | Runs on a 1 GB VM; no front-end build step |

## 🖼️ Screenshots

<table>
<tr>
<td><img src="public/docs/img/stock-inventory.webp" alt="Inventory"><br><sub><b>Inventory</b></sub></td>
<td><img src="public/docs/img/asset-assets.webp" alt="Asset register"><br><sub><b>Asset register</b></sub></td>
</tr>
<tr>
<td><img src="public/docs/img/project-kanban.webp" alt="Projects kanban"><br><sub><b>Projects Kanban</b></sub></td>
<td><img src="public/docs/img/admin-backup.webp" alt="Backup & restore"><br><sub><b>Backup, schedule & verification</b></sub></td>
</tr>
<tr>
<td><img src="public/docs/img/feature-light.webp" alt="Light mode"><br><sub><b>Light mode</b></sub></td>
<td><img src="public/docs/img/feature-qr.webp" alt="QR label"><br><sub><b>QR labels</b></sub></td>
</tr>
</table>

> Screenshots use fictional demo data.

## 🧱 Modules

| | Module | What it does |
|---|---|---|
| 📦 | **Osiris** | IT consumables: items, stock movements, requests & approvals, suppliers |
| 🖥️ | **AssetCare** | Asset register, service records with SLA tracking, handover |
| 🔑 | **KeyVault** | Software, licence keys, URLs & credentials |
| 🧾 | **Quotations** | RFQ / quote workflow with multi-level approval |
| 🛒 | **Purchase** | Purchase requests, follow-up, card purchases |
| 📡 | **Telecom** | SIM cards and broadband connections |
| 🛠️ | **Work Management** | Work orders, permits, follow-up |
| 💻 | **Devices** | Device inventory, monitoring, remote access |
| 🗓️ | **Renewals** | Pending / not-renewing renewals, special renewals |
| 📚 | **Info Library** | SIM and works reference libraries |
| 🎧 | **Support** | Tickets and reminders |
| ✅ | **Task Management** | Daily / weekly / monthly scheduler |
| 🗄️ | **Archive** | Dismantled items, tape drives, hard disks, misc |
| 🚀 | **Projects** | Kanban board: On Paper → On Going → Completed |
| 🛡️ | **Administration** | Users & permissions, bulk upload, activity log, dashboard UI, templates, logo, backup & restore |

Full walkthroughs: [`USER_GUIDE.md`](USER_GUIDE.md) or the in-app **Documentation** button.

## 🚀 Quick start

```bash
git clone https://github.com/soorajacontec/OSIRIS && cd osiris

cp .env.example .env          # then set DB_PASSWORD, PGADMIN_PASSWORD, SESSION_SECRET
docker compose up -d --build

# open http://localhost:8338
```

**First login:** user `u0` (Super Admin), password `admin@123`. You are forced to change it immediately — do so before exposing the server to anyone.

Optional HTTPS (Caddy, port 8339): `docker compose --profile https up -d`

### Without Docker

Requires Node 20+ and PostgreSQL 16.

```bash
npm install
psql -f schema.sql             # create tables
cp .env.example .env           # set DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD
npm run dev
```

## 🪟 Windows (one-click, runs in your browser)

A self-contained launcher packages the whole stack for **Windows 10 (2004+) / 11** using Docker Desktop (WSL 2). Users only need a web browser.

```powershell
# from the windows\ folder, with OSIRIS.exe next to install.ps1 (or in dist\)
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

`install.ps1` installs Docker Desktop via winget if missing, copies `OSIRIS.exe` to `%LOCALAPPDATA%\OSIRIS`, builds and starts the containers, creates a desktop shortcut and opens <http://localhost:8338>. Secrets are generated on first run.

| Command | Action |
|---|---|
| `OSIRIS.exe` | start and open the browser |
| `OSIRIS.exe stop` / `restart` / `status` / `logs` | manage the stack |
| `OSIRIS.exe backup` | database dump to `%LOCALAPPDATA%\OSIRIS\backups` |
| `OSIRIS.exe lan on\|off` | allow / forbid access from other PCs |
| `OSIRIS.exe uninstall [--purge]` | remove containers (and optionally data) |

- **Build the exe yourself** (needs only Docker, on Linux/macOS/WSL): `./windows/build.sh` → `windows/dist/OSIRIS.exe`. The binary is not committed; attach it to a GitHub Release.
- **Full guide (installation, configuration, maintenance, troubleshooting):** [`windows/docs/OSIRIS_Windows_Guide.pdf`](windows/docs/OSIRIS_Windows_Guide.pdf)
- The exe is unsigned, so Windows SmartScreen will warn on first launch.

## 🐧🍎 Linux packages (.deb / .rpm) and macOS (.dmg)

Built by `./packaging/build.sh [deb] [rpm] [dmg]` into `packaging/dist/` (needs `dpkg-deb`, `rpmbuild`, `genisoimage`). Binaries are not committed; attach them to a GitHub Release. All three run the same Docker stack and need Docker with the Compose v2 plugin.

| Platform | Install | Start |
|---|---|---|
| Debian / Ubuntu | `sudo apt install ./osiris_3.2.0_all.deb` | `sudo osiris start` |
| Fedora / RHEL / openSUSE | `sudo dnf install ./osiris-3.2.0-1.noarch.rpm` | `sudo osiris start` |
| macOS 11+ | open `OSIRIS-3.2.0.dmg`, drag **OSIRIS.app** to Applications, right-click → Open (unsigned) | launching the app starts Docker, the stack and the browser |

Linux installs to `/opt/osiris`, keeps secrets and backups in `/var/lib/osiris`, and enables an `osiris.service` systemd unit so the stack returns at boot. `osiris help` lists `stop`, `status`, `logs`, `backup`, `lan on|off`, `purge`. On macOS, data lives in `~/Library/Application Support/OSIRIS`.

## 🏗️ Architecture

```
Browser (vanilla JS, no build) ──REST + WebSocket──▶ Express (server.js) ──▶ PostgreSQL
     public/*.html, shared.js                         auth · attachments · QR · backups
```

- **Backend:** single `server.js` (Express, `pg`, `ws`, `bcryptjs`, `multer`, `qrcode`)
- **Frontend:** one HTML page per module plus `shared.js` / `shared.css`; small extension scripts (`attachments.js`, `banner.js`, `sidebar.js`, `theme.js`, `about.js`)
- **Data integrity:** transactions and row-level locking for stock movements and service records
- **Backups:** `pg_dump` snapshots in a Docker volume; nightly + configurable periodic backups with verification

- **Windows packaging:** `windows/` holds the Go launcher source, a desktop-tuned compose file, `install.ps1` and the PDF guide

See [`CLAUDE.md`](CLAUDE.md) for developer notes and [`AWS_ALMALINUX_DEPLOYMENT.md`](AWS_ALMALINUX_DEPLOYMENT.md) for cloud deployment.

## 🔄 Regenerating the documentation

```bash
pip install markdown pillow
python3 tools/build_docs.py     # USER_GUIDE.md + public/docs/img → public/docs.html
```

## 🔒 Security notes

- Never commit `.env` (it is git-ignored). Use `.env.example` as the template.
- Change the default Super Admin password on first login.
- Per-module permissions are enforced in the UI; the API requires a valid token and restricts users, backup and restore to admins.
- Automatic backups live on the same server — download copies regularly and store them elsewhere.

## 👤 Author

Created by **SSK BLUM** · soorajsknairqa@gmail.com

## 📄 License

Proprietary — all rights reserved (see [`LICENSE`](LICENSE)). Swap in an open-source licence if you want others to reuse it.
