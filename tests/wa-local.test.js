'use strict';
// v1 — "the module works like Evolution API" but embedded in-process:
// Baileys (pure WebSocket engine, no browser/puppeteer) drives WhatsApp
// Web inside the ERP server — QR pairing shown inside the module, send +
// receive through the same message log, events delivered in-process so no
// webhook or public URL is needed. Pins:
//  1. package.json: baileys + qrcode added; whatsapp-web.js/puppeteer stay
//     gone; npm audit must not regress (checked manually, recorded here).
//  2. lib: fresh auth dir data/wa_baileys (the legacy wa_sessions data is
//     never touched), QR flow, bounded auto-reconnect, in-process events.
//  3. routes: every route behind requireAuth, mounted at /api/wa-local,
//     SSE stream so the UI never polls.
//  4. frontend: connect/QR/send + stream consumption; launcher fallback and
//     the no-setInterval rule stay.
//  5. sendWhatsApp: local engine → official API → WhatsApp Web fallback.
//  6. i18n: Arabic copy for the local engine UI.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const exists = (...p) => fs.existsSync(path.join(ROOT, ...p));

const pkg = JSON.parse(read('package.json'));
const libSrc = exists('server', 'lib', 'wa-local.js') ? read('server', 'lib', 'wa-local.js') : '';
const routes = exists('server', 'routes', 'wa-local.js') ? read('server', 'routes', 'wa-local.js') : '';
const serverIndex = read('server', 'index.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const mainSrc = read('public', 'js', 'main.js');
const i18n = read('public', 'js', 'i18n.js');

test('package.json: baileys + qrcode in, whatsapp-web.js/puppeteer still out', () => {
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  assert.ok(deps.baileys || deps['@whiskeysockets/baileys'], 'the Baileys engine must be a dependency');
  assert.ok(deps.qrcode, 'qrcode must be a dependency (QR image for the panel)');
  assert.ok(!('whatsapp-web.js' in deps), 'whatsapp-web.js must stay uninstalled');
  assert.ok(!('puppeteer' in deps), 'puppeteer must stay uninstalled');
});

test('lib: embedded engine — fresh auth dir, QR, reconnect, in-process events', () => {
  assert.ok(libSrc, 'server/lib/wa-local.js must exist');
  assert.match(libSrc, /wa_baileys/, 'auth state goes to the NEW data/wa_baileys dir');
  assert.ok(!/['"`]wa_sessions/.test(libSrc), 'the legacy wa_sessions data must never be referenced');
  assert.match(libSrc, /useMultiFileAuthState/, 'persisted auth state (QR only once)');
  assert.match(libSrc, /makeWASocket|makeWALegacySocket/, 'Baileys socket factory');
  assert.match(libSrc, /connection\.update/, 'connection lifecycle events');
  assert.match(libSrc, /messages\.upsert/, 'inbound message events');
  assert.match(libSrc, /messages\.update/, 'delivery status events');
  assert.match(libSrc, /qrcode/, 'QR rendering dependency');
  assert.match(libSrc, /toDataURL/, 'QR rendered as a data URL for the panel');
  assert.match(libSrc, /@s\.whatsapp\.net/, 'recipient JID built from digits');
  assert.match(libSrc, /reconnect/i, 'bounded auto-reconnect after drop');
  assert.match(libSrc, /module\.exports\s*=\s*\{[^}]*\bstart\b[^}]*\bstop\b[^}]*\bstatus\b[^}]*\bsendText\b/s,
    'engine must export start/stop/status/sendText');
  assert.match(libSrc, /onMessage/, 'engine must expose the inbound-message subscription');
  assert.match(libSrc, /onState/, 'engine must expose the state subscription');
  for (const st of ["'stopped'", "'connecting'", "'qr'", "'connected'", "'error'"]) {
    assert.ok(libSrc.includes(st), 'state machine must know ' + st);
  }
});

test('routes: /api/wa-local mounted, every route behind requireAuth, SSE stream', () => {
  assert.ok(routes, 'server/routes/wa-local.js must exist');
  const idxAuth = routes.indexOf('router.use(requireAuth)');
  assert.ok(idxAuth > 0, 'auth gate must exist');
  for (const r of ["router.get('/status'", "router.post('/start'", "router.post('/stop'", "router.post('/send'", "router.get('/stream'"]) {
    const i = routes.indexOf(r);
    assert.ok(i >= 0, 'route missing: ' + r);
    assert.ok(i > idxAuth, r + ' must sit behind requireAuth');
  }
  assert.match(serverIndex, /app\.use\('\/api\/wa-local'/, 'router must be mounted');
  assert.ok(!serverIndex.includes('/api/whatsapp'), 'the old API must stay unmounted');
  // Inbound events are persisted to the shared log.
  assert.match(routes, /whatsapp_messages/, 'inbound messages go to the shared log');
});

test('frontend: connect/QR/send over the stream — no polling, launcher kept', () => {
  assert.ok(waSrc.includes("'/api/wa-local'"), 'module must target /api/wa-local');
  for (const p of ['/status', '/start', '/stop', '/send', '/stream']) {
    assert.ok(waSrc.includes("'" + p), 'module must call ' + p);
  }
  assert.match(waSrc, /text\/event-stream/, 'the stream must be consumed as event-stream');
  assert.ok(!/\bsetInterval\s*\(/.test(waSrc), 'no polling — events push states');
  assert.ok(!waSrc.includes('/api/whatsapp'), 'never calls the removed API');
  assert.match(waSrc, /web\.whatsapp\.com/, 'the WhatsApp Web fallback must stay');
  assert.match(waSrc, /function\s+renderWhatsApp\s*\(/);
});

test('sendWhatsApp: local engine → official API → WhatsApp Web fallback', () => {
  const fn = mainSrc.slice(mainSrc.indexOf('function sendWhatsApp'));
  const body = fn.slice(0, fn.indexOf('\nfunction ') > 0 ? fn.indexOf('\nfunction ') : 5000);
  assert.match(body, /wa-local\/send/, 'local engine is tried first');
  assert.match(body, /wa-business\/send/, 'official API second');
  assert.match(body, /web\.whatsapp\.com\/send/, 'WhatsApp Web fallback last');
  assert.ok(!body.includes('/api/whatsapp'), 'never calls the removed API');
});

test('i18n: Arabic copy for the local engine', () => {
  const keys = [
    'Local (QR)',
    'Scan the QR with your phone',
    'Start connection',
    'Stop connection',
    'QR ready — scan it with your phone',
    'Connecting…',
    'WhatsApp connected locally.',
    'Local engine disconnected.',
    'Message sent via WhatsApp local engine.'
  ];
  for (const k of keys) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n must carry key: ' + k);
  }
});
