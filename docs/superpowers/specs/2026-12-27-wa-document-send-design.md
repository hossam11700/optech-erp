# Design: Owner-approval gate for every customer document send — quotation / invoice / receipt / purchase order — with PDF review before approval (Phase 7) — 2026-12-27

**Status:** draft — awaiting user approval
**Scope:** generalize the Phase 6 gate (`server/routes/wa-quotation-sends.js`)
to all four document types, add a server receipt PDF
(`server/lib/pdfgen.js` + `GET /api/pdf/receipt/:id`), add a shared
document-PDF registry (`server/lib/doc-pdf.js`), add an in-card PDF
review action before Approve, convert every remaining direct WhatsApp
send entry point (invoice rows, PO rows, receipt rows, receipt modal,
quotation modal, quotation mobile done sheet), chain the AI agent's
`add_invoice` / `add_receipt`, i18n, cache pins, tests.

## Problem

Phase 6 gated **quotation** sends only. Invoices and purchase orders
still have direct **WA** / **WA PDF** row buttons that call
`sendWhatsApp` / `sendWhatsAppPDF` and reach the customer or supplier
immediately, with no review step. Receipts have **no system PDF and no
WhatsApp send at all**. And for a PDF send the owner approves blind:
the card shows only the text summary, never the actual PDF file that
will leave on WhatsApp.

The owner asked explicitly:

> «ملحوظة عايز اراجع ملف الـpdf قبل ما اوافق عليه ويتبعه للعميل»

so a pending PDF send must let the owner **inspect the exact PDF bytes
that Approve will send**, from inside the approval card, before the
decision.

## Decisions (user-confirmed, brainstorming 2026-12-27)

1. **One gate, four document types** — quotation, invoice, receipt and
   purchase order all go through the same `pending → Approve / Edit /
   Reject` gate. **Extend** the existing `wa_quotation_sends` collection
   and `/api/wa-quotation-sends` route with a `docType` field (default
   `quotation`) instead of migrating to a new collection: the live
   pending row `my5azq00_7cw9` stays valid, the Phase 6 API contract
   and its tests keep passing, and there is one queue/card/SSE path.
   The legacy field name `quotationId` is retained for backward
   compatibility and holds the referenced document id for every
   `docType` (`docId` is accepted as an input alias on `POST /`).
2. **Text and PDF for every type** — `sendType: 'text' | 'pdf'`; text
   is a medium Arabic summary, PDF is the server-generated file from
   `/api/pdf/<kind>/<id>` (never the HTML print template).
3. **Receipt gets a real server PDF** — `buildReceiptPDF(rec)` in
   `server/lib/pdfgen.js` + `GET /api/pdf/receipt/:id`, mirroring the
   fields of `public/print/Cash-Receipt.html`: receipt no., date,
   received from, phone, email, amount, payment method, description,
   signature, TAX ID.
4. **PDF review before approval is mandatory** — every pending row with
   `sendType === 'pdf'` exposes a **Review PDF** action that fetches
   `/api/pdf/<kind>/<id>` with the auth header and shows the bytes in an
   in-app overlay (`iframe` + **Open in new tab** + **Close**). Preview
   and Approve both go through the same shared builder
   (`server/lib/doc-pdf.js`) on the same stored record, so what the
   owner reviews is what gets sent. Text rows keep the message preview;
   PDF rows show **both** the caption preview and **Review PDF**.
5. **Every manual entry point is gated** — invoice row WA / WA PDF, PO
   row WA / WA PDF, receipt row (new) WA / WA PDF, receipt modal (new)
   Send WhatsApp / Send PDF, quotation modal new Send PDF, quotation
   mobile done sheet new Send PDF. Quotation text paths stay as they
   are (already gated in Phase 6).
6. **AI agent auto-queues after `add_invoice` and `add_receipt`** —
   exactly like `add_quotation`: when `ctx.jid` is present, a pending
   row is created in try/catch (a queue failure never blocks the save)
   and returned to the caller as `quotationSend` (field name retained;
   the row now carries `docType`).
7. **Prompt honesty** — the assistant must tell the customer the
   invoice/receipt is ready and will be sent after management approval,
   and must **never** claim it was already sent.
8. **Card stays one card** — `#wa-qs-card` retitled **Document sends**,
   each row gains a doc-type chip, the badge counts all pending rows,
   same Approve / Edit / Reject / Retry / Open chat / Recent list.
9. **No new CSS** — reuse `.wa-appt-row` / `.wa-appt-chip`; the PDF
   review overlay uses inline styles and the existing `--z-float` token.
   `style.css` pin stays `20261221a`.
10. **Cache pins** — `20261227a` for `i18n.js`, `main.js`,
    `quotations.js`, `receipts.js`, `purchase_orders.js`,
    `whatsapp.js`.

## Architecture

```
quotation / invoice / receipt / PO  (row, modal, done sheet)
        │  docProposeSend(docType, id, 'text'|'pdf')
        ▼
POST /api/wa-quotation-sends { docType, quotationId, sendType, phone }
        │
        ▼
wa_quotation_sends (pending, docType) ──► SSE { quotationSend: { … , docType } }
        ▲                                         │
agent add_quotation / add_invoice / add_receipt   ▼
  (ctx.jid)                              WhatsApp section card
                                    Review PDF │ Approve │ Edit │ Reject
                                         │
                        GET /api/pdf/<kind>/<id>   (preview, same bytes)
                                         │
                              approve → waLocal.sendDocument(buildDocPDF)
                                        waLocal.sendText(messageText)
                                         │
                               sent:true │ sent:false → Retry
```

| Layer | File | Change |
|---|---|---|
| PDF registry (new) | `server/lib/doc-pdf.js` | `DOCS` map (`quotation` / `invoice` / `receipt` / `purchase-order` → collection, builder, filename parts), `docTypeOf`, `buildDocPDF`, `docPdfFilename`; pure (no `db` require) |
| PDF builder | `server/lib/pdfgen.js` | `buildReceiptPDF(rec)`; optional `termsTitle` in `genPDF` (default unchanged) |
| PDF routes | `server/routes/pdf.js` | new `GET /api/pdf/receipt/:id`; invoice/quotation/PO routes refactored onto `doc-pdf` (same bytes + filenames as before) |
| Gate route | `server/routes/wa-quotation-sends.js` | `docType` registry lookup, per-type summaries, per-type PDF send via `doc-pdf`, `docType` in SSE + GET, `docId` input alias |
| Agent | `server/routes/ai-agent.js` | `add_invoice` / `add_receipt` chain `createPending({ docType, quotationId, jid })` when `ctx.jid` |
| Assistant | `server/lib/wa-ai.js` | DOCUMENTS prompt line (holding wording for invoice/receipt, never claim sent) |
| UI — gate card | `public/js/modules/whatsapp.js` | doc-type chip, generic labels, **Review PDF** action + overlay (`waQsReviewPDF` / `waQsPdfClose`), SSE unchanged key |
| UI — shared queue | `public/js/main.js` | `docProposeSend(docType, id, sendType)`; invoice rows + new receipt rows call it |
| UI — quotations | `public/js/modules/quotations.js` | `qProposeSend` delegates to `docProposeSend`; new `qSendWhatsAppPDF`; done sheet new `qDoneWhatsAppPDF` |
| UI — receipts | `public/js/modules/receipts.js` | modal new `recSendWhatsApp` / `recSendWhatsAppPDF` |
| UI — purchase orders | `public/js/modules/purchase_orders.js` | row WA / WA PDF call `docProposeSend('purchase-order', …)` |
| i18n | `public/js/i18n.js` | Arabic for every new English string (old keys kept) |
| Pins | `public/index.html` | `i18n.js`, `main.js`, `quotations.js`, `receipts.js`, `purchase_orders.js`, `whatsapp.js` → `?v=20261227a` |
| Tests | `tests/wa-document-send.test.js` (new) + updates in `wa-quotation-send`, `wa-section-send`, `q-done-sheet`, `tax-id-documents`, `doc-pdf`, pin files |

### Data model — `wa_quotation_sends` (unchanged collection, one new field)

```js
{
  id: '1735…_ab12',
  docType: 'quotation' | 'invoice' | 'receipt' | 'purchase-order', // missing on legacy rows = 'quotation'
  status: 'pending' | 'approved' | 'rejected',
  sendType: 'text' | 'pdf',
  quotationId: '<id in the docType collection>',   // legacy name, holds the document id for every docType
  jid: '2010…@s.whatsapp.net',
  phone: '2010…',
  customerName: '<quotation.client | invoice.client | receipt.from | po.supplier>',
  messageText: '<Arabic summary or owner-edited text; also the PDF caption>',
  created: '<ISO>', updated: '<ISO>',
  decidedAt: '<ISO>', decidedBy: '<username>',
  sent: null | true | false,
  ownerNote: '<reject note, optional>'
}
```

- `GET /` returns each row with `docType` defaulted to `'quotation'` when
  absent (read-time only — stored legacy rows are not rewritten).
- The collection stays out of the generic `/api/db` write allow-list;
  permission mapping stays `wa_quotation_sends: 'whatsapp'`.
- Duplicate guard key becomes `(docType, quotationId, sendType)` with a
  `pending` row or an `approved` row with `sent === false` → 409
  `DUPLICATE` (legacy rows without `docType` count as `quotation`).

### Shared PDF registry — `server/lib/doc-pdf.js`

One source of truth so the preview route and the WhatsApp send can never
diverge (same builder, same filename, same bytes):

```js
const DOCS = {
  quotation:        { collection: 'quotations',      build: buildQuotationPDF,      name: q => q.client,   fallback: 'Client',   prefix: 'QUO' },
  invoice:          { collection: 'invoices',        build: buildInvoicePDF,        name: i => i.client,   fallback: 'Client',   prefix: 'INV' },
  receipt:          { collection: 'receipts',        build: buildReceiptPDF,        name: r => r.from,     fallback: 'Client',   prefix: 'REC' },
  'purchase-order': { collection: 'purchase_orders', build: buildPurchaseOrderPDF,  name: p => p.supplier, fallback: 'Supplier', prefix: 'PO' }
};
docTypeOf(v)              // known type or 'quotation' (legacy default)
buildDocPDF(docType, rec) // DOCS[docType].build(rec)
docPdfFilename(docType, rec)
// `${sanitize(name)}_${prefix}-${sanitize(id)}_${date without - and /}.pdf`
// quotation → Client_QUO-123_20261227.pdf
// invoice   → Client_INV-123_20261227.pdf
// receipt   → Client_REC-26041_27122026.pdf
// PO        → Supplier_PO-123_20261227.pdf
```

`routes/pdf.js` keeps its four explicit routes (so log types, 404
messages and filenames stay identical) but every one of them calls
`buildDocPDF` + `docPdfFilename`. `wa-quotation-sends.js` `_send` uses
the same two functions for `sendType === 'pdf'`. **Preview == send** is
therefore structural, not a convention.

### Receipt PDF — `buildReceiptPDF(rec)`

`genPDF` gains one optional, backward-compatible key: `termsTitle`
(default `'Terms & Conditions:'`; nothing else changes).

```js
buildReceiptPDF(rec) => genPDF({
  title: 'CASH RECEIPT',
  meta: {
    'Receipt No': rec.id || '',
    'Date': rec.date || '',
    'Received From': rec.from || '',
    'Phone': rec.phone || '',
    'Email': rec.email || '',
    'Payment Method': rec.method || ''
  },
  cols: [], colWidths: [], items: [],          // no items table on a receipt
  totals: [['Total Amount', amountFormatted]], // numeric strings formatted, raw otherwise
  termsTitle: 'Description',
  terms: [rec.desc || '—']
})
```

- The company header, `TAX ID: 623-715-449` line and the
  `Authorized Signature` block come from `genPDF` exactly like the other
  four documents.
- Arabic fields (`from`, `desc`) trigger the embedded Arabic font via
  the existing `hasArabic` detection.
- Logo / stamp images are **not** embedded — no server PDF embeds
  images (same as invoice / quotation / PO / dispatch note).

### Summaries — `buildSummary` (quotation, unchanged) + per-type builders

`buildSummary(q)` stays byte-for-byte as in Phase 6 (its vm-sliced unit
test keeps passing). New `buildSummaryFor(docType, rec)` dispatches:

**Invoice** (`buildInvoiceSummary(inv)`):
```
أهلاً {client} 👋
فاتورة #{id}
• {desc} × {qty} — {price} EGP        ← up to 10 items, overflow: • و{N} أصناف أخرى
الإجمالي: {total} EGP
المدفوع: {paid} EGP                   ← only when _paid > 0
المتبقي: {balance} EGP                ← only when _paid > 0
— OPTECH IT Solutions
الرقم الضريبي: 623-715-449
```
`total` prefers `inv.total`, falls back to the items sum.

**Receipt** (`buildReceiptSummary(rec)`):
```
أهلاً {from} 👋
إيصال استلام #{id}
المبلغ: {amount} EGP
طريقة الدفع: {method}                 ← only when set
عن: {desc}                            ← only when set
التاريخ: {date}                       ← only when set
— OPTECH IT Solutions
الرقم الضريبي: 623-715-449
```

**Purchase order** (`buildPurchaseOrderSummary(po)`):
```
أهلاً {supplier} 👋
أمر توريد #{id}
• {desc} × {qty} — {priceEGP} EGP     ← up to 10 items, overflow line
الإجمالي: {totalCostEGP} EGP
تاريخ التسليم: {deliveryDate}         ← only when set
— OPTECH IT Solutions
الرقم الضريبي: 623-715-449
```
`total` prefers `po.totalCostEGP`, falls back to the items sum.

All numbers use `toLocaleString('en-US', { maximumFractionDigits: 2 })`
for deterministic tests; items with an empty `desc` are skipped before
the 10-item cap. `buildSummaryFor` is exported on the router alongside
`buildSummary` and `createPending`.

### Endpoints (paths and auth unchanged)

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/` | `{ ok, pending, decided }`; every row carries `docType` (default `quotation`) |
| `POST` | `/` | body `{ docType?, quotationId \| docId, sendType?, jid?, phone?, messageText? }`; validates the document against `DOCS[docType].collection`; phone from `body.phone` → `rec.phone` → `rec.supplierPhone`; `customerName` from `rec.client \|\| rec.from \|\| rec.supplier`; default `messageText` = `buildSummaryFor(docType, rec)`; duplicate guard on `(docType, quotationId, sendType)`; returns `{ ok, send }` |
| `POST` | `/:id/approve` | pending only; decision committed first; `text` → `waLocal.sendText(jid, messageText)`; `pdf` → `docPdfFilename` + `buildDocPDF` → base64 → `waLocal.sendDocument(jid, doc, messageText)`; sets `sent`; returns `{ ok, send, sent }` |
| `POST` | `/:id/reject` | pending only; optional note ≤ 500; sends nothing |
| `PUT` | `/:id` | pending only; editable `sendType`, `phone`, `jid`, `messageText` (never `docType` / `quotationId`) |
| `POST` | `/:id/retry` | `approved && sent === false` only |
| `DELETE` | `/:id` | pending or rejected only; approved → 409 |

SSE event (same key, new field):
```js
waLocal.emitChat({ quotationSend: { id, docType, status, sendType, quotationId, sent, customerName } });
```

### PDF review before approval (frontend)

- Pending rows render, in order: doc-type chip, Text/PDF chip, customer,
  `#docId · phone`, then **Review PDF** (only when `sendType === 'pdf'`),
  **Approve**, **Edit**, **Reject**, **Message preview**.
- `waQsReviewPDF(id)`:
  1. finds the pending row in `_waQs.pending`;
  2. `fetch('/api/pdf/' + kind + '/' + encodeURIComponent(docId), { headers: { 'x-auth-token': DbClient.getToken() } })` — same auth header the download helper uses, **no token in a URL**;
  3. non-OK → toast `Document not found — it may have been deleted` (404) or `Failed to load the PDF`;
  4. `blob()` → `URL.createObjectURL` → overlay `#wa-qs-pdf-overlay` (inline styles, `z-index: var(--z-float,13500)`) with the filename from `Content-Disposition`, **Open in new tab** (`<a target="_blank" rel="noopener">`), **Close**, and an `<iframe>` showing the PDF;
  5. `waQsPdfClose()` removes the overlay and revokes the object URL (backdrop click also closes).
- Edit → `sendType` select switched to `pdf` re-renders the row with
  **Review PDF**, so the owner can review before approving the switched
  send.
- The preview is the **server PDF** — never `print/*.html`; nothing is
  cached client-side, so a record edited between propose and approve is
  reviewed in its latest state.

### Converted entry points

| Where | Before | After |
|---|---|---|
| Invoice table row WA icon | `sendWhatsApp(phone,'Invoice',id)` direct | `docProposeSend('invoice', id, 'text')` |
| Invoice table row **WA PDF** | `sendWhatsAppPDF(phone,'Invoice',id)` direct | `docProposeSend('invoice', id, 'pdf')` |
| PO table row WA icon | `sendWhatsApp(phone,'PO',id)` direct | `docProposeSend('purchase-order', id, 'text')` |
| PO table row **WA PDF** | `sendWhatsAppPDF(phone,'PO',id)` direct | `docProposeSend('purchase-order', id, 'pdf')` |
| Receipt table row (new buttons) | — | `docProposeSend('receipt', id, 'text' \| 'pdf')` |
| Receipt modal (new buttons) | — | `recSendWhatsApp(btn)` / `recSendWhatsAppPDF(btn)` → save then `docProposeSend('receipt', rec.id, …)` |
| Quotation modal | `qSendWhatsApp(btn)` queues text | + new **Send PDF via WhatsApp** button (reuses the existing translated key) → `qSendWhatsAppPDF(btn)` → save then `qProposeSend(rec.id, 'pdf')` |
| Quotation mobile done sheet | `qDoneWhatsApp()` queues text | + new **Send PDF via WhatsApp** button → `qDoneWhatsAppPDF()` → close then `qProposeSend(qDoneId, 'pdf')` |
| Quotation rows / text paths | already gated | unchanged |

`sendWhatsApp` / `sendWhatsAppPDF` in `main.js` stay (CRM contacts /
leads greeting in `customers.js` still uses them) but no document table
calls them any more.

`docProposeSend(docType, id, sendType)` (global, `main.js`):
- resolves the record from `db[collection]` and the phone
  (`phone` for quotation/invoice/receipt, `supplierPhone` for PO);
- no phone → `No phone number for this client — add it first`;
- `POST /api/wa-quotation-sends { docType, quotationId, sendType, phone }`;
- ok → `Document send queued for owner approval` + `waQsLoad()`;
- `DUPLICATE` → `This document send is already waiting for approval`;
- otherwise → server error or `Could not queue the document send`.

`qProposeSend(id, sendType)` becomes a thin quotation wrapper:
`return docProposeSend('quotation', id, sendType);`.

### Agent wiring

- `add_invoice` — after `db.write()`, when `ctx && ctx.jid`:
  `quotationSends.createPending({ docType: 'invoice', quotationId: record.id, jid: ctx.jid })`
  in try/catch; returns `{ ok, record, summary, quotationSend }`.
- `add_receipt` — same with `docType: 'receipt'`; return chain switches
  from `db.write().then(() => …)` to `db.write().then(async () => …)`.
- `/api/wa-ai/apply` already forwards `result.quotationSend` and `jid`;
  no shape change (row now carries `docType`).
- `wa-ai.js` prompt: new `DOCUMENTS:` line — after `add_invoice` /
  `add_receipt`, reply that the document is ready and will be sent after
  management approval (`الفاتورة جاهزة — هنبعتهالك حالاً بعد موافقة الإدارة 👍`
  / `الإيصال جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍`), and NEVER
  tell the customer it was already sent.
- `propose_quotation_send` stays quotation-only (unchanged).

### i18n (new English strings → `_LANG_AR`)

`Document sends`, `Quotations, invoices, receipts and purchase orders waiting for your approval before they reach the customer`, `No pending document sends`, `No recent document sends`, `Purchase order`, `Review PDF`, `PDF preview`, `Open in new tab`, `Document not found — it may have been deleted`, `Failed to load the PDF`, `Document send queued for owner approval`, `This document send is already waiting for approval`, `Could not queue the document send`, `Document send approved`, `Document send rejected`, `Document send updated`, `Could not update the document send`.

Existing keys reused (already translated): `Quotation`, `Invoice`, `Receipt`,
`Text`, `PDF`, `Send PDF via WhatsApp`, `Approve`,
`Edit`, `Reject`, `Message preview`, `Hide message`, `Retry sending`,
`Open chat`, `Pending`, `Recent`, `Sent`, `Not sent`, `Rejected`,
`Save`, `Cancel`, `Close`, `Send via WhatsApp`, `Send PDF via WhatsApp`,
`WA PDF`, `Send WhatsApp`, `Send to Customer`, `No phone number for
this client — add it first`, `Confirm reject`, `Reject reason
(optional)`, `Client phone number`, `Quotation sends` (kept for
back-compat tests). Old Phase 6 strings stay in the dictionary.

### Cache-bust pins

`20261227a` for `public/js/i18n.js`, `public/js/main.js`,
`public/js/modules/quotations.js`, `public/js/modules/receipts.js`,
`public/js/modules/purchase_orders.js`,
`public/js/modules/whatsapp.js`. `public/css/style.css` stays
`20261221a` (no CSS added). All cross-suite pin assertions move in the
same commit.

## Edge cases (accepted limits)

- **Legacy rows without `docType`** — treated as `quotation` everywhere
  (list, duplicate guard, send). Live row `my5azq00_7cw9` keeps working.
- **Document deleted between propose and approve** — a PDF send fails
  cleanly (`sent: false`, Retry available); a text send still uses the
  stored `messageText`; Review PDF shows the "document not found" toast.
- **Preview vs approve bytes** — both call `buildDocPDF` on the same
  stored record. Invoice / quotation builders stamp *today's* date, so
  a preview taken before midnight and an approval after midnight can
  differ only in that generated date line; within a session they are
  byte-identical.
- **WhatsApp disconnected on approve** — decision committed first; row
  stays `approved` + `sent: false`; Retry re-attempts.
- **Duplicate clicks** — one pending (or failed) row per
  `(docType, quotationId, sendType)`; different `sendType` rows are
  independent; the UI maps `DUPLICATE` to an info toast.
- **Receipt amount** — stored as a free-text string; the summary and
  PDF format it as a number when numeric and echo it verbatim otherwise.
- **PO recipient** — a purchase order goes to a **supplier**; the
  summary greets the supplier and the phone is `supplierPhone`.
- **Owner edits the message** — the edited `messageText` is sent and is
  the PDF caption; the PDF itself is always rebuilt from the stored
  document.
- **PDF preview on mobile browsers that refuse inline PDFs** — the
  overlay offers **Open in new tab**, which hands the blob URL to the
  native viewer.

## Testing (TDD)

New `tests/wa-document-send.test.js`, plus updates in existing suites:

1. **PDF unit** — `buildReceiptPDF` emits `%PDF`, `CASH RECEIPT`,
   receipt fields, TAX ID, Arabic font when `from`/`desc` is Arabic;
   `genPDF` `termsTitle` default unchanged (`Terms & Conditions:` still
   drawn for existing docs).
2. **Registry unit** — `docTypeOf`, `docPdfFilename` for all four types
   (INV / QUO / REC / PO prefixes, sanitisation), `buildDocPDF`
   dispatches; `routes/pdf.js` and `routes/wa-quotation-sends.js` both
   require `../lib/doc-pdf` (preview == send structurally).
3. **Receipt PDF route** — `GET /api/pdf/receipt/:id` 401 without token,
   404 missing, 200 `application/pdf` + `attachment; filename="…REC-…pdf"`
   for a seeded receipt (`doc-pdf.test.js`).
4. **Gate integration** — seeded invoice / receipt / PO: POST pending
   with `docType` (and `docId` alias), Arabic summary per type, TAX ID,
   `customerName` per type (`client` / `from` / `supplier`), phone from
   `supplierPhone` for PO; duplicate guard per `(docType, docId,
   sendType)`; different `sendType` allowed; missing doc → 404; no
   phone → 400 `NO_PHONE`; approve without WhatsApp → `approved` +
   `sent:false`; retry pending → 409; reject stores note, sends nothing;
   legacy row without `docType` listed as `quotation`; unknown/missing
   `docType` defaults to `quotation`.
5. **Agent chains** — `/api/wa-ai/apply` `add_invoice` with `jid`
   returns `quotationSend.docType === 'invoice'` pending; `add_receipt`
   with `jid` → `docType === 'receipt'`; without `jid` → no pending row;
   prompt carries the invoice/receipt holding wording and the
   never-sent guard.
6. **Frontend source** — `docProposeSend` posts to the gated route,
   checks phone, maps `DUPLICATE`; invoice rows, PO rows, receipt rows
   and receipt modal call `docProposeSend`; quotation modal/done sheet
   expose the PDF send path; `sendWhatsApp` / `sendWhatsAppPDF` are not
   called by any document table; card has doc-type chip, **Review PDF**
   only for `sendType === 'pdf'`, `waQsReviewPDF` fetches
   `/api/pdf/<kind>/<docId>` with `x-auth-token` (never a token in the
   URL), overlay has iframe + Open in new tab + Close; no `setInterval`
   in `whatsapp.js`.
7. **i18n** — every new English string has an Arabic translation
   different from the key.
8. **Pins** — `index.html` carries `?v=20261227a` on the six changed
   scripts; `style.css` stays `20261221a`; all cross-suite pin
   assertions updated.
9. **Updated Phase 6 / section-send / done-sheet expectations** —
   invoice and PO rows now queue instead of sending directly;
   `qProposeSend` delegates to `docProposeSend`; done sheet gains the
   PDF-send button; `tax-id-documents` includes `buildReceiptPDF`.

## Out of scope

- A new route/collection name or migrating `wa_quotation_sends` data
  (deliberately kept — live pending row + Phase 6 contract).
- Agent-initiated resend proposals for invoice / receipt / PO (only
  automatic queuing after `add_invoice` / `add_receipt`).
- Gating CRM customer/lead greetings, campaigns or product shares.
- Editing the document itself from the approval card (Edit edits the
  send: type, phone, message).
- Reject learning / prompt decisions block for document sends.
- Embedding logo / stamp images into server PDFs.
- New CSS, dark-mode variants beyond inherited `.wa-appt-*` styles.
- WooCommerce, legacy `public/js/app.js`, print templates — untouched.
- `data/optech.json` never edited by hand; `data/wa_*` untouched; live
  smoke tests GET-only; live `wa_ai_config.mode` stays `suggest`.
