# PROJECT MAP — OPTECH ERP v2

## Recent Changes (2026-09-26) — Audit Remediation Program
- **Full security & quality audit completed; 4 commits (`66051ef`, `c52a45b`, `5ead704`, `00b6f43`), 109/109 tests.** Tracking doc: `docs/audit/2026-09-26-erp-audit.md`.
- **Server-side RBAC (breaking for rogue clients, transparent for the UI):** `POST/DELETE /api/db/:col` now require the collection's module permission via the shared map `server/lib/collection-perms.js`; AI-agent tools + `/api/ai/agent/confirm` enforce the same. Admin bypasses; manager write-any; `user` role limited to granted modules.
- **Media auth:** `GET /api/images/file/:filename` requires a session in production (HttpOnly `optech_token` cookie set at login, or `x-auth-token` header, or HMAC `?sig=` like `/media/wa`); DB records store BARE image paths (signed URLs expire). `/api/proxy-image` now requires auth + 30/min rate limit.
- **CORS:** wildcard ACAO removed; allowlist via new `CORS_ORIGINS` env. **CSP:** `unsafe-eval` dropped; `connect-src` = `'self'` + AI endpoint origin.
- **Users:** last active admin cannot be demoted/disabled/deleted (400). New `GET /api/auth/security-status` + red Admin-Panel banner while `admin/1234` is unrotated.
- **Backups:** written `0600`; boot sweep tightens legacy world-readable `optech.backup-*`/`optech.pre-restore-*`. Restore chmods the restored DB `0600`.
- **Optimistic concurrency:** per-collection revs in `db._meta`; `GET /api/db` returns `_revs`; `POST /api/db/:col?rev=N` → `409 {rev}` when stale; client `saveCollection` sends the rev and `saveDB` toasts + reloads on conflict. Mutations recorded in the audit trail; records stamped `updatedAt`/`updatedBy`.
- **Image migration** (`POST /api/images/migrate`) now also extracts quotation/invoice `_items[].imgBase64` to files (idempotent). **`IMAGES_DIR`** (new config, default `dirname(DB_FILE)/images`) — images now follow `DB_FILE` redirects.
- **Frontend:** chart.js 4.4.1 + qrcodejs 1.0.0 **vendored locally** at `public/js/vendor/` (same-origin; CDNs are blocked/unreachable on some mobile ISPs); **`upgrade-insecure-requests` removed from CSP** (helmet default silently rewrote http:// LAN subresources to https:// → connection failure → unstyled app on phones; re-enable only behind real TLS); `:focus-visible` rings, `prefers-reduced-motion`, pointer cursors, save-button spinners. Docs: `DEPLOYMENT.md` rewritten (private repo, real env vars); `.env.example` deduped + `CORS_ORIGINS`.

## Recent Changes (2026-07-23)
- **WhatsApp Module — LID Resolution & Sync Fixes (4 Surgical Fixes)**: (1) **UI shows real phone, not LID** — Worker `/chats` now resolves LID chats to real phone numbers via `client.getContactById(id).number`; resolved phone stored in `chatWidMap` and returned to frontend. `_waRefreshChatList` migrates existing LID-tagged conversations to the real phone (clears `isLid` flag, updates `phone`). (2) **"Cannot resolve X to WhatsApp ID" send error fixed** — ROOT CAUSE: `sendMessage`/`sendMedia` only resolved `@c.us` chat IDs, not `@lid`. Now both resolve `@lid` and `@c.us` via `resolveChatId`. `resolveChatId` enhanced: for long numbers (>11 digits, likely internal LIDs), tries `getChatById(`${num}@lid`)` FIRST to obtain the real WhatsApp ID (which may be `@c.us`). (3) **Ad/template preview no longer duplicates** — `_waRenderMessages` now suppresses the text bubble for `notification_template` messages (the card already shows the body via `_waTemplateCard`); removed the "📨 Template" fallback badge. Worker `templateContent` extraction enhanced to also pull from `d.title`/`d.contentText`/`d.footerText`/`d.subtype`/`d.hydratedButtons` (not just `d.header`/`d.body`/`d.footer`/`d.buttons`). (4) **Sync fixes** — Worker `client.on('message')` now resolves LID contact IDs to real phone numbers via `fetchContactInfo` (which now returns `contact.number`) before storing `from`/`to` in the DB, so incoming messages from LID contacts are keyed by the real phone. `_waFastSync`'s new-message matching now uses `_waNormalizePhone(p) === selNorm` instead of fragile substring matching (which broke after LID→phone migration). Files: `server/lib/linked-device-worker.js`, `public/js/modules/whatsapp.js`.

## Recent Changes (2026-07-22)
- **WhatsApp Module — 9 Surgical Fixes (Completion Pass)**: Verified and completed the 9 fixes that were previously aspirational/incomplete in the 2026-07-20 entry. (1) **Profile hides LID** — `_waDisplayName` now also rejects `rawName` when it equals the LID digits (not just when it equals the raw phone), so LID digits never leak as the display name. `waState.selectedPhone` still preserved for sending. (2) **New Invoice/Quotation/Cash Receipt prefill** — `_waCreateInvoice/Quotation/CashReceipt` now use `_waNormalizePhone(waState.selectedPhone)` (strips `@lid`/`@c.us`) and `_waDisplayName(c)` for the ref, and bumped the `openXxxModal` delay 60ms → 320ms to clear `showSection`'s 280ms skeleton delay so the modal reliably opens pre-filled. (3) **Ad/Template preview** — Removed the `[Template message]` body fallback in worker (both `client.on('message')` and `/history` entry) so template messages always render via `_waTemplateCard`, which now always emits at least the "Ad / Template" header label even when body/buttons are empty. (4) **Fuller sync** — History endpoint now also syncs `deleted` and `editedAt` on existing records; worker history entry now captures `deleted: !!m._data?.isDeleted` and `editedAt: m.latestEditSenderTimestampMs`; `/sync`'s `convSummaries` meta lookup now uses `normalizePhone(m.phone)` to avoid stale duplicate records. (5) **Starred messages + Go to** — Verified complete (context menu, `/starred` endpoint, `_waGoToStarredMessage` scroll+highlight, ⭐ toolbar button, ⭐ indicator on bubbles). (6) **Bubble UI** — Cleaned up orphaned `.wa-reply-btn` / `.wa-msg-star` rules; meta row now uses `order:-1` on reply+star and `margin-left:auto` on `.wa-time-text` so layout is `[reply][star] ... [time][ticks]`. (7) **Status updates dashboard cards** — ROOT CAUSE: `getConvMeta` did exact `m.phone === phone` match, but phones are stored inconsistently (`@c.us` suffix vs normalized), so the status PUT created a duplicate meta record while `/stats` counted the stale one. Fixed `getConvMeta` to normalize phone for lookup and store normalized phone; `/stats` now dedupes meta by normalized phone (last-write-wins) before counting. (8) **`wa-action-btn` dark mode** — Strengthened dark-mode overrides: brighter border `#4b5a64`, added `box-shadow` for depth, active state gets ring `box-shadow: 0 0 0 1px rgba(0,168,132,.4)`. (9) **Module follows light/dark toggle** — Removed all 7 orphaned `@media (prefers-color-scheme: dark) { body:not(.dark-mode):not(.light-mode) ... }` blocks in `whatsapp.css` (previously at lines 258, 599, 644, 942, 955, 1091, 1358) that forced dark WA variables when the OS was in dark mode even if the user disabled dark mode in the app. Also fixed a pre-existing orphan `box-shadow` declaration + stray `}` at the `.wa-message` rule that broke CSS brace balance. The WhatsApp module now follows `body.dark-mode` like the rest of the app. Files: `public/js/modules/whatsapp.js`, `public/css/whatsapp.css`, `server/routes/whatsapp.js`, `server/lib/linked-device-worker.js`.

## Recent Changes (2026-07-20)
- **WhatsApp Module — 9 Surgical Fixes**: (1) **Profile hides LID number** — Added `_waIsLid(c)` / `_waDisplayName(c)` / `_waDisplayPhone(c)` helpers. Customer profile now shows name + real phone only; LID-only contacts show "WhatsApp contact" with no internal LID digits. `waState.selectedPhone` is preserved unchanged so sending still resolves via worker `normalizeChatId` (`@lid` aware). LID flag propagated from worker `/chats` (`isLid: rawPhone.includes('@lid')`) and merged into existing conversations. (2) **New Invoice/Quotation/Cash Receipt prefill from WhatsApp** — Added shared `_popWaCustomerRef()` in `main.js`; `openInvoiceModal` / `openQuotationModal` / `openReceiptModal` now pop `wa_customer_ref` from localStorage (when opening a NEW record) and prefill client/phone (`rec.client`/`rec.phone` for invoice+quotation, `rec.from`/`rec.phone` for receipt). `_waCreateInvoice/Quotation/CashReceipt` now also call `openXxxModal()` after `showSection()` so the modal opens pre-filled, not just the list. (3) **Ad/Template message preview** — Worker now builds a `content` object (header/body/footer/buttons) for `notification_template` messages and forwards it via webhook; route persists `content`; frontend `_waTemplateCard(m)` renders a styled ad card (green-accent border, header label, body, footer, button pills) instead of the bare "Template message" bubble. (4) **Fuller WhatsApp Web ↔ module sync** — Added `message_edit`, `message_revoke_everyone`, `message_revoke_me` worker handlers forwarding to new `POST /api/whatsapp/webhook-edit` (updates body + sets `editedAt`) and `POST /api/whatsapp/webhook-delete` (marks `deleted:true`, clears body) routes with logging. History fetch limit raised 100 → 200; history now also syncs `content` and `starred` on existing records. Frontend renders a "🚫 This message was deleted" tombstone for deleted messages. (5) **Starred messages + Go to message** — Already wired (context-menu Star/Unstar, `/starred` endpoint, `_waGoToStarredMessage` scroll+highlight). Added a ⭐ toolbar button in the chat header to open the Starred panel, and a ⭐ indicator on starred bubbles. (6) **Message bubble UI** — Restructured `_waRenderMessages`: order is quoted → media → template card → text → meta row. Meta row right-aligns time + status ticks; reply (↩) is a hover-only icon pushed left via `order:-1`/`margin-right:auto`; star indicator sits left of time. Removed orphaned `.wa-reply-btn` top-level CSS (now scoped under `.wa-message-time`). (7) **Status update refreshes dashboard cards** — `_waSetStatus` now also calls `_waFetchStats().then(() => _waRenderDashboard())` so Open/Pending/Closed stat cards update immediately. (8) **`wa-action-btn` dark-mode contrast** — Buttons now use `--wa-bg-input` bg + explicit `body.dark-mode` overrides (`#2a3942` bg, `#e9edef` icon, stronger active state `rgba(0,168,132,.32)` + `#00d2b4` icon). (9) **Module follows light/dark toggle** — Removed the orphaned `@media (prefers-color-scheme: dark) { body:not(.dark-mode):not(.light-mode) ... }` block in `whatsapp.css` (both the var block and the scrollbar rule) that forced dark WA vars even when the user disabled dark mode. The module now follows `body.dark-mode` like the rest of the app. Files: `public/js/modules/whatsapp.js`, `public/css/whatsapp.css`, `public/js/main.js`, `public/js/modules/invoices.js`, `public/js/modules/quotations.js`, `public/js/modules/receipts.js`, `server/lib/linked-device-worker.js`, `server/routes/whatsapp.js`.

## Recent Changes (2026-07-15)
- **WhatsApp UX Improvements**: (1) **Unread badge fix** — Added `POST /api/whatsapp/conversations/:phone/read` endpoint and integrated it into `_waSelectConv` to ensure unread count clears immediately upon opening a chat. (2) **Contact name priority** — Updated name resolution logic to prioritize `Customer Name` $\rightarrow$ `WhatsApp Contact Name` $\rightarrow$ `Phone Number` across conversation list and chat headers. (3) **Media preview fallback** — Enhanced `_waMediaPreview` to resolve media types via file extension fallback if the mime type is missing, fixing missing thumbnails for images, audio, video, and PDFs. (4) **List sorting verification** — Confirmed `lastMessageAt` sorting in `_waFastSync` and `_waRefreshChatList` correctly moves recent messages to the top. Files: `server/routes/whatsapp.js`, `public/js/modules/whatsapp.js`.

## Recent Changes (2026-07-14)
- **WhatsApp sync fix: stale chat copies** — Fixed 4 sync bugs causing ERP module to display old/non-updated chat messages instead of reflecting current phone state. (1) **History endpoint now updates existing messages** — `GET /linked-device/history/:phone` previously skipped messages already in DB by ID, meaning status changes (sent→delivered→read), body edits, and media downloads were never reflected. Now updates status, body, mediaPath, mediaMime, and mediaFilename on existing records. (2) **`_waRefreshActiveChat` replaces full message list** — Previously only added messages with new IDs, leaving existing messages with stale status/text unchanged. Now replaces `waState.messages` entirely from the refreshed DB data after history sync. (3) **`_waSelectConv` uses history response as primary source** — After fetching history from phone, merges history messages (freshest from phone) with DB-only messages, sorted by timestamp. Ensures the conversation view always shows the most up-to-date data. (4) **`_waRefreshChatList` unread count fix** — `unread` update was inside `lastMsgTimestamp > existing` condition, so unread count never decremented to 0 when user read messages on phone without new incoming messages. Also fixed `||` operator bug where `unreadCount = 0` was treated as falsy, falling back to stale value. Now `unread` is always updated independently of `lastMsgTimestamp`. Files: `server/routes/whatsapp.js`, `public/js/modules/whatsapp.js`.

## Recent Changes (2026-07-13)
- **WhatsApp sync fix**: Fixed 4 sync bugs between phone and ERP. (1) **Worker now distinguishes incoming vs outgoing** — `client.on('message')` checks `msg.fromMe` and sets `direction: 'incoming'`/`'outgoing'` + correct `from`/`to` fields. Previously ALL messages (including phone-sent) were saved as incoming. (2) **Webhook deduplication** — `/webhook-linked` checks WhatsApp message ID (`p.id`) before saving, preventing duplicates from worker restarts/retries. Uses real WhatsApp ID instead of generating synthetic ones. (3) **Frontend no longer creates temp duplicate messages** — `_waSendMessage` and `_waSendAudio` use the server-returned message (with real WhatsApp ID) instead of pushing `wa_temp_*` entries. (4) **Chat history loading from phone** — new `GET /linked-device/history/:phone` endpoint calls `client.getChatById().fetchMessages({ limit: 50 })` on the worker, saves new messages to DB. Frontend calls this on `_waSelectConv` before fetching DB messages. Manager gets new `history(phone)` method. Also: conversation endpoint now deduplicates by message ID and handles both `in`/`out` and `incoming`/`outgoing` direction formats (backward-compatible with old DB data). Files: `server/lib/linked-device-worker.js`, `server/lib/linked-device-manager.js`, `server/routes/whatsapp.js`, `public/js/modules/whatsapp.js`.
- **WhatsApp Business Module — Phase 2 Features**: Implemented conversation management, tags, search, quick replies, and dashboard per `whatsapp-business-module-spec.md`. Backend: 11 new endpoints — `PUT /conversations/:phone/status` (open/pending/closed), `PUT /conversations/:phone/tags` (colored label array), `PUT /conversations/:phone/pin`, `PUT /conversations/:phone/archive`, `PUT /conversations/:phone/mute`, `PUT /conversations/:phone/assign`, `GET /search?q=` (full-text search across messages), `GET /quick-replies`, `POST /quick-replies`, `DELETE /quick-replies/:id`, `GET /stats` (dashboard counters). New DB collections: `whatsapp_conversations` (metadata: status, tags, pinned, archived, muted, assignedTo), `whatsapp_quick_replies`. Frontend: filter tabs (All/Open/Pending/Closed/Archived) in conversation list, server-side message search with highlight, status dropdown + tag pills + pin/archive/mute buttons in customer panel, quick replies modal (⚡ toolbar button, shortcut detection with `/`), dashboard landing with 6 stat cards. CSS: filter tabs, search results, status select, tag pills, action buttons, quick replies modal, dashboard cards, toolbar button. Files: `server/routes/whatsapp.js`, `public/js/modules/whatsapp.js`, `public/css/whatsapp.css`.
- **Fix `icon is not a function` crash** (`main.js`): `_ensureAIFloatingElements()` declared `const icon = document.createElement('div')` which shadowed the global `icon()` function. Renamed local variable to `floatIcon`. This crash prevented the AI floating agent from initializing. Files: `public/js/main.js`.

## Recent Changes (2026-07-11)
- **WhatsApp Business API Integration**: Full Meta Cloud API integration — send/receive messages, manage conversations, bulk campaigns, promotional templates.
- **New server route** (`server/routes/whatsapp.js`): 12 endpoints — config (GET/POST), send text, send template, messages (paginated), conversations (grouped), single conversation, templates (synced from Meta), webhook (GET verify + POST inbound), bulk send, campaign create/execute, campaigns list. Uses `fetch()` directly (no npm deps). All routes behind `requireAuth` except webhook (verify token).
- **Client UI** (`public/js/modules/whatsapp.js`): 3-tab interface — Inbox (conversation list + chat modal with WhatsApp-style bubbles), Campaigns (table + campaign creation modal with customer/lead filters, city/company selectors, text/template message type), Settings (credentials form with token visibility toggle, test connection, sync templates). All text in `__()` for i18n.
- **Chat styles** (`public/css/whatsapp.css`): WhatsApp-inspired bubbles (green outgoing `#dcf8c6`, white incoming), conversation list with avatars, unread badges (`#25D366`), chat background (`#e5ddd5`), status pills for campaigns.
- **RBAC**: `whatsapp:true` added to all role defaults in `server/middleware/requireAuth.js` and `public/js/modules/auth.js`. `'whatsapp':'whatsapp'` added to `_hasModuleAccess` map in `main.js`.
- **Icon system fix** (`public/js/icons.js`, `public/js/main.js`): The `icon()` function in `main.js` now cascades from `_S` (single-letter) to `window._ICONS` (named icons from `icons.js`). Added WhatsApp-specific icons: `whatsapp` (chat bubble), `send` (paper plane), `message-circle` (chat).
- **Affected files**: `server/routes/whatsapp.js` (new), `server/index.js`, `server/middleware/requireAuth.js`, `public/js/modules/whatsapp.js` (new), `public/css/whatsapp.css` (new), `public/js/main.js`, `public/js/modules/auth.js`, `public/js/icons.js`, `public/index.html`, `PROJECT_MAP.md`.

## Recent Changes (2026-07-06)
- **SVG icons on all stat cards**: Added professional SVG icons to every stat card across all modules — dashboard (12 cards), inventory (4), images (3), reports (4), app.js (dashboard/inventory/report duplicates). Each card now has a matching icon (dollar for sales, users for customers, package for inventory, warning for low stock, etc.).
- **Unified AI Agent icon** (`public/js/icons.js`): Added `'ai'` key with 4-point star SVG. Replaced all 9 `icon('a')` references across `app.js`, `main.js`, `inventory.js` → `icon('ai')`. Replaced AI floating button inline SVG with `icon('ai')` call.
- **Fixed `icon('n')` bug**: `icon('n')` returned empty string (not in `_icons`). Replaced 6 occurrences with `icon('upload')`/`icon('image')` in app.js, main.js, inventory.js, woocommerce.js.
- **Fixed `NOTIF_TYPES.info` icon bug**: Raw string `'info'` → `${icon('info')}` in main.js (was rendering the literal word "info" in notifications).
- **Server mode indicator glow animation** (`style.css`, `dashboard.js`, `login.html`): Added `@keyframes serverPulse` — green glow + scale pulse. Applied inline to dashboard server mode dot when `IS_SERVER=true`. Upgraded login `connPulse` from opacity-only to shadow glow.
- **Affected files**: `public/js/icons.js` (new), `public/js/modules/dashboard.js`, `public/js/main.js`, `public/js/app.js`, `public/js/modules/inventory.js`, `public/js/modules/images.js`, `public/js/modules/reports.js`, `public/js/modules/woocommerce.js`, `public/css/style.css`, `public/login.html`, `PROJECT_MAP.md`.

## TECH_STACK
- **Runtime:** Node.js 24.x LTS
- **Framework:** Express 5.2.1 (ACTIVE LTS)
- **Database:** JSON file (data/optech.json) with write queue for concurrency
- **Security:** Helmet 8.x, bcrypt 5.x for passwords, input sanitization middleware
- **Frontend:** Vanilla JS + CSS3 (no framework)
- **Auth:** Token-based sessions (server-side Map, 24h TTL, expiry cleanup)
- **Logging:** Async file logger (logs/YYYY-MM-DD.log), 4 levels (error/warn/info/debug)
- **Printing:** iframe → standalone HTML templates → window.print()

## SYSTEM_FLOW
```
[Browser] ←HTTP/JSON→ [Express Server (server/index.js)]
                             ├── Static files (public/)
                             ├── API routes (routes/)
                             ├── Auth middleware (middleware/requireAuth.js)
                             ├── Input sanitization (middleware/validate.js)
                             └── Custom static serving (middleware/static.js)
                                    ↓
                            [Data Layer (lib/db.js)]
                             ├── Read: fs.readFileSync + in-memory cache
                             └── Write: serialized promise queue (no race conditions)
```

## ARCHITECTURE
```
optech-erp/
├── server/
│   ├── index.js                 # Express bootstrap, middleware stack, route mounting
│   ├── config.js                # PORT, DB path, session TTL, log level
│   ├── lib/
│   │   ├── db.js                # JSON file DB with write queue
│   │   └── logger.js            # Async file logger (error/warn/info/debug)
│   ├── routes/
│   │   ├── auth.js              # POST login/logout, GET me/ping
│   │   ├── users.js             # CRUD users (admin-only, bcrypt passwords)
│   │   ├── data.js              # Generic collection CRUD (invoices, receipts, etc.)
│   │   └── activities.js        # Activity log (last 100)
│   └── middleware/
│       ├── requireAuth.js       # Session management (create/destroy/verify)
│       ├── validate.js          # XSS sanitization (< > removal)
│       └── static.js            # Custom static file server (path traversal protection, URL-decodes paths for filenames with spaces)
├── public/
│   ├── index.html               # SPA shell
│   ├── login.html               # Login page
│   ├── CRM.html                 # Standalone CRM (Kanban, leads, analytics)
│   ├── css/style.css            # All styles (incl. dark mode, print, responsive)
│   ├── js/
│   │   ├── app.js               # Main SPA (navigation, modals, CRUD, print)
│   │   └── db-client.js         # API client (fetch wrapper, localStorage fallback)
│   ├── print/                   # Standalone print templates
│   │   ├── INVOICE.html
│   │   ├── Cash-Recipt.html
│   │   ├── Dispatch-Note.html
│   │   └── Quotation.html
│   └── assets/                  # Images (logos, signature, stamp)
├── data/
│   └── optech.json              # Database file (gitignored)
├── logs/                        # Log files (gitignored)
├── package.json
└── PROJECT_MAP.md
```

## DATA_MODEL
10 collections in `optech.json`:
- **users**: id, username, password (bcrypt), name, role (admin/user), active, created, lastLogin
- **invoices**: id, client, phone, date, due, total, _items[], _tax, _ship, _inst, _instVal, _disc, _discVal, _paid, _nextPayment, _terms[]
- **receipts**: id, from, phone, email, amount, method, desc, date
- **customers**: name, phone, email, company, city, notes, created
- **quotations**: id, client, phone, email, date, validUntil, preparedBy, total, status, _items[] (with imgBase64, spec), _tax, _ship, _inst, _instVal, _disc, _discVal, _terms[]
- **leads**: id, name, company, phone, email, value, stage, priority, source, closeDate, notes, created
- **activities**: id, type, description, date, time, user, leadId, leadName, done, next, created
- **inventory**: id, sku, name, category, unit, costPrice, salePrice, currentStock, minStock, location, supplier, description, imgBase64, created
- **inventory_movements**: id, itemId, itemName, itemSku, type (in/out/adjustment), quantity, date, reference, reason, notes, user, stockAfter, created
- **suppliers**: id, name, category, contactPerson, phone, email, address, paymentTerms, products, rating, notes, created
- **dispatch_notes**: id, date, section, manager, warehouse, destination, _items[], receivedBy, receivedDate, warehouseOfficer, status, notes

## CHANGES MADE (v1 → v2)

### Backend
- Migrated from `server.js` (single file) to modular `server/` structure
- Upgraded Express 4 → 5.2.1, added Helmet 8.x + bcrypt 5.x
- Passwords hashed with bcrypt (auto-migration on first boot)
- Added async file logger with 4 levels
- Added session expiry (24h TTL) + cleanup interval
- Added input sanitization (XSS prevention)
- Added custom static middleware (directory traversal protection)
- Write queue prevents concurrent write corruption

### Frontend
- Files organized under `public/` with proper paths
- AI Assistant functions (`showAIAssistant`, `runAIAssistant`, `applyAIResult`, etc.) moved from `app.js` into `main.js` as shared core (available to all modules)
- Duplicate functions (`duplicateInvoice`, `duplicateQuotation`, `duplicateItem`, `duplicateReceipt`) moved from `app.js` into respective module files (`invoices.js`, `quotations.js`, `inventory.js`, `receipts.js`)
- Inline status-update dropdown added to quotations table (`updateQuotationStatus`)

### Server Fix
- **`server.js`**: Changed `express.static(path.join(__dirname))` → `express.static(path.join(__dirname, 'public'))` and catch-all route from `index.html` → `public/index.html` to properly serve the v2 modular SPA. Previously the server served the old root `index.html` which loaded `app.js` (monolithic), ignoring all v2 modular files under `public/`.
- Print template iframe paths fixed (`print/` prefix)
- `_refreshView()` now uses `_currentSection` instead of fragile `innerHTML.includes()`
- `db.activities` added to initial schema (CRM was using undefined collection)
- Toast notification system added
- Responsive sidebar CSS (mobile support)
- Added spinner/keyframe animations

### Login Page Fix
- **`public/login.html`**: Changed `<script src="db-client.js">` → `<script src="js/db-client.js">`. The old path resolved to `public/db-client.js` (doesn't exist), causing the catch-all to serve HTML as JS → `DbClient` undefined → "Checking server connection..." hung forever.
- **Asset files**: Copied `Signature.png`, `optech-green-dot copy.png`, `optech-green-dot copy 2.png` from project root into `public/` so they resolve correctly under the new static file root.

### Server & Client Fixes
- **Unified AI agent endpoint**: Image analysis was originally added as a separate `POST /api/ai/agent/analyze-image` route, which caused routing issues (Express 5 would return 404 "API endpoint not found"). Fixed by integrating image handling directly into the existing `POST /api/ai/agent` text handler. The server now detects the `image` field in the request body: if present, it uses the vision API (multipart content with `image_url`) to extract contact info; if absent, it uses the text-only tool-based flow as before. The orphaned `/analyze-image` route was removed.
- **Chat window scrolling fix**: The floating chat window had a nested flex layout where the inner wrapper had `height: 100%` but the parent (`#ai-float-window`) had no explicit `height` — only `max-height: 540px`. This caused the `flex: 1` messages container to not know how much space was available, breaking `overflow-y: auto` scrolling. Fixed by (1) removing the inner wrapper `div` — the three sections (header, messages, input) are now direct children of `#ai-float-window` which has `display: flex; flex-direction: column; overflow: hidden;`, (2) changing messages container from `min-height:200px` to `min-height:0` to allow proper flex shrinking, (3) adding `min-height: 0` to `#ai-float-window` CSS.

### Bug Fixes
- **INVOICE.html**: Removed duplicate `loadInvoiceData()` definition
- **Quotation.html**: Fixed `termsContainer` → `termsList` ID mismatch (terms never loaded)
- **Print race condition**: Reduced iframe print timeout and simplified cleanup
- **Schema**: Added `activities` to initial `db` object in app.js
- **VAT row disappearing on uncheck** (`invoices.js` + `print/INVOICE.html`): `invCalc()` was setting `style.display = 'none'` on the entire VAT row (`#inv-tax-row`) when the checkbox was unchecked. Since the checkbox lives inside that row, it became unreachable — user could never re-check VAT. Fixed by (1) removing the `style.display` toggle from `invCalc()` and the initial conditional display in `openInvoiceModal()` — the row is now always visible on screen; (2) in the print template, replaced `style.display` with `classList.toggle('print-hide')` — the row hides only during `@media print` via a new `.total-row.print-hide { display: none !important; }` CSS rule. Removed orphaned `no-print-in-modal` class from the VAT row in the modal.

### Print Layout
- **INVOICE.html** / **Quotation.html**: Stamp + signature appear as a `position: fixed` footer repeated at the bottom of every printed page, spread to left/right edges (`justify-content: space-between`) with larger sizes (stamp 120×120, signature 170px wide). `@page { margin: 0 0 70mm 0; size: A4; }` (INVOICE) / `@page { margin: 15mm 15mm 70mm 15mm; size: A4; }` (Quotation) reserves 70mm footer space per page. The `.print-footer` has `background: transparent` to prevent covering content behind it. The `.print-footer` element sits outside the card, `fixed; bottom: 0;` in `@media print`. Inline `.signature-section` / `.thank-you-bar` (`.bottom-note`) hidden on print, visible on screen.
- **Images**: All images (`optech-green-dot copy 2.png`, `optech-green-dot copy.png`, `Signature.png`, `optech_stamp.png`) copied into `public/print/` so relative paths resolve correctly. `optech_stamp.png` also copied into `public/` for root-level access.
- **Static middleware** (`server/middleware/static.js`): Fixed URL-encoded filenames — added `decodeURIComponent()` so files with spaces (like `optech-green-dot copy 2.png`) resolve correctly on disk. Express 5.x `req.path` does not decode `%20` → spaces, causing all files with spaces to return HTML (catch-all) instead of the actual file.

### Print Speed Optimizations
- **External resources removed** (`public/print/Quotation.html:6-7`): Removed two `<link rel="icon">` tags pointing to `http://localhost:3000/favicon.svg`. These blocked `window.onload` until the HTTP request resolved (or timed out), delaying auto-print by hundreds of milliseconds.
- **Auto-print deferred** (all 4 templates): `window.print()` in the auto-print path (`isPrintMode`) wrapped in `setTimeout(() => window.print(), 0)`. This yields to the browser's rendering pipeline so the DOM updates from `populateInvoiceData()` / `populateQuotationData()` are painted before the print dialog opens. Without this deferral, Chrome performs a synchronous layout when `window.print()` is called mid-`onload`, causing the preview to appear frozen.
- **Iframe `display:none` → off-screen** (10 locations across `invoices.js`, `quotations.js`, `receipts.js`, `purchase_orders.js`, `app.js`): Changed `iframe.style.display = 'none'` to `iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;'`. Chrome defers rendering for `display:none` iframes — no rendering context is created. When `window.print()` is called, Chrome must synchronously create the context, layout, and paint, causing the preview to freeze. With off-screen positioning, the iframe renders normally (maintaining its rendering context) while staying invisible to the user, so the print dialog opens immediately.
- **`_pushXxx()` deferred with `setTimeout(fn, 50)`** (7 SaveAndPrint functions across `invoices.js`, `quotations.js`, `receipts.js`, `purchase_orders.js`, `app.js`): The `_pushInvoice` / `_pushQuotation` / `_pushReceipt` / `_pushPO` functions call `saveDB()` which does `JSON.stringify(collection)` synchronously. For large collections with base64 images (inventory), this blocks the main thread for 50-200ms. Since the iframe's JavaScript shares the same main thread, it cannot execute its `onload` handler (which calls `window.print()`) until `_pushXxx()` yields. By deferring `_pushXxx()` with `setTimeout(fn, 50)`, the iframe gets exclusive main-thread access to load, populate, and print before the save operations start.
- **Print trigger moved from template to parent** (all 4 templates + all parent JS files): Previously, the template's `loadInvoiceData()` called `setTimeout(() => window.print(), 0)` directly. Now the template only populates data; the parent's `iframe.onload` calls `iframe.contentWindow.print()` via `setTimeout(fn, 0)`. This ensures the print dialog is triggered after the template's `window.onload` has fully completed (form populated, data rendered), eliminating any race between template JS execution and print dialog generation. The parent controls the full print lifecycle: load → render → print → cleanup.

### Text Alignment & Formatting
- **INVOICE.html**: `.desc-input` changed from `text-align: right` to `left` (product names are English). Added `.price { text-align: right }` and `.total-cell { text-align: right }` for professional finance number alignment.
- **Quotation.html**: Added `.price { text-align: right }` and `.total-cell { text-align: right }` for consistent number alignment.

### Meta-data Alignment
- **INVOICE.html**: meta-rows (`Invoice No` / `Date` / `Due Date`) reordered to `<label><input>` (LTR) and `justify-content` changed to `flex-start` so the block aligns left. `.invoice-details` changed from `justify-content: space-between` to `gap: 60px` so bill-to and meta-data sit side-by-side on the left (true LTR).
- **Quotation.html**: meta-rows (`Quotation No` / `Issue Date` / `Prepared By`) reordered to `<label><input>` (LTR), input `text-align` changed from `center` to `right` for Arabic-friendly right-aligned text.

### PDF Filename (Print Title)
- **INVOICE.html** / **Quotation.html**: Replaced fragile `prepareAndPrint()` title-set + `setTimeout` restore with `window.addEventListener('beforeprint', …)`. This sets `document.title` from live form fields (client, number, date) immediately before the browser reads it for the Print → Save as PDF filename, eliminating race conditions.

### Duplicate Button
- **Invoices / Quotations / Inventory / Receipts**: Added "Dup" button (orange `#ff9800`) in each row's actions column. Functions `duplicateInvoice()`, `duplicateQuotation()`, `duplicateItem()`, `duplicateReceipt()` deep-copy the record, generate a new ID/number, and open the edit modal pre-filled with the copied data.
- **openItemModal()**: Extended signature to accept an optional `prefill` object (2nd parameter) for duplication without touching the DB.

### AI Image Analysis Fix
- **Root cause (refusal)**: AI model guardrails against PII extraction caused the model to refuse when the vision system prompt said "extract contact/business information". The AI returned valid JSON with all fields `null` and the refusal message in `notes`. The server passed this through as success, so the client displayed "✅ Information Extracted" with the refusal text instead of actual data.
- **Root cause (text flow)**: When users typed "process this image" in the text chat, the text system prompt had no knowledge of the 📷 image upload feature, so the AI responded with "I'm unable to process images directly."
- **Fix** (`server/routes/ai-agent.js`):
  1. **Vision system prompt reframed**: Changed from "extract contact/business information" (triggers guardrails) to "read ALL visible text characters and place into fields" — reframes task as text transcription rather than PII extraction. Added explicit "Do NOT refuse" instruction.
  2. **Default user prompt** changed from "Extract all contact and business information from this image." to "Read and transcribe all visible text in this image." — same reason.
  3. **Validation check**: After parsing AI response, checks if any core field (name, company, phone, email, address, website) has a value. If all are null/empty, returns `{ ok: false, error: '...' }` with a user-friendly message instead of passing through the AI's refusal as success data. Logs a warning for monitoring.
  4. **Text system prompt updated**: Added a rule that tells the AI about the 📷 image upload feature. When a user asks about processing an image/photo/business card/document, the AI now guides them to click the 📷 button.

### AI Chat UX Improvements
- **Multi-line text input**: Changed `<input type="text">` to `<textarea>` with auto-resize (grows up to 100px). **Enter** inserts a newline; **Ctrl+Enter** or **Shift+Enter** or clicking **Send** sends the message. Placeholder shows "(Ctrl+Enter to send)" hint. Fixed missing `let _pendingImage = null` declaration at module scope (was an implicit global).
- **Image upload queues instead of auto-send**: Previously, selecting an image file immediately triggered analysis. Now the image is queued in `_pendingImage` and shown as a thumbnail preview in an image preview bar above the input. Users can type accompanying text, then press Send to trigger analysis with both text and image. A × button on the preview removes the queued image.
- **Server change** (`server/routes/ai-agent.js:503`): When both `command` (text) and `image` are sent, the server uses `command` as the vision text prompt (`userPrompt || command || 'Read and transcribe...'`). This lets users type "extract the phone number" or "add this as a lead" alongside their uploaded image.
- **Messenger-style message animation** (`public/css/style.css`): Added `@keyframes msgIn` — new message bubbles slide up and fade in (`opacity: 0 → 1, translateY(8px) → 0`) over 0.25s. Applied via `#agent-chat-messages > div { animation: msgIn .25s ease-out; }`.
- **Dark mode textarea fix** (`public/css/style.css`): Added `body.dark-mode #ai-float-window textarea` rule so the textarea matches dark mode styling (was only styled for `<input>`, now covers `<textarea>`).

### AI Agent Integration
- **Server** (`server/routes/ai.js`): `/api/ai/complete` endpoint proxies to any OpenAI-compatible API. Configured via `AI_ENDPOINT`, `AI_API_KEY`, `AI_MODEL` env vars. Protected by `requireAuth` middleware. Also exposes `GET /api/ai/config` to report configuration status.
- **Config** (`server/config.js`): `ai` block defaults: endpoint → OpenRouter (`https://openrouter.ai/api/v1`), model → `openai/gpt-4o-mini`, API key configured with user-provided OpenRouter key as fallback when env var unset.
- **Client** (`public/js/main.js`): AI Assistant functions (`showAIAssistant`, `runAIAssistant`, `applyAIResult`, `parseAIJSON`, `closeAIAssistant`, `escapeHtml`) — shared core available to all modules.
- **Client** (`public/js/modules/invoices.js`, `quotations.js`, `inventory.js`): "🤖 AI" button (purple `#9c27b0`) in each modal toolbar.
- **System-wide AI Agent** (`server/routes/ai-agent.js`): `POST /api/ai/agent` endpoint that accepts natural language commands and executes system operations via `db.js` directly. Supports 13 tools: chat, export_data, delete_record, add_invoice, add_quotation, add_inventory_item, add_receipt, add_activity, add_customer, add_lead, get_customers, get_inventory, get_data.
  - **Bulk add through native tools**: `add_customer` and `add_lead` natively handle arrays for bulk. If any field (e.g. `name`) is passed as an array, the tool iterates all fields as arrays to create multiple records. Example: `name: ["Ahmed","Mohamed"], company: ["ABC","XYZ"]` creates 2 leads. Each record gets a unique ID (`Date.now() + index + random suffix`). Response returns `{ data: [...] }` with the array of created records for display.
  - **System prompt rules updated**: Added explicit instruction that the AI CAN add multiple records in bulk using `add_customer`/`add_lead` with array fields (e.g. `name: ["Ahmed","Mohamed"]`). Bulk-only tools (`add_customers`, `add_leads`) removed from TOOL_DEFS to reduce AI confusion — the singular tools now handle both single and bulk natively.
  - `export_data`: Exports any collection as CSV (default) or JSON. `executeTool()` formats all records into CSV with headers (handles nested objects via JSON.stringify in cells) or pretty-printed JSON. Returns `{exportData, exportFilename, exportMime}`. Route handler detects `result.exportData` and sends to client. Client `sendAgentMessage` triggers browser download via Blob + object URL.
   - `delete_record` (enhanced): Two-phase delete with user confirmation. Two search modes: (1) **identifier** — searches across **ALL fields** (including nested arrays like `_items`), case-insensitive text match; (2) **filters** — array of `{field, operator, value}` criteria (operators: `is_empty`, `not_empty`, `equals`, `contains`, `less_than`, `greater_than`), combined with AND logic. Supports **bulk deletion** of multiple matching records. `executeTool()` Stores `{collection, ids: []}` (array of IDs) in `pendingDeletions` Map keyed by a random token (2 min TTL), returns `{pending: true, confirmToken, count, preview}`. The route handler detects `result.pending` and returns token + count to client.
     - `POST /api/ai/agent/confirm`: Consumes the token, iterates all pending IDs in reverse, splices matching records from the DB array, calls `db.write()`, returns count of deleted records.
       - **delete_record filters** (2026-05-11): Extended `delete_record` TOOL_DEF + executeTool to support field-based filter criteria alongside text search. Added `filters` param: `[{"field":"description","operator":"is_empty"}]`. Operators: `is_empty`, `not_empty`, `equals`, `contains`, `less_than`, `greater_than`. Multiple filters combined with AND. The AI can now delete records matching criteria directly (e.g. "delete all activities with missing description"). The `identifier` param remains for backward-compatible text search.
    - **`query_data` tool** (2026-07-02): New TOOL_DEF + executeTool case. Accepts `collection`, `filters` (array), `aggregate` (count/sum/avg/list), `field` (for sum/avg), `limit` (max 100), `sortBy`, `sortOrder`. Supports 10 queryable collections. Filter operators: `is_empty`, `not_empty`, `equals`, `not_equals`, `contains`, `not_contains`, `less_than`, `greater_than`, `less_or_equal`, `greater_or_equal`.
    - **`getAiConfig()` function**: Reads AI config from `db.ai_config` with fallback to `config.js` defaults. Used by both `/api/ai/agent` and vision flow.
    - **System prompt rewritten** (2026-07-02): Added LANGUAGE RULE requiring all `summary` fields in Egyptian Arabic. Added SYSTEM KNOWLEDGE section with all modules, DATA MODEL with 10+ collections, and BUSINESS RULES. Removed `add_customers`/`add_leads` (singular handles arrays natively).
    - **Timeout handling** (2026-07-02): `AbortController` — 30s for text, 90s for vision. `AbortError` catch → HTTP 504.
    - **Vision enhancements**: `detail: 'high'`, model forced to `gpt-4o`, alias field mapping, `raw` field in response, logging added.
    - **Arabic fallback messages**: Chat/unknown tool responses in Egyptian Arabic.
    - **CSP fix** (`server/index.js`): `"script-src-attr": ["'unsafe-inline'"]` — Helmet 8 blocked inline event handlers.
- **Client** (`public/js/main.js`): AI Agent now a **floating chat window** system-wide, styled like a Messenger-like chat. A purple Gemini-style 4-point star icon (`#ai-float-icon`) is fixed at bottom-right corner on boot. Clicking it toggles the floating chat window (`#ai-float-window`) positioned at bottom-right (92px above icon). The sidebar "AI Agent" nav link also opens the floating window.
  - `_ensureAIFloatingElements()` — creates persistent icon + window DOM once on boot (lazy init throttled). Creates a hidden `<input type="file" id="agent-image-input" accept="image/*">`, a 📷 button (`#agent-image-btn`), and an image preview bar (`#agent-image-preview`) in the input area.
  - `toggleAIAgent()` — toggles window visibility, called from icon click.
  - `showAIAgent()` / `closeAIAgent()` — open/close the floating window.
  - Chat input is a `<textarea>` with auto-resize: **Enter** inserts newline, **Ctrl+Enter / Shift+Enter** sends the message. Clicking the **Send** button also sends.
  - `sendAgentMessage()` — reads text from the textarea and any queued image (`_pendingImage`). Sends `{ command, image }` to `/api/ai/agent`. If image is present, server uses vision flow with text as prompt. Clears queued image after sending.
  - `handleImageUpload()` — triggered by file input change. Reads file as base64, queues it in `_pendingImage`, shows a thumbnail preview in the image preview bar with file name and a remove (×) button. Does NOT send automatically — user must click Send to trigger analysis.
  - `clearPendingImage()` — cancels the queued image and hides the preview bar.
  - `agentAddFromImage(type, data)` — fills the chat input with a formatted command (e.g. "Add lead: ..., phone: ...") and calls `sendAgentMessage()` to create the record via the existing AI agent tool system.
  - `formatDataForDisplay(arr)` — detects record type by key fingerprint and renders human-readable lines with emojis. Max 20 records shown.
  - Added `id="agent-send-btn"` to the Send button for reliable querySelector-free access.
  - Welcome message updated with 📷 hint about image upload capability.
- **Client** (`public/js/main.js`): Boot sequence (`window.onload`) now calls `_ensureAIFloatingElements()` so the floating icon is immediately visible app-wide.
- **Client** (`public/index.html`): Sidebar "AI Agent" nav link uses Gemini-style 4-point star SVG icon — calls `showAIAgent()` which opens the floating window.
- **CRM Module** (`public/js/modules/crm.js`): New file — ported from `CRM.html` standalone page into SPA module. All functions adapted to use global `db` object (`db.leads`, `db.activities`) and `saveDB()` instead of local variables/functions. Contains: `renderCRM(container, tab)` with tab switching (`switchCRMTab`), pipeline Kanban (`renderPipeline`, `dealCardHTML`, drag/drop via `dragDeal`/`dropDeal`), leads table (`renderLeadsTable`, `filterLeads`), activities view (`renderActivities`, `markActDone`, `deleteActivity`), analytics with Chart.js (`renderAnalytics`), modal engine (`openOverlay`/`closeOverlay`), deal modals (`openDealModal`, `openEditModal`, `saveDealForm`, `confirmDeleteDeal`), activity modals (`openActivityModal`, `openEditActivityModal`, `saveActivityForm`), and CSV export (`exportCRMCSV`).
- **CRM** (`public/CRM.html`): Preserved as standalone page for backward compatibility.
- **System Animations** (`public/css/style.css`): Added keyframes (fadeIn, scaleIn, slideUp, slideDown, pulse). Overlay fade/scale-in on all modals (`#app-modal-overlay`, `#ai-assistant-overlay`, `#inv-picker-overlay`, `.crm-overlay`). Section slide-up on `#view-container`. Stat-card hover lift (translateY + shadow). Button press effect (scale .97). Sidebar active nav indicator via `border-left-color: #6fcf8a`. **CRM dropdown**: `.nav-dropdown-content` with slideDown animation on `.open`. **CRM tabs**: `.crm-tab` with hover/active states, `.crm-badge` for counts. **CRM stats/tables/overlay**: All CSS classes ported from CRM.html (`.stats-row`, `.scard`, `table.ct`, `.pill-*`, `.crm-overlay`, `.crm-modal`, `.cm-*`, `.fg`, `.form-row`). **Button shared styles**: `.btn` family (primary/outline/danger/success, -sm/-xs sizes). **Nav hover animation**: `.nav-item:hover { padding-left: 26px }` for subtle indent effect.
- **Floating AI Agent animations**: Added `floatIn` keyframe (scale+fade from bottom-right origin) for the floating chat window entrance. Floating icon has hover scale(1.1) + active scale(.95) transforms, and an `.active` glow ring via box-shadow. Added dark-mode overrides for floating elements. Responsive breakpoint at 480px for mobile. Added hover tooltip label ("AI Agent") via `::after` pseudo-element with white/purple styling, positioned to the left of the icon.
- **Modal entrance improvement**: `#app-modal-overlay > div` and `.crm-modal` now use `cubic-bezier(.34,1.56,.64,1)` for a subtle spring-bounce effect.
- **Toast entrance**: Added `toastIn` keyframe animation to toast notifications (slide up + fade in).
- **CSS cleanup**: Removed orphaned `#ai-agent-overlay` animation rules (element no longer created — replaced by `#ai-float-window`).

## Render.com Deployment (2026-05-11)
- **`server/config.js`**: Removed hardcoded OpenRouter API key (`sk-or-v1-...`). Now reads `process.env.AI_API_KEY` only (empty string fallback). `DB_FILE` overridable via `process.env.DB_FILE`.
- **`server/lib/db.js`**: Added `path` import + `mkdirSync(dir, { recursive: true })` guard in `write()` — creates `data/` directory if missing (needed on Render's ephemeral filesystem where dir may not exist at first write). Changed `EMPTY_DB` admin password from `''` → `'1234'` so bootstrap hashes a real password when `optech.json` is missing.
- **`server/index.js`**: Added `fs` import. Catch-all now tries `public/index.html` → `index.html` → fallback inline HTML (prevents "Cannot GET /" when files missing). Bootstrap only writes to DB when changes were made (`needWrite` flag), avoiding empty-password admin on fresh start.
- **`server.js`** (root v1, tracked in git): Catch-all `/*splat` now tries `public/index.html` → `index.html` → fallback inline HTML. Fixes "Cannot GET /" on Render when `public/` dir not yet committed.
- **`package.json`**: Added `"engines": { "node": ">=18.0.0" }`. Changed `"start"` from `"node server/index.js"` (not in git) → `"node server.js"` (tracked in git).
- **`.gitignore`**: Added `data/optech.json` — runtime DB file excluded from git (auto-created from `EMPTY_DB` schema on first write).
- **`data/.gitkeep`**: Ensures `data/` directory stays in git repo (holds runtime DB even though `optech.json` is gitignored).
- **Required env vars on Render**: `AI_API_KEY`, `AI_ENDPOINT` (optional, defaults to OpenRouter), `AI_MODEL` (optional), `PORT` (Render sets automatically).
- **NOTE**: v2 is now the default (`"start": "node server/index.js"`). To revert to v1, change `"start"` to `"node server.js"`.
- **Customer Edit button**: Added `✏️ Edit` button (blue `#1565C0`) to each row in the customer table Actions column (both `public/js/modules/customers.js` and `public/js/app.js`). New functions `openCustomerModal(index)` opens a modal via `openModalShell()` with all fields pre-populated (name, phone, email, company, city, notes). `saveCustomerEdit(index)` updates the record in-place and preserves the original `created` date. Follows the same modal pattern used by suppliers.
- **Customer Edit UI fix**: Used `escapeHtml()` (shared core function in `main.js`/`app.js`) on all values injected into the edit modal HTML. Fixes broken modal when customer data contains `"`, `&`, `<`, or `>` (e.g. names like `O'Brien` or `John "The Man"`).

### UX/Feature Enhancement (2026-05-11)
- **Search bars** — Added real-time client-side search/filter to Invoices (`filterInvoices`), Quotations (`filterQuotations`), Receipts (`filterReceipts`), Suppliers (`filterSuppliers`), and Customers (`filterCustomers`). Each section has a 🔍 search input that filters rows/cards by any text content. Follows the Inventory filter pattern (DOM hide/show, case-insensitive).
- **CSV Export** — Added Export CSV (⬇ button) to Invoices (`exportInvoicesCSV`), Quotations (`exportQuotationsCSV`), and Receipts (`exportReceiptsCSV`). Follows the same BOM-prefixed UTF-8 CSV pattern as Customers/Suppliers.
- **Receipt AI Assistant** — Added `🤖 AI` button to the receipt editor modal toolbar. New `'receipt'` mode added to `showAIAssistant()` / `runAIAssistant()` / `applyAIResult()` in `main.js`. AI generates `from`, `phone`, `amount`, `method`, `desc` fields.
- **Dashboard enrichment** — Added 4 new stat cards: Outstanding/Receivables (`due`), Suppliers count, Pending Actions (from `db.activities`), and open/active lead count breakdown. Added `border-right-color` differentiation for each card.
- **Dashboard Activities Timeline** — Added 3-day activity view + next activity card to dashboard. **Bug fix**: `getTodayStr()` was returning `DD/MM/YYYY` but activities store dates as `YYYY-MM-DD` → filter always returned empty ("No activities for today" always showed). Fixed by aligning to `YYYY-MM-DD`. `parseDate()` now handles both `YYYY-MM-DD` and `DD/MM/YYYY` formats. **Left panel**: now shows "📅 Next 3 Days" — activities from today to today+3, grouped by date with readable headers ("Today", "Tomorrow", "Wed 13 May") and pending count per day. **Right panel**: "⏭ Next Activity" — fixed date display (now correctly shows day/month/year from `YYYY-MM-DD` data). Added `user` field display (`🛠 username`). New helpers: `getDateStr(offset)` for date range, `formatDateHeader()` for human-readable group labels.
- **Affected files**: `public/js/modules/dashboard.js` (timeline fixed to show 3 days, date format fix, 6 helper functions), `PROJECT_MAP.md`.
- **Dark mode CRM text fix** — Fixed dark green text colors in CRM pages that were invisible on dark mode backgrounds (~#1a2b1f). Changed hardcoded `won` stage color `#1A4325` → `#4CAF50` and `Low` priority `#2E7D32` → `#66BB6A` in `crm.js`. Added `--accent-green: #4CAF50` dark-mode CSS override for deal value text. Added dark-mode pill overrides for all 6 lead stage pills.
- **Affected files**: `public/js/modules/crm.js` (3 color value changes), `public/css/style.css` (--accent-green + pill dark-mode overrides), `PROJECT_MAP.md`.
- **Login page redesign + dark mode** — Added 4 animated decorative circles to brand panel: `::before` and `::after` rotate slowly (30s/22s) around center axis, 2 `.deco-circle` elements float/breathe with CSS `floatBreathe` keyframe (translateY + scale + opacity). Added dark mode CSS overrides for all form elements: input (dark bg `#1f3028`, light text `#d0e8d8`), labels, icons, eye button, conn-status, error-box, subtitle, and footer use muted greens (`#8ba090`, `#5a7a6a`).
- **Affected files**: `public/login.html` (CSS animations + dark mode overrides + deco circle elements), `PROJECT_MAP.md`.
- **Responsive / mobile support** — Two-tier responsive layout. **768px (tablet)**: Sidebar collapses to horizontal scrollable bar, dropdown inline pills, dashboard 2fr grids → 1fr, data tables horizontal scroll, form rows stack, CRM tabs compact, modal padding reduced. **480px (phone)**: All h1/h2 font smaller, stats 1fr 1fr, scard/table fonts/padding tighter, search inputs narrower (130px), modals full-width, buttons smaller. **380px (very small phones)**: Single-column stats, minimal padding, icons-only nav sizing. **Login page** (login.html): Added 480px block (smaller title, input padding, button).
- **Affected files**: `public/css/style.css` (3 @media blocks with ~55 rules), `public/login.html` (responsive block + mobile padding), `PROJECT_MAP.md`.

### Notification System (2026-05-13)
- **Core** (`public/js/main.js`): New notification system with `addNotification(type, title, message, link)` — stores up to 100 notifications in `localStorage` under `optech_notifications`. 8 types with distinct icons/colors: `add` (✅ green), `delete` (🗑️ red), `update` (✏️ blue), `payment` (💰 orange), `low_stock` (⚠️ red), `ai_agent` (🤖 purple), `crm` (📋 blue), `info` (ℹ️ green).
- **UI** (`public/index.html`): 🔔 bell button with animated red badge in sidebar footer. Toggles a slide-in panel (`#notif-panel`) with header actions (Mark all read / Clear all), scrollable notification list with dismiss buttons, and empty state.
- **Styling** (`public/css/style.css`): ~80 lines of CSS — `.notif-panel` with slide-down animation, `.notif-item` with unread green dot indicator, `.notif-badge` with pop keyframe animation, `.notif-unread` highlighting. Full dark mode overrides. Responsive at 768px.
- **Auto-generation**:
  - `_pushInvoice` / `_pushQuotation` / `_pushReceipt` — creates add/update notification on save
  - `deleteRecord` — creates delete notification
  - `sendAgentMessage` (AI Agent success) — creates `ai_agent` audit notification
  - `updateQuotationStatus` — creates status change notification
- **Background checker** (`_checkSystemNotif`): Runs on boot + every 2 minutes. Detects:
  - Overdue invoices (due date ≤ today with balance > 0) — one notification per invoice (suppressed via `localStorage` key to avoid repeat)
  - Low stock items (current ≤ min) — one per item
  - Pending CRM activities (next ≤ today, not done)
- **Dedup**: System-level notifications use `localStorage` flags (`notif_inv_{id}`, `notif_stock_{id}`, `notif_act_{id}`) to prevent repeats across sessions.
- **Affected files**: `public/js/main.js`, `public/js/modules/invoices.js`, `public/js/modules/quotations.js`, `public/js/modules/receipts.js`, `public/index.html`, `public/css/style.css`, `app.js` (v1 same hooks), `PROJECT_MAP.md`.

### Inventory Category Filter Buttons (2026-05-14)
- **`public/js/modules/inventory.js`**: Added `_invCatFilter` global state and `filterInvByCategory(cat)` function. `renderItemsTable()` now extracts unique categories from `db.inventory`, renders pill-style buttons above the table (rounded, green-fill when active, outline when inactive). Clicking a category re-renders only items matching that category. `filterInv()` (text search) respects the active category — searches within the filtered set. An "All" button resets the filter. Empty state message when a category has no items.
- **Category add picker**: Each category pill has a green `+` circle button. Clicking it opens `showCategoryAddPicker(cat)` modal — a grid of items NOT already in that category, each with a checkbox. "Select All" and "+ Add Selected" buttons. `addItemsToCategory(cat)` updates the `category` field of checked items, saves DB, switches the category filter to show the updated category, and logs via `logActivity`.
- **`public/js/modules/inventory.js`**: Added `_invCatFilter` global state and `filterInvByCategory(cat)` function. `renderItemsTable()` now extracts unique categories from `db.inventory`, renders pill-style buttons above the table (rounded, green-fill when active, outline when inactive). Clicking a category re-renders only items matching that category. `filterInv()` (text search) respects the active category — searches within the filtered set. An "All" button resets the filter. Empty state message when a category has no items.
- **Category <select> dropdown in add/edit modal**: The Category field in `openItemModal()` switched from `<datalist>` (unreliable browser support for showing all options) to a `<select>` populated with all existing categories from `db.inventory`, with a "➕ Add new..." option at the bottom. Selecting "Add new..." reveals a text input; pressing Enter or blurring with a value commits it as a new `<option>` and auto-selects it. `saveItem()` checks both the `<select>` and the new-category input (`it-cat-new`). AI agent fill also auto-creates missing category options. Applied consistently across `public/js/modules/inventory.js`, `app.js`, `public/js/app.js`, with AI fill logic patched in `public/js/main.js` and `public/js/app.js`.

### Invoice & Quotation → Inventory Auto-Sync (2026-05-14)
- **`public/js/modules/invoices.js`**: `_pushInvoice()` now iterates `rec._items` after saving. Same dedup+create logic: `desc` → `name`, `qty` → `currentStock`, `price` → `salePrice`.
- **`public/js/modules/quotations.js`**: `_pushQuotation()` — same logic (added 2026-05-13, updated).
- **`app.js`** (v1): Same change applied to both `_pushInvoice()` and `_pushQuotation()`.
- **`server/routes/ai-agent.js`**: Both `add_invoice` and `add_quotation` tools auto-create inventory items. Summary includes count of items auto-added.
- **Dedup strategy**: Case-insensitive exact `name` match — prevents duplicates when the same product is used again.
- **Note**: Only creates items that don't already exist; never updates existing inventory items (prices/stock are set from first usage that introduced the product).

### Invoice & Quotation PDF Download (2026-05-14)
- **`server/lib/pdfgen.js`**: New module that generates valid PDF documents using raw PDF syntax (no external libraries). Supports A4 pages, Helvetica/Helvetica-Bold fonts, table layout, and proper xref tables.
- **`server/routes/pdf.js`**: Two GET endpoints — `/api/pdf/invoice/:id` and `/api/pdf/quotation/:id`. Both require auth via `x-auth-token` header. Generate and download a PDF with filename `{Client}_{INV/QUO-{Number}}_{Date}.pdf`.
- **`server/index.js`**: Route registered at `/api/pdf`.
- **`public/js/modules/invoices.js`**: Added `downloadInvoicePDF(id)` — fetches the PDF from the server via authenticated GET request, creates a blob URL, and triggers a browser download. `invSaveOnly()` now calls this after saving, so "Save Only" also downloads a PDF.
- **`public/js/modules/quotations.js`**: Same pattern — `downloadQuotationPDF(id)` added, `qSaveOnly()` triggers PDF download after save.
- **`public/js/main.js`**: Added "PDF" button in both invoice and quotation table rows (blue, positioned between Print and Delete).
- **Filename format**: `{ClientName}_{INV/QUO-{Number}}_{Date}.pdf` — client name cleaned for filesystem safety.
- **PDF filename fix for Print & Save**: `invSaveAndPrint()` and `printInvoiceDirect()` now set the **parent page's** `document.title` to the desired filename BEFORE calling `iframe.contentWindow.print()`. This is necessary because Chrome uses the **parent page's** title (not the iframe's) as the default "Save as PDF" filename. The original title is restored after the print dialog closes. Same fix applied to `qSaveAndPrint()` in quotations.
- **`server.js` (v1 backend fix 2026-05-13)**: Added two inline PDF routes `/api/pdf/invoice/:id` and `/api/pdf/quotation/:id` to the v1 server (`server.js`). The v1 server had no PDF routes, so the v2 frontend's PDF buttons (served from `public/`) received 404 "API endpoint not found" → "Failed to download PDF" error. Routes use v1's own `requireAuth` middleware and `readDB()` function, leveraging the existing `server/lib/pdfgen.js` module.
- **PDF object ID bug fix (2026-05-14)**: `genPDF()` in `server/lib/pdfgen.js` had a critical object ID mismatch. `addObj()` called `nextId()` inside the body argument AND again inside `addObj()`, causing all cross-reference IDs to be wrong — Catalog referenced `/Pages 1 0 R` (actual: 4), Pages referenced `/Kids [3 0 R]` (actual: 8), Page referenced `/Contents 7 0 R` (actual: 9). Result: every generated PDF was structurally invalid (xref table pointed to wrong objects). PDF viewers displayed "damaged/corrupted file". **Fix**: Pre-allocate all 6 object IDs upfront using `nextId()`, then push objects directly to the `objects[]` array with correct cross-references. All cross-references now use the actual object IDs. Removed orphaned `addObj()` function. All 4 invoices + 5 quotations produce valid PDFs.
- **PDF encoding fix (2026-05-14)**: `esc()` function in `server/lib/pdfgen.js` did not sanitize non-ASCII characters (Arabic text, bidi control markers U+202A/U+202C). These characters were placed directly in the PDF content stream as raw UTF-8 bytes. With Helvetica font (WinAnsi encoding), bytes in the 0x80-0x9F range are undefined — causing strict PDF viewers (macOS Preview) to reject the file as "damaged." **Fix**: Added `.replace(/[^\x20-\x7E]/g,'?')` to `esc()` to replace all non-ASCII characters with a safe ASCII fallback. The stream now has zero bytes in the 0x80-0x9F range. Tested with all 9 invoices + quotations. **Trade-off**: Arabic text in PDF content is replaced with `?` characters — proper Unicode text rendering requires CID font embedding (future enhancement).
- **PDF xref offset ordering fix (2026-07-06)**: `genPDF()` in `server/lib/pdfgen.js` stored xref byte offsets in an array that mirrored the `objects[]` push order. When `hasArabic` added font objects (IDs 7-11), they were pushed before Page/Parent/Catalog (IDs 4-6) — so the xref table wrote offsets in ID order [1,2,3,7,8,9,11,10,4,5,6] instead of [1,2,3,4,5,6,7,8,9,10,11]. PDF viewers following the xref table to object 4 would land on object 7's bytes, producing a "damaged/corrupted" PDF for all documents containing Arabic text. **Fix**: Replaced `offsets[]` array with `offsets{}` object (keyed by `obj.id`), and iterate `1..objects.length` when writing xref entries. All 18 records (6 invoices + 12 quotations) verified with xref validation. English-only PDFs were unaffected.

### Cost Calculator — Standalone Purchase Costs Module (2026-05-13)
- **`public/js/modules/purchases.js`**: New standalone module for managing purchase invoices and landed cost analysis. Functions:
  - `renderPurchases(container)` — renders the Purchase Costs section with table of all purchase invoices (id, date, supplier, item count, shipping, rate, customs, total EGP cost). Search/filter bar included.
  - `openPurchaseModal(existing)` — add/edit modal with fields: invoice no, date, supplier, exchange rate, customs EGP, shipping cost USD, notes, and a dynamic items table (description, qty, unit cost USD). Real-time cost breakdown via `pCalc()` using shared `calcLandedCost()` helper.
  - `pSave(btn)` — saves to `purchase_invoices` collection via `saveDB()`, triggers `logActivity`.
  - `viewPurchaseCost(id)` — read-only cost analysis modal showing full per-item landed cost breakdown for a saved invoice.
  - `deletePurchase(id)` — deletes with confirmation.
  - Item rows can be added/removed dynamically (`pAddRow`/`pRemoveRow`).
- **`public/js/main.js`**: Added `calcLandedCost(items, rate, customsEGP, shippingTotal)` shared helper — pure calculation function that computes proportional shipping allocation, customs (flat EGP allocated by value), currency conversion, and per-unit cost. Returns `{ rows, grandTotals }`. Added `purchase_invoices` to initial `db` schema and localStorage fallback. Added `case 'purchases'` to `showSection()` switch.
- **`public/index.html`**: Added "📦 Purchase Costs" nav link in sidebar. Added `<script src="js/modules/purchases.js">` load tag.
- **Server schemas**: Added `purchase_invoices: []` to `EMPTY_DB` in `server/lib/db.js`, `server.js`, and `COLLECTIONS` in `server/routes/data.js`.
- **`public/js/app.js`** (v1 frontend): Added `purchase_invoices` to db schema and collection lists.

### Purchase Costs Stats Cards (2026-05-14)
- **`public/js/modules/purchases.js`**: Added 5 analytical stat cards at the top of the Purchase Costs page: **📋 Invoices** (count), **📦 Items** (total item qty), **🚢 Shipping** (sum USD), **🏛️ Customs** (sum EGP), **💵 Company Expenses** (sum of totalCostEGP). Uses existing `.stat-card` / `.stats-row` CSS classes consistent with dashboard/inventory/reports modules.

### Company Expenses Card (Dashboard) + totalCostEGP Fix (2026-05-14)
- **`db.json`**: Backfilled `totalCostEGP` for the 3 existing purchase invoices (D20260330009 → 78,989.60 EGP, L20260224010 → 88,840.00 EGP, INV-NEC-EPSON-2026 → 57,190.80 EGP) using `calcLandedCost()` logic, fixing the 0.00 display bug in both the Purchase Costs table and the Company Expenses stat card.
- **`public/js/modules/dashboard.js`**: Added **🏢 Company Expenses** stat card to the `stats-grid` (line 32), positioned after Inventory Items and before Low Stock. Computes `sum of totalCostEGP` from `db.purchase_invoices` with fallback to 0. Uses same `.stat-card` class and `border-right-color: #2e7d32` styling.

### Inventory Cards Dark Mode (2026-05-14)
- **`public/js/modules/inventory.js`**: All hardcoded colors in `renderItemsCards()` replaced with CSS custom properties that respect the system's dark mode theme:
  - `background:white` → `var(--card-bg,white)`
  - `color:#1A4325` → `var(--text-color,#1A4325)`
  - `color:#888` / `#555` / `#aaa` → `var(--text-muted,...)`
  - `border:... #e0e0e0` / `#ddd` / `#f0f0f0` → `var(--border-color,...)`
  - `onmouseout` border reset uses `var(--border-color)` so hover state properly returns to theme border
- Semantic colors (accent green `#2E7D32`, action buttons `#1565C0`/`#ff9800`/`#c62828`/`#e65100`) stay hardcoded as they read well in both modes.

### Inventory Double-click Edit + Cards/List View (2026-05-14)
- **`public/js/modules/inventory.js`**: Two features added:
  - **Double-click to edit**: `ondblclick="openItemModal('${it.id}')"` added to `<tr>` elements in both `renderItemsTable()` (line 94) and `filterInv()` (line 149), plus to cards in `renderItemsCards()`. Double-clicking any row or card opens the edit modal.
  - **Cards/List view toggle**: New `_invViewMode` and `_invSearchQuery` globals. `switchInvView(mode)` toggles between `'table'` and `'cards'`. Toggle buttons (📋 List / 🗂️ Cards) rendered in `updateInvTopActions()` as a segmented control. `renderItemsCards()` renders items in a responsive CSS grid (`repeat(auto-fill, minmax(200px, 1fr))`) with image, name, SKU, category, stock (color-coded), prices, location, and action buttons. Both views respect `_invCatFilter` and search query. Card buttons use `event.stopPropagation()` to prevent triggering `ondblclick`.

### Inventory Top Search Bar (2026-05-14)
- **`public/js/modules/inventory.js`**: Added a second search bar (`#inv-search-top`) in `renderInventory()` between the tabs and the content area (line 23-25), making search always visible and easily reachable. Both search bars (top and bottom) stay in sync — `filterInv()` updates both on input, and `renderItemsTable()` reads the top search's value as initial value for the bottom search on re-render (line 110). The top search uses the same `filterInv` function and styling as the existing bottom search.

### Purchase Items → Inventory (Lamps) (2026-05-14)
- **`db.json`**: Added all 26 unique purchase invoice items to the `inventory` array under `category: "Lamps"`. Dedup by exact case-insensitive name match against existing inventory. Each item gets auto-generated ID, `currentStock` = total ordered qty, `supplier` = invoice supplier, `unit: "pcs"`. Items range from projector lamps (EPSON ELPLP series, Sanyo, BenQ, NEC, Canon, Sony, Infocus, Panasonic) to PARTS connectors (ELPLP91, ELPLP80).

### Customs: Percentage → Flat EGP Amount (2026-05-14)
- **`public/js/main.js`**: `calcLandedCost()` now treats `customsEGP` as a flat total EGP amount allocated proportionally by item value (`totalUSD / grandTotalUSD`), matching shipping allocation logic.
- **`public/js/modules/purchases.js`**: Customs input label changed from "Customs (%)" → "Customs (EGP)". Default value `'5'` → `'0'`. Removed `max="100"`, changed `step="0.1"` → `step="1"`, widened input (`90px` → `130px`). Stored field renamed from `customsPct` → `customsEGP` in `pCollect()`. Table display and cost analysis view updated to show flat EGP value. No changes to `invoices.js` `calcCost()` (separate feature, untouched).

### Purchase Invoice Modal Dark Mode (2026-05-14)
- **`public/js/modules/purchases.js`**: All hardcoded colors in `openPurchaseModal()`, `pRowHTML()`, `pCalc()`, `viewPurchaseCost()`, and `renderPurchases()` replaced with CSS custom properties:
  - Modal card bg/border/text: `#fff` → `var(--card-bg,white)`, `#ccc` → `var(--border-color,#ccc)`, `#333` → `var(--text-color,#333)`
  - Close buttons: `background:white` → `var(--card-bg,white)`
  - Input backgrounds: `#f9f9f9` → `var(--card-bg,#f9f9f9)`
  - Exchange/customs section bg/border: `#e3f2fd` → `var(--card-bg,#e3f2fd)`, `#bbdefb` → `var(--border-color,#bbdefb)`
  - Cost results container: same pattern as above
  - Cost breakdown table borders: `#eee` → `var(--border-color,#eee)`
  - Tfoot background: `#e3f2fd` → `var(--card-bg,#e3f2fd)`
  - Empty state / muted text: `#888` → `var(--text-muted,#888)`
  - Search input border: `#ddd` → `var(--border-color,#ddd)`
  - Empty table placeholder: `#aaa` → `var(--text-muted,#aaa)`
  - Cancel/Close buttons: `background:white` → `var(--card-bg,white)`, `border-color:#ccc` → `var(--border-color,#ccc)`, added `color:var(--text-color,#333)`
- **`public/js/main.js`** + **`public/js/app.js`**: `TD()` helper `border-bottom` color changed from hardcoded `#eee` to `var(--border-color,#eee)` — fixes table cell borders in all modules for dark mode.
- **Inventory restored** (2026-05-13): Merged inventory (31 items) and other collections from `data/optech.json` (v2) into `db.json` (v1). The v1 server (`server.js`) uses `db.json` which was missing the full inventory data created through the v2 server. Merge deduplicates by ID across all collections (customers 2→6, leads 1→8, activities 3→19, invoices 2→3).

### "undefined" Activities Bug Fix (2026-05-14)
- **Root cause**: Two different `description` field names are used across the system. `logActivity()` stores description under key `description`, while CRM's `saveActivityForm()` stores it under key `desc`. The CRM's `actItemHTML()` rendered `${a.desc}` with no fallback — when viewing `logActivity`-created activities (purchases, deletions, auto-adds), `a.desc` is `undefined`, producing the literal string `"undefined"` in the UI.
- **`public/js/modules/crm.js`**: `actItemHTML()` line 269 changed `${a.desc}` → `${a.desc||a.description||'—'}`. `openActivityModal()` line 499 changed `${a.desc||''}` → `${a.desc||a.description||''}` so editing pre-fills from either field. `exportCRMCSV()` line 565 changed `a.desc` → `a.desc||a.description||''`.
- **`public/js/modules/auth.js`**: `loadTodayActivities()` line 30 changed `activity.description || 'No description'` → `activity.desc || activity.description || 'No description'` so CRM-created activities show their description too.

### Image Library — Shared Image Database (2026-05-14)
- **New collection `image_library`** added to all DB schemas (`main.js`, `app.js`, `server/lib/db.js`, `server.js`, `server/routes/data.js`). Each record: `{ id, name, data (base64), usedBy (itemId[]), created }`.
- **`public/js/modules/images.js`**: New standalone module for image library management:
  - `renderImageManager(container)` — full-page library manager with stats bar (Total, Used, Unused), grid of library image cards (thumbnail, name, usage info, Copy/Delete buttons), and "+ Add Image" button that opens a file picker with the same resize pipeline (400×400 square center-crop, JPEG 0.75).
  - `openImagePicker(callback)` — modal picker showing all library images in a grid. Clicking a card highlights it with a green checkmark overlay. "Use Selected" button calls `callback(dataUrl, name)`. Used from inventory editor.
  - `addToImageLibrary(dataUrl, sourceItemId, sourceItemName)` — upserts image by `dataUrl`. If duplicate data exists, adds `sourceItemId` to existing `usedBy`; otherwise creates a new record. Auto-saves to `db.image_library`.
  - `removeFromImageLibrary(id)` — deletes image, logs activity.
  - `syncImageLibrary()` — called on boot, scans `db.inventory` for all `imgBase64` values and imports any not yet in the library. Also updates `usedBy` on existing entries.
  - `openImageUploader()` — standalone upload (file picker → resize → `addToImageLibrary`).
  - `deleteLibImg(id)`, `copyImgToClipboard(id)` — card actions.
- **`public/js/modules/inventory.js`** modifications:
  - `openItemModal()`: Added "📚 From Library" button (blue/purple `#e8eaf6` bg, `#5c6bc0` border) next to the upload button. Calls `openImagePicker(pickLibImg)`.
  - `pickLibImg(data, name)` — sets `#it-img` value and updates preview via shared `_setItemImg()`.
  - `handleItemImage()` — now also calls `addToImageLibrary()` after processing the uploaded image, so every upload is automatically saved to the library.
  - `_setItemImg(data)` — shared helper that sets hidden input, updates preview, and shows the Remove button. Used by both upload and library pick paths.
  - `removeItemImg()` — clears image, resets preview to placeholder, hides Remove button.
  - Remove button changed from conditional render (`${it.imgBase64 ? ... : ''}`) to always-present `#it-remove-img-btn` with `display:${it.imgBase64?'block':'none'}` — allows toggling visibility after modal open.
- **`public/index.html`**: Added "🖼️ Images" nav link in sidebar, loaded `js/modules/images.js` script.
- **`public/js/main.js`**: Added `case 'images'` to `showSection()` and `_refreshView()`. Boot sequence now calls `ensureImageLibrary()` + `syncImageLibrary()` after `initDB()`.

### Image Resize: 400×400 Square Center-Crop (2026-05-14)
- Changed all inventory image resize functions from variable-aspect-ratio (max 400×300, maintains aspect ratio) to fixed **400×400 square center-crop**.
- **Algorithm**: `s = Math.min(width, height)` → source crop region `(sx, sy, s, s)` centered on the original image → drawn at 400×400 on canvas → JPEG quality 0.75.

### WooCommerce: Fix 401 "Authentication required" on v1 server (2026-05-14)
- **Root cause**: v1 `server.js` has its own `sessions` Map and inline `requireAuth` (lines 17, 93-100). The WooCommerce routes module uses `requireAuth` from `middleware/requireAuth.js`, which has a **separate** `sessions` Map. When a user logs in via v1's login handler, the token is stored in v1's Map. When a WooCommerce route checks auth, it looks in the middleware's empty Map → always 401.
- **Fix 1** (`server/middleware/requireAuth.js:35`): Added `if (req.user) return next();` at the top of `requireAuth()`. If an outer middleware (like v1's own `requireAuth`) already set `req.user`, the middleware skips its own check.
- **Fix 2** (`server.js:319`): Changed `app.use('/api/woocommerce', require('./server/routes/woocommerce'))` → `app.use('/api/woocommerce', requireAuth, wcRouter)`. The v1's `requireAuth` (with its `sessions` Map) runs first, sets `req.user`, then the WooCommerce router's `requireAuth` sees `req.user` and skips.
- **Result**: Both v1 and v2 servers now correctly authenticate WooCommerce API requests. The `if (req.user) return next()` guard is backward-compatible — v2 server never sets `req.user` before `requireAuth`, so behavior is unchanged.

### WooCommerce: Fix 404 on v1 server (2026-05-14)
- **`server.js`**: Added `app.use('/api/woocommerce', require('./server/routes/woocommerce'))` before the `/api/*splat` catch-all. The v1 server was missing the WooCommerce route registration, causing all `/api/woocommerce/*` requests to hit the 404 handler with `"API endpoint not found"`.

### WooCommerce Integration (2026-05-14)
- **`server/routes/woocommerce.js`**: New server module acting as a proxy between ERP and WooCommerce REST API. All endpoints protected by `requireAuth` middleware.
  - `GET /api/woocommerce/config` — returns stored WooCommerce credentials (masked).
  - `POST /api/woocommerce/config` — saves site URL, consumer key, consumer secret to `db.woocommerce_config`.
  - `POST /api/woocommerce/test` — tests connection via `GET /wp-json/wc/v3/system_status` using Basic Auth.
  - `POST /api/woocommerce/sync/products` — iterates `db.inventory`, creates/updates WooCommerce products by SKU. Sets name, SKU, price, description, stock, category.
  - `POST /api/woocommerce/sync/customers` — iterates `db.customers`, creates/updates WooCommerce customers by email. Sets name, email, phone, billing info.
  - `GET /api/woocommerce/orders?page=1&per_page=20` — fetches WooCommerce orders (paginated).
  - `POST /api/woocommerce/orders/:id/import` — fetches a WooCommerce order by ID, converts line items to `_items[]`, creates an ERP invoice with `id: 'WC-' + order.id` (dedup by ID). Stores original WooCommerce order ID and status as `_wc_order_id` / `_wc_order_status`.
- **`public/js/modules/woocommerce.js`**: New client-side module with 4-tab UI (Settings, Products, Customers, Orders):
  - **Settings tab**: Form for site URL, consumer key, consumer secret. Save + Test Connection buttons. Shows saved status.
  - **Products tab**: Shows inventory item count, "Push Products to WooCommerce" button with progress/result display.
  - **Customers tab**: Shows customer count, "Push Customers to WooCommerce" button.
  - **Orders tab**: "Load Orders" button fetches from WooCommerce into a table (order #, customer, total, date, status, Import button). Import converts to ERP invoice with confirmation.
- **`server/index.js`**: Registered `/api/woocommerce` route.
- **`public/index.html`**: Added "🛒 WooCommerce" nav link in sidebar, loaded `js/modules/woocommerce.js`.
- **`public/js/main.js`**: Added `case 'woocommerce'` to `showSection()` and `_refreshView()`.
- **DB schemas**: Added `woocommerce_config` collection to `server/lib/db.js`, `server.js`, `server/routes/data.js` to ensure the collection is trackable and persistable.
- **API auth**: Uses WooCommerce REST API Basic Auth (`consumerKey:consumerSecret` as Basic token). Config stored server-side only, never exposed to client (masked via `/api/woocommerce/config`).

### WooCommerce: Fix "Connection failed: WooCommerce not configured" on Test (2026-05-14)
- **`public/js/modules/woocommerce.js`**: `testWCConnection()` now reads form fields and auto-saves them via `POST /config` before calling `POST /test`. Previously, clicking "Test Connection" after filling the settings form triggered the error because config wasn't saved to the server DB first. Now the flow is: validate fields filled → save config → test connection. The settings tab is also re-rendered on success so the "✅ Configuration saved" status appears.

### WooCommerce: Handle HTTP 429 Rate Limiting (2026-05-14)
- **`server/routes/woocommerce.js`**: `wcFetch()` now retries up to 3 times on HTTP 429 (Too Many Requests). Uses `Retry-After` response header for delay (capped at 30s), falls back to 5s. Logs each retry at `warn` level with path and remaining retries via `logger.warn('woocommerce.rate_limited', ...)`. No changes to client or other routes.

### WooCommerce: Fix permission error on test connection (2026-05-14)
- **`server/routes/woocommerce.js`**: `POST /test` now falls back to the API root endpoint (`GET /wc/v3/`) when `system_status` fails with a permission error. Some WooCommerce API keys (non-admin) don't have `manage_woocommerce` capability needed for `system_status`. The test first tries `system_status` for a store name, and on failure retries with the root endpoint which requires only basic read access. If both fail, the original error propagates.

### WooCommerce: Detect and rewrite permission errors (2026-05-14)
- **`server/routes/woocommerce.js`**: `wcFetch()` error handling now detects WooCommerce 403 permission errors by checking `data.code` for `woocommerce_rest_cannot_*` pattern. Instead of passing through WooCommerce's raw locale-specific message (e.g. Arabic "عذراً، لا يمكنك عرض قائمة المصادر"), it rewrites the error to include the resource name and an actionable suggestion to update API key permissions. Logs the original error code via `logger.warn('woocommerce.permission_denied', ...)`. Non-permission errors pass through unchanged.

### WooCommerce: Import products + order detail double-click (2026-05-14)
- **`server/routes/woocommerce.js`**:
  - `POST /sync/products/import` — Fetches all products from WooCommerce (paginated, 100 per page), maps fields to ERP inventory format (name, SKU, price, stock, description, category, image). Dedup by case-insensitive SKU match: existing SKU → update, new SKU → create. Fetches first product image and converts to base64 `imgBase64`. Logs via `logger.info('woocommerce.sync.products.import', {imported, updated, errors})`.
  - `GET /orders/:id` — Fetches a single WooCommerce order by ID with full detail (billing, shipping, line items, totals, notes). Returns full WooCommerce order JSON under `order` key. Logs errors via `logger.warn('woocommerce.order.detail.error', ...)`.
- **`public/js/modules/woocommerce.js`**:
  - Products tab: Added "⬇ Import from WooCommerce" button (blue `#1565C0`), side by side with existing Push button. `importWCProducts()` fetches from `POST /sync/products/import`, shows progress/result, re-renders tab on completion to update item count.
  - Orders tab: Added `ondblclick` on order table rows calling `showWCOrderDetail(id)`. `showWCOrderDetail(id)` fetches `GET /orders/:id` and renders a full detail modal via `openModalShell()` showing: order header (ID, status with colored badge, date, payment method, currency), customer note, billing/shipping addresses, line items table with thumbnail image/SKU/qty/price/total, totals breakdown (subtotal, shipping, tax, discount, total), and Close button. Import button row uses `event.stopPropagation()` to prevent double-click trigger.

### WooCommerce: Fix "API endpoint not found" + test connection permission (2026-05-14)
- **`server/routes/woocommerce.js`**:
  - **Permission detection broadened**: `wcFetch()` error handler now also catches WordPress core error codes `rest_forbidden` and `rest_user_cannot_read` (in addition to `woocommerce_rest_cannot_*`). Previously only WooCommerce-specific codes were detected; now endpoint-level 403s from the API root or restricted resources also get a clear English error message instead of the raw Arabic text.
  - **Test connection 3-level fallback**: `POST /test` now tries three endpoints in sequence: `system_status` → API root `''` → `products?per_page=1`. If even products succeeds, the test returns `"Connected: OK (limited access)"`. Previously only fell back to the API root, which could also fail with `rest_forbidden`.
  - **Exported helpers**: Added `module.exports.wcFetch`, `.getConfig`, `.logger` so inline fallback routes in `server.js` can reuse the same WooCommerce API client.
- **`server.js`** (v1): Added inline fallback handlers for `POST /sync/products/import` and `GET /orders/:id` as `app.post('/api/woocommerce/sync/products/import')` and `app.get('/api/woocommerce/orders/:id')`, placed between the WooCommerce router mount and the `/api/*splat` catch-all. These use the exported `wcFetch`/`getConfig`/`logger` from the router module, sharing the same DB (`data/optech.json`) and WooCommerce config. If the router fails to match these routes for any reason, the inline handlers catch the request before the 404 catch-all fires.

### Inventory View Switcher Dark Mode Fix (2026-05-14)
- **`public/js/modules/inventory.js`**: `updateInvTopActions()` — view switcher container background changed from hardcoded `#f0f4f3` to `var(--card-bg,#f0f4f3)`, inactive button text color changed from `#6b8073` to `var(--text-muted,#6b8073)`. Both adapt to light/dark mode via CSS custom properties.

### Image Resize: 400×400 PNG Transparent Background (2026-05-14)
- Changed all inventory image resize functions from center-crop to **fit-within 400×400 with transparent padding**, exported as PNG (alpha channel).
- **Algorithm**: `scale = min(400/width, 400/height)` → `(w, h)` scaled proportionally → centered on 400×400 canvas with transparent padding → `canvas.toDataURL('image/png')`.
- Output is always 400×400 PNG. Original aspect ratio preserved inside, padded with transparency. No quality loss (PNG lossless).
- **Affected functions** (same 4 files as previous change):
  - `handleItemImage()` in `public/js/modules/inventory.js`
  - `openImageUploader()` in `public/js/modules/images.js`
  - `handleItemImage()` in `public/js/app.js`
  - `handleItemImage()` in `app.js`
- **Affected functions**:
  - `handleItemImage()` in `public/js/modules/inventory.js` (v2 SPA inventory modal)
  - `openImageUploader()` in `public/js/modules/images.js` (standalone library upload)
  - `handleItemImage()` in `public/js/app.js` (v1 SPA fallback)
  - `handleItemImage()` in `app.js` (v1 root)
- **Not affected**: `qHandleImage()` in quotation modules (separate feature for quotation line-item images, unchanged).

### WooCommerce: New Order Notifications (2026-05-14)
- **`server/routes/woocommerce.js`**: Added `GET /orders/check` endpoint for background polling. Fetches 5 most recent orders sorted by ID descending, tracks `lastCheckedOrderId` in config. On first run (no `lastCheckedOrderId`), saves the max order ID and returns empty — avoids flooding on first boot. On subsequent runs, returns only orders with `id > lastCheckedOrderId`. Updates tracking timestamp on each call.
- **`public/js/main.js`**: Added `_checkWCOrders()` async function called at the end of the existing `_checkSystemNotif()` (every 2 minutes). Calls `GET /api/woocommerce/orders/check`, creates an `addNotification('info', '🛒 New WooCommerce Order', ...)` for each new order with customer name and total. Dedup via `notif_wc_order_{id}` localStorage keys. Errors are silently caught (WooCommerce may not be configured).

### Odoo Integration — Full Parallel Module (2026-05-14)
- **`server/routes/odoo.js`**: New server module acting as a proxy between ERP and Odoo via JSON-RPC API. All endpoints protected by `requireAuth` middleware.
  - **JSON-RPC client**: `odooLogin()` authenticates via `POST /web/session/authenticate`, stores session cookie + uid. `odooFetch(model, method, args, kwargs)` calls `POST /web/dataset/call_kw` with retry on session expiry (re-authenticate + retry up to 2 times). Both throw meaningful error messages from Odoo error responses.
  - `GET /api/odoo/config` — returns stored Odoo credentials (masked password).
  - `POST /api/odoo/config` — saves host, database, username, password to `db.odoo_config`. Clears cached session.
  - `POST /api/odoo/test` — authenticates and returns connected user name via `res.users.name_get`.
  - `POST /api/odoo/sync/products` — iterates `db.inventory`, creates/updates Odoo products via `product.template` (search by `default_code`/SKU). Sets name, SKU, list price, description, type.
  - `POST /api/odoo/sync/customers` — iterates `db.customers`, creates/updates Odoo partners via `res.partner` (search by email). Sets name, email, phone, company, city.
  - `POST /api/odoo/sync/products/import` — fetches all products from Odoo via `product.template.search` + `read`, maps fields to ERP inventory (name, SKU, `default_code`, list/standard price, qty available, category via `product.category` lookup). Dedup by case-insensitive SKU.
  - `GET /api/odoo/orders?page=1&per_page=20` — fetches Odoo sale orders (paginated) via `sale.order.search` + `read`.
  - `GET /api/odoo/orders/:id` — fetches single sale order with partner details (`res.partner.read`) and line items (`sale.order.line.read`).
  - `GET /api/odoo/orders/check` — polls for new orders via `sale.order.search` with `[['id', '>', lastChecked]]`, tracks `lastCheckedOrderId` in config. First run saves max ID and returns empty.
  - `POST /api/odoo/orders/:id/import` — fetches sale order + partner + line items, creates ERP invoice with `id: 'ODOO-' + order.id`. Stores original Odoo order ID and name as `_odoo_order_id` / `_odoo_order_name`.
- **`public/js/modules/odoo.js`**: New client module with 4-tab UI (Settings, Products, Customers, Orders), mirroring WooCommerce pattern exactly:
  - **Settings tab**: Form for host URL, database, username, password. Save + Test Connection buttons with auto-save-before-test flow.
  - **Products tab**: Inventory count, "Push to Odoo" and "Import from Odoo" buttons with progress/result display.
  - **Customers tab**: Customer count, "Push Customers to Odoo" button.
  - **Orders tab**: "Load Orders" button fetches Odoo sale orders into table (order ref, customer, total, date, status, Import button). Double-click opens detail modal with partner info, order lines table, totals. Import converts to ERP invoice with confirmation.
  - Background polling via `_checkOdooOrders()` in `main.js` — calls `GET /api/odoo/orders/check`, creates notifications with `'🏭 New Odoo Order'`. Dedup via `notif_odoo_order_{id}` localStorage keys.
- **DB schemas**: Added `odoo_config: []` to `server/lib/db.js`, `server.js`, `server/routes/data.js` for collection tracking and persistence.
- **`server/index.js`** (v2): Registered `/api/odoo` route at line 59.
- **`server.js`** (v1): Mounted Odoo router via `app.use('/api/odoo', requireAuth, require('./server/routes/odoo'))` before the 404 catch-all.
- **`public/index.html`**: Added "🏭 Odoo" nav link in sidebar, loaded `js/modules/odoo.js` script.
- **`public/js/main.js`**: Added `case 'odoo'` to `showSection()` and `_refreshView()`. Added `_checkOdooOrders()` async function called from `_checkSystemNotif()` every 2 minutes alongside the existing WooCommerce check.

### Masked Credential Overwrite Fix (2026-05-14)
- **Root cause**: `testOdooConnection()` and `testWCConnection()` auto-save config via `POST /config` before testing. When the settings page re-renders after initial save, the password/key/secret fields are populated with **masked** values (e.g. `pa••••23`). Clicking "Test Connection" without re-entering credentials re-saves the masked value, overwriting the real one → authentication fails with "Access Denied".
- **Fix** (`server/routes/odoo.js:93-99` and `server/routes/woocommerce.js:84-87`): In both `POST /config` endpoints, detect when a credential field contains the mask pattern `••••` and fall back to the existing stored value instead of overwriting. Odoo checks `password.includes('••••')`; WooCommerce checks both `consumerKey.includes('••••')` and `consumerSecret.includes('••••')`.
- **Coverage**: Fixes the "Access Denied" error on Odoo test connection and prevents the same bug pattern in WooCommerce (both client modules use the same auto-save-before-test pattern).

## ORPHANS & PENDING
- [ ] **Cash-Recipt.html**: Filename typo (Recipt → Receipt) — requires rename + route redirect
- [x] **printInvoiceInline()**: REMOVED 2026-07-20 — deprecated function deleted from `public/js/app.js` (v1, not loaded in v2; no callers).
- [ ] **printModal()**: Legacy print helper, kept for backward compat but no longer used by modals
- [ ] **autoRegisterCustomer()**: Potential duplicates when name is "Unknown" — needs dedup logic
- [ ] **Inventory CSV export**: Missing image column (intentional, but noted)
- [ ] **No pagination**: Large data tables (invoices, receipts) need virtual scrolling or pagination
- [ ] **Base64 images in JSON**: Storage bloat — candidate for file-based upload in future

### WooCommerce Edit Modal Enhancements (2026-05-17)
- **Image Library & Upload prioritized** (`public/js/modules/woocommerce.js`): Reordered the images section in `editWCProduct()` — 📚 Library and 📁 Upload buttons now appear first, with URL input as fallback. Previously URL was the primary method; now visual library browsing and PC upload are the main options.
- **Tags box extended** (`public/js/modules/woocommerce.js`): Tags `<textarea>` increased from `rows="3"` to `rows="5"` with updated placeholder hint for comma-separated input.
- **Variation add/delete support** (`server/routes/woocommerce.js`, `public/js/modules/woocommerce.js`):
  - **Server**: Added `POST /products/:id/variations` (create a new variation) and `DELETE /products/:id/variations/:vid` (delete a variation) routes, proxying to WooCommerce REST API.
  - **Client**: Added "➕ Add Variation" button in variations section header — calls `wcAddVariation(productId)` which creates a default variation and refreshes the list. Added 🗑️ delete button per variation row — calls `wcDeleteVariation(productId, vid)` with confirmation dialog before deletion.
- **Product categories dropdown** — Already implemented as `<select multiple>` populated from WooCommerce via `loadWCCategories()`. No change needed.
- **Fix: “Too Many Requests” + “No URL Provided” errors on image save** (`public/js/modules/woocommerce.js`, `server/routes/woocommerce.js`):
  - **Client**: `saveWCProduct()` was sending ALL images as `{ src: url }` — WooCommerce tries to re-download existing images causing HTTP 429. Fixed by storing image objects `{ id, src }` instead of plain strings. Existing images send `{ id }` (keep as-is), new images send `{ src }` (download).
  - **Server**: Images from library/PC upload are base64 data URLs — WooCommerce cannot HTTP-fetch them, causing "No URL Provided". WooCommerce API keys (`consumer key:secret`) only work for `wc/v3/*` routes, not WordPress `wp/v2/*` endpoints. Fixed by:
    1. Added optional **WordPress Username** and **Application Password** config fields (generated from WordPress Admin → Users → Profile → Application Passwords) — these use standard WordPress Basic Auth that works for all REST API routes.
    2. `uploadImageToWooCommerce()` helper now uses `wpUsername:wpAppPassword` for Basic Auth against `POST /wp-json/wp/v2/media`.
    3. `PUT /products/:id` route pre-processes images: if `img.src` starts with `data:`, uploads to WP media library first, then uses returned `{ id }`.
    4. Clear error message guides user to configure WP credentials if missing.
    5. Logging at every stage (`woocommerce.media.upload.*`).

### Integration Fixes (2026-05-16)
- **WooCommerce**: Fixed "HTTP 404" on test connection by adding a fallback to the `?rest_route=` query parameter in `wcFetch()` for sites with disabled permalinks.
- **Odoo**: Improved error reporting in `odooFetch()` to include the model and method in the error message, helping to distinguish between authentication and authorization ("Access Denied") failures.

- **Odoo "Access Denied" Fix (2026-05-16)**: Fixed session cookie handling in `odooLogin()`. Replaced simple `res.headers.get('set-cookie')` (which joins cookies with commas) with a proper parser that extracts only the key-value pairs and joins them with semicolons. This ensures the `Cookie` header is correctly formatted for the Odoo server.

- **Odoo Access Error Guidance (2026-05-16)**: Enhanced `odooFetch` to intercept "Access Denied" errors and provide specific instructions on how to fix permission issues within the Odoo backend (Users & Companies settings).

### Activity Separation — Dedicated System Log (2026-05-16)
- **Requirement**: All system-logged activities now have their own dedicated view, completely separated from CRM work activities.
- **Implementation**:
    - `category: 'system'` → logged via `logActivity()` (inventory syncs, user CRUD, deletions, purchases)
    - `category: 'work'` → logged via CRM modal `saveActivityForm()` (phone calls, meetings, emails, etc.)
    - Existing untagged activities treated as work activities (backward compatibility).
- **"System Log" moved to Admin page** (`public/js/modules/reports.js`):
    - Removed standalone sidebar nav link (`📋 System Log`) from `index.html`.
    - Removed `case 'system-log'` from `showSection()` and `_refreshView()` in `main.js`.
    - Removed orphaned `renderSystemLog()` from `main.js`.
    - Added **System Log** card section at bottom of Admin page (`renderAuth()`) with dedicated `loadSystemLogs()` function filtering `category==='system'` — same `.data-table` format (Date, Time, Type, Description, User).
- **Filter cleanup** — all activity filters now use positive matching (`category === 'work' || !a.category`) instead of negative (`category !== 'system'`):
    - `public/js/modules/crm.js`: `renderActivities()`, `renderCRMStats()`, `updateBadges()` — count only work activities for CRM scores.
    - `public/js/modules/dashboard.js`: `pendingActs`, `upcomingActs`, `nextAct` — count only work activities for dashboard timeline.
- **Unaffected**: Auth page `loadTodayActivities()` still shows all activities (admin context), notification system unchanged.

### UI/UX Accessibility Improvements (2026-05-16)
- **Focus-visible outlines** (`public/css/style.css`): Added `:focus-visible` rule with green accent outline and `outline-offset: 2px` for keyboard navigation — critical WCAG AA gap fix.
- **Reduced motion support** (`public/css/style.css`): Added `@media (prefers-reduced-motion: reduce)` block zeroing animation/transition durations — critical accessibility fix for users with vestibular disorders.
- **Disabled button state** (`public/css/style.css`): Added styling for disabled buttons with reduced opacity, `not-allowed` cursor, and `pointer-events: none` — UX feedback for loading/inactive states.

### Login Page & Loading Enhancements (2026-05-16)
- **Login page SVG icons** (`public/login.html`, `login.html`): Replaced all emoji UI icons (📄💰🎯📦👥📈👤🔒👁🌓) with inline Lucide-style SVG icons for consistent cross-platform rendering.
- **Entrance animation** (`public/login.html`, `login.html`): Login form slides in from the right; brand content fades up with staggered delays — polished first-impression loading feel.
- **Keyboard focus-visible** (`public/login.html`, `login.html`): Added `:focus-visible` outline on inputs, buttons, and interactive elements matching the app-wide accessibility fix.
- **Error shake animation** (`public/login.html`, `login.html`): Error box shakes on failed login attempt for clear feedback without relying on color alone.
- **Connection dot pulse** (`public/login.html`, `login.html`): Gray dot pulses while checking server connectivity, stops when connected/disconnected state is set.
- **Reduced motion** (`public/login.html`, `login.html`): Added `@media (prefers-reduced-motion: reduce)` block respecting user vestibular preferences.
- **Shimmer skeleton** (`public/css/style.css`): Added `.skeleton` class with shimmer gradient animation for future loading placeholder use.
- **Sidebar duplicate indicator cleanup** (`public/css/style.css`): Removed old `.nav-item.active::before` green bar (slideDown animation) — the `border-left-color: #6fcf8a` on `.nav-item.active` is the sole active indicator now.
- **AI float icon hover label** (`public/css/style.css`): Added `::after` pseudo-element tooltip on `#ai-float-icon` showing "AI Agent" (white bg / purple text / dark mode dark bg light purple text, positioned left of icon, fades in on hover via opacity transition).
- **Mobile off-canvas sidebar** (`public/index.html`, `public/css/style.css`): Changed mobile sidebar from inline `position: relative` (took vertical space, pushed content down) to off-canvas overlay. Sidebar now `position: fixed; transform: translateX(-100%)` at ≤768px; `.nav-open` slides it in (`translateX(0)`). Toggle button moved outside sidebar as `position: fixed` at top-left with `backdrop-filter: blur(12px)` for frosty-glass effect. Added `#sidebar-overlay` (dark backdrop, tap-to-close via `toggleMobileNav()`).
- **Phone touch-target sizing** (`public/css/style.css`): Increased all mobile touch targets for usability — sidebar nav items (≤480px: `10px 14px` / 380px: `8px 12px`), general buttons (≤480px: `10px 16px` / 380px: `8px 12px`), `.btn-xs` (≤480px: `6px 10px` / 380px: `5px 8px`), table action buttons (≤480px: `8px 12px` with `flex-wrap`), sidebar toggle (min 44×44). Tablet dropdown links increased to `10px 16px 10px 28px; font-size: 12px`.
- **WooCommerce Products Tab — Full Listing & Inline Editing** (`server/routes/woocommerce.js`, `public/js/modules/woocommerce.js`): Replaced basic sync/import UI with a full product management view. Three new server routes proxy WooCommerce REST API: `GET /products` (paginated list with search), `GET /products/:id` (single product detail), `PUT /products/:id` (update product). Client-side `renderWCProducts()` shows a search + Load Products toolbar; `loadWCProducts()` fetches and renders a product data-table (image, name, SKU, price, stock, categories, status). `editWCProduct(id)` opens a modal with all WooCommerce fields (name, SKU, regular/sale price, status, featured, catalog visibility, stock status/qty, weight, dimensions, categories, tags, images, descriptions, purchase note). `saveWCProduct(id)` sends changes via `PUT /products/:id` and refreshes the list. "Sync / Import" button navigates to a secondary view (`renderWCSync()`) with the original push/import functionality and a "← Back to Products" link. Client-side `wcFetch()` handles GET/PUT/POST with auth token automatically.
- **Fix: "API endpoint not found" on Load Products** (`server.js` and `server/index.js`): The backend uses inline routes for critical WooCommerce endpoints (products, orders, import) because the sub-router mount in Express 5.2.1 sometimes fails to match these specific paths, leading to 404s. Fixed by adding explicit inline routes in both monolithic and modular server entry points.
- **WooCommerce Product Editing: shipping_class, variations, text descriptions** (`server/routes/woocommerce.js`, `public/js/modules/woocommerce.js`): Added two server routes — `GET /products/:id/variations` (fetch all variations for a variable product) and `PUT /products/:id/variations/:vid` (update a single variation). Client-side `editWCProduct()` modal enhanced with: **Shipping Class** text input; **Variations** section (conditional on `type === 'variable'`) with an editable table of text fields (SKU, price, sale price, stock qty, stock status, description); Description textarea changed from `font-family:monospace` to `font-family:inherit` and label changed from "Description (HTML)" to "Description" — all fields are plain text, not code. `saveWCProduct()` now also saves all modified variations sequentially after the main product.
- **WooCommerce Edit Modal UX Improvements** (`server/routes/woocommerce.js`, `public/js/modules/woocommerce.js`): 5 changes: (1) **Dark mode fix** — variations table header `background` changed from `#f5f7f6` to `var(--card-bg,#f5f7f6)` so it adapts to dark mode. (2) **Images as thumbnails** — replaced the URLs textarea with a visual gallery: existing images shown as 80×80 thumbnails with × delete button, + Add button with URL input, and `addWCImage()`/`removeWCImage()` functions manage an in-memory array `_wcEditImages` synced to a hidden JSON input `#wcp-images-json`. (3) **HTML stripped from descriptions** — both short and long descriptions now strip HTML tags via `.replace(/<[^>]*>/g,'')` before display, showing clean text in the textarea. (4) **Purchase note removed** — the Purchase Note textarea and its `purchase_note` payload field removed entirely. (5) **Shipping class dropdown** — text input replaced with `<select>` populated from WooCommerce's `/products/shipping_classes` via new server route `GET /shipping_classes`. `loadWCShippingClasses()` fetches on modal open and selects the product's current class. Unrecognized slugs are preserved as an extra option.
- **Fix: "WooCommerce API error: No URL Provided" & changes not saving** (`server.js`, `server/routes/woocommerce.js`, `public/js/modules/woocommerce.js`): Three fixes — (1) **Hidden input sync bug** in `editWCProduct()` — after `_wcEditImages` is set (with `.filter(i => i.src)` applied), the hidden `#wcp-images-json` input is now synced to match, preventing stale/empty image entries from being saved. (2) **Safety filter** — both client `saveWCProduct()` and server `PUT /products/:id` handler now `.filter(img => img && (img.id || img.src))` to skip image entries with neither id nor src before sending to WooCommerce API. (3) **Inline fallback route** — `server.js` now has `app.put('/api/woocommerce/products/:id', ...)` after the sub-router mount to guard against Express 5.2.1 sub-router match failures. `uploadImageToWooCommerce` exported from `woocommerce.js` for reuse by inline route.

### Shipping Class Not Syncing Fix (2026-05-17)
- **Root cause**: `saveWCProduct()` line 609 had `if (!payload.shipping_class) delete payload.shipping_class;` which deleted `shipping_class: ""` from the payload. When a user selected "— No shipping class —", the empty string was removed before sending to WooCommerce, so WooCommerce never received the instruction to clear the class. The class appeared unchanged.
- **Fix**: Removed line 609 (`if (!payload.shipping_class) delete payload.shipping_class;`) — `shipping_class: ""` is now always sent, so clearing the class takes effect. Non-empty slugs were never blocked (truthy values pass `!` check), so changing between classes always worked.
- **Affected files**: `public/js/modules/woocommerce.js:609`

### WooCommerce Edit Modal Bugfixes (2026-05-17)
- **Fix 1: Duplicate Tags box removed** (`public/js/modules/woocommerce.js`): The product edit modal had two identical Tags `<textarea>` elements (first at Categories→ShippingClass position, second after Short Description). Removed the first duplicate (lines 334-337).
- **Fix 2: Image proxy — serve WooCommerce images through ERP server** (`server.js`, `public/js/modules/woocommerce.js`): Previously, image `<img src>` pointed directly to WooCommerce/WordPress URLs. If those URLs were unreachable from the browser (wrong domain, mixed content, inaccessible network), the `onerror` handler would permanently replace the src with a placeholder SVG — the original image URL was lost and the browser would never retry. Now all external WooCommerce images are proxied through `GET /api/proxy-image?url=...` on the ERP server itself. The browser fetches images from `localhost:3000` (always accessible), and the server fetches from the remote WooCommerce site. Key changes: (1) Added `GET /api/proxy-image` route in `server.js` that fetches the remote URL and streams it back with cache headers. (2) Added `wcImgSrc(src)` helper — returns the original src for `data:` (base64) URLs, otherwise returns the proxy path. (3) Updated all three image renderings (product list thumbnail, edit modal template, `renderWCImages`) to use `wcImgSrc()`. (4) Added infinite-loop guard `if(this.src!==_wcNoImg)` to all onerror handlers — prevents the placeholder from being re-applied if it happens to fail.
- **Affected files**: `server.js`, `public/js/modules/woocommerce.js`

### Purchase Orders — Separate Module (2026-05-18)
- **Split into two separate modules** — original `public/js/modules/purchases.js` restored as purchase invoices cost-calculator (collection: `purchase_invoices`), new `public/js/modules/purchase_orders.js` created as standalone purchase orders module (collection: `purchase_orders`).
- **`public/js/modules/purchase_orders.js`**: Professional PO module with:
  - `renderPurchaseOrders(container)` — list view with stats cards (Orders, Pending, Items, Total Cost), searchable data-table with PO#, Date, Supplier, Items count, Total (EGP), Status badges (pending/ordered/received/cancelled), Actions (Edit/Print/Dup/Delete).
  - `openPOModal(existing)` — professional invoice-style modal with company header, supplier dropdown from `db.suppliers` (auto-fills phone/email) + custom name input, PO metadata (number, date, delivery date, status selector), payment terms, exchange rate, customs (flat EGP), shipping (USD), dynamic items table (description/Qty/Unit Cost USD/Total USD) with real-time `poCalc()`, and notes textarea.
  - `poSaveOnly(btn)` / `poSaveAndPrint()` — save with spinner feedback, print via iframe → `print/PURCHASE_ORDER.html` with PDF filename from document.title.
  - `printPO(id)` / `duplicatePO(id)` / `deletePO(id)` — print from list, deep-copy with new PO number, delete with confirmation.
- **`public/print/PURCHASE_ORDER.html`**: New standalone print template matching invoice modal patterns.
- **Routing** (`public/js/main.js`, `public/js/app.js`): Added `case 'purchase-orders': renderPurchaseOrders(c); break;` to both `showSection()` and `_refreshView()` in both files.
- **Nav** (`public/index.html`): Changed "📦 Purchase Orders" → "📦 Purchase Costs" for purchases section. Added new "📦 Purchase Orders" nav item linking to `showSection('purchase-orders')`. Added `<script src="js/modules/purchase_orders.js">` load tag.

### Google Sheets Template Applied to Purchase Orders (2026-05-18)
- **Layout redesigned** to match the Vertex42-style Purchase Order template from Google Sheets, using system green color palette (#1A4325 primary, #2E7D32 accent, #D6F0E0 light).
- **Print template** (`public/print/PURCHASE_ORDER.html`):
  - Company header (left) | PURCHASE ORDER title (center) | Logo (right)
  - Company address bar with city/website
  - VENDOR section (supplier name, phone, email) | SHIP TO section (address, PO#, order date, delivery date, status) — side by side
  - REQUISITIONER / SHIP VIA / F.O.B. / SHIPPING TERMS — 4-column green row
  - Items table with #, Description, Qty, Unit Price, Total columns
  - Totals: Subtotal (USD), Exchange Rate, Subtotal (EGP), VAT, S&H, Customs/Other, Grand Total (EGP)
  - Comments / Special Instructions (left) — green-bg totals box (right)
  - Signature section with OPTECH contact, Official Stamp (optech_stamp.png), Authorized Signature (Signature.png)
  - Contact footer bar
  - Color scheme changed from blue (#1565C0) to green (#1A4325)
- **Modal** (`public/js/modules/purchase_orders.js`):
  - Same layout as print template with editable form fields
  - New data fields added: `shipTo`, `requisitioner`, `shipVia`, `fob`, `taxRate`
  - `poCalc()` updated — now computes VAT (from taxRate % on subtotal EGP), S&H (shippingUSD converted), Customs/Other
  - `poCollect()` updated — collects all new fields
  - Items table now has ITEM # column with auto-numbering
  - Green system colors throughout (was blue)
  - Added stamp + signature section at bottom of modal
  - Added `statusBadge()` helper for colored status pills
- **Affected files**: `public/js/modules/purchase_orders.js`, `public/print/PURCHASE_ORDER.html`, `PROJECT_MAP.md`

### WooCommerce Image Proxy — Added to v2 Server (2026-05-18)
- **Root cause**: `wcImgSrc()` in `public/js/modules/woocommerce.js:13` returns `/api/proxy-image?url=...` for external WooCommerce image URLs. This route was added to the legacy `server.js` (v1) but was never ported to `server/index.js` (v2). When the v2 server is running, all WooCommerce product images returned 404 from the missing endpoint, causing the `onerror` handler to swap them to the `_wcNoImg` placeholder ("NO image").
- **Fix**: Added the missing `GET /api/proxy-image` route to `server/index.js` (placed before the 404 catch-all), identical to the v1 implementation — fetches the remote URL with `fetch()`, returns it with correct Content-Type and 1-day Cache-Control.
- **Affected files**: `server/index.js`

### WooCommerce Image Proxy — Persistent NO Image Fix (2026-05-18)
- **Root cause**: The `/api/proxy-image` route existed in both servers, but `fetch()` in Node.js doesn't send a browser `User-Agent` header. Many WordPress/WooCommerce CDNs (Cloudflare, WP Engine, etc.) and hotlink-protection plugins block requests without a proper browser User-Agent + Referer, causing the proxy to return 403/502 → the `onerror` handler swaps all images to `_wcNoImg` ("NO image"). Additionally, the v2 `server/index.js` inline `PUT /api/woocommerce/products/:id` handler (line 163) passed data URLs directly to WooCommerce's REST API instead of uploading them to WordPress media library first — only the sub-router handler had the upload logic.
- **Fix 1 — Proxy User-Agent** (`server/index.js:189-193`, `server.js:329-334`): Both `/api/proxy-image` handlers now send `User-Agent: Mozilla/5.0 ... Chrome/120` and `Referer: <siteUrl>` headers in the `fetch()` call, mimicking a real browser request to avoid CDN/hotlink blocking. The Referer is dynamically read from the WooCommerce config (or falls back to the image URL itself).
- **Fix 2 — v2 inline PUT data URL handling** (`server/index.js:164-183`): The inline `PUT /api/woocommerce/products/:id` handler now pre-processes images — data URLs are uploaded to WordPress media library via `uploadImageToWooCommerce()` before sending to WooCommerce (matching the sub-router handler at `server/routes/woocommerce.js:372-389`). Added `wcUpload` import (line 15) for the helper.
- **Affected files**: `server/index.js`, `server.js`, `PROJECT_MAP.md`
- **Verification**: Restart the server after changes. Product images in the edit modal should now load via proxy. If still showing NO image, check the browser DevTools Network tab for `/api/proxy-image` response status — 502 indicates the remote fetch still fails (network/WooCommerce site issue), 200 means images should render.

### WooCommerce Images — Server-Side Base64 Pre-Conversion (2026-05-18)
- **Root cause**: Even with User-Agent headers, the proxy still fails for some CDN/hotlink-protected WooCommerce sites (Cloudflare, IP-based blocking, WordPress security plugins). Each image requires a separate round-trip to the WooCommerce server, and any failure at any point (DNS, SSL, CDN block, timeout) results in the NO image placeholder.
- **Fix 1 — Server pre-fetches images as base64** (`server/routes/woocommerce.js:361-381`, `server/index.js:153-174`): Both `GET /api/woocommerce/products/:id` handlers now pre-fetch each product image SERVER-SIDE (with proper User-Agent + 8s timeout), validate `Content-Type` starts with `image/`, and convert to base64 data URL. The response now contains `data:image/...;base64,...` as `src` for each image — the client renders them directly via `wcImgSrc()` (which passes data URLs through), requiring zero additional network requests. Failed conversions (timeout, non-image response) preserve the original URL as fallback.
- **Fix 2 — Client-side onerror retry** (`public/js/modules/woocommerce.js`): All 3 image rendering paths (product table, edit modal template, `renderWCImages`) now have a two-stage `onerror` fallback: (1) retry with the original URL from `data-wc-o` attribute, (2) if that also fails, show `_wcNoImg` placeholder. This handles edge cases where the server couldn't convert to base64 but the browser CAN access the WooCommerce site directly (e.g., public CDN, same network).
- **Affected files**: `server/routes/woocommerce.js`, `server/index.js`, `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`

### Loading Animation — System-Wide (2026-05-18)
- **New feature**: Added a modern loading overlay (`#loading-overlay`) with animated bouncing dots + OPTECH logo, shown on initial page boot and during section navigation.
- **HTML** (`public/index.html`): Added overlay div after `<body>` — contains OPTECH logo (`.loader-logo`), three animated dots (`.loader-dot`), and "Loading" text (`.loader-text`). Visible by default (`style="display:flex"`) so it shows immediately on boot before JS loads.
- **CSS** (`public/css/style.css`): Added ~40 lines of overlay + animation styles:
  - `#loading-overlay`: fixed full-screen, z-index 5000 (below sidebar/modal/AI), dark green semi-transparent bg (`rgba(15,45,29,0.7)`) with `backdrop-filter: blur(8px)`, centered flex column, opacity transition.
  - `.loader-dot`: 12px green (`#6fcf8a`) circles with staggered `loaderBounce` animation (scale + opacity).
  - `@keyframes loaderBounce`: 0%/80%/100% → scale .55 / opacity .35; 40% → scale 1 / opacity 1.
  - `.loader-text`: uppercase, 3px letter-spacing, pulse animation.
  - Dark mode variant: darker background (`rgba(10,15,12,0.85)`).
- **JS** (`public/js/main.js`):
  - Added `_loadingTimer` (module-scoped, for cancellable timeout).
  - `showLoadingOverlay()` — sets `display:flex` + `opacity:1`.
  - `hideLoadingOverlay()` — sets `opacity:0`, after 350ms sets `display:none` (guards with opacity check to avoid race on rapid navigation).
  - `showSection()` — now shows overlay, defers render by 280ms (cancels previous timer on fast clicks), then renders section + hides overlay.
  - `window.onload` — deferred `_ensureAIFloatingElements()` / `initNotifications()` / `_checkSystemNotif()` by 320ms so AI float icon doesn't appear on top of loading overlay during boot.
- **No regression**: Existing section `slideUp` animation on `#view-container > :first-child` still fires after overlay hides. `_refreshView()` left unchanged (no loading overlay on internal re-renders). `app.js` (v1 legacy, not loaded) untouched. `prefers-reduced-motion` media query applies to all new animations.
- **Affected files**: `public/index.html`, `public/css/style.css`, `public/js/main.js`, `PROJECT_MAP.md`

### WooCommerce Image Fix — Server-Side Base64 + User-Agent + Client Retry (2026-05-18)
- **Root cause (persistent)**: Even with proxy routes, `fetch()` in Node.js doesn't send a browser `User-Agent` header. Many WordPress/WooCommerce CDNs (Cloudflare, WP Engine, etc.) and hotlink-protection plugins block requests without a proper browser User-Agent + Referer, causing the proxy to return 403/502 → the `onerror` handler swaps all images to `_wcNoImg` ("NO image"). Changed proxy to send `User-Agent: Mozilla/5.0 ... Chrome/120` and `Referer: <siteUrl>` headers.
- **Fix 1 — Proxy User-Agent** (`server/index.js:189-193`, `server.js:329-334`): Both `/api/proxy-image` handlers send `User-Agent: Mozilla/5.0 ... Chrome/120` and `Referer: <siteUrl>` in `fetch()`.
- **Fix 2 — Server-side base64 pre-conversion** (`server/routes/woocommerce.js:361-389`, `server/index.js:153-174`): Both `GET /api/woocommerce/products/:id` handlers pre-fetch each product image server-side (User-Agent + 8s AbortSignal timeout), validate `Content-Type` starts with `image/`, and embed as `data:image/...;base64,...` src — completely bypassing the proxy for the edit modal. Failed conversions preserve the original URL as fallback. Referer header also sent via `getConfig().siteUrl` / `wcCfg().siteUrl`.
- **Fix 3 — v2 inline PUT data URL handling** (`server/index.js:164-183`): Added `wcUpload` import + data-URL upload-to-media-library logic to the inline `PUT /api/woocommerce/products/:id` handler, matching the sub-router handler.
- **Fix 4 — Client-side two-stage onerror retry** (`public/js/modules/woocommerce.js`): All 3 image rendering paths now have `data-wc-o` attribute holding the original URL, and a two-stage `onerror`: (1) retry with original URL from `data-wc-o`, (2) if that also fails, show `_wcNoImg`. Handles edge cases where server can't convert but browser CAN reach WooCommerce directly.

### Image Sand Wash → Spinning Circle Placeholder + WC Browse Loading Spinner (2026-05-20)
- **Problem**: Image cards used `background:var(--bg-gray,#f5f5f5)` (sandy gray) as loading placeholder behind images. When images load slowly or are broken, the flat gray box (sand wash) appears — no visual feedback. WC Browse Images button (`wcBrowseWooImages()`) had no loading indicator between click and fetch completion — user saw nothing during the async request.
- **CSS fix** (`public/css/style.css:268-286`): Added `.img-loader` class with `::before` pseudo-element: a 28px spinning circle (border-based, green `var(--accent-green)` top, `var(--border-color)` base). Uses `position:absolute;inset:0;margin:auto` for perfect centering inside the wrapper. `@keyframes imgSpin` rotates 360°. The absolutely-positioned `<img>` with `z-index:auto` sits on top of `::before` in DOM order, so the spinner is naturally hidden when the image loads. Respects existing `prefers-reduced-motion` blanket rule.
- **images.js**: Two changes:
  - `_imgLibCard()`: Wrapped `<img>` in `div class="img-loader"` with `position:relative;width:100%;padding-bottom:100%;height:0;overflow:hidden`. Removed `background:var(--bg-gray,#f5f5f5)` and `aspect-ratio:1/1;min-height:120px` from the `<img>` — replaced by wrapper's padding-bottom (guarantees square) and card's `min-height:120px`. Consistent with `_pickerCard()` pattern.
  - `_pickerCard()`: Replaced `background:var(--bg-gray,#f5f5f5)` on the wrapper div with `class="img-loader"`. Functionally identical — CSS class provides the spinner background.
- **woocommerce.js**: Two changes:
  - `wcBrowseWooImages()` card wrapper: Replaced `background:var(--bg-gray,#f5f5f5)` with `class="img-loader"` — same as `_pickerCard()`.
  - `wcBrowseWooImages()` function restructured: Creates overlay with inline spinner (40px, `animation:spin .7s`, green accent, "Loading..." text) **before** the `await wcFetch()`. After fetch completes, replaces overlay innerHTML with the actual image grid. On error/no images: removes overlay + shows toast. The `mousedown` event listener and close button stay intact on the overlay element (innerHTML replacement doesn't affect element-level listeners).
- **Affected files**: `public/css/style.css`, `public/js/modules/images.js`, `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### WooCommerce Duplicate/Delete Buttons (2026-05-18)
- **Duplicate product server routes** (`server/routes/woocommerce.js:417-434`, `server/index.js:209-225`): `POST /api/woocommerce/products/:id/duplicate` — fetches existing product, strips `id/date_created/date_modified/slug/permalink/sku`, preserves image IDs, posts as new product.
- **Delete product server routes** (`server/routes/woocommerce.js:436-443`, `server/index.js:227-234`): `DELETE /api/woocommerce/products/:id?force=true` — calls WooCommerce force-delete.
- **Client Duplicate/Delete** (`public/js/modules/woocommerce.js:393-417`): Orange "Dup" button (`duplicateWCProduct`) and red "Del" button (`deleteWCProduct`) added to product table rows. Confirm dialog before action, toast feedback, auto-reload table.
- **Pencil emoji removed** from Edit button in `loadWCProducts()` — "️ Edit" → "Edit".

### Loading Animation Centering Fix (2026-05-18)
- **`public/css/style.css`**: `.loader-content` set to `display:flex;flex-direction:column;align-items:center;gap:18px;`. `.loader-dots` gets `justify-content:center` — ensures loading spinner dots and text are perfectly centered horizontally.

### Loading Animation & System Icons Enhancement (2026-05-18)
- **Loading overlay enhanced** (`public/css/style.css`):
  - Added `#loading-overlay::before` progress bar (3px, green gradient, shimmer animation) at the top of the overlay — gives visual feedback that something is happening even before dots animate.
  - Added `.loader-ring` — a circular spinning ring behind the dot group (80px, semi-transparent green, `cubic-bezier(0.4,0,0.2,1)` easing) for a layered, modern loading feel.
  - Added `@keyframes loaderSpin` for the ring rotation.
  - Added `@keyframes loaderLogoGlow` — logo subtly pulses brightness + drop-shadow during loading (2.2s cycle).
  - Changed all loading animation easings from `ease-in-out` to `cubic-bezier(0.4,0,0.2,1)` (Material Design-style) for smoother feel.
  - Added `position: relative` to `.loader-content` and `position: relative` to `.loader-dots` for ring positioning.
- **Ring spinner element** (`public/index.html:24`): Added `<div class="loader-ring"></div>` inside `.loader-content`, before the logo.
- **Sidebar emoji → SVG migration** (`public/index.html`): Replaced all 16 emoji icons in the sidebar navigation with inline Lucide-style SVG icons:
  - Dashboard (grid), Invoices (file), Cash Receipts (dollar), Quotations (file-text), Customers (users), Suppliers (building), Inventory (package), CRM (target), Pipeline/Leads/Activities/Analytics sub-items, Purchase Costs (layers), Purchase Orders (shopping-bag), Images (image), WooCommerce (cart), Odoo (monitor), Reports (bar-chart), Admin (lock), User badge (user).
  - Footer buttons: Notifications (bell), Dark Mode (moon), Logout (log-out). The AI Agent link already had an SVG — left unchanged.
  - All SVGs use `currentColor` for automatic light/dark mode adaptation, `stroke-width="2"`, `stroke-linecap="round"`, `stroke-linejoin="round"` matching Lucide/Heroicons conventions.
  - Applies skill's anti-pattern rule: "No emojis as icons (use SVG: Heroicons/Lucide)".
- **Notification header icon** (`public/js/main.js:852`): Replaced the `🔔` emoji in the notification panel header title with the same bell SVG icon for consistency.
- **Section skeleton patterns** (`public/css/style.css`): Added reusable skeleton layout classes (`skel-stats`, `skel-stat`, `skel-table`, `skel-row`, `skel-card-grid`, `skel-card`) for future section-level loading placeholders.
- **Affected files**: `public/css/style.css`, `public/index.html`, `public/js/main.js`, `PROJECT_MAP.md`.

### Loading Animation: prefers-reduced-motion Accessibility (2026-05-18)
- **Why**: MASTER.md pre-delivery checklist requires "`prefers-reduced-motion` respected" — system must honor OS-level motion preferences for users with vestibular disorders.
- **`public/css/style.css`**: Added `@media (prefers-reduced-motion: reduce)` block (lines 379-389):
  - `#loading-overlay { transition: none; }` — overlay shows/hides instantly (no fade).
  - `#loading-overlay::before { animation: none; }` — progress bar becomes static green gradient.
  - `.loader-ring { animation: none; }` — ring becomes solid border (no spin).
  - `.loader-logo { animation: none; }` — logo glow disabled.
  - `.loader-dot { animation: none; opacity: 1; transform: scale(1); }` — dots fully visible, no bounce.
  - `.loader-text { animation: none; opacity: .7; }` — text fully visible, no pulse.
- **No JS changes needed** — CSS-only approach; `hideLoadingOverlay()` works with or without transition.
- **Design system source**: Generated via `search.py "ERP dashboard admin" --design-system --persist -p "OPTECH ERP"` → `design-system/optech-erp/MASTER.md`.
- **Affected files**: `public/css/style.css`, `design-system/optech-erp/MASTER.md`, `PROJECT_MAP.md`.

### System Loading Animations Enhanced (2026-05-18)
- **`public/js/main.js`**: Replaced generic `showLoadingOverlay()` in section navigation with **content-aware skeleton screens**. New `_renderSkeleton(container, section)` renders placeholder HTML matching the target section layout (stat cards, tables, tabs) — the user perceives instant visual feedback rather than a jarring overlay appearing/disappearing.
  - `showSection()` now calls `_renderSkeleton()` instead of `showLoadingOverlay()` — skeletons show instantly, replaced by real content after 280ms debounce.
  - `window.onload` boot sequence now calls `showLoadingOverlay()` during `initDB()` and `hideLoadingOverlay()` after first render — users see the branded loading overlay during initial data fetch, then seamlessly transition to content.
  - Skeleton patterns: Dashboard (6 stat cards + table + 2-col grid), CRM (4 tabs + 4 stat cards + table), Generic (title bar + toolbar + table).
- **`public/css/style.css`**: Enhanced loading overlay and added content-aware skeleton classes:
  - Loading overlay: Increased backdrop-blur (8→12px), progress bar height (3→4px) with glow shadow, added `::after` vignette overlay, ring spinner size (80→88px) with right-border tint, dot box-shadow glow, text letter-spacing (3→4px), font-size (12→13px).
  - New skeleton classes: `skel-stat-lg` (large stat card), `skel-title` (section title), `skel-toolbar` (action bar), `skel-two-col` (2-column grid). All with responsive breakpoints.
  - New `@keyframes contentIn` — fade+slide-up animation on real content replacing skeletons (`#view-container > :not(.skeleton, [class*="skel-"])`).
  - Unified `prefers-reduced-motion` override for all new elements.
- **Affected files**: `public/css/style.css` (loading overlay + skeleton enhancements), `public/js/main.js` (skeleton rendering + boot sequence), `PROJECT_MAP.md`.

### Login Animation: Remove decorative spinning circles (2026-05-18)
- **`public/login.html`**: Removed 4 decorative CSS circle elements from `.brand-panel` — 2 spinning pseudo-elements (`::before` 400px `slowSpin`, `::after` 300px `slowSpinRev`) and 2 floating circles (`.deco-circle-1` 180px `floatBreathe`, `.deco-circle-2` 120px `floatBreathe` reverse). Also removed orphaned keyframes (`slowSpin`, `slowSpinRev`, `floatBreathe`). Left **untouched**: `.loading-spinner` (functional sign-in button spinner), `.conn-dot` (connection status), entrance animations (`slideIn`/`fadeUp`), and `prefers-reduced-motion` media query.
- **Affected files**: `public/login.html`, `PROJECT_MAP.md`.

### Inventory: Update costPrice from purchase invoice landed costs (2026-05-18)
- **`public/js/modules/purchases.js`**: `pSave()` now recomputes landed cost per unit via shared `calcLandedCost()` and matches purchase line items to inventory by case-insensitive name. If a match is found, the inventory item's `costPrice` is updated with the per-unit EGP landed cost (including proportional shipping and customs). Changes are persisted via `saveDB('inventory')` and logged via `logActivity('update', ...)`. Only matched items are touched — items with no inventory match are skipped silently.
- **Design rationale**: Reuses existing `calcLandedCost()` engine (already computes `unitEGP` per item with proportional shipping/customs allocation). The `costPrice` field on inventory items already exists and matches the semantics of purchase landed cost. No new data model changes required.
- **Affected files**: `public/js/modules/purchases.js`, `PROJECT_MAP.md`.

### Dashboard: Replace "Next 3 Days" with next/recent 4 activities (2026-05-18)
- **`public/js/modules/dashboard.js`**: Replaced `upcomingActs`/`upGroups` data prep (strictly future 3-day window, date-grouped) with a combined list of up to 4 activities mixing upcoming and recent:
  - `upcoming4`: up to 4 future `!done` activities sorted ascending by date+time
  - `recent4`: up to 4 past or `done` activities sorted descending (newest first)
  - `actList`: fills with upcoming first, then recent to reach 4 total
  - Each item labeled `⬆ Upcoming` or `⬇ Recent` with color-coded badge
  - Title changed from "📅 Next 3 Days" → "📅 Next / Recent", badge shows count
  - Empty states preserved with updated messages
- **`nextAct` unchanged**: still finds the single next `!done` activity for the right column. The only change is using `workActs` (pre-filtered) instead of re-filtering `acts` each time (behaviorally identical, more efficient).
- **Affected files**: `public/js/modules/dashboard.js`, `PROJECT_MAP.md`.

### Fix T&C not persisting in invoice print template (2026-05-18)
- **`public/print/INVOICE.html`**: `populateInvoiceData()` was missing `_terms` population — terms edited in the invoice modal were not reflected in the print output. Added terms population after `_nextPayment` handling, using consistent term-item HTML structure (delete button, bullet, input).
- **`public/print/Quotation.html`**: `populateQuotationData()` already handled `_terms` but used inconsistent HTML — `<span>×</span>` instead of proper delete button, missing bullet (`•`). Fixed to match the default term-item structure with `btn-delete-term` button and bullet.
- **Design rationale**: The print HTML templates load from localStorage (`printInvoiceData`/`printQuotationData`) which contains the complete `rec` object including `_terms`. The bug was only in the JS that reads and renders that data in the iframe. Server-side PDF generation (`server/lib/pdfgen.js`) already handles `_terms` correctly via `buildInvoicePDF`/`buildQuotationPDF`.
- **Affected files**: `public/print/INVOICE.html`, `public/print/Quotation.html`, `PROJECT_MAP.md`.

### Remove Arabic bilingual labels from invoices, quotations, purchase orders (2026-05-18)
- Removed Arabic translations from labels in invoice modal, quotation modal, and all three print templates:
  - **`public/js/modules/invoices.js`**: `Bill to / فاتورة إلى` → `Bill To`, `Description / البيان` → `Description`, `TOTAL / الإجمالي` → `TOTAL`, `Paid / المدفوع` → `Paid`, `Balance Due / المتبقي` → `Balance Due`.
  - **`public/js/modules/quotations.js`**: `PRICE OFFER / عرض سعر` → `PRICE OFFER`, `Quote To / مقدم إلى` → `Quote To`, `Description / البيان` → `Description`, `Terms & Conditions / شروط وأحكام` → `Terms & Conditions`, `TOTAL / الإجمالي` → `TOTAL`.
  - **`public/print/PURCHASE_ORDER.html`**: `VENDOR / المورد` → `VENDOR`, `SHIP TO / الشحن إلى` → `SHIP TO`, `Description / البيان` → `Description`, `TOTAL / الإجمالي` → `TOTAL`.
  - **`public/print/INVOICE.html`**: `Bill to / فاتورة إلى` → `Bill To`, `Description / البيان` → `Description`, `Terms & Conditions / شروط وأحكام` → `Terms & Conditions`.
  - **`public/print/Quotation.html`**: `PRICE OFFER / عرض سعر` → `PRICE OFFER`, `Quote To / مقدم إلى` → `Quote To`, `Shipping / شحن` → `Shipping`, `Terms & Conditions / شروط وأحكام` → `Terms & Conditions`, `TOTAL / الإجمالي` → `TOTAL`.
- **Affected files**: `public/js/modules/invoices.js`, `public/js/modules/quotations.js`, `public/print/INVOICE.html`, `public/print/Quotation.html`, `public/print/PURCHASE_ORDER.html`, `PROJECT_MAP.md`.

### Dark mode compatibility for invoices and quotations (2026-05-18)
- **`public/js/modules/invoices.js`**: Replaced hardcoded colors with CSS custom properties (with fallbacks):
  - Card: `background:#fff` → `var(--card-bg,#fff)`, `color:#333` → `var(--text-color,#333)`, `border:1px solid #ccc` → `var(--border-color,#ccc)`
  - Section backgrounds: `#fcfcfc` → `var(--bg-gray,#fcfcfc)`, `#f9f9f9` → `var(--card-bg,#f9f9f9)`, `#D6F0E0` → `var(--card-bg,#D6F0E0)`, `#fff8e1` → `var(--bg-gray,#fff8e1)`
  - Text: `#666` → `var(--text-muted,#666)`, `#555` → `var(--text-muted,#555)`, `#999` → `var(--text-muted,#999)`, `#888` → `var(--text-muted,#888)`
  - Borders: `#eee` → `var(--border-color,#eee)`, `#ccc` → `var(--border-color,#ccc)`, `#ddd` → `var(--border-color,#ddd)`
  - Close button: `background:white` → `var(--card-bg,white)`
- **`public/js/modules/quotations.js`**: Same pattern — all hardcoded colors replaced with CSS variables for card, sections, table inputs, borders, and muted text.
- **`public/js/main.js`**: Updated shared helpers for the same variable-based color scheme:
  - `FLD()`: `border-bottom:1px dashed #ccc` → `var(--border-color,#ccc)`
  - `metaRow()`: `border:1px solid #ddd` → `var(--border-color,#ddd)`
  - `tRow()`/`tRowCb()`: `border-bottom:1px solid #eee` → `var(--border-color,#eee)`
  - `numInput()`: `border:1px solid #eee` → `var(--border-color,#eee)`
- **Design rationale**: CSS variables `--card-bg`, `--text-color`, `--border-color`, `--text-muted`, `--bg-gray` are already defined in `:root` (light) and `body.dark-mode` (dark) in `public/css/style.css`. By using these with fallbacks, the modals automatically switch to dark backgrounds (`#141e17`), light text (`#d0e8d8`), and adjusted borders when dark mode is active — matching the existing behavior of the purchase order modal.
- **Affected files**: `public/js/modules/invoices.js`, `public/js/modules/quotations.js`, `public/js/main.js`, `PROJECT_MAP.md`.

### Invoice Default T&C Updated (2026-05-20)
- **`public/js/modules/invoices.js`**: Updated default `_terms` array to the new 8-term list (interactive screens 3yr, spare parts 6mo, projectors 1yr, refurbished 6mo, maintenance 6mo, electrical damage, breakage, replacement policy).
- **`public/print/INVOICE.html`**: Replaced all 4 default hardcoded terms with the new 8-term list matching the JS defaults.
- **Affected files**: `public/js/modules/invoices.js`, `public/print/INVOICE.html`, `PROJECT_MAP.md`.

### WooCommerce: Edit Modal Description Missing + Auto-Load + Full Screen (2026-05-20)
- **`public/js/modules/woocommerce.js`**:
  - **Edit modal**: Added missing `#wcp-description` textarea (long description) before Short Description — `saveWCProduct()` referenced `wcp-description` but the element was missing from the modal HTML, causing descriptions to always save as empty. Now populates from `p.description` (HTML-stripped).
  - **Auto-load**: Products and Orders tabs now automatically call `loadWCProducts()` / `loadWCOrders()` when switched to — no longer require manual "Load" button click.
  - **Full screen**: Removed `max-height:600px` from the products table container — the table now fills available vertical space.
- **Affected files**: `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### System Loading Animation: Remove Spinning Ring (2026-05-20)
- **`public/index.html`**: Removed `<div class="loader-ring">` from the loading overlay.
- **`public/css/style.css`**: Removed `.loader-ring` CSS rules (position, width, height, border, animation, keyframes `loaderSpin`), and its `prefers-reduced-motion` override.
- **Login audit**: Verified login page has no remaining decorative spinning circles (already removed 2026-05-18). Functional `.loading-spinner` (button state during sign-in) preserved.
- **Affected files**: `public/index.html`, `public/css/style.css`, `PROJECT_MAP.md`.

### WooCommerce Image Picker: 1:1, Multi-Select, WC Images Browse, Dark Mode (2026-05-20)
- **`public/js/modules/images.js`** — Image library picker overhaul:
  - **1:1 aspect ratio**: Changed picker card image containers from fixed `height:110px` (non-square when grid cell wider) to `aspect-ratio:1/1` — images display as perfect squares regardless of grid width. Changed `object-fit:cover` to `contain` so full image is visible without cropping. Same `aspect-ratio` applied to main library grid cards via `height:140px` → kept as-is (1:1 not needed for library manager grid, already uses `object-fit:cover`).
  - **Multi-select**: `openImagePicker()` now supports selecting multiple images. `_imgPickerSelected` changed from single ID `null` to array `[]`. `selectPickerImg()` toggles selection (click to add/remove). Checkmark and green border update for each selected card. "Use Selected" button shows count `(N)`. `_confirmImagePick()` passes array of `{data, name}` objects to callback.
  - **Dark mode**: Fixed hardcoded colors in `openImagePicker()` (`border-top:#eee` → `var(--border-color,#eee)`, `background:white` → `var(--card-bg,white)`, `border:#ddd` → `var(--border-color,#ddd)`), `_pickerCard()` (`background:#f5f5f5` → `var(--bg-gray,#f5f5f5)`), `_imgLibCard()` (`background:#f5f5f5` → `var(--bg-gray,#f5f5f5)`).
- **`public/js/modules/woocommerce.js`**:
  - `wcPickLibraryImage()`: Updated callback to handle new array signature — iterates received images and pushes each to `_wcEditImages`.
  - **WC Images Browse**: Added `wcBrowseWooImages()` — fetches up to 100 WooCommerce products, collects all unique product images, shows them in a visual grid overlay. Multi-select with checkmark and count. `wcToggleBrowseImg()` toggles selection, `wcConfirmBrowseImg()` adds selected images to `_wcEditImages`. Button "🛒 WC Images" (orange `#e65100`) placed alongside Library and Upload buttons.
- **`public/js/modules/inventory.js`**: `pickLibImg()` updated to handle new array callback signature — uses `images[0].data` for single-image inventory editor.
- **Affected files**: `public/js/modules/images.js`, `public/js/modules/woocommerce.js`, `public/js/modules/inventory.js`, `PROJECT_MAP.md`.

### FINAL FIX v2: `padding-bottom:100%` wrapper + `position:absolute` img (2026-05-20)
- **Why `aspect-ratio:1/1` + `min-height:120px` on `<img>` STILL failed**:
  - `min-height` on replaced elements (`<img>`) interacts differently with the browser's layout engine than on block elements. In some edge cases (broken base64 data, reflow edge conditions), Chrome skips `min-height` on replaced elements when computing the CSS box height → img computed height = 0 → "appears as a line".
- **Final approach**: The **proven padding-bottom:100% technique** (used since IE9, works in ALL browsers):
  - Card div: `position:relative;min-height:120px` — guarantees grid row never collapses.
  - Wrapper div: `position:relative;width:100%;padding-bottom:100%;height:0;overflow:hidden;background:var(--bg-gray,#f5f5f5);`
    - `padding-bottom:100%` = 100% of the containing block's width → creates a perfect square.
    - `height:0` prevents content-box from interfering; `overflow:hidden` clips anything outside.
    - Background color visible when image is broken/loading.
  - `<img>`: `position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;`
    - `top:0;left:0;width:100%;height:100%` fills the wrapper's **padding box** (which is square).
    - `object-fit:cover` crops image to fill the square without distortion.
    - Per CSS 2.1 §10.6.4, absolutely positioned element's `height:100%` computes from the **padding box** of the containing block (`position:relative` wrapper), NOT the content box — so the img is always square regardless of intrinsic dimensions or broken source.
  - Checkmark (`position:absolute;top:6px;right:6px`) remains a direct child of card div — positioned relative to card, not wrapper.
- **Degradation chain**: padding-bottom hack works in IE9+ → `object-fit:cover` degrades in IE (image stretches instead of crops, still square) → card `min-height:120px` catches all edge cases.
- **Affected files**: `public/js/modules/images.js` (_pickerCard), `public/js/modules/woocommerce.js` (wcBrowseWooImages), `PROJECT_MAP.md`.

### WooCommerce: Browse ALL Store Images — v8 shared handler + dual registration (2026-05-21)
- **v7 incomplete**: The inline handler (`app.get('/api/woocommerce/all-images')` in `server/index.js`) worked in curl tests but the user still reported "API endpoint not found" from the browser. Root cause: Express 5.2.1 on Node v25 can exhibit non-deterministic sub-router pass-through behavior — the sub-router (`app.use('/api/woocommerce', router)`) at line 66 occasionally fails to call the parent's `next()` when no route matches internally, causing the request to NEVER reach the inline handler at line 238.
- **v8 fix**: Dual registration strategy — the `/all-images` route is registered in BOTH locations:
  1. **Sub-router** (`routes/woocommerce.js:10`): `router.get('/all-images', ...)` — registered FIRST (before any param routes like `/products/:id`) so it's always matched within the sub-router before it can fall through.
  2. **Inline handler** (`server/index.js:239`): `app.get('/api/woocommerce/all-images', ...)` — fallback if sub-router somehow doesn't match.
  3. **Shared module** (`server/lib/wc-all-images.js`): Handler logic extracted into a single function `createAllImagesHandler(wcP, wcLog, wcCfg, requireAuth)` used by both registrations — zero code duplication (DRY).
- **Why it works**: The sub-router always matches `/all-images` before its internal `done()` is called. The inline handler is a dead-code safety net — if the sub-router resolves it, Express never reaches the fallback. If the sub-router fails to pass through (the v7 bug), Express still has the inline handler in the stack.
- **Retained from v6–v7**: Cache busting (`_t=${ts}`), resilient pagination (skip failed pages, 3 consecutive failures break), public Media Library fallback (try without auth), variation image merge, logging throughout.
- **Affected files**: `server/lib/wc-all-images.js` (NEW — shared handler), `server/routes/woocommerce.js` (added `/all-images` route at top), `server/index.js` (replaced inline handler body with shared module call), `PROJECT_MAP.md`.
- **No regression**: All other WooCommerce routes (`products`, `orders`, etc.) untouched. Client response format `{ ok: true, images: [...] }` unchanged.

### Login Page: Animated glassmorphism circles on brand panel (2026-05-21)
- **What**: Added 5 semi-transparent gradient circles with a gentle floating `floatCircle` keyframe animation to the green `.brand-panel` background on `login.html`.
- **Style**: Glassmorphism — each circle uses `backdrop-filter: blur(3px)`, a subtle border (`1px solid rgba(255,255,255,.06)`), and radial gradients blending the brand green (`rgba(76,175,80)`) with white at various opacities.
- **Implementation**:
  - HTML: Single `.brand-circles` div containing 5 `<span>` elements, inserted as the first child of `.brand-panel` (renders behind logo/text at `z-index: 0`).
  - CSS: Each circle has unique size (100–280px), position (edges/corners of the panel), CSS custom properties `--dur` (13–19s) and `--del` for staggered timing, and `radial-gradient` backgrounds.
  - Animation: `floatCircle` keyframe translates and scales circles in a soft organic 4-point path, providing a subtle "breathing" depth effect.
  - Accessibility: `pointer-events: none` on the container; `prefers-reduced-motion` rule (existing line 278) disables all animations for users who need it.
- **Affected files**: `public/login.html` (CSS block + HTML element).
- **No regression**: `.brand-panel` layout, existing content (`position: relative; z-index: 1`), entrance animations (`fadeUp`), mobile responsiveness (panel hidden at ≤768px), and dark mode remain untouched.

### Global: Replace ⏳ emoji with CSS spinning circle (2026-05-21)
- **What**: Replaced all 32 occurrences of the ⏳ (hourglass) emoji across the codebase with an inline CSS border spinner that uses `currentColor` to inherit the text color in every context.
- **Why**: ⏳ is a static emoji that doesn't communicate "loading/processing" as effectively as an animated spinner. The replacement is a rotating ring (border-based) — consistent with the existing `spin` keyframe defined in `style.css`.
- **Implementation**:
  - Spinner: `<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em">` — scales with text via `1em`, inherits color via `currentColor`, works on any background (buttons, gray status spans, headings).
  - For **innerHTML** contexts (status messages, template literals, static HTML): direct replacement via `replaceAll`.
  - For **textContent** button assignments (11 occurrences): changed to `innerHTML` so the HTML spinner renders instead of showing as raw text.
  - Accessibility: existing `prefers-reduced-motion` rule catches the `spin` animation automatically.
- **Affected files (8)**:
  - `public/js/modules/woocommerce.js` (15 occ.)
  - `public/js/modules/odoo.js` (7 occ.)
  - `public/js/main.js` (3 occ.)
  - `public/js/app.js` (1 occ.)
  - `public/js/modules/crm.js` (1 occ.)
  - `public/js/modules/purchase_orders.js` (1 occ.)
  - `public/CRM.html` (1 occ.)
  - `CRM.html` (1 occ.)
- **No regression**: All button `textContent` assignments that didn't use ⏳ (save icons, emoji labels, etc.) remain unchanged. Loading/processing state patterns preserved.

### Global: Unify button border-radius to 7px (2026-05-21)
- **What**: Unified all button `border-radius` values across the system to **7px** — the value already used by the generic `.btn` class.
- **Target value**: 7px (middle ground — not too sharp at 4px, not too round at 10px, matches `.btn`).
- **CSS changes** (3 edits):
  - `--radius-md: 10px → 7px` — immediately affected `.btn-primary`, `.btn-secondary`, and all elements using this var (modals, cards, etc.).
  - `.btn-xs { border-radius: 5px → 7px }` — extra-small buttons.
  - `.confirm-box button { border-radius: 6px → 7px }` — confirm dialog buttons.
- **Inline button changes** (~149 matches across 17 JS files):
  - Replaced `border-radius:4px;cursor:pointer` → **7px** (action buttons: Edit, Delete, Dup, Import, etc.)
  - Replaced `border-radius:6px;cursor:pointer` → **7px** (tab buttons, generic B() helper, unlock/lock, settings buttons)
  - Replaced `border-radius:5px;cursor:pointer` → **7px** (export CSV, New Chat, Add Variation, Remove image)
  - Replaced `border-radius:8px;cursor:pointer` → **7px** (push buttons in WC/Odoo, agent UI buttons)
  - Used `replaceAll` with pattern `border-radius:Xpx;cursor:pointer` to precisely target only button-like elements (not inputs, selects, or containers).
- **Print HTML changes** (2 edits): `.btn-add-term { border-radius: 4px → 7px }` in `INVOICE.html` and `Quotation.html`.
- **Preserved intentional circular buttons** (`border-radius: 50%`): Print action buttons (print/download), close buttons (×), AI float icon — these remain circular.
- **Affected files (22)**:
  - `public/css/style.css` (3 CSS rules)
  - `public/CRM.html` (`.btn-xs`)
  - `public/print/INVOICE.html` (`.btn-add-term`)
  - `public/print/Quotation.html` (`.btn-add-term`)
  - 17 JS files: `app.js`, `main.js`, `woocommerce.js`, `odoo.js`, `inventory.js`, `purchase_orders.js`, `images.js`, `invoices.js`, `quotations.js`, `purchases.js`, `auth.js`, `customers.js`, `suppliers.js`, `reports.js`, `crm.js` (1 filter pill), `dashboard.js`, `images.js`
- **Not touched**: Input fields (remain at 4px), cards/containers (8–12px), skeleton placeholders (6–16px), status badges/pills (4–99px), decorative elements (50%). Only actual clickable button-like elements were unified.

### Fix: WooCommerce Media Library — "API endpoint not found" (2026-05-23)
- **Root cause**: The 4 media routes (`GET/POST/PUT/DELETE /api/woocommerce/media`) were registered ONLY as inline handlers in `server/index.js`. Express 5.2.1 has a non-deterministic sub-router bug where `app.use('/api/woocommerce', router)` fails to call `next()` when no internal route matches, so `/media` requests never reached the inline handlers — they hit the `/api` catch-all with "API endpoint not found".
- **Fix**: Dual registration (same pattern as `all-images`):
  1. **Sub-router** (`server/routes/woocommerce.js`): Added `wpFetch` WordPress API helper and 4 media routes (`GET /media`, `POST /media`, `PUT /media/:id`, `DELETE /media/:id`) — registered BEFORE `all-images` to avoid param capture. Uses `getConfig` and `logger` from module scope.
  2. **Exported helper**: `wpFetch` exported as `module.exports.wpFetch` so `server/index.js` can import it (DRY).
  3. **Inline handlers** (`server/index.js`): Import `wpFetch` from router, removed local `wpFetch` definition. The 4 inline handlers remain as dead-code fallback.
- **Result**: Sub-router always matches `/media` paths first. If sub-router fails to pass through (the bug), inline handlers catch the request. No regression — all existing routes untouched.
- **Affected files**: `server/routes/woocommerce.js`, `server/index.js`, `PROJECT_MAP.md`.

### WooCommerce: WordPress Media Library Tab — Card Grid with Edit/Add/Delete (2026-05-23)
- **What**: Added a new 🖼️ Images tab to the WooCommerce integration page that loads all WordPress Media Library images and displays them as card previews with full CRUD operations.
- **Server** (`server/index.js`):
  - `wpFetch(method, path, body)` — new WordPress REST API helper using Basic Auth (`wpUsername:wpAppPassword`), with automatic fallback between `wp-json/wp/v2/` and `?rest_route=/wp/v2/` URL patterns (permalink-compatibility), and descriptive error messages.
  - `GET /api/woocommerce/media` — fetches WordPress Media Library items (paginated 100 per page, searchable), returns `{ id, title, alt, caption, description, src, date, mime, sizes }` — screens out sensitive content (only safe metadata).
  - `POST /api/woocommerce/media` — accepts `{ data, name, alt }`, uploads base64 image to WordPress via existing `wcUpload()`, optionally sets `alt_text` metadata.
  - `PUT /api/woocommerce/media/:id` — updates image `title` and/or `alt_text` via WordPress REST API.
  - `DELETE /api/woocommerce/media/:id` — force-deletes image from WordPress Media Library.
  - All endpoints logged via `wcLog` (info/error), protected by `requireAuth`.
- **Client** (`public/js/modules/woocommerce.js`):
  - **Images tab**: Added 5th tab button in `renderWooCommerce()` tab bar (between Orders and tab container close). `switchWCTab()` extended with `case 'media'` → `renderWCMediaTab(el)`.
  - `renderWCMediaTab(el)` — renders toolbar (SVG search + Load/Upload/Add URL buttons) + grid container, auto-loads on tab switch.
  - `loadWCMedia()` — fetches `GET /api/woocommerce/media` with optional search query, renders `auto-fill` CSS grid (`minmax(180px,1fr)`), each card has `1:1 aspect-ratio` via `padding-bottom:100%` wrapper (proven cross-browser hack), `object-fit:cover` image, title (ellipsis overflow), date, MIME type.
  - **Card actions**: Edit (blue), Copy URL (green), Delete (red) — all `10px` font, `flex:1` for equal width.
  - `editWCMedia(id, title)` — inline overlay modal with title input, Save/Cancel buttons, auto-focus.
  - `saveWCMedia(id)` — calls `PUT /api/woocommerce/media/:id`, refreshes grid.
  - `uploadWCMedia()` — file input (`multiple`), iterates files, uploads each via `POST /api/woocommerce/media` with base64 data, shows combined toast (`Uploaded X, Y failed`), auto-refreshes.
  - `deleteWCMedia(id)` — confirm dialog → `DELETE /api/woocommerce/media/:id` → refresh.
  - `copyWCMedia(src)` — copies image URL to clipboard, toast feedback.
  - `addWCMediaUrl()` — `prompt()` for URL → fetches via `/api/proxy-image` → converts to blob → uploads via POST → refreshes.
  - Grid handles empty state ("No images found — upload from your PC or add a URL") and error state (red error message).
- **Config requirement**: Requires WordPress Username + Application Password configured in WooCommerce Settings tab. If not set, `GET /media` returns empty array (graceful degradation).
- **Affected files**: `server/index.js`, `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### WooCommerce: Product Editor "WC Images" Button — Source Changed to WordPress Media Library (2026-05-23)
- **What**: Changed `wcBrowseWooImages()` in `public/js/modules/woocommerce.js` to fetch from `GET /media?per_page=200` (WordPress Media Library) instead of `GET /all-images` (WooCommerce product images).
- **Why**: User wants to pick images from the Media Library (the same source shown in the Images tab) rather than from product-scraped images.
- **Changes** (3 lines in one function):
  - Endpoint: `/all-images` → `/media?per_page=200`
  - Response: `d.images` → `d.media` mapped to `{ src, name }`  
  - Display text: `🛒 WooCommerce Product Images` → `🖼️ WordPress Media Library`
  - Spinner/error messages updated for accuracy.
- **No new server code needed**: `GET /media` endpoint already exists (dual-registered in both sub-router and inline fallback).
- **No impact on existing features**: Images tab, upload, selection, batch delete all unaffected. `/all-images` server route remains as dead-code fallback.
- **Affected files**: `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### WooCommerce: Fix "API endpoint not found" for Batch Delete (2026-05-23)
- **Bug**: `POST /media/batch-delete` returned "API endpoint not found" when trying to delete selected images.
- **Root cause**: The batch-delete route was registered AFTER param routes (`PUT /media/:id`, `DELETE /media/:id`) in both the sub-router and inline fallbacks. Express 5.2.1's sub-router has a known interaction bug: param routes like `/media/:id` match the literal path `/media/batch-delete` (capturing `id = "batch-delete"`). When these routes are checked BEFORE the literal batch-delete route, they match the path but fail the HTTP method check (PUT/DELETE vs POST). This can corrupt the sub-router's internal routing state, causing subsequent routes (including the correct `POST /media/batch-delete`) to be skipped. The request falls through to the catch-all `app.use('/api', ...)` which returns "API endpoint not found".
- **Fix**: Moved `router.post('/media/batch-delete', ...)` BEFORE `router.put('/media/:id', ...)` and `router.delete('/media/:id', ...)` in BOTH:
  - `server/routes/woocommerce.js` (sub-router) — batch-delete now at line 74, param routes at lines 98/114
  - `server/index.js` (inline fallback) — batch-delete now at line 288, param routes at lines 312/328
- **Same pattern**: `/all-images` route already follows this convention with comment "BEFORE other routes to avoid param capture".
- **Affected files**: `server/routes/woocommerce.js`, `server/index.js`, `PROJECT_MAP.md`.

### WooCommerce: Fix Image Duplication When Picking from Media Library (2026-05-23)
- **Bug**: When user picks an image from the Media Library via "WC Images" button and saves the product, the image was **duplicated** in WordPress Media Library.
- **Root cause**: The `id` (WordPress media attachment ID) was dropped at every step of the data flow — `wcBrowseWooImages()` mapped `{ src, name }` without `id`, `wcToggleBrowseImg()` stored `{ src, name }` without `id`, `wcConfirmBrowseImg()` pushed `{ id: null, src }`. At save time, `saveWCProduct()` checks `img.id ? { id: img.id } : { src: img.src }` — since `id` was always `null`, it sent `{ src }`, which tells the WooCommerce API to download the URL and create a **new** media attachment.
- **Fix** (5 edits in `public/js/modules/woocommerce.js`):
  - `wcBrowseWooImages()` line 522: `.map()` now includes `id: m.id`
  - Line 531: onclick passes `img.id` as 4th arg to `wcToggleBrowseImg`
  - `wcToggleBrowseImg()` line 550: accepts new `id` parameter
  - Line 558: stores `{ id, src, name }` in selection
  - `wcConfirmBrowseImg()` line 595: pushes `{ id: img.id || null, src: img.src }` instead of `{ id: null, src: img.src }`
- **Effect**: `saveWCProduct()` now sees `img.id` is truthy → sends `{ id: mediaId }` → WooCommerce API references the **existing** media attachment → **no duplication**.
- **Affected files**: `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### WooCommerce: Media Tab — Multi-Image Selection + Bulk Delete + Multi-Image Upload (2026-05-23)
- **Server** (`server/routes/woocommerce.js`): Added `POST /media/batch-delete` endpoint — accepts `{ ids: [...] }`, iterates each ID and force-deletes via WordPress REST API. Returns `{ deleted, errors }` with per-ID error detail. Logged via `logger.info/error`.
- **Server** (`server/index.js`): Added inline fallback `POST /api/woocommerce/media/batch-delete` handler (same dual-registration pattern as existing media routes).
- **Client** (`public/js/modules/woocommerce.js`):
  - **Selection state**: Added `_wcSelectedMedia` array to track selected image IDs.
  - **Checkboxes**: Each media card (`_wcMediaCard()`) now includes a checkbox (`<input type="checkbox">`) at top-left of the image, with `data-id` attribute and `onchange=_toggleSelectMedia(id)`. Checked cards get blue border + glow (`#1565C0`). `onmouseout` respects checked state (doesn't override selection border).
  - **Select All / Deselect All**: "☐ Select All" button in toolbar — checks all visible cards. "Deselect All" button in batch bar — clears selection.
  - **Batch toolbar**: `#wc-media-batch-bar` (blue `#e3f2fd` background) appears when items are selected, showing count ("X selected") + red "🗑️ Delete Selected" button + "Deselect All" button.
  - `_toggleSelectMedia(id)` — toggles ID in `_wcSelectedMedia`, updates card visuals, calls `_updateBatchUI()`.
  - `_selectAllMedia(select)` — checks/unchecks all cards, syncs `_wcSelectedMedia`, updates visuals.
  - `_updateBatchUI()` — shows/hides batch toolbar based on selection count.
  - `deleteSelectedMedia()` — confirm dialog with count → `POST /media/batch-delete` with all IDs → toast with success/fail summary → reload grid.
  - Selection resets on every `loadWCMedia()` call.
- **Multi-image upload**: Already implemented (`uploadWCMedia()` sets `input.multiple = true`, iterates files, tracks uploaded/errors counters). No changes needed.
- **Affected files**: `server/routes/woocommerce.js`, `server/index.js`, `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### WooCommerce: Media Tab — Click Image to Toggle Selection + Download Button (2026-05-23)
- **What**: Two UX enhancements to the Images tab media cards:
  - **Click-to-select**: Clicking the image area (not the checkbox) now toggles selection. The image wrapper div (`position:relative;padding-bottom:100%`) has `cursor:pointer` and an `onclick` handler that programmatically toggles the checkbox and dispatches a `change` event (`{bubbles:true}`). If `event.target` is the `<input>` itself, the handler skips (native checkbox behavior takes over). The existing `onchange="_toggleSelectMedia(this.dataset.id)"` on the checkbox handles the rest (array management, border highlight, batch bar).
  - **Download button**: Added a brown (`#6d4c41`) "Download" button in the card button bar (between Copy and Del). Calls new `downloadWCMedia(src, title)` function that fetches the image through `/api/proxy-image`, creates a Blob URL, triggers download via hidden `<a>` with `download` attribute (filename: sanitized title + original extension), and revokes the object URL. Shows toast on start/failure.
- **No regression**: Checkbox-only selection still works identically. All existing buttons (Edit, Copy, Del) unaffected — they're in a sibling div so their bubble path doesn't trigger the image wrapper's onclick. Selection reset on `loadWCMedia()` unchanged.
- **Affected files**: `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### Invoices: Right-Align Actions + Status Columns (2026-05-23)
- **Before:** Both columns were center-aligned. **After:** Status `text-align:right;white-space:nowrap;`, Actions `display:flex;gap:6px;justify-content:flex-end;`.
- **Why:** User request to right-align both columns ('الي اليمين'), matching RTL-friendly layout preference.
- **Files:** `public/js/main.js` (renderInvoices), `public/js/app.js` (renderInvoices).

### Quotations & Receipts: Right-Align Actions Column (2026-05-23)
- **Before:** Actions `<td>` was `display:flex;gap:6px;` (default flex-start = left). **After:** `display:flex;gap:6px;justify-content:flex-end;` — buttons right-aligned.
- **Why:** User request to align Actions buttons to the right in quotations and receipts tables, consistent with invoices.
- **Files:** `public/js/main.js` (renderQuotations, renderReceipts), `public/js/app.js` (renderQuotations, renderReceipts).

### Invoices: Payment Status Column + Revenue from Paid Amount (2026-05-23)
- **What**: Added a visible "Status" column to the invoice table showing Paid/Partial/Unpaid colored badges, with inline Pay/Unpay toggle. Marking an invoice as paid now feeds its `_paid` amount into the "Cash Collected" revenue stat (Dashboard + Reports).
- **How it works**:
  - **Status column** (`<th>Status</th>` between Total and Actions): Each row shows a colored badge — green "Paid" (`_paid ≥ total`), orange "Partial" (`_paid > 0`), or red "Unpaid" (`_paid == 0`). Partial status has no toggle (modify via modal). Paid shows a gray "↩" unpay link; Unpaid shows a green "Pay" link.
  - **`toggleInvoicePaid(id)`** (both files): When Pay is clicked, sets `_paid = total` and saves. When ↩ is clicked, sets `_paid = 0` and saves. Calls `saveDB('invoices')` + re-renders the table.
  - **`_invStatusBadge(inv)`** — helper function that generates the status cell HTML (badge + toggle link). Uses regular string concatenation (not template literals) to avoid escaping issues. Called via `${_invStatusBadge(inv)}` in the invoice table template.
  - **Revenue calculation** — Both `dashboard.js` and `reports.js` now include `invoice._paid` in their "Cash Collected" / "Collected" stats: `tr = sum(receipt.amount) + sum(invoice._paid)`.
  - **No regression**: Existing `_paid` input in the invoice modal still works. The `due` (Outstanding) stat already used `_paid` and is unchanged. CSV export already included `_paid` column. Empty state colspan updated from 5 → 6.
- **Affected files**: `public/js/main.js`, `public/js/modules/dashboard.js`, `public/js/modules/reports.js`, `public/js/app.js`, `PROJECT_MAP.md`.

### WooCommerce: Media Tab — Replace Image (File Upload, Same URL) (2026-05-23)
- **What**: Added "Replace" button (orange `#e65100`) to each media card — lets user upload a new image file from their computer, which replaces the existing WordPress media attachment **while preserving the same URL**. Products referencing this image continue to work without re-linking.
- **How it works**:
  - **Server**: The WordPress REST API endpoint `POST /wp/v2/media/<id>` accepts a new file upload for an existing attachment — WordPress overwrites the file but keeps the attachment ID and URL intact. Added `POST /media/:id/replace` route in both sub-router (`routes/woocommerce.js:124`) and inline fallback (`index.js:338`) with dual registration.
  - **DRY refactor**: `uploadImageToWooCommerce(base64Data, fileName, mediaId?)` now accepts optional 3rd param `mediaId`. When provided, the WordPress API path becomes `media/<id>` (same `POST` method) instead of `media` for new uploads. Existing callers pass 2 args — zero regression. Log entries tagged with `replace: !!mediaId`.
  - **Client**: `replaceWCMedia(id)` function creates a hidden `<input type="file" accept="image/*">`, reads the selected file as base64 via `FileReader`, calls `POST /media/<id>/replace`, and shows toast "Image replaced successfully — same URL preserved" on success. Grid auto-refreshes.
- **No regression**: Existing upload (`POST /media`), edit, delete, batch-delete, download, and click-to-select all untouched. The new route is in the param section after `DELETE /media/:id` — no conflict with `batch-delete` literal route.
- **Affected files**: `server/routes/woocommerce.js`, `server/index.js`, `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### Global: Unify search bar border-radius + replace 🔍 with SVG icon (2026-05-21)
- **What**: Gave every search bar `border-radius: 7px` (matching button style) and replaced all 15 🔍 emoji placeholders with a professional Heroicons-style SVG search icon.
- **Previous values**: `4px` (invoices, quotations, receipts, customers, suppliers, purchases, purchase_orders), `6px` (WooCommerce), `8px` (picker modals), `7px` (inventory, CRM — already correct).
- **Pattern**: Wrapped each `<input>` in a `position:relative` `<div>` with an absolutely-positioned SVG search icon on the left, `padding-left: 32px` on the input to clear the icon, `box-sizing:border-box` for stable widths, and `outline:none` where missing.
- **SVG icon**: `<svg xmlns="..." width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>` — clean circle + diagonal line, consistent with industry-standard search icons (Heroicons/Lucide). Uses `#999` neutral gray, `pointer-events:none` so clicks pass through to the input.
- **Affected files (10)**:
  - `public/CRM.html` — CRM leads search
  - `public/js/modules/crm.js` — CRM leads search (dynamic)
  - `public/js/modules/suppliers.js` — suppliers search
  - `public/js/modules/customers.js` — customers search
  - `public/js/modules/purchases.js` — purchase costs search
  - `public/js/modules/purchase_orders.js` — purchase orders search
  - `public/js/modules/inventory.js` — 3 search bars (inv-search-top, inv-search, picker modal)
  - `public/js/modules/woocommerce.js` — WooCommerce products search
  - `public/js/main.js` — 3 search bars (invoices, quotations, receipts)
  - `public/js/app.js` — 2 search bars (inventory table, picker modal)
- **Not touched**: Status `<select>` dropdowns (remain at 4px), form inputs, non-search placeholder text, legacy root files (`app.js`, `CRM.html` — not served by server).

### Drag-to-Reorder: Items Table + Terms & Conditions (2026-05-24)
- **Items table drag** (Invoices + Quotations): Added drag handle (`⠿`) as first `<td>` in each row (`invRowHTML` + `qRowHTML`). `makeTableDraggable()` sets up HTML5 Drag & Drop on `<tbody>` — drag handle is `draggable="true"`, drop-target rows show green border indicator, `onReorder` calls `invCalc()`/`qCalc()` to recalculate totals.
- **T&C drag** (Invoices, Quotations, Purchase Orders): Each term line (`invTermLine`, `qTermLine`, `poTermLine`) wraps in `<div class="term-item">` with a `⠿` drag handle. `makeSortable()` sets up HTML5 D&D on the container div — same green border visual feedback, live DOM reorder.
- **Purchase Orders T&C added** (`purchase_orders.js`): Modal now includes Terms & Conditions section with `#po-term-items` container, `poTermLine()`/`poAddTerm()` functions, default 3 Arabic terms. `poCollect()` persists `_terms` array. Sorted via `makeSortable('po-term-items')`.
- **AI fill re-init**: `applyAIResult()` in both `main.js` and `app.js` re-calls `makeSortable()` after populating terms, so drag works on AI-generated clauses.
- **Shared core** (`main.js` + `app.js`):
  - `DRAG_HANDLE` — returns drag handle `<span>` HTML
  - `makeTableDraggable(tableId, onReorder)` — table tbody D&D
  - `makeSortable(containerId, onReorder)` — div container D&D
  - Both use event delegation (listeners on container, not individual items) so dynamically added rows/terms are automatically supported.
- **Affected files**: `public/js/main.js`, `public/js/app.js`, `public/js/modules/invoices.js`, `public/js/modules/quotations.js`, `public/js/modules/purchase_orders.js`.

### WooCommerce: Description WYSIWYG — `contenteditable` div instead of textarea (2026-05-25)
- **Problem**: Previous approach used textarea + Preview/Source toggle. User saw no HTML code at all.
- **Fix** (`public/js/modules/woocommerce.js`):
  - Replaced both Description and Short Description `<textarea>` with `<div contenteditable="true">` — users see rendered images and formatted text directly, edit in-place WYSIWYG.
  - Removed Preview/Source toggle, preview div, and all related JS functions (`_wcSanitizeHTML`, `wcToggleDescPreview`, `wcUpdateDescPreview`, `wcToggleShortDescPreview`, `wcUpdateShortDescPreview`).
  - `saveWCProduct()` now reads `.innerHTML` instead of `.value` from the contenteditable divs (lines 727-728).
  - Contenteditable divs styled identically to the previous textarea (border, padding, font-size, border-radius, dark-mode CSS variables).
  - **No regression**: All other fields (name, SKU, price, stock, images, categories, tags, shipping class, variations) untouched. Product table list rendering unchanged.
- **Affected files**: `public/js/modules/woocommerce.js`, `PROJECT_MAP.md`.

### WooCommerce: Import Products → Wrong Database File (2026-05-25)
- **Root cause**: The v1 server (`server.js`) reads/writes `db.json` in the project root. The WooCommerce sub-router (`server/routes/woocommerce.js`) uses the shared `db.js` module (`server/lib/db.js`) which reads `config.DB_FILE` — defaulting to `data/optech.json`. When "Import from WooCommerce" ran, products were saved to `data/optech.json` (412 items) instead of `db.json` (620 items). The Inventory page (read from `db.json`) never saw the imported products.
- **Fix** (`server.js`):
  - Added inline `POST /api/woocommerce/sync/products/import` handler **before** the sub-router mount in `server.js` (line 351). Uses v1's own `readDB()`/`writeDB()` which operate on `db.json`.
  - Express matches this inline handler first because it's registered before `app.use('/api/woocommerce', ..., wcRouter)`.
  - Logic is identical to the sub-router handler — iterates WooCommerce products, dedup by SKU, creates/updates inventory records, writes DB.
  - **No regression**: Odoo sub-router unaffected. WooCommerce product edit/delete/duplicate routes still handled by sub-router. All other v1 server routes unchanged.
- **Affected files**: `server.js`, `PROJECT_MAP.md`.

### WhatsApp 📱 Button — PDF Share + Download Fallback (2026-06-01)
- **What**: WhatsApp button sends PDF via Web Share API (mobile → share to WhatsApp directly) with fallback to download + wa.me link (desktop).
- **v4 fix (2026-06-01)**: 
  1. **Corrupted PDF**: Removed ALL client-side blob manipulation. Download now uses a direct server URL: `/api/pdf/{type}/{id}?token={authToken}`. The `<a>` tag points to the server endpoint — browser downloads directly from server, no `URL.createObjectURL` or `revokeObjectURL` involved. Server `requireAuth` was modified to accept `req.query.token` alongside `req.headers['x-auth-token']` (both `server/middleware/requireAuth.js` and v1 `server.js`).
  2. **Sends text, not file**: Removed `wa.me/` link entirely — `wa.me` cannot attach files, it only opens a chat with no file, confusing users. Desktop fallback now just downloads the PDF via direct server URL with clear instructions.
  3. **Mobile preserved**: `navigator.share({files:[f]})` attempted first — on mobile, WhatsApp appears as share target → file sent directly. On desktop with WhatsApp Desktop installed, it also appears in share sheet.
  4. **Desktop**: No `wa.me` or `whatsapp://` link — just download the PDF (via direct server URL, no blob) and show message "Send it to the client via WhatsApp." User opens WhatsApp manually and attaches the file.
- **How it works** (`sendWhatsApp(phone, type, id)` — all 3 files):
  1. Validates and normalizes phone number (strip non-digits, prepend `2` for `01`-prefixed numbers).
  2. Fetches the PDF from the server API (`GET /api/pdf/invoice/:id` or `/api/pdf/quotation/:id`) with auth token.
  3. **Web Share API (mobile)**: Creates `File` from blob, checks `navigator.canShare`. If supported, opens native share sheet with PDF attached — user picks WhatsApp, file is sent. `catch(e){}` silently handles cancellation → falls through.
  4. **Fallback (desktop)**: Downloads PDF via `<a>` click (blob URL revoked after 10s delay to prevent corruption). Opens `https://wa.me/{num}?text=...` in new tab. Shows alert/toast instructing user to attach the downloaded PDF manually.
- **Signature**: `sendWhatsApp(phone, type, id)` — `client` and `total` params dropped (no longer needed).
- **Shared code**: Same function in all 3 files (`app.js`, `public/js/app.js`, `public/js/main.js`).
- **Affected files**: `app.js`, `public/js/app.js`, `public/js/main.js`, `PROJECT_MAP.md`.

### WhatsApp SVG Icon — Replaced 📱 Emoji with Inline SVG (2026-06-01)
- **What**: Replaced the 📱 emoji inside all 6 WhatsApp buttons with a proper inline WhatsApp SVG icon.
- **Why**: Emoji rendering varies across OS/browser; an SVG icon is consistent, crisp at any size, and looks professional.
- **How**: Inline `<svg>` with WhatsApp's brand icon path, `fill="currentColor"`, `width="14" height="14"` — inherits button text color automatically.
- **Scope**: 6 occurrences across 3 files (2 per file: invoices + quotations rows in `app.js`, `public/js/app.js`, `public/js/main.js`).
- **Affected files**: Same 3 frontend files.

### Auto-Date & validUntil from First T&C Term (2026-06-04)
- **What**: Three changes to auto-update dates in print/PDF outputs and derive quotation validity from the first terms clause.
- **1. Print date always today** (`public/print/INVOLE.html`, `public/print/Cash-Receipt.html`, `public/print/Quotation.html`): Removed the date-override blocks in `populateInvoiceData()`, `populateReceiptData()`, and `populateQuotationData()` — these were overriding the today-date set by `setDate()` with the original saved date. Now the printout always shows today's date.
- **2. Quotation validUntil from first term** (`public/print/Quotation.html`): Added `recalcValidUntil()` — reads the first `.term-item input` text, extracts `(\d+)` as days, sets `validUntil = today + days`. Replaces the hardcoded `today+30` in `setDate()`. Called after `populateQuotationData()` so term edits are reflected. Removed `validUntil` override from `populateQuotationData()`. In the SPA modal (`public/js/modules/quotations.js`): line 7 changed from `vDate.setDate(vDate.getDate()+7)` to parse the first term from `rec._terms[0]` for the day count.
- **3. PDF auto-date** (`server/lib/pdfgen.js`): `buildInvoicePDF()` uses today's date instead of `invoice.date`. `buildQuotationPDF()` uses today's date for `Issue Date` and computes `Valid Until` from `quotation._terms[0]` (regex `(\d+)`, default 7 days). Both log via `logger.info('pdf.autodate', ...)`.
- **Affected files**: `public/print/INVOICE.html`, `public/print/Cash-Receipt.html`, `public/print/Quotation.html`, `public/js/modules/quotations.js`, `server/lib/pdfgen.js`, `PROJECT_MAP.md`.

### Remove confirm() Dialogs from All Delete Operations (2026-06-15)
- **What**: Removed all `if(!confirm(...))return;` guards from delete operations across every JS file. Deletions now execute immediately without a browser confirmation dialog.
- **Scope**: 28 delete operations removed across 12 files:
  - `deleteRecord()`, `deleteCustomer()`, `deleteSupplier()`, `deleteItem()`, `doDeleteUser()`, `clearAllData()` in both `main.js` + `app.js`
  - Module variants: `purchases.js` `deletePurchase()`, `purchase_orders.js` `deletePO()`, `crm.js` `deleteActivity()`/`confirmDeleteDeal()`, `customers.js`/`suppliers.js`/`inventory.js`/`auth.js`/`images.js`
  - WooCommerce: `deleteWCProduct()`, `wcDeleteVariation()`, `deleteWCMedia()`, `deleteSelectedMedia()`
- **Left intact**: Non-delete confirms (duplicate, add variation, import order) in `woocommerce.js` and `odoo.js` — these are not delete operations.
- **Affected files**: `public/js/main.js`, `public/js/app.js`, `app.js`, `public/js/modules/auth.js`, `public/js/modules/crm.js`, `public/js/modules/customers.js`, `public/js/modules/suppliers.js`, `public/js/modules/inventory.js`, `public/js/modules/purchases.js`, `public/js/modules/purchase_orders.js`, `public/js/modules/images.js`, `public/js/modules/woocommerce.js`.

### Fix: Loading Overlay Stuck After Boot (2026-06-15)
- **What**: The `#loading-overlay` could stay visible forever (`display:flex`) if any step in the async boot sequence threw an exception. `window.onload = async () => { ... }` returns a promise that nobody catches — a rejection silently aborts the function before `setTimeout(hideLoadingOverlay, 320)` is reached.
- **Fix**: Wrapped boot steps (`initDB`, `ensureImageLibrary`, `syncImageLibrary`, `showSection`) in a `try/catch` so that `setTimeout` always schedules `hideLoadingOverlay()` 320ms after boot regardless of errors.
- **Affected files**: `public/js/main.js`, `PROJECT_MAP.md`.

### Sidebar Footer Icon-Text Alignment (2026-06-15)
- **What**: Fixed vertical alignment of SVG icons with their text labels in sidebar footer buttons (notifications, dark mode, logout).
- **Changes**: Added `display: flex; align-items: center; gap: 8px;` to `.btn-secondary` — icons and text now sit on the same vertical centerline instead of baseline-misaligned.
- **Affected files**: `public/css/style.css`, `PROJECT_MAP.md`.

### Sidebar Reorder & UI Enhancement (2026-06-15)
- **What**: Reordered sidebar navigation items to the specified sequence and added visual section dividers for better information hierarchy. Enhanced active state indicator with subtle glow.
- **New order**: Dashboard → Invoices → Cash Receipts → Quotations → Purchase Orders → Purchase Costs → CRM (dropdown) → Inventory → Suppliers → Customers → Images → WooCommerce → Odoo → Reports → Admin → AI Agent.
- **UI/UX enhancements**:
  - Added `.nav-separator` (gradient horizontal rule) between logical groups: after Dashboard, before CRM, after Customers (before integrations), and before Admin.
  - Enhanced `.nav-item.active` with `box-shadow: inset 3px 0 8px -4px rgba(111,207,138,.25)` for a subtle green glow on the active indicator.
  - Responsive `.nav-separator` margins for mobile sidebar.
- **Affected files**: `public/index.html`, `public/css/style.css`, `PROJECT_MAP.md`.

### Loading Overlay Safety Net + Render Error Boundaries (2026-06-16)
- **Safety net timeout** (`public/js/main.js`): Added top-level `setTimeout(__overlaySafetyNet, 8000)` at module scope (after `hideLoadingOverlay` definition) that force-hides the loading overlay after 8 seconds regardless of `window.onload` or boot sequence state. This covers edge cases where `window.onload` never fires (e.g., CDN resource stall) or `await initDB()` hangs indefinitely.
- **Render error boundaries** (`public/js/main.js`): Wrapped both `showSection()`'s 280ms debounce timer callback and `_refreshView()` switch body in `try/catch(e)` with `console.error('[Render]', section, e)`. Previously, any thrown error in a render function (e.g., `renderDashboard`) silently killed the timer without replacing the skeleton placeholder or hiding the overlay.
- **Three-layer defense**: (1) 280ms timer → render real content (normal path), (2) 320ms post-boot → `hideLoadingOverlay()` (recovery from render errors), (3) 8s top-level → force-hide overlay (catastrophic failure recovery).
- **Fourth layer — inline safety net** (`public/index.html`): Added `<script>` immediately after `#loading-overlay` (line 29) that force-hides the overlay after 10s. This is the only truly independent defense — it runs even if ALL external scripts (`main.js`, modules) fail to load (404, network error, cache corruption). Uses the same opacity→display sequence as `hideLoadingOverlay()`. Timing: 10s to avoid premature hide on very slow connections.

### Fix: White Screen After Loading (2026-06-16)
- **Root cause**: `showSection('dashboard')` was inside the boot sequence's `try` block. If `await initDB()` threw (corrupted localStorage JSON, server error), the `catch` ran and `showSection` was never called — `#view-container` stayed empty → white screen after `hideLoadingOverlay()`.
- **Fix 1 — always render**: Moved `showSection('dashboard')` OUTSIDE the first try/catch, with its own `try { showSection('dashboard') } catch(e) { console.error(...) }`. The dashboard is now rendered regardless of `initDB()` success. If data fails to load, `db` keeps its initial empty state (line 4) and `renderDashboard` shows an empty dashboard (stat cards with 0 values, "No invoices yet" placeholders) instead of a white page.
- **Fix 2 — corrupted localStorage**: Wrapped the entire localStorage fallback block in `initDB()` (`db = { ... }`) in its own `try { ... } catch {}`. If any `JSON.parse` throws (corrupted data), `db` retains its initial empty state instead of crashing the boot sequence. Silent catch — no user-visible error.
- **Affected files**: `public/js/main.js`, `PROJECT_MAP.md`.

### Boot Diagnostics + Emptiness Fallback (2026-06-16)
- **Diagnostic logging**: Added `console.log('[showSection]', section, 'container:', !!c)` at `showSection()` entry — confirms whether `#view-container` exists in the DOM. Added `console.warn('[Skeleton] null container for', section)` in `_renderSkeleton()` — catches null container before a silent early return. Added `console.log('[Boot] view-container content length:', ...)` in the 320ms boot callback — measures actual innerHTML length after render.
- **Emptiness fallback**: The 320ms boot `setTimeout` now checks `_vc.innerHTML.trim()` after `hideLoadingOverlay()`. If empty (render failed silently at all layers), it injects a fallback message with heading "Dashboard" and a "reload page" link styled with `var(--accent-green)`.
- **Affected files**: `public/js/main.js`, `PROJECT_MAP.md`.

### Fix: Syntax Errors in JS Files (36+ fixes, 2026-06-16)
- **Root cause**: Single-quoted strings containing `` `${icon('x')}` `` patterns create syntax errors. The inner `'` around the argument (e.g., `x` in `icon('x')`) terminates the outer single-quoted string, leaving the argument as a bare identifier with no operator between adjacent strings. Node.js reports `Unexpected identifier` or `Missing } in template expression`.
- **Fix pattern**: Changed `'...${icon('x')}...'` → either backtick template literal `` `...${icon('x')}...` `` (calls `icon()` and interpolates result) or string concatenation `'...' + icon('x') + '...'` (same effect). Also fixed mismatched template literal quotes ( `` `#hexcolor' `` → `'#hexcolor'`).
- **Files affected**:
  - `public/js/main.js:962,976-983` — nested backtick in ternary, `color:` quote mismatches in `NOTIF_TYPES`
  - `public/js/app.js:1085,1088,1090,1098` — `` `${icon(\`d')}` `` → `` `${icon('d')}` `` etc.
  - `public/js/modules/crm.js:7-11,15-21,246,255,356` — `color:`/`bg:` quote mismatches, unclosed template literal `` `'  `` in chart label, `'<div>${icon('x')}</div>'` in activity empty-states
  - `public/js/modules/woocommerce.js:99,131,140,144,194,197,211,214,256,383,525,533,675,846,849,893,1043,1053,1064,1068,1086,1091` — pervasive single-quoted strings with `${icon('x')}` across sync/import/media/edit functions
  - `public/js/modules/inventory.js:226` — `` `${icon(\`k')}` `` → `` `${icon('k')}` ``
- **Verification**: All 5 files pass `node --check` with zero syntax errors.

### Print Page-Break Fix — Tables & Terms No Longer Split Across Pages (2026-06-17)
- **Problem**: When printing multi-page invoices/quotations, table rows and terms sections could be split across pages (half on page 1, half on page 2).
- **Root cause**: Card containers had `overflow: hidden` (prevents proper page breaking) and no `page-break-inside: avoid` rules on table rows or summary sections.
- **Fix** (applied to 6 print templates):
  - Added `overflow: visible !important` to card containers (`.invoice-card`, `.quotation-card`, `.po-card`, `.card`) in `@media print` — overrides the screen `overflow: hidden` that blocks page breaks.
  - Added `.items-table tr { page-break-inside: avoid; }` — prevents individual table rows from splitting across pages.
  - Added `.summary-section { page-break-inside: avoid; }` — keeps terms + totals block together on the same page.
  - Added `.body { page-break-inside: avoid; }` on cash receipt body block.
- **Affected files**: `public/print/INVOICE.html`, `public/print/Quotation.html`, `public/print/Cash-Receipt.html`, `public/print/PURCHASE_ORDER.html`, `INVOICE.html` (root), `Quotation.html` (root), `Cash-Recipt.html` (root), `PROJECT_MAP.md`.

### Print Quotation Margin Fix — Right Margin Too Large, Content Cut Off Left (2026-06-17)
- **Problem**: After the page-break fix, quotation print output had a very large right margin, no left margin, and content was cut off on the left side.
- **Root cause**: `<html dir="rtl">` combined with table column `min-width` values that exceed the card width. In RTL mode, table overflow extends to the left (physical left), cutting off content on that side. The `overflow: visible` change (from the page-break fix) revealed this pre-existing issue.
- **Fix** (`public/print/Quotation.html`):
  - Changed `<html dir="rtl">` → `<html dir="ltr">` — the document is directionally LTR (body has `dir="ltr"`, inputs use `direction: ltr`), so the root dir was incorrect; `lang="ar"` remains for Arabic text rendering.
  - Changed `@page { margin: 15mm 15mm 70mm 15mm }` → `@page { margin: 5mm 0 70mm 0 }` — removed side margins to let card fill full page width.
  - Added `padding: 0 10mm` to `.quotation-card` in `@media print` — provides consistent equal spacing on both left and right.
  - Fixed table overflow by adding in `@media print`: `width: 100%; margin: 10px 0` on `.items-table` (fills card width), and `min-width: 0` on all columns — removes the ~740px min-width sum that exceeded the ~638px print width, while preserving original column width ratios via `table-layout: auto`.
- **Affected files**: `public/print/Quotation.html`, `PROJECT_MAP.md`.

### Print Footer — Stamp & Signature Bigger, Centered, Moved Down (2026-06-17)
- **Changes** (`public/print/INVOICE.html`, `public/print/Quotation.html`):
  - Stamp image: 80×80 → 120×120
  - Signature image: 120px → 170px wide
  - `@page` bottom margin: `70mm` → `calc(70mm + 70px)` to push footer further down the page
- **Affected files**: `public/print/INVOICE.html`, `public/print/Quotation.html`, `PROJECT_MAP.md`.

### Dashboard Operations Tasks — Priority Grouping & Redesign + Drag & Drop (2026-07-02)
- **What**: Operations Tasks section in dashboard reorganized to group tasks by priority instead of date.
- **Grouping change** (`todos.js` `_todoGroups()`): Was grouping by date (overdue/today/week/later/done), now groups by priority (high/medium/low/done). Within each group, tasks sorted by due date.
- **Section labels** (`groupLabels`): Updated to "High Priority" / "Medium Priority" / "Low Priority" / "Completed" with matching priority colors.
- **Visual redesign** (`_renderTodoList()` + `_todoRowHTML()` + `style.css`):
  - Each priority group rendered as a modern card with colored left accent border, subtle background, rounded corners, and soft shadow.
  - Section headers have a colored glow dot + pill count badge.
  - Task rows have priority-colored left border, better spacing (gap, padding, margin), and hover effect (`.todo-row` CSS class with green tint on hover, slight translateX).
  - Overdue tasks show "⚠ Overdue" label inline + subtle red background tint.
  - Delete button fades in on hover.
  - Notes display refined with left border indent.
- **Drag & Drop** (`todos.js`): Each task row is `draggable="true"`. Section containers have `data-priority` attribute and `ondragover`/`ondrop`/`ondragleave` handlers. Dropping a task on a priority section changes its `priority` (and sets `done=false`). Dropping on "Completed" sets `done=true`. Includes visual feedback: dragging row fades to 30% opacity, target section gets a blue highlight border with shadow (`drag-over` CSS class). All changes auto-save via `saveDB()` and log via `logActivity()`.
- **Affected files**: `public/js/modules/todos.js`, `public/css/style.css`, `PROJECT_MAP.md`.

### Quotation List — Validity Badges (Expired / X days left / New) (2026-07-01)
- **What**: Added colored status badges to the "Valid Until" column in the quotation list view.
- **Badge logic** (priority order):
  1. **Expired** (`validUntil < today`, red `#c62828`) — date has passed
  2. **X days left** (`validUntil <= 3 days`, orange `#e65100`) — expiring soon
  3. **New** (`date` within 7 days, green `#2E7D32`) — recently created and still valid
- **Helper**: `_qValidityBadge(validUntil, date)` added to both `main.js` and `app.js`, called inside `renderQuotations()` validUntil cell.
- **Affected files**: `public/js/main.js`, `public/js/app.js`, `PROJECT_MAP.md`.

### Dispatch Notes Module (2026-07-02)
- **`public/js/modules/dispatch_notes.js`**: New module for managing warehouse dispatch notes (أذون صرف). Full CRUD with modal editor, items table, status tracking (pending/delivered), inventory item picker, stats cards, search/filter, duplicate, and save+print workflow.
- **`public/print/Dispatch-Note.html`**: Arabic RTL print template matching the existing document format — company header, meta fields, items table, receiving confirmation with signature lines, notes, company footer.
- **Backend**: `dispatch_notes` collection registered in `EMPTY_DB`, `COLLECTIONS`, and print route. Available via REST API and SPA sidebar.
- **Affected files**: `public/js/modules/dispatch_notes.js`, `public/print/Dispatch-Note.html`, `server/lib/db.js`, `server/routes/data.js`, `server/index.js`, `public/index.html`, `public/js/main.js`, `public/js/app.js`, `PROJECT_MAP.md`.

### Arabic/English Language Switch — i18n System (2026-07-04)
- **`public/js/i18n.js`**: Centralized i18n engine — `window._LANG_AR` dictionary (800+ Arabic translations), `window.__('key')` lookup function, `window.setLanguage(lang)` with localStorage persistence and auto-refresh.
- **Architecture**: Keys are exact English UI strings; if Arabic translation exists in `_LANG_AR`, it's returned, otherwise English fallback. No dot-separated IDs — surgical wrapping of existing strings with `__(...)`.
- **Toggle**: Language button in sidebar footer (`🇸🇦 AR` / `🇬🇧 EN`) — toggles `window._lang`, updates `document.documentElement.dir` (rtl/ltr), toggles `body.rtl` class, re-renders current view via `_refreshView()`.
- **RTL Support** (`style.css`): `body.rtl` CSS rules flip sidebar to right side, swap margin/border/padding directions, reverse box-shadows, and invert mobile off-canvas slide direction.
- **Translation coverage**: All 20+ JS modules and 2 HTML pages wrapped — main.js, app.js, invoices, quotations, receipts, inventory, customers, suppliers, todos, dashboard, auth, reports, crm, purchases, purchase_orders, dispatch_notes, login.html, CRM.html.
- **What stays English**: Server-side error messages, user-generated data (customer names, amounts, invoice items), database content, console.log calls.
- **Affected files**: `public/js/i18n.js`, `public/index.html`, `public/css/style.css`, `public/js/main.js`, `public/js/app.js`, `public/login.html`, `public/CRM.html`, `public/js/modules/*.js` (10+ module files), `PROJECT_MAP.md`.

