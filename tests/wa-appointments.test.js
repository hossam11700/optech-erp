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

test('tool: propose_appointment always parks as pending and validates', () => {
  assert.match(agentSrc, /name: 'propose_appointment'/, 'tool is offered to the model');
  // Scope every assertion to OUR switch case — other tools already use
  // status:'pending', so whole-file matches would pass without this code.
  const ours = agentSrc.slice(agentSrc.indexOf("case 'propose_appointment'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(ours.length > 0, 'executeTool handles it');
  assert.match(ours, /status: 'pending',/, 'status is forced server-side');
  assert.ok(!ours.includes('params.status'), 'a model-passed status is never read');
  assert.match(ours, /\['demo', 'visit', 'pickup'\]\.includes\(kind\)/, 'kind enum');
  assert.match(ours, /\\d\{4\}-\\d\{2\}-\\d\{2}\$\/\.test\(date\)/, 'date format checked');
  assert.match(ours, /canWriteCollection\(user, 'wa_appointments'\)/, 'RBAC like every write tool');
  assert.match(ours, /proposal: \{ kind, date, time \}/, 'original proposal kept for the learning loop');
  assert.ok(permsSrc.includes("wa_appointments: 'whatsapp'"), 'maps onto the whatsapp module');
});

test('prompt: appointment proposal instruction with owner-approval wording', () => {
  assert.ok(waAiSrc.includes('propose_appointment'), 'the tool is offered in the prompt');
  assert.ok(waAiSrc.includes('بعد موافقة الإدارة'), 'holding wording for the customer');
  assert.ok(waAiSrc.includes('NEVER tell the customer the appointment is confirmed'), 'no confirmation claim');
  assert.ok(waAiSrc.includes('questionToCustomer'), 'missing details go back to the customer');
});

test('integration: the tool proposes a pending appointment; bad params are rejected', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const apply = (params) => api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });

    const bad = await apply({ jid: '20100@s.whatsapp.net', kind: 'demo', date: '25/12/2026' });
    assert.equal(bad.data.ok, false, 'missing time + wrong date format rejected');
    assert.ok(/jid/.test(bad.data.message), 'the error names the required fields');

    const ok = await apply({ jid: '20101112233@s.whatsapp.net', kind: 'demo', date: '2026-12-25', time: '14:00', address: 'المنصورة' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.ok, true, ok.data.message);
    assert.equal(ok.data.data.status, 'pending', 'server forces pending');
    assert.equal(ok.data.data.kind, 'demo');
    assert.ok(ok.data.data.proposal, 'proposal snapshot stored');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.equal(list.data.pending.length, 1, 'shows under pending');
    assert.equal(list.data.upcoming.length, 0, 'pending never shows as upcoming');
    assert.equal(list.data.pending[0].address, 'المنصورة');
  } finally { await srv.stop(); }
});
