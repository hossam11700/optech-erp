const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const router = express.Router();
const db = require('../lib/db');
const { requireAuth } = require('../middleware/requireAuth');
const { loadWebhookSecret } = require('../lib/webhook-secret');
const logger = require('../lib/logger');
const mediaAuth = require('../lib/media-auth');
const lidMap = require('../lib/lid-map');

const MEDIA_DIR = path.join(__dirname, '..', '..', 'data', 'wa_media');
if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });

function normalizePhone(p) {
  if (!p) return '';
  return String(p).replace(/@c\.us$|@lid$/i, '').replace(/[^0-9]/g, '').replace(/^0+/, '');
}

// WhatsApp LID chats: worker forwards messages keyed by the internal 14-16
// digit LID serial. getContactById(lid).number returns the LID itself on the
// current build, so we re-key through the durable lid-map (worker-learned +
// evidence from the message store). Anything still unmapped keeps its raw
// digits rather than being dropped.
function resolveRealPhone(p) {
  const digits = normalizePhone(p);
  if (!digits || !lidMap.isLidDigits(digits)) return digits;
  const real = lidMap.get(digits);
  return real || digits;
}

// Learn LID -> phone mappings from webhook payloads. The ONLY in-payload
// evidence is quotedFrom: quoting preserves the quoted message's author id,
// which can carry the real @c.us number. The to/from cross-sides are NOT
// evidence — the `to` of an incoming message is the shop's own number, and
// mining it would map every unmapped LID to ourselves and merge unrelated
// customers into one conversation (caught by the integration test).
function mineLidEvidence(p) {
  try {
    const realSide = normalizePhone(p.quotedFrom);
    if (!realSide || !lidMap.isPhoneDigits(realSide)) return;
    const lidSide = [p.from, p.to].map(normalizePhone).find(d => lidMap.isLidDigits(d));
    if (!lidSide || lidSide === realSide) return;
    if (lidMap.get(lidSide)) return;
    lidMap.set(lidSide, realSide);
  } catch (_) {}
}

function findCustomerByPhone(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  const customers = db.collection('customers') || [];
  for (const c of customers) {
    if (normalizePhone(c.phone) === normalized) {
      return { name: c.name, phone: c.phone, email: c.email, company: c.company, city: c.city };
    }
  }
  const suffix = normalized.slice(-9);
  if (suffix.length >= 7) {
    for (const c of customers) {
      const cp = normalizePhone(c.phone);
      if (cp && cp.slice(-9) === suffix) {
        return { name: c.name, phone: c.phone, email: c.email, company: c.company, city: c.city };
      }
    }
  }
  return null;
}

function getLastMessageText(m) {
  if (m.type === 'image') return '📷 Image';
  if (m.type === 'audio' || m.type === 'ptt') return '🎤 Voice';
  if (m.type === 'video') return '🎬 Video';
  if (m.type === 'document') return '📎 ' + (m.filename || 'Document');
  if (m.type === 'sticker') return '🎨 Sticker';
  if (m.type === 'location') return '📍 Location';
  return m.text || m.body || '';
}

function getConvMeta(phone) {
  const meta = db.collection('whatsapp_conversations');
  const norm = normalizePhone(phone);
  let rec = meta.find(m => normalizePhone(m.phone) === norm);
  if (!rec) {
    rec = { phone: norm, status: 'open', tags: [], pinned: false, archived: false, muted: false, assignedTo: null, created: Date.now() };
    meta.push(rec);
    db.write();
  }
  return rec;
}

module.exports = function (manager) {

  // Auth for worker webhooks: requires the shared secret in x-webhook-secret.
  function webhookAuth(req, res, next) {
    const expected = loadWebhookSecret();
    if (!expected) {
      logger.warn('whatsapp.webhook.secret-missing');
      return res.status(503).json({ ok: false, error: 'Webhook secret not configured' });
    }
    const provided = req.get('x-webhook-secret') || '';
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!ok) return res.status(401).json({ ok: false, error: 'Invalid webhook secret' });
    next();
  }

  router.post('/webhook-linked', webhookAuth, (req, res) => {
    try {
      const p = req.body;
      // Re-key LID-originated messages under the real customer phone when a
      // mapping exists (learned from the worker or mined from past traffic).
      if (p.from) p.from = resolveRealPhone(p.from);
      if (p.to) p.to = resolveRealPhone(p.to);
      if (p.quotedFrom) p.quotedFrom = resolveRealPhone(p.quotedFrom);
      // Mine the message text for evidence: quoted replies keep the real
      // @c.us id even when the outer chat is LID-keyed.
      const msgId0 = p.id || ('wa_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      mineLidEvidence(p);
      console.log('[WA-WEBHOOK] Received message:', { id: msgId0, from: p.from, to: p.to, direction: p.direction, body: (p.body || '').substring(0, 50) });
      const messages = db.collection('whatsapp_messages');
      const exists = messages.find(m => m.id === msgId0);
      if (exists) return res.json({ ok: true, duplicate: true });
      const msg = {
        id: msgId0,
        from: normalizePhone(p.from) || p.from,
        to: normalizePhone(p.to) || p.to || 'linked_device',
        direction: p.direction || 'incoming',
        type: p.type || 'text',
        text: p.body || p.text || '',
        body: p.body || p.text || '',
        timestamp: p.timestamp || Math.floor(Date.now() / 1000),
        status: 'received',
        source: 'linked_device',
        hasMedia: p.hasMedia || false,
        mediaPath: p.mediaPath || null,
        mediaMime: p.mediaMime || null,
        filename: p.mediaFilename || null,
        quotedMsgId: p.quotedMsgId || null,
        quotedBody: p.quotedBody || null,
        quotedFrom: p.quotedFrom || null,
        content: p.content || null,
        // Server-clock receive stamp: the delta poll (/sync) filters on this,
        // never on WhatsApp device stamps which skew with the sender's clock.
        recvTs: Date.now()
      };
      messages.push(msg);
      if (p.contactName || p.contactProfilePic) {
        const convPhone = (p.direction === 'outgoing') ? normalizePhone(p.to) : normalizePhone(p.from);
        if (convPhone) {
          const meta = db.collection('whatsapp_conversations');
          let rec = meta.find(m => m.phone === convPhone);
          if (!rec) {
            rec = { phone: convPhone, status: 'open', tags: [], pinned: false, archived: false, muted: false, assignedTo: null, created: Date.now() };
            meta.push(rec);
          }
          if (p.contactName) rec.contactName = p.contactName;
          if (p.contactProfilePic) rec.contactProfilePic = p.contactProfilePic;
        }
      }
      db.write();
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  // Worker pushes a learned LID -> real phone mapping the moment it recovers
  // one (e.g. a future build exposing contact.number). Persisted in
  // data/wa_lid_map.json; also re-keys already-stored conversations.
  router.post('/lid-map', webhookAuth, (req, res) => {
    try {
      const { lid, phone } = req.body || {};
      if (!lidMap.set(String(lid || ''), String(phone || ''))) {
        return res.status(400).json({ ok: false, error: 'invalid lid/phone' });
      }
      res.json({ ok: true, mappings: lidMap.size() });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/webhook-typing', webhookAuth, (req, res) => {
    // Typing events forwarded from worker — stored in memory, no DB write
    if (manager._typingState) {
      manager._typingState(req.body.from, req.body.action, req.body.timestamp);
    }
    res.json({ ok: true });
  });

  router.post('/webhook-ack', webhookAuth, (req, res) => {
    try {
      const { id, ack, from, timestamp } = req.body;
      const statusMap = { 1: 'sent', 2: 'delivered', 3: 'read', 4: 'played' };
      const status = statusMap[ack] || 'sent';
      const messages = db.collection('whatsapp_messages');
      const msg = messages.find(m => m.id === id);
      if (msg) {
        msg.status = status;
        db.write();
      }
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/webhook-edit', webhookAuth, (req, res) => {
    try {
      const { id, body, timestamp } = req.body;
      if (!id) return res.status(400).json({ ok: false, error: 'id required' });
      const messages = db.collection('whatsapp_messages');
      const msg = messages.find(m => m.id === id);
      if (msg) {
        msg.body = body != null ? body : msg.body;
        msg.text = msg.body;
        msg.editedAt = timestamp || Math.floor(Date.now() / 1000);
        db.write();
        console.log(`[WA-EDIT] message ${id} updated`);
      }
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/webhook-delete', webhookAuth, (req, res) => {
    try {
      const { id } = req.body;
      if (!id) return res.status(400).json({ ok: false, error: 'id required' });
      const messages = db.collection('whatsapp_messages');
      const idx = messages.findIndex(m => m.id === id);
      if (idx >= 0) {
        messages[idx].deleted = true;
        messages[idx].body = '';
        messages[idx].text = '';
        db.write();
        console.log(`[WA-DELETE] message ${id} marked deleted`);
      }
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.use(requireAuth);

  router.get('/linked-device/status', async (req, res) => {
    try {
      const status = await manager.status();
      // Freshness of the inbound pipeline: age of the most recent incoming
      // message actually stored by this server. recvTs is the server-clock
      // receive stamp; pre-recvTs rows fall back to their normalized
      // WhatsApp stamp. The UI turns the monitor strip red past 10 minutes.
      try {
        const msgs = db.collection('whatsapp_messages');
        let last = 0;
        for (const m of msgs) {
          if (!(m.direction === 'incoming' || m.direction === 'in')) continue;
          const ts = m.recvTs || (typeof m.timestamp === 'string' ? new Date(m.timestamp).getTime() : (typeof m.timestamp === 'number' && m.timestamp < 1e12 ? m.timestamp * 1000 : m.timestamp));
          if (ts > last) last = ts;
        }
        if (last) status.lastInboundMsAgo = Math.max(0, Date.now() - last);
      } catch (_) {}
      res.json(status);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/linked-device/start', async (req, res) => {
    try {
      const result = await manager.start();
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/linked-device/logout', async (req, res) => {
    try {
      const result = await manager.logout();
      if (result.ok) {
        if (manager.child) {
          manager.child.kill();
          manager.child = null;
          manager.childPort = null;
        }
      }
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/linked-device/send', async (req, res) => {
    try {
      const { to, text, quotedMsgId } = req.body;
      if (!to || !text) return res.status(400).json({ ok: false, error: 'to and text required' });
      const result = await manager.send(to, text, { quotedMsgId });
      if (!result.ok) return res.status(500).json(result);
      const msg = {
        id: result.id || 'wa_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        from: normalizePhone(result.from) || 'linked_device',
        to: normalizePhone(to) || to,
        direction: 'outgoing',
        type: 'text',
        text: text,
        body: text,
        timestamp: Math.floor(Date.now() / 1000),
        status: 'sent',
        source: 'linked_device',
        quotedMsgId: quotedMsgId || null,
        quotedBody: null,
        quotedFrom: null
      };
      const messages = db.collection('whatsapp_messages');
      messages.push(msg);
      await db.write();
      res.json({ ok: true, message: msg });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/linked-device/send-media', async (req, res) => {
    try {
      const { to, text, media, mimetype, filename, asVoice, quotedMsgId } = req.body;
      if (!to) return res.status(400).json({ ok: false, error: 'to required' });
      const base64Data = media || text;
      if (!base64Data) return res.status(400).json({ ok: false, error: 'media data required' });
      const safeName = (filename || `wa_send_${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const ext = (mimetype || '').split('/')[1] || 'bin';
      const filepath = path.join(MEDIA_DIR, `${safeName}_${Date.now()}.${ext}`);
      fs.writeFileSync(filepath, base64Data, 'base64');
      const result = await manager.sendMedia(to, filepath, mimetype || 'application/octet-stream', safeName, { asVoice, quotedMsgId });
      if (!result.ok) return res.status(500).json(result);
      const msg = {
        id: result.id || 'wa_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        from: 'linked_device',
        to: normalizePhone(to) || to,
        direction: 'outgoing',
        type: (mimetype || '').startsWith('image/') ? 'image' : (mimetype || '').startsWith('video/') ? 'video' : (mimetype || '').startsWith('audio/') ? 'audio' : 'document',
        text: '📎 ' + (safeName || 'File'),
        body: '📎 ' + (safeName || 'File'),
        timestamp: Math.floor(Date.now() / 1000),
        status: 'sent',
        source: 'linked_device',
        hasMedia: true,
        mediaPath: `/media/wa/${path.basename(filepath)}`,
        mediaMime: mimetype || 'application/octet-stream',
        filename: safeName
      };
      const messages = db.collection('whatsapp_messages');
      messages.push(msg);
      await db.write();
      res.json({ ok: true, message: { ...msg, mediaPath: msg.mediaPath ? mediaAuth.signMediaUrl(msg.mediaPath) : msg.mediaPath } });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/linked-device/send-audio', async (req, res) => {
    try {
      const { to, audio, mimetype } = req.body;
      if (!to || !audio) return res.status(400).json({ ok: false, error: 'to and audio required' });
      const ext = (mimetype || '').includes('ogg') ? 'ogg' : 'webm';
      const filename = `voice_${Date.now()}.${ext}`;
      const filepath = path.join(MEDIA_DIR, filename);
      fs.writeFileSync(filepath, audio, 'base64');
      const result = await manager.sendMedia(to, filepath, mimetype || 'audio/webm', filename, { asVoice: true });
      if (!result.ok) return res.status(500).json(result);
      const msg = {
        id: result.id || 'wa_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        from: 'linked_device',
        to: normalizePhone(to) || to,
        direction: 'outgoing',
        type: 'ptt',
        text: '🎤 Voice message',
        body: '🎤 Voice message',
        timestamp: Math.floor(Date.now() / 1000),
        status: 'sent',
        source: 'linked_device',
        mediaPath: `/media/wa/${filename}`,
        mediaMime: mimetype || 'audio/webm'
      };
      const messages = db.collection('whatsapp_messages');
      messages.push(msg);
      await db.write();
      res.json({ ok: true, message: { ...msg, mediaPath: msg.mediaPath ? mediaAuth.signMediaUrl(msg.mediaPath) : msg.mediaPath }, filename });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/linked-device/history/:phone', async (req, res) => {
    try {
      const result = await manager.history(req.params.phone);
      if (!result.ok) return res.json({ ok: true, messages: [] });
      const messages = db.collection('whatsapp_messages');
      let saved = 0;
      for (const m of (result.messages || [])) {
        if (!m.id) continue;
        const exists = messages.find(x => x.id === m.id);
        if (!exists) {
          messages.push({
            ...m,
            from: normalizePhone(m.from) || m.from,
            to: normalizePhone(m.to) || m.to,
            text: m.body || m.text || '',
            body: m.body || m.text || '',
            source: 'linked_device'
          });
          saved++;
        } else {
          let updated = false;
          if (m.status && m.status !== exists.status) { exists.status = m.status; updated = true; }
          if (m.body && m.body !== exists.body) { exists.body = m.body; exists.text = m.body; updated = true; }
          if (m.mediaPath && !exists.mediaPath) { exists.mediaPath = m.mediaPath; updated = true; }
          if (m.mediaMime && !exists.mediaMime) { exists.mediaMime = m.mediaMime; updated = true; }
          if (m.mediaFilename && !exists.mediaFilename) { exists.mediaFilename = m.mediaFilename; updated = true; }
          if (m.content && !exists.content) { exists.content = m.content; updated = true; }
          if (m.starred != null && m.starred !== !!exists.starred) { exists.starred = !!m.starred; updated = true; }
          if (m.deleted && !exists.deleted) { exists.deleted = true; exists.body = ''; exists.text = ''; updated = true; }
          if (m.editedAt && !exists.editedAt) { exists.editedAt = m.editedAt; updated = true; }
          if (updated) saved++;
        }
      }
      if (saved > 0) db.write();
      res.json({ ok: true, messages: (result.messages || []).map(m => m && m.mediaPath ? { ...m, mediaPath: mediaAuth.signMediaUrl(m.mediaPath) } : m), saved });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/linked-device/chats', async (req, res) => {
    try {
      console.log('[WA-CHATS] /linked-device/chats called');
      const result = await manager._fetch('/chats');
      console.log('[WA-CHATS] Worker response:', { ok: result.ok, chatsCount: result.chats ? result.chats.length : 0, error: result.error });
      if (!result.ok) return res.json(result);
      const meta = db.collection('whatsapp_conversations');
      for (const c of (result.chats || [])) {
        if (!c.phone) continue;
        let rec = meta.find(m => m.phone === c.phone);
        if (!rec) {
          rec = { phone: c.phone, status: 'open', tags: [], pinned: false, archived: false, muted: false, assignedTo: null, created: Date.now() };
          meta.push(rec);
        }
        if (c.contactName && !rec.contactName) rec.contactName = c.contactName;
        if (c.contactProfilePic && !rec.contactProfilePic) rec.contactProfilePic = c.contactProfilePic;
      }
      db.write();
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/linked-device/contacts/:phone', async (req, res) => {
    try {
      const phone = req.params.phone;
      const chatId = phone.includes('@c.us') ? phone : `${phone}@c.us`;
      const result = await manager._fetch(`/contacts?phone=${encodeURIComponent(chatId)}`);
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/linked-device/contacts-bulk', async (req, res) => {
    try {
      const result = await manager._fetch('/contacts-bulk', {
        method: 'POST',
        body: JSON.stringify(req.body)
      });
      if (result.ok && result.contacts) {
        const meta = db.collection('whatsapp_conversations');
        let changed = false;
        for (const [phone, info] of Object.entries(result.contacts)) {
          let rec = meta.find(m => m.phone === phone);
          if (!rec) {
            rec = { phone, status: 'open', tags: [], pinned: false, archived: false, muted: false, assignedTo: null, created: Date.now() };
            meta.push(rec);
          }
          if (info.pushname && !rec.contactName) { rec.contactName = info.pushname; changed = true; }
          if (info.profilePic && !rec.contactProfilePic) { rec.contactProfilePic = info.profilePic; changed = true; }
        }
        if (changed) db.write();
      }
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/typing/status', async (req, res) => {
    try {
      const typing = await manager.typingStatus();
      res.json({ ok: true, typing });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/conversations', async (req, res) => {
    try {
      const messages = db.collection('whatsapp_messages');
      const filter = req.query.filter || 'all';
      const convMap = new Map();
      for (const m of messages) {
        const rawPhone = (m.direction === 'incoming' || m.direction === 'in') ? m.from : m.to;
        const phone = resolveRealPhone(normalizePhone(rawPhone));
        if (!phone) continue;
        if (!convMap.has(phone) || m.timestamp > convMap.get(phone).timestamp) {
          convMap.set(phone, m);
        }
      }
      let conversations = Array.from(convMap.entries())
        .map(([phone, lastMsg]) => {
          const cust = findCustomerByPhone(phone);
          const meta = getConvMeta(phone);
          const contactName = meta.contactName || null;
          const contactProfilePic = meta.contactProfilePic || null;
          return {
            phone,
            name: cust ? cust.name : (contactName || phone),
            customer: cust,
            contactName,
            contactProfilePic,
            lastMessage: getLastMessageText(lastMsg),
            lastMessageAt: lastMsg.timestamp,
            unread: messages.filter(m => (m.direction === 'incoming' || m.direction === 'in') && resolveRealPhone(normalizePhone(m.from)) === phone && !m.read).length,
            source: lastMsg.source || 'linked_device',
            status: meta.status,
            tags: meta.tags,
            pinned: meta.pinned,
            archived: meta.archived,
            muted: meta.muted,
            assignedTo: meta.assignedTo
          };
        })
        .sort((a, b) => {
          if (a.pinned && !b.pinned) return -1;
          if (!a.pinned && b.pinned) return 1;
          return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
        });
      if (filter === 'archived') {
        conversations = conversations.filter(c => c.archived);
      } else if (filter !== 'all') {
        conversations = conversations.filter(c => !c.archived && c.status === filter);
      } else {
        conversations = conversations.filter(c => !c.archived);
      }
      res.json({ ok: true, conversations });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/conversation/:phone', async (req, res) => {
    try {
      const phone = resolveRealPhone(normalizePhone(req.params.phone));
      const messages = db.collection('whatsapp_messages');
      const seen = new Set();
      const isIncoming = m => m.direction === 'incoming' || m.direction === 'in';
      const isOutgoing = m => m.direction === 'outgoing' || m.direction === 'out';
      const conv = messages.filter(m => {
        if (isIncoming(m)) {
          if (resolveRealPhone(normalizePhone(m.from)) !== phone) return false;
        } else if (isOutgoing(m)) {
          if (resolveRealPhone(normalizePhone(m.to)) !== phone) return false;
        } else {
          return false;
        }
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return true;
      }).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      const cust = findCustomerByPhone(phone);
      const meta = getConvMeta(phone);
      const contactName = meta.contactName || (cust ? cust.name : null) || null;
      const contactProfilePic = meta.contactProfilePic || null;
      res.json({ ok: true, messages: conv, customer: cust, meta, contactName, contactProfilePic });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/conversations/:phone/read', async (req, res) => {
    try {
      const phone = normalizePhone(req.params.phone);
      const messages = db.collection('whatsapp_messages');
      let updated = 0;
      for (const m of messages) {
        if ((m.direction === 'incoming' || m.direction === 'in') && normalizePhone(m.from) === phone && !m.read) {
          m.read = true;
          updated++;
        }
      }
      if (updated > 0) db.write();
      res.json({ ok: true, updated });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.put('/conversations/:phone/status', async (req, res) => {
    try {
      const { status } = req.body;
      if (!['open', 'pending', 'closed'].includes(status)) return res.status(400).json({ ok: false, error: 'Invalid status' });
      const meta = getConvMeta(req.params.phone);
      meta.status = status;
      db.write();
      res.json({ ok: true, status });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.put('/conversations/:phone/tags', async (req, res) => {
    try {
      const { tags } = req.body;
      if (!Array.isArray(tags)) return res.status(400).json({ ok: false, error: 'tags must be array' });
      const meta = getConvMeta(req.params.phone);
      meta.tags = tags.slice(0, 10);
      db.write();
      res.json({ ok: true, tags: meta.tags });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.put('/conversations/:phone/pin', async (req, res) => {
    try {
      const meta = getConvMeta(req.params.phone);
      meta.pinned = !meta.pinned;
      db.write();
      res.json({ ok: true, pinned: meta.pinned });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.put('/conversations/:phone/archive', async (req, res) => {
    try {
      const meta = getConvMeta(req.params.phone);
      meta.archived = !meta.archived;
      db.write();
      res.json({ ok: true, archived: meta.archived });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.put('/conversations/:phone/mute', async (req, res) => {
    try {
      const meta = getConvMeta(req.params.phone);
      meta.muted = !meta.muted;
      db.write();
      res.json({ ok: true, muted: meta.muted });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.put('/conversations/:phone/assign', async (req, res) => {
    try {
      const { agent } = req.body;
      const meta = getConvMeta(req.params.phone);
      meta.assignedTo = agent || null;
      db.write();
      res.json({ ok: true, assignedTo: meta.assignedTo });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/search', async (req, res) => {
    try {
      const q = (req.query.q || '').trim().toLowerCase();
      if (!q) return res.json({ ok: true, results: [] });
      const messages = db.collection('whatsapp_messages');
      const results = messages
        .filter(m => ((m.text || m.body || '')).toLowerCase().includes(q) || (m.from || '').includes(q) || (m.to || '').includes(q))
        .slice(-50)
        .reverse()
        .map(m => {
          const phone = (m.direction === 'incoming' || m.direction === 'in') ? m.from : m.to;
          const cust = findCustomerByPhone(phone);
          return { id: m.id, phone, name: cust ? cust.name : phone, text: m.text || m.body || '', timestamp: m.timestamp, direction: m.direction };
        });
      res.json({ ok: true, results });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/quick-replies', async (req, res) => {
    try {
      const qr = db.collection('whatsapp_quick_replies') || [];
      res.json({ ok: true, quickReplies: qr });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/quick-replies', async (req, res) => {
    try {
      const { shortcut, text, category } = req.body;
      if (!shortcut || !text) return res.status(400).json({ ok: false, error: 'shortcut and text required' });
      const qr = db.collection('whatsapp_quick_replies');
      const existing = qr.findIndex(r => r.shortcut === shortcut);
      const record = { id: 'qr_' + Date.now().toString(36), shortcut, text, category: category || '', created: Date.now() };
      if (existing >= 0) {
        qr[existing] = { ...qr[existing], ...record, id: qr[existing].id, created: qr[existing].created };
      } else {
        qr.push(record);
      }
      db.write();
      res.json({ ok: true, quickReply: record });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.delete('/quick-replies/:id', async (req, res) => {
    try {
      const qr = db.collection('whatsapp_quick_replies');
      const idx = qr.findIndex(r => r.id === req.params.id);
      if (idx < 0) return res.status(404).json({ ok: false, error: 'Not found' });
      qr.splice(idx, 1);
      db.write();
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/stats', async (req, res) => {
    try {
      const messages = db.collection('whatsapp_messages');
      const rawMeta = db.collection('whatsapp_conversations') || [];
      // Dedupe meta by normalized phone (last-write-wins) so stale duplicates
      // (e.g. entries stored with @c.us suffix) don't inflate status counts.
      const metaMap = new Map();
      for (const m of rawMeta) {
        const np = normalizePhone(m.phone);
        if (!np) continue;
        metaMap.set(np, m);
      }
      const meta = Array.from(metaMap.values());
      const convMap = new Map();
      for (const m of messages) {
        const phone = resolveRealPhone(normalizePhone((m.direction === 'incoming' || m.direction === 'in') ? m.from : m.to));
        if (!phone) continue;
        if (!convMap.has(phone)) convMap.set(phone, []);
        convMap.get(phone).push(m);
      }
      const now = Date.now();
      const day = 86400000;
      const todayMsgs = messages.filter(m => {
        const ts = typeof m.timestamp === 'string' ? new Date(m.timestamp).getTime() : (m.timestamp * 1000);
        return ts > (now - day);
      }).length;
      const totalConv = convMap.size;
      const openConv = meta.filter(m => m.status === 'open').length;
      const pendingConv = meta.filter(m => m.status === 'pending').length;
      const closedConv = meta.filter(m => m.status === 'closed').length;
      const unreadTotal = Array.from(convMap.entries()).reduce((sum, [phone, msgs]) => {
        return sum + msgs.filter(m => (m.direction === 'incoming' || m.direction === 'in') && !m.read).length;
      }, 0);
      const archivedCount = meta.filter(m => m.archived).length;
      res.json({ ok: true, stats: { totalConv, openConv, pendingConv, closedConv, unreadTotal, todayMsgs, archivedCount } });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/sync', async (req, res) => {
    try {
      const messages = db.collection('whatsapp_messages');
      const meta = db.collection('whatsapp_conversations') || [];
      const lastTs = parseInt(req.query.lastTs) || 0;
      const totalCount = messages.length;
      console.log('[WA-SYNC] /sync called, lastTs:', lastTs, 'totalMessages:', totalCount);
      // The watermark must be a SERVER timestamp (Date.now() at previous poll),
      // never the max stored message timestamp: WhatsApp timestamps come from
      // the device clock of the sender, and a late/backdated message with a
      // stamp >= watermark was invisible to the delta poll forever (the
      // "رسايل مش بتوصل لحد ما أعمل refresh" bug).
      const newMsgs = lastTs ? messages.filter(m => {
        // Prefer the server receive stamp; legacy rows (pre-recvTs) fall back
        // to their normalized WhatsApp timestamp.
        const ts = m.recvTs || (typeof m.timestamp === 'string' ? new Date(m.timestamp).getTime() : (typeof m.timestamp === 'number' && m.timestamp < 1e12 ? m.timestamp * 1000 : m.timestamp));
        return ts > lastTs;
      }) : [];
      const convMap = new Map();
      for (const m of messages) {
        const phone = resolveRealPhone(normalizePhone((m.direction === 'incoming' || m.direction === 'in') ? m.from : m.to));
        if (!phone) continue;
        if (!convMap.has(phone)) convMap.set(phone, m);
        else {
          const existing = convMap.get(phone);
          if ((m.timestamp || 0) > (existing.timestamp || 0)) convMap.set(phone, m);
        }
      }
      const convSummaries = {};
      for (const [phone, lastMsg] of convMap) {
        const cust = findCustomerByPhone(phone);
        const convMeta = meta.find(m => normalizePhone(m.phone) === phone);
        convSummaries[phone] = {
          lastMessageAt: lastMsg.timestamp,
          lastMessage: getLastMessageText(lastMsg),
          unread: messages.filter(m => (m.direction === 'incoming' || m.direction === 'in') && resolveRealPhone(normalizePhone(m.from)) === phone && !m.read).length,
          name: (cust ? cust.name : (convMeta?.contactName || null)) || null,
          contactProfilePic: convMeta?.contactProfilePic || null
        };
      }
      console.log('[WA-SYNC] Response:', { totalCount, newCount: newMsgs.length, convSummariesCount: Object.keys(convSummaries).length });
      res.json({ ok: true, totalCount, newCount: newMsgs.length, newMsgs: newMsgs.slice(-20), convSummaries, serverNow: Date.now() });
    } catch (e) {
      console.error('[WA-SYNC] Error:', e.message);
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.post('/messages/:id/star', async (req, res) => {
    try {
      const msgId = req.params.id;
      const messages = db.collection('whatsapp_messages');
      const msg = messages.find(m => m.id === msgId);
      if (!msg) return res.status(404).json({ ok: false, error: 'Message not found' });
      msg.starred = !msg.starred;
      db.write();
      res.json({ ok: true, starred: msg.starred });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  router.get('/starred', async (req, res) => {
    try {
      const messages = db.collection('whatsapp_messages');
      const starred = messages.filter(m => m.starred).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      res.json({ ok: true, messages: starred });
    } catch (e) {
      res.status(500).json({ ok: false, error: e.message });
    }
  });

  return router;
};
