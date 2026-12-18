'use strict';
// Shared, tiny OpenAI-compatible client for the ERP's AI features.
// The ERP already keeps the endpoint/key/model in ai_config (or env);
// this just reuses them and returns the assistant's text. Tests inject
// fetchImpl, so no real API call ever happens in the suite.
//
// Reasoning models (the ERP default is nemotron-3.5-lightning) think for
// thousands of tokens BEFORE they answer. With a small budget they stop at
// finish_reason=length and return an EMPTY content, which breaks every
// JSON path ("Failed to parse AI response"). So every ERP AI call goes
// through here with a reasoning-sized budget, and JSON callers can fall
// back to the reasoning text when the answer itself is empty.
const config = require('../config');
const db = require('./db');

// Room for the model's thinking plus the actual answer.
const REASONING_TOKEN_BUDGET = 16000;
// Reasoning models need more than 30s: a single invoice extraction took 31s.
const AI_TIMEOUT_MS = 90000;

function getAiConfig() {
  const c = db.collection('ai_config');
  const row = c && c.endpoint ? c : null;
  return {
    endpoint: (row && row.endpoint) || config.ai.endpoint,
    apiKey: (row && row.apiKey) || config.ai.apiKey,
    model: (row && row.model) || config.ai.model,
    // Optional: a vision-capable model for images/PDF pages. The default
    // text model (nemotron-3.5-lightning) rejects image input with
    // "multimodal processing is not enabled", so images need their own model.
    visionModel: (row && row.visionModel) || ''
  };
}

// One HTTP round-trip to the OpenAI-compatible endpoint.
async function request({ messages, maxTokens = REASONING_TOKEN_BUDGET, temperature = 0.3, fetchImpl, config: cfg, timeoutMs = AI_TIMEOUT_MS }) {
  const ai = cfg || getAiConfig();
  if (!ai.apiKey) throw new Error('AI API key is not configured');
  const f = fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const resp = await f(ai.endpoint.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ai.apiKey },
    body: JSON.stringify({ model: ai.model, messages, temperature, max_tokens: maxTokens }),
    signal: controller.signal
  }).finally(() => clearTimeout(timer));
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    const err = new Error('AI API error ' + resp.status + ': ' + text.slice(0, 200));
    err.status = resp.status;
    err.body = text;
    throw err;
  }
  const data = await resp.json();
  return (data.choices && data.choices[0] && data.choices[0].message) || {};
}

// Turn a provider failure into a code the UI can explain in Arabic.
function classifyAiError(status, text) {
  const raw = String(text || '');
  if (status === 503 && /content safety screening is temporarily unavailable/i.test(raw)) {
    return 'vision_unavailable';
  }
  if (status === 400 && /multimodal processing is not enabled|multimodal/i.test(raw)) {
    return 'vision_not_supported';
  }
  return null;
}

async function complete({ messages, maxTokens = REASONING_TOKEN_BUDGET, temperature = 0.3, fetchImpl, config: cfg, fallbackToReasoning = false, timeoutMs = AI_TIMEOUT_MS }) {
  const message = await request({ messages, maxTokens, temperature, fetchImpl, config: cfg, timeoutMs });
  let content = message.content || '';
  // Reasoning models can spend the whole budget thinking and return an
  // empty content. When the caller opts in, their reasoning text is used
  // as the answer source instead (it usually ends with the final JSON).
  if (!content && fallbackToReasoning && message.reasoning_content) {
    content = message.reasoning_content;
  }
  return content;
}

// Tolerant JSON extraction: code fences and prose around the object are fine.
function parseJsonAnswer(text) {
  const cleaned = String(text || '').replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Failed to parse AI response');
  try { return JSON.parse(cleaned.slice(start, end + 1)); }
  catch (_) { throw new Error('Failed to parse AI response'); }
}

// JSON answer with the reasoning fallback switched on: the answer text is
// tried first, then the reasoning text (which usually ends with the final
// JSON for reasoning models).
async function completeJson({ messages, ...opts }) {
  const message = await request({ messages, ...opts });
  const sources = [];
  if (message.content) sources.push(message.content);
  if (message.reasoning_content && message.reasoning_content !== message.content) {
    sources.push(message.reasoning_content);
  }
  const raw = sources[0] || '';
  for (const source of sources) {
    try { return { parsed: parseJsonAnswer(source), raw: source }; }
    catch (_) { /* try the next source */ }
  }
  const err = new Error('Failed to parse AI response');
  err.raw = raw;
  throw err;
}

module.exports = { getAiConfig, complete, completeJson, parseJsonAnswer, classifyAiError, REASONING_TOKEN_BUDGET, AI_TIMEOUT_MS };
