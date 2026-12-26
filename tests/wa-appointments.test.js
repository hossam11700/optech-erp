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

test('lifecycle: approve moves to upcoming and mirrors into CRM activities', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const apply = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'propose_appointment', params: { jid: '201234567890@s.whatsapp.net', kind: 'visit', date: '2026-12-28', time: '11:00', address: 'الجيزة', workType: 'صيانة' } }
    });
    const id = apply.data.data.id;

    const ap = await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + id + '/approve', { token: tok, body: {} });
    assert.equal(ap.status, 200);
    assert.equal(ap.data.appointment.status, 'approved');
    assert.equal(ap.data.sent, false, 'no live WhatsApp in tests — the send fails best-effort');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.equal(list.data.pending.length, 0);
    assert.equal(list.data.upcoming.length, 1);

    const data = await api(srv.baseUrl, 'GET', '/api/db', { token: tok });
    const row = (data.data.activities || []).find((a) => String(a.appointmentId) === String(id));
    assert.ok(row, 'approved appointment mirrors into activities');
    assert.equal(row.type, 'appointment');
    assert.equal(row.done, false);
    assert.match(row.desc, /زيارة/, 'Arabic kind label in the CRM row');

    const up = await api(srv.baseUrl, 'PUT', '/api/wa-appointments/' + id, { token: tok, body: { date: '2026-12-29', time: '12:30' } });
    assert.equal(up.status, 200);
    const data2 = await api(srv.baseUrl, 'GET', '/api/db', { token: tok });
    const row2 = (data2.data.activities || []).find((a) => String(a.appointmentId) === String(id));
    assert.equal(row2.date, '2026-12-29', 'the mirror follows the edit');
    assert.equal(row2.time, '12:30');
  } finally { await srv.stop(); }
});

test('lifecycle: reject notes, 404s, 409s and delete rules', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const mk = async (kind, date) => {
      const r = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
        token: tok,
        body: { tool: 'propose_appointment', params: { jid: '20111222333@s.whatsapp.net', kind: kind || 'pickup', date: date || '2026-12-30', time: '09:00', orderRef: 'ORD-9' } }
      });
      return r.data.data.id;
    };

    // 404s
    assert.equal((await api(srv.baseUrl, 'POST', '/api/wa-appointments/999/approve', { token: tok, body: {} })).status, 404);
    assert.equal((await api(srv.baseUrl, 'PUT', '/api/wa-appointments/999', { token: tok, body: { time: '10:00' } })).status, 404);
    assert.equal((await api(srv.baseUrl, 'DELETE', '/api/wa-appointments/999', { token: tok })).status, 404);

    // reject with an owner note
    const a = await mk();
    const rj = await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + a + '/reject', { token: tok, body: { note: 'الخم مش متاح — السبت ١١ص؟' } });
    assert.equal(rj.status, 200);
    assert.equal(rj.data.appointment.status, 'rejected');
    assert.equal(rj.data.appointment.ownerNote, 'الخم مش متاح — السبت ١١ص؟');
    assert.equal(rj.data.sent, false);

    // rejected rows are deletable
    assert.equal((await api(srv.baseUrl, 'DELETE', '/api/wa-appointments/' + a, { token: tok })).status, 200);
    const after = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    assert.ok(!after.data.pending.some((x) => String(x.id) === String(a)), 'deleted row is gone');

    // empty note → neutral fallback, then a second decision is a 409
    const b = await mk('demo', '2026-12-31');
    const rj2 = await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + b + '/reject', { token: tok, body: {} });
    assert.equal(rj2.data.appointment.ownerNote, '', 'empty note → server sends the neutral fallback');
    assert.equal((await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + b + '/approve', { token: tok, body: {} })).status, 409, 'already decided');

    // approved rows are final: no reject, no delete — and PUT never flips status
    const c = await mk('demo', '2027-01-02');
    await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + c + '/approve', { token: tok, body: {} });
    assert.equal((await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + c + '/reject', { token: tok, body: {} })).status, 409);
    assert.equal((await api(srv.baseUrl, 'DELETE', '/api/wa-appointments/' + c, { token: tok })).status, 409, 'approved lives in CRM');
    const put = await api(srv.baseUrl, 'PUT', '/api/wa-appointments/' + c, { token: tok, body: { status: 'rejected', time: '15:00' } });
    assert.equal(put.status, 200);
    assert.equal(put.data.appointment.status, 'approved', 'status in the body is ignored');
    assert.equal(put.data.appointment.time, '15:00', 'editable fields still apply');
  } finally { await srv.stop(); }
});

test('lifecycle source: fixed Arabic templates, SSE emit, best-effort send, mirror cap', () => {
  assert.ok(routeSrc.includes('أكّدنا موعدك ✅'), 'approve template');
  assert.ok(routeSrc.includes('الموعد ده مش متاح عندنا 😔'), 'neutral reject fallback');
  assert.match(routeSrc, /emitChat\(\{\s*appointment:/, 'SSE payload');
  assert.match(routeSrc, /try\s*\{\s*await waLocal\.sendText/, 'send happens after the decision, best-effort');
  assert.match(routeSrc, /_syncActivity/, 'CRM mirror helper');
  assert.match(routeSrc, /type: 'appointment'/);
  assert.match(routeSrc, /acts\.length > 100/, 'mirror respects the 100-record activities cap');
  assert.match(routeSrc, /const EDITABLE = \['date', 'time', 'address', 'workType', 'orderRef', 'items', 'branch', 'product', 'qty', 'notes'\]/, 'status is not editable');
});

test('panel: appointments card, actions and SSE wiring', () => {
  assert.ok(waSrc.includes('id="wa-appt-card"'), 'card exists');
  assert.ok(waSrc.includes('id="wa-appt-badge"'), 'pending badge');
  assert.ok(waSrc.includes('id="wa-appt-pending"'), 'pending list container');
  assert.ok(waSrc.includes('id="wa-appt-upcoming"'), 'upcoming list container');
  for (const fn of ['waApptLoad', 'waApptRender', 'waApptApprove', 'waApptReject', 'waApptEditSave', 'waApptEditToggle', 'waApptRejectToggle', '_waApptEvent']) {
    assert.match(waSrc, new RegExp('function ' + fn + '\\('), fn + ' defined');
  }
  assert.match(waSrc, /function renderWhatsApp[\s\S]*?waApptLoad\(\)/, 'loads with the section');
  assert.ok(waSrc.includes("if (d && d.appointment) { _waApptEvent(d.appointment); return; }"), 'SSE branch');
  assert.ok(waSrc.includes("${__('Approve')}"), 'approve button');
  assert.ok(waSrc.includes("${__('Confirm reject')}"), 'reject confirm button');
  assert.ok(waSrc.includes("__('No pending appointments')"), 'empty state');
  assert.ok(!/setInterval\(/.test(waSrc), 'SSE only — no polling');
});

test('css: appointment rows and kind chips with dark mode', () => {
  assert.match(cssSrc, /\.wa-appt-row\s*\{/);
  assert.match(cssSrc, /\.wa-appt-chip\s*\{/);
  assert.ok(cssSrc.includes('body.dark-mode .wa-appt-row'), 'dark mode row');
});

test('i18n: every appointments string has Arabic', () => {
  for (const key of [
    'Appointments', 'Demos, visits and pickups the AI proposed — approve them to confirm',
    'Approve', 'Reject', 'Reject reason (optional)', 'Confirm reject',
    'No pending appointments', 'No upcoming appointments',
    'Appointment approved', 'Appointment rejected', 'Appointment updated',
    'Could not update the appointment', 'Demo', 'Visit', 'Pickup',
    'Failed to send to the customer'
  ]) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  for (const key of ['Pending', 'Upcoming', 'Edit', 'Save', 'Cancel', 'Open chat']) {
    assert.ok(i18nSrc.includes('"' + key + '":'), 'reused key missing: ' + key);
  }
});

test('pins: whatsapp.js and i18n.js at 20261226b; style.css stays 20261221a', () => {
  assert.match(indexHtml, /js\/i18n\.js\?v=20261226b/);
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261226b/);
  assert.match(indexHtml, /css\/style\.css\?v=20261221a/);
  for (const f of [
    'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-ai.test.js',
    'wa-crm.test.js', 'wa-escalation.test.js', 'wa-inbox-layout.test.js',
    'wa-campaign.test.js', 'wa-voice.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js'
  ]) {
    assert.ok(read('tests', f).includes('modules\\/whatsapp\\.js\\?v=20261226b'), f + ' whatsapp pin bumped');
  }
  for (const f of ['wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-inbox-layout.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js', 'sidebar-collapse.test.js']) {
    assert.ok(read('tests', f).includes('css\\/style\\.css\\?v=20261221a'), f + ' style pin bumped');
  }
  for (const f of ['ai-purchase-client.test.js', 'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js']) {
    assert.ok(read('tests', f).includes('js\\/i18n\\.js\\?v=20261226b'), f + ' i18n pin bumped');
  }
});

// ── Phase 4: learning loop ─────────────────────────────────────
// The owner's approve/reject decisions on the agent's proposals feed
// back in two ways: an OWNER DECISIONS prompt block (this task) and a
// server guard against re-proposing (next task). Prompt tests use the
// createWaAi factory with an in-memory fake db — no server, no LLM.
function fakeDb(extra) {
  const cols = extra || {};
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

function makeAi(opts) {
  const o = opts || {};
  const { createWaAi } = require(path.join(ROOT, 'server', 'lib', 'wa-ai.js'));
  const prompts = [];
  const db = fakeDb(o.dbCols || {});
  const ai = createWaAi({
    db,
    waLocal: {},
    executeTool: async () => ({ ok: true, summary: 'done' }),
    complete: async (messages) => {
      prompts.push(messages);
      return JSON.stringify({ reply: 'تمام يا فندم 🙏', action: null });
    }
  });
  return { ai, prompts, db };
}

const LEARN_JID = '20199887766@s.whatsapp.net';

test('prompt: OWNER DECISIONS block teaches rejections and booked slots', () => {
  assert.ok(waAiSrc.includes('decisionsBlock'), 'helper exists');
  assert.ok(waAiSrc.includes('OWNER DECISIONS (learned — never re-propose what the owner rejected; treat approved slots as booked facts)'), 'block header');
  assert.ok(waAiSrc.includes('const decisions = decisionsBlock();'), 'block is computed once');
  assert.ok(waAiSrc.includes("decisions ? 'OWNER DECISIONS"), 'element is conditional — absent when empty');
});

test('prompt: block appears only with decided rows (factory harness)', async () => {
  const sys = async (dbCols) => {
    const { ai, prompts } = makeAi({
      dbCols: Object.assign({ wa_ai_config: [{ mode: 'suggest', systemPrompt: 'notes' }] }, dbCols)
    });
    await ai.suggestReply(LEARN_JID);
    return prompts[0][0].content;
  };

  // no appointment rows at all → no block
  let s = await sys({});
  assert.ok(!s.includes('OWNER DECISIONS'), 'absent with no rows');

  // pending is NOT a decision → still absent
  s = await sys({ wa_appointments: [{ id: 1, status: 'pending', kind: 'demo', jid: LEARN_JID, date: '2027-01-10', time: '10:00' }] });
  assert.ok(!s.includes('OWNER DECISIONS'), 'absent with pending-only rows');

  // rejected → block with the raw kind, tuple and the owner's note
  s = await sys({ wa_appointments: [{ id: 2, status: 'rejected', kind: 'demo', jid: LEARN_JID, customerName: 'Ahmed', date: '2027-01-10', time: '10:00', ownerNote: 'الخم مش متاح' }] });
  assert.ok(s.includes('OWNER DECISIONS'), 'present with a rejected row');
  assert.ok(s.includes('- REJECTED demo 2027-01-10 10:00 — Ahmed — note: الخم مش متاح'), 'exact rejected line');

  // approved → booked fact wording
  s = await sys({ wa_appointments: [{ id: 3, status: 'approved', kind: 'visit', jid: LEARN_JID, phone: '20111222333', date: '2027-01-12', time: '11:00' }] });
  assert.ok(s.includes('- APPROVED visit 2027-01-12 11:00 — 20111222333 (already booked — state it as fact)'), 'exact approved line (phone fallback)');

  // rejected without a note → no note segment
  s = await sys({ wa_appointments: [{ id: 4, status: 'rejected', kind: 'pickup', jid: LEARN_JID, date: '2027-01-14', time: '09:00', ownerNote: '  ' }] });
  assert.ok(s.includes('- REJECTED pickup 2027-01-14 09:00'), 'line without note');
  assert.ok(!s.includes('note:'), 'empty note adds no segment');
});

test('guard: exact pending/rejected tuple is blocked; a different tuple passes', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const apply = (params) => api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });
    const base = { jid: '20155667788@s.whatsapp.net', kind: 'demo', date: '2027-02-01', time: '10:00' };

    const first = await apply(base);
    assert.equal(first.data.ok, true, first.data.message);

    // exact pending duplicate → blocked with the awaiting-decision summary
    const dupPending = await apply(base);
    assert.equal(dupPending.data.ok, false, 'exact pending tuple is blocked');
    assert.ok(/already proposed and awaiting the owner decision/.test(dupPending.data.message), 'awaiting-decision wording');

    // different date, same chat → allowed (exact-match only)
    const other = await apply(Object.assign({}, base, { date: '2027-02-02' }));
    assert.equal(other.data.ok, true, other.data.message);

    // reject the first, then the exact tuple is blocked with the rejection summary
    const list0 = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    const row = list0.data.pending.find((r) => r.date === '2027-02-01');
    await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + row.id + '/reject', { token: tok, body: {} });
    const dupRejected = await apply(base);
    assert.equal(dupRejected.data.ok, false, 'exact rejected tuple is blocked');
    assert.ok(/the owner rejected this exact slot/.test(dupRejected.data.message), 'rejection wording');

    // no blocked call inserted a row: exactly the two allowed ones exist
    const data = await api(srv.baseUrl, 'GET', '/api/db', { token: tok });
    const rows = (data.data.wa_appointments || []).filter((r) => r.jid === base.jid);
    assert.equal(rows.length, 2, 'blocked proposals inserted nothing');
  } finally { await srv.stop(); }
});

test('guard: an approved exact tuple is allowed (prompt teaches it instead)', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const params = { jid: '20144556677@s.whatsapp.net', kind: 'visit', date: '2027-02-05', time: '13:00' };
    const first = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });
    const id = first.data.data.id;
    await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + id + '/approve', { token: tok, body: {} });

    const again = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });
    assert.equal(again.data.ok, true, 'approved rows do not trigger the guard');
  } finally { await srv.stop(); }
});

test('guard source: duplicate check is scoped to our case and pending||rejected', () => {
  const ours = agentSrc.slice(agentSrc.indexOf("case 'propose_appointment'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(ours.length > 0, 'our switch case is found');
  assert.match(ours, /r\.jid === jid && r\.kind === kind && r\.date === date && r\.time === time/, 'exact tuple match');
  assert.match(ours, /r\.status === 'pending' \|\| r\.status === 'rejected'/, 'only pending and rejected bind');
  assert.match(ours, /dup\.status === 'pending'/, 'summary depends on which state matched');
  assert.ok(!/status === 'approved' \|\|/.test(ours), 'approved never triggers the guard');
});

// ── Phase 5: appointment reminders ─────────────────────────────
// The server pings the customer the evening before (≥20:00 local) an
// APPROVED appointment. Unit tests inject `now` — no timers, no
// waiting. The label map lives in the route (router.KIND_LABEL).
test('reminders: scheduler wired — interval, window, template, boot start/stop', () => {
  const remindSrc = read('server', 'lib', 'wa-remind.js');
  assert.match(remindSrc, /TICK_MS = 60000/, 'one-minute tick');
  assert.match(remindSrc, /\.unref\(\)/, 'never holds the process open');
  assert.match(remindSrc, /SEND_AFTER_HOUR = 20/, 'evening-before window');
  assert.match(remindSrc, /getHours\(\) < SEND_AFTER_HOUR/, 'hour guard');
  assert.match(remindSrc, /setDate\(t\.getDate\(\) \+ 1\)/, 'DST-safe local tomorrow');
  assert.ok(remindSrc.includes('تذكير بموعدك غداً ✅'), 'fixed Arabic template');
  assert.ok(serverIndex.includes("require('./lib/wa-remind').start()"), 'started on boot');
  assert.ok(serverIndex.includes("require('./lib/wa-remind').stop()"), 'stopped on signal');
});

function _remindHarness(rows) {
  const { createReminders } = require(path.join(ROOT, 'server', 'lib', 'wa-remind.js'));
  const sent = [];
  const db = fakeDb({ wa_appointments: rows });
  db.write = async () => {};
  const r = createReminders({ db, waLocal: { sendText: async (jid, text) => { sent.push([jid, text]); } } });
  return { r, sent };
}

test('reminders: a due appointment is reminded exactly once', async () => {
  const row = { id: 1, status: 'approved', jid: '20111223344@s.whatsapp.net', kind: 'visit', date: '2027-03-10', time: '11:00', address: 'الجيزة' };
  const { r, sent } = _remindHarness([row]);

  // now = 2027-03-09 20:30 local → the appointment is "tomorrow"
  const now = new Date(2027, 2, 9, 20, 30);
  assert.equal(await r.checkDue(now), 1, 'one reminder sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], row.jid, 'to the appointment chat');
  assert.ok(sent[0][1].includes('تذكير بموعدك غداً ✅'), 'Arabic template');
  assert.ok(sent[0][1].includes('زيارة'), 'kind label from the route');
  assert.ok(sent[0][1].includes('الجيزة'), 'address segment appended');
  assert.ok(row.reminderSentAt, 'flag set on success');

  assert.equal(await r.checkDue(now), 0, 'second pass sends nothing');
  assert.equal(sent.length, 1, 'idempotent');
});

test('reminders: nothing sends outside the due window', async () => {
  const base = (over) => Object.assign({ id: 9, status: 'approved', jid: '20133445566@s.whatsapp.net', kind: 'demo', date: '2027-03-10', time: '10:00' }, over || {});
  const run = async (rows, now) => {
    const { r, sent } = _remindHarness(rows);
    await r.checkDue(now);
    return sent;
  };
  const evening = new Date(2027, 2, 9, 20, 30); // 20:30 the evening before
  const beforeWindow = new Date(2027, 2, 9, 19, 59);
  const sameDay = new Date(2027, 2, 10, 20, 30); // 20:30 ON appointment day — hour passes, date must not

  assert.equal((await run([base({ status: 'pending' })], evening)).length, 0, 'pending never reminds');
  assert.equal((await run([base({ status: 'rejected' })], evening)).length, 0, 'rejected never reminds');
  assert.equal((await run([base()], sameDay)).length, 0, 'same-day → the approval message was the notice');
  assert.equal((await run([base({ reminderSentAt: '2027-03-09T20:05:00.000Z' })], evening)).length, 0, 'already reminded');
  assert.equal((await run([base()], beforeWindow)).length, 0, 'before 20:00 waits');
  assert.equal((await run([base({ date: '2027-03-11' })], evening)).length, 0, 'day after tomorrow waits');
});

test('reminders: a failed send retries on the next pass', async () => {
  const row = { id: 2, status: 'approved', jid: '20155667788@s.whatsapp.net', kind: 'demo', date: '2027-03-10', time: '09:00' };
  const { createReminders } = require(path.join(ROOT, 'server', 'lib', 'wa-remind.js'));
  const sent = [];
  const db = fakeDb({ wa_appointments: [row] });
  db.write = async () => {};
  let fails = 1;
  const r = createReminders({ db, waLocal: { sendText: async (jid, text) => { if (fails-- > 0) throw new Error('not connected'); sent.push(text); } } });
  const now = new Date(2027, 2, 9, 21, 0);

  assert.equal(await r.checkDue(now), 0, 'first pass fails to send');
  assert.ok(!row.reminderSentAt, 'unmarked → the next tick retries');
  assert.equal(await r.checkDue(now), 1, 'second pass succeeds');
  assert.ok(row.reminderSentAt, 'marked after success');
  assert.equal(sent.length, 1);
});

test('reminders route: single KIND_LABEL source and PUT clears the flag on date change', () => {
  const remindSrc = read('server', 'lib', 'wa-remind.js');
  assert.ok(routeSrc.includes('router.KIND_LABEL = KIND_LABEL'), 'exported for the scheduler');
  assert.ok(!remindSrc.includes('معاينة'), 'the label map is not duplicated in the lib');
  const put = routeSrc.slice(routeSrc.indexOf("router.put('/:id'"), routeSrc.indexOf("router.delete('/:id'"));
  assert.match(put, /next\.date !== undefined && a\.reminderSentAt\) delete a\.reminderSentAt/, 'date change reopens the reminder');
});
