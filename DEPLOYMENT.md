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

## Content-Security-Policy (CSP)

The server sends one CSP header for every response, configured in
`server/index.js` (helmet). Current directives and why they are what they are:

| Directive | Value | Why |
|---|---|---|
| `default-src` | `'self'` | The SPA is served same-origin; blocks unexpected sources. |
| `script-src` | `'self' 'unsafe-inline' 'wasm-unsafe-eval'` + `cdn.jsdelivr.net`, `cdnjs.cloudflare.com` | Inline `onclick` handlers and small inline scripts are used throughout; the CDN entries are legacy allowlisting (the app vendors its chart/QR libs locally under `public/js/vendor/`), kept only as defense for stray references. `'wasm-unsafe-eval'` lets WebAssembly compile for the local OCR engine (tesseract.js) — it does **not** permit JavaScript `eval`. |
| `script-src-attr` | `'unsafe-inline'` | Helmet 8 otherwise blocks the inline `onclick=` attributes the whole UI relies on. |
| `style-src` / `font-src` | `'self' 'unsafe-inline'` + `fonts.googleapis.com` / `'self'` + `fonts.gstatic.com` + `data:` | Inline styles + Google Fonts stylesheet + embedded font data URLs. |
| `img-src` | `'self' data: blob: *` | Product images can point at arbitrary hosts (supplier sites, WooCommerce media). |
| `worker-src` | `'self' blob:` | The AI agent's local OCR fallback runs tesseract.js in a blob: worker (Chrome refuses cross-origin workers). |
| `connect-src` | `'self'` + the configured AI endpoint origin + `cdn.jsdelivr.net`, `tessdata.projectnaptha.com` | API is same-origin; only the AI provider is called cross-origin. The two extra origins are the OCR engine's core and English language data (loaded inside the blob: worker). Never a wildcard. |
| `object-src`, `base-uri` | `'none'` / `'self'` | Blocks plugin embedding and `<base>` hijack. |
| `upgrade-insecure-requests` | **not sent** (explicitly disabled) | Helmet's default silently rewrites every `http://` subresource to `https://` — fatal on plain-HTTP LAN deployments (`http://mac:3000/css/x.css` → browser tries HTTPS → connection fails → unstyled, scriptless page). Re-enable ONLY when TLS actually terminates in front of the app. |
| `frame-ancestors` | `'none'` — **except `/print/*` pages: `'self'`** | See below. |

### Why `/print/*` pages are framed with `frame-ancestors 'self'`

Every document module (invoices, quotations, cash receipts, purchase orders,
dispatch notes) prints through a **hidden same-origin iframe**: the save-and-print
flow stores the record in a `print*Data` localStorage key, then injects an iframe
whose `src` is `print/<Template>.html?id=…&print=true`; when it loads, the parent
calls `iframe.contentWindow.print()` and that is what opens the print dialog.

With helmet's blanket `frame-ancestors 'none'`, the browser **refused to frame
those template pages at all** — the iframe never loaded, the print dialog never
opened, and the button appeared dead ("Print & Save لا يعمل"). The fix relaxes
the directive *only* for `/print/*` responses (`server/index.js`, middleware right
after the helmet block):

- `/print/*` → `frame-ancestors 'self'`: the app's own origin may frame its own
  print templates. Foreign origins still cannot (it is `'self'`, not `*`).
- every other response → `frame-ancestors 'none'`: anti-clickjacking protection
  for the app shell and API is unchanged.

**Do not revert this to `'none'` globally** — printing breaks silently again
(the failure is just a console CSP error, no user-visible message).

Regression tests pin both sides: `tests/security-headers.test.js` asserts the app
shell still sends `frame-ancestors 'none'`, and `tests/print-iframe-csp.test.js`
asserts `/print/*` pages send `frame-ancestors 'self'` (and keep `object-src
'none'`). `npm test` fails if either drifts.

**If you front the app with nginx/caddy:** do not add a second CSP header at the
proxy. Browsers intersect multiple CSP headers (most restrictive wins), so a
proxy-level `frame-ancestors 'none'` would re-break printing even with the
server's exception in place. Set CSP in exactly one place.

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
