const { Router } = require('express');
const bcrypt = require('bcryptjs');
const db = require('../lib/db');
const logger = require('../lib/logger');
const config = require('../config');
const { createSession, destroySession, requireAuth, getDefaultPermissions } = require('../middleware/requireAuth');
const audit = require('../lib/audit');

const router = Router();

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ ok: false, error: 'Missing credentials' });
    const users = db.collection('users');
    const user = users.find(u =>
      u.username.toLowerCase() === username.toLowerCase() && u.active !== false
    );
    if (!user) {
      audit.recordAudit({ req, actor: username || '-', action: 'auth.login.failed', detail: { reason: 'unknown_user' } });
      return res.status(401).json({ ok: false, error: 'Invalid username or password' });
    }
    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      audit.recordAudit({ req, actor: username || '-', action: 'auth.login.failed', detail: { reason: 'bad_password' } });
      return res.status(401).json({ ok: false, error: 'Invalid username or password' });
    }
    const token = createSession(user);
    user.lastLogin = new Date().toISOString().slice(0, 16).replace('T', ' ');
    db.write();
    logger.info('auth.login', { username });
    audit.recordAudit({ req, actor: username, action: 'auth.login', detail: {} });
    const permissions = user.permissions || getDefaultPermissions(user.role);
    // HttpOnly session cookie: lets <img>/media tags authenticate without
    // exposing the token to document.cookie. Same TTL as the server session.
    res.cookie('optech_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: config.SESSION_TTL_MS
    });
    res.json({ ok: true, token, user: { id: user.id, username: user.username, name: user.name, role: user.role, permissions } });
  } catch (error) {
    logger.error('auth.login.error', error.message);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  }
});

router.post('/logout', requireAuth, (req, res) => {
  const token = req.headers['x-auth-token'];
  destroySession(token);
  logger.info('auth.logout', { username: req.user.username });
  audit.recordAudit({ req, actor: req.user.username, action: 'auth.logout', detail: {} });
  res.clearCookie('optech_token');
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ ok: true, user: req.user });
});

router.get('/ping', (req, res) => {
  const token = req.headers['x-auth-token'];
  const { getSession } = require('../middleware/requireAuth');
  const user = token ? getSession(token) : null;
  if (user) return res.json({ ok: true, user });
  res.status(401).json({ ok: false });
});

// Security posture flag for the admin UI banner: warns loudly when the seeded
// admin still uses the default password. Never returns the password itself.
router.get('/security-status', requireAuth, async (req, res) => {
  try {
    const users = db.collection('users');
    const admin = users.find(u => u.id === '1');
    let defaultPassword = false;
    if (admin && admin.password && admin.password.startsWith('$2')) {
      defaultPassword = await bcrypt.compare('1234', admin.password);
    } else if (admin && admin.password === '1234') {
      defaultPassword = true;
    }
    res.json({ ok: true, defaultAdminPassword: defaultPassword });
  } catch (e) {
    logger.error('auth.security-status.error', e.message);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  }
});

module.exports = router;
