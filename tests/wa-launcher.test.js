'use strict';
// The WhatsApp module was rewritten as a launcher: the ERP no longer runs a
// chat inbox / sync engine (whatsapp-web.js + puppeteer + 855 routes of
// conversation sync) — every interaction happens on web.whatsapp.com itself.
// These tests pin that architecture so the heavy machinery never creeps back:
//  1. The frontend module only opens WhatsApp Web (no API calls, no polling).
//  2. package.json no longer carries whatsapp-web.js / puppeteer (9 vulns).
//  3. The server-side worker/manager/routes are gone and unmounted.
//  4. External "send via WhatsApp" buttons build web.whatsapp.com links.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const exists = (...p) => fs.existsSync(path.join(ROOT, ...p));

const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const mainSrc = read('public', 'js', 'main.js');
const quotationsSrc = read('public', 'js', 'modules', 'quotations.js');
const indexHtml = read('public', 'index.html');
const serverIndex = read('server', 'index.js');
const pkg = JSON.parse(read('package.json'));

test('frontend module: launcher only — opens WhatsApp Web, no sync machinery', () => {
  // The entry point main.js dispatches to must still exist.
  assert.match(waSrc, /function\s+renderWhatsApp\s*\(/, 'renderWhatsApp must exist');

  // It must open WhatsApp Web…
  assert.match(
    waSrc,
    /web\.whatsapp\.com/,
    'the module must open web.whatsapp.com'
  );

  // …and must not talk to the removed server API or drive the old inbox.
  assert.ok(!waSrc.includes('/api/whatsapp'), 'no calls to the removed /api/whatsapp API');
  assert.ok(!waSrc.includes('_waSelectConv'), 'no reference to the removed conversation picker');
  assert.ok(!waSrc.includes('wa_customer_ref'), 'the customer-ref bridge to the removed inbox is gone');
  assert.ok(!/\bsetInterval\s*\(/.test(waSrc), 'no polling timers — WhatsApp Web does the work');
});

test('package.json: whatsapp-web.js and puppeteer are removed', () => {
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  assert.ok(!('whatsapp-web.js' in deps), 'whatsapp-web.js must be uninstalled');
  assert.ok(!('puppeteer' in deps), 'puppeteer must be uninstalled');
});

test('server: worker, manager and routes are gone and unmounted', () => {
  assert.ok(!exists('server', 'routes', 'whatsapp.js'), 'routes/whatsapp.js must be removed');
  assert.ok(!exists('server', 'lib', 'linked-device-worker.js'), 'the puppeteer worker must be removed');
  assert.ok(!exists('server', 'lib', 'linked-device-manager.js'), 'the worker manager must be removed');

  assert.ok(!serverIndex.includes("require('./routes/whatsapp')"), 'router must be unmounted');
  assert.ok(!serverIndex.includes('/api/whatsapp'), 'no /api/whatsapp mount');
  assert.ok(!serverIndex.includes('linked-device-manager'), 'no manager import');
});

test('invoice WhatsApp buttons open WhatsApp Web; quotation sends are gated', () => {
  // sendWhatsApp(phone, type, id) in main.js: builds a prefilled chat link
  // instead of fetching a PDF and sharing it.
  const fn = mainSrc.slice(mainSrc.indexOf('function sendWhatsApp'));
  const body = fn.slice(0, fn.indexOf('\nfunction ') > 0 ? fn.indexOf('\nfunction ') : 4000);
  assert.match(body, /web\.whatsapp\.com\/send/, 'sendWhatsApp must open a WhatsApp Web chat');
  assert.ok(!body.includes('/api/whatsapp'), 'sendWhatsApp must not call the removed API');

  // The quotation post-save flow: no linked-device PDF push, no inbox jump,
  // and no direct WhatsApp Web open — Phase 6 queues the send for owner
  // approval through the gated route instead.
  assert.ok(!quotationsSrc.includes('/api/whatsapp/'), 'quotations must not post to /api/whatsapp');
  assert.ok(!quotationsSrc.includes('_waSelectConv'), 'quotations must not jump into the removed inbox');
  assert.match(quotationsSrc, /docProposeSend\('quotation'/, 'quotation flow queues a gated send via docProposeSend');
  assert.ok(!quotationsSrc.includes('web.whatsapp.com/send'), 'quotation flow never opens WhatsApp Web directly');
});

test('index.html: module stylesheet dropped, script cache-busted', () => {
  assert.ok(!indexHtml.includes('css/whatsapp.css'), 'whatsapp.css must no longer be linked');
  assert.match(indexHtml, /js\/modules\/whatsapp\.js\?v=/, 'whatsapp.js must be cache-busted');
});
