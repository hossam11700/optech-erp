# OPTECH ERP — Operations Runbook

Operational reference for the remediated server (security/reliability/XSS work,
commits `815d158`, `9efe331`, `c202c65`, plus the automated test suite).

## Starting and stopping

```bash
npm install          # install committed dependencies
npm start            # node server/index.js
npm run dev          # nodemon (watch)
npm test             # run the automated suite (node --test)
```

Environment variables (see `server/config.js` and `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP listen port |
| `HOST` | `0.0.0.0` | Listen address (`127.0.0.1` behind a reverse proxy) |
| `DB_FILE` | `data/optech.json` | JSON data file (can point elsewhere) |
| `NODE_ENV` | `development` | `production` enables fail-closed host/media guards |
| `LOG_LEVEL` | `info` | `error`/`warn`/`info`/`debug` |
| `SESSION_TTL_HOURS` | `24` | Session lifetime |
| `SESSION_MAX_PER_USER` | `5` | Max live sessions per user (oldest evicted) |
| `SESSION_MAX_TOTAL` | `2000` | Global live-session cap (LRU, oldest first) |
| `AUDIT_LOG_FILE` | `logs/audit.log` | Tamper-evident audit trail (append-only) |
| `AUDIT_MAX_BYTES` | *(reserved)* | Documented override for the audit-log rotation cap — **not wired yet**: rotation is fixed at 25 MiB in `server/lib/audit.js` |
| `AI_ENDPOINT` / `AI_API_KEY` / `AI_MODEL` | OpenRouter defaults | LLM config (also settable in Admin → AI) |
| `DATA_LIMIT` | `50mb` | JSON body size cap |
| `TRUST_PROXY` | `loopback` | Express trust-proxy value (see Production section) |
| `ALLOWED_HOSTS` | *(empty)* | Required in production; Host-header allowlist |
| `CORS_ORIGINS` | *(empty)* | Extra browser origins allowed to call the API (same-origin SPA needs none) |
| `MEDIA_SIGN_KEY` | *(empty)* | HMAC key for `/media/wa` signed URLs |
| `MEDIA_SIGN_TTL_HOURS` | `24` | Signed-media URL validity window |
| `MEDIA_KEY_FILE` | `data/.media-key` | Auto-generated key file (0600) when `MEDIA_SIGN_KEY` empty |

Serve over TLS in production (HTTPS/CDN/process manager). `helmet` sends
`Strict-Transport-Security`, which browsers only honour on HTTPS.

## Production deployment

Expected environment (export in the process manager / systemd unit):

```bash
NODE_ENV=production
HOST=127.0.0.1            # app behind nginx/caddy/systemd-socket
TRUST_PROXY=loopback      # trust only proxies on 127.0.0.1 (accepts:
                          #   true | false | <hops-max-10> | loopback |
                          #   linklocal | uniquelocal | comma list)
ALLOWED_HOSTS=erp.example.com,erp.internal,localhost
MEDIA_SIGN_KEY=<long-random-hex>   # stable across instances/restarts
LOG_LEVEL=info
```

- **Host-header guard (fail closed):** with `NODE_ENV=production` and
  `ALLOWED_HOSTS` set, any request whose `Host` header is not in the list gets
  `403`. In development the guard is off. Settings are validated at boot;
  invalid `TRUST_PROXY` values warn and fall back to `false`.
- **WhatsApp media (`/media/wa`) + ERP images (`/api/images/file`):** in
  production every media URL returned by the API carries a time-limited HMAC
  `?sig=` (SHA-256 of path + timestamp). Direct unsigned requests get `403`;
  signatures rotate (default 24h). Keep `MEDIA_SIGN_KEY` stable so signatures
  survive restarts — otherwise set a `MEDIA_KEY_FILE` and let the server
  persist an auto-generated key (0600) at first boot.
- **RBAC (server-side):** writes and deletes through `POST/DELETE
  /api/db/:col` require the collection's module permission (shared map in
  `server/lib/collection-perms.js`); admins bypass, managers are write-any,
  plain `user` roles are limited to their granted modules regardless of what
  the UI shows. The AI agent tools (`add_*`, `delete_record`, `export_data`,
  `/api/ai/agent/confirm`) enforce the same permissions.
- **CORS:** no wildcard. Cross-origin browser access requires the origin to be
  listed in `CORS_ORIGINS`; unknown-origin preflights get `403`. The bundled
  SPA needs nothing (same-origin).
- **CSP:** `unsafe-eval` removed; `connect-src` limited to `'self'` + the
  configured AI endpoint origin. `script-src-attr 'unsafe-inline'` remains
  until the inline-handler migration completes. `frame-ancestors` is `'none'`
  everywhere except the `/print/*` print templates (`'self'`) — see the
  Content-Security-Policy section below.
- **Last-admin guard:** the last active admin account cannot be demoted,
  disabled, or deleted via the API (400).
- **Default-password banner:** `GET /api/auth/security-status` reports
  `defaultAdminPassword: true` while the seeded `admin`/`1234` credentials are
  unchanged; the Admin Panel shows a red banner until rotated.
- **Image proxy:** `/api/proxy-image` requires authentication and is rate-
  limited to 30/min (SSRF guard still applies).
- **Data file masks:** `data/` is created `0700`, `data/optech.json` and
  `data/.media-key` are written `0600`. `data/wa_media` is `0700`. Backups
  (`optech.backup-*`, `optech.pre-restore-*`) are written `0600`; a boot
  sweep tightens any legacy world-readable backup files.
- **Default admin:** on first boot, if no admin exists, `admin`/`1234` is
  seeded and a warning is logged — rotate the password immediately.
- Bind to `127.0.0.1` when a local reverse proxy terminates TLS; point it at
  the app and forward real client IPs (nginx: `proxy_set_header X-Forwarded-For
  $proxy_add_x_forwarded_for;`). Trust only proxies you control — a permissive
  `TRUST_PROXY` lets remote clients spoof `X-Forwarded-For` and bypass
  rate-limiters.

## Content-Security-Policy (CSP)

One CSP header is sent for every response (helmet, configured in
`server/index.js`). The annotated reference lives in
[`DEPLOYMENT.md`](../DEPLOYMENT.md#content-security-policy-csp); this section
mirrors the facts both documents must agree on:

| Directive | Value | Why |
|---|---|---|
| `default-src` | `'self'` | Same-origin SPA. |
| `script-src` | `'self' 'unsafe-inline' 'wasm-unsafe-eval'` + legacy CDN allowlist | Inline handlers + vendored libs + WebAssembly for the local OCR engine (not JS eval). |
| `script-src-attr` | `'unsafe-inline'` | Inline `onclick=` attributes (until the inline-handler migration). |
| `style-src` / `font-src` | `'self' 'unsafe-inline'` + `fonts.googleapis.com` / `'self'` + `fonts.gstatic.com` + `data:` | Inline styles + Google Fonts stylesheet + embedded font data URLs. |
| `img-src` | `'self' data: blob: *` | Product images from arbitrary supplier hosts. |
| `worker-src` | `'self' blob:` | tesseract.js local OCR fallback runs in a blob: worker. |
| `connect-src` | `'self'` + the configured AI endpoint origin + `cdn.jsdelivr.net`, `tessdata.projectnaptha.com` | Never a wildcard; the two CDN origins serve the OCR core and language data. |
| `object-src` / `base-uri` | `'none'` / `'self'` | Plugin embedding and `<base>` hijack blocked. |
| `upgrade-insecure-requests` | **not sent** (explicitly disabled) | Helmet's default rewrites every `http://` subresource to `https://` — fatal on plain-HTTP LAN deployments. Re-enable only once TLS terminates in front of the app. |
| `frame-ancestors` | `'none'` — **except `/print/*`: `'self'`** | See below. |

**The `/print/*` exception is what keeps Print & Save alive.** Every document
module (invoices, quotations, cash receipts, purchase orders, dispatch notes)
prints through a hidden same-origin iframe pointing at
`print/<Template>.html?id=…&print=true`; on load the parent calls
`iframe.contentWindow.print()`. Under a blanket `frame-ancestors 'none'` the
browser refused to frame the template pages, the iframe never loaded, and the
print dialog never opened (the button just looked dead). The middleware right
after the helmet block rewrites the directive to `'self'` for `/print/*`
responses only — foreign origins still cannot frame them.

- **Never revert to a global `'none'`:** printing breaks silently again (the
  only symptom is a console CSP error, no user-visible message).
- **Never add a second CSP header at a reverse proxy** (nginx/caddy): browsers
  intersect multiple CSP policies and the most restrictive wins, so a
  proxy-level `frame-ancestors 'none'` re-breaks printing even with the
  server's exception in place. Configure CSP in exactly one place.
- **Pinned by the test suite:** `tests/security-headers.test.js` (app shell
  keeps `'none'`) and `tests/print-iframe-csp.test.js` (`/print/*` sends
  `'self'` and keeps `object-src 'none'`); `npm test` fails on drift.
- **Verify a live deployment:** `scripts/post-deploy-check.sh` re-checks
  health, both CSP sides and the PDF endpoints against a running server.

## Backups and restore (safety guarantees)

- **Backup:** `POST /api/db/backup` (admin) copies `DB_FILE` to
  `optech.backup-<ts>.json` in the same directory. Last **30** are kept.
- **List:** `GET /api/db/backups/list` (admin).
- **Restore:** `POST /api/db/restore/<file>` (admin) — **validates** the backup
  first: it must be valid JSON and contain a `users` array, otherwise it is
  refused with 400. A bad/nonexistent file is never applied.
- **Undo safety net:** before every successful restore a
  `optech.pre-restore-<ts>.json` snapshot of the *current* live DB is kept
  (last **5**). Restoring the wrong state can be undone by restoring that
  snapshot.
- **Corrupt DB:** if `DB_FILE` fails to parse at read time, the server does
  NOT start from empty data. It copies the corrupt file to
  `optech.json.corrupt-<ts>` and only then falls back to the empty schema.
  Check `GET /api/health` — it reports `db: "corrupt"` plus the parse error.
- **Health:** `GET /api/health` → `{ok, service, time, db:{ok|corrupt|missing,
  dbSize, dbMtime, backups, lastBackup}}`. Use it for uptime monitors.

## Security posture (what is enforced server-side)

- **Auth:** login rate-limited to 10/min. Sessions are in-memory; logout,
  password change, role change, or account disable instantly invalidate all of
  that user's tokens (`revokeUserSessions`).
- **Admin gate:** backup/list/restore, AI config write, user create/update/
  delete, WhatsApp delete confirmations, and AI `delete_record` require
  `role: "admin"` (403 otherwise).
- **Secret collections** (`ai_config`, `woocommerce_config`, `odoo_config`)
  are never exposed through the generic `/api/db` API — they are only reachable
  via their dedicated admin-gated routes. `users` is excluded from `/api/db`
  too (passwords are bcrypt-hashed elsewhere).
- **Beyond the SPA:** `GET /api/db/*`/`POST /api/db/*` only accept known
  collections; `POST /api/db/:col` additionally requires an Array body.
- **Sensitive data in the AI layer:** the AI agent's `delete_record` tool and
  `/api/ai/agent/confirm` are admin-only; the agent endpoint is rate-limited
  to 20/min (bounded LLM spend).
- **Outbound safety:** `/api/proxy-image` resolves + blocks private/loopback/
  link-local/cloud-metadata IPs (SSRF). Generic data routes neutralise
  path-traversal in file names. Request bodies are depth-checked (40) and
  prototype-polluting keys are rejected.

## Front-end XSS policy

User data is stored **raw** and escaped at render time via the single `esc()`
helper (`public/js/main.js`). Keep that pattern: any new renderer must wrap
user-controlled values in `esc(...)` — the test suite
(`tests/xss-render.test.js`) asserts this for the core tables, modals, CRM
deals/activities, dashboard timeline, reports/system-log rows, the admin
users table, WooCommerce contenteditable descriptions, WhatsApp media links,
and the standalone print templates (`public/print/*.html`, each with its own
inline `esc()`).
Do not reintroduce runtime sanitisation of stored data (it corrupted
passwords/formulas in the past).

Spreadsheet formula injection is closed at export time: server exports route
cells through `csvCell()` (`server/lib/csv.js`, unit-tested in
`tests/csv-safety.test.js`) and browser exporters through `csvSafe()`
(`public/js/main.js`). Both neutralise a leading `=`, `+`, `-`, `@`, TAB or
CR/LF by prefixing `'`, and quote-escape embedded `"`.

## Dependencies

- `npm audit --omit=dev` currently reports **9 vulnerabilities (8 high,
  1 moderate)**, all inside the `whatsapp-web.js`/`puppeteer` chain of the
  committed WhatsApp Linked-Device feature. The remaining committed production
  deps (`express`, `bcryptjs`, `express-rate-limit`, `helmet`, `qrcode`) are
  clean. Re-check with `npm audit` before exposing the WhatsApp feature; the
  puppeteer fix is a breaking upgrade and must be validated on a branch first.
- `helmet` is installed at `8.2.0`; `8.3.0` is an available in-range update.
  `nodemon` is dev-only.

## Testing

`npm test` runs 158 tests: auth + login rate limit, admin-gating + session
revocation + session-per-user/global caps, secret-collection blocking,
collection write/read/delete + type validation, backup/restore validation +
pre-restore snapshots, corrupt-DB preservation, health endpoint, SSRF guard,
prototype-pollution body guard, security headers (app shell
`frame-ancestors 'none'` plus the `/print/*` `'self'` print exception), XSS
render-escaping, CSV
formula-injection safety, trust-proxy parsing + Host allowlist (+ media HMAC
sign/verify), DB file-mode hardening (`0600`/`0700`), production media-guard
enforcement, and the tamper-evident audit chain (record/read/tamper-detect +
integration). Newer suites cover the print pipeline (hidden-iframe guard, the
CSP print exception, print-preview fallback), the PDF document builders
(invoice/quotation/PO/dispatch), the mobile document wizards and the save
reentrancy guards. Each integration test boots the real server on an ephemeral
port with a throwaway `DB_FILE`; no test writes to the live database.

## Logs

`logs/<YYYY-MM-DD>.log` (JSON lines). Rotation runs daily (30-day retention).

## First-run housekeeping checklist

1. **Rotate the default admin password** (bootstrap seeds `admin` / `1234`
   only if no admin exists — change it the first time you log in).
2. Rotate `data/.webhook_secret` if the file is ever exposed (0600,
   auto-generated once per install).
3. Put real values in `AI_API_KEY` (env or Admin → AI config) before enabling
   the AI agent.
4. If you add a real git remote, note the history was rewritten to purge
   `data/optech.json` from history — the remote must be force-updated.