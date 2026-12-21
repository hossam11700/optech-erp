# WhatsApp Appointments (Phase 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The AI agent proposes demo/visit/pickup appointments over WhatsApp; they park as `pending` until the owner approves, edits or rejects them in a WhatsApp-section card, and approved rows mirror into CRM activities.

**Architecture:** A new `wa_appointments` collection (own router `/api/wa-appointments`) so rows can never be evicted like the 100-record activities log; a new `propose_appointment` agent tool that always inserts `status:'pending'` from server code; fixed Egyptian-Arabic customer messages sent best-effort after the owner's decision; one SSE event (`{ appointment }`) drives the card; the approved row mirrors into `activities` so CRM shows it with zero CRM changes.

**Tech Stack:** Express router + `server/lib/db` (`collection`/`setCollection`/`write`), `server/lib/wa-local` (`sendText`/`emitChat`), agent tool switch in `server/routes/ai-agent.js`, prompt block in `server/lib/wa-ai.js`, vanilla-JS card in `public/js/modules/whatsapp.js`, `node:test` with `tests/helpers/server.js` temp-server integration.

## Global Constraints

- Tests baseline: **545** → expected **557** after this plan (12 new tests). TDD: write the failing test first, watch it fail, implement, watch it pass.
- Cache-bust pins: exactly **`20261221a`** (from `20261220a`) in `public/index.html` and in the 13 test files listed in Task 6.
- Every new user-visible English string needs a `_LANG_AR` entry in `public/js/i18n.js`. Reuse existing keys (do NOT re-add): `Pending`=`معلق`, `Upcoming`=`قادم`, `Edit`, `Save`, `Cancel`, `Open chat`.
- Escape every interpolated value with `esc()`. No `setInterval` anywhere — SSE only.
- Commit style: `feat:` / `chore:` / `docs:` prefix, as in `git log`. Stage **exact paths only** — never `git add -A` or `git add .`.
- Never stage: `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Never edit legacy unloaded `public/js/app.js`, print templates, or WooCommerce.
- Never edit `data/optech.json` by hand. `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed. Live smoke tests are **GET only**.
- Every commit, push and server restart needs explicit user approval (batching allowed).
- Live `wa_ai_config.mode` must remain `suggest`.

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `server/routes/wa-appointments.js` | Create | List/approve/reject/edit/delete + CRM mirror + customer messages + SSE emit |
| `server/index.js` | Modify (~line 184) | Mount the router |
| `server/lib/collection-perms.js` | Modify (map) | `wa_appointments → whatsapp` permission |
| `server/routes/ai-agent.js` | Modify (def + switch) | `propose_appointment` tool |
| `server/lib/wa-ai.js` | Modify (system prompt) | One instruction line for proposing |
| `public/js/modules/whatsapp.js` | Modify (card + functions + SSE) | `#wa-appt-card`, `waAppt*`, `_waApptEvent` |
| `public/css/style.css` | Modify (append) | `.wa-appt-row`, `.wa-appt-chip` + dark mode |
| `public/js/i18n.js` | Modify (append keys) | 16 new Arabic keys |
| `public/index.html` | Modify (3 pins) | `20261221a` |
| `tests/wa-appointments.test.js` | Create | 12 tests (source + temp-server integration) |
| 13 existing test files | Modify (pin only) | `20261220a → 20261221a` |

---

### Task 0: Commit the spec and this plan

**Files:**
- Create: `docs/superpowers/specs/2026-12-21-wa-appointments-design.md` (already written)
- Create: `docs/superpowers/plans/2026-12-21-wa-appointments.md` (this file)

- [ ] **Step 1: Stage exactly these two paths and commit** (ask the user for approval first)

```bash
git add docs/superpowers/specs/2026-12-21-wa-appointments-design.md docs/superpowers/plans/2026-12-21-wa-appointments.md
git commit -m "docs: design spec and implementation plan for WhatsApp appointments"
```

Expected: commit created; working tree still shows unrelated `.claude/skills/*` modifications (never staged).

---

### Task 1: Appointments list API — router, mount, guards

**Files:**
- Create: `server/routes/wa-appointments.js`
- Modify: `server/index.js:184` (after the `wa-quick-replies` mount line)
- Test: `tests/wa-appointments.test.js` (create)

**Interfaces:**
- Consumes: `requireAuth`, `requireModule('whatsapp')` from `server/middleware/requireAuth.js`; `db.collection`/`db.setCollection` from `server/lib/db.js`.
- Produces: `GET /api/wa-appointments` → `{ ok: true, pending: [...], upcoming: [...] }`. Router exported as an Express router. Later tasks add `POST /:id/approve`, `POST /:id/reject`, `PUT /:id`, `DELETE /:id` to this same file.

- [ ] **Step 1: Write the failing tests**

Create `tests/wa-appointments.test.js`:

```js
'use strict';
// Phase 3 (design 2026-12-21): WhatsApp appointments — the AI agent
// proposes demo/visit/pickup slots (propose_appointment) and they park
// as pending until the owner approves, edits or rejects them in the
// WhatsApp section. Route tests run against a real spawned server with
// a temp DB file, never against production data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const routeSrc = read('server', 'routes', 'wa-appointments.js');
const serverIndex = read('server', 'index.js');
const agentSrc = read('server', 'routes', 'ai-agent.js');
const permsSrc = read('server', 'lib', 'collection-perms.js');
const waAiSrc = read('server', 'lib', 'wa-ai.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('route: mounted, auth-gated, WhatsApp-permission-gated', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-appointments',\s*require\('\.\/routes\/wa-appointments'\)\)/);
  assert.match(routeSrc, /router\.use\(requireAuth\)/);
  assert.match(routeSrc, /requireModule\('whatsapp'\)/);
  assert.match(routeSrc, /router\.get\('\/',\s*requireWa/);
  assert.ok(!/setInterval/.test(routeSrc), 'no polling — SSE only');
});

test('route: 401 without a token; fresh DB lists are empty', async () => {
  const srv = await startServer();
  try {
    const un = await api(srv.baseUrl, 'GET', '/api/wa-appointments');
    assert.equal(un.status, 401);
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const r = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, pending: [], upcoming: [] });
  } finally { await srv.stop(); }
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: FAIL — `ENOENT: no such file or directory, open '.../server/routes/wa-appointments.js'`.

- [ ] **Step 3: Create the route file**

`server/routes/wa-appointments.js`:

```js
'use strict';
// WhatsApp appointments (Phase 3) — demo/visit/pickup slots the AI
// agent proposes and the owner approves, edits or rejects from the
// WhatsApp section. Own collection (wa_appointments): the activities
// log is evicted at 100 records, so appointments must not live there;
// approved rows MIRROR into activities so they show up in CRM.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const COLLECTION = 'wa_appointments';
const UPCOMING_CAP = 50;

function _list() {
  const col = db.collection(COLLECTION);
  return Array.isArray(col) ? col.slice() : [];
}

function _today() {
  return new Date().toISOString().slice(0, 10);
}

function _pending(list) {
  return list
    .filter((a) => a && a.status === 'pending')
    .sort((a, b) => String(a.created || '').localeCompare(String(b.created || '')));
}

function _upcoming(list) {
  const today = _today();
  return list
    .filter((a) => a && a.status === 'approved' && String(a.date || '') >= today)
    .sort((a, b) => (String(a.date || '') + String(a.time || '')).localeCompare(String(b.date || '') + String(b.time || '')))
    .slice(0, UPCOMING_CAP);
}

function _escError(res, e) {
  const status = e && e.code === 'NOT_FOUND' ? 404 : e && e.code === 'DECIDED' ? 409 : 400;
  res.status(status).json({ ok: false, error: e.message });
}

function _fail(message, code) {
  const e = new Error(message);
  if (code) e.code = code;
  throw e;
}

router.get('/', requireWa, (req, res) => {
  const list = _list();
  res.json({ ok: true, pending: _pending(list), upcoming: _upcoming(list) });
});

module.exports = router;
```

- [ ] **Step 4: Mount it in `server/index.js`**

After line 184 (`app.use('/api/wa-quick-replies', ...)`), add:

```js
app.use('/api/wa-appointments', require('./routes/wa-appointments'));
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 2 tests pass.

- [ ] **Step 6: Commit** (ask for approval)

```bash
git add server/routes/wa-appointments.js server/index.js tests/wa-appointments.test.js
git commit -m "feat: WhatsApp appointments list API"
```

---

### Task 2: Agent side — `propose_appointment` tool + prompt line

**Files:**
- Modify: `server/lib/collection-perms.js` (COLLECTION_MODULE map)
- Modify: `server/routes/ai-agent.js` (tool definition after `add_activity`; `executeTool` case after the `add_activity` case, before `case 'add_customer':` at line 461)
- Modify: `server/lib/wa-ai.js` (one new line in `buildMessages`, right after the `add_quotation` instruction line)
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: `executeTool(tool, params, user)` switch, `canWriteCollection(user, collection)`, `db.collection(name)` + `db.write()`; `buildMessages` prompt array in `wa-ai.js`.
- Produces: `executeTool('propose_appointment', params, user)` → `Promise<{ ok: true, record, summary } | { ok: false, summary }>` where `record.status === 'pending'` always. Route Task 3 and the frontend consume `record.id`, `record.status`, `record.kind`, `record.jid`, `record.date`, `record.time`, `record.customerName`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/wa-appointments.test.js`:

```js
test('tool: propose_appointment always parks as pending and validates', () => {
  assert.match(agentSrc, /name: 'propose_appointment'/, 'tool is offered to the model');
  // Scope every assertion to OUR switch case — other tools already use
  // status:'pending', so whole-file matches would pass without this code.
  const ours = agentSrc.slice(agentSrc.indexOf("case 'propose_appointment'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(ours.length > 0, 'executeTool handles it');
  assert.match(ours, /status: 'pending',/, 'status is forced server-side');
  assert.ok(!ours.includes('params.status'), 'a model-passed status is never read');
  assert.match(ours, /\['demo', 'visit', 'pickup'\]\.includes\(kind\)/, 'kind enum');
  assert.match(ours, /\\d\{4\}-\\d\{2\}-\\d\{2}\$\/\.test\(date\)/, 'date format checked');
  assert.match(ours, /canWriteCollection\(user, 'wa_appointments'\)/, 'RBAC like every write tool');
  assert.match(ours, /proposal: \{ kind, date, time \}/, 'original proposal kept for the learning loop');
  assert.ok(permsSrc.includes("wa_appointments: 'whatsapp'"), 'maps onto the whatsapp module');
});

test('prompt: appointment proposal instruction with owner-approval wording', () => {
  assert.ok(waAiSrc.includes('propose_appointment'), 'the tool is offered in the prompt');
  assert.ok(waAiSrc.includes('بعد موافقة الإدارة'), 'holding wording for the customer');
  assert.ok(waAiSrc.includes('NEVER tell the customer the appointment is confirmed'), 'no confirmation claim');
  assert.ok(waAiSrc.includes('questionToCustomer'), 'missing details go back to the customer');
});

test('integration: the tool proposes a pending appointment; bad params are rejected', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const apply = (params) => api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });

    const bad = await apply({ jid: '20100@s.whatsapp.net', kind: 'demo', date: '25/12/2026' });
    assert.equal(bad.data.ok, false, 'missing time + wrong date format rejected');
    assert.ok(/jid/.test(bad.data.message), 'the error names the required fields');

    const ok = await apply({ jid: '20101112233@s.whatsapp.net', kind: 'demo', date: '2026-12-25', time: '14:00', address: 'المنصورة' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.ok, true, ok.data.message);
    assert.equal(ok.data.data.status, 'pending', 'server forces pending');
    assert.equal(ok.data.data.kind, 'demo');
    assert.ok(ok.data.data.proposal, 'proposal snapshot stored');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.equal(list.data.pending.length, 1, 'shows under pending');
    assert.equal(list.data.upcoming.length, 0, 'pending never shows as upcoming');
    assert.equal(list.data.pending[0].address, 'المنصورة');
  } finally { await srv.stop(); }
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 3 new tests FAIL (`propose_appointment` not found), 2 old tests still pass.

- [ ] **Step 3: Add the permission mapping**

In `server/lib/collection-perms.js`, change:

```js
  dispatch_notes: 'dispatch_notes'
};
```

to:

```js
  dispatch_notes: 'dispatch_notes',
  wa_appointments: 'whatsapp'
};
```

- [ ] **Step 4: Add the tool definition**

In `server/routes/ai-agent.js`, insert between the `add_activity` definition block and the `add_customer` definition block:

```js
  {
    name: 'propose_appointment',
    desc: 'Propose a demo/visit/pickup appointment for owner approval (never confirms it)',
    params: {
      jid: 'string, required — the WhatsApp chat id from the CHAT line',
      kind: 'string, required — demo | visit | pickup',
      date: 'string, required — YYYY-MM-DD',
      time: 'string, required — HH:MM',
      address: 'string',
      workType: 'string — visit: تركيب/صيانة/قياس',
      orderRef: 'string — pickup order number',
      items: 'string — pickup items summary',
      branch: 'string — pickup branch',
      product: 'string — demo product',
      qty: 'string — demo quantity',
      notes: 'string'
    }
  },
```

- [ ] **Step 5: Add the `executeTool` case**

In `server/routes/ai-agent.js`, insert immediately after the `add_activity` case's closing brace and before `case 'add_customer':`:

```js
    case 'propose_appointment': {
      if (!canWriteCollection(user, 'wa_appointments')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing whatsapp permission.' });
      }
      const jid = String(params.jid || '').trim();
      const kind = String(params.kind || '').trim();
      const date = String(params.date || '').trim();
      const time = String(params.time || '').trim();
      if (!jid || !['demo', 'visit', 'pickup'].includes(kind) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        return Promise.resolve({ ok: false, summary: 'propose_appointment needs jid, kind (demo|visit|pickup), date (YYYY-MM-DD) and time (HH:MM).' });
      }
      // The customer travels with the chat: match the CRM record by
      // phone digits so the owner sees a name, not a jid.
      const digits = jid.split('@')[0].replace(/\D/g, '');
      const cust = (db.collection('customers') || []).find((c) => {
        const p = String((c && c.phone) || '').replace(/\D/g, '');
        return p.length >= 8 && (p === digits || p.endsWith(digits) || digits.endsWith(p));
      });
      const nowIso = new Date().toISOString();
      const record = {
        id: Date.now(),
        // Server-forced: the model can never confirm a slot itself.
        status: 'pending',
        kind,
        jid,
        customerName: cust ? String(cust.name || '') : '',
        phone: cust ? String(cust.phone || '') : digits,
        date,
        time,
        address: String(params.address || ''),
        workType: String(params.workType || ''),
        orderRef: String(params.orderRef || ''),
        items: String(params.items || ''),
        branch: String(params.branch || ''),
        product: String(params.product || ''),
        qty: String(params.qty || ''),
        notes: String(params.notes || ''),
        proposal: { kind, date, time },
        created: nowIso,
        updated: nowIso
      };
      db.collection('wa_appointments').push(record);
      return db.write().then(() => ({
        ok: true,
        record,
        summary: 'Appointment proposed (pending): ' + kind + ' ' + date + ' ' + time + ' — awaiting owner approval'
      }));
    }
```

- [ ] **Step 6: Add the prompt line**

In `server/lib/wa-ai.js` `buildMessages`, insert one new array element immediately after the line beginning `'Use ONLY the products/prices below;`:

```js
      'APPOINTMENTS: if the customer asks to book a demo/site visit/pickup and you have date + time (details per kind optional: demo→address/product, visit→address/workType, pickup→orderRef/items/branch), reply in natural Egyptian Arabic meaning "تمام — هحجزلك الموعد ونأكدهولك بعد موافقة الإدارة" and set action={"tool":"propose_appointment","params":{"jid":"<the CHAT id>","kind":"demo|visit|pickup","date":"YYYY-MM-DD","time":"HH:MM"}} plus any optional details. NEVER tell the customer the appointment is confirmed — it stays proposed until the owner approves. If date/time or required details are missing, use the questionToCustomer form.',
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 5 tests pass.

Also run the prompt-adjacent suites to prove the new prompt line broke nothing:

Run: `node --test --test-force-exit tests/wa-ai.test.js tests/wa-escalation.test.js tests/wa-quick-replies.test.js`
Expected: all pass (existing tests assert prompt substrings, not full content).

- [ ] **Step 8: Commit** (ask for approval)

```bash
git add server/lib/collection-perms.js server/routes/ai-agent.js server/lib/wa-ai.js tests/wa-appointments.test.js
git commit -m "feat: agent proposes appointments pending owner approval"
```

---

### Task 3: Lifecycle — approve / reject / edit / delete + CRM mirror + customer messages

**Files:**
- Modify: `server/routes/wa-appointments.js` (append before `module.exports`)
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: `waLocal.sendText(jid, text)` and `waLocal.emitChat(payload)` from `server/lib/wa-local.js`; `db.collection('activities')` + `db.write()` for the mirror; record fields created by Task 2 (`id/status/kind/jid/date/time/customerName`).
- Produces: `POST /api/wa-appointments/:id/approve` → `{ ok, appointment, sent }`; `POST /:id/reject` body `{ note? }` → same shape; `PUT /:id` partial editable fields → `{ ok, appointment }`; `DELETE /:id` → `{ ok }`. Mirror rows carry `type:'appointment'`, `appointmentId`. SSE payload `{ appointment: { id, status, kind, jid, date, time, customerName } }`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/wa-appointments.test.js`:

```js
test('lifecycle: approve moves to upcoming and mirrors into CRM activities', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const apply = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'propose_appointment', params: { jid: '201234567890@s.whatsapp.net', kind: 'visit', date: '2026-12-28', time: '11:00', address: 'الجيزة', workType: 'صيانة' } }
    });
    const id = apply.data.data.id;

    const ap = await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + id + '/approve', { token: tok, body: {} });
    assert.equal(ap.status, 200);
    assert.equal(ap.data.appointment.status, 'approved');
    assert.equal(ap.data.sent, false, 'no live WhatsApp in tests — the send fails best-effort');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.equal(list.data.pending.length, 0);
    assert.equal(list.data.upcoming.length, 1);

    const data = await api(srv.baseUrl, 'GET', '/api/data', { token: tok });
    const row = (data.data.activities || []).find((a) => String(a.appointmentId) === String(id));
    assert.ok(row, 'approved appointment mirrors into activities');
    assert.equal(row.type, 'appointment');
    assert.equal(row.done, false);
    assert.match(row.desc, /زيارة/, 'Arabic kind label in the CRM row');

    const up = await api(srv.baseUrl, 'PUT', '/api/wa-appointments/' + id, { token: tok, body: { date: '2026-12-29', time: '12:30' } });
    assert.equal(up.status, 200);
    const data2 = await api(srv.baseUrl, 'GET', '/api/data', { token: tok });
    const row2 = (data2.data.activities || []).find((a) => String(a.appointmentId) === String(id));
    assert.equal(row2.date, '2026-12-29', 'the mirror follows the edit');
    assert.equal(row2.time, '12:30');
  } finally { await srv.stop(); }
});

test('lifecycle: reject notes, 404s, 409s and delete rules', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const mk = async (kind, date) => {
      const r = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
        token: tok,
        body: { tool: 'propose_appointment', params: { jid: '20111222333@s.whatsapp.net', kind: kind || 'pickup', date: date || '2026-12-30', time: '09:00', orderRef: 'ORD-9' } }
      });
      return r.data.data.id;
    };

    // 404s
    assert.equal((await api(srv.baseUrl, 'POST', '/api/wa-appointments/999/approve', { token: tok, body: {} })).status, 404);
    assert.equal((await api(srv.baseUrl, 'PUT', '/api/wa-appointments/999', { token: tok, body: { time: '10:00' } })).status, 404);
    assert.equal((await api(srv.baseUrl, 'DELETE', '/api/wa-appointments/999', { token: tok })).status, 404);

    // reject with an owner note
    const a = await mk();
    const rj = await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + a + '/reject', { token: tok, body: { note: 'الخم مش متاح — السبت ١١ص؟' } });
    assert.equal(rj.status, 200);
    assert.equal(rj.data.appointment.status, 'rejected');
    assert.equal(rj.data.appointment.ownerNote, 'الخم مش متاح — السبت ١١ص؟');
    assert.equal(rj.data.sent, false);

    // rejected rows are deletable
    assert.equal((await api(srv.baseUrl, 'DELETE', '/api/wa-appointments/' + a, { token: tok })).status, 200);
    const after = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.ok(!after.data.pending.some((x) => String(x.id) === String(a)), 'deleted row is gone');

    // empty note → neutral fallback, then a second decision is a 409
    const b = await mk('demo', '2026-12-31');
    const rj2 = await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + b + '/reject', { token: tok, body: {} });
    assert.equal(rj2.data.appointment.ownerNote, '', 'empty note → server sends the neutral fallback');
    assert.equal((await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + b + '/approve', { token: tok, body: {} })).status, 409, 'already decided');

    // approved rows are final: no reject, no delete — and PUT never flips status
    const c = await mk('demo', '2027-01-02');
    await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + c + '/approve', { token: tok, body: {} });
    assert.equal((await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + c + '/reject', { token: tok, body: {} })).status, 409);
    assert.equal((await api(srv.baseUrl, 'DELETE', '/api/wa-appointments/' + c, { token: tok })).status, 409, 'approved lives in CRM');
    const put = await api(srv.baseUrl, 'PUT', '/api/wa-appointments/' + c, { token: tok, body: { status: 'rejected', time: '15:00' } });
    assert.equal(put.status, 200);
    assert.equal(put.data.appointment.status, 'approved', 'status in the body is ignored');
    assert.equal(put.data.appointment.time, '15:00', 'editable fields still apply');
  } finally { await srv.stop(); }
});

test('lifecycle source: fixed Arabic templates, SSE emit, best-effort send, mirror cap', () => {
  assert.ok(routeSrc.includes('أكّدنا موعدك ✅'), 'approve template');
  assert.ok(routeSrc.includes('الموعد ده مش متاح عندنا 😔'), 'neutral reject fallback');
  assert.match(routeSrc, /emitChat\(\{\s*appointment:/, 'SSE payload');
  assert.match(routeSrc, /try\s*\{\s*await waLocal\.sendText/, 'send happens after the decision, best-effort');
  assert.match(routeSrc, /_syncActivity/, 'CRM mirror helper');
  assert.match(routeSrc, /type: 'appointment'/);
  assert.match(routeSrc, /acts\.length > 100/, 'mirror respects the 100-record activities cap');
  assert.match(routeSrc, /const EDITABLE = \['date', 'time', 'address', 'workType', 'orderRef', 'items', 'branch', 'product', 'qty', 'notes'\]/, 'status is not editable');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: the 3 new tests FAIL (404/409 endpoints missing), 5 old tests pass.

- [ ] **Step 3: Append the lifecycle code**

In `server/routes/wa-appointments.js`: add `const waLocal = require('../lib/wa-local');` after the `db` require, and insert everything below **before** `module.exports = router;`:

```js
const KIND_LABEL = { demo: 'معاينة', visit: 'زيارة', pickup: 'استلام' };
const MSG_REJECT_FALLBACK = 'الموعد ده مش متاح عندنا 😔 — اختارنا وقت تاني يناسبك ونحجزهولك.';
const EDITABLE = ['date', 'time', 'address', 'workType', 'orderRef', 'items', 'branch', 'product', 'qty', 'notes'];

function _msgApprove(a) {
  return 'أكّدنا موعدك ✅ — ' + (KIND_LABEL[a.kind] || '') + ' يوم ' + a.date + ' الساعة ' + a.time + '. هنبقى متواصلين معاك.';
}

// Decision first, send second: a dead WhatsApp connection must never
// roll the owner's decision back. Sets a.sent.
async function _send(a, text) {
  try {
    await waLocal.sendText(a.jid, text);
    a.sent = true;
  } catch (_) {
    a.sent = false;
  }
}

function _emit(a) {
  try {
    if (typeof waLocal.emitChat !== 'function') return;
    waLocal.emitChat({
      appointment: { id: a.id, status: a.status, kind: a.kind, jid: a.jid, date: a.date, time: a.time, customerName: a.customerName || '' }
    });
  } catch (_) { /* best effort — the card reloads on the next event */ }
}

// Approved rows mirror into the CRM activities log (created once,
// updated on later edits) so the CRM tab shows them with no CRM change.
async function _syncActivity(a, username) {
  const acts = db.collection('activities');
  const desc = (KIND_LABEL[a.kind] || a.kind) + ' — ' + (a.customerName || a.phone || '') + ' ' + a.date + ' ' + a.time;
  let row = acts.find((r) => r && String(r.appointmentId) === String(a.id));
  if (!row) {
    row = {
      id: Date.now(),
      type: 'appointment',
      category: 'work',
      desc: desc,
      date: a.date,
      time: a.time,
      user: username || 'admin',
      done: false,
      appointmentId: a.id,
      created: new Date().toISOString()
    };
    acts.unshift(row);
    if (acts.length > 100) acts.length = 100;
    a.activityId = row.id;
  } else {
    row.desc = desc;
    row.date = a.date;
    row.time = a.time;
  }
  await db.write();
}

function _find(list, id) {
  const a = list.find((r) => r && String(r.id) === String(id));
  if (!a) _fail('appointment not found', 'NOT_FOUND');
  return a;
}

router.post('/:id/approve', requireWa, async (req, res) => {
  try {
    const list = _list();
    const a = _find(list, req.params.id);
    if (a.status !== 'pending') _fail('appointment already decided', 'DECIDED');
    a.status = 'approved';
    a.decidedAt = new Date().toISOString();
    a.decidedBy = (req.user && req.user.username) || '';
    await db.setCollection(COLLECTION, list);   // the decision is committed first
    await _syncActivity(a, a.decidedBy);        // CRM mirror
    await _send(a, _msgApprove(a));             // best effort — sets a.sent
    await db.setCollection(COLLECTION, list);   // persist the sent flag
    _emit(a);
    res.json({ ok: true, appointment: a, sent: a.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.post('/:id/reject', requireWa, async (req, res) => {
  try {
    const list = _list();
    const a = _find(list, req.params.id);
    if (a.status !== 'pending') _fail('appointment already decided', 'DECIDED');
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    a.status = 'rejected';
    a.ownerNote = note;
    a.decidedAt = new Date().toISOString();
    a.decidedBy = (req.user && req.user.username) || '';
    await db.setCollection(COLLECTION, list);
    await _send(a, note || MSG_REJECT_FALLBACK); // the owner's own words, or the neutral line
    await db.setCollection(COLLECTION, list);
    _emit(a);
    res.json({ ok: true, appointment: a, sent: a.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.put('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const a = _find(list, req.params.id);
    const body = req.body || {};
    const next = {};
    for (const k of EDITABLE) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (next.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(next.date)) _fail('date must be YYYY-MM-DD');
    if (next.time !== undefined && !/^\d{2}:\d{2}$/.test(next.time)) _fail('time must be HH:MM');
    Object.assign(a, next); // status is deliberately NOT editable
    a.updated = new Date().toISOString();
    if (a.status === 'approved') await _syncActivity(a, (req.user && req.user.username) || '');
    await db.setCollection(COLLECTION, list);
    _emit(a);
    res.json({ ok: true, appointment: a });
  } catch (e) { _escError(res, e); }
});

router.delete('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('appointment not found', 'NOT_FOUND');
    if (list[idx].status === 'approved') _fail('approved appointments live in CRM — edit instead of deleting', 'DECIDED');
    const removed = list[idx];
    list.splice(idx, 1);
    await db.setCollection(COLLECTION, list);
    _emit(Object.assign({}, removed, { status: 'deleted' }));
    res.json({ ok: true });
  } catch (e) { _escError(res, e); }
});
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 8 tests pass.

- [ ] **Step 5: Commit** (ask for approval)

```bash
git add server/routes/wa-appointments.js tests/wa-appointments.test.js
git commit -m "feat: appointment approve/reject/edit with CRM mirror and customer messages"
```

---

### Task 4: Management card in the WhatsApp section

**Files:**
- Modify: `public/js/modules/whatsapp.js` (card markup after `#wa-qr-card`; functions before `function renderWhatsApp`; SSE branch after the escalation line; load call after `waQrLoad();`)
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: `GET /api/wa-appointments` + lifecycle endpoints (Task 1/3), `DbClient.fetch`, `toast`, `esc`, `__`, `icon('calendar')` (exists in `public/js/icons.js`), `waEscOpenChat` (existing), SSE stream in `_waInboxEvent`.
- Produces: DOM ids `#wa-appt-card`, `#wa-appt-badge`, `#wa-appt-pending`, `#wa-appt-upcoming`; functions `waApptLoad()`, `waApptRender()`, `waApptApprove(id)`, `waApptReject(id)`, `waApptEditSave(id)`, `waApptEditToggle(id)`, `waApptRejectToggle(id)`, `waApptEditCancel()`, `waApptRejectCancel()`, `_waApptEvent(d)`; SSE branch `d.appointment`.

- [ ] **Step 1: Write the failing test**

Append to `tests/wa-appointments.test.js`:

```js
test('panel: appointments card, actions and SSE wiring', () => {
  assert.ok(waSrc.includes('id="wa-appt-card"'), 'card exists');
  assert.ok(waSrc.includes('id="wa-appt-badge"'), 'pending badge');
  assert.ok(waSrc.includes('id="wa-appt-pending"'), 'pending list container');
  assert.ok(waSrc.includes('id="wa-appt-upcoming"'), 'upcoming list container');
  for (const fn of ['waApptLoad', 'waApptRender', 'waApptApprove', 'waApptReject', 'waApptEditSave', 'waApptEditToggle', 'waApptRejectToggle', '_waApptEvent']) {
    assert.match(waSrc, new RegExp('function ' + fn + '\\('), fn + ' defined');
  }
  assert.match(waSrc, /function renderWhatsApp[\s\S]*?waApptLoad\(\)/, 'loads with the section');
  assert.ok(waSrc.includes("if (d && d.appointment) { _waApptEvent(d.appointment); return; }"), 'SSE branch');
  assert.ok(waSrc.includes("${__('Approve')}"), 'approve button');
  assert.ok(waSrc.includes("${__('Confirm reject')}"), 'reject confirm button');
  assert.ok(waSrc.includes("__('No pending appointments')"), 'empty state');
  assert.ok(!/setInterval\(/.test(waSrc), 'SSE only — no polling');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: the new test FAILs, 8 old tests pass.

- [ ] **Step 3: Insert the card markup**

In `public/js/modules/whatsapp.js`, between the closing `</div>` of `#wa-qr-card` (right after `<div id="wa-qr-list" ...></div></div>`) and `<div id="wa-biz-card"`, insert:

```html
      <div id="wa-appt-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#6a1b9a;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('calendar')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Appointments')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Demos, visits and pickups the AI proposed — approve them to confirm')}</div>
          </div>
          <span id="wa-appt-badge" style="display:none;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#6a1b9a;color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center;"></span>
        </div>
        <div id="wa-appt-pending" style="margin-top:6px;"></div>
        <div id="wa-appt-upcoming" style="margin-top:12px;border-top:1px solid var(--border-color,#e2e8e4);padding-top:10px;"></div>
      </div>
```

- [ ] **Step 4: Insert the functions**

In `public/js/modules/whatsapp.js`, between the end of `_waEscEvent` and `function renderWhatsApp(container) {`, insert:

```js
// ── Appointments (Phase 3) ──────────────────────────────────────
// The agent proposes demo/visit/pickup slots; they park as pending
// until the owner approves, edits or rejects them here. Approved
// rows mirror into the CRM activities log.
let _waAppt = { pending: [], upcoming: [], editing: '', rejecting: '' };

async function waApptLoad() {
  const r = await DbClient.fetch('/api/wa-appointments');
  if (!r || !r.ok) return;
  _waAppt.pending = Array.isArray(r.pending) ? r.pending : [];
  _waAppt.upcoming = Array.isArray(r.upcoming) ? r.upcoming : [];
  waApptRender();
}

function _waApptChip(kind) {
  const label = kind === 'demo' ? __('Demo') : kind === 'visit' ? __('Visit') : __('Pickup');
  const color = kind === 'demo' ? '#6a1b9a' : kind === 'visit' ? '#00695c' : '#ef6c00';
  return `<span class="wa-appt-chip" style="background:${color};">${esc(label)}</span>`;
}

function _waApptWhen(a) {
  return esc(String(a.date || '') + ' ' + String(a.time || ''));
}

function _waApptPendingRow(a) {
  const id = String(a.id);
  const editing = _waAppt.editing === id;
  const rejecting = _waAppt.rejecting === id;
  const detail = [a.address, a.workType, a.orderRef, a.items, a.branch, a.product, a.qty, a.notes].filter(Boolean).join(' — ');
  return `<div class="wa-appt-row">
    ${_waApptChip(a.kind)}
    <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(a.customerName || a.phone || '')}</strong>
    <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">${_waApptWhen(a)}</span>
    <span style="flex:1;"></span>
    <button class="btn-primary" onclick="waApptApprove('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Approve')}</button>
    <button onclick="waApptEditToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Edit')}</button>
    <button onclick="waApptRejectToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Reject')}</button>
    ${detail ? `<div style="flex-basis:100%;font-size:12px;color:var(--text-muted,#6b7c71);">${esc(detail)}</div>` : ''}
    ${editing ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap;">
        <input type="date" id="wa-appt-date-${id}" value="${esc(a.date || '')}" dir="ltr"
          style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
        <input type="time" id="wa-appt-time-${id}" value="${esc(a.time || '')}" dir="ltr"
          style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
        <button class="btn-primary" onclick="waApptEditSave('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Save')}</button>
        <button onclick="waApptEditCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
      </div>` : ''}
    ${rejecting ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:flex-start;">
        <textarea id="wa-appt-note-${id}" rows="2" dir="auto" placeholder="${__('Reject reason (optional)')}"
          style="flex:1;min-width:180px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;"></textarea>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <button class="btn-primary" onclick="waApptReject('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Confirm reject')}</button>
          <button onclick="waApptRejectCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
        </div>
      </div>` : ''}
  </div>`;
}

function waApptRender() {
  const badge = document.getElementById('wa-appt-badge');
  const n = _waAppt.pending.length;
  if (badge) {
    badge.textContent = n ? String(n) : '';
    badge.style.display = n ? 'inline-flex' : 'none';
  }
  const pend = document.getElementById('wa-appt-pending');
  if (pend) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Pending')}</div>`;
    pend.innerHTML = head + (_waAppt.pending.length
      ? _waAppt.pending.map(_waApptPendingRow).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No pending appointments')}</div>`);
  }
  const up = document.getElementById('wa-appt-upcoming');
  if (up) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Upcoming')}</div>`;
    up.innerHTML = head + (_waAppt.upcoming.length
      ? _waAppt.upcoming.map((a) => `<div class="wa-appt-row">
          ${_waApptChip(a.kind)}
          <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(a.customerName || a.phone || '')}</strong>
          <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">${_waApptWhen(a)}</span>
          <span style="flex:1;"></span>
          <button onclick="waEscOpenChat('${String(a.jid || '')}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Open chat')}</button>
        </div>`).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No upcoming appointments')}</div>`);
  }
}

function waApptEditToggle(id) { _waAppt.editing = String(id); _waAppt.rejecting = ''; waApptRender(); }
function waApptEditCancel() { _waAppt.editing = ''; waApptRender(); }
function waApptRejectToggle(id) { _waAppt.rejecting = String(id); _waAppt.editing = ''; waApptRender(); }
function waApptRejectCancel() { _waAppt.rejecting = ''; waApptRender(); }

async function waApptApprove(id) {
  const r = await DbClient.fetch('/api/wa-appointments/' + encodeURIComponent(id) + '/approve', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the appointment'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Appointment approved'), r.sent === false ? 'warn' : 'success');
  waApptLoad();
}

async function waApptReject(id) {
  const ta = document.getElementById('wa-appt-note-' + id);
  const note = ta ? String(ta.value || '').trim() : '';
  const r = await DbClient.fetch('/api/wa-appointments/' + encodeURIComponent(id) + '/reject', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the appointment'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Appointment rejected'), r.sent === false ? 'warn' : 'success');
  _waAppt.rejecting = '';
  waApptLoad();
}

async function waApptEditSave(id) {
  const d = document.getElementById('wa-appt-date-' + id);
  const t = document.getElementById('wa-appt-time-' + id);
  const r = await DbClient.fetch('/api/wa-appointments/' + encodeURIComponent(id), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: d ? d.value : '', time: t ? t.value : '' })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the appointment'), 'error'); return; }
  _waAppt.editing = '';
  toast(__('Appointment updated'), 'success');
  waApptLoad();
}

// SSE: an appointment change rides the chat stream as { appointment }.
function _waApptEvent() { waApptLoad(); }
```

- [ ] **Step 5: Wire the SSE branch**

In `_waInboxEvent`, immediately after `if (d && d.escalation) { _waEscEvent(d.escalation); return; }`, insert:

```js
  if (d && d.appointment) { _waApptEvent(d.appointment); return; }
```

- [ ] **Step 6: Load with the section**

In `renderWhatsApp`, change:

```js
  waEscLoad();
  _waQrWire();
  waQrLoad();
```

to:

```js
  waEscLoad();
  _waQrWire();
  waQrLoad();
  waApptLoad();
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 9 tests pass.

- [ ] **Step 8: Commit** (ask for approval)

```bash
git add public/js/modules/whatsapp.js tests/wa-appointments.test.js
git commit -m "feat: appointments management card in the WhatsApp section"
```

---

### Task 5: Styles + Arabic strings

**Files:**
- Modify: `public/css/style.css` (append after the `.wa-qr-list-row` dark-mode rule, ~line 1499)
- Modify: `public/js/i18n.js` (append after the `"Could not delete the reply"` key, line 85)
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: the `.wa-appt-row` / `.wa-appt-chip` class names used by Task 4 markup; `__()` key names used by Task 4.
- Produces: 16 new `_LANG_AR` keys; CSS rules with `body.dark-mode` variants.

- [ ] **Step 1: Write the failing tests**

Append to `tests/wa-appointments.test.js`:

```js
test('css: appointment rows and kind chips with dark mode', () => {
  assert.match(cssSrc, /\.wa-appt-row\s*\{/);
  assert.match(cssSrc, /\.wa-appt-chip\s*\{/);
  assert.ok(cssSrc.includes('body.dark-mode .wa-appt-row'), 'dark mode row');
});

test('i18n: every appointments string has Arabic', () => {
  for (const key of [
    'Appointments', 'Demos, visits and pickups the AI proposed — approve them to confirm',
    'Approve', 'Reject', 'Reject reason (optional)', 'Confirm reject',
    'No pending appointments', 'No upcoming appointments',
    'Appointment approved', 'Appointment rejected', 'Appointment updated',
    'Could not update the appointment', 'Demo', 'Visit', 'Pickup',
    'Failed to send to the customer'
  ]) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  for (const key of ['Pending', 'Upcoming', 'Edit', 'Save', 'Cancel', 'Open chat']) {
    assert.ok(i18nSrc.includes('"' + key + '":'), 'reused key missing: ' + key);
  }
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 2 new tests FAIL, 9 old tests pass.

- [ ] **Step 3: Append the CSS**

In `public/css/style.css`, after the `body.dark-mode .wa-qr-list-row { ... }` rule, append:

```css
/* Appointments card (Phase 3) */
.wa-appt-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    border: 1px solid var(--border-color, #e2e8e4);
    border-radius: 10px;
    padding: 10px 12px;
    margin-top: 8px;
    background: var(--bg-gray, #f8faf9);
}
.wa-appt-chip {
    display: inline-block;
    padding: 2px 9px;
    border-radius: 999px;
    color: #fff;
    font-size: 11px;
    font-weight: 700;
}
body.dark-mode .wa-appt-row { background: #202c33; border-color: #2a3942; }
```

- [ ] **Step 4: Append the i18n keys**

In `public/js/i18n.js`, after `"Could not delete the reply": "تعذّر حذف الرد",` (line 85), insert:

```js
    "Appointments": "المواعيد",
    "Demos, visits and pickups the AI proposed — approve them to confirm": "معاينات وزيارات وتسليمات مقترحة من الذكاء الاصطناعي — وافق عليها للتأكيد",
    "Approve": "موافقة",
    "Reject": "رفض",
    "Reject reason (optional)": "سبب الرفض (اختياري)",
    "Confirm reject": "تأكيد الرفض",
    "No pending appointments": "لا توجد مواعيد معلقة",
    "No upcoming appointments": "لا توجد مواعيد قادمة",
    "Appointment approved": "تمت الموافقة على الموعد",
    "Appointment rejected": "تم رفض الموعد",
    "Appointment updated": "تم تحديث الموعد",
    "Could not update the appointment": "تعذّر تحديث الموعد",
    "Demo": "معاينة",
    "Visit": "زيارة",
    "Pickup": "استلام",
    "Failed to send to the customer": "فشل إرسال رسالة للعميل",
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 11 tests pass.

- [ ] **Step 6: Commit** (ask for approval)

```bash
git add public/css/style.css public/js/i18n.js tests/wa-appointments.test.js
git commit -m "feat: appointment styles and Arabic strings"
```

---

### Task 6: Cache-bust pins + full suite

**Files:**
- Modify: `public/index.html` (3 pins)
- Modify: 13 test files (pin values only)
- Modify: `tests/wa-appointments.test.js` (append the pin test)

**Interfaces:**
- Consumes: nothing runtime.
- Produces: all `20261220a` → `20261221a`; a pin test that asserts the new value everywhere.

- [ ] **Step 1: Write the failing pin test**

Append to `tests/wa-appointments.test.js`:

```js
test('pins: whatsapp.js, style.css and i18n.js bumped to 20261221a', () => {
  assert.match(indexHtml, /js\/i18n\.js\?v=20261221a/);
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261221a/);
  assert.match(indexHtml, /css\/style\.css\?v=20261221a/);
  for (const f of [
    'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-ai.test.js',
    'wa-crm.test.js', 'wa-escalation.test.js', 'wa-inbox-layout.test.js',
    'wa-campaign.test.js', 'wa-voice.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js'
  ]) {
    assert.ok(read('tests', f).includes('modules\\/whatsapp\\.js\\?v=20261221a'), f + ' whatsapp pin bumped');
  }
  for (const f of ['wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-inbox-layout.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js', 'sidebar-collapse.test.js']) {
    assert.ok(read('tests', f).includes('css\\/style\\.css\\?v=20261221a'), f + ' style pin bumped');
  }
  for (const f of ['ai-purchase-client.test.js', 'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js']) {
    assert.ok(read('tests', f).includes('js\\/i18n\\.js\\?v=20261221a'), f + ' i18n pin bumped');
  }
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: the pin test FAILs (all pins still `20261220a`), 11 tests pass.

- [ ] **Step 3: Bump every pin in one shot**

```bash
sed -i '' 's/20261220a/20261221a/g' public/index.html tests/ai-purchase-client.test.js tests/sidebar-collapse.test.js tests/wa-ai.test.js tests/wa-campaign.test.js tests/wa-crm.test.js tests/wa-desktop-ui.test.js tests/wa-escalation.test.js tests/wa-inbox-layout.test.js tests/wa-inbox-ux.test.js tests/wa-labels.test.js tests/wa-message-actions.test.js tests/wa-quick-replies.test.js tests/wa-voice.test.js
```

(`20261220a` occurs only in pin assertions — including `wa-quick-replies.test.js`'s own pin test — and in `public/index.html`. Do NOT touch `docs/`.)

- [ ] **Step 4: Run the file test to verify it passes**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 12 tests pass.

- [ ] **Step 5: Run the FULL suite**

Run: `npm test > /tmp/wa-appointments-suite.log 2>&1; echo exit=$?`
Expected: `exit=0`, **557** passing (545 baseline + 12 new). If any pin assertion elsewhere fails, check that file's pin was bumped by the sed (all 13 are in the command).

- [ ] **Step 6: Commit** (ask for approval)

```bash
git add public/index.html tests/ai-purchase-client.test.js tests/sidebar-collapse.test.js tests/wa-ai.test.js tests/wa-campaign.test.js tests/wa-crm.test.js tests/wa-desktop-ui.test.js tests/wa-escalation.test.js tests/wa-inbox-layout.test.js tests/wa-inbox-ux.test.js tests/wa-labels.test.js tests/wa-message-actions.test.js tests/wa-quick-replies.test.js tests/wa-voice.test.js tests/wa-appointments.test.js
git commit -m "chore: bump cache pins to 20261221a"
```

---

## Post-plan verification (ask the user before any of it)

1. **Push**: `git push` (explicit approval).
2. **Server restart** (explicit approval): `launchctl kickstart -k gui/501/com.optech.erp`.
3. **Live read-only smoke (GET only)**: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/health` → `200`; login → `GET /api/wa-appointments` → `{"ok":true,"pending":[],"upcoming":[]}`; served `index.html` shows `?v=20261221a` on all three assets; served `modules/whatsapp.js` contains `_waApptEvent`; live `wa_ai_config.mode` still `suggest`.
4. Never run approve/reject/PUT against production — those are writes.
