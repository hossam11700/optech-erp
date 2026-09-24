'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

let srv;
let token;

before(async () => {
  srv = await startServer();
  const l = await login(srv, 'admin', '1234');
  token = l.data.token;
});
after(async () => { if (srv) await srv.stop(); });

test('GET /api/health reports a healthy DB', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.service, 'optech-erp');
  assert.equal(r.data.db.db, 'ok');
  assert.equal(r.data.db.ok, true);
  assert.equal(typeof r.data.db.dbSize, 'number');
});

test('admin can create a backup and list it', async () => {
  const b = await api(srv.baseUrl, 'POST', '/api/db/backup', { token });
  assert.equal(b.status, 200);
  assert.equal(b.data.ok, true);
  assert.match(b.data.file, /^optech\.backup-.*\.json$/);
  assert.ok(fs.existsSync(path.join(srv.dataDir, b.data.file)), 'backup file written on disk');

  const list = await api(srv.baseUrl, 'GET', '/api/db/backups/list', { token });
  assert.equal(list.status, 200);
  assert.ok(list.data.backups.some(x => x.file === b.data.file));
});

test('restore validates content and refuses bad backups', async () => {
  fs.writeFileSync(path.join(srv.dataDir, 'optech.backup-notjson.json'), '{not json');
  const badJson = await api(srv.baseUrl, 'POST', '/api/db/restore/optech.backup-notjson.json', { token });
  assert.equal(badJson.status, 400);
  assert.match(badJson.data.error, /not valid JSON/);

  fs.writeFileSync(path.join(srv.dataDir, 'optech.backup-nousers.json'), JSON.stringify({ invoices: [] }));
  const noUsers = await api(srv.baseUrl, 'POST', '/api/db/restore/optech.backup-nousers.json', { token });
  assert.equal(noUsers.status, 400);
  assert.match(noUsers.data.error, /invalid data format/);

  const missing = await api(srv.baseUrl, 'POST', '/api/db/restore/does-not-exist.json', { token });
  assert.equal(missing.status, 404);
});

test('restore round-trips a state and snapshots the pre-restore DB', async () => {
  const before = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  const base = before.data.length;

  const backup = await api(srv.baseUrl, 'POST', '/api/db/backup', { token });
  assert.equal(backup.status, 200);

  const add = await api(srv.baseUrl, 'POST', '/api/db/customers', { token, body: [{ name: 'SHOULD-BE-ROLLED-BACK' }] });
  assert.equal(add.status, 200);
  const withRecord = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  assert.equal(withRecord.data.length, base + 1, 'record present before restore');

  const restore = await api(srv.baseUrl, 'POST', '/api/db/restore/' + backup.data.file, { token });
  assert.equal(restore.status, 200, 'restore succeeded');
  assert.match(restore.data.preRestore, /^optech\.pre-restore-.*\.json$/);

  const after = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  assert.equal(after.data.length, base, 'record rolled back by restore');
  assert.ok(!after.data.some(c => c.name === 'SHOULD-BE-ROLLED-BACK'));

  const snapshot = fs.readdirSync(srv.dataDir).filter(f => f.startsWith('optech.pre-restore-'));
  assert.ok(snapshot.length > 0, 'pre-restore snapshot written');
  const snapData = JSON.parse(fs.readFileSync(path.join(srv.dataDir, snapshot[snapshot.length - 1]), 'utf8'));
  assert.ok(snapData.customers.some(c => c.name === 'SHOULD-BE-ROLLED-BACK'), 'snapshot contains the doomed record');
});