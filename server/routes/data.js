const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth, requireAdmin } = require('../middleware/requireAuth');
const fs = require('fs');
const path = require('path');
const audit = require('../lib/audit');

// Collections that hold credentials/secrets — never exposed via the generic
// data API. Configs are only reachable through their dedicated, admin-gated routes.
const SENSITIVE_COLLECTIONS = ['ai_config', 'woocommerce_config', 'odoo_config'];

const COLLECTIONS = ['invoices', 'receipts', 'customers', 'quotations', 'leads',
  'activities', 'inventory', 'inventory_movements', 'suppliers', 'purchase_invoices', 'purchase_orders', 'image_library', 'todos', 'dispatch_notes'];

// Collection → sidebar-module permission. Mutations through the generic data API
// require the matching module permission (server-side RBAC, not UI-only).
// Purchases-related collections map onto the 'purchases' module.
const { COLLECTION_MODULE, canWriteCollection } = require('../lib/collection-perms');

const router = Router();

// Specific routes must come BEFORE parameterized routes
router.post('/backup', requireAdmin, (req, res) => {
  try {
    const config = require('../config');
    const src = config.DB_FILE;
    const ts = new Date().toISOString().replace(/[:.]/g,'-');
    const dir = path.dirname(src);
    const backups = fs.readdirSync(dir).filter(f => f.startsWith('optech.backup-'));
    if (backups.length >= 30) {
      backups.sort().slice(0, backups.length - 29).forEach(f => {
        fs.unlinkSync(path.join(dir, f));
      });
    }
    const dst = path.join(dir, `optech.backup-${ts}.json`);
    fs.copyFileSync(src, dst);
    try { fs.chmodSync(dst, 0o600); } catch (e) { logger.warn('db.backup.chmod-failed', { error: e.message }); }
    logger.info('db.backup', { file: `optech.backup-${ts}.json` });
    audit.recordAudit({ req, actor: req.user.username, action: 'db.backup', detail: { file: `optech.backup-${ts}.json` } });
    res.json({ ok: true, file: `optech.backup-${ts}.json` });
  } catch (e) {
    logger.error('db.backup.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Restrict legacy backup/pre-restore files to owner-only (older releases
// created them world-readable). Runs once at boot; failures are non-fatal.
function sweepBackupPermissions() {
  try {
    const config = require('../config');
    const dir = path.dirname(config.DB_FILE);
    if (!fs.existsSync(dir)) return;
    const legacy = fs.readdirSync(dir).filter(f => f.startsWith('optech.backup-') || f.startsWith('optech.pre-restore-'));
    let fixed = 0;
    for (const f of legacy) {
      try {
        const full = path.join(dir, f);
        if ((fs.statSync(full).mode & 0o077) !== 0) {
          fs.chmodSync(full, 0o600);
          fixed++;
        }
      } catch { /* skip unreadable entries */ }
    }
    if (fixed) logger.info('db.backup.perms-swept', { fixed });
  } catch (e) {
    logger.warn('db.backup.perms-sweep-failed', { error: e.message });
  }
}
sweepBackupPermissions();

router.get('/backups/list', requireAdmin, (req, res) => {
  try {
    const config = require('../config');
    const dir = path.dirname(config.DB_FILE);
    const files = fs.readdirSync(dir).filter(f => f.startsWith('optech.backup-')).sort().reverse();
    const list = files.map(f => {
      const st = fs.statSync(path.join(dir, f));
      return { file: f, size: st.size, mtime: st.mtime };
    });
    res.json({ ok: true, backups: list });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

router.post('/restore/:name', requireAdmin, (req, res) => {
  try {
    const config = require('../config');
    const dir = path.dirname(config.DB_FILE);
    const backupPath = path.join(dir, path.basename(req.params.name));
    if (!fs.existsSync(backupPath)) return res.status(404).json({ error: 'Backup file not found' });

    let backupData;
    try {
      backupData = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    } catch {
      return res.status(400).json({ error: 'Backup file is not valid JSON' });
    }
    if (!backupData || typeof backupData !== 'object' || Array.isArray(backupData) || !Array.isArray(backupData.users)) {
      return res.status(400).json({ error: 'Backup file has an invalid data format' });
    }

    // Snapshot the current live DB so a bad restore can be undone.
    const preRestorePath = path.join(dir, 'optech.pre-restore-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
    fs.copyFileSync(config.DB_FILE, preRestorePath);
    const preRestores = fs.readdirSync(dir).filter(f => f.startsWith('optech.pre-restore-')).sort();
    if (preRestores.length > 5) {
      preRestores.slice(0, preRestores.length - 5).forEach(f => fs.unlinkSync(path.join(dir, f)));
    }

    const tmpPath = config.DB_FILE + '.restore-tmp';
    fs.copyFileSync(backupPath, tmpPath);
    fs.renameSync(tmpPath, config.DB_FILE);
    try { fs.chmodSync(config.DB_FILE, 0o600); } catch (e) { logger.warn('db.restore.chmod-failed', { error: e.message }); }
    db.reload();
    logger.info('db.restore', { from: req.params.name, preRestore: path.basename(preRestorePath) });
    audit.recordAudit({ req, actor: req.user.username, action: 'db.restore', detail: { from: req.params.name, preRestore: path.basename(preRestorePath) } });
    res.json({ ok: true, message: 'Restored from ' + req.params.name, preRestore: path.basename(preRestorePath) });
  } catch (e) {
    logger.error('db.restore.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── Generic collection routes (must come after specific routes) ──

router.get('/', requireAuth, (req, res) => {
  const data = db.all();
  SENSITIVE_COLLECTIONS.forEach(c => { delete data[c]; });
  // Per-collection revision counters for optimistic concurrency.
  const revs = {};
  for (const c of COLLECTIONS) revs[c] = db.getRev(c);
  data._revs = revs;
  res.json(data);
});

router.get('/:col', requireAuth, (req, res) => {
  if (SENSITIVE_COLLECTIONS.includes(req.params.col)) return res.status(403).json({ error: 'Access denied' });
  if (!COLLECTIONS.includes(req.params.col)) return res.status(400).json({ error: 'Unknown collection' });
  res.json(db.collection(req.params.col));
});

router.post('/:col', requireAuth, (req, res) => {
  try {
    const col = req.params.col;
    if (SENSITIVE_COLLECTIONS.includes(col)) return res.status(403).json({ error: 'Access denied' });
    if (!COLLECTIONS.includes(col)) return res.status(400).json({ error: 'Unknown collection' });
    if (!canWriteCollection(req.user, col)) {
      return res.status(403).json({ error: 'Access denied: missing ' + (COLLECTION_MODULE[col] || col) + ' permission' });
    }
    if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Collection data must be an array' });

    // Optimistic concurrency: a client that sends ?rev=N must still be on the
    // latest revision. Stale writers get 409 + the current rev so they can
    // reload and re-apply instead of silently clobbering another user's save.
    const ifRev = req.query.rev !== undefined ? parseInt(req.query.rev, 10) : null;
    if (ifRev !== null && Number.isFinite(ifRev)) {
      const current = db.getRev(col);
      if (current !== ifRev) {
        return res.status(409).json({ ok: false, error: 'Conflict: this collection was modified by someone else.', rev: current });
      }
    }
    const newRev = db.bumpRev(col);

    // Stamp the mutating actor (unless the client already maintains the field).
    const actor = (req.user && (req.user.name || req.user.username)) || 'unknown';
    const now = new Date().toISOString();
    for (const rec of req.body) {
      if (rec && typeof rec === 'object' && !Array.isArray(rec)) {
        if (!rec.updatedAt) rec.updatedAt = now;
        if (!rec.updatedBy) rec.updatedBy = actor;
      }
    }

    db.setCollection(col, req.body, { rev: newRev, lastModifiedBy: actor, lastModifiedAt: now });
    audit.recordAudit({ req, actor: req.user.username, action: 'db.save', detail: { collection: col, count: req.body.length, rev: newRev } });
    logger.info('db.save', { collection: col, count: req.body.length, rev: newRev });
    res.json({ ok: true, count: req.body.length, rev: newRev });
  } catch (e) {
    logger.error('db.save.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

router.delete('/:col/:id', requireAuth, (req, res) => {
  try {
    const col = req.params.col;
    if (SENSITIVE_COLLECTIONS.includes(col)) return res.status(403).json({ error: 'Access denied' });
    if (!COLLECTIONS.includes(col)) return res.status(400).json({ error: 'Unknown collection' });
    if (!canWriteCollection(req.user, col)) {
      return res.status(403).json({ error: 'Access denied: missing ' + (COLLECTION_MODULE[col] || col) + ' permission' });
    }
    db.remove(col, req.params.id);
    const newRev = db.bumpRev(col);
    db.setCollection(col, db.collection(col), { rev: newRev, lastModifiedBy: (req.user && req.user.username) || 'unknown', lastModifiedAt: new Date().toISOString() });
    audit.recordAudit({ req, actor: req.user.username, action: 'db.delete', detail: { collection: col, id: req.params.id, rev: newRev } });
    logger.info('db.delete', { collection: col, id: req.params.id, rev: newRev });
    res.json({ ok: true, rev: newRev });
  } catch (e) {
    logger.error('db.delete.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
