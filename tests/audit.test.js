'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-audit-'));
const unitFile = path.join(tmp, 'unit-audit.log');
const srvAuditFile = path.join(tmp, 'srv-audit.log');

let audit;
before(() => {
  process.env.AUDIT_LOG_FILE = unitFile;
  process.env.DB_FILE = path.join(tmp, 'optech.json');
  process.env.LOG_LEVEL = 'error';
  audit = require('../server/lib/audit');
});
after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

test('recordAudit builds an intact hash chain', () => {
  audit.recordAudit({ actor: 'admin', action: 'users.create', detail: { username: 'bob' } });
  audit.recordAudit({ actor: 'bob', action: 'auth.login', detail: {} });
  audit.recordAudit({ actor: 'admin', action: 'db.backup', detail: { file: 'x.json' } });
  const { entries, verified, brokenAt } = audit.readAudit(10);
  assert.equal(verified, true);
  assert.equal(brokenAt, null);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].action, 'db.backup', 'newest first');
  assert.ok(entries[1].prev.length === 64);
  assert.equal(entries[2].prev, null, 'first entry has no predecessor (chain root)');
  assert.equal(audit.verifyAudit().count, 3);
});

test('verifyAudit detects tampering', () => {
  const lines = fs.readFileSync(unitFile, 'utf8').split('\n').filter(Boolean);
  const tampered = lines[1].replace('"auth.login"', '"auth.login_tampered"');
  lines[1] = tampered;
  fs.writeFileSync(unitFile, lines.join('\n') + '\n');
  const r = audit.verifyAudit();
  assert.equal(r.verified, false);
  assert.ok(r.brokenAt === 1 || r.brokenAt === 2, 'chain breaks at the tampered line index');
});

test('rotation resets the chain into a fresh file', () => {
  const big = JSON.stringify({ t: 'pad', actor: 'x', action: 'pad', detail: {}, ip: 'x', ua: '', prev: null, rotated: false });
  fs.writeFileSync(unitFile, big + '\n');
  const huge = Buffer.alloc(26 * 1024 * 1024, 'a');
  fs.appendFileSync(unitFile, huge);
  const { rotated } = audit.recordAudit({ actor: 'admin', action: 'after-rotation', detail: {} });
  assert.equal(rotated, true);
  assert.equal(fs.existsSync(unitFile + '.1'), true, 'old file rotated to audit.log.1');
  const { entries, verified } = audit.readAudit(10);
  assert.equal(entries[0].action, 'after-rotation');
  assert.equal(entries[0].prev, null, 'fresh chain after rotation');
  assert.equal(verified, true);
});

let srv;
test('integration: failed + successful logins and admin-only audit read', async () => {
  srv = await startServer({ env: { AUDIT_LOG_FILE: srvAuditFile } });
  const bad = await login(srv, 'admin', 'wrongpass');
  assert.equal(bad.status, 401);
  const good = await login(srv, 'admin', '1234');
  assert.equal(good.status, 200);
  const token = good.data.token;

  const read = await api(srv.baseUrl, 'GET', '/api/audit?limit=10', { token });
  assert.equal(read.status, 200);
  assert.equal(read.data.ok, true);
  assert.equal(read.data.verified, true);
  const actions = read.data.entries.map(e => e.action);
  assert.ok(actions.includes('auth.login.failed'));
  assert.ok(actions.includes('auth.login'));
  const failed = read.data.entries.find(e => e.action === 'auth.login.failed');
  assert.equal(failed.actor, 'admin');
  assert.ok(failed.ip, 'ip captured');

  const created = await api(srv.baseUrl, 'POST', '/api/users', {
    token,
    body: { username: 'audit_user', password: 'pass1234', name: 'Audit User', role: 'user' }
  });
  assert.equal(created.status, 200);
  assert.ok((await api(srv.baseUrl, 'GET', '/api/audit', { token })).data.entries.some(e => e.action === 'users.create'), 'user creation audited');
  const asUser = await login(srv, 'audit_user', 'pass1234');
  const denied = await api(srv.baseUrl, 'GET', '/api/audit', { token: asUser.data.token });
  assert.equal(denied.status, 403, 'non-admin cannot read the audit trail');
});

test('integration teardown', async () => {
  if (srv) await srv.stop();
  const trail = fs.readFileSync(srvAuditFile, 'utf8').split('\n').filter(Boolean);
  assert.ok(trail.length >= 4, 'server wrote its own audit trail');
});