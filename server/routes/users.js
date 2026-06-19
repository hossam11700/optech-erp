const { Router } = require('express');
const bcrypt = require('bcryptjs');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAdmin } = require('../middleware/requireAuth');

const router = Router();

router.get('/', requireAdmin, (req, res) => {
  const users = db.collection('users');
  res.json(users.map(u => ({ ...u, password: undefined })));
});

router.post('/', requireAdmin, async (req, res) => {
  try {
    const { username, name, password, role } = req.body;
    if (!username || !password) return res.status(400).json({ ok: false, error: 'username and password required' });
    const users = db.collection('users');
    if (users.find(u => u.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ ok: false, error: 'Username already exists' });
    }
    const hash = await bcrypt.hash(password, 10);
    const user = {
      id: Date.now().toString(), username, name: name || username,
      password: hash, role: role || 'user', active: true,
      created: new Date().toISOString().slice(0, 10)
    };
    users.push(user);
    await db.write();
    logger.info('users.create', { username });
    res.json({ ok: true, user: { ...user, password: undefined } });
  } catch (e) {
    logger.error('users.create.error', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const users = db.collection('users');
    const idx = users.findIndex(u => u.id === req.params.id);
    if (idx < 0) return res.status(404).json({ ok: false, error: 'User not found' });
    const { username, name, password, role, active } = req.body;
    if (username) users[idx].username = username;
    if (name) users[idx].name = name;
    if (password) users[idx].password = await bcrypt.hash(password, 10);
    if (role) users[idx].role = role;
    if (active !== undefined) users[idx].active = active;
    await db.write();
    logger.info('users.update', { id: req.params.id });
    res.json({ ok: true, user: { ...users[idx], password: undefined } });
  } catch (e) {
    logger.error('users.update.error', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.delete('/:id', requireAdmin, (req, res) => {
  if (req.params.id === '1') return res.status(400).json({ ok: false, error: 'Cannot delete default admin' });
  const users = db.collection('users');
  const idx = users.findIndex(u => u.id === req.params.id);
  if (idx < 0) return res.status(404).json({ ok: false, error: 'User not found' });
  users.splice(idx, 1);
  db.write();
  logger.info('users.delete', { id: req.params.id });
  res.json({ ok: true });
});

module.exports = router;
