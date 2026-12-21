'use strict';
// Phase 3 (design 2026-12-21): WhatsApp appointments — the AI agent
// proposes demo/visit/pickup slots (propose_appointment) and they park
// as pending until the owner approves, edits or rejects them in the
// WhatsApp section. Route tests run against a real spawned server with
// a temp DB file, never against production data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const routeSrc = read('server', 'routes', 'wa-appointments.js');
const serverIndex = read('server', 'index.js');
const agentSrc = read('server', 'routes', 'ai-agent.js');
const permsSrc = read('server', 'lib', 'collection-perms.js');
const waAiSrc = read('server', 'lib', 'wa-ai.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('route: mounted, auth-gated, WhatsApp-permission-gated', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-appointments',\s*require\('\.\/routes\/wa-appointments'\)\)/);
  assert.match(routeSrc, /router\.use\(requireAuth\)/);
  assert.match(routeSrc, /requireModule\('whatsapp'\)/);
  assert.match(routeSrc, /router\.get\('\/',\s*requireWa/);
  assert.ok(!/setInterval/.test(routeSrc), 'no polling — SSE only');
});

test('route: 401 without a token; fresh DB lists are empty', async () => {
  const srv = await startServer();
  try {
    const un = await api(srv.baseUrl, 'GET', '/api/wa-appointments');
    assert.equal(un.status, 401);
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const r = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, pending: [], upcoming: [] });
  } finally { await srv.stop(); }
});
