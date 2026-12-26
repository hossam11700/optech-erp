'use strict';
// WhatsApp AI assistant routes — config, on-demand reply drafts, and
// applying a proposed CRM action. Auto-reply itself is driven by the
// SSE-free in-process chat subscription at the bottom of this file.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule, requireAdmin } = require('../middleware/requireAuth');
const waLocal = require('../lib/wa-local');
const waAi = require('../lib/wa-ai');
const aiAgent = require('./ai-agent');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

router.get('/config', (req, res) => {
  const cfg = waAi.getConfig();
  res.json({ ok: true, ...cfg });
});

router.post('/config', requireAdmin, async (req, res) => {
  try {
    const { mode, systemPrompt } = req.body || {};
    const next = await waAi.saveConfig({ mode, systemPrompt });
    res.json({ ok: true, ...next });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/suggest', requireWa, async (req, res) => {
  const jid = String((req.body && req.body.jid) || '').trim();
  if (!jid) return res.status(400).json({ ok: false, error: 'jid is required' });
  try {
    const draft = await waAi.suggestReply(jid);
    res.json({ ok: true, ...draft });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/apply', requireWa, async (req, res) => {
  const { tool, params } = req.body || {};
  if (!tool) return res.status(400).json({ ok: false, error: 'tool is required' });
  try {
    const jid = String((req.body && req.body.jid) || (params && params.jid) || '').trim();
    const result = await aiAgent.executeTool(tool, params || {}, req.user, jid ? { jid } : {});
    const payload = { ok: result.ok !== false, message: result.summary, data: result.data || result.record };
    // Phase 6: the add_quotation chain parks a pending send here.
    if (result.quotationSend) payload.quotationSend = result.quotationSend;
    res.json(payload);
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Uncertainty-gate escalations (Phase 1) ──────────────────────
// The auto-reply parks unsure answers here; the owner answers from
// the WhatsApp section panel. Answering sends to the customer and
// saves the reply as approved knowledge (wa-ai.answerEscalation).
function _escError(res, e) {
  const status = e && e.code === 'NOT_FOUND' ? 404 : 400;
  res.status(status).json({ ok: false, error: e.message });
}

router.get('/escalations', requireWa, (req, res) => {
  res.json({ ok: true, escalations: waAi.listEscalations() });
});

router.post('/escalations/:id/answer', requireWa, async (req, res) => {
  const answer = String((req.body && req.body.answer) || '').trim();
  if (!answer) return res.status(400).json({ ok: false, error: 'answer is required' });
  try {
    const escalation = await waAi.answerEscalation(req.params.id, answer, req.user);
    res.json({ ok: true, escalation, sent: escalation.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.post('/escalations/:id/dismiss', requireWa, async (req, res) => {
  try {
    const escalation = await waAi.dismissEscalation(req.params.id);
    res.json({ ok: true, escalation });
  } catch (e) { _escError(res, e); }
});

// Inbound messages: the AI assistant answers only when mode === 'auto'
// (and the wa-ai guards pass). Subscribing adds a second listener next
// to the SSE one — S.chatSubs is a Set, so both coexist.
waLocal.onChat((ev) => {
  if (!ev || !ev.msg || ev.msg.fromMe) return;
  waAi.autoReply(ev.jid, ev.msg).catch(() => {});
});

module.exports = router;
