'use strict';
// Test isolation for the local WhatsApp engine — ledger follow-up from
// piece 2 ("AUTH_DIR is hardcoded to data/wa_baileys, so test runs read
// write the production inbox and can open a second Baileys connection
// on the real account").
//
// tests/helpers/server.js spawns the REAL server (server/index.js),
// which calls wa-local.autoStart() 2s after boot. autoStart() only
// needs data/wa_baileys/creds.json to exist — and it does, with the
// live linked-device session — so every helper-server test file was
// opening a second connection with the production session's credentials
// and writing data/wa_baileys/inbox.json from a throwaway process.
// The user's data-safety rule ("the data on the system must never be
// lost") makes this a must-fix, not a nice-to-have.
//
// The fix is an env override (WA_AUTH_DIR) that the harness points at
// its own mkdtemp dir: no creds there → autoStart() bails before
// start() → no connection, and inbox/media/images all land inside the
// temp dir. Production never sets the variable, so the default path is
// byte-identical to today.
// Pins:
//  1. lib: AUTH_DIR reads process.env.WA_AUTH_DIR with the production
//     data/wa_baileys path as the default — run both branches.
//  2. lib: autoStart() with no creds.json returns false and never
//     calls start().
//  3. harness: the spawned server gets WA_AUTH_DIR inside its temp dir.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-local.js');
const helperSrc = read('tests', 'helpers', 'server.js');

test('wa auth dir: WA_AUTH_DIR overrides the engine dir, production default unchanged', () => {
  const decl = libSrc.slice(libSrc.indexOf('const AUTH_DIR'), libSrc.indexOf('const RECONNECT_DELAY_MS'));
  assert.match(decl, /process\.env\.WA_AUTH_DIR/, 'the dir is env-overridable');
  assert.match(decl, /'data', 'wa_baileys'\)/, 'the default is still data/wa_baileys');

  // Run the real expression both ways — a pin on the source alone
  // would not catch a default that silently moved.
  const run = (env) => {
    const expr = decl
      .replace(/^const AUTH_DIR\s*=\s*/, '')
      .replace(/;\s*$/, '')
      .trim();
    const sb = {
      process: { env: env || {} },
      path,
      __dirname: path.join(ROOT, 'server', 'lib')
    };
    vm.runInNewContext('globalThis.__r = (' + expr + ');', sb);
    return sb.__r;
  };
  assert.equal(run(), path.join(ROOT, 'data', 'wa_baileys'), 'no env → the production dir, exactly as before');
  assert.equal(run({ WA_AUTH_DIR: '/tmp/optech-test-abc/wa_baileys' }), path.join('/tmp/optech-test-abc', 'wa_baileys'), 'the override wins');
});

test('wa auth dir: no creds in the dir means autoStart never connects', () => {
  const auto = libSrc.slice(libSrc.indexOf('function autoStart()'), libSrc.indexOf('function stop()'));
  assert.ok(auto.length > 50, 'autoStart exists');
  const sb = {
    fs: { readFileSync: () => { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } },
    path,
    logger: { warn: () => {} },
    start: () => { sb.started = true; return Promise.resolve(); }
  };
  vm.runInNewContext(auto, sb);
  assert.equal(sb.autoStart(), false, 'an empty auth dir reports not-started');
  assert.ok(!sb.started, 'start() is never called — the live session is untouched');
  // And the creds gate stays: a parseable file without `me` also bails.
  sb.fs.readFileSync = () => JSON.stringify({});
  assert.equal(sb.autoStart(), false, 'creds without me → no connection');
  assert.ok(!sb.started, 'still never calls start()');
});

test('wa auth dir: the test harness points the spawned server at its temp dir', () => {
  assert.match(helperSrc, /WA_AUTH_DIR/, 'startServer passes the override');
  const at = helperSrc.indexOf('WA_AUTH_DIR');
  assert.ok(at > -1, 'found');
  // It must be inside the spawn env, resolved from the mkdtemp `dir`
  // (so inbox.json, wa_media/ and images/ all follow it there).
  const spawnEnv = helperSrc.slice(helperSrc.indexOf('env: {'), helperSrc.indexOf('stdio:'));
  assert.match(spawnEnv, /WA_AUTH_DIR:\s*path\.join\(dir,\s*'wa_baileys'\)/, 'the override lives in the spawned env, under dir');
  assert.match(helperSrc, /mkdtempSync/, 'the harness still makes its own temp dir');
});
