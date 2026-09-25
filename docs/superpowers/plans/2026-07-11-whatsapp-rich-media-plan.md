# WhatsApp Rich Media Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add image, document, voice, and link preview support to the WhatsApp chat module.

**Architecture:** Files uploaded via base64 → saved to `data/whatsapp_media/` → uploaded to Meta Media API via Node 24's native `FormData`/`Blob` → message sent using returned media ID. Client shows attachment bar with file picker, renders media bubbles inline.

**Tech Stack:** Node 24 with built-in FormData + Blob (no npm packages), Express 5, JSON file DB, vanilla JS frontend

## Global Constraints

- No new npm packages — use Node 24 built-in `FormData` and `Blob` for multipart Meta Media API uploads
- All user-facing text wrapped in `__()` for i18n
- All API routes behind `requireAuth` (except webhook from earlier)
- Media files saved to `data/whatsapp_media/` (auto-create if missing)
- Follow existing code style in all modified files
- `db.read()` → mutate → `await db.write()` pattern for persistence
- SVG icons via existing `icon()` function — no emojis as icons

---

### Task 1: Server — upload-media endpoint

**Files:**
- Modify: `server/routes/whatsapp.js` (add after `callWA` helper, before `/send` route)

**Interfaces:**
- Consumes: `db.collection('whatsapp_config')` for credentials
- Produces: `POST /api/whatsapp/upload-media` returning `{ ok, mediaId }`

- [x] **Step 1: Add media upload directory creation and helper**

Add after the `callWA` function (after line 43):

```javascript
const fs = require('fs');
const path = require('path');
const MEDIA_DIR = path.resolve(__dirname, '..', '..', 'data', 'whatsapp_media');
if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });

async function uploadToMeta(fileBuffer, mimeType, filename) {
  const cfg = db.collection('whatsapp_config');
  if (!cfg || !cfg.accessToken || !cfg.phoneNumberId) return { ok: false, error: 'WhatsApp not configured' };
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('file', new Blob([fileBuffer], { type: mimeType }), filename);
    form.append('type', mimeType);
    const r = await fetch(`https://graph.facebook.com/v22.0/${cfg.phoneNumberId}/media`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${cfg.accessToken}` },
      body: form
    });
    const d = await r.json();
    if (!r.ok) return { ok: false, error: d.error?.message || 'Meta upload failed' };
    return { ok: true, mediaId: d.id };
  } catch (e) { return { ok: false, error: e.message }; }
}
```

- [x] **Step 2: Add /upload-media route**

Add after the `uploadToMeta` function:

```javascript
router.post('/upload-media', requireAuth, async (req, res) => {
  try {
    const { data: base64Data, name, mimeType } = req.body;
    if (!base64Data || !name || !mimeType) return res.status(400).json({ ok: false, error: 'data, name, and mimeType required' });
    const matches = base64Data.match(/^data:(.+?);base64,(.+)$/);
    const buf = matches ? Buffer.from(matches[2], 'base64') : Buffer.from(base64Data, 'base64');
    const ext = name.split('.').pop() || 'bin';
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const filename = id + '.' + ext;
    fs.writeFileSync(path.join(MEDIA_DIR, filename), buf);
    const result = await uploadToMeta(buf, mimeType, filename);
    if (!result.ok) return res.status(502).json(result);
    res.json({ ok: true, mediaId: result.mediaId, localFile: filename });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
```

- [x] **Step 3: Verify syntax**

Run: `node -e "require('./server/routes/whatsapp'); console.log('OK')"` via the workdir
Expected: Prints "OK" with no errors

---

### Task 2: Server — send-media endpoint + link preview

**Files:**
- Modify: `server/routes/whatsapp.js` (add `/send-media` route, modify `/send` for link preview)

**Interfaces:**
- Consumes: `callWA()` helper, `recordMessage()` helper, `makeMsgId()` helper
- Produces: `POST /api/whatsapp/send-media` returning `{ ok, waId }`

- [x] **Step 1: Add /send-media route**

Add after the `/upload-media` route:

```javascript
router.post('/send-media', requireAuth, async (req, res) => {
  const { to, type, mediaId, caption, filename, localFile } = req.body;
  if (!to || !type || !mediaId) return res.status(400).json({ ok: false, error: 'to, type, and mediaId required' });
  const validTypes = ['image', 'document', 'audio', 'video'];
  if (!validTypes.includes(type)) return res.status(400).json({ ok: false, error: 'Invalid type' });
  const mediaPayload = {};
  if (type === 'image') mediaPayload.image = { id: mediaId };
  else if (type === 'document') mediaPayload.document = { id: mediaId, filename: filename || 'file' };
  else if (type === 'audio') mediaPayload.audio = { id: mediaId };
  else if (type === 'video') mediaPayload.video = { id: mediaId };
  if (caption && (type === 'image' || type === 'video')) {
    if (mediaPayload.image) mediaPayload.image.caption = caption;
    else if (mediaPayload.video) mediaPayload.video.caption = caption;
  }
  const result = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type, ...mediaPayload });
  if (result.ok) {
    await recordMessage({
      id: makeMsgId(),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to, direction: 'out', type,
      content: { type, mediaId, caption: caption || '', filename: filename || '', mimeType: req.body.mimeType || '', localFile: localFile || '' },
      timestamp: new Date().toISOString(), status: 'sent', campaignId: null, contactId: null, contactName: null,
      metadata: { waMessageId: result.waId }
    });
  }
  res.json(result);
});
```

- [x] **Step 2: Enable link preview in /send**

Find line 60: `text: { preview_url: false, body: text }` and change to:

```javascript
text: { preview_url: true, body: text }
```

- [x] **Step 3: Verify syntax**

Run: `node -e "require('./server/routes/whatsapp'); console.log('OK')"`
Expected: Prints "OK" with no errors

---

### Task 3: Client — attachment bar + file picker

**Files:**
- Modify: `public/js/modules/whatsapp.js` (add attachment bar UI, file picker logic, upload + send flow)

- [x] **Step 1: Add attachment bar HTML to chat modal**

In the `_waOpenChat` function, replace the chat input area (lines 110-113) with:

```javascript
            <div class="wa-chat-input-area">
              <div class="wa-attachment-bar">
                <button class="wa-attach-btn" title="Image" onclick="document.getElementById('wa-file-image').click()">${icon('image')}</button>
                <button class="wa-attach-btn" title="Document" onclick="document.getElementById('wa-file-document').click()">${icon('file')}</button>
                <button class="wa-attach-btn" title="Voice" onclick="document.getElementById('wa-file-audio').click()">${icon('mic')}</button>
              </div>
              <div class="wa-input-row">
                <input id="wa-chat-input" type="text" placeholder="${__('Type a message...')}" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();_waSendChatMsg('${phone}')}" style="flex:1;border:1px solid #ddd;border-radius:20px;padding:10px 16px;font-size:14px;outline:none;">
                <button class="btn-primary" style="border-radius:50%;width:42px;height:42px;padding:0;" onclick="_waSendChatMsg('${phone}')">${icon('send')}</button>
              </div>
              <input type="file" id="wa-file-image" accept="image/*" style="display:none" onchange="_waSendMediaFile(event,'${phone}','image')">
              <input type="file" id="wa-file-document" accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv" style="display:none" onchange="_waSendMediaFile(event,'${phone}','document')">
              <input type="file" id="wa-file-audio" accept="audio/*" style="display:none" onchange="_waSendMediaFile(event,'${phone}','audio')">
              <div id="wa-media-preview" class="wa-media-preview" style="display:none"></div>
            </div>
```

- [x] **Step 2: Add _waSendMediaFile function**

Add after the `_waSendChatMsg` function:

```javascript
async function _waSendMediaFile(event, phone, type) {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = '';
  const maxSize = 16 * 1024 * 1024;
  if (file.size > maxSize) { toast(__('File too large (max 16MB)'), 'error'); return; }
  const preview = document.getElementById('wa-media-preview');
  if (preview) {
    preview.style.display = 'flex';
    preview.innerHTML = `<span class="spinner"></span> <span style="font-size:13px;color:#555;">${esc(file.name)}</span>`;
  }
  try {
    const reader = new FileReader();
    reader.onload = async function(e) {
      const base64 = e.target.result;
      if (preview) preview.innerHTML = `<span class="spinner"></span> ${__('Uploading...')}`;
      const upRes = await fetch('/api/whatsapp/upload-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': DbClient.getToken() },
        body: JSON.stringify({ data: base64, name: file.name, mimeType: file.type })
      });
      const upData = await upRes.json();
      if (!upData.ok) { toast(__('Upload failed: ')+(upData.error||'Error'), 'error'); if(preview)preview.style.display='none'; return; }
      if (preview) preview.innerHTML = `<span class="spinner"></span> ${__('Sending...')}`;
      const sendPayload = { to: phone, type, mediaId: upData.mediaId, filename: file.name, mimeType: file.type, localFile: upData.localFile };
      if (type === 'image') sendPayload.caption = prompt(__('Caption (optional):')) || '';
      const sendRes = await fetch('/api/whatsapp/send-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': DbClient.getToken() },
        body: JSON.stringify(sendPayload)
      });
      const sendData = await sendRes.json();
      if (preview) preview.style.display = 'none';
      if (sendData.ok) {
        const msgsDiv = document.getElementById('wa-chat-msgs');
        if (msgsDiv) {
          const bubble = document.createElement('div');
          bubble.className = 'wa-msg wa-msg-out';
          bubble.innerHTML = _waMediaBubbleHTML(type, { mediaId: upData.mediaId, filename: file.name, mimeType: file.type, caption: sendPayload.caption || '' });
          msgsDiv.appendChild(bubble);
          msgsDiv.scrollTop = msgsDiv.scrollHeight;
        }
        toast(__('Sent'), 'info');
      } else { toast(__('Send failed: ')+(sendData.error||'Error'), 'error'); }
    };
    reader.readAsDataURL(file);
  } catch(e) { toast(__('Error: ')+e.message, 'error'); if(preview)preview.style.display='none'; }
}
```

- [x] **Step 3: Add _waMediaBubbleHTML helper**

Add after `_waSendMediaFile`:

```javascript
function _waMediaBubbleHTML(type, content) {
  const ts = '<div class="wa-bubble-time">'+__('now')+'</div>';
  const fileUrl = content.localFile ? '/api/whatsapp/media/'+content.localFile : '';
  if (type === 'image') {
    return `<div class="wa-bubble wa-bubble-media">${fileUrl ? '<img class="wa-media-img" src="'+fileUrl+'" alt="" loading="lazy">' : ''}<div class="wa-bubble-text">${esc(content.caption||'')}</div>${ts}</div>`;
  }
  if (type === 'document') {
    return `<div class="wa-bubble wa-bubble-media"><div class="wa-doc-card"><div class="wa-doc-icon">${icon('file')}</div><div class="wa-doc-info"><div class="wa-doc-name">${esc(content.filename||'')}</div><div class="wa-doc-meta">${esc(content.mimeType||'')}</div></div></div>${ts}</div>`;
  }
  if (type === 'audio') {
    return `<div class="wa-bubble wa-bubble-media"><div class="wa-audio-row"><button class="wa-audio-play" onclick="this.nextElementSibling.play()">${icon('play')}</button>${fileUrl ? '<audio controls style="height:36px;border-radius:6px;flex:1;"><source src="'+fileUrl+'" type="'+esc(content.mimeType||'audio/ogg')+'"></audio>' : ''}</div>${ts}</div>`;
  }
  return `<div class="wa-bubble">${type}${ts}</div>`;
}
```

---

### Task 4: Client — media bubble rendering in chat history

**Files:**
- Modify: `public/js/modules/whatsapp.js` (update bubble rendering in `_waOpenChat` and `_waSendChatMsg`)

- [x] **Step 1: Update message rendering in _waOpenChat**

Replace the `.map(m => ...)` in `_waOpenChat` (lines 101-108) to render media messages:

```javascript
                ${msgs.map(m => `
                    <div class="wa-msg ${m.direction === 'out' ? 'wa-msg-out' : 'wa-msg-in'}">
                        ${m.type === 'image' || m.type === 'document' || m.type === 'audio' || m.type === 'video'
                          ? _waMediaBubbleHTML(m.type, m.content)
                          : `<div class="wa-bubble"><div class="wa-bubble-text">${esc(m.content?.text || m.content?.caption || '')}</div><div class="wa-bubble-time">${_waFmtTime(m.timestamp)}</div></div>`
                        }
                    </div>
                `).join('')}
```

---

### Task 5: CSS — media styles, attachment bar, bubbles

**Files:**
- Modify: `public/css/whatsapp.css` (add media-related styles)

- [x] **Step 1: Add media styles at the end of whatsapp.css**

```css
/* ── Attachment Bar ────────────────────────── */
.wa-attachment-bar {
  display: flex;
  gap: 4px;
  padding: 4px 8px;
  border-bottom: 1px solid #e5e5e5;
  background: #fafafa;
}
.wa-attach-btn {
  background: none;
  border: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  cursor: pointer;
  font-size: 16px;
  color: #555;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s;
}
.wa-attach-btn:hover {
  background: #e0e0e0;
}
.wa-input-row {
  display: flex;
  gap: 8px;
  padding: 6px 10px;
  align-items: center;
}
.wa-media-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: #f0f0f0;
  border-top: 1px solid #e5e5e5;
  font-size: 13px;
}

/* ── Media Bubbles ─────────────────────────── */
.wa-bubble-media {
  padding: 0 !important;
  overflow: hidden;
}
.wa-media-img {
  max-width: 260px;
  max-height: 300px;
  display: block;
  border-radius: 8px;
}
.wa-bubble-media .wa-bubble-text {
  padding: 4px 10px 6px;
}

/* ── Document Card ─────────────────────────── */
.wa-doc-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  min-width: 180px;
}
.wa-doc-icon {
  font-size: 28px;
  color: #1565C0;
}
.wa-doc-info {
  flex: 1;
  min-width: 0;
}
.wa-doc-name {
  font-size: 13px;
  font-weight: 600;
  color: #1a1a1a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wa-doc-meta {
  font-size: 11px;
  color: #888;
  margin-top: 2px;
}

/* ── Audio Player ──────────────────────────── */
.wa-audio-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  min-width: 200px;
}
.wa-audio-play {
  background: #1A4325;
  color: white;
  border: none;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  cursor: pointer;
  font-size: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.2s;
  flex-shrink: 0;
}
.wa-audio-play:hover {
  background: #2e6b3a;
}
.wa-audio-row audio {
  height: 36px;
  border-radius: 6px;
  flex: 1;
  min-width: 0;
}
```

---

### Task 6: Server — media file serving endpoint

**Files:**
- Modify: `server/routes/whatsapp.js` (add GET `/media/:filename` to serve local files)

- [x] **Step 1: Add GET /media/:filename route**

Add before the `/webhook` route (before line 147):

```javascript
router.get('/media/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const filepath = path.join(MEDIA_DIR, filename);
  if (!fs.existsSync(filepath)) return res.status(404).end();
  const ext = path.extname(filename).toLowerCase();
  const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.txt': 'text/plain', '.csv': 'text/csv' };
  res.set('Content-Type', mimeMap[ext] || 'application/octet-stream');
  res.set('Cache-Control', 'public, max-age=86400');
  const stat = fs.statSync(filepath);
  res.set('Content-Length', stat.size);
  fs.createReadStream(filepath).pipe(res);
});
```

- [x] **Step 2: Verify syntax**

Run: `node -e "require('./server/routes/whatsapp'); console.log('OK')"`
Expected: Prints "OK" with no errors

---

### Task 7: Add play icon to icons.js

**Files:**
- Modify: `public/js/icons.js` (add `play` SVG icon)

- [x] **Step 1: Add play icon**

Find the `message-circle` icon entry and add after it:

```javascript
  play: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
```

Also add `image`, `file`, `mic` if not present. Check existing `window._ICONS` to avoid duplicates:

```javascript
  image: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
  file: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>',
  mic: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
```

---

### Task 8: Verify it all works

- [x] **Step 1: Restart server**

```bash
kill $(lsof -ti :3000) 2>/dev/null; sleep 1; node server/index.js &
```

- [x] **Step 2: Test upload-media endpoint**

```bash
# Create a small test image (1x1 PNG as base64)
curl -s -X POST http://localhost:3000/api/whatsapp/upload-media \
  -H 'Content-Type: application/json' \
  -H 'x-auth-token: TOKEN' \
  -d '{"data":"'$(base64 <<< "test" | tr -d '\n')'","name":"test.txt","mimeType":"text/plain"}'
```

- [x] **Step 3: Open browser to WhatsApp module**

Verify the Inbox tab has attachment bar in chat modal. Test image/document/voice upload flow.
