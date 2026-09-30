'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const route = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'whatsapp.js'), 'utf8');
const worker = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'linked-device-worker.js'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');
const lidMapLib = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'lid-map.js'), 'utf8');

test('sync watermark uses the server clock, not stored message timestamps', () => {
  // The old UI watermarked with Date.now() while /sync compared against
  // WhatsApp device-clock stamps; backdated messages never crossed the
  // watermark, so they were invisible until a manual refresh.
  assert.match(
    ui,
    /serverNow/,
    '/sync response must carry serverNow and the UI must adopt it as the watermark'
  );
  assert.match(
    route,
    /serverNow/,
    '/sync must echo the server clock back to the UI'
  );
});

test('webhook re-keys LID-originated messages via the durable lid-map', () => {
  assert.match(route, /lid-map/);
  assert.match(route, /resolveRealPhone/, 'webhook + conversation lookups must resolve LID digits');
  assert.match(lidMapLib, /wa_lid_map\.json/, 'mapping store persists outside optech.json');
  assert.match(
    route,
    /mineLidEvidence/,
    'webhook mines quoted-message evidence for LID -> phone mappings'
  );
});

test('worker learns LID mappings and pushes them to the server', () => {
  assert.match(worker, /lidPhoneMap/, 'worker keeps an in-memory LID->phone map');
  assert.match(worker, /pushLidMapping/, 'worker pushes learned mappings to /lid-map');
  assert.match(worker, /resolveLidPhone/, 'incoming handler resolves through the map');
  assert.match(worker, /status@broadcast/, 'status posts are filtered out of the pipeline');
  // The old path trusted contact.number, which mirrors the LID on this build.
  assert.doesNotMatch(
    worker,
    /contactInfo\.number[\s\S]{0,120}resolvedFrom/,
    'must not treat contact.number as a real phone for LID chats'
  );
});

test('migration script re-keys stored LID rows and refuses to run while server is up', () => {
  const script = fs.readFileSync(path.join(ROOT, 'scripts', 'migrate-wa-lid-keys.js'), 'utf8');
  assert.match(script, /lsof[^]*LISTEN/, 'guards against a running server');
  assert.match(script, /pre-lid-migration/, 'writes a backup first');
  assert.match(script, /status@broadcast/, 'drops status noise rows');
});

test('UI self-heals the delta poll with a periodic full poll', () => {
  assert.match(ui, /_waHealCount/, 'heal counter drives the periodic full poll');
  assert.match(ui, /_waFullPoll\(true\)/, 'healing full poll is silent (no duplicate sound)');
});
