'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;

before(async () => { srv = await startServer(); });
after(async () => { if (srv) await srv.stop(); });

test('login endpoint rate-limits to 10 attempts per minute', async () => {
  for (let i = 0; i < 10; i++) {
    const r = await login(srv, 'admin', 'wrong-' + i);
    assert.equal(r.status, 401, 'attempt ' + i + ' should be a normal 401');
  }
  const blocked = await login(srv, 'admin', 'wrong-10');
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.error, /Too many login attempts/);
});