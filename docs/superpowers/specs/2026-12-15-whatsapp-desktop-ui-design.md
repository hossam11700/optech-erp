# WhatsApp Desktop UI for Local QR Inbox

**Date:** 2026-12-15  
**Status:** Approved design, pending implementation plan  
**Visual reference:** User-supplied WhatsApp macOS dark screenshot

## Goal

Restyle the existing Local QR inbox into a WhatsApp-desktop-like conversation workspace without losing any ERP or messaging behavior. The ERP sidebar remains the application navigation; this design changes only the inbox inside the WhatsApp module.

## Scope

- A resizable Chats pane with a header, rounded search, conversation filters, and WhatsApp-like rows.
- A dark conversation area with a locally stored doodle-pattern wallpaper and a matching light theme.
- A rounded composer with a functional attachment menu, emoji insertion, voice recording, and the existing send icon.
- Preserve replies, forwards, reactions, labels, CRM synchronization, media, voice notes, products, unread handling, and mouse resizing.
- Client-side filtering only. No new API, database collection, WhatsApp engine change, or CRM schema change.

## Non-goals

- No Updates, Communities, Calls, Media, Meta AI, Poll, or Event sections.
- No decorative buttons that have no working behavior.
- No changes to the Business Official path, WhatsApp Web launcher, WooCommerce, legacy `public/js/app.js`, print templates, invoices, quotations, or customer data.
- No exact clone of the operating-system window or replacement of the ERP navigation.

## Current architecture

- `public/js/modules/whatsapp.js` builds the inbox and owns its client state, painting, SSE handling, and composer.
- `public/css/style.css` owns the inbox layout, bubble colors, responsive container queries, and theme variants.
- `server/lib/wa-local.js` and `server/routes/wa-local.js` provide the existing chat/message APIs. The approved UI requires no server change.
- `_waInbox.chats` is the client list model. CRM labels are merged into rows by `_waCustomerLabels`.
- Existing file attachment and product-sharing functions are reused rather than duplicated.

## Components

### 1. Chats pane

- Header: `Chats` and a round green `+` button that focuses the new-chat number field. No overflow icon is added because it has no required action.
- Search retains the existing server-side chat/message search behavior.
- Filter row: `All`, `Unread`, `Favorites`, `Groups`, `Labels`.
  - `All`: every conversation.
  - `Unread`: rows whose unread count is greater than zero.
  - `Favorites`: pinned conversations, reusing the existing pin model.
  - `Groups`: rows with `isGroup`.
  - `Labels`: rows having at least one chat or CRM label; exposes the available label chips for an optional single-label filter.
- Empty filtered results show a specific empty state and do not erase `_waInbox.chats`.
- Rows use 48px circular avatars, name/time on the first line, preview/status below, modern pin, green unread pill, and compact label chips.

### 2. Conversation pane

- Header keeps the avatar, resolved name/phone, and working Contact info action.
- The message scroller uses a low-contrast local SVG doodle pattern. Dark mode follows the screenshot; light mode uses a subdued beige equivalent.
- Bubble geometry, bottom-hugging, media players, quote previews, reaction chips, and hover actions remain unchanged.

### 3. Composer

- A round `+` button opens a small floating attachment menu above the composer.
- Working menu actions:
  - **Photos and videos:** opens the existing file input restricted to image/video types.
  - **File:** opens the same input for documents and other supported files.
  - **Product:** opens the existing product-sharing dialog.
- An emoji button opens a compact emoji panel and inserts the selected emoji at the composer cursor without sending anything.
- The rounded text field retains Enter-to-send and the existing voice UI.
- Empty composer shows Mic; typed content shows the round green Send icon.
- Menus close on outside click and Escape. Reply preview, voice recording, and AI suggestion UI continue to work.

### 4. State and data flow

Add only UI state to `_waInbox`:

- `filter`: `all | unread | favorites | groups | labels`
- `labelFilter`: an empty string or one label

`_waInboxListRows()` derives visible rows from the existing chat array. SSE events continue replacing the canonical array; they do not mutate filter state. Changing chats, clearing search, or reconnecting must not reset the user's filter unexpectedly.

The attachment and emoji panels are transient DOM state and never reach the server until the user explicitly sends.

### 5. Styling and responsiveness

- Keep `#wa-inbox-shell` LTR so Chats remains left and the conversation right in both ERP languages.
- Preserve the existing drag resizer and `localStorage.waPaneW` persistence.
- Desktop uses the two-pane composition; the existing narrow-container fallback stacks the panes and hides the resizer.
- Theme values use CSS variables where practical, with WhatsApp-specific green accents.
- Interactive controls have accessible names, visible keyboard focus, and adequate pointer targets.

### 6. Error and empty states

- No filtered conversations: show the relevant empty message.
- Labels filter with no labels: show the existing labeled-chat empty state rather than an error.
- Attachment read/send failures retain existing toasts and size validation.
- Emoji insertion does not disturb the draft, pending reply, or recording state.

## Files expected to change

- `public/js/modules/whatsapp.js`
- `public/css/style.css`
- `public/js/icons.js` only for missing interface icons
- `public/js/i18n.js` for every new user-visible English key
- `public/index.html` for cache-busting changed assets
- `public/assets/wa-doodle.svg` as a new local wallpaper asset
- `tests/wa-desktop-ui.test.js` for the new contract, plus cache-bust updates in existing tests

No server file is part of this UI design.

## Verification

- Contract tests for filter predicates, filter markup, label filtering, attachment actions, emoji insertion, local wallpaper references, Arabic strings, and cache-busts.
- Existing WhatsApp tests and the full suite must remain green.
- Browser verification in dark and light modes: filter results, empty states, reply/forward/react menus, attachment menu, emoji draft insertion, mic/send swap, resize persistence, and narrow-container layout.
- No live message is sent during visual verification without separate user confirmation.
- The already approved server restart belongs to the preceding server-side batch and does not need to be repeated for this client-only UI.

## Data safety

The implementation must not touch `data/optech.json`, `data/wa_sessions`, `data/wa_media`, or `data/wa_baileys`. Filtering is ephemeral UI state, and attachment menus do not write data until the user performs an explicit send.
