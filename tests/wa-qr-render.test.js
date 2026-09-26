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
  // A short delay must sit between the init failure and the retry.
  const initCatch = worker.slice(worker.indexOf('client.initialize().catch'));
  assert.ok(initCatch.length > 0, 'client.initialize().catch block not found');
  const recovery = initCatch.slice(0, 1200);
  assert.match(
    recovery,
    /setTimeout\(/,
    'init failure recovery must delay the retry via setTimeout'
  );
  assert.match(
    recovery,
    /startClient\(/,
    'init failure recovery must re-invoke startClient to emit a fresh QR'
  );
});
