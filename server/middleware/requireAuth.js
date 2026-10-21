const crypto = require('crypto');
const config = require('../config');
const logger = require('../lib/logger');
const db = require('../lib/db');

const sessions = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [token, s] of sessions) {
      if (now > s.expiresAt) sessions.delete(token);
    }
}, 60000).unref();

function getDefaultPermissions(role) {
  const all = { dashboard:true, invoices:true, receipts:true, quotations:true, purchase_orders:true, dispatch_notes:true, purchases:true, crm:true, inventory:true, suppliers:true, customers:true, images:true, woocommerce:true, odoo:true, reports:true, auth:true, whatsapp:true };
  if (role === 'admin') return { ...all };
  if (role === 'manager') return { ...all, auth: false };
  return { dashboard:true, invoices:true, receipts:true, quotations:true, customers:true, purchase_orders:false, dispatch_notes:false, purchases:false, crm:false, inventory:false, suppliers:false, images:false, woocommerce:false, odoo:false, reports:false, auth:false };
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    id: user.id, username: user.username, name: user.name, role: user.role,
    permissions: user.permissions || getDefaultPermissions(user.role),
    expiresAt: Date.now() + config.SESSION_TTL_MS
  });
  let perUser = 0;
  for (const s of sessions.values()) if (String(s.id) === String(user.id)) perUser++;
  evict(s => String(s.id) === String(user.id), perUser - Math.max(0, config.SESSION_MAX_PER_USER || 5));
  evict(() => true, sessions.size - Math.max(0, config.SESSION_MAX_TOTAL || 2000));
  return token;
}

function evict(predicate, surplus) {
  if (surplus <= 0) return;
  const victims = [...sessions.entries()].filter(([, s]) => predicate(s))
    .sort((a, b) => a[1].expiresAt - b[1].expiresAt)
    .slice(0, surplus);
  for (const [token] of victims) sessions.delete(token);
}

function destroySession(token) {
  sessions.delete(token);
}

function revokeUserSessions(userId) {
  for (const [token, s] of sessions) {
    if (String(s.id) === String(userId)) sessions.delete(token);
  }
}

function revokeAllSessionsExcept(tokenToKeep) {
  for (const token of [...sessions.keys()]) {
    if (token !== tokenToKeep) sessions.delete(token);
  }
}

function getSession(token) {
  const s = sessions.get(token);
  if (!s) return null;
  if (Date.now() > s.expiresAt) { sessions.delete(token); return null; }
  try {
    const u = db.collection('users').find(usr => String(usr.id) === String(s.id));
    if (!u || u.active === false) { sessions.delete(token); return null; }
    if (u.role !== s.role || (u.permissions && JSON.stringify(u.permissions) !== JSON.stringify(s.permissions))) {
      s.role = u.role;
      s.permissions = u.permissions || getDefaultPermissions(u.role);
    }
  } catch (e) {
    sessions.delete(token);
    return null;
  }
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

function requireModule(moduleName) {
  return (req, res, next) => {
    requireAuth(req, res, () => {
      const perms = req.user.permissions || {};
      if (!perms[moduleName]) return res.status(403).json({ ok: false, error: 'Access denied: insufficient permissions' });
      next();
    });
  };
}

function optionalAuth(req, res, next) {
  const token = req.headers['x-auth-token'];
  const user = token ? getSession(token) : null;
  if (user) req.user = user;
  next();
}

module.exports = { createSession, destroySession, revokeUserSessions, revokeAllSessionsExcept, getSession, requireAuth, requireAdmin, optionalAuth, getDefaultPermissions, requireModule };
