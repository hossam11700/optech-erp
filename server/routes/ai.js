const { Router } = require('express');
const config = require('../config');
const logger = require('../lib/logger');
const db = require('../lib/db');
const { requireAuth, requireAdmin } = require('../middleware/requireAuth');
const aiClient = require('../lib/ai-client');

const router = Router();

function getAiConfig() {
  const dbConfig = db.collection('ai_config');
  const aiConfig = dbConfig && dbConfig.endpoint ? dbConfig : null;
  return {
    endpoint: (aiConfig && aiConfig.endpoint) || config.ai.endpoint,
    apiKey: (aiConfig && aiConfig.apiKey) || config.ai.apiKey,
    model: (aiConfig && aiConfig.model) || config.ai.model,
    visionModel: (aiConfig && aiConfig.visionModel) || ''
  };
}

router.post('/complete', requireAuth, async (req, res) => {
  try {
    const { prompt, systemMessage } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

    const aiConfig = getAiConfig();
    if (!aiConfig.apiKey) {
      return res.status(400).json({
        error: 'AI not configured. Set AI_API_KEY, AI_ENDPOINT, and AI_MODEL environment variables, or configure AI in Settings.',
        configurable: true
      });
    }

    // The shared client gives the model a reasoning-sized token budget and a
    // 90-second timeout: reasoning models (the ERP default is nemotron-3.5)
    // think for thousands of tokens BEFORE answering, and with a small
    // budget they returned an empty content.
    let content;
    try {
      content = await aiClient.complete({
        messages: [
          { role: 'system', content: systemMessage || 'You are a helpful ERP assistant that helps with data entry.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.3,
        maxTokens: aiClient.REASONING_TOKEN_BUDGET,
        config: { endpoint: aiConfig.endpoint, apiKey: aiConfig.apiKey, model: aiConfig.model }
      });
    } catch (err) {
      if (err.name === 'AbortError') {
        return res.status(504).json({ error: 'AI request timed out after 90 seconds.' });
      }
      await logger.error('ai.api_error', { message: err.message });
      return res.status(500).json({ error: err.message });
    }

    await logger.info('ai.completion', { promptLen: prompt.length, contentLen: content.length });
    res.json({ content });
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'AI request timed out after 90 seconds.' });
    }
    await logger.error('ai.completion_error', { message: err.message });
    res.status(500).json({ error: err.message });
  }
});

router.get('/config', requireAuth, (req, res) => {
  const aiConfig = getAiConfig();
  res.json({
    configured: !!aiConfig.apiKey,
    model: aiConfig.model,
    visionModel: aiConfig.visionModel || '',
    endpoint: aiConfig.endpoint
  });
});

router.post('/config', requireAdmin, async (req, res) => {
  try {
    const { endpoint, apiKey, model, visionModel } = req.body;
    let existing = db.read().ai_config;
    if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
      existing = {};
    }
    existing.endpoint = endpoint !== undefined ? endpoint : (existing.endpoint || '');
    existing.apiKey = apiKey !== undefined ? apiKey : (existing.apiKey || '');
    existing.model = model || existing.model || 'openai/gpt-4o-mini';
    existing.visionModel = visionModel !== undefined ? String(visionModel || '').trim() : (existing.visionModel || '');
    db.read().ai_config = existing;
    await db.write();
    await logger.info('ai.config_updated', { user: req.user.username });
    res.json({ ok: true, message: 'AI configuration saved.' });
  } catch (err) {
    await logger.error('ai.config_update_error', { message: err.message });
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
