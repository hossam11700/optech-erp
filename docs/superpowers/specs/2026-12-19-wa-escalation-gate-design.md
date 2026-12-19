# WhatsApp AI Agent — Uncertainty Gate & Owner Escalation (Phase 1)

Date: 2026-12-19 · Status: approved design · Scope: Phase 1 of the WhatsApp CRM agent roadmap

## Goal

The WhatsApp AI agent (`server/lib/wa-ai.js`) must never send an answer it is not
100% sure of. When unsure it escalates to the owner inside the ERP instead of
guessing. The owner answers in a panel; the answer is sent to the customer
immediately and saved as approved knowledge for future questions.

Later phases (not in this spec): product sharing from inventory, reply
templates, demo/visit/pickup scheduling, broader learning.

## Decisions (confirmed with the owner)

| Topic | Decision |
|---|---|
| Which mode the gate applies to | `auto` only. `suggest` mode behaves exactly as today. |
| What counts as "100% sure" | Answer grounded in system data (CRM, inventory, invoices, orders) or in owner-approved answers. Greetings/company basics allowed unaided. Any commercial fact (price, stock, dates, policies, order status) without a source → escalate. |
| Where escalations are seen | A panel inside the WhatsApp module + a bell notification. |
| Customer experience while waiting | Neutral holding message: «هنراجع طلبك ونرد عليك في أقرب وقت». No promises, no invented facts. |
| Clarifying questions to the customer | Allowed directly, but only for information about the customer themselves (name, branch preference, contact details) — never a commercial answer. |
| After the owner answers in the panel | Sent to the customer immediately as the agent's reply, and saved as an approved answer for similar future questions. |
| Implementation approach | Approach A: extend `wa-ai.js` (chosen over a standalone agent service and over a generic ai-agent escalation primitive). |
| UI placement | New tab «تصعيدات الأيجنت» inside the existing WhatsApp section (`public/js/modules/whatsapp.js`). No new sidebar entry. |
| `auto` mode default | Remains off (existing safety contract). Enabling it is a separate owner action. |

## Architecture

```
inbound WA message (existing SSE → wa-ai listener)
        │
        ▼
autoReply() — mode === 'auto' only (suggest unchanged)
        │
        ▼
model returns { reply, confident, question? }
        │
 confident=true ──► send reply (existing path: 5 replies/chat/hour cap,
        │            activity log type:'ai', esc() on all outbound text)
        │
 confident=false ─► 1) insert wa_escalations record (status 'open')
                   2) send neutral holding message (counts toward the cap)
                   3) broadcast SSE event `escalation` + bell notification
        │
        ▼
Panel «تصعيدات الأيجنت» (WhatsApp section tab, open-count badge)
        │
        ├─ owner writes/edits answer ─► send to customer via existing
        │                              sendText ─► save wa_approved_answers
        │                              ─► close escalation (answered, sent)
        ├─ dismiss ─► status 'dismissed' (kept in log)
        └─ send failure ─► status 'answered', sent:false → retry affordance
```

Certainty rules live in the auto-reply system prompt:

1. Grounding sources: system data returned by tools, `wa_approved_answers`,
   greetings/company basics.
2. Commercial facts without a source → `confident:false` + `question`
   (the question the owner should answer).
3. Clarifying questions about the customer's own information may be asked
   directly (`questionToCustomer`) instead of escalating.
4. Malformed/garbage model output → treated as not confident (safe default).

## Data model (all inside `data/optech.json`, existing patterns)

### `wa_escalations` (array, cap 200, oldest closed records evicted first)

```json
{
  "id": "esc_...",
  "jid": "<chat jid>", "phone": "...", "customerName": "...",
  "question": "the customer's original question",
  "draft": "the model's draft reply, if any",
  "status": "open | answered | dismissed",
  "createdAt": "ISO", "answeredAt": "ISO|null",
  "answer": "owner's answer text",
  "answeredBy": "<username>|null",
  "sent": false
}
```

Invariants: at most one `open` escalation per `jid`; further inbound messages
while open append to the escalation context instead of creating a new record.

### `wa_approved_answers` (array, cap 100, oldest evicted first)

```json
{
  "id": "ans_...",
  "question": "what the customer asked",
  "answer": "the owner-approved answer",
  "source": "escalation",
  "createdAt": "ISO",
  "usedCount": 0
}
```

Approved answers are injected into the auto-reply prompt (most recent first,
bounded to keep the prompt small) and `usedCount` increments when injected.

### Config

`wa_ai_config` unchanged (`mode`, `systemPrompt`). No new keys required for
Phase 1.

## Server changes

- `server/lib/wa-ai.js`
  - Auto-reply prompt extended: certainty rules, approved-answer block,
    escalation output contract `{ reply, confident, question, questionToCustomer }`.
  - `autoReply()` handles the gate: escalation insert, holding message,
    SSE `escalation` event, activity log entry.
  - Holding message counts against `MAX_REPLIES_PER_CHAT_PER_HOUR`.
  - Existing caps, RBAC-free read paths and the `suggest` flow untouched.
- `server/routes/wa-ai.js`
  - `GET /api/wa-ai/escalations` (list, filter by status)
  - `POST /api/wa-ai/escalations/:id/answer` — `{ answer }` → send + save +
    close; permission = any authenticated user with WhatsApp access;
    records `answeredBy`.
  - `POST /api/wa-ai/escalations/:id/dismiss`.
  - All writes logged (`logger.info`, existing audit style).
- SSE: reuse `/api/wa-local/stream`; add `escalation` event type next to
  `state/message/status/chat` (broadcast helper `sseSend`).

## Client changes

- `public/js/modules/whatsapp.js`
  - New tab «تصعيدات الأيجنت» with open-count badge, empty state
    «مفيش أسئلة معلّقة — الأيجنت هيرجعلك لما مش متأكد».
  - Escalation card: customer identity, last messages context, original
    question, model draft (editable), answer textarea + «أرسل الرد»,
    «تجاهل», «افتح المحادثة» deep link.
  - SSE handler for the `escalation` event → badge refresh + bell
    notification «سؤال تصعيد جديد من [اسم العميل]» (existing
    `addNotification` pattern, deep-links to the panel).
  - Send failure surfaced with retry (uses `sent:false`).
- `public/js/i18n.js`: Arabic entries for every new user-visible string.
- Cache-bust pin `main.js`/module version bumps where tests require it.

## Safety contract (retained)

- Mode `off` default; `suggest` never writes; `auto` stays opt-in.
- 5 replies/chat/hour covers holding messages too.
- No campaign/blast involvement; 1:1 chats only.
- All customer-visible text passes `esc()`/`escapeHtml()`.
- SSE only — no `setInterval` polling.
- Extraction/writes never bypass review: this feature's only automatic
  outbound messages are (a) normal confident auto-replies and (b) the neutral
  holding message.

## Error handling

| Failure | Behavior |
|---|---|
| AI provider down (503/timeout) | Existing behavior: no reply, no escalation (no false queue). |
| Malformed model output | Escalate (safe default). |
| Answer send fails | Escalation stays `answered` + `sent:false`, panel offers retry. |
| Escalation record missing/stale on answer | 404 with Arabic error; panel refreshes. |
| More messages from customer while open | Appended to escalation context; no duplicate escalation. |

## Testing (TDD — `tests/wa-escalation.test.js`)

1. `confident:false` → escalation created + neutral Arabic holding message sent.
2. `confident:true` → normal reply, no escalation.
3. Malformed model output → escalation (safe default).
4. Owner answer → sent to customer + saved as approved + escalation closed.
5. Approved answers injected into the auto-reply prompt.
6. One open escalation per chat; extra inbound messages append context.
7. Holding message counted in the 5 replies/chat/hour cap.
8. All new i18n keys present; SSE `escalation` event emitted.
9. Regression: existing 513 tests stay green; `suggest` behavior unchanged.

## Out of scope (later phases)

- Phase 2: product sharing from inventory + reply templates.
- Phase 3: demo/visit/pickup scheduling with owner-selected branch/time.
- Phase 4: broader learning loop (approved replies become a knowledge base).
- Sidebar collapse (separate small feature, after Phase 1).
