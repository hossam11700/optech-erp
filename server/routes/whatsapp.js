const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');
const fs = require('fs');
const path = require('path');
const MEDIA_DIR = path.resolve(__dirname, '..', '..', 'data', 'whatsapp_media');
if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });

const router = Router();

// ── Config ──────────────────────────────────────────────────────────────
router.get('/config', requireAuth, (req, res) => {
  const cfg = db.collection('whatsapp_config') || {};
  res.json({ ok: true, config: { ...cfg, accessToken: cfg.accessToken ? '••••••••' : '' } });
});

router.post('/config', requireAuth, async (req, res) => {
  const { phoneNumberId, accessToken, webhookVerifyToken, businessAccountId } = req.body;
  if (!phoneNumberId || !accessToken) return res.status(400).json({ ok: false, error: 'phoneNumberId and accessToken required' });
  const data = db.read();
  data.whatsapp_config = { phoneNumberId, accessToken, webhookVerifyToken: webhookVerifyToken || '', businessAccountId: businessAccountId || '' };
  await db.write();
  logger.info('whatsapp.config.updated');
  res.json({ ok: true });
});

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

async function recordMessage(msg) {
  const data = db.read();
  (data.whatsapp_messages ||= []).push(msg);
  if (data.whatsapp_messages.length > 5000) data.whatsapp_messages = data.whatsapp_messages.slice(-4000);
  await db.write();
}

function makeMsgId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ── Send text ──────────────────────────────────────────────────────────
router.post('/send', requireAuth, async (req, res) => {
  const { to, text } = req.body;
  if (!to || !text) return res.status(400).json({ ok: false, error: 'to and text required' });
  const result = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: true, body: text } });
  if (result.ok) {
    await recordMessage({
      id: makeMsgId(),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to, direction: 'out', type: 'text',
      content: { text }, timestamp: new Date().toISOString(), status: 'sent', campaignId: null, contactId: null, contactName: null, metadata: { waMessageId: result.waId }
    });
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
    await recordMessage({
      id: makeMsgId(),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to, direction: 'out', type: 'template',
      content: { templateName, language, parameters: components }, timestamp: new Date().toISOString(), status: 'sent', campaignId: null, contactId: null, contactName: null, metadata: { waMessageId: result.waId }
    });
  }
  res.json(result);
});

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
      groups[phone] = { phone, lastMessage: m.content?.text || m.content?.templateName || '(media)', lastTimestamp: m.timestamp, lastDirection: m.direction, contactName: m.contactName || null, unread: m.direction === 'in' ? 1 : 0 };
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
    await db.write();
    res.json({ ok: true, templates });
  } catch (e) { res.status(502).json({ ok: false, error: e.message }); }
});

// ── Media serving ──────────────────────────────────────────────────────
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

router.post('/webhook', async (req, res) => {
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
      id: msgId || makeMsgId(),
      from, to: db.collection('whatsapp_config')?.phoneNumberId || '', direction: 'in', type: msgType,
      content, timestamp: new Date().toISOString(), status: 'delivered',
      campaignId: null, contactId: matchedCustomer?.name || matchedLead?.name || null,
      contactName: contact?.profile?.name || matchedCustomer?.name || matchedLead?.name || null,
      metadata: { waMessageId: msgId }
    });
    if (data.whatsapp_messages.length > 5000) data.whatsapp_messages = data.whatsapp_messages.slice(-4000);
    await db.write();
    res.sendStatus(200);
  } catch (e) {
    logger.error('whatsapp.webhook.error', e.message);
    res.sendStatus(200);
  }
});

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
      r = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to: num, type: 'text', text: { preview_url: true, body: text } });
    }
    await recordMessage({
      id: makeMsgId(),
      from: db.collection('whatsapp_config')?.phoneNumberId || '', to: num, direction: 'out',
      type: isTemplate ? 'template' : 'text',
      content: isTemplate ? { templateName, language, parameters: components } : { text },
      timestamp: new Date().toISOString(), status: r.ok ? 'sent' : 'failed',
      campaignId: null, contactId: null, contactName: null,
      metadata: r.ok ? { waMessageId: r.waId } : { error: r.error }
    });
    results.push({ to: num, ok: r.ok, error: r.ok ? null : r.error });
    if (i < to.length - 1) await new Promise(r => setTimeout(r, delay));
  }
  const sent = results.filter(r => r.ok).length;
  const failed = results.filter(r => !r.ok).length;
  res.json({ ok: true, results, total: to.length, sent, failed });
});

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
  const campaignId = makeMsgId();
  const campaign = { id: campaignId, name, type, messageContent, filters: filters || {}, targetCount: targets.length, sentCount: 0, failCount: 0, status: 'running', createdAt: new Date().toISOString() };
  (data.whatsapp_campaigns ||= []).push(campaign);
  await db.write();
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
      r = await callWA({ messaging_product: 'whatsapp', recipient_type: 'individual', to: t.phone, type: 'text', text: { preview_url: true, body: messageContent.text } });
    }
    await recordMessage({
      id: makeMsgId(),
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
  db.write();
  logger.info('whatsapp.campaign.completed', { name, total: targets.length, sent, failed });
  res.json({ ok: true, campaign: { ...campaign }, sent, failed, total: targets.length });
});

router.get('/campaigns', requireAuth, (req, res) => {
  res.json({ ok: true, campaigns: db.collection('whatsapp_campaigns') || [] });
});

module.exports = router;
