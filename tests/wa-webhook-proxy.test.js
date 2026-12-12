'use strict';
// The webhook-only proxy (server/webhook-proxy.js) is what the public
// tunnel points at, so the ERP itself is never exposed: cloudflared →
// proxy :3001 → only /api/wa-business/webhook → ERP :3000. Everything
// else gets a 404 and never reaches the ERP.
//
// Contract under test (decided with the user 2026-12-12):
//  1. GET/POST on the webhook path are forwarded with the query string
//     intact (Meta's verification challenge lives in the query).
//  2. Any other path — including lookalikes such as /webhook-evil —
//     is a local 404 and the upstream is NEVER called.
//  3. The POST body arrives byte-identical: Meta's X-Hub-Signature-256
//     is an HMAC over the raw bytes, so a single re-encoded byte would
//     break every inbound message. Arabic text + non-UTF8 bytes prove it.
//  4. Only GET/POST are allowed; the signature header survives; the
//     client's cookies/authorization are NOT forwarded.
//  5. A dead upstream yields 502, not a hung socket.
//  6. Zero npm dependencies (built-in http only) and requiring the
//     module must not start listening (tests import it).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const proxySrc = fs.readFileSync(path.join(ROOT, 'server', 'webhook-proxy.js'), 'utf8');
const { createWebhookProxy } = require(path.join(ROOT, 'server', 'webhook-proxy.js'));

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}
function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}
async function setup() {
  const seen = [];
  const upstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      const isVerify = req.url.includes('hub.challenge=');
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(isVerify ? 'CHALLENGE-OK' : 'UPSTREAM-OK');
    });
  });
  const upPort = await listen(upstream);
  const proxy = createWebhookProxy({ target: 'http://127.0.0.1:' + upPort });
  const proxyPort = await listen(proxy);
  return {
    seen,
    url: 'http://127.0.0.1:' + proxyPort,
    async stop() { await close(proxy); await close(upstream); }
  };
}

test('proxy: the webhook path is forwarded with its query string', async () => {
  const t = await setup();
  try {
    const r = await fetch(t.url + '/api/wa-business/webhook?hub.mode=subscribe&hub.verify_token=abc&hub.challenge=12345');
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'CHALLENGE-OK', 'the upstream challenge answer comes back verbatim');
    assert.equal(t.seen.length, 1);
    assert.equal(t.seen[0].method, 'GET');
    assert.ok(t.seen[0].url.includes('hub.verify_token=abc'), 'the query survives');
    assert.ok(t.seen[0].url.includes('hub.challenge=12345'), '…including the challenge');
    assert.equal(t.seen[0].body.length, 0, 'no body on a GET');
  } finally { await t.stop(); }
});

test('proxy: everything else is a local 404 and never reaches the ERP', async () => {
  const t = await setup();
  try {
    const paths = [
      '/', '/api/auth/login', '/api/wa-business/status', '/api/wa-business/config',
      '/api/wa-local/chats', '/api/wa-business/webhook-evil', '/api/wa-business/webhook/evil',
      '/index.html', '/api/wa-business/webhookX'
    ];
    for (const p of paths) {
      const r = await fetch(t.url + p);
      assert.equal(r.status, 404, p + ' must not be exposed');
    }
    assert.equal(t.seen.length, 0, 'not one of them reached the ERP');
  } finally { await t.stop(); }
});

test('proxy: POST body is byte-identical and the signature header survives', async () => {
  const t = await setup();
  try {
    const arabic = Buffer.from('{"entry":[{"changes":[{"value":{"messages":[{"text":{"body":"المواصفات مطلوبة"}}]}}]}]}', 'utf8');
    const raw = Buffer.concat([arabic, Buffer.from([0, 1, 2, 250, 255])]);
    const r = await fetch(t.url + '/api/wa-business/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': 'sha256=' + 'ab'.repeat(32),
        'Cookie': 'session=should-not-leak',
        'Authorization': 'Bearer should-not-leak'
      },
      body: raw
    });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'UPSTREAM-OK');
    assert.equal(t.seen.length, 1);
    const got = t.seen[0];
    assert.equal(got.method, 'POST');
    assert.ok(got.body.equals(raw), 'the raw bytes are identical — HMAC depends on it');
    assert.equal(got.headers['x-hub-signature-256'], 'sha256=' + 'ab'.repeat(32), 'Meta’s signature header is forwarded');
    assert.equal(got.headers['content-type'], 'application/json');
    assert.equal(Number(got.headers['content-length']), raw.length, 'the length matches the bytes');
    assert.equal(got.headers['cookie'], undefined, 'client cookies are not forwarded');
    assert.equal(got.headers['authorization'], undefined, 'client authorization is not forwarded');
  } finally { await t.stop(); }
});

test('proxy: only GET and POST are allowed', async () => {
  const t = await setup();
  try {
    for (const method of ['DELETE', 'PUT', 'PATCH']) {
      const r = await fetch(t.url + '/api/wa-business/webhook', { method });
      assert.ok(r.status === 404 || r.status === 405, method + ' is rejected, got ' + r.status);
    }
    assert.equal(t.seen.length, 0, 'none reached the ERP');
  } finally { await t.stop(); }
});

test('proxy: a dead upstream returns 502 instead of hanging', async () => {
  const proxy = createWebhookProxy({ target: 'http://127.0.0.1:9', timeoutMs: 1500 });
  const port = await listen(proxy);
  try {
    const r = await fetch('http://127.0.0.1:' + port + '/api/wa-business/webhook?hub.challenge=1');
    assert.equal(r.status, 502);
    assert.match(await r.text(), /bad gateway|upstream/i);
  } finally { await close(proxy); }
});

test('proxy: no npm dependencies and no listen on require', () => {
  const requires = [...proxySrc.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
  for (const r of requires) {
    assert.ok(r.startsWith('node:') || ['http', 'https', 'url', 'path', 'fs'].includes(r), 'only node builtins, got ' + r);
  }
  assert.match(proxySrc, /require\.main === module/, 'listening is gated behind main');
  assert.match(proxySrc, /127\.0\.0\.1/, 'the listener binds to loopback, not the LAN');
  assert.ok(!/0\.0\.0\.0/.test(proxySrc), 'never binds to every interface');
  assert.match(proxySrc, /WA_PROXY_PORT|3001/, 'the default port is the documented 3001');
});
