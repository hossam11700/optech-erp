# WhatsApp Replies, Media Preview, Labels and Vertical Resize

**Date:** 2026-12-16  
**Status:** Approved with user correction: outer resize is vertical  
**Scope:** Local QR inbox only

## Goals

1. Show the quoted original when a contact replies to an existing message.
2. Open images and PDF documents in an in-ERP preview instead of requiring a separate tab.
3. Show the complete label vocabulary in Contact info with multi-select toggles.
4. Give every label a stable, distinct color reused across WhatsApp UI.
5. Add a bottom handle that vertically expands/collapses the conversation workspace and persists its height.
6. Preserve all existing behavior and user data. Campaign label targeting is a following task, not part of this batch.

## Non-goals

- No preview renderer for Office formats or arbitrary binary files; those keep the current download/new-tab behavior.
- No new label collection or CRM schema. Existing `wa_labels` and customer `labels` remain the sources.
- No change to the inner Chats/thread resizer, campaigns, Business Official, WhatsApp Web launcher, WooCommerce, legacy app.js, or print templates.
- No live message is sent during verification without explicit confirmation.

## 1. Incoming reply resolution

`server/lib/wa-local.js:addThreadMessage` currently stores text/media but drops Baileys `contextInfo`.

Add a small `replyOf(message)` helper that finds `contextInfo` on the actual message subtype (`extendedTextMessage`, image, video, audio, document, sticker), reads `stanzaId`, and extracts a one-line preview from `quotedMessage` using the existing `extractText` and `mediaLabel` helpers. Store:

```js
rec.replyTo = { id: contextInfo.stanzaId, text: quotedTextOrMediaLabel };
```

`publicMsg` already spreads unknown record fields, and `_waInboxMsgHtml` already renders `m.replyTo`, so no API or template contract change is required. Missing/malformed context returns null and never blocks the message.

**Tests:** a real `addThreadMessage` VM run with an incoming extended-text reply proves the original id/text is stored and persisted. A non-reply remains without `replyTo`.

## 2. Shared media viewer

Reuse the delegated click handler on `#wa-inbox-msgs`.

- Image tiles with a cached URL get `data-act="view-media"`, `data-kind="image"`, and the escaped signed URL.
- PDF document chips with a cached URL get `data-act="view-media"`, `data-kind="pdf"`, the URL, and file name.
- The handler prevents link navigation for the PDF action and calls `waMediaView(kind, url, name)`.
- A single accessible modal shows an `<img>` for images or an `<iframe>` for PDFs, with a close button, backdrop close, and Escape close. Non-PDF documents retain their existing link.
- Pending media keeps the current fetch-once behavior and is not clickable until its URL exists.

**Tests:** markup actions, PDF-only routing, viewer open/close/Escape, escaped URLs/names, and no change to other document links.

## 3. Label multi-select and stable colors

Contact info keeps the add-label input but also renders every known label from CRM customers plus the current chat as toggle chips. Clicking a chip adds/removes that label through the existing `_waLabelsSave`, which updates `wa_labels` and the matching CRM record.

Add `waLabelHue(label)` using a deterministic 32-bit string hash mapped to 0–359, and `waLabelStyle(label)` returning a custom-property hue. Apply the same colored chip class in chat rows, Contact info, and campaign recipient rows. Labels remain escaped; only the numeric hue enters the style attribute.

New Arabic strings are added for `Available labels` and any new empty/help text.

**Tests:** hue determinism and numeric output, multi-select add/remove paths, complete vocabulary rendering, and colored chip usage in all three locations.

## 4. Vertical workspace resize

Add a bottom-center handle inside `#wa-local-card`, outside the rerendered `#wa-local-body`.

- Pointer drag changes `#wa-inbox-shell.style.height` in pixels.
- Minimum height is 340px. Maximum is the viewport bottom minus 24px, with a 340px lower bound so a short viewport cannot produce a negative clamp.
- The chosen height persists as `localStorage.waInboxH` and restores on render.
- The handle is hidden for the empty shell and on the narrow/mobile layout. Opening the first chat reveals it.
- Existing `waPaneW`, inner horizontal resizing, stacked layout, and `wa-shell-empty` collapse remain intact.

**Tests:** handle markup, pointer handlers, vertical clamp, persistence/restore, and no interference with the existing inner resizer.

## Data safety and accessibility

- No destructive data operation and no changes under `data/`.
- Modal has a dialog label, keyboard close, and visible focus.
- Label buttons expose pressed state.
- Handle has `role="separator"`, `aria-orientation="horizontal"`, and an accessible label.

## Verification

- Focused new Node tests plus existing WhatsApp tests and the full suite.
- Browser: an actual stored incoming reply when available, image/PDF viewer, multi-select labels, stable colors, vertical drag with persistence, and existing Reply/Forward/React/composer behavior.
- No live send and no customer record is modified during visual verification unless the user explicitly approves a disposable test label.
