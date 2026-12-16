'use strict';
// The inbox layout and bubble-colour contract — three user reports on
// 2026-12-12, verified live before the fix:
//   1. Sent messages were unreadable in dark mode: the bubble kept
//      its light #dcf8c6 while the text came from var(--text-main),
//      which is #e0ebe3 (near-white) on a dark theme.
//   2. The mark-all (✓✓) button above the chat list is not needed.
//   3. The whole module sat in a 720px column with fixed 250/330/370px
//      pane caps — tiny on large screens; it must span the page and
//      size itself from the viewport.
// Pins:
//   1. markup: addressable ids, no leftover fixed caps / 720px column,
//      and no mark-all button (the function behind it stays).
//   2. markup: bubbles are .wa-msg/.wa-bubble with no inline colours.
//   3. css: the layout rules, the light/dark bubble palettes, and the
//      small-screen fallback.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const css = read('public', 'css', 'style.css');
const indexHtml = read('public', 'index.html');

test('layout markup: the inbox is full-width with viewport-sized panes', () => {
  const rw = waSrc.slice(waSrc.indexOf('function renderWhatsApp('));
  assert.match(rw, /id="wa-inbox-wrap"/, 'the page wrapper is addressable');
  assert.ok(!/max-width:720px/.test(waSrc), 'the old 720px column is gone from the module');

  const shell = waSrc.slice(waSrc.indexOf('function _waInboxHtml('), waSrc.indexOf('function _waInboxPaintList('));
  assert.match(shell, /id="wa-inbox-shell"/, 'the two-pane row has an id');
  assert.match(shell, /id="wa-inbox-pane"/, 'the chat-list pane has an id');
  assert.match(shell, /id="wa-inbox-thread"/, 'the thread keeps its id');
  assert.match(shell, /id="wa-inbox-list"/, 'the list keeps its id (other tests open chats through it)');
  assert.ok(!/max-height:370px/.test(shell), 'the list no longer caps at 370px');
  assert.ok(!/flex:0 0 250px/.test(shell), 'the pane is no longer a fixed 250px');

  const thread = waSrc.slice(waSrc.indexOf('function _waInboxThread('), waSrc.indexOf('function _waInboxHtml('));
  assert.match(thread, /id="wa-inbox-msgs"/, 'the message area keeps its id');
  assert.ok(!/max-height:330px/.test(thread), 'the message area no longer caps at 330px');
  assert.match(thread, /id="wa-inbox-form"/, 'the composer row is addressable');

  // The mark-all button is gone; the launcher card gained an id so
  // the wide-page CSS can cap it while the local card spans.
  assert.ok(!/wa-inbox-readall/.test(waSrc), 'no mark-all button anywhere in the module');
  assert.match(rw, /id="wa-launch-card"/, 'the WhatsApp Web card is addressable');
});

test('bubble markup: colours live in CSS, never inline', () => {
  const msg = waSrc.slice(waSrc.indexOf('function _waInboxMsgHtml('), waSrc.indexOf('function _waInboxMsgs('));
  assert.match(msg, /class="wa-msg\$\{mine \? ' mine' : ' other'\}"/, 'the row carries mine/other');
  assert.match(msg, /class="wa-bubble"/, 'the bubble is a class, not inline styles');
  assert.match(msg, /class="wa-bubble-meta"/, 'the timestamp rides in its own class');
  assert.match(msg, /class="wa-tick\$\{read \? ' wa-tick-read' : ''\}"/, 'the read tick is a class');
  assert.ok(!/dcf8c6/.test(msg), 'no hardcoded bubble colour left in the JS');
  assert.ok(!/var\(--text-main/.test(msg), 'the bubble no longer inherits the theme text colour');
  assert.ok(!/rgba\(0,0,0,\.35\)/.test(msg), 'no inline tick colour either');
  // Escaping is untouched: the text still goes through esc().
  assert.match(msg, /esc\(String\(m\.text \|\| m\.label \|\| ''\)\)/, 'message text is still escaped');
});

test('bubble css: light mode dark ink, dark mode WhatsApp green', () => {
  // Layout: full width, viewport clamp, small-screen fallback.
  assert.match(css, /#wa-inbox-wrap\s*\{[^}]*max-width:\s*none/, 'the wrapper spans the page');
  assert.match(css, /#wa-inbox-shell\s*\{[^}]*height:\s*clamp\(/, 'the shell height follows the viewport');
  assert.match(css, /#wa-local-body\s*\{[^}]*container-type:\s*inline-size/, 'the pane row measures ITSELF (a container cannot restyle itself)');
  assert.match(css, /@container \(max-width: 625px\)/, 'and stacks one px below the row minimum (250+16+360=626) so it never wraps');
  // The container block must come AFTER the base pane/thread rules or
  // equal specificity lets the base `flex` values win (found live).
  assert.ok(css.indexOf('@container (max-width: 625px)') > css.indexOf('#wa-inbox-thread {'), 'the stack overrides are declared after the base rules');
  assert.match(css, /#wa-inbox-pane\s*\{[^}]*flex:\s*0 0 clamp\(/, 'the list pane scales with the window');
  assert.match(css, /#wa-inbox-msgs\s*\{[^}]*overflow-y:\s*auto/, 'the thread scrolls');
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?#wa-inbox-shell\s*\{\s*height:\s*auto/, 'phones stack instead of clamping');
  assert.match(css, /#wa-inbox-pane\s*\{[^}]*max-height:\s*100%/, 'the pane is bounded by the row height (the list content must not stretch it)');
  assert.match(css, /#wa-inbox-thread\s*\{[^}]*max-height:\s*100%/, 'the thread is bounded too');
  assert.match(css, /#wa-inbox-list\s*\{[^}]*flex:\s*1 1 0;[^}]*min-height:\s*0/, 'the list shrinks and scrolls inside the pane');
  assert.match(css, /#wa-inbox-msgs\s*\{[^}]*flex:\s*1 1 0/, 'the message area shrinks and scrolls inside the thread');
  assert.match(css, /#wa-biz-card,\s*\n?#wa-launch-card\s*\{[^}]*max-width:\s*940px/, 'the launcher panels stay readable when wide');

  // Sent bubble: always light green with DARK ink in light mode…
  assert.match(css, /\.wa-msg\.mine \.wa-bubble\s*\{[^}]*background:\s*#dcf8c6/, 'light mode keeps the WhatsApp green');
  assert.match(css, /\.wa-msg\.mine \.wa-bubble\s*\{[^}]*color:\s*#12281c/, '…with dark ink, not the theme colour');
  // …and WhatsApp's own deep green with light ink in dark mode, so
  // the text can never vanish on a light background again.
  assert.match(css, /body\.dark-mode \.wa-msg\.mine \.wa-bubble\s*\{[^}]*background:\s*#005c4b/, 'dark mode uses WhatsApp deep green');
  assert.match(css, /body\.dark-mode \.wa-msg\.mine \.wa-bubble\s*\{[^}]*color:\s*#eafff5/, 'dark mode ink is light on the deep green');
  // The received bubble still follows the theme (its background does).
  assert.match(css, /\.wa-bubble\s*\{[\s\S]*?background:\s*var\(--bg-gray/, 'received bubbles follow the theme background');

  // Chat-list rows: the selected row's name must be readable in BOTH
  // themes (the live screenshot caught the same bug there).
  const row = waSrc.slice(waSrc.indexOf('function _waInboxRow('), waSrc.indexOf('function _waInboxListRows('));
  assert.match(row, /class="wa-row\$\{active \? ' sel' : ''\}"/, 'the row carries a selection class');
  assert.match(row, /class="wa-row-name"/, 'the contact name is a class');
  assert.ok(!/e8f7ee/.test(row), 'no inline selection colour in the JS');
  assert.match(row, /#25D366/, 'the unread pill keeps WhatsApp green');
  assert.match(css, /\.wa-row\.sel \.wa-row-name\s*\{[^}]*color:\s*var\(--text-main, #111b21\)/, 'light mode: dark ink on the light selection');
  assert.match(css, /body\.dark-mode \.wa-row\.sel \.wa-row-name\s*\{[^}]*color:\s*#e9edef/, 'dark mode: light ink on the dark selection');
});

test('cache-busts: the fixed files are re-fetched', () => {
  assert.match(indexHtml, /css\/style\.css\?v=20261216a/, 'style.css cache-busted (bubble + layout CSS)');
  assert.match(indexHtml, /js\/modules\/whatsapp\.js\?v=20261216a/, 'whatsapp.js cache-busted (markup moved to classes)');
});
