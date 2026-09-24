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
}, 60000);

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
  return token;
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
