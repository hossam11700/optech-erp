# Phase 3 — Part B: Runtime Deployment Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Part B runs AFTER Part A (commit `06d931a`s XSS/hardening sweep).

**Goal:** Harden the node server for deployment: explicit listen bind, validated reverse-proxy trust, fail-closed Host-header guard, authenticated signed URLs for `/media/wa` media, `0600`-masked data files, full `.env.example`, and a production runbook section.

**Architecture:** Two new tiny server libs keep logic unit-testable: `server/lib/netSecurity.js` (trust-proxy parse, Host allowlist) and `server/lib/media-auth.js` (HMAC-signed media URLs + verify middleware). `config.js` stays a dumb env-reader (raw strings); validation happens at boot in `index.js`. Media signing is server-side only — the client receives already-signed `/media/wa/...` URLs (client `_waSafeMediaUrl()` passes `/`-prefixed paths through untouched, so **no client changes**).

## Global Constraints

- `server/index.js`, `server/lib/db.js`, `server/routes/whatsapp.js` are clean; `server/config.js` carries only a user MODE change (100755) — always stage at `100644` (HEAD). Do not touch user-WIP files (`public/js/modules/whatsapp.js`, `server/routes/ai-agent.js` content).
- Do NOT run `npm audit fix` or touch package-lock.json.
- Keep `NODE_ENV !== 'production'` behavior permissive so dev/test/local-LAN flows are unchanged; host guard + media guard fail CLOSED only in production.
- Never write secrets to the repo; the media HMAC key lives in env or a `0600` file under `data/`.
- Test harness `tests/helpers/server.js` spawns the real server per test file with tmp DB; each `node --test` file runs in its own process (env set at top is isolated).

---

### Task 1: `server/lib/netSecurity.js` + unit tests

**File:** new `server/lib/netSecurity.js`; test `tests/net-security.test.js`

- [x] `parseTrustProxy(value)` — normalises an env value into an Express-valid `trust proxy` config. Accepts `''|undefined` → `'loopback'` (default), `'true'|'false'`, integer `1..10`, single token `loopback|linklocal|uniquelocal`, or comma list (≤10 items) of those. Anything else → `false` + `onWarn`.
- [x] `normalizeAllowedHosts(value)` — comma/space split, lower, trim, dedupe, valid host or leading-`.` wildcard or `*`; drops empties.
- [x] `isHostAllowed(host, list)` — exact match, `*` match, or entry with leading `.` matched as suffix (subdomain wildcard).
- [x] `createHostGuard({ allowed, isProduction, logger, tag })` — middleware: non-production → `next()`; production + empty allowed → log once + `403`; Host not allowed → `403`; else `next()`.
- [x] Tests: parse normal/abusive values (e.g. `'99'`→false, `'garbage'`→false, `'loopback,1'` ok); allowlist wildcard + exact; middleware prod deny/allow incl. no-host; dev always allows.

### Task 2: `server/lib/media-auth.js` + unit tests

**File:** new `server/lib/media-auth.js`; tests inside `tests/net-security.test.js` (pure functions)

- [x] `ensureKey()` — use `config.MEDIA_SIGN_KEY` env if set; else load `config.MEDIA_KEY_FILE` (default `data/.media-key`); create it `randomBytes(32).hex` mode `0600` if missing; on failure log warn + ephemeral in-memory key.
- [x] `signMediaUrl(url)` — returns URL with `?sig=<ts36>.<hmacSha256(key, "<ts>:<base>")>` appended (replaces an existing `sig`); ignores non-`/media/wa/` URLs (returns unchanged).
- [x] `verifyMediaRequest(req, { ttlMs })` — non-production → `true`; production → parse `req.originalUrl`, require well-formed `sig`, `ts` within TTL, constant-time e2e compare. Returns `true|false`.
- [x] `createMediaGuard(opts)` — middleware calling `verifyMediaRequest`, `403` when false.
- [x] Tests: sign→verify roundtrip; expired; tampered path/sig; wrong key; non-media URL untouched; dev-mode verify always true.

### Task 3: `server/config.js` additions + `.env.example`

**Files:** `server/config.js`, new `.env.example`

- [x] Add: `HOST` (default `'0.0.0.0'`), `TRUST_PROXY` (default `'loopback'`), `ALLOWED_HOSTS` (default `''`), `MEDIA_SIGN_KEY` (default `''`), `MEDIA_SIGN_TTL_HOURS` (default `24`), `MEDIA_KEY_FILE` (default `path.join(__dirname,'..','data','.media-key')`).
- [x] `.env.example` documents every var with production guidance (secure bind `HOST=127.0.0.1` for single-machine, `TRUST_PROXY=loopback` behind local nginx, `ALLOWED_HOSTS` required in prod, `MEDIA_SIGN_KEY` for stable keys).

### Task 4: `server/index.js` wiring

- [x] `app.set('trust proxy', parseTrustProxy(config.TRUST_PROXY))` before routers.
- [x] Mount `createHostGuard` right after `helmet` (before CORS/logging).
- [x] Replace `/media/wa` static block: `app.use('/media/wa', createMediaGuard(...), express.static(...))`.
- [x] `app.listen(config.PORT, config.HOST, cb)`.
- [x] `bootstrap()`: `logger.warn('auth.default-admin-seeded')` when seeding the `admin`/1234 default account; chmod `data/` + `data/wa_media` dirs to `0700` (try/catch).

### Task 5: `server/lib/db.js` file-mask hardening + test

- [x] `write()`: after `renameSync`, `fs.chmodSync(file, 0o600)` guarded try/catch.
- [x] `ensureWritable()`: on `mkdirSync(dir)`, `fs.chmodSync(dir, 0o700)` guarded; also apply to existing dir.
- [x] Test `tests/db-mode.test.js` (own process, tmp `DB_FILE`): after `db.write()`, `stat.mode & 0o777 === 0o600`, dir `0o700`.

### Task 6: `server/routes/whatsapp.js` sign media URLs at response edge

- [x] `get /linked-device/history/:phone` (line 361): map `result.messages` → `{...m, mediaPath: m.mediaPath ? signMediaUrl(m.mediaPath) : m.mediaPath}`.
- [x] `send-media` (286) and `send-audio` (319) responses: sign `message.mediaPath` before `res.json`.
- [x] Storage paths (webhook insert line 99, upsert line 350) stay unsigned/canonical.

### Task 7: Prod runbook (`docs/OPS_RUNBOOK.md`)

- [x] Update env-var table (new vars).
- [x] New "Production deployment" section: expected env, reverse-proxy headers, fail-closed Host guard + ALLOWED_HOSTS, media HMAC key + TTL, `0600` data masks, default-admin warning (change password), HTTPS/HSTS note.

### Task 8: Full suite + isolated commit

- [x] `npm test` green (~60+).
- [x] Commit `server/index.js`, `server/lib/{netSecurity,media-auth,db}.js`, `server/config.js` (at `100644`), `server/routes/whatsapp.js`, `.env.example`, `tests/net-security.test.js`, `tests/db-mode.test.js`, `tests/media-guard.test.js`, plan + runbook. Reuse HEAD+my-hunks blob staging to exclude user mode-change WIP. Message: `deploy: bind/trust-proxy/host-guard, signed wa media, 0600 data masks`.
---