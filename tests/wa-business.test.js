'use strict';
// WhatsApp Business Cloud API (option "ج") — the official Meta API replaces
// the deleted sync engine as the real messaging path, while the WhatsApp Web
// launcher stays as the free fallback. Pins:
//  1. lib: phone normalization, webhook challenge, HMAC signature check,
//     inbound parsing and official Graph request building — zero npm deps.
//  2. routes: the Meta webhook is public (before requireAuth), everything
//     else is auth-gated, config writes are admin-only, status never leaks
//     secrets.
//  3. server: mounted at /api/wa-business with the raw body captured for
//     HMAC verification; /api/whatsapp stays gone.
//  4. frontend: the module drives the API and keeps the launcher fallback;
//     no polling; invoice/quotation buttons prefer the API then fall back.
//  5. i18n: Arabic copy for the new panel.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

let biz = null;
try { biz = require('../server/lib/wa-business'); } catch (_) { biz = null; }

const routes = read('server', 'routes', 'wa-business.js');
const serverIndex = read('server', 'index.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const mainSrc = read('public', 'js', 'main.js');
const i18n = read('public', 'js', 'i18n.js');

test('lib: phone normalization follows the WhatsApp Web rule', () => {
  assert.ok(biz, 'server/lib/wa-business.js must exist');
  assert.equal(biz.normalizePhone('0100 123-4567'), '201001234567');
  assert.equal(biz.normalizePhone('+20 111 222 3333'), '201112223333');
  assert.equal(biz.normalizePhone('201001234567'), '201001234567');
  assert.equal(biz.normalizePhone('not a phone'), '');
});

test('lib: webhook challenge + HMAC signature verification', () => {
  assert.ok(biz, 'server/lib/wa-business.js must exist');
  const cfg = { webhookVerifyToken: 'my-verify-secret', appSecret: 'app-secret-1' };

  assert.equal(
    biz.verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'my-verify-secret', 'hub.challenge': '12345' }, cfg),
    '12345',
    'a valid challenge must be echoed back verbatim'
  );
  assert.equal(biz.verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong' }, cfg), null, 'wrong token rejected');
  assert.equal(biz.verifyChallenge({ 'hub.mode': 'unsubscribe' }, cfg), null, 'wrong mode rejected');
  assert.equal(biz.verifyChallenge({}, { webhookVerifyToken: 'x' }), null, 'missing params rejected');

  const raw = '{"entry":[]}';
  const good = 'sha256=' + crypto.createHmac('sha256', 'app-secret-1').update(raw).digest('hex');
  assert.equal(biz.verifySignature(raw, good, 'app-secret-1'), true, 'valid signature accepted');
  assert.equal(biz.verifySignature(raw, good.replace(/.$/, '0'), 'app-secret-1'), false, 'tampered signature rejected');
  assert.equal(biz.verifySignature(raw, undefined, 'app-secret-1'), false, 'missing signature rejected');
  assert.equal(biz.verifySignature(raw, good, ''), false, 'no app secret configured → fail closed');
});

test('lib: inbound webhook payload parsing (messages + statuses)', () => {
  assert.ok(biz, 'server/lib/wa-business.js must exist');
  const payload = {
    entry: [{
      changes: [{
        value: {
          messages: [{ id: 'wamid.IN1', from: '201001234567', type: 'text', text: { body: 'عايز عرض سعر' }, timestamp: '1700000000' }],
          statuses: [{ id: 'wamid.OUT1', status: 'delivered', timestamp: '1700000010' }]
        }
      }]
    }]
  };
  const out = biz.parseInbound(payload);
  assert.equal(out.messages.length, 1);
  assert.equal(out.messages[0].from, '201001234567');
  assert.equal(out.messages[0].text, 'عايز عرض سعر');
  assert.equal(out.messages[0].waId, 'wamid.IN1');
  assert.equal(out.statuses.length, 1);
  assert.equal(out.statuses[0].status, 'delivered');
  assert.equal(out.statuses[0].waId, 'wamid.OUT1');
  assert.deepEqual(biz.parseInbound({}), { messages: [], statuses: [] }, 'empty payload is safe');
});

test('lib: sendText/sendTemplate build official Graph requests (stubbed fetch)', async () => {
  assert.ok(biz, 'server/lib/wa-business.js must exist');
  assert.equal(biz.isConfigured({}), false, 'no credentials → not configured');
  assert.equal(biz.isConfigured({ phoneNumberId: 'PN1', accessToken: 'T' }), true);

  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.ABC' }] }) };
  };
  const cfg = { phoneNumberId: 'PN123', accessToken: 'TOKEN-1' };

  const res = await biz.sendText(cfg, '201001234567', 'مرحباً', { fetchImpl });
  assert.equal(res.waMessageId, 'wamid.ABC');
  const call = calls[0];
  assert.match(call.url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/PN123\/messages$/);
  assert.equal(call.opts.headers.Authorization, 'Bearer TOKEN-1');
  const body = JSON.parse(call.opts.body);
  assert.equal(body.messaging_product, 'whatsapp');
  assert.equal(body.to, '201001234567');
  assert.equal(body.type, 'text');
  assert.equal(body.text.body, 'مرحباً');

  await biz.sendTemplate(cfg, '201001234567', 'invoice_notice', 'ar', ['INV-42', '5,000'], { fetchImpl });
  const tBody = JSON.parse(calls[1].opts.body);
  assert.equal(tBody.type, 'template');
  assert.equal(tBody.template.name, 'invoice_notice');
  assert.equal(tBody.template.language.code, 'ar');
  assert.deepEqual(tBody.template.components[0].parameters, [
    { type: 'text', text: 'INV-42' }, { type: 'text', text: '5,000' }
  ]);

  // Graph API errors must surface with Meta's message.
  const failing = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Invalid parameter' } }) });
  await assert.rejects(() => biz.sendText(cfg, '201001234567', 'x', { fetchImpl: failing }), /Invalid parameter/);
  await assert.rejects(() => biz.sendText({}, '201001234567', 'x', { fetchImpl }), /not configured/i);
});

test('routes: webhook public (before auth), the rest auth-gated, config admin-only', () => {
  const idxGetHook = routes.indexOf("router.get('/webhook'");
  const idxPostHook = routes.indexOf("router.post('/webhook'");
  const idxAuth = routes.indexOf('router.use(requireAuth)');
  assert.ok(idxGetHook >= 0, 'GET /webhook must exist');
  assert.ok(idxPostHook >= 0, 'POST /webhook must exist');
  assert.ok(idxAuth > 0, 'auth gate must exist');
  assert.ok(idxGetHook < idxAuth, 'GET /webhook must be registered before requireAuth');
  assert.ok(idxPostHook < idxAuth, 'POST /webhook must be registered before requireAuth');

  for (const p of ['/status', '/config', '/send', '/messages', '/templates']) {
    assert.ok(routes.includes(`'${p}'`), 'route ' + p + ' must exist');
  }
  assert.match(routes, /router\.post\('\/config',\s*requireAdmin/, 'saving credentials must be admin-only');
  // The status payload must expose booleans, never raw secrets.
  assert.ok(!/accessToken:\s*cfg\.accessToken|appSecret:\s*cfg\.appSecret/.test(routes), 'no raw secrets in responses');
});

test('server: mounted at /api/wa-business, raw body captured for HMAC', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-business'/, 'router must be mounted');
  assert.ok(!serverIndex.includes('/api/whatsapp'), 'the old API must stay unmounted');
  assert.match(serverIndex, /verify:\s*\(/, 'express.json must capture the raw body (HMAC needs it)');
  assert.match(serverIndex, /rawBody/, 'raw body must be stored on the request');
});

test('frontend module: drives the API and keeps the WhatsApp Web fallback', () => {
  // The module targets /api/wa-business (base literal) and composes the
  // sub-paths as literals: '/status', '/send', '/config', '/messages'.
  assert.ok(waSrc.includes("'/api/wa-business'"), 'module must target /api/wa-business');
  for (const p of ['/status', '/send', '/config', '/messages']) {
    assert.ok(waSrc.includes(p), 'module must call ' + p);
  }
  // Fallback launcher stays (user decision: keep it until the API is live).
  assert.match(waSrc, /web\.whatsapp\.com/, 'the launcher fallback must stay');
  assert.match(waSrc, /function\s+renderWhatsApp\s*\(/);
  assert.ok(!waSrc.includes('/api/whatsapp'), 'never calls the removed API');
  assert.ok(!/\bsetInterval\s*\(/.test(waSrc), 'no polling — refresh on demand');
  // Customer-inbound text from the webhook must be escaped before rendering.
  assert.match(waSrc, /esc\(/, 'message log must escape HTML');
});

test('sendWhatsApp: official API first, WhatsApp Web fallback second', () => {
  const fn = mainSrc.slice(mainSrc.indexOf('function sendWhatsApp'));
  const body = fn.slice(0, fn.indexOf('\nfunction ') > 0 ? fn.indexOf('\nfunction ') : 4000);
  assert.match(body, /wa-business\/send/, 'sendWhatsApp must try the official API');
  assert.match(body, /web\.whatsapp\.com\/send/, 'the WhatsApp Web fallback must stay');
  assert.ok(!body.includes('/api/whatsapp'), 'never calls the removed API');
});

test('i18n: Arabic copy for the Business API panel', () => {
  const keys = [
    'WhatsApp Business (Official)',
    'Connect your WhatsApp Business account',
    'Phone Number ID',
    'Access Token',
    'Webhook Verify Token',
    'App Secret',
    'Save & Connect',
    'Not connected — WhatsApp Web fallback is active',
    'Message sent via WhatsApp Business API.',
    'Recent messages'
  ];
  for (const k of keys) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n must carry key: ' + k);
  }
});
