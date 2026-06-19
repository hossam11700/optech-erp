const crypto = require('crypto');
const config = require('../config');
const logger = require('../lib/logger');

const sessions = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [token, s] of sessions) {
    if (now > s.expiresAt) sessions.delete(token);
  }
}, 60000);

function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    id: user.id, username: user.username, name: user.name, role: user.role,
    expiresAt: Date.now() + config.SESSION_TTL_MS
  });
  return token;
}

function destroySession(token) {
  sessions.delete(token);
}

function getSession(token) {
  const s = sessions.get(token);
  if (!s) return null;
  if (Date.now() > s.expiresAt) { sessions.delete(token); return null; }
  s.expiresAt = Date.now() + config.SESSION_TTL_MS;
  return s;
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  const token = req.headers['x-auth-token'];
  const user = token ? getSession(token) : null;
  if (!user) return res.status(401).json({ ok: false, error: 'Authentication required' });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: 'Admin access required' });
    next();
  });
}

function optionalAuth(req, res, next) {
  const token = req.headers['x-auth-token'];
  const user = token ? getSession(token) : null;
  if (user) req.user = user;
  next();
}

module.exports = { createSession, destroySession, getSession, requireAuth, requireAdmin, optionalAuth };
