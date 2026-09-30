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

test('health probe checks what the library actually injects (no phantom window.Store)', () => {
  // whatsapp-web.js 1.x never exposes window.Store (it exposes window.require
  // + window.WWebJS). Probing for window.Store made every probe fail, so the
  // worker recycled the client every 60 seconds and each recycle dropped
  // incoming messages — the phone and the ERP drifted apart. The probe must
  // check window.require/Debug.VERSION and require TWO consecutive failures
  // before recycling so a transient blip never drops the session.
  assert.doesNotMatch(
    worker,
    /evaluate\(\(\) => !!\(window\.require && window\.Store\)\)/,
    'the broken window.Store probe expression must be gone'
  );
  assert.match(
    worker,
    /typeof window\.require === 'function'/,
    'probe must check window.require (actually injected by the library)'
  );
  const probe = worker.slice(worker.indexOf('function armHealthProbe'), worker.indexOf('// Single-instance guard'));
  assert.ok(probe.length > 0, 'armHealthProbe not found');
  assert.match(probe, /probeFailures\+\+/, 'consecutive-failure counter must increment on failure');
  assert.match(probe, /probeFailures\s*<\s*2/, 'a single failure must not recycle the client');
  assert.match(probe, /health-probe-failure/, 'two consecutive failures recycle the client');
});

test('chat enumeration is per-chat resilient, not all-or-nothing', () => {
  // WhatsApp Web build 2.3000.1048792267+ ships LID chats whose getChatModel
  // throws (IndexedDB DataError), so the library getChats() Promise.all fails
  // wholesale with a minified "r" — hiding the entire chat list behind one
  // poisoned chat. The worker must enumerate chats itself and model each one
  // individually, degrading poisoned chats instead of losing everything.
  assert.match(worker, /async function getChatsResilient/, 'resilient enumerator present');
  assert.doesNotMatch(
    worker,
    /await client\.getChats\(\)/,
    'no bare library getChats() may remain (all-or-nothing)'
  );
  const resilient = worker.slice(worker.indexOf('async function getChatsResilient'), worker.indexOf('async function rebuildChatWidMap'));
  assert.match(resilient, /WWebJS\.getChatModel/, 'models each chat individually');
  assert.match(resilient, /degraded: true/, 'poisoned chats degrade to a light entry');
});

test('manager counts worker self-restarts with a one-hour window and exposes them in status()', () => {
  // The worker recycles itself silently on health-probe failures; a runaway
  // loop looks "connected" between recycles while dropping incoming messages.
  // The parent relays worker stderr, so it is the right place to count
  // "restarting client" events with timestamps, prune them to one hour, and
  // expose restartsLastHour + workerUptimeSec through status() for ops checks.
  const manager = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'linked-device-manager.js'), 'utf8');
  assert.match(manager, /restartEvents\s*=\s*\[\]/, 'restart event log initialised');
  assert.match(
    manager,
    /restarting client\/[\s\S]{0,200}?restartEvents\.push/,
    'stderr relay counts worker self-restarts'
  );
  assert.match(manager, /3600000/, 'restart events pruned to a one-hour window');
  const status = manager.slice(manager.indexOf('async status()'), manager.indexOf('async restart()'));
  assert.ok(status.length > 0, 'status() not found');
  assert.match(status, /restartsLastHour/, 'status exposes restartsLastHour');
  assert.match(status, /workerUptimeSec/, 'status exposes workerUptimeSec');
});

test('post-deploy-check warns (never fails) on WhatsApp health issues', () => {
  // WhatsApp may be intentionally stopped — a deploy check must not go red
  // because of it. The WhatsApp section must therefore use the advisory
  // warn() path for unreachable/not-connected/restart-loop states, surface
  // restartsLastHour, and print the warning count in the summary.
  const script = fs.readFileSync(path.join(ROOT, 'scripts', 'post-deploy-check.sh'), 'utf8');
  assert.match(script, /warn\(\)\s*\{\s*WARNED=/, 'warn() increments a dedicated counter, not FAILED');
  const waSection = script.slice(script.indexOf('WhatsApp linked device health (advisory)'));
  assert.ok(waSection.length > 0, 'WhatsApp advisory section missing');
  assert.match(waSection, /linked-device\/status/, 'section queries the status endpoint');
  assert.match(waSection, /restartsLastHour/, 'section reads the restart counter');
  assert.match(waSection, /workerUptimeSec/, 'section reads worker uptime');
  assert.doesNotMatch(waSection, /\bfail\s\"/, 'section must warn, never fail');
  assert.match(script, /warnings: %d/, 'summary prints the warning count');
});

test('whatsapp module renders a live monitor strip fed by the existing status poll', () => {
  // The sync bug was invisible: a self-heal loop looked "connected" in the UI
  // while incoming messages were silently dropped. The inbox now renders a
  // monitor strip (state, phone, uptime, restarts/hour) driven by the SAME 5s
  // _waCheckStatus poll — no extra requests — with an alert chip when restarts
  // occurred or the worker keeps dying young, and a warn state when the
  // status endpoint itself is unreachable.
  const wa = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');
  assert.match(wa, /id="wa-monitor-strip"/, 'monitor strip container rendered in the inbox view');
  assert.match(wa, /function _waRenderMonitorStrip/, 'monitor renderer exists');
  assert.match(wa, /_waRenderMonitorStrip\(res\);/, 'called from the status poll');
  assert.match(wa, /restartsLastHour/, 'reads the restart counter');
  assert.match(wa, /workerUptimeSec/, 'reads worker uptime');
  assert.match(wa, /restarts in the last hour/, 'warns on restarts');
  assert.match(wa, /dying young/, 'warns on a short-lived worker');
  const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'whatsapp.css'), 'utf8');
  assert.match(css, /\.wa-mon-warn/, 'monitor warn styling present');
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
