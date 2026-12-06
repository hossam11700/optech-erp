'use strict';
/**
 * Website → Inventory sync (spec §3.5).
 *
 * POST /api/odoo/sync/products/import reads the PUBLISHED product.template
 * records in chunks of 50, matches them odooId → sku → normalized name
 * (an empty SKU never matches), honours per-field local-edit locks, sets
 * currentStock only when creating, and downloads missing images to
 * data/images/inv_<id>.jpg.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'odoo.js'), 'utf8');
const HOST = 'https://odoo.test';
const IMAGES_DIR = '/tmp/optech-sync-images';

function reply(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null, getSetCookie: () => [] },
    text: async () => text,
    json: async () => JSON.parse(text)
  };
}

function product(id, over = {}) {
  return {
    id, name: 'Product ' + id, default_code: 'SKU-' + id,
    list_price: 100, standard_price: 60, qty_available: 3,
    description_sale: '<p>Desc ' + id + '</p>',
    public_categ_ids: [17], image_512: null, ...over
  };
}

const CAT_NAMES = { 17: 'Projectors' };

/* Recording fetch covering the JSON-2 calls and the plain image download. */
function syncFetch({ products = [], imageBytes = null } = {}) {
  const byId = Object.fromEntries(products.map(p => [p.id, p]));
  const urls = [];
  const impl = async (url, opts) => {
    urls.push(url);
    if (url.endsWith('/product.template/search')) return reply(200, products.map(p => p.id));
    if (url.endsWith('/product.template/read')) {
      const body = JSON.parse(opts.body);
      return reply(200, body.ids.map(id => byId[id]).filter(Boolean));
    }
    if (url.endsWith('/product.public.category/read')) {
      const body = JSON.parse(opts.body);
      return reply(200, body.ids.map(id => ({ id, name: CAT_NAMES[id] || ('Cat ' + id) })));
    }
    if (url.includes('/web/image/product.template/')) {
      const buf = imageBytes || new Uint8Array(0);
      return {
        status: 200, ok: true, headers: { get: () => null },
        arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        text: async () => '', json: async () => ({})
      };
    }
    return reply(200, []);
  };
  impl.urls = urls;
  return impl;
}

function boot({ inventory = [], fetchImpl } = {}) {
  const calls = [];
  const routes = {};
  const cols = {
    odoo_config: [{ id: 'odoo_config', host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'a'.repeat(40), authMode: 'auto' }],
    inventory
  };
  const revs = { inventory: 3 };
  const files = {};                       // IMAGES_DIR path → Buffer

  const record = method => (p, ...handlers) => {
    (routes[method + ' ' + p] = routes[method + ' ' + p] || []).push(...handlers);
    return routerStub;
  };
  const routerStub = { get: record('GET'), post: record('POST'), put: record('PUT'), delete: record('DELETE') };

  const sandbox = {
    console, setTimeout, clearTimeout, Date, JSON, URL, Promise, Buffer,
    process: { env: {} },
    fetch: async (url, opts) => {
      calls.push({ url, opts: opts || null, body: opts && opts.body ? JSON.parse(opts.body) : null });
      return fetchImpl(url, opts);
    },
    require(id) {
      if (id === 'express') return { Router: () => routerStub };
      if (id === '../lib/db') return {
        collection: n => (cols[n] = cols[n] || []),
        write: async () => {},
        getRev: n => revs[n] || 0,
        bumpRev: n => (revs[n] = (revs[n] || 0) + 1)
      };
      if (id === '../lib/logger') return { info() {}, warn() {}, error() {}, debug() {} };
      if (id === '../middleware/requireAuth') return {
        requireAuth: (rq, rs, n) => n(), requireAdmin: (rq, rs, n) => n()
      };
      if (id === 'fs') return {
        statSync(p) {
          if (!(p in files)) { const e = new Error('ENOENT ' + p); e.code = 'ENOENT'; throw e; }
          return { size: files[p].length };
        },
        writeFileSync(p, b) { files[p] = Buffer.from(b); },
        mkdirSync() {}
      };
      if (id === 'path') return path;
      if (id === '../config') return { IMAGES_DIR };
      throw new Error('unexpected require: ' + id);
    },
    module: { exports: {} },
    exports: {}
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'odoo.js' });

  async function call(method, p, { query = {}, body = {}, params = {} } = {}) {
    let handlers = routes[method + ' ' + p];
    let routeParams = {};
    if (!handlers) {
      for (const key of Object.keys(routes)) {
        if (!key.startsWith(method + ' ')) continue;
        const pattern = key.slice(method.length + 1);
        const names = [];
        const rx = new RegExp('^' + pattern.replace(/:[A-Za-z0-9_]+/, m => { names.push(m.slice(1)); return '([^/]+)'; }) + '$');
        const m = p.match(rx);
        if (m) { handlers = routes[key]; names.forEach((n, i) => { routeParams[n] = m[i + 1]; }); break; }
      }
    }
    if (!handlers) throw new Error('route not registered: ' + method + ' ' + p);
    const res = {
      statusCode: 200, body: null,
      json(b) { this.body = b; return this; },
      status(c) { this.statusCode = c; return this; },
      send(b) { this.body = b; return this; }
    };
    await handlers[handlers.length - 1]({ query, body, params: Object.assign({}, routeParams, params) }, res);
    return res;
  }

  return { call, calls, cols, files, revs };
}

// ── the behaviour tests ────────────────────────────────────────────────

test('sync reads only published templates, in chunks of 50', async () => {
  const products = Array.from({ length: 120 }, (_, i) => product(1000 + i));
  const { call, calls } = boot({ inventory: [], fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.ok(search, 'the products were searched');
  assert.deepStrictEqual(search.body.domain, [['is_published', '=', true]], 'published-only domain');
  const reads = calls.filter(c => c.url.endsWith('/product.template/read'));
  assert.equal(reads.length, 3, '120 ids → 3 reads');
  assert.deepStrictEqual(reads.map(r => r.body.ids.length), [50, 50, 20]);
  assert.equal(res.body.created, 120);
  assert.equal(res.body.total, 120);
});

test('matching is odooId → sku → normalized name; an empty SKU never matches', async () => {
  const inventory = [
    { id: 'r1', name: 'Old Name', sku: 'SKU-1', salePrice: 1, currentStock: 7, odooId: 453 },
    { id: 'r2', name: 'Something', sku: 'sku-2', salePrice: 2, currentStock: 1 },
    { id: 'r3', name: '  Widget ', sku: '', salePrice: 3, currentStock: 1 },
    { id: 'r4', name: 'Untouched', sku: '', salePrice: 4, currentStock: 1 }
  ];
  const products = [
    product(453, { name: 'Renamed', default_code: 'X9' }),        // id match (name & sku differ)
    product(454, { name: 'Whatever', default_code: 'sku-2' }),     // sku match (case-insensitive)
    product(455, { name: 'widget', default_code: '' }),            // normalized-name match
    product(456, { name: 'Untouched twin', default_code: '' })     // must create, not match r4/r3
  ];
  const { call, cols } = boot({ inventory, fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  const inv = cols.inventory;
  assert.equal(inv.length, 5, 'exactly one new record for the unmatched product');
  assert.equal(inv[0].name, 'Renamed', 'odooId match won (no product is named Old Name)');
  assert.equal(inv[0].salePrice, 100);
  assert.equal(inv[1].salePrice, 100, 'sku match (case-insensitive)');
  assert.equal(inv[2].name, 'widget', 'normalized name match');
  assert.equal(inv[3].name, 'Untouched', 'SKU-less product never matched a SKU-less record');
  assert.equal(inv[3].salePrice, 4);
  assert.equal(inv[3].odooId, undefined);
  assert.equal(inv[4].name, 'Untouched twin');
  assert.equal(inv[4].odooId, 456);
  assert.equal(inv[4].currentStock, 3, 'stock comes from qty_available on create');
  assert.equal(inv[4]._local, undefined, 'sync-created records carry no local stamps');
  assert.equal(res.body.created, 1);
  assert.equal(res.body.updated, 3);
});

test('fields edited locally after their last sync are kept', async () => {
  const inventory = [{
    id: 'l1', name: 'Locked', sku: 'L-1', salePrice: 10, costPrice: 1,
    description: 'mine', category: 'Mine', currentStock: 5, odooId: 700,
    _local: { salePrice: 2000, description: 3000 },
    _synced: { salePrice: 1000, description: 1000 }
  }];
  const products = [product(700, { name: 'Locked', default_code: 'L-1', list_price: 999, standard_price: 55, description_sale: 'odoo desc' })];
  const { call, cols } = boot({ inventory, fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  const rec = cols.inventory[0];
  assert.equal(rec.salePrice, 10, 'locally-edited price kept (2000 > 1000)');
  assert.equal(rec.description, 'mine', 'locally-edited description kept');
  assert.equal(rec.costPrice, 55, 'unlocked field flows in from Odoo');
  assert.ok(rec._synced.costPrice, 'unlocked field re-stamped');
  assert.ok(res.body.keptLocal >= 2, 'both locked fields counted as kept-local');
});

test('currentStock is set on create and never touched on update', async () => {
  const inventory = [{ id: 's1', name: 'Sticky', sku: 'S-1', currentStock: 7, odooId: 800 }];
  const products = [
    product(800, { name: 'Sticky', default_code: 'S-1', qty_available: 99 }),
    product(801, { name: 'Fresh', default_code: 'F-1', qty_available: 12 })
  ];
  const { call, cols } = boot({ inventory, fetchImpl: syncFetch({ products }) });

  await call('POST', '/sync/products/import');

  assert.equal(cols.inventory[0].currentStock, 7, 'existing stock untouched');
  const fresh = cols.inventory.find(r => r.odooId === 801);
  assert.equal(fresh.currentStock, 12, 'new record starts with Odoo stock');
});

test('a product image is downloaded, written and referenced — once', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const products = [product(900, { name: 'With Image', default_code: 'WI-1', image_512: 'b64cGFuZ2E=' })];
  const fetchImpl = syncFetch({ products, imageBytes: bytes });
  const { call, files, cols } = boot({ inventory: [], fetchImpl });

  await call('POST', '/sync/products/import');

  const imgUrl = fetchImpl.urls.find(u => u.includes('/web/image/product.template/900/image_512'));
  assert.ok(imgUrl, 'the image was fetched from the public endpoint');
  const rec = cols.inventory[0];
  const fileName = 'inv_' + rec.id + '.jpg';
  assert.deepEqual(files[path.join(IMAGES_DIR, fileName)], Buffer.from(bytes), 'bytes written under inv_<id>.jpg');
  assert.equal(rec.imgBase64, '/api/images/file/' + fileName, 'record points at the file');
  assert.equal(fetchImpl.urls.filter(u => u.includes('/web/image/')).length, 1, 'exactly one download');

  // Second sync: the file exists → no download, no churn.
  await call('POST', '/sync/products/import');
  assert.equal(fetchImpl.urls.filter(u => u.includes('/web/image/')).length, 1, 'existing file skips the download');
});

test('response carries the counts, the message and the post-sync rev', async () => {
  const products = [product(950)];
  const { call, revs } = boot({ inventory: [], fetchImpl: syncFetch({ products }) });

  const res = await call('POST', '/sync/products/import');

  for (const k of ['created', 'updated', 'keptLocal', 'images', 'errors', 'total', 'rev']) {
    assert.ok(typeof res.body[k] === 'number', k + ' is a number');
  }
  assert.equal(revs.inventory, 4, 'inventory rev bumped (3 → 4)');
  assert.equal(res.body.rev, 4, 'the caller learns the new rev');
  assert.match(res.body.message, /1 created/);
});
