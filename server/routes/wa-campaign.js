'use strict';
// Campaign routes — authenticated, mounted at /api/wa-local/campaigns.
// Validation errors are 400s; the run itself happens in the background
// and its progress arrives over the SSE stream, so these stay tiny.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const runner = require('../lib/wa-campaign');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

router.post('/', requireWa, (req, res) => {
  try {
    const { recipients, text, image, document, delayMs } = req.body || {};
    const c = runner.startCampaign({ recipients, text, image, document, delayMs });
    res.json({ ok: true, campaign: runner.publicCampaign(c) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.get('/', (req, res) => {
  res.json({ ok: true, campaigns: runner.listCampaigns() });
});

router.post('/:id/stop', requireWa, (req, res) => {
  res.json({ ok: true, stopped: runner.stopCampaign(req.params.id) });
});

module.exports = router;
