'use strict';
// Reasoning models (the ERP default is nemotron-3.5) spend thousands of
// tokens thinking before they answer. With a small budget they return an
// EMPTY content (finish_reason=length) and every ERP AI path breaks:
// "Failed to parse AI response" in the agent, empty answers in the
// assistant, no reply in the WhatsApp assistant.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const aiClient = require(path.join(ROOT, 'server', 'lib', 'ai-client.js'));

const CFG = { endpoint: 'https://ai.test', apiKey: 'secret', model: 'reasoning-model' };

function fakeFetch(message) {
  return async (url, opts) => {
    fakeFetch.lastBody = JSON.parse(opts.body);
    return { ok: true, json: async () => ({ choices: [{ message }] }) };
  };
}

test('completeJson parses a JSON answer', async () => {
  const res = await aiClient.completeJson({
    messages: [{ role: 'user', content: 'hi' }],
    config: CFG,
    fetchImpl: fakeFetch({ content: '{"tool":"list","params":{}}' })
  });
  assert.equal(res.parsed.tool, 'list');
  assert.equal(res.raw, '{"tool":"list","params":{}}');
});

test('completeJson falls back to the reasoning text when the answer is empty', async () => {
  const res = await aiClient.completeJson({
    messages: [{ role: 'user', content: 'hi' }],
    config: CFG,
    fetchImpl: fakeFetch({ content: '', reasoning_content: '{"tool":"list","params":{}}' })
  });
  assert.equal(res.parsed.tool, 'list');
});

test('completeJson asks for a reasoning-sized token budget', async () => {
  await aiClient.completeJson({
    messages: [{ role: 'user', content: 'hi' }],
    config: CFG,
    fetchImpl: fakeFetch({ content: '{"ok":true}' })
  });
  assert.ok(fakeFetch.lastBody.max_tokens >= 8000, 'token budget must leave room for thinking');
});

test('completeJson rescues the answer from the reasoning text when the content is not JSON', async () => {
  const res = await aiClient.completeJson({
    messages: [{ role: 'user', content: 'hi' }],
    config: CFG,
    fetchImpl: fakeFetch({ content: 'I think the tool is list', reasoning_content: '{"tool":"list","params":{}}' })
  });
  assert.equal(res.parsed.tool, 'list');
});

test('completeJson fails loudly and keeps the raw text when there is no JSON', async () => {
  await assert.rejects(
    aiClient.completeJson({
      messages: [{ role: 'user', content: 'hi' }],
      config: CFG,
      fetchImpl: fakeFetch({ content: 'no json here', reasoning_content: 'still thinking' })
    }),
    (err) => {
      assert.match(err.message, /Failed to parse AI response/);
      assert.equal(err.raw, 'no json here');
      return true;
    }
  );
});

test('every ERP AI call site gives the reasoning model room to answer', () => {
  const files = {
    'ai-agent route': path.join(ROOT, 'server', 'routes', 'ai-agent.js'),
    'ai route': path.join(ROOT, 'server', 'routes', 'ai.js'),
    'wa-ai lib': path.join(ROOT, 'server', 'lib', 'wa-ai.js')
  };
  for (const [name, file] of Object.entries(files)) {
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(!/max_tokens:\s*(512|1024|2048|2500|4096)\b/.test(src), name + ' still uses a small token budget');
    assert.ok(!/abort\(\),\s*30000/.test(src), name + ' still times out at 30 seconds');
  }
  const agent = fs.readFileSync(files['ai-agent route'], 'utf8');
  const ai = fs.readFileSync(files['ai route'], 'utf8');
  const waAi = fs.readFileSync(files['wa-ai lib'], 'utf8');
  assert.match(agent, /completeJson\(/, 'the agent route parses JSON through the shared helper');
  assert.match(ai, /aiClient\.complete\(/, 'the assistant route goes through the shared client');
  assert.match(waAi, /REASONING_TOKEN_BUDGET/, 'the WhatsApp assistant uses the reasoning budget');
  assert.match(waAi, /fallbackToReasoning/, 'the WhatsApp assistant falls back to the reasoning text');
});
