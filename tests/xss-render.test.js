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
    "esc(inv.client)", "esc(inv.date)",
    // invoice/PO phone is no longer interpolated into HTML onclick handlers
    // (Phase 7: docProposeSend looks it up from the in-memory db server-side),
    // so esc(inv.phone||'') is no longer required in main.js.
    // quotation rows no longer render q.phone in HTML (Phase 6 send gate
    // queues via the API) — the remaining user-entered fields stay escaped.
    "esc(q.client)", "esc(q.date)", "esc(q.validUntil||'\u2014')",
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

test('csvSafe() cell encoder exists in main.js and is used by CSV exporters', () => {
  const main = read('main.js');
  assert.match(main, /function csvSafe\(v\)\{/);
  assert.ok(main.includes('csvSafe(v)'), 'main.js exporters must route cells through csvSafe(v)');
  for (const p of ['modules/crm.js', 'modules/customers.js', 'modules/inventory.js', 'modules/suppliers.js', 'app.js']) {
    const src = read(p);
    assert.ok(src.includes('csvSafe(v)'), p + ' must route cells through csvSafe(v)');
  }
});

test('crm.js deal cards, leads rows and activities escape user fields', () => {
  const src = read(path.join('modules', 'crm.js'));
  for (const needle of [
    "esc(c.id)", "esc(c.name)", "esc(c.company||'')", "esc(c.source)", "esc(c.closeDate",
    "esc(r.name||'')", "esc(r.company||'')", "esc(r.phone||'')", "esc(r.email||'')", "esc(r.notes||'')",
    "esc(a.desc||a.description||'—')", "esc(a.date||'')",
    "confirmDeleteDeal('${esc(c.id)}')", "openEditModal('${esc(c.id)}')",
    "deleteActivity('${esc(a.id)}')"
  ]) {
    assert.ok(src.includes(needle), 'crm.js must contain ' + needle);
  }
});

test('dashboard.js timeline and recent-invoices rows escape user fields', () => {
  const src = read(path.join('modules', 'dashboard.js'));
  for (const needle of [
    "esc(inv.client)", "esc(inv.date)", "esc(a.date)",
    "esc(a.desc||a.description||'—')", "esc(a.time", "esc(a.leadName)", "esc(a.user)", "esc(a.next)",
    "esc(i.sku||'—')"
  ]) {
    assert.ok(src.includes(needle), 'dashboard.js must contain ' + needle);
  }
});

test('reports.js escapes top-customer and system-log rows', () => {
  const src = read(path.join('modules', 'reports.js'));
  for (const needle of ["esc(c.name)", "esc(a.date||'—')", "esc(a.time||'—')", "esc(a.type||'—')", "esc(a.description||'—')", "esc(a.user||'—')", "esc(a.id)"]) {
    assert.ok(src.includes(needle), 'reports.js must contain ' + needle);
  }
});

test('auth.js admin module escapes activities, users table and admin handlers', () => {
  const src = read(path.join('modules', 'auth.js'));
  for (const needle of [
    "esc(activity.desc || activity.description || __('No description'))",
    "esc(activity.time || activity.date || '')",
    "undoActivity('${esc(activity.id)}')",
    "esc(u.name||u.username)", "esc(u.username)", "esc(u.role||__('user'))",
    "openUserModal('${esc(u.id)}'", "doDeleteUser('${esc(u.id)}')"
  ]) {
    assert.ok(src.includes(needle), 'auth.js must contain ' + needle);
  }
});

test('woocommerce.js contenteditable descriptions are escaped and decoded on save', () => {
  const src = read(path.join('modules', 'woocommerce.js'));
  assert.ok(src.includes("escapeHtml(p.description||'')"));
  assert.ok(src.includes("escapeHtml(p.short_description||'')"));
  assert.ok(src.includes('_wcDecodeEntities(document.getElementById(\'wcp-description\')'));
  assert.ok(src.includes('_wcDecodeEntities(document.getElementById(\'wcp-short-desc\')'));
});

test('whatsapp.js launcher keeps phone/message out of HTML sinks', () => {
  // The launcher renders only static markup + __() literals; the phone and
  // message values are never interpolated into HTML — they go into the chat
  // URL via encodeURIComponent, so there is no XSS sink left in the module.
  const src = read(path.join('modules', 'whatsapp.js'));
  assert.match(src, /encodeURIComponent/, 'chat URL must be built with encodeURIComponent');
  for (const line of src.split('\n')) {
    if (!line.includes('innerHTML')) continue;
    for (const raw of ['${phone', '${message', '${num', '${url']) {
      assert.ok(!line.includes(raw), 'user input must never reach innerHTML: ' + line.trim().slice(0, 90));
    }
  }
});

test('print templates escape raw fields into innerHTML sinks', () => {
  const PRINT = path.resolve(__dirname, '..', 'public', 'print');
  for (const f of ['Dispatch-Note.html', 'INVOICE.html', 'Quotation.html', 'PURCHASE_ORDER.html']) {
    const src = fs.readFileSync(path.join(PRINT, f), 'utf8');
    assert.match(src, /function esc\(s\)\{return String\(s==null/, f + ' must define the standalone esc() helper');
  }
  const dn = fs.readFileSync(path.join(PRINT, 'Dispatch-Note.html'), 'utf8');
  assert.ok(dn.includes('esc(fields[i].val)'));
  assert.ok(dn.includes("esc(it.name||'')"));
  const inv = fs.readFileSync(path.join(PRINT, 'INVOICE.html'), 'utf8');
  assert.ok(inv.includes("esc(item.desc || '')"));
  const quo = fs.readFileSync(path.join(PRINT, 'Quotation.html'), 'utf8');
  assert.ok(quo.includes("esc(item.imgBase64)"), 'Quotation.html must escape imgBase64');
  assert.ok(quo.includes("esc(item.desc || '')") && quo.includes("esc(item.spec || '')"));
  assert.ok(quo.includes('esc(term)'));
  const po = fs.readFileSync(path.join(PRINT, 'PURCHASE_ORDER.html'), 'utf8');
  assert.ok(po.includes("esc(item.desc || '')"));
});