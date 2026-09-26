const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('./logger');

const EMPTY_DB = {
  users: [{ id: '1', username: 'admin', password: '1234', name: 'Administrator', role: 'admin', active: true, created: new Date().toISOString().slice(0, 10) }],
  invoices: [], receipts: [], customers: [], quotations: [], leads: [],
  activities: [], inventory: [], inventory_movements: [], suppliers: [],
  purchase_invoices: [], purchase_orders: [], image_library: [], woocommerce_config: [], odoo_config: [],
  todos: [], dispatch_notes: [], ai_config: {}
};

let cache = null;
let writeQueue = Promise.resolve();

function read() {
  if (cache) return cache;
  try {
    if (!fs.existsSync(config.DB_FILE)) {
      cache = JSON.parse(JSON.stringify(EMPTY_DB));
      return cache;
    }
    const raw = fs.readFileSync(config.DB_FILE, 'utf8');
    const data = JSON.parse(raw);
    Object.keys(EMPTY_DB).forEach(k => { if (!data[k]) data[k] = JSON.parse(JSON.stringify(EMPTY_DB[k])); });
    cache = data;
    return cache;
  } catch (e) {
    // Do NOT silently start from an empty DB: the next write() would
    // overwrite the corrupt file with near-empty data = permanent data loss.
    // Preserve a snapshot of the corrupt file first, then surface loudly.
    logger.error('db.read.failed', e.message);
    try {
      if (fs.existsSync(config.DB_FILE)) {
        const corruptPath = config.DB_FILE + '.corrupt-' + Date.now();
        fs.copyFileSync(config.DB_FILE, corruptPath);
        logger.error('db.read.preserved-corrupt-file', { path: corruptPath });
      }
    } catch (ce) {
      logger.error('db.read.preserve-copy.failed', ce.message);
    }
    cache = JSON.parse(JSON.stringify(EMPTY_DB));
    return cache;
  }
}

function health() {
  const res = { ok: true };
  try {
    if (fs.existsSync(config.DB_FILE)) {
      const raw = fs.readFileSync(config.DB_FILE, 'utf8');
      JSON.parse(raw);
      res.db = 'ok';
      const st = fs.statSync(config.DB_FILE);
      res.dbSize = st.size;
      res.dbMtime = st.mtime;
    } else {
      res.db = 'missing';
    }
  } catch (e) {
    res.db = 'corrupt';
    res.dbError = e.message;
    res.ok = false;
  }
  const dir = path.dirname(config.DB_FILE);
  if (fs.existsSync(dir)) {
    const backups = fs.readdirSync(dir).filter(f => f.startsWith('optech.backup-'));
    res.backups = backups.length;
    if (backups.length) {
      const latest = backups.sort().pop();
      const st = fs.statSync(path.join(dir, latest));
      res.lastBackup = { file: latest, mtime: st.mtime, size: st.size };
    }
  }
  return res;
}

function secureChmod(file, mode) {
  try { fs.chmodSync(file, mode); } catch (e) { logger.warn('db.chmod.failed', { file, mode, error: e.message }); }
}

function write() {
  writeQueue = writeQueue.then(() => {
    try {
      const dir = path.dirname(config.DB_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        secureChmod(dir, 0o700);
      } else {
        secureChmod(dir, 0o700);
      }
      const tmpPath = config.DB_FILE + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2));
      fs.renameSync(tmpPath, config.DB_FILE);
      secureChmod(config.DB_FILE, 0o600);
    } catch (e) {
      logger.error('db.write.failed', e.message);
      throw e;
    }
  }).catch(e => {
    logger.error('db.write.queue.crash', e && e.message ? e.message : String(e));
    writeQueue = Promise.resolve();
  });
  return writeQueue;
}

function ensureWritable() {
  try {
    const dir = path.dirname(config.DB_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      secureChmod(dir, 0o700);
    } else {
      secureChmod(dir, 0o700);
    }
    const testFile = path.join(dir, '.write-test');
    fs.writeFileSync(testFile, '');
    fs.unlinkSync(testFile);
    return true;
  } catch (e) {
    logger.error('db.startup.writability-check.failed', e.message);
    return false;
  }
}

function collection(name) {
  const data = read();
  if (!data[name]) data[name] = [];
  return data[name];
}

function get(name, id) {
  return collection(name).find(r => String(r.id) === String(id)) || null;
}

function insert(name, record) {
  const col = collection(name);
  record.id = record.id || Date.now().toString();
  col.push(record);
  return write().then(() => record);
}

function update(name, id, updates) {
  const col = collection(name);
  const idx = col.findIndex(r => String(r.id) === String(id));
  if (idx === -1) return Promise.resolve(null);
  Object.assign(col[idx], updates, { id: col[idx].id });
  return write().then(() => col[idx]);
}

function remove(name, id) {
  const col = collection(name);
  const idx = col.findIndex(r => String(r.id) === String(id));
  if (idx === -1) return Promise.resolve(false);
  col.splice(idx, 1);
  return write().then(() => true);
}

function setCollection(name, data, meta) {
  const d = read();
  d[name] = data;
  if (meta && typeof meta === 'object') {
    if (!d._meta || typeof d._meta !== 'object') d._meta = {};
    d._meta[name] = { ...(d._meta[name] || {}), ...meta };
  }
  return write();
}

// Per-collection revision counters, persisted in db._meta, used by the
// generic data API for optimistic concurrency (stale writers get 409).
function getRev(name) {
  const d = read();
  return (d._meta && d._meta[name] && Number(d._meta[name].rev)) || 0;
}

function bumpRev(name) {
  const d = read();
  if (!d._meta || typeof d._meta !== 'object') d._meta = {};
  if (!d._meta[name] || typeof d._meta[name] !== 'object') d._meta[name] = {};
  d._meta[name].rev = (Number(d._meta[name].rev) || 0) + 1;
  return d._meta[name].rev;
}

function all() {
  const d = read();
  const { users, ...rest } = d;
  return rest;
}

function reload() {
  cache = null;
}

module.exports = { read, write, collection, get, insert, update, remove, setCollection, all, ensureWritable, reload, health, getRev, bumpRev };
