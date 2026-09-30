const http = require('http');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');

const PARENT_URL = process.env.PARENT_URL || 'http://localhost:3000';
const WEBHOOK_SECRET = process.env.WHATSAPP_WEBHOOK_SECRET || '';

function webhookHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (WEBHOOK_SECRET) headers['x-webhook-secret'] = WEBHOOK_SECRET;
  return headers;
}
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '';
const SESSION_PATH = process.env.SESSION_PATH || path.join(__dirname, '..', '..', 'data', 'wa_sessions');
const MEDIA_DIR = process.env.MEDIA_DIR || path.join(__dirname, '..', '..', 'data', 'wa_media');

if (!fs.existsSync(MEDIA_DIR)) fs.mkdirSync(MEDIA_DIR, { recursive: true });

let state = { connected: false, phone: null, qr: null, state: 'starting', typing: {} };
let client = null;
const contactCache = new Map();
const chatWidMap = new Map();
// LID chats: on WhatsApp Web build 2.3000.1048792267 getContactById(lid).number
// returns the LID digits themselves (verified live 2026-09-30), so LID->phone
// mapping cannot come from the contact record. We keep a learned map, feed it
// from every lookup that yields a real number, and push new mappings to the
// parent server (persisted in wa_lid_map) so the ERP re-keys conversations
// under the real customer phone.
const lidPhoneMap = new Map(); // lidDigits -> real phone digits
const lidPushed = new Set();   // dedupe for parent pushes

// ── Self-healing ──
// whatsapp-web.js holds ONE pupPage for the process and has no recovery when
// that page breaks: if WhatsApp Web navigates (build swap / network blip),
// the frame detaches and EVERY evaluate() fails forever (seen as a silent
// flood of "media download error: r" while status still said "connected"),
// and if Chrome dies the worker just sits in state 'disconnected'. We now
// detect both and recycle the client ourselves.
let loggingOut = false;   // user-initiated logout must not trigger a restart
let restarting = false;   // idempotence guard for restartClient
let healthTimer = null;
let probeFailures = 0;    // consecutive probe failures before we recycle

async function restartClient(reason) {
  if (restarting) return;
  restarting = true;
  process.stderr.write(`[worker] restarting client (${reason})\n`);
  state = { connected: false, phone: null, qr: null, state: 'starting', typing: {} };
  clearInterval(healthTimer);
  initRetries = 0;
  probeFailures = 0;
  try { if (client) await Promise.race([client.destroy(), new Promise(r => setTimeout(r, 5000))]); } catch (_) {}
  client = null;
  contactCache.clear();
  setTimeout(() => {
    try { startClient(); } catch (e) { process.stderr.write(`[worker] restart start failed: ${e.message}\n`); }
    finally { restarting = false; }
  }, 2000);
}

function armHealthProbe() {
  // The ONLY page-health detector. whatsapp-web.js already handles same-page
  // navigation itself (its framenavigated handler re-injects), so we must NOT
  // restart on navigation — when the page target actually dies, inject() on
  // the library's side throws inside an async handler (silently swallowed)
  // and every later evaluate() fails forever: that broken state is exactly
  // what this probe catches.
  //
  // IMPORTANT: the probe must only check what whatsapp-web.js actually
  // injects. window.Store does NOT exist in whatsapp-web.js 1.x (it exposes
  // window.require + window.WWebJS instead) — probing for window.Store made
  // every probe fail, which recycled the client every 60s and each recycle
  // dropped incoming messages: the phone and the ERP drifted apart. The probe
  // now checks window.require (present as soon as the WA Web app bootstraps,
  // during QR pairing too) and requires TWO consecutive failures before
  // recycling, so a transient blip never drops the session.
  clearInterval(healthTimer);
  healthTimer = setInterval(async () => {
    if (!client || !client.pupPage) return;
    try {
      const healthy = await Promise.race([
        client.pupPage.evaluate(() => typeof window.require === 'function' || !!(window.Debug && window.Debug.VERSION)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('probe timeout')), 10000))
      ]);
      if (!healthy) throw new Error('page instrumentation unavailable (detached/stale page)');
      probeFailures = 0;
    } catch (e) {
      probeFailures++;
      if (probeFailures < 2) {
        process.stderr.write(`[worker] page health probe failed (attempt ${probeFailures}): ${e.message} — waiting for next probe\n`);
        return;
      }
      probeFailures = 0;
      process.stderr.write(`[worker] page health probe failed twice (${e.message}) — recycling client\n`);
      restartClient('health-probe-failure');
    }
  }, 60000);
}

// Single-instance guard: after a parent restart the old worker would survive
// as an orphan and a second worker would fight over the same LocalAuth
// profile. Kill any stale worker (never ourselves) at boot.
function killStaleWorkers() {
  if (process.platform === 'win32') return; // pgrep unavailable; manager restart logic covers it
  try {
    const out = require('child_process').execSync('pgrep -f "linked-device-worker.js" || true').toString().trim();
    for (const pid of out.split('\n').filter(Boolean)) {
      const p = parseInt(pid, 10);
      if (p && p !== process.pid) { try { process.kill(p, 'SIGKILL'); } catch (_) {} }
    }
  } catch (_) {}
}
killStaleWorkers();

function stripWAPhone(p) {
  if (!p) return '';
  return String(p).replace(/@c\.us$|@lid$/i, '').replace(/[^0-9]/g, '').replace(/^0+/, '');
}

async function fetchContactInfo(waId) {
  if (!client || !waId) return null;
  const cacheKey = String(waId);
  if (contactCache.has(cacheKey)) return contactCache.get(cacheKey);
  try {
    const contact = await client.getContactById(waId);
    const info = {
      pushname: contact.pushname || contact.name || null,
      number: contact.number || null,
      profilePic: null
    };
    try {
      const picUrl = await contact.getProfilePicUrl();
      if (picUrl) {
        const ext = 'jpg';
        const filename = `contact_${stripWAPhone(waId)}_${ext}`;
        const filepath = path.join(MEDIA_DIR, filename);
        if (!fs.existsSync(filepath)) {
          try {
            const picData = await client.pupPage.evaluate(async (url) => {
              const resp = await fetch(url, { credentials: 'include' });
              if (!resp.ok) return null;
              const buf = await resp.arrayBuffer();
              return Array.from(new Uint8Array(buf));
            }, picUrl);
            if (picData && picData.length > 0) {
              fs.writeFileSync(filepath, Buffer.from(picData));
              info.profilePic = `/media/wa/${filename}`;
            }
          } catch (_) {
            try {
              const resp = await fetch(picUrl);
              if (resp.ok) {
                const buffer = Buffer.from(await resp.arrayBuffer());
                fs.writeFileSync(filepath, buffer);
                info.profilePic = `/media/wa/${filename}`;
              }
            } catch (_) {}
          }
        } else {
          info.profilePic = `/media/wa/${filename}`;
        }
      }
    } catch (_) {}
    if (waId && String(waId).includes('@lid')) {
      const lidDigits = stripWAPhone(waId);
      const n = stripWAPhone(info.number);
      // A real phone is 8-13 digits; LID serials are 14-16.
      if (lidDigits && n && n.length >= 8 && n.length <= 13 && n !== lidDigits) {
        lidPhoneMap.set(lidDigits, n);
        pushLidMapping(lidDigits, n);
      }
    }
    contactCache.set(cacheKey, info);
    setTimeout(() => contactCache.delete(cacheKey), 300000);
    return info;
  } catch (_) {
    return null;
  }
}

// Fire-and-forget: teach the parent server a learned LID->phone mapping so
// incoming webhooks are keyed under the real customer phone from now on.
function pushLidMapping(lidDigits, phoneDigits) {
  if (!lidDigits || !phoneDigits || lidDigits === phoneDigits) return;
  const key = lidDigits + '>' + phoneDigits;
  if (lidPushed.has(key)) return;
  lidPushed.add(key);
  fetch(`${PARENT_URL}/api/whatsapp/lid-map`, {
    method: 'POST',
    headers: webhookHeaders(),
    body: JSON.stringify({ lid: lidDigits, phone: phoneDigits })
  }).catch(() => {});
}

// Resolve an @lid contact id to the real customer phone. Consults the learned
// map first, then tries the contact record (cheap, cached) in case a future
// WhatsApp build exposes the real number there.
async function resolveLidPhone(lidWid) {
  const lidDigits = stripWAPhone(lidWid);
  if (!lidDigits || lidDigits.length < 14) return null;
  const known = lidPhoneMap.get(lidDigits);
  if (known) return known;
  if (!client) return null;
  try {
    const contact = await client.getContactById(lidWid);
    const n = stripWAPhone(contact && contact.number);
    if (n && n.length >= 8 && n.length <= 13 && n !== lidDigits) {
      lidPhoneMap.set(lidDigits, n);
      pushLidMapping(lidDigits, n);
      return n;
    }
  } catch (_) {}
  return null;
}

// On ready, walk the chat list once and try to learn LID->phone mappings from
// per-chat contact lookups. Bounded and best-effort: on the current build this
// usually yields nothing (getChatModel throws for poisoned LID chats and
// contact.number mirrors the LID), but any build that exposes the mapping
// starts healing old conversations automatically.
async function learnLidMappingsFromChats() {
  if (!client) return 0;
  let learned = 0;
  try {
    const chats = await getChatsResilient(300);
    for (const chat of chats) {
      try {
        const id = chat.id?._serialized || '';
        if (!id.includes('@lid')) continue;
        const lidDigits = stripWAPhone(id);
        if (lidPhoneMap.has(lidDigits)) continue;
        let real = null;
        try {
          const contact = await chat.getContact();
          real = stripWAPhone(contact && contact.number);
        } catch (_) {}
        if (real && real.length >= 8 && real.length <= 13 && real !== lidDigits) {
          lidPhoneMap.set(lidDigits, real);
          pushLidMapping(lidDigits, real);
          learned++;
        }
      } catch (_) {}
    }
  } catch (_) {}
  if (learned) process.stderr.write(`[worker] learned ${learned} LID->phone mappings\n`);
  return learned;
}

// WhatsApp Web build 2.3000.1048792267+ ships LID chats whose
// WWebJS.getChatModel throws (IndexedDB "No key or key range specified"), so
// the library's getChats() — a Promise.all over every chat — fails wholesale
// with a minified "r", hiding the whole chat list behind one poisoned chat.
// Enumerate chats directly and model each one individually: a poisoned chat
// degrades to a light entry (id + name) instead of killing the rest.
async function getChatsResilient(limit = 500) {
  if (!client || !client.pupPage) return [];
  try {
    return await client.pupPage.evaluate(async (max) => {
      const chats = window.require('WAWebCollections').Chat.getModelsArray();
      const out = [];
      for (const chat of chats.slice(0, max)) {
        try {
          out.push(await window.WWebJS.getChatModel(chat));
        } catch (_) {
          try {
            out.push({
              id: { _serialized: chat.id && chat.id._serialized },
              name: chat.name || chat.formattedTitle || null,
              isGroup: !!chat.isGroup,
              unreadCount: chat.unreadCount || 0,
              lastMessage: null,
              degraded: true
            });
          } catch (_) {}
        }
      }
      return out;
    }, limit);
  } catch (e) {
    process.stderr.write(`[worker] resilient chat scan failed: ${e.message}\n`);
    return [];
  }
}

async function rebuildChatWidMap() {
  if (!client) return;
  try {
    const chats = await getChatsResilient(2000);
    chatWidMap.clear();
    for (const chat of chats) {
      const wid = chat.id?._serialized;
      if (!wid) continue;
      const phone = stripWAPhone(wid);
      if (phone) chatWidMap.set(phone, wid);
    }
    process.stderr.write(`[worker] chatWidMap rebuilt: ${chatWidMap.size} entries\n`);
  } catch (e) {
    process.stderr.write(`[worker] rebuildChatWidMap error: ${e.message}\n`);
  }
}

// whatsapp-web.js caches the WhatsApp Web page bundle per version under
// .wwebjs_cache/. When WhatsApp Web ships a new build, the cached copy no longer
// matches the live page and Client.inject() throws
// "Cannot read properties of null (reading 'Socket')". That left the worker in
// state 'error' with qr=null, so the pairing QR never rendered. Purging the
// cache forces a re-fetch of the current bundle.
function clearWwebCache() {
  try {
    const cacheDir = path.join(process.cwd(), '.wwebjs_cache');
    if (!fs.existsSync(cacheDir)) return false;
    fs.rmSync(cacheDir, { recursive: true, force: true });
    process.stderr.write('[worker] purged stale .wwebjs_cache\n');
    return true;
  } catch (e) {
    process.stderr.write(`[worker] cache purge failed: ${e.message}\n`);
    return false;
  }
}

let initRetries = 0;
const MAX_INIT_RETRIES = 3;

function killStaleBrowsers() {
  try {
    const sessionDir = path.basename(SESSION_PATH);
    if (process.platform === 'win32') {
      execSync('taskkill /F /IM chrome.exe /T 2>nul & taskkill /F /IM chromium.exe /T 2>nul', { stdio: 'ignore' });
    } else {
      execSync(`pkill -f "chrome.*${sessionDir}" 2>/dev/null || true`, { stdio: 'ignore' });
      execSync(`pkill -f "chromium.*${sessionDir}" 2>/dev/null || true`, { stdio: 'ignore' });
      execSync(`pkill -f "Google Chrome.*${sessionDir}" 2>/dev/null || true`, { stdio: 'ignore' });
    }
  } catch (_) {}
}

function startClient() {
  killStaleBrowsers();
  const opts = {
    authStrategy: new LocalAuth({ dataPath: SESSION_PATH }),
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    puppeteer: {
      headless: true, // new headless mode (puppeteer >=22; 'new' is deprecated)
      executablePath: CHROMIUM_PATH || undefined,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-first-run',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--disable-web-security',
        '--window-size=1920,1080',
        '--start-maximized'
      ]
    }
  };

  client = new Client(opts);

  client.on('qr', qr => {
    state.state = 'waiting_scan';
    state.qr = qr;
    state.connected = false;
    initRetries = 0;
    armHealthProbe();
  });

  client.on('ready', async () => {
    state.state = 'connected';
    state.connected = true;
    state.qr = null;
    const info = client.info || {};
    state.phone = info.wid?.user || info.me?.user || null;
    await rebuildChatWidMap();
    learnLidMappingsFromChats().catch(() => {});
    armHealthProbe();
  });

  client.on('authenticated', () => {
    state.state = 'authenticated';
  });

  client.on('auth_failure', msg => {
    state.state = 'auth_failed';
    state.qr = null;
  });

  client.on('disconnected', reason => {
    state.state = 'disconnected';
    state.connected = false;
    state.phone = null;
    // Chrome died or WhatsApp logged us out — recycle into a fresh client
    // (the persisted LocalAuth session re-authenticates without a new scan).
    if (!loggingOut) restartClient('disconnected:' + (reason || 'unknown'));
  });

  client.on('message', async msg => {
    // Status/stories posts are not customer conversations — storing them
    // polluted the inbox with status@broadcast rows (422 and counting).
    if (msg.from === 'status@broadcast' || msg.to === 'status@broadcast') return;
    const isFromMe = msg.fromMe;
    const rawFrom = isFromMe ? (msg.to || '') : msg.from;
    const rawTo = isFromMe ? msg.from : (msg.to || '');
    const contactId = isFromMe ? (msg.to || '') : msg.from;
    const contactInfo = await fetchContactInfo(contactId);
    // Resolve LID-based contact IDs to real phone numbers so the DB stores
    // the actual customer phone (not internal LID digits).
    let resolvedFrom = stripWAPhone(rawFrom) || rawFrom;
    let resolvedTo = stripWAPhone(rawTo) || rawTo;
    if (contactId && contactId.includes('@lid')) {
      // contact.number mirrors the LID on this build; resolveLidPhone consults
      // the learned map (and picks up the real number on any future build
      // that exposes it). Old LID-keyed conversations are re-keyed server-side
      // by the wa_lid_map migration.
      const realNum = await resolveLidPhone(contactId);
      if (realNum) {
        if (!isFromMe) resolvedFrom = realNum;
        else resolvedTo = realNum;
        chatWidMap.set(realNum, contactId);
      }
    }
    const d = msg._data || {};
    const isTemplate = msg.type === 'notification_template';
    const templateContent = isTemplate ? {
      header: (typeof d.header === 'string' && d.header) ? d.header
        : (typeof d.title === 'string' && d.title) ? d.title
        : (typeof d.subtype === 'string' && d.subtype && d.subtype !== 'change_number') ? d.subtype
        : null,
      body: (typeof d.body === 'string' && d.body) ? d.body
        : (typeof d.contentText === 'string' && d.contentText) ? d.contentText
        : (typeof msg.body === 'string' && msg.body) ? msg.body : null,
      footer: (typeof d.footer === 'string' && d.footer) ? d.footer
        : (typeof d.footerText === 'string' && d.footerText) ? d.footerText : null,
      buttons: Array.isArray(d.buttons) ? d.buttons.map(b => (b && (b.displayText || b.text || b.label)) || null).filter(Boolean)
        : (Array.isArray(d.templateButtons) ? d.templateButtons.map(b => (b && (b.displayText || b.text || b.label)) || null).filter(Boolean)
        : (Array.isArray(d.hydratedButtons) ? d.hydratedButtons.map(b => (b && (b.displayText || b.text || b.label)) || null).filter(Boolean) : []))
    } : null;
    const msgBody = msg.body || (isTemplate ? (templateContent.body || templateContent.header || templateContent.footer || (msg.content && typeof msg.content === 'string' ? msg.content : '') || (msg.selectedTemplateId || '')) : '') || '';
    const payload = {
      id: msg.id?._serialized || null,
      from: resolvedFrom,
      to: resolvedTo,
      body: msgBody,
      type: msg.type || 'text',
      timestamp: msg.timestamp,
      hasMedia: msg.hasMedia,
      direction: isFromMe ? 'outgoing' : 'incoming',
      source: 'linked_device',
      mediaMime: null,
      mediaFilename: null,
      mediaPath: null,
      quotedMsgId: null,
      quotedBody: null,
      quotedFrom: null,
      content: templateContent,
      contactName: contactInfo ? contactInfo.pushname : null,
      contactProfilePic: contactInfo ? contactInfo.profilePic : null
    };

    if (msg.hasQuotedMsg) {
      try {
        const quoted = await msg.getQuotedMessage();
        payload.quotedMsgId = quoted.id?._serialized || null;
        payload.quotedBody = quoted.body;
        payload.quotedFrom = quoted.from;
      } catch (_) {}
    }

    if (msg.hasMedia) {
      try {
        const media = await msg.downloadMedia();
        if (media) {
          const ext = (media.mimetype || 'application/octet-stream').split('/')[1] || 'bin';
          const filename = `wa_${Date.now()}_${Math.random().toString(36).slice(2,6)}.${ext}`;
          const filepath = path.join(MEDIA_DIR, filename);
          fs.writeFileSync(filepath, media.data, 'base64');
          payload.mediaPath = `/media/wa/${filename}`;
          payload.mediaMime = media.mimetype;
          payload.mediaFilename = media.filename || filename;
        }
      } catch (e) {
        process.stderr.write(`[worker] media download error: ${e.message}\n`);
      }
    }

    try {
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-linked`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify(payload)
      });
    } catch (e) {
      process.stderr.write(`[worker] webhook failed: ${e.message}\n`);
    }
  });

  client.on('message_edit', async (msg, newBody, prevBody) => {
    try {
      const id = msg.id?._serialized;
      if (!id) return;
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-edit`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify({ id, body: newBody || msg.body || '', timestamp: Math.floor(Date.now() / 1000) })
      });
    } catch (e) {
      process.stderr.write(`[worker] message_edit webhook failed: ${e.message}\n`);
    }
  });

  client.on('message_revoke_everyone', async (msg) => {
    try {
      const id = msg.id?._serialized;
      if (!id) return;
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-delete`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify({ id, deleted: true, timestamp: Math.floor(Date.now() / 1000) })
      });
    } catch (e) {
      process.stderr.write(`[worker] message_revoke_everyone webhook failed: ${e.message}\n`);
    }
  });

  client.on('message_revoke_me', async (msg) => {
    try {
      const id = msg.id?._serialized;
      if (!id) return;
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-delete`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify({ id, deleted: true, timestamp: Math.floor(Date.now() / 1000) })
      });
    } catch (e) {
      process.stderr.write(`[worker] message_revoke_me webhook failed: ${e.message}\n`);
    }
  });

  client.on('message_typing', async (typingMsg) => {
    try {
      if (typingMsg.fromMe) return;
      const { from, to, action } = typingMsg;
      if (!from) return;
      const phone = stripWAPhone(from);
      state.typing[phone] = action;
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-typing`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify({ from: phone, to: stripWAPhone(to || ''), action: action || 'typing', timestamp: Math.floor(Date.now() / 1000) })
      });
    } catch (_) {}
  });

  client.on('message_ack', async (msg, ack) => {
    // ack: 1=sent, 2=received, 3=read, 4=played
    try {
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-ack`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify({ id: msg.id._serialized, ack, from: msg.from, timestamp: Math.floor(Date.now() / 1000) })
      });
    } catch (_) {}
  });

  client.on('message_create', async msg => {
    if (msg.from === 'status@broadcast' || msg.to === 'status@broadcast') return;
    if (!msg.id || !msg.id.fromMe) return;
    if (!msg.to || !msg.to._serialized) return;
    try {
      const contactId = msg.to._serialized;
      const contactInfo = await fetchContactInfo(contactId);
      const toDigits = stripWAPhone(msg.to || '');
      const toFinal = (msg.to && msg.to.includes('@lid')) ? (await resolveLidPhone(msg.to) || toDigits) : toDigits;
      const payload = {
        id: msg.id?._serialized || null,
        from: stripWAPhone(msg.from || '') || 'linked_device',
        to: toFinal,
        body: msg.body || '',
        type: msg.type || 'text',
        timestamp: msg.timestamp,
        hasMedia: msg.hasMedia,
        direction: 'outgoing',
        source: 'linked_device',
        mediaMime: null,
        mediaFilename: null,
        mediaPath: null,
        quotedMsgId: null,
        quotedBody: null,
        quotedFrom: null,
        contactName: contactInfo ? contactInfo.pushname : null,
        contactProfilePic: contactInfo ? contactInfo.profilePic : null
      };
      if (msg.hasMedia) {
        try {
          const media = await msg.downloadMedia();
          if (media) {
            const ext = (media.mimetype || 'application/octet-stream').split('/')[1] || 'bin';
            const filename = `wa_out_${Date.now()}_${Math.random().toString(36).slice(2,6)}.${ext}`;
            const filepath = path.join(MEDIA_DIR, filename);
            fs.writeFileSync(filepath, media.data, 'base64');
            payload.mediaPath = `/media/wa/${filename}`;
            payload.mediaMime = media.mimetype;
            payload.mediaFilename = media.filename || filename;
          }
        } catch (_) {}
      }
      if (msg.hasQuotedMsg) {
        try {
          const quoted = await msg.getQuotedMessage();
          payload.quotedMsgId = quoted.id?._serialized || null;
          payload.quotedBody = quoted.body;
          payload.quotedFrom = quoted.from;
        } catch (_) {}
      }
      await fetch(`${PARENT_URL}/api/whatsapp/webhook-linked`, {
        method: 'POST',
        headers: webhookHeaders(),
        body: JSON.stringify(payload)
      });
    } catch (e) {
      process.stderr.write(`[worker] message_create webhook failed: ${e.message}\n`);
    }
  });

  client.initialize().catch(err => {
    const message = (err && err.message) || String(err);
    // A stale .wwebjs_cache makes inject() fail against the current WhatsApp
    // Web build. Purge it and retry so pairing recovers on its own instead of
    // sitting in state 'error' with no QR.
    const staleCache = /reading 'Socket'|reading "Socket"|is not a function|undefined/.test(message);
    if (staleCache && initRetries < MAX_INIT_RETRIES) {
      initRetries++;
      process.stderr.write(`[worker] client init error (attempt ${initRetries}/${MAX_INIT_RETRIES}): ${message}\n`);
      clearWwebCache();
      restartClient('init-error-stale-cache');
      return;
    }
    state.state = 'error';
    process.stderr.write(`[worker] client init error: ${message}\n`);
  });
}

function normalizeChatId(to) {
  if (!to) return null;
  const s = String(to).trim();
  if (s.includes('@lid')) {
    const lid = s.replace(/[^0-9@]/g, '');
    const num = lid.replace(/@lid$/i, '').replace(/[^0-9]/g, '');
    if (!num || num.length < 5) return null;
    return `${num}@lid`;
  }
  if (s.includes('@g.us')) {
    const num = s.replace(/@g\.us$/i, '').replace(/[^0-9]/g, '');
    if (!num) return null;
    return `${num}@g.us`;
  }
  const phone = s.replace(/[^0-9]/g, '');
  if (!phone || phone.length < 5) return null;
  // Long digit-only numbers (>11 digits) are almost certainly internal WhatsApp
  // LID identifiers (not real phone numbers). Treat them as @lid so resolveChatId
  // can obtain the real WhatsApp ID via getChatById.
  if (phone.length > 11) return `${phone}@lid`;
  return `${phone}@c.us`;
}

async function resolveChatId(phone) {
  if (!client) return null;
  const num = phone.replace(/[^0-9]/g, '');
  if (!num || num.length < 5) return null;

  const cached = chatWidMap.get(num);
  if (cached) {
    process.stderr.write(`[worker] resolveChatId ${num} -> cached: ${cached}\n`);
    return cached;
  }

  // Internal LID digits are often long (12-16 digits) and don't map to real
  // phone numbers via getNumberId. Try resolving as @lid first to obtain the
  // real WhatsApp ID (which may be @c.us with the actual phone number).
  const looksLikeLid = num.length > 11;
  if (looksLikeLid) {
    try {
      const chat = await client.getChatById(`${num}@lid`);
      if (chat && chat.id && chat.id._serialized) {
        const realWid = chat.id._serialized;
        chatWidMap.set(num, realWid);
        process.stderr.write(`[worker] resolveChatId ${num} -> getChatById(@lid): ${realWid}\n`);
        return realWid;
      }
    } catch (_) {}
  }

  try {
    const chats = await getChatsResilient();
    for (const chat of chats) {
      const wid = chat.id?._serialized;
      if (!wid) continue;
      const p = stripWAPhone(wid);
      if (p === num) {
        chatWidMap.set(num, wid);
        process.stderr.write(`[worker] resolveChatId ${num} -> scan: ${wid}\n`);
        return wid;
      }
      // Fallback: for internal LID digits, match against any chat whose
      // serialized ID contains this number (handles @lid suffix).
      if (looksLikeLid && wid.includes(num)) {
        chatWidMap.set(num, wid);
        process.stderr.write(`[worker] resolveChatId ${num} -> scan(substring): ${wid}\n`);
        return wid;
      }
    }
  } catch (_) {}

  try {
    const wid = await client.getNumberId(num);
    if (wid && wid._serialized) {
      process.stderr.write(`[worker] resolveChatId ${num} -> getNumberId: ${wid._serialized}\n`);
      return wid._serialized;
    }
  } catch (_) {}

  try {
    const chat = await client.getChatById(`${num}@c.us`);
    if (chat && chat.id && chat.id._serialized) {
      const realWid = chat.id._serialized;
      chatWidMap.set(num, realWid);
      process.stderr.write(`[worker] resolveChatId ${num} -> getChatById: ${realWid}\n`);
      return realWid;
    }
  } catch (_) {}

  try {
    const chat = await client.getChatById(`${num}@lid`);
    if (chat && chat.id && chat.id._serialized) {
      const realWid = chat.id._serialized;
      chatWidMap.set(num, realWid);
      process.stderr.write(`[worker] resolveChatId ${num} -> getChatById(@lid fallback): ${realWid}\n`);
      return realWid;
    }
  } catch (_) {}

  process.stderr.write(`[worker] resolveChatId FAILED for ${num}\n`);
  return null;
}

async function sendMessage(to, text, opts = {}) {
  if (!client) return { ok: false, error: 'Client not initialized' };
  try {
    let chatId = normalizeChatId(to);
    if (!chatId) return { ok: false, error: `Invalid phone: ${to}` };
    const sendOpts = {};
    if (opts.quotedMsgId) sendOpts.quotedMessageId = opts.quotedMsgId;

    if (chatId.endsWith('@c.us') || chatId.endsWith('@lid')) {
      const num = chatId.replace(/@c\.us$|@lid$/i, '');
      const resolved = await resolveChatId(num);
      if (!resolved) return { ok: false, error: `Cannot resolve ${num} to WhatsApp ID` };
      chatId = resolved;
    }

    let sent;
    try {
      sent = await client.sendMessage(chatId, text, sendOpts);
    } catch (sendErr) {
      process.stderr.write(`[worker] sendMessage ${chatId} error: ${sendErr.message}\n`);
      throw sendErr;
    }

    if (!sent || !sent.id) {
      return { ok: true, id: `wa_${Date.now().toString(36)}` };
    }
    return { ok: true, id: sent.id._serialized };
  } catch (e) {
    process.stderr.write(`[worker] sendMessage error: ${e.message}\n`);
    return { ok: false, error: e.message };
  }
}

async function sendMedia(to, filePath, mimetype, filename, opts = {}) {
  if (!client) return { ok: false, error: 'Client not initialized' };
  try {
    let chatId = normalizeChatId(to);
    if (!chatId) return { ok: false, error: `Invalid phone: ${to}` };
    const base64 = fs.readFileSync(filePath, 'base64');
    const media = new MessageMedia(mimetype, base64, filename);
    const sendOpts = {};
    if (opts.asVoice) sendOpts.sendAudioAsVoice = true;
    if (opts.quotedMsgId) sendOpts.quotedMessageId = opts.quotedMsgId;

    if (chatId.endsWith('@c.us') || chatId.endsWith('@lid')) {
      const num = chatId.replace(/@c\.us$|@lid$/i, '');
      chatId = await resolveChatId(num);
      if (!chatId) return { ok: false, error: `Cannot resolve ${num} to WhatsApp ID` };
    }

    let sent;
    try {
      sent = await client.sendMessage(chatId, media, sendOpts);
    } catch (sendErr) {
      process.stderr.write(`[worker] sendMedia ${chatId} error: ${sendErr.message}\n`);
      throw sendErr;
    }

    if (!sent || !sent.id) {
      process.stderr.write(`[worker] sendMedia returned falsy for ${chatId}\n`);
      return { ok: true, id: `wa_${Date.now().toString(36)}` };
    }
    return { ok: true, id: sent.id._serialized };
  } catch (e) {
    process.stderr.write(`[worker] sendMedia error: ${e.message}\n`);
    return { ok: false, error: e.message };
  }
}

async function logout() {
  if (!client) return { ok: false, error: 'Not connected' };
  try {
    loggingOut = true; // destroy() fires 'disconnected' — must not self-restart
    await Promise.race([client.destroy(), new Promise(r => setTimeout(r, 5000))]);
    client = null;
    state = { connected: false, phone: null, qr: null, state: 'disconnected', typing: {} };
    try {
      if (fs.existsSync(SESSION_PATH)) {
        fs.rmSync(SESSION_PATH, { recursive: true, force: true });
      }
    } catch (_) {}
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    loggingOut = false;
  }
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { resolve({}); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  const url = new URL(req.url, `http://localhost:${server.address().port}`);

  if (req.method === 'GET' && url.pathname === '/status') {
    const { typing, ...rest } = state;
    return res.end(JSON.stringify({ ok: true, ...rest }));
  }

  if (req.method === 'POST' && url.pathname === '/restart') {
    restartClient('manual-restart');
    return res.end(JSON.stringify({ ok: true, message: 'Restarting' }));
  }

  if (req.method === 'POST' && url.pathname === '/logout') {
    const result = await logout();
    return res.end(JSON.stringify(result));
  }

  if (req.method === 'POST' && url.pathname === '/send') {
    const data = await parseBody(req);
    const result = await sendMessage(data.to, data.text, { quotedMsgId: data.quotedMsgId });
    return res.end(JSON.stringify(result));
  }

  if (req.method === 'POST' && url.pathname === '/send-media') {
    const data = await parseBody(req);
    const result = await sendMedia(data.to, data.filePath, data.mimetype, data.filename, {
      asVoice: data.asVoice,
      quotedMsgId: data.quotedMsgId
    });
    return res.end(JSON.stringify(result));
  }

  if (req.method === 'GET' && url.pathname === '/chats') {
    if (!client) {
      return res.end(JSON.stringify({ ok: false, error: 'Not connected' }));
    }
    try {
      // Enumerate more chats than we resolve: the UI sorts by recency, so
      // the freshest slice can carry a resolved phone even for chats whose
      // getChatModel threw and therefore have no lastMessage timestamp.
      const chats = await getChatsResilient(500);
      const LID_RESOLVE_BUDGET = 60; // bounded per request (fetchContactInfo caches hits for 5 min)
      let lidResolveBudget = LID_RESOLVE_BUDGET;
      const results = [];
      for (const chat of chats.slice(0, 500)) {
        try {
          const id = chat.id?._serialized || '';
          const isLid = id.includes('@lid');
          // For LID chats, attempt to resolve to a real phone number so the
          // UI shows the actual customer phone (not the internal LID digits).
          let phone = isLid ? stripWAPhone(id) + '@lid' : stripWAPhone(id);
          if (!phone || phone === '@lid') continue;
          if (isLid) {
            try {
              // resolveLidPhone is map-cached and budgeted per request so a
              // cold cache resolves the newest ~60 LID chats, not 900+.
              if (lidResolveBudget > 0) {
                lidResolveBudget--;
                const realNum = await resolveLidPhone(id);
                if (realNum) {
                  phone = realNum;
                  chatWidMap.set(realNum, id);
                }
              }
            } catch (_) {}
          } else {
            chatWidMap.set(stripWAPhone(id), id);
          }
          const lastMsg = chat.lastMessage;
          let lastMsgBody = '';
          let lastMsgTimestamp = 0;
          let lastMsgFrom = '';
          let lastMsgType = 'text';
          if (lastMsg) {
            lastMsgBody = lastMsg.body || '';
            lastMsgTimestamp = lastMsg.timestamp || 0;
            lastMsgFrom = lastMsg.fromMe ? 'me' : stripWAPhone(lastMsg.from || '');
            lastMsgType = lastMsg.type || 'text';
          }
          const unreadCount = chat.unreadCount || 0;
          results.push({
            phone,
            name: chat.name || phone,
            lastMsgBody,
            lastMsgTimestamp,
            lastMsgFrom,
            lastMsgType,
            unreadCount,
            isGroup: chat.isGroup || false,
            contactName: chat.name || null,
            contactProfilePic: null
          });
        } catch (_) {}
      }
      results.sort((a, b) => (b.lastMsgTimestamp || 0) - (a.lastMsgTimestamp || 0));
      return res.end(JSON.stringify({ ok: true, chats: results }));
    } catch (e) {
      return res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  }

  if (req.method === 'GET' && url.pathname === '/contacts') {
    const phone = url.searchParams.get('phone');
    if (!phone || !client) return res.end(JSON.stringify({ ok: false, error: 'Missing phone or not connected' }));
    const chatId = normalizeChatId(phone);
    const info = await fetchContactInfo(chatId);
    return res.end(JSON.stringify({ ok: true, contact: info }));
  }

  if (req.method === 'POST' && url.pathname === '/contacts-bulk') {
    if (!client) return res.end(JSON.stringify({ ok: false, error: 'Not connected' }));
    const data = await parseBody(req);
    const phones = data.phones || [];
    const results = {};
    for (const phone of phones.slice(0, 50)) {
      const chatId = normalizeChatId(phone);
      const info = await fetchContactInfo(chatId);
      if (info) results[phone] = info;
    }
    return res.end(JSON.stringify({ ok: true, contacts: results }));
  }

  if (req.method === 'GET' && url.pathname === '/history') {
    const phone = url.searchParams.get('phone');
    if (!phone || !client) return res.end(JSON.stringify({ ok: false, error: 'Missing phone or not connected' }));
    try {
      const chatId = normalizeChatId(phone);
      if (!chatId) return res.end(JSON.stringify({ ok: false, error: `Invalid phone: ${phone}` }));
      const chat = await client.getChatById(chatId);
      const rawMsgs = await chat.fetchMessages({ limit: 200 });
      const msgs = [];
      for (const m of rawMsgs) {
        const isFromMe = m.fromMe;
        const rawFrom = isFromMe ? (m.to || '') : m.from;
        const rawTo = isFromMe ? m.from : (m.to || '');
        const hd = m._data || {};
        const isTpl = m.type === 'notification_template';
        const tplContent = isTpl ? {
          header: (typeof hd.header === 'string' && hd.header) ? hd.header
            : (typeof hd.title === 'string' && hd.title) ? hd.title
            : (typeof hd.subtype === 'string' && hd.subtype && hd.subtype !== 'change_number') ? hd.subtype
            : null,
          body: (typeof hd.body === 'string' && hd.body) ? hd.body
            : (typeof hd.contentText === 'string' && hd.contentText) ? hd.contentText
            : (typeof m.body === 'string' && m.body) ? m.body : null,
          footer: (typeof hd.footer === 'string' && hd.footer) ? hd.footer
            : (typeof hd.footerText === 'string' && hd.footerText) ? hd.footerText : null,
          buttons: Array.isArray(hd.buttons) ? hd.buttons.map(b => (b && (b.displayText || b.text || b.label)) || null).filter(Boolean)
            : (Array.isArray(hd.templateButtons) ? hd.templateButtons.map(b => (b && (b.displayText || b.text || b.label)) || null).filter(Boolean)
            : (Array.isArray(hd.hydratedButtons) ? hd.hydratedButtons.map(b => (b && (b.displayText || b.text || b.label)) || null).filter(Boolean) : []))
        } : null;
        const entry = {
          id: m.id?._serialized || null,
          from: stripWAPhone(rawFrom) || rawFrom,
          to: stripWAPhone(rawTo) || rawTo,
          body: m.body || (isTpl ? (tplContent.body || tplContent.header || tplContent.footer || (m.selectedTemplateId || '')) : '') || '',
          type: m.type || 'text',
          timestamp: m.timestamp,
          direction: isFromMe ? 'outgoing' : 'incoming',
          status: m._data?.ack === 3 ? 'read' : m._data?.ack === 2 ? 'delivered' : 'sent',
          hasMedia: m.hasMedia,
          mediaPath: null,
          mediaMime: null,
          mediaFilename: null,
          quotedMsgId: null,
          quotedBody: null,
          quotedFrom: null,
          content: tplContent,
          starred: !!m.starred,
          deleted: !!m._data?.isDeleted,
          editedAt: m.latestEditSenderTimestampMs || null
        };
        if (m.hasQuotedMsg) {
          try {
            const q = await m.getQuotedMessage();
            entry.quotedMsgId = q.id?._serialized || null;
            entry.quotedBody = q.body;
            entry.quotedFrom = q.from;
          } catch (_) {}
        }
        if (m.hasMedia) {
          try {
            const media = await m.downloadMedia();
            if (media) {
              const ext = (media.mimetype || 'application/octet-stream').split('/')[1] || 'bin';
              const filename = `wa_${Date.now()}_${Math.random().toString(36).slice(2,6)}.${ext}`;
              const filepath = path.join(MEDIA_DIR, filename);
              fs.writeFileSync(filepath, media.data, 'base64');
              entry.mediaPath = `/media/wa/${filename}`;
              entry.mediaMime = media.mimetype;
              entry.mediaFilename = media.filename || filename;
            }
          } catch (_) {}
        }
        msgs.push(entry);
      }
      return res.end(JSON.stringify({ ok: true, messages: msgs }));
    } catch (e) {
      return res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  process.stdout.write(`PORT:${port}\n`);
  startClient();
});
