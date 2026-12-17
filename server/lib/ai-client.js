'use strict';
// Shared, tiny OpenAI-compatible client for the WhatsApp assistant.
// The ERP already keeps the endpoint/key/model in ai_config (or env);
// this just reuses them and returns the assistant's text. Tests inject
// fetchImpl, so no real API call ever happens in the suite.
const config = require('../config');
const db = require('./db');

function getAiConfig() {
  const c = db.collection('ai_config');
  const row = c && c.endpoint ? c : null;
  return {
    endpoint: (row && row.endpoint) || config.ai.endpoint,
    apiKey: (row && row.apiKey) || config.ai.apiKey,
    model: (row && row.model) || config.ai.model
  };
}

async function complete({ messages, maxTokens = 2500, temperature = 0.3, fetchImpl, config: cfg, fallbackToReasoning = false }) {
  const ai = cfg || getAiConfig();
  if (!ai.apiKey) throw new Error('AI API key is not configured');
  const f = fetchImpl || fetch;
  const controller = new AbortController();
  // Reasoning models (nemotron-3.5) think before they answer: 30s was
  // not enough and the request died with "This operation was aborted".
  const timer = setTimeout(() => controller.abort(), 90000);
  const resp = await f(ai.endpoint.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ai.apiKey },
    body: JSON.stringify({ model: ai.model, messages, temperature, max_tokens: maxTokens }),
    signal: controller.signal
  }).finally(() => clearTimeout(timer));
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error('AI API error ' + resp.status + ': ' + text.slice(0, 200));
  }
  const data = await resp.json();
  const message = (data.choices && data.choices[0] && data.choices[0].message) || {};
  let content = message.content || '';
  // Reasoning models can spend the whole token budget thinking and return an
  // empty content. When the caller opts in, their reasoning text is used as
  // the answer source instead (it usually ends with the final JSON).
  if (!content && fallbackToReasoning && message.reasoning_content) {
    content = message.reasoning_content;
  }
  return content;
}

module.exports = { getAiConfig, complete };
