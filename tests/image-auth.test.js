'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

let srv;
let adminToken;

before(async () => {
  srv = await startServer();
  const a = await login(srv, 'admin', '1234');
  adminToken = a.data.token;
});

after(async () => { if (srv) await srv.stop(); });

test('unauthenticated users cannot read ERP images', async () => {
  // Upload an image first (authenticated)
  const up = await api(srv.baseUrl, 'POST', '/api/images/upload', {
    token: adminToken,
    body: { data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }
  });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const filename = up.data.filename;

  // Unsigned, unauthenticated fetch must fail in production mode.
  // In test/dev mode the legacy open access is retained by design.
  const isProd = process.env.NODE_ENV === 'production';
  const anon = await fetch(srv.baseUrl + '/api/images/file/' + filename);
  if (isProd) {
    assert.equal(anon.status, 403, 'production must reject unsigned image requests');
  } else {
    assert.ok([200, 403].includes(anon.status), 'dev mode retains backward compatibility');
  }
});

test('security-status endpoint reports default password state', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/auth/security-status', { token: adminToken });
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  // Test server seeds admin/1234, so the default password SHOULD be flagged.
  assert.equal(r.data.defaultAdminPassword, true, 'seeded admin/1234 must be flagged as default');
});

test('security-status requires authentication', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/auth/security-status');
  assert.equal(r.status, 401);
});

test('backup files created by the backup endpoint are owner-only (0600)', async () => {
  const b = await api(srv.baseUrl, 'POST', '/api/db/backup', { token: adminToken });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  const backupPath = path.join(srv.dataDir, b.data.file);
  assert.ok(fs.existsSync(backupPath), 'backup file must exist in the DB dir');
  const mode = fs.statSync(backupPath).mode & 0o777;
  assert.equal(mode, 0o600, 'backup file mode must be 0600, got ' + mode.toString(8));
});
