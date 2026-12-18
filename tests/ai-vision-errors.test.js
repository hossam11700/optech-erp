'use strict';
// When the AI provider fails on an image request, the ERP should explain
// WHY in Arabic instead of dumping the provider's raw English message.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const aiClient = require(path.join(ROOT, 'server', 'lib', 'ai-client.js'));

test('a provider safety-screening outage is classified as a temporary vision failure', () => {
  assert.equal(
    aiClient.classifyAiError(503, '{"error":{"message":"content safety screening is temporarily unavailable"}}'),
    'vision_unavailable'
  );
});

test('a text-only model that rejects images is classified as an unsupported model', () => {
  assert.equal(
    aiClient.classifyAiError(400, '{"message":"Received multimodal data but multimodal processing is not enabled."}'),
    'vision_not_supported'
  );
});

test('other provider errors are not classified', () => {
  assert.equal(aiClient.classifyAiError(500, 'boom'), null);
  assert.equal(aiClient.classifyAiError(200, 'content safety screening is temporarily unavailable'), null);
});

test('the agent shows a translated explanation for the known vision failures', () => {
  const main = fs.readFileSync(path.join(ROOT, 'public', 'js', 'main.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');
  assert.match(main, /vision_unavailable/, 'the client must know the temporary-vision code');
  assert.match(main, /vision_not_supported/, 'the client must know the unsupported-model code');
  assert.match(i18n, /"AI image service is temporarily unavailable[^"]*":\s*"[^"]*[؀-ۿ]/, 'temporary failure needs Arabic');
  assert.match(i18n, /"The configured AI model cannot read images[^"]*":\s*"[^"]*[؀-ۿ]/, 'unsupported model needs Arabic');
});

test('the server sends the vision failure code to the client', () => {
  const agent = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'ai-agent.js'), 'utf8');
  assert.match(agent, /classifyAiError/, 'the agent route must classify provider errors');
  assert.match(agent, /code:\s*visionCode/, 'the agent route must pass the code to the client');
});
