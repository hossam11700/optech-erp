'use strict';
// Phase 1 (design 2026-12-19): the uncertainty gate — the auto-reply
// never guesses; unsure answers escalate to the owner's panel, the
// customer gets a neutral holding message, and the owner's answers
// become approved knowledge injected into future prompts.
// Safety contract under test:
//  - confident replies behave exactly as before;
//  - unsure / malformed output escalates (safe default), never invents;
//  - a provider failure stays silent (no false escalations);
//  - one open escalation per chat; the holding message counts toward
//    the 5 replies/chat/hour cap.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-ai.js');
const routeSrc = read('server', 'routes', 'wa-ai.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const mainSrc = read('public', 'js', 'main.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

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
    },
    write: async () => true
  };
}

function makeAi(opts) {
  const o = opts || {};
  const { createWaAi } = require(path.join(ROOT, 'server', 'lib', 'wa-ai.js'));
  const sent = [];
  const emits = [];
  const prompts = [];
  const db = fakeDb(o.dbCols || {
    wa_ai_config: [{ mode: o.mode || 'auto', systemPrompt: 'You are OPTECH sales.' }],
    inventory: [{ id: 'p1', name: 'Horion 75M6A Pro', salePrice: 98999, description: '75 inch 4K' }],
    customers: [{ name: 'Ahmed Ramadan', phone: '201208890756', labels: [] }],
    leads: [],
    activities: [],
    wa_escalations: o.escalations || [],
    wa_approved_answers: o.approved || []
  });
  let llmCalls = 0;
  const ai = createWaAi({
    db,
    waLocal: {
      sendText: async (jid, text) => { sent.push([jid, text]); return { waMessageId: 'X1' }; },
      emitChat: (ev) => { emits.push(ev); }
    },
    executeTool: async (tool, params) => ({ ok: true, summary: 'done ' + tool }),
    complete: async (messages) => {
      llmCalls++;
      prompts.push(messages);
      if (o.llmFn) return o.llmFn();
      if (o.llmError) throw new Error(o.llmError);
      return o.llmJson || JSON.stringify({ reply: 'أهلاً أستاذ أحمد 🙏', action: null, confident: true });
    }
  });
  return { ai, sent, emits, prompts, db, llmCalls: () => llmCalls };
}

const JID = '201208890756@s.whatsapp.net';
const MSG = { id: 'm1', fromMe: false, text: 'كام سعر الشاشة؟', ts: 1 };
const UNSURE = JSON.stringify({ reply: '', action: null, confident: false, question: 'ما سعر الشاشة المطلوبة؟' });

test('gate: unsure answer → escalation + neutral holding message', async () => {
  const { ai, sent, db, emits } = makeAi({ llmJson: UNSURE });
  const handled = await ai.autoReply(JID, MSG);
  assert.equal(handled, true, 'the message was handled by the gate');
  const col = db.collection('wa_escalations');
  assert.equal(col.length, 1, 'one escalation is recorded');
  const esc = col[0];
  assert.equal(esc.status, 'open');
  assert.equal(esc.jid, JID);
  assert.equal(esc.question, 'كام سعر الشاشة؟', "the customer's original words are kept");
  assert.equal(esc.ownerQuestion, 'ما سعر الشاشة المطلوبة؟', "the model's targeted question for the owner");
  assert.equal(sent.length, 1, 'exactly one message goes out');
  assert.equal(sent[0][0], JID, '…to the same chat');
  assert.match(sent[0][1], /هنراجع طلبك ونرد عليك في أقرب وقت/, 'neutral Arabic holding message, no invented facts');
  assert.ok(emits.some((e) => e.escalation && e.escalation.id === esc.id), 'the SSE escalation event is emitted');
  assert.ok(db.collection('activities').length >= 1, 'the escalation is logged as an activity');
});

test('gate: confident answer → normal reply, no escalation', async () => {
  const { ai, sent, db } = makeAi();
  await ai.autoReply(JID, MSG);
  assert.equal(sent.length, 1, 'the reply goes out');
  assert.match(sent[0][1], /أهلاً/);
  assert.equal(db.collection('wa_escalations').length, 0, 'no escalation for a sure answer');
});

test('gate: malformed model output → escalation (safe default)', async () => {
  const { ai, sent, db } = makeAi({ llmJson: 'sorry, no json here' });
  await ai.autoReply(JID, MSG);
  assert.equal(db.collection('wa_escalations').length, 1, 'garbage escalates instead of guessing');
  assert.equal(sent.length, 1, 'only the holding message goes out');
  assert.match(sent[0][1], /هنراجع/);
});

test('gate: provider failure stays silent — no reply, no false escalation', async () => {
  const { ai, sent, db } = makeAi({ llmError: 'AI API error 503: content safety screening' });
  const handled = await ai.autoReply(JID, MSG);
  assert.equal(handled, false);
  assert.equal(sent.length, 0, 'nothing is sent');
  assert.equal(db.collection('wa_escalations').length, 0, 'a provider outage must not queue escalations');
});

test('gate: a clarifying question about the customer is asked directly — no escalation', async () => {
  const { ai, sent, db } = makeAi({
    llmJson: JSON.stringify({ reply: '', action: null, confident: false, questionToCustomer: 'عايز الاستلام من أنهي فرع؟' })
  });
  await ai.autoReply(JID, MSG);
  assert.equal(db.collection('wa_escalations').length, 0, 'a customer clarifier is not an escalation');
  assert.equal(sent.length, 1, 'the clarifying question is sent');
  assert.match(sent[0][1], /أني فرع|أنهي فرع/);
});

test('gate: one open escalation per chat — extra messages append context, no second LLM call', async () => {
  const { ai, sent, db, llmCalls } = makeAi({ llmJson: UNSURE });
  await ai.autoReply(JID, MSG);
  assert.equal(llmCalls(), 1);
  await ai.autoReply(JID, { id: 'm2', fromMe: false, text: 'أنا مستعجل', ts: 2 });
  assert.equal(llmCalls(), 1, 'no second model call while an escalation is open');
  assert.equal(db.collection('wa_escalations').length, 1, 'still one escalation');
  const esc = db.collection('wa_escalations')[0];
  assert.deepEqual(esc.context, ['أنا مستعجل'], "the later message joins the escalation's context");
  assert.equal(sent.length, 1, 'no duplicate holding message');
});

test('gate: the holding message lives under the 5 replies/chat/hour cap', async () => {
  let unsure = false;
  const { ai, sent, db } = makeAi({
    llmFn: () => unsure
      ? JSON.stringify({ reply: '', action: null, confident: false, question: '؟' })
      : JSON.stringify({ reply: 'تمام 🙏', action: null, confident: true })
  });
  for (let i = 0; i < 5; i++) {
    await ai.autoReply(JID, { id: 'm' + i, fromMe: false, text: 'hi ' + i, ts: i });
  }
  assert.equal(sent.length, 5, 'five confident replies went out');
  unsure = true;
  await ai.autoReply(JID, { id: 'm6', fromMe: false, text: 'وسعر التوصيل؟', ts: 6 });
  assert.equal(db.collection('wa_escalations').length, 0, 'the cap refuses before any escalation');
  assert.equal(sent.length, 5, 'and nothing else is sent');
});

test('gate: the owner answer is sent, saved as approved knowledge and closed', async () => {
  const { ai, sent, db, emits } = makeAi({ llmJson: UNSURE });
  await ai.autoReply(JID, MSG);
  const esc = db.collection('wa_escalations')[0];
  const answered = await ai.answerEscalation(esc.id, 'السعر 98999 جنيه', { username: 'admin' });
  assert.equal(answered.status, 'answered');
  assert.equal(answered.sent, true, 'the answer reached the customer');
  assert.equal(answered.answeredBy, 'admin');
  assert.equal(sent.length, 2, 'holding message + answer');
  assert.match(sent[1][1], /98999/, 'the answer text is what goes out');
  const ans = db.collection('wa_approved_answers');
  assert.equal(ans.length, 1, 'the answer becomes approved knowledge');
  assert.equal(ans[0].escalationId, esc.id, 'traceable to its escalation');
  assert.ok(emits.some((e) => e.escalation && e.escalation.status === 'answered'), 'the panel is told');
  await assert.rejects(
    () => ai.answerEscalation(esc.id, 'جواب تاني', { username: 'admin' }),
    /already answered/i,
    'double answer refused'
  );
  const missing = await ai.answerEscalation('esc_nope', 'x', { username: 'admin' }).catch((e) => e);
  assert.equal(missing.code, 'NOT_FOUND', 'missing escalation reports NOT_FOUND for the route');
});

test('gate: dismiss closes without sending', async () => {
  const { ai, sent, db } = makeAi({ llmJson: UNSURE });
  await ai.autoReply(JID, MSG);
  const esc = db.collection('wa_escalations')[0];
  const dismissed = await ai.dismissEscalation(esc.id);
  assert.equal(dismissed.status, 'dismissed');
  assert.equal(sent.length, 1, 'dismiss sends nothing to the customer');
  await assert.rejects(() => ai.answerEscalation(esc.id, 'x', { username: 'admin' }), /already answered|closed/i);
});

test('gate: approved answers and certainty rules are injected into the prompt', async () => {
  const { ai, prompts } = makeAi({
    approved: [{ id: 'ans_1', escalationId: 'esc_1', question: 'كام سعر الشاشة؟', answer: '98999 جنيه', source: 'escalation', createdAt: '2026-12-19', usedCount: 0 }]
  });
  await ai.suggestReply(JID);
  const sys = prompts[0][0].content;
  assert.match(sys, /CERTAINTY GATE/, 'the certainty rules are in the system prompt');
  assert.match(sys, /APPROVED ANSWERS/, 'the approved-answers block is in the system prompt');
  assert.match(sys, /98999 جنيه/, '…with the owner-verified answer itself');
  assert.match(sys, /confident/, 'the output contract mentions the confident flag');
});

test('gate routes: auth, listing, validation and not-found', async () => {
  assert.match(routeSrc, /escalations/, 'the escalation routes exist');
  assert.match(routeSrc, /requireWa/, 'routes are gated on the WhatsApp module');
  const { startServer, api, login } = require('./helpers/server');
  const srv = await startServer();
  try {
    const { data: ld } = await login(srv, 'admin', '1234');
    const token = ld.token;
    const noAuth = await api(srv.baseUrl, 'GET', '/api/wa-ai/escalations');
    assert.equal(noAuth.status, 401, 'unauthenticated is refused');
    const list = await api(srv.baseUrl, 'GET', '/api/wa-ai/escalations', { token });
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.data.escalations), 'the list comes back');
    const empty = await api(srv.baseUrl, 'POST', '/api/wa-ai/escalations/esc_x/answer', { token, body: {} });
    assert.equal(empty.status, 400, 'an empty answer is refused');
    const missing = await api(srv.baseUrl, 'POST', '/api/wa-ai/escalations/esc_missing/answer', { token, body: { answer: 'x' } });
    assert.equal(missing.status, 404, 'a missing escalation is a 404');
    const disp = await api(srv.baseUrl, 'POST', '/api/wa-ai/escalations/esc_missing/dismiss', { token });
    assert.equal(disp.status, 404);
  } finally { await srv.stop(); }
});

test('gate UI: panel inside WhatsApp, SSE handler, bell deep-link, i18n, cache-bust', () => {
  assert.match(waSrc, /wa-esc-card/, 'the escalations panel exists in the WhatsApp section');
  assert.match(waSrc, /wa-esc-badge/, 'the open-count badge');
  assert.match(waSrc, /function waEscLoad/, 'the list loader');
  assert.match(waSrc, /function waEscAnswer/, 'the answer action');
  assert.match(waSrc, /function waEscDismiss/, 'the dismiss action');
  assert.match(waSrc, /d\.escalation/, 'the SSE escalation event is handled on the chat stream');
  assert.match(waSrc, /esc\(e\.question/, 'the customer question is escaped before rendering');
  assert.match(mainSrc, /whatsapp:escalations/, 'the bell deep-links to the escalations panel');
  assert.match(mainSrc, /waEscFocus/, '…and focuses it');
  for (const key of [
    'Agent escalations', 'No pending questions', 'Original question',
    'What the agent needs from you', 'Agent draft', 'Answer the customer',
    'Send answer', 'Dismiss', 'Answer sent to the customer', 'Could not send the answer',
    'Agent escalation', 'Retry sending'
  ]) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261219a/, 'whatsapp.js cache-busted for the gate');
});
