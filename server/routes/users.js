const { Router } = require('express');
const bcrypt = require('bcryptjs');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAdmin, getDefaultPermissions, revokeUserSessions } = require('../middleware/requireAuth');
const audit = require('../lib/audit');

const router = Router();

// Guards against locking everyone out: an admin cannot demote themselves,
// disable themselves, or remove permissions/role from the last active admin.
function isLastActiveAdmin(users, id) {
  const target = users.find(u => String(u.id) === String(id));
  if (!target || target.role !== 'admin' || target.active === false) return false;
  return !users.some(u => u.id !== target.id && u.role === 'admin' && u.active !== false);
}

function lastAdminViolation(users, id, body) {
  if (!isLastActiveAdmin(users, id)) return null;
  const demotes = body.role !== undefined && body.role !== 'admin';
  const disables = body.active === false || body.active === 'false';
  return demotes || disables ? 'Cannot demote or disable the last active admin account' : null;
}

router.get('/', requireAdmin, (req, res) => {
  const users = db.collection('users');
  res.json(users.map(u => ({ ...u, password: undefined })));
});

router.post('/', requireAdmin, async (req, res) => {
  try {
    const { username, name, password, role, permissions } = req.body;
    if (!username || !password) return res.status(400).json({ ok: false, error: 'username and password required' });
    const users = db.collection('users');
    if (users.find(u => u.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ ok: false, error: 'Username already exists' });
    }
    const hash = await bcrypt.hash(password, 10);
    const user = {
      id: Date.now().toString(), username, name: name || username,
      password: hash, role: role || 'user', active: true,
      permissions: permissions || getDefaultPermissions(role || 'user'),
      created: new Date().toISOString().slice(0, 10)
    };
    users.push(user);
    await db.write();
    logger.info('users.create', { username });
    audit.recordAudit({ req, actor: req.user.username, action: 'users.create', detail: { username, role: user.role } });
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
    const { username, name, password, role, active, permissions } = req.body;
    const violation = lastAdminViolation(users, req.params.id, { role, active });
    if (violation) {
      return res.status(400).json({ ok: false, error: violation });
    }
    const securityChanged = username || password || role || active !== undefined || permissions !== undefined;
    if (username) users[idx].username = username;
    if (name) users[idx].name = name;
    if (password) users[idx].password = await bcrypt.hash(password, 10);
    if (role) users[idx].role = role;
    if (active !== undefined) users[idx].active = active;
    if (permissions !== undefined) users[idx].permissions = permissions;
    await db.write();
    if (securityChanged) {
      revokeUserSessions(users[idx].id);
      logger.info('users.sessions.revoked', { id: req.params.id, reason: 'security_fields_changed' });
    }
    logger.info('users.update', { id: req.params.id });
    audit.recordAudit({ req, actor: req.user.username, action: 'users.update', detail: { id: req.params.id, username, securityChanged } });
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
  if (isLastActiveAdmin(users, req.params.id)) {
    return res.status(400).json({ ok: false, error: 'Cannot delete the last active admin account' });
  }
  const victimUsername = users[idx].username;
  users.splice(idx, 1);
  db.write();
  revokeUserSessions(req.params.id);
  logger.info('users.delete', { id: req.params.id });
  audit.recordAudit({ req, actor: req.user.username, action: 'users.delete', detail: { id: req.params.id, username: victimUsername } });
  res.json({ ok: true });
});

module.exports = router;
