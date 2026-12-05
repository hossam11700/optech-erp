# Quotation Fixes + Inventory Images + Website → Inventory Sync — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix four reported ERP problems and one data-integrity gap: (1) a duplicated quotation must get today's issue date and a *fresh* validity window, (2) the logged-in user's name must pre-fill «Prepared By», (3) Inventory's broken product images must be restored and guarded against breaking again, (4) every published Odoo website product must sync into Inventory exactly once, and (5) quotation line edits must write back to the Inventory record they came from and survive later syncs.

**Architecture:** All work lives in the existing Express + vanilla-JS ERP (no bundler, plain `<script>` tags). Two small client-side quotation fixes in `quotations.js`; a shared `imgOrPlaceholder`/`_imgFail` guard in `main.js`; a require-able restore module `scripts/lib/restore-images.js` + CLI `scripts/restore-inventory-images.js`; a rewritten `POST /api/odoo/sync/products/import` in `server/routes/odoo.js` with per-field local-edit locks (`_local` vs `_synced`); a client entry point `syncWebsiteToInventory(btn, opts)` in `modules/odoo.js` wired to two buttons plus a once-per-session auto-sync; `DbClient.loadCollection`/`setRev` in `db-client.js`. Every behaviour lands with a failing test first.

**Tech Stack:** Node 22 (`node:test`, `node:assert/strict`), Express 4, vanilla browser JS, `vm.runInNewContext` test harnesses, JSON-file DB (`server/lib/db.js`), Odoo 19 JSON-2 API.

**Source of truth:** `docs/superpowers/specs/2026-12-05-quotation-and-inventory-sync-design.md` (commit `88a516d`). Task sections abbreviate the spec; **the spec wins on any disagreement.**

## Global Constraints

- **TDD, strictly:** write the failing test, watch it fail, then implement. Never write implementation first.
- **Never** `git add -A` or `git add .` — stage the explicit paths listed in each task.
- **Never commit:** `.claude/skills/ui-ux-pro-max/*`, `.opencode/skills/ui-ux-pro-max/*`, `public/js/app.js.bak`, `public/print.zip`.
- **Do not restart** the ERP server or the WhatsApp worker without explicit user approval (only Task 9 asks, once).
- Do not edit `public/js/app.js` (legacy copy — not loaded by `index.html`), print templates (`public/print/*`), or anything WooCommerce.
- Do not touch the WooCommerce browser tab / `server/routes/woocommerce*`.
- New user-visible strings must be added to `_LANG_AR` in `public/js/i18n.js` (English key → Arabic value); `__(key)` falls back to the key itself.
- Commit after every task with the message given in that task; keep commits scoped to the task's files.

## Repo Orientation (read before Task 1)

- **Load order** (`public/index.html`): `js/db-client.js` (L28) → `js/i18n.js` (L112) → `js/main.js` (L114) → modules (`quotations.js?v=…` L123, `inventory.js` L126, `odoo.js` L134). No bundler — everything declared at top level of `main.js` is a window global that modules can call.
- **Tests:** `npm test` = `node --test --test-force-exit 'tests/**/*.test.js'` — baseline **296 passing**. Single file: `node --test tests/<name>.test.js`. `rg` is not installed; use `grep`.
- **Client-module tests** boot a file in a `vm` context with stubs for the `main.js` globals it touches (see `tests/mobile-wizard.test.js`, `tests/q-done-sheet.test.js` for the source-assert style; our tasks build full behavioural boots). `public/js/modules/quotations.js` has one top-level side effect: `document.addEventListener('paste', …)` — the sandbox `document` must provide `addEventListener`.
- **Server tests** use `tests/helpers/server.js`, or the vm boot in `tests/odoo-website-products.test.js` (recording router + recording `fetch` + `require` stubs) — Task 7 copies and extends that harness.
- **JSON DB** (`server/lib/db.js`): `db.collection(name)` returns the live array; `db.write()` persists (does **not** bump revs); `db.getRev(name)` / `db.bumpRev(name)` read/persist the per-collection rev in `_meta` and `bumpRev` returns the new rev.
- **Data API:** `GET /api/db` → `{ _revs: {...} }`; `GET /api/db/:col` → bare array (no rev); `POST /api/db/:col?rev=N` → 409 when stale. Auth header `x-auth-token`.
- **Odoo:** JSON-2 transport (`odooCall`), legacy transport (`odooLogin`/`odooFetch`), dispatcher `odooRpc(model, method, params)` — all in `server/routes/odoo.js`. Domains are **field-first prefix** notation: `[['is_published','=',true]]`. Public image URL: `<host>/web/image/product.template/<id>/image_512`. Config lives in the DB file under `odoo_config` (read via `getConfig()` inside `odoo.js`).
- **Images:** files under `data/images/`, served at `/api/images/file/<name>` (`server/routes/images.js`), `IMAGES_DIR` from `server/config.js`. Inventory image refs look like `/api/images/file/inv_<recordId>.jpg`.
- **i18n:** keys are exact English strings; Arabic in `_LANG_AR` (`public/js/i18n.js`).
- **Helpers available in client code:** `_isoDate(d)`, `_isoToday()`, `esc()`, `icon(name)`, `toast(msg, 'error'|'warn')`, `showBtnSpinner(btn,label)` / `hideBtnSpinner(btn,label,bg)`, `metaRow(id,val,label)`, `B/FLD/TH/TD/DRAG_HANDLE/tRow/tRowCb` style helpers, `saveDB(coll)`, `logActivity(...)`, `_refreshView()`, `_currentSection` (module section name currently on screen).

## Task overview

| # | Deliverable | Test file |
|---|---|---|
| T1 | Duplicate quotation → today + fresh validity | `tests/q-duplicate.test.js` |
| T2 | «Prepared By» = logged-in user | `tests/q-prepared-by.test.js` |
| T3 | `invId` plumbing (row hidden input → `qCollect`) | `tests/q-inventory-writeback.test.js` (part A) |
| T4 | Quotation → inventory write-back + `saveItem` stamps | `tests/q-inventory-writeback.test.js` (part B) |
| T5 | `imgOrPlaceholder`/`_imgFail` guard at all 7 sites | `tests/image-guard.test.js` (extra; spec §4 does not require it) |
| T6 | Restore module + CLI for broken images | `tests/restore-images.test.js` |
| T7 | Rewritten `POST /api/odoo/sync/products/import` | `tests/odoo-website-sync.test.js` |
| T8 | Sync buttons + auto-sync + inventory-only reload | `tests/odoo-sync-ui.test.js` |
| T9 | Full verification, `?v=` bump, restore run + approved restart | — (commands only) |

---

## Task 1: Duplicated quotation gets today's date and a fresh validity window

**Files:**
- Create `tests/q-duplicate.test.js`
- Modify `public/js/modules/quotations.js` — `duplicateQuotation` (currently one line at ~L195)

**Why:** `duplicateQuotation` already sets `copy.date = _isoDate(new Date())` but keeps the original's `validUntil`, so the modal shows a stale/expired validity. The modal recomputes validity from the first term's N days **only when `rec.validUntil` is empty** (`value="${rec.validUntil||_isoDate(vDate)}"` where `vDate = today + N` from `rec._terms[0]`) — so the fix is to drop the copied field.

### Step 1 — write the failing test

Create `tests/q-duplicate.test.js`:

```js
'use strict';
/**
 * Duplicating a quotation must produce a fresh document: today's issue
 * date and a validity window recomputed from the quotation's terms —
 * never the original's validity date (spec §3.1).
 *
 * duplicateQuotation hands a copy straight to openQuotationModal, so the
 * assertions read the rendered modal fields.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'quotations.js'), 'utf8');

/* Same pure date helpers as main.js, so expectations match the app. */
const iso = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = iso(new Date());
const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

function boot() {
  const opened = [];   // HTML captured from openModalShell
  const ls = [];       // _lss(key, value) calls
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    // main.js globals used while building the modal
    __: k => k,
    esc: s => String(s == null ? '' : s),
    icon: () => '',
    B: () => '', FLD: () => '', TH: () => '', TD: () => '', DRAG_HANDLE: () => '',
    tRow: () => '', tRowCb: () => '',
    metaRow: (id, val, label) => `<input id="${id}" type="text" value="${val}">`,
    openModalShell: html => opened.push(html),
    closeModalShell() {},
    makeSortable() {},
    makeTableDraggable() {},
    showAIAssistant() {},
    openInventoryPicker() {},
    _isoDate: iso,
    _isoToday: () => today,
    _ls: () => null,
    _lss: (k, v) => ls.push([k, v]),
    TAX_RATE: 0.14,
    DbClient: { getCurrentUser: () => ({ name: 'Ola Farid' }) },
    db: { quotations: [], inventory: [] },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    alert() {}, setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'quotations.js' });
  return { ctx, opened, ls };
}

function field(html, id) {
  const m = html.match(new RegExp(`id="${id}" type="text" value="([^"]*)"`));
  return m ? m[1] : null;
}

test('duplicate opens a fresh document: today + validity from the terms', () => {
  const { ctx, opened, ls } = boot();
  ctx.db.quotations.push({
    id: 'QUO-260005', client: 'ACME', phone: '0100', date: '2026-11-20',
    validUntil: '2030-01-01', preparedBy: 'Ahmed', total: 5, status: 'pending',
    _items: [{ desc: 'Samsung Panel', spec: '4K', qty: 2, price: 100, imgBase64: '' }],
    _terms: ['الأسعار صالحة لمدة 30 يوم']
  });

  ctx.duplicateQuotation('QUO-260005');

  assert.equal(opened.length, 1, 'the duplicate opens in the quotation modal');
  const html = opened[0];
  assert.equal(field(html, 'q-date'), today, 'issue date is today');
  assert.equal(field(html, 'q-valid'), plusDays(30), 'validity recomputed from the first term (30 days)');
  assert.notEqual(field(html, 'q-valid'), '2030-01-01', "the original's validity date is gone");
  const no = field(html, 'q-no');
  assert.match(no, /^QUO-\d{6}$/, 'a new quotation number is shown');
  assert.notEqual(no, 'QUO-260005', 'the number is not the original id');
  assert.ok(html.includes('value="Samsung Panel"'), 'items preserved');
  assert.ok(html.includes('30 يوم'), 'terms preserved (they drive the new validity)');
  assert.ok(ls.some(([k, v]) => k === 'lastQuotationNum' && v === 260002), 'the quotation counter advanced');
});
```

Run it and watch it fail:

```bash
node --test tests/q-duplicate.test.js
```

Expected failure (RED): `field(html,'q-valid')` is `'2030-01-01'`, assertion `expected '2026-…' (today+30)` fails — `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal`.

### Step 2 — implement

In `public/js/modules/quotations.js`, `duplicateQuotation` (~L195), add `delete copy.validUntil;` right after the date line. The line becomes:

```js
function duplicateQuotation(id){const orig=db.quotations.find(x=>x.id===id);if(!orig)return;qNum++;_lss('lastQuotationNum',qNum);const copy=JSON.parse(JSON.stringify(orig));delete copy.id;const _t=new Date();    copy.date=_isoDate(_t);delete copy.validUntil;openQuotationModal(copy);}
```

(Only the `delete copy.validUntil;` fragment is new — the modal then renders `q-valid` as `today + N` from `copy._terms[0]`.)

### Step 3 — verify

```bash
node --test tests/q-duplicate.test.js   # 1 pass
node --check public/js/modules/quotations.js
```

### Commit

```bash
git add tests/q-duplicate.test.js public/js/modules/quotations.js
git commit -m "quotations: duplicate gets today's date and a fresh validity window"
```

---

## Task 2: «Prepared By» pre-fills the logged-in user's name

**Files:**
- Create `tests/q-prepared-by.test.js`
- Modify `public/js/modules/quotations.js` — `openQuotationModal` (header, ~L5–27)

**Why:** spec §3.2 — the modal must open with the session user's name in `q-by` for *new, duplicated and existing* quotations; the field stays editable; when there is no session name, fall back to `rec.preparedBy`.

**Spec formula (verbatim):**

```js
const who = (DbClient.getCurrentUser() && DbClient.getCurrentUser().name) || rec.preparedBy || '';
```

### Step 1 — write the failing test

Create `tests/q-prepared-by.test.js`. It reuses the exact harness from Task 1 (copy it — same `boot()`, `field()` helpers and date helpers):

```js
'use strict';
/**
 * «Prepared By» opens with the logged-in user's name for every quotation
 * (new, duplicated, existing); falls back to the stored preparedBy when
 * the session has no name (spec §3.2).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'quotations.js'), 'utf8');

const iso = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = iso(new Date());

function boot(user) {
  const opened = [];
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    __: k => k,
    esc: s => String(s == null ? '' : s),
    icon: () => '',
    B: () => '', FLD: () => '', TH: () => '', TD: () => '', DRAG_HANDLE: () => '',
    tRow: () => '', tRowCb: () => '',
    metaRow: (id, val, label) => `<input id="${id}" type="text" value="${val}">`,
    openModalShell: html => opened.push(html),
    closeModalShell() {},
    makeSortable() {},
    makeTableDraggable() {},
    showAIAssistant() {},
    openInventoryPicker() {},
    _isoDate: iso,
    _isoToday: () => today,
    _ls: () => null,
    _lss() {},
    TAX_RATE: 0.14,
    DbClient: { getCurrentUser: () => user },
    db: { quotations: [], inventory: [] },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    alert() {}, setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'quotations.js' });
  return { ctx, opened };
}

const byId = html => (html.match(/id="q-by" type="text" value="([^"]*)"/) || [])[1];

test('a new quotation opens with the session user name', () => {
  const { ctx, opened } = boot({ id: 1, username: 'ola', name: 'Ola Farid', role: 'admin' });
  ctx.openQuotationModal();
  assert.equal(byId(opened[0]), 'Ola Farid');
});

test('an existing quotation also shows the session user name', () => {
  const { ctx, opened } = boot({ id: 1, username: 'ola', name: 'Ola Farid', role: 'admin' });
  ctx.openQuotationModal({ id: 'QUO-260005', client: 'ACME', preparedBy: 'Ahmed', _items: [] });
  assert.equal(byId(opened[0]), 'Ola Farid', 'the logged-in user wins over the stored name');
});

test('a duplicated quotation shows the session user name', () => {
  const { ctx, opened } = boot({ id: 1, username: 'ola', name: 'Ola Farid', role: 'admin' });
  ctx.db.quotations.push({ id: 'QUO-260005', client: 'ACME', preparedBy: 'Ahmed', date: '2026-11-20', validUntil: '2030-01-01', _items: [] });
  ctx.duplicateQuotation('QUO-260005');
  assert.equal(byId(opened[opened.length - 1]), 'Ola Farid');
});

test('falls back to the stored preparedBy when the session has no name', () => {
  const { ctx, opened } = boot(null);
  ctx.openQuotationModal({ id: 'QUO-260005', preparedBy: 'Ahmed', _items: [] });
  assert.equal(byId(opened[0]), 'Ahmed');

  const fresh = boot({ id: 2, username: 'bob', name: '', role: 'sales' });
  fresh.ctx.openQuotationModal({ id: 'QUO-260006', preparedBy: 'Sara', _items: [] });
  assert.equal(byId(fresh.opened[0]), 'Sara', 'an empty session name also falls back');
});
```

Run it:

```bash
node --test tests/q-prepared-by.test.js
```

Expected failure (RED): first three tests get `'Ahmed'`/`''` instead of `'Ola Farid'` — `AssertionError: Expected values to be strictly equal: 'Ahmed' !== 'Ola Farid'`. (The last test may pass already — that's fine; it pins the fallback.)

### Step 2 — implement

In `public/js/modules/quotations.js`, `openQuotationModal` — two edits:

1. After `const rec=existing||{},t=new Date();` (L5) add:

```js
    const who=(DbClient.getCurrentUser()&&DbClient.getCurrentUser().name)||rec.preparedBy||'';
```

2. In the modal header, replace

```js
${metaRow('q-by',rec.preparedBy||'',__('Prepared By'))}
```

with

```js
${metaRow('q-by',who,__('Prepared By'))}
```

`qCollect` keeps reading the input as before — no change there.

### Step 3 — verify

```bash
node --test tests/q-prepared-by.test.js        # 4 pass
node --test tests/q-duplicate.test.js          # still 1 pass (Task 1 intact)
node --check public/js/modules/quotations.js
```

### Commit

```bash
git add tests/q-prepared-by.test.js public/js/modules/quotations.js
git commit -m "quotations: Prepared By pre-fills the logged-in user"
```

---

## Task 3: `invId` plumbing — rows carry their inventory record id (write-back part A)

**Files:**
- Create `tests/q-inventory-writeback.test.js` (Part A — T4 appends Part B)
- Modify `public/js/modules/quotations.js` — `qRowHTML` (L40), `qCollect` (L119)
- Modify `public/js/modules/inventory.js` — `pickInventoryItem` quotation branch (~L309)

**Why:** spec §3.3 — the write-back in T4 must know *which* inventory record a quotation line came from. The picker injects the id as a hidden input; `qCollect` harvests it.

### Step 1 — write the failing test

Create `tests/q-inventory-writeback.test.js`:

```js
'use strict';
/**
 * Quotation → inventory write-back (spec §3.3).
 * Part A (Task 3): the row carries its inventory id and qCollect harvests it.
 * Part B (Task 4): _pushQuotation resolves id → normalized name → create,
 * applies the field rules and stamps _local only on real changes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULES = path.join(__dirname, '..', 'public', 'js', 'modules');
const read = f => fs.readFileSync(path.join(MODULES, f), 'utf8');
const Q_SRC = read('quotations.js');

const iso = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = iso(new Date());

/* Shared sandbox: enough main.js globals to boot quotations.js and drive
   the modal, qCollect and _pushQuotation. */
function boot({ user = { name: 'Ola Farid' }, rows = [], fields = {} } = {}) {
  const calls = { opened: [], saved: [], activity: [], notifications: [] };
  const baseFields = {
    'q-grand': { textContent: 'EGP 0.00' },
    'q-no': { value: 'QUO-260005' }, 'q-client': { value: 'ACME' },
    'q-phone': { value: '' }, 'q-email': { value: '' },
    'q-date': { value: today }, 'q-valid': { value: '' }, 'q-by': { value: '' },
    'q-tax-cb': { checked: true }, 'q-inst-cb': { checked: true }, 'q-disc-cb': { checked: false },
    'q-disc': { value: '0' }, 'q-ship': { value: '0' }, 'q-inst': { value: '0' },
    ...fields
  };
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: id => baseFields[id] || null,
      querySelectorAll: sel => (sel === '#q-items tbody tr' ? rows : []),
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    __: k => k,
    esc: s => String(s == null ? '' : s),
    icon: () => '',
    B: () => '', FLD: () => '', TH: () => '', TD: () => '', DRAG_HANDLE: () => '',
    tRow: () => '', tRowCb: () => '',
    metaRow: (id, val) => `<input id="${id}" type="text" value="${val}">`,
    openModalShell: html => calls.opened.push(html),
    closeModalShell() {},
    makeSortable() {}, makeTableDraggable() {}, showAIAssistant() {}, openInventoryPicker() {},
    _isoDate: iso, _isoToday: () => today,
    _ls: () => null, _lss() {},
    TAX_RATE: 0.14,
    DbClient: { getCurrentUser: () => user },
    db: { quotations: [], inventory: [] },
    saveDB: async k => { calls.saved.push(k); },
    logActivity: (t, m) => { calls.activity.push([t, m]); },
    addNotification: (...a) => calls.notifications.push(a),
    autoRegisterCustomer() {},
    _refreshView() {},
    toast() {}, alert() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(Q_SRC, ctx, { filename: 'quotations.js' });
  return { ctx, calls };
}

/* A fake #q-items row exposing the inputs qCollect reads. */
function fakeRow(vals) {
  return { querySelector: sel => vals[sel] };
}

// ── Part A: the id rides along with the row ────────────────────────────

test('qRowHTML renders the hidden inventory id for a picked row', () => {
  const { ctx } = boot();
  const html = ctx.qRowHTML({ desc: 'Widget', invId: 'inv-9' });
  assert.ok(html.includes('class="q-invid" value="inv-9"'), 'hidden .q-invid carries the id');
});

test('qRowHTML works for rows without an inventory id', () => {
  const { ctx } = boot();
  const html = ctx.qRowHTML({ desc: 'Typed by hand' });
  assert.ok(html.includes('class="q-invid" value=""'), 'empty id, no crash');
});

test('qCollect harvests invId from every row', () => {
  const { ctx } = boot({
    rows: [
      fakeRow({
        '.q-desc': { value: 'Widget' }, '.q-spec': { value: 'spec' },
        '.q-img-data': { value: '' }, '.q-qty': { value: '2' },
        '.q-price': { value: '100' }, '.q-invid': { value: 'inv-1' }
      }),
      fakeRow({
        '.q-desc': { value: 'Hand typed' }, '.q-spec': { value: '' },
        '.q-img-data': { value: '' }, '.q-qty': { value: '1' },
        '.q-price': { value: '5' }, '.q-invid': { value: '' }
      })
    ]
  });
  const rec = ctx.qCollect();
  assert.equal(rec._items.length, 2);
  assert.equal(rec._items[0].invId, 'inv-1');
  assert.equal(rec._items[1].invId, '');
});

test('pickInventoryItem stamps the inventory id into the new quotation row', () => {
  const { ctx } = boot();
  ctx.db.inventory.push({ id: 'inv-7', name: 'Projector', description: 'A projector', category: 'AV', unit: 'pcs', salePrice: 500, imgBase64: '' });
  let inserted = '';
  ctx.document.querySelector = sel => (sel === '#q-items tbody'
    ? { insertAdjacentHTML: (pos, html) => { inserted = html; } }
    : null);
  ctx.pickInventoryItem('inv-7', 'quotation');
  assert.ok(inserted, 'a row was appended');
  assert.ok(inserted.includes('class="q-invid" value="inv-7"'), 'the row carries invId');
});
```

Run it:

```bash
node --test tests/q-inventory-writeback.test.js
```

Expected failure (RED): first and third/fourth tests fail — `qRowHTML` has no `.q-invid` (html lacks the class), `qCollect` items lack `invId` (`undefined !== 'inv-1'`).

### Step 2 — implement

**2a. `public/js/modules/quotations.js` → `qRowHTML` (L40).** In the image cell, immediately after the existing

```html
<input type="hidden" class="q-img-data" value="${it.imgBase64||''}">
```

add:

```html
<input type="hidden" class="q-invid" value="${it.invId||''}">
```

**2b. `public/js/modules/quotations.js` → `qCollect` (L119).** In the `items.push({...})` object add `invId` after `price`:

```js
items.push({desc:r.querySelector('.q-desc')?.value||'',spec:r.querySelector('.q-spec')?.value||'',imgBase64:r.querySelector('.q-img-data')?.value||'',qty:parseFloat(r.querySelector('.q-qty')?.value)||0,price:parseFloat(r.querySelector('.q-price')?.value)||0,invId:r.querySelector('.q-invid')?.value||''});
```

**2c. `public/js/modules/inventory.js` → `pickInventoryItem` quotation branch (~L309).** Add `invId: it.id` to the object passed to `qRowHTML`:

```js
        document.querySelector('#q-items tbody').insertAdjacentHTML('beforeend',qRowHTML({
            desc:it.name||'',
            spec:specText,
            imgBase64:it.imgBase64||'',
            qty:1,
            price:it.salePrice||0,
            invId:it.id
        }));
```

### Step 3 — verify

```bash
node --test tests/q-inventory-writeback.test.js   # 4 pass
node --check public/js/modules/quotations.js
node --check public/js/modules/inventory.js
npm test                                          # still green (296+4)
```

### Commit

```bash
git add tests/q-inventory-writeback.test.js public/js/modules/quotations.js public/js/modules/inventory.js
git commit -m "quotations: rows carry their inventory id for write-back"
```

---

## Task 4: Quotation save writes back to Inventory + `saveItem` stamps (write-back part B)

**Files:**
- Modify `tests/q-inventory-writeback.test.js` — append Part B
- Modify `public/js/modules/quotations.js` — new `qWriteBackInventory` + helpers, wire into `_pushQuotation` (L120)
- Modify `public/js/modules/inventory.js` — `saveItem` (L247)

**Why:** spec §3.3/§3.5 — a quotation line edits the product it was picked from (id → normalized name → create), every *changed* field gets a `rec._local[field]` stamp so Task 7's sync respects it; the Inventory modal stamps the same way and must stop wiping `odooId`/`_synced`/`_local` on save.

> Note: the old inline "auto-add missing items" block inside `_pushQuotation` is fully replaced by `qWriteBackInventory` (same create shape, plus updates). No existing test depends on that block or its log message (verified).

### Step 1 — write the failing tests

Append to `tests/q-inventory-writeback.test.js` (the `boot()` helper from Part A is reused as-is):

```js
// ── Part B: write-back on save ────────────────────────────────────────

test('id match wins over a colliding name', async () => {
  const { ctx, calls } = boot();
  ctx.db.inventory = [
    { id: 'inv-1', name: 'Widget', salePrice: 10, description: 'first' },
    { id: 'inv-2', name: 'Widget', salePrice: 99, description: 'second' }
  ];
  await ctx._pushQuotation({
    id: 'QUO-260005', client: 'ACME', total: 1,
    _items: [{ desc: 'Widget', spec: 'fresh', price: 55, qty: 2, imgBase64: '', invId: 'inv-2' }]
  });
  assert.equal(ctx.db.inventory[1].salePrice, 55, 'the id-matched record is updated');
  assert.equal(ctx.db.inventory[1].description, 'fresh');
  assert.equal(ctx.db.inventory[0].salePrice, 10, 'the name-colliding record is untouched');
  assert.equal(ctx.db.inventory[0]._local, undefined, 'untouched records get no stamps');
  assert.equal(typeof ctx.db.inventory[1]._local.salePrice, 'number', 'changed field is stamped');
  assert.ok(calls.saved.includes('inventory'), 'inventory persisted');
});

test('falls back to normalized name when the row has no id', async () => {
  const { ctx } = boot();
  ctx.db.inventory = [{ id: 'inv-1', name: '  Widget ', salePrice: 10 }];
  await ctx._pushQuotation({
    id: 'QUO-260006', client: 'X', total: 1,
    _items: [{ desc: 'widget', spec: '', price: 20, qty: 1, imgBase64: '' }]
  });
  assert.equal(ctx.db.inventory[0].salePrice, 20, 'trim + case-insensitive name match');
  assert.equal(typeof ctx.db.inventory[0]._local.salePrice, 'number');
});

test('an unmatched line creates a new inventory record without stamps', async () => {
  const { ctx, calls } = boot();
  ctx.db.inventory = [];
  await ctx._pushQuotation({
    id: 'QUO-260007', client: 'X', total: 1,
    _items: [{ desc: 'Brand New Gadget', spec: 'nice', price: 42, qty: 3, imgBase64: 'data:image/png;base64,AA' }]
  });
  assert.equal(ctx.db.inventory.length, 1);
  const rec = ctx.db.inventory[0];
  assert.equal(rec.name, 'Brand New Gadget');
  assert.equal(rec.salePrice, 42);
  assert.equal(rec.currentStock, 3);
  assert.equal(rec.description, 'nice');
  assert.equal(rec.imgBase64, 'data:image/png;base64,AA');
  assert.equal(rec.created, today);
  assert.equal(rec._local, undefined, 'new records carry no local stamps');
  assert.ok(calls.saved.includes('inventory'));
});

test('generated Category/Unit lines are stripped before writing the description', async () => {
  const { ctx } = boot();
  ctx.db.inventory = [{ id: 'inv-1', name: 'Widget', salePrice: 10, description: 'keep me' }];
  await ctx._pushQuotation({
    id: 'QUO-260008', client: 'X', total: 1,
    _items: [{ desc: 'Widget',
      spec: 'Great screen\nCategory: AV\nUnit: pcs\nالتصنيف: شاشات\nالوحدة: حبة',
      price: 10, qty: 1, imgBase64: '' }]
  });
  assert.equal(ctx.db.inventory[0].description, 'Great screen');
  assert.equal(typeof ctx.db.inventory[0]._local.description, 'number');
});

test('a row with only generated lines never clobbers the stored description', async () => {
  const { ctx } = boot();
  ctx.db.inventory = [{ id: 'inv-1', name: 'Widget', salePrice: 10, description: 'keep me' }];
  await ctx._pushQuotation({
    id: 'QUO-260009', client: 'X', total: 1,
    _items: [{ desc: 'Widget', spec: 'Category: AV\nUnit: pcs', price: 10, qty: 1, imgBase64: '' }]
  });
  assert.equal(ctx.db.inventory[0].description, 'keep me');
  assert.equal(ctx.db.inventory[0]._local, undefined, 'nothing changed → no stamps');
});

test('clearing a row image never deletes the product image; setting one updates it', async () => {
  const { ctx } = boot();
  const img = 'data:image/png;base64,BB';
  ctx.db.inventory = [
    { id: 'inv-1', name: 'Alpha', salePrice: 1, imgBase64: img },
    { id: 'inv-2', name: 'Beta', salePrice: 1, imgBase64: img }
  ];
  await ctx._pushQuotation({
    id: 'QUO-260010', client: 'X', total: 1,
    _items: [
      { desc: 'Alpha', spec: '', price: 1, qty: 1, imgBase64: '' },
      { desc: 'Beta', spec: '', price: 1, qty: 1, imgBase64: 'data:image/png;base64,CC' }
    ]
  });
  assert.equal(ctx.db.inventory[0].imgBase64, img, 'empty row image leaves the product image alone');
  assert.equal(ctx.db.inventory[0]._local, undefined);
  assert.equal(ctx.db.inventory[1].imgBase64, 'data:image/png;base64,CC');
  assert.equal(typeof ctx.db.inventory[1]._local.imgBase64, 'number');
});

// ── Part B2: the Inventory modal stamps the same way ──────────────────

function bootInventory({ fields, records }) {
  const calls = { saved: [] };
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: id => (id in fields ? { value: fields[id] == null ? '' : fields[id], style: {} } : null),
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    __: k => k,
    esc: s => String(s == null ? '' : s),
    escapeHtml: s => String(s == null ? '' : s),
    icon: () => '',
    db: { inventory: records, inventory_movements: [], quotations: [] },
    _isoDate: iso, _isoToday: () => today,
    saveDB: async k => calls.saved.push(k),
    closeModalShell() {}, renderInvTab() {}, updateInvTopActions() {}, _refreshView() {},
    toast() {}, alert() {}, logActivity() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(read('inventory.js'), ctx, { filename: 'inventory.js' });
  return { ctx, calls };
}

test('saveItem stamps only changed fields and keeps sync metadata', async () => {
  const fields = {
    'it-name': 'Widget', 'it-sku': 'SK-1', 'it-category': 'AV', 'it-cat-new': null,
    'it-unit': 'pcs', 'it-cost': '10', 'it-sale': '77', 'it-current': '5',
    'it-min': '2', 'it-location': 'A1', 'it-supplier': 'S', 'it-desc': 'desc',
    'it-img': 'data:image/png;base64,DD'
  };
  const { ctx, calls } = bootInventory({
    fields,
    records: [{ id: 'inv-1', name: 'Widget', sku: 'SK-1', category: 'AV', unit: 'pcs',
      costPrice: 10, salePrice: 10, currentStock: 5, minStock: 2, location: 'A1',
      supplier: 'S', description: 'desc', imgBase64: 'data:image/png;base64,DD',
      created: '2026-01-01', odooId: 453, _synced: { salePrice: 123 }, _local: { name: 111 } }]
  });
  await ctx.saveItem('inv-1');
  const rec = ctx.db.inventory[0];
  assert.equal(rec.odooId, 453, 'odooId survives the modal save');
  assert.deepEqual(rec._synced, { salePrice: 123 }, '_synced survives');
  assert.equal(rec.salePrice, 77, 'the new price is written');
  assert.equal(typeof rec._local.salePrice, 'number', 'the changed price is stamped');
  assert.equal(rec._local.name, 111, 'pre-existing stamps are kept');
  assert.equal(rec._local.currentStock, undefined, 'unchanged fields are not stamped');
  assert.equal(rec.created, '2026-01-01', 'created is preserved');
  assert.ok(calls.saved.includes('inventory'));
});
```

Run it:

```bash
node --test tests/q-inventory-writeback.test.js
```

Expected failure (RED): the write-back tests fail (`_pushQuotation` has no `qWriteBackInventory` — `TypeError: ctx.qWriteBackInventory is not a function` or updated values missing), and `saveItem` fails on `odooId`/`_synced` (`undefined !== 453`) because the modal rebuilds the record from scratch.

> If `bootInventory` throws while loading `inventory.js`, read the error and add the missing main.js global to the sandbox (the module has no top-level side effects other than declarations — every stub listed above should cover it).

### Step 2 — implement

**2a. `public/js/modules/quotations.js` — new helpers + `qWriteBackInventory`, inserted directly above `async function _pushQuotation` (L120):**

```js
function _qNormName(s){return String(s||'').trim().toLowerCase();}
function _qStripGenLines(s){
    return String(s||'').split('\n').filter(l=>{
        const t=l.trim();
        return t && !(t.startsWith('Category:')||t.startsWith('Unit:')||t.startsWith('التصنيف:')||t.startsWith('الوحدة:'));
    }).join('\n').trim();
}
/* Spec §3.3: each line writes back to the inventory record it came from
   (invId → normalized name → create). Only real changes are written, and
   each changed field is stamped in _local so a later website sync (§3.5)
   keeps the local value. */
async function qWriteBackInventory(qrec){
    if(!qrec||!qrec._items||!qrec._items.length)return;
    if(!db.inventory)db.inventory=[];
    let changed=false;
    for(const it of qrec._items){
        if(!it.desc||!it.desc.trim())continue;
        let idx=-1;
        if(it.invId)idx=db.inventory.findIndex(x=>x.id===it.invId);
        if(idx<0)idx=db.inventory.findIndex(x=>_qNormName(x.name)===_qNormName(it.desc));
        if(idx<0){
            db.inventory.push({id:Date.now().toString()+'_'+Math.random().toString(36).slice(2,6),name:it.desc,sku:'',category:'',unit:'pcs',costPrice:0,salePrice:it.price||0,currentStock:it.qty||0,minStock:0,location:'',supplier:'',description:it.spec||'',imgBase64:it.imgBase64||'',created:_isoToday()});
            changed=true;
            continue;
        }
        const inv=db.inventory[idx];
        const now=Date.now();
        const set=(f,v)=>{if(inv[f]===v)return;if(!inv._local)inv._local={};inv[f]=v;inv._local[f]=now;changed=true;};
        set('name',it.desc);
        const spec=_qStripGenLines(it.spec);
        if(spec)set('description',spec);
        if(Number.isFinite(it.price))set('salePrice',it.price);
        if(it.imgBase64)set('imgBase64',it.imgBase64);
    }
    if(changed){await saveDB('inventory');logActivity('update',`${qrec.id} → inventory updated`);}
}
```

**2b. `public/js/modules/quotations.js` → `_pushQuotation` (L120).** Replace the whole auto-add block

```js
    if(rec._items&&rec._items.length){let added=0;for(const it of rec._items){if(!it.desc)continue;const exists=db.inventory.find(inv=>inv.name.toLowerCase()===it.desc.toLowerCase());if(!exists){db.inventory.push({id:Date.now().toString()+'_'+Math.random().toString(36).slice(2,6),name:it.desc,sku:'',category:'',unit:'pcs',costPrice:0,salePrice:it.price||0,currentStock:it.qty||0,minStock:0,location:'',supplier:'',description:it.spec||'',imgBase64:it.imgBase64||'',created:_isoToday()});added++;}}if(added){await saveDB('inventory');logActivity('add',`${added} item(s) auto-added to inventory from quotation ${rec.id}`);}}
```

with

```js
    await qWriteBackInventory(rec);
```

so `_pushQuotation` reads: push/save the quotation → `await qWriteBackInventory(rec);` → `addNotification(...)` … (rest unchanged).

**2c. `public/js/modules/inventory.js` → `saveItem` (L247).** Replace

```js
    if(!db.inventory)db.inventory=[];
    if(id){const i=db.inventory.findIndex(x=>x.id===id);if(i>=0)db.inventory[i]=rec;}else db.inventory.push(rec);
```

with

```js
    if(!db.inventory)db.inventory=[];
    if(id){
        const i=db.inventory.findIndex(x=>x.id===id);
        if(i>=0){
            /* Keep the sync metadata `rec` doesn't carry (odooId/_synced/_local)
               and stamp every field the modal actually changed. */
            const prev=db.inventory[i],now=Date.now(),next={...prev,...rec};
            for(const k of ['name','sku','category','unit','costPrice','salePrice','currentStock','minStock','location','supplier','description','imgBase64']){
                if(prev[k]!==next[k]){if(!next._local)next._local={};next._local[k]=now;}
            }
            db.inventory[i]=next;
        }
    }else db.inventory.push(rec);
```

### Step 3 — verify

```bash
node --test tests/q-inventory-writeback.test.js   # 11 pass (4 Part A + 7 Part B)
node --check public/js/modules/quotations.js
node --check public/js/modules/inventory.js
npm test                                          # all green
```

### Commit

```bash
git add tests/q-inventory-writeback.test.js public/js/modules/quotations.js public/js/modules/inventory.js
git commit -m "quotations: write line items back to inventory on save"
```

---

## Task 5: Broken-image guard — `imgOrPlaceholder` / `_imgFail` at all 7 sites

**Files:**
- Modify `public/js/main.js` — new helpers next to `esc()` (~L101)
- Modify `public/js/modules/inventory.js` — 6 render sites (L58, L111, L143, L181, L262, L290)
- Modify `public/js/modules/quotations.js` — `qRowHTML` (L40)
- Create `tests/image-guard.test.js` (extra coverage — spec §4 does not list it, but acceptance #3 depends on it)

**Why:** spec §3.4 guard — a file that goes missing again must degrade to the existing dashed placeholder, never a broken-image icon. The placeholder HTML travels **URI-encoded** in the `<img>`'s `data-ph` attribute (so it can never break the attribute), and a global `onerror="_imgFail(this)"` swaps the img for the decoded div.

### Step 1 — write the failing test

Create `tests/image-guard.test.js`:

```js
'use strict';
/**
 * Broken-image guard (spec §3.4): thumbnails render through
 * imgOrPlaceholder(); a failed <img> swaps itself for the dashed
 * placeholder carried URI-encoded in data-ph.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = read('public/js/main.js');
const INV = read('public/js/modules/inventory.js');
const QUO = read('public/js/modules/quotations.js');

test('main.js defines the guard helpers', () => {
  assert.ok(MAIN.includes('function imgOrPlaceholder('), 'imgOrPlaceholder exists');
  assert.ok(MAIN.includes('function _imgFail('), '_imgFail exists');
  assert.ok(MAIN.includes('function _placeholderHTML('), '_placeholderHTML exists');
  assert.ok(MAIN.includes('onerror="_imgFail(this)"'), 'the img carries the inline handler');
  assert.ok(MAIN.includes('encodeURIComponent(_placeholderHTML'), 'placeholder travels URI-encoded');
});

test('every product thumbnail goes through the guard (7 sites)', () => {
  assert.ok(!INV.includes('<img src="${it.imgBase64}"'), 'inventory.js has no unguarded img');
  assert.ok(!QUO.includes('<img src="${it.imgBase64}"'), 'quotations.js has no unguarded img');
  assert.equal((INV.match(/imgOrPlaceholder\(/g) || []).length, 6, 'six inventory sites');
  assert.ok(QUO.includes('imgOrPlaceholder(it.imgBase64'), 'qRowHTML uses the guard');
});

test('_imgFail replaces a failed image with the decoded placeholder', () => {
  /* Extract the three standalone helpers from main.js and run them in a
     tiny context — they only need the URI codecs. */
  const start = MAIN.indexOf('function _placeholderHTML(');
  assert.ok(start > 0, 'helper block found');
  let d = 0, started = false, close = -1;
  const fnEnd = MAIN.indexOf('function _imgFail(');
  for (let j = MAIN.indexOf('{', fnEnd); j < MAIN.length; j++) {
    if (MAIN[j] === '{') { d++; started = true; }
    else if (MAIN[j] === '}') { d--; if (started && d === 0) { close = j; break; } }
  }
  const code = MAIN.slice(start, close + 1);
  const ctx = { encodeURIComponent, decodeURIComponent };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const { imgOrPlaceholder, _imgFail } = ctx;

  const html = imgOrPlaceholder('/api/images/file/gone.jpg', 'width:44px;height:36px;', 'P');
  assert.ok(html.includes('onerror="_imgFail(this)"'), 'img carries the guard');
  const ph = html.match(/data-ph="([^"]*)"/)[1];
  assert.ok(ph.includes('%3Cdiv'), 'placeholder is URI-encoded inside the attribute');

  let replaced = null;
  const img = { getAttribute: n => (n === 'data-ph' ? ph : null), parentNode: {}, set outerHTML(v) { replaced = v; } };
  _imgFail(img);
  assert.ok(replaced && replaced.startsWith('<div'), 'img replaced by the placeholder div');
  assert.ok(replaced.includes('width:44px'), 'box style preserved');

  assert.doesNotThrow(() => _imgFail({ getAttribute: () => null, parentNode: {} }), 'missing data-ph never throws');
  assert.doesNotThrow(() => _imgFail({ getAttribute: () => '%E0%A4%A', parentNode: {} }), 'bad encoding never throws');
});
```

Run it:

```bash
node --test tests/image-guard.test.js
```

Expected failure (RED): `AssertionError: imgOrPlaceholder exists` (helpers not written yet).

### Step 2 — implement

**2a. `public/js/main.js` — insert directly after the `esc()` function (~L101):**

```js
/* ── Broken-image guard (spec §3.4) ───────────────────────────────────
   Render any product thumbnail with imgOrPlaceholder(src, style, ph):
   if the file behind src disappears, onerror swaps the <img> for the
   dashed placeholder instead of the browser's broken-image icon. The
   placeholder HTML travels URI-encoded in data-ph (quotes included), so
   it can never break out of the attribute. `style` is shared by both
   branches and must end with a semicolon; it may carry font-size (the
   placeholder icons scale with it, exactly like the old inline divs). */
function _placeholderHTML(style,ph){
    const s=String(style||'').replace(/;?$/,';');
    return `<div style="${s}border:2px dashed var(--border-color,#ddd);display:flex;align-items:center;justify-content:center;color:var(--text-muted,#aaa);overflow:hidden;text-align:center;">${ph||''}</div>`;
}
function imgOrPlaceholder(src,style,ph){
    if(!src)return _placeholderHTML(style,ph);
    return `<img src="${src}" style="${String(style||'').replace(/;?$/,';')}" onerror="_imgFail(this)" data-ph="${encodeURIComponent(_placeholderHTML(style,ph))}">`;
}
function _imgFail(img){
    try{
        const ph=img&&img.getAttribute&&img.getAttribute('data-ph');
        if(ph&&img.parentNode)img.outerHTML=decodeURIComponent(ph);
    }catch(e){/* degrade to the broken img rather than throw mid-render */}
}
```

**2b. `public/js/modules/inventory.js` — replace each ternary (both branches) with one guarded call:**

| Line | Replace the whole `const thumb = …` / `const imgPreview = …` ternary with |
|---|---|
| L58 `showCategoryAddPicker` | `const thumb=imgOrPlaceholder(it.imgBase64,'width:100%;height:70px;object-fit:cover;border-radius:6px;display:block;font-size:24px;',icon('p'));` |
| L111 `_invItemRow` | `const thumb=imgOrPlaceholder(it.imgBase64,'width:44px;height:36px;object-fit:cover;border-radius:4px;display:block;font-size:16px;',icon('p'));` |
| L143 `renderItemsCards` | `const thumb=imgOrPlaceholder(it.imgBase64,'width:100%;height:100px;object-fit:cover;border-radius:8px;display:block;font-size:32px;',icon('p'));` |
| L181 `openItemModal` | `const imgPreview=imgOrPlaceholder(it.imgBase64,'width:120px;height:100px;object-fit:cover;border-radius:6px;display:block;margin-bottom:6px;font-size:28px;',icon('p'));` |
| L262 `openInventoryPicker` | `const thumb=imgOrPlaceholder(it.imgBase64,'width:100%;height:80px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;font-size:28px;',icon('p'));` |
| L290 `filterPickerItems` | `const thumb=imgOrPlaceholder(it.imgBase64,'width:100%;height:80px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;font-size:28px;',icon('p'));` |

Example for L111 — old:

```js
    const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:44px;height:36px;object-fit:cover;border-radius:4px;display:block;">`:
        `<div style="width:44px;height:36px;border:1px dashed #ddd;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:16px;">${icon('p')}</div>`;
```

new:

```js
    const thumb=imgOrPlaceholder(it.imgBase64,'width:44px;height:36px;object-fit:cover;border-radius:4px;display:block;font-size:16px;',icon('p'));
```

**2c. `public/js/modules/quotations.js` → `qRowHTML` (L40).** Replace the `imgPrev` ternary

```js
const imgPrev=it.imgBase64?`<img src="${it.imgBase64}" style="width:120px;height:100px;object-fit:cover;border-radius:3px;display:block;margin-bottom:4px;">`:'<div style="width:120px;height:100px;border:2px dashed var(--border-color,#ddd);border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--text-muted,#aaa);text-align:center;margin-bottom:4px;">'+__('No image')+'</div>';
```

with

```js
const imgPrev=imgOrPlaceholder(it.imgBase64,'width:120px;height:100px;object-fit:cover;border-radius:3px;display:block;margin-bottom:4px;font-size:9px;',__('No image'));
```

> Deliberately **not** guarded: `qSetRowImage` / `_setItemImg` previews (fresh data-URLs from the current upload — they cannot 404) and the logo/signature images (already have their own `onerror="this.style.display='none'"`).

### Step 3 — verify

```bash
node --test tests/image-guard.test.js     # 3 pass
node --check public/js/main.js
node --check public/js/modules/inventory.js
node --check public/js/modules/quotations.js
npm test                                   # all green — xss-render/list-controls still pass
```

### Commit

```bash
git add tests/image-guard.test.js public/js/main.js public/js/modules/inventory.js public/js/modules/quotations.js
git commit -m "ui: guard product thumbnails with a placeholder fallback"
```

---

## Task 6: Restore module + CLI for the broken images

**Files:**
- Create `scripts/lib/restore-images.js` (require-able, injectable)
- Create `scripts/restore-inventory-images.js` (CLI wrapper)
- Create `tests/restore-images.test.js`

**Why:** spec §3.4 — 201 inventory refs, 185 library refs and 28 quotation-item refs point at files that no longer exist. Recovery: (1) decode the June-22 backup's data URL and write it under the *exact filename the record already references* (record untouched), (2) else download the same-named published product's image from Odoo into `data/images/inv_<safeId>.jpg` and re-point, (3) else clear the ref so the placeholder shows. Idempotent; the module never touches real data (tests use an in-memory fs).

### Step 1 — write the failing test

Create `tests/restore-images.test.js`:

```js
'use strict';
/**
 * Image restore module (spec §3.4): backup decode → Odoo fallback → clear.
 * Driven entirely against an in-memory fs — real data is never touched
 * (the CLI run happens in the final task, against a copy first).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { restoreImages } = require('../scripts/lib/restore-images');

function memFs(files = {}) {
  return {
    files,
    read(f) { if (!(f in files)) throw new Error('ENOENT ' + f); return files[f]; },
    write(f, b) { files[f] = b; }
  };
}

const PNG = Buffer.from('89504e470d0a1a0a0d0a0000', 'hex'); // stand-in image bytes
const dataUrl = 'data:image/png;base64,' + PNG.toString('base64');

test('a broken ref is restored from the backup under its exact filename', async () => {
  const fsOps = memFs();
  const data = { inventory: [{ id: 'inv1', name: 'Widget', imgBase64: '/api/images/file/legacy_abc.jpg' }] };
  const backup = { inventory: [{ id: 'inv1', name: 'Widget', imgBase64: dataUrl }] };

  const stats = await restoreImages({ data, backup, imagesDir: '/img', fs: fsOps, write: true });

  assert.deepEqual(fsOps.files['/img/legacy_abc.jpg'], PNG, 'bytes written under the referenced filename');
  assert.equal(data.inventory[0].imgBase64, '/api/images/file/legacy_abc.jpg', 'record untouched');
  assert.equal(stats.inventory.fixed, 1);
  assert.equal(stats.dataChanged, false, 'record-only fixes never rewrite the data file');
});

test('no usable backup image → Odoo fallback, then clearing', async () => {
  const fsOps = memFs();
  const data = { inventory: [
    { id: 'a1', name: 'Odoo Product', imgBase64: '/api/images/file/inv_a1.jpg' },
    { id: 'a2', name: 'Lost Product', imgBase64: '/api/images/file/inv_a2.jpg' }
  ] };
  const asked = [];

  const stats = await restoreImages({
    data, backup: { inventory: [] }, imagesDir: '/img', fs: fsOps, write: true,
    odooImageFor: async name => { asked.push(name); return name === 'Odoo Product' ? PNG : null; }
  });

  assert.deepEqual(asked, ['Odoo Product', 'Lost Product'], 'both names tried, in order');
  assert.deepEqual(fsOps.files['/img/inv_a1.jpg'], PNG);
  assert.equal(data.inventory[0].imgBase64, '/api/images/file/inv_a1.jpg', 're-pointed at the downloaded file');
  assert.equal(data.inventory[1].imgBase64, '', 'unrecoverable ref cleared');
  assert.equal(stats.inventory.odoo, 1);
  assert.equal(stats.inventory.cleared, 1);
  assert.equal(stats.dataChanged, true, 'clearing/re-pointing rewrites the data file');
});

test('valid refs and data-URL images are left alone (idempotent)', async () => {
  const fsOps = memFs({ '/img/inv_ok.jpg': PNG });
  const data = { inventory: [
    { id: 'ok', name: 'A', imgBase64: '/api/images/file/inv_ok.jpg' },
    { id: 'b64', name: 'B', imgBase64: dataUrl },
    { id: 'none', name: 'C', imgBase64: '' }
  ] };

  const stats = await restoreImages({
    data, backup: null, imagesDir: '/img', fs: fsOps, write: true,
    odooImageFor: async () => { throw new Error('must not be called for resolvable images'); }
  });

  assert.equal(stats.inventory.kept, 1);
  assert.equal(stats.inventory.fixed + stats.inventory.odoo + stats.inventory.cleared, 0);
  assert.deepEqual(Object.keys(fsOps.files), ['/img/inv_ok.jpg'], 'nothing written');

  const again = await restoreImages({ data, backup: null, imagesDir: '/img', fs: fsOps, write: true });
  assert.equal(again.inventory.fixed + again.inventory.odoo + again.inventory.cleared + again.inventory.kept, 1,
    'a second run does no new work');
});

test('image_library and document items get the same three steps', async () => {
  const fsOps = memFs();
  const data = {
    image_library: [
      { id: 'lib1', name: 'Odoo Product', data: '/api/images/file/1781565783409_cqtt.jpg' },
      { id: 'lib2', name: 'Gone', data: '/api/images/file/1781565783409_zzz.jpg' }
    ],
    quotations: [{ id: 'QUO-1', _items: [
      { desc: 'Odoo Product', imgBase64: '/api/images/file/inv_1778686649447.jpg' },
      { desc: 'no image', imgBase64: '' }
    ] }],
    invoices: [{ id: 'INV-1', _items: [{ desc: 'Gone', imgBase64: '/api/images/file/qit_x.jpg' }] }]
  };
  const backup = { quotations: [{ id: 'QUO-1', _items: [
    { desc: 'Odoo Product', imgBase64: dataUrl },
    { desc: 'no image', imgBase64: '' }
  ] }] };

  const stats = await restoreImages({
    data, backup, imagesDir: '/img', fs: fsOps, write: true,
    odooImageFor: async name => (name === 'Odoo Product' ? PNG : null)
  });

  assert.equal(data.image_library[0].data, '/api/images/file/lib_lib1.jpg', 'library → odoo file');
  assert.equal(data.image_library[1].data, '', 'library → cleared');
  assert.deepEqual(fsOps.files['/img/inv_1778686649447.jpg'], PNG, 'item restored from backup');
  assert.equal(data.quotations[0]._items[0].imgBase64, '/api/images/file/inv_1778686649447.jpg', 'item ref untouched');
  assert.equal(data.invoices[0]._items[0].imgBase64, '', 'invoice item → cleared');
  assert.equal(stats.library.odoo, 1);
  assert.equal(stats.library.cleared, 1);
  assert.equal(stats.items.fixed, 1);
  assert.equal(stats.items.cleared, 1);
});

test('write:false is a pure dry run', async () => {
  const fsOps = memFs();
  const data = { inventory: [{ id: 'a1', name: 'Odoo Product', imgBase64: '/api/images/file/inv_a1.jpg' }] };
  const stats = await restoreImages({
    data, backup: null, imagesDir: '/img', fs: fsOps, write: false,
    odooImageFor: async () => PNG
  });
  assert.equal(stats.inventory.odoo, 1, 'the planned action is reported');
  assert.deepEqual(fsOps.files, {}, 'no file written');
  assert.equal(data.inventory[0].imgBase64, '/api/images/file/inv_a1.jpg', 'record not mutated');
  assert.equal(stats.dataChanged, false);
});
```

Run it:

```bash
node --test tests/restore-images.test.js
```

Expected failure (RED): `Error: Cannot find module '../scripts/lib/restore-images'`.

### Step 2 — implement

**2a. Create `scripts/lib/restore-images.js`:**

```js
'use strict';
/**
 * Restore broken /api/images/file/ references inside the ERP data file
 * (spec §3.4). Idempotent; side-effect free unless `write: true`.
 *
 * Per slot — inventory.imgBase64, image_library.data,
 * quotations|invoices[]._items[].imgBase64 — three steps:
 *   1. the referenced file is missing → look the VALUE up in the backup by
 *      id (items: parent doc id + item index), decode the backup's data URL
 *      and write it under the exact filename the record already references
 *      → the record itself is not touched;
 *   2. still unreferenced → odooImageFor(name) (optional) → write
 *      <targetName> and re-point the record at it;
 *   3. otherwise clear the reference so the UI shows its placeholder.
 *
 * Everything external is injected: `fs` (read/write), `odooImageFor`,
 * `imagesDir`. `write: false` counts the planned actions without touching
 * disk or data (dry run).
 */
const fs = require('fs');
const path = require('path');

const REF = '/api/images/file/';

function isRef(v) { return typeof v === 'string' && v.startsWith(REF); }
function fileNameOf(ref) { return String(ref).slice(REF.length).split('?')[0]; }
function safeId(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '_'); }
function indexById(arr) {
  const m = Object.create(null);
  (arr || []).forEach(x => { if (x && x.id != null) m[x.id] = x; });
  return m;
}
function decodeDataUrl(v) {
  if (typeof v !== 'string' || !v.startsWith('data:')) return null;
  const i = v.indexOf(','); if (i < 0) return null;
  if (!/;base64$/i.test(v.slice(5, i))) return Buffer.from(v.slice(i + 1), 'utf8');
  try { return Buffer.from(v.slice(i + 1), 'base64'); } catch { return null; }
}

async function restoreImages(opts) {
  const data = opts.data || {};
  const backup = opts.backup || null;
  const imagesDir = opts.imagesDir;
  const odooImageFor = typeof opts.odooImageFor === 'function' ? opts.odooImageFor : null;
  const write = opts.write !== false;
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const io = opts.fs || {
    read: f => fs.readFileSync(f),
    write: (f, b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); }
  };

  const blank = () => ({ fixed: 0, odoo: 0, cleared: 0, kept: 0 });
  const stats = { inventory: blank(), library: blank(), items: blank(), filesWritten: 0, dataChanged: false };

  const fileOk = ref => {
    try { return io.read(path.join(imagesDir, fileNameOf(ref))).length > 0; } catch { return false; }
  };

  /* Returns the new reference to store, or null when the record stays as-is. */
  const restore = async (slot, cur, name, backupValue, targetName) => {
    if (!isRef(cur)) return null;                       // data: / http(s): / '' → nothing to fix
    if (fileOk(cur)) { stats[slot].kept++; return null; }
    const fromBackup = decodeDataUrl(backupValue);
    if (fromBackup && fromBackup.length) {
      if (write) io.write(path.join(imagesDir, fileNameOf(cur)), fromBackup);
      stats[slot].fixed++; if (write) stats.filesWritten++;
      return null;                                      // record untouched — its ref now resolves
    }
    if (odooImageFor) {
      try {
        const bytes = await odooImageFor(name);
        if (bytes && bytes.length) {
          if (write) io.write(path.join(imagesDir, targetName), bytes);
          stats[slot].odoo++; if (write) stats.filesWritten++;
          return REF + targetName;
        }
      } catch (e) { log(`odoo image failed for "${name}": ${e.message}`); }
    }
    stats[slot].cleared++;
    return '';
  };

  const apply = (rec, key, newRef) => {
    if (newRef === null) return;
    if (write) { rec[key] = newRef; stats.dataChanged = true; }
  };

  const bInv = indexById(backup && backup.inventory);
  for (const rec of data.inventory || []) {
    const r = await restore('inventory', rec.imgBase64, rec.name,
      bInv[rec.id] ? bInv[rec.id].imgBase64 : null, 'inv_' + safeId(rec.id) + '.jpg');
    apply(rec, 'imgBase64', r);
  }

  const bLib = indexById(backup && backup.image_library);
  for (const rec of data.image_library || []) {
    const r = await restore('library', rec.data, rec.name,
      bLib[rec.id] ? bLib[rec.id].data : null, 'lib_' + safeId(rec.id) + '.jpg');
    apply(rec, 'data', r);
  }

  for (const kind of ['quotations', 'invoices']) {
    const bDocs = indexById(backup && backup[kind]);
    for (const doc of data[kind] || []) {
      const items = doc._items || [];
      for (let i = 0; i < items.length; i++) {
        const bDoc = bDocs[doc.id];
        const bVal = bDoc && bDoc._items && bDoc._items[i] ? bDoc._items[i].imgBase64 : null;
        const r = await restore('items', items[i].imgBase64, items[i].desc, bVal,
          'qit_' + safeId(doc.id) + '_' + i + '.jpg');
        apply(items[i], 'imgBase64', r);
      }
    }
  }

  return stats;
}

module.exports = { restoreImages };
```

**2b. Create `scripts/restore-inventory-images.js` (CLI):**

```js
#!/usr/bin/env node
'use strict';
// Restore broken product images in the ERP data file (spec §3.4).
//
// Usage:
//   node scripts/restore-inventory-images.js [--data <dir>] [--backup <file>]
//                                            [--dry-run] [--no-odoo]
//
//   --data <dir>   directory holding optech.json + images/ (default: data/)
//   --backup <f>   backup JSON with the June-22 images (default: newest
//                  optech.backup-*.json found in --data)
//   --dry-run      report what would happen, touch nothing
//   --no-odoo      skip the Odoo download fallback (clear instead)
//
// SAFETY: idempotent — safe to re-run. Run it against a COPY of data/ first.
// The live pass must happen immediately before the one approved ERP restart:
// the running server rewrites data/optech.json from memory and would
// otherwise clobber any change made to the data file while it is up.

const fs = require('fs');
const path = require('path');
const { restoreImages } = require('./lib/restore-images');

function arg(name, def) { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def; }
const dryRun = process.argv.includes('--dry-run');
const noOdoo = process.argv.includes('--no-odoo');

const dataDir = path.resolve(arg('--data', path.join(__dirname, '..', 'data')));
const dataFile = path.join(dataDir, 'optech.json');
const imagesDir = path.join(dataDir, 'images');
if (!fs.existsSync(dataFile)) { console.error('No data file at ' + dataFile); process.exit(1); }

let backupFile = arg('--backup', null);
if (!backupFile) {
  const candidates = fs.readdirSync(dataDir).filter(f => /^optech\.backup-.*\.json$/.test(f)).sort();
  backupFile = candidates.length ? path.join(dataDir, candidates[candidates.length - 1]) : null;
}

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const backup = backupFile && fs.existsSync(backupFile) ? JSON.parse(fs.readFileSync(backupFile, 'utf8')) : null;
console.log('data:   ' + dataFile);
console.log('backup: ' + (backupFile || '(none — backup step skipped)'));
console.log('mode:   ' + (dryRun ? 'DRY RUN — nothing written' : 'WRITE'));

/* Odoo fallback: first published product whose name matches → its image. */
let odooImageFor = null;
if (!noOdoo) {
  const cfg = (data.odoo_config || []).find(x => x && x.id === 'odoo_config') || {};
  if (cfg.host && cfg.password) {
    const base = String(cfg.host).replace(/\/+$/, '');
    odooImageFor = async name => {
      const r = await fetch(base + '/json/2/product.template/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'bearer ' + cfg.password, 'X-Odoo-Database': cfg.database, 'User-Agent': 'optech-erp/1.0' },
        body: JSON.stringify({ domain: ['&', ['name', 'ilike', name], ['is_published', '=', true]], limit: 1 })
      });
      if (!r.ok) throw new Error('odoo search → HTTP ' + r.status);
      const ids = await r.json();
      if (!Array.isArray(ids) || !ids.length) return null;
      const img = await fetch(base + '/web/image/product.template/' + ids[0] + '/image_512');
      if (!img.ok) return null;
      const buf = Buffer.from(await img.arrayBuffer());
      return buf.length ? buf : null;
    };
    console.log('odoo:   fallback enabled (' + base + ')');
  } else {
    console.log('odoo:   not configured in this data file — download fallback disabled');
  }
}

(async () => {
  const stats = await restoreImages({ data, backup, imagesDir, odooImageFor, write: !dryRun, log: m => console.log('  ! ' + m) });
  const line = (label, s) => console.log('  ' + label.padEnd(11) +
    'from-backup ' + String(s.fixed).padStart(4) +
    '   via-odoo ' + String(s.odoo).padStart(4) +
    '   cleared ' + String(s.cleared).padStart(4) +
    '   already-ok ' + String(s.kept).padStart(4));
  console.log('');
  line('inventory', stats.inventory);
  line('image_lib', stats.library);
  line('doc items', stats.items);
  console.log('  files written: ' + stats.filesWritten);

  if (dryRun) { console.log('\nDry run — data file and images untouched.'); return; }
  if (stats.dataChanged) {
    const tmp = dataFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));  // same format as server/lib/db.js
    fs.renameSync(tmp, dataFile);
    console.log('\nUpdated ' + dataFile);
    console.log('Run the live pass immediately before the approved ERP restart.');
  } else {
    console.log('\nData file unchanged (only files under ' + imagesDir + ' were written).');
  }
})().catch(e => { console.error(e); process.exit(1); });
```

### Step 3 — verify

```bash
node --test tests/restore-images.test.js     # 5 pass
node --check scripts/lib/restore-images.js
node --check scripts/restore-inventory-images.js
npm test                                      # all green
```

### Commit

```bash
git add scripts/lib/restore-images.js scripts/restore-inventory-images.js tests/restore-images.test.js
git commit -m "scripts: restore broken inventory/product images (backup → odoo → clear)"
```

> The CLI is executed for real only in Task 9 (first against a **copy** of `data/`, then live right before the approved restart).

---

## Task 7: Rewrite `POST /api/odoo/sync/products/import` (Odoo → Inventory)

**Files:**
- Modify `server/routes/odoo.js` — replace the whole handler at L791–840; add small helpers + constants above it
- Create `tests/odoo-website-sync.test.js`

**Why:** spec §3.5 — the old endpoint imported *all* products, matched only by SKU (duplicates for SKU-less products), clobbered local edits and stock, and never fetched images. The rewrite: published-only, chunked reads, odooId → sku → name matching, per-field `_local`/`_synced` locks, `currentStock` only on create, image download to `data/images/inv_<id>.jpg`, `bumpRev('inventory')` only when something changed.

> **Lazy `require`s:** the handler pulls in `fs`, `path` and `../config` *inside* the route body. Five existing test files boot `odoo.js` in a vm whose `require` stub throws on unknown ids — top-level requires would break them all.

### Step 1 — write the failing test

Create `tests/odoo-website-sync.test.js` (harness modelled on `tests/odoo-website-products.test.js`, extended with per-collection db, `Buffer`, and `fs`/`path`/`../config` stubs):

```js
'use strict';
/**
 * Website → Inventory sync (spec §3.5).
 *
 * POST /api/odoo/sync/products/import reads the PUBLISHED product.template
 * records in chunks of 50, matches them odooId → sku → normalized name
 * (an empty SKU never matches), honours per-field local-edit locks, sets
 * currentStock only when creating, and downloads missing images to
 * data/images/inv_<id>.jpg.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'odoo.js'), 'utf8');
const HOST = 'https://odoo.test';
const IMAGES_DIR = '/tmp/optech-sync-images';

function reply(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null, getSetCookie: () => [] },
    text: async () => text,
    json: async () => JSON.parse(text)
  };
}

function product(id, over = {}) {
  return {
    id, name: 'Product ' + id, default_code: 'SKU-' + id,
    list_price: 100, standard_price: 60, qty_available: 3,
    description_sale: '<p>Desc ' + id + '</p>',
    public_categ_ids: [17], image_512: null, ...over
  };
}

const CAT_NAMES = { 17: 'Projectors' };

/* Recording fetch covering the JSON-2 calls and the plain image download. */
function syncFetch({ products = [], imageBytes = null } = {}) {
  const byId = Object.fromEntries(products.map(p => [p.id, p]));
  const urls = [];
  const impl = async (url, opts) => {
    urls.push(url);
    if (url.endsWith('/product.template/search')) return reply(200, products.map(p => p.id));
    if (url.endsWith('/product.template/read')) {
      const body = JSON.parse(opts.body);
      return reply(200, body.ids.map(id => byId[id]).filter(Boolean));
    }
    if (url.endsWith('/product.public.category/read')) {
      const body = JSON.parse(opts.body);
      return reply(200, body.ids.map(id => ({ id, name: CAT_NAMES[id] || ('Cat ' + id) })));
    }
    if (url.includes('/web/image/product.template/')) {
      const buf = imageBytes || new Uint8Array(0);
      return {
        status: 200, ok: true, headers: { get: () => null },
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        text: async () => '', json: async () => ({})
      };
    }
    return reply(200, []);
  };
  impl.urls = urls;
  return impl;
}

function boot({ inventory = [], fetchImpl } = {}) {
  const calls = [];
  const routes = {};
  const cols = {
    odoo_config: [{ id: 'odoo_config', host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'a'.repeat(40), authMode: 'auto' }],
    inventory
  };
  const revs = { inventory: 3 };
  const files = {};                       // IMAGES_DIR path → Buffer

  const record = method => (p, ...handlers) => {
    (routes[method + ' ' + p] = routes[method + ' ' + p] || []).push(...handlers);
    return routerStub;
  };
  const routerStub = { get: record('GET'), post: record('POST'), put: record('PUT'), delete: record('DELETE') };

  const sandbox = {
    console, setTimeout, clearTimeout, Date, JSON, URL, Promise, Buffer,
    process: { env: {} },
    fetch: async (url, opts) => {
      calls.push({ url, opts: opts || null, body: opts && opts.body ? JSON.parse(opts.body) : null });
      return fetchImpl(url, opts);
    },
    require(id) {
      if (id === 'express') return { Router: () => routerStub };
      if (id === '../lib/db') return {
        collection: n => (cols[n] = cols[n] || []),
        write: async () => {},
        getRev: n => revs[n] || 0,
        bumpRev: n => (revs[n] = (revs[n] || 0) + 1)
      };
      if (id === '../lib/logger') return { info() {}, warn() {}, error() {}, debug() {} };
      if (id === '../middleware/requireAuth') return {
        requireAuth: (rq, rs, n) => n(), requireAdmin: (rq, rs, n) => n()
      };
      if (id === 'fs') return {
        statSync(p) {
          if (!(p in files)) { const e = new Error('ENOENT ' + p); e.code = 'ENOENT'; throw e; }
          return { size: files[p].length };
        },
        writeFileSync(p, b) { files[p] = Buffer.from(b); },
        mkdirSync() {}
      };
      if (id === 'path') return path;
      if (id === '../config') return { IMAGES_DIR };
      throw new Error('unexpected require: ' + id);
    },
    module: { exports: {} },
    exports: {}
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'odoo.js' });

  async function call(method, p, { query = {}, body = {}, params = {} } = {}) {
    let handlers = routes[method + ' ' + p];
    let routeParams = {};
    if (!handlers) {
      for (const key of Object.keys(routes)) {
        if (!key.startsWith(method + ' ')) continue;
        const pattern = key.slice(method.length + 1);
        const names = [];
        const rx = new RegExp('^' + pattern.replace(/:[A-Za-z0-9_]+/, m => { names.push(m.slice(1)); return '([^/]+)'; }) + '$');
        const m = p.match(rx);
        if (m) { handlers = routes[key]; names.forEach((n, i) => { routeParams[n] = m[i + 1]; }); break; }
      }
    }
    if (!handlers) throw new Error('route not registered: ' + method + ' ' + p);
    const res = {
      statusCode: 200, body: null,
      json(b) { this.body = b; return this; },
      status(c) { this.statusCode = c; return this; },
      send(b) { this.body = b; return this; }
    };
    await handlers[handlers.length - 1]({ query, body, params: Object.assign({}, routeParams, params) }, res);
    return res;
  }

  return { call, calls, cols, files, revs };
}

// ── the behaviour tests ────────────────────────────────────────────────

test('sync reads only published templates, in chunks of 50', async () => {
  const products = Array.from({ length: 120 }, (_, i) => product(1000 + i));
  const { call, calls } = boot({ inventory: [], fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.ok(search, 'the products were searched');
  assert.deepStrictEqual(search.body.domain, [['is_published', '=', true]], 'published-only domain');
  const reads = calls.filter(c => c.url.endsWith('/product.template/read'));
  assert.equal(reads.length, 3, '120 ids → 3 reads');
  assert.deepStrictEqual(reads.map(r => r.body.ids.length), [50, 50, 20]);
  assert.equal(res.body.created, 120);
  assert.equal(res.body.total, 120);
});

test('matching is odooId → sku → normalized name; an empty SKU never matches', async () => {
  const inventory = [
    { id: 'r1', name: 'Old Name', sku: 'SKU-1', salePrice: 1, currentStock: 7, odooId: 453 },
    { id: 'r2', name: 'Something', sku: 'sku-2', salePrice: 2, currentStock: 1 },
    { id: 'r3', name: '  Widget ', sku: '', salePrice: 3, currentStock: 1 },
    { id: 'r4', name: 'Untouched', sku: '', salePrice: 4, currentStock: 1 }
  ];
  const products = [
    product(453, { name: 'Renamed', default_code: 'X9' }),        // id match (name & sku differ)
    product(454, { name: 'Whatever', default_code: 'sku-2' }),     // sku match (case-insensitive)
    product(455, { name: 'widget', default_code: '' }),            // normalized-name match
    product(456, { name: 'Untouched twin', default_code: '' })     // must create, not match r4/r3
  ];
  const { call, cols } = boot({ inventory, fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  const inv = cols.inventory;
  assert.equal(inv.length, 5, 'exactly one new record for the unmatched product');
  assert.equal(inv[0].name, 'Renamed', 'odooId match won (no product is named Old Name)');
  assert.equal(inv[0].salePrice, 100);
  assert.equal(inv[1].salePrice, 100, 'sku match (case-insensitive)');
  assert.equal(inv[2].name, 'widget', 'normalized name match');
  assert.equal(inv[3].name, 'Untouched', 'SKU-less product never matched a SKU-less record');
  assert.equal(inv[3].salePrice, 4);
  assert.equal(inv[3].odooId, undefined);
  assert.equal(inv[4].name, 'Untouched twin');
  assert.equal(inv[4].odooId, 456);
  assert.equal(inv[4].currentStock, 3, 'stock comes from qty_available on create');
  assert.equal(inv[4]._local, undefined, 'sync-created records carry no local stamps');
  assert.equal(res.body.created, 1);
  assert.equal(res.body.updated, 3);
});

test('fields edited locally after their last sync are kept', async () => {
  const inventory = [{
    id: 'l1', name: 'Locked', sku: 'L-1', salePrice: 10, costPrice: 1,
    description: 'mine', category: 'Mine', currentStock: 5, odooId: 700,
    _local: { salePrice: 2000, description: 3000 },
    _synced: { salePrice: 1000, description: 1000 }
  }];
  const products = [product(700, { name: 'Locked', default_code: 'L-1', list_price: 999, standard_price: 55, description_sale: 'odoo desc' })];
  const { call, cols } = boot({ inventory, fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  const rec = cols.inventory[0];
  assert.equal(rec.salePrice, 10, 'locally-edited price kept (2000 > 1000)');
  assert.equal(rec.description, 'mine', 'locally-edited description kept');
  assert.equal(rec.costPrice, 55, 'unlocked field flows in from Odoo');
  assert.ok(rec._synced.costPrice, 'unlocked field re-stamped');
  assert.ok(res.body.keptLocal >= 2, 'both locked fields counted as kept-local');
});

test('currentStock is set on create and never touched on update', async () => {
  const inventory = [{ id: 's1', name: 'Sticky', sku: 'S-1', currentStock: 7, odooId: 800 }];
  const products = [
    product(800, { name: 'Sticky', default_code: 'S-1', qty_available: 99 }),
    product(801, { name: 'Fresh', default_code: 'F-1', qty_available: 12 })
  ];
  const { call, cols } = boot({ inventory, fetchImpl: syncFetch({ products }) });

  await call('POST', '/sync/products/import');

  assert.equal(cols.inventory[0].currentStock, 7, 'existing stock untouched');
  const fresh = cols.inventory.find(r => r.odooId === 801);
  assert.equal(fresh.currentStock, 12, 'new record starts with Odoo stock');
});

test('a product image is downloaded, written and referenced — once', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const products = [product(900, { name: 'With Image', default_code: 'WI-1', image_512: 'b64cGFuZ2E=' })];
  const fetchImpl = syncFetch({ products, imageBytes: bytes });
  const { call, files, cols } = boot({ inventory: [], fetchImpl });

  await call('POST', '/sync/products/import');

  const imgUrl = fetchImpl.urls.find(u => u.includes('/web/image/product.template/900/image_512'));
  assert.ok(imgUrl, 'the image was fetched from the public endpoint');
  const rec = cols.inventory[0];
  const fileName = 'inv_' + rec.id + '.jpg';
  assert.deepEqual(files[path.join(IMAGES_DIR, fileName)], Buffer.from(bytes), 'bytes written under inv_<id>.jpg');
  assert.equal(rec.imgBase64, '/api/images/file/' + fileName, 'record points at the file');
  assert.equal(fetchImpl.urls.filter(u => u.includes('/web/image/')).length, 1, 'exactly one download');

  // Second sync: the file exists → no download, no churn.
  await call('POST', '/sync/products/import');
  assert.equal(fetchImpl.urls.filter(u => u.includes('/web/image/')).length, 1, 'existing file skips the download');
});

test('response carries the counts, the message and the post-sync rev', async () => {
  const products = [product(950)];
  const { call, revs } = boot({ inventory: [], fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  for (const k of ['created', 'updated', 'keptLocal', 'images', 'errors', 'total', 'rev']) {
    assert.ok(typeof res.body[k] === 'number', k + ' is a number');
  }
  assert.equal(revs.inventory, 4, 'inventory rev bumped (3 → 4)');
  assert.equal(res.body.rev, 4, 'the caller learns the new rev');
  assert.match(res.body.message, /1 created/);
});
```

Run it:

```bash
node --test tests/odoo-website-sync.test.js
```

Expected failure (RED): the route still exists but with old behaviour — `res.body.created`/`total`/`rev` mismatch, no `keptLocal`, domain `[]` (not published-only): first assertion `deepStrictEqual(search.body.domain, [['is_published','=',true]])` fails with `[]`.

### Step 2 — implement

**2a. Replace the entire `router.post('/sync/products/import', …)` block (L791–840, from that line through the `});` right before `// ── List Odoo orders`) with:**

```js
// ── Sync website products (Odoo → Inventory) ─────────────────────────────
// Published shop products only, matched odooId → non-empty sku → normalized
// name (an empty SKU never matches — that was the old duplicate bug).
// Per-field local-edit locks (spec §3.5): a field the user changed after its
// last sync keeps its value; everything else flows in and re-stamps _synced.
// NOTE: fs/path/config are required lazily — the existing route tests boot
// this module with a require stub that only knows express/db/logger/auth.

const SYNC_PRODUCT_FIELDS = ['name', 'default_code', 'list_price', 'standard_price', 'qty_available', 'description_sale', 'public_categ_ids', 'image_512'];
const SYNC_LOCKED_FIELDS = ['name', 'sku', 'salePrice', 'costPrice', 'description', 'category'];
const SYNC_CHUNK = 50;

function _syncNorm(s) { return String(s || '').trim().toLowerCase(); }
function _syncStripHtml(s) { return String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
function _syncSafeId(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '_'); }

router.post('/sync/products/import', requireAuth, async (req, res) => {
  logger.info('odoo.sync.products.start');
  try {
    const fs = require('fs');
    const path = require('path');
    const config = require('../config');
    const host = String(getConfig().host || '').replace(/\/+$/, '');

    /* Published products only, read in chunks of 50 (spec §3.5 scope). */
    const ids = await odooRpc('product.template', 'search', { domain: [['is_published', '=', true]], limit: 10000 });
    const products = [];
    for (let i = 0; i < (ids || []).length; i += SYNC_CHUNK) {
      const chunk = ids.slice(i, i + SYNC_CHUNK);
      const rows = chunk.length ? await odooRpc('product.template', 'read', { ids: chunk, fields: SYNC_PRODUCT_FIELDS }) : [];
      products.push(...(rows || []));
    }

    /* One category read for every public category any product references. */
    const catIds = [];
    products.forEach(p => (Array.isArray(p.public_categ_ids) ? p.public_categ_ids : []).forEach(x => { if (Number.isInteger(x)) catIds.push(x); }));
    const catMap = await _websiteCategoryMap(catIds);

    const inventory = db.collection('inventory');
    const now = Date.now();
    let created = 0, updated = 0, keptLocal = 0, images = 0, errors = 0, dirty = false;

    const imageFileOk = ref => {
      if (typeof ref !== 'string' || !ref.startsWith('/api/images/file/')) return false;
      try { return fs.statSync(path.join(config.IMAGES_DIR, ref.slice('/api/images/file/'.length))).size > 0; } catch { return false; }
    };

    for (const p of products) {
      try {
        /* ── match: odooId → non-empty sku → normalized name ── */
        let idx = inventory.findIndex(x => x.odooId === p.id);
        if (idx < 0 && p.default_code) {
          const sku = String(p.default_code).toLowerCase();
          idx = inventory.findIndex(x => x.sku && String(x.sku).toLowerCase() === sku);
        }
        if (idx < 0 && p.name) {
          const n = _syncNorm(p.name);
          idx = inventory.findIndex(x => _syncNorm(x.name) === n);
        }

        const isNew = idx < 0;
        const rec = isNew
          ? { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
              created: new Date().toLocaleDateString(),
              unit: 'pcs', minStock: 0, location: '', supplier: '',
              currentStock: typeof p.qty_available === 'number' ? p.qty_available : 0 }
          : inventory[idx];
        if (!rec._synced) rec._synced = {};

        const vals = {
          name: p.name || '',
          sku: p.default_code || '',
          salePrice: typeof p.list_price === 'number' ? p.list_price : 0,
          costPrice: typeof p.standard_price === 'number' ? p.standard_price : 0,
          description: _syncStripHtml(p.description_sale),
          category: (catMap[Array.isArray(p.public_categ_ids) ? p.public_categ_ids[0] : undefined] || '')
        };

        /* ── per-field lock (spec §3.5, verbatim rule) ── */
        for (const f of SYNC_LOCKED_FIELDS) {
          const local = (rec._local && rec._local[f]) || 0;
          const synced = rec._synced[f] || 0;
          if (local > synced) { keptLocal++; continue; }
          rec[f] = vals[f];
          rec._synced[f] = now;
          dirty = true;
        }
        if (rec.odooId !== p.id) { rec.odooId = p.id; dirty = true; }   // never lockable

        /* ── image: only when Odoo has one and the record has no working
           image (its own ref resolves on disk, or it carries a data:/http(s):
           URL). Failed downloads are logged and skipped, never fatal. ── */
        if (p.image_512) {
          const imgLocked = ((rec._local && rec._local.imgBase64) || 0) > (rec._synced.imgBase64 || 0);
          const cur = rec.imgBase64 || '';
          const curOk = cur.startsWith('data:') || /^https?:/.test(cur) || imageFileOk(cur);
          if (imgLocked) {
            keptLocal++;
          } else if (!curOk) {
            const fileName = 'inv_' + _syncSafeId(rec.id) + '.jpg';
            const ref = '/api/images/file/' + fileName;
            if (imageFileOk(ref)) {
              if (rec.imgBase64 !== ref) { rec.imgBase64 = ref; dirty = true; }
            } else {
              try {
                const r = await fetch(host + '/web/image/product.template/' + p.id + '/image_512');
                if (r.ok) {
                  const buf = Buffer.from(await r.arrayBuffer());
                  if (buf.length) {
                    fs.mkdirSync(config.IMAGES_DIR, { recursive: true });
                    fs.writeFileSync(path.join(config.IMAGES_DIR, fileName), buf);
                    rec.imgBase64 = ref;
                    rec._synced.imgBase64 = now;
                    images++;
                    dirty = true;
                  }
                } else {
                  logger.warn('odoo.sync.product.image.http', { product: p.name, status: r.status });
                }
              } catch (e) {
                logger.warn('odoo.sync.product.image.failed', { product: p.name, error: e.message });
              }
            }
          } else {
            rec._synced.imgBase64 = now;
            dirty = true;
          }
        }

        if (isNew) { inventory.push(rec); created++; dirty = true; }
        else updated++;
      } catch (e) {
        logger.warn('odoo.sync.product.error', { product: p.name, error: e.message });
        errors++;
      }
    }

    const c = getConfig();
    c.lastSyncProductsImport = new Date().toISOString();
    setConfig(c);
    if (dirty) db.bumpRev('inventory');
    await db.write();
    const message = `Website products synced: ${created} created, ${updated} updated, ${keptLocal} kept local, ${images} images, ${errors} errors`;
    logger.info('odoo.sync.products', { created, updated, keptLocal, images, errors, total: products.length });
    res.json({ ok: true, created, updated, keptLocal, images, errors, total: products.length, rev: db.getRev('inventory'), message });
  } catch (e) {
    logger.error('odoo.sync.products.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});
```

### Step 3 — verify

```bash
node --test tests/odoo-website-sync.test.js            # 6 pass
node --check server/routes/odoo.js
npm test                                               # ALL green — the 5 existing odoo-*.test.js
                                                       # files must still pass (lazy requires)
```

### Commit

```bash
git add server/routes/odoo.js tests/odoo-website-sync.test.js
git commit -m "odoo: sync published website products into inventory with local-edit locks"
```

---

## Task 8: Sync buttons, once-per-session auto-sync, inventory-only reload

**Files:**
- Modify `public/js/db-client.js` — add `loadCollection(name)` + `setRev(name, rev)` and export them
- Modify `public/js/modules/odoo.js` — new `syncWebsiteToInventory(btn, opts)`; button wiring in `renderOdooWebsiteProducts` toolbar
- Modify `public/js/modules/inventory.js` — `renderInventory` auto-sync hook + sync button in `updateInvTopActions`
- Modify `public/js/i18n.js` — new `_LANG_AR` keys
- Create `tests/odoo-sync-ui.test.js`

**Why:** spec §3.5 client half — the operator needs a button on the Odoo website-products screen (and in the Inventory top bar), a quiet once-per-session auto-sync when Inventory first opens, and the synced data must land in `db.inventory` **with the server's new rev** so the next `saveDB('inventory')` doesn't 409. Re-render only happens when the Inventory section is on screen.

### Step 1 — write the failing test

Create `tests/odoo-sync-ui.test.js`:

```js
'use strict';
/**
 * Website → Inventory sync UI (spec §3.5 client half):
 * DbClient.loadCollection/setRev, syncWebsiteToInventory (spinner → POST →
 * reload inventory + rev → conditional re-render → toast), and the
 * once-per-session auto-sync guard in renderInventory.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ── db-client: loadCollection + setRev ─────────────────────────────────

test('DbClient.loadCollection fetches one collection and clears the token on 401', async () => {
  const src = read('public/js/db-client.js');
  assert.ok(src.includes('loadCollection'), 'loadCollection is defined');
  assert.ok(src.includes('setRev'), 'setRev is defined');
  assert.ok(/return\s*\{[^}]*loadCollection/.test(src.replace(/\s+/g, ' ')), 'loadCollection exported');
  assert.ok(/return\s*\{[^}]*setRev/.test(src.replace(/\s+/g, ' ')), 'setRev exported');

  const requests = [];
  const sandbox = {
    console, setTimeout, clearTimeout,
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (url, opts) => {
      requests.push({ url, opts });
      return {
        ok: true, status: 200,
        json: async () => (url.endsWith('/api/db/inventory') ? [{ id: 'r1' }] : {})
      };
    },
    window: {}
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'db-client.js' });
  const DbClient = sandbox.DbClient || sandbox.window.DbClient;
  assert.ok(DbClient, 'DbClient global exists');

  const rows = await DbClient.loadCollection('inventory');
  assert.deepEqual(rows, [{ id: 'r1' }], 'bare array returned');
  assert.ok(requests[0].url.endsWith('/api/db/inventory'));

  if (typeof DbClient.setRev === 'function') {
    DbClient.setRev('inventory', 42);
    assert.equal(DbClient.getRev('inventory'), 42, 'setRev updates the cached rev');
  }
});

// ── odoo.js: syncWebsiteToInventory ────────────────────────────────────

function bootOdoo({ postResult } = {}) {
  const calls = { posts: [], toasts: [], spins: [], renders: [] };
  const sandbox = {
    console, setTimeout, clearTimeout, JSON, Date, Promise,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    fetch: async (url, opts) => {
      calls.posts.push({ url, opts });
      const r = typeof postResult === 'function' ? postResult(url, opts) : postResult;
      return {
        ok: r.ok !== false, status: r.status || 200,
        json: async () => r.body || {}
      };
    },
    __: k => k, esc: s => String(s == null ? '' : s), icon: () => '',
    toast: (m, t) => calls.toasts.push([m, t]),
    showBtnSpinner: (b, l) => calls.spins.push(['on', l]),
    hideBtnSpinner: (b, l) => calls.spins.push(['off', l]),
    DbClient: {
      getCurrentUser: () => ({ name: 'Ola' }),
      getToken: () => 'tok',
      loadCollection: async name => { calls.loads = (calls.loads || []).concat(name); return [{ id: 'x' }]; },
      setRev: (name, rev) => { calls.revs = (calls.revs || []).concat([name, rev]); }
    },
    db: { inventory: [{ id: 'old' }], product_categories: [] },
    _currentSection: 'odoo',
    _refreshView() { calls.renders.push('refresh'); },
    renderInventory() { calls.renders.push('inventory'); },
    renderOdooWebsiteProducts() { calls.renders.push('website'); },
    logActivity() {}, saveDB: async () => {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(read('public/js/modules/odoo.js'), sandbox, { filename: 'odoo.js' });
  return { sandbox, calls };
}

test('syncWebsiteToInventory POSTs, reloads inventory + rev, re-renders, toasts', async () => {
  const { sandbox, calls } = bootOdoo({
    postResult: { ok: true, body: { ok: true, created: 2, updated: 3, keptLocal: 1, images: 4, errors: 0, rev: 9 } }
  });
  const btn = {};
  await sandbox.syncWebsiteToInventory(btn, {});

  assert.equal(calls.posts.length, 1);
  assert.ok(calls.posts[0].url.endsWith('/api/odoo/sync/products/import'));
  assert.equal(calls.posts[0].opts.method, 'POST');
  assert.deepEqual(calls.loads, ['inventory'], 'inventory reloaded from the server');
  assert.deepEqual(calls.revs, ['inventory', 9], 'server rev adopted (no 409 on next save)');
  assert.ok(calls.renders.includes('website'), 'current odoo section re-rendered');
  assert.ok(calls.spins.some(s => s[0] === 'on') && calls.spins.some(s => s[0] === 'off'), 'button spinner cycled');
  assert.ok(calls.toasts.some(t => /2 created/.test(t[0])), 'success toast carries the counts');
});

test('quiet mode suppresses the success toast but still reloads', async () => {
  const { sandbox, calls } = bootOdoo({
    postResult: { ok: true, body: { ok: true, created: 1, updated: 0, keptLocal: 0, images: 0, errors: 0, rev: 5 } }
  });
  await sandbox.syncWebsiteToInventory(null, { quiet: true });
  assert.deepEqual(calls.loads, ['inventory']);
  assert.equal(calls.toasts.length, 0, 'auto-sync stays silent on success');
});

test('a failed sync always warns and never adopts a rev', async () => {
  const { sandbox, calls } = bootOdoo({ postResult: { ok: false, status: 500, body: { error: 'boom' } } });
  await sandbox.syncWebsiteToInventory(null, {});
  assert.equal((calls.loads || []).length, 0, 'no reload on failure');
  assert.equal((calls.revs || []).length, 0, 'no rev change');
  assert.ok(calls.toasts.some(t => t[1] === 'warn' || t[1] === 'error'), 'failure toast shown');
});

// ── inventory.js: once-per-session auto-sync + button ──────────────────

test('renderInventory triggers a quiet sync once per session', () => {
  const src = read('public/js/modules/inventory.js');
  assert.ok(src.includes('syncWebsiteToInventory'), 'inventory.js calls the sync');
  assert.ok(src.includes('optech_inv_synced'), 'session guard key present');
  assert.ok(src.includes('renderInventory._synced'), 'module-level guard present');
  assert.ok(src.includes("'Sync website products'") || src.includes('"Sync website products"'),
    'Inventory top bar exposes the sync label (i18n key)');
});

test('the i18n keys for the sync UI exist in Arabic', () => {
  const src = read('public/js/i18n.js');
  for (const key of ['Sync website products', 'Syncing…',
    'Synced: {created} created, {updated} updated, {kept} kept local, {images} images, {errors} errors']) {
    assert.ok(src.includes(JSON.stringify(key).slice(1, -1)) || src.includes(key),
      'i18n key present: ' + key);
  }
});
```

Run it:

```bash
node --test tests/odoo-sync-ui.test.js
```

Expected failure (RED): `AssertionError: loadCollection is defined` (db-client lacks the helpers) and/or the odoo.js sandbox throws `sandbox.syncWebsiteToInventory is not a function`.

> If the db-client vm boot fails on an unexpected global, read the error and add the missing stub (the file is small — check its top-level side effects first).

### Step 2 — implement

**2a. `public/js/db-client.js` — add next to `loadAll`/`saveCollection` (~L66–109):**

```js
/* Fetch a single collection from GET /api/db/:col (bare array) and adopt
   the caller-supplied rev via setRev, so a subsequent saveDB() posts with
   the server's current rev instead of a stale one (409). */
async function loadCollection(name){
  const t=getToken();
  const r=await fetch('/api/db/'+encodeURIComponent(name),{headers:t?{'x-auth-token':t}:{}});
  if(r.status===401){clearToken();return [];}
  if(!r.ok)return null;
  const data=await r.json();
  return Array.isArray(data)?data:(data&&data.items)||[];
}
function setRev(name,rev){
  try{
    const raw=sessionStorage.getItem('optech_revs');
    const revs=raw?JSON.parse(raw):{};
    revs[name]=Number(rev)||0;
    sessionStorage.setItem('optech_revs',JSON.stringify(revs));
  }catch(e){/* non-fatal — the next full load refreshes revs */}
}
```

> **Check first:** read `db-client.js` — if the rev cache already lives somewhere else (a `revs` closure variable, as `getRev` reads), adapt `setRev` to write **that** store instead of sessionStorage; the test only requires `setRev('inventory', 42)` to make `getRev('inventory') === 42`. Export both in the `return {…}` tail (alphabetical neighbours `loadAll`, `getRev` if present).

**2b. `public/js/modules/odoo.js` — new function (top level, near the other section renderers):**

```js
/* Push published website products into Inventory (spec §3.5). Used by the
   toolbar button, the Inventory top bar and the once-per-session auto-sync
   (quiet: true → no success toast). */
async function syncWebsiteToInventory(btn, opts) {
  opts = opts || {};
  if (btn) showBtnSpinner(btn, __('Syncing…'));
  try {
    const t = DbClient.getToken();
    const r = await fetch('/api/odoo/sync/products/import', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, t ? { 'x-auth-token': t } : {})
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
    /* Adopt the server's inventory rows + rev before anything can save. */
    const rows = await DbClient.loadCollection('inventory');
    if (Array.isArray(rows)) db.inventory = rows;
    if (typeof d.rev === 'number') DbClient.setRev('inventory', d.rev);
    if (_currentSection === 'inventory') renderInventory();
    else if (_currentSection === 'odoo') renderOdooWebsiteProducts();
    if (!opts.quiet) {
      toast(__('Synced: {created} created, {updated} updated, {kept} kept local, {images} images, {errors} errors')
        .replace('{created}', d.created || 0).replace('{updated}', d.updated || 0)
        .replace('{kept}', d.keptLocal || 0).replace('{images}', d.images || 0)
        .replace('{errors}', d.errors || 0), 'success');
    }
    return d;
  } catch (e) {
    toast(__('Sync failed. Check your API credentials.') + ' ' + e.message, 'warn');
    return null;
  } finally {
    if (btn) hideBtnSpinner(btn, __('Sync website products'));
  }
}
```

**2c. `public/js/modules/odoo.js` → `renderOdooWebsiteProducts` toolbar (~L344–368).** Next to the existing Refresh button add:

```html
<button class="btn btn-primary" onclick="syncWebsiteToInventory(this)">${icon('refresh')} ${__('Sync website products')}</button>
```

**2d. `public/js/modules/inventory.js` → `updateInvTopActions` (~L37).** Add the same button (secondary style) to the Inventory top bar so the operator can sync without leaving Inventory.

**2e. `public/js/modules/inventory.js` → `renderInventory` (L1) — auto-sync hook at the very top:**

```js
function renderInventory(){
    /* One quiet website→inventory sync per browser session (spec §3.5):
       fire-and-forget; the reload it triggers re-enters renderInventory,
       but both guards stop the loop. */
    if(!renderInventory._synced && !sessionStorage.getItem('optech_inv_synced')){
        renderInventory._synced=true;
        sessionStorage.setItem('optech_inv_synced','1');
        if(typeof syncWebsiteToInventory==='function')syncWebsiteToInventory(null,{quiet:true});
    }
    …existing body…
```

**2f. `public/js/i18n.js` → `_LANG_AR`** — add (English key → Arabic value):

```js
"Sync website products": "مزامنة منتجات الموقع",
"Syncing…": "جارٍ المزامنة…",
"Synced: {created} created, {updated} updated, {kept} kept local, {images} images, {errors} errors":
  "تمت المزامنة: {created} جديد، {updated} محدّث، {kept} محلي محفوظ، {images} صور، {errors} أخطاء",
```

(`"Sync failed. Check your API credentials."` already exists — reuse it.)

### Step 3 — verify

```bash
node --test tests/odoo-sync-ui.test.js    # 6 pass
node --check public/js/db-client.js
node --check public/js/modules/odoo.js
node --check public/js/modules/inventory.js
node --check public/js/i18n.js
npm test                                   # all green (p0-ux-safety i18n checks pass)
```

### Commit

```bash
git add tests/odoo-sync-ui.test.js public/js/db-client.js public/js/modules/odoo.js public/js/modules/inventory.js public/js/i18n.js
git commit -m "odoo: website→inventory sync buttons, auto-sync and rev adoption"
```

---

## Task 9: Full verification, cache-bust bump, restore run + one approved restart

**Files:**
- Modify `public/index.html` — bump `?v=` on `quotations.js`, `inventory.js`, `odoo.js`, `main.js`
- No new tests — this task is commands + the one user-approved restart

**Why:** acceptance (spec §5) — every earlier task's tests green, the real restore script proven against a **copy** of `data/` before the live data is touched, then the single approved ERP restart so the rewritten sync endpoint and restored images are live.

### Step 1 — bump the cache-buster

In `public/index.html`, bump the query strings so browsers reload the changed modules:

- `js/modules/quotations.js?v=20261003b` → `?v=20261205a`
- `js/modules/inventory.js?v=…` → `?v=20261205a` (same for `main.js`, `odoo.js` if they carry a `?v=`; add one if not)

### Step 2 — full test + syntax gate

```bash
npm test
node --check public/js/main.js
node --check public/js/modules/quotations.js
node --check public/js/modules/inventory.js
node --check public/js/modules/odoo.js
node --check public/js/db-client.js
node --check public/js/i18n.js
node --check server/routes/odoo.js
node --check scripts/lib/restore-images.js
node --check scripts/restore-inventory-images.js
```

Expected: **all tests pass** (baseline 296 + the ~36 new ones), every `node --check` silent.

### Step 3 — restore against a COPY of data/ (never live first)

```bash
rm -rf /tmp/optech-data-copy
mkdir -p /tmp/optech-data-copy
cp data/optech.json /tmp/optech-data-copy/
cp -R data/images /tmp/optech-data-copy/images
cp data/optech.backup-*.json /tmp/optech-data-copy/   # the June-22 recovery source

node scripts/restore-inventory-images.js --data /tmp/optech-data-copy --dry-run
node scripts/restore-inventory-images.js --data /tmp/optech-data-copy
```

Verify the copy run:

```bash
# every image ref in the copy now resolves to a file, or is empty
node -e "
const fs=require('fs'),path=require('path');
const d=JSON.parse(fs.readFileSync('/tmp/optech-data-copy/optech.json','utf8'));
const dir='/tmp/optech-data-copy/images';
let broken=0,checked=0;
const chk=r=>{if(typeof r==='string'&&r.startsWith('/api/images/file/')){checked++;if(!fs.existsSync(path.join(dir,r.slice(17))))broken++;}};
(d.inventory||[]).forEach(x=>chk(x.imgBase64));
(d.image_library||[]).forEach(x=>chk(x.data));
for(const k of ['quotations','invoices']) (d[k]||[]).forEach(doc=>(doc._items||[]).forEach(i=>chk(i.imgBase64)));
console.log({checked,broken});
if(broken)process.exit(1);
"
```

Expected: `broken: 0` (measured baseline: 201 + 185 + 28 broken refs). Compare counts against the dry-run's `from-backup / via-odoo / cleared` totals — they must add up to the baseline.

### Step 4 — live restore + the one approved restart (ASK THE USER FIRST)

> ⚠️ **Stop here and ask the user for approval** — this touches live data and restarts the ERP (and nothing else; the WhatsApp worker stays untouched; the WooCommerce tab stays untouched).

After approval:

```bash
# 1. stop writing: the running server rewrites data/optech.json from memory
#    (the restart below makes the disk the source of truth again)
node scripts/restore-inventory-images.js --dry-run          # live dry-run for the record
node scripts/restore-inventory-images.js                    # live pass

# 2. the single approved restart (loads the new odoo.js route + fresh images)
launchctl kickstart -k gui/$(id -u)/com.optech.erp
```

Do **not** restart the WhatsApp worker.

### Step 5 — acceptance smoke (spec §5)

1. Log in → open **Inventory** → the once-per-session quiet sync fires (network: one `POST /api/odoo/sync/products/import`); product thumbnails show images or the dashed placeholder — **no broken-image icons** anywhere (Inventory list, cards, picker, quotation rows).
2. **Odoo → Website products** → *Sync website products* → toast shows counts; every published shop product appears in Inventory **exactly once** (spot-check a SKU-less product — it must not duplicate).
3. Edit a synced product's price in Inventory → save → run sync again → **the local price survives** (`keptLocal ≥ 1` in the response).
4. New quotation → *Prepared By* shows the logged-in user's name; edit a picked line's price → save → open Inventory → the product's price updated; sync again → still updated.
5. Duplicate a quotation → modal shows **today's date** and validity = today + the terms' N days (not the original's).
6. `git status` — stage only the task files; confirm none of the forbidden paths are staged.

### Commit

```bash
git add public/index.html
git commit -m "chore: cache-bust changed modules for the quotation/inventory sync release"
```

---

## Completion

- [ ] T1 `tests/q-duplicate.test.js` green — duplicate = today + fresh validity
- [ ] T2 `tests/q-prepared-by.test.js` green — Prepared By = session user (fallback intact)
- [ ] T3+T4 `tests/q-inventory-writeback.test.js` green — invId plumbing + write-back + saveItem stamps
- [ ] T5 `tests/image-guard.test.js` green — 7 guarded image sites
- [ ] T6 `tests/restore-images.test.js` green — restore module (backup → odoo → clear), dry-run safe
- [ ] T7 `tests/odoo-website-sync.test.js` green — published-only sync, locks, stock-once, images
- [ ] T8 `tests/odoo-sync-ui.test.js` green — buttons, quiet auto-sync, rev adoption, i18n
- [ ] T9 `npm test` all green; `node --check` silent; copy-run `broken: 0`; live restore + approved restart done; acceptance smoke 1–6 pass
