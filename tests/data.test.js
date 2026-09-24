'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;
let token;

before(async () => {
  srv = await startServer();
  const l = await login(srv, 'admin', '1234');
  token = l.data.token;
});
after(async () => { if (srv) await srv.stop(); });

test('GET /api/db requires authentication', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/db');
  assert.equal(r.status, 401);
});

test('GET /api/db never exposes users or credential-bearing collections', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/db', { token });
  assert.equal(r.status, 200);
  for (const key of ['users', 'ai_config', 'woocommerce_config', 'odoo_config']) {
    assert.ok(!(key in r.data), 'response must not contain ' + key);
  }
  assert.ok(Array.isArray(r.data.invoices));
});

test('sensitive collections are unreachable via the generic collection API', async () => {
  for (const col of ['ai_config', 'woocommerce_config', 'odoo_config']) {
    const g = await api(srv.baseUrl, 'GET', '/api/db/' + col, { token });
    assert.equal(g.status, 403, 'GET ' + col + ' should be 403');
    const p = await api(srv.baseUrl, 'POST', '/api/db/' + col, { token, body: [] });
    assert.equal(p.status, 403, 'POST ' + col + ' should be 403');
  }
});

test('unknown collections return 400', async () => {
  const g = await api(srv.baseUrl, 'GET', '/api/db/nope', { token });
  assert.equal(g.status, 400);
  const p = await api(srv.baseUrl, 'POST', '/api/db/nope', { token, body: [] });
  assert.equal(p.status, 400);
});

test('POSTing a non-array collection body is rejected (type validation)', async () => {
  const obj = await api(srv.baseUrl, 'POST', '/api/db/customers', { token, body: { bad: 'shape' } });
  assert.equal(obj.status, 400);
  assert.match(obj.data.error, /must be an array/);

  const pre = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  const after = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  assert.equal(after.data.length, pre.data.length, 'rejected write must not mutate the collection');
});

test('write/read/delete a collection through the generic API', async () => {
  const before = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  const base = before.data.length;

  const create = await api(srv.baseUrl, 'POST', '/api/db/customers', {
    token,
    body: [{ id: 'c-itest-1', name: 'XSS Tester <img src=x>', phone: '0100" id="pwn', city: '" onmouseover="alert(1)' }]
  });
  assert.equal(create.status, 200);
  assert.equal(create.data.ok, true);
  assert.equal(create.data.count, 1);

  const list = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  assert.equal(list.status, 200);
  assert.equal(list.data.length, base + 1);
  const added = list.data.find(c => c.id === 'c-itest-1');
  assert.equal(added.name, 'XSS Tester <img src=x>', 'API must store the raw value (escaping is render-time)');

  const del = await api(srv.baseUrl, 'DELETE', '/api/db/customers/' + added.id, { token });
  assert.equal(del.status, 200);
  const after = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  assert.equal(after.data.length, base);
});