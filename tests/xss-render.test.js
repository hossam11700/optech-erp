'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const JS_DIR = path.resolve(__dirname, '..', 'public', 'js');
const MODULES = path.join(JS_DIR, 'modules');

const read = p => fs.readFileSync(path.join(JS_DIR, p), 'utf8');

test('esc() helper is defined in main.js', () => {
  const src = read('main.js');
  assert.match(src, /function esc\(s\)\{return String\(s\)\.replace\(/);
});

test('invoices/quotations/receipts rows escape user-entered client/phone/amount text', () => {
  const main = read('main.js');
  for (const needle of [
    "esc(inv.client)", "esc(inv.date)", "esc(inv.phone||'')",
    "esc(q.client)", "esc(q.date)", "esc(q.validUntil||'\u2014')", "esc(q.phone||'')",
    "esc(rec.from)", "esc(rec.amount)", "esc(rec.date)"
  ]) {
    assert.ok(main.includes(needle), 'main.js must contain ' + needle);
  }
});

test('customer rows escape name/phone/email/company/city', () => {
  const src = read(path.join('modules', 'customers.js'));
  for (const needle of ["esc(c.name)", "esc(c.phone||'\u2014')", "esc(c.email||'\u2014')", "esc(c.company||'\u2014')", "esc(c.city||'\u2014')"]) {
    assert.ok(src.includes(needle), 'customers.js must contain ' + needle);
  }
});

test('supplier render and prefill values are escaped', () => {
  const src = read(path.join('modules', 'suppliers.js'));
  for (const needle of ["esc(s.name)", "esc(s.category)", "esc(s.contactPerson)", "esc(s.paymentTerms)", "esc(s.products)", "esc(val||'')", "esc(s.notes||'')"]) {
    assert.ok(src.includes(needle), 'suppliers.js must contain ' + needle);
  }
});

test('inventory name/sku/category/location/unit/description are escaped', () => {
  const src = read(path.join('modules', 'inventory.js'));
  for (const needle of ["esc(it.name)", "esc(it.sku)", "esc(it.category", "esc(it.location", "esc(it.unit)", "esc(it.description)"]) {
    assert.ok(src.includes(needle), 'inventory.js must contain ' + needle);
  }
});

test('invoice and quotation modal prefills escape attribute context', () => {
  const inv = read(path.join('modules', 'invoices.js'));
  assert.ok(inv.includes("esc(rec.client||'')"));
  const quo = read(path.join('modules', 'quotations.js'));
  for (const needle of ["esc(rec.client||'')", "esc(rec.phone||'')", "esc(rec.email||'')"]) {
    assert.ok(quo.includes(needle), 'quotations.js must contain ' + needle);
  }
});

test('no core renderer interpolates a raw user string into an onclick handler', () => {
  const flag = /onclick="[^"]*\$\{inv\.phone|onclick="[^"]*\$\{client\}/;
  const main = read('main.js');
  assert.ok(!flag.test(main), 'raw unbounded interpolation into onclick found');
});