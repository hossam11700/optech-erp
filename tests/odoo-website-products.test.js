'use strict';
/**
 * Odoo integration — the products published on the Odoo website.
 *
 * optech-eg.com is an Odoo e-commerce site: the products the customer sees
 * are `product.template` records with `is_published = true`. The ERP lists
 * them so they can be edited from the integration page.
 *
 * The update endpoint is a WHITELIST: only the fields below may be written,
 * everything else is rejected. That keeps a stray request from rewriting
 * stock, routes or internal categories of the live shop.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'server/routes/odoo.js'), 'utf8');

const HOST = 'https://odoo.test';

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

/** Boot the route module with a recording router and a recording fetch. */
function boot({ cfg, fetchImpl }) {
  const calls = [];
  const routes = {};
  const collection = [{ id: 'odoo_config', host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'a'.repeat(40), authMode: 'auto' }];
  const record = (method) => (p, ...handlers) => {
    (routes[method + ' ' + p] = routes[method + ' ' + p] || []).push(...handlers);
    return routerStub;
  };
  const routerStub = { get: record('GET'), post: record('POST'), put: record('PUT'), delete: record('DELETE') };
  const loggerStub = { info() {}, warn() {}, error() {}, debug() {} };
  const dbStub = { collection: () => collection, write: async () => {} };

  const sandbox = {
    console, setTimeout, clearTimeout, Date, JSON, URL, Promise,
    process: { env: {} },
    fetch: async (url, opts) => {
      calls.push({ url, opts, headers: (opts && opts.headers) || {}, body: opts && opts.body ? JSON.parse(opts.body) : null });
      return fetchImpl(url, opts, calls.length);
    },
    require(id) {
      if (id === 'express') return { Router: () => routerStub };
      if (id === '../lib/db') return dbStub;
      if (id === '../lib/logger') return loggerStub;
      if (id === '../middleware/requireAuth') {
        return { requireAuth: (req, res, next) => next(), requireAdmin: (req, res, next) => next() };
      }
      throw new Error('unexpected require: ' + id);
    },
    module: { exports: {} },
    exports: {}
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'odoo.js' });

  /** Call a route with a fake req/res and return the response body. */
  async function call(method, path, { query = {}, body = {}, params = {} } = {}) {
    /* Resolve the Express route pattern ("/website/products/:id") for the
       concrete path the test uses. */
    let handlers = routes[method + ' ' + path];
    let routeParams = {};
    if (!handlers) {
      for (const key of Object.keys(routes)) {
        if (!key.startsWith(method + ' ')) continue;
        const pattern = key.slice(method.length + 1);
        const names = [];
        const rx = new RegExp('^' + pattern.replace(/:[A-Za-z0-9_]+/g, (m) => {
          names.push(m.slice(1));
          return '([^/]+)';
        }) + '$');
        const m = path.match(rx);
        if (m) {
          handlers = routes[key];
          names.forEach((n, i) => { routeParams[n] = m[i + 1]; });
          break;
        }
      }
    }
    if (!handlers) throw new Error('route not registered: ' + method + ' ' + path);
    const res = {
      statusCode: 200,
      body: null,
      json(b) { this.body = b; return this; },
      status(c) { this.statusCode = c; return this; },
      send(b) { this.body = b; return this; }
    };
    // the auth middleware is skipped (it calls next())
    const fn = handlers[handlers.length - 1];
    await fn({ query, body, params: Object.assign({}, routeParams, params) }, res);
    return res;
  }

  return { calls, routes, exports: sandbox.module.exports, call };
}
const PRODUCT = {
  id: 453,
  name: 'Epson EB-982W Projector',
  default_code: 'EPS-982',
  list_price: 43999,
  standard_price: 40000,
  qty_available: 3,
  description_sale: 'A projector',
  is_published: true,
  public_categ_ids: [17],
  website_url: '/shop/epson-eb-982w-453',
  seo_name: 'epson-eb-982w',
  website_absolute_url: 'https://optech-eg.com/shop/epson-eb-982w-453',
  published_date: '2026-11-23 09:50:03'
};

function odooFetch(overrides = {}) {
  return async (url) => {
    if (url.endsWith('/product.template/search_count')) return reply(200, overrides.total ?? 1);
    if (url.endsWith('/product.template/search')) return reply(200, overrides.ids ?? [453]);
    if (url.endsWith('/product.template/read')) return reply(200, overrides.records ?? [PRODUCT]);
    if (url.endsWith('/product.public.category/search')) return reply(200, overrides.catIds ?? [17]);
    if (url.endsWith('/product.public.category/read')) {
      return reply(200, overrides.categories ?? [{ id: 17, name: 'Projectors' }]);
    }
    if (url.endsWith('/product.template/write')) return reply(200, true);
    return reply(200, []);
  };
}

test('the products list returns the published templates with an image URL and the website URL', async () => {
  const { call } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/products');

  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.ok);
  assert.strictEqual(res.body.total, 1);
  const p = res.body.products[0];
  assert.strictEqual(p.id, 453);
  assert.strictEqual(p.name, 'Epson EB-982W Projector');
  assert.strictEqual(p.sku, 'EPS-982');
  assert.strictEqual(p.price, 43999);
  assert.strictEqual(p.cost, 40000);
  assert.strictEqual(p.stock, 3);
  assert.strictEqual(p.image, HOST + '/web/image/product.template/453/image_128');
  assert.strictEqual(p.url, '/shop/epson-eb-982w-453');
  assert.strictEqual(p.published, true);
  assert.deepStrictEqual(p.categoryNames, ['Projectors']);
});

test('the list only asks for published products', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products');

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.ok(search, 'the products were searched');
  assert.deepStrictEqual(search.body.domain, [['is_published', '=', true]],
    'only the published templates are listed');
});

/* Odoo 19.3's JSON-2 endpoint takes the domain in the PREFIX notation with the
   field FIRST: ['name', 'ilike', 'x']. The legacy operator-first form
   (['ilike', 'name', 'x']) is rejected with "Invalid operator in condition",
   and a nested ['|', A, B] list is rejected with "cannot use 'list' as a set
   element" — the OR has to be spelled out in the prefix. Both were verified
   against the live instance. */
test('a search term filters by name', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { search: 'epson' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '&',
    ['is_published', '=', true],
    '|',
    ['name', 'ilike', 'epson'],
    ['default_code', 'ilike', 'epson']
  ]);
});

test('a search term also matches the SKU', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { search: 'EPS-982' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '&',
    ['is_published', '=', true],
    '|',
    ['name', 'ilike', 'EPS-982'],
    ['default_code', 'ilike', 'EPS-982']
  ], 'the search covers the name OR the SKU');
});

test('searching every product needs no published condition', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { published: 'all', search: 'epson' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '|',
    ['name', 'ilike', 'epson'],
    ['default_code', 'ilike', 'epson']
  ]);
});

test('the published filter can ask for the unpublished products too', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { published: 'false' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [['is_published', '=', false]]);
});

test('the published filter can ask for every product', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { published: 'all' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [], 'no filter at all');
});

test('a category filter restricts the list to that website category', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { category: '17' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '&',
    ['is_published', '=', true],
    ['public_categ_ids', 'in', [17]]
  ], 'the category condition is added to the domain');
});

test('the category filter combines with the published condition and the search', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { category: '17', search: 'epson' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '&', '&',
    ['is_published', '=', true],
    '|',
    ['name', 'ilike', 'epson'],
    ['default_code', 'ilike', 'epson'],
    ['public_categ_ids', 'in', [17]]
  ], 'published AND search AND category');
});

test('an invalid category is rejected and nothing is searched', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/products', { query: { category: 'abc' } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!res.body.ok);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/search')), 'nothing was searched');
});

test('the category list returns the website categories', async () => {
  const { call } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/categories');

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.categories.length, 1);
  /* the objects come from the vm sandbox, so compare field by field */
  assert.strictEqual(res.body.categories[0].id, 17);
  assert.strictEqual(res.body.categories[0].name, 'Projectors');
});

test('an update writes only the whitelisted fields', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', {
    body: { name: 'Epson EB-982W (new)', price: 42000, published: false }
  });

  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.ok);
  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.ok(write, 'the product was written');
  assert.deepStrictEqual(write.body.ids, [453]);
  assert.deepStrictEqual(write.body.vals, {
    name: 'Epson EB-982W (new)',
    list_price: 42000,
    is_published: false
  }, 'only the whitelisted fields are written');
});

test('an unknown field is rejected and nothing is written', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', { body: { evil: 'x' } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!res.body.ok);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/write')), 'nothing was written');
});

test('a non-numeric price is rejected', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', { body: { price: 'free' } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/write')), 'nothing was written');
});

test('an image is written as raw base64', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { image: 'data:image/png;base64,QUJD' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.image_1920, 'QUJD', 'the data URI prefix is stripped');
});

test('website categories are written as ids', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { categoryIds: [17, 21] } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.deepStrictEqual(write.body.vals.public_categ_ids, [17, 21]);
});

test('the product view exposes the editable slug', async () => {
  const { call } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/products');

  assert.strictEqual(res.body.products[0].slug, 'epson-eb-982w');
});

test('a slug is written to the seo_name field', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { slug: 'epson-projector' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.seo_name, 'epson-projector');
});

test('the slug is normalized the way Odoo normalizes it', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { slug: 'Epson EB 982W_Projector!' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.seo_name, 'epson-eb-982w-projector',
    'lower case, spaces and underscores become dashes, the rest is dropped');
});

test('an empty slug clears seo_name so Odoo rebuilds the url from the name', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { slug: '' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.seo_name, false);
});

test('a slug without letters or digits is rejected and nothing is written', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', { body: { slug: '!!!' } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!res.body.ok);
  assert.match(res.body.error, /must contain letters or digits/, 'the reason is explained: ' + res.body.error);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/write')), 'nothing was written');
});

test('a slug that is not text is rejected and nothing is written', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', { body: { slug: 42 } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!res.body.ok);
  assert.match(res.body.error, /must be text/, 'the reason is explained: ' + res.body.error);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/write')), 'nothing was written');
});

test('an unknown product returns 404', async () => {
  const { call } = boot({ fetchImpl: odooFetch({ records: [] }) });

  const res = await call('PUT', '/website/products/999', { body: { name: 'Nope' } });

  assert.strictEqual(res.statusCode, 404);
  assert.ok(!res.body.ok);
});

test('a single product can be fetched for the edit modal', async () => {
  const { call } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/products/453');

  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.ok);
  assert.strictEqual(res.body.product.id, 453);
  assert.strictEqual(res.body.product.name, 'Epson EB-982W Projector');
  assert.strictEqual(res.body.product.price, 43999);
  assert.strictEqual(res.body.product.image, HOST + '/web/image/product.template/453/image_128');
});

test('fetching a product that does not exist returns 404', async () => {
  const { call } = boot({ fetchImpl: odooFetch({ records: [] }) });

  const res = await call('GET', '/website/products/999');

  assert.strictEqual(res.statusCode, 404);
  assert.ok(!res.body.ok);
});
