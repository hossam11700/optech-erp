'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-sesscap-'));
before(() => {
  process.env.DB_FILE = path.join(tmp, 'optech.json');
  process.env.LOG_LEVEL = 'error';
  process.env.SESSION_MAX_PER_USER = '2';
  process.env.SESSION_MAX_TOTAL = '3';
});
after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const db = require('../server/lib/db');
db.setCollection('users', [
  { id: 'u1', username: 'alice', role: 'admin', active: true, permissions: {} },
  { id: 'u2', username: 'bob', role: 'user', active: true, permissions: {} }
]);
const { createSession, getSession } = require('../server/middleware/requireAuth');

test('per-user cap evicts the oldest session', () => {
  const u = { id: 'u1', username: 'alice', role: 'admin' };
  const t1 = createSession(u);
  const t2 = createSession(u);
  const t3 = createSession(u);
  assert.equal(getSession(t1), null, 'oldest evicted first');
  assert.ok(getSession(t2));
  assert.ok(getSession(t3));
});

test('global cap holds and oldest session falls out', () => {
  const u2 = { id: 'u2', username: 'bob', role: 'user' };
  const bob1 = createSession(u2);
  const bob2 = createSession(u2);
  assert.ok(getSession(bob1));
  assert.ok(getSession(bob2));
  const alice = { id: 'u1', username: 'alice', role: 'admin' };
  const alice1 = createSession(alice);
  const alice2 = createSession(alice);
  assert.equal(getSession(bob1), null, 'global cap evicted the oldest session overall');
  assert.ok(getSession(bob2), 'bob keeps his newer session');
  assert.ok(getSession(alice1), 'alice stays under her per-user cap');
  assert.ok(getSession(alice2));
});