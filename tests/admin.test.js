'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;
let adminToken;

before(async () => {
  srv = await startServer();
  const l = await login(srv, 'admin', '1234');
  adminToken = l.data.token;
});
after(async () => { if (srv) await srv.stop(); });

async function createUser(username, role = 'user') {
  const r = await api(srv.baseUrl, 'POST', '/api/users', {
    token: adminToken,
    body: { username, name: username, password: 'pw-' + username, role }
  });
  assert.equal(r.status, 200, 'create ' + username);
  return r.data.user;
}

test('user management requires admin', async () => {
  const noToken = await api(srv.baseUrl, 'GET', '/api/users');
  assert.equal(noToken.status, 401);
  const anonPost = await api(srv.baseUrl, 'POST', '/api/users', { body: { username: 'x', password: 'y' } });
  assert.equal(anonPost.status, 401);
});

test('admin-only endpoints reject a plain (authenticated) user with 403', async () => {
  const u = await createUser('jane');
  const l = await login(srv, 'jane', 'pw-jane');
  const userToken = l.data.token;
  assert.equal(l.status, 200);

  const cases = [
    ['POST', '/api/db/backup', {}],
    ['GET', '/api/db/backups/list', undefined],
    ['POST', '/api/ai/config', { endpoint: 'https://x' }],
    ['POST', '/api/users', { username: 'intruder', password: 'x' }],
    ['GET', '/api/users', undefined],
    ['POST', '/api/ai/agent/confirm', { confirmToken: 'whatever' }]
  ];
  for (const [method, p, body] of cases) {
    const r = await api(srv.baseUrl, method, p, { token: userToken, body });
    assert.equal(r.status, 403, method + ' ' + p);
  }

  const missingToken = await api(srv.baseUrl, 'POST', '/api/db/backup');
  assert.equal(missingToken.status, 401);

  const me = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: userToken });
  assert.equal(me.status, 200, 'usertoken is still a valid session');
  const aiCfg = await api(srv.baseUrl, 'GET', '/api/ai/config', { token: userToken });
  assert.equal(aiCfg.status, 200, 'non-destructive AI config read is allowed for any auth user');
  assert.equal(typeof aiCfg.data.configured, 'boolean');
});

test('disabling a user revokes their session', async () => {
  const u = await createUser('disabled-user');
  const l = await login(srv, 'disabled-user', 'pw-disabled-user');
  const r = await api(srv.baseUrl, 'PUT', '/api/users/' + u.id, { token: adminToken, body: { active: false } });
  assert.equal(r.status, 200);
  const me = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: l.data.token });
  assert.equal(me.status, 401, 'token must be dead after account disabled');
});

test('changing a user password revokes their session and new password works', async () => {
  const u = await createUser('pw-user');
  const l = await login(srv, 'pw-user', 'pw-pw-user');
  const r = await api(srv.baseUrl, 'PUT', '/api/users/' + u.id, { token: adminToken, body: { password: 'brand-new' } });
  assert.equal(r.status, 200);
  const oldMe = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: l.data.token });
  assert.equal(oldMe.status, 401, 'old token must be revoked on password change');

  const newLogin = await login(srv, 'pw-user', 'brand-new');
  assert.equal(newLogin.status, 200, 'new password logs in');
  const oldPw = await login(srv, 'pw-user', 'pw-pw-user');
  assert.equal(oldPw.status, 401, 'old password no longer works');
});

test('role change revokes sessions, and the refreshed session enforces the new role', async () => {
  const u = await createUser('role-user');
  const l1 = await login(srv, 'role-user', 'pw-role-user');

  const promote = await api(srv.baseUrl, 'PUT', '/api/users/' + u.id, { token: adminToken, body: { role: 'admin' } });
  assert.equal(promote.status, 200);
  const stale = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: l1.data.token });
  assert.equal(stale.status, 401, 'session revoked at role change');

  const l2 = await login(srv, 'role-user', 'pw-role-user');
  assert.equal(l2.status, 200);
  const asAdmin = await api(srv.baseUrl, 'POST', '/api/db/backup', { token: l2.data.token });
  assert.equal(asAdmin.status, 200, 'now-admin user can reach the admin endpoint');

  const demote = await api(srv.baseUrl, 'PUT', '/api/users/' + u.id, { token: adminToken, body: { role: 'user' } });
  assert.equal(demote.status, 200);
  const l3 = await login(srv, 'role-user', 'pw-role-user');
  const asUser = await api(srv.baseUrl, 'POST', '/api/db/backup', { token: l3.data.token });
  assert.equal(asUser.status, 403, 'demoted user is blocked again');
});

test('cannot delete the default admin user', async () => {
  const r = await api(srv.baseUrl, 'DELETE', '/api/users/1', { token: adminToken });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Cannot delete default admin/);
});