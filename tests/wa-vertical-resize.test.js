'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const waSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');

test('bottom handle changes and persists the conversation height', () => {
  assert.match(waSrc, /id="wa-inbox-vertical-resizer"/);
  assert.match(waSrc, /function _waInboxVerticalInit\(/);
  const downStart = waSrc.indexOf("grip.addEventListener('pointerdown'", waSrc.indexOf('function _waInboxVerticalInit('));
  const down = waSrc.slice(downStart, waSrc.indexOf('const move =', downStart));
  assert.match(down, /const shell = document\.getElementById\('wa-inbox-shell'\)/,
    'the drag re-reads the current shell after the inbox DOM is repainted');
  assert.match(waSrc, /startH \+ ev\.clientY - startY/);
  assert.match(waSrc, /localStorage\.setItem\('waInboxH'/);
  assert.match(waSrc, /localStorage\.getItem\('waInboxH'/);
  assert.match(cssSrc, /#wa-inbox-vertical-resizer\s*\{[^}]*cursor:\s*row-resize/s);
  assert.ok(i18nSrc.includes('"Drag to resize height"'));
});
