'use strict';
// Phase 2 (user request, 2026-12-13): promotions/notifications to a
// GROUP of customers — a throttled campaign runner with per-recipient
// results, progress over SSE (never polling), a stop control, and a
// hard batch cap. Bulk sends on an unofficial engine carry restriction
// risk, so the cap and the delay are part of the contract, not options.
// Pins:
//  1. runner: validation (1..50 recipients, text required, delay clamp),
//     sequential sends with per-recipient status, sent/failed counts,
//     a final 'done' state, and progress emitted for every step.
//  2. runner: stop marks the campaign stopped and never sends the rest.
//  3. runner: image and document payloads take their own senders.
//  4. routes: auth + validation + list.
//  5. frontend: campaign card, recipient picker, delay input, the SSE
//     handler, i18n keys and the cache-bust.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-campaign.js');
const waLocalSrc = read('server', 'lib', 'wa-local.js');
const routeSrc = read('server', 'routes', 'wa-campaign.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

function fakeDb() {
  const cols = {};
  return {
    collection: (name) => (cols[name] = cols[name] || []),
    insert: async (name, rec) => { (cols[name] = cols[name] || []).push(rec); return rec; },
    update: async (name, id, updates) => {
      const col = cols[name] || [];
      const idx = col.findIndex((r) => String(r.id) === String(id));
      if (idx === -1) return null;
      Object.assign(col[idx], updates, { id: col[idx].id });
      return col[idx];
    }
  };
}

function fakeWaLocal(behavior) {
  const calls = [];
  const b = behavior || {};
  return {
    calls,
    sendText: async (to, text) => { calls.push(['text', to, text]); if (b.fail && b.fail.includes(to)) throw new Error('boom-' + to); return { waMessageId: 'T-' + to }; },
    sendImage: async (to, img, text) => { calls.push(['image', to, text]); if (b.fail && b.fail.includes(to)) throw new Error('boom-' + to); return { waMessageId: 'I-' + to }; },
    sendDocument: async (to, doc, text) => { calls.push(['document', to, doc && doc.name]); if (b.fail && b.fail.includes(to)) throw new Error('boom-' + to); return { waMessageId: 'D-' + to }; },
    emitChat: (ev) => { (b.events = b.events || []).push(ev); }
  };
}

function makeRunner(waLocal, db) {
  const { createCampaignRunner } = require(path.join(ROOT, 'server', 'lib', 'wa-campaign.js'));
  return createCampaignRunner({ waLocal, db, sleep: async () => {} });
}

const RECIPIENTS = [
  { phone: '201000000001', name: 'A' },
  { phone: '201000000002', name: 'B' },
  { phone: '201000000003', name: 'C' }
];

test('campaign runner: validation', () => {
  const runner = makeRunner(fakeWaLocal(), fakeDb());
  assert.throws(() => runner.startCampaign({ recipients: [], text: 'hi' }), /recipient/i, 'no recipients is refused');
  assert.throws(() => runner.startCampaign({ recipients: Array.from({ length: 51 }, (_, i) => ({ phone: '2010' + i })), text: 'hi' }), /50/, 'more than 50 is refused — the anti-ban cap');
  assert.throws(() => runner.startCampaign({ recipients: RECIPIENTS, text: '   ' }), /text/i, 'an empty message is refused');
  const c = runner.startCampaign({ recipients: RECIPIENTS, text: 'hi', delayMs: 1 });
  assert.ok(c.delayMs >= 2000, 'the delay is clamped to a human minimum, got ' + c.delayMs);
  const c2 = runner.startCampaign({ recipients: RECIPIENTS, text: 'hi', delayMs: 999999 });
  assert.ok(c2.delayMs <= 30000, '…and to a sane maximum');
});

test('campaign runner: sequential sends, per-recipient status, final done', async () => {
  const wa = fakeWaLocal({ fail: ['201000000002'] });
  const db = fakeDb();
  const runner = makeRunner(wa, db);
  const c = runner.startCampaign({ recipients: RECIPIENTS, text: 'promo!' });
  await runner.whenIdle(c.id);
  assert.equal(c.status, 'done');
  assert.equal(c.sent, 2, 'two succeeded');
  assert.equal(c.failed, 1, 'one failed');
  assert.deepEqual(c.recipients.map((r) => r.status), ['sent', 'failed', 'sent'], 'per-recipient outcomes in order');
  assert.equal(c.recipients[0].waMessageId, 'T-201000000001', 'the winner keeps its id');
  assert.match(c.recipients[1].error, /boom/, 'the loser keeps the reason');
  assert.equal(wa.calls.length, 3, 'every recipient was attempted exactly once');
  assert.equal(wa.calls[0][1], '201000000001', '…in the given order (sequential, not parallel)');
  assert.equal(wa.calls[1][1], '201000000002');
  assert.equal(wa.calls[2][1], '201000000003');
  assert.ok(db.collection('wa_campaigns').length === 1, 'the campaign is persisted in its own collection');
});

test('campaign runner: stop never sends the remaining recipients', async () => {
  const callsBeforeStop = [];
  const wa = fakeWaLocal();
  const realSend = wa.sendText;
  let runner;
  wa.sendText = async (to, text) => {
    const r = await realSend(to, text);
    callsBeforeStop.push(to);
    if (callsBeforeStop.length === 1) runner.stopCampaign(c.id);
    return r;
  };
  const db = fakeDb();
  runner = makeRunner(wa, db);
  const c = runner.startCampaign({ recipients: RECIPIENTS, text: 'promo' });
  await runner.whenIdle(c.id);
  assert.equal(c.status, 'stopped');
  assert.equal(wa.calls.length, 1, 'only the first recipient was sent before the stop');
  assert.equal(c.recipients[0].status, 'sent');
  assert.ok(c.recipients.slice(1).every((r) => r.status === 'skipped'), 'the rest are marked skipped, not sent');
});

test('campaign runner: duplicate phones are sent once (found live)', async () => {
  const wa = fakeWaLocal();
  const runner = makeRunner(wa, fakeDb());
  const c = runner.startCampaign({
    recipients: [
      { phone: '201121450646', name: 'Customer A' },
      { phone: '201121450646', name: 'Customer B (same number)' },
      { phone: '201000000001', name: 'C' }
    ],
    text: 'promo'
  });
  await runner.whenIdle(c.id);
  assert.equal(wa.calls.length, 2, 'the shared number is sent once, not twice');
  assert.equal(c.recipients.length, 2, 'the campaign counts unique recipients');
  assert.deepEqual(c.recipients.map((r) => r.phone), ['201121450646', '201000000001'], 'first name wins, order preserved');
});

test('campaign runner: image and document use their own senders', async () => {
  const wa = fakeWaLocal();
  const runner = makeRunner(wa, fakeDb());
  const c1 = runner.startCampaign({ recipients: RECIPIENTS.slice(0, 1), text: 'cap', image: 'data:image/jpeg;base64,AAA' });
  await runner.whenIdle(c1.id);
  const c2 = runner.startCampaign({ recipients: RECIPIENTS.slice(0, 1), text: 'cap', document: { data: 'QUJD', name: 'x.pdf', mime: 'application/pdf' } });
  await runner.whenIdle(c2.id);
  assert.equal(wa.calls[0][0], 'image', 'an image payload goes through sendImage');
  assert.equal(wa.calls[1][0], 'document', 'a document payload goes through sendDocument');
});

test('campaign routes: auth, validation, and the list endpoint', async () => {
  assert.match(routeSrc, /requireAuth|requireWa/, 'authenticated');
  assert.match(routeSrc, /waCampaign\.startCampaign|startCampaign\(/, 'delegates to the runner');
  assert.match(waLocalSrc, /emitChat\b[^}]*\}|module\.exports[^}]*emitChat/s, 'wa-local exports emitChat so campaign progress can ride the SSE stream');
  const { startServer, api, login } = require('./helpers/server');
  const srv = await startServer();
  try {
    const noAuth = await api(srv.baseUrl, 'POST', '/api/wa-local/campaigns', { body: { recipients: RECIPIENTS, text: 'x' } });
    assert.equal(noAuth.status, 401, 'unauthenticated is refused');
    const { data: ld } = await login(srv, 'admin', '1234');
    const bad = await api(srv.baseUrl, 'POST', '/api/wa-local/campaigns', { token: ld.token, body: { recipients: [], text: 'x' } });
    assert.equal(bad.status, 400, 'no recipients → 400');
    const noText = await api(srv.baseUrl, 'POST', '/api/wa-local/campaigns', { token: ld.token, body: { recipients: RECIPIENTS, text: ' ' } });
    assert.equal(noText.status, 400, 'empty text → 400');
    const ok = await api(srv.baseUrl, 'POST', '/api/wa-local/campaigns', { token: ld.token, body: { recipients: RECIPIENTS, text: 'promo', delayMs: 2000 } });
    assert.equal(ok.status, 200, 'a valid campaign is accepted, got ' + JSON.stringify(ok.data).slice(0, 120));
    assert.ok(ok.data.campaign && ok.data.campaign.id, 'it returns the campaign id');
    const list = await api(srv.baseUrl, 'GET', '/api/wa-local/campaigns', { token: ld.token });
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.data.campaigns) && list.data.campaigns.length >= 1, 'the history lists it');
  } finally { await srv.stop(); }
});

test('campaign frontend: card, picker, delay, SSE handler, i18n, cache-bust', () => {
  assert.match(waSrc, /wa-campaign-card/, 'the campaigns card exists in the module');
  assert.match(waSrc, /waCampaignOpen\(\)/, 'the compose form opens');
  assert.match(waSrc, /wa-camp-delay/, 'a delay input (anti-ban throttle)');
  assert.match(waSrc, /wa-camp-search/, 'recipient search');
  assert.match(waSrc, /wa-camp-label-filter/, '…and a LABEL filter (uses the new customer labels)');
  assert.match(waSrc, /waCampaignSend\(\)/, 'a confirm-and-send action');
  assert.match(waSrc, /waCampaignStop\(\)/, 'a stop action');
  assert.match(waSrc, /d\.campaign/, 'progress arrives over the SSE event, not polling');
  assert.ok(!/setInterval\s*\(\s*\(\)\s*=>\s*waCamp/.test(waSrc), 'no campaign polling timer');
  for (const key of ['Campaigns', 'New campaign', 'Recipients', 'Message', 'Send campaign', 'Stop', 'Delay (seconds)', 'sent', 'failed', 'Select all']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261216a/, 'whatsapp.js cache-busted for campaigns');
});
