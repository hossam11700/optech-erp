'use strict';
// Collapsible sidebar (design 2026-12-19): desktop collapses to a
// 64px icon rail. The whole layout hangs on --sidebar-width, so the
// collapsed state only redefines that variable — inside a desktop
// guard, so the mobile slide-in (max-width: 768px) never sees it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const css = read('public', 'css', 'style.css');
const html = read('public', 'index.html');
const mainSrc = read('public', 'js', 'main.js');
const i18nSrc = read('public', 'js', 'i18n.js');

test('sidebar: the 64px override lives inside the desktop guard, no collapsed rules before it', () => {
  const guard = css.lastIndexOf('@media (min-width: 769px)');
  assert.ok(guard !== -1, 'the desktop guard exists');
  assert.match(css.slice(guard, guard + 1200), /--sidebar-width:\s*64px/, 'the width override follows the guard');
  assert.ok(css.indexOf('nav-collapsed') > guard, 'no collapsed-state rule exists outside the guard');
});

test('sidebar: the chevron button is in the markup, hidden by default, shown only in the guard', () => {
  assert.match(html, /id="sidebar-collapse-btn"/, 'the toggle button exists');
  assert.match(html, /onclick="toggleSidebarNav\(\)"/, 'it calls the toggle');
  assert.match(css, /\.sidebar-collapse-btn\s*\{[^}]*display:\s*none/, 'hidden by default (so mobile never sees it)');
  const guard = css.lastIndexOf('@media (min-width: 769px)');
  assert.match(css.slice(guard, guard + 400), /\.sidebar-collapse-btn\s*\{\s*display:\s*flex/, 'shown in the desktop guard');
});

test('sidebar: an inline head script restores the state before first paint', () => {
  assert.match(html, /localStorage\.getItem\('optech_sidebar_collapsed'\)/, 'reads the stored state');
  assert.match(html, /documentElement\.classList\.add\('nav-collapsed'\)/, 'applies the class to <html>');
});

test('sidebar: toggleSidebarNav flips the class and persists the choice', () => {
  assert.match(mainSrc, /function toggleSidebarNav\s*\(/, 'the toggle exists');
  assert.match(mainSrc, /classList\.toggle\('nav-collapsed'\)/, 'it toggles the html class');
  assert.match(mainSrc, /localStorage\.setItem\('optech_sidebar_collapsed'/, 'it persists to localStorage');
  assert.match(mainSrc, /aria-expanded/, 'it keeps aria-expanded in sync');
});

test('sidebar: every nav label is wrapped so CSS can hide it', () => {
  const spans = (html.match(/class="nav-label"/g) || []).length;
  assert.ok(spans >= 15, 'at least 15 nav-label spans, found ' + spans);
});

test('sidebar: RTL mirrors the chevron and the CRM flyout', () => {
  assert.match(css, /body\.rtl \.sidebar-collapse-btn\s*\{[^}]*right:\s*calc\(var\(--sidebar-width/, 'chevron flips in RTL');
  assert.match(css, /body\.rtl html\.nav-collapsed \.nav-dropdown-content\.open\s*\{[^}]*right:\s*100%/, 'flyout flips in RTL');
  assert.match(css, /body\.rtl html\.nav-collapsed \.nav-item:hover\s*\{[^}]*padding-right:\s*0/, 'hover shift is neutralized in RTL');
});

test('sidebar: the two new strings have Arabic', () => {
  assert.ok(i18nSrc.includes('"Collapse sidebar"'), 'missing Arabic for Collapse sidebar');
  assert.ok(i18nSrc.includes('"Expand sidebar"'), 'missing Arabic for Expand sidebar');
});

test('sidebar: style.css cache-bust pin moved to 20261221a, main.js at 20261226b', () => {
  assert.match(html, /css\/style\.css\?v=20261221a/, 'style.css pin bumped');
  assert.match(html, /js\/main\.js\?v=20261226b/, 'main.js pin moved for the quotation send gate');
});
