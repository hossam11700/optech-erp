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
    logger.info('db.backup', { file: `optech.backup-${ts}.json` });
    audit.recordAudit({ req, actor: req.user.username, action: 'db.backup', detail: { file: `optech.backup-${ts}.json` } });
    res.json({ ok: true, file: `optech.backup-${ts}.json` });
  } catch (e) {
    logger.error('db.backup.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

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
    if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Collection data must be an array' });
    db.setCollection(col, req.body);
    logger.info('db.save', { collection: col, count: req.body.length });
    res.json({ ok: true, count: req.body.length });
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
    db.remove(col, req.params.id);
    logger.info('db.delete', { collection: col, id: req.params.id });
    res.json({ ok: true });
  } catch (e) {
    logger.error('db.delete.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
