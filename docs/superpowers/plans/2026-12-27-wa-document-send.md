# Owner-Approval Gate for Every Document Send + PDF Review Before Approval (Phase 7) Implementation Plan

> **For agentic workers:** execute task by task, checkbox (`- [ ]`) by checkbox, TDD first. Do not start Task N+1 before Task N's tests are green.

**Goal:** every quotation / invoice / receipt / purchase order (أمر التوريد) WhatsApp send goes through the same `pending → Approve / Edit / Reject` owner gate, and every pending **PDF** send can be reviewed in-card (exact same bytes that Approve will send) before the owner decides.

**Architecture:** extend the existing Phase 6 route `server/routes/wa-quotation-sends.js` + collection `wa_quotation_sends` with a `docType` field (default `quotation`) — no new collection, no migration, live row `my5azq00_7cw9` stays valid. New pure registry `server/lib/doc-pdf.js` maps each docType to its collection, PDF builder and filename so that the preview route (`GET /api/pdf/<kind>/:id`) and the WhatsApp approve send call the **same functions**. `server/lib/pdfgen.js` gains `buildReceiptPDF` + a backward-compatible `termsTitle` option. Existing direct WA / WA PDF buttons on invoices, POs, receipts (new) and the new quotation PDF send buttons queue via one global `docProposeSend(docType, id, sendType)`. The AI agent chains `createPending` after `add_invoice` and `add_receipt` too. The WhatsApp **Document sends** card gains a doc-type chip and a **Review PDF** action + in-app overlay.

**Tech Stack:** Express route (`wa-quotation-sends.js`), `server/lib/db`, `server/lib/wa-local`, `server/lib/pdfgen`, new `server/lib/doc-pdf.js` (pure), vanilla browser globals, `node:test` + spawned-server helper (`tests/helpers/server.js`) + `vm` slices.

**Spec:** `docs/superpowers/specs/2026-12-26-wa-quotation-send-design.md` → **this phase:** `docs/superpowers/specs/2026-12-27-wa-document-send-design.md` (draft, awaiting user approval).

## Global Constraints

- **Baseline 584 tests → expected ~600 after this plan.** TDD: write the failing test first, watch it fail, implement, watch it pass.
- **No frontend `setInterval`** (SSE only). No new server `setInterval` anywhere (the only allowed server interval stays in `wa-remind.js`). `server/routes/wa-quotation-sends.js` stays timer-free.
- **`wa_quotation_sends` stays out of `COLLECTIONS`** in `server/routes/data.js`; permission mapping stays `wa_quotation_sends: 'whatsapp'`. Only the dedicated route writes it.
- **Legacy row compatibility:** missing/unknown `docType` is treated as `quotation` on read, in the duplicate guard and in `_send`. Never migrate or delete live row `my5azq00_7cw9`.
- **Preview == send structurally:** `routes/pdf.js` and `routes/wa-quotation-sends.js` both `require('../lib/doc-pdf')`; no duplicated filename/builder logic.
- Every new user-visible English string gets a `_LANG_AR` entry in `public/js/i18n.js`; dynamic text through `esc()`. Existing keys (`Quotation`, `Invoice`, `Receipt`, `Text`, `PDF`, `Send PDF via WhatsApp`, `Approve`, …) are reused — do not duplicate.
- New browser functions are **global function declarations** (never `const`/`let`), for `onclick="..."` and `vm` tests.
- Never edit legacy unloaded `public/js/app.js`, print templates, WooCommerce, or `data/optech.json` by hand. `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed.
- Never stage `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`, `tests/test_optech_animated_logo.py`. Stage exact paths only — never `git add -A` / `git add .`.
- Every commit, push and server restart needs explicit user approval (batching allowed). Live smoke tests are GET-only. Live `wa_ai_config.mode` stays `suggest`.
- Commit style: `feat:` / `fix:` / `chore:` / `docs:`.

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `docs/superpowers/specs/2026-12-27-wa-document-send-design.md` | exists | approved spec (source of truth) |
| `docs/superpowers/plans/2026-12-27-wa-document-send.md` | Create | this plan |
| `server/lib/pdfgen.js` | Modify | `buildReceiptPDF(rec)`; optional `termsTitle` in `genPDF` (default unchanged) |
| `server/lib/doc-pdf.js` | Create | `DOCS`, `docTypeOf`, `buildDocPDF`, `docPdfFilename` (pure, no `db`) |
| `server/routes/pdf.js` | Modify | new `GET /api/pdf/receipt/:id`; four existing routes refactored onto `doc-pdf` (same bytes/filenames) |
| `server/routes/wa-quotation-sends.js` | Modify | `docType` registry lookup, per-type summaries, per-type PDF send via `doc-pdf`, `docId` POST alias, duplicate guard per `(docType, quotationId, sendType)`, `docType` in GET + SSE |
| `server/routes/ai-agent.js` | Modify | `add_invoice` / `add_receipt` chain `createPending({ docType, quotationId, jid })` when `ctx.jid`; return `quotationSend` |
| `server/lib/wa-ai.js` | Modify | `DOCUMENTS:` prompt line (Arabic holding wording + never-claim-sent guard) |
| `public/js/modules/whatsapp.js` | Modify | retitled **Document sends** card, doc-type chip, **Review PDF** action, `waQsReviewPDF` / `waQsPdfClose` overlay |
| `public/js/main.js` | Modify | global `docProposeSend(docType, id, sendType)`; invoice rows + new receipt rows call it |
| `public/js/modules/quotations.js` | Modify | `qProposeSend` delegates to `docProposeSend`; modal **Send PDF via WhatsApp** → `qSendWhatsAppPDF`; done sheet → `qDoneWhatsAppPDF` |
| `public/js/modules/receipts.js` | Modify | modal row **Send WhatsApp** / **Send PDF via WhatsApp** → `recSendWhatsApp(btn)` / `recSendWhatsAppPDF(btn)` |
| `public/js/modules/purchase_orders.js` | Modify | row WA / WA PDF call `docProposeSend('purchase-order', …)` |
| `public/js/i18n.js` | Modify | Arabic for every new string |
| `public/index.html` | Modify | pins `i18n.js`, `main.js`, `quotations.js`, `receipts.js`, `purchase_orders.js`, `whatsapp.js` → `20261227a`; `style.css` stays `20261221a` |
| `tests/wa-document-send.test.js` | Create | new suite (PDF unit, registry, gate integration for 4 docTypes, agent chains, frontend source, i18n, pins) |
| `tests/tax-id-documents.test.js` | Modify | include `buildReceiptPDF` in the TAX ID table |
| `tests/doc-pdf.test.js` | Modify | receipt PDF route coverage |
| `tests/wa-section-send.test.js` | Modify | invoice / PO rows now queue instead of sending directly; `main.js` pin |
| `tests/q-done-sheet.test.js` | Modify | done sheet now has PDF send button; pin where asserted |
| `tests/wa-quotation-send.test.js` | Modify | pins `20261227a`; card title / summary wording assertions that referenced the old card title |
| pin files (~16 suites) | Modify | cache-pin assertions → `20261227a` |

---

### Task 0: Baseline

- [ ] **Step 1: Verify clean baseline** (read-only):

```bash
npm test
```

Expected: **584 passing**, exit 0. If anything is red before we start, stop and report.

---

### Task 1: Receipt PDF + `genPDF` `termsTitle` + shared registry `doc-pdf.js` (tests first)

**Files:**
- Modify: `server/lib/pdfgen.js`
- Create: `server/lib/doc-pdf.js`
- Create: `tests/wa-document-send.test.js`
- Modify: `tests/tax-id-documents.test.js`

**Interfaces:**
- `genPDF(data)` — new optional `data.termsTitle`; rendered at the terms block (`server/lib/pdfgen.js` ~line 238) replacing the hardcoded `'Terms & Conditions:'`. Default `'Terms & Conditions:'` so the other four builders are byte-compatible.
- `buildReceiptPDF(rec)` → `genPDF({...})`, exported from `server/lib/pdfgen.js`:
  - `title: 'CASH RECEIPT'`
  - `meta`: `Receipt No` (`rec.id`), `Date` (`rec.date`), `Received From` (`rec.from`), `Phone` (`rec.phone`), `Email` (`rec.email`), `Payment Method` (`rec.method`)
  - `cols: [], colWidths: [], items: []` (receipt has no items table; `sectionAbs` already handles empty arrays — verify no stray lines)
  - `totals: [['Total Amount', amountText]]` where numeric `rec.amount` → `Number(...).toLocaleString('en-US', { maximumFractionDigits: 2 })`, otherwise echoed verbatim
  - `termsTitle: 'Description'`, `terms: [rec.desc || '—']`
  - Header (`OPTECH IT SOLUTIONS`, address, `TAX ID: 623-715-449`), signature block and Arabic font detection (`from` / `desc` Arabic) come from `genPDF` for free.
- `server/lib/doc-pdf.js` (pure — must **not** `require('./db')`):

```js
const { buildQuotationPDF, buildInvoicePDF, buildReceiptPDF, buildPurchaseOrderPDF } = require('./pdfgen');
const DOCS = {
  quotation:        { collection: 'quotations',      build: buildQuotationPDF,     name: q => q.client,  fallback: 'Client',   prefix: 'QUO' },
  invoice:          { collection: 'invoices',        build: buildInvoicePDF,       name: i => i.client,  fallback: 'Client',   prefix: 'INV' },
  receipt:          { collection: 'receipts',        build: buildReceiptPDF,       name: r => r.from,    fallback: 'Client',   prefix: 'REC' },
  'purchase-order': { collection: 'purchase_orders', build: buildPurchaseOrderPDF, name: p => p.supplier, fallback: 'Supplier', prefix: 'PO' }
};
function docTypeOf(v) { return DOCS[v] ? v : 'quotation'; }
function buildDocPDF(docType, rec) { return DOCS[docTypeOf(docType)].build(rec); }
function docPdfFilename(docType, rec) { ... }
```

- `docPdfFilename` reuses the **exact** sanitiser from `routes/pdf.js` so existing filename expectations keep passing:
  - `sanitize = s => String(s || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_')`
  - date: for docs with `rec.date` → `(rec.date || '').replace(/-/g, '').replace(/\//g, '')`; when `rec.date` is empty (invoice/quotation/PO generate today's date on the PDF) fall back to today `DDMMYYYY` **only if** the old route did — check the old routes: they produced `Client_INV-<id>_.pdf` when `date` was empty. **Keep old behaviour exactly**: `date = (rec.date || '').replace(/-/g,'').replace(/\//g,'')`; filename `${sanitize(name || fallback)}_${prefix}-${sanitize(rec.id || '000')}_${date}.pdf`. (This keeps `doc-pdf.test.js` green; receipt `date` is stored on the record.)
  - quotation → `Client_QUO-<id>_<date>.pdf`, invoice → `Client_INV-…`, receipt → `Client_REC-…`, PO → `Supplier_PO-…`.

- [ ] **Step 1: Write the failing tests.**

In `tests/tax-id-documents.test.js`, add `buildReceiptPDF` to the destructured require and the builders table (`['receipt', buildReceiptPDF]`), so the TAX ID assertion covers receipts.

Create `tests/wa-document-send.test.js` with the first 3 tests:

1. `receipt pdf: buildReceiptPDF emits CASH RECEIPT, receipt fields, TAX ID, Description block`
   - `const pdf = buildReceiptPDF({ id: '26041', date: '27/12/2026', from: 'شركة النيل', phone: '01012345678', email: 'a@b.com', amount: '5000', method: 'Cash', desc: 'دفعة مقدمة' })`
   - `assert.ok(pdf.startsWith('%PDF'))`; extract the content stream the same way `tests/pdf-arabic-shaping.test.js` does (`buf.toString('latin1').match(/stream\n([\s\S]*?)\nendstream/)`) — Latin strings are literal `(...) Tj` ops, Arabic is `/F3 <hex> Tj`. Assert the stream (and/or the whole latin1 PDF) contains `CASH RECEIPT`, `Receipt No`, `Date`, `Received From`, `Payment Method`, `TAX ID: 623-715-449`, `Description`, `Authorized Signature`.
   - Latin-only receipt (`from: 'Acme'`, `desc: 'Deposit'`) → content stream contains `Acme` and `Deposit`, and the PDF does **not** contain `NotoNaskhArabic`.
   - Arabic receipt (`from: 'شركة النيل'`) → PDF contains `NotoNaskhArabic` and the content stream draws `/F3 <hex> Tj`.
   - `amount: 'abc'` echoes `abc`; `amount: '5000'` renders `5,000`.
2. `genPDF: termsTitle defaults to Terms & Conditions (other builders unchanged)`
   - `buildInvoicePDF({ id: '1', client: 'A', _items: [] })` contains `Terms & Conditions:` in the stream; `buildReceiptPDF(...)` contains `Description` and **not** `Terms & Conditions:`.
3. `registry: docTypeOf, buildDocPDF, docPdfFilename, and preview==send wiring`
   - `docTypeOf(undefined) === 'quotation'`, `docTypeOf('invoice') === 'invoice'`, `docTypeOf('bogus') === 'quotation'`.
   - `docPdfFilename('invoice', { id: 'INV/1', client: 'Acme Ltd', date: '2026-12-27' }) === 'Acme_Ltd_INV-INV_1_20261227.pdf'`.
   - `docPdfFilename('receipt', { id: '26041', from: 'شركة النيل', date: '27/12/2026' }) === '______REC-26041_27122026.pdf'` (Arabic chars → `_`; compute the expected string in the test via the same regex, not hardcoded underscores).
   - `docPdfFilename('purchase-order', { id: '9', supplier: '', date: '' })` → `Supplier_PO-9_.pdf`.
   - `buildDocPDF` returns `%PDF` for each docType with a minimal record.
   - Source assertions: `server/routes/pdf.js` and `server/routes/wa-quotation-sends.js` both contain `require('../lib/doc-pdf')`; `server/lib/doc-pdf.js` does **not** require `./db`.

- [ ] **Step 2: Run the new tests, confirm they fail** (missing `buildReceiptPDF`, missing `doc-pdf.js`):

```bash
node --test tests/wa-document-send.test.js tests/tax-id-documents.test.js
```

- [ ] **Step 3: Implement `termsTitle` + `buildReceiptPDF` in `server/lib/pdfgen.js`.**

  - Replace `text(0, yy, 9, 'Terms & Conditions:', true);` with `text(0, yy, 9, data.termsTitle || 'Terms & Conditions:', true);`.
  - Add `buildReceiptPDF(rec)` near the other builders, export it in `module.exports`.
  - `amountText`: numeric detection `/^-?[\d,]+(\.\d+)?$/` on `String(rec.amount ?? '').replace(/,/g, '')`, format with `toLocaleString('en-US', { maximumFractionDigits: 2 })`; otherwise `String(rec.amount || '')`.

- [ ] **Step 4: Create `server/lib/doc-pdf.js`** exactly as above; make sure it has no `db` import.

- [ ] **Step 5: Re-run the tests; they must pass.**

---

### Task 2: `GET /api/pdf/receipt/:id` + refactor `routes/pdf.js` onto the registry

**Files:**
- Modify: `server/routes/pdf.js`
- Modify: `tests/doc-pdf.test.js`

**Interfaces:**
- `GET /api/pdf/receipt/:id` — `requireAuth`; 404 `{ error: 'Receipt not found' }`; 200 `application/pdf` + `Content-Disposition: attachment; filename="<docPdfFilename('receipt', rec)>"`; `logger.info('pdf.download', { type: 'receipt', id, filename })`.
- The four existing routes keep their paths, 404 messages, log types and filenames, but build via `buildDocPDF(...)` + `docPdfFilename(...)`:
  - `/invoice/:id` → `docType 'invoice'`, 404 `'Invoice not found'`, log type `'invoice'`
  - `/quotation/:id` → `'quotation'`, 404 `'Quotation not found'`, log type `'quotation'`
  - `/purchase-order/:id` → `'purchase-order'`, 404 `'Purchase order not found'`, log type `'purchase_order'`
- `/dispatch-note/:id` is unchanged (dispatch notes are out of scope).

- [ ] **Step 1: Add a failing test in `tests/doc-pdf.test.js`** (reuse its existing spawned-server pattern): `receipt PDF route: 401 without token, 404 missing, 200 application/pdf + REC filename for a seeded receipt`. Seed via `POST /api/db/receipts` (or the seeded DB helper the file already uses) with `{ id: '26041', from: 'Acme', date: '27/12/2026', amount: '5000' }`; assert `Content-Type: application/pdf`, `Content-Disposition` matches `/filename="Acme_REC-26041_27122026\.pdf"/`, body starts with `%PDF`. Also assert the existing invoice/quotation/PO filenames in this suite still pass unchanged.
- [ ] **Step 2: Run it, confirm the receipt route 404s.**
- [ ] **Step 3: Refactor `server/routes/pdf.js`** to require `{ buildDocPDF, docPdfFilename }` from `../lib/doc-pdf`, add the receipt route, keep dispatch-note as-is.
- [ ] **Step 4: Re-run `node --test tests/doc-pdf.test.js tests/tax-id-documents.test.js tests/wa-document-send.test.js`.**

---

### Task 3: Generalize the gate route `server/routes/wa-quotation-sends.js` (tests first)

**Files:**
- Modify: `server/routes/wa-quotation-sends.js`
- Extend: `tests/wa-document-send.test.js`

**Interfaces:**
- Import from the registry (replaces `buildQuotationPDF`):
  `const { DOCS, docTypeOf, buildDocPDF, docPdfFilename } = require('../lib/doc-pdf');`
- `_present(s)` returns `Object.assign({}, s, { docType: docTypeOf(s.docType) })` — read-time default only; stored legacy rows are never rewritten. Define it immediately **before** `function _fail` so the unit test can vm-slice `routeSrc.slice(routeSrc.indexOf('function _present'), routeSrc.indexOf('function _fail'))` in an empty sandbox.
- **`buildSummary(q)` stays byte-for-byte as in Phase 6** (its vm slice runs from `function buildSummary` to `async function createPending`). Add the new builders **inside that range**, as self-contained plain function declarations with no top-level references to `db` / `waLocal` / `DOCS` (the Phase 6 vm slice evaluates the whole range in an empty sandbox — top-level constants would throw):
  - `buildInvoiceSummary(inv)`:
    ```
    أهلاً {client} 👋
    فاتورة #{id}
    • {desc} × {qty} — {price} EGP        (≤10 items, empty desc skipped, overflow: • و{N} أصناف أخرى)
    الإجمالي: {total} EGP                 (total prefers inv.total, else the items sum)
    المدفوع: {paid} EGP                   (only when inv._paid > 0)
    المتبقي: {balance} EGP                (only when inv._paid > 0)
    — OPTECH IT Solutions
    الرقم الضريبي: 623-715-449
    ```
  - `buildReceiptSummary(rec)`:
    ```
    أهلاً {from} 👋
    إيصال استلام #{id}
    المبلغ: {amount} EGP                  (numeric → toLocaleString('en-US',{maximumFractionDigits:2}); other text echoed)
    طريقة الدفع: {method}                 (only when set)
    عن: {desc}                            (only when set)
    التاريخ: {date}                       (only when set)
    — OPTECH IT Solutions
    الرقم الضريبي: 623-715-449
    ```
  - `buildPurchaseOrderSummary(po)`:
    ```
    أهلاً {supplier} 👋
    أمر توريد #{id}
    • {desc} × {qty} — {priceEGP} EGP     (≤10 items, overflow line)
    الإجمالي: {totalCostEGP} EGP          (total prefers po.totalCostEGP, else the items sum)
    تاريخ التسليم: {deliveryDate}         (only when set)
    — OPTECH IT Solutions
    الرقم الضريبي: 623-715-449
    ```
  - Number helper inside each builder: `Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })`.
  - `buildSummaryFor(docType, rec)` dispatches `'invoice'` → `buildInvoiceSummary`, `'receipt'` → `buildReceiptSummary`, `'purchase-order'` → `buildPurchaseOrderSummary`, anything else → `buildSummary(rec)`.
- `_pdfFilename` is **deleted**; all filename logic goes through `docPdfFilename(docType, rec)`.
- `_emit(s)` adds `docType: docTypeOf(s.docType)` to the `quotationSend` payload (same SSE key).
- `_send(s)`:
  - `const type = docTypeOf(s.docType);`
  - `const rec = db.get(DOCS[type].collection, s.quotationId);`
  - `pdf`: missing rec → `throw` (→ `s.sent = false`); else `buildDocPDF(type, rec)` → base64 → `waLocal.sendDocument(s.jid, { data, mime: 'application/pdf', name: docPdfFilename(type, rec) }, s.messageText || '')`.
  - `text`: unchanged (`waLocal.sendText`).
- `createPending(input)` — input `{ docType?, quotationId | docId, sendType?, jid?, phone?, messageText? }`:
  - `const docType = docTypeOf(body.docType);` (missing/unknown → `quotation`)
  - `const docId = String(body.quotationId || body.docId || '').trim();`
  - `const rec = docId ? db.get(DOCS[docType].collection, docId) : null;` — missing → `_fail(docType + ' not found', 'NOT_FOUND')` (keeps `quotation not found` for Phase 6's `/not found/i`).
  - `phone = _normalize(body.phone || rec.phone || rec.supplierPhone || '')`
  - duplicate guard: `docTypeOf(r.docType) === docType && String(r.quotationId) === docId && r.sendType === sendType && (r.status === 'pending' || (r.status === 'approved' && r.sent === false))` → `_fail('This document send is already waiting for approval', 'DUPLICATE')` (Phase 6 asserts only `/already waiting for approval/i`).
  - new record gains `docType`, keeps legacy `quotationId: String(rec.id)`.
  - `customerName: String(rec.client || rec.from || rec.supplier || '')`.
  - `messageText: String(body.messageText || '').trim() || buildSummaryFor(docType, rec)`.
  - returns `{ ok: true, send: _present(record) }`.
- `GET /` returns `{ ok, pending, decided }` with every row passed through `_present` (so `docType` is always present).
- `PUT /:id` — `EDITABLE` unchanged (`docType` / `quotationId` never editable).
- Exports: `router.buildSummary`, `router.buildSummaryFor`, `router.buildInvoiceSummary`, `router.buildReceiptSummary`, `router.buildPurchaseOrderSummary`, `router.createPending`.
- Route error messages otherwise unchanged (`quotation send not found`, `quotation send already decided`, `only a failed send can be retried`, `approved sends are history — edit before approving instead`).

- [ ] **Step 1: Write failing tests in `tests/wa-document-send.test.js`.**

  a) `summary: invoice / receipt / purchase order builders + dispatch` — vm-extract the same slice as Phase 6 (`routeSrc.slice(routeSrc.indexOf('function buildSummary'), routeSrc.indexOf('async function createPending'))`) and export all five functions into the sandbox. Assert:
  - invoice with 12 items, `total: 13500`, `_paid: 5000` → greeting `أهلاً شركة النيل 👋`, `فاتورة #INV-1`, first item line `• شاشة × 1 — 1,000 EGP`, 11th omitted, `• و2 أصناف أخرى`, `الإجمالي: 13,500 EGP`, `المدفوع: 5,000 EGP`, `المتبقي: 8,500 EGP`, signature, TAX ID. Invoice without `_paid` → no `المدفوع` line. Invoice without `total` → sum of items.
  - receipt `{ id: '26041', from: 'أحمد', amount: '5000', method: 'Cash', desc: 'دفعة', date: '27/12/2026' }` → `إيصال استلام #26041`, `المبلغ: 5,000 EGP`, `طريقة الدفع: Cash`, `عن: دفعة`, `التاريخ: 27/12/2026`, signature, TAX ID; bare receipt (`amount: 'abc'`, no method/desc/date) → `المبلغ: abc EGP` and no method/desc/date lines.
  - PO `{ id: 'PO-9', supplier: 'مورد', deliveryDate: '2027-01-05', totalCostEGP: 855, _items: [{ desc: 'شاشة', qty: 1, priceEGP: 700 }] }` → `أمر توريد #PO-9`, item line `• شاشة × 1 — 700 EGP`, `الإجمالي: 855 EGP`, `تاريخ التسليم: 2027-01-05`.
  - `buildSummaryFor('quotation', q)` equals `buildSummary(q)`; unknown `docType` falls back to quotation.

  b) `gate: docType, docId alias, per-type summary, phone source, legacy defaults` — spawned server, token, seed via `/api/db/...`:
  - Seed invoice `{ id: 'INV-1', client: 'شركة النيل', phone: '01012345678', total: 20000, _items: [{ desc: 'شاشة', qty: 1, price: 20000 }], _paid: 5000 }`; receipt `{ id: '26041', from: 'أحمد', phone: '01098765432', amount: '5000', method: 'Cash', date: '27/12/2026' }`; PO `{ id: 'PO-1', supplier: 'مورد', supplierPhone: '01055555555', totalCostEGP: 855, _items: [{ desc: 'شاشة', qty: 1, priceEGP: 700 }] }`.
  - `POST /` with `{ docType: 'invoice', docId: 'INV-1' }` (no `quotationId`) → 200; returned row `docType === 'invoice'`, `quotationId === 'INV-1'`, `customerName === 'شركة النيل'`, `jid === '201012345678@s.whatsapp.net'`, `messageText` contains `فاتورة #INV-1` and `الرقم الضريبي: 623-715-449`.
  - `POST` receipt with `{ docType: 'receipt', quotationId: '26041', phone: '01098765432' }` → `customerName === 'أحمد'`, summary contains `إيصال استلام #26041` and `المبلغ: 5,000 EGP`.
  - `POST` PO with `{ docType: 'purchase-order', quotationId: 'PO-1' }` → phone taken from `supplierPhone` (`201055555555@s.whatsapp.net`), `customerName === 'مورد'`, summary contains `أمر توريد #PO-1`.
  - `GET /` rows all carry `docType`.
  - Unknown `docType: 'bogus'` on a quotation id → treated as quotation (200, `docType === 'quotation'`).
  - `POST` missing doc → 404 `NOT_FOUND`, error `/not found/i`.
  - `POST` doc without phone → 400 `NO_PHONE`.
  - duplicate `(docType, quotationId, sendType)` → 409 `DUPLICATE`, `/already waiting for approval/i`; same docId with `sendType: 'pdf'` → 200; same quotationId under a different `docType` (seed a quotation with the same id) → 200.
  - legacy row injected directly (`POST /api/db` is not allowed for `wa_quotation_sends`; instead seed the temp DB? — simpler: after creating a quotation pending row, assert `GET` returns `docType: 'quotation'`; and a row **without** `docType` is covered by writing a small unit test on `_present` via vm slice: `routeSrc.slice(routeSrc.indexOf('function _present'), routeSrc.indexOf('function _fail'))` → `_present({ id: 'my5azq00_7cw9', status: 'pending' }).docType === 'quotation'`).
  - approve pdf row while offline → 200, `send.status === 'approved'`, `send.sent === false`, `send.docType` present; then `POST /:id/retry` → 200 `sent: false` (retry is allowed only for approved + sent false; pending retry → 409 tested in a follow-up call on a fresh pending row).
  - SSE source assertion: `_emit` payload includes `docType` while keeping the `quotationSend` key and `waLocal.emitChat({ quotationSend:`.

- [ ] **Step 2: Run the suite, confirm failures** (missing `buildDocPDF` wiring / summary builders / `docType`).

- [ ] **Step 3: Implement the route changes** exactly as in the Interfaces block. Keep the `requireWa` middleware on every route; keep the file timer-free.

- [ ] **Step 4: Re-run `node --test tests/wa-document-send.test.js tests/wa-quotation-send.test.js`.**

  Expected: `wa-document-send` green; `wa-quotation-send` may fail only where it asserts removed/renamed internals (`_pdfFilename` is not asserted by it; the duplicate wording regex passes). Integration quotes still pass because `docType` defaults to `quotation`.

---

### Task 4: AI agent chains `add_invoice` / `add_receipt` + prompt honesty line (tests first)

**Files:**
- Modify: `server/routes/ai-agent.js`
- Modify: `server/lib/wa-ai.js`
- Extend: `tests/wa-document-send.test.js`

**Interfaces:**
- `add_invoice` — inside `db.write().then(async () => { ... })` (currently `.then(() => { ... })`), after building `summary`:
  ```js
  let quotationSend = null;
  if (ctx && ctx.jid) {
    try {
      const r = await quotationSends.createPending({ docType: 'invoice', quotationId: record.id, jid: ctx.jid });
      quotationSend = r && r.send ? r.send : null;
    } catch (_) { /* queue failure never blocks the invoice */ }
  }
  return { ok: true, record, summary, quotationSend };
  ```
- `add_receipt` — same pattern with `docType: 'receipt'`; the existing `return db.write().then(() => …)` becomes `.then(async () => …)` and returns `{ ok: true, record, summary, quotationSend }`.
- `add_quotation` chain is untouched (and now produces rows carrying `docType: 'quotation'` automatically via `createPending`).
- `/api/wa-ai/apply` is untouched — it already forwards `result.quotationSend`. Its comment can mention invoice/receipt.
- `propose_quotation_send` stays quotation-only (no changes).
- `server/lib/wa-ai.js` — insert a `DOCUMENTS:` prompt line immediately after the `QUOTATIONS:` line in `buildMessages`:
  ```
  DOCUMENTS: after add_invoice or add_receipt, reply that the document is ready and will be sent after management approval — e.g. "الفاتورة جاهزة — هنبعتهالك حالاً بعد موافقة الإدارة 👍" for an invoice, "الإيصال جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍" for a receipt. NEVER tell the customer the invoice or receipt was already sent.
  ```
  (The exact Arabic strings must appear verbatim — tests assert them.)

- [ ] **Step 1: Write failing tests** in `tests/wa-document-send.test.js`:

  a) `agent source: add_invoice / add_receipt chains reuse the one queue gate + prompt honesty`
  - `agentSrc.slice(indexOf("case 'add_invoice'"), indexOf("case 'add_quotation'"))` matches `ctx && ctx\.jid`, `createPending(`, `docType: 'invoice'`, `quotationSend`, `try {` + `catch`.
  - `agentSrc.slice(indexOf("case 'add_receipt'"), indexOf("case 'add_activity'"))` matches the same with `docType: 'receipt'`.
  - `waAiSrc` includes the two Arabic holding strings and `NEVER tell the customer the invoice or receipt was already sent`.
  - `propose_quotation_send` tool block still contains no `sendText`/`sendDocument`.

  b) `integration: agent add_invoice / add_receipt with jid queue pending sends (and not without jid)` — spawned server:
  - `POST /api/wa-ai/apply { tool: 'add_invoice', jid: '201012345678@s.whatsapp.net', params: { client: 'عميل فاتورة', phone: '01012345678', items: [{ desc: 'شاشة', qty: 1, price: 5000 }] } }`
    → `ok: true`, `data.id` present, `quotationSend.docType === 'invoice'`, `quotationSend.quotationId === data.id`, `quotationSend.jid === jid`, `messageText` contains `فاتورة #`.
  - same for `add_receipt` with `{ from: 'عميل إيصال', phone: '01098765432', amount: '5000' }` and `jid` → `quotationSend.docType === 'receipt'`, `messageText` contains `إيصال استلام #`.
  - `POST /api/wa-ai/apply { tool: 'add_invoice', params: { client: 'بلا شات', items: [...] } }` (no `jid`) → `quotationSend` absent/null and `GET /api/wa-quotation-sends` pending count unchanged.
  - `GET /api/wa-quotation-sends` lists the invoice and receipt rows with their `docType`.

- [ ] **Step 2: Run, confirm failures.**
- [ ] **Step 3: Implement `ai-agent.js` chains + `wa-ai.js` prompt line.**
- [ ] **Step 4: Re-run `node --test tests/wa-document-send.test.js tests/wa-quotation-send.test.js tests/wa-ai.test.js`.**

---

### Task 5: WhatsApp **Document sends** card + **Review PDF** overlay + i18n (tests first)

**Files:**
- Modify: `public/js/modules/whatsapp.js`
- Modify: `public/js/i18n.js`
- Extend: `tests/wa-document-send.test.js`

**Interfaces (all new browser functions are global `function` declarations):**
- `_waQsDocChip(docType)` → `<span class="wa-appt-chip" style="background:#1565c0;">${esc(__('Invoice'))}</span>` style chip with the translated doc-type label: `quotation` → `__('Quotation')`, `invoice` → `__('Invoice')`, `receipt` → `__('Receipt')`, `purchase-order` → `__('Purchase order')`; unknown → `__('Quotation')`.
- `_waQsPendingRow(s)`:
  - starts with `${_waQsDocChip(s.docType)}${_waQsTypeChip(s.sendType)}` (doc-type chip before Text/PDF chip).
  - when `s.sendType === 'pdf'`, insert a **Review PDF** button before **Approve**: `onclick="waQsReviewPDF('${id}')"` with label `__('Review PDF')` (same inline button style as Edit/Reject).
  - keep Approve / Edit / Reject / Message preview and the edit + reject panels exactly as they are (edit `sendType` select already re-renders PDF rows with the Review button).
- `_waQsDecidedRow(s)` — also render `${_waQsDocChip(s.docType)}` before the type chip.
- `waQsRender()` — replace the two empty-state strings `__('No pending quotation sends')` / `__('No recent quotation sends')` with `__('No pending document sends')` / `__('No recent document sends')`.
- Card markup in `renderWhatsApp`:
  - title `__('Quotation sends')` → `__('Document sends')`
  - subtitle `__('Quotations waiting for your approval before they reach the customer')` → `__('Quotations, invoices, receipts and purchase orders waiting for your approval before they reach the customer')`
  - ids `wa-qs-card`, `wa-qs-badge`, `wa-qs-pending`, `wa-qs-recent` unchanged (Phase 6 tests).
- Toasts in `waQsApprove` / `waQsReject` / `waQsEditSave` / `waQsRetry`:
  - success: `__('Document send approved')`, `__('Document send rejected')`, `__('Document send updated')`
  - fallback error: `__('Could not update the document send')`
  - keep `__('Failed to send to the customer')` and `__('Sent')` for `waQsRetry`.
- **Review PDF**:
  ```js
  async function waQsReviewPDF(id) {
    const s = (_waQs.pending || []).find(x => String(x.id) === String(id));
    if (!s) return;
    const kind = s.docType || 'quotation';
    const docId = s.quotationId;
    let r;
    try {
      r = await fetch('/api/pdf/' + kind + '/' + encodeURIComponent(docId), {
        headers: { 'x-auth-token': (typeof DbClient !== 'undefined' && DbClient.getToken) ? DbClient.getToken() : '' }
      });
    } catch (_) { toast(__('Failed to load the PDF'), 'error'); return; }
    if (!r || !r.ok) {
      toast(r && r.status === 404 ? __('Document not found — it may have been deleted') : __('Failed to load the PDF'), 'error');
      return;
    }
    const blob = await r.blob();
    const cd = r.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?(.+?)"?$/);
    const fname = m ? m[1] : (kind + '_' + docId + '.pdf');
    const url = URL.createObjectURL(blob);
    waQsPdfClose();                       // never stack two overlays
    const ov = document.createElement('div');
    ov.id = 'wa-qs-pdf-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:var(--z-float,13500);background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;';
    ov.innerHTML = `<div style="background:var(--card-bg,#fff);border-radius:14px;width:min(1000px,100%);height:min(88vh,900px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.35);">
      <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--border-color,#e2e8e4);flex-wrap:wrap;">
        <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(__('PDF preview'))}</strong>
        <span style="font-size:12px;color:var(--text-muted,#6b7c71);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:40vw;">${esc(fname)}</span>
        <span style="flex:1;"></span>
        <a href="${url}" download="${esc(fname)}" style="padding:7px 12px;border-radius:7px;font-size:12.5px;border:1px solid var(--border-color,#e2e8e4);color:var(--text-main,#1a241d);text-decoration:none;">${esc(__('Open in new tab'))}</a>
        <button onclick="waQsPdfClose()" style="padding:7px 12px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${esc(__('Close'))}</button>
      </div>
      <iframe src="${url}" style="flex:1;border:none;width:100%;background:#fff;" title="${esc(__('PDF preview'))}"></iframe>
    </div>`;
    ov.addEventListener('mousedown', e => { if (e.target === ov) waQsPdfClose(); });
    ov._waPdfUrl = url;
    window._waQsPdfUrl = url;
    document.body.appendChild(ov);
  }
  function waQsPdfClose() {
    const ov = document.getElementById('wa-qs-pdf-overlay');
    if (ov) ov.remove();
    if (window._waQsPdfUrl) { try { URL.revokeObjectURL(window._waQsPdfUrl); } catch (_) {} window._waQsPdfUrl = ''; }
  }
  ```
  Notes:
  - **Never put the token in the URL** — header only, same as `_downloadDocPDF`.
  - `Open in new tab` is an `<a target="_blank" rel="noopener">` if the test/spec expects target — include `target="_blank" rel="noopener"` on the anchor.
  - No new CSS file changes; inline styles + existing `--z-float` token.
  - `waAiApply` toast `Quotation send queued for owner approval` → `Document send queued for owner approval`.
- `public/js/i18n.js` — add `_LANG_AR` entries for every new key (leave all old keys in place):
  `Document sends`, `Quotations, invoices, receipts and purchase orders waiting for your approval before they reach the customer`, `No pending document sends`, `No recent document sends`, `Purchase order`, `Review PDF`, `PDF preview`, `Open in new tab`, `Document not found — it may have been deleted`, `Failed to load the PDF`, `Document send queued for owner approval`, `This document send is already waiting for approval`, `Could not queue the document send`, `Document send approved`, `Document send rejected`, `Document send updated`, `Could not update the document send`.
  Suggested Arabic (natural Egyptian/MSA mix matching existing tone): `إرسال المستندات`, `عروض الأسعار والفواتير والإيصالات وأوامر التوريد التي تنتظر موافقتك قبل إرسالها للعميل`, `لا توجد مستندات مرسلة معلقة`, `لا توجد مستندات مرسلة حديثة`, `أمر التوريد`, `مراجعة الـ PDF`, `معاينة الـ PDF`, `فتح في تبويب جديد`, `المستند غير موجود — ربما تم حذفه`, `تعذر تحميل ملف الـ PDF`, `تم تسجيل إرسال المستند بانتظار موافقة المالك`, `هذا المستند بانتظار الموافقة بالفعل`, `تعذر تسجيل إرسال المستند`, `تمت الموافقة على إرسال المستند`, `تم رفض إرسال المستند`, `تم تحديث إرسال المستند`, `تعذر تحديث إرسال المستند`.
  (Verify no key already exists before adding — reuse if it does; the i18n test asserts each new key exists and differs from the English key.)

- [ ] **Step 1: Write failing tests** in `tests/wa-document-send.test.js`:
  - `frontend: Document sends card — doc-type chip, Review PDF only for pdf rows, overlay fetches with header`
    - `waSrc.includes("__('Document sends')")`, subtitle key, `No pending document sends`, `No recent document sends`.
    - `_waQsDocChip` defined and `_waQsPendingRow` slice places `_waQsDocChip` before `_waQsTypeChip`.
    - Review PDF button is inside a `s.sendType === 'pdf'` conditional in `_waQsPendingRow` (slice from `function _waQsPendingRow` to `function _waQsDecidedRow`; assert it contains `s.sendType === 'pdf'`, `waQsReviewPDF(`, `__('Review PDF')`).
    - `waQsReviewPDF` slice (from `async function waQsReviewPDF` to `function waQsPdfClose`) contains `x-auth-token`, `/api/pdf/`, `encodeURIComponent(docId)`, `createObjectURL`, `wa-qs-pdf-overlay`, `iframe`, `Open in new tab`, `PDF preview`, and **does not** contain `?token=` or `token=` in a URL string.
    - `waQsPdfClose` slice contains `revokeObjectURL` and removes `wa-qs-pdf-overlay`.
    - `waSrc` has no `setInterval`; SSE branch `if (d && d.quotationSend) { _waQsEvent(d.quotationSend); return; }` still present.
    - Old toast keys no longer referenced by whatsapp.js: assert `waSrc` does **not** contain `Quotation send queued for owner approval`, `Quotation send approved`, `Could not update the quotation send`, `No pending quotation sends` (the old i18n keys stay in i18n.js).
  - `i18n: every new document-send string is translated to Arabic` — loop the 17 keys above, assert `"<key>": "<arabic>"` exists and is not equal to the key; also assert reused keys exist (`Quotation`, `Invoice`, `Receipt`, `Text`, `PDF`, `Send PDF via WhatsApp`, `Approve`, `Edit`, `Reject`, `Message preview`, `Hide message`, `Retry sending`, `Open chat`, `Pending`, `Recent`, `Sent`, `Not sent`, `Rejected`, `Save`, `Cancel`, `Close`, `Confirm reject`, `Reject reason (optional)`, `Client phone number`, `Failed to send to the customer`).
- [ ] **Step 2: Run, confirm failures.**
- [ ] **Step 3: Implement `whatsapp.js` + `i18n.js`.**
- [ ] **Step 4: Re-run `node --test tests/wa-document-send.test.js tests/wa-quotation-send.test.js`.**

---

### Task 6: Every manual entry point queues via `docProposeSend` (tests first)

**Files:**
- Modify: `public/js/main.js`
- Modify: `public/js/modules/quotations.js`
- Modify: `public/js/modules/receipts.js`
- Modify: `public/js/modules/purchase_orders.js`
- Modify: `tests/wa-quotation-send.test.js` (Phase 6 frontend expectations)
- Modify: `tests/wa-section-send.test.js` (invoice / PO row expectations)
- Modify: `tests/q-done-sheet.test.js` (done sheet PDF button)
- Extend: `tests/wa-document-send.test.js`

**Interfaces:**
- `main.js` — new **global function declaration** `async function docProposeSend(docType, id, sendType)`:
  ```js
  async function docProposeSend(docType, id, sendType){
      const COLL={quotation:'quotations',invoice:'invoices',receipt:'receipts','purchase-order':'purchase_orders'};
      const kind=COLL[docType]?docType:'quotation';
      const list=(typeof db!=='undefined'&&db[COLL[kind]])?db[COLL[kind]]:null;
      const rec=list?list.find(x=>String(x.id)===String(id)):null;
      const rawPhone=(rec&&(rec.phone||rec.supplierPhone))||'';
      if(!String(rawPhone).replace(/[^0-9]/g,'')){toast(__('No phone number for this client — add it first'),'warn');return;}
      const r=await DbClient.fetch('/api/wa-quotation-sends',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({docType:kind,quotationId:String(id||''),sendType:sendType==='pdf'?'pdf':'text',phone:rawPhone})
      });
      if(r&&r.ok){toast(__('Document send queued for owner approval'),'success');if(typeof waQsLoad==='function')waQsLoad();return;}
      if(r&&r.code==='DUPLICATE'){toast(__('This document send is already waiting for approval'),'info');return;}
      toast((r&&r.error)||__('Could not queue the document send'),'error');
  }
  ```
  Place it next to the shared send helpers (after `_downloadDocPDF`, before `renderInvoices`), as a `function` declaration so `onclick` and other modules can call it.
- `main.js` — `renderInvoices` row buttons:
  - text: `onclick="docProposeSend('invoice','${inv.id}','text')" title="${__('Send to Customer')}"` (keep the WhatsApp icon SVG)
  - PDF: `title="${__('Send PDF via WhatsApp')}" onclick="docProposeSend('invoice','${inv.id}','pdf')"` label `${__('WA PDF')}`
  - `printInvoiceDirect`, `downloadInvoicePDF`, `deleteRecord` unchanged.
- `main.js` — `renderReceipts` row: add two buttons before **Delete** (keep `View / Edit`, `Dup`, `Delete`):
  - `<button ... title="${__('Send to Customer')}" onclick="docProposeSend('receipt','${rec.id}','text')">${icon('whatsapp')}</button>`
  - `<button ... title="${__('Send PDF via WhatsApp')}" onclick="docProposeSend('receipt','${rec.id}','pdf')">${__('WA PDF')}</button>`
  - Note `renderReceipts` is a template literal: `${rec.id}` inside the map works for the current row; if ids are numeric strings, wrap with `esc` as the other cells do.
- `purchase_orders.js` — row buttons (lines ~47-48):
  - text: `title="${__('Send to Customer')}" onclick="docProposeSend('purchase-order','${p.id}','text')" aria-label="${__('Send to Customer')}"` (keep `icon('whatsapp')`)
  - PDF: `title="${__('Send PDF via WhatsApp')}" onclick="docProposeSend('purchase-order','${p.id}','pdf')"` label `${__('WA PDF')}`
- `receipts.js` — modal toolbar (the `no-print-in-modal` div): add
  `<button onclick="recSendWhatsApp(this)" style="${B('#25D366')}">${__('Send WhatsApp')}</button>`
  `<button onclick="recSendWhatsAppPDF(this)" style="${B('#25D366')}">${__('Send PDF via WhatsApp')}</button>`
  and add global functions:
  ```js
  async function _recSaveThenSend(btn, sendType){
      if(_recSaveThenSend._busy)return; _recSaveThenSend._busy=true;
      try{
          const rec=recCollect();
          await _pushReceipt(rec);
          await docProposeSend('receipt', rec.id, sendType);
      }catch(e){ toast(__('Error: ')+e.message,'error'); }
      finally{ _recSaveThenSend._busy=false; }
  }
  function recSendWhatsApp(btn){ return _recSaveThenSend(btn,'text'); }
  function recSendWhatsAppPDF(btn){ return _recSaveThenSend(btn,'pdf'); }
  ```
  (`recCollect()` must be read **before** any close/refresh; keep the modal open with the saved record, exactly like `qSendWhatsApp`.)
- `quotations.js`:
  - `qProposeSend` becomes `async function qProposeSend(id, sendType){ return docProposeSend('quotation', id, sendType); }` (keep it between the `// ═══ Send gate (Phase 6)` comment and `// ═══ Send the quotation to the client on WhatsApp ═══`).
  - modal toolbar: add `<button onclick="qSendWhatsAppPDF(this)" style="${B('#25D366')}">${__('Send PDF via WhatsApp')}</button>` right after the existing `qSendWhatsApp(this)` button.
  - add `qSendWhatsAppPDF(btn)` mirroring `qSendWhatsApp(btn)` (same `_busy`, spinner, `qCollect`, `_pushQuotation`, restore `innerHTML`) and ending with `await qProposeSend(rec.id,'pdf');`. Leave `qSendWhatsApp` body unchanged (its Phase 6 test slices it).
  - done sheet (`qOpenDoneSheet`): add `<button id="q-done-wa-pdf" onclick="qDoneWhatsAppPDF()">${__('Send PDF via WhatsApp')}</button>` between `q-done-wa` and `q-done-pdf`; add `function qDoneWhatsAppPDF(){ qCloseDoneSheet(); qProposeSend(qDoneId,'pdf'); }`.
- `sendWhatsApp` / `sendWhatsAppPDF` in `main.js` stay untouched (CRM contacts / leads greeting).

- [ ] **Step 1: Write failing tests** in `tests/wa-document-send.test.js`:
  - `frontend: docProposeSend is the one queue helper; no document table sends directly`
    - `mainSrc` matches `async function docProposeSend\(docType, id, sendType\)`; its slice contains `/api/wa-quotation-sends`, `No phone number for this client — add it first`, `DUPLICATE`, `This document send is already waiting for approval`, `Document send queued for owner approval`, `Could not queue the document send`, `supplierPhone`, `waQsLoad()`.
    - `mainSrc` invoice rows: `docProposeSend('invoice','${inv.id}','text')` and `docProposeSend('invoice','${inv.id}','pdf')`; **no** `sendWhatsApp('${esc(inv.phone` and **no** `sendWhatsAppPDF('${esc(inv.phone`.
    - `mainSrc` receipt rows: `docProposeSend('receipt','${rec.id}','text')` and `docProposeSend('receipt','${rec.id}','pdf')`.
    - `poSrc`: `docProposeSend('purchase-order','${p.id}','text')` and `docProposeSend('purchase-order','${p.id}','pdf')`; no `sendWhatsApp('${esc(p.supplierPhone` / `sendWhatsAppPDF('${esc(p.supplierPhone`.
    - `mainSrc` still defines `function sendWhatsApp(` and `async function sendWhatsAppPDF(` (CRM reuse).
    - `recSrc` defines `recSendWhatsApp(btn)` / `recSendWhatsAppPDF(btn)`, `_recSaveThenSend` calls `_pushReceipt(` then `docProposeSend('receipt'`; modal markup contains `recSendWhatsApp(this)` and `recSendWhatsAppPDF(this)`.
    - `qSrc`: `qProposeSend` body matches `docProposeSend\('quotation'`; modal markup contains `qSendWhatsAppPDF(this)`; `qSendWhatsAppPDF` slice (from `async function qSendWhatsAppPDF` to the mobile-wizard banner) matches `qProposeSend(rec.id,'pdf')`; done-sheet markup contains `qDoneWhatsAppPDF()`; `qDoneWhatsAppPDF` slice matches `qCloseDoneSheet()` before `qProposeSend(qDoneId,'pdf')`.
  - [ ] `Step 2`: Run, confirm failures.
  - [ ] `Step 3`: Implement all four module changes.
  - [ ] `Step 4`: Update the Phase 6 expectations:
    - `tests/wa-quotation-send.test.js`: in `frontend: all four quotation entry points route through qProposeSend`, replace the four `helper` assertions (`/api/wa-quotation-sends`, `DUPLICATE`, `This quotation send is already waiting for approval`, `No phone number...`) with a delegation assertion (`assert.match(helper, /docProposeSend\('quotation'/)`) and move the queue internals to the new test (Task 6). Replace the two "invoices untouched" assertions (`sendWhatsApp('${esc(inv.phone...` / `sendWhatsAppPDF('${esc(inv.phone...`) with: invoice rows now call `docProposeSend('invoice'` (queued), while `function sendWhatsApp(` / `async function sendWhatsAppPDF(` still exist.
    - `tests/wa-section-send.test.js`: invoice assertions become `docProposeSend('invoice','${inv.id}','text')` / `'pdf'`; PO assertions become `docProposeSend('purchase-order','${p.id}','text')` / `'pdf'`; keep the `sendWhatsAppPDF` function-body test untouched.
    - `tests/q-done-sheet.test.js`: assert the sheet includes `qDoneWhatsAppPDF()` and the new function closes before `qProposeSend(qDoneId,'pdf')`; add the new button to the fake-DOM dispatch test.
  - [ ] `Step 5`: Re-run the six affected test files.

---

### Task 7: Cache pins + cross-suite pin updates (tests first)

**Files:**
- Modify: `public/index.html`
- Modify: pin assertions in the 18 test files that reference `20261226a` / `20261226b`

**Interfaces:**
- `public/index.html`:
  - `js/i18n.js?v=20261227a`
  - `js/main.js?v=20261227a`
  - `js/modules/quotations.js?v=20261227a`
  - `js/modules/receipts.js?v=20261227a`
  - `js/modules/purchase_orders.js?v=20261227a`
  - `js/modules/whatsapp.js?v=20261227a`
  - Unchanged: `css/style.css?v=20261221a`, `js/modules/invoices.js?v=20261226a`, `js/modules/customers.js?v=20261213a`, every unpinned module.

- [ ] **Step 1: Add the pin test** in `tests/wa-document-send.test.js`:
  - `pins: six scripts → 20261227a; style.css stays 20261221a; invoices.js stays 20261226a`
  - assert the six new pins in `index.html`; assert `style.css?v=20261221a` and `invoices.js?v=20261226a` unchanged; assert no `20261226b` remains in `public/index.html`; assert `tests/wa-quick-replies.test.js` and `tests/wa-appointments.test.js` loops carry the new `20261227a` strings.
- [ ] **Step 2: Run, confirm the pin test fails.**
- [ ] **Step 3: Update `public/index.html`.**
- [ ] **Step 4: Move every cross-suite pin assertion.** Audit with:
  ```bash
  grep -rn "20261226b\|20261226a" tests
  ```
  Files: `ai-ocr-fallback`, `ai-purchase-client`, `sidebar-collapse`, `tax-id-documents`, `wa-ai`, `wa-appointments`, `wa-campaign`, `wa-crm`, `wa-desktop-ui`, `wa-escalation`, `wa-inbox-layout`, `wa-inbox-ux`, `wa-labels`, `wa-message-actions`, `wa-quick-replies`, `wa-voice`, `wa-quotation-send`, `wa-section-send`.
  Update **only** assertions about the six changed scripts to `20261227a`; leave `invoices.js` assertions on `20261226a`; update the literal lists in the loops (`wa-quick-replies.test.js:142`, `wa-appointments.test.js:235`) and the `purchase_orders.js?v=20261226` prefix assertion in `wa-section-send.test.js` to `20261227a`.
  Also update `tests/wa-quotation-send.test.js`'s pin test (`20261226b` → `20261227a` for i18n/main/quotations/whatsapp, and its cross-suite `includes(...)` checks).
- [ ] **Step 5: Run the full suite** `npm test`. Expected: all green, new total ≈ 600 (record the exact number in the commit message).

---

### Task 8: Commit, push, restart, live verification (approval required at each step)

- [ ] **Step 1: Stage exact paths only** (adjust the pin-file list to the files actually edited):

```bash
git add docs/superpowers/specs/2026-12-27-wa-document-send-design.md \
        docs/superpowers/plans/2026-12-27-wa-document-send.md \
        server/lib/pdfgen.js server/lib/doc-pdf.js server/lib/wa-ai.js \
        server/routes/pdf.js server/routes/wa-quotation-sends.js server/routes/ai-agent.js \
        public/js/main.js public/js/modules/whatsapp.js public/js/modules/quotations.js \
        public/js/modules/receipts.js public/js/modules/purchase_orders.js \
        public/js/i18n.js public/index.html \
        tests/wa-document-send.test.js tests/doc-pdf.test.js tests/tax-id-documents.test.js \
        tests/wa-quotation-send.test.js tests/wa-section-send.test.js tests/q-done-sheet.test.js \
        tests/ai-ocr-fallback.test.js tests/ai-purchase-client.test.js tests/sidebar-collapse.test.js \
        tests/wa-ai.test.js tests/wa-appointments.test.js tests/wa-campaign.test.js tests/wa-crm.test.js \
        tests/wa-desktop-ui.test.js tests/wa-escalation.test.js tests/wa-inbox-layout.test.js \
        tests/wa-inbox-ux.test.js tests/wa-labels.test.js tests/wa-message-actions.test.js \
        tests/wa-quick-replies.test.js tests/wa-voice.test.js
```

  Run `git diff --cached --stat` and verify **no** forbidden path is staged (`.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`, `tests/test_optech_animated_logo.py`, `data/wa_baileys`) and that the ~117 pre-existing unrelated modifications stay unstaged.

- [ ] **Step 2: Ask the user for approval, then commit** (suggested message):

```
feat: owner-approval gate for all document sends + PDF review before approval

- extend wa_quotation_sends with docType (quotation | invoice | receipt | purchase-order)
- add buildReceiptPDF + GET /api/pdf/receipt/:id; shared server/lib/doc-pdf.js registry
- preview == send: both routes use buildDocPDF + docPdfFilename
- queue invoices, receipts, purchase orders and quotation PDF sends via docProposeSend
- Review PDF overlay in the Document sends card (auth header, blob URL, no token in URL)
- agent chains add_invoice / add_receipt; prompt states documents await management approval
- i18n ar + cache pins 20261227a; N tests passing
```

- [ ] **Step 3: Ask the user for approval, then push** the current branch.
- [ ] **Step 4: Ask the user for approval, then restart the local server** (same method used for Phase 6) and confirm `/api/health` is 200.
- [ ] **Step 5: Live smoke — GET-only, no writes:**
  - `POST /api/auth/login` with admin credentials to obtain a token, then:
  - `GET /api/wa-quotation-sends` → 200; legacy pending row `my5azq00_7cw9` is present with `docType: 'quotation'` and `status: 'pending'`.
  - `GET /api/db/receipts` → pick an existing receipt id → `GET /api/pdf/receipt/<id>` with `x-auth-token` → 200, `application/pdf`, filename `…REC-…pdf`, body starts with `%PDF`.
  - `GET /api/health` → 200.
  - Do **not** create, edit, approve or delete anything live.
- [ ] **Step 6: Post-approval check (only after the user approves the live pending row from the UI):**
  - `GET /api/wa-quotation-sends` → the row shows `status: 'approved'`, `sent: true`.
  - `GET /api/wa-local/chats` (or the chat thread for `201055533838@s.whatsapp.net`) shows the outgoing message.
  - Agree cleanup of the test quotation / pending row / inventory items with the user before deleting anything.

---

## Manual verification checklist (after restart)

- [ ] Invoices: row WhatsApp icon + **WA PDF** queue a pending row (no direct send); row text title is **Send to Customer**; `docType` chip shows **Invoice**.
- [ ] Quotations: row text/PDF, modal **Send WhatsApp** + new **Send PDF via WhatsApp**, mobile done sheet **Send via WhatsApp** + **Send PDF via WhatsApp** all queue pending rows.
- [ ] Receipts: row WhatsApp + **WA PDF**, modal **Send WhatsApp** + **Send PDF via WhatsApp** queue pending rows; `GET /api/pdf/receipt/:id` downloads a PDF with the receipt fields + TAX ID.
- [ ] Purchase orders: row WhatsApp + **WA PDF** queue pending rows; chip shows **Purchase order**.
- [ ] Card **Document sends**: badge count includes all four types; a PDF row shows **Review PDF**; clicking it opens the overlay with the exact PDF; **Open in new tab** works; **Close** and backdrop click close it and revoke the blob URL; switching a row's type to PDF via **Edit → Save** makes **Review PDF** appear before approving.
- [ ] Approve a PDF row while WhatsApp is connected: the customer receives the PDF with the Arabic caption; status becomes **Sent**; Retry is absent.
- [ ] Approve while disconnected: row becomes **Not sent** + **Retry sending**; Retry succeeds once connected.
- [ ] Duplicate click on the same doc + sendType shows the info toast `This document send is already waiting for approval`; a different sendType is allowed.
- [ ] Reject stores the note internally and sends nothing; delete pending works, deleting approved returns 409/`DECIDED`.
- [ ] Legacy live row still renders and behaves as a quotation send.
- [ ] No console errors; no polling (SSE only).

## Out of scope (unchanged from spec)

- New collection/route name or migrating `wa_quotation_sends` data.
- Agent-initiated resend proposals for invoice / receipt / PO (`propose_quotation_send` stays quotation-only).
- Gating CRM greetings, campaigns, product shares, dispatch notes.
- Editing the document itself from the card; reject learning; logo/stamp images in server PDFs; new CSS; dark-mode variants.
- WooCommerce, legacy `public/js/app.js`, print templates, `data/optech.json`, `data/wa_*`, `data/wa_baileys`.
- Live `wa_ai_config.mode` stays `suggest`; live smoke tests stay GET-only.

## Rollback

- Single commit per phase: `git revert <phase-7-sha>` restores Phase 6 behaviour; the legacy row stays valid either way because `docType` is additive and defaulted on read. No data migration to undo.
- If only the UI misbehaves after deploy, reverting `public/index.html` pins restores the previous cached bundle without touching server code (server changes are backward-compatible for quotation rows).

