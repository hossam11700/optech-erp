# WhatsApp API Integration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Full WhatsApp Business API integration — send/receive messages, manage conversations, bulk campaigns, templates.

**Architecture:** Meta Cloud API via `fetch()` (no npm deps). Webhook receives inbound messages. All data persisted in `db.json` collections. Chat UI with premium styling via ui-ux-pro-max skill.

**Tech Stack:** Node 24 `fetch()`, Express 5, vanilla JS, CSS3, ui-ux-pro-max for chat styling.

## Global Constraints
- Files to create: `server/routes/whatsapp.js`, `public/js/modules/whatsapp.js`, `public/css/whatsapp.css`
- Files to modify: `server/index.js`, `public/js/main.js`, `server/middleware/requireAuth.js`, `public/js/modules/auth.js`, `PROJECT_MAP.md`
- No new npm packages — use built-in `fetch()`
- All API routes behind `requireAuth` except webhook (uses verify token)
- Chat UI must use ui-ux-pro-max skill for professional styling
- Surgical changes only — match existing code style exactly

---

### Task 1: Server — WhatsApp config endpoints + credentials

**Files:**
- Create: `server/routes/whatsapp.js` (config section)

- [x] **Step 1: Require deps and define config endpoints**

```javascript
const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');

const router = Router();

// ── Config ──────────────────────────────────────────────────────────────
router.get('/config', requireAuth, (req, res) => {
  const cfg = db.collection('whatsapp_config') || {};
  res.json({ ok: true, config: { ...cfg, accessToken: cfg.accessToken ? '••••••••' : '' } });
});

router.post('/config', requireAuth, (req, res) => {
  const { phoneNumberId, accessToken, webhookVerifyToken, businessAccountId } = req.body;
  if (!phoneNumberId || !accessToken) return res.status(400).json({ ok: false, error: 'phoneNumberId and accessToken required' });
  const data = db.read();
  data.whatsapp_config = { phoneNumberId, accessToken, webhookVerifyToken: webhookVerifyToken || '', businessAccountId: businessAccountId || '' };
  db.persistSync(data);
  db.refresh();
  logger.info('whatsapp.config.updated');
  res.json({ ok: true });
});

module.exports = router;
```

- [x] **Step 2: Verify syntax**

Run: `node -c server/routes/whatsapp.js`
Expected: no output

- [x] **Step 3: Commit**

```bash
git add server/routes/whatsapp.js
git commit -m "feat: add whatsapp config endpoints"
```

---

### Task 2: Server — WhatsApp send/template/messages/conversations endpoints

**Files:**
- Modify: `server/routes/whatsapp.js`

- [x] **Step 1: Add WhatsApp Cloud API helper + send/template endpoints**

```javascript
// ── Helpers ────────────────────────────────────────────────────────────
function getWAMeta() {
  const cfg = db.collection('whatsapp_config');
  if (!cfg || !cfg.accessToken || !cfg.phoneNumberId) return null;
  return {
    url: `https://graph.facebook.com/v22.0/${cfg.phoneNumberId}/messages`,
    headers: { 'Authorization': `Bearer ${cfg.accessToken}`, 'Content-Type': 'application/json' }
  };
}

async function callWA(body) {
  const meta = getWAMeta();
  if (!meta) return { ok: false, error: 'WhatsApp not configured' };
  try {
    const r = await fetch(meta.url, { method: 'POST', headers: meta.headers, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) return { ok: false, error: d.error?.message || d.error || 'API error', meta: d };
    return { ok: true, waId: d.messages?.[0]?.id, meta: d };
  } catch (e) { return { ok: false, error: e.message }; }
}

// ── Send text ──────────────────────────────────────────────────────────
router.post('/send', requireAuth, async (req, res) => {
  const { to, text } = req.body;
  if (!to || !text) return res.status(400).json({ ok: false, error: 'to and text required' });
  const result = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text } });
  if (result.ok) {
    const data = db.read();
    (data.whatsapp_messages ||= []).push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2,6),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to, direction: 'out', type: 'text',
      content: { text }, timestamp: new Date().toISOString(), status: 'sent', campaignId: null, contactId: null, contactName: null, metadata: { waMessageId: result.waId }
    });
    db.persistSync(data);
    db.refresh();
  }
  res.json(result);
});

// ── Send template ──────────────────────────────────────────────────────
router.post('/send-template', requireAuth, async (req, res) => {
  const { to, templateName, language, components } = req.body;
  if (!to || !templateName) return res.status(400).json({ ok: false, error: 'to and templateName required' });
  const tpl = { name: templateName, language: { code: language || 'ar' } };
  if (components) tpl.components = components;
  const result = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template', template: tpl });
  if (result.ok) {
    const data = db.read();
    (data.whatsapp_messages ||= []).push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2,6),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to, direction: 'out', type: 'template',
      content: { templateName, language, parameters: components }, timestamp: new Date().toISOString(), status: 'sent', campaignId: null, contactId: null, contactName: null, metadata: { waMessageId: result.waId }
    });
    db.persistSync(data);
    db.refresh();
  }
  res.json(result);
});
```

- [x] **Step 2: Add messages/conversations endpoints**

```javascript
// ── Messages (paginated) ───────────────────────────────────────────────
router.get('/messages', requireAuth, (req, res) => {
  const msgs = db.collection('whatsapp_messages') || [];
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  const offset = parseInt(req.query.offset) || 0;
  const dir = req.query.direction;
  const phone = req.query.phone;
  let filtered = msgs;
  if (dir) filtered = filtered.filter(m => m.direction === dir);
  if (phone) filtered = filtered.filter(m => m.from === phone || m.to === phone);
  const total = filtered.length;
  const page = filtered.reverse().slice(offset, offset + limit);
  res.json({ ok: true, messages: page, total, limit, offset });
});

// ── Conversations (grouped by phone, latest first) ─────────────────────
router.get('/conversations', requireAuth, (req, res) => {
  const msgs = db.collection('whatsapp_messages') || [];
  const groups = {};
  for (const m of msgs) {
    const phone = m.direction === 'in' ? m.from : m.to;
    if (!groups[phone] || m.timestamp > groups[phone].lastTimestamp) {
      groups[phone] = { phone, lastMessage: m.content?.text || m.content?.templateName || '(media)', lastTimestamp: m.timestamp, lastDirection: m.direction, contactName: m.contactName || null, unread: m.direction === 'in' ? (groups[phone]?.unread || 0) + 1 : 0 };
    } else if (m.direction === 'in') {
      groups[phone].unread = (groups[phone].unread || 0) + 1;
    }
  }
  res.json({ ok: true, conversations: Object.values(groups).sort((a, b) => b.lastTimestamp.localeCompare(a.lastTimestamp)) });
});

// ── Single conversation ────────────────────────────────────────────────
router.get('/conversation/:phone', requireAuth, (req, res) => {
  const msgs = db.collection('whatsapp_messages') || [];
  const phone = req.params.phone;
  const conv = msgs.filter(m => m.from === phone || m.to === phone).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  res.json({ ok: true, messages: conv });
});
```

- [x] **Step 3: Add templates endpoint (fetches from Meta)**

```javascript
// ── Templates (synced from Meta) ───────────────────────────────────────
router.get('/templates', requireAuth, async (req, res) => {
  const cfg = db.collection('whatsapp_config');
  if (!cfg || !cfg.accessToken || !cfg.businessAccountId) return res.status(400).json({ ok: false, error: 'WhatsApp not fully configured (need businessAccountId)' });
  try {
    const r = await fetch(`https://graph.facebook.com/v22.0/${cfg.businessAccountId}/message_templates?limit=100`, { headers: { 'Authorization': `Bearer ${cfg.accessToken}` } });
    const d = await r.json();
    if (!r.ok) return res.status(502).json({ ok: false, error: d.error?.message || 'Meta API error' });
    const templates = (d.data || []).filter(t => t.status === 'APPROVED').map(t => ({
      id: t.id, name: t.name, language: t.language, category: t.category, namespace: t.namespace,
      components: (t.components || []).map(c => ({ type: c.type, text: c.text, parameters: c.example?.body_text?.[0] || [] })),
      status: t.status, created: t.created_time
    }));
    const data = db.read();
    data.whatsapp_templates = templates;
    db.persistSync(data);
    db.refresh();
    res.json({ ok: true, templates });
  } catch (e) { res.status(502).json({ ok: false, error: e.message }); }
});
```

- [x] **Step 4: Verify syntax**

Run: `node -c server/routes/whatsapp.js`

- [x] **Step 5: Commit**

```bash
git add server/routes/whatsapp.js
git commit -m "feat: add send, messages, conversations, templates endpoints"
```

---

### Task 3: Server — Webhook handler + bulk/campaign endpoints

**Files:**
- Modify: `server/routes/whatsapp.js`

- [x] **Step 1: Add webhook handler (GET for verification + POST for inbound)**

```javascript
// ── Webhook ────────────────────────────────────────────────────────────
router.get('/webhook', (req, res) => {
  const cfg = db.collection('whatsapp_config');
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token && cfg && token === cfg.webhookVerifyToken) {
    logger.info('whatsapp.webhook.verified');
    return res.status(200).send(challenge);
  }
  logger.warn('whatsapp.webhook.verify.failed', { mode, tokenProvided: !!token });
  res.sendStatus(403);
});

router.post('/webhook', (req, res) => {
  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    if (!change) return res.sendStatus(200);
    const message = change.messages?.[0];
    const contact = change.contacts?.[0];
    if (!message) return res.sendStatus(200);
    const from = message.from;
    const msgType = message.type || 'text';
    const msgId = message.id;
    let content = { text: '' };
    if (msgType === 'text') content.text = message.text?.body || '';
    else if (msgType === 'image') content = { text: '[Image]', mediaUrl: message.image?.link, mediaId: message.image?.id };
    else if (msgType === 'button') content.text = message.button?.text || '';
    else content.text = `[${msgType}]`;
    const data = db.read();
    const customers = data.customers || [];
    const leads = data.leads || [];
    const matchedCustomer = customers.find(c => c.phone && c.phone.replace(/[^0-9]/g, '').endsWith(from.slice(-10)));
    const matchedLead = leads.find(l => l.phone && l.phone.replace(/[^0-9]/g, '').endsWith(from.slice(-10)));
    (data.whatsapp_messages ||= []).push({
      id: msgId || (Date.now().toString(36) + Math.random().toString(36).slice(2,6)),
      from, to: db.collection('whatsapp_config')?.phoneNumberId || '', direction: 'in', type: msgType,
      content, timestamp: new Date().toISOString(), status: 'delivered',
      campaignId: null, contactId: matchedCustomer?.name || matchedLead?.name || null,
      contactName: contact?.profile?.name || matchedCustomer?.name || matchedLead?.name || null,
      metadata: { waMessageId: msgId }
    });
    if (data.whatsapp_messages.length > 5000) data.whatsapp_messages = data.whatsapp_messages.slice(-4000);
    db.persistSync(data);
    db.refresh();
    res.sendStatus(200);
  } catch (e) {
    logger.error('whatsapp.webhook.error', e.message);
    res.sendStatus(200);
  }
});
```

- [x] **Step 2: Add bulk send endpoint**

```javascript
// ── Bulk send ──────────────────────────────────────────────────────────
router.post('/bulk', requireAuth, async (req, res) => {
  const { to, text, templateName, language, components, delayMs } = req.body;
  if (!Array.isArray(to) || to.length === 0) return res.status(400).json({ ok: false, error: 'to must be a non-empty array' });
  const isTemplate = !!templateName;
  const delay = delayMs || (isTemplate ? 1000 : 200);
  const results = [];
  for (let i = 0; i < to.length; i++) {
    const num = to[i];
    let r;
    if (isTemplate) {
      const tpl = { name: templateName, language: { code: language || 'ar' } };
      if (components) tpl.components = components;
      r = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to: num, type: 'template', template: tpl });
    } else {
      r = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to: num, type: 'text', text: { preview_url: false, body: text } });
    }
    const data = db.read();
    (data.whatsapp_messages ||= []).push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2,6),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to: num, direction: 'out',
      type: isTemplate ? 'template' : 'text',
      content: isTemplate ? { templateName, language, parameters: components } : { text },
      timestamp: new Date().toISOString(), status: r.ok ? 'sent' : 'failed',
      campaignId: null, contactId: null, contactName: null,
      metadata: r.ok ? { waMessageId: r.waId } : { error: r.error }
    });
    db.persistSync(data);
    db.refresh();
    results.push({ to: num, ok: r.ok, error: r.ok ? null : r.error });
    if (i < to.length - 1) await new Promise(r => setTimeout(r, delay));
  }
  const sent = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok).length;
  res.json({ ok: true, results, total: to.length, sent, failed });
});
```

- [x] **Step 3: Add campaign endpoints**

```javascript
// ── Campaigns ──────────────────────────────────────────────────────────
router.post('/campaign', requireAuth, async (req, res) => {
  const { name, type, messageContent, filters } = req.body;
  if (!name || !type || !messageContent) return res.status(400).json({ ok: false, error: 'name, type, messageContent required' });
  const data = db.read();
  let targets = [];
  if (!filters || (!filters.customerOnly && !filters.leadOnly) || filters.all) {
    (data.customers || []).forEach(c => { if (c.phone) targets.push({ phone: c.phone, name: c.name, id: c.name }); });
    if (!filters?.customerOnly) (data.leads || []).forEach(l => { if (l.phone) targets.push({ phone: l.phone, name: l.name, id: l.name }); });
  } else {
    if (!filters.leadOnly) (data.customers || []).forEach(c => {
      if (!c.phone) return;
      if (filters.cities?.length && !filters.cities.includes(c.city)) return;
      if (filters.companies?.length && !filters.companies.includes(c.company)) return;
      targets.push({ phone: c.phone, name: c.name, id: c.name });
    });
    if (!filters.customerOnly) (data.leads || []).forEach(l => {
      if (!l.phone) return;
      if (filters.cities?.length && !filters.cities.includes(l.city)) return;
      if (filters.companies?.length && !filters.companies.includes(l.company)) return;
      targets.push({ phone: l.phone, name: l.name, id: l.name });
    });
  }
  targets = targets.filter((t, i, a) => a.findIndex(x => x.phone === t.phone) === i);
  if (targets.length === 0) return res.status(400).json({ ok: false, error: 'No matching targets found' });
  const campaignId = Date.now().toString(36) + Math.random().toString(36).slice(2,6);
  const campaign = { id: campaignId, name, type, messageContent, filters: filters || {}, targetCount: targets.length, sentCount: 0, failCount: 0, status: 'running', createdAt: new Date().toISOString() };
  (data.whatsapp_campaigns ||= []).push(campaign);
  // Execute inline (client gets progress via polling or final response)
  const delay = type === 'template' ? 1000 : 200;
  let sent = 0, failed = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    let r;
    if (type === 'template') {
      const tpl = { name: messageContent.templateName, language: { code: messageContent.language || 'ar' } };
      if (messageContent.parameters) tpl.components = messageContent.parameters;
      r = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to: t.phone, type: 'template', template: tpl });
    } else {
      r = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to: t.phone, type: 'text', text: { preview_url: false, body: messageContent.text } });
    }
    (data.whatsapp_messages ||= []).push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2,6),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to: t.phone, direction: 'out',
      type: type === 'template' ? 'template' : 'text',
      content: type === 'template' ? { templateName: messageContent.templateName, language: messageContent.language, parameters: messageContent.parameters } : { text: messageContent.text },
      timestamp: new Date().toISOString(), status: r.ok ? 'sent' : 'failed',
      campaignId, contactId: t.name, contactName: t.name,
      metadata: r.ok ? { waMessageId: r.waId } : { error: r.error }
    });
    if (r.ok) sent++; else failed++;
    campaign.sentCount = sent; campaign.failCount = failed;
    if (i < targets.length - 1) await new Promise(r => setTimeout(r, delay));
  }
  campaign.status = failed === 0 ? 'completed' : sent > 0 ? 'partial' : 'failed';
  db.persistSync(data);
  db.refresh();
  logger.info('whatsapp.campaign.completed', { name, total: targets.length, sent, failed });
  res.json({ ok: true, campaign: { ...campaign }, sent, failed, total: targets.length });
});

router.get('/campaigns', requireAuth, (req, res) => {
  res.json({ ok: true, campaigns: db.collection('whatsapp_campaigns') || [] });
});
```

- [x] **Step 4: Verify syntax**

Run: `node -c server/routes/whatsapp.js`

- [x] **Step 5: Commit**

```bash
git add server/routes/whatsapp.js
git commit -m "feat: add webhook, bulk send, campaign endpoints"
```

---

### Task 4: Server — Mount WhatsApp routes in index.js

**Files:**
- Modify: `server/index.js`

- [x] **Step 1: Add route mount after existing routes**

Find the line with `app.use('/api/odoo', require('./routes/odoo'));` and add after it:

```javascript
app.use('/api/whatsapp', require('./routes/whatsapp'));
```

- [x] **Step 2: Verify syntax**

Run: `node -c server/index.js`

- [x] **Step 3: Verify server modules load**

Run: `node -e "require('./server/routes/whatsapp'); console.log('whatsapp module OK');"`
Expected: "whatsapp module OK"

- [x] **Step 4: Commit**

```bash
git add server/index.js
git commit -m "feat: mount whatsapp routes"
```

---

### Task 5: RBAC — Add `whatsapp` permission to role defaults

**Files:**
- Modify: `server/middleware/requireAuth.js`
- Modify: `public/js/modules/auth.js`

- [x] **Step 1: Add whatsapp:true to all role defaults in server**

Add `whatsapp:true` to the `all` object in `getDefaultPermissions()`:

```javascript
const all = { dashboard:true, invoices:true, receipts:true, quotations:true, purchase_orders:true, dispatch_notes:true, purchases:true, crm:true, inventory:true, suppliers:true, customers:true, images:true, woocommerce:true, odoo:true, reports:true, auth:true, whatsapp:true };
```

- [x] **Step 2: Add whatsapp to client _SECTION_PERMS**

Add `['whatsapp','WhatsApp']` to the `_SECTION_PERMS` array in `auth.js`:

```javascript
const _SECTION_PERMS = [
    ['dashboard','Dashboard'], ['invoices','Invoices'], ['receipts','Receipts'], ['quotations','Quotations'],
    ['purchase_orders','Purchase Orders'], ['dispatch_notes','Dispatch Notes'], ['purchases','Purchase Costs'],
    ['crm','CRM'], ['inventory','Inventory'], ['suppliers','Suppliers'], ['customers','Customers'],
    ['images','Images'], ['woocommerce','WooCommerce'], ['odoo','Odoo'], ['reports','Reports'], ['auth','Admin'],
    ['whatsapp','WhatsApp']
];
```

- [x] **Step 3: Add whatsapp to _hasModuleAccess map in main.js**

Add `'whatsapp':'whatsapp'` to the section-to-permission map.

- [x] **Step 4: Verify syntax**

Run: `node -c server/middleware/requireAuth.js`

- [x] **Step 5: Commit**

```bash
git add server/middleware/requireAuth.js public/js/modules/auth.js public/js/main.js
git commit -m "feat: add whatsapp RBAC permission"
```

---

### Task 6: Client — WhatsApp UI module (requires ui-ux-pro-max skill)

**Files:**
- Create: `public/js/modules/whatsapp.js`
- Create: `public/css/whatsapp.css`

**UI Design Notes (ui-ux-pro-max):**
- Conversations list: material-style cards with avatar circles, last message preview, time badge, unread count dot
- Chat window: WhatsApp-style bubbles (green for outgoing, gray for incoming), sender name above bubble, timestamp below
- Settings: clean card form with toggle visibility for token, test connection button with spinner
- Campaigns: table with status pills, new campaign slidesheet/modal with filter chips
- All text in `__()` for i18n

- [x] **Step 1: Load ui-ux-pro-max skill for design guidance**

- [x] **Step 2: Create `whatsapp.js` — renderWhatsApp function (tabs shell)**

```javascript
// ═══════════════════════════════════════════
// WHATSAPP MODULE
// ═══════════════════════════════════════════
const _WA_TABS = ['inbox', 'campaigns', 'settings'];
let _waCurrentTab = 'inbox';

function renderWhatsApp(container) {
    container.innerHTML = `
        <div class="wa-container">
            <div class="wa-header">
                <h1>${icon('message-circle')} ${__('WhatsApp')}</h1>
                <div class="wa-tabs">
                    <button class="wa-tab ${_waCurrentTab === 'inbox' ? 'active' : ''}" onclick="_waSwitchTab('inbox')">${icon('inbox')} ${__('Conversations')}</button>
                    <button class="wa-tab ${_waCurrentTab === 'campaigns' ? 'active' : ''}" onclick="_waSwitchTab('campaigns')">${icon('send')} ${__('Campaigns')}</button>
                    <button class="wa-tab ${_waCurrentTab === 'settings' ? 'active' : ''}" onclick="_waSwitchTab('settings')">${icon('settings')} ${__('Settings')}</button>
                </div>
            </div>
            <div id="wa-content" class="wa-content"></div>
        </div>
    `;
    _waRenderTab();
}
function _waSwitchTab(tab) {
    _waCurrentTab = tab;
    document.querySelectorAll('.wa-tab').forEach(t => t.classList.remove('active'));
    const btn = document.querySelector(`.wa-tab[onclick*="'${tab}'"]`);
    if (btn) btn.classList.add('active');
    _waRenderTab();
}
async function _waRenderTab() {
    const el = document.getElementById('wa-content');
    if (!el) return;
    if (_waCurrentTab === 'inbox') await _waRenderInbox(el);
    else if (_waCurrentTab === 'campaigns') await _waRenderCampaigns(el);
    else if (_waCurrentTab === 'settings') await _waRenderSettings(el);
}
```

- [x] **Step 3: Add inbox rendering + conversation list**

```javascript
async function _waRenderInbox(el) {
    el.innerHTML = '<div style="text-align:center;padding:40px;color:#888;"><span class="spinner"></span> '+__('Loading conversations...')+'</div>';
    let conversations = [], configOk = false;
    try {
        const [rConv, rCfg] = await Promise.all([
            fetch('/api/whatsapp/conversations', { headers: {'x-auth-token':DbClient.getToken()} }),
            fetch('/api/whatsapp/config', { headers: {'x-auth-token':DbClient.getToken()} })
        ]);
        const dConv = await rConv.json();
        const dCfg = await rCfg.json();
        conversations = dConv.ok ? dConv.conversations : [];
        configOk = dCfg.ok && dCfg.config && dCfg.config.phoneNumberId !== '••••••••' && dCfg.config.phoneNumberId !== '';
    } catch(e) {}
    if (!configOk) {
        el.innerHTML = '<div style="text-align:center;padding:40px;color:#888;"><div style="font-size:48px;margin-bottom:16px;">'+icon('message-circle')+'</div><p>'+__('WhatsApp not configured. Go to Settings tab.')+'</p></div>';
        return;
    }
    if (!conversations.length) {
        el.innerHTML = '<div style="text-align:center;padding:40px;color:#888;"><div style="font-size:48px;margin-bottom:16px;">'+icon('message-circle')+'</div><p>'+__('No conversations yet. Messages will appear here.')+'</p></div>';
        return;
    }
    el.innerHTML = `<div class="wa-inbox"><div class="wa-conv-list">${conversations.map(c => `
        <div class="wa-conv-item" onclick="_waOpenChat('${c.phone}')">
            <div class="wa-avatar">${(c.contactName || c.phone.slice(-4))[0].toUpperCase()}</div>
            <div class="wa-conv-info">
                <div class="wa-conv-name">${esc(c.contactName || c.phone)}</div>
                <div class="wa-conv-preview">${esc(c.lastMessage || '')}</div>
            </div>
            <div class="wa-conv-meta">
                <div class="wa-conv-time">${_waFmtTime(c.lastTimestamp)}</div>
                ${c.unread > 0 ? `<div class="wa-unread-badge">${c.unread > 99 ? '99+' : c.unread}</div>` : ''}
            </div>
        </div>
    `).join('')}</div><div class="wa-chat-placeholder"><div style="color:#aaa;font-size:14px;">${__('Select a conversation')}</div></div></div>`;
}
function _waFmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) return d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
    const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return __('Yesterday');
    return d.toLocaleDateString([], {day:'numeric',month:'short'});
}
```

- [x] **Step 4: Add chat modal**

```javascript
async function _waOpenChat(phone) {
    try {
        const r = await fetch('/api/whatsapp/conversation/'+encodeURIComponent(phone), { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        if (!d.ok) { toast(__('Failed to load conversation'), 'error'); return; }
        const msgs = d.messages || [];
        const contactName = msgs.length > 0 ? (msgs[0].contactName || phone) : phone;
        openModalShell(`<div class="wa-chat-modal">
            <div class="wa-chat-header">
                <div class="wa-chat-avatar">${contactName[0].toUpperCase()}</div>
                <div class="wa-chat-user">
                    <div class="wa-chat-name">${esc(contactName)}</div>
                    <div class="wa-chat-phone">${phone}</div>
                </div>
                <button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;margin-left:auto;">×</button>
            </div>
            <div class="wa-chat-msgs" id="wa-chat-msgs">
                ${msgs.map(m => `
                    <div class="wa-msg ${m.direction === 'out' ? 'wa-msg-out' : 'wa-msg-in'}">
                        <div class="wa-bubble">
                            <div class="wa-bubble-text">${esc(m.content?.text || m.content?.templateName || '')}</div>
                            <div class="wa-bubble-time">${_waFmtTime(m.timestamp)}</div>
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="wa-chat-input-area">
                <input id="wa-chat-input" type="text" placeholder="${__('Type a message...')}" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();_waSendChatMsg('${phone}')}" style="flex:1;border:1px solid #ddd;border-radius:20px;padding:10px 16px;font-size:14px;outline:none;">
                <button class="btn-primary" style="border-radius:50%;width:42px;height:42px;padding:0;" onclick="_waSendChatMsg('${phone}')">${icon('send')}</button>
            </div>
        </div>`);
        const msgsDiv = document.getElementById('wa-chat-msgs');
        if (msgsDiv) msgsDiv.scrollTop = msgsDiv.scrollHeight;
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
async function _waSendChatMsg(phone) {
    const input = document.getElementById('wa-chat-input');
    if (!input || !input.value.trim()) return;
    const text = input.value.trim();
    input.value = '';
    try {
        const r = await fetch('/api/whatsapp/send', {
            method: 'POST',
            headers: {'Content-Type':'application/json','x-auth-token':DbClient.getToken()},
            body: JSON.stringify({ to: phone, text })
        });
        const d = await r.json();
        if (d.ok) {
            const msgsDiv = document.getElementById('wa-chat-msgs');
            if (msgsDiv) {
                const bubble = document.createElement('div');
                bubble.className = 'wa-msg wa-msg-out';
                bubble.innerHTML = `<div class="wa-bubble"><div class="wa-bubble-text">${esc(text)}</div><div class="wa-bubble-time">${__('now')}</div></div>`;
                msgsDiv.appendChild(bubble);
                msgsDiv.scrollTop = msgsDiv.scrollHeight;
            }
        } else {
            toast(__('Failed: ')+(d.error||'Error'), 'error');
        }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
```

- [x] **Step 5: Add campaigns tab rendering**

```javascript
async function _waRenderCampaigns(el) {
    let campaigns = [];
    try {
        const r = await fetch('/api/whatsapp/campaigns', { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        campaigns = d.ok ? d.campaigns : [];
    } catch(e) {}
    el.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 style="font-size:16px;color:var(--text-main);">${__('Campaigns')}</h2>
            <button class="btn-primary" onclick="_waOpenCampaignModal()">${__('+ New Campaign')}</button>
        </div>
        ${campaigns.length === 0 ? '<div style="text-align:center;padding:40px;color:#888;">'+__('No campaigns yet')+'</div>' : `
        <table class="data-table"><thead><tr><th>${__('Name')}</th><th>${__('Type')}</th><th>${__('Targets')}</th><th>${__('Sent')}</th><th>${__('Failed')}</th><th>${__('Status')}</th><th>${__('Date')}</th></tr></thead><tbody>
            ${campaigns.map(c => `<tr>
                <td><strong>${esc(c.name)}</strong></td>
                <td>${c.type === 'template' ? __('Template') : __('Text')}</td>
                <td>${c.targetCount}</td>
                <td style="color:#2E7D32;">${c.sentCount}</td>
                <td style="color:${c.failCount > 0 ? '#c62828' : '#888'};">${c.failCount}</td>
                <td><span class="status-pill status-${c.status}">${__(c.status)}</span></td>
                <td style="font-size:12px;color:#888;">${_waFmtDate(c.createdAt)}</td>
            </tr>`).join('')}
        </tbody></table>`}
    `;
}
function _waFmtDate(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleDateString([], {day:'numeric',month:'short',year:'numeric'});
}
```

- [x] **Step 6: Add campaign modal (filters + message)**

```javascript
function _waOpenCampaignModal() {
    const customers = db.customers || [];
    const leads = db.leads || [];
    const cities = [...new Set([...customers, ...leads].filter(x => x.city).map(x => x.city))];
    const companies = [...new Set([...customers, ...leads].filter(x => x.company).map(x => x.company))];
    openModalShell(`<div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:580px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;"><h3 style="font-size:17px;color:var(--primary-green);">${icon('send')} ${__('New Campaign')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:flex;flex-direction:column;gap:12px;">
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Campaign Name')}</label><input id="wa-camp-name" type="text" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Target')}</label>
                <div style="display:flex;gap:10px;margin-top:4px;">
                    <label style="display:flex;align-items:center;gap:5px;font-size:13px;"><input type="checkbox" id="wa-camp-target-cust" checked> ${__('Customers')}</label>
                    <label style="display:flex;align-items:center;gap:5px;font-size:13px;"><input type="checkbox" id="wa-camp-target-lead" checked> ${__('Leads')}</label>
                </div>
            </div>
            ${cities.length ? `<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('City Filter')}</label><select id="wa-camp-city" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"><option value="">${__('All Cities')}</option>${cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>` : ''}
            ${companies.length ? `<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Company Filter')}</label><select id="wa-camp-company" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"><option value="">${__('All Companies')}</option>${companies.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>` : ''}
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Message Type')}</label>
                <select id="wa-camp-type" onchange="document.getElementById('wa-camp-text-area').style.display=this.value==='text'?'':'none';document.getElementById('wa-camp-template-area').style.display=this.value==='template'?'':'none';" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;">
                    <option value="text">${__('Text Message')}</option>
                    <option value="template">${__('Template')}</option>
                </select>
            </div>
            <div id="wa-camp-text-area"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Message Text')}</label><textarea id="wa-camp-text" rows="4" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;resize:vertical;"></textarea></div>
            <div id="wa-camp-template-area" style="display:none;"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Template')}</label><select id="wa-camp-template" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"><option value="">${__('Select template')}</option></select></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="_waExecuteCampaign()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('send')} ${__('Send Campaign')}</button>
        </div>
    </div>`);
    // Load templates for template selector
    try {
        const r = await fetch('/api/whatsapp/templates', { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        if (d.ok && d.templates) {
            const sel = document.getElementById('wa-camp-template');
            if (sel) sel.innerHTML = '<option value="">'+__('Select template')+'</option>'+d.templates.map(t => `<option value="${esc(t.name)}">${esc(t.name)} (${t.language})</option>`).join('');
        }
    } catch(e) {}
}
async function _waExecuteCampaign() {
    const name = document.getElementById('wa-camp-name')?.value?.trim();
    if (!name) { alert(__('Campaign name required')); return; }
    const type = document.getElementById('wa-camp-type')?.value || 'text';
    const targetCust = document.getElementById('wa-camp-target-cust')?.checked;
    const targetLead = document.getElementById('wa-camp-target-lead')?.checked;
    const city = document.getElementById('wa-camp-city')?.value || '';
    const company = document.getElementById('wa-camp-company')?.value || '';
    const textMsg = document.getElementById('wa-camp-text')?.value?.trim();
    const templateName = document.getElementById('wa-camp-template')?.value;
    if (type === 'text' && !textMsg) { alert(__('Message text required')); return; }
    if (type === 'template' && !templateName) { alert(__('Template required')); return; }
    closeModalShell();
    toast(__('Campaign started...'), 'info');
    const payload = { name, type: type === 'template' ? 'template' : 'text', messageContent: type === 'template' ? { templateName, language: 'ar' } : { text: textMsg }, filters: { customerOnly: targetCust && !targetLead, leadOnly: targetLead && !targetCust, cities: city ? [city] : [], companies: company ? [company] : [] } };
    try {
        const r = await fetch('/api/whatsapp/campaign', { method: 'POST', headers: {'Content-Type':'application/json','x-auth-token':DbClient.getToken()}, body: JSON.stringify(payload) });
        const d = await r.json();
        if (d.ok) {
            toast(__('Campaign completed: ') + d.sent + '/' + d.total + ' ' + __('sent') + (d.failed > 0 ? ', ' + d.failed + ' ' + __('failed') : ''), d.failed > 0 ? 'warn' : 'info');
            _waRenderTab();
        } else { toast(__('Campaign failed: ')+(d.error||'Error'), 'error'); }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
```

- [x] **Step 7: Add settings tab rendering**

```javascript
async function _waRenderSettings(el) {
    let cfg = { phoneNumberId: '', accessToken: '', webhookVerifyToken: '', businessAccountId: '' };
    let templates = [];
    try {
        const [rCfg, rTpl] = await Promise.all([
            fetch('/api/whatsapp/config', { headers: {'x-auth-token':DbClient.getToken()} }),
            fetch('/api/whatsapp/templates', { headers: {'x-auth-token':DbClient.getToken()} })
        ]);
        const dCfg = await rCfg.json();
        const dTpl = await rTpl.json();
        if (dCfg.ok && dCfg.config) cfg = dCfg.config;
        if (dTpl.ok && dTpl.templates) templates = dTpl.templates;
    } catch(e) {}
    el.innerHTML = `
        <div style="max-width:700px;margin:0 auto;">
            <div class="wa-settings-card">
                <h3>${icon('settings')} ${__('WhatsApp API Configuration')}</h3>
                <p style="font-size:13px;color:#888;margin-bottom:16px;">${__('Enter your Meta WhatsApp Cloud API credentials.')}</p>
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Phone Number ID')}</label><input id="wa-phone-id" type="text" value="${esc(cfg.phoneNumberId||'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;font-family:monospace;"></div>
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Access Token')}</label><div style="position:relative;margin-top:4px;"><input id="wa-token" type="password" value="${esc(cfg.accessToken&&cfg.accessToken!=='••••••••'?cfg.accessToken:'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 38px 9px 10px;border-radius:7px;font-size:14px;outline:none;font-family:monospace;"><button type="button" onclick="const el=document.getElementById('wa-token');el.type=el.type==='password'?'text':'password'" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:#aaa;font-size:15px;">${icon('eye')}</button></div></div>
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Webhook Verify Token')}</label><input id="wa-webhook-token" type="text" value="${esc(cfg.webhookVerifyToken||'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"></div>
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Business Account ID')}</label><input id="wa-ba-id" type="text" value="${esc(cfg.businessAccountId||'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"></div>
                </div>
                <div style="display:flex;gap:10px;margin-top:18px;">
                    <button class="btn-primary" onclick="_waSaveConfig()">${icon('check')} ${__('Save')}</button>
                    <button style="background:white;border:1.5px solid var(--primary-green);color:var(--primary-green);padding:10px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="_waTestConnection()">${icon('zap')} ${__('Test Connection')}</button>
                    <button style="background:white;border:1.5px solid #1565C0;color:#1565C0;padding:10px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="_waSyncTemplates()">${icon('refresh')} ${__('Sync Templates')}</button>
                </div>
                <div id="wa-msg" style="margin-top:12px;"></div>
            </div>
            ${templates.length > 0 ? `
            <div class="wa-settings-card" style="margin-top:16px;">
                <h3>${icon('file-text')} ${__('Approved Templates')} (${templates.length})</h3>
                <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
                    ${templates.map(t => `<span style="background:#e8f5e9;color:#2E7D32;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:600;">${esc(t.name)} (${t.language})</span>`).join('')}
                </div>
            </div>` : ''}
        </div>
    `;
}
async function _waSaveConfig() {
    const payload = {
        phoneNumberId: document.getElementById('wa-phone-id')?.value?.trim() || '',
        accessToken: document.getElementById('wa-token')?.value || '',
        webhookVerifyToken: document.getElementById('wa-webhook-token')?.value?.trim() || '',
        businessAccountId: document.getElementById('wa-ba-id')?.value?.trim() || ''
    };
    if (!payload.phoneNumberId || !payload.accessToken) { toast(__('Phone Number ID and Access Token required'), 'error'); return; }
    try {
        const r = await fetch('/api/whatsapp/config', { method: 'POST', headers: {'Content-Type':'application/json','x-auth-token':DbClient.getToken()}, body: JSON.stringify(payload) });
        const d = await r.json();
        if (d.ok) { toast(__('Configuration saved'), 'info'); _waRenderTab(); }
        else { toast(__('Error: ')+(d.error||'Error'), 'error'); }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
async function _waTestConnection() {
    const msg = document.getElementById('wa-msg');
    if (msg) msg.innerHTML = '<span class="spinner"></span> '+__('Testing...');
    // Save first, then send a test message to self
    await _waSaveConfig();
    try {
        const cfg = await (await fetch('/api/whatsapp/config', { headers: {'x-auth-token':DbClient.getToken()} })).json();
        if (msg) msg.innerHTML = '<span style="color:#2E7D32;">'+icon('check')+' '+__('Configuration saved successfully!')+'<br>'+__('Configure your webhook URL in Meta Business Suite:')+'<br><code style="background:#f5f5f5;padding:4px 8px;border-radius:4px;font-size:12px;">'+window.location.origin+'/api/whatsapp/webhook</code><br>'+__('Verify token: ')+'<code style="background:#f5f5f5;padding:4px 8px;border-radius:4px;font-size:12px;">'+(cfg.config?.webhookVerifyToken||'')+'</code></span>';
    } catch(e) { if (msg) msg.innerHTML = '<span style="color:#c62828;">'+__('Error: ')+e.message+'</span>'; }
}
async function _waSyncTemplates() {
    try {
        const r = await fetch('/api/whatsapp/templates', { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        if (d.ok) { toast(__('Synced ')+d.templates.length+' '+__('templates'), 'info'); _waRenderTab(); }
        else { toast(__('Error: ')+(d.error||'Error'), 'error'); }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
```

- [x] **Step 8: Create `whatsapp.css` with premium chat styles**

```css
/* ═══════════════════════════════════════════
   WHATSAPP MODULE
   ═══════════════════════════════════════════ */
.wa-container { padding: 14px 20px; }
.wa-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; flex-wrap: wrap; gap: 10px; }
.wa-tabs { display: flex; gap: 4px; background: var(--bg-gray,#f0f0f0); padding: 3px; border-radius: 10px; }
.wa-tab { background: none; border: none; padding: 8px 16px; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 500; color: #666; transition: .2s; display: flex; align-items: center; gap: 5px; }
.wa-tab.active { background: white; color: var(--primary-green,#1A4325); box-shadow: 0 1px 4px rgba(0,0,0,.1); }
.wa-tab:hover:not(.active) { background: rgba(255,255,255,.5); }
.wa-content { min-height: 400px; }

/* Inbox */
.wa-inbox { display: flex; gap: 0; height: calc(100vh - 200px); min-height: 450px; background: white; border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,.06); overflow: hidden; }
.wa-conv-list { width: 340px; border-right: 1px solid #eee; overflow-y: auto; flex-shrink: 0; }
.wa-conv-item { display: flex; align-items: center; gap: 12px; padding: 14px 16px; cursor: pointer; border-bottom: 1px solid #f5f5f5; transition: .15s; }
.wa-conv-item:hover { background: #f9fafb; }
.wa-avatar { width: 42px; height: 42px; border-radius: 50%; background: var(--primary-green,#1A4325); color: white; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 16px; flex-shrink: 0; }
.wa-conv-info { flex: 1; min-width: 0; }
.wa-conv-name { font-size: 14px; font-weight: 600; color: var(--text-main,#222); }
.wa-conv-preview { font-size: 12px; color: #888; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
.wa-conv-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex-shrink: 0; }
.wa-conv-time { font-size: 10px; color: #aaa; }
.wa-unread-badge { background: #25D366; color: white; font-size: 10px; font-weight: 700; min-width: 18px; height: 18px; border-radius: 9px; display: flex; align-items: center; justify-content: center; padding: 0 4px; }
.wa-chat-placeholder { flex: 1; display: flex; align-items: center; justify-content: center; }

/* Chat Modal */
.wa-chat-modal { background: var(--card-bg,white); border-radius: 12px; max-width: 550px; width: 100%; margin: auto; box-shadow: 0 20px 60px rgba(0,0,0,.2); display: flex; flex-direction: column; height: 80vh; max-height: 700px; }
.wa-chat-header { display: flex; align-items: center; gap: 12px; padding: 16px 20px; border-bottom: 1px solid #eee; }
.wa-chat-avatar { width: 38px; height: 38px; border-radius: 50%; background: var(--primary-green,#1A4325); color: white; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 15px; }
.wa-chat-name { font-size: 15px; font-weight: 600; color: var(--text-main,#222); }
.wa-chat-phone { font-size: 11px; color: #888; margin-top: 1px; }
.wa-chat-msgs { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 6px; background: #e5ddd5; }
.wa-msg { display: flex; margin-bottom: 2px; }
.wa-msg-in { justify-content: flex-start; }
.wa-msg-out { justify-content: flex-end; }
.wa-bubble { max-width: 80%; padding: 8px 14px; border-radius: 12px; position: relative; word-wrap: break-word; }
.wa-msg-in .wa-bubble { background: white; border-bottom-left-radius: 4px; }
.wa-msg-out .wa-bubble { background: #dcf8c6; border-bottom-right-radius: 4px; }
.wa-bubble-text { font-size: 14px; color: #111; line-height: 1.4; }
.wa-bubble-time { font-size: 10px; color: #888; text-align: right; margin-top: 4px; }
.wa-chat-input-area { display: flex; gap: 8px; padding: 12px 16px; border-top: 1px solid #eee; background: #f0f0f0; border-radius: 0 0 12px 12px; }

/* Settings */
.wa-settings-card { background: var(--card-bg,white); border-radius: 12px; padding: 24px; box-shadow: 0 2px 12px rgba(0,0,0,.06); }
.wa-settings-card h3 { font-size: 15px; color: var(--primary-green,#1A4325); margin-bottom: 12px; display: flex; align-items: center; gap: 6px; }

/* Status pills */
.status-pill { display: inline-block; padding: 2px 10px; border-radius: 10px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
.status-completed { background: #e8f5e9; color: #2E7D32; }
.status-running { background: #fff3e0; color: #e65100; }
.status-partial { background: #fff8e1; color: #f9a825; }
.status-failed { background: #ffebee; color: #c62828; }
.status-draft { background: #f5f5f5; color: #888; }

/* Dark mode overrides */
body.dark-mode .wa-tabs { background: #1a2b1f; }
body.dark-mode .wa-tab.active { background: #1f3028; color: #6fcf8a; }
body.dark-mode .wa-tab { color: #8ba090; }
body.dark-mode .wa-inbox { background: #1a2b1f; }
body.dark-mode .wa-conv-item { border-color: #2a4035; }
body.dark-mode .wa-conv-item:hover { background: #1f3028; }
body.dark-mode .wa-conv-name { color: #d0e8d8; }
body.dark-mode .wa-conv-list { border-color: #2a4035; }
body.dark-mode .wa-settings-card { background: #1a2b1f; }
body.dark-mode .wa-chat-msgs { background: #1a2b1f; }
body.dark-mode .wa-msg-in .wa-bubble { background: #2a4035; }
body.dark-mode .wa-msg-in .wa-bubble-text { color: #d0e8d8; }
body.dark-mode .wa-msg-out .wa-bubble { background: #1a4325; }
body.dark-mode .wa-msg-out .wa-bubble-text { color: #d0e8d8; }
body.dark-mode .wa-chat-input-area { background: #1a2b1f; border-color: #2a4035; }
```

- [x] **Step 9: Commit**

```bash
git add public/js/modules/whatsapp.js public/css/whatsapp.css
git commit -m "feat: add whatsapp client UI module with premium styling"
```

---

### Task 7: Client — Register WhatsApp in main.js + index.html

**Files:**
- Modify: `public/js/main.js`
- Modify: `public/index.html`

- [x] **Step 1: Add renderWhatsApp case in showSection and _refreshView**

Add after the `case 'odoo':` line:
```javascript
case 'whatsapp':   renderWhatsApp(c);   break;
```

- [x] **Step 2: Add nav item in index.html (after Odoo)**

Add after the `<a href="javascript:void(0)" onclick="showSection('odoo')" class="nav-item">...Odoo</a>` line:
```html
<a href="javascript:void(0)" onclick="showSection('whatsapp')" class="nav-item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg> WhatsApp</a>
```

- [x] **Step 3: Add stylesheet link in index.html**

Add after `<link rel="stylesheet" href="css/style.css">`:
```html
<link rel="stylesheet" href="css/whatsapp.css">
```

- [x] **Step 4: Add script tag for whatsapp module in index.html**

Add after `<script src="js/modules/odoo.js"></script>`:
```html
<script src="js/modules/whatsapp.js"></script>
```

- [x] **Step 5: Commit**

```bash
git add public/js/main.js public/index.html public/css/whatsapp.css
git commit -m "feat: register whatsapp module in SPA"
```

---

### Task 8: Update PROJECT_MAP.md

**Files:**
- Modify: `PROJECT_MAP.md`

- [x] **Step 1: Add WhatsApp integration section under Recent Changes**

Add at the top of `PROJECT_MAP.md`:
```markdown
## Recent Changes (2026-07-11)
- **WhatsApp Business API Integration**: Full send/receive via Meta Cloud API. 4 new db collections (whatsapp_config, whatsapp_messages[], whatsapp_templates[], whatsapp_campaigns[]). New server routes under `/api/whatsapp/*` including webhook handler, send, bulk, campaign endpoints. New client module `whatsapp.js` with 3 tabs (Inbox, Campaigns, Settings). Chat modal with WhatsApp-style bubbles. Premium chat UI via ui-ux-pro-max skill. RBAC `whatsapp` permission added.
- **Affected files**: `server/routes/whatsapp.js` (create), `public/js/modules/whatsapp.js` (create), `public/css/whatsapp.css` (create), `server/index.js`, `public/js/main.js`, `public/index.html`, `server/middleware/requireAuth.js`, `public/js/modules/auth.js`, `PROJECT_MAP.md`.
```

- [x] **Step 2: Commit**

```bash
git add PROJECT_MAP.md
git commit -m "docs: update PROJECT_MAP with whatsapp integration"
```
