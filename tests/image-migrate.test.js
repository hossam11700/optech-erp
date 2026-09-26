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

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('image migrate extracts quotation and inventory base64 into files and rewrites URLs', async () => {
  // Seed a quotation with a base64 item image and an inventory item image.
  await api(srv.baseUrl, 'POST', '/api/db/quotations', {
    token,
    body: [{ id: 'q-mig-1', client: 'Mig Co', total: 10, _items: [{ desc: 'Widget', qty: 1, price: 10, imgBase64: PNG }] }]
  });
  await api(srv.baseUrl, 'POST', '/api/db/inventory', {
    token,
    body: [{ id: 'inv-mig-1', name: 'Mig Item', imgBase64: PNG }]
  });

  const mig = await api(srv.baseUrl, 'POST', '/api/images/migrate', { token });
  assert.equal(mig.status, 200, JSON.stringify(mig.data));
  assert.ok(mig.data.migrated >= 2, 'should migrate at least the two seeded images, got ' + mig.data.migrated);

  const qs = await api(srv.baseUrl, 'GET', '/api/db/quotations', { token });
  const item = qs.data.find(q => q.id === 'q-mig-1')._items[0];
  assert.match(item.imgBase64, /^\/api\/images\/file\/quotation_q-mig-1_0\.png(\?|$)/, 'quotation item image rewritten to file URL');

  const inv = await api(srv.baseUrl, 'GET', '/api/db/inventory', { token });
  const invItem = inv.data.find(i => i.id === 'inv-mig-1');
  assert.match(invItem.imgBase64, /^\/api\/images\/file\/inv_inv-mig-1\.png(\?|$)/, 'inventory image rewritten to file URL');

  // The extracted files exist on disk
  const qFile = path.join(srv.dataDir, 'images', 'quotation_q-mig-1_0.png');
  assert.ok(fs.existsSync(qFile), 'extracted quotation image file exists');
  assert.ok(fs.statSync(qFile).size > 0, 'extracted file is non-empty');
});

test('image migrate is idempotent (second run migrates nothing new)', async () => {
  const first = await api(srv.baseUrl, 'POST', '/api/images/migrate', { token });
  const n1 = first.data.migrated;
  const second = await api(srv.baseUrl, 'POST', '/api/images/migrate', { token });
  assert.equal(second.data.migrated, 0, 're-run must find no remaining base64 payloads, first run was ' + n1);
});
