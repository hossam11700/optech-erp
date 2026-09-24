'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;

before(async () => { srv = await startServer(); });
after(async () => { if (srv) await srv.stop(); });

test('login with the seeded admin (admin/1234) returns a token and user', async () => {
  const r = await login(srv, 'admin', '1234');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.ok(r.data.token && r.data.token.length >= 32);
  assert.equal(r.data.user.username, 'admin');
  assert.equal(r.data.user.role, 'admin');
});

test('missing credentials return 400', async () => {
  const r = await api(srv.baseUrl, 'POST', '/api/auth/login', { body: { username: 'admin' } });
  assert.equal(r.status, 400);
  assert.equal(r.data.ok, false);
  assert.match(r.data.error, /[Mm]issing/i);
});

test('wrong password returns 401 and does not leak whether the user exists', async () => {
  const r = await login(srv, 'admin', 'wrong-password');
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'Invalid username or password');
  const r2 = await login(srv, 'ghost-user', 'wrong-password');
  assert.equal(r2.status, 401);
  assert.equal(r2.data.error, 'Invalid username or password');
});

test('GET /api/auth/me requires a valid token', async () => {
  const noToken = await api(srv.baseUrl, 'GET', '/api/auth/me');
  assert.equal(noToken.status, 401);
  const badToken = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: 'deadbeef' });
  assert.equal(badToken.status, 401);

  const l = await login(srv, 'admin', '1234');
  const me = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: l.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'admin');
});

test('logout invalidates the token', async () => {
  const l = await login(srv, 'admin', '1234');
  const out = await api(srv.baseUrl, 'POST', '/api/auth/logout', { token: l.data.token });
  assert.equal(out.status, 200);
  const me = await api(srv.baseUrl, 'GET', '/api/auth/me', { token: l.data.token });
  assert.equal(me.status, 401);
});

test('GET /api/auth/ping reports session state', async () => {
  const anon = await api(srv.baseUrl, 'GET', '/api/auth/ping');
  assert.equal(anon.status, 401);
  const l = await login(srv, 'admin', '1234');
  const ping = await api(srv.baseUrl, 'GET', '/api/auth/ping', { token: l.data.token });
  assert.equal(ping.status, 200);
  assert.equal(ping.data.user.username, 'admin');
});