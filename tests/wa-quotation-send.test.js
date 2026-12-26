'use strict';
// Phase 6 (design 2026-12-26): quotation send gate — no quotation
// reaches a customer on WhatsApp until the owner approves the send.
// Route tests run against a real spawned server with a temp DB file,
// never against production data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const routeSrc = read('server', 'routes', 'wa-quotation-sends.js');
const serverIndex = read('server', 'index.js');
const agentSrc = read('server', 'routes', 'ai-agent.js');
const waAiRouteSrc = read('server', 'routes', 'wa-ai.js');
const permsSrc = read('server', 'lib', 'collection-perms.js');
const waAiSrc = read('server', 'lib', 'wa-ai.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const qSrc = read('public', 'js', 'modules', 'quotations.js');
const mainSrc = read('public', 'js', 'main.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('route: mounted, auth-gated, WhatsApp-permission-gated, timer-free', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-quotation-sends',\s*require\('\.\/routes\/wa-quotation-sends'\)\)/);
  assert.match(routeSrc, /router\.use\(requireAuth\)/);
  assert.match(routeSrc, /requireModule\('whatsapp'\)/);
  assert.match(routeSrc, /router\.get\('\/',\s*requireWa/);
  assert.ok(!/setInterval/.test(routeSrc), 'no polling — SSE only');
  assert.ok(permsSrc.includes("wa_quotation_sends: 'whatsapp'"), 'maps onto the whatsapp module');
  assert.ok(!read('server', 'routes', 'data.js').match(/const COLLECTIONS = \[[^\]]+\]/)[0].includes('wa_quotation_sends'), 'not added to the generic write allow-list');
});

test('summary: greeting, 10-item cap, total, validUntil, signature, TAX ID', () => {
  const fn = routeSrc.slice(routeSrc.indexOf('function buildSummary'), routeSrc.indexOf('async function createPending'));
  assert.ok(fn.length > 0, 'buildSummary defined');
  const sandbox = {};
  vm.runInNewContext(fn + '\nthis.buildSummary = buildSummary;', sandbox);
  const items = Array.from({ length: 12 }, (_, i) => ({ desc: 'Product ' + (i + 1), qty: 1, price: 1000 }));
  const q = { id: 'QUO-260001', client: 'Ahmed', phone: '01012345678', validUntil: '2027-01-10', total: 13500, _items: items };
  const s = sandbox.buildSummary(q);
  assert.ok(s.startsWith('أهلاً Ahmed 👋'), 'greeting');
  assert.ok(s.includes('عرض السعر #QUO-260001'), 'quotation number');
  assert.ok(s.includes('• Product 1 × 1 — 1,000 EGP'), 'first item line');
  assert.ok(!s.includes('Product 11'), '11th item omitted');
  assert.ok(s.includes('• و2 أصناف أخرى'), 'overflow line');
  assert.ok(s.includes('الإجمالي: 13,500 EGP'), 'total line (prefers q.total)');
  assert.ok(s.includes('العرض ساري حتى: 2027-01-10'), 'validUntil when set');
  assert.ok(s.includes('— OPTECH IT Solutions'), 'company signature');
  assert.ok(s.includes('الرقم الضريبي: 623-715-449'), 'TAX ID');
  // Empty items, no validUntil, total falls back to the sum of qty × price
  const bare = sandbox.buildSummary({ id: 'Q2', client: 'Sara', _items: [], total: undefined });
  assert.ok(!bare.includes('•'), 'no bullets without items');
  assert.ok(!bare.includes('العرض ساري'), 'no validity line without validUntil');
  assert.ok(bare.includes('الإجمالي: 0 EGP'), 'zero total');
});

test('route: 401 without a token; fresh DB lists are empty', async () => {
  const srv = await startServer();
  try {
    const un = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends');
    assert.equal(un.status, 401);
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const r = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ok: true, pending: [], decided: [] });
  } finally { await srv.stop(); }
});

test('agent: propose_quotation_send tool, add_quotation chain, apply jid, prompt wording', () => {
  assert.match(agentSrc, /name: 'propose_quotation_send'/, 'tool is offered to the model');
  const tool = agentSrc.slice(agentSrc.indexOf("case 'propose_quotation_send'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(tool.length > 0, 'executeTool handles propose_quotation_send');
  assert.match(tool, /canWriteCollection\(user, 'wa_quotation_sends'\)/, 'RBAC like every write tool');
  assert.match(tool, /createPending\(/, 'delegates to the shared queue gate');
  assert.ok(!tool.includes('sendText') && !tool.includes('sendDocument'), 'the tool never sends');

  assert.match(agentSrc, /function executeTool\(tool, params, user, ctx\)/, 'ctx carries the chat jid');
  const addQ = agentSrc.slice(agentSrc.indexOf("case 'add_quotation'"), agentSrc.indexOf("case 'add_inventory_item'"));
  assert.match(addQ, /ctx && ctx\.jid/, 'chain only for chat-driven quotations');
  assert.match(addQ, /createPending\(/, 'reuses the one queue gate');
  assert.match(addQ, /quotationSend/, 'the pending row comes back to the caller');
  assert.match(addQ, /try \{[\s\S]*catch/, 'a queue failure never blocks the save');

  assert.match(waAiRouteSrc, /req\.body\.jid/, '/apply reads the open chat jid');
  assert.match(waAiRouteSrc, /executeTool\(tool, params \|\| \{\}, req\.user,/, 'ctx is forwarded');
  assert.match(waAiRouteSrc, /quotationSend/, 'the pending row is returned to the UI');

  assert.ok(waAiSrc.includes('عرض السعر جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍'), 'holding wording for the customer');
  assert.ok(waAiSrc.includes('NEVER tell the customer the quotation was already sent'), 'never claim already sent');
  assert.ok(waAiSrc.includes('propose_quotation_send'), 'resend path offered in the prompt');
  assert.match(waAiSrc, /exec\(action\.tool, action\.params \|\| \{\}, \{ username: 'ai', role: 'admin' \}, \{ jid \}\)/, 'auto mode passes the chat jid');
});

test('integration: agent add_quotation with jid queues a pending send; propose_quotation_send tool', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const jid = '201012345678@s.whatsapp.net';
    const r = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_quotation', jid, params: { client: 'عميل البوت', phone: '01012345678', items: [{ desc: 'شاشة 55', qty: 1, price: 20000 }] } }
    });
    assert.equal(r.data.ok, true, 'quotation saved');
    assert.ok(r.data.data && r.data.data.id, 'record returned');
    assert.ok(r.data.quotationSend && r.data.quotationSend.id, 'pending send returned with the save');
    assert.equal(r.data.quotationSend.status, 'pending');
    assert.equal(r.data.quotationSend.quotationId, r.data.data.id);
    assert.equal(r.data.quotationSend.jid, jid, 'the open chat jid is the recipient');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(list.data.pending.length, 1, 'the pending row is listed for the owner');
    assert.ok(list.data.pending[0].messageText.includes('أهلاً عميل البوت'), 'Arabic summary pre-built');

    // Same quotation + sendType is guarded; a different sendType is allowed.
    const dup = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_quotation_send', params: { quotationId: r.data.data.id } }
    });
    assert.equal(dup.data.ok, false, 'duplicate guarded');
    assert.match(dup.data.message, /already waiting for approval/i, 'clear duplicate wording');
    const pdf = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_quotation_send', params: { quotationId: r.data.data.id, sendType: 'pdf' } }
    });
    assert.equal(pdf.data.ok, true, 'second sendType queues separately');
    assert.equal(pdf.data.quotationSend.sendType, 'pdf');

    const bad = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_quotation_send', params: { quotationId: 'NO-SUCH-QUO' } }
    });
    assert.equal(bad.data.ok, false, 'unknown quotation rejected');
    assert.match(bad.data.message, /not found/i);
  } finally { await srv.stop(); }
});

test('frontend: quotation-sends card, actions, SSE handler, waAiApply jid, no setInterval', () => {
  assert.ok(waSrc.includes('id="wa-qs-card"'), 'card markup exists');
  assert.ok(waSrc.indexOf('id="wa-qs-card"') > waSrc.indexOf('id="wa-appt-card"'), 'card sits after appointments');
  assert.match(waSrc, /id="wa-qs-badge"/, 'pending badge');
  assert.match(waSrc, /id="wa-qs-pending"/, 'pending list');
  assert.match(waSrc, /id="wa-qs-recent"/, 'recent list');
  for (const fn of ['waQsLoad', 'waQsRender', 'waQsApprove', 'waQsReject', 'waQsEditSave', 'waQsRetry', '_waQsEvent']) {
    assert.match(waSrc, new RegExp('(async )?function ' + fn + '\\('), fn + ' defined as a global function');
  }
  const render = waSrc.slice(waSrc.indexOf('function renderWhatsApp('));
  assert.match(render, /waQsLoad\(\)/, 'card loads on render');
  assert.match(waSrc, /if \(d && d\.quotationSend\) \{ _waQsEvent\(d\.quotationSend\); return; \}/, 'SSE rides the chat stream');
  assert.match(waSrc, /Retry sending/, 'failed sends are retryable from the card');
  assert.match(waSrc, /waEscOpenChat\(/, 'recent rows open the chat');
  assert.match(waSrc, /wa-qs-type-/, 'edit form exposes the send type');
  assert.match(waSrc, /wa-qs-phone-/, 'edit form exposes the phone');
  assert.match(waSrc, /wa-qs-msg-/, 'edit form exposes the message text');

  const apply = waSrc.slice(waSrc.indexOf('async function waAiApply()'), waSrc.indexOf('// ── Agent escalations'));
  assert.match(apply, /jid: _waInbox\.jid \|\| ''/, 'apply forwards the open chat jid');
  assert.match(apply, /Quotation send queued for owner approval/, 'queue toast');
  assert.match(apply, /waQsLoad\(\)/, 'card reloads after apply');
  assert.ok(!/\bsetInterval\s*\(/.test(waSrc), 'SSE only — no polling');
});

test('integration: manual lifecycle — propose, list, approve while offline, retry', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const q = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_quotation', params: { client: 'شركة النيل', phone: '01012345678', items: [{ desc: 'شاشة 55', qty: 2, price: 10000 }] } }
    });
    const qid = q.data.data.id;

    const created = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid } });
    assert.equal(created.status, 200);
    assert.equal(created.data.ok, true);
    const send = created.data.send;
    assert.equal(send.status, 'pending');
    assert.equal(send.sendType, 'text', 'text summary is the default');
    assert.equal(send.quotationId, qid);
    assert.equal(send.phone, '01012345678');
    assert.equal(send.jid, '201012345678@s.whatsapp.net', 'jid derived from the quotation phone');
    assert.equal(send.sent, null, 'nothing sent before approval');
    assert.ok(send.messageText.includes('أهلاً شركة النيل 👋'), 'Arabic summary built');
    assert.ok(send.messageText.includes('الإجمالي: 20,000 EGP'), 'total from the quotation');

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(list.data.pending.length, 1);
    assert.equal(list.data.pending[0].id, send.id);

    // The test server has no live WhatsApp: the decision commits first,
    // the send fails cleanly, and Retry stays available.
    const ap = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap.status, 200);
    assert.equal(ap.data.ok, true);
    assert.equal(ap.data.sent, false, 'offline send reported as failed');
    assert.equal(ap.data.send.status, 'approved', 'the decision is not rolled back');
    assert.equal(ap.data.send.sent, false);

    const after = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(after.data.pending.length, 0, 'left the pending list');
    assert.equal(after.data.decided.length, 1);
    assert.equal(after.data.decided[0].status, 'approved');

    const retry = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + send.id + '/retry', { token: tok, body: {} });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.sent, false, 'still offline');
    assert.equal(retry.data.send.status, 'approved');

    // Retrying anything that is not a failed send is refused.
    const pdf = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid, sendType: 'pdf' } });
    assert.equal(pdf.data.ok, true, 'a different sendType is a separate row');
    assert.equal(pdf.data.send.sendType, 'pdf');
    const bad = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + pdf.data.send.id + '/retry', { token: tok, body: {} });
    assert.equal(bad.status, 409, 'only a failed send can be retried');
    assert.equal(bad.data.code, 'DECIDED');

    // The collection is never writable through the generic data API.
    const generic = await api(srv.baseUrl, 'POST', '/api/db/wa_quotation_sends', { token: tok, body: [] });
    assert.equal(generic.status, 400, 'generic data API refuses the gated collection');
  } finally { await srv.stop(); }
});

test('integration: duplicate guard, phone-less refusal, edit before vs after decision', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const q = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_quotation', params: { client: 'Sara', phone: '01012345678', items: [{ desc: 'شاشة', qty: 1, price: 5000 }] } }
    });
    const qid = q.data.data.id;

    const first = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid } });
    assert.equal(first.data.ok, true);

    const dup = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid } });
    assert.equal(dup.status, 409, 'same quotation + sendType is blocked');
    assert.equal(dup.data.code, 'DUPLICATE');
    assert.match(dup.data.error, /already waiting for approval/i);

    // Edit before the decision: type, phone (re-derives jid) and message.
    const upd = await api(srv.baseUrl, 'PUT', '/api/wa-quotation-sends/' + first.data.send.id, {
      token: tok, body: { sendType: 'pdf', phone: '01111111111', messageText: 'رسالة مخصصة' }
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.send.status, 'pending', 'status is never editable');
    assert.equal(upd.data.send.sendType, 'pdf');
    assert.equal(upd.data.send.phone, '01111111111');
    assert.equal(upd.data.send.jid, '201111111111@s.whatsapp.net', 'phone change re-derives the jid');
    assert.equal(upd.data.send.messageText, 'رسالة مخصصة');

    // A text row is separate from the now-pdf row.
    const text = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid, sendType: 'text' } });
    assert.equal(text.data.ok, true, 'a different sendType queues separately');

    // Decide the pdf row, then edits and the same-type re-propose are refused.
    const ap = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + first.data.send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap.data.send.status, 'approved');
    const late = await api(srv.baseUrl, 'PUT', '/api/wa-quotation-sends/' + first.data.send.id, { token: tok, body: { messageText: 'بعد الموافقة' } });
    assert.equal(late.status, 409, 'decided rows are frozen');
    assert.equal(late.data.code, 'DECIDED');
    const again = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: qid, sendType: 'pdf' } });
    assert.equal(again.status, 409, 'a failed approved send still blocks a duplicate');
    assert.equal(again.data.code, 'DUPLICATE');

    // No phone and no jid: refused before a row is created.
    const bare = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'add_quotation', params: { client: 'بلا رقم', items: [{ desc: 'شاشة', qty: 1, price: 100 }] } }
    });
    const noPhone = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: bare.data.data.id } });
    assert.equal(noPhone.status, 400);
    assert.equal(noPhone.data.code, 'NO_PHONE');
    assert.match(noPhone.data.error, /No phone number/);
  } finally { await srv.stop(); }
});

test('integration: reject stores the note and sends nothing; 404s; delete rules', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const mk = async (phone) => (await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'add_quotation', params: { client: 'عميل', phone, items: [{ desc: 'صنف', qty: 1, price: 1000 }] } }
    })).data.data.id;
    const q1 = await mk('01012345678');
    const q2 = await mk('01098765432');

    const p1 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: q1 } });
    const rej = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + p1.data.send.id + '/reject', { token: tok, body: { note: '  السعر غلط  ' } });
    assert.equal(rej.status, 200);
    assert.equal(rej.data.send.status, 'rejected');
    assert.equal(rej.data.send.ownerNote, 'السعر غلط', 'note trimmed and kept internal');
    assert.equal(rej.data.send.sent, null, 'reject sends nothing to the customer');

    const afterRej = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(afterRej.data.pending.length, 0);
    assert.equal(afterRej.data.decided[0].status, 'rejected');

    // 404s for unknown ids and unknown quotations.
    const noApprove = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/nope/approve', { token: tok, body: {} });
    assert.equal(noApprove.status, 404);
    assert.equal(noApprove.data.code, 'NOT_FOUND');
    const noPut = await api(srv.baseUrl, 'PUT', '/api/wa-quotation-sends/nope', { token: tok, body: { messageText: 'x' } });
    assert.equal(noPut.status, 404);
    const noDel = await api(srv.baseUrl, 'DELETE', '/api/wa-quotation-sends/nope', { token: tok });
    assert.equal(noDel.status, 404);
    const noQuo = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: 'NO-SUCH' } });
    assert.equal(noQuo.status, 404);
    assert.equal(noQuo.data.code, 'NOT_FOUND');

    // Delete: pending is allowed, approved is history.
    const p2 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: q2 } });
    const del = await api(srv.baseUrl, 'DELETE', '/api/wa-quotation-sends/' + p2.data.send.id, { token: tok });
    assert.equal(del.status, 200);
    assert.equal(del.data.ok, true);

    const p3 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { quotationId: q2, sendType: 'pdf' } });
    const ap3 = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + p3.data.send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap3.data.send.status, 'approved');
    const delApproved = await api(srv.baseUrl, 'DELETE', '/api/wa-quotation-sends/' + p3.data.send.id, { token: tok });
    assert.equal(delApproved.status, 409, 'approved sends are history');
    assert.equal(delApproved.data.code, 'DECIDED');
  } finally { await srv.stop(); }
});

test('frontend: all four quotation entry points route through qProposeSend', () => {
  assert.match(qSrc, /async function qProposeSend\(id, sendType\)/, 'the queue helper exists');
  const helper = qSrc.slice(qSrc.indexOf('async function qProposeSend('), qSrc.indexOf('// ═══ Send the quotation to the client on WhatsApp ═══'));
  assert.match(helper, /\/api\/wa-quotation-sends/, 'posts to the gated route');
  assert.match(helper, /DUPLICATE/, 'duplicate reply is handled explicitly');
  assert.match(helper, /This quotation send is already waiting for approval/, 'duplicate toast wording');
  assert.match(helper, /No phone number for this client — add it first/, 'phone checked before queueing');

  const send = qSrc.slice(qSrc.indexOf('async function qSendWhatsApp(btn)'), qSrc.indexOf('// ═══ MOBILE STEPPER WIZARD'));
  assert.ok(!send.includes('web.whatsapp.com'), 'modal no longer opens WhatsApp Web directly');
  assert.ok(!send.includes('/api/wa-local/send'), 'modal no longer sends locally');
  assert.ok(!send.includes('/api/wa-business/send'), 'modal no longer uses the Cloud API directly');
  assert.match(send, /await qProposeSend\(rec\.id,'text'\)/, 'modal queues a text send after saving');

  const done = qSrc.slice(qSrc.indexOf('function qDoneWhatsApp()'), qSrc.indexOf('function qDonePDF()'));
  assert.match(done, /qProposeSend\(qDoneId,'text'\)/, 'done sheet queues a text send');
  assert.ok(done.indexOf('qCloseDoneSheet()') < done.indexOf('qProposeSend('), 'sheet closes before queueing');

  assert.match(mainSrc, /onclick="qProposeSend\('\$\{q\.id\}','text'\)" title="\$\{__\('Send to Customer'\)\}"/, 'row text button queues a send, titled Send to Customer');
  assert.match(mainSrc, /title="\$\{__\('Send PDF via WhatsApp'\)\}" onclick="qProposeSend\('\$\{q\.id\}','pdf'\)"/, 'row PDF button queues a pdf send');
  assert.ok(!/sendWhatsApp\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation rows never send directly');
  assert.ok(!/sendWhatsAppPDF\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation PDF rows never send directly');
  // Invoices, POs and CRM keep the direct senders untouched.
  assert.match(mainSrc, /sendWhatsApp\('\$\{esc\(inv\.phone\|\|''\)\}','Invoice'/, 'invoices untouched');
  assert.match(mainSrc, /function sendWhatsApp\(/, 'shared sender still exists');
  assert.match(mainSrc, /async function sendWhatsAppPDF\(/, 'shared PDF sender still exists');
});

test('i18n: every new quotation-send string is translated to Arabic', () => {
  const keys = [
    'Text', 'Sent', 'Not sent', 'Message preview', 'Hide message', 'Send to Customer',
    'Quotation sends', 'Quotations waiting for your approval before they reach the customer',
    'No pending quotation sends', 'No recent quotation sends',
    'Quotation send queued for owner approval', 'This quotation send is already waiting for approval',
    'Could not queue the quotation send', 'No phone number for this client — add it first',
    'Quotation send approved', 'Quotation send rejected', 'Quotation send updated',
    'Could not update the quotation send', 'Confirm reject', 'Reject reason (optional)'
  ];
  for (const k of keys) {
    const m = i18nSrc.match(new RegExp('"' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"([^"]+)"'));
    assert.ok(m && m[1], 'i18n carries "' + k + '"');
    assert.notEqual(m[1], k, '"' + k + '" is translated');
  }
});

test('pins: i18n.js, main.js, quotations.js, whatsapp.js → 20261226b; style.css stays 20261221a', () => {
  assert.match(indexHtml, /js\/i18n\.js\?v=20261226b/);
  assert.match(indexHtml, /js\/main\.js\?v=20261226b/);
  assert.match(indexHtml, /modules\/quotations\.js\?v=20261226b/);
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261226b/);
  assert.match(indexHtml, /css\/style\.css\?v=20261221a/, 'no CSS added — style pin stays');
  assert.match(indexHtml, /modules\/invoices\.js\?v=20261226a/, 'invoices pin untouched');
  const qr = read('tests', 'wa-quick-replies.test.js');
  assert.ok(qr.includes('modules\\/whatsapp\\.js\\?v=20261226b'), 'cross-suite whatsapp pins moved');
  assert.ok(qr.includes('js\\/i18n\\.js\\?v=20261226b'), 'cross-suite i18n pins moved');
  assert.ok(read('tests', 'wa-appointments.test.js').includes('modules\\/whatsapp\\.js\\?v=20261226b'), 'appointments pin loop moved');
});
