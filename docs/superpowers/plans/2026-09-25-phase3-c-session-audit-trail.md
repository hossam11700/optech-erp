# Phase 3C — Sessions & Audit Trail

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to
> implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Depends on Part B (commit `eda19ca`). Constraint: do NOT touch client JS
> (`public/`) — Part C is server-side only; the client's WhatsApp/RBAC work is
> uncommitted user WIP.

## Context

- Sessions are an in-memory `Map` in `server/middleware/requireAuth.js` (clean,
  editable). Sliding TTL, no persistence, no caps → unbounded growth and no
  defence against session-flooding by a compromised user.
- Audit today = `logger.info/error` JSON lines in `logs/<date>.log` (rotated,
  overwritten daily, no integrity chain). Sec-critical events (login,
  user create/update/delete, backup/restore) are not independently preserved.
- Files dirty with user WIP: `server/routes/auth.js` (ONE additive line —
  `permissions` in the login response — plus mode `100755`), `server/lib/logger.js`
  (mode `100755` only, content clean), `server/config.js` (mode only).
  `server/middleware/requireAuth.js` and `server/routes/data.js` and
  `server/routes/users.js` are clean. Stage everything at `100644`.

## Task 1 — `server/lib/audit.js` (new): tamper-evident JSONL audit

- [x] `recordAudit({ req?, actor?, action, detail, t? })` — appends one JSON line
      to the audit file. `actor` falls back to `req.user?.username`, else `'system'`.
      Entry shape: `{ t, actor, action, detail, ip?, ua?, prev }` where `prev` =
      sha256 hex of the *previous raw line* (null for first/after-rotation).
      Determine `ip` from `req.ip`, `ua` from `req.headers['user-agent']` when a
      `req` is passed. Never throws into the caller: sync `appendFileSync` inside
      try/catch → `logger.warn` on failure only.
- [x] Rotation: before appending, if file size > 25MB: rename to `audit.log.1`
      (overwrite), reset chain (`prev=null`), return `rotated:true` to the caller.
- [x] `readAudit(limit=100)` — returns newest-first parsed entries (tail of file)
      plus `verified` (full chain check) and `rotated` flag.
- [x] `verifyAudit()` — walks the file line-by-line, recomputes the chain; returns
      `{ verified, count, brokenAt }`. `brokenAt` = index of first line whose
      stored `prev` ≠ hash of the actual preceding line, or an unparseable line.
- [x] File location: `path.resolve(__dirname, '..', '..', config.AUDIT_LOG_FILE)`
      → `<project-root>/logs/audit.log`. `mkdir -p` on the dir (0700).

## Task 2 — `server/config.js`: new env knobs (+ `.env.example` + runbook)

- [x] `AUDIT_LOG_FILE` (default `logs/audit.log`)
- [x] `SESSION_MAX_PER_USER` (default `5`)
- [x] `SESSION_MAX_TOTAL` (default `2000`)
- [x] Update `.env.example` and `docs/OPS_RUNBOOK.md` env table (audit + session
      rows) and Logs section (audit.log, size cap, rotation, chain).

## Task 3 — `server/middleware/requireAuth.js`: session caps

- [x] In `createSession`: enforce per-user cap — after insert, if the user has
      more than `SESSION_MAX_PER_USER` sessions, evict the earliest `expiresAt`.
- [x] Enforce global cap — if total sessions > `SESSION_MAX_TOTAL`, evict
      earliest `expiresAt` among all sessions.
- [x] `requireAuth.js` stays clean-staged; no behavioural change for valid users.

## Task 4 — `server/lib/logger.js`: clean shutdown

- [x] `.unref()` the rotation `setInterval` and the boot `setTimeout` so a process
      with no work exits naturally (tests no longer need `--test-force-exit`;
      dev restarts are cleaner). Content is otherwise untouched.

## Task 5 — audit wiring (server-side only)

- [x] `server/routes/auth.js` (preserve the user's `permissions` login line):
  - [ ] login success → `recordAudit({ req, actor: username, action:'auth.login', detail:{...} })`
  - [ ] login failure (unknown user or bad password) →
        `recordAudit({ req, actor: username||'-', action:'auth.login.failed', detail:{ reason } })`
  - [ ] logout → `recordAudit({ req, actor: req.user?.username, action:'auth.logout' })`
- [x] `server/routes/users.js`: `users.create` / `users.update` (mark reason:
      `security_fields_changed`) / `users.delete` → `recordAudit` with actor from
      `req.user.username`.
- [x] `server/routes/data.js`: `db.backup` and `db.restore` (with `from` file and
      `preRestore` name) → `recordAudit`.

## Task 6 — `server/routes/audit.js` (new) + mount

- [x] `GET /api/audit?limit=N` → `requireAdmin`; returns `{ ok:true, entries,
      verified, brokenAt, rotated }` from `readAudit`. Non-admin → 403 (existing
      `requireAdmin`). Unknown limit → clamp 1..1000.
- [x] Mount in `server/index.js`: `app.use('/api/audit', require('./routes/audit'));`
      after `/api/users`.

## Task 7 — tests

- [x] `tests/audit.test.js` (own process; `AUDIT_LOG_FILE` + `DB_FILE` → tmp):
      chain verifies after N records; tampering line 2 → `verifyAudit()` false;
      `readAudit` returns newest-first + `verified`; rotation resets chain;
      integration via server helper: failed login recorded, success recorded,
      `GET /api/audit` admin 200 / user 403.
- [x] `tests/session-cap.test.js` (own process; `SESSION_MAX_PER_USER=2`,
      `SESSION_MAX_TOTAL=3`): per-user eviction + global eviction asserted.
- [x] Full `npm test` green.

## Task 8 — commit (isolated, stage at 100644)

- [x] Stage: `server/lib/audit.js`, `server/routes/audit.js`,
      `tests/audit.test.js`, `tests/session-cap.test.js`,
      `server/middleware/requireAuth.js`, `server/lib/logger.js`,
      `server/routes/data.js`, `server/routes/users.js`,
      `server/config.js`, `server/routes/auth.js` (repo-erect: preserve user's
      `permissions` line via blob reconstruction), `server/index.js`,
      `.env.example`, `docs/OPS_RUNBOOK.md`, this plan file.
- [x] Verify staged blobs `node --check`; confirm no user WIP staged (`public/`,
      `whatsapp.js` client, `ai-agent.js`, `static.js`, icons/RBAC).
- [x] Message: `security: session caps, tamper-evident audit trail, logger unref`