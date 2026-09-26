'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const client = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');

test('client renders live WhatsApp history as the source of truth, not stale DB rows', () => {
  // The DB (whatsapp_messages) accumulates every message ever stored and can
  // contain rows that are NOT on the phone anymore (revoked, from a previous
  // session, or seeded). Displaying /conversation/:phone alone shows those
  // stale "old system messages". The live /linked-device/history/:phone fetch
  // is the phone's truth. When it succeeds the UI must render that history,
  // and must NOT re-append DB-only rows on top of it.
  const selectConv = client.slice(
    client.indexOf('async function _waSelectConv'),
    client.indexOf('async function _waSelectConv') + 2000
  );
  assert.ok(selectConv.length > 0, '_waSelectConv not found');
  // It must gate on history success, not unconditionally append dbOnly.
  assert.match(
    selectConv,
    /if\s*\(histRes\.ok\s*&&\s*histRes\.messages\s*&&\s*histRes\.messages\.length\)/,
    '_waSelectConv must branch on a non-empty live WhatsApp history'
  );
  // No unconditional [...historyMsgs, ...dbOnly] union that reintroduces stale rows.
  assert.doesNotMatch(
    selectConv,
    /dbOnly/,
    '_waSelectConv must not re-append DB-only messages over the live WhatsApp history'
  );
});

test('active-chat refresh renders live history instead of the raw DB conversation', () => {
  // _waRefreshActiveChat previously fetched /linked-device/history (WhatsApp)
  // and threw the result away, then re-rendered /conversation/:phone (the DB),
  // so the open chat showed stale system messages. It must use the history
  // response as the message source when the live fetch succeeds.
  const refresh = client.slice(
    client.indexOf('async function _waRefreshActiveChat'),
    client.indexOf('async function _waRefreshActiveChat') + 1400
  );
  assert.ok(refresh.length > 0, '_waRefreshActiveChat not found');
  assert.match(
    refresh,
    /histRes\.ok\s*&&\s*histRes\.messages\s*&&\s*histRes\.messages\.length/,
    '_waRefreshActiveChat must branch on a non-empty live WhatsApp history'
  );
  // When history is non-empty it must set messages from history, not from res.messages (DB).
  const historyBranch = refresh.slice(0, refresh.indexOf('/api/whatsapp/conversation/'));
  assert.match(
    historyBranch,
    /waState\.messages\s*=\s*histRes\.messages/,
    '_waRefreshActiveChat must render the live WhatsApp history when available'
  );
});
