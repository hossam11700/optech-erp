'use strict';
/**
 * Odoo integration — the key watchdog.
 *
 * The ERP polls Odoo every two minutes, so an expired API key takes the whole
 * integration down. `maybeRotateOdooKey()` runs on a timer and replaces the
 * key while it is still valid (Odoo can only mint a successor from a working
 * key, so the rotation has to happen BEFORE the expiry, not after it).
 *
 * It must be quiet: no rotation when the key is fine, one attempt per tick,
 * and never an unhandled rejection.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'server/routes/odoo.js'), 'utf8');

const OLD_KEY = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';
const NEW_KEY = 'f0e1d2c3b4a5968778695a4b3c2d1e0f9e8d7c6b';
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

function boot({ cfg, fetchImpl }) {
  const calls = [];
  const collection = [{ id: 'odoo_config', ...cfg }];
  const routerStub = { get() { return this; }, post() { return this; }, put() { return this; }, delete() { return this; } };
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
  return { calls, exports: sandbox.module.exports };
}

function keyCfg(extra = {}) {
  return { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: OLD_KEY, ...extra };
}

function isoIn(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 19).replace('T', ' ');
}

/** Odoo stub for the calls the watchdog makes. */
function odooFetch({ expiration, generateFails } = {}) {
  return async (url) => {
    if (url.endsWith('/res.users.apikeys/generate')) {
      if (generateFails) return reply(500, { message: 'Programmatic API keys are not enabled' });
      return reply(200, JSON.stringify(NEW_KEY));
    }
    if (url.endsWith('/res.users/context_get')) return reply(200, { uid: 2 });
    if (url.endsWith('/res.users.apikeys/search')) return reply(200, [1]);
    if (url.endsWith('/res.users.apikeys/read')) {
      return reply(200, [{ id: 1, name: 'ERP', create_date: '2026-05-14 15:38:31', expiration_date: expiration }]);
    }
    if (url.endsWith('/res.users.apikeys/revoke')) return reply(200, true);
    return reply(200, []);
  };
}

test('the watchdog rotates a key that expires within the window', async () => {
  const { calls, exports } = boot({ cfg: keyCfg(), fetchImpl: odooFetch({ expiration: isoIn(4) }) });
  assert.ok(exports.maybeRotateOdooKey, 'maybeRotateOdooKey is exported');

  const out = await exports.maybeRotateOdooKey();

  assert.ok(out.rotated, 'the key was rotated');
  assert.strictEqual(calls.filter(c => c.url.endsWith('/res.users.apikeys/generate')).length, 1, 'exactly one new key was minted');
  assert.strictEqual(exports.getConfig().password, NEW_KEY, 'the new key is now the stored credential');
});

test('the watchdog leaves a never-expiring key alone', async () => {
  const { calls, exports } = boot({ cfg: keyCfg(), fetchImpl: odooFetch({ expiration: false }) });

  const out = await exports.maybeRotateOdooKey();

  assert.ok(!out.rotated, 'nothing was rotated');
  assert.strictEqual(calls.filter(c => c.url.endsWith('/res.users.apikeys/generate')).length, 0, 'no key was minted');
  assert.strictEqual(exports.getConfig().password, OLD_KEY, 'the credential is untouched');
});

test('the watchdog leaves a key that expires far in the future alone', async () => {
  const { calls, exports } = boot({ cfg: keyCfg(), fetchImpl: odooFetch({ expiration: isoIn(200) }) });

  const out = await exports.maybeRotateOdooKey();

  assert.ok(!out.rotated, 'nothing was rotated');
  assert.strictEqual(calls.filter(c => c.url.endsWith('/res.users.apikeys/generate')).length, 0, 'no key was minted');
});

test('the watchdog does nothing in legacy password mode', async () => {
  const { calls, exports } = boot({
    cfg: { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'plain-password', authMode: 'password' },
    fetchImpl: odooFetch({})
  });

  const out = await exports.maybeRotateOdooKey();

  assert.ok(!out.rotated, 'nothing was rotated');
  assert.strictEqual(calls.length, 0, 'no request is sent to Odoo');
});

test('a failed rotation is swallowed and the old key stays active', async () => {
  const { calls, exports } = boot({
    cfg: keyCfg(),
    fetchImpl: odooFetch({ expiration: isoIn(4), generateFails: true })
  });

  const out = await exports.maybeRotateOdooKey();

  assert.ok(!out.rotated, 'the rotation did not happen');
  assert.ok(out.reason, 'the reason is reported: ' + out.reason);
  assert.strictEqual(exports.getConfig().password, OLD_KEY, 'the old key is still the credential');
  assert.strictEqual(calls.filter(c => c.url.endsWith('/res.users.apikeys/revoke')).length, 0, 'nothing was revoked');
});
