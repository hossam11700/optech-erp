'use strict';
/**
 * Odoo integration — Odoo 19 transport.
 *
 * What broke (root cause, verified against the live instance):
 *   The credential stored in `odoo_config.password` is an Odoo 19 API key
 *   (40 hex chars; the account really has keys named "ERP"/"erp2"/"ai").
 *   The server used it as a PASSWORD on the legacy JSON-RPC login
 *   (`/web/session/authenticate`), which Odoo 19 rejects with AccessDenied.
 *   Every poll then retried the login, so Odoo's own login cooldown
 *   (`base.login_cooldown_after` / `base.login_cooldown_duration`) kicked in
 *   and the integration died with "Too many login failures".
 *
 *   Odoo 19's documented answer is the JSON-2 API:
 *       POST /json/2/<model>/<method>
 *       Authorization: bearer <API key>
 *       X-Odoo-Database: <db>
 *       body: named arguments (+ ids / context)
 *
 * What is guarded here:
 *   1. Transport  — an API-key credential must use JSON-2 with a bearer
 *                   header and must NEVER open a password session.
 *   2. Arguments  — JSON-2 takes NAMED arguments, so `read` sends ids/fields,
 *                   `create` sends vals_list (Odoo 19 create is
 *                   model_create_multi), `write` sends ids/vals.
 *   3. No storms  — a rejected key or a permission error must fail ONCE.
 *                   The old code re-authenticated on "AccessDenied", which is
 *                   what tripped Odoo's login cooldown in the first place.
 *   4. Legacy     — a password credential keeps working against Odoo <= 18
 *                   (session login + /web/dataset/call_kw), and its session is
 *                   re-established exactly once when it really expired.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SRC = read('server/routes/odoo.js');

const API_KEY = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';   // 40 hex = API key
const HOST = 'https://odoo.test';

/** A fetch Response-alike good enough for the client. */
function reply(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const h = {
    get: (k) => (k.toLowerCase() === 'set-cookie' ? (headers['set-cookie'] || null) : (headers[k.toLowerCase()] ?? null)),
    getSetCookie: () => (headers['set-cookie'] ? [headers['set-cookie']] : [])
  };
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: h,
    text: async () => text,
    json: async () => JSON.parse(text)
  };
}

/**
 * Boot server/routes/odoo.js in a sandbox: express/db/logger are stubbed and
 * `fetch` is replaced by the test's own recorder, so no network call and no
 * write to the real data file can happen.
 */
function boot({ cfg, fetchImpl }) {
  const calls = [];
  const cfgRow = { id: 'odoo_config', ...cfg };
  const collection = [cfgRow];
  const routerStub = { get() { return this; }, post() { return this; }, put() { return this; }, delete() { return this; } };
  const loggerStub = { info() {}, warn() {}, error() {}, debug() {} };
  const dbStub = {
    collection: () => collection,
    write: async () => {}
  };

  const sandbox = {
    console, setTimeout, clearTimeout, Date, JSON, URL, Promise,
    process: { env: {} },
    fetch: async (url, opts) => {
      calls.push({ url, opts, headers: opts && opts.headers ? opts.headers : {} });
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
  return { calls, exports: sandbox.module.exports, cfgRow };
}

function keyCfg(extra = {}) {
  return { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: API_KEY, ...extra };
}

function passwordCfg(extra = {}) {
  return { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'plain-password', ...extra };
}

// ── 1. transport ────────────────────────────────────────────────────────────

test('an API-key credential uses the Odoo 19 JSON-2 endpoint with a bearer header', async () => {
  const { calls, exports } = boot({
    cfg: keyCfg(),
    fetchImpl: async () => reply(200, [1, 2, 3])
  });
  assert.ok(exports.odooRpc, 'odooRpc is exported');

  const out = await exports.odooRpc('sale.order', 'search', { domain: [], limit: 5, order: 'id desc' });

  assert.deepStrictEqual(out, [1, 2, 3], 'the JSON-2 payload is returned as-is');
  assert.strictEqual(calls.length, 1, 'exactly one HTTP call');
  assert.strictEqual(calls[0].url, HOST + '/json/2/sale.order/search', 'JSON-2 URL');
  assert.strictEqual(calls[0].opts.headers.Authorization, 'bearer ' + API_KEY, 'bearer header carries the API key');
  assert.strictEqual(calls[0].opts.headers['X-Odoo-Database'], 'optech', 'database header is sent');
  assert.ok(/application\/json/.test(calls[0].opts.headers['Content-Type']), 'JSON content type');
  assert.deepStrictEqual(JSON.parse(calls[0].opts.body), { domain: [], limit: 5, order: 'id desc' },
    'JSON-2 takes named arguments');
  assert.ok(!calls.some(c => c.url.includes('/web/session/authenticate')),
    'an API key never opens a password session');
});

test('JSON-2 read sends ids and fields, and create sends vals_list', async () => {
  const { calls, exports } = boot({ cfg: keyCfg(), fetchImpl: async () => reply(200, []) });

  await exports.odooRpc('sale.order', 'read', { ids: [155], fields: ['name', 'amount_total'] });
  await exports.odooRpc('product.template', 'create', { vals_list: [{ name: 'X' }] });
  await exports.odooRpc('product.template', 'write', { ids: [4], vals: { name: 'Y' } });

  assert.deepStrictEqual(JSON.parse(calls[0].opts.body), { ids: [155], fields: ['name', 'amount_total'] });
  assert.deepStrictEqual(JSON.parse(calls[1].opts.body), { vals_list: [{ name: 'X' }] },
    'Odoo 19 create is model_create_multi and wants vals_list');
  assert.deepStrictEqual(JSON.parse(calls[2].opts.body), { ids: [4], vals: { name: 'Y' } });
  assert.strictEqual(calls[1].url, HOST + '/json/2/product.template/create');
});

// ── 2. no login storms ──────────────────────────────────────────────────────

test('a rejected API key fails once with a clear message', async () => {
  const { calls, exports } = boot({
    cfg: keyCfg(),
    fetchImpl: async () => reply(401, {
      name: 'werkzeug.exceptions.Unauthorized',
      message: 'Invalid apikey',
      arguments: ['Invalid apikey', 401]
    })
  });

  await assert.rejects(
    () => exports.odooRpc('sale.order', 'search', { domain: [] }),
    e => /api key/i.test(e.message),
    'the error names the API key, not "Access Denied"'
  );
  assert.strictEqual(calls.length, 1, 'a rejected key is not retried (that is what tripped the cooldown)');
});

test('a permission error is reported as a permission problem and is not retried', async () => {
  const { calls, exports } = boot({
    cfg: keyCfg(),
    fetchImpl: async () => reply(403, {
      name: 'odoo.exceptions.AccessError',
      message: 'You are not allowed to access "A sale order" (sale.order) records.'
    })
  });

  await assert.rejects(
    () => exports.odooRpc('sale.order', 'search', { domain: [] }),
    e => /permission|not allowed/i.test(e.message),
    'the user is told it is a rights problem'
  );
  assert.strictEqual(calls.length, 1, 'no retry loop');
});

// ── 3. legacy password transport still works ────────────────────────────────

test('a password credential keeps using the legacy session login', async () => {
  const { calls, exports } = boot({
    cfg: passwordCfg(),
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/web/session/authenticate')) {
        return reply(200, { jsonrpc: '2.0', id: 1, result: { uid: 2 } }, { 'set-cookie': 'session_id=abc; Path=/' });
      }
      return reply(200, { jsonrpc: '2.0', id: 2, result: [7, 8] });
    }
  });

  const out = await exports.odooRpc('sale.order', 'search', { domain: [], limit: 2, order: 'id desc' });

  assert.deepStrictEqual(out, [7, 8]);
  assert.strictEqual(calls.length, 2, 'one authenticate + one call_kw');
  assert.ok(calls[0].url.endsWith('/web/session/authenticate'), 'legacy session login');
  assert.ok(calls[1].url.endsWith('/web/dataset/call_kw'), 'legacy dataset call');
  const body = JSON.parse(calls[1].opts.body);
  assert.strictEqual(body.params.model, 'sale.order');
  assert.deepStrictEqual(body.params.args, [[]], 'domain is the first positional argument');
  assert.deepStrictEqual(body.params.kwargs, { limit: 2, order: 'id desc' }, 'limit/order travel as kwargs');
});

test('a rejected password is not retried in a loop', async () => {
  const { calls, exports } = boot({
    cfg: passwordCfg(),
    fetchImpl: async () => reply(200, {
      jsonrpc: '2.0', id: 1,
      error: { code: 0, message: 'Odoo Server Error', data: { name: 'odoo.exceptions.AccessDenied', message: 'Access Denied' } }
    })
  });

  await assert.rejects(
    () => exports.odooRpc('sale.order', 'search', { domain: [] }),
    e => /credential|password|access denied/i.test(e.message),
    'the message points at the credentials'
  );
  assert.strictEqual(calls.length, 1, 'one failed login attempt, no storm');
});

test('a legacy session is re-established once when the session really expired', async () => {
  let callKwCount = 0;
  const { calls, exports } = boot({
    cfg: passwordCfg(),
    fetchImpl: async (url) => {
      if (url.endsWith('/web/session/authenticate')) {
        return reply(200, { jsonrpc: '2.0', id: 1, result: { uid: 2 } }, { 'set-cookie': 'session_id=abc; Path=/' });
      }
      callKwCount++;
      if (callKwCount === 1) {
        return reply(200, {
          jsonrpc: '2.0', id: 2,
          error: { code: 100, message: 'Odoo Session Expired', data: { name: 'odoo.http.session.SessionExpiredException', message: 'user is not connected' } }
        });
      }
      return reply(200, { jsonrpc: '2.0', id: 3, result: [42] });
    }
  });

  const out = await exports.odooRpc('sale.order', 'search', { domain: [] });
  assert.deepStrictEqual(out, [42], 'the call succeeds after one re-login');
  assert.strictEqual(calls.filter(c => c.url.endsWith('/web/session/authenticate')).length, 2,
    'exactly one re-login');
  assert.strictEqual(calls.filter(c => c.url.endsWith('/web/dataset/call_kw')).length, 2,
    'exactly one retry');
});

test('a legacy permission error does not trigger a re-login', async () => {
  const { calls, exports } = boot({
    cfg: passwordCfg(),
    fetchImpl: async (url) => {
      if (url.endsWith('/web/session/authenticate')) {
        return reply(200, { jsonrpc: '2.0', id: 1, result: { uid: 2 } }, { 'set-cookie': 'session_id=abc; Path=/' });
      }
      return reply(200, {
        jsonrpc: '2.0', id: 2,
        error: { code: 0, message: 'Odoo Server Error', data: { name: 'odoo.exceptions.AccessError', message: 'You are not allowed to access "A sale order" (sale.order) records.' } }
      });
    }
  });

  await assert.rejects(
    () => exports.odooRpc('sale.order', 'search', { domain: [] }),
    e => /permission|not allowed/i.test(e.message)
  );
  assert.strictEqual(calls.length, 2, 'authenticate + one call_kw, no re-login');
});
