'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-dbcorrupt-'));
process.env.DB_FILE = path.join(dir, 'optech.json');
process.env.LOG_LEVEL = 'error';

const db = require('../server/lib/db');

test('a corrupt DB file is preserved to a .corrupt-* snapshot', () => {
  fs.writeFileSync(process.env.DB_FILE, 'definitely { not valid json');
  const data = db.read();
  assert.ok(Array.isArray(data.invoices), 'falls back to empty DB structure');
  assert.equal(data.users.length, 1, 'EMPTY_DB seed user present');
  const preserved = fs.readdirSync(dir).filter(f => f.startsWith('optech.json.corrupt-'));
  assert.equal(preserved.length, 1, 'corrupt file preserved');
  const saved = fs.readFileSync(path.join(dir, preserved[0]), 'utf8');
  assert.match(saved, /not valid json/);
});

test('health() reports the corruption with ok:false', () => {
  const h = db.health();
  assert.equal(h.ok, false);
  assert.equal(h.db, 'corrupt');
  assert.ok(h.dbError);
});

test('a missing DB file reads as empty DB and health reports "missing"', () => {
  fs.unlinkSync(process.env.DB_FILE);
  db.reload();
  const data = db.read();
  assert.ok(Array.isArray(data.invoices));
  assert.equal(data.users.length, 1);
  const h = db.health();
  assert.equal(h.db, 'missing');
  assert.equal(h.ok, true);
});

test('valid writes round-trip through read()', () => {
  const col = db.collection('invoices');
  col.push({ id: '1', client: 'Acme' });
  return db.write().then(() => {
    db.reload();
    const data = db.read();
    assert.equal(data.invoices.length, 1);
    assert.equal(data.invoices[0].client, 'Acme');
  });
});