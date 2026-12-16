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
const fs = require('fs');
const path = require('path');
const os = require('os');
const logger = require('./logger');
const db = require('./db');
// Durable LID → phone mapping this system already maintains for the
// official Cloud API pipeline; the local engine reads and extends it.
const lidMap = require('./lid-map');
const mediaAuth = require('./media-auth');

// Where the engine keeps its linked-device session. Tests spawn the
// real server (tests/helpers/server.js) and autoStart() runs 2s after
// boot: pointed at the production dir it would open a SECOND Baileys
// connection with the live session's creds and write the production
// inbox.json from a throwaway process. The harness overrides this with
// WA_AUTH_DIR (no creds there → autoStart bails before start), so the
// session and the store are never touched by a test run. Production
// sets no WA_AUTH_DIR → the default below is exactly what shipped.
const AUTH_DIR = process.env.WA_AUTH_DIR
  ? path.resolve(process.env.WA_AUTH_DIR)
  : path.join(__dirname, '..', '..', 'data', 'wa_baileys');
const RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECTS = 20;
// A conversation waits for its picture before answering, so both halves
// of the lookup are bounded: the socket query (Baileys otherwise holds
// the default 60s) and the download (which has no timeout at all).
const AVATAR_QUERY_TIMEOUT_MS = 8000;
// A failed lookup expires in minutes — a single network hiccup must not
// hide pictures for the whole picture TTL.
const AVATAR_ERR_TTL_MS = 5 * 60 * 1000;
// The scheduled reconnect, kept in a handle so stop() can cancel it.
let reconnectTimer = null;

const S = {
  state: 'stopped',
  message: '',
  qr: '',
  since: Date.now(),
  reconnects: 0,
  sock: null,
  starting: false,
  stopping: false,
  backfilling: false,
  stateSubs: new Set(),
  msgSubs: new Set(),
  statusSubs: new Set(),
  chatSubs: new Set()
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
    || (message.documentMessage && message.documentMessage.caption)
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

// ── Thread store ────────────────────────────────────────────────
// The inbox reads from here: chats (name + preview + avatar) and one
// thread at a time. WhatsApp seeds it through `messaging-history.set`
// on a *fresh link only* — it never re-sends history to a device it
// already knows — so the store is mirrored to data/wa_baileys/inbox.json
// (debounced) and reloaded on boot: a restart must not empty the list.
const T = { chats: new Map(), contacts: new Map(), threads: new Map(), avatars: new Map() };
const AVATAR_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_THREAD_MSGS = 500;
// The list has to fit the real chat list *and* every customer in the
// system — capping it at 100 pushed all 73 ERP contacts off screen.
const MAX_CHATS = 300;
const AVATAR_FETCH_LIMIT = 40;
const avPending = new Map();
// phone digits → contact jid (contacts are keyed by `id`, which may be a
// LID; chats may be keyed the other way round).
const contactByPhone = new Map();

// Persistence — bounded on purpose: the newest chats only, and only the
// newest messages of each, so the file can never grow without limit.
const INBOX_FILE = path.join(AUTH_DIR, 'inbox.json');
const MAX_PERSIST_CHATS = 200;
const MAX_PERSIST_MSGS = 200;
const SAVE_DEBOUNCE_MS = 1000;
let inboxSaveTimer = null;

function snapshotInbox() {
  const recent = [...T.chats.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, MAX_PERSIST_CHATS);
  const threads = [];
  for (const c of recent) {
    const t = T.threads.get(c.jid);
    if (!t || !t.size) continue;
    const msgs = [...t.values()].sort((a, b) => a.ts - b.ts).slice(-MAX_PERSIST_MSGS);
    if (msgs.length) threads.push({ jid: c.jid, msgs });
  }
  return {
    v: 1,
    savedAt: Date.now(),
    chats: recent.map((c) => ({ jid: c.jid, pnJid: c.pnJid || '', name: c.name || '', ts: c.ts || 0, last: c.last || null, unread: c.unread || 0 })),
    contacts: [...T.contacts.entries()].map(([jid, c]) => ({
      jid,
      lid: c.lid || '',
      phone: c.phone || '',
      name: c.name || '',
      notify: c.notify || '',
      verifiedName: c.verifiedName || ''
    })),
    threads
  };
}

// Write now — used on shutdown so nothing inside the debounce window is lost.
function flushInbox() {
  if (inboxSaveTimer) { clearTimeout(inboxSaveTimer); inboxSaveTimer = null; }
  try {
    if (!fs.existsSync(AUTH_DIR)) fs.mkdirSync(AUTH_DIR, { recursive: true });
    const tmp = INBOX_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(snapshotInbox()));
    fs.renameSync(tmp, INBOX_FILE);
  } catch (e) {
    logger.warn('wa-local.inbox.save.failed', e.message);
  }
}

// Debounced: a full history sync mutates thousands of times a second.
function saveInbox() {
  if (inboxSaveTimer) return;
  inboxSaveTimer = setTimeout(() => { inboxSaveTimer = null; flushInbox(); }, SAVE_DEBOUNCE_MS);
  if (inboxSaveTimer.unref) inboxSaveTimer.unref();
}

function loadInbox() {
  try {
    if (!fs.existsSync(INBOX_FILE)) return;
    const d = JSON.parse(fs.readFileSync(INBOX_FILE, 'utf8'));
    for (const c of d.chats || []) {
      if (c && c.jid && !T.chats.has(c.jid)) {
        T.chats.set(c.jid, { jid: c.jid, pnJid: c.pnJid || '', name: c.name || '', ts: c.ts || 0, last: c.last || null, unread: c.unread || 0 });
      }
    }
    for (const c of d.contacts || []) {
      if (!c || !c.jid || T.contacts.has(c.jid)) continue;
      const phone = c.phone || (/@s\.whatsapp\.net$/.test(c.jid) ? phoneFromJid(c.jid) : '');
      T.contacts.set(c.jid, {
        lid: c.lid || '',
        phone,
        name: c.name || '',
        notify: c.notify || '',
        verifiedName: c.verifiedName || ''
      });
      if (phone) contactByPhone.set(phone, c.jid);
    }
    for (const th of d.threads || []) {
      if (!th || !th.jid || T.threads.has(th.jid)) continue;
      const m = new Map();
      for (const r of th.msgs || []) if (r && r.id) m.set(r.id, r);
      if (m.size) T.threads.set(th.jid, m);
    }
    if (T.chats.size) logger.info('wa-local.inbox.restored', { chats: T.chats.size, threads: T.threads.size });
  } catch (e) {
    logger.warn('wa-local.inbox.load.failed', e.message);
    // Never let the first save replace a file we could not read: move it
    // aside so the bytes survive, then start from an empty store.
    try {
      if (fs.existsSync(INBOX_FILE)) fs.renameSync(INBOX_FILE, INBOX_FILE + '.corrupt');
    } catch (_) {}
  }
}
loadInbox();
// A server restart must not drop the last second of chat updates.
process.on('exit', () => { if (inboxSaveTimer) flushInbox(); });

function isGroupJid(jid) {
  return /@(g\.us|broadcast|newsletter)$/.test(String(jid || ''));
}

function num(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (v && typeof v.toNumber === 'function') { const n = v.toNumber(); if (isFinite(n)) return n; }
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function secs(v) {
  let t = num(v);
  if (t <= 0) return 0;
  if (t > 1e12) t = Math.floor(t / 1000);
  return Math.floor(t);
}

function phoneFromJid(jid) {
  return String(jid || '').split('@')[0].split(':')[0];
}

// WhatsApp keys DM chats by an internal LID serial (…@lid) instead of
// the real number. The durable lid map this system already keeps turns
// it back into a phone jid, so the name, the picture and the system's
// own customer record all still line up.
function phoneJidOf(jid) {
  const s = String(jid || '');
  if (/@s\.whatsapp\.net$/.test(s)) return s;
  const digits = phoneFromJid(s);
  if (!lidMap.isLidDigits(digits)) return '';
  const phone = lidMap.get(digits);
  return phone ? phone + '@s.whatsapp.net' : '';
}

// What to show under a name: the real number, or '' when the LID is
// still unknown — a serial is not something to display to a human.
function displayPhone(jid) {
  const s = String(jid || '');
  const raw = /@s\.whatsapp\.net$/.test(s) ? phoneFromJid(s) : phoneFromJid(phoneJidOf(s));
  // "0@s.whatsapp.net" is the official WhatsApp account, not a number.
  return raw && raw.length >= 7 ? raw : '';
}

// Name priority: name you saved > chat name (or group subject) > their
// WhatsApp display name (push name) > formatted phone number.
function pickName(contact, chat, jid) {
  if (contact && contact.name) return String(contact.name);
  if (chat && chat.name) return String(chat.name);
  if (contact && contact.notify) return String(contact.notify);
  const id = phoneFromJid(jid);
  return id ? '+' + id : '';
}

function isLidJid(jid) {
  return /@lid$/.test(String(jid || ''));
}

// Name for a chat row: saved name > chat name > push name > customer in
// the system > real number. A LID serial is never shown to a human.
function resolveName(contact, chat, jid, people) {
  let name = pickName(contact, chat, jid);
  // The chat's own pnJid is persisted, so a customer name still resolves
  // right after a restart — before the live LID map has hydrated.
  const pnJid = (chat && chat.pnJid) || '';
  const phoneJid = phoneJidOf(jid) || pnJid || jid;
  if (/^\+\d+$/.test(name)) {
    const p = (people || customerContacts()).get(phoneJid);
    if (p && p.name) name = p.name;
  }
  if (isLidJid(jid) && /^\+\d+$/.test(name)) {
    const phone = displayPhone(jid) || displayPhone(pnJid);
    name = phone ? '+' + phone : ((contact && (contact.notify || contact.name)) || '');
  }
  return name;
}

// Media-only messages carry no text — show an emoji placeholder.
function mediaLabel(message) {
  if (!message) return '';
  if (message.imageMessage) return '📷';
  if (message.videoMessage) return '🎥';
  if (message.audioMessage) return '🎤';
  if (message.stickerMessage) return '🏷️';
  if (message.documentMessage) return '📄';
  return '';
}

function previewOf(rec) {
  return String((rec && (rec.text || rec.label)) || '');
}

// Baileys keys a contact by `id` (which may be the LID) and carries the
// real number separately in `phoneNumber` — reading only `.jid` dropped
// every one of them, which is why the synced list showed raw serials.
function upsertContact(c) {
  const jid = (c && (c.jid || c.id)) || '';
  if (!jid) return;
  const prev = T.contacts.get(jid) || {};
  const rec = {
    jid,
    lid: c.lid || prev.lid || '',
    phone: phoneFromJid(c.phoneNumber || prev.phone || '') || '',
    name: c.name || prev.name || '',
    notify: c.notify || prev.notify || '',
    verifiedName: c.verifiedName || prev.verifiedName || ''
  };
  if (!rec.phone && /@s\.whatsapp\.net$/.test(jid)) rec.phone = phoneFromJid(jid);
  T.contacts.set(jid, rec);
  if (rec.phone) contactByPhone.set(rec.phone, jid);
  // A contact that states its own LID/phone pair is the strongest
  // evidence there is — grow the durable map with it.
  if (rec.lid && rec.phone) lidMap.set(phoneFromJid(rec.lid), rec.phone);
  saveInbox();
}

// Learn LID → phone from whatever WhatsApp tells us: the history payload
// and the live `lid-mapping.update` stream both carry the pairs.
function ingestLidMappings(list) {
  let n = 0;
  for (const m of list || []) {
    if (!m || !m.lid || !m.pn) continue;
    if (lidMap.set(phoneFromJid(m.lid), phoneFromJid(m.pn))) n++;
  }
  return n;
}

// Baileys keeps LID → phone in its own key store (fed by the history
// sync's lidPnMappings). Copy the pairs we are missing into the durable
// map — a local read, no network, no re-sync — then refresh the list.
async function hydrateLidMap() {
  const sock = S.sock;
  const lm = sock && sock.signalRepository && sock.signalRepository.lidMapping;
  if (!lm || typeof lm.getPNsForLIDs !== 'function') return 0;
  const lids = [];
  for (const jid of T.chats.keys()) {
    if (!isLidJid(jid)) continue;
    const digits = phoneFromJid(jid);
    if (!digits || lidMap.get(digits)) continue;
    lids.push(jid);
  }
  if (!lids.length) return 0;
  let n = 0;
  for (let i = 0; i < lids.length; i += 50) {
    try {
      const pairs = await lm.getPNsForLIDs(lids.slice(i, i + 50));
      for (const p of pairs || []) {
        if (!p || !p.lid || !p.pn) continue;
        if (lidMap.set(phoneFromJid(p.lid), phoneFromJid(p.pn))) n++;
      }
    } catch (e) {
      logger.warn('wa-local.lid.hydrate.batch', e.message);
    }
  }
  if (n) {
    logger.info('wa-local.lid.hydrated', { added: n, unresolved: lids.length - n });
    emitChat({ refresh: true });
  }
  return n;
}

// Contact record behind a chat, whichever way round they are keyed.
function contactFor(jid) {
  const s = String(jid || '');
  if (!s) return null;
  const direct = T.contacts.get(s);
  if (direct) return direct;
  const viaPhone = T.contacts.get(phoneJidOf(s));
  if (viaPhone) return viaPhone;
  const byPhone = contactByPhone.get(phoneFromJid(s));
  return (byPhone && T.contacts.get(byPhone)) || null;
}

function upsertChat(c) {
  if (!c || !c.id) return;
  const prev = T.chats.get(c.id) || {};
  T.chats.set(c.id, {
    jid: c.id,
    // WhatsApp often states the real number right on the chat record.
    pnJid: c.pnJid || prev.pnJid || '',
    name: c.name || prev.name || '',
    ts: Math.max(secs(c.conversationTimestamp), prev.ts || 0),
    last: prev.last || null,
    // Honor WhatsApp's own count when it is present: reading or
    // replying in the phone app syncs unreadCount 0, and that must
    // clear our badge too (the old code kept prev.unread forever).
    // An update without a count (name change etc.) keeps the old one.
    unread: (typeof c.unreadCount === 'number') ? c.unreadCount : (prev.unread || 0)
  });
  if (c.pnJid && isLidJid(c.id)) lidMap.set(phoneFromJid(c.id), phoneFromJid(c.pnJid));
  saveInbox();
}

// The protobuf ref behind a photo, voice note, video, sticker or
// document: the bytes live on WhatsApp's CDN until fetchMedia pulls
// them for the first viewer. Only the fields the download needs are
// kept — and the binary ones travel base64, because inbox.json is
// JSON: a restart would otherwise hand plain objects to the decryptor.
// The jpegThumbnail (a base64 blob the UI never shows) never enters
// the store, and no local url exists before the bytes are pulled.
function mediaOf(message) {
  if (!message) return null;
  const kinds = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['stickerMessage', 'sticker'],
    ['documentMessage', 'document']
  ];
  for (const [pb, kind] of kinds) {
    const mm = message[pb];
    if (!mm) continue;
    const b64 = (v) => (v ? Buffer.from(v).toString('base64') : '');
    return {
      pb,
      kind,
      mime: String(mm.mimetype || ''),
      w: mm.width || 0,
      h: mm.height || 0,
      name: mm.fileName ? String(mm.fileName) : '',
      ref: {
        mediaKey: b64(mm.mediaKey),
        fileSha256: b64(mm.fileSha256),
        fileEncSha256: b64(mm.fileEncSha256),
        directPath: String(mm.directPath || ''),
        url: String(mm.url || ''),
        mimetype: String(mm.mimetype || '')
      }
    };
  }
  return null;
}

// A reply's quoted original lives in the actual message subtype's
// contextInfo. Keep only the id and a one-line preview — the UI already
// knows how to render rec.replyTo, and no raw protobuf leaves the store.
function replyOf(message) {
  const kinds = ['extendedTextMessage', 'imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];
  for (const kind of kinds) {
    const ci = message && message[kind] && message[kind].contextInfo;
    if (!ci || !ci.stanzaId) continue;
    const text = extractText(ci.quotedMessage) || mediaLabel(ci.quotedMessage) || '';
    return { id: String(ci.stanzaId), text: String(text) };
  }
  return null;
}

// Store one message in its thread (deduped by id) and refresh the chat
// preview. Returns the stored record, or null when there is nothing to
// show (protocol-only messages, status broadcasts, duplicates).
function addThreadMessage(m) {
  if (!m || !m.key || !m.key.remoteJid) return null;
  const jid = m.key.remoteJid;
  if (/@(broadcast|status)$/.test(jid)) return null;
  // Every message a person sends carries their own display name. A
  // re-link never re-sends the contact list, so this is the only place
  // most names in the list can come from — recorded as a contact, and
  // never overwriting a name saved in WhatsApp. Inside a group the
  // remote jid is the group itself, so the name belongs to whoever
  // actually sent it.
  if (!m.key.fromMe && m.pushName) {
    const sender = (isGroupJid(jid) && m.key.participant) || jid;
    upsertContact({ id: sender, notify: String(m.pushName) });
  }
  const text = extractText(m.message);
  const label = mediaLabel(m.message);
  const media = mediaOf(m.message);
  if (!text && !label) return null;
  const id = m.key.id || '';
  let t = T.threads.get(jid);
  if (!t) { t = new Map(); T.threads.set(jid, t); }
  if (id && t.has(id)) return null;
  const rec = {
    id: id || 'x' + Date.now() + Math.random().toString(36).slice(2, 7),
    fromMe: !!m.key.fromMe,
    text: String(text || ''),
    label: String(label || ''),
    ts: secs(m.messageTimestamp) || Math.floor(Date.now() / 1000),
    status: m.key.fromMe ? 'sent' : 'received'
  };
  if (media) rec.media = media;
  const replyTo = replyOf(m.message);
  if (replyTo) rec.replyTo = replyTo;
  t.set(rec.id, rec);
  if (t.size > MAX_THREAD_MSGS + 100) {
    const oldest = [...t.values()].sort((a, b) => a.ts - b.ts).slice(0, t.size - MAX_THREAD_MSGS);
    for (const o of oldest) t.delete(o.id);
  }
  let chat = T.chats.get(jid);
  if (!chat) { chat = { jid, name: '', ts: 0, last: null, unread: 0 }; T.chats.set(jid, chat); }
  if (!chat.last || rec.ts >= chat.last.ts) { chat.last = rec; chat.ts = rec.ts; }
  // Anything sent from this account — from the ERP or echoed by the
  // phone — answers the conversation, so there is nothing left unread
  // for us. Keeping this in the one storage path covers text, media,
  // voice and forwards without per-send badges going stale.
  if (rec.fromMe) chat.unread = 0;
  saveInbox();
  return rec;
}

// One stored message, from the key WhatsApp hands back.
function messageRec(key) {
  const t = key && key.remoteJid && T.threads.get(key.remoteJid);
  return (t && key.id && t.get(key.id)) || null;
}

// "Delete for everyone" and delete-for-me both land here: drop the
// message, and when it was the last one move the chat's preview back to
// whatever is left instead of keeping a message that no longer exists.
function removeMessage(key) {
  const rec = messageRec(key);
  if (!rec) return false;
  const t = T.threads.get(key.remoteJid);
  if (t) t.delete(rec.id);
  const chat = T.chats.get(key.remoteJid);
  if (chat && chat.last && chat.last.id === rec.id) {
    const rest = t ? [...t.values()].sort((a, b) => a.ts - b.ts) : [];
    chat.last = rest.length ? rest[rest.length - 1] : null;
  }
  saveInbox();
  return true;
}

// An edit keeps the message id and replaces its text — the open thread
// repaints, the list preview follows the refreshed chat.
function editMessage(key, text) {
  const rec = messageRec(key);
  if (!rec) return false;
  rec.text = String(text || '');
  const chat = T.chats.get(key.remoteJid);
  if (chat && chat.last && chat.last.id === rec.id) chat.last = rec;
  saveInbox();
  return true;
}

// One more message the user has not seen yet. Only live arrivals get
// here — history syncs, re-delivered duplicates and your own sends
// never count, or the badge would cry wolf on every restart.
function bumpUnread(jid) {
  const chat = T.chats.get(String(jid || ''));
  if (!chat) return 0;
  chat.unread = (chat.unread || 0) + 1;
  saveInbox();
  return chat.unread;
}

// The conversation is on screen: it counts as read. The cleared count
// goes out over the stream so the list drops its pill without a reload.
function markRead(jid) {
  const s = String(jid || '');
  const chat = s && (T.chats.get(s) || T.chats.get(phoneJidOf(s) || ''));
  if (!chat) return null;
  if (chat.unread) { chat.unread = 0; saveInbox(); }
  emitChat(chatEvent(chat.jid, chat.last));
  return chat;
}

// The ✓✓ button above the list — read everything in one call.
function markAllRead() {
  let n = 0;
  for (const chat of T.chats.values()) {
    if (chat.unread) { chat.unread = 0; n++; }
  }
  if (n) saveInbox();
  emitChat({ refresh: true });
  return n;
}

function chatEvent(jid, rec) {
  const s = String(jid || '');
  const phoneJid = phoneJidOf(s) || s;
  const chat = T.chats.get(s) || T.chats.get(phoneJid);
  const contact = contactFor(s);
  const name = resolveName(contact, chat, s);
  const ev = {
    jid: s,
    // The same conversation under its other key form, so the list can
    // match a LID row when the event arrives as a phone jid (or reverse).
    alt: phoneJid !== s ? phoneJid : '',
    name,
    phone: displayPhone(s),
    preview: previewOf(rec),
    ts: (rec && rec.ts) || (chat && chat.ts) || 0,
    // Every chat event carries the fresh count so the badges follow
    // the stream instead of waiting for a reload.
    unread: (chat && chat.unread) || 0,
    // …and the labels, so a tagging done elsewhere lands in the list.
    labels: getLabels(s)
  };
  if (rec) ev.msg = publicMsg(rec);
  return ev;
}

function emitChat(ev) {
  for (const cb of S.chatSubs) { try { cb(ev); } catch (_) {} }
}

function onChat(cb) { S.chatSubs.add(cb); return () => S.chatSubs.delete(cb); }

// A cached picture (or a cached "this one has no picture") is good only
// for as long as its own TTL says.
function avatarFresh(hit) {
  return !!(hit && hit.at && Date.now() - hit.at < (hit.ttl || AVATAR_TTL_MS));
}

// Avatar → data URL, cached (6h) with in-flight dedupe. Privacy-hidden
// or missing pictures are negatively cached so we never hammer the WS.
async function avatarFor(jid) {
  const hit = T.avatars.get(jid);
  if (avatarFresh(hit)) return hit.data || null;
  if (avPending.has(jid)) return avPending.get(jid);
  const p = (async () => {
    try {
      if (!S.sock || S.state !== 'connected') return (hit && hit.data) || null;
      const url = await S.sock.profilePictureUrl(jid, 'preview', AVATAR_QUERY_TIMEOUT_MS);
      if (!url) { T.avatars.set(jid, { data: null, at: Date.now() }); return null; }
      const res = await fetch(url, { signal: AbortSignal.timeout(AVATAR_QUERY_TIMEOUT_MS) });
      if (!res.ok) throw new Error('avatar http ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = (res.headers.get('content-type') || '').split(';')[0];
      const mime = /^image\//.test(ct) ? ct : 'image/jpeg';
      const data = 'data:' + mime + ';base64,' + buf.toString('base64');
      T.avatars.set(jid, { data, at: Date.now() });
      return data;
    } catch (e) {
      // Timeout / network: keep any picture we already had and retry soon.
      T.avatars.set(jid, { data: (hit && hit.data) || null, at: Date.now(), ttl: AVATAR_ERR_TTL_MS });
      return (hit && hit.data) || null;
    } finally {
      avPending.delete(jid);
    }
  })();
  avPending.set(jid, p);
  return p;
}

// Cached avatar without hitting the socket — the list must paint fast.
function cachedAvatar(jid) {
  const hit = T.avatars.get(jid);
  if (avatarFresh(hit)) return { done: true, data: hit.data || null };
  return { done: false, data: null };
}

// ── System customers → inbox rows ───────────────────────────────────
// WhatsApp only pushes history to a *newly linked* device, so the
// conversation list is also seeded from the customers already stored in
// the system: open a chat with anyone and the name you have for them is
// there from the first paint. Read-only — nothing here writes back.
function normalizeJid(phone) {
  const n = normalizePhone(phone);
  if (!n || n.length < 11) return '';
  return n + '@s.whatsapp.net';
}

function customerContacts() {
  const out = new Map();
  let rows = [];
  try { rows = db.collection('customers') || []; } catch (_) { return out; }
  for (const r of rows) {
    if (!r) continue;
    const jid = normalizeJid(r.phone || r.whatsapp || r.mobile);
    const name = String(r.name || '').trim();
    // Nameless rows would just render as "+2010…" noise in the list.
    if (!jid || !name || out.has(jid)) continue;
    out.set(jid, { jid, name });
  }
  return out;
}

// Chat list for the inbox: newest first. Avatars already in the cache are
// returned inline; the missing ones hydrate in the background and arrive
// over the `chat` stream as an `avatars` patch — no polling, no slow first
// paint waiting on 40 profile-picture roundtrips.
async function getChats() {
  const people = customerContacts();
  const list = [];
  const seen = new Set();
  for (const chat of T.chats.values()) {
    // Your own Status is not a conversation you can reply to.
    if (chat.jid === 'status@broadcast') continue;
    // A LID chat is the same person as the phone jid WhatsApp also knows.
    const jid = chat.jid;
    const phoneJid = phoneJidOf(jid) || jid;
    if (seen.has(jid) || seen.has(phoneJid)) continue;
    const contact = contactFor(jid);
    const last = chat.last;
    const cached = cachedAvatar(phoneJid);
    const name = resolveName(contact, chat, jid, people);
    seen.add(jid);
    seen.add(phoneJid);
    list.push({
      jid,
      name,
      isGroup: isGroupJid(jid),
      ts: Math.max(chat.ts || 0, last ? last.ts : 0),
      preview: previewOf(last),
      avatar: cached.done ? cached.data : null,
      unread: chat.unread || 0,
      pinned: isPinned(jid),
      labels: getLabels(jid),
      // Real number when we know it — serials are not for humans.
      phone: displayPhone(jid) || displayPhone(chat.pnJid)
    });
  }
  // Customers you can start a chat with even before any message exists.
  for (const p of people.values()) {
    if (seen.has(p.jid)) continue;
    const cached = cachedAvatar(p.jid);
    list.push({
      jid: p.jid,
      name: p.name,
      isGroup: false,
      ts: 0,
      preview: '',
      avatar: cached.done ? cached.data : null,
      unread: 0,
      pinned: isPinned(p.jid),
      labels: getLabels(p.jid),
      phone: phoneFromJid(p.jid),
      source: 'contacts'
    });
    seen.add(p.jid);
  }
  // Pinned chats first (newest inside each group), like WhatsApp Web.
  list.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.ts - a.ts) || String(a.name).localeCompare(String(b.name)));
  const top = list.slice(0, MAX_CHATS);
  const missing = top.filter((row) => !cachedAvatar(row.phone ? row.phone + '@s.whatsapp.net' : row.jid).done);
  if (missing.length) {
    // Fetch in waves so 80 customers never hit WhatsApp at once; each
    // wave pushes its pictures over the stream as soon as they exist.
    (async () => {
      for (let i = 0; i < missing.length; i += AVATAR_FETCH_LIMIT) {
        const wave = missing.slice(i, i + AVATAR_FETCH_LIMIT);
        await Promise.all(wave.map(async (row) => {
          row.avatar = await avatarFor(row.phone ? row.phone + '@s.whatsapp.net' : row.jid);
        }));
        emitChat({ avatars: wave.map((row) => ({ jid: row.jid, avatar: row.avatar })) });
      }
    })().catch(() => {});
  }
  return top;
}

// Resolved identity of one thread (used by /thread so a chat opened by
// number still shows a real name and picture as soon as they exist).
async function getChatInfo(jid) {
  const j = String(jid || '');
  const phoneJid = phoneJidOf(j) || j;
  const chat = T.chats.get(j) || T.chats.get(phoneJid);
  const contact = contactFor(j) || contactFor((chat && chat.pnJid) || '');
  const name = resolveName(contact, chat, j, customerContacts());
  // Best-effort "about" (the person's WhatsApp status line): a slow or
  // unsupported lookup must never block the profile panel.
  let about = '';
  if (S.sock && S.state === 'connected' && typeof S.sock.fetchStatus === 'function') {
    try {
      const st = await Promise.race([
        S.sock.fetchStatus(phoneJid),
        new Promise((r) => setTimeout(() => r(null), 5000))
      ]);
      if (st && st.status) about = String(st.status);
    } catch (_) { about = ''; }
  }
  return {
    jid: j,
    name,
    isGroup: isGroupJid(j),
    phone: displayPhone(j) || displayPhone((chat && chat.pnJid) || ''),
    avatar: await avatarFor(phoneJid),
    about
  };
}

// ── Search across chats (name/number) AND message text ─────────────
function searchChats(q) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return { chats: [], messages: [] };
  const digits = query.replace(/\D/g, '');
  const people = customerContacts();
  const chats = [];
  for (const chat of T.chats.values()) {
    if (chat.jid === 'status@broadcast') continue;
    const contact = contactFor(chat.jid);
    const name = String(resolveName(contact, chat, chat.jid, people) || '').toLowerCase();
    const phone = String(displayPhone(chat.jid) || displayPhone(chat.pnJid) || chat.jid.split('@')[0]);
    // A chat is findable by its LABELS too — that is the point of
    // tagging them: type "vip" and every VIP conversation is there.
    const labels = getLabels(chat.jid);
    if (name.includes(query) || (digits && phone.includes(digits)) || chat.jid.toLowerCase().includes(query)
      || labels.some((l) => String(l).toLowerCase().includes(query))) {
      chats.push({
        jid: chat.jid,
        name: resolveName(contact, chat, chat.jid, people),
        phone,
        labels,
        preview: previewOf(chat.last),
        ts: Math.max(chat.ts || 0, chat.last ? chat.last.ts : 0)
      });
    }
    if (chats.length >= 8) break;
  }
  const messages = [];
  for (const [jid, msgs] of T.threads.entries()) {
    // Each thread is a Map(messageId → message), NOT an array:
    // iterating the Map itself yields [id, msg] pairs with no .text.
    const list = msgs && typeof msgs.values === 'function' ? [...msgs.values()] : (Array.isArray(msgs) ? msgs : []);
    for (const m of list) {
      const text = String(m.text || m.label || '');
      if (!text || !text.toLowerCase().includes(query)) continue;
      const at = text.toLowerCase().indexOf(query);
      const contact = contactFor(jid);
      messages.push({
        jid,
        id: m.id,
        ts: m.ts || 0,
        fromMe: !!m.fromMe,
        name: resolveName(contact, T.chats.get(jid), jid, people),
        snippet: (at > 30 ? '…' : '') + text.slice(Math.max(0, at - 30), at + query.length + 40)
      });
      if (messages.length >= 20) break;
    }
    if (messages.length >= 20) break;
  }
  messages.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return { chats, messages };
}

// ── Pinned chats: a user preference stored next to the rest of the DB ──
function pinsGet() {
  const p = db.collection('wa_pins');
  return Array.isArray(p) ? p : [];
}
async function setPin(jid, pinned) {
  const j = String(jid || '');
  if (!j) throw new Error('jid is required');
  const pins = new Set(pinsGet());
  if (pinned) pins.add(j); else pins.delete(j);
  await db.setCollection('wa_pins', [...pins]);
  emitChat({ refresh: true });
  return { jid: j, pinned: !!pinned };
}
function isPinned(jid) { return pinsGet().includes(jid); }

// ── Reactions: an emoji on a message, like WhatsApp ─────────────────
// OUR reaction rides in `myReaction` (the echo comes back with fromMe,
// so it is unmistakably ours), other people's land in `reactions` as
// emoji → count. Reacting sends the real protocol reaction, so the
// phone shows it too — and a reaction is never a thread message.
async function react(jid, id, emoji) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const j = String(jid || '');
  const t = T.threads.get(j);
  const rec = t && t.get(String(id || ''));
  if (!rec) throw new Error('Message not found');
  const text = String(emoji || '').slice(0, 8); // one emoji, never a payload
  await S.sock.sendMessage(j, { react: { text, key: { remoteJid: j, id: rec.id, fromMe: !!rec.fromMe } } });
  if (text) rec.myReaction = text; else delete rec.myReaction;
  saveInbox();
  emitChat({ jid: j, react: { id: rec.id, reactions: rec.reactions || {}, myReaction: rec.myReaction || '' } });
  return { id: rec.id, reactions: rec.reactions || {}, myReaction: rec.myReaction || '' };
}

// A reaction (ours echoed, or someone else's) arrives as a
// reactionMessage — handled BEFORE addThreadMessage, which would drop
// it for having no text of its own.
function applyReaction(m) {
  const rm = m && m.message && m.message.reactionMessage;
  if (!rm || !rm.key || !m.key || !m.key.remoteJid) return false;
  const t = T.threads.get(m.key.remoteJid);
  const rec = t && t.get(rm.key.id);
  if (!rec) return false;
  const text = String(rm.text || '');
  if (m.key.fromMe) {
    // Our own reaction echoed back by WhatsApp — the authority on ours.
    if (text) rec.myReaction = text; else delete rec.myReaction;
  } else if (text) {
    // Someone else's: one count per emoji (senders are not tracked).
    rec.reactions = { ...(rec.reactions || {}), [text]: 1 };
  }
  // A removal from someone else carries no emoji to attribute — the
  // map stays; ours is cleared above.
  saveInbox();
  emitChat({ jid: m.key.remoteJid, react: { id: rec.id, reactions: rec.reactions || {}, myReaction: rec.myReaction || '' } });
  return true;
}

// ── Forward: the same message into another conversation ─────────────
// Text is re-sent as text; media bytes are pulled once (fetchMedia
// caches them under wa_media exactly like any viewer) and re-sent with
// the matching WhatsApp content type, so the receiver gets a real
// bubble — not a link, not a re-upload from the browser.
async function forward(to, fromJid, mid) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const src = String(fromJid || '');
  const t = T.threads.get(src);
  const rec = t && t.get(String(mid || ''));
  if (!rec) throw new Error('Message not found');
  const raw = String(to || '').trim();
  const jid = raw.includes('@') ? raw : normalizePhone(raw) + '@s.whatsapp.net';
  if (!jid.split('@')[0]) throw new Error('A valid phone number is required');
  if (jid === src) throw new Error('The message is already in that chat');
  if (!rec.media) return sendText(jid, rec.text || rec.label || '');
  const url = await fetchMedia(src, rec.id);
  if (!url) throw new Error('Media not available');
  const file = path.basename(String(url).split('?')[0]);
  let buf = null;
  try { buf = fs.readFileSync(path.join(AUTH_DIR, '..', 'wa_media', file)); } catch (_) { buf = null; }
  if (!buf || !buf.length) throw new Error('Media not available');
  const kind = rec.media.kind === 'sticker' ? 'image' : rec.media.kind;
  const type = ['image', 'video', 'audio', 'document'].includes(kind) ? kind : 'document';
  const content = { [type]: buf, mimetype: rec.media.mime || '' };
  if (type === 'document') content.fileName = rec.media.name || file;
  // A voice note stays a voice note: ogg bytes in an ogg file came from
  // the ptt recorder, so ptt travels with them.
  if (type === 'audio') content.ptt = /\.ogg$/i.test(file) && /ogg|opus/.test(String(rec.media.mime || ''));
  if (rec.text && type !== 'document') content.caption = rec.text;
  const res = await S.sock.sendMessage(jid, content);
  const id = (res && res.key && res.key.id) || '';
  const mirror = { [type + 'Message']: { mimetype: rec.media.mime || '', caption: rec.text || '' } };
  if (type === 'document') mirror.documentMessage.fileName = content.fileName;
  const nrec = addThreadMessage({
    key: { remoteJid: jid, fromMe: true, id },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: mirror
  });
  if (nrec && nrec.media) {
    try {
      const dir = path.join(AUTH_DIR, '..', 'wa_media');
      fs.mkdirSync(dir, { recursive: true });
      const out = 'sent-' + (id || String(Date.now())) + '.' + ((path.extname(file).slice(1) || 'bin').toLowerCase());
      fs.writeFileSync(path.join(dir, out), buf, { mode: 0o600 });
      nrec.media.url = '/media/wa/' + out;
      saveInbox();
    } catch (e) { logger.warn('wa-local.forward.cache.failed', e.message); }
  }
  emitChat(chatEvent(jid, nrec));
  return { waMessageId: id };
}

// ── Chat labels: filing on conversations, CRM-compatible ────────────
// Stored per jid in their own collection (like pins — engine data is
// never written). The vocabulary is the CRM's: the browser mirrors a
// change onto the matching customer record, and the chips show in
// rows, search and the bell.
function labelsGet() {
  const p = db.collection('wa_labels');
  // db.collection() initializes an unknown name to []. Labels are a
  // jid → list map; keeping that array would silently drop every named
  // property when JSON.stringify persisted it.
  return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
}
async function setLabels(jid, labels) {
  const j = String(jid || '');
  if (!j) throw new Error('jid is required');
  const all = labelsGet();
  const list = [...new Set((Array.isArray(labels) ? labels : [])
    .map((l) => String(l || '').trim()).filter(Boolean))].slice(0, 12);
  if (list.length) all[j] = list; else delete all[j];
  await db.setCollection('wa_labels', all);
  emitChat({ jid: j, labels: list });
  return { jid: j, labels: list };
}
function getLabels(jid) { return labelsGet()[String(jid || '')] || []; }

// One conversation, oldest message first.
// What leaves the server for one message: the record minus the raw
// media ref — mediaKey/directPath stay here, the browser only ever
// sees kind/mime/size and the cached url once it exists.
function publicMsg(rec) {
  if (!rec) return null;
  const out = { ...rec };
  if (rec.media) {
    out.media = {
      kind: rec.media.kind,
      mime: rec.media.mime || '',
      w: rec.media.w || 0,
      h: rec.media.h || 0,
      name: rec.media.name || '',
      // The store keeps the bare path; production's /media/wa guard
      // rejects it unsigned, so sign it on the way out (idempotent —
      // an existing sig is stripped and re-issued).
      url: rec.media.url ? mediaAuth.signMediaUrl(rec.media.url) : ''
    };
  }
  return out;
}

function getThread(jid, limit) {
  const t = T.threads.get(String(jid || ''));
  if (!t) return [];
  const arr = [...t.values()].sort((a, b) => a.ts - b.ts);
  return (limit && arr.length > limit ? arr.slice(-limit) : arr).map(publicMsg);
}

// Media bytes are never stored: inbox.json keeps only the ref, and the
// first viewer pulls the actual file — downloaded through the live
// socket (re-uploading when the CDN link expired), cached under
// data/wa_media (its own directory, never committed) and served by the
// signed /media/wa guard. A url already on the record short-circuits
// the whole thing, so a second viewer never re-downloads.
async function fetchMedia(jid, id) {
  const t = T.threads.get(String(jid || ''));
  const rec = t && t.get(String(id || ''));
  if (!rec || !rec.media) return null;
  if (rec.media.url) return rec.media.url;
  if (!rec.media.ref || !S.sock) return null;
  const bin = (s) => (s ? Buffer.from(s, 'base64') : undefined);
  const ref = rec.media.ref;
  const message = {
    [rec.media.pb]: {
      mediaKey: bin(ref.mediaKey),
      fileSha256: bin(ref.fileSha256),
      fileEncSha256: bin(ref.fileEncSha256),
      directPath: ref.directPath || '',
      url: ref.url || '',
      mimetype: ref.mimetype || rec.media.mime || ''
    }
  };
  const tmp = path.join(os.tmpdir(), 'optech-wa-' + String(id).replace(/[^A-Za-z0-9_-]/g, ''));
  try {
    const baileys = await import('baileys');
    const buf = await baileys.downloadMediaMessage(
      { key: { remoteJid: String(jid), id: String(id), fromMe: !!rec.fromMe }, message },
      'buffer',
      tmp,
      { logger, reuploadRequest: S.sock.updateMediaMessage }
    );
    if (!buf || !buf.length) return null;
    let ext = '';
    try { ext = String(baileys.extensionForMediaMessage(message) || ''); } catch (_) { ext = ''; }
    ext = (ext || String(rec.media.mime || '').split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
    const dir = path.join(AUTH_DIR, '..', 'wa_media');
    fs.mkdirSync(dir, { recursive: true });
    const file = String(id).replace(/[^A-Za-z0-9_-]/g, '') + '.' + ext;
    fs.writeFileSync(path.join(dir, file), buf, { mode: 0o600 });
    rec.media.url = '/media/wa/' + file;
    saveInbox();
    return rec.media.url;
  } catch (e) {
    logger.warn('wa-local.media.download.failed', e.message);
    return null;
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) { /* already gone */ }
  }
}

// A re-link hands back no contact list, so chats WhatsApp never named
// would show "جهة اتصال" forever. Ask for older messages in exactly the
// conversations that have neither a name nor a number — one chat at a
// time, throttled, the same way scrolling up in WhatsApp Web does — and
// take each sender's display name off the messages that come back.
async function backfillNames() {
  const sock = S.sock;
  if (!sock || typeof sock.fetchMessageHistory !== 'function' || S.backfilling) return;
  const targets = [];
  for (const chat of T.chats.values()) {
    const jid = String(chat.jid || '');
    if (!jid || jid === 'status@broadcast' || isGroupJid(jid)) continue;
    // Already shows a name or a real number — nothing to look up.
    if (resolveName(contactFor(jid), chat, jid)) continue;
    const t = T.threads.get(jid);
    if (!t || !t.size) continue;
    const oldest = [...t.values()].sort((a, b) => a.ts - b.ts)[0];
    if (!oldest || !oldest.id) continue;
    targets.push({ jid, id: oldest.id, fromMe: !!oldest.fromMe, ts: oldest.ts || 0 });
  }
  if (!targets.length) return;
  S.backfilling = true;
  logger.info('wa-local.names.backfill', { chats: targets.length });
  try {
    for (const tg of targets) {
      // Stop at once if the engine was stopped or reconnected meanwhile.
      if (S.sock !== sock || S.state !== 'connected') break;
      try {
        await sock.fetchMessageHistory(100, { remoteJid: tg.jid, id: tg.id, fromMe: tg.fromMe }, tg.ts * 1000);
      } catch (e) {
        logger.warn('wa-local.names.backfill.chat.failed', e.message);
      }
      await new Promise((r) => { const timer = setTimeout(r, 1000); if (timer.unref) timer.unref(); });
    }
  } finally {
    S.backfilling = false;
  }
  logger.info('wa-local.names.backfill.done');
  emitChat({ refresh: true });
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
    const sock = makeWASocket({ auth: state, printQRInTerminal: false, syncFullHistory: true });
    S.sock = sock;
    _setState('connecting');

    sock.ev.on('creds.update', saveCreds);

    // Seed the inbox: chats + contacts + messages arrive together on
    // connect (and again whenever WhatsApp re-syncs history).
    sock.ev.on('messaging-history.set', (hist) => {
      for (const c of hist.contacts || []) upsertContact(c);
      for (const c of hist.chats || []) upsertChat(c);
      for (const m of hist.messages || []) addThreadMessage(m);
      const n = ingestLidMappings(hist.lidPnMappings);
      if (n) logger.info('wa-local.lid.mappings', n);
      emitChat({ refresh: true });
    });
    sock.ev.on('chats.upsert', (list) => { for (const c of list || []) upsertChat(c); emitChat({ refresh: true }); });
    sock.ev.on('chats.update', (list) => { for (const c of list || []) upsertChat(c); emitChat({ refresh: true }); });
    sock.ev.on('contacts.upsert', (list) => { for (const c of list || []) upsertContact(c); emitChat({ refresh: true }); });
    sock.ev.on('contacts.update', (list) => { for (const c of list || []) upsertContact(c); emitChat({ refresh: true }); });
    // WhatsApp resolves LIDs asynchronously — take every pair it offers.
    sock.ev.on('lid-mapping.update', (m) => {
      if (ingestLidMappings([m])) emitChat({ refresh: true });
    });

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
        // Names/pictures hang off the LID → phone pairs WhatsApp already
        // stored during the history sync. Pull them into the durable map
        // (local key store, no network) and refresh the list once done.
        hydrateLidMap().catch((e) => logger.warn('wa-local.lid.hydrate.failed', e.message));
        // Let the initial sync settle first, then fill the gaps it left.
        setTimeout(() => {
          backfillNames().catch((e) => logger.warn('wa-local.names.backfill.failed', e.message));
        }, 8000);
      } else if (connection === 'close') {
        S.sock = null;
        const err = lastDisconnect && lastDisconnect.error;
        const code = err ? ((err.output && err.output.statusCode) || err.statusCode || 0) : 0;
        if (S.stopping || code === DisconnectReason.loggedOut) {
          _setState('stopped', '');
        } else if (S.reconnects < MAX_RECONNECTS) {
          S.reconnects++;
          _setState('connecting', 'reconnect #' + S.reconnects);
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (S.stopping) return;
            start().catch(() => {});
          }, RECONNECT_DELAY_MS);
          if (reconnectTimer.unref) reconnectTimer.unref();
        } else {
          _setState('error', 'reconnect limit reached');
        }
      }
    });

    sock.ev.on('messages.upsert', (upsert) => {
      if (!upsert) return;
      const live = upsert.type === 'notify';
      for (const m of upsert.messages || []) {
        if (!m || !m.key) continue;
        // A reaction targets an existing message — it is never a
        // thread message of its own, so it is handled first.
        if (applyReaction(m)) continue;
        const rec = addThreadMessage(m);
        // A message that arrived live and is not mine is unread —
        // before the event announces the chat, so the count is fresh.
        if (live && rec && !m.key.fromMe) bumpUnread(m.key.remoteJid);
        if (live && rec) emitChat(chatEvent(m.key.remoteJid, rec));
        // Inbound text still feeds the shared message log (Business API panel).
        if (!live || m.key.fromMe || !rec || !rec.text) continue;
        const from = phoneFromJid(m.key.remoteJid);
        const ts = rec.ts ? new Date(rec.ts * 1000).toISOString() : new Date().toISOString();
        const ev = { waId: rec.id, from, text: rec.text, timestamp: ts };
        for (const cb of S.msgSubs) { try { cb(ev); } catch (_) {} }
      }
    });

    sock.ev.on('messages.update', (updates) => {
      for (const u of updates || []) {
        if (!u || !u.key) continue;
        const upd = u.update || {};
        // "Delete for everyone": WhatsApp revokes the message (this is
        // the only `message: null` emit in the whole library).
        if ('message' in upd && upd.message === null) {
          if (removeMessage(u.key)) {
            emitChat({ refresh: true });
            emitChat({ jid: u.key.remoteJid, removed: u.key.id });
          }
          continue;
        }
        // An edit arrives on the same id with the new content inside.
        if (upd.message && upd.message.editedMessage) {
          const text = extractText(upd.message.editedMessage.message);
          if (editMessage(u.key, text)) {
            emitChat({ refresh: true });
            emitChat({ jid: u.key.remoteJid, edit: { id: u.key.id, text } });
          }
          continue;
        }
        const st = STATUS_NAMES[upd.status];
        if (!st) continue;
        const t = u.key.remoteJid && T.threads.get(u.key.remoteJid);
        const rec = t && u.key.id && t.get(u.key.id);
        if (rec) {
          rec.status = st;
          emitChat({ jid: u.key.remoteJid, status: { id: u.key.id, status: st } });
        }
        const ev = { waId: u.key.id, status: st };
        for (const cb of S.statusSubs) { try { cb(ev); } catch (_) {} }
      }
    });

    // Delete-for-me comes from the app-state sync as a list of keys.
    sock.ev.on('messages.delete', (del) => {
      const keys = (del && del.keys) || [];
      let n = 0;
      for (const k of keys) if (removeMessage(k)) n++;
      if (!n) return;
      emitChat({ refresh: true });
      for (const k of keys) emitChat({ jid: k.remoteJid, removed: k.id });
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

// A server restart must not silently disconnect WhatsApp: if this device
// is already linked, reconnect on its own (no QR). A fresh install has
// no creds.json and waits for the user to press Start.
function autoStart() {
  let creds = null;
  try {
    creds = JSON.parse(fs.readFileSync(path.join(AUTH_DIR, 'creds.json'), 'utf8'));
  } catch (_) { return false; }
  if (!creds || !creds.me) return false;
  start().catch((e) => logger.warn('wa-local.autostart.failed', e.message));
  return true;
}

function stop() {
  S.stopping = true;
  // A reconnect may already be scheduled — without this the engine
  // ignores the Stop button and comes back a few seconds later.
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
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
  flushInbox();
  _setState('stopped', '');
}

// A restart (launchctl) kills the process with a signal, and `exit` only
// runs for process.exit() or a drained event loop — flush the debounced
// store first or the last second of updates is lost.
function shutdown() {
  try { flushInbox(); } catch (_) {}
}

// Accepts a raw JID (thread target, e.g. `...@s.whatsapp.net` or a
// group `...@g.us`) or a bare phone number (normalized 01… → 201…).
async function sendText(to, text, replyTo) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const raw = String(to || '').trim();
  const jid = raw.includes('@') ? raw : normalizePhone(raw) + '@s.whatsapp.net';
  if (!jid.split('@')[0]) throw new Error('A valid phone number is required');
  // A reply quotes the original on WhatsApp. The quoted record comes
  // from OUR store by id — nothing the client sends is trusted as
  // content, so a forged replyTo can only ever quote a real message.
  const content = { text: String(text || '') };
  let quoted = null;
  if (replyTo) {
    const t = T.threads.get(jid);
    const q = t && t.get(String(replyTo));
    if (q) {
      quoted = {
        id: q.id,
        fromMe: !!q.fromMe,
        text: q.text || q.label || '',
        key: { remoteJid: jid, id: q.id, fromMe: !!q.fromMe },
        message: { conversation: q.text || q.label || ' ' }
      };
    }
  }
  // Baileys reads `quoted` from the THIRD argument (send options). Putting
  // it in `content` silently sends an ordinary, unquoted text message.
  const res = await S.sock.sendMessage(jid, content, quoted ? { quoted } : undefined);
  // Mirror the outgoing message into its thread so the UI sees it at once.
  const rec = addThreadMessage({
    key: { remoteJid: jid, fromMe: true, id: (res && res.key && res.key.id) || '' },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { conversation: String(text || '') }
  });
  if (rec && quoted) { rec.replyTo = { id: quoted.id, text: quoted.text }; saveInbox(); }
  emitChat(chatEvent(jid, rec));
  return { waMessageId: (res && res.key && res.key.id) || '' };
}

// Bytes for an outgoing product photo: either the ERP's own image
// store (products reference /api/images/file/<name>) or a plain data
// url. The file name is basenamed first — nothing from the request
// body can climb out of data/images.
function _imageBytes(image) {
  const s = String(image || '');
  if (!s) return null;
  if (s.startsWith('data:image/')) {
    const m = s.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (!m) return null;
    try {
      return { mime: m[1].toLowerCase(), buf: Buffer.from(m[2], 'base64') };
    } catch (_) { return null; }
  }
  if (s.startsWith('/api/images/file/')) {
    const f = path.basename(s);
    if (!f || f.includes('..')) return null;
    const full = path.join(AUTH_DIR, '..', 'images', f);
    try {
      if (!fs.existsSync(full)) return null;
      const ext = f.split('.').pop().toLowerCase();
      const mime = ext === 'png' ? 'image/png'
        : ext === 'webp' ? 'image/webp'
        : ext === 'gif' ? 'image/gif'
        : 'image/jpeg';
      return { mime, buf: fs.readFileSync(full) };
    } catch (_) { return null; }
  }
  return null;
}

// A product photo with its caption, sent into a thread. The mirror
// carries an imageMessage (so mediaOf records the ref) and the bytes
// are cached right away — the sender already has them, so the bubble
// gets its url without ever asking WhatsApp for a download.
async function sendImage(to, image, caption) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const raw = String(to || '').trim();
  const jid = raw.includes('@') ? raw : normalizePhone(raw) + '@s.whatsapp.net';
  if (!jid.split('@')[0]) throw new Error('A valid phone number is required');
  const parsed = _imageBytes(image);
  if (!parsed || !parsed.buf || !parsed.buf.length) throw new Error('A valid image is required');
  const res = await S.sock.sendMessage(jid, { image: parsed.buf, caption: String(caption || '') });
  const id = (res && res.key && res.key.id) || '';
  const rec = addThreadMessage({
    key: { remoteJid: jid, fromMe: true, id },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { imageMessage: { mimetype: parsed.mime, caption: String(caption || '') } }
  });
  if (rec && rec.media) {
    try {
      const dir = path.join(AUTH_DIR, '..', 'wa_media');
      fs.mkdirSync(dir, { recursive: true });
      const file = 'sent-' + (id || String(Date.now())) + '.' + _extOfMime(parsed.mime);
      fs.writeFileSync(path.join(dir, file), parsed.buf, { mode: 0o600 });
      rec.media.url = '/media/wa/' + file;
      saveInbox();
    } catch (e) { logger.warn('wa-local.media.cache.failed', e.message); }
  }
  emitChat(chatEvent(jid, rec));
  return { waMessageId: id };
}

function _extOfMime(mime) {
  const ext = String(mime || '').split('/')[1] || 'jpg';
  return ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg';
}

// A generated document (the PDF /api/pdf builds) sent into a thread.
// The bytes arrive base64 in the request body and are decoded in
// memory — nothing from the body ever touches the filesystem on the
// way in. Same mirror + cache dance as sendImage: the record carries
// a documentMessage ref and the bytes land in data/wa_media, so the
// bubble renders without asking WhatsApp to download anything.
async function sendDocument(to, doc, caption) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const raw = String(to || '').trim();
  const jid = raw.includes('@') ? raw : normalizePhone(raw) + '@s.whatsapp.net';
  if (!jid.split('@')[0]) throw new Error('A valid phone number is required');
  let buf = null;
  try { buf = Buffer.from(String((doc && doc.data) || ''), 'base64'); } catch (_) { buf = null; }
  if (!buf || !buf.length) throw new Error('A valid document is required');
  const mime = String((doc && doc.mime) || 'application/pdf');
  const name = path.basename(String((doc && doc.name) || 'document.pdf')) || 'document.pdf';
  const res = await S.sock.sendMessage(jid, { document: buf, mimetype: mime, fileName: name, caption: String(caption || '') });
  const id = (res && res.key && res.key.id) || '';
  const rec = addThreadMessage({
    key: { remoteJid: jid, fromMe: true, id },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { documentMessage: { mimetype: mime, fileName: name, caption: String(caption || '') } }
  });
  if (rec && rec.media) {
    try {
      const dir = path.join(AUTH_DIR, '..', 'wa_media');
      fs.mkdirSync(dir, { recursive: true });
      const ext = (name.split('.').pop() || 'pdf').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'pdf';
      const file = 'sent-' + (id || String(Date.now())) + '.' + ext;
      fs.writeFileSync(path.join(dir, file), buf, { mode: 0o600 });
      rec.media.url = '/media/wa/' + file;
      saveInbox();
    } catch (e) { logger.warn('wa-local.doc.cache.failed', e.message); }
  }
  emitChat(chatEvent(jid, rec));
  return { waMessageId: id };
}

// ── Voice notes (send) ──────────────────────────────────────────────
// The browser's MediaRecorder produces webm/opus (Chrome) or mp4
// (Safari); WhatsApp renders a real voice-note bubble only for ogg/opus
// with ptt:true, so the server transcodes through ffmpeg. launchd's
// PATH is /usr/bin:/bin:/usr/sbin:/sbin — a bare "ffmpeg" would never
// be found there, hence the explicit homebrew default (env-overridable).
const FFMPEG = process.env.FFMPEG_PATH
  || (fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileP = promisify(execFile);

// ogg/opus passes through untouched; everything else is converted and
// the temp dir is always removed. Exported for the functional test.
async function _voiceToOgg(buf, mime) {
  const m = String(mime || '').toLowerCase();
  if (/ogg|oga|opus/.test(m)) return { buf, mime: 'audio/ogg; codecs=opus' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-voice-'));
  try {
    const ext = (m.split('/')[1] || 'webm').split(';')[0].replace(/[^a-z0-9]/g, '') || 'webm';
    const input = path.join(dir, 'in.' + ext);
    const output = path.join(dir, 'out.ogg');
    fs.writeFileSync(input, buf, { mode: 0o600 });
    await execFileP(FFMPEG, ['-y', '-i', input, '-c:a', 'libopus', '-b:a', '32k', output], { timeout: 30000 });
    return { buf: fs.readFileSync(output), mime: 'audio/ogg; codecs=opus' };
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
}

async function sendVoice(to, audio, seconds) {
  if (!S.sock || S.state !== 'connected') throw new Error('Local WhatsApp is not connected');
  const raw = String(to || '').trim();
  const jid = raw.includes('@') ? raw : normalizePhone(raw) + '@s.whatsapp.net';
  if (!jid.split('@')[0]) throw new Error('A valid phone number is required');
  let buf = null;
  try { buf = Buffer.from(String((audio && audio.data) || ''), 'base64'); } catch (_) { buf = null; }
  if (!buf || !buf.length) throw new Error('A valid voice note is required');
  if (buf.length > 16 * 1024 * 1024) throw new Error('Voice note too large');
  const conv = await _voiceToOgg(buf, (audio && audio.mime) || 'audio/webm');
  const sec = Math.max(0, Math.min(3600, Math.round(Number(seconds) || 0))) || undefined;
  const res = await S.sock.sendMessage(jid, { audio: conv.buf, mimetype: conv.mime, ptt: true, seconds: sec });
  const id = (res && res.key && res.key.id) || '';
  const rec = addThreadMessage({
    key: { remoteJid: jid, fromMe: true, id },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { audioMessage: { mimetype: conv.mime, seconds: sec || 0, ptt: true } }
  });
  if (rec && rec.media) {
    try {
      const dir = path.join(AUTH_DIR, '..', 'wa_media');
      fs.mkdirSync(dir, { recursive: true });
      const file = 'sent-' + (id || String(Date.now())) + '.ogg';
      fs.writeFileSync(path.join(dir, file), conv.buf, { mode: 0o600 });
      rec.media.url = '/media/wa/' + file;
      saveInbox();
    } catch (e) { logger.warn('wa-local.voice.cache.failed', e.message); }
  }
  emitChat(chatEvent(jid, rec));
  return { waMessageId: id };
}

module.exports = {
  start, stop, status, sendText, normalizePhone, extractText,
  onState, onMessage, onStatus, onChat,
  pickName, getChats, getThread, getChatInfo,
  customerContacts, normalizeJid,
  phoneJidOf, displayPhone, contactFor, resolveName, autoStart,
  removeMessage, shutdown, markRead, markAllRead, fetchMedia, sendImage, sendDocument,
  sendVoice, _voiceToOgg, emitChat, searchChats, setPin, isPinned, pinsGet,
  react, applyReaction, forward, setLabels, getLabels, labelsGet
};
