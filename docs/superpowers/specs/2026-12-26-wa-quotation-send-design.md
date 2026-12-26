# Design: Quotation send gate — owner approval before any quotation reaches the customer (Phase 6) — 2026-12-26

**Status:** approved by user 2026-12-26 (all 8 design questions answered)
**Scope:** one new server route (`server/routes/wa-quotation-sends.js`),
one new collection (`wa_quotation_sends`), agent wiring
(`server/routes/ai-agent.js`, `server/lib/wa-ai.js`), one WhatsApp card
+ SSE event (`public/js/modules/whatsapp.js`), the four existing
quotation send entry points redirected (`public/js/modules/quotations.js`,
`public/js/main.js`), new i18n keys, cache-pin bump to `20261226b`, tests.

## Problem

The AI agent can create a quotation (`add_quotation`) and the owner can
click "Send via WhatsApp" from the quotation modal, the mobile done
sheet, or a table row (text or PDF) — and the message goes out to the
customer immediately, with no review step. A wrong price, a missing
item, a wrong phone or a premature send is irreversible on WhatsApp.
Appointments (Phase 3) already proved the "agent proposes, owner
decides" card pattern; quotations need the same gate around the send
itself.

## Decisions (user-confirmed, brainstorming 2026-12-26)

1. **Direction / gate** — a **send-to-customer gate on quotations**:
   nothing leaves for a customer until the owner approves the send.
2. **Delivery** — an **Arabic text summary by default**, with a **PDF as
   a second pending type** (`sendType: 'text' | 'pdf'`). **All four**
   existing send entry points go through the gate, including the WA PDF
   button.
3. **Pending creators — both** — the agent auto-proposes a pending send
   after a successful `add_quotation`, and a manual **Send to Customer**
   button is always available (table row, modal, mobile done sheet).
4. **Message content** — medium Arabic summary: greeting + up to 10
   items (+ `وN أصناف أخرى` when there are more) + total + validUntil
   (when set) + company signature + TAX ID (`الرقم الضريبي: 623-715-449`).
5. **Card actions** — **Approve / Edit / Reject**, mirroring the
   appointments card. Reject sends nothing to the customer and takes an
   optional owner note.
6. **Send timing** — Approve → immediate send attempt; Edit works
   before the decision; a failed send keeps the row `approved` with
   `sent: false` and shows a **Retry** button.
7. **Agent auto-propose** — chained server-side after `add_quotation`
   succeeds, using the WhatsApp chat `jid` (the model never knows the
   quotation id at draft time). In suggest mode the chain runs in
   `/api/wa-ai/apply` (the frontend sends the open chat's `jid`); in
   auto mode `wa-ai.js` passes the chat `jid` to the same executor. A
   `propose_quotation_send` tool is also offered so the agent can
   request a resend by quotation id — both paths share one
   `createPending` helper.
8. **Reject learning — none** — rejecting a send just cancels that
   pending row; the agent may propose again for a new quotation or a
   later customer request. No prompt "owner decisions" block change.

## Architecture

```
quotation modal / done sheet / table row
        │  qProposeSend(id, 'text'|'pdf')
        ▼
POST /api/wa-quotation-sends ──► wa_quotation_sends (pending)
        ▲                               │ SSE { quotationSend }
agent add_quotation (jid) ──────────────┤
  or propose_quotation_send             ▼
                                WhatsApp section card
                          Approve │ Edit │ Reject
                                │
                     approve → sendText / sendDocument(pdf)
                                │
                    sent:true  │  sent:false → Retry
```

| Layer | File | Change |
|---|---|---|
| Route | `server/routes/wa-quotation-sends.js` (new) | `GET /`, `POST /`, `POST /:id/approve`, `POST /:id/reject`, `PUT /:id`, `POST /:id/retry`, `DELETE /:id`; `buildSummary(q)`; `createPending(input)` |
| Mount | `server/index.js` | `app.use('/api/wa-quotation-sends', …)` next to `/api/wa-appointments` |
| RBAC | `server/lib/collection-perms.js` | `wa_quotation_sends: 'whatsapp'` |
| Agent | `server/routes/ai-agent.js` | `propose_quotation_send` tool def + case; `executeTool(tool, params, user, ctx)`; `add_quotation` chains `createPending` when `ctx.jid`; `/api/wa-ai/apply` forwards `jid` and returns `quotationSend` |
| Assistant | `server/lib/wa-ai.js` | QUOTATIONS prompt line (holding wording, never claim sent); `autoReply` passes `{ jid }` to `exec` |
| UI | `public/js/modules/whatsapp.js` | Quotation-sends card + actions + SSE handler + `waAiApply` forwards `jid` |
| UI | `public/js/modules/quotations.js` | `qProposeSend(id, sendType)`; `qSendWhatsApp` and `qDoneWhatsApp` queue instead of sending |
| UI | `public/js/main.js` | Quotation row WA / WA PDF buttons call `qProposeSend`; WA button titled **Send to Customer** |
| i18n | `public/js/i18n.js` | Arabic for every new English string |
| Pins | `public/index.html` | `i18n.js`, `main.js`, `quotations.js`, `whatsapp.js` → `?v=20261226b`; `style.css` stays `20261221a` (classes reused) |
| Tests | `tests/wa-quotation-send.test.js` (new) + `tests/q-done-sheet.test.js` + pin assertions | new coverage + updated pin/gated expectations |

### Data model — `wa_quotation_sends` (own collection, like `wa_appointments`)

```js
{
  id: '1735…_ab12',
  status: 'pending' | 'approved' | 'rejected',
  sendType: 'text' | 'pdf',
  quotationId: '<quotations.id>',
  jid: '2010…@s.whatsapp.net',
  phone: '2010…',
  customerName: '<quotation.client>',
  messageText: '<Arabic summary or owner-edited text>',
  created: '<ISO>', updated: '<ISO>',
  decidedAt: '<ISO>', decidedBy: '<username>',
  sent: null | true | false,
  ownerNote: '<reject note, optional>'
}
```

The collection is **not** added to `COLLECTIONS` in
`server/routes/data.js` — like `wa_appointments`, it is only reachable
through its dedicated, WhatsApp-permission-gated route (the generic
`POST /api/db/:col` would otherwise let a client insert an already
`approved` row and bypass the gate). `GET /api/db` still returns it in
the full snapshot via `db.all()`.

### Message builder — `buildSummary(q)`

```
أهلاً {client} 👋
عرض السعر #{id}
• {desc} × {qty} — {price} EGP      ← up to 10 items
• و{N} أصناف أخرى                    ← only when items.length > 10
الإجمالي: {total} EGP
العرض ساري حتى: {validUntil}         ← only when set
— OPTECH IT Solutions
الرقم الضريبي: 623-715-449
```

Numbers use `toLocaleString('en-US', { maximumFractionDigits: 2 })` so
the text is deterministic in tests. `total` prefers `q.total`, falling
back to the sum of `qty × price`. Items with an empty `desc` are
skipped before the 10-item cap.

### Endpoints (all `requireAuth` + `requireModule('whatsapp')`)

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/` | `{ ok, pending, decided }` — pending oldest-first; decided newest-first, cap 20 |
| `POST` | `/` | body `{ quotationId, sendType?, jid?, phone?, messageText? }`; validates quotation + phone; `sendType` default `text`; duplicate guard (same quotationId + sendType with a `pending` row or an `approved` row with `sent === false`) → **409 `DUPLICATE`**; builds `buildSummary(q)` when no `messageText`; emits SSE; returns `{ ok, send }` |
| `POST` | `/:id/approve` | pending only (else 409 `DECIDED`); commits decision first, then sends (`text` → `waLocal.sendText`; `pdf` → `buildQuotationPDF` → base64 → `waLocal.sendDocument(jid, doc, messageText)` with filename `${client}_QUO-${num}_${date}.pdf`); sets `sent: true/false`; persists; emits SSE; returns `{ ok, send, sent: send.sent !== false }` |
| `POST` | `/:id/reject` | pending only; stores trimmed `ownerNote` (≤500); **sends nothing**; persists; emits SSE; returns `{ ok, send }` |
| `PUT` | `/:id` | pending only (else 409 `DECIDED`); editable: `sendType`, `phone`, `jid`, `messageText`; a phone change re-derives the jid unless a jid is given; persists; emits SSE; returns `{ ok, send }` |
| `POST` | `/:id/retry` | `approved` with `sent === false` only (else 409); retries `_send`; persists; emits SSE; returns `{ ok, send, sent: send.sent !== false }` |
| `DELETE` | `/:id` | pending or rejected only; approved → 409 (`approved sends are history`); emits SSE `{ status: 'deleted' }` |

Errors mirror `wa-appointments.js`: `{ ok: false, error, code }` with
404 (`NOT_FOUND`), 409 (`DECIDED` / `DUPLICATE`), 400 otherwise.

SSE event shape (rides the existing chat stream like `appointment`):

```js
waLocal.emitChat({ quotationSend: { id, status, sendType, quotationId, sent, customerName } });
```

### Agent wiring

1. **`add_quotation` chain** — `executeTool(tool, params, user, ctx)`;
   after the quotation write succeeds, if `ctx && ctx.jid` call
   `createPending({ quotationId: record.id, jid: ctx.jid })` inside
   try/catch (a duplicate or a phone-less quotation never blocks the
   save) and return `quotationSend` alongside `record`.
2. **`/api/wa-ai/apply`** — reads `req.body.jid` (or `params.jid`),
   passes `{ jid }` as `ctx`, returns `quotationSend` in the JSON.
   `waAiApply` in `whatsapp.js` sends `_waInbox.jid` and, when
   `r.quotationSend` comes back, toasts the "queued for approval"
   message and reloads the card.
3. **`autoReply`** — `exec(action.tool, action.params, user, { jid })`
   so auto mode chains identically (live mode stays `suggest`).
4. **`propose_quotation_send` tool** — params `quotationId` (required),
   `sendType`, `jid`, `phone`, `messageText`; RBAC via
   `canWriteCollection(user, 'wa_quotation_sends')` (mapped to
   `whatsapp`); delegates to `createPending`; never sends.
5. **Prompt line** (`wa-ai.js`) — when the agent creates a quotation it
   replies with the holding wording `عرض السعر جاهز — هنبعتهولك حالاً
   بعد موافقة الإدارة 👍` and **NEVER** tells the customer it was
   already sent; resend requests use `propose_quotation_send`.

### Frontend

- **WhatsApp section card** `#wa-qs-card` (after `#wa-appt-card`),
  reusing `.wa-appt-row` / `.wa-appt-chip` (no CSS change). Pending rows
  show a Text/PDF chip, customer, `#quotationId · phone`, Approve / Edit
  / Reject, and a collapsible message preview. Edit reveals a send-type
  select, phone input and message textarea. Reject reveals an optional
  note. The **Recent** list shows Rejected / Sent / Not sent chips, a
  **Retry sending** button when `approved && sent === false`, and
  **Open chat**. Badge counts pending rows.
- **SSE** — `_waInboxEvent` checks `if (d && d.quotationSend)` next to
  `d.appointment` and calls `waQsLoad()`.
- **Four gated entry points**:
  1. modal `qSendWhatsApp` → saves (`_pushQuotation`) then `qProposeSend(rec.id, 'text')`;
  2. mobile done sheet `qDoneWhatsApp` → `qProposeSend(qDoneId, 'text')`;
  3. table row WA button (title **Send to Customer**) → `qProposeSend(q.id, 'text')`;
  4. table row WA PDF button → `qProposeSend(q.id, 'pdf')`.
  `sendWhatsApp` / `sendWhatsAppPDF` in `main.js` are **untouched** so
  invoices, POs and CRM contacts keep their existing behaviour.
- `qProposeSend` validates the client phone, POSTs the pending send and
  maps a `DUPLICATE` reply to an informational toast.

### Edge cases (accepted limits)

- **Quotation deleted between propose and approve** — a PDF send fails
  cleanly (`sent: false`, Retry available); a text send still uses the
  stored `messageText`.
- **WhatsApp disconnected on approve** — decision is committed first;
  row stays `approved` + `sent: false`; Retry re-attempts.
- **Duplicate clicks** — one pending (or failed) row per quotation +
  sendType; the frontend surfaces the duplicate as a toast.
- **Owner edits the message** — the edited `messageText` is what gets
  sent (and is the PDF caption), not a regenerated summary.
- **Rejected send** — never reaches the customer; the note stays
  internal; the agent is not taught anything (decision 8).
- **Two different sendTypes** — a text pending and a PDF pending for
  the same quotation are separate rows (different `sendType`).
- **PDF filename** matches `GET /api/pdf/quotation/:id`.

## Testing (TDD)

New `tests/wa-quotation-send.test.js` (baseline **572 → 584**, 12 tests), plus
updated expectations in `tests/q-done-sheet.test.js` and the pin
assertion files:

1. **Route source** — mounted, `requireAuth`, `requireModule('whatsapp')`,
   no `setInterval`; permission mapping `wa_quotation_sends: 'whatsapp'`.
2. **Summary unit** — 12 items → first 10 shown + `و2 أصناف أخرى`,
   greeting, total, validUntil, signature, TAX ID; empty items/validUntil
   handled.
3. **Agent source** — `propose_quotation_send` def + case, RBAC,
   `add_quotation` chain on `ctx.jid`, `/apply` forwards `jid`, prompt
   holding line + never-sent guard, `autoReply` passes `{ jid }`.
4. **Integration — manual lifecycle** — create quotation → POST pending →
   GET pending → approve (no live WhatsApp → `sent: false`, status stays
   `approved`) → retry → 409 on retry of a pending row.
5. **Integration — guards** — duplicate pending → 409 `DUPLICATE`; PUT
   edit before send (sendType/phone/messageText) → applied, phone change
   re-derives jid; PUT after decision → 409; reject stores note and sends
   nothing (`sent` stays `null`); 404s; DELETE pending ok, approved 409.
6. **Integration — agent chain** — `/api/wa-ai/apply` `add_quotation`
   with `jid` returns `quotationSend` pending and the list shows it;
   `propose_quotation_send` creates a pending row and rejects a bad
   quotation id.
7. **Frontend source** — card markup, `waQsLoad` in `renderWhatsApp`,
   SSE branch for `quotationSend`, all four entry points route through
   `qProposeSend`, `qSendWhatsApp` no longer contains
   `web.whatsapp.com`, i18n keys all present, `whatsapp.js` has no
   `setInterval`.
8. **Pins** — `index.html` has `?v=20261226b` on `i18n.js`, `main.js`,
   `quotations.js`, `whatsapp.js`; `style.css` stays `20261221a`; all
   pin assertions across the suite updated to match.

## Cache-bust pins

`20261226b` for `public/js/i18n.js`, `public/js/main.js`,
`public/js/modules/quotations.js`, `public/js/modules/whatsapp.js`.
`public/css/style.css` stays `20261221a` (no CSS added — the card reuses
`.wa-appt-row` / `.wa-appt-chip`).

## Out of scope

- Gating invoice / PO / CRM / campaign sends (only quotations are gated).
- Sending reminders, scheduled sends, bulk quotation sends.
- Editing the quotation itself from the card (Edit edits the send:
  type, phone, message).
- Reject learning / prompt decisions block for quotation sends.
- New CSS, dark-mode variants beyond the inherited `.wa-appt-*` styles.
- WooCommerce, legacy `public/js/app.js`, print templates — untouched.
- `data/optech.json` never edited by hand; `data/wa_*` untouched; live
  smoke tests GET-only; live `wa_ai_config.mode` stays `suggest`.
