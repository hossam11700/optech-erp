'use strict';
// Integration test: the /sync delta poll must catch messages whose WhatsApp
// device timestamp is stale (sender clock skew / backdated stamps).
//
// Regression: the UI watermarked with Date.now() while the old /sync compared
// against stored WhatsApp timestamps, so a message arriving NOW with an OLD
// device stamp never crossed the watermark and was invisible until a manual
// refresh. The fix: every stored row carries a server-clock recvTs, /sync
// filters the delta on it, and echoes serverNow so the UI watermark lives on
// the server clock too.
//
// Also pins the LID re-keying path end to end: a webhook POST from a LID-keyed
// chat with a mapping present must be stored under the real customer phone and
// appear in /conversations and /sync convSummaries under that phone.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

let srv;
let token;
const TEST_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef';
let lidMapFile;

// helpers/server.js api() only passes { token, body }, so webhook calls do
// their own fetch to carry the x-webhook-secret header.
async function webhook(method, reqPath, body) {
  const res = await fetch(srv.baseUrl + reqPath, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': TEST_WEBHOOK_SECRET },
    body: JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

// api() only supports token/body; add the extra header here.
const apiWithHeaders = async (method, reqPath, extraHeaders = {}) => {
  const res = await fetch(srv.baseUrl + reqPath, {
    method,
    headers: { 'x-auth-token': token, ...extraHeaders }
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
};

before(async () => {
  // Isolate the LID map so the test never reads/writes production mappings,
  // and pin the webhook secret via env (worker normally receives it the same
  // way when the manager spawns it).
  lidMapFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'optech-lidmap-')), 'wa_lid_map.json');
  srv = await startServer({ env: { WA_LID_MAP_FILE: lidMapFile, WHATSAPP_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET } });
  const l = await login(srv, 'admin', '1234');
  token = l.data.token;
});

after(async () => {
  if (srv) await srv.stop();
  try { fs.rmSync(path.dirname(lidMapFile), { recursive: true, force: true }); } catch {}
});

const REAL_PHONE = '201199988877';
const LID_DIGITS = '159648346861586'; // 15-digit internal serial
const DEVICE_CLOCK_SKEW_MS = 6 * 60 * 60 * 1000; // 6h behind the server clock

test('delta poll catches a late message carrying an old device timestamp', async () => {
  // 1. Establish the watermark from the SERVER's response (as the fixed UI does).
  const first = await apiWithHeaders('GET', '/api/whatsapp/sync?lastTs=0');
  assert.equal(first.status, 200);
  assert.ok(typeof first.data.serverNow === 'number' && first.data.serverNow > 0, '/sync must echo serverNow');
  const watermark = first.data.serverNow;

  // 2. A message arrives NOW but its device stamp is 6 hours in the past —
  //    exactly the backdated case the old watermark logic silently dropped.
  const staleDeviceTs = Math.floor((Date.now() - DEVICE_CLOCK_SKEW_MS) / 1000);
  const wh = await webhook('POST', '/api/whatsapp/webhook-linked', {
    id: 'test_late_backdated_1',
    from: REAL_PHONE,
    to: '201121450646',
    direction: 'incoming',
    type: 'text',
    body: 'late message with stale device clock',
    timestamp: staleDeviceTs
  });
  assert.equal(wh.status, 200);
  assert.equal(wh.data.ok, true);

  // 3. The next delta poll (watermark taken before the arrival) must return it.
  const delta = await apiWithHeaders('GET', `/api/whatsapp/sync?lastTs=${watermark}`);
  assert.equal(delta.status, 200);
  const found = (delta.data.newMsgs || []).find(m => m.id === 'test_late_backdated_1');
  assert.ok(found, 'backdated message must appear in the delta poll');
  assert.ok(delta.data.newCount >= 1);

  // 4. The stored row carries the server receive stamp used by the filter.
  const conv = await apiWithHeaders('GET', `/api/whatsapp/conversation/${REAL_PHONE}`);
  assert.equal(conv.status, 200);
  const row = (conv.data.messages || []).find(m => m.id === 'test_late_backdated_1');
  assert.ok(row, 'conversation history must contain the message');
  assert.ok(
    typeof row.recvTs === 'number' && Math.abs(row.recvTs - Date.now()) < 60000,
    'recvTs must be stamped by the server clock, not the device clock'
  );
});

test('webhook from a LID-keyed chat is stored under the real customer phone', async () => {
  // Seed a learned mapping (as the worker pushes via /lid-map).
  const seeded = await webhook('POST', '/api/whatsapp/lid-map', {
    lid: LID_DIGITS,
    phone: REAL_PHONE
  });
  assert.equal(seeded.status, 200);
  assert.equal(seeded.data.ok, true);

  // Incoming message from the LID-keyed chat with a stale device stamp as well.
  const staleTs = Math.floor((Date.now() - 3600000) / 1000);
  const wh = await webhook('POST', '/api/whatsapp/webhook-linked', {
    id: 'test_lid_incoming_1',
    from: LID_DIGITS + '@lid',
    to: '201121450646',
    direction: 'incoming',
    type: 'text',
    body: 'hello from a lid-keyed chat',
    timestamp: staleTs,
    contactName: 'Mostafa Salah'
  });
  assert.equal(wh.status, 200);

  // The conversation must exist under the REAL phone, not the LID digits.
  const convs = await apiWithHeaders('GET', '/api/whatsapp/conversations');
  assert.equal(convs.status, 200);
  const real = (convs.data.conversations || []).find(c => c.phone === REAL_PHONE);
  assert.ok(real, 'conversation must be keyed by the real phone');
  const lidConv = (convs.data.conversations || []).find(c => String(c.phone).replace(/[^0-9]/g, '') === LID_DIGITS);
  assert.ok(!lidConv, 'no parallel conversation under the raw LID digits');

  // And the fast path (convSummaries in /sync) must agree.
  const sync = await apiWithHeaders('GET', `/api/whatsapp/sync?lastTs=0`);
  assert.ok(sync.data.convSummaries[REAL_PHONE], 'convSummaries must use the real phone');

  // Unmapped LIDs keep their raw digits (nothing dropped, nothing invented).
  const wh2 = await webhook('POST', '/api/whatsapp/webhook-linked', {
    id: 'test_lid_unmapped_1',
    from: '248292344651923@lid',
    to: '201121450646',
    direction: 'incoming',
    type: 'text',
    body: 'from an unmapped lid',
    timestamp: staleTs
  });
  assert.equal(wh2.status, 200);
  const sync2 = await apiWithHeaders('GET', `/api/whatsapp/sync?lastTs=0`);
  assert.ok(
    sync2.data.convSummaries['248292344651923'],
    'unmapped LID must still surface (under its raw digits), never disappear'
  );
});

test('status@broadcast posts never enter the inbox', async () => {
  const wh = await webhook('POST', '/api/whatsapp/webhook-linked', {
    id: 'test_status_post_1',
    from: 'status@broadcast',
    to: '201121450646',
    direction: 'incoming',
    type: 'chat',
    body: '(أستقيموا يرحمكم الله)',
    timestamp: Math.floor(Date.now() / 1000)
  });
  assert.equal(wh.status, 200);
  assert.equal(wh.data.ok, true, 'worker already filters these; server accepts idempotently');

  const sync = await apiWithHeaders('GET', `/api/whatsapp/sync?lastTs=0`);
  const summaries = Object.keys(sync.data.convSummaries || {});
  assert.ok(!summaries.includes('statusbroadcast'), 'status posts must not create a conversation');
});
