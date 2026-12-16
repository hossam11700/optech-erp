'use strict';
// ═══════════════════════════════════════════════════════════════
// Local WhatsApp (embedded Baileys) — authenticated routes
// ═══════════════════════════════════════════════════════════════
// Every route sits behind requireAuth (there is no public webhook:
// events happen in-process and are pushed over the SSE stream).
// Inbound messages and status changes land in the shared
// whatsapp_messages log that the Business API panel also reads.
const express = require('express');
const router = express.Router();
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const waLocal = require('../lib/wa-local');
const mediaAuth = require('../lib/media-auth');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const MAX_MESSAGES = 500;

// ── SSE stream: state + inbound + delivery statuses, no polling ──
const sseClients = new Set();

function sseSend(event, data) {
  const chunk = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const res of sseClients) {
    try { res.write(chunk); } catch (_) { sseClients.delete(res); }
  }
}

// Persist an inbound message (shared log shape with the Business API).
async function _persistInbound(ev) {
  try {
    await db.insert('whatsapp_messages', {
      direction: 'in',
      type: 'text',
      from: ev.from,
      to: '',
      text: ev.text,
      waMessageId: ev.waId,
      timestamp: ev.timestamp,
      status: 'received',
      engine: 'local'
    });
    const col = db.collection('whatsapp_messages');
    if (col.length > MAX_MESSAGES) {
      col.splice(0, col.length - MAX_MESSAGES);
      await db.write();
    }
  } catch (e) { logger.error('wa-local.inbound.persist', e.message); }
}

async function _persistStatus(ev) {
  try {
    const col = db.collection('whatsapp_messages');
    const rec = col.slice().reverse().find(m => m.waMessageId === ev.waId && m.direction === 'out');
    if (rec) await db.update('whatsapp_messages', rec.id, { status: ev.status });
  } catch (e) { logger.error('wa-local.status.persist', e.message); }
}

waLocal.onState((st) => sseSend('state', st));
waLocal.onMessage((ev) => { _persistInbound(ev); sseSend('message', ev); });
waLocal.onStatus((ev) => { _persistStatus(ev); sseSend('status', ev); });
// Inbox: new message / name+preview refresh / delivery ticks.
waLocal.onChat((ev) => sseSend('chat', ev));

// ── Inbox ────────────────────────────────────────────────────────
router.get('/chats', async (req, res) => {
  try {
    const chats = await waLocal.getChats();
    res.json({ ok: true, chats });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.get('/thread', async (req, res) => {
  const jid = String(req.query.jid || '').trim();
  if (!jid) return res.status(400).json({ ok: false, error: 'jid is required' });
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 500);
  try {
    const chat = await waLocal.getChatInfo(jid);
    res.json({ ok: true, chat, messages: waLocal.getThread(jid, limit) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// On-demand media: the browser asks for one message's bytes the first
// time the thread renders it. The url comes back signed — the /media/wa
// guard verifies the HMAC on every request — and an already-cached url
// returns without touching the network. The id is charset-locked before
// it can reach the filesystem.
router.get('/media', async (req, res) => {
  const jid = String(req.query.jid || '').trim();
  const id = String(req.query.id || '').trim();
  if (!jid || !id) return res.status(400).json({ ok: false, error: 'jid and id are required' });
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return res.status(400).json({ ok: false, error: 'invalid id' });
  try {
    const url = await waLocal.fetchMedia(jid, id);
    if (!url) return res.status(404).json({ ok: false, error: 'media not available' });
    res.json({ ok: true, url: mediaAuth.signMediaUrl(url) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// A conversation the user is looking at counts as read: opening it,
// or a message landing while it is already on screen. `all` clears
// every badge at once (the ✓✓ button above the list).
router.post('/read', requireWa, (req, res) => {
  const { jid, all } = req.body || {};
  try {
    if (all) { waLocal.markAllRead(); return res.json({ ok: true, all: true }); }
    const j = String(jid || '').trim();
    if (!j) return res.status(400).json({ ok: false, error: 'jid is required' });
    const chat = waLocal.markRead(j);
    res.json({ ok: true, jid: j, unread: 0, found: !!chat });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.get('/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  res.write('event: state\ndata: ' + JSON.stringify(waLocal.status()) + '\n\n');
  sseClients.add(res);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) {} }, 25000);
  req.on('close', () => { clearInterval(ping); sseClients.delete(res); });
});

router.get('/status', (req, res) => {
  res.json({ ok: true, ...waLocal.status() });
});

router.post('/start', requireWa, async (req, res) => {
  try {
    const st = await waLocal.start();
    res.json({ ok: true, ...st });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.post('/stop', requireWa, (req, res) => {
  waLocal.stop();
  res.json({ ok: true, ...waLocal.status() });
});

router.post('/send', requireWa, async (req, res) => {
  const { to, text, jid, image, replyTo } = req.body || {};
  // Thread target: a raw jid (from the inbox) or a bare phone number.
  const target = String(jid || to || '').trim();
  const digitsOrJid = target.includes('@') ? target.split('@')[0] : target.replace(/[^0-9]/g, '');
  if (!digitsOrJid) {
    return res.status(400).json({ ok: false, error: 'A valid phone number is required' });
  }
  if (!String(text || '').trim()) {
    return res.status(400).json({ ok: false, error: 'Message text is required' });
  }
  // A product photo rides along as a store path or a data url — capped
  // before it can reach the socket (WhatsApp's own ceiling is 16MB).
  const img = typeof image === 'string' ? image : '';
  if (img.length > 12 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: 'Image too large' });
  }
  // A generated PDF arrives as { data: <base64>, name, mime } — the
  // base64 is capped here (16M chars ≈ 12MB decoded) before it can
  // reach the socket, and sendDocument decodes it in memory.
  const rawDoc = req.body && req.body.document;
  if (rawDoc != null && !(typeof rawDoc === 'object' && typeof rawDoc.data === 'string')) {
    return res.status(400).json({ ok: false, error: 'A valid document is required' });
  }
  const doc = rawDoc && typeof rawDoc === 'object' ? rawDoc : null;
  if (doc && String(doc.data).length > 16 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: 'Document too large' });
  }
  try {
    // replyTo is a message id from OUR thread — sendText resolves the
    // quoted record itself, so the client never supplies content.
    const r = doc ? await waLocal.sendDocument(target, doc, text)
      : img ? await waLocal.sendImage(target, img, text)
        : await waLocal.sendText(target, text, replyTo);
    try {
      await db.insert('whatsapp_messages', {
        direction: 'out',
        type: doc ? 'document' : img ? 'image' : 'text',
        from: '',
        to: target.includes('@') ? target : waLocal.normalizePhone(target),
        text: String(text),
        waMessageId: r.waMessageId,
        timestamp: new Date().toISOString(),
        status: 'sent',
        engine: 'local'
      });
      const col = db.collection('whatsapp_messages');
      if (col.length > MAX_MESSAGES) {
        col.splice(0, col.length - MAX_MESSAGES);
        await db.write();
      }
    } catch (e) { logger.error('wa-local.outbound.persist', e.message); }
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Voice notes: the browser records webm/opus (Chrome) or mp4 (Safari),
// the lib transcodes to ogg/opus and sends with ptt:true so the phone
// shows a real voice-note bubble. Same auth and logging as /send.
router.post('/send-voice', requireWa, async (req, res) => {
  const { to, text, jid, seconds } = req.body || {};
  const target = String(jid || to || '').trim();
  if (!target) return res.status(400).json({ ok: false, error: 'A valid phone number is required' });
  const audio = req.body && req.body.audio;
  if (!audio || typeof audio !== 'object' || typeof audio.data !== 'string' || !audio.data.length) {
    return res.status(400).json({ ok: false, error: 'A valid voice note is required' });
  }
  if (String(audio.data).length > 22 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: 'Voice note too large' });
  }
  try {
    const r = await waLocal.sendVoice(target, audio, seconds);
    try {
      await db.insert('whatsapp_messages', {
        direction: 'out',
        type: 'audio',
        from: '',
        to: target.includes('@') ? target : waLocal.normalizePhone(target),
        text: String(text || '🎤'),
        waMessageId: r.waMessageId,
        timestamp: new Date().toISOString(),
        status: 'sent',
        engine: 'local'
      });
      const col = db.collection('whatsapp_messages');
      if (col.length > MAX_MESSAGES) {
        col.splice(0, col.length - MAX_MESSAGES);
        await db.write();
      }
    } catch (e) { logger.error('wa-local.outbound.persist', e.message); }
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Search across chat names/numbers AND message text.
router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ ok: true, chats: [], messages: [] });
  try {
    const r = waLocal.searchChats(q);
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Pin / unpin a conversation (a user preference, not engine data).
router.post('/pin', requireWa, async (req, res) => {
  const { jid, pinned } = req.body || {};
  if (!jid) return res.status(400).json({ ok: false, error: 'jid is required' });
  try {
    const r = await waLocal.setPin(jid, pinned !== false);
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// An emoji on a message (empty emoji = remove ours). The reaction
// travels over the real protocol, so the phone shows it too.
router.post('/react', requireWa, async (req, res) => {
  const { jid, id, emoji } = req.body || {};
  if (!jid || !id) return res.status(400).json({ ok: false, error: 'jid and id are required' });
  try {
    const r = await waLocal.react(jid, id, emoji);
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// Forward an existing message into another chat: `from` is the thread
// it lives in, `mid` its id, `jid` the destination.
router.post('/forward', requireWa, async (req, res) => {
  const { jid, from, mid } = req.body || {};
  if (!jid || !from || !mid) return res.status(400).json({ ok: false, error: 'jid, from and mid are required' });
  try {
    const r = await waLocal.forward(jid, from, mid);
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// Labels on a conversation (a filing preference like pins). The client
// mirrors the same list onto the matching CRM customer record.
router.post('/labels', requireWa, async (req, res) => {
  const { jid, labels } = req.body || {};
  if (!jid) return res.status(400).json({ ok: false, error: 'jid is required' });
  if (labels != null && !Array.isArray(labels)) return res.status(400).json({ ok: false, error: 'labels must be an array' });
  try {
    const r = await waLocal.setLabels(jid, labels || []);
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// The profile panel: photo, name, number and (best-effort) about line.
router.get('/chat-info', async (req, res) => {
  const jid = String(req.query.jid || '').trim();
  if (!jid) return res.status(400).json({ ok: false, error: 'jid is required' });
  try {
    const info = await waLocal.getChatInfo(jid);
    res.json({ ok: true, ...info });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.get('/messages', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 30, 200);
  const col = db.collection('whatsapp_messages');
  res.json({ ok: true, messages: col.slice(-limit).reverse() });
});

module.exports = router;
