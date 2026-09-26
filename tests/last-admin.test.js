'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;
let adminToken;

before(async () => {
  srv = await startServer();
  const a = await login(srv, 'admin', '1234');
  adminToken = a.data.token;
});

after(async () => { if (srv) await srv.stop(); });

test('last active admin cannot be demoted', async () => {
  const r = await api(srv.baseUrl, 'PUT', '/api/users/1', {
    token: adminToken,
    body: { role: 'user' }
  });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /last active admin/i);
});

test('last active admin cannot be disabled', async () => {
  const r = await api(srv.baseUrl, 'PUT', '/api/users/1', {
    token: adminToken,
    body: { active: false }
  });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /last active admin/i);
});

test('last active admin cannot be deleted', async () => {
  const r = await api(srv.baseUrl, 'DELETE', '/api/users/1', { token: adminToken });
  assert.equal(r.status, 400);
});

test('non-admin edits (name, password) on the last admin still work', async () => {
  const r = await api(srv.baseUrl, 'PUT', '/api/users/1', {
    token: adminToken,
    body: { name: 'Administrator' }
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
});

test('a second admin can be demoted once another active admin exists', async () => {
  // Create second admin
  const created = await api(srv.baseUrl, 'POST', '/api/users', {
    token: adminToken,
    body: { username: 'admin2', name: 'Admin Two', password: 'admin2-pass-1', role: 'admin' }
  });
  assert.equal(created.status, 200);
  const secondId = created.data.user.id;

  // Demote the second admin — should succeed because admin #1 remains active
  const demote = await api(srv.baseUrl, 'PUT', '/api/users/' + secondId, {
    token: adminToken,
    body: { role: 'user' }
  });
  assert.equal(demote.status, 200, JSON.stringify(demote.data));

  // Disable the (now) second user — allowed
  const disable = await api(srv.baseUrl, 'PUT', '/api/users/' + secondId, {
    token: adminToken,
    body: { active: false }
  });
  assert.equal(disable.status, 200);

  // Delete the second user — allowed
  const del = await api(srv.baseUrl, 'DELETE', '/api/users/' + secondId, { token: adminToken });
  assert.equal(del.status, 200);
});
