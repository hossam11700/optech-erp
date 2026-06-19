const { Router } = require('express');
const config = require('../config');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');

const router = Router();

router.post('/complete', requireAuth, async (req, res) => {
  try {
    const { prompt, systemMessage } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

    const aiConfig = config.ai;
    if (!aiConfig.apiKey) {
      return res.status(400).json({
        error: 'AI not configured. Set AI_API_KEY, AI_ENDPOINT, and AI_MODEL environment variables.',
        configurable: true
      });
    }

    const response = await fetch(aiConfig.endpoint.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + aiConfig.apiKey
      },
      body: JSON.stringify({
        model: aiConfig.model,
        messages: [
          { role: 'system', content: systemMessage || 'You are a helpful ERP assistant that helps with data entry.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.3,
        max_tokens: 1024
      })
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => 'Unknown error');
      await logger.error('ai.api_error', { status: response.status, body: errText.slice(0, 500) });
      return res.status(response.status).json({ error: 'AI API error: ' + errText.slice(0, 200) });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';

    await logger.info('ai.completion', { promptLen: prompt.length, contentLen: content.length });
    res.json({ content });
  } catch (err) {
    await logger.error('ai.completion_error', { message: err.message });
    res.status(500).json({ error: err.message });
  }
});

router.get('/config', requireAuth, (req, res) => {
  res.json({
    configured: !!config.ai.apiKey,
    model: config.ai.model,
    endpoint: config.ai.endpoint
  });
});

module.exports = router;
