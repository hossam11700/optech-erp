'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;
let adminToken;
let userToken;
let userId;

before(async () => {
  srv = await startServer();
  const a = await login(srv, 'admin', '1234');
  adminToken = a.data.token;

  // Low-privilege user with default 'user' role permissions
  // (invoices/receipts/quotations/customers/dashboard allowed; inventory, suppliers, crm, etc. denied).
  const created = await api(srv.baseUrl, 'POST', '/api/users', {
    token: adminToken,
    body: { username: 'staff', name: 'Staff', password: 'staff-pass-1', role: 'user' }
  });
  assert.equal(created.status, 200, 'user creation should succeed');
  userId = created.data.user.id;

  const l = await login(srv, 'staff', 'staff-pass-1');
  assert.equal(l.status, 200, 'staff login should succeed');
  userToken = l.data.token;
});

after(async () => { if (srv) await srv.stop(); });

test('user role can write collections they have permission for', async () => {
  const r = await api(srv.baseUrl, 'POST', '/api/db/customers', {
    token: userToken,
    body: [{ id: 'c1', name: 'Test Customer', created: '2026-09-26' }]
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true);
});

test('user role is blocked from writing collections outside their permissions', async () => {
  for (const col of ['inventory', 'suppliers', 'leads']) {
    const r = await api(srv.baseUrl, 'POST', '/api/db/' + col, {
      token: userToken,
      body: [{ id: 'x1' }]
    });
    assert.equal(r.status, 403, col + ' write must be 403 for user role');
  }
});

test('user role is blocked from deleting records outside their permissions', async () => {
  const r = await api(srv.baseUrl, 'DELETE', '/api/db/inventory/x1', { token: userToken });
  assert.equal(r.status, 403);
});

test('admin can write any collection', async () => {
  const r = await api(srv.baseUrl, 'POST', '/api/db/inventory', {
    token: adminToken,
    body: [{ id: 'i1', name: 'Test Item' }]
  });
  assert.equal(r.status, 200);
});

test('user role cannot bulk-delete via AI agent confirm endpoint', async () => {
  const r = await api(srv.baseUrl, 'POST', '/api/ai/agent/confirm', {
    token: userToken,
    body: { confirmToken: 'fake-token-for-rbac-check' }
  });
  assert.equal(r.status, 403, 'confirm requires admin');
});

test('permission change takes effect after re-login (sessions revoked on security change)', async () => {
  // Grant inventory permission to the staff user
  const upd = await api(srv.baseUrl, 'PUT', '/api/users/' + userId, {
    token: adminToken,
    body: { permissions: { dashboard: true, invoices: true, receipts: true, quotations: true, customers: true, inventory: true, purchase_orders: false, dispatch_notes: false, purchases: false, crm: false, suppliers: false, images: false, woocommerce: false, odoo: false, reports: false, auth: false, whatsapp: false } }
  });
  assert.equal(upd.status, 200);

  // Security-field change revokes existing sessions — the old token must fail
  const stale = await api(srv.baseUrl, 'POST', '/api/db/inventory', {
    token: userToken,
    body: [{ id: 'i2', name: 'Staff Item' }]
  });
  assert.equal(stale.status, 401, 'old session must be revoked after permission change');

  // Re-login picks up the new permissions
  const relogin = await login(srv, 'staff', 'staff-pass-1');
  assert.equal(relogin.status, 200);
  const freshToken = relogin.data.token;

  const r = await api(srv.baseUrl, 'POST', '/api/db/inventory', {
    token: freshToken,
    body: [{ id: 'i2', name: 'Staff Item' }]
  });
  assert.equal(r.status, 200, 'inventory write must succeed after permission grant + re-login');
});
