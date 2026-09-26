# OPTECH ERP - Deployment Guide

> **Read this together with [`docs/OPS_RUNBOOK.md`](docs/OPS_RUNBOOK.md)** — it is the
> authoritative operations reference (environment variables, security posture, backups,
> first-run checklist). This guide covers only the hosting mechanics.

## Before you deploy: security checklist

1. **Keep this repository private.** The ERP contains business logic and its git
   history must never be public. If you use GitHub/GitLab, use a private repo.
2. **No credentials in the repo, ever.** `data/optech.json`, `logs/`, and
   `.env` are gitignored. Never commit API keys, passwords, or the database.
3. **Change the default admin password immediately.** The server seeds
   `admin` / `1234` on first boot only to guarantee access. The Admin Panel
   shows a red banner until this password is rotated.
4. **Set the production environment variables** (see table below). In
   `NODE_ENV=production` the server refuses to start serving until
   `ALLOWED_HOSTS` is configured (fail-closed Host-header guard).

## Environment variables

| Variable | Required in production | Purpose |
|---|---|---|
| `NODE_ENV` | yes | Set to `production` — enables fail-closed host guard, signed media URLs |
| `ALLOWED_HOSTS` | **yes** | Comma list of hostnames the app answers as (e.g. `erp.example.com`) |
| `TRUST_PROXY` | yes | `loopback` when behind nginx/caddy on the same host |
| `HOST` | recommended | `127.0.0.1` behind a reverse proxy, `0.0.0.0` for direct LAN exposure |
| `MEDIA_SIGN_KEY` | recommended | Stable HMAC key for `/media/wa` + `/api/images/file` signed URLs |
| `CORS_ORIGINS` | optional | Extra browser origins allowed to call the API (same-origin app needs none) |
| `AI_API_KEY` / `AI_ENDPOINT` / `AI_MODEL` | if AI used | LLM configuration (also settable in Admin → AI) |
| `DB_FILE` / `PORT` / `LOG_LEVEL` / `SESSION_TTL_HOURS` | optional | See `.env.example` and the runbook |

## Option A: VPS (recommended for ERP workloads)

Render's free tier sleeps, restarts unpredictably, and has an ephemeral
filesystem — a poor fit for a JSON-file database. A small VPS is preferred:

```bash
# Ubuntu/Debian example
sudo apt update && sudo apt install -y nodejs npm nginx
git clone <your-private-repo> /opt/optech-erp && cd /opt/optech-erp
npm ci --omit=dev

# Run under a process manager (systemd unit, pm2, etc.) with:
#   NODE_ENV=production HOST=127.0.0.1 PORT=3000
#   ALLOWED_HOSTS=erp.example.com TRUST_PROXY=loopback
#   MEDIA_SIGN_KEY=<long-random-hex>

# nginx reverse proxy: terminate TLS, forward real client IPs
#   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
#   proxy_pass http://127.0.0.1:3000;
```

Use a real TLS certificate (Let's Encrypt via certbot). The app sends HSTS.

## Option B: Render.com (acceptable, understand the limits)

1. Push to a **private** GitHub/GitLab repo.
2. Render → New → Web Service → connect the repo.
3. Build command `npm install`, start command `node server/index.js`.
4. Add the environment variables from the table above. Render sets `PORT`
   and terminates TLS; set `TRUST_PROXY` per the runbook (Render proxies are
   not on loopback — use the runbook's guidance for `TRUST_PROXY` values).
5. Attach a **persistent disk** mounted at `/opt/data` and point `DB_FILE`
   there — otherwise every deploy erases the ERP data.

## Post-deploy verification

1. `curl https://your-host/api/health` → `{"ok":true,...,"db":{"ok":true}}`
2. Log in and **rotate the admin password** (Admin Panel → User Management).
3. Confirm the red "default password" banner is gone.
4. Create a backup (Admin → Server Backup) and verify a file appears in the
   data directory with `0600` permissions.
5. Test login rate limiting: 11 wrong passwords in a minute must return 429.
