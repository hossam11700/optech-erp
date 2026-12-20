# WhatsApp Quick Replies (Phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the dormant `whatsapp_quick_replies` collection into a working feature: CRUD routes, a `/` picker above the composer, a management card inside the WhatsApp section, and an owner-trusted prompt block for the AI agent.

**Architecture:** One new Express router (`server/routes/wa-quick-replies.js`) over the existing collection via `db.collection` / `db.setCollection`. The composer detects a `/token` being typed at the caret and renders a filtered listbox above `#wa-inbox-form` (already `position:relative`); picking splices the reply text over the token. A card after `#wa-esc-card` mirrors the escalations panel for CRUD. `server/lib/wa-ai.js` gains `quickRepliesBlock()` next to `approvedBlock()` and one prompt line.

**Tech Stack:** Express, vanilla JS modules (global functions), `node:test` + `node:assert/strict`, source-regex tests plus real-server integration tests via `tests/helpers/server.js` (temp DB file, never production data), i18n via `__()`.

**Spec:** `docs/superpowers/specs/2026-12-20-wa-quick-replies-design.md` (approved 2026-12-20, commit `9fcf41a`)

## Global Constraints

- Test baseline before this work: **533/533 green** (`npm test`). Final expected: **545/545** (533 + 12 new tests in `tests/wa-quick-replies.test.js`).
- Never `git add -A` / `git add .` — stage exact paths only. Never stage `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Never edit legacy unloaded `public/js/app.js` or print templates; WooCommerce untouched.
- Never edit `data/optech.json` by hand; `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed. Integration tests run against a temp `DB_FILE` via `tests/helpers/server.js`.
- Every new user-visible English string needs an `_LANG_AR` entry in `public/js/i18n.js`; interpolate through `esc()`.
- No `setInterval` in the frontend (SSE only).
- Every commit and every server restart needs explicit user approval. Batch the four task commits in one ask.
- Live `wa_ai_config.mode` must remain `suggest` — the prompt change must not touch config.

## File Map

| File | Change |
|---|---|
| `server/routes/wa-quick-replies.js` | NEW — CRUD router + validation helpers |
| `server/index.js` | mount `/api/wa-quick-replies` next to `/api/wa-ai` |
| `server/lib/wa-ai.js` | `QUICK_REPLIES_CAP`, `QUICK_REPLY_MAX_CHARS`, `quickRepliesBlock()`, gate mention, prompt line |
| `public/js/modules/whatsapp.js` | `_waQr` state, popup functions, composer markup/key handler, `#wa-qr-card` markup, panel CRUD functions |
| `public/css/style.css` | `.wa-qr-popup`, `.wa-qr-row`, `.wa-qr-chip`, `.wa-qr-text`, `.wa-qr-empty`, panel row + icon button, dark-mode rules |
| `public/js/i18n.js` | 18 new Arabic keys |
| `public/index.html` | pins: `i18n.js?v=20261220a`, `modules/whatsapp.js?v=20261220a` |
| 10 test files | pin assertion `whatsapp.js?v=20261220a` |
| `tests/wa-quick-replies.test.js` | NEW — 12 tests |

Pin files to update (whatsapp.js assertion):
`tests/wa-message-actions.test.js:131`, `tests/wa-desktop-ui.test.js:93`, `tests/wa-ai.test.js:166`, `tests/wa-crm.test.js:184`, `tests/wa-escalation.test.js:246`, `tests/wa-inbox-layout.test.js:106`, `tests/wa-campaign.test.js:183`, `tests/wa-voice.test.js:133`, `tests/wa-inbox-ux.test.js:168`, `tests/wa-labels.test.js:135`.

---

### Task 1: Quick replies CRUD API

**Files:**
- Create: `server/routes/wa-quick-replies.js`
- Modify: `server/index.js` (after the `/api/wa-ai` mount, line ~183)
- Create: `tests/wa-quick-replies.test.js` (route tests first)

- [ ] **Step 1: Write the failing route tests** in `tests/wa-quick-replies.test.js`:

```js
'use strict';
// Phase 2 (design 2026-12-20): local WhatsApp quick replies — CRUD over
// the existing whatsapp_quick_replies collection, a "/" picker in the
// composer, a management card, and an owner-trusted agent prompt block.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const routeSrc = read('server', 'routes', 'wa-quick-replies.js');
const serverIndex = read('server', 'index.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const waAiSrc = read('server', 'lib', 'wa-ai.js');
const cssSrc = read('public', 'css', 'style.css');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('route: mounted, auth-gated, WhatsApp-permission-gated', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-quick-replies',\s*require\('\.\/routes\/wa-quick-replies'\)\)/);
  assert.match(routeSrc, /router\.use\(requireAuth\)/);
  assert.match(routeSrc, /requireModule\('whatsapp'\)/);
  assert.match(routeSrc, /router\.get\('\/'/);
  assert.match(routeSrc, /router\.post\('\/',\s*requireWa/);
  assert.match(routeSrc, /router\.put\('\/:id',\s*requireWa/);
  assert.match(routeSrc, /router\.delete\('\/:id',\s*requireWa/);
});

test('route: unauthenticated requests are rejected with 401', async () => {
  const srv = await startServer();
  try {
    const r = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies');
    assert.equal(r.status, 401);
    const w = await api(srv.baseUrl, 'POST', '/api/wa-quick-replies', { body: { shortcut: '/x', text: 'hi' } });
    assert.equal(w.status, 401);
  } finally { await srv.stop(); }
});

test('route: CRUD over HTTP persists and sorts', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const empty = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies', { token: tok });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data, { ok: true, replies: [] });

    const a = await api(srv.baseUrl, 'POST', '/api/wa-quick-replies', {
      token: tok, body: { shortcut: '/order', text: 'للطلب ابعت اسم المنتج', category: 'sales' }
    });
    assert.equal(a.status, 201);
    assert.ok(a.data.ok && a.data.reply.id.startsWith('qr_'), 'id is server-generated');
    assert.equal(a.data.reply.shortcut, '/order');
    assert.equal(a.data.reply.category, 'sales');

    const b = await api(srv.baseUrl, 'POST', '/api/wa-quick-replies', {
      token: tok, body: { shortcut: '/address', text: 'العنوان: المنصورة' }
    });
    assert.equal(b.status, 201);

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies', { token: tok });
    assert.deepEqual(list.data.replies.map((r) => r.shortcut), ['/address', '/order'], 'sorted by shortcut');

    const up = await api(srv.baseUrl, 'PUT', '/api/wa-quick-replies/' + a.data.reply.id, {
      token: tok, body: { shortcut: '/order', text: 'نص محدث', category: '' }
    });
    assert.equal(up.status, 200);
    assert.equal(up.data.reply.text, 'نص محدث');
    assert.ok(up.data.reply.updatedAt >= a.data.reply.created, 'updatedAt is stamped');

    const del = await api(srv.baseUrl, 'DELETE', '/api/wa-quick-replies/' + a.data.reply.id, { token: tok });
    assert.equal(del.status, 200);
    const after = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies', { token: tok });
    assert.deepEqual(after.data.replies.map((r) => r.shortcut), ['/address']);
  } finally { await srv.stop(); }
});

test('route: validation — slash prefix, case-insensitive duplicate, text required, 404s', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const post = (body) => api(srv.baseUrl, 'POST', '/api/wa-quick-replies', { token: tok, body });

    assert.equal((await post({ shortcut: 'order', text: 'x' })).status, 400, 'no leading slash');
    assert.equal((await post({ shortcut: '/', text: 'x' })).status, 400, 'too short');
    assert.equal((await post({ shortcut: '/has space', text: 'x' })).status, 400, 'whitespace rejected');
    assert.equal((await post({ shortcut: '/order', text: '   ' })).status, 400, 'empty text');
    assert.equal((await post({ shortcut: '/order', text: 'x'.repeat(2001) })).status, 400, 'text cap');

    assert.equal((await post({ shortcut: '/order', text: 'ok' })).status, 201);
    assert.equal((await post({ shortcut: '/ORDER', text: 'ok' })).status, 400, 'duplicate is case-insensitive');

    const missingPut = await api(srv.baseUrl, 'PUT', '/api/wa-quick-replies/nope', { token: tok, body: { shortcut: '/x', text: 'y' } });
    assert.equal(missingPut.status, 404);
    const missingDel = await api(srv.baseUrl, 'DELETE', '/api/wa-quick-replies/nope', { token: tok });
    assert.equal(missingDel.status, 404);
  } finally { await srv.stop(); }
});
```

- [ ] **Step 2: Run the test file and confirm it fails**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: FAIL — `server/routes/wa-quick-replies.js` does not exist (ENOENT).

- [ ] **Step 3: Create `server/routes/wa-quick-replies.js`**

```js
'use strict';
// WhatsApp quick replies (Phase 2) — local saved replies the owner
// manages in the WhatsApp section and drops into a chat by typing "/".
// Stored in the existing whatsapp_quick_replies collection; no schema
// or migration is involved.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const COLLECTION = 'whatsapp_quick_replies';
const MAX_SHORTCUT = 30;
const MAX_TEXT = 2000;
const MAX_CATEGORY = 40;

function _list() {
  const col = db.collection(COLLECTION);
  return Array.isArray(col) ? col.slice() : [];
}

function _sorted(list) {
  return list.slice().sort((a, b) =>
    String((a && a.shortcut) || '').toLowerCase().localeCompare(String((b && b.shortcut) || '').toLowerCase()));
}

function _escError(res, e) {
  const status = e && e.code === 'NOT_FOUND' ? 404 : 400;
  res.status(status).json({ ok: false, error: e.message });
}

function _fail(message, code) {
  const e = new Error(message);
  if (code) e.code = code;
  throw e;
}

// Validates { shortcut, text, category } against the existing rows.
function _validate(body, list, selfId) {
  const b = body || {};
  const shortcut = String(b.shortcut || '').trim();
  const text = String(b.text || '').trim();
  const category = String(b.category || '').trim();
  if (!shortcut) _fail('shortcut is required');
  if (shortcut[0] !== '/') _fail('shortcut must start with /');
  if (shortcut.length < 2 || shortcut.length > MAX_SHORTCUT) _fail('shortcut must be 2-30 characters');
  if (/\s/.test(shortcut)) _fail('shortcut cannot contain spaces');
  const dup = list.some((r) => r && String(r.id) !== String(selfId) &&
    String(r.shortcut || '').toLowerCase() === shortcut.toLowerCase());
  if (dup) _fail('shortcut already exists');
  if (!text) _fail('reply text is required');
  if (text.length > MAX_TEXT) _fail('reply text is too long');
  if (category.length > MAX_CATEGORY) _fail('category is too long');
  return { shortcut, text, category };
}

router.get('/', (req, res) => {
  res.json({ ok: true, replies: _sorted(_list()) });
});

router.post('/', requireWa, async (req, res) => {
  try {
    const list = _list();
    const clean = _validate(req.body, list, null);
    const now = Date.now();
    const reply = {
      id: 'qr_' + now + '_' + Math.random().toString(36).slice(2, 9),
      shortcut: clean.shortcut,
      text: clean.text,
      category: clean.category,
      created: now,
      updatedAt: now
    };
    list.push(reply);
    await db.setCollection(COLLECTION, list);
    res.status(201).json({ ok: true, reply });
  } catch (e) { _escError(res, e); }
});

router.put('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('reply not found', 'NOT_FOUND');
    const clean = _validate(req.body, list, req.params.id);
    const next = { ...list[idx], ...clean, updatedAt: Date.now() };
    list[idx] = next;
    await db.setCollection(COLLECTION, list);
    res.json({ ok: true, reply: next });
  } catch (e) { _escError(res, e); }
});

router.delete('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('reply not found', 'NOT_FOUND');
    list.splice(idx, 1);
    await db.setCollection(COLLECTION, list);
    res.json({ ok: true });
  } catch (e) { _escError(res, e); }
});

module.exports = router;
```

- [ ] **Step 4: Mount the router in `server/index.js`**

Right after `app.use('/api/wa-ai', require('./routes/wa-ai'));` add:

```js
app.use('/api/wa-quick-replies', require('./routes/wa-quick-replies'));
```

- [ ] **Step 5: Run the test file**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: 4 tests PASS.

- [ ] **Step 6: Commit (after user approval)**

Stage exact paths: `server/routes/wa-quick-replies.js server/index.js tests/wa-quick-replies.test.js`
Message: `feat: WhatsApp quick replies CRUD API`

---

### Task 2: Composer `/` quick-reply picker

**Files:**
- Modify: `public/js/modules/whatsapp.js` (state + composer markup + picker functions)
- Modify: `public/css/style.css` (popup styles, after the `body.dark-mode #wa-inbox-text` rule around line 1414)
- Modify: `public/js/i18n.js` (2 popup keys)
- Modify: `public/index.html` (pins) + 10 test files (pin assertions)
- Modify: `tests/wa-quick-replies.test.js` (4 new tests)

- [ ] **Step 1: Append the failing composer tests** to `tests/wa-quick-replies.test.js`:

```js
test('composer: "/" trigger + popup markup + key delegation', () => {
  assert.match(waSrc, /function _waQrDetect\(/);
  assert.ok(waSrc.includes('/(^|\\s)\\/([^\\s/]*)$/'), 'the caret token regex is present');
  assert.match(waSrc, /function waComposerInput\(\)[\s\S]*?_waQrDetect\(\)/, 'typing runs detection');
  assert.ok(waSrc.includes('id="wa-qr-popup"'), 'popup container exists');
  assert.ok(waSrc.includes('role="listbox"'), 'popup is a listbox');
  assert.ok(waSrc.includes('aria-selected='), 'options expose aria-selected');
  assert.ok(waSrc.includes('onkeydown="waComposerKey(event)"'), 'composer delegates keys');
  assert.match(waSrc, /function waComposerKey\(e\)/);
});

test('composer: keyboard nav + insertion', () => {
  assert.match(waSrc, /function _waQrKey\(e\)/);
  for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape']) {
    assert.ok(waSrc.includes("'" + key + "'"), 'handles ' + key);
  }
  assert.ok(waSrc.includes('onmousedown="event.preventDefault();waQrPick('), 'click pick cannot race blur');
  assert.ok(waSrc.includes("input.setRangeText(String(r.text || ''), start, end, 'end')"), 'inserts at the token, caret at end');
  assert.match(waSrc, /function _waQrDetect\(\)[\s\S]*?before\.match\(/);
  assert.match(waSrc, /function waQrPick\(i\)[\s\S]*?_waQrClose\(\)/);
});

test('composer: popup CSS with dark mode', () => {
  assert.match(cssSrc, /\.wa-qr-popup\s*\{/);
  assert.match(cssSrc, /\.wa-qr-popup\.wa-on\s*\{\s*display:\s*block/);
  assert.ok(cssSrc.includes('body.dark-mode .wa-qr-popup'), 'dark mode popup');
  assert.match(cssSrc, /\.wa-qr-chip\s*\{/);
});

test('pins: whatsapp.js and i18n.js bumped to 20261220a', () => {
  assert.match(indexHtml, /js\/i18n\.js\?v=20261220a/);
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261220a/);
  for (const f of [
    'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-ai.test.js',
    'wa-crm.test.js', 'wa-escalation.test.js', 'wa-inbox-layout.test.js',
    'wa-campaign.test.js', 'wa-voice.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js'
  ]) {
    assert.ok(read('tests', f).includes('modules/whatsapp.js?v=20261220a'), f + ' pin bumped');
  }
});
```

- [ ] **Step 2: Run the test file and confirm the new tests fail**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: the 4 composer/pin tests FAIL (missing functions, old pins).

- [ ] **Step 3: Add the state and composer markup in `public/js/modules/whatsapp.js`**

After `const _waShare = { sel: new Set(), q: '' };` (line ~1095):

```js
// Quick replies (Phase 2): the "/" picker above the composer.
const _waQr = { list: [], open: false, q: '', idx: 0, start: 0, end: 0 };
```

In `_waInboxThread()` (around line 440), inside `<div id="wa-inbox-form">`, add the popup before the attach button:

```html
      <div id="wa-qr-popup" class="wa-qr-popup" role="listbox" aria-label="${__('Quick replies')}"></div>
```

Replace the composer input's `onkeydown`:

```html
        onkeydown="waComposerKey(event)" oninput="waComposerInput()">
```

In `waComposerInput()` add the detection call at the end:

```js
  _waQrDetect();
```

In `renderWhatsApp()` next to `waEscLoad();` (line ~2391) add:

```js
  _waQrWire();
  waQrLoad();
```

- [ ] **Step 4: Add the picker functions** after `_waComposerMenusWire()` (line ~780):

```js
// ── Quick replies: typing "/" opens a picker above the composer ─────
async function waQrLoad() {
  const r = await DbClient.fetch('/api/wa-quick-replies');
  if (!r || !r.ok) { _waQr.list = []; }
  else _waQr.list = Array.isArray(r.replies) ? r.replies : [];
  if (_waQr.open) waQrRender();
  if (typeof waQrRenderPanel === 'function') waQrRenderPanel();
}

function _waQrMatches() {
  const q = String(_waQr.q || '').toLowerCase();
  const rows = _waQr.list.filter((r) => r && r.shortcut &&
    (!q || String(r.shortcut).toLowerCase().includes(q) || String(r.text || '').toLowerCase().includes(q)));
  return rows.slice(0, 50);
}

function waQrRender() {
  const pop = document.getElementById('wa-qr-popup');
  if (!pop) return;
  if (!_waQr.open) {
    pop.classList.remove('wa-on');
    pop.innerHTML = '';
    pop.removeAttribute('aria-activedescendant');
    return;
  }
  const rows = _waQrMatches();
  if (_waQr.idx >= rows.length) _waQr.idx = 0;
  pop.innerHTML = rows.length
    ? rows.map((r, i) => `<button type="button" role="option" id="wa-qr-opt-${i}" aria-selected="${i === _waQr.idx ? 'true' : 'false'}" class="wa-qr-row${i === _waQr.idx ? ' wa-sel' : ''}" onmousedown="event.preventDefault();waQrPick(${i})">
        <span class="wa-qr-chip">${esc(r.shortcut)}</span>
        <span class="wa-qr-text">${esc(String(r.text || '').split('\n')[0])}</span>
      </button>`).join('')
    : `<div class="wa-qr-empty">${__('No matching replies')}</div>`;
  pop.classList.add('wa-on');
  pop.setAttribute('aria-activedescendant', rows.length ? ('wa-qr-opt-' + _waQr.idx) : '');
}

function _waQrClose() {
  if (!_waQr.open) return;
  _waQr.open = false;
  _waQr.q = '';
  waQrRender();
}

function _waQrOpen(q, start, end) {
  _waQr.open = true;
  _waQr.q = q || '';
  _waQr.start = start;
  _waQr.end = end;
  _waQr.idx = 0;
  waQrRender();
}

// Detect a "/token" being typed at the caret; opens/closes the picker.
function _waQrDetect() {
  const input = document.getElementById('wa-inbox-text');
  if (!input) return false;
  const pos = Number.isInteger(input.selectionStart) ? input.selectionStart : String(input.value || '').length;
  const before = String(input.value || '').slice(0, pos);
  const m = before.match(/(^|\s)\/([^\s/]*)$/);
  if (!m) { _waQrClose(); return false; }
  _waQrOpen(m[2], pos - m[2].length - 1, pos);
  return true;
}

function waQrPick(i) {
  const rows = _waQrMatches();
  const r = rows[i];
  const input = document.getElementById('wa-inbox-text');
  if (!r || !input) return;
  const start = _waQr.start;
  const end = Number.isInteger(_waQr.end) ? _waQr.end : input.value.length;
  input.setRangeText(String(r.text || ''), start, end, 'end');
  _waQrClose();
  input.focus();
  waComposerInput();
}

function _waQrKey(e) {
  if (!_waQr.open) return false;
  const rows = _waQrMatches();
  if (e.key === 'ArrowDown') { if (rows.length) _waQr.idx = (_waQr.idx + 1) % rows.length; waQrRender(); e.preventDefault(); return true; }
  if (e.key === 'ArrowUp') { if (rows.length) _waQr.idx = (_waQr.idx - 1 + rows.length) % rows.length; waQrRender(); e.preventDefault(); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { if (rows.length) { waQrPick(_waQr.idx); e.preventDefault(); return true; } return false; }
  if (e.key === 'Escape') { _waQrClose(); e.preventDefault(); return true; }
  return false;
}

function waComposerKey(e) {
  if (_waQrKey(e)) return;
  if (e.key === 'Enter') { e.preventDefault(); waInboxSend(); }
}

function _waQrWire() {
  if (document.body.dataset.waQrWired) return;
  document.body.dataset.waQrWired = '1';
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#wa-qr-popup, #wa-inbox-text')) _waQrClose();
  });
}
```

- [ ] **Step 5: Add CSS after the `body.dark-mode #wa-inbox-text` rule in `public/css/style.css`**

```css
/* Quick replies picker above the composer (Phase 2) */
.wa-qr-popup {
    display: none;
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 100%;
    margin-bottom: 6px;
    max-height: 220px;
    overflow-y: auto;
    background: #fff;
    border: 1px solid var(--border-color, #e2e8e4);
    border-radius: 10px;
    box-shadow: 0 8px 28px rgba(0, 0, 0, .16);
    padding: 4px;
    z-index: 20;
}
.wa-qr-popup.wa-on { display: block; }
.wa-qr-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 9px;
    border: none;
    background: transparent;
    border-radius: 7px;
    cursor: pointer;
    text-align: start;
}
.wa-qr-row.wa-sel, .wa-qr-row:hover { background: rgba(37, 211, 102, .12); }
.wa-qr-chip {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    font-weight: 700;
    color: #128c4b;
    background: rgba(37, 211, 102, .14);
    padding: 2px 7px;
    border-radius: 6px;
    flex: 0 0 auto;
}
.wa-qr-text {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    color: var(--text-main, #1a241d);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.wa-qr-empty { padding: 10px; font-size: 12.5px; color: var(--text-muted, #6b7c71); text-align: center; }
body.dark-mode .wa-qr-popup { background: #202c33; border-color: #2a3942; }
body.dark-mode .wa-qr-text { color: #e9edef; }
```

- [ ] **Step 6: Add the two popup i18n keys in `public/js/i18n.js`** (inside `window._LANG_AR`, e.g. after `"Dismissed"`):

```js
    "Quick replies": "الردود الجاهزة",
    "No matching replies": "لا توجد ردود مطابقة",
```

- [ ] **Step 7: Bump the cache-bust pins**

- `public/index.html`: line 114 → `<script src="js/i18n.js?v=20261220a"></script>`; line 137 → `<script src="js/modules/whatsapp.js?v=20261220a"></script>`.
- Replace `modules/whatsapp.js?v=20261219a` with `modules/whatsapp.js?v=20261220a` in the 10 test files listed in the File Map.

Verify: `grep -rn "whatsapp.js?v=20261219a" public tests` → no output.

- [ ] **Step 8: Run the test file and the pinned suites**

Run: `node --test tests/wa-quick-replies.test.js tests/wa-message-actions.test.js tests/wa-desktop-ui.test.js tests/wa-ai.test.js tests/wa-crm.test.js tests/wa-escalation.test.js tests/wa-inbox-layout.test.js tests/wa-campaign.test.js tests/wa-voice.test.js tests/wa-inbox-ux.test.js tests/wa-labels.test.js 2>&1 | tail -12`
Expected: all PASS.

- [ ] **Step 9: Commit (after user approval)**

Stage exact paths: `public/js/modules/whatsapp.js public/css/style.css public/js/i18n.js public/index.html tests/wa-quick-replies.test.js` plus the 10 test pin files.
Message: `feat: quick reply / picker in the WhatsApp composer`

---

### Task 3: Quick replies management panel

**Files:**
- Modify: `public/js/modules/whatsapp.js` (card markup after `#wa-esc-card` + panel functions)
- Modify: `public/css/style.css` (panel row + icon button + dark mode)
- Modify: `public/js/i18n.js` (16 more keys)
- Modify: `tests/wa-quick-replies.test.js` (2 new tests)

- [ ] **Step 1: Append the failing panel + i18n tests** to `tests/wa-quick-replies.test.js`:

```js
test('panel: management card, search, editor modal and CRUD wiring', () => {
  assert.ok(waSrc.includes('id="wa-qr-card"'), 'management card exists');
  assert.ok(waSrc.includes('id="wa-qr-search"'), 'search input exists');
  assert.ok(waSrc.includes('id="wa-qr-list"'), 'list container exists');
  assert.ok(waSrc.includes('id="wa-qr-count"'), 'count badge exists');
  assert.match(waSrc, /function renderWhatsApp[\s\S]*?waQrLoad\(\)/, 'panel loads with the section');
  assert.match(waSrc, /function waQrRenderPanel\(\)/);
  assert.match(waSrc, /function waQrOpenEditor\(id\)[\s\S]*?openModalShell\(/);
  assert.match(waSrc, /function waQrSave\(\)[\s\S]*?method: _waQrEditing \? 'PUT' : 'POST'/);
  assert.match(waSrc, /function waQrDelete\(id\)[\s\S]*?confirm\(__\('Delete this reply\?'\)\)/);
  assert.match(waSrc, /function waQrDelete\(id\)[\s\S]*?method: 'DELETE'/);
});

test('i18n: every quick-replies string has Arabic', () => {
  for (const key of [
    'Quick replies', 'Saved replies you can drop into any chat by typing /', 'Add reply',
    'Edit reply', 'Shortcut', 'Reply text', 'Category (optional)', 'Search replies...',
    'No matching replies', 'No quick replies yet', 'Shortcut must start with /',
    'Shortcut already exists', 'Reply saved', 'Reply deleted', 'Delete this reply?',
    'Reply text is required', 'Could not save the reply', 'Could not delete the reply'
  ]) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});
```

- [ ] **Step 2: Run the test file and confirm the two new tests fail**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: FAIL — no `#wa-qr-card` markup or panel functions yet.

- [ ] **Step 3: Add the card markup** in `renderWhatsApp()` right after the `#wa-esc-card` closing `</div>` (before `#wa-biz-card`, line ~2374):

```html
      <div id="wa-qr-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#128c4b;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('message-circle')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Quick replies')} <span id="wa-qr-count" style="font-size:12px;font-weight:600;color:var(--text-muted,#6b7c71);"></span></div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Saved replies you can drop into any chat by typing /')}</div>
          </div>
          <button class="btn-primary" onclick="waQrOpenEditor()" style="padding:9px 16px;border-radius:8px;font-size:13px;cursor:pointer;">${__('Add reply')}</button>
        </div>
        <div style="margin-top:12px;">
          <input id="wa-qr-search" type="text" dir="auto" autocomplete="off" placeholder="${__('Search replies...')}" oninput="waQrRenderPanel()"
            style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13px;outline:none;">
        </div>
        <div id="wa-qr-list" style="margin-top:6px;"></div>
      </div>
```

- [ ] **Step 4: Add the panel CSS** after the popup rules added in Task 2:

```css
.wa-qr-list-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    margin-top: 8px;
    border: 1px solid var(--border-color, #e2e8e4);
    border-radius: 10px;
    background: var(--bg-gray, #f8faf9);
}
.wa-qr-list-row .wa-qr-text { white-space: normal; }
.wa-qr-icon-btn {
    width: 30px;
    height: 30px;
    border: 1px solid var(--border-color, #e2e8e4);
    border-radius: 7px;
    background: var(--card-bg, #fff);
    color: var(--text-muted, #6b7c71);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 30px;
}
body.dark-mode .wa-qr-list-row { background: #202c33; border-color: #2a3942; }
```

- [ ] **Step 5: Add the panel functions** right after `_waQrWire()` in `public/js/modules/whatsapp.js`:

```js
// ── Quick replies management panel (inside the WhatsApp section) ─────
let _waQrPanelQ = '';
let _waQrEditing = null;

function _waQrPanelRows() {
  const q = String(_waQrPanelQ || '').toLowerCase();
  return _waQr.list.filter((r) => r && (!q ||
    String(r.shortcut || '').toLowerCase().includes(q) ||
    String(r.text || '').toLowerCase().includes(q) ||
    String(r.category || '').toLowerCase().includes(q)));
}

function waQrRenderPanel() {
  const search = document.getElementById('wa-qr-search');
  if (search) _waQrPanelQ = String(search.value || '');
  const count = document.getElementById('wa-qr-count');
  if (count) count.textContent = _waQr.list.length ? '(' + _waQr.list.length + ')' : '';
  const list = document.getElementById('wa-qr-list');
  if (!list) return;
  if (!_waQr.list.length) {
    list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:6px 0;">${__('No quick replies yet')}</div>`;
    return;
  }
  const rows = _waQrPanelRows();
  if (!rows.length) {
    list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:6px 0;">${__('No matching replies')}</div>`;
    return;
  }
  list.innerHTML = rows.map((r) => `<div class="wa-qr-list-row">
    <span class="wa-qr-chip">${esc(r.shortcut)}</span>
    <span class="wa-qr-text">${esc(String(r.text || '').slice(0, 160))}</span>
    ${r.category ? `<span style="font-size:11px;color:var(--text-muted,#6b7c71);flex:0 0 auto;">${esc(r.category)}</span>` : ''}
    <button class="wa-qr-icon-btn" onclick="waQrOpenEditor('${esc(r.id)}')" title="${__('Edit')}" aria-label="${__('Edit')}">${icon('pencil')}</button>
    <button class="wa-qr-icon-btn" onclick="waQrDelete('${esc(r.id)}')" title="${__('Delete')}" aria-label="${__('Delete')}">${icon('trash')}</button>
  </div>`).join('');
}

function waQrOpenEditor(id) {
  const row = id ? _waQr.list.find((r) => String(r.id) === String(id)) : null;
  _waQrEditing = row ? String(row.id) : null;
  if (typeof openModalShell !== 'function') return;
  openModalShell(`<div style="width:min(560px,96vw);background:var(--card-bg,#fff);border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);">
    <div style="display:flex;justify-content:space-between;align-items:center;padding:15px 18px;border-bottom:1px solid var(--border-color,#e2e8e4);">
      <h3 style="margin:0;font-size:15.5px;color:var(--text-main,#1a241d);">${row ? __('Edit reply') : __('Add reply')}</h3>
      <button onclick="closeModalShell()" aria-label="${__('Close')}" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text-muted,#6b7c71);">✕</button>
    </div>
    <div style="padding:16px 18px;">
      <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);margin-bottom:6px;">${__('Shortcut')}</label>
      <input id="wa-qr-f-shortcut" type="text" dir="ltr" autocomplete="off" placeholder="/order" value="${esc(row ? row.shortcut : '/')}"
        style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
      <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);margin:14px 0 6px;">${__('Reply text')}</label>
      <textarea id="wa-qr-f-text" rows="5" dir="auto" style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;resize:vertical;font-family:inherit;">${esc(row ? row.text : '')}</textarea>
      <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);margin:14px 0 6px;">${__('Category (optional)')}</label>
      <input id="wa-qr-f-cat" type="text" dir="auto" autocomplete="off" value="${esc(row ? (row.category || '') : '')}"
        style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;">
      <div id="wa-qr-f-err" style="font-size:12px;color:#c62828;margin-top:8px;min-height:16px;"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;padding:13px 18px;border-top:1px solid var(--border-color,#e2e8e4);">
      <button onclick="closeModalShell()" style="padding:9px 16px;border-radius:8px;border:1px solid var(--border-color,#e2e8e4);background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;cursor:pointer;">${__('Cancel')}</button>
      <button id="wa-qr-f-save" onclick="waQrSave()" style="padding:9px 18px;border-radius:8px;border:none;background:#25D366;color:#fff;font-size:13.5px;font-weight:600;cursor:pointer;">${__('Save')}</button>
    </div>
  </div>`);
}

async function waQrSave() {
  const sc = document.getElementById('wa-qr-f-shortcut');
  const tx = document.getElementById('wa-qr-f-text');
  const ct = document.getElementById('wa-qr-f-cat');
  const err = document.getElementById('wa-qr-f-err');
  const shortcut = sc ? String(sc.value || '').trim() : '';
  const text = tx ? String(tx.value || '').trim() : '';
  const category = ct ? String(ct.value || '').trim() : '';
  const showErr = (m) => { if (err) err.textContent = m; else toast(m, 'error'); };
  if (shortcut[0] !== '/') { showErr(__('Shortcut must start with /')); return; }
  if (!text) { showErr(__('Reply text is required')); return; }
  const dupe = _waQr.list.some((r) => String(r.id) !== String(_waQrEditing) &&
    String(r.shortcut || '').toLowerCase() === shortcut.toLowerCase());
  if (dupe) { showErr(__('Shortcut already exists')); return; }
  const path = _waQrEditing ? '/api/wa-quick-replies/' + encodeURIComponent(_waQrEditing) : '/api/wa-quick-replies';
  const r = await DbClient.fetch(path, {
    method: _waQrEditing ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shortcut, text, category })
  });
  if (!r || !r.ok) { showErr((r && r.error) || __('Could not save the reply')); return; }
  closeModalShell();
  toast(__('Reply saved'), 'success');
  waQrLoad();
}

async function waQrDelete(id) {
  if (!confirm(__('Delete this reply?'))) return;
  const r = await DbClient.fetch('/api/wa-quick-replies/' + encodeURIComponent(id), { method: 'DELETE' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not delete the reply'), 'error'); return; }
  toast(__('Reply deleted'), 'success');
  waQrLoad();
}
```

- [ ] **Step 6: Add the 16 remaining i18n keys** in `public/js/i18n.js` next to the two popup keys:

```js
    "Saved replies you can drop into any chat by typing /": "ردود محفوظة تحطها في أي محادثة بكتابة /",
    "Add reply": "إضافة رد",
    "Edit reply": "تعديل الرد",
    "Shortcut": "الاختصار",
    "Reply text": "نص الرد",
    "Category (optional)": "التصنيف (اختياري)",
    "Search replies...": "ابحث في الردود...",
    "No quick replies yet": "لا توجد ردود جاهزة بعد",
    "Shortcut must start with /": "الاختصار لازم يبدأ بـ /",
    "Shortcut already exists": "الاختصار مستخدم بالفعل",
    "Reply saved": "تم حفظ الرد",
    "Reply deleted": "تم حذف الرد",
    "Delete this reply?": "تحذف الرد ده؟",
    "Reply text is required": "نص الرد مطلوب",
    "Could not save the reply": "تعذّر حفظ الرد",
    "Could not delete the reply": "تعذّر حذف الرد",
```

- [ ] **Step 7: Run the test file**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: all tests so far PASS (10 tests).

- [ ] **Step 8: Commit (after user approval)**

Stage exact paths: `public/js/modules/whatsapp.js public/css/style.css public/js/i18n.js tests/wa-quick-replies.test.js`
Message: `feat: quick replies management panel in the WhatsApp section`

---

### Task 4: Agent trusts quick replies (prompt injection)

**Files:**
- Modify: `server/lib/wa-ai.js` (caps, `quickRepliesBlock()`, gate sentence, prompt line)
- Modify: `tests/wa-quick-replies.test.js` (2 new tests)

- [ ] **Step 1: Append the failing agent tests** to `tests/wa-quick-replies.test.js`:

```js
function makeQrAi(quickReplies) {
  const cols = {
    wa_ai_config: [{ mode: 'auto', systemPrompt: 'You are OPTECH sales.' }],
    inventory: [{ id: 'p1', name: 'Horion 75M6A Pro', salePrice: 98999, description: '75 inch 4K' }],
    customers: [], leads: [], activities: [], wa_escalations: [], wa_approved_answers: [],
    whatsapp_quick_replies: quickReplies
  };
  const db = {
    collection: (name) => (cols[name] = cols[name] || []),
    write: async () => true
  };
  const prompts = [];
  const { createWaAi } = require(path.join(ROOT, 'server', 'lib', 'wa-ai.js'));
  const ai = createWaAi({
    db,
    waLocal: { sendText: async () => ({ waMessageId: 'X1' }), emitChat: () => {} },
    executeTool: async () => ({ ok: true }),
    complete: async (messages) => {
      prompts.push(messages);
      return JSON.stringify({ reply: 'أهلاً', action: null, confident: true });
    }
  });
  return { ai, prompts };
}

test('agent: quick replies injected into the prompt with caps', async () => {
  const { ai, prompts } = makeQrAi([
    { id: 'q1', shortcut: '/order', text: 'للطلب ابعت اسم المنتج' },
    { id: 'q2', shortcut: '/address', text: 'العنوان: المنصورة' },
    { id: 'q3', shortcut: '/huge', text: 'x'.repeat(700) },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 'qx' + i, shortcut: '/bulk' + i, text: 'نص ' + i }))
  ]);
  await ai.suggestReply('201208890756@s.whatsapp.net');
  assert.equal(prompts.length, 1, 'one LLM call for the draft');
  const sys = prompts[0][0].content;
  const block = sys.slice(sys.indexOf('QUICK REPLIES (owner-written')).split('PRODUCTS:')[0];
  assert.ok(block.includes('- /order: للطلب ابعت اسم المنتج'), 'shortcut + text are in the prompt');
  const lines = block.split('\n').filter((l) => l.startsWith('- '));
  assert.equal(lines.length, 20, 'capped at 20 rows');
  assert.ok(lines.every((l) => l.length <= 620), 'each row is at most 2 + shortcut + 2 + 600 chars');
  assert.ok(lines.some((l) => l.includes('x'.repeat(600))), 'long text is sliced to 600 chars');
  assert.ok(!lines.some((l) => l.includes('x'.repeat(601))), 'never more than 600 chars');
});

test('agent: empty collection degrades to (none yet) and the gate names the source', async () => {
  assert.match(waAiSrc, /function quickRepliesBlock\(\)/);
  assert.ok(waAiSrc.includes('QUICK REPLIES (owner-written'), 'trusted prompt block line');
  assert.ok(waAiSrc.includes('or the QUICK REPLIES below'), 'certainty gate mentions the source');
  assert.match(waAiSrc, /QUICK_REPLIES_CAP\s*=\s*20/);
  assert.match(waAiSrc, /QUICK_REPLY_MAX_CHARS\s*=\s*600/);
  const { ai, prompts } = makeQrAi([]);
  await ai.suggestReply('201208890756@s.whatsapp.net');
  const sys = prompts[0][0].content;
  assert.ok(sys.includes('QUICK REPLIES (owner-written'), 'block header is present even when empty');
  assert.ok(sys.includes('(none yet)'), 'an empty collection degrades gracefully');
});
```

- [ ] **Step 2: Run the test file and confirm the two new tests fail**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: FAIL — `quickRepliesBlock` does not exist.

- [ ] **Step 3: Add the caps in `server/lib/wa-ai.js`** after `const APPROVED_ANSWERS_CAP = 100;`:

```js
// Quick replies are owner-written local texts: they join the trusted
// sources of the certainty gate. Both caps keep reasoning models from
// looping on a long prompt (same rationale as products()).
const QUICK_REPLIES_CAP = 20;
const QUICK_REPLY_MAX_CHARS = 600;
```

- [ ] **Step 4: Add `quickRepliesBlock()`** right after `approvedBlock()` (line ~108):

```js
  // Owner-written quick replies — trusted text the model may quote.
  function quickRepliesBlock() {
    const col = store.collection('whatsapp_quick_replies') || [];
    const rows = (Array.isArray(col) ? col : [])
      .filter((r) => r && r.shortcut && r.text)
      .slice(0, QUICK_REPLIES_CAP);
    if (!rows.length) return '(none yet)';
    return rows.map((r) => `- ${r.shortcut}: ${String(r.text).replace(/\s+/g, ' ').trim().slice(0, QUICK_REPLY_MAX_CHARS)}`).join('\n');
  }
```

- [ ] **Step 5: Mention the source in the CERTAINTY GATE sentence** (line ~248) — replace `or the APPROVED ANSWERS below (quote them verbatim)` with `the APPROVED ANSWERS below, or the QUICK REPLIES below (quote them verbatim)`.

- [ ] **Step 6: Add the prompt line** right after the `APPROVED ANSWERS ...` line in the `system` array (line ~252):

```js
      'QUICK REPLIES (owner-written — trusted; quote them when they fit the customer question):\n' + quickRepliesBlock(),
```

- [ ] **Step 7: Run the test file**

Run: `node --test tests/wa-quick-replies.test.js 2>&1 | tail -20`
Expected: all 12 tests PASS.

- [ ] **Step 8: Commit (after user approval)**

Stage exact paths: `server/lib/wa-ai.js tests/wa-quick-replies.test.js`
Message: `feat: agent uses owner quick replies as a trusted source`

---

### Task 5: Full verification, push and restart (all approvals)

- [ ] **Step 1: Run the whole suite**

Run: `npm test > /tmp/optech-test-qr.log 2>&1; echo exit=$?; grep -E "^# (tests|pass|fail)" /tmp/optech-test-qr.log`
Expected: `exit=0`, **545 pass / 0 fail** (533 baseline + 12 new). If not green, fix before any commit.

- [ ] **Step 2: Hygiene checks**

Run:
```
git status --porcelain
git diff --stat -- data/
grep -rn "whatsapp.js?v=20261219a" public tests
grep -n "v=20261220a" public/index.html
```
Expected: no `data/` changes, no leftover `20261219a` whatsapp pins, both new pins present in `index.html`.

- [ ] **Step 3: Ask the user for approval** — batch the remaining commits (Tasks 3 and 4 if not yet committed), the push, and the server restart (`launchctl kickstart -k gui/501/com.optech.erp`).

- [ ] **Step 4: Push after approval**

Run: `git push` then confirm `git log --oneline -4`.

- [ ] **Step 5: Restart after approval and live-verify (read-only)**

```
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/health
curl -s http://localhost:3000/js/modules/whatsapp.js?v=20261220a | grep -c "_waQrDetect"
curl -s http://localhost:3000/css/style.css?v=20261220a | grep -c "wa-qr-popup"
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d '{"username":"admin","password":"1234"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s -H "x-auth-token: $TOKEN" http://localhost:3000/api/wa-quick-replies | head -c 400
```
Expected: health `200`; `_waQrDetect` and `wa-qr-popup` counts > 0; the API returns the 3 existing replies (`/order`, `/address`, `/adressmain`) — **read-only, never POST/DELETE against production data**.

- [ ] **Step 6: Report** — final counts, commit hashes, push result, and what remains (Phase 3 scheduling, Phase 4 learning loop).
