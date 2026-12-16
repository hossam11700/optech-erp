'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const waSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');

test('label hue is deterministic and bounded', () => {
  const fn = waSrc.slice(waSrc.indexOf('function waLabelHue('), waSrc.indexOf('function _waLabelChip('));
  const sb = {}; vm.runInNewContext(fn, sb);
  const a = sb.waLabelHue('VIP'), b = sb.waLabelHue('جملة');
  assert.equal(a, sb.waLabelHue('VIP'));
  assert.ok(a >= 0 && a < 360 && b >= 0 && b < 360 && Number.isInteger(a) && Number.isInteger(b));
  assert.notEqual(sb.waLabelStyle('VIP'), sb.waLabelStyle('جملة'));
});

test('profile exposes all labels as multi-select colored toggles', () => {
  assert.match(waSrc, /function waLabelToggle\(btn\)/);
  assert.match(waSrc, /wa-prof-label-options/);
  assert.match(waSrc, /const vocab = \[\.\.\.new Set\(\[\.\.\._waInboxLabelVocab\(\), \.\.\.labels\]\)\]\.sort\(\);/,
    'the vocabulary includes labels used on other chats, not only CRM records');
  assert.match(waSrc, /aria-pressed=/);
  assert.match(waSrc, /waLabelStyle\(/);
  assert.ok((waSrc.match(/wa-label-colored/g) || []).length >= 3);
  assert.ok(i18nSrc.includes('"Available labels"'));
});
