'use strict';
/**
 * Print Preview fallback button (next to Print & Save in every document
 * wizard toolbar). Opens the print template in a NEW TAB with print=false
 * (no auto-print) so the user can print manually if the browser blocks the
 * hidden iframe's print(). Must never call window.print() itself.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');

// module file -> { fn: wrapper name, lssKey, template, toolbar: onclick token present in the file }
const MODULES = {
  'invoices.js':        { fn: 'invPrintPreview', lssKey: 'printInvoiceData',   template: 'print/INVOICE.html',        savedFn: 'invPrintPreviewSaved' },
  'quotations.js':      { fn: 'qPrintPreview',   lssKey: 'printQuotationData', template: 'print/Quotation.html' },
  'receipts.js':        { fn: 'recPrintPreview', lssKey: 'printReceiptData',   template: 'print/Cash-Receipt.html' },
  'purchase_orders.js': { fn: 'poPrintPreview',  lssKey: 'printPOData',        template: 'print/PURCHASE_ORDER.html', savedFn: 'poPrintPreviewSaved' },
  'dispatch_notes.js':  { fn: 'dispPrintPreview',lssKey: 'printDispatchData',  template: 'print/Dispatch-Note.html' },
};

test('_openPrintPreview opens a new tab with print=false and never prints', () => {
  assert.ok(MAIN.includes('function _openPrintPreview(templatePath, recordId)'), 'helper exists in main.js');
  const body = MAIN.slice(MAIN.indexOf('function _openPrintPreview'),
                          MAIN.indexOf('function _openPrintPreview') + 800);
  assert.ok(body.includes("'&print=false'"), 'preview URL carries print=false (no auto-print)');
  assert.ok(body.includes('window.open('), 'opens a new tab');
  assert.ok(!body.includes('window.print()') && !body.includes('contentWindow.print()'),
    'preview path must never call window.print()');
});

test('every module has a preview wrapper storing its print data and opening its template', () => {
  for (const [file, m] of Object.entries(MODULES)) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', file), 'utf8');
    assert.ok(src.includes(`function ${m.fn}()`), `${file}: defines ${m.fn}`);
    assert.ok(src.includes(`_lss('${m.lssKey}'`), `${file}: stores ${m.lssKey} for the template`);
    assert.ok(src.includes(`_openPrintPreview('${m.template}'`), `${file}: previews ${m.template}`);
  }
});

test('a Print Preview button sits next to every Print & Save button', () => {
  for (const file of Object.keys(MODULES)) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', file), 'utf8');
    assert.ok(src.includes(`onclick="${MODULES[file].fn}()"`), `${file}: toolbar button wired to ${MODULES[file].fn}()`);
    assert.ok(/Print & Save/.test(src) && /Print Preview/.test(src), `${file}: both buttons present`);
  }
});

test('table-level previews for saved records exist where a Print button exists', () => {
  const inv = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'invoices.js'), 'utf8');
  const po = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'purchase_orders.js'), 'utf8');
  assert.ok(inv.includes('function invPrintPreviewSaved(invoiceId)'), 'invoices: saved-record preview fn');
  assert.ok(po.includes('function poPrintPreviewSaved(id)'), 'POs: saved-record preview fn');
});

test('preview reuses the same localStorage contract as the hidden-iframe flow', () => {
  for (const [file, m] of Object.entries(MODULES)) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', file), 'utf8');
    // The iframe flow and the preview flow must write the SAME key.
    const iframeKey = src.match(/_lss\('(print\w+)'/);
    assert.ok(iframeKey, `${file}: has an iframe-flow print key`);
    assert.strictEqual(iframeKey[1], m.lssKey, `${file}: preview and iframe flows share ${m.lssKey}`);
  }
});
