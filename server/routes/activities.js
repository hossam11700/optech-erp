const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');

const router = Router();

router.post('/', requireAuth, (req, res) => {
  try {
    const activities = db.collection('activities');
    const activity = { id: Date.now().toString(), ...req.body, user: req.user.username };
    activities.unshift(activity);
    if (activities.length > 100) activities.length = 100;
    db.write();
    res.json({ ok: true, activity });
  } catch (e) {
    logger.error('activities.create.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
