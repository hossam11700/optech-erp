'use strict';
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

const apiGet = async (reqPath) => {
  const res = await fetch(srv.baseUrl + reqPath, { headers: { 'x-auth-token': token } });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
};

async function webhook(reqPath, body) {
  const res = await fetch(srv.baseUrl + reqPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': TEST_WEBHOOK_SECRET },
    body: JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

before(async () => {
  lidMapFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'optech-lidmap-')), 'wa_lid_map.json');
  srv = await startServer({ env: { WA_LID_MAP_FILE: lidMapFile, WHATSAPP_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET } });
  const l = await login(srv, 'admin', '1234');
  token = l.data.token;
});

after(async () => {
  if (srv) await srv.stop();
  try { fs.rmSync(path.dirname(lidMapFile), { recursive: true, force: true }); } catch {}
});

test('status exposes lastInboundMsAgo and it ages with the newest incoming message', async () => {
  // No inbound traffic yet in this fresh DB: field must be absent (— in the UI).
  const s0 = await apiGet('/api/whatsapp/linked-device/status');
  assert.equal(s0.status, 200);
  assert.equal(s0.data.lastInboundMsAgo, undefined, 'no inbound yet => no staleness field');

  // An incoming message arrives now.
  await webhook('/api/whatsapp/webhook-linked', {
    id: 'test_fresh_inbound_1',
    from: '2011555444333',
    to: '201121450646',
    direction: 'incoming',
    type: 'text',
    body: 'fresh message',
    timestamp: Math.floor(Date.now() / 1000)
  });

  const s1 = await apiGet('/api/whatsapp/linked-device/status');
  assert.equal(s1.status, 200);
  assert.ok(
    typeof s1.data.lastInboundMsAgo === 'number' && s1.data.lastInboundMsAgo < 30000,
    'right after arrival the inbound age must be seconds, not minutes'
  );

  // A message with a 2h-old device stamp must NOT lower the freshness: recvTs
  // (server clock) wins, legacy fallback only applies to pre-recvTs rows.
  await webhook('/api/whatsapp/webhook-linked', {
    id: 'test_old_stamp_inbound_1',
    from: '2011555444222',
    to: '201121450646',
    direction: 'incoming',
    type: 'text',
    body: 'old device stamp',
    timestamp: Math.floor((Date.now() - 2 * 3600000) / 1000)
  });
  const s2 = await apiGet('/api/whatsapp/linked-device/status');
  assert.ok(
    s2.data.lastInboundMsAgo < 30000,
    'a backdated stamp must not make the pipeline look stale'
  );

  // Outgoing traffic must not count as inbound freshness.
  await webhook('/api/whatsapp/webhook-linked', {
    id: 'test_outgoing_1',
    from: '201121450646',
    to: '2011999000111',
    direction: 'outgoing',
    type: 'text',
    body: 'outgoing does not refresh inbound age',
    timestamp: Math.floor(Date.now() / 1000)
  });
  const s3 = await apiGet('/api/whatsapp/linked-device/status');
  assert.ok(s3.data.lastInboundMsAgo < 30000, 'outgoing messages must not reset the inbound clock');
});

test('UI monitor strip renders the Last msg cell and turns stale after 10 minutes', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');
  assert.match(ui, /Last msg/, 'strip must show the inbound freshness cell');
  assert.match(ui, /lastInboundMsAgo/, 'strip must consume the status field');
  assert.match(ui, /mins >= 10/, 'staleness threshold must be 10 minutes');
  assert.match(ui, /no inbound message for/, 'stale state must surface as an alert chip');
});
