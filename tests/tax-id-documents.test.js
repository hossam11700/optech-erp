'use strict';
// Company TAX ID on every issued document.
// The Egyptian tax registration number 623-715-449 must appear on:
//   1. all four PDF documents built by server/lib/pdfgen.js
//      (invoice / quotation / purchase order / dispatch note);
//   2. all five print templates under public/print/;
//   3. every in-app document modal (invoices, quotations, purchase
//      orders, receipts) — directly or via an i18n key translated
//      with the Arabic label (الرقم الضريبي);
//   4. the Arabic dictionary carries the new keys;
//   5. cache pins were bumped so returning browsers get the fix.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildInvoicePDF, buildQuotationPDF, buildPurchaseOrderPDF, buildDispatchNotePDF, buildReceiptPDF } = require('../server/lib/pdfgen');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const TAX = 'TAX ID: 623-715-449';
const TAX_AR = 'الرقم الضريبي: 623-715-449';

function contentStream(pdf) {
  const s = pdf.toString('latin1');
  const m = s.match(/stream\n([\s\S]*?)\nendstream/);
  return m ? m[1] : '';
}

test('pdfgen: all five PDF documents carry the TAX ID line', () => {
  const rec = { id: 'T1', client: 'Test', supplier: 'Test', from: 'Test', date: '2026-12-26', amount: '100', _items: [{ desc: 'X', qty: 1, price: 100 }] };
  for (const [name, fn] of [
    ['invoice', buildInvoicePDF],
    ['quotation', buildQuotationPDF],
    ['purchase order', buildPurchaseOrderPDF],
    ['dispatch note', buildDispatchNotePDF],
    ['receipt', buildReceiptPDF],
  ]) {
    const cs = contentStream(Buffer.from(fn(rec), 'latin1'));
    assert.ok(cs.includes('(' + TAX + ') Tj'), name + ' PDF draws the TAX ID line');
  }
});

test('print templates: every document carries the TAX ID', () => {
  for (const f of ['INVOICE.html', 'Quotation.html', 'Cash-Receipt.html', 'PURCHASE_ORDER.html', 'Dispatch-Note.html']) {
    assert.ok(read('public', 'print', f).includes(TAX), f + ' contains "' + TAX + '"');
  }
});

test('in-app modals: each document module shows the TAX ID', () => {
  for (const f of ['invoices.js', 'quotations.js', 'purchase_orders.js', 'receipts.js']) {
    assert.ok(read('public', 'js', 'modules', f).includes('TAX ID: 623-715-449'), f + ' carries the TAX ID');
  }
});

test('i18n: Arabic translations carry the tax number for every new key', () => {
  const i18n = read('public', 'js', 'i18n.js');
  for (const k of [
    '21/2 Oriana Mall, El Mokattam<br>Mokattam • 11693 • Cairo<br>+20 1121450646 • info@optech-eg.com<br>TAX ID: 623-715-449',
    'Thank you for considering OPTECH IT Solutions — info@optech-eg.com | +20 1121450646 | TAX ID: 623-715-449',
    'OPTECH IT Solutions — 21/2 Oriana Mall, Al-Mokattam, Cairo — +20 1121450646 — info@optech-eg.com — TAX ID: 623-715-449',
    'OPTECH IT Solutions • +20 1121450646 • info@optech-eg.com • TAX ID: 623-715-449',
    '+20 1121450646 • info@optech-eg.com • TAX ID: 623-715-449',
  ]) {
    assert.ok(i18n.includes('"' + k + '"'), 'key present: ' + k.slice(0, 40));
    const m = i18n.match(new RegExp('"' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"([^"]+)"'));
    assert.ok(m && m[1].includes(TAX_AR), 'Arabic translation carries ' + TAX_AR);
  }
});

test('cache pins: touched modules are cache-busted', () => {
  const html = read('public', 'index.html');
  assert.match(html, /js\/i18n\.js\?v=20261227a/, 'i18n.js pin bumped');
  assert.match(html, /modules\/invoices\.js\?v=20261226a/, 'invoices.js pin added');
  assert.match(html, /modules\/receipts\.js\?v=20261227a/, 'receipts.js pin bumped');
  assert.match(html, /modules\/quotations\.js\?v=20261227a/, 'quotations.js pin bumped');
  assert.match(html, /modules\/purchase_orders\.js\?v=20261227a/, 'purchase_orders.js pin bumped');
});
