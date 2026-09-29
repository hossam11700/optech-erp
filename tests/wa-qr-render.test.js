'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'linked-device-worker.js'), 'utf8');

test('worker clears a stale whatsapp-web.js cache when init fails', () => {
  // A stale .wwebjs_cache makes Client.inject() throw
  // "Cannot read properties of null (reading 'Socket')", which left the worker in
  // state 'error' with qr=null, so no pairing QR ever rendered. The worker must
  // purge the cache and retry so pairing recovers without manual intervention.
  assert.match(
    worker,
    /wwebjs_cache/,
    'worker must reference the .wwebjs_cache directory'
  );
  assert.match(
    worker,
    /client\.initialize\(\)[\s\S]*?catch[\s\S]*?(restartClient|startClient)\s*\(/,
    'the client.init catch block must retry by restarting the client'
  );
});

test('worker retry path waits for a live QR rather than resolving empty', () => {
  // Retrying immediately in a tight loop can re-read the same poisoned page.
  // A short delay must sit between the init failure and the retry. Recovery
  // is funnelled through restartClient(), which delays and re-invokes
  // startClient (fresh QR) for every failure path, init errors included.
  const initCatch = worker.slice(worker.indexOf('client.initialize().catch'));
  assert.ok(initCatch.length > 0, 'client.initialize().catch block not found');
  const recovery = initCatch.slice(0, 1200);
  assert.match(
    recovery,
    /restartClient\s*\(/,
    'init failure recovery must route through restartClient'
  );
  const restart = worker.slice(
    worker.indexOf('async function restartClient'),
    worker.indexOf('function armHealthProbe')
  );
  assert.ok(restart.length > 0, 'restartClient not found');
  assert.match(
    restart,
    /setTimeout\s*\(/,
    'restart must delay the retry via setTimeout'
  );
  assert.match(
    restart,
    /startClient\s*\(/,
    'restart must re-invoke startClient to emit a fresh QR'
  );
});

test('worker self-heals a dead page and never restarts during user logout', () => {
  // A detached WhatsApp Web page (page reload mid-session) left every
  // evaluate() failing forever ("media download error: r" flood) while the
  // status endpoint still said connected. The worker now runs a bounded
  // periodic health probe that recycles the client, and the user-initiated
  // logout path is excluded from that auto-restart.
  assert.match(worker, /healthTimer\s*=\s*setInterval/, 'periodic health probe armed');
  assert.match(worker, /probe timeout/, 'health probe is bounded');
  assert.match(worker, /health-probe-failure/, 'probe failure recycles the client');
  const logout = worker.slice(worker.indexOf('async function logout'), worker.indexOf('function parseBody'));
  assert.match(logout, /loggingOut = true/, 'logout flags itself to suppress auto-restart');
  assert.match(logout, /loggingOut = false/, 'logout clears the flag');
  const disconnected = worker.slice(worker.indexOf("client.on('disconnected'"), worker.indexOf("client.on('message'"));
  assert.match(disconnected, /if \(!loggingOut\) restartClient/, 'disconnected recycles the client unless logging out');
});

test('static file streaming degrades to 503 instead of crashing (EMFILE guard)', () => {
  // An unhandled stream 'error' event (fd exhaustion) once crashed the parent
  // server mid-print (EMFILE while opening INVOICE.html). The static
  // middleware now handles stream errors and answers 503 instead.
  const staticmw = fs.readFileSync(path.join(ROOT, 'server', 'middleware', 'static.js'), 'utf8');
  const streamBlock = staticmw.slice(staticmw.indexOf('createReadStream(fullPath)'));
  assert.ok(streamBlock.length > 0, 'createReadStream call found');
  assert.match(streamBlock, /stream\.on\('error'/, 'stream error handler present');
  assert.match(streamBlock, /503/, 'degrades to 503 on stream failure');
});
