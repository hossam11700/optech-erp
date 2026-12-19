# WhatsApp AI Uncertainty Gate (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The WhatsApp auto-reply never sends an answer it is not 100% sure of — unsure answers escalate to an owner panel inside the WhatsApp section, the customer gets a neutral holding message, and the owner's answers become approved knowledge injected into future prompts.

**Architecture:** Extend `server/lib/wa-ai.js` (Approach A from the spec) with a certainty gate in `autoReply()`, two new collections in `data/optech.json` (`wa_escalations`, `wa_approved_answers`), three thin routes in `server/routes/wa-ai.js`, and an escalations card + SSE handling in `public/js/modules/whatsapp.js`. The `suggest` mode and all existing safety caps are untouched.

**Tech Stack:** Node.js (node:test + node:assert/strict, source-regex tests), Express, in-process SSE (`sseSend`/`emitChat`), vanilla JS UI, `DbClient.fetch`, i18n via `__()`.

**Spec:** `docs/superpowers/specs/2026-12-19-wa-escalation-gate-design.md` (approved 2026-12-19)

## Global Constraints

- Test baseline before this work: **513/513 green** (`npm test`). Every task ends with the suite still green.
- Never `git add -A` / `git add .` — stage exact paths only. Never stage `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Never edit legacy unloaded `public/js/app.js` or print templates; WooCommerce untouched.
- Every git commit needs explicit user approval (ask at each commit step; may batch).
- Server restart (`launchctl kickstart -k gui/501/com.optech.erp`) needs explicit approval — required once for Tasks 1–2 (server code) before live testing.
- Data safety: never touch `data/optech.json` by hand; `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed.
- Every new user-visible English string in the UI needs an `_LANG_AR` entry in `public/js/i18n.js`.
- Customer-supplied text rendered in HTML must pass `esc()`.
- No `setInterval` polling anywhere — SSE only (escalations ride the existing `chat` event as `{ escalation }`).
- Safety contract retained: `auto` mode stays opt-in (default `off`), 5 replies/chat/hour (holding message counts), `suggest` never writes, every automatic outbound message logged as an activity.
- The holding message is a fixed Arabic literal: `هنراجع طلبك ونرد عليك في أقرب وقت` — no promises, no facts.
- Spec extension documented here: the escalation record also carries **`ownerQuestion`** (the model's targeted question for the owner), alongside the spec's `question` (customer's original words) and `draft`.

---

### Task 1: Certainty gate + escalation store in `server/lib/wa-ai.js`

**Files:**
- Modify: `server/lib/wa-ai.js` (prompt build :84-107, `parseJson` :109-119, `autoReply` :141-170, exports :172)
- Test: `tests/wa-escalation.test.js` (new)

**Interfaces:**
- Consumes: existing `createWaAi({ db, waLocal, executeTool, complete })` factory, `local.sendText(jid, text)`, `local.emitChat(ev)`, `store.collection/insert/write`, `store.collection('activities')` cap pattern.
- Produces (used by Tasks 2–3):
  - `autoReply(jid, msg)` — unchanged signature; now handles the gate internally.
  - `listEscalations()` → `Array` newest-first (open first).
  - `answerEscalation(id, answer, user)` → `Promise<escalation>`; throws `Error` with `.code = 'NOT_FOUND'` when missing, `.code = 'ALREADY_ANSWERED'` when already sent.
  - `dismissEscalation(id)` → `Promise<escalation>`; same `NOT_FOUND` code.
  - Escalation record: `{ id, jid, phone, customerName, question, ownerQuestion, draft, context[], status: 'open'|'answered'|'dismissed', createdAt, answeredAt, answer, answeredBy, sent }`.
  - Approved-answer record: `{ id, escalationId, question, answer, source: 'escalation', createdAt, usedCount }`.

- [ ] **Step 1: Write the failing tests**

Create `tests/wa-escalation.test.js`:

```js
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/wa-escalation.test.js 2>&1 | tail -12`
Expected: FAIL — most tests red (`ai.answerEscalation is not a function`, `wa_escalations` never created, UI/i18n/pin assertions fail). The two provider-failure/silent tests may already pass; that is fine.

- [ ] **Step 3: Implement the gate in `server/lib/wa-ai.js`**

3a. After the `MAX_REPLIES_PER_CHAT_PER_HOUR` constant (line 19), add:

```js
const HOLDING_MESSAGE = 'هنراجع طلبك ونرد عليك في أقرب وقت';
const ESCALATIONS_CAP = 200;
const APPROVED_ANSWERS_CAP = 100;
```

3b. Inside `createWaAi`, after `threadFor` (line 82), add the store helpers:

```js
  // ── Uncertainty gate store ─────────────────────────────────────
  function escalationsCol() { return store.collection('wa_escalations') || []; }
  function approvedCol() { return store.collection('wa_approved_answers') || []; }
  function openEscalationFor(jid) {
    return escalationsCol().find((e) => e && e.jid === jid && e.status === 'open') || null;
  }

  // The owner-verified answers become part of the certainty source: the
  // model may quote them verbatim, nothing else commercial is trusted.
  function approvedBlock() {
    const rows = approvedCol().slice(-20).reverse();
    if (!rows.length) return '(none yet)';
    return rows.map((a) => `- Q: ${a.question}\n  A: ${a.answer}`).join('\n');
  }
```

```js
  async function escalate(jid, question, ownerQuestion, draft) {
    const existing = openEscalationFor(jid);
    if (existing) {
      // One open escalation per chat: later messages become context.
      existing.context = (existing.context || []).concat(String(question || '').slice(0, 300)).slice(-10);
      if (typeof store.write === 'function') await store.write();
      return { escalation: existing, isNew: false };
    }
    const person = customerFor(jid);
    const esc = {
      id: 'esc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      jid,
      phone: String(jid).split('@')[0],
      customerName: (person && person.name) || '',
      question: String(question || '').slice(0, 500),
      ownerQuestion: String(ownerQuestion || '').slice(0, 500),
      draft: String(draft || '').slice(0, 1000),
      context: [],
      status: 'open',
      createdAt: new Date().toISOString(),
      answeredAt: null,
      answer: '',
      answeredBy: null,
      sent: false
    };
    const col = escalationsCol();
    col.push(esc);
    // Cap the log: evict the oldest CLOSED record first, never an open one.
    while (col.length > ESCALATIONS_CAP) {
      const i = col.findIndex((e) => e.status !== 'open');
      if (i === -1) break;
      col.splice(i, 1);
    }
    if (typeof store.write === 'function') await store.write();
    return { escalation: esc, isNew: true };
  }

  async function logEscalationActivity(desc) {
    const acts = store.collection('activities') || [];
    await store.insert('activities', {
      id: Date.now(),
      type: 'ai',
      category: 'work',
      desc,
      date: new Date().toISOString().slice(0, 10),
      done: true,
      created: new Date().toISOString()
    });
    if (acts.length > 100) { acts.splice(0, acts.length - 100); if (typeof store.write === 'function') await store.write(); }
  }

  function emitEscalation(esc) {
    if (typeof local.emitChat === 'function') {
      local.emitChat({ escalation: { id: esc.id, jid: esc.jid, phone: esc.phone, customerName: esc.customerName, question: esc.question, status: esc.status } });
    }
  }

  async function createEscalationAndHold(jid, question, ownerQuestion, draft) {
    const { escalation, isNew } = await escalate(jid, question, ownerQuestion, draft);
    if (isNew) {
      await local.sendText(jid, HOLDING_MESSAGE);
      await logEscalationActivity('AI escalated to owner: ' + (question || '').slice(0, 80));
    }
    emitEscalation(escalation);
    return escalation;
  }

  function listEscalations() {
    const order = { open: 0, answered: 1, dismissed: 2 };
    return escalationsCol().slice()
      .sort((a, b) => (order[a.status] - order[b.status]) || String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 50);
  }

  async function answerEscalation(id, answer, user) {
    const esc = escalationsCol().find((e) => e && e.id === id);
    if (!esc) { const err = new Error('Escalation not found'); err.code = 'NOT_FOUND'; throw err; }
    if (esc.status === 'answered' && esc.sent) { const err = new Error('Escalation already answered'); err.code = 'ALREADY_ANSWERED'; throw err; }
    esc.answer = String(answer || '').trim().slice(0, 4000);
    esc.answeredBy = (user && user.username) || '';
    esc.answeredAt = new Date().toISOString();
    esc.status = 'answered';
    // A failed send keeps sent:false so the panel can retry; the answer
    // itself is still saved (it is the owner's verified knowledge).
    try {
      await local.sendText(esc.jid, esc.answer);
      esc.sent = true;
    } catch (e) {
      esc.sent = false;
      logger.warn('wa-ai.escalation.send_failed', e.message);
    }
    const ans = approvedCol();
    if (!ans.some((a) => a.escalationId === esc.id)) {
      ans.push({
        id: 'ans_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        escalationId: esc.id,
        question: esc.question,
        answer: esc.answer,
        source: 'escalation',
        createdAt: new Date().toISOString(),
        usedCount: 0
      });
      while (ans.length > APPROVED_ANSWERS_CAP) ans.splice(0, 1);
    }
    if (typeof store.write === 'function') await store.write();
    await logEscalationActivity('Owner answered escalation for ' + (esc.customerName || esc.phone));
    emitEscalation(esc);
    return esc;
  }

  async function dismissEscalation(id) {
    const esc = escalationsCol().find((e) => e && e.id === id);
    if (!esc) { const err = new Error('Escalation not found'); err.code = 'NOT_FOUND'; throw err; }
    esc.status = 'dismissed';
    esc.answeredAt = new Date().toISOString();
    if (typeof store.write === 'function') await store.write();
    emitEscalation(esc);
    return esc;
  }
```

3c. Extend `buildMessages` system prompt — replace the `'Output ONLY JSON: {"reply":"...","action":null}'` line (line 94) and append the certainty + approved blocks. The `system` array becomes:

```js
    const system = [
      'You are OPTECH WhatsApp sales assistant (Egyptian displays). Reply in short natural Egyptian Arabic, 1-3 lines, warm and professional.',
      cfg.systemPrompt ? 'Business notes: ' + cfg.systemPrompt : '',
      'Use ONLY the products/prices below; never invent specs, prices, discounts or stock. If the customer clearly orders, action={"tool":"add_quotation","params":{"client":"<name>","items":[{"desc":"<product>","qty":<n>,"price":<price>}]}}; for a new interested contact use add_lead or add_customer with name+phone; otherwise action=null.',
      'CERTAINTY GATE: be 100% sure or escalate — never guess. You may only state commercial facts (price, stock, discount, dates, appointments, policies, order status) that come from the CUSTOMER RECORD, the PRODUCTS list, or the APPROVED ANSWERS below (quote them verbatim). Greetings and basic company info are allowed. When you are not sure: if the missing info is about the customer themselves (name, branch preference, contact details, quantities) output {"reply":"","action":null,"confident":false,"questionToCustomer":"<the exact question to ask the customer>"}; for anything else output {"reply":"","action":null,"confident":false,"question":"<the exact question the owner must answer>"}.',
      'Output ONLY JSON: {"reply":"...","action":null,"confident":true} — or the confident:false forms from the CERTAINTY GATE.',
      'APPROVED ANSWERS (owner-verified — the only trusted commercial source besides the data above):\n' + approvedBlock(),
      'PRODUCTS:\n' + products()
    ].filter(Boolean).join('\n\n');
```

And in the same `buildMessages`, after building `system`, bump usage counters (the block was just injected):

```js
    // The block was injected — count its use (best effort, no gating).
    const rows = approvedCol();
    if (rows.length) { for (const r of rows) r.usedCount = (r.usedCount || 0) + 1; if (typeof store.write === 'function') store.write().catch(() => {}); }
```

Note: `buildMessages` is currently sync and `store.write()` is async — fire-and-forget here is intentional (the prompt must not wait on disk).

3d. Replace `parseJson` (lines 109-119) with the gate-aware version:

```js
  // Parses the model's JSON. The gate contract: confident answers carry
  // a reply; unsure ones carry confident:false with either an owner
  // question or a customer clarifier. Anything unusable comes back as
  // confident:false so the caller escalates instead of guessing.
  function parseJson(text) {
    const cleaned = String(text || '').replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1) return { reply: '', action: null, confident: false, question: '', questionToCustomer: '' };
    let parsed = null;
    try { parsed = JSON.parse(cleaned.slice(start, end + 1)); } catch (_) { return { reply: '', action: null, confident: false, question: '', questionToCustomer: '' }; }
    if (!parsed || typeof parsed !== 'object') return { reply: '', action: null, confident: false, question: '', questionToCustomer: '' };
    const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
    const action = parsed.action && parsed.action.tool ? parsed.action : null;
    if (!reply) {
      // No usable reply: unsure (or garbage) — the gate decides.
      return {
        reply: '',
        action: null,
        confident: false,
        question: String(parsed.question || '').trim(),
        questionToCustomer: String(parsed.questionToCustomer || '').trim()
      };
    }
    return { reply, action, confident: parsed.confident !== false, question: '', questionToCustomer: '' };
  }
```

⚠️ **Behavior note:** `suggestReply` previously threw `'AI returned no JSON object'` / `'AI returned no usable reply'` on garbage. Keep suggest strict — in `suggestReply` (line 121-127) add after `parseJson`:

```js
  async function suggestReply(jid) {
    if (getConfig().mode === 'off') throw new Error('AI assistant is off');
    const raw = await llm(buildMessages(jid));
    const parsed = parseJson(raw);
    if (!parsed.reply) throw new Error('AI returned no usable reply');
    // Suggest mode NEVER executes the action: the user applies it.
    return parsed;
  }
```

3e. Rewrite `autoReply` (lines 141-170):

```js
  async function autoReply(jid, msg) {
    if (!allowed(jid, msg)) return false;
    replyLog.get(jid).push(Date.now());
    // One open escalation per chat: later messages become its context
    // (no second model call, no duplicate holding message).
    const open = openEscalationFor(jid);
    if (open) {
      open.context = (open.context || []).concat(String(msg.text || '').slice(0, 300)).slice(-10);
      if (typeof store.write === 'function') await store.write();
      return false;
    }
    let raw;
    try {
      raw = await llm(buildMessages(jid));
    } catch (e) {
      // Provider down/timeout: stay silent — a real outage must not
      // queue false escalations.
      logger.warn('wa-ai.reply.failed', e.message);
      return false;
    }
    const parsed = parseJson(raw);
    if (parsed.confident === false) {
      try {
        if (parsed.questionToCustomer) {
          // Missing info is about the customer themselves: ask them
          // directly — a clarifier is not an answer, so no invention.
          await local.sendText(jid, parsed.questionToCustomer);
          await logEscalationActivity('AI asked customer: ' + parsed.questionToCustomer.slice(0, 80));
          return true;
        }
        await createEscalationAndHold(jid, msg.text, parsed.question, parsed.reply);
        return true;
      } catch (e) {
        logger.warn('wa-ai.escalation.failed', e.message);
        return false;
      }
    }
    const { reply, action } = parsed;
    if (action && typeof exec === 'function') {
      try {
        await exec(action.tool, action.params || {}, { username: 'ai', role: 'admin' });
      } catch (e) { logger.warn('wa-ai.action.failed', e.message); }
    }
    await local.sendText(jid, reply);
    const acts = store.collection('activities') || [];
    const person = customerFor(jid);
    await store.insert('activities', {
      id: Date.now(),
      type: 'ai',
      category: 'work',
      desc: 'AI replied to ' + (person && person.name ? person.name : jid) + (action ? ' (+ ' + action.tool + ')' : ''),
      date: new Date().toISOString().slice(0, 10),
      done: true,
      created: new Date().toISOString()
    });
    if (acts.length > 100) { acts.splice(0, acts.length - 100); if (typeof store.write === 'function') await store.write(); }
    return true;
  }
```

3f. Update the header comment (lines 1-12) to add a bullet:

```js
//  - the auto-reply has an uncertainty gate: unsure or malformed output
//    escalates to the owner's panel (one open per chat) with a neutral
//    holding message to the customer — it never invents an answer.
```

And the exports (line 172):

```js
  return { getConfig, saveConfig, suggestReply, autoReply, buildMessages, listEscalations, answerEscalation, dismissEscalation };
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/wa-escalation.test.js 2>&1 | tail -10`
Expected: only the UI/routes/pin tests still failing (routes/UI come in Tasks 2–3) — gate unit tests green.
If a gate test fails: check `parseJson` confidence handling first, then that `emitEscalation` guards `local.emitChat`.

- [ ] **Step 5: Run the full suite for regressions**

Run: `cd /Users/hossa/Downloads/optech-erp && npm test > /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-gate-1.out 2>&1; echo "exit=$?"; tail -9 /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-gate-1.out; grep -n "^not ok" /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-gate-1.out | head`
Expected: `exit=0` for the 513 baseline tests (new file's pending Tasks 2–3 tests may fail — if `npm test` fails ONLY in `tests/wa-escalation.test.js`, that is the expected red for this task; all other files must be green). Note: if the new test file makes `npm test` red overall, run `node --test` excluding nothing but confirm via the `^not ok` grep that **only** wa-escalation failures appear.

- [ ] **Step 6: Commit (ask user for approval first)**

```bash
git add server/lib/wa-ai.js tests/wa-escalation.test.js
git commit -m "feat: uncertainty gate for WhatsApp auto-reply escalates instead of guessing"
```

---

### Task 2: Escalation routes in `server/routes/wa-ai.js`

**Files:**
- Modify: `server/routes/wa-ai.js` (after `/apply` route, line 50)
- Test: `tests/wa-escalation.test.js` (the `gate routes` test from Task 1 — already written, currently red)

**Interfaces:**
- Consumes: `waAi.listEscalations()`, `waAi.answerEscalation(id, answer, user)`, `waAi.dismissEscalation(id)` (Task 1), `requireWa = requireModule('whatsapp')` (already defined line 13).
- Produces:
  - `GET /api/wa-ai/escalations` → `{ ok: true, escalations: [...] }`
  - `POST /api/wa-ai/escalations/:id/answer` body `{ answer }` → `{ ok: true, escalation, sent }`; 400 empty, 404 `NOT_FOUND`, 400 `ALREADY_ANSWERED`.
  - `POST /api/wa-ai/escalations/:id/dismiss` → `{ ok: true, escalation }`; 404 `NOT_FOUND`.

- [ ] **Step 1: Confirm the failing test**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/wa-escalation.test.js 2>&1 | grep -A 6 "gate routes"`
Expected: FAIL — `401` expected but routes return 404 (route missing).

- [ ] **Step 2: Implement the routes**

In `server/routes/wa-ai.js`, insert after the `/apply` handler (line 50) and before the `waLocal.onChat` subscription:

```js
// ── Uncertainty-gate escalations (Phase 1) ──────────────────────
// The auto-reply parks unsure answers here; the owner answers from
// the WhatsApp section panel. Answering sends to the customer and
// saves the reply as approved knowledge (wa-ai.answerEscalation).
function _escError(res, e) {
  const status = e && e.code === 'NOT_FOUND' ? 404 : 400;
  res.status(status).json({ ok: false, error: e.message });
}

router.get('/escalations', requireWa, (req, res) => {
  res.json({ ok: true, escalations: waAi.listEscalations() });
});

router.post('/escalations/:id/answer', requireWa, async (req, res) => {
  const answer = String((req.body && req.body.answer) || '').trim();
  if (!answer) return res.status(400).json({ ok: false, error: 'answer is required' });
  try {
    const escalation = await waAi.answerEscalation(req.params.id, answer, req.user);
    res.json({ ok: true, escalation, sent: escalation.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.post('/escalations/:id/dismiss', requireWa, async (req, res) => {
  try {
    const escalation = await waAi.dismissEscalation(req.params.id);
    res.json({ ok: true, escalation });
  } catch (e) { _escError(res, e); }
});
```

- [ ] **Step 3: Run the tests to verify they pass**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/wa-escalation.test.js 2>&1 | tail -10`
Expected: all tests green except the `gate UI` test (Task 3).

- [ ] **Step 4: Commit (ask user for approval first)**

```bash
git add server/routes/wa-ai.js
git commit -m "feat: escalation routes for the WhatsApp uncertainty gate"
```

---

### Task 3: Escalations panel UI + i18n + cache-bust

**Files:**
- Modify: `public/js/modules/whatsapp.js` (SSE handler `_waInboxEvent` :1299-1301, card markup in `renderWhatsApp` after `wa-ai-card` :2262, `waEscLoad()` call next to `waAiLoadConfig()` :2283, new functions block after `waAiApply` :2177)
- Modify: `public/js/main.js` (`openNotifLink` :1793-1800)
- Modify: `public/js/i18n.js` (Arabic entries)
- Modify: `public/index.html` (line 134: `whatsapp.js?v=20261219a`)
- Modify cache-bust pins in: `tests/wa-ai.test.js:166`, `tests/wa-message-actions.test.js:131`, `tests/wa-crm.test.js:184`, `tests/wa-inbox-layout.test.js:106`, `tests/wa-inbox-ux.test.js:168`, `tests/wa-labels.test.js:135`, `tests/wa-voice.test.js:133`, `tests/wa-campaign.test.js:183` — all `20261217a` → `20261219a`
- Test: `tests/wa-escalation.test.js` (`gate UI` test — already written, currently red)

**Interfaces:**
- Consumes: `DbClient.fetch`, `toast`, `esc`, `__`, `addNotification`, `waInboxNotifyOpen`, `showSection`, SSE `chat` event with `{ escalation }` payload (Task 1 emits it), `GET/POST /api/wa-ai/escalations*` (Task 2).
- Produces: globals `waEscLoad()`, `waEscAnswer(id)`, `waEscDismiss(id)`, `waEscOpenChat(jid)`, `waEscFocus()`, `_waEscEvent(d)`; DOM `#wa-esc-card`, `#wa-esc-badge`, `#wa-esc-list`; notification link `whatsapp:escalations`.

- [ ] **Step 1: Confirm the failing UI test**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/wa-escalation.test.js 2>&1 | grep -A 6 "gate UI"`
Expected: FAIL — `wa-esc-card` not found, i18n keys missing, pin is `20261217a`.

- [ ] **Step 2: Add the panel functions in `whatsapp.js`**

Insert after `waAiApply` (line 2177), before `renderWhatsApp`:

```js
// ── Agent escalations (uncertainty gate) ────────────────────────
// Unsure auto-replies park here as open escalations; the owner types
// the answer, it goes to the customer and becomes approved knowledge.
let _waEsc = { list: [], loaded: false };

async function waEscLoad() {
  const r = await DbClient.fetch('/api/wa-ai/escalations');
  if (!r || !r.ok) return;
  _waEsc.list = Array.isArray(r.escalations) ? r.escalations : [];
  _waEsc.loaded = true;
  waEscRender();
}

function waEscRender() {
  const badge = document.getElementById('wa-esc-badge');
  const open = _waEsc.list.filter((e) => e.status === 'open').length;
  if (badge) {
    badge.textContent = open ? String(open) : '';
    badge.style.display = open ? 'inline-flex' : 'none';
  }
  const list = document.getElementById('wa-esc-list');
  if (!list) return;
  if (!_waEsc.list.length) {
    list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No pending questions — the agent comes back when it is unsure')}</div>`;
    return;
  }
  list.innerHTML = _waEsc.list.map((e) => {
    const ctx = (e.context || []).map((t) => `<div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:3px;">${esc(String(t))}</div>`).join('');
    const statusColor = e.status === 'open' ? '#c62828' : '#6b7c71';
    const statusText = e.status === 'open' ? __('Open') : (e.status === 'answered' ? __('Answered') : __('Dismissed'));
    const canAnswer = e.status === 'open' || (e.status === 'answered' && e.sent === false);
    return `<div style="border:1px solid var(--border-color,#e2e8e4);border-radius:10px;padding:12px 14px;margin-top:10px;background:var(--bg-gray,#f8faf9);">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <strong style="font-size:13.5px;color:var(--text-main,#1a241d);">${esc(e.customerName || e.phone || '')}</strong>
        <span style="font-size:11.5px;color:var(--text-muted,#6b7c71);">${esc(e.phone || '')}</span>
        <span style="flex:1;"></span>
        <span style="font-size:11px;font-weight:700;color:${statusColor};">${statusText}</span>
      </div>
      <div style="font-size:12.5px;margin-top:8px;color:var(--text-main,#1a241d);"><b>${__('Original question')}:</b> ${esc(e.question || '')}</div>
      ${e.ownerQuestion ? `<div style="font-size:12.5px;margin-top:4px;color:#c62828;"><b>${__('What the agent needs from you')}:</b> ${esc(e.ownerQuestion)}</div>` : ''}
      ${e.draft ? `<div style="font-size:12.5px;margin-top:4px;color:var(--text-muted,#6b7c71);"><b>${__('Agent draft')}:</b> ${esc(e.draft)}</div>` : ''}
      ${ctx}
      ${canAnswer ? `
        <textarea id="wa-esc-answer-${e.id}" rows="2" dir="auto" placeholder="${__('Answer the customer')}"
          style="width:100%;box-sizing:border-box;margin-top:8px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;">${esc(e.answer || '')}</textarea>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
          <button class="btn-primary" onclick="waEscAnswer('${e.id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${e.status === 'answered' && e.sent === false ? __('Retry sending') : __('Send answer')}</button>
          ${e.status === 'open' ? `<button onclick="waEscDismiss('${e.id}')" style="padding:7px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:transparent;color:var(--text-main,#1a241d);font-size:12.5px;cursor:pointer;">${__('Dismiss')}</button>` : ''}
          <button onclick="waEscOpenChat('${e.jid}')" style="padding:7px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:transparent;color:var(--text-main,#1a241d);font-size:12.5px;cursor:pointer;">${__('Open chat')}</button>
        </div>` : ''}
    </div>`;
  }).join('');
}

async function waEscAnswer(id) {
  const ta = document.getElementById('wa-esc-answer-' + id);
  const answer = ta ? String(ta.value || '').trim() : '';
  if (!answer) { toast(__('Answer the customer'), 'warn'); return; }
  const r = await DbClient.fetch('/api/wa-ai/escalations/' + encodeURIComponent(id) + '/answer', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answer })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not send the answer'), 'error'); return; }
  if (r.sent === false) toast(__('Could not send the answer'), 'error');
  else toast(__('Answer sent to the customer'), 'success');
  waEscLoad();
}

async function waEscDismiss(id) {
  const r = await DbClient.fetch('/api/wa-ai/escalations/' + encodeURIComponent(id) + '/dismiss', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not send the answer'), 'error'); return; }
  waEscLoad();
}

function waEscOpenChat(jid) {
  if (typeof waInboxNotifyOpen === 'function') waInboxNotifyOpen(jid);
}

// The bell deep-link target: jump to the panel in the WhatsApp section.
function waEscFocus() {
  const el = document.getElementById('wa-esc-card');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// SSE: a new escalation rides the chat stream as { escalation }.
function _waEscEvent(d) {
  waEscLoad();
  if (d && d.status === 'open' && typeof addNotification === 'function') {
    const who = d.customerName || d.phone || '';
    addNotification('whatsapp', __('Agent escalation'),
      who + ' — ' + String(d.question || '').slice(0, 70), 'whatsapp:escalations', '');
  }
}
```

- [ ] **Step 3: Wire the SSE handler**

In `_waInboxEvent` (line 1299-1301), after the campaign line add:

```js
  if (d && d.campaign) { _waCampEvent(d.campaign); return; }
  if (d && d.escalation) { _waEscEvent(d.escalation); return; }
```

- [ ] **Step 4: Add the card markup + load call**

In `renderWhatsApp`'s template, insert the card between `wa-ai-card`'s closing `</div>` (line 2262) and `wa-biz-card` (line 2263):

```html
      <div id="wa-esc-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#c62828;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('sparkles')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Agent escalations')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Questions the AI is not sure about come here for your answer')}</div>
          </div>
          <span id="wa-esc-badge" style="display:none;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#c62828;color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center;"></span>
        </div>
        <div id="wa-esc-list" style="margin-top:6px;"></div>
      </div>
```

And next to `waAiLoadConfig();` (line 2283) add `waEscLoad();`.

- [ ] **Step 5: Bell deep-link in `main.js`**

In `openNotifLink` (lines 1793-1800), after `const jid = ...` add the escalations branch:

```js
    const jid = n.link.slice('whatsapp:'.length);
    if (!jid) return;
    if (jid === 'escalations') {
        showSection('whatsapp');
        if (typeof waEscFocus === 'function') waEscFocus();
        return;
    }
    showSection('whatsapp');
    if (typeof waInboxNotifyOpen === 'function') waInboxNotifyOpen(jid);
```

- [ ] **Step 6: Arabic i18n entries**

In `public/js/i18n.js`, next to the existing WhatsApp AI entries (search for `"Suggest reply"`), add:

```js
    "Agent escalations": "تصعيدات الأيجنت",
    "Questions the AI is not sure about come here for your answer": "أسئلة الأيجنت مش متأكد منها بتيجي هنا تجاوبها إنت",
    "No pending questions — the agent comes back when it is unsure": "مفيش أسئلة معلّقة — الأيجنت هيرجعلك لما مش متأكد",
    "Original question": "السؤال الأصلي",
    "What the agent needs from you": "الأيجنت محتاج منك",
    "Agent draft": "مسودة الأيجنت",
    "Answer the customer": "اكتب جوابك للعميل",
    "Send answer": "إرسال الرد",
    "Answer sent to the customer": "تم إرسال الجواب للعميل",
    "Could not send the answer": "تعذر إرسال الجواب",
    "Agent escalation": "تصعيد الأيجنت",
    "Retry sending": "إعادة الإرسال",
    "Open": "مفتوح",
    "Answered": "تم الرد",
    "Dismissed": "متجاهَل"
```

Note: `"Dismiss": "تجاهل"` already exists at `i18n.js:64` — do **not** add a duplicate. Verify with `grep -n '"Dismiss"\|"Open"\|"Answered"' public/js/i18n.js` before editing.

- [ ] **Step 7: Cache-bust + pin updates**

`public/index.html` line 134: `js/modules/whatsapp.js?v=20261217a` → `js/modules/whatsapp.js?v=20261219a`.

Update these pins from `20261217a` to `20261219a` (exact lines listed in Files):
`tests/wa-ai.test.js:166`, `tests/wa-message-actions.test.js:131`, `tests/wa-crm.test.js:184`, `tests/wa-inbox-layout.test.js:106`, `tests/wa-inbox-ux.test.js:168`, `tests/wa-labels.test.js:135`, `tests/wa-voice.test.js:133`, `tests/wa-campaign.test.js:183`.

Command to find any missed pin: `grep -rn "whatsapp.js\\\\?v=20261217a" tests/ public/` — must return nothing after the update.

- [ ] **Step 8: Run the tests to verify they pass**

Run: `cd /Users/hossa/Downloads/optech-erp && node --check public/js/modules/whatsapp.js && node --check public/js/main.js && node --test tests/wa-escalation.test.js 2>&1 | tail -10`
Expected: all `wa-escalation` tests green (12/12).

- [ ] **Step 9: Commit (ask user for approval first)**

```bash
git add public/js/modules/whatsapp.js public/js/main.js public/js/i18n.js public/index.html tests/wa-ai.test.js tests/wa-message-actions.test.js tests/wa-crm.test.js tests/wa-inbox-layout.test.js tests/wa-inbox-ux.test.js tests/wa-labels.test.js tests/wa-voice.test.js tests/wa-campaign.test.js
git commit -m "feat: agent escalations panel inside the WhatsApp section"
```

---

### Task 4: Full suite, restart, live verification

**Files:** none new — verification only (plus fixes if anything is red).

- [ ] **Step 1: Full suite**

Run: `cd /Users/hossa/Downloads/optech-erp && npm test > /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-gate-final.out 2>&1; echo "exit=$?"; tail -9 /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-gate-final.out; grep -n "^not ok" /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-gate-final.out | head`
Expected: `exit=0`, **525/525** (513 baseline + 12 new). If the suite hangs (defunct node children), kill and re-run.

- [ ] **Step 2: Ask the user for server restart approval, then restart**

```bash
launchctl kickstart -k gui/501/com.optech.erp && sleep 4 && curl -s -o /dev/null -w "health=%{http_code}\n" http://localhost:3000/
```
Expected: `health=200`. (Ask approval first — hard constraint.)

- [ ] **Step 3: Live test the gate in the browser**

Browser tab `tab_f75e11b1-8d32-4b34-9357-f247b8f1007c`, login `admin`/`1234` if the session dropped, then (no DB writes, no customer sends beyond test accounts you control):

1. Reload with cache-bust, confirm `whatsapp.js?v=20261219a` loaded.
2. Open the WhatsApp section — the «تصعيدات الأيجنت» card exists with empty state.
3. Set AI mode to `auto` **only for the test** (restore `suggest` afterwards — the live `wa_ai_config.mode` must end as it was: `suggest`).
4. Drive a unit-level escalation against the live server instead of a real customer: easier — use the panel APIs from the page console:
   - `DbClient.fetch('/api/wa-ai/escalations')` → 200, `[]`.
   - Simulate by posting a fake? No — the store is server-side; instead verify the panel renders an empty state and the badge is hidden, and verify the routes answer 400/404 correctly from the console.
5. If a real WhatsApp test chat is available (your own number), send a message whose answer requires unknown pricing while `auto` is on → expect: neutral holding message in the chat, a red badge on the panel, a bell notification «تصعيد الأيجنت», panel card with the question → type an answer → «إرسال الرد» → the answer lands in the chat, status flips to answered, and `wa_approved_answers` gained a row (check via `GET /api/wa-ai/escalations`).
6. **Restore `wa_ai_config.mode` to `suggest`** after the test and confirm via `GET /api/wa-ai/config`.
7. Confirm data safety: `node -e` check that `customers` count and `invoices` count are unchanged (121 / 19) unless the live test legitimately created something you expected.

- [ ] **Step 4: Report results and ask for commit/push approval if anything changed**

If Step 1–3 produced fixes, stage exact paths only and ask for commit approval. Ask separately for push approval.

---

## Self-Review (executed at write time)

1. **Spec coverage:** gate in auto only ✓ (Task 1 `allowed()` untouched + gate inside `autoReply`); certainty sources ✓ (prompt CERTAINTY GATE + APPROVED ANSWERS); holding message ✓; clarifying-to-customer ✓ (`questionToCustomer`); one-open-per-chat ✓; answer→send+save+close ✓; panel in WhatsApp ✓; bell ✓; caps ✓ (holding under 5/hour test); malformed→escalate ✓; provider-down silent ✓; i18n ✓; SSE-only ✓; esc() ✓; 9 spec tests → 12 concrete tests ✓; `auto` default off ✓ (no config change).
2. **Placeholders:** none — every step carries full code and exact commands.
3. **Type consistency:** `listEscalations/answerEscalation/dismissEscalation` names identical across Tasks 1–2; `escalation` SSE payload fields (`id,jid,phone,customerName,question,status`) match `_waEscEvent` usage; DOM ids `wa-esc-card/badge/list/answer-<id>` consistent; `NOT_FOUND` code matches route mapping; pin value `20261219a` identical in index.html + 8 test files + the new UI test.
