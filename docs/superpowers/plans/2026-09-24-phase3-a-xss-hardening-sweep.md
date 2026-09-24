# Phase 3 — Part A: Full-App XSS/Hardening Sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the Phase-1 render-time escaping convention (`esc()`/`escapeHtml`) to every remaining surface where stored user data reaches the DOM or a spreadsheet: CRM/deals/activities, dashboard timeline, reports system log, user-management table, WooCommerce product descriptions, WhatsApp media links, print templates (Dispatch-Note / INVOICE / Quotation / PURCHASE_ORDER), and CSV exporters (server `ai-agent.js` + client crm/app) via a formula-injection-safe cell encoder.

**Architecture:** All user data stays stored raw; escaping/sanitizing happens at render/export time (matches Phase 1: `public/js/main.js:84 esc()`, `main.js:682 escapeHtml`). Server-side CSV safety lives in a new shared module `server/lib/csv.js` so it is unit-testable; client CSV exporters reuse a new global `csvSafe(v)` helper defined in `main.js` next to `esc()`. Each print template gets its own tiny inline `esc()` (files are standalone pages with no shared script).

**Tech Stack:** Vanilla JS (no framework), `node:test` for the suite, existing `tests/` harness.

## Global Constraints

- Never commit user WIP: these files carry 134 uncommitted user changes (i18n `__()`, WhatsApp). Use the established blob-staging isolation technique when committing (`git stash push -- <file>` → apply only my hunks → commit → restore).
- Never modify stored data at write time (breaks invoices/formulas/passwords — Phase 1 rule).
- Do NOT run `npm audit fix` or touch package-lock.json.
- `esc(s)` exists at `main.js:84` and is already a module-global; `escapeHtml` at `main.js:682`.
- The audit report (see session context) enumerated the exact raw-interpolation lines; this plan hardens each.

---

### Task 1: Server CSV cell encoder (`server/lib/csv.js`) + wire into AI export

**Files:**
- Create: `server/lib/csv.js`
- Modify: `server/routes/ai-agent.js:553-563`
- Test: `tests/csv-safety.test.js` (new)

**Interfaces:**
- Produces: `csvCell(v)` → safely quoted CSV cell that neutralises spreadsheet formula injection (`= + - @` and leading TAB/CR/LF prepended with `'`), quotes CSV-internal `"` as `""`. Objects JSON-stringified first, null/undefined → `''`.

- [ ] **Test**

```js
const { test } = require('node:test');
const assert = require('node:assert');
const { csvCell } = require('../server/lib/csv');
test('csvCell neuters spreadsheet formulas', () => {
  for (const p of ['=SUM(A1:A9)', '+1-1', '-2+3', '@cmd', '\t=cmd', '\r=cmd', '\n=cmd']) {
    assert.ok(csvCell(p).startsWith('"\'') || /^"'/.test(csvCell(p)), 'formula prefix neutralised for: ' + p);
  }
});
test('csvCell quotes and escapes quotes', () => {
  assert.strictEqual(csvCell('a"b'), '"a""b"');
  assert.strictEqual(csvCell(null), '""');
  assert.strictEqual(csvCell(42), '"42"');
});
test('csvCell JSON-stringifies objects', () => {
  assert.strictEqual(csvCell({ a: 1 }), '"{\\"a\\":1}"');
});
```

- [ ] Implementation

```js
// server/lib/csv.js
// Encodes a value as a CSV cell, neutralising spreadsheet formula injection.
function csvCell(v) {
  if (v === null || v === undefined) return '""';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
module.exports = { csvCell };
```

- [ ] In `ai-agent.js:560` change `return '"' + s.replace(/"/g, '""') + '"';` to `return csvCell(s);` and add `const { csvCell } = require('../lib/csv');` at top.

### Task 2: Global client `csvSafe` helper + CRM/App exporters

**Files:**
- Modify: `public/js/main.js` (add `csvSafe(v)` next to `esc()`), `public/js/modules/crm.js:569`, `public/js/app.js` exporters (`exportCustomersCSV` ~517, `exportSuppliersCSV` ~581, `exportInvCSV` ~835)
- Test: extend `tests/xss-render.test.js`

- [ ] `csvSafe`:
```js
function csvSafe(v){
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
```
- [ ] Replace each exporter's `"${String(v).replace(/"/g,'""')}"` cell mapping with `csvSafe(...)`.
- [ ] Assert in `tests/xss-render.test.js`: `main.js` contains `function csvSafe`, `crm.js` and `app.js` each contain `csvSafe(`.

### Task 3: CRM module escaping (`public/js/modules/crm.js`)

- [ ] `dealCardHTML` (149-164): `esc(c.id)`/`esc(c.name)`/`esc(c.company||'')`/`esc(c.source||'')`/`esc(c.closeDate||'')`.
- [ ] `leadsRows` (209-224): `esc(c.name)`/`esc(c.email||'')`/`esc(c.company||'—')`/`esc(c.phone||'—')`/`esc(c.source||'—')`/`esc(c.closeDate||'—')`/`esc(c.id)` in onclick, and `esc(c.stage)` fallback label.
- [ ] `actItemHTML` (261-284): `esc(a.desc||a.description||'—')`/`esc(a.date||'')`/`esc(a.leadName)/esc(a.next)`, `esc(a.id)` in all three onclicks.
- [ ] `_renderDealModal` (403-430): wrap `r.*` values with `esc(...)`.
- [ ] `openActivityModal` (492-506): wrap `a.*` values with `esc(...)`.

### Task 4: Dashboard escaping (`public/js/modules/dashboard.js`)

- [ ] Line 40 recent invoices: `esc(inv.client)`, `esc(inv.date)`.
- [ ] `timelineItemHTML` (117-121): `esc(a.desc||a.description||'—')`, `esc(a.time||'')`, `esc(a.leadName)`, `esc(a.date)` in the `formatDateHeader(a.date,today) ${a.date}` line.
- [ ] `nextActivityHTML` (148-152): `esc(a.desc)`, `esc(a.time)`, `esc(a.leadName)`, `esc(a.user)`, `esc(a.next)`.
- [ ] Line 77 low-stock: `esc(i.sku||'—')`.

### Task 5: Reports + user-management escaping

**Files:** `public/js/modules/reports.js`, `public/js/modules/auth.js`

- [ ] reports.js:26 `esc(c.name)`.
- [ ] reports.js:223 system log: `esc(a.date||'—')`, `esc(a.time||'—')`, `esc(a.type||'—')`, `esc(a.description||'—')`, `esc(a.user||'—')`, `esc(a.id)` in `undoActivity`.
- [ ] auth.js:30-34 `loadTodayActivities`: `esc(activity.desc||activity.description||'')`, `esc(activity.time||activity.date||'')`, `esc(activity.type||'')`, `esc(activity.id)` in the undo onclick.
- [ ] auth.js:64-73 `loadUsersTable`: `esc(u.name||u.username)`, `esc(u.username)`, `esc(u.role||'')` (pill text + colour key stays `u.role`), and in the Edit button attr-context (`openUserModal('${esc(u.id)}','${esc(u.username)}','${escapeHtml(u.name||'')}','${esc(u.role||'')}','${u.active!==false}','${escapeHtml(JSON.stringify(perms))}')`) and `doDeleteUser('${esc(u.id)}')`.

### Task 6: WooCommerce product descriptions (`public/js/modules/woocommerce.js`)

- [ ] 373/377: render `contenteditable` divs with `esc(p.description||'')` / `esc(p.short_description||'')` and have save read `textContent` (flattened, safe) instead of `innerHTML`. Inspect `saveWCProduct` and change its `innerHTML` read to `textContent`.

### Task 7: WhatsApp media links (`public/js/modules/whatsapp.js`)

- [ ] Replace raw `${m.mediaPath}` inside `src`/`href`/`onclick` attribute contexts (280-297 and 582-587) with `esc(m.mediaPath)`. mediaPath is server-assigned; `esc()` prevents attribute breakout.

### Task 8: Print templates (`public/print/*.html`)

- [ ] Add a standalone `esc()` helper at the top of each inline script:
```js
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
```
- [ ] Dispatch-Note.html:97 `esc(fields[i].val)`; :109 `esc(it.code||'')`,`esc(it.name||'')`,`esc(it.unit||'')`,`esc(it.qty||'')`,`esc(it.costCenter||'')`,`esc(it.notes||'')`; :86/113-116 already `.textContent` (safe).
- [ ] INVOICE.html:554 `esc(item.desc||'')`; check ~388 `createItemRow` same pattern; terms incl. `esc(term)` (replaces `replace(/"/g,'&quot;')`).
- [ ] Quotation.html:505 `esc(item.imgBase64)`, :510 `esc(item.desc||'')`, :511 `esc(item.spec||'')`, :533 `esc(term)`.
- [ ] PURCHASE_ORDER.html:345 `esc(item.desc||'')` (replaces quote-only replace).

### Task 9: Extend `tests/xss-render.test.js` + full suite + commit

- [ ] Extend assertions: `crm.js` contains `esc(c.id)`-class patterns; `dashboard.js` `esc(inv.client)`; `reports.js`/`auth.js` esc patterns; print templates each contain `function esc(`; crm/app contain `csvSafe(`.
- [ ] Run `npm test` (expect green, ~46+).
- [ ] Commit with the blob-staging isolation technique; message `xss: harden crm/dashboard/reports/auth/woo/wa-media/print-templates/csv`. Do not include user WIP hunks.

### Task 10: Update `docs/OPS_RUNBOOK.md` XSS policy section (CSV formula guard + new covered surfaces), commit in the same isolation pass or a docs-only commit.

---