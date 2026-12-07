'use strict';
// ═══════════════════════════════════════════════════════════════
// /api/wa-business — official WhatsApp Cloud API integration
// ═══════════════════════════════════════════════════════════════
// Two public webhook endpoints (Meta calls them without our auth —
// they are protected by the verify token and the HMAC signature),
// everything else sits behind requireAuth; saving credentials is
// admin-only. The WhatsApp Web launcher fallback is untouched.
const express = require('express');
const router = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/requireAuth');
const biz = require('../lib/wa-business');
const db = require('../lib/db');
const logger = require('../lib/logger');

const MAX_MESSAGES = 500;
const CONFIG_FIELDS = [
  'phoneNumberId', 'accessToken', 'webhookVerifyToken', 'appSecret',
  'businessAccountId', 'defaultTemplate', 'defaultTemplateLang'
];

function maskSecret(v) {
  const s = String(v || '');
  return s ? '••••' + s.slice(-4) : '';
}

// ── Public webhook (registered BEFORE requireAuth) ──────────────
router.get('/webhook', (req, res) => {
  const challenge = biz.verifyChallenge(req.query);
  if (challenge === null) {
    logger.warn('wa-business.webhook.verify-failed', { ip: req.ip });
    return res.status(403).json({ ok: false, error: 'Verification failed' });
  }
  res.status(200).send(challenge);
});

router.post('/webhook', async (req, res) => {
  const cfg = biz.getConfig();
  if (!cfg.appSecret) return res.status(400).json({ ok: false, error: 'App Secret is not configured' });
  const raw = req.rawBody || '';
  if (!biz.verifySignature(raw, req.headers['x-hub-signature-256'], cfg.appSecret)) {
    logger.warn('wa-business.webhook.bad-signature', { ip: req.ip });
    return res.status(401).json({ ok: false, error: 'Bad signature' });
  }
  try {
    const { messages, statuses } = biz.parseInbound(req.body);
    const col = db.collection('whatsapp_messages');
    for (const m of messages) {
      await db.insert('whatsapp_messages', {
        direction: 'in', from: m.from, to: '', type: m.type, text: m.text,
        waMessageId: m.waId, status: 'received', timestamp: new Date().toISOString()
      });
    }
    for (const s of statuses) {
      const rec = col.find(r => r.waMessageId === s.waId);
      if (rec) await db.update('whatsapp_messages', rec.id, { status: s.status });
    }
    // Keep the log bounded — it lives in db.json next to invoices/customers.
    if (col.length > MAX_MESSAGES) {
      const excess = col.splice(0, col.length - MAX_MESSAGES);
      logger.info('wa-business.log.trimmed', { removed: excess.length });
      await db.write();
    }
  } catch (e) {
    logger.error('wa-business.webhook.process-failed', e.message);
  }
  res.status(200).json({ ok: true }); // always ack Meta fast
});

// ── Everything below requires a signed-in user ──────────────────
router.use(requireAuth);

router.get('/status', (req, res) => {
  res.json({ ok: true, ...biz.getPublicStatus() });
});

router.get('/config', (req, res) => {
  const c = biz.getConfig();
  res.json({
    ok: true,
    config: {
      phoneNumberId: c.phoneNumberId || '',
      accessToken: maskSecret(c.accessToken),
      webhookVerifyToken: c.webhookVerifyToken || '',
      appSecret: maskSecret(c.appSecret),
      businessAccountId: c.businessAccountId || '',
      defaultTemplate: c.defaultTemplate || '',
      defaultTemplateLang: c.defaultTemplateLang || 'ar'
    }
  });
});

router.post('/config', requireAdmin, async (req, res) => {
  const body = req.body || {};
  const updates = {};
  for (const k of CONFIG_FIELDS) if (k in body) updates[k] = body[k];
  try {
    await biz.saveConfig(updates);
    logger.info('wa-business.config.saved', { by: req.user && req.user.username, fields: Object.keys(updates) });
    res.json({ ok: true, ...biz.getPublicStatus() });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.post('/send', async (req, res) => {
  const body = req.body || {};
  const to = biz.normalizePhone(body.to);
  if (!to) return res.status(400).json({ ok: false, error: 'A valid phone number is required' });
  if (!biz.isConfigured()) return res.status(409).json({ ok: false, error: 'WhatsApp Business API is not configured' });
  try {
    let result, type, text;
    if (body.template && body.template.name) {
      result = await biz.sendTemplate(null, to, body.template.name, body.template.language, body.template.params);
      type = 'template';
      text = body.template.name;
    } else {
      const msg = String(body.text || '').trim();
      if (!msg) return res.status(400).json({ ok: false, error: 'Message text is required' });
      result = await biz.sendText(null, to, msg);
      type = 'text';
      text = msg;
    }
    await db.insert('whatsapp_messages', {
      direction: 'out', to, type, text,
      waMessageId: result.waMessageId, status: 'sent',
      sentBy: (req.user && req.user.username) || '',
      timestamp: new Date().toISOString()
    });
    res.json({ ok: true, waMessageId: result.waMessageId });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

router.get('/messages', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
  const all = db.collection('whatsapp_messages');
  res.json({ ok: true, messages: all.slice(-limit).reverse() });
});

router.get('/templates', async (req, res) => {
  try {
    const list = await biz.listTemplates();
    try { await db.setCollection('whatsapp_templates', list); } catch (_) {}
    res.json({ ok: true, templates: list, source: 'live' });
  } catch (e) {
    const cached = db.collection('whatsapp_templates') || [];
    if (cached.length) return res.json({ ok: true, templates: cached, source: 'cache', warning: e.message });
    res.status(400).json({ ok: false, error: e.message });
  }
});

module.exports = router;
