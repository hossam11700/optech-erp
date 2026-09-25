'use strict';
const { Router } = require('express');
const { requireAdmin } = require('../middleware/requireAuth');
const audit = require('../lib/audit');

const router = Router();

router.get('/', requireAdmin, (req, res) => {
  try {
    let limit = parseInt(req.query.limit, 10);
    if (!Number.isFinite(limit) || limit < 1) limit = 100;
    limit = Math.min(limit, 1000);
    const result = audit.readAudit(limit);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;