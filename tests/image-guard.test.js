'use strict';
/**
 * Broken-image guard (spec §3.4): thumbnails render through
 * imgOrPlaceholder(); a failed <img> swaps itself for the dashed
 * placeholder carried URI-encoded in data-ph.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = read('public/js/main.js');
const INV = read('public/js/modules/inventory.js');
const QUO = read('public/js/modules/quotations.js');

test('main.js defines the guard helpers', () => {
  assert.ok(MAIN.includes('function imgOrPlaceholder('), 'imgOrPlaceholder exists');
  assert.ok(MAIN.includes('function _imgFail('), '_imgFail exists');
  assert.ok(MAIN.includes('function _placeholderHTML('), '_placeholderHTML exists');
  assert.ok(MAIN.includes('onerror="_imgFail(this)"'), 'the img carries the inline handler');
  assert.ok(MAIN.includes('encodeURIComponent(_placeholderHTML'), 'placeholder travels URI-encoded');
});

test('every product thumbnail goes through the guard (7 sites)', () => {
  assert.ok(!INV.includes('<img src="${it.imgBase64}"'), 'inventory.js has no unguarded img');
  assert.ok(!QUO.includes('<img src="${it.imgBase64}"'), 'quotations.js has no unguarded img');
  assert.equal((INV.match(/imgOrPlaceholder\(/g) || []).length, 6, 'six inventory sites');
  assert.ok(QUO.includes('imgOrPlaceholder(it.imgBase64'), 'qRowHTML uses the guard');
});

test('_imgFail replaces a failed image with the decoded placeholder', () => {
  /* Extract the three standalone helpers from main.js and run them in a
     tiny context — they only need the URI codecs. */
  const start = MAIN.indexOf('function _placeholderHTML(');
  assert.ok(start > 0, 'helper block found');
  let d = 0, started = false, close = -1;
  const fnEnd = MAIN.indexOf('function _imgFail(');
  for (let j = MAIN.indexOf('{', fnEnd); j < MAIN.length; j++) {
    if (MAIN[j] === '{') { d++; started = true; }
    else if (MAIN[j] === '}') { d--; if (started && d === 0) { close = j; break; } }
  }
  const code = MAIN.slice(start, close + 1);
  const ctx = { encodeURIComponent, decodeURIComponent };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const { imgOrPlaceholder, _imgFail } = ctx;

  const html = imgOrPlaceholder('/api/images/file/gone.jpg', 'width:44px;height:36px;', 'P');
  assert.ok(html.includes('onerror="_imgFail(this)"'), 'img carries the guard');
  const ph = html.match(/data-ph="([^"]*)"/)[1];
  assert.ok(ph.includes('%3Cdiv'), 'placeholder is URI-encoded inside the attribute');

  let replaced = null;
  const img = { getAttribute: n => (n === 'data-ph' ? ph : null), parentNode: {}, set outerHTML(v) { replaced = v; } };
  _imgFail(img);
  assert.ok(replaced && replaced.startsWith('<div'), 'img replaced by the placeholder div');
  assert.ok(replaced.includes('width:44px'), 'box style preserved');

  assert.doesNotThrow(() => _imgFail({ getAttribute: () => null, parentNode: {} }), 'missing data-ph never throws');
  assert.doesNotThrow(() => _imgFail({ getAttribute: () => '%E0%A4%A', parentNode: {} }), 'bad encoding never throws');
});
