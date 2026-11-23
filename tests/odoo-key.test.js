'use strict';
/**
 * Odoo integration — API key lifecycle.
 *
 * The ERP talks to Odoo 19 with an API key. Odoo's API keys carry an
 * expiration date, and a key that silently expires takes the whole
 * integration down (the 2-minute order poll starts failing with 401).
 *
 * Odoo 19 gives administrators a supported way out:
 *   POST /json/2/res.users.apikeys/generate  {key, scope, name, expiration_date}
 *   POST /json/2/res.users.apikeys/revoke    {key}
 * `expiration_date: null` is stored as NULL → the key never expires (the
 * ERP user is a system user, so Odoo's duration limits do not apply).
 *
 * Odoo's own docstring gives the renewal order:
 *   "generate the new one, store it, and then call revoke on the previous one."
 * This file guards that order: the old key is never revoked before the new
 * one is verified, and a failed verification leaves the old key in place.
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

function reply(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const h = {
    get: k => (k.toLowerCase() === 'set-cookie' ? (headers['set-cookie'] || null) : (headers[k.toLowerCase()] ?? null)),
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

/** Boot server/routes/odoo.js in a sandbox: express/db/logger are stubbed and
 *  `fetch` is replaced by the test's own recorder. */
function boot({ cfg, fetchImpl }) {
  const calls = [];
  const cfgRow = { id: 'odoo_config', ...cfg };
  const collection = [cfgRow];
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
  return { calls, exports: sandbox.module.exports, cfgRow };
}

function keyCfg(extra = {}) {
  return { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: OLD_KEY, ...extra };
}

function isoIn(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 19).replace('T', ' ');
}

/** A stub that answers the three calls a rotation makes. */
function rotationFetch(overrides = {}) {
  return async (url, opts) => {
    if (url.endsWith('/res.users.apikeys/generate')) {
      if (overrides.generate) return overrides.generate;
      /* Odoo returns the method result JSON-encoded: a string result is a
         JSON string, i.e. "f0e1…". */
      return reply(200, JSON.stringify(NEW_KEY));
    }
    if (url.endsWith('/res.users/context_get')) {
      if (overrides.verify) return overrides.verify;
      return reply(200, { uid: 2, lang: 'en_US', tz: 'Africa/Cairo' });
    }
    if (url.endsWith('/res.users.apikeys/revoke')) {
      if (overrides.revoke) return overrides.revoke;
      return reply(200, true);
    }
    return reply(200, []);
  };
}

// ── 1. the rotation itself ────────────────────────────────────────────────

test('rotation mints a never-expiring key, verifies it, stores it, then revokes the old one', async () => {
  const { calls, exports, cfgRow } = boot({ cfg: keyCfg(), fetchImpl: rotationFetch() });
  assert.ok(exports.odooRotateKey, 'odooRotateKey is exported');

  const out = await exports.odooRotateKey();

  assert.ok(out.ok, 'the rotation reports success');

  const gen = calls.find(c => c.url.endsWith('/res.users.apikeys/generate'));
  assert.ok(gen, 'a key was generated');
  assert.deepStrictEqual(gen.body, { key: OLD_KEY, scope: null, name: 'ERP', expiration_date: null },
    'a global key with no expiration date is requested');
  assert.strictEqual(gen.headers.Authorization, 'bearer ' + OLD_KEY, 'the current key proves the identity');

  const verify = calls.find(c => c.url.endsWith('/res.users/context_get'));
  assert.ok(verify, 'the new key is verified');
  assert.strictEqual(verify.headers.Authorization, 'bearer ' + NEW_KEY, 'the verification uses the NEW key');

  const revoke = calls.find(c => c.url.endsWith('/res.users.apikeys/revoke'));
  assert.ok(revoke, 'the old key is revoked');
  assert.deepStrictEqual(revoke.body, { key: OLD_KEY }, 'the old key is the one revoked');

  /* Odoo's documented order: generate → store → revoke. The verification has
     to happen before the revoke, otherwise a broken new key would take the
     integration down with the old one. */
  assert.ok(calls.indexOf(gen) < calls.indexOf(verify), 'verify after generate');
  assert.ok(calls.indexOf(verify) < calls.indexOf(revoke), 'revoke only after the new key works');

  const stored = exports.getConfig();
  assert.strictEqual(stored.password, NEW_KEY, 'the new key is the stored credential');
  assert.ok(stored.keyRotatedAt, 'the rotation time is recorded');
});

test('a new key that fails verification is never stored and the old key is never revoked', async () => {
  const { calls, exports, cfgRow } = boot({
    cfg: keyCfg(),
    fetchImpl: rotationFetch({
      verify: reply(401, { name: 'werkzeug.exceptions.Unauthorized', message: 'Invalid apikey' })
    })
  });

  await assert.rejects(() => exports.odooRotateKey(), e => /api key/i.test(e.message));

  assert.strictEqual(exports.getConfig().password, OLD_KEY, 'the working key is still the stored one');
  assert.ok(!calls.some(c => c.url.endsWith('/res.users.apikeys/revoke')), 'the old key was not revoked');
});

test('a revoke failure after a successful swap is reported as a warning, not an error', async () => {
  const { exports, cfgRow } = boot({
    cfg: keyCfg(),
    fetchImpl: rotationFetch({ revoke: reply(500, { message: 'boom' }) })
  });

  const out = await exports.odooRotateKey();

  assert.ok(out.ok, 'the rotation still succeeded — the new key is already active');
  assert.match(out.message, /could not be revoked/i, 'the warning is in the message: ' + out.message);
  assert.strictEqual(exports.getConfig().password, NEW_KEY, 'the new key is stored');
});

test('rotation is refused when the ERP is in legacy password mode', async () => {
  const { calls, exports, cfgRow } = boot({
    cfg: { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'plain-password', authMode: 'password' },
    fetchImpl: rotationFetch()
  });

  await assert.rejects(() => exports.odooRotateKey(), e => /API-key mode/i.test(e.message));
  assert.strictEqual(calls.length, 0, 'no request is sent to Odoo');
  assert.strictEqual(exports.getConfig().password, 'plain-password', 'the credential is untouched');
});

// ── 2. the status of the key ──────────────────────────────────────────────

test('the key status maps a null expiration to never', async () => {
  const { exports } = boot({
    cfg: keyCfg(),
    fetchImpl: async (url) => {
      if (url.endsWith('/res.users.apikeys/search')) return reply(200, [1]);
      if (url.endsWith('/res.users.apikeys/read')) {
        return reply(200, [{ id: 1, name: 'ERP', create_date: '2026-05-14 15:38:31', expiration_date: false }]);
      }
      return reply(200, { uid: 2 });
    }
  });

  const st = await exports.odooKeyStatus();
  assert.strictEqual(st.status, 'never');
  assert.strictEqual(st.active.name, 'ERP');
  assert.strictEqual(st.active.expires, null);
  assert.strictEqual(st.keys.length, 1);
});

test('the key status reports a key that expires soon as expiring', async () => {
  const { exports } = boot({
    cfg: keyCfg(),
    fetchImpl: async (url) => {
      if (url.endsWith('/res.users.apikeys/search')) return reply(200, [1]);
      if (url.endsWith('/res.users.apikeys/read')) {
        return reply(200, [{ id: 1, name: 'ERP', create_date: '2026-05-14 15:38:31', expiration_date: isoIn(5) }]);
      }
      return reply(200, { uid: 2 });
    }
  });

  const st = await exports.odooKeyStatus();
  assert.strictEqual(st.status, 'expiring');
  assert.ok(st.active.daysLeft <= 5 && st.active.daysLeft >= 4, 'the remaining days are reported: ' + st.active.daysLeft);
});

test('the key status reports a key that already expired as expired', async () => {
  const { exports } = boot({
    cfg: keyCfg(),
    fetchImpl: async (url) => {
      if (url.endsWith('/res.users.apikeys/search')) return reply(200, [1]);
      if (url.endsWith('/res.users.apikeys/read')) {
        return reply(200, [{ id: 1, name: 'ERP', create_date: '2026-05-14 15:38:31', expiration_date: isoIn(-2) }]);
      }
      return reply(200, { uid: 2 });
    }
  });

  const st = await exports.odooKeyStatus();
  assert.strictEqual(st.status, 'expired');
});

test('the key status is unknown in legacy password mode', async () => {
  const { calls, exports } = boot({
    cfg: { host: HOST, database: 'optech', username: 'info@optech-eg.com', password: 'plain-password', authMode: 'password' },
    fetchImpl: rotationFetch()
  });

  const st = await exports.odooKeyStatus();
  assert.strictEqual(st.status, 'unknown');
  assert.strictEqual(st.authMode, 'password');
  assert.strictEqual(calls.length, 0, 'no request is sent to Odoo');
});
