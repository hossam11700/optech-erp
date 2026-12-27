'use strict';
// Phase 2 (design 2026-12-20): local WhatsApp quick replies — CRUD over
// the existing whatsapp_quick_replies collection, a "/" picker in the
// composer, a management card, and an owner-trusted agent prompt block.
// Route tests run against a real spawned server with a temp DB file,
// never against production data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const routeSrc = read('server', 'routes', 'wa-quick-replies.js');
const serverIndex = read('server', 'index.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const waAiSrc = read('server', 'lib', 'wa-ai.js');
const cssSrc = read('public', 'css', 'style.css');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('route: mounted, auth-gated, WhatsApp-permission-gated', () => {
  assert.match(serverIndex, /app\.use\('\/api\/wa-quick-replies',\s*require\('\.\/routes\/wa-quick-replies'\)\)/);
  assert.match(routeSrc, /router\.use\(requireAuth\)/);
  assert.match(routeSrc, /requireModule\('whatsapp'\)/);
  assert.match(routeSrc, /router\.get\('\/'/);
  assert.match(routeSrc, /router\.post\('\/',\s*requireWa/);
  assert.match(routeSrc, /router\.put\('\/:id',\s*requireWa/);
  assert.match(routeSrc, /router\.delete\('\/:id',\s*requireWa/);
});

test('route: unauthenticated requests are rejected with 401', async () => {
  const srv = await startServer();
  try {
    const r = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies');
    assert.equal(r.status, 401);
    const w = await api(srv.baseUrl, 'POST', '/api/wa-quick-replies', { body: { shortcut: '/x', text: 'hi' } });
    assert.equal(w.status, 401);
  } finally { await srv.stop(); }
});

test('route: CRUD over HTTP persists and sorts', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const empty = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies', { token: tok });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data, { ok: true, replies: [] });

    const a = await api(srv.baseUrl, 'POST', '/api/wa-quick-replies', {
      token: tok, body: { shortcut: '/order', text: 'للطلب ابعت اسم المنتج', category: 'sales' }
    });
    assert.equal(a.status, 201);
    assert.ok(a.data.ok && a.data.reply.id.startsWith('qr_'), 'id is server-generated');
    assert.equal(a.data.reply.shortcut, '/order');
    assert.equal(a.data.reply.category, 'sales');

    const b = await api(srv.baseUrl, 'POST', '/api/wa-quick-replies', {
      token: tok, body: { shortcut: '/address', text: 'العنوان: المنصورة' }
    });
    assert.equal(b.status, 201);

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies', { token: tok });
    assert.deepEqual(list.data.replies.map((r) => r.shortcut), ['/address', '/order'], 'sorted by shortcut');

    const up = await api(srv.baseUrl, 'PUT', '/api/wa-quick-replies/' + a.data.reply.id, {
      token: tok, body: { shortcut: '/order', text: 'نص محدث', category: '' }
    });
    assert.equal(up.status, 200);
    assert.equal(up.data.reply.text, 'نص محدث');
    assert.ok(up.data.reply.updatedAt >= a.data.reply.created, 'updatedAt is stamped');

    const del = await api(srv.baseUrl, 'DELETE', '/api/wa-quick-replies/' + a.data.reply.id, { token: tok });
    assert.equal(del.status, 200);
    const after = await api(srv.baseUrl, 'GET', '/api/wa-quick-replies', { token: tok });
    assert.deepEqual(after.data.replies.map((r) => r.shortcut), ['/address']);
  } finally { await srv.stop(); }
});

test('route: validation — slash prefix, case-insensitive duplicate, text required, 404s', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const post = (body) => api(srv.baseUrl, 'POST', '/api/wa-quick-replies', { token: tok, body });

    assert.equal((await post({ shortcut: 'order', text: 'x' })).status, 400, 'no leading slash');
    assert.equal((await post({ shortcut: '/', text: 'x' })).status, 400, 'too short');
    assert.equal((await post({ shortcut: '/has space', text: 'x' })).status, 400, 'whitespace rejected');
    assert.equal((await post({ shortcut: '/order', text: '   ' })).status, 400, 'empty text');
    assert.equal((await post({ shortcut: '/order', text: 'x'.repeat(2001) })).status, 400, 'text cap');

    assert.equal((await post({ shortcut: '/order', text: 'ok' })).status, 201);
    assert.equal((await post({ shortcut: '/ORDER', text: 'ok' })).status, 400, 'duplicate is case-insensitive');

    const missingPut = await api(srv.baseUrl, 'PUT', '/api/wa-quick-replies/nope', { token: tok, body: { shortcut: '/x', text: 'y' } });
    assert.equal(missingPut.status, 404);
    const missingDel = await api(srv.baseUrl, 'DELETE', '/api/wa-quick-replies/nope', { token: tok });
    assert.equal(missingDel.status, 404);
  } finally { await srv.stop(); }
});

test('composer: "/" trigger + popup markup + key delegation', () => {
  assert.match(waSrc, /function _waQrDetect\(/);
  assert.ok(waSrc.includes('/(^|\\s)\\/([^\\s/]*)$/'), 'the caret token regex is present');
  assert.match(waSrc, /function waComposerInput\(\)[\s\S]*?_waQrDetect\(\)/, 'typing runs detection');
  assert.ok(waSrc.includes('id="wa-qr-popup"'), 'popup container exists');
  assert.ok(waSrc.includes('role="listbox"'), 'popup is a listbox');
  assert.ok(waSrc.includes('aria-selected='), 'options expose aria-selected');
  assert.ok(waSrc.includes('onkeydown="waComposerKey(event)"'), 'composer delegates keys');
  assert.match(waSrc, /function waComposerKey\(e\)/);
});

test('composer: keyboard nav + insertion', () => {
  assert.match(waSrc, /function _waQrKey\(e\)/);
  for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape']) {
    assert.ok(waSrc.includes("'" + key + "'"), 'handles ' + key);
  }
  assert.ok(waSrc.includes('onmousedown="event.preventDefault();waQrPick('), 'click pick cannot race blur');
  assert.ok(waSrc.includes("input.setRangeText(String(r.text || ''), start, end, 'end')"), 'inserts at the token, caret at end');
  assert.match(waSrc, /function _waQrDetect\(\)[\s\S]*?before\.match\(/);
  assert.match(waSrc, /function waQrPick\(i\)[\s\S]*?_waQrClose\(\)/);
});

test('composer: popup CSS with dark mode', () => {
  assert.match(cssSrc, /\.wa-qr-popup\s*\{/);
  assert.match(cssSrc, /\.wa-qr-popup\.wa-on\s*\{\s*display:\s*block/);
  assert.ok(cssSrc.includes('body.dark-mode .wa-qr-popup'), 'dark mode popup');
  assert.match(cssSrc, /\.wa-qr-chip\s*\{/);
});

test('pins: whatsapp.js and i18n.js at 20261227a; style.css stays 20261221a', () => {
  assert.match(indexHtml, /js\/i18n\.js\?v=20261227a/);
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261227a/);
  assert.match(indexHtml, /css\/style\.css\?v=20261221a/);
  for (const f of [
    'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-ai.test.js',
    'wa-crm.test.js', 'wa-escalation.test.js', 'wa-inbox-layout.test.js',
    'wa-campaign.test.js', 'wa-voice.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js'
  ]) {
    assert.ok(read('tests', f).includes('modules\\/whatsapp\\.js\\?v=20261227a'), f + ' whatsapp pin bumped');
  }
  for (const f of ['wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-inbox-layout.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js', 'sidebar-collapse.test.js']) {
    assert.ok(read('tests', f).includes('css\\/style\\.css\\?v=20261221a'), f + ' style pin bumped');
  }
  for (const f of ['ai-purchase-client.test.js', 'wa-message-actions.test.js', 'wa-desktop-ui.test.js', 'wa-inbox-ux.test.js', 'wa-labels.test.js']) {
    assert.ok(read('tests', f).includes('js\\/i18n\\.js\\?v=20261227a'), f + ' i18n pin bumped');
  }
});

test('panel: management card, search, editor modal and CRUD wiring', () => {
  assert.ok(waSrc.includes('id="wa-qr-card"'), 'management card exists');
  assert.ok(waSrc.includes('id="wa-qr-search"'), 'search input exists');
  assert.ok(waSrc.includes('id="wa-qr-list"'), 'list container exists');
  assert.ok(waSrc.includes('id="wa-qr-count"'), 'count badge exists');
  assert.match(waSrc, /function renderWhatsApp[\s\S]*?waQrLoad\(\)/, 'panel loads with the section');
  assert.match(waSrc, /function waQrRenderPanel\(\)/);
  assert.match(waSrc, /function waQrOpenEditor\(id\)[\s\S]*?openModalShell\(/);
  assert.match(waSrc, /function waQrSave\(\)[\s\S]*?method: _waQrEditing \? 'PUT' : 'POST'/);
  assert.match(waSrc, /function waQrDelete\(id\)[\s\S]*?confirm\(__\('Delete this reply\?'\)\)/);
  assert.match(waSrc, /function waQrDelete\(id\)[\s\S]*?method: 'DELETE'/);
});

test('i18n: every quick-replies string has Arabic', () => {
  for (const key of [
    'Quick replies', 'Saved replies you can drop into any chat by typing /', 'Add reply',
    'Edit reply', 'Shortcut', 'Reply text', 'Category (optional)', 'Search replies...',
    'No matching replies', 'No quick replies yet', 'Shortcut must start with /',
    'Shortcut already exists', 'Reply saved', 'Reply deleted', 'Delete this reply?',
    'Reply text is required', 'Could not save the reply', 'Could not delete the reply'
  ]) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});

function makeQrAi(quickReplies) {
  const cols = {
    wa_ai_config: [{ mode: 'auto', systemPrompt: 'You are OPTECH sales.' }],
    inventory: [{ id: 'p1', name: 'Horion 75M6A Pro', salePrice: 98999, description: '75 inch 4K' }],
    customers: [], leads: [], activities: [], wa_escalations: [], wa_approved_answers: [],
    whatsapp_quick_replies: quickReplies
  };
  const db = {
    collection: (name) => (cols[name] = cols[name] || []),
    write: async () => true
  };
  const prompts = [];
  const { createWaAi } = require(path.join(ROOT, 'server', 'lib', 'wa-ai.js'));
  const ai = createWaAi({
    db,
    waLocal: { sendText: async () => ({ waMessageId: 'X1' }), emitChat: () => {} },
    executeTool: async () => ({ ok: true }),
    complete: async (messages) => {
      prompts.push(messages);
      return JSON.stringify({ reply: 'أهلاً', action: null, confident: true });
    }
  });
  return { ai, prompts };
}

test('agent: quick replies injected into the prompt with caps', async () => {
  const { ai, prompts } = makeQrAi([
    { id: 'q1', shortcut: '/order', text: 'للطلب ابعت اسم المنتج' },
    { id: 'q2', shortcut: '/address', text: 'العنوان: المنصورة' },
    { id: 'q3', shortcut: '/huge', text: 'x'.repeat(700) },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 'qx' + i, shortcut: '/bulk' + i, text: 'نص ' + i }))
  ]);
  await ai.suggestReply('201208890756@s.whatsapp.net');
  assert.equal(prompts.length, 1, 'one LLM call for the draft');
  const sys = prompts[0][0].content;
  const block = sys.slice(sys.indexOf('QUICK REPLIES (owner-written')).split('PRODUCTS:')[0];
  assert.ok(block.includes('- /order: للطلب ابعت اسم المنتج'), 'shortcut + text are in the prompt');
  const lines = block.split('\n').filter((l) => l.startsWith('- '));
  assert.equal(lines.length, 20, 'capped at 20 rows');
  assert.ok(lines.every((l) => l.length <= 620), 'each row is at most 2 + shortcut + 2 + 600 chars');
  assert.ok(lines.some((l) => l.includes('x'.repeat(600))), 'long text is sliced to 600 chars');
  assert.ok(!lines.some((l) => l.includes('x'.repeat(601))), 'never more than 600 chars');
});

test('agent: empty collection degrades to (none yet) and the gate names the source', async () => {
  assert.match(waAiSrc, /function quickRepliesBlock\(\)/);
  assert.ok(waAiSrc.includes('QUICK REPLIES (owner-written'), 'trusted prompt block line');
  assert.ok(waAiSrc.includes('or the QUICK REPLIES below'), 'certainty gate mentions the source');
  assert.match(waAiSrc, /QUICK_REPLIES_CAP\s*=\s*20/);
  assert.match(waAiSrc, /QUICK_REPLY_MAX_CHARS\s*=\s*600/);
  const { ai, prompts } = makeQrAi([]);
  await ai.suggestReply('201208890756@s.whatsapp.net');
  const sys = prompts[0][0].content;
  assert.ok(sys.includes('QUICK REPLIES (owner-written'), 'block header is present even when empty');
  assert.ok(sys.includes('(none yet)'), 'an empty collection degrades gracefully');
});
