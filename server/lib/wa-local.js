'use strict';
// ═══════════════════════════════════════════════════════════════
// Local WhatsApp engine — "Evolution API inside the system"
// ═══════════════════════════════════════════════════════════════
// Baileys drives WhatsApp Web over a plain WebSocket inside this
// process: QR pairing (rendered in the module), send and receive —
// auth state persists under data/wa_baileys, a fresh directory; the
// legacy linked-device data is never read or written.
//
// No browser, no puppeteer, no webhook: events surface through the
// onState / onMessage / onStatus subscriptions (routes persist them
// into the shared log and push them to the UI over SSE).
// States: stopped | connecting | qr | connected | error
//
// NOTE: Baileys is an unofficial client — bulk/marketing sends risk
// WhatsApp restrictions (same category Evolution API operates in).
// The official Cloud API and the WhatsApp Web launcher stay available.
const path = require('path');
const logger = require('./logger');

const AUTH_DIR = path.join(__dirname, '..', '..', 'data', 'wa_baileys');
const RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECTS = 20;

const S = {
  state: 'stopped',
  message: '',
  qr: '',
  since: Date.now(),
  reconnects: 0,
  sock: null,
  starting: false,
  stopping: false,
  stateSubs: new Set(),
  msgSubs: new Set(),
  statusSubs: new Set()
};

function status() {
  return { state: S.state, message: S.message, qr: S.qr, since: S.since, reconnects: S.reconnects };
}

function _setState(next, message) {
  if (S.state === next && (message === undefined || message === S.message)) return;
  S.state = next;
  if (message !== undefined) S.message = message;
  S.since = Date.now();
  const snap = status();
  for (const cb of S.stateSubs) { try { cb(snap); } catch (_) {} }
}

function onState(cb) { S.stateSubs.add(cb); return () => S.stateSubs.delete(cb); }
function onMessage(cb) { S.msgSubs.add(cb); return () => S.msgSubs.delete(cb); }
function onStatus(cb) { S.statusSubs.add(cb); return () => S.statusSubs.delete(cb); }

// 01… → 201… (the same rule as the WhatsApp Web launcher).
function normalizePhone(phone) {
  const num = String(phone || '').replace(/[^0-9]/g, '');
  if (!num) return '';
  return num.startsWith('01') ? '2' + num : num;
}

function extractText(message) {
  if (!message) return '';
  return message.conversation
    || (message.extendedTextMessage && message.extendedTextMessage.text)
    || (message.imageMessage && message.imageMessage.caption)
    || (message.videoMessage && message.videoMessage.caption)
    || (message.buttonsResponseMessage && message.buttonsResponseMessage.selectedDisplayText)
    || (message.listResponseMessage && message.listResponseMessage.title)
    || '';
}

// Baileys WAMessageStatus → log status names.
const STATUS_NAMES = { 0: 'failed', 1: 'pending', 2: 'sent', 3: 'delivered', 4: 'read', 5: 'read' };

async function _qrDataUrl(qr) {
  const mod = await import('qrcode');
  const toDataURL = mod.toDataURL || (mod.default && mod.default.toDataURL);
  return toDataURL(qr);
}

async function start() {
  if (S.starting) return status();
  // A live socket (waiting for QR or connected) — nothing to do.
  if (S.sock && S.state !== 'error' && S.state !== 'stopped') return status();
  S.starting = true;
  S.stopping = false;
  try {
    const baileys = await import('baileys');
    const makeWASocket = baileys.makeWASocket
      || (baileys.default && baileys.default.makeWASocket)
      || baileys.default;
    const useMultiFileAuthState = baileys.useMultiFileAuthState
      || (baileys.default && baileys.default.useMultiFileAuthState);
    const DisconnectReason = baileys.DisconnectReason
      || (baileys.default && baileys.default.DisconnectReason) || {};

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const sock = makeWASocket({ auth: state, printQRInTerminal: false });
    S.sock = sock;
    _setState('connecting');

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      if (S.sock !== sock) return;
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        try {
          S.qr = await _qrDataUrl(qr);
          _setState('qr');
        } catch (e) { logger.error('wa-local.qr.failed', e.message); }
      }
      if (connection === 'open') {
        S.reconnects = 0;
        S.qr = '';
        logger.info('wa-local.connected');
        _setState('connected', '');
      } else if (connection === 'close') {
        S.sock = null;
        const err = lastDisconnect && lastDisconnect.error;
        const code = err ? ((err.output && err.output.statusCode) || err.statusCode || 0) : 0;
        if (S.stopping || code === DisconnectReason.loggedOut) {
          _setState('stopped', '');
        } else if (S.reconnects < MAX_RECONNECTS) {
          S.reconnects++;
          _setState('connecting', 'reconnect #' + S.reconnects);
          setTimeout(() => { start().catch(() => {}); }, RECONNECT_DELAY_MS);
        } else {
          _setState('error', 'reconnect limit reached');
        }
      }
    });

    sock.ev.on('messages.upsert', (upsert) => {
      if (!upsert || upsert.type !== 'notify') return;
      for (const m of upsert.messages || []) {
        if (!m || !m.key || m.key.fromMe) continue;
        const text = extractText(m.message);
        if (!text) continue;
        const from = String(m.key.remoteJid || '').split('@')[0].split(':')[0];
        const ts = m.messageTimestamp
          ? new Date(Number(m.messageTimestamp) * 1000).toISOString()
          : new Date().toISOString();
        const ev = { waId: m.key.id || '', from, text, timestamp: ts };
        for (const cb of S.msgSubs) { try { cb(ev); } catch (_) {} }
      }
    });

    sock.ev.on('messages.update', (updates) => {
      for (const u of updates || []) {
        const st = u.update && STATUS_NAMES[u.update.status];
        if (!st || !u.key) continue;
        const ev = { waId: u.key.id, status: st };
        for (const cb of S.statusSubs) { try { cb(ev); } catch (_) {} }
      }
    });

    return status();
  } catch (e) {
    logger.error('wa-local.start.failed', e.message);
    S.sock = null;
    _setState('error', e.message);
    throw e;
  } finally {
    S.starting = false;
  }
}

function stop() {
  S.stopping = true;
  const sock = S.sock;
  S.sock = null;
  S.qr = '';
  S.reconnects = 0;
  try {
    if (sock) {
      if (sock.ev && typeof sock.ev.removeAllListeners === 'function') sock.ev.removeAllListeners();
      if (typeof sock.end === 'function') sock.end(undefined);
    }
  } catch (_) {}
  try { if (sock && sock.ws) sock.ws.close(); } catch (_) {}
  _setState('stopped', '');
}

async function sendText(phone, text) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const num = normalizePhone(phone);
  if (!num) throw new Error('A valid phone number is required');
  const res = await S.sock.sendMessage(num + '@s.whatsapp.net', { text: String(text || '') });
  return { waMessageId: (res && res.key && res.key.id) || '' };
}

module.exports = { start, stop, status, sendText, normalizePhone, extractText, onState, onMessage, onStatus };
