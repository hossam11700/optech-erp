# Design: WhatsApp Appointments — demo/visit/pickup scheduling (Phase 3) — 2026-12-21

**Status:** approved by user 2026-12-21
**Scope:** one new route file, one new collection, one new agent tool,
one prompt line, one management card, one SSE event. No changes to the
certainty gate logic itself, no changes to CRM (the mirror record rides
the existing activities tab), no migrations.

## Problem

The AI agent can answer questions and escalate uncertainty, but it
cannot schedule anything: a customer asking "أعطني معاينة يوم الخميس"
dead-ends — the owner must notice the chat, work out the slot, confirm
with the customer and log it by hand. There is no appointment concept
anywhere in the product (`activities` is a log, not a schedule, and it
is evicted at 100 records).

## Decisions (user-confirmed, brainstorming 2026-12-21)

1. **Pending proposal flow** — the agent gathers details, replies to
   the customer that confirmation follows management approval, creates
   a *pending* appointment, and the owner approves / edits / rejects.
   On approval the agent sends the customer the final confirmation; on
   rejection the owner may attach a reason/alternative that the agent
   forwards (empty note → neutral "pick another time" message). The
   flow stays open for a new slot.
2. **Management = a card in the WhatsApp section** (next to the
   escalations and quick-replies cards). Appointments are stored in
   their own collection (see Approach 1) and mirrored into
   `activities` on approval so they appear in CRM untouched.
3. **Card contents = Pending + Upcoming** — pending rows get
   approve/edit/reject; a compact read-only "upcoming" section shows
   confirmed appointments whose date has not passed. Manual creation
   is out of scope (YAGNI).
4. **Structured fields per kind** — demo: date+time (required) +
   address + product/qty (optional); visit: date+time + address + work
   type (تركيب/صيانة/قياس, optional); pickup: date+time + order ref
   or items + branch (optional); free `notes` on all three. Customer
   name/phone come from the chat automatically.
5. **Architecture = Approach 1** (approved): dedicated
   `wa_appointments` collection + dedicated router + card. Approach 2
   (appointments as `activities` rows) was rejected — `activities` is
   evicted at 100 records (production has 100), its only status is the
   boolean `done`, and Phase-4 fields would scatter across log rows.
   Approach 3 (no records, escalation-style) was rejected in Q1.

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Store | `wa_appointments` (new collection) | Lifecycle + structured fields |
| API | `server/routes/wa-appointments.js` (new) | list / approve / reject / edit / delete + mirror + customer message + SSE emit |
| Mount | `server/index.js` | `app.use('/api/wa-appointments', …)` next to the other WA routers |
| Tool | `server/routes/ai-agent.js` | `propose_appointment` definition + `executeTool` case |
| Prompt | `server/lib/wa-ai.js` | one new instruction line in `buildMessages` |
| Card | `public/js/modules/whatsapp.js` | `#wa-appt-card` markup + `waAppt*` functions + SSE handler |
| Styling | `public/css/style.css` | pending/upcoming row styles (light + dark) |
| i18n | `public/js/i18n.js` | Arabic for every new string |
| CRM | *nothing* | mirror rows render in the existing activities tab |

### Data model — collection `wa_appointments`

```js
{
  id,                 // Date.now()
  status,             // 'pending' | 'approved' | 'rejected'  (server-forced)
  kind,               // 'demo' | 'visit' | 'pickup'
  jid, customerName, phone,
  date, time,         // 'YYYY-MM-DD' , 'HH:MM'
  address, workType,  // visit
  orderRef, items, branch,   // pickup
  product, qty,       // demo
  notes,              // free text, all kinds
  proposal,           // snapshot of the agent's original proposal (Phase 4 basis)
  ownerNote,          // reject reason / alternative from the owner
  sent,               // true|false — did the decision message reach the customer
  decidedAt, decidedBy,
  activityId,         // mirrored activities record (set on approve)
  created, updated
}
```

- `status` is written **only** by the route handlers and the tool
  always inserts `pending` from server code — the model can never pass
  a status. This is the mechanical guarantee of "never book without
  the owner".
- `completed` is deliberately absent: once the date passes the row
  leaves *upcoming* by filter, and the owner ticks the mirror activity
  done in CRM (existing toggle).

### API contract — `/api/wa-appointments`

Same guard pattern as `wa-ai.js`: `router.use(requireAuth)`,
`const requireWa = requireModule('whatsapp')` on every endpoint,
`_apptError` mapping `NOT_FOUND → 404`, `DECIDED → 409`.

| Method | Path | Body | Effect |
|---|---|---|---|
| `GET` | `/` | — | `{ ok, pending, upcoming }` — pending sorted by `created` asc; upcoming = `approved && date >= today` sorted by `date,time` asc, capped at 50 |
| `POST` | `/:id/approve` | — | only from `pending` (else 409) → `status:'approved'`, `decidedAt/decidedBy`, `_syncActivity` creates the mirror, then best-effort `waLocal.sendText` (sets `sent`), then emit |
| `POST` | `/:id/reject` | `{ note? }` | only from `pending` (else 409) → `status:'rejected'`, `ownerNote` (≤500 chars), then best-effort send (note text, or the neutral fallback), then emit |
| `PUT` | `/:id` | partial fields | edits `date/time/address/workType/orderRef/items/branch/product/qty/notes` (status in the body is ignored); if already `approved` the mirror row is updated too; then emit |
| `DELETE` | `/:id` | — | only `pending` or `rejected` (approved → 409: its mirror lives in CRM); removes the row, then emit |

**`_syncActivity(appt)`** (helper inside the new route file — CRM code
is not touched):

- On approve → `store.insert('activities', { id: Date.now(),
  type: 'appointment', category: 'work', desc: '<kindLabel> — <name>
  <date> <time>', date, time, user: req.user.username, done: false,
  appointmentId: appt.id, created })` and the normal 100-record cap
  splice runs (same guard `autoReply` uses).
- On PUT after approve → updates `desc/date/time` of `activityId`.
- On reject → nothing (the row never existed; nothing to remove).

**Customer messages** — fixed Egyptian-Arabic templates (constants in
the route file, *not* model calls: deterministic, zero cost, testable,
no hallucination risk at the decision moment). `{kindLabel}` ∈
`معاينة / زيارة / استلام`.

- approve → `أكّدنا موعدك ✅ — {kindLabel} يوم {date} الساعة {time}.
  هنبقى متواصلين معاك.`
- reject + `ownerNote` → the note verbatim.
- reject without note → `الموعد ده مش متاح عندنا 😔 — اختارنا وقت
  تاني يناسبك ونحجزهولك.`

The decision is committed **before** the send; a send failure logs a
warning and sets `sent:false` (mirrors the escalation `sent` flag) —
the owner still sees the state change with a "failed to send" hint.

**SSE** — every mutation ends with
`waLocal.emitChat({ appointment: { id, status, kind, jid, date, time,
customerName } })` inside try/catch (best-effort, like
`wa-campaign.js`).

### Agent integration

**Tool** in `server/routes/ai-agent.js` (definition entry next to
`add_activity` + `executeTool` case):

- Params: `jid`, `kind`, `date`, `time` (required) + the optional
  structured fields from decision 4.
- Validation: `kind ∈ demo|visit|pickup`, `date` matches
  `YYYY-MM-DD`, `time` matches `HH:MM`, `jid` non-empty — otherwise
  `return { ok:false, error }` (**not** a throw, so `autoReply` keeps
  running and logs `wa-ai.action.failed`).
- Insert with `status:'pending'`, `proposal: {…params}`,
  `customerName/phone` resolved from the chat's customer record when
  available, `created/updated` timestamps.
- Returns `{ ok:true, summary:'Appointment proposed (pending):
  <kind> <date> <time>', record }`.

**Prompt** — one new instruction line in `buildMessages` (system
prompt, next to the `add_quotation` line):

> If the customer asks to book a demo/site visit/pickup and you have
> the date + time (and required details for that kind): reply in
> natural Egyptian Arabic meaning "تمام — هحجزلك الموعد ونأكدهولك بعد
> موافقة الإدارة" and set
> `action={"tool":"propose_appointment","params":{"jid":"<CHAT>",
> "kind":"…","date":"YYYY-MM-DD","time":"HH:MM",…}}`. Never tell the
> customer the appointment is confirmed. Missing details → use the
> `questionToCustomer` form.

The CERTAINTY GATE already lists dates/appointments as facts that may
only come from trusted sources; the added sentence narrows what may be
*claimed*: proposing a slot is an action, stating "confirmed" is not.
No gate logic changes.

**Modes** — suggest (live): the owner applies the draft via the
existing `POST /api/wa-ai/apply` → tool executes → pending created +
holding reply goes out with the draft. Auto: `autoReply` executes the
action directly (existing `exec(...)` path). Same end state.

### Management card `#wa-appt-card`

Markup inside the WhatsApp section render function in
`public/js/modules/whatsapp.js`, inserted **after `#wa-qr-card`**
(same `wa-camp-card` classes as the esc/qr cards):

- Header: icon, title `Appointments`, subtitle, badge
  `#wa-appt-badge` = pending count (hidden at 0, esc-badge pattern).
- **Pending section** — one row per pending appointment: kind chip,
  customer name, `date time`, one-line detail summary, buttons:
  - `✓ Approve` → `waApptApprove(id)` (no dialog — same immediacy as
    "Send answer"), toast `Appointment approved`.
  - `✎ Edit` → inline expand with `input[type=date]` + `input[type=time]`
    prefilled → `waApptEditSave(id)` → PUT, toast `Appointment updated`.
    (Only date/time are editable inline; other fields are minor and
    editable later if ever needed — YAGNI.)
  - `✗ Reject` → inline textarea placeholder `Reject reason
    (optional)` + `Confirm reject` → `waApptReject(id)` → POST reject
    with the note. Empty note is allowed (neutral fallback).
  - Empty state: `No pending appointments`.
- **Upcoming section** — compact read-only rows (kind chip, name,
  `date time`) + `Open chat` (reuses `waEscOpenChat`). Empty state:
  `No upcoming appointments`.
- State: `let _waAppt = { pending: [], upcoming: [], loaded: false }`;
  `waApptLoad()` (GET, called next to `waEscLoad()` when the section
  renders and after every mutation), `waApptRender()` re-renders badge
  + both lists.
- **SSE**: one line in the existing stream handler next to the
  escalation one (`if (d && d.appointment) { _waApptEvent(d.appointment); return; }`)
  → upsert into the right list by `status`, re-render. No polling,
  no `setInterval`.
- All strings through `__()`; interpolated values through `esc()`.

## Error handling

- Unknown id → 404 `{ ok:false, error }`; deciding a non-pending row
  → 409 `Already decided`; deleting an approved row → 409.
- Tool validation failures return `{ ok:false }` (never throw) so the
  auto-reply loop survives a malformed model action.
- Send-after-decision failures are logged, flagged `sent:false`, and
  never roll back the decision.
- SSE emit failures are swallowed (try/catch) — the UI falls back to
  the next `waApptLoad()`.
- `PUT` silently drops `status` from the body — lifecycle only via
  approve/reject.
- The card degrades like the esc card: if the GET fails the lists stay
  empty with the empty-state copy; nothing blocks the rest of the
  WhatsApp section.

## i18n

New keys in `public/js/i18n.js` (`_LANG_AR`) — check for existing
keys first and reuse (`Edit`, `Save`, `Cancel`, `Open chat` likely
exist from the esc/qr work):

| Key | Arabic |
|---|---|
| `Appointments` | `المواعيد` |
| `Demos, visits and pickups the AI proposed — approve them to confirm` | `معاينات وزيارات وتسليمات مقترحة من الذكاء الاصطناعي — وافق عليها للتأكيد` |
| `Pending` | `معلّقة` |
| `Upcoming` | `قادمة` |
| `Approve` | `موافقة` |
| `Reject` | `رفض` |
| `Reject reason (optional)` | `سبب الرفض (اختياري)` |
| `Confirm reject` | `تأكيد الرفض` |
| `No pending appointments` | `لا توجد مواعيد معلقة` |
| `No upcoming appointments` | `لا توجد مواعيد قادمة` |
| `Appointment approved` | `تمت الموافقة على الموعد` |
| `Appointment rejected` | `تم رفض الموعد` |
| `Appointment updated` | `تم تحديث الموعد` |
| `Demo` | `معاينة` |
| `Visit` | `زيارة` |
| `Pickup` | `استلام` |
| `Failed to send to the customer` | `فشل إرسال رسالة للعميل` |

(The customer-facing message templates are server constants in Arabic
and are intentionally **not** i18n keys — customers get Egyptian Arabic
regardless of UI language.)

## Testing (TDD)

New `tests/wa-appointments.test.js`, following
`tests/wa-quick-replies.test.js` (source-regex + temp-server + lib
style), building on the 545-test baseline:

1. **Source-regex**: route file exists, mounted in `server/index.js`,
   uses `requireAuth` + `requireModule('whatsapp')`; `_syncActivity`
   and the `emitChat({ appointment` call present in approve/reject/PUT;
   no `setInterval` in the appointment code paths.
2. **Tool**: `propose_appointment` defined in `ai-agent.js` and its
   `executeTool` case inserts `status:'pending'` from server code (no
   `status` accepted from params); missing `jid/date/time/kind` →
   `ok:false` without throwing.
3. **Prompt**: `buildMessages` contains the propose instruction, the
   "بعد موافقة الإدارة" phrasing and the ban on claiming confirmation.
4. **Integration (temp-server)**: 401 without token → create pending
   via `POST /api/wa-ai/apply {tool:'propose_appointment', …}` →
   `GET /` lists it under `pending` → approve moves it to `upcoming`
   **and** `GET /api/data` shows the mirrored activity
   (`type:'appointment'`, `appointmentId` set) → PUT changes the date
   and the mirror follows → reject with note / without note (neutral
   fallback) → 404 on unknown ids → 409 on double decision and on
   deleting an approved row. (No live WhatsApp in tests: `sendText`
   fails inside the best-effort try/catch, the decision still sticks
   and `sent:false` — assert exactly that.)
5. **Frontend source**: `#wa-appt-card` markup with badge + pending +
   upcoming containers; `waApptLoad`/`waApptRender`/`waApptApprove`/
   `waApptReject`/`waApptEditSave` present; SSE handler branches on
   `d.appointment`; CSS rules exist for the new rows.
6. **i18n**: every key from the table above has Arabic.
7. **Pins**: `20261221a` assertions (see below).

## Cache-bust pins

All three touched assets move `20261220a` → `20261221a` in
`public/index.html` and in every test that pins them:

- `modules/whatsapp.js` — 10 tests: `wa-message-actions`,
  `wa-desktop-ui`, `wa-ai`, `wa-crm`, `wa-escalation`,
  `wa-inbox-layout`, `wa-campaign`, `wa-voice`, `wa-inbox-ux`,
  `wa-labels`.
- `style.css` — 6 tests (incl. `sidebar-collapse`).
- `i18n.js` — 5 tests: `ai-purchase-client`, `wa-message-actions`,
  `wa-desktop-ui`, `wa-inbox-ux`, `wa-labels`.

## Out of scope

- Manual "＋ New appointment" creation (phone bookings) — YAGNI until
  requested.
- Reminders / notifications (no cron, no `setInterval` — SSE only).
- Editing non-date fields inline; completing appointments from the
  card (CRM's existing done toggle covers it).
- Phase 4 learning loop (approve/reject feeding the agent) — this
  spec only preserves `proposal` + decision fields as its data basis.
- `activities` collection semantics, CRM code, WooCommerce, legacy
  `public/js/app.js`, print templates — untouched.
- `data/optech.json` is never edited by hand; `data/wa_*` dirs
  untouched.
