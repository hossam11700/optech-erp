# Design: WhatsApp Quick Replies (Phase 2) — 2026-12-20

**Status:** approved by user 2026-12-20
**Scope:** WhatsApp section only — one new route file, composer popup,
management panel, agent prompt injection. No migrations, no schema
changes, no changes to the auto-reply logic itself.

## Problem

The data store already carries a `whatsapp_quick_replies` collection
(3 real records: `/order`, `/address`, `/adressmain`) but nothing in
the product reads it — no management UI, no way to use a reply while
typing, and the AI agent has no access to them. The owner retypes the
same delivery address, service-centre details and order templates by
hand every day.

## Decisions (user-confirmed)

1. **Local quick replies only** — not Meta message templates. The
   local collection is the source of truth.
2. **Trigger: typing `/` in the composer** — an inline popup above
   the composer filters by shortcut and text; picking one inserts
   the full text at the caret for a final edit before sending.
3. **Management inside the WhatsApp section** — a card (same pattern
   as the escalations card) with list, search, add, edit, delete.
4. **The AI agent uses them too** — injected into the prompt as an
   owner-written trusted source inside the certainty gate, next to
   APPROVED ANSWERS.

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Store | `whatsapp_quick_replies` (existing collection) | `{ id, shortcut, text, category, created, updatedAt }` |
| API | `server/routes/wa-quick-replies.js` (new) | CRUD + validation, mounted at `/api/wa-quick-replies` |
| Composer | `public/js/modules/whatsapp.js` | `/` trigger, filter popup, keyboard nav, insertion |
| Management | `public/js/modules/whatsapp.js` + section markup | `#wa-qr-card` list + modal editor |
| Agent | `server/lib/wa-ai.js` | `quickRepliesBlock()` in the system prompt |
| Styling | `public/css/style.css` | `#wa-qr-popup` (the rest reuses existing card/modal styles) |
| i18n | `public/js/i18n.js` | Arabic for every new string |

### API contract

Router mounted in `server/index.js` next to the other WhatsApp
routers:

```js
app.use('/api/wa-quick-replies', require('./routes/wa-quick-replies'));
```

`router.use(requireAuth)` and `const requireWa = requireModule('whatsapp')`
on every endpoint (same as `wa-ai.js`).

- `GET /` → `{ ok: true, replies: [...] }` sorted by `shortcut`
  (locale-insensitive lowercase compare). Any authenticated WhatsApp
  user.
- `POST /` (`requireWa`) → body `{ shortcut, text, category }` →
  `{ ok: true, reply }`, status 201.
- `PUT /:id` (`requireWa`) → same body → `{ ok: true, reply }`.
- `DELETE /:id` (`requireWa`) → `{ ok: true }`.

**Validation (shared helper `_qrValidate(body, list, selfId)`):**

- `shortcut`: trimmed; must start with `/`; total length 2–30; may
  not contain whitespace; uniqueness is case-insensitive against the
  rest of the collection (excluding `selfId` on update).
- `text`: trimmed; required; length 1–2000.
- `category`: optional string, trimmed, max 40.
- Errors: `{ ok: false, error: '<message>' }` with status 400;
  unknown id on PUT/DELETE → 404 with `code:'NOT_FOUND'` mapped the
  same way `_escError` does in `wa-ai.js`.
- On create: `id = 'qr_' + Date.now() + '_' + random(36,7)`,
  `created = Date.now()`. On update: `updatedAt = Date.now()`.
- Persistence via `db.setCollection('whatsapp_quick_replies', list)`
  after every mutation (the store helper the other WhatsApp routers
  already use).

### Composer popup

State: `const _waQr = { list: [], open: false, q: '', idx: 0 }`.

- **Load**: `waQrLoad()` fetches `GET /api/wa-quick-replies` when the
  WhatsApp section renders (next to `waEscLoad()` in the section
  render function) and after every successful CRUD mutation.
- **Trigger detection** in `waComposerInput()`: text up to the caret
  matches `/(^|\s)\/([^\s/]*)$/`. On match → `_waQrOpen(q)`; on no
  match → `_waQrClose()`. This means `/` starts a lookup only at the
  start of a word, so normal prose containing slashes ("21/2
  اوريانا") never triggers it.
- **Filter**: case-insensitive substring match on `shortcut` or
  `text`. Empty query lists everything (cap 50 rendered).
- **Popup**: `#wa-qr-popup`, absolutely positioned above
  `#wa-inbox-form` (already `position:relative`), max-height ~220px,
  scrollable, styled in `style.css` (light + `body.dark-mode`).
  - Matches → listbox of `role="option"` rows: shortcut chip
    (monospace, green) + first line of text.
  - No matches → a muted "No matching replies" row.
  - `aria-activedescendant` tracks `_waQr.idx`; `aria-selected` on
    the active row.
- **Keyboard**: the composer's existing inline `onkeydown` becomes
  `onkeydown="waComposerKey(event)"`. `waComposerKey` first offers
  the event to `_waQrKey(event)`; if that returns `true` the event
  is consumed, otherwise the old behavior runs (`Enter` → send).
  `_waQrKey`: `ArrowDown`/`ArrowUp` move `idx` (wrapping), `Enter`
  or `Tab` insert, `Escape` closes; all with `preventDefault` when
  open.
- **Insertion** (`_waQrPick(i)`): replace the matched `/token` range
  with the chosen `text`, place the caret at the end, close the
  popup, call `waComposerInput()` so the send button state updates.
- **Dismissal**: outside click (document listener, same pattern as
  `_waComposerMenusWire`) and input blur; picking uses
  `onmousedown` + `preventDefault` so blur cannot race the click.

### Management panel

Card `#wa-qr-card` inserted after `#wa-esc-card` in the WhatsApp
section markup, same classes as the escalations card:

- Header: icon, title "Quick replies", subtitle "Saved replies you
  can drop into any chat by typing /", count badge.
- Toolbar: search input (`#wa-qr-search`) + "Add reply" button.
- List `#wa-qr-list`: one row per reply — shortcut chip, text preview
  (single line, ellipsis), edit and delete buttons.
- Editor: `openModalShell` (the same modal used by `waShareOpen`)
  with three fields — Shortcut, Reply text (textarea), Category
  (optional). Save calls POST or PUT; delete calls DELETE after a
  `confirm`. Every mutation reloads the list via `waQrLoad()` and
  shows a toast (`Reply saved` / `Reply deleted`).
- All user-visible strings go through `__()` and are escaped with
  `esc()` where interpolated.

### Agent integration

In `server/lib/wa-ai.js`:

```js
function quickRepliesBlock() {
  const rows = (store.collection('whatsapp_quick_replies') || [])
    .filter((r) => r && r.text)
    .slice(0, 20);
  if (!rows.length) return '(none yet)';
  return rows.map((r) => `- ${r.shortcut}: ${String(r.text).replace(/\s+/g, ' ').trim().slice(0, 600)}`).join('\n');
}
```

Added to the system prompt right after the APPROVED ANSWERS line:

```
'QUICK REPLIES (owner-written — trusted; quote them when they fit the customer question):\n' + quickRepliesBlock(),
```

The CERTAINTY GATE sentence gains "or the QUICK REPLIES below" to
its list of trusted commercial sources. No new branching logic — the
existing gate already trusts owner-authored content, and these texts
are written by the owner. Both caps (20 rows, 600 chars) keep the
prompt from growing unbounded, mirroring the products() cap rationale
(reasoning models loop on long prompts).

## Error handling

- CRUD failures → toast with the server message; no local state
  changes until the response is `ok`.
- Agent prompt building never throws: an empty or missing collection
  renders `(none yet)`.
- The composer popup degrades: if the quick-replies fetch failed,
  typing `/` shows the "No matching replies" row instead of an
  error, and nothing blocks normal typing.

## i18n

New keys in `public/js/i18n.js` (`_LANG_AR` block), all with Arabic:

| Key | Arabic |
|---|---|
| `Quick replies` | `الردود الجاهزة` |
| `Saved replies you can drop into any chat by typing /` | `ردود محفوظة تحطها في أي محادثة بكتابة /` |
| `Add reply` | `إضافة رد` |
| `Edit reply` | `تعديل الرد` |
| `Shortcut` | `الاختصار` |
| `Reply text` | `نص الرد` |
| `Category (optional)` | `التصنيف (اختياري)` |
| `Search replies...` | `ابحث في الردود...` |
| `No matching replies` | `لا توجد ردود مطابقة` |
| `No quick replies yet` | `لا توجد ردود جاهزة بعد` |
| `Shortcut must start with /` | `الاختصار لازم يبدأ بـ /` |
| `Shortcut already exists` | `الاختصار مستخدم بالفعل` |
| `Reply saved` | `تم حفظ الرد` |
| `Reply deleted` | `تم حذف الرد` |
| `Delete this reply?` | `تحذف الرد ده؟` |

(`Delete`, `Save`, `Cancel`, `Search products...`-style leftovers
reuse existing keys where they exist — check before adding.)

## Testing (TDD)

New `tests/wa-quick-replies.test.js`, source-regex style, ~12 tests:

1. Route file exists, is mounted in `server/index.js`, and uses
   `requireAuth` + `requireModule('whatsapp')`.
2. `GET /` returns the collection sorted; `POST` validates a
   shortcut starting with `/`, rejects duplicates case-insensitively,
   rejects empty text, persists via `setCollection`.
3. `PUT` 404s on unknown ids and validates like POST; `DELETE` 404s
   and removes.
4. Composer: `waComposerInput` contains the `/` trigger regex;
   `#wa-qr-popup` exists with `role="listbox"`; the input's
   `onkeydown` calls `waComposerKey`.
5. `_waQrKey` handles ArrowUp/ArrowDown/Enter/Escape.
6. `_waQrPick` replaces the token and closes the popup.
7. Management card `#wa-qr-card` exists with add/search/list ids and
   the modal editor reuses `openModalShell`.
8. `wa-ai.js` contains `quickRepliesBlock`, the `QUICK REPLIES`
   prompt line, and the gate mentions it; caps 20 / 600 present.
9. i18n contains every key from the table above.
10. `modules/whatsapp.js` and `i18n.js` pins bumped to `20261220a`
    in `index.html` and in the 10 test files that pin `whatsapp.js`.

## Cache-bust pins

- `modules/whatsapp.js?v=20261219a` → `20261220a` in
  `public/index.html:137` and in the 10 tests that pin it:
  `wa-message-actions.test.js:131`, `wa-desktop-ui.test.js:93`,
  `wa-ai.test.js:166`, `wa-crm.test.js:184`,
  `wa-escalation.test.js:246`, `wa-inbox-layout.test.js:106`,
  `wa-campaign.test.js:183`, `wa-voice.test.js:133`,
  `wa-inbox-ux.test.js:168`, `wa-labels.test.js:135`.
- `i18n.js?v=20261218c` → `20261220a` in `public/index.html:114`
  (no test pins this file).

## Out of scope

- Meta WhatsApp message templates (`whatsapp_templates` collection,
  `/api/wa-business/templates`) — untouched.
- Product sharing (`waShareOpen`/`waShareSend`/campaigns) — already
  shipped, untouched.
- Any change to the auto-reply gating logic itself — only a new
  trusted-source block is injected.
- Data migrations of any kind; `data/optech.json` is never edited by
  hand.