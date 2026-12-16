'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const i18nSrc = read('public', 'js', 'i18n.js');

test('images and PDFs open a shared accessible viewer', () => {
  assert.match(waSrc, /function waMediaView\(kind, url, name\)/);
  assert.match(waSrc, /function waMediaViewClose\(/);
  assert.match(waSrc, /kind === 'pdf'/);
  assert.match(waSrc, /data-act="view-media"/);
  assert.match(waSrc, /e\.key === 'Escape'\) waMediaViewClose\(\)/);
  assert.match(cssSrc, /\.wa-media-viewer\s*\{[^}]*position:\s*fixed/s);
  assert.match(cssSrc, /\.wa-media-viewer-frame\s*\{[^}]*width:\s*min\(1100px, 92vw\)/s);
  for (const key of ['Media preview', 'Close preview']) assert.ok(i18nSrc.includes('"' + key + '"'));
});

test('only PDF documents use the iframe action; other documents keep their link', () => {
  const msg = waSrc.slice(waSrc.indexOf('function _waInboxMsgHtml('), waSrc.indexOf('function _waInboxMsgs('));
  assert.match(msg, /application\/pdf|\.pdf/);
  assert.match(msg, /data-kind="pdf"/);
  assert.match(msg, /data-kind="image"/);
  assert.match(msg, /target="_blank"/);
});
