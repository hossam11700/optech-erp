# Design: WhatsApp Learning Loop — owner appointment decisions feed the agent (Phase 4) — 2026-12-21

**Status:** approved by user 2026-12-21 (4 design sections approved)
**Scope:** two server files only — one prompt block in
`server/lib/wa-ai.js`, one guard in the `propose_appointment` case of
`server/routes/ai-agent.js` — plus tests. **No UI changes at all**: no
i18n, no CSS, no frontend files, therefore **no cache-pin bump** (all
assets stay `20261221a`).

## Problem

Phase 3 stored everything the agent needs to learn: every proposal
keeps its original `proposal` snapshot, and every owner decision keeps
`status`, `ownerNote`, `decidedAt`. None of it ever reaches the agent
again. Two concrete failures follow:

1. The agent can re-propose a slot the owner already rejected, word
   for word — nothing in the prompt or the tool says otherwise.
2. The agent cannot state a confirmed appointment as a fact (the
   customer asks "تم تأكيد الموعد؟" and the agent has no trusted source
   for it beyond the holding line).

Existing learning loops cover *answers* (`wa_approved_answers` → the
APPROVED ANSWERS block) and *phrases* (`whatsapp_quick_replies` → the
QUICK REPLIES block). Decisions on the agent's own proposals are the
missing third loop.

## Decisions (user-confirmed, brainstorming 2026-12-21)

1. **Scope = appointment decisions only** (option أ). Escalation
   answers already feed the agent; edits to suggest-mode drafts and a
   unified decisions log are out of scope.
2. **Mechanism = prompt block + server guard** (option ب): the block
   teaches context and constraints; the guard mechanically blocks an
   exact repeat. Prompt-only was rejected (advice the model may
   ignore); guard-only was rejected (no context, no "already booked"
   facts).
3. **Guard scope = exact match against `pending` + `rejected`**
   (option ب): same `jid + kind + date + time`. `approved` is **not**
   blocked — it is taught as a booked fact through the block instead.
   Derivative blocking (same jid+kind, any date — option ج) was
   rejected as over-restrictive: after a rejection the owner may well
   approve a different slot for the same customer.
4. **No UI** (option أ): the decisions are already visible in the
   appointments card; a "learned" indicator or history tab would add
   no information the owner lacks. YAGNI.

## Architecture

```
propose_appointment ──► wa_appointments (proposal + status + ownerNote)
                              │
              owner approve/reject
                              ▼
          ┌───────────────────┴───────────────────┐
          ▼                                       ▼
  ① OWNER DECISIONS block                ② guard inside
     in buildMessages (wa-ai.js)            propose_appointment
     — teaches constraints +               (ai-agent.js)
       booked facts                        — blocks exact repeat
       of pending/rejected
```

| Layer | File | Change |
|---|---|---|
| Prompt | `server/lib/wa-ai.js` | new `decisionsBlock()` helper + one conditional system-prompt element |
| Tool | `server/routes/ai-agent.js` | duplicate check inside the existing `propose_appointment` case |
| Store | `wa_appointments` | **read-only** — no schema change, no migration |
| UI / i18n / CSS / pins | *nothing* | untouched |

### ① Prompt block — `OWNER DECISIONS`

- Helper `decisionsBlock()` next to `approvedBlock()`: reads
  `store.collection('wa_appointments')`, keeps rows with
  `status === 'approved' || status === 'rejected'` (decided only —
  pending rows are in-flight, not learned), takes the **last 20**,
  newest first (`.slice(-20).reverse()` — same shape as
  `approvedBlock`).
- The system-prompt element is **conditional**: pushed only when the
  block has rows (`.filter(Boolean)` pattern already used by the
  system array). No "(none yet)" filler line.
- Element text:

  ```
  OWNER DECISIONS (learned — never re-propose what the owner rejected; treat approved slots as booked facts):\n<block>
  ```

- One line per decision:

  - rejected → `- REJECTED <kind> <date> <time> — <customerName||phone>[ — note: <ownerNote>]`
    (`note:` segment only when `ownerNote` is non-empty after trim)
  - approved → `- APPROVED <kind> <date> <time> — <customerName||phone> (already booked — state it as fact)`
- `<customerName||phone>` is the record's own `customerName`, falling
  back to `phone`. `<kind>` is the raw kind (`demo|visit|pickup`) —
  the prompt is English; Arabic labels stay a UI/route concern.
- Placement: directly after the APPROVED ANSWERS element, before QUICK
  REPLIES — the two owner-sourced blocks read together.
- Deleting a decided row (existing DELETE) removes it from the block
  naturally — the collection is the single source.

### ② Server guard — inside `propose_appointment`

After the existing parameter validation, **before** building the
record:

```js
const dup = (db.collection('wa_appointments') || []).find((r) =>
  r && r.jid === jid && r.kind === kind && r.date === date && r.time === time &&
  (r.status === 'pending' || r.status === 'rejected'));
```

- match on `pending` →
  `return Promise.resolve({ ok: false, summary: 'propose_appointment: this exact slot is already proposed and awaiting the owner decision — do not propose it again; tell the customer it is being confirmed.' })`
- match on `rejected` →
  `return Promise.resolve({ ok: false, summary: 'propose_appointment: the owner rejected this exact slot — propose a different date/time instead.' })`
- `approved` matches do not trigger the guard (decision 3).
- Returns `ok:false` — **never throws** — so `autoReply` keeps running
  and logs `wa-ai.action.failed`, and the model receives the summary
  as tool feedback it can act on (suggest mode: the summary surfaces
  through the existing apply response).
- Both summaries are English like every other tool summary; the model
  translates for the customer.

## Error handling

- Guard failures are `ok:false` results, not exceptions — same
  contract as the existing validation failure in that case.
- `decisionsBlock()` tolerates a missing/empty collection
  (`Array.isArray` guard, same as `approvedBlock`'s `.slice` on the
  stored array) and never throws: the prompt must build even if data
  is odd.
- No new failure modes for the owner flows: approve/reject/PUT/DELETE
  are untouched.

## Testing (TDD)

Appended to `tests/wa-appointments.test.js` (baseline **557 → 562**).
Two harnesses, both already proven in this suite:

- **Factory harness for the prompt block** — `createWaAi({ db, … })`
  with an in-memory fake db and a fake `complete` that captures
  messages (the `makeAi` pattern from `tests/wa-ai.test.js`): inject
  `wa_appointments` rows directly, call `suggestReply(JID)`, assert on
  `prompts[0][0].content`. No network, no spawned server.
- **Temp-server harness for the guard** — the Phase 3 pattern:
  `startServer` + `POST /api/wa-ai/apply {tool:'propose_appointment',
  …}`.

1. **Prompt block** — source: `wa-ai.js` contains the
   `OWNER DECISIONS` header and the "never re-propose" wording.
   Factory: no `wa_appointments` rows → the block is **absent** from
   the system prompt; inject a rejected row → the block appears with
   `REJECTED <kind> <date> <time>` and the owner's `note:`; inject an
   approved row → the line carries `(already booked — state it as
   fact)`; a pending-only collection keeps the block absent (pending
   is not a decision).
2. **Guard: rejected exact tuple** → temp server returns `ok:false`
   with the rejected-slot summary; the collection still holds one row.
3. **Guard: pending exact tuple** → `ok:false` with the awaiting-
   decision summary; a *different* date/time for the same chat →
   `ok:true` (the guard is exact-match only).
4. **Guard: approved exact tuple allowed** → proposing the same
   jid/kind/date/time as an approved row returns `ok:true` (locks in
   decision 3).
5. **Guard source scope** — the duplicate check sits inside our
   `propose_appointment` case (slice-scoped assertion, same technique
   as the Phase 3 tool test) and consults `pending || rejected` only.

No frontend/i18n/CSS/pin tests — nothing there changes.

## Cache-bust pins

**None.** No file under `public/` is touched; `20261221a` stays.

## Out of scope

- Any UI (indicator, history tab, card changes) — decision 4.
- Learning from suggest-draft edits, quotation/lead tool outcomes, or
  any non-appointment agent action.
- Frequency/statistical learning (approve rates, per-kind weights) —
  the block is factual history, not analytics.
- Changing the certainty gate, the holding message, or escalation
  flows.
- `activities`, CRM, WooCommerce, legacy `public/js/app.js`, print
  templates — untouched.
- `data/optech.json` never edited by hand; `data/wa_*` untouched; live
  smoke tests GET-only.
