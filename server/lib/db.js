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
    logger.error('db.read.failed', e.message);
    cache = JSON.parse(JSON.stringify(EMPTY_DB));
    return cache;
  }
}

function write() {
  writeQueue = writeQueue.then(() => {
    try {
      const dir = path.dirname(config.DB_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmpPath = config.DB_FILE + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2));
      fs.renameSync(tmpPath, config.DB_FILE);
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
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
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

function setCollection(name, data) {
  read()[name] = data;
  return write();
}

function all() {
  const d = read();
  const { users, ...rest } = d;
  return rest;
}

function reload() {
  cache = null;
}

module.exports = { read, write, collection, get, insert, update, remove, setCollection, all, ensureWritable, reload };
