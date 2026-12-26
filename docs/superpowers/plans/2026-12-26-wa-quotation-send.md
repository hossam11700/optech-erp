# Quotation Send Gate (Phase 6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** no quotation ever reaches a customer on WhatsApp until the owner approves the send. All four existing quotation send entry points queue a pending row first; the owner Approves, Edits or Rejects it in a new WhatsApp card; approval sends immediately (Arabic text summary or PDF) and a failed send stays retryable.

**Architecture:** a new route `server/routes/wa-quotation-sends.js` owns its own collection `wa_quotation_sends` (never added to the generic `/api/db` write allow-list, exactly like `wa_appointments`). `createPending()` is the single queue gate used by both the HTTP endpoint and the AI agent; `buildSummary(q)` composes the Arabic message. The route is gated by `requireAuth` + `requireModule('whatsapp')`, commits the owner's decision **before** any send, and emits `waLocal.emitChat({ quotationSend })`. `ai-agent.js` chains `createPending` after a successful `add_quotation` when the chat `jid` is known and gains a `propose_quotation_send` tool. `quotations.js` / `main.js` redirect their send buttons to `qProposeSend(id, sendType)`; `whatsapp.js` gains the `#wa-qs-card` (Approve / Edit / Reject / Retry / Open chat) and forwards the open chat `jid` on `waAiApply`.

**Tech Stack:** Express route + `server/lib/db` (`collection`, `setCollection`), `server/lib/wa-local` (`sendText`, `sendDocument`, `normalizePhone`, `emitChat`), `server/lib/pdfgen` (`buildQuotationPDF`), plain browser script module, `node:test` source assertions + spawned-server integration (`tests/helpers/server.js`) + `vm` unit extraction of `buildSummary`.

**Spec:** `docs/superpowers/specs/2026-12-26-wa-quotation-send-design.md` (approved 2026-12-26).

## Global Constraints

- Tests baseline: **572** → expected **584** after this plan (12 new tests in `tests/wa-quotation-send.test.js`). TDD: write the failing test first, watch it fail, implement, watch it pass.
- **No frontend `setInterval`** — SSE only (`tests/wa-quotation-send.test.js` greps `whatsapp.js`). The new **route file** stays timer-free too (no `setInterval` in `server/routes/wa-quotation-sends.js`).
- **`wa_quotation_sends` is NOT added to `COLLECTIONS`** in `server/routes/data.js` (the generic `POST /api/db/:col` would let a client insert an `approved` row and bypass the gate). It is only written through the dedicated route; `GET /api/db` still includes it in the snapshot via `db.all()`.
- Every new user-visible English string gets a `_LANG_AR` entry in `public/js/i18n.js`; dynamic text goes through `esc()`.
- All new frontend functions that run in browser code are **global function declarations** (never `const`/`let`), because existing tests `vm.runInNewContext` extracted functions and `onclick="..."` handlers resolve globals.
- Never edit legacy unloaded `public/js/app.js`, print templates, WooCommerce, or `data/optech.json` by hand. `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed. Live smoke tests are **GET only**. Live `wa_ai_config.mode` stays `suggest`.
- Commit style: `feat:` / `chore:` / `docs:` prefix, as in `git log`. Stage **exact paths only** — never `git add -A` or `git add .`.
- Never stage: `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Every commit, push and server restart needs explicit user approval (batching allowed).

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `docs/superpowers/specs/2026-12-26-wa-quotation-send-design.md` | exists | approved spec (source of truth) |
| `docs/superpowers/plans/2026-12-26-wa-quotation-send.md` | Create | this plan |
| `server/routes/wa-quotation-sends.js` | Create | route + `buildSummary` + `createPending` + `_send` (text + PDF) |
| `server/index.js` | Modify | mount `/api/wa-quotation-sends` after `/api/wa-appointments` (line ~188) |
| `server/lib/collection-perms.js` | Modify | `wa_quotation_sends: 'whatsapp'` |
| `server/routes/ai-agent.js` | Modify | `propose_quotation_send` tool def + case; `executeTool(tool, params, user, ctx)`; `add_quotation` chain; `/apply` forwards `jid`, returns `quotationSend` |
| `server/lib/wa-ai.js` | Modify | QUOTATIONS prompt line; `autoReply` passes `{ jid }` to `exec` |
| `public/js/modules/whatsapp.js` | Modify | `#wa-qs-card`, `waQs*` functions, SSE branch, `waAiApply` forwards `jid` |
| `public/js/modules/quotations.js` | Modify | `qProposeSend(id, sendType)`; `qSendWhatsApp` / `qDoneWhatsApp` queue instead of send |
| `public/js/main.js` | Modify | quotation row WA / WA PDF buttons call `qProposeSend`; WA button title **Send to Customer** |
| `public/js/i18n.js` | Modify | Arabic for every new string |
| `public/index.html` | Modify | pins `i18n.js`, `main.js`, `quotations.js`, `whatsapp.js` → `20261226b`; `style.css` stays `20261221a` |
| `tests/wa-quotation-send.test.js` | Create | 12 new tests (source, unit, integration, frontend, i18n, pins) |
| `tests/q-done-sheet.test.js` | Modify | `qDoneWhatsApp` now queues via `qProposeSend` |
| `tests/wa-section-send.test.js` | Modify | quotation row buttons now call `qProposeSend`; main.js pin |
| pin files | Modify | `whatsapp.js` pins → `20261226b` in 13 files; `main.js` → `20261226b` in 5; `i18n.js`/`quotations.js` → `20261226b` where asserted; `wa-quick-replies` / `wa-appointments` loops |

---

### Task 0: Commit the spec and this plan

**Files:**
- Create: `docs/superpowers/specs/2026-12-26-wa-quotation-send-design.md` (already written)
- Create: `docs/superpowers/plans/2026-12-26-wa-quotation-send.md` (this file)

- [ ] **Step 1: Stage exactly these two paths and commit** (ask the user for approval first)

```bash
git add docs/superpowers/specs/2026-12-26-wa-quotation-send-design.md docs/superpowers/plans/2026-12-26-wa-quotation-send.md
git commit -m "docs: design spec and implementation plan for WhatsApp quotation send gate"
```

Expected: commit created; unrelated pre-existing modifications stay unstaged.

---

### Task 1: The route `server/routes/wa-quotation-sends.js` (tests first)

**Files:**
- Create: `server/routes/wa-quotation-sends.js`
- Create: `tests/wa-quotation-send.test.js` (first block: route source + `buildSummary` unit)
- Modify: `server/lib/collection-perms.js` (add `wa_quotation_sends: 'whatsapp'`)
- Modify: `server/index.js` (mount after `/api/wa-appointments`)

**Interfaces:**
- Produces: `module.exports = router` plus `router.buildSummary = buildSummary`, `router.createPending = createPending`; `createPending(input)` → `Promise<{ ok: true, send }>` or throws `Error` with `.code` (`NOT_FOUND` | `DECIDED` | `DUPLICATE`) and `.status` (404 | 409 | 400).
- Consumes: `db.collection`, `db.setCollection`, `db.write`, `waLocal.sendText`, `waLocal.sendDocument`, `waLocal.normalizePhone`, `waLocal.emitChat`, `buildQuotationPDF` from `../lib/pdfgen`.

- [ ] **Step 1: Write the failing tests** — create `tests/wa-quotation-send.test.js`:

```js
'use strict';
// Phase 6 (design 2026-12-26): quotation send gate — no quotation
// reaches a customer on WhatsApp until the owner approves the send.
// Route tests run against a real spawned server with a temp DB file,
// never against production data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const routeSrc = read('server', 'routes', 'wa-quotation-sends.js');
const serverIndex = read('server', 'index.js');
const agentSrc = read('server', 'routes', 'ai-agent.js');
const waAiRouteSrc = read('server', 'routes', 'wa-ai.js');
const permsSrc = read('server', 'lib', 'collection-perms.js');
const waAiSrc = read('server', 'lib', 'wa-ai.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const qSrc = read('public', 'js', 'modules', 'quotations.js');
const mainSrc = read('public', 'js', 'main.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('route: mounted, auth-gated, WhatsApp-permission-gated, timer-free', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-quotation-sends',\s*require\('\.\/routes\/wa-quotation-sends'\)\)/);
  assert.match(routeSrc, /router\.use\(requireAuth\)/);
  assert.match(routeSrc, /requireModule\('whatsapp'\)/);
  assert.match(routeSrc, /router\.get\('\/',\s*requireWa/);
  assert.ok(!/setInterval/.test(routeSrc), 'no polling — SSE only');
  assert.ok(permsSrc.includes("wa_quotation_sends: 'whatsapp'"), 'maps onto the whatsapp module');
  assert.ok(!read('server', 'routes', 'data.js').match(/const COLLECTIONS = \[[^\]]+\]/)[0].includes('wa_quotation_sends'), 'not added to the generic write allow-list');
});

test('summary: greeting, 10-item cap, total, validUntil, signature, TAX ID', () => {
  const fn = routeSrc.slice(routeSrc.indexOf('function buildSummary'), routeSrc.indexOf('function createPending'));
  assert.ok(fn.length > 0, 'buildSummary defined');
  const sandbox = {};
  vm.runInNewContext(fn + '\nthis.buildSummary = buildSummary;', sandbox);
  const items = Array.from({ length: 12 }, (_, i) => ({ desc: 'Product ' + (i + 1), qty: 1, price: 1000 }));
  const q = { id: 'QUO-260001', client: 'Ahmed', phone: '01012345678', validUntil: '2027-01-10', total: 13500, _items: items };
  const s = sandbox.buildSummary(q);
  assert.ok(s.startsWith('أهلاً Ahmed 👋'), 'greeting');
  assert.ok(s.includes('عرض السعر #QUO-260001'), 'quotation number');
  assert.ok(s.includes('• Product 1 × 1 — 1,000 EGP'), 'first item line');
  assert.ok(!s.includes('Product 11'), '11th item omitted');
  assert.ok(s.includes('• و2 أصناف أخرى'), 'overflow line');
  assert.ok(s.includes('الإجمالي: 13,500 EGP'), 'total line (prefers q.total)');
  assert.ok(s.includes('العرض ساري حتى: 2027-01-10'), 'validUntil when set');
  assert.ok(s.includes('— OPTECH IT Solutions'), 'company signature');
  assert.ok(s.includes('الرقم الضريبي: 623-715-449'), 'TAX ID');
  // Empty items, no validUntil, total falls back to the sum of qty × price
  const bare = sandbox.buildSummary({ id: 'Q2', client: 'Sara', _items: [], total: undefined });
  assert.ok(!bare.includes('•'), 'no bullets without items');
  assert.ok(!bare.includes('العرض ساري'), 'no validity line without validUntil');
  assert.ok(bare.includes('الإجمالي: 0 EGP'), 'zero total');
});
```

- [ ] **Step 2: Run the test and watch it fail**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: FAIL — `ENOENT` on `server/routes/wa-quotation-sends.js`.

- [ ] **Step 3: Create `server/routes/wa-quotation-sends.js`**

```js
'use strict';
// WhatsApp quotation sends (Phase 6) — no quotation reaches a customer
// until the owner approves the send. Every send entry point (modal,
// done sheet, table row text, table row PDF) and the AI agent queue a
// pending row here; Approve sends immediately (Arabic text summary or
// the quotation PDF), Edit works before the decision, Reject sends
// nothing, and a failed send stays approved + retryable.
// Own collection (wa_quotation_sends) — never in the generic /api/db
// allow-list, so an approved row can never be inserted directly.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');
const waLocal = require('../lib/wa-local');
const { buildQuotationPDF } = require('../lib/pdfgen');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const COLLECTION = 'wa_quotation_sends';
const DECIDED_CAP = 20;
const EDITABLE = ['sendType', 'phone', 'jid', 'messageText'];

function _list() {
  const col = db.collection(COLLECTION);
  return Array.isArray(col) ? col.slice() : [];
}

function _pending(list) {
  return list
    .filter((s) => s && s.status === 'pending')
    .sort((a, b) => String(a.created || '').localeCompare(String(b.created || '')));
}

function _decided(list) {
  return list
    .filter((s) => s && (s.status === 'approved' || s.status === 'rejected'))
    .sort((a, b) => String(b.decidedAt || b.updated || '').localeCompare(String(a.decidedAt || a.updated || '')))
    .slice(0, DECIDED_CAP);
}

function _fail(message, code, status) {
  const e = new Error(message);
  e.code = code;
  e.status = status || (code === 'NOT_FOUND' ? 404 : (code === 'DECIDED' || code === 'DUPLICATE') ? 409 : 400);
  throw e;
}

function _escError(res, e) {
  const status = (e && (e.status || (e.code === 'NOT_FOUND' ? 404 : e.code === 'DECIDED' || e.code === 'DUPLICATE' ? 409 : 400))) || 400;
  res.status(status).json({ ok: false, error: e.message, code: (e && e.code) || undefined });
}

function _find(list, id) {
  const s = list.find((r) => r && String(r.id) === String(id));
  if (!s) _fail('quotation send not found', 'NOT_FOUND');
  return s;
}

// Medium Arabic summary — greeting, up to 10 items (+ overflow),
// total, validity, signature, TAX ID. Deterministic for tests, and
// fully self-contained so the unit test can vm-execute the function
// slice on its own.
function buildSummary(q) {
  const qq = q || {};
  const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const maxItems = 10;
  const lines = ['أهلاً ' + (qq.client || '') + ' 👋', 'عرض السعر #' + (qq.id || '')];
  const items = (qq._items || []).filter((it) => it && String(it.desc || '').trim());
  for (const it of items.slice(0, maxItems)) {
    lines.push('• ' + it.desc + ' × ' + num(it.qty || 1) + ' — ' + num(it.price) + ' EGP');
  }
  if (items.length > maxItems) lines.push('• و' + (items.length - maxItems) + ' أصناف أخرى');
  const sum = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const total = (qq.total !== undefined && qq.total !== null && qq.total !== '') ? Number(qq.total) : sum;
  lines.push('الإجمالي: ' + num(total) + ' EGP');
  if (qq.validUntil) lines.push('العرض ساري حتى: ' + qq.validUntil);
  lines.push('— OPTECH IT Solutions');
  lines.push('الرقم الضريبي: 623-715-449');
  return lines.join('\n');
}

function _normalize(v) { return String(v || '').replace(/[^0-9]/g, ''); }

function _pdfFilename(q) {
  const client = String((q && q.client) || 'Client').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
  const num = String((q && q.id) || '000').replace(/[^a-zA-Z0-9_\-]/g, '_');
  const date = String((q && q.date) || '').replace(/-/g, '').replace(/\//g, '');
  return `${client}_QUO-${num}_${date}.pdf`;
}

function _emit(s) {
  try {
    if (typeof waLocal.emitChat !== 'function') return;
    waLocal.emitChat({
      quotationSend: {
        id: s.id, status: s.status, sendType: s.sendType, quotationId: s.quotationId,
        sent: s.sent, customerName: s.customerName || ''
      }
    });
  } catch (_) { /* best effort — the card reloads on the next event */ }
}

// Decision first, send second: a dead WhatsApp connection must never
// roll the owner's decision back. Sets s.sent (true | false).
async function _send(s) {
  try {
    const q = db.collection('quotations').find((x) => x && String(x.id) === String(s.quotationId));
    if (s.sendType === 'pdf') {
      if (!q) throw new Error('quotation not found');
      const pdf = buildQuotationPDF(q);
      await waLocal.sendDocument(s.jid, { data: Buffer.from(pdf, 'utf8').toString('base64'), name: _pdfFilename(q), mime: 'application/pdf' }, s.messageText || '');
    } else {
      await waLocal.sendText(s.jid, s.messageText || '');
    }
    s.sent = true;
  } catch (_) {
    s.sent = false;
  }
}

// Single queue gate: the HTTP POST / and the AI agent (add_quotation
// chain + propose_quotation_send) all call this. Never sends.
// input: { quotationId, sendType?, jid?, phone?, messageText? }
async function createPending(input) {
  const body = input || {};
  const quotationId = String(body.quotationId || '').trim();
  const q = quotationId ? db.get('quotations', quotationId) : null;
  if (!q) _fail('quotation not found', 'NOT_FOUND');
  const sendType = body.sendType === 'pdf' ? 'pdf' : 'text';
  const phone = _normalize(body.phone || q.phone || '');
  let jid = String(body.jid || '').trim();
  if (!phone && !jid) _fail('No phone number for this client — add it first', 'NO_PHONE', 400);
  if (!jid && phone) jid = waLocal.normalizePhone(phone) + '@s.whatsapp.net';
  const list = _list();
  const dup = list.find((r) => r && String(r.quotationId) === String(quotationId) && r.sendType === sendType &&
    (r.status === 'pending' || (r.status === 'approved' && r.sent === false)));
  if (dup) _fail('This quotation send is already waiting for approval', 'DUPLICATE');
  const nowIso = new Date().toISOString();
  const record = {
    id: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    status: 'pending',
    sendType,
    quotationId: String(q.id),
    jid,
    phone: phone || String(body.phone || q.phone || ''),
    customerName: String(q.client || ''),
    messageText: String(body.messageText || '').trim() || buildSummary(q),
    created: nowIso,
    updated: nowIso,
    decidedAt: '',
    decidedBy: '',
    sent: null,
    ownerNote: ''
  };
  list.push(record);
  await db.setCollection(COLLECTION, list);
  _emit(record);
  return { ok: true, send: record };
}

router.get('/', requireWa, (req, res) => {
  const list = _list();
  res.json({ ok: true, pending: _pending(list), decided: _decided(list) });
});

router.post('/', requireWa, async (req, res) => {
  try {
    const r = await createPending(req.body || {});
    res.json(r);
  } catch (e) { _escError(res, e); }
});

router.post('/:id/approve', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (s.status !== 'pending') _fail('quotation send already decided', 'DECIDED');
    s.status = 'approved';
    s.decidedAt = new Date().toISOString();
    s.decidedBy = (req.user && req.user.username) || '';
    s.updated = s.decidedAt;
    await db.setCollection(COLLECTION, list);   // the decision is committed first
    await _send(s);                              // best effort — sets s.sent
    await db.setCollection(COLLECTION, list);   // persist the sent flag
    _emit(s);
    res.json({ ok: true, send: s, sent: s.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.post('/:id/reject', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (s.status !== 'pending') _fail('quotation send already decided', 'DECIDED');
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    s.status = 'rejected';
    s.ownerNote = note;
    s.decidedAt = new Date().toISOString();
    s.decidedBy = (req.user && req.user.username) || '';
    s.updated = s.decidedAt;
    // Reject sends NOTHING to the customer.
    await db.setCollection(COLLECTION, list);
    _emit(s);
    res.json({ ok: true, send: s });
  } catch (e) { _escError(res, e); }
});

router.put('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (s.status !== 'pending') _fail('quotation send already decided', 'DECIDED');
    const body = req.body || {};
    const next = {};
    for (const k of EDITABLE) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (next.sendType !== undefined) next.sendType = next.sendType === 'pdf' ? 'pdf' : 'text';
    if (next.phone !== undefined) next.phone = _normalize(next.phone);
    // A phone change re-derives the jid unless a jid is given explicitly.
    if (next.phone !== undefined && next.jid === undefined) {
      next.jid = next.phone ? waLocal.normalizePhone(next.phone) + '@s.whatsapp.net' : '';
    }
    if (next.jid !== undefined && !next.jid && s.phone) {
      next.jid = waLocal.normalizePhone(s.phone) + '@s.whatsapp.net';
    }
    const finalPhone = next.phone !== undefined ? next.phone : s.phone;
    const finalJid = next.jid !== undefined ? next.jid : s.jid;
    if (!finalPhone && !finalJid) _fail('No phone number for this client — add it first', 'NO_PHONE', 400);
    Object.assign(s, next); // status is deliberately NOT editable
    s.updated = new Date().toISOString();
    await db.setCollection(COLLECTION, list);
    _emit(s);
    res.json({ ok: true, send: s });
  } catch (e) { _escError(res, e); }
});

router.post('/:id/retry', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (!(s.status === 'approved' && s.sent === false)) _fail('only a failed send can be retried', 'DECIDED');
    await _send(s);
    s.updated = new Date().toISOString();
    await db.setCollection(COLLECTION, list);
    _emit(s);
    res.json({ ok: true, send: s, sent: s.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.delete('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('quotation send not found', 'NOT_FOUND');
    if (list[idx].status === 'approved') _fail('approved sends are history — edit before approving instead', 'DECIDED');
    const removed = list[idx];
    list.splice(idx, 1);
    await db.setCollection(COLLECTION, list);
    _emit(Object.assign({}, removed, { status: 'deleted' }));
    res.json({ ok: true });
  } catch (e) { _escError(res, e); }
});

// Shared with the AI agent so both paths use one queue gate.
router.buildSummary = buildSummary;
router.createPending = createPending;
module.exports = router;
```

- [ ] **Step 4: Mount the route** — `server/index.js`, directly after the `wa-appointments` mount (line ~188):

```js
app.use('/api/wa-appointments', require('./routes/wa-appointments'));
app.use('/api/wa-quotation-sends', require('./routes/wa-quotation-sends'));
```

- [ ] **Step 5: Add the permission mapping** — `server/lib/collection-perms.js`:

```js
  wa_appointments: 'whatsapp',
  wa_quotation_sends: 'whatsapp'
```

- [ ] **Step 6: Run the tests**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: 2 passing.

---

### Task 2: Agent wiring (`ai-agent.js`, `wa-ai.js`, `wa-ai` route)

**Files:**
- Modify: `server/routes/ai-agent.js`
- Modify: `server/lib/wa-ai.js`
- Modify: `server/routes/wa-ai.js`
- Modify: `tests/wa-quotation-send.test.js` (append route auth + agent source + agent chain tests)

**Interfaces:**
- `executeTool(tool, params, user, ctx)` — `ctx = { jid }` optional; `add_quotation` returns `{ ok, record, summary, quotationSend }` and chains `quotationSends.createPending({ quotationId: record.id, jid: ctx.jid })` inside try/catch.
- `propose_quotation_send` tool: params `{ quotationId, sendType?, jid?, phone?, messageText? }`, RBAC `canWriteCollection(user, 'wa_quotation_sends')`, delegates to `createPending`, never sends.
- `POST /api/wa-ai/apply` forwards `{ jid }` from `req.body.jid` or `params.jid` as `ctx` and returns `quotationSend` when present.
- `autoReply` calls `exec(action.tool, action.params || {}, { username: 'ai', role: 'admin' }, { jid })`.
- Prompt line carries the holding wording and the never-claim-sent guard.

- [ ] **Step 1: Add the failing tests** — append to `tests/wa-quotation-send.test.js`:

```js
test('route: 401 without a token; fresh DB lists are empty', async () => {
  const srv = await startServer();
  try {
    const un = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends');
    assert.equal(un.status, 401);
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const r = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, pending: [], decided: [] });
  } finally { await srv.stop(); }
});

test('agent: propose_quotation_send tool, add_quotation chain, apply jid, prompt wording', () => {
  assert.match(agentSrc, /name: 'propose_quotation_send'/, 'tool is offered to the model');
  const tool = agentSrc.slice(agentSrc.indexOf("case 'propose_quotation_send'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(tool.length > 0, 'executeTool handles propose_quotation_send');
  assert.match(tool, /canWriteCollection\(user, 'wa_quotation_sends'\)/, 'RBAC like every write tool');
  assert.match(tool, /createPending\(/, 'delegates to the shared queue gate');
  assert.ok(!tool.includes('sendText') && !tool.includes('sendDocument'), 'the tool never sends');

  assert.match(agentSrc, /function executeTool\(tool, params, user, ctx\)/, 'ctx carries the chat jid');
  const addQ = agentSrc.slice(agentSrc.indexOf("case 'add_quotation'"), agentSrc.indexOf("case 'add_inventory_item'"));
  assert.match(addQ, /ctx && ctx\.jid/, 'chain only for chat-driven quotations');
  assert.match(addQ, /createPending\(/, 'reuses the one queue gate');
  assert.match(addQ, /quotationSend/, 'the pending row comes back to the caller');
  assert.match(addQ, /try \{[\s\S]*catch/, 'a queue failure never blocks the save');

  assert.match(waAiRouteSrc, /req\.body\.jid/, '/apply reads the open chat jid');
  assert.match(waAiRouteSrc, /executeTool\(tool, params \|\| \{\}, req\.user,/, 'ctx is forwarded');
  assert.match(waAiRouteSrc, /quotationSend/, 'the pending row is returned to the UI');

  assert.ok(waAiSrc.includes('عرض السعر جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍'), 'holding wording for the customer');
  assert.ok(waAiSrc.includes('NEVER tell the customer the quotation was already sent'), 'never claim already sent');
  assert.ok(waAiSrc.includes('propose_quotation_send'), 'resend path offered in the prompt');
  assert.match(waAiSrc, /exec\(action\.tool, action\.params \|\| \{\}, \{ username: 'ai', role: 'admin' \}, \{ jid \}\)/, 'auto mode passes the chat jid');
});

test('integration: agent add_quotation with jid queues a pending send; propose_quotation_send tool', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const jid = '201012345678@s.whatsapp.net';
    const r = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_quotation', jid, params: { client: 'عميل البوت', phone: '01012345678', items: [{ desc: 'شاشة 55', qty: 1, price: 20000 }] } }
    });
    assert.equal(r.data.ok, true, 'quotation saved');
    assert.ok(r.data.data && r.data.data.id, 'record returned');
    assert.ok(r.data.quotationSend && r.data.quotationSend.id, 'pending send returned with the save');
    assert.equal(r.data.quotationSend.status, 'pending');
    assert.equal(r.data.quotationSend.quotationId, r.data.data.id);
    assert.equal(r.data.quotationSend.jid, jid, 'the open chat jid is the recipient');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(list.data.pending.length, 1, 'the pending row is listed for the owner');
    assert.ok(list.data.pending[0].messageText.includes('أهلاً عميل البوت'), 'Arabic summary pre-built');

    // Same quotation + sendType is guarded; a different sendType is allowed.
    const dup = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_quotation_send', params: { quotationId: r.data.data.id } }
    });
    assert.equal(dup.data.ok, false, 'duplicate guarded');
    assert.match(dup.data.message, /already waiting for approval/i, 'clear duplicate wording');
    const pdf = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_quotation_send', params: { quotationId: r.data.data.id, sendType: 'pdf' } }
    });
    assert.equal(pdf.data.ok, true, 'second sendType queues separately');
    assert.equal(pdf.data.quotationSend.sendType, 'pdf');

    const bad = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_quotation_send', params: { quotationId: 'NO-SUCH-QUO' } }
    });
    assert.equal(bad.data.ok, false, 'unknown quotation rejected');
    assert.match(bad.data.message, /not found/i);
  } finally { await srv.stop(); }
});
```

- [ ] **Step 2: Run and watch them fail**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: the new agent/route assertions FAIL (tool + ctx + chain not implemented yet); tests 1–2 still pass.

- [ ] **Step 3: Wire `server/routes/ai-agent.js`**

1. Add the shared gate import after the `db` require (line ~7):

```js
const quotationSends = require('./wa-quotation-sends');
```

2. Add the tool definition in `TOOL_DEFS` right after the `propose_appointment` object (line ~133):

```js
  {
    name: 'propose_quotation_send',
    desc: 'Queue a quotation to be sent to the customer on WhatsApp — waits for owner approval, never sends directly',
    params: {
      quotationId: 'string, required — the quotation id (e.g. QUO-260001)',
      sendType: 'string — text (default) | pdf',
      jid: 'string — the WhatsApp chat id from the CHAT line',
      phone: 'string — customer phone override',
      messageText: 'string — custom message text (defaults to the Arabic summary)'
    }
  },
```

3. Change the executor signature (line ~310):

```js
function executeTool(tool, params, user, ctx) {
```

4. Replace the `add_quotation` return (lines ~407–412) with the chained version:

```js
      return db.write().then(async () => {
        let summary = `Quotation created for ${record.client}, total EGP ${total.toFixed(2)}`;
        if (invAdded) summary += ` | ${invAdded} item(s) auto-added to inventory`;
        // Phase 6 send gate: a chat-driven quotation parks a pending
        // send for the owner to approve. A duplicate or a phone-less
        // quotation never blocks the save.
        let quotationSend = null;
        if (ctx && ctx.jid) {
          try {
            const r = await quotationSends.createPending({ quotationId: record.id, jid: ctx.jid });
            quotationSend = r && r.send ? r.send : null;
          } catch (_) { /* queue failure never blocks the quotation */ }
        }
        return { ok: true, record, summary, quotationSend };
      });
```

5. Add the `propose_quotation_send` case immediately before `case 'add_customer':` (line ~536):

```js
    case 'propose_quotation_send': {
      if (!canWriteCollection(user, 'wa_quotation_sends')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing whatsapp permission.' });
      }
      const quotationId = String(params.quotationId || '').trim();
      if (!quotationId) {
        return Promise.resolve({ ok: false, summary: 'propose_quotation_send needs quotationId.' });
      }
      const jid = String(params.jid || (ctx && ctx.jid) || '').trim();
      return quotationSends.createPending({
        quotationId,
        sendType: params.sendType === 'pdf' ? 'pdf' : 'text',
        jid,
        phone: params.phone || '',
        messageText: params.messageText || ''
      }).then((r) => ({
        ok: true,
        quotationSend: r.send,
        summary: 'Quotation send queued for owner approval (pending): #' + r.send.quotationId + ' — ' + r.send.sendType
      })).catch((e) => ({ ok: false, summary: e.message }));
    }

```

- [ ] **Step 4: Forward `jid` in `server/routes/wa-ai.js`** — replace the `/apply` handler body (lines ~40–47):

```js
router.post('/apply', requireWa, async (req, res) => {
  const { tool, params } = req.body || {};
  if (!tool) return res.status(400).json({ ok: false, error: 'tool is required' });
  try {
    const jid = String((req.body && req.body.jid) || (params && params.jid) || '').trim();
    const result = await aiAgent.executeTool(tool, params || {}, req.user, jid ? { jid } : {});
    const payload = { ok: result.ok !== false, message: result.summary, data: result.data || result.record };
    // Phase 6: the add_quotation chain parks a pending send here.
    if (result.quotationSend) payload.quotationSend = result.quotationSend;
    res.json(payload);
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});
```

- [ ] **Step 5: Prompt line + auto-mode ctx in `server/lib/wa-ai.js`**

1. In `buildMessages`, right after the `'Use ONLY the products/prices below; …'` line (line ~284), insert:

```js
      'QUOTATIONS: after add_quotation, reply that the quotation is ready and will be sent to the customer after management approval — e.g. "عرض السعر جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍". NEVER tell the customer the quotation was already sent. If the customer asks to resend an existing quotation, use action={"tool":"propose_quotation_send","params":{"quotationId":"<id>","sendType":"text|pdf"}} — it also waits for owner approval.',
```

2. In `autoReply` (line ~400), pass the chat jid as `ctx`:

```js
        await exec(action.tool, action.params || {}, { username: 'ai', role: 'admin' }, { jid });
```

- [ ] **Step 6: Run the test file**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: 6 passing.

---

### Task 3: WhatsApp section card + SSE + `waAiApply` jid

**Files:**
- Modify: `public/js/modules/whatsapp.js`
- Modify: `tests/wa-quotation-send.test.js` (append frontend card test)

**Interfaces:**
- New globals in `whatsapp.js`: `waQsLoad()`, `waQsRender()`, `waQsApprove(id)`, `waQsReject(id)`, `waQsEditSave(id)`, `waQsRetry(id)`, `waQsPreviewToggle/EditToggle/EditCancel/RejectToggle/RejectCancel`, `_waQsEvent(d)`.
- State: `let _waQs = { pending: [], decided: [], editing: '', rejecting: '', showing: '' };`
- Markup ids: `#wa-qs-card`, `#wa-qs-badge`, `#wa-qs-pending`, `#wa-qs-recent`.
- Reuses `.wa-appt-row` / `.wa-appt-chip` (no CSS change) and `icon('document')`.
- SSE branch in `_waInboxEvent` next to `d.appointment`.
- `renderWhatsApp` calls `waQsLoad()` after `waApptLoad()`.
- `waAiApply` sends `jid: _waInbox.jid || ''`, toasts the queued message when `r.quotationSend` is returned, then reloads `waQsLoad()`.

- [ ] **Step 1: Add the failing test** — append to `tests/wa-quotation-send.test.js`:

```js
test('frontend: quotation-sends card, actions, SSE handler, waAiApply jid, no setInterval', () => {
  assert.ok(waSrc.includes('id="wa-qs-card"'), 'card markup exists');
  assert.ok(waSrc.indexOf('id="wa-qs-card"') > waSrc.indexOf('id="wa-appt-card"'), 'card sits after appointments');
  assert.match(waSrc, /id="wa-qs-badge"/, 'pending badge');
  assert.match(waSrc, /id="wa-qs-pending"/, 'pending list');
  assert.match(waSrc, /id="wa-qs-recent"/, 'recent list');
  for (const fn of ['waQsLoad', 'waQsRender', 'waQsApprove', 'waQsReject', 'waQsEditSave', 'waQsRetry', '_waQsEvent']) {
    assert.match(waSrc, new RegExp('(async )?function ' + fn + '\\('), fn + ' defined as a global function');
  }
  const render = waSrc.slice(waSrc.indexOf('function renderWhatsApp('));
  assert.match(render, /waQsLoad\(\)/, 'card loads on render');
  assert.match(waSrc, /if \(d && d\.quotationSend\) \{ _waQsEvent\(d\.quotationSend\); return; \}/, 'SSE rides the chat stream');
  assert.match(waSrc, /Retry sending/, 'failed sends are retryable from the card');
  assert.match(waSrc, /waEscOpenChat\(/, 'recent rows open the chat');
  assert.match(waSrc, /wa-qs-type-/, 'edit form exposes the send type');
  assert.match(waSrc, /wa-qs-phone-/, 'edit form exposes the phone');
  assert.match(waSrc, /wa-qs-msg-/, 'edit form exposes the message text');

  const apply = waSrc.slice(waSrc.indexOf('async function waAiApply()'), waSrc.indexOf('// ── Agent escalations'));
  assert.match(apply, /jid: _waInbox\.jid \|\| ''/, 'apply forwards the open chat jid');
  assert.match(apply, /Quotation send queued for owner approval/, 'queue toast');
  assert.match(apply, /waQsLoad\(\)/, 'card reloads after apply');
  assert.ok(!/setInterval/.test(waSrc), 'SSE only — no polling');
});
```

- [ ] **Step 2: Run and watch it fail**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: the new frontend test FAILS (card/functions missing).

- [ ] **Step 3: Add the SSE branch** — in `_waInboxEvent` (line ~1510), after the appointment branch:

```js
  // Owner decisions on quotation sends ride it too (Phase 6 gate).
  if (d && d.quotationSend) { _waQsEvent(d.quotationSend); return; }
```

- [ ] **Step 4: Add the card logic** — insert right after `function _waApptEvent() { waApptLoad(); }` (line ~2606, before `function renderWhatsApp`):

```js
// ── Quotation sends (Phase 6) ──────────────────────────────────
// No quotation reaches a customer until the owner approves the send
// here. Approve sends immediately (Arabic summary or PDF); Edit works
// before the decision; Reject sends nothing; a failed send stays
// approved with Retry. SSE only — no polling.
let _waQs = { pending: [], decided: [], editing: '', rejecting: '', showing: '' };

async function waQsLoad() {
  const r = await DbClient.fetch('/api/wa-quotation-sends');
  if (!r || !r.ok) return;
  _waQs.pending = Array.isArray(r.pending) ? r.pending : [];
  _waQs.decided = Array.isArray(r.decided) ? r.decided : [];
  waQsRender();
}

function _waQsTypeChip(type) {
  const pdf = type === 'pdf';
  return `<span class="wa-appt-chip" style="background:${pdf ? '#c62828' : '#128c4b'};">${esc(pdf ? __('PDF') : __('Text'))}</span>`;
}

function _waQsStatusChip(s) {
  if (s.status === 'rejected') return `<span class="wa-appt-chip" style="background:#6b7c71;">${esc(__('Rejected'))}</span>`;
  if (s.sent === false) return `<span class="wa-appt-chip" style="background:#c62828;">${esc(__('Not sent'))}</span>`;
  return `<span class="wa-appt-chip" style="background:#2e7d32;">${esc(__('Sent'))}</span>`;
}

function _waQsPendingRow(s) {
  const id = String(s.id);
  const editing = _waQs.editing === id;
  const rejecting = _waQs.rejecting === id;
  const showing = _waQs.showing === id;
  return `<div class="wa-appt-row">
    ${_waQsTypeChip(s.sendType)}
    <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(s.customerName || s.phone || '')}</strong>
    <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">#${esc(String(s.quotationId || ''))} · ${esc(String(s.phone || ''))}</span>
    <span style="flex:1;"></span>
    <button class="btn-primary" onclick="waQsApprove('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Approve')}</button>
    <button onclick="waQsEditToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Edit')}</button>
    <button onclick="waQsRejectToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Reject')}</button>
    <button onclick="waQsPreviewToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${esc(showing ? __('Hide message') : __('Message preview'))}</button>
    ${showing ? `<div style="flex-basis:100%;font-size:12px;color:var(--text-main,#1a241d);white-space:pre-wrap;background:var(--bg-gray,#f8faf9);border:1px solid var(--border-color,#e2e8e4);border-radius:8px;padding:9px 11px;margin-top:6px;">${esc(String(s.messageText || ''))}</div>` : ''}
    ${editing ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:flex-start;flex-wrap:wrap;">
        <select id="wa-qs-type-${id}" style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
          <option value="text"${s.sendType !== 'pdf' ? ' selected' : ''}>${esc(__('Text'))}</option>
          <option value="pdf"${s.sendType === 'pdf' ? ' selected' : ''}>${esc(__('PDF'))}</option>
        </select>
        <input id="wa-qs-phone-${id}" type="tel" dir="ltr" value="${esc(String(s.phone || ''))}" placeholder="${esc(__('Client phone number'))}"
          style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
        <textarea id="wa-qs-msg-${id}" rows="4" dir="auto"
          style="flex:1;min-width:200px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;">${esc(String(s.messageText || ''))}</textarea>
        <div style="display:flex;gap:6px;">
          <button class="btn-primary" onclick="waQsEditSave('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Save')}</button>
          <button onclick="waQsEditCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
        </div>
      </div>` : ''}
    ${rejecting ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:flex-start;">
        <textarea id="wa-qs-note-${id}" rows="2" dir="auto" placeholder="${esc(__('Reject reason (optional)'))}"
          style="flex:1;min-width:180px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;"></textarea>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <button class="btn-primary" onclick="waQsReject('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Confirm reject')}</button>
          <button onclick="waQsRejectCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
        </div>
      </div>` : ''}
  </div>`;
}

function _waQsDecidedRow(s) {
  const id = String(s.id);
  const retry = s.status === 'approved' && s.sent === false;
  return `<div class="wa-appt-row">
    ${_waQsTypeChip(s.sendType)}
    ${_waQsStatusChip(s)}
    <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(s.customerName || s.phone || '')}</strong>
    <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">#${esc(String(s.quotationId || ''))}</span>
    <span style="flex:1;"></span>
    ${retry ? `<button class="btn-primary" onclick="waQsRetry('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Retry sending')}</button>` : ''}
    <button onclick="waEscOpenChat('${esc(String(s.jid || ''))}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Open chat')}</button>
  </div>`;
}

function waQsRender() {
  const badge = document.getElementById('wa-qs-badge');
  const n = _waQs.pending.length;
  if (badge) {
    badge.textContent = n ? String(n) : '';
    badge.style.display = n ? 'inline-flex' : 'none';
  }
  const pend = document.getElementById('wa-qs-pending');
  if (pend) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Pending')}</div>`;
    pend.innerHTML = head + (_waQs.pending.length
      ? _waQs.pending.map(_waQsPendingRow).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No pending quotation sends')}</div>`);
  }
  const rec = document.getElementById('wa-qs-recent');
  if (rec) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Recent')}</div>`;
    rec.innerHTML = head + (_waQs.decided.length
      ? _waQs.decided.map(_waQsDecidedRow).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No recent quotation sends')}</div>`);
  }
}

function waQsPreviewToggle(id) { _waQs.showing = _waQs.showing === String(id) ? '' : String(id); waQsRender(); }
function waQsEditToggle(id) { _waQs.editing = String(id); _waQs.rejecting = ''; waQsRender(); }
function waQsEditCancel() { _waQs.editing = ''; waQsRender(); }
function waQsRejectToggle(id) { _waQs.rejecting = String(id); _waQs.editing = ''; waQsRender(); }
function waQsRejectCancel() { _waQs.rejecting = ''; waQsRender(); }

async function waQsApprove(id) {
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id) + '/approve', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the quotation send'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Quotation send approved'), r.sent === false ? 'warn' : 'success');
  waQsLoad();
}

async function waQsReject(id) {
  const ta = document.getElementById('wa-qs-note-' + id);
  const note = ta ? String(ta.value || '').trim() : '';
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id) + '/reject', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the quotation send'), 'error'); return; }
  toast(__('Quotation send rejected'), 'success');
  _waQs.rejecting = '';
  waQsLoad();
}

async function waQsEditSave(id) {
  const t = document.getElementById('wa-qs-type-' + id);
  const p = document.getElementById('wa-qs-phone-' + id);
  const m = document.getElementById('wa-qs-msg-' + id);
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sendType: t ? t.value : 'text', phone: p ? p.value : '', messageText: m ? m.value : '' })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the quotation send'), 'error'); return; }
  _waQs.editing = '';
  toast(__('Quotation send updated'), 'success');
  waQsLoad();
}

async function waQsRetry(id) {
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id) + '/retry', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the quotation send'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Sent'), r.sent === false ? 'warn' : 'success');
  waQsLoad();
}

// SSE: a quotation-send change rides the chat stream as { quotationSend }.
function _waQsEvent(d) { waQsLoad(); }
```

- [ ] **Step 5: Add the card markup** — in `renderWhatsApp`, right after the closing `</div>` of `#wa-appt-card` (line ~2734, before `#wa-biz-card`):

```html
      <div id="wa-qs-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#128c4b;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('document')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Quotation sends')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Quotations waiting for your approval before they reach the customer')}</div>
          </div>
          <span id="wa-qs-badge" style="display:none;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#128c4b;color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center;"></span>
        </div>
        <div id="wa-qs-pending" style="margin-top:6px;"></div>
        <div id="wa-qs-recent" style="margin-top:12px;border-top:1px solid var(--border-color,#e2e8e4);padding-top:10px;"></div>
      </div>
```

- [ ] **Step 6: Load the card on render** — in `renderWhatsApp`, after `waApptLoad();` (line ~2755), add:

```js
  waQsLoad();
```

- [ ] **Step 7: Update `waAiApply`** — replace the function body (lines ~2372–2383):

```js
async function waAiApply() {
  if (!_waAi.action) return;
  const action = _waAi.action;
  const r = await DbClient.fetch('/api/wa-ai/apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: action.tool, params: action.params || {}, jid: _waInbox.jid || '' })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Action failed'), 'error'); return; }
  toast(r.quotationSend ? __('Quotation send queued for owner approval') : (r.message || __('Action applied')), 'success');
  _waAiDismissAction();
  if (typeof loadCollection === 'function') loadCollection('leads');
  if (typeof loadCollection === 'function') loadCollection('quotations');
  waQsLoad();
}
```

- [ ] **Step 8: Run the test file**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: 7 passing.

---

### Task 4: Integration coverage — manual lifecycle, guards, reject/delete

**Files:**
- Modify: `tests/wa-quotation-send.test.js` (append three integration tests)

No production code added here unless a test reveals a gap in Task 1's route.

- [ ] **Step 1: Append the three integration tests**

```js
test('integration: manual lifecycle — propose, list, approve while offline, retry', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const q = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_quotation', params: { client: 'شركة النيل', phone: '01012345678', items: [{ desc: 'شاشة 55', qty: 2, price: 10000 }] } }
    });
    const qid = q.data.data.id;

    const created = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid } });
    assert.equal(created.status, 200);
    assert.equal(created.data.ok, true);
    const send = created.data.send;
    assert.equal(send.status, 'pending');
    assert.equal(send.sendType, 'text', 'text summary is the default');
    assert.equal(send.quotationId, qid);
    assert.equal(send.phone, '01012345678');
    assert.equal(send.jid, '201012345678@s.whatsapp.net', 'jid derived from the quotation phone');
    assert.equal(send.sent, null, 'nothing sent before approval');
    assert.ok(send.messageText.includes('أهلاً شركة النيل 👋'), 'Arabic summary built');
    assert.ok(send.messageText.includes('الإجمالي: 20,000 EGP'), 'total from the quotation');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(list.data.pending.length, 1);
    assert.equal(list.data.pending[0].id, send.id);

    // The test server has no live WhatsApp: the decision commits first,
    // the send fails cleanly, and Retry stays available.
    const ap = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap.status, 200);
    assert.equal(ap.data.ok, true);
    assert.equal(ap.data.sent, false, 'offline send reported as failed');
    assert.equal(ap.data.send.status, 'approved', 'the decision is not rolled back');
    assert.equal(ap.data.send.sent, false);

    const after = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(after.data.pending.length, 0, 'left the pending list');
    assert.equal(after.data.decided.length, 1);
    assert.equal(after.data.decided[0].status, 'approved');

    const retry = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + send.id + '/retry', { token: tok, body: {} });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.sent, false, 'still offline');
    assert.equal(retry.data.send.status, 'approved');

    // Retrying anything that is not a failed send is refused.
    const pdf = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid, sendType: 'pdf' } });
    assert.equal(pdf.data.ok, true, 'a different sendType is a separate row');
    assert.equal(pdf.data.send.sendType, 'pdf');
    const bad = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + pdf.data.send.id + '/retry', { token: tok, body: {} });
    assert.equal(bad.status, 409, 'only a failed send can be retried');
    assert.equal(bad.data.code, 'DECIDED');

    // The collection is never writable through the generic data API.
    const generic = await api(srv.baseUrl, 'POST', '/api/db/wa_quotation_sends', { token: tok, body: [] });
    assert.equal(generic.status, 400, 'generic data API refuses the gated collection');
  } finally { await srv.stop(); }
});

test('integration: duplicate guard, phone-less refusal, edit before vs after decision', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const q = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_quotation', params: { client: 'Sara', phone: '01012345678', items: [{ desc: 'شاشة', qty: 1, price: 5000 }] } }
    });
    const qid = q.data.data.id;

    const first = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid } });
    assert.equal(first.data.ok, true);

    const dup = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid } });
    assert.equal(dup.status, 409, 'same quotation + sendType is blocked');
    assert.equal(dup.data.code, 'DUPLICATE');
    assert.match(dup.data.error, /already waiting for approval/i);

    // Edit before the decision: type, phone (re-derives jid) and message.
    const upd = await api(srv.baseUrl, 'PUT', '/api/wa-quotation-sends/' + first.data.send.id, {
      token: tok, body: { sendType: 'pdf', phone: '01111111111', messageText: 'رسالة مخصصة' }
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.send.status, 'pending', 'status is never editable');
    assert.equal(upd.data.send.sendType, 'pdf');
    assert.equal(upd.data.send.phone, '01111111111');
    assert.equal(upd.data.send.jid, '201111111111@s.whatsapp.net', 'phone change re-derives the jid');
    assert.equal(upd.data.send.messageText, 'رسالة مخصصة');

    // A text row is separate from the now-pdf row.
    const text = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid, sendType: 'text' } });
    assert.equal(text.data.ok, true, 'a different sendType queues separately');

    // Decide the pdf row, then edits and the same-type re-propose are refused.
    const ap = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + first.data.send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap.data.send.status, 'approved');
    const late = await api(srv.baseUrl, 'PUT', '/api/wa-quotation-sends/' + first.data.send.id, { token: tok, body: { messageText: 'بعد الموافقة' } });
    assert.equal(late.status, 409, 'decided rows are frozen');
    assert.equal(late.data.code, 'DECIDED');
    const again = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid, sendType: 'pdf' } });
    assert.equal(again.status, 409, 'a failed approved send still blocks a duplicate');
    assert.equal(again.data.code, 'DUPLICATE');

    // No phone and no jid: refused before a row is created.
    const bare = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'add_quotation', params: { client: 'بلا رقم', items: [{ desc: 'شاشة', qty: 1, price: 100 }] } }
    });
    const noPhone = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: bare.data.data.id } });
    assert.equal(noPhone.status, 400);
    assert.equal(noPhone.data.code, 'NO_PHONE');
    assert.match(noPhone.data.error, /No phone number/);
  } finally { await srv.stop(); }
});

test('integration: reject stores the note and sends nothing; 404s; delete rules', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const mk = async (phone) => (await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'add_quotation', params: { client: 'عميل', phone, items: [{ desc: 'صنف', qty: 1, price: 1000 }] } }
    })).data.data.id;
    const q1 = await mk('01012345678');
    const q2 = await mk('01098765432');

    const p1 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: q1 } });
    const rej = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + p1.data.send.id + '/reject', { token: tok, body: { note: '  السعر غلط  ' } });
    assert.equal(rej.status, 200);
    assert.equal(rej.data.send.status, 'rejected');
    assert.equal(rej.data.send.ownerNote, 'السعر غلط', 'note trimmed and kept internal');
    assert.equal(rej.data.send.sent, null, 'reject sends nothing to the customer');

    const afterRej = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(afterRej.data.pending.length, 0);
    assert.equal(afterRej.data.decided[0].status, 'rejected');

    // 404s for unknown ids and unknown quotations.
    const noApprove = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/nope/approve', { token: tok, body: {} });
    assert.equal(noApprove.status, 404);
    assert.equal(noApprove.data.code, 'NOT_FOUND');
    const noPut = await api(srv.baseUrl, 'PUT', '/api/wa-quotation-sends/nope', { token: tok, body: { messageText: 'x' } });
    assert.equal(noPut.status, 404);
    const noDel = await api(srv.baseUrl, 'DELETE', '/api/wa-quotation-sends/nope', { token: tok });
    assert.equal(noDel.status, 404);
    const noQuo = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: 'NO-SUCH' } });
    assert.equal(noQuo.status, 404);
    assert.equal(noQuo.data.code, 'NOT_FOUND');

    // Delete: pending is allowed, approved is history.
    const p2 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: q2 } });
    const del = await api(srv.baseUrl, 'DELETE', '/api/wa-quotation-sends/' + p2.data.send.id, { token: tok });
    assert.equal(del.status, 200);
    assert.equal(del.data.ok, true);

    const p3 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: q2, sendType: 'pdf' } });
    const ap3 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + p3.data.send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap3.data.send.status, 'approved');
    const delApproved = await api(srv.baseUrl, 'DELETE', '/api/wa-quotation-sends/' + p3.data.send.id, { token: tok });
    assert.equal(delApproved.status, 409, 'approved sends are history');
    assert.equal(delApproved.data.code, 'DECIDED');
  } finally { await srv.stop(); }
});
```

- [ ] **Step 2: Run the test file**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: 10 passing. If a status/code assertion fails, fix the route in `server/routes/wa-quotation-sends.js` (do NOT weaken the test) and re-run.

---

### Task 5: Four gated entry points + i18n

**Files:**
- Modify: `public/js/modules/quotations.js`
- Modify: `public/js/main.js`
- Modify: `public/js/i18n.js`
- Modify: `tests/wa-quotation-send.test.js` (append entry-point + i18n tests)

**Interfaces:**
- New global in `quotations.js`: `async function qProposeSend(id, sendType)` — validates the client phone, POSTs `{ quotationId, sendType, phone }` to `/api/wa-quotation-sends`, maps `DUPLICATE` to an informational toast, calls `waQsLoad()` on success.
- All four entry points: `qSendWhatsApp(btn)` (save → `qProposeSend(rec.id,'text')`), `qDoneWhatsApp()` (`qProposeSend(qDoneId,'text')`), table row text button (`qProposeSend('${q.id}','text')`, title **Send to Customer**), table row PDF button (`qProposeSend('${q.id}','pdf')`).
- `sendWhatsApp` / `sendWhatsAppPDF` in `main.js` stay untouched for invoices / POs / CRM.

- [ ] **Step 1: Append the failing tests**

```js
test('frontend: all four quotation entry points route through qProposeSend', () => {
  assert.match(qSrc, /async function qProposeSend\(id, sendType\)/, 'the queue helper exists');
  const helper = qSrc.slice(qSrc.indexOf('async function qProposeSend('), qSrc.indexOf('// ═══ Send the quotation to the client on WhatsApp ═══'));
  assert.match(helper, /\/api\/wa-quotation-sends/, 'posts to the gated route');
  assert.match(helper, /DUPLICATE/, 'duplicate reply is handled explicitly');
  assert.match(helper, /This quotation send is already waiting for approval/, 'duplicate toast wording');
  assert.match(helper, /No phone number for this client — add it first/, 'phone checked before queueing');

  const send = qSrc.slice(qSrc.indexOf('async function qSendWhatsApp(btn)'), qSrc.indexOf('// ═══ MOBILE STEPPER WIZARD'));
  assert.ok(!send.includes('web.whatsapp.com'), 'modal no longer opens WhatsApp Web directly');
  assert.ok(!send.includes('/api/wa-local/send'), 'modal no longer sends locally');
  assert.ok(!send.includes('/api/wa-business/send'), 'modal no longer uses the Cloud API directly');
  assert.match(send, /await qProposeSend\(rec\.id,'text'\)/, 'modal queues a text send after saving');

  const done = qSrc.slice(qSrc.indexOf('function qDoneWhatsApp()'), qSrc.indexOf('function qDonePDF()'));
  assert.match(done, /qProposeSend\(qDoneId,'text'\)/, 'done sheet queues a text send');
  assert.ok(done.indexOf('qCloseDoneSheet()') < done.indexOf('qProposeSend('), 'sheet closes before queueing');

  assert.match(mainSrc, /onclick="qProposeSend\('\$\{q\.id\}','text'\)" title="\$\{__\('Send to Customer'\)\}"/, 'row text button queues a send, titled Send to Customer');
  assert.match(mainSrc, /title="\$\{__\('Send PDF via WhatsApp'\)\}" onclick="qProposeSend\('\$\{q\.id\}','pdf'\)"/, 'row PDF button queues a pdf send');
  assert.ok(!/sendWhatsApp\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation rows never send directly');
  assert.ok(!/sendWhatsAppPDF\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation PDF rows never send directly');
  // Invoices, POs and CRM keep the direct senders untouched.
  assert.match(mainSrc, /sendWhatsApp\('\$\{esc\(inv\.phone\|\|''\)\}','Invoice'/, 'invoices untouched');
  assert.match(mainSrc, /function sendWhatsApp\(/, 'shared sender still exists');
  assert.match(mainSrc, /async function sendWhatsAppPDF\(/, 'shared PDF sender still exists');
});

test('i18n: every new quotation-send string is translated to Arabic', () => {
  const keys = [
    'Text', 'Sent', 'Not sent', 'Message preview', 'Hide message', 'Send to Customer',
    'Quotation sends', 'Quotations waiting for your approval before they reach the customer',
    'No pending quotation sends', 'No recent quotation sends',
    'Quotation send queued for owner approval', 'This quotation send is already waiting for approval',
    'Could not queue the quotation send', 'No phone number for this client — add it first',
    'Quotation send approved', 'Quotation send rejected', 'Quotation send updated',
    'Could not update the quotation send', 'Confirm reject', 'Reject reason (optional)'
  ];
  for (const k of keys) {
    const m = i18nSrc.match(new RegExp('"' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"([^"]+)"'));
    assert.ok(m && m[1], 'i18n carries "' + k + '"');
    assert.notEqual(m[1], k, '"' + k + '" is translated');
  }
});
```

- [ ] **Step 2: Run and watch them fail**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: the two new tests FAIL (no `qProposeSend`, row buttons still direct, i18n keys missing).

- [ ] **Step 3: Add `qProposeSend` and redirect the two modal entries in `public/js/modules/quotations.js`**

1. Replace `qDoneWhatsApp` (lines ~192–196):

```js
function qDoneWhatsApp(){
    const id=qDoneId;
    qCloseDoneSheet();
    qProposeSend(id,'text');
}
```

2. Insert the gate helper right before the `// ═══ Send the quotation to the client on WhatsApp ═══` comment (line ~236):

```js
// ═══ Send gate (Phase 6): no quotation reaches a customer until the owner approves ═══
// Every send entry point (modal, done sheet, table row text, table row PDF)
// queues a pending row; the owner Approves it in the WhatsApp section card.
async function qProposeSend(id,sendType){
    const qid=String(id||'');
    const rec=(typeof db!=='undefined'&&db.quotations)?db.quotations.find(x=>String(x.id)===qid):null;
    const phone=(rec&&rec.phone||'').replace(/[^0-9]/g,'');
    if(!phone){toast(__('No phone number for this client — add it first'),'warn');return;}
    const r=await DbClient.fetch('/api/wa-quotation-sends',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({quotationId:qid,sendType:sendType==='pdf'?'pdf':'text',phone:rec.phone})
    });
    if(r&&r.ok){
        toast(__('Quotation send queued for owner approval'),'success');
        if(typeof waQsLoad==='function')waQsLoad();
        return;
    }
    if(r&&r.code==='DUPLICATE'){toast(__('This quotation send is already waiting for approval'),'info');return;}
    toast((r&&r.error)||__('Could not queue the quotation send'),'error');
}

```

3. Replace the body of `qSendWhatsApp` (lines ~240–271) — keep the busy guard, save, and phone check; drop the Web/local/Cloud send legs:

```js
async function qSendWhatsApp(btn){
    if(qSendWhatsApp._busy)return; qSendWhatsApp._busy=true;
    const old=btn?btn.innerHTML:null;
    if(btn){showBtnSpinner(btn,__('Saving...'));}
    try{
        const rec=qCollect();
        await _pushQuotation(rec);
        const phone=(rec.phone||'').replace(/[^0-9]/g,'');
        if(!phone){toast(__('No phone number for this client — add it first'),'warn');return;}
        await qProposeSend(rec.id,'text');
    }catch(e){toast(__('Error: ')+e.message,'error');}
    finally{qSendWhatsApp._busy=false;if(btn&&old){btn.innerHTML=old;}}
}
```

- [ ] **Step 4: Redirect the two quotation table-row buttons in `public/js/main.js`** (in `renderQuotations`, lines ~2012+)

Replace the text button's handler + title:

```js
onclick="qProposeSend('${q.id}','text')" title="${__('Send to Customer')}"
```

Replace the PDF button's handler (title stays):

```js
title="${__('Send PDF via WhatsApp')}" onclick="qProposeSend('${q.id}','pdf')"
```

Do NOT touch `sendWhatsApp`, `sendWhatsAppPDF`, or the invoice / PO / customer row buttons.

- [ ] **Step 5: Add the Arabic strings** — in `public/js/i18n.js`, right after `"Could not update the appointment": "تعذّر تحديث الموعد",` (line ~97), insert:

```js
    "Quotation sends": "إرسال عروض الأسعار",
    "Quotations waiting for your approval before they reach the customer": "عروض أسعار في انتظار موافقتك قبل ما توصل للعميل",
    "No pending quotation sends": "لا توجد عروض أسعار في انتظار الإرسال",
    "No recent quotation sends": "لا توجد عمليات إرسال حديثة لعروض الأسعار",
    "Text": "نص",
    "Sent": "تم الإرسال",
    "Not sent": "لم يتم الإرسال",
    "Message preview": "معاينة الرسالة",
    "Hide message": "إخفاء الرسالة",
    "Send to Customer": "إرسال للعميل",
    "Quotation send queued for owner approval": "تم وضع إرسال عرض السعر في انتظار موافقة الإدارة",
    "This quotation send is already waiting for approval": "إرسال عرض السعر ده بالفعل في انتظار الموافقة",
    "Could not queue the quotation send": "تعذّر وضع إرسال عرض السعر في الانتظار",
    "No phone number for this client — add it first": "لا يوجد رقم هاتف لهذا العميل — أضفه أولاً",
    "Quotation send approved": "تمت الموافقة على إرسال عرض السعر",
    "Quotation send rejected": "تم رفض إرسال عرض السعر",
    "Quotation send updated": "تم تحديث إرسال عرض السعر",
    "Could not update the quotation send": "تعذّر تحديث إرسال عرض السعر",
```

(`Confirm reject` and `Reject reason (optional)` already exist at lines 90–91.)

- [ ] **Step 6: Run the test file**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: 12 passing.

---

### Task 6: Cache pins + existing test expectations

**Files:**
- Modify: `public/index.html`
- Modify: `tests/q-done-sheet.test.js`
- Modify: `tests/wa-section-send.test.js`
- Modify the pin assertion files (list below)
- Modify: `tests/wa-quotation-send.test.js` (append pins test)

- [ ] **Step 1: Append the failing pins test**

```js
test('pins: i18n.js, main.js, quotations.js, whatsapp.js → 20261226b; style.css stays 20261221a', () => {
  assert.match(indexHtml, /js\/i18n\.js\?v=20261226b/);
  assert.match(indexHtml, /js\/main\.js\?v=20261226b/);
  assert.match(indexHtml, /modules\/quotations\.js\?v=20261226b/);
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261226b/);
  assert.match(indexHtml, /css\/style\.css\?v=20261221a/, 'no CSS added — style pin stays');
  assert.match(indexHtml, /modules\/invoices\.js\?v=20261226a/, 'invoices pin untouched');
  const qr = read('tests', 'wa-quick-replies.test.js');
  assert.ok(qr.includes('modules\\/whatsapp\\.js\\?v=20261226b'), 'cross-suite whatsapp pins moved');
  assert.ok(qr.includes('js\\/i18n\\.js\\?v=20261226b'), 'cross-suite i18n pins moved');
  assert.ok(read('tests', 'wa-appointments.test.js').includes('modules\\/whatsapp\\.js\\?v=20261226b'), 'appointments pin loop moved');
});
```

- [ ] **Step 2: Run and watch it fail**

```bash
node --test --test-force-exit tests/wa-quotation-send.test.js
```

Expected: the pins test FAILS (index.html still on the old pins).

- [ ] **Step 3: Bump the pins in `public/index.html`**

| Line | Before | After |
|---|---|---|
| 114 | `js/i18n.js?v=20261226a` | `js/i18n.js?v=20261226b` |
| 116 | `js/main.js?v=20261219a` | `js/main.js?v=20261226b` |
| 125 | `modules/quotations.js?v=20261226a` | `modules/quotations.js?v=20261226b` |
| 137 | `modules/whatsapp.js?v=20261221a` | `modules/whatsapp.js?v=20261226b` |

Leave `css/style.css?v=20261221a`, `invoices.js`, `receipts.js`, `purchase_orders.js` at `20261226a`, and all other pins unchanged.

- [ ] **Step 4: Update `tests/q-done-sheet.test.js`**

1. In the test `WhatsApp / PDF buttons dispatch with the saved quotation id and close first`, replace the `wa` slice assertions:

```js
  const wa = src.slice(src.indexOf('function qDoneWhatsApp()'), src.indexOf('function qDonePDF()'));
  assert.ok(wa.includes('qProposeSend(') && wa.includes("'text'"), 'WhatsApp queues a gated text send');
  assert.ok(wa.indexOf('qCloseDoneSheet()') < wa.indexOf('qProposeSend('), 'sheet closes before queueing');
```

2. In the fake-DOM test (`real sheet functions drive a fake DOM`), replace the `sendWhatsApp` stub + assertion:

```js
  let dispatched = [];
  sandbox.qProposeSend = (id, type) => dispatched.push(['wa', id, type]);
  sandbox.downloadQuotationPDF = id => dispatched.push(['pdf', id]);
  sandbox.qDoneWhatsApp();
  assert.deepStrictEqual(dispatched, [['wa', 'QUO-260001', 'text']], 'gated send queued with the saved quotation id');
  assert.strictEqual(removed, 1, 'sheet closed before queueing');
```

(`downloadQuotationPDF` dispatch and the removed-count assertions stay as they are.)

- [ ] **Step 5: Update `tests/wa-section-send.test.js`**

1. In `frontend: section buttons — invoices, quotations, POs, customers; none in inventory`, replace the two quotation assertions with:

```js
  // Quotations (Phase 6 send gate): both row buttons queue a pending send
  // for owner approval instead of sending to the customer directly.
  assert.match(mainSrc, /onclick="qProposeSend\('\$\{q\.id\}','text'\)" title="\$\{__\('Send to Customer'\)\}"/, 'quotation text button queues a send');
  assert.match(mainSrc, /title="\$\{__\('Send PDF via WhatsApp'\)\}" onclick="qProposeSend\('\$\{q\.id\}','pdf'\)"/, 'quotation PDF button queues a send');
  assert.ok(!/sendWhatsApp\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation rows never send directly');
  assert.ok(!/sendWhatsAppPDF\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation PDF rows never send directly');
```

2. Line 212: change the main.js pin assertion to `20261226b`:

```js
  assert.match(html, /js\/main\.js\?v=20261226b/, 'main.js cache-busted');
```

- [ ] **Step 6: Move every pin assertion to the new values**

Apply these targeted replacements (only the named asset on each line — never touch `style.css`, `invoices.js`, `receipts.js`, `purchase_orders.js`):

| File | Line(s) | Asset | New pin |
|---|---|---|---|
| `tests/ai-ocr-fallback.test.js` | 107 | main.js | `20261226b` |
| `tests/ai-purchase-client.test.js` | 72 / 74 | main.js / i18n.js | `20261226b` |
| `tests/sidebar-collapse.test.js` | 61–63 | main.js (title + assertion) | `20261226b` (style stays `20261221a`) |
| `tests/tax-id-documents.test.js` | 72 / 75 | i18n.js / quotations.js | `20261226b` (invoices/receipts/POs stay `20261226a`) |
| `tests/wa-ai.test.js` | 166 | whatsapp.js | `20261226b` |
| `tests/wa-appointments.test.js` | 226–241 | whatsapp.js + i18n.js (index + loop + title) | `20261226b` |
| `tests/wa-campaign.test.js` | 183 | whatsapp.js | `20261226b` |
| `tests/wa-crm.test.js` | 182 / 184 | main.js / whatsapp.js | `20261226b` |
| `tests/wa-desktop-ui.test.js` | 93 / 96 | whatsapp.js / i18n.js | `20261226b` |
| `tests/wa-escalation.test.js` | 246 | whatsapp.js | `20261226b` |
| `tests/wa-inbox-layout.test.js` | 106 | whatsapp.js | `20261226b` |
| `tests/wa-inbox-ux.test.js` | 168 / 170 | whatsapp.js / i18n.js | `20261226b` |
| `tests/wa-labels.test.js` | 135–136 | whatsapp.js / i18n.js | `20261226b` |
| `tests/wa-message-actions.test.js` | 131 / 134 | whatsapp.js / i18n.js | `20261226b` |
| `tests/wa-quick-replies.test.js` | 133–148 | whatsapp.js + i18n.js (index + loop + title) | `20261226b` |
| `tests/wa-voice.test.js` | 133 | whatsapp.js | `20261226b` |

The loops in `tests/wa-quick-replies.test.js:142` and `tests/wa-appointments.test.js:235` expect every file they list to contain the new pin string — the table covers all of them.

- [ ] **Step 7: Run the whole suite**

```bash
npm test
```

Expected: **584/584**, exit 0 (572 baseline + 12 new tests in `tests/wa-quotation-send.test.js`). Do not commit until green.

---

### Task 7: Commit, push, restart, live verify

Every step needs explicit user approval first (batching allowed).

- [ ] **Step 1: Review the diff**

```bash
git status --short
git diff --stat
```

Confirm only the intended files changed; unrelated pre-existing modifications (`.claude/skills/*`, etc.) stay unstaged.

- [ ] **Step 2: Stage exact paths only — never `git add -A` / `git add .`**

```bash
git add server/routes/wa-quotation-sends.js server/index.js server/lib/collection-perms.js \
  server/routes/ai-agent.js server/lib/wa-ai.js server/routes/wa-ai.js \
  public/js/modules/whatsapp.js public/js/modules/quotations.js public/js/main.js \
  public/js/i18n.js public/index.html \
  tests/wa-quotation-send.test.js tests/q-done-sheet.test.js tests/wa-section-send.test.js \
  tests/ai-ocr-fallback.test.js tests/ai-purchase-client.test.js tests/sidebar-collapse.test.js \
  tests/tax-id-documents.test.js tests/wa-ai.test.js tests/wa-appointments.test.js \
  tests/wa-campaign.test.js tests/wa-crm.test.js tests/wa-desktop-ui.test.js \
  tests/wa-escalation.test.js tests/wa-inbox-layout.test.js tests/wa-inbox-ux.test.js \
  tests/wa-labels.test.js tests/wa-message-actions.test.js tests/wa-quick-replies.test.js \
  tests/wa-voice.test.js
git commit -m "feat: gate WhatsApp quotation sends behind owner approval"
```

- [ ] **Step 3: Push** (after approval) — `git push origin HEAD` (or the tracked branch).

- [ ] **Step 4: Restart the live server** (after approval):

```bash
launchctl kickstart -k gui/$(id -u)/com.optech.erp
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/health
```

Expected: `200`.

- [ ] **Step 5: Live GET-only smoke test**

```bash
# pins served
curl -s http://127.0.0.1:3000/ | grep -o "whatsapp.js?v=[0-9a-z]*"
# the new route is mounted and auth-gated (no token → 401, never writes)
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/wa-quotation-sends
# wa_ai_config.mode must still be suggest
curl -s http://127.0.0.1:3000/api/wa-ai/config
```

Expected: served pin `20261226b`; route replies `401`; live `mode` is `suggest`. Never POST to production, never edit `data/optech.json` by hand.

---
