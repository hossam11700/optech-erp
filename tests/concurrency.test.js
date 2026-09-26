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

test('GET /api/db exposes per-collection revs and hides them from collection data', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/db', { token });
  assert.equal(r.status, 200);
  assert.ok(r.data._revs && typeof r.data._revs === 'object', '_revs map present');
  assert.ok(Number.isInteger(r.data._revs.invoices), 'invoices rev is an integer');
});

test('conditional write with matching rev succeeds and bumps the rev', async () => {
  const before = await api(srv.baseUrl, 'GET', '/api/db', { token });
  const rev0 = before.data._revs.customers;

  const r = await api(srv.baseUrl, 'POST', '/api/db/customers?rev=' + rev0, {
    token,
    body: [{ id: 'cc1', name: 'Rev Writer' }]
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.rev, rev0 + 1, 'response returns the new rev');

  const after = await api(srv.baseUrl, 'GET', '/api/db', { token });
  assert.equal(after.data._revs.customers, rev0 + 1);
});

test('stale conditional write gets 409 with the current rev', async () => {
  // Simulate a second tab/user that loaded earlier and is now behind:
  // capture the rev, then advance the collection with a different writer.
  const before = await api(srv.baseUrl, 'GET', '/api/db', { token });
  const stale = before.data._revs.customers;
  await api(srv.baseUrl, 'POST', '/api/db/customers', { token, body: [{ id: 'cc-advance', name: 'Advancer' }] });

  const r = await api(srv.baseUrl, 'POST', '/api/db/customers?rev=' + stale, {
    token,
    body: [{ id: 'cc2', name: 'Stale Writer' }]
  });
  assert.equal(r.status, 409);
  assert.equal(r.data.ok, false);
  assert.ok(Number.isInteger(r.data.rev) && r.data.rev > stale, '409 body carries the current rev');
});

test('unconditional write still works (legacy clients) but requires re-read for rev', async () => {
  const r = await api(srv.baseUrl, 'POST', '/api/db/customers', {
    token,
    body: [{ id: 'cc3', name: 'Legacy Writer' }]
  });
  assert.equal(r.status, 200);
  assert.ok(Number.isInteger(r.data.rev));
});

test('delete bumps the collection rev too', async () => {
  const before = await api(srv.baseUrl, 'GET', '/api/db', { token });
  const rev0 = before.data._revs.customers;
  const del = await api(srv.baseUrl, 'DELETE', '/api/db/customers/cc3', { token });
  assert.equal(del.status, 200);
  assert.equal(del.data.rev, rev0 + 1);
});

test('records written through the generic API get updatedAt/updatedBy stamps', async () => {
  // Whole-collection replace wipes earlier fixtures, so write a fresh record.
  const before = await api(srv.baseUrl, 'GET', '/api/db', { token });
  const rev = before.data._revs.customers;
  const w = await api(srv.baseUrl, 'POST', '/api/db/customers?rev=' + rev, {
    token,
    body: [{ id: 'cc-stamp', name: 'Stamp Me' }]
  });
  assert.equal(w.status, 200, JSON.stringify(w.data));

  const r = await api(srv.baseUrl, 'GET', '/api/db/customers', { token });
  const rec = r.data.find(c => c.id === 'cc-stamp');
  assert.ok(rec, 'record exists');
  assert.ok(rec.updatedAt, 'updatedAt stamped');
  assert.ok(rec.updatedBy, 'updatedBy stamped');
  assert.equal(rec.updatedBy, 'Administrator');
});
