'use strict';
// Phase 3 (user request, 2026-12-13): the ERP's AI agent ON WhatsApp —
// draft replies in the thread (suggest), optional guarded auto-reply,
// and CRM actions (quotation / lead / customer) driven by the same
// JSON-tool protocol server/routes/ai-agent.js already uses.
// Safety contract under test:
//  - mode 'off' is the default and refuses to generate anything;
//  - suggest NEVER executes a CRM write, it only proposes;
//  - auto replies only to incoming 1:1 text, never to our own sends,
//    never to groups, and is rate-limited per chat;
//  - every auto reply is logged as an activity.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-ai.js');
const routeSrc = read('server', 'routes', 'wa-ai.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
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
    }
  };
}

function makeAi(opts) {
  const o = opts || {};
  const { createWaAi } = require(path.join(ROOT, 'server', 'lib', 'wa-ai.js'));
  const sent = [];
  const actions = [];
  const prompts = [];
  const db = fakeDb(o.dbCols || {
    wa_ai_config: [{ mode: o.mode || 'suggest', systemPrompt: 'You are OPTECH sales.' }],
    inventory: [{ id: 'p1', name: 'Horion 75M6A Pro', salePrice: 98999, description: '75 inch 4K Android 13 Ram 8 GB' }],
    customers: [{ name: 'Ahmed Ramadan', phone: '201208890756', labels: ['VIP'] }],
    leads: [],
    activities: []
  });
  const ai = createWaAi({
    db,
    waLocal: { sendText: async (jid, text) => { sent.push([jid, text]); return { waMessageId: 'X1' }; } },
    executeTool: async (tool, params) => { actions.push([tool, params]); return { ok: true, summary: 'done ' + tool }; },
    complete: async (messages) => {
      prompts.push(messages);
      return o.llmJson || JSON.stringify({ reply: 'أهلاً أستاذ أحمد، تحت أمرك 🙏', action: null });
    }
  });
  return { ai, sent, actions, prompts, db };
}

const JID = '201208890756@s.whatsapp.net';

test('wa-ai: mode off refuses to generate', async () => {
  const { ai } = makeAi({ mode: 'off' });
  await assert.rejects(() => ai.suggestReply(JID), /off/i, 'off mode refuses');
});

test('wa-ai: suggest builds context and never executes a CRM write', async () => {
  const { ai, actions, prompts } = makeAi({
    llmJson: JSON.stringify({ reply: 'اتفقنا على عرض السعر', action: { tool: 'add_quotation', params: { client: 'Ahmed Ramadan', items: [{ desc: 'Horion 75M6A Pro', qty: 1, price: 98999 }] } } })
  });
  const r = await ai.suggestReply(JID);
  assert.match(r.reply, /عرض السعر/, 'the draft comes back');
  assert.ok(r.action && r.action.tool === 'add_quotation', 'the proposed action is returned for the Apply button');
  assert.equal(actions.length, 0, 'suggest mode must NOT execute the action');
  const sys = prompts[0][0].content;
  assert.match(sys, /Horion 75M6A Pro/, 'the prompt carries the product catalogue');
  assert.match(sys, /98999/, '…with prices, so the model cannot invent them');
  assert.match(sys, /Ram 8 GB/, '…and the REAL spec sheet (p.description), so specs are not hallucinated');
  const userMsg = prompts[0][prompts[0].length - 1].content;
  assert.match(userMsg, /Ahmed Ramadan/, 'the customer is named in the context');
  assert.match(userMsg, /VIP/, '…including their labels (phase 1a pays off)');
});

test('wa-ai: auto replies to incoming text, executes the action, logs it', async () => {
  const { ai, sent, actions, db } = makeAi({
    mode: 'auto',
    llmJson: JSON.stringify({ reply: 'تمام، سجلت طلبك ✅', action: { tool: 'add_lead', params: { name: 'Ahmed Ramadan', phone: '201208890756' } } })
  });
  await ai.autoReply(JID, { id: 'm1', fromMe: false, text: 'عايز أطلب شاشة', ts: 1 });
  assert.equal(sent.length, 1, 'one reply goes out');
  assert.equal(sent[0][0], JID, '…to the same chat');
  assert.match(sent[0][1], /سجلت طلبك/);
  assert.equal(actions.length, 1, 'the CRM action IS executed in auto mode');
  assert.equal(actions[0][0], 'add_lead');
  assert.equal(db.collection('activities').length, 1, 'and it is logged as an activity');
  assert.match(db.collection('activities')[0].desc || '', /AI/i);
});

test('wa-ai: auto guards — off, own messages, groups, rate limit', async () => {
  const off = makeAi({ mode: 'off' });
  await off.ai.autoReply(JID, { fromMe: false, text: 'hi', ts: 1 });
  assert.equal(off.sent.length, 0, 'off mode sends nothing');

  const own = makeAi({ mode: 'auto' });
  await own.ai.autoReply(JID, { fromMe: true, text: 'mine', ts: 1 });
  assert.equal(own.sent.length, 0, 'my own sends never trigger a reply');

  const grp = makeAi({ mode: 'auto' });
  await grp.ai.autoReply('12345@g.us', { fromMe: false, text: 'group msg', ts: 1 });
  assert.equal(grp.sent.length, 0, 'groups are not auto-replied to');

  const limited = makeAi({ mode: 'auto' });
  for (let i = 0; i < 9; i++) {
    await limited.ai.autoReply(JID, { id: 'm' + i, fromMe: false, text: 'question ' + i, ts: i });
  }
  assert.ok(limited.sent.length <= 5, 'the per-chat rate limit holds, got ' + limited.sent.length);
  assert.ok(limited.sent.length >= 1, '…but it did answer the first ones');
});

test('wa-ai routes: config round-trip, mode validation, suggest gating, apply', async () => {
  assert.match(routeSrc, /requireAuth/, 'authenticated');
  const { startServer, api, login } = require('./helpers/server');
  const srv = await startServer();
  try {
    const { data: ld } = await login(srv, 'admin', '1234');
    const token = ld.token;
    const noAuth = await api(srv.baseUrl, 'POST', '/api/wa-ai/suggest', { body: { jid: JID } });
    assert.equal(noAuth.status, 401, 'unauthenticated is refused');

    const cfg = await api(srv.baseUrl, 'GET', '/api/wa-ai/config', { token });
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.mode, 'off', 'the default is OFF, never auto');
    const bad = await api(srv.baseUrl, 'POST', '/api/wa-ai/config', { token, body: { mode: 'yolo' } });
    assert.equal(bad.status, 400, 'an unknown mode is refused');
    const offSuggest = await api(srv.baseUrl, 'POST', '/api/wa-ai/suggest', { token, body: { jid: JID } });
    assert.equal(offSuggest.status, 400, 'suggest while off is refused');

    const on = await api(srv.baseUrl, 'POST', '/api/wa-ai/config', { token, body: { mode: 'suggest', systemPrompt: 'OPTECH sales' } });
    assert.equal(on.status, 200);
    assert.equal(on.data.mode, 'suggest', 'the mode persists');

    // apply uses the real executeTool against the temp database — a
    // lead is created there and nowhere else.
    const applied = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token,
      body: { tool: 'add_lead', params: { name: 'AI Route Test', phone: '201000000000' } }
    });
    assert.equal(applied.status, 200, 'apply executes the tool, got ' + JSON.stringify(applied.data).slice(0, 160));
  } finally { await srv.stop(); }
});

test('wa-ai frontend: card, mode selector, suggest button, i18n, cache-bust', () => {
  assert.match(waSrc, /wa-ai-card/, 'the AI assistant card exists');
  assert.match(waSrc, /wa-ai-mode/, 'a mode selector (off / suggest / auto)');
  assert.match(waSrc, /waAiSuggest\(\)/, 'a suggest-reply action in the thread');
  assert.match(waSrc, /wa-ai-apply|waAiApply/, 'an Apply-action control for CRM writes');
  assert.match(waSrc, /waAiSaveConfig/, 'the config can be saved from the card');
  for (const key of ['AI assistant', 'Off', 'Suggest replies', 'Auto-reply', 'Suggest reply', 'Apply action', 'Save settings']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261216a/, 'whatsapp.js cache-busted for the AI assistant');
});
