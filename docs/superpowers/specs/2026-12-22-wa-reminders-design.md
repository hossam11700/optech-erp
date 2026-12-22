# Design: WhatsApp appointment reminders — evening-before auto send (Phase 5) — 2026-12-22

**Status:** approved by user 2026-12-22 (4 design sections approved)
**Scope:** one new server lib (`server/lib/wa-remind.js`), two small
edits (`server/index.js` startup/shutdown, one line in the appointment
PUT handler), one new field (`reminderSentAt`), tests. **No UI
changes**: no `public/` file, no i18n, no CSS, therefore **no
cache-pin bump** (assets stay `20261221a`).

## Problem

Phase 3 let the agent book demos/visits/pickups and Phase 4 taught it
to respect the owner's decisions — but a confirmed appointment gets
exactly one message (the approval) and then silence. Customers forget;
OPTECH loses visits. The owner currently has no mechanism to remind a
customer, and manually remembering to do so at 8 PM the night before
is not a mechanism.

## Decisions (user-confirmed, brainstorming 2026-12-22)

1. **Fully automatic** (option أ) — a server-side scheduler sends the
   reminder with zero owner action. A manual "send reminder" button
   was rejected (YAGNI: if the server is down the reminder is moot
   anyway).
2. **Evening the day before** (option ب) — one fixed send window at
   **20:00 local time** the evening before the appointment, not the
   morning of and not both. Same-day approvals are covered by the
   approval message itself (see edge cases).
3. **Approved customer appointments only** (option أ) — no owner
   nudges about pending proposals (the card badge already covers
   that); a morning digest would be a separate phase.
4. **Approach 1: in-process interval** — `server/lib/wa-remind.js`
   with `checkDue(now)` called every 60 s by a `setInterval(…).unref()`
   started from `server/index.js`. Approach 2 (external launchd cron
   hitting an endpoint) was rejected as double the moving parts for no
   gain; approach 3 (piggyback on incoming traffic) was rejected —
   reminder timing would be arbitrary.

**Constraint boundary (explicit):** "no `setInterval` — SSE only" has
always been a **frontend** rule (no browser polling). Server-side
scheduling is permitted here: the interval is `.unref()`'d (never
holds the process open), stopped on SIGTERM, and no `public/` file
contains it. Existing tests grep `setInterval` only against frontend /
route sources — none of them read the new lib.

## Architecture

```
server/index.js (boot, +2 s) ──► wa-remind.start()
                                      │ setInterval(checkDue, 60000).unref()
                                      ▼
                              checkDue(now)  ── reads ──► wa_appointments
                                      │ due + sendText OK
                                      ▼
                              reminderSentAt = ISO  (db.write)
```

| Layer | File | Change |
|---|---|---|
| Scheduler | `server/lib/wa-remind.js` (new) | `start()/stop()/checkDue(now)` — due logic, send, mark |
| Boot | `server/index.js` | start after boot (the `autoStart` pattern) + `stop()` in the SIGTERM/SIGINT handler |
| Route | `server/routes/wa-appointments.js` | export `KIND_LABEL` on the router; PUT clears `reminderSentAt` when `date` changes |
| Store | `wa_appointments` | one new lazy field `reminderSentAt` — no migration |
| UI / i18n / CSS / pins | *nothing* | untouched |

### `server/lib/wa-remind.js`

Factory `createReminders({ db, waLocal })` (the `createWaAi`
dependency-injection pattern) returning `{ checkDue, start, stop }`;
a default instance wired to the real `db`/`waLocal` is exported for
`server/index.js`.

**`checkDue(now = new Date())`** — one pass, returns the number of
reminders sent (tests assert on it):

Due when **all** hold:

1. `status === 'approved'`, `jid` non-empty, `!reminderSentAt`.
2. Appointment date **equals tomorrow in local time** — computed with
   `const t = new Date(now); t.setDate(t.getDate() + 1)` and formatted
   `YYYY-MM-DD` from local `getFullYear/getMonth/getDate` (**not**
   `toISOString()` — UTC would drift after 22:00 local).
3. `now.getHours() >= 20` (the chosen window: 20:00–23:59 local).

For each due row:

- `await waLocal.sendText(jid, text)` inside try/catch.
- **Success** → `row.reminderSentAt = now.toISOString()` then
  `db.write()` (idempotency: a marked row is never re-sent).
- **Failure** → leave the flag unset; the next tick retries. After
  midnight condition 2 stops matching, so retries stop by themselves —
  no spam, no dead-letter bookkeeping.
- A `busy` flag guards against overlapping ticks (single process).

**Message** — fixed Egyptian-Arabic constant (not a model call — same
rationale as the Phase 3 decision templates: deterministic, free,
unhallucinatable):

```
تذكير بموعدك غداً ✅ — {kindLabel} يوم {date} الساعة {time}{ — {address}}. ننتظرك!
```

`kindLabel` comes from the route's `KIND_LABEL` (`معاينة / زيارة /
استلام`), exported as `router.KIND_LABEL`; the ` — {address}` segment
is appended only when `address` is non-empty.

**`start()`** — `setInterval(() => checkDue().catch(…), 60000).unref()`
plus an immediate first pass; **`stop()`** clears it (called from the
existing SIGTERM/SIGINT handler so a `launchctl kickstart` never
leaks a timer).

### Route edits (`server/routes/wa-appointments.js`)

1. `router.KIND_LABEL = KIND_LABEL;` next to `module.exports = router;`
   — the single source for kind labels (no duplicated map).
2. In `PUT /:id`, right after `Object.assign(a, next);`:

   ```js
   if (next.date !== undefined && a.reminderSentAt) delete a.reminderSentAt;
   ```

   The reminder that went out names the *old* date — the new date
   must earn its own reminder.

### Boot (`server/index.js`)

Next to the existing `wa-local.autoStart()` block:

```js
setTimeout(() => { try { require('./lib/wa-remind').start(); } catch (_) {} }, 2000);
```

and inside the existing SIGTERM/SIGINT loop, before
`require('./lib/wa-local').shutdown()`:

```js
try { require('./lib/wa-remind').stop(); } catch (_) {}
```

## Edge cases (accepted limits)

- **Approved after 20:00 the evening before** → due on the next tick
  (catch-up is automatic — the window is "≥20:00 until midnight").
- **Same-day approval** → no reminder: condition 2 never matches and
  the approval message *is* the fresh notification. Deliberate.
- **Server down across midnight** → that reminder is missed (rare;
  no catch-up once the date changes). Deliberate — a stale next-day
  reminder would be worse.
- **Send fails all evening** → retries until midnight, then stops
  with the window; the owner still sees the appointment in the card.
- **Appointment deleted** → not in the list, nothing to send.
- **Timezone/DST** → local `Date` math throughout; `setDate` is
  DST-safe where `+86400000 ms` would not.

## Testing (TDD)

Appended to `tests/wa-appointments.test.js` (baseline **562 → 567**),
using the Phase 4 factory pattern (in-memory fake db + fake
`waLocal.sendText` capturing calls) plus source assertions:

1. **Source wiring** — `wa-remind.js` contains the 60 000 ms interval
   with `.unref()`, the `>= 20` hour condition, the Arabic template
   and `setDate(getDate() + 1)`; `server/index.js` starts it and
   stops it in the signal handler; the route exports `KIND_LABEL` and
   its PUT clears `reminderSentAt` on a date change.
2. **Due sends once** — approved row dated tomorrow, injected `now`
   at 20:30 → exactly one `sendText` with the Arabic template, flag
   set, second `checkDue` sends nothing.
3. **Not-due matrix** — pending, rejected, today's date, already
   flagged, and 19:59 → zero sends each.
4. **Failure retries** — `sendText` throws → flag unset → next pass
   with a healthy sender sends and marks.
5. **Route source scope** — `KIND_LABEL` defined once (no second map
   in the new lib) and the PUT clearing line sits in the PUT handler.

No frontend/i18n/CSS/pin tests — nothing there changes.

## Cache-bust pins

**None.** No file under `public/` is touched; `20261221a` stays.

## Out of scope

- Manual reminder button, reminder settings (time-of-day is a
  constant), per-appointment opt-out — YAGNI until requested.
- Reminders for pending proposals / owner nudges / morning digest —
  a separate phase if wanted.
- In-app or push notifications (the WhatsApp message is the channel).
- Recurring appointments, rescheduling flows, timezone per customer.
- The certainty gate, quick replies, escalation flows, CRM mirror
  semantics, WooCommerce, legacy `public/js/app.js`, print templates —
  untouched.
- `data/optech.json` never edited by hand; `data/wa_*` untouched;
  live smoke tests GET-only.
