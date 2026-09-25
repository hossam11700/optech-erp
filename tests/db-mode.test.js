'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

let dir, dbFile;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-dbmode-'));
  dbFile = path.join(dir, 'sub', 'optech.json');
  process.env.DB_FILE = dbFile;
  process.env.LOG_LEVEL = 'error';
});
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const db = require('../server/lib/db');

test('db.write() creates dir 0700 and file 0600', async () => {
  await db.write();
  const dirMode = fs.statSync(path.dirname(dbFile)).mode & 0o777;
  const fileMode = fs.statSync(dbFile).mode & 0o777;
  assert.equal(fileMode, 0o600, 'DB file must be 0600 after write');
  assert.equal(dirMode, 0o700, 'DB dir must be 0700 after write');
});

test('db.ensureWritable() keeps dir 0700', () => {
  assert.equal(db.ensureWritable(), true);
  const dirMode = fs.statSync(path.dirname(dbFile)).mode & 0o777;
  assert.equal(dirMode, 0o700);
});

test('db roundtrip still works after chmod hardening', async () => {
  const rec = await db.insert('inventory', { name: 'test-item' });
  assert.ok(rec.id);
  await db.update('inventory', rec.id, { name: 'test-item-2' });
  const got = db.get('inventory', rec.id);
  assert.equal(got.name, 'test-item-2');
  assert.equal(await db.remove('inventory', rec.id), true);
});