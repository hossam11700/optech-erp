# WhatsApp Appointment Reminders (Phase 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the server automatically reminds the customer on WhatsApp the evening before (≥20:00 local) an approved appointment — one fixed Arabic message, zero owner action, idempotent.

**Architecture:** a new `server/lib/wa-remind.js` owns a one-minute `setInterval(…).unref()` tick started from `server/index.js` (boot) and stopped in the existing SIGTERM/SIGINT handler; `checkDue(now)` reads `wa_appointments`, sends `waLocal.sendText` for due rows and marks `reminderSentAt` on success. Two tiny route edits: export `KIND_LABEL` (single source, no duplicated map) and clear `reminderSentAt` when `PUT` changes `date`. **No UI** — no `public/` file changes, no i18n, no CSS, **no cache-pin bump** (assets stay `20261221a`).

**Tech Stack:** plain Node `Date` local-time math, `server/lib/db` + `server/lib/wa-local` injected via a `createReminders(deps)` factory (the `createWaAi` DI pattern), `node:test` with in-memory fake db + captured `sendText` + source assertions.

## Global Constraints

- Tests baseline: **562** → expected **567** after this plan (5 new tests). TDD: write the failing test first, watch it fail, implement, watch it pass.
- **`setInterval` boundary (explicit):** the frontend "no `setInterval` — SSE only" rule is unchanged — no `public/` file gains a timer. Server-side scheduling is allowed **only** in `server/lib/wa-remind.js`, always `.unref()`'d and cleared by `stop()`. Existing tests grep `setInterval` against frontend/route sources only — keep it that way (the appointment **route file** must stay timer-free).
- **No cache-pin changes**: no `public/` file is touched; `20261221a` stays everywhere (the existing pin test must keep passing untouched).
- No new user-visible UI strings → **no i18n changes**. The reminder text is a server-side Arabic constant (like the Phase 3 decision templates).
- Commit style: `feat:` / `chore:` / `docs:` prefix, as in `git log`. Stage **exact paths only** — never `git add -A` or `git add .`.
- Never stage: `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Never edit legacy unloaded `public/js/app.js`, print templates, or WooCommerce.
- Never edit `data/optech.json` by hand. `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed. Live smoke tests are **GET only**.
- Every commit, push and server restart needs explicit user approval (batching allowed).
- Live `wa_ai_config.mode` must remain `suggest`.
- Local-time date math only: `getFullYear/getMonth/getDate` + `setDate(+1)` — **never** `toISOString()` for "tomorrow" (UTC drifts after 22:00 local).

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `server/lib/wa-remind.js` | Create | `createReminders(deps)` → `{ checkDue, start, stop }` + lazy default instance |
| `server/index.js` | Modify (~line 189, ~line 193) | start on boot (autoStart pattern) + `stop()` in the signal handler |
| `server/routes/wa-appointments.js` | Modify (PUT + export) | `router.KIND_LABEL` export; PUT clears `reminderSentAt` on date change |
| `tests/wa-appointments.test.js` | Modify (append) | 5 new tests: 4 in Task 1 (source + unit), 1 in Task 2 (route source) |
| `public/**` | *nothing* | no UI, no i18n, no CSS, no pins |

---

### Task 0: Commit the spec and this plan

**Files:**
- Create: `docs/superpowers/specs/2026-12-22-wa-reminders-design.md` (already written)
- Create: `docs/superpowers/plans/2026-12-22-wa-reminders.md` (this file)

- [ ] **Step 1: Stage exactly these two paths and commit** (ask the user for approval first)

```bash
git add docs/superpowers/specs/2026-12-22-wa-reminders-design.md docs/superpowers/plans/2026-12-22-wa-reminders.md
git commit -m "docs: design spec and implementation plan for appointment reminders"
```

Expected: commit created; unrelated pre-existing modifications stay unstaged.

---

### Task 1: Reminder scheduler + boot wiring

**Files:**
- Create: `server/lib/wa-remind.js`
- Modify: `server/index.js` — after the `wa-local.autoStart()` setTimeout (line ~189) and inside the SIGINT/SIGTERM handler (line ~193)
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: `store.collection('wa_appointments')` + `store.write()` (real `server/lib/db`); `waLocal.sendText(jid, text)` (real `server/lib/wa-local`); `require('../routes/wa-appointments').KIND_LABEL` (added in Task 2 — until then it is `undefined`, guarded with `|| {}`); the Phase 4 `fakeDb` helper already in the test file (add `db.write` per test).
- Produces: `require('server/lib/wa-remind.js')` → `{ createReminders, start, stop }`; `createReminders({ db, waLocal })` → `{ checkDue(now?), start, stop }`; `checkDue` → `Promise<number>` (reminders sent this pass); rows gain `reminderSentAt` (ISO string) on successful send.

- [ ] **Step 1: Write the failing tests**

Append to `tests/wa-appointments.test.js`:

```js
// ── Phase 5: appointment reminders ─────────────────────────────
// The server pings the customer the evening before (≥20:00 local) an
// APPROVED appointment. Unit tests inject `now` — no timers, no
// waiting. The label map lives in the route (router.KIND_LABEL).
test('reminders: scheduler wired — interval, window, template, boot start/stop', () => {
  const remindSrc = read('server', 'lib', 'wa-remind.js');
  assert.match(remindSrc, /TICK_MS = 60000/, 'one-minute tick');
  assert.match(remindSrc, /\.unref\(\)/, 'never holds the process open');
  assert.match(remindSrc, /SEND_AFTER_HOUR = 20/, 'evening-before window');
  assert.match(remindSrc, /getHours\(\) < SEND_AFTER_HOUR/, 'hour guard');
  assert.match(remindSrc, /setDate\(t\.getDate\(\) \+ 1\)/, 'DST-safe local tomorrow');
  assert.ok(remindSrc.includes('تذكير بموعدك غداً ✅'), 'fixed Arabic template');
  assert.ok(serverIndex.includes("require('./lib/wa-remind').start()"), 'started on boot');
  assert.ok(serverIndex.includes("require('./lib/wa-remind').stop()"), 'stopped on signal');
});

function _remindHarness(rows) {
  const { createReminders } = require(path.join(ROOT, 'server', 'lib', 'wa-remind.js'));
  const sent = [];
  const db = fakeDb({ wa_appointments: rows });
  db.write = async () => {};
  const r = createReminders({ db, waLocal: { sendText: async (jid, text) => { sent.push([jid, text]); } } });
  return { r, sent };
}

test('reminders: a due appointment is reminded exactly once', async () => {
  const row = { id: 1, status: 'approved', jid: '20111223344@s.whatsapp.net', kind: 'visit', date: '2027-03-10', time: '11:00', address: 'الجيزة' };
  const { r, sent } = _remindHarness([row]);

  // now = 2027-03-09 20:30 local → the appointment is "tomorrow"
  const now = new Date(2027, 2, 9, 20, 30);
  assert.equal(await r.checkDue(now), 1, 'one reminder sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], row.jid, 'to the appointment chat');
  assert.ok(sent[0][1].includes('تذكير بموعدك غداً ✅'), 'Arabic template');
  assert.ok(sent[0][1].includes('زيارة'), 'kind label from the route');
  assert.ok(sent[0][1].includes('الجيزة'), 'address segment appended');
  assert.ok(row.reminderSentAt, 'flag set on success');

  assert.equal(await r.checkDue(now), 0, 'second pass sends nothing');
  assert.equal(sent.length, 1, 'idempotent');
});

test('reminders: nothing sends outside the due window', async () => {
  const base = (over) => Object.assign({ id: 9, status: 'approved', jid: '20133445566@s.whatsapp.net', kind: 'demo', date: '2027-03-10', time: '10:00' }, over || {});
  const run = async (rows, now) => {
    const { r, sent } = _remindHarness(rows);
    await r.checkDue(now);
    return sent;
  };
  const evening = new Date(2027, 2, 9, 20, 30); // 20:30 the evening before
  const beforeWindow = new Date(2027, 2, 9, 19, 59);
  const sameDay = new Date(2027, 2, 10, 20, 30); // 20:30 ON appointment day — hour passes, date must not

  assert.equal((await run([base({ status: 'pending' })], evening)).length, 0, 'pending never reminds');
  assert.equal((await run([base({ status: 'rejected' })], evening)).length, 0, 'rejected never reminds');
  assert.equal((await run([base()], sameDay)).length, 0, 'same-day → the approval message was the notice');
  assert.equal((await run([base({ reminderSentAt: '2027-03-09T20:05:00.000Z' })], evening)).length, 0, 'already reminded');
  assert.equal((await run([base()], beforeWindow)).length, 0, 'before 20:00 waits');
  assert.equal((await run([base({ date: '2027-03-11' })], evening)).length, 0, 'day after tomorrow waits');
});

test('reminders: a failed send retries on the next pass', async () => {
  const row = { id: 2, status: 'approved', jid: '20155667788@s.whatsapp.net', kind: 'demo', date: '2027-03-10', time: '09:00' };
  const { createReminders } = require(path.join(ROOT, 'server', 'lib', 'wa-remind.js'));
  const sent = [];
  const db = fakeDb({ wa_appointments: [row] });
  db.write = async () => {};
  let fails = 1;
  const r = createReminders({ db, waLocal: { sendText: async (jid, text) => { if (fails-- > 0) throw new Error('not connected'); sent.push(text); } } });
  const now = new Date(2027, 2, 9, 21, 0);

  assert.equal(await r.checkDue(now), 0, 'first pass fails to send');
  assert.ok(!row.reminderSentAt, 'unmarked → the next tick retries');
  assert.equal(await r.checkDue(now), 1, 'second pass succeeds');
  assert.ok(row.reminderSentAt, 'marked after success');
  assert.equal(sent.length, 1);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 3 new tests FAIL (`ENOENT … wa-remind.js` / `createReminders is not a function`), 17 old tests still pass.

- [ ] **Step 3: Create the scheduler**

`server/lib/wa-remind.js`:

```js
'use strict';
// WhatsApp appointment reminders (Phase 5) — ping the customer the
// evening before an APPROVED appointment. Server-side scheduling only:
// the interval is .unref()'d (never holds the process open) and is
// stopped from the SIGTERM handler. The frontend "no setInterval —
// SSE only" rule is untouched: no public/ file gains a timer.
//
// Due window: local 20:00–23:59 the evening before (one fixed send
// time — not morning-of, not both). Idempotency: a sent reminder sets
// reminderSentAt; a failed send leaves it unset so the next tick
// retries — and after midnight the date condition stops matching, so
// retries end by themselves (no spam).
const SEND_AFTER_HOUR = 20;
const TICK_MS = 60000;

function _ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Local-time tomorrow — toISOString() is UTC and would drift after
// 22:00 local; setDate is DST-safe where +86400000 ms is not.
function _tomorrow(now) {
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  return _ymd(t);
}

function _msg(a, labels) {
  const label = labels[a.kind] || a.kind;
  const addr = String(a.address || '').trim();
  return 'تذكير بموعدك غداً ✅ — ' + label + ' يوم ' + a.date + ' الساعة ' + a.time + (addr ? ' — ' + addr : '') + '. ننتظرك!';
}

function createReminders(deps) {
  const d = deps || {};
  const store = d.db || require('./db');
  const local = d.waLocal || require('./wa-local');
  // One label map — the route owns it (router.KIND_LABEL); until Task 2
  // exports it, fall back to the raw kind (guarded, never throws).
  const labels = require('../routes/wa-appointments').KIND_LABEL || {};
  let timer = null;
  let busy = false;

  async function checkDue(now) {
    const at = now || new Date();
    if (at.getHours() < SEND_AFTER_HOUR) return 0;
    if (busy) return 0;
    busy = true;
    let sent = 0;
    try {
      const col = store.collection('wa_appointments');
      const list = Array.isArray(col) ? col : [];
      const tomorrow = _tomorrow(at);
      for (const a of list) {
        if (!a || a.status !== 'approved' || !a.jid || a.reminderSentAt) continue;
        if (String(a.date || '') !== tomorrow) continue;
        try {
          await local.sendText(a.jid, _msg(a, labels));
          a.reminderSentAt = at.toISOString();
          sent++;
        } catch (_) { /* retry next tick — the window ends at midnight */ }
      }
      if (sent && typeof store.write === 'function') await store.write();
    } finally {
      busy = false;
    }
    return sent;
  }

  function start() {
    if (timer) return;
    checkDue().catch(() => {});
    timer = setInterval(() => { checkDue().catch(() => {}); }, TICK_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  return { checkDue, start, stop };
}

// Lazy default instance: tests inject deps and never touch the real
// db / wa-local just by requiring this file.
let defaultInstance = null;
function _default() {
  if (!defaultInstance) defaultInstance = createReminders();
  return defaultInstance;
}

module.exports = {
  createReminders,
  start: () => _default().start(),
  stop: () => _default().stop()
};
```

- [ ] **Step 4: Wire it into `server/index.js`**

After the `autoStart` line:

```js
setTimeout(() => { try { require('./lib/wa-local').autoStart(); } catch (_) {} }, 2000);
// Appointment reminders (Phase 5): evening-before sends run on this
// tick; .unref() inside keeps it from holding the process open.
setTimeout(() => { try { require('./lib/wa-remind').start(); } catch (_) {} }, 2000);
```

Inside the existing signal handler, before the `wa-local.shutdown()` line:

```js
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { require('./lib/wa-remind').stop(); } catch (_) {}
    try { require('./lib/wa-local').shutdown(); } catch (_) {}
    process.exit(0);
  });
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 20 tests pass (17 old + 3 new).

Also syntax-check the touched files:

Run: `node --check server/lib/wa-remind.js && node --check server/index.js`
Expected: silent (no output) — exit 0.

- [ ] **Step 6: Commit** (ask for approval)

```bash
git add server/lib/wa-remind.js server/index.js tests/wa-appointments.test.js
git commit -m "feat: evening-before reminder scheduler for approved appointments"
```

---

### Task 2: Route — single label source + date-change reset

**Files:**
- Modify: `server/routes/wa-appointments.js` — `router.KIND_LABEL` next to `module.exports`; one line in the `PUT /:id` handler
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: the existing `KIND_LABEL` constant in the route (Phase 3) and the `PUT /:id` handler body (`Object.assign(a, next);` line).
- Produces: `require('server/routes/wa-appointments').KIND_LABEL` → `{ demo:'معاينة', visit:'زيارة', pickup:'استلام' }` (consumed by `wa-remind.js`); a date change on an approved row deletes `reminderSentAt` so the new date earns its own reminder.

- [ ] **Step 1: Write the failing test**

Append to `tests/wa-appointments.test.js`:

```js
test('reminders route: single KIND_LABEL source and PUT clears the flag on date change', () => {
  const remindSrc = read('server', 'lib', 'wa-remind.js');
  assert.ok(routeSrc.includes('router.KIND_LABEL = KIND_LABEL'), 'exported for the scheduler');
  assert.ok(!remindSrc.includes('معاينة'), 'the label map is not duplicated in the lib');
  const put = routeSrc.slice(routeSrc.indexOf("router.put('/:id'"), routeSrc.indexOf("router.delete('/:id'"));
  assert.match(put, /next\.date !== undefined && a\.reminderSentAt\) delete a\.reminderSentAt/, 'date change reopens the reminder');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: the new test FAILs (`router.KIND_LABEL` not found), 20 tests still pass.

- [ ] **Step 3: Export `KIND_LABEL`**

In `server/routes/wa-appointments.js`, change:

```js
module.exports = router;
```

to:

```js
// One label map: the reminder scheduler consumes it (no duplication).
router.KIND_LABEL = KIND_LABEL;
module.exports = router;
```

- [ ] **Step 4: Clear the flag on a date change**

In the `PUT /:id` handler, change:

```js
    Object.assign(a, next); // status is deliberately NOT editable
    a.updated = new Date().toISOString();
```

to:

```js
    Object.assign(a, next); // status is deliberately NOT editable
    // A reminder that already went out names the OLD date — the new
    // date must earn its own (Phase 5).
    if (next.date !== undefined && a.reminderSentAt) delete a.reminderSentAt;
    a.updated = new Date().toISOString();
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 21 tests pass (20 old + 1 new).

- [ ] **Step 6: Run the FULL suite**

Run: `npm test > /tmp/wa-reminders-suite.log 2>&1; echo exit=$?`
Expected: `exit=0`, **567** passing (562 baseline + 5 new). If a pin assertion fails, something under `public/` was touched — revert it (this plan must not change any pin).

- [ ] **Step 7: Commit** (ask for approval)

```bash
git add server/routes/wa-appointments.js tests/wa-appointments.test.js
git commit -m "feat: reminders reuse kind labels and follow date changes"
```

---

## Post-plan verification (ask the user before any of it)

1. **Push**: `git push` (explicit approval).
2. **Server restart** (explicit approval): `launchctl kickstart -k gui/501/com.optech.erp`.
3. **Live read-only smoke (GET only)**: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/health` → `200`; login → `GET /api/wa-appointments` → `{"ok":true,…}`; `GET /api/wa-ai/config` → `mode=suggest`; served `index.html` still shows `?v=20261221a` on all three assets (unchanged).
4. Never run approve/reject/PUT/DELETE/apply against production — those are writes. The scheduler itself only ever touches rows that are `approved` with tomorrow's date and no flag — nothing to drive manually.
