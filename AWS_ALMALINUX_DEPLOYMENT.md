# FFC IT Management Platform — AlmaLinux (AWS) Deployment Guide

Covers installation, configuration, updates, and backup/restore for this
application (Node.js + Express + PostgreSQL, run via Docker Compose) on an
AWS EC2 instance running AlmaLinux. Written for a 1GB RAM instance
(t3.micro/t2.micro class) — the app and Postgres are already memory-tuned
for that; see `docker-compose.yml` for the budget breakdown.

---

## 1. Prerequisites

- AWS EC2 instance running **AlmaLinux 9** (or 8), minimum 1GB RAM / 1 vCPU / 8GB disk.
- A key pair for SSH access.
- **AWS Security Group** inbound rules:
  | Port | Purpose | Source |
  |------|---------|--------|
  | 22   | SSH | Your IP only |
  | 3000 | App (HTTP) | 0.0.0.0/0, or restrict as needed |
  | 80/443 | If you later add an Nginx reverse proxy + TLS | 0.0.0.0/0 |

  Do **not** open 5432 (Postgres) or 5050 (pgAdmin) in the Security Group —
  both are bound to `127.0.0.1` in `docker-compose.yml` and are not meant
  to be reachable from outside the instance. Use SSH tunneling if you need
  remote DB access (see §7.3).

- The default SSH user on AlmaLinux's official AWS AMI is usually
  `ec2-user` or `almalinux` — check the AMI listing you launched from.
  Examples below use `ec2-user`; substitute as needed.

---

## 2. Installation

### 2.1 Update the OS and install base tools

```bash
sudo dnf update -y
sudo dnf install -y dnf-utils git tar
```

### 2.2 Install Docker Engine + Compose plugin

AlmaLinux doesn't ship Docker in its default repos — add Docker's official
CentOS repo (compatible with AlmaLinux):

```bash
sudo dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin

sudo systemctl enable --now docker
sudo usermod -aG docker $USER
# log out and back in (or `newgrp docker`) for the group change to take effect
```

Verify:

```bash
docker --version
docker compose version
```

### 2.3 Add swap (required on a 1GB instance)

A 1GB instance with no swap risks the OOM killer during traffic spikes or
`npm install`. The repo ships a helper script for this:

```bash
cd /path/to/app
chmod +x setup-swap.sh
./setup-swap.sh
```

This adds a 2GB swap file at `/swapfile`, persists it in `/etc/fstab`, and
sets `vm.swappiness=10` so the kernel prefers RAM over swap until it's
actually needed. Verify with `free -h`.

### 2.4 Configure the firewall

AlmaLinux ships with `firewalld` active by default:

```bash
sudo firewall-cmd --permanent --add-port=3000/tcp
sudo firewall-cmd --reload
sudo firewall-cmd --list-ports        # confirm 3000/tcp is listed
```

(Port 5432/5050 do **not** need firewall rules — they're bound to
localhost only at the Docker level, see §1.)

### 2.5 Get the application onto the server

From your local machine (this repo is not currently a git remote, so use
`rsync` or `scp`):

```bash
rsync -avz --exclude node_modules --exclude '.git' \
  "/path/to/IT_ Works_ Management_2.0/" \
  ec2-user@<server-ip>:/home/ec2-user/itwm-app/
```

Or, if you push this repo to a git remote (GitHub/GitLab/CodeCommit) first:

```bash
git clone <your-repo-url> itwm-app
```

### 2.6 Configure environment variables

Create a `.env` file next to `docker-compose.yml` (there isn't one
checked in by default — the compose file falls back to defaults, but you
should override the passwords for anything beyond local testing):

```bash
cd itwm-app
cat > .env <<'EOF'
DB_PASSWORD=change-me-to-a-strong-password
CORS_ORIGIN=http://your-domain-or-ip:3000
PGADMIN_PASSWORD=change-me-too
EOF
chmod 600 .env
```

| Variable | Used by | Default (if `.env` absent) | Notes |
|---|---|---|---|
| `DB_PASSWORD` | postgres, app | none (required) | Set in `.env` — compose refuses to start without it |
| `CORS_ORIGIN` | app | empty (same-origin only) | Set only if another origin must call the API |
| `SESSION_SECRET` | app | random per start | Set a long random value so logins survive restarts |
| `PGADMIN_PASSWORD` | pgadmin (optional service) | none (required) | Only relevant if you start the `tools` profile |

### 2.7 First run

```bash
docker compose up -d --build
```

This builds the app image, starts Postgres (which auto-runs `schema.sql`
**only because the data volume is empty on first start**), waits for its
healthcheck, then starts the app.

### 2.8 Verify

```bash
docker compose ps                                   # both should show "healthy"
curl http://localhost:3000/api/health
# {"status":"ok","db":"connected","ts":"..."}
```

Open `http://<server-ip>:3000` in a browser. Default login users and
passwords are listed in `README.md`.

---

## 3. Configuration Notes

### 3.1 Change default passwords immediately

- Postgres password via `.env` → `DB_PASSWORD` (§2.6).
- Application user passwords (`admin@123` for all seeded users) — change
  via User Management once logged in as admin.

### 3.2 CORS in production

Once the app is reachable at a real domain, tighten `CORS_ORIGIN` in
`.env` from `*` to that exact origin, then:

```bash
docker compose up -d app
```

### 3.3 Auto-start on reboot

`restart: unless-stopped` on every service means containers come back up
automatically after a reboot **as long as the Docker daemon itself is
enabled**, which `systemctl enable --now docker` (§2.2) already ensures.

### 3.4 Optional: Nginx reverse proxy + TLS

Not included by default (app runs directly on port 3000). If you want a
domain name with HTTPS, install Nginx + Certbot on the host (outside
Docker) and proxy to `localhost:3000` — standard AlmaLinux `dnf install
nginx`, `certbot --nginx` flow. Out of scope for this doc but flagged here
since it changes the Security Group rules (open 80/443, keep 3000
internal-only).

### 3.5 pgAdmin (optional, off by default)

pgAdmin costs ~250-300MB idle RAM, too much to run permanently on a 1GB
host. Start it only when you need to poke at the DB directly:

```bash
docker compose --profile tools up -d pgadmin
# ... do your work, reachable only via SSH tunnel (§7.3) since it's bound to 127.0.0.1 ...
docker compose stop pgadmin
```

---

## 4. Updating the Application

### 4.1 Back up first

**Always back up before updating** — see §5. At minimum:

```bash
docker exec osiris-db pg_dump -U osiris_user osiris > ~/backup_pre_update_$(date +%Y%m%d_%H%M%S).sql
```

### 4.2 Get the new code onto the server

Repeat §2.5 (rsync/scp or `git pull`), overwriting the existing app
directory contents (but **do not** overwrite an existing `.env`).

### 4.3 ⚠️ Schema changes — read before touching `schema.sql`

`schema.sql` starts with `DROP TABLE IF EXISTS ... CASCADE` for every
table. Docker only runs it automatically **once**, when the Postgres data
volume is first created — on an update, the volume already exists, so
`schema.sql` is *not* re-run automatically. Good, because blindly re-running
it against a live database would **drop and recreate every table,
destroying all data**.

If a code update includes schema changes:
1. Diff the new `schema.sql` against the old one to find what changed.
2. Write a small, additive migration (`ALTER TABLE ...`, `CREATE TABLE IF NOT EXISTS ...`) instead of re-running the full file.
3. Apply it manually:
   ```bash
   docker exec -i osiris-db psql -U osiris_user -d osiris < migration.sql
   ```
4. Never run the full `schema.sql` against a database that has data you care about.

### 4.4 Rebuild and restart

```bash
docker compose up -d --build app
```

This only rebuilds/restarts the `app` container — Postgres keeps running
uninterrupted, so there's no DB downtime, just a few seconds of app
downtime while it restarts.

### 4.5 Verify

```bash
docker compose ps
curl http://localhost:3000/api/health
docker compose logs -f app     # watch for startup errors, Ctrl+C to exit
```

### 4.6 Rolling back

If the update misbehaves:

```bash
# restore the previous code (git checkout <previous-commit>, or re-rsync the old copy)
docker compose up -d --build app
# if the update also changed data via a migration, restore from the pre-update backup — see §6
```

---

## 5. Backup

### 5.1 Manual database backup

```bash
docker exec osiris-db pg_dump -U osiris_user osiris > backup_$(date +%Y%m%d).sql
```

### 5.2 Automated daily backup (cron)

```bash
mkdir -p ~/backups
crontab -e
```

Add:

```cron
# Daily DB backup at 2:00 AM, keep last 14 days
0 2 * * * docker exec osiris-db pg_dump -U osiris_user osiris | gzip > /home/ec2-user/backups/osiris_$(date +\%Y\%m\%d).sql.gz
0 3 * * * find /home/ec2-user/backups -name "osiris_*.sql.gz" -mtime +14 -delete
```

### 5.3 Off-host backup to S3 (recommended)

A backup that lives only on the same instance doesn't protect against
instance loss. Since this is AWS, push backups to S3:

```bash
# one-time: install and configure AWS CLI with an IAM role/user that has s3:PutObject on your bucket
sudo dnf install -y awscli
aws configure

# add to the cron job above, after the gzip step:
aws s3 cp /home/ec2-user/backups/osiris_$(date +\%Y\%m\%d).sql.gz s3://your-backup-bucket/itwm/
```

Prefer attaching an **IAM instance role** with S3 write access over
storing access keys on the box.

### 5.4 What else to back up

The database dump does **not** include:
- `.env` (passwords, config) — back up separately, store securely (it's not in git).
- `public/` — only if you've made ad-hoc edits outside of normal deploys; otherwise it comes from the code repo/rsync source.
- `schema.sql` and the rest of the app code — should already be under version control or reproducible from your deploy source.

### 5.5 Full volume backup (alternative to pg_dump)

Useful for exact byte-for-byte snapshots (e.g. before a risky Postgres
version upgrade):

```bash
docker compose stop postgres
docker run --rm -v osiris_postgres_data:/data -v ~/backups:/backup \
  alpine tar czf /backup/postgres_volume_$(date +%Y%m%d).tar.gz -C /data .
docker compose start postgres
```

This requires a brief DB outage (`stop`/`start`), unlike `pg_dump` which
runs against the live database.

---

## 6. Restore

### 6.1 Restore from a `pg_dump` file

```bash
# stop the app so nothing writes to the DB mid-restore
docker compose stop app

# drop and recreate the schema, then restore
docker exec -i osiris-db psql -U osiris_user -d osiris -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker exec -i osiris-db psql -U osiris_user -d osiris < backup_20260701.sql
# or, for a .sql.gz:
gunzip -c backup_20260701.sql.gz | docker exec -i osiris-db psql -U osiris_user -d osiris

docker compose start app
curl http://localhost:3000/api/health
```

### 6.2 Restore from a full volume backup

```bash
docker compose down
docker volume rm osiris_postgres_data
docker volume create osiris_postgres_data
docker run --rm -v osiris_postgres_data:/data -v ~/backups:/backup \
  alpine sh -c "cd /data && tar xzf /backup/postgres_volume_20260701.tar.gz"
docker compose up -d
```

### 6.3 Disaster recovery on a brand-new instance

1. Launch a new AlmaLinux EC2 instance, repeat §2.1–2.6 (install Docker, swap, firewall, get app code, `.env`).
2. **Before first `docker compose up`**, pull the latest backup from S3:
   ```bash
   aws s3 cp s3://your-backup-bucket/itwm/osiris_latest.sql.gz .
   ```
3. Start only Postgres first: `docker compose up -d postgres` — this runs `schema.sql` fresh since the volume is new.
4. Restore the dump into it (§6.1, skipping the `docker compose stop app` since app isn't up yet).
5. Start the app: `docker compose up -d app`.
6. Update DNS/Elastic IP to point at the new instance.

---

## 7. Monitoring & Troubleshooting

### 7.1 Everyday commands

```bash
docker compose ps                    # status + health of all containers
docker compose logs -f app           # tail app logs
docker compose logs -f postgres      # tail DB logs
docker stats                         # live CPU/RAM per container
free -h                              # host memory + swap usage
```

### 7.2 Common issues

| Symptom | Likely cause | Fix |
|---|---|---|
| `app` container keeps restarting | Postgres not ready yet, or wrong `DB_PASSWORD` | `docker compose logs app`; confirm `.env` matches what Postgres was initialized with |
| Host becomes unresponsive under load | No swap on a 1GB instance | Run `setup-swap.sh` (§2.3) |
| `docker compose up` fails with "port already in use" | Another process on 3000/5432 | `sudo ss -tlnp \| grep -E '3000\|5432'` to find it |
| Health check failing but container "Up" | App started but DB query failing | `curl -v http://localhost:3000/api/health` for the actual error message |
| Changed `DB_PASSWORD` in `.env` but app still can't connect | Postgres volume already has the *old* password baked in — env var only applies on first volume init | Either revert `.env`, or change the password inside Postgres directly: `docker exec -it osiris-db psql -U osiris_user -c "ALTER USER osiris_user PASSWORD 'new-pass';"` then update `.env` to match |

### 7.3 SSH tunnel for direct DB access (instead of opening 5432 publicly)

From your local machine:

```bash
ssh -L 5432:localhost:5432 ec2-user@<server-ip>
# now connect any local Postgres client to localhost:5432
```

---

## 8. Quick Reference

```bash
# Install
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo systemctl enable --now docker
./setup-swap.sh
docker compose up -d --build

# Update
docker exec osiris-db pg_dump -U osiris_user osiris > backup_pre_update.sql
# ... sync new code, review schema.sql diff for migrations ...
docker compose up -d --build app

# Backup
docker exec osiris-db pg_dump -U osiris_user osiris | gzip > backup_$(date +%Y%m%d).sql.gz

# Restore
gunzip -c backup_20260701.sql.gz | docker exec -i osiris-db psql -U osiris_user -d osiris

# Status
docker compose ps
curl http://localhost:3000/api/health
```
