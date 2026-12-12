'use strict';
// Print-to-file titles. The hidden-iframe print flow names the saved
// PDF after `document.title` at the moment print() runs (that is what
// the browser's "Save as PDF" dialog reads), so every _printViaFrame
// caller must pass a docTitle. Invoices, quotations and purchase
// orders always did — receipts and dispatch notes passed nothing, so
// their PDFs saved as "OPTECH ERP v2.pdf" while an invoice from the
// same flow saved as "Ahmed_INV-0001_20261211.pdf".
// Pins:
//  1. receipts: recSaveAndPrint passes <from>_REC-<id>_<date>,
//     sanitised exactly the way the invoice title sanitises its
//     client (spaces → _, Arabic kept, dd/mm/yyyy compacted as the
//     document shows it).
//  2. dispatch: dispatchSaveAndPrint passes
//     <destination|warehouse|DN>_DISP-<id>_<date>.
//  3. no caller regressed: every _printViaFrame call site in the five
//     document modules passes all three arguments, and the three that
//     already did keep their title expressions.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const recSrc = read('public', 'js', 'modules', 'receipts.js');
const dispSrc = read('public', 'js', 'modules', 'dispatch_notes.js');
const invSrc = read('public', 'js', 'modules', 'invoices.js');
const quoSrc = read('public', 'js', 'modules', 'quotations.js');
const poSrc = read('public', 'js', 'modules', 'purchase_orders.js');

// Extract an async function by its start marker and the next top-level
// function that follows it.
function extract(src, start, end) {
  const i = src.indexOf(start);
  assert.ok(i > -1, 'starts with ' + start);
  const j = src.indexOf(end, i);
  assert.ok(j > i, 'ends before ' + end);
  return src.slice(i, j);
}

test('receipts: recSaveAndPrint titles the print like invoices do', async () => {
  const block = extract(recSrc, 'async function recSaveAndPrint(', 'function recPrintPreview');
  const calls = [];
  const sb = {
    recCollect: () => ({ id: '000042', from: 'أحمد محمد', amount: '1500', date: '11/12/2026' }),
    _pushReceipt: async () => {},
    _lss: () => {},
    _printViaFrame: (...a) => calls.push(a),
    window: { matchMedia: () => ({ matches: false }) }, // desktop path
    toast: () => {}, closeModalShell: () => {},
    setTimeout, console,
  };
  vm.createContext(sb);
  vm.runInContext(block, sb);
  await sb.recSaveAndPrint();

  assert.equal(calls.length, 1, 'one print issued');
  const [tpl, id, title] = calls[0];
  assert.equal(tpl, 'print/Cash-Receipt.html', 'right template');
  assert.equal(id, '000042', 'record id passed through');
  assert.equal(title, 'أحمد_محمد_REC-000042_11122026',
    'from_REC-id_date — Arabic kept, spaces → _, date compacted as printed');
});

test('dispatch: dispatchSaveAndPrint titles the print too', async () => {
  const block = extract(dispSrc, 'async function dispatchSaveAndPrint(', 'function dispPrintPreview');
  const calls = [];
  const sb = {
    dispatchCollect: () => ({ id: 'DISP-000007', date: '11/12/2026', destination: 'مستودع القاهرة', warehouse: 'WH-2' }),
    _pushDispatch: async () => {},
    _lss: () => {},
    _printViaFrame: (...a) => calls.push(a),
    window: { matchMedia: () => ({ matches: false }) },
    toast: () => {}, closeModalShell: () => {},
    setTimeout, console,
  };
  vm.createContext(sb);
  vm.runInContext(block, sb);
  await sb.dispatchSaveAndPrint();

  assert.equal(calls.length, 1, 'one print issued');
  const [tpl, id, title] = calls[0];
  assert.equal(tpl, 'print/Dispatch-Note.html', 'right template');
  assert.equal(id, 'DISP-000007', 'record id passed through');
  assert.equal(title, 'مستودع_القاهرة_DISP-000007_11122026',
    'destination_DISP-id_date');

  // No destination and no warehouse → a sane fallback, never "_DISP-...".
  const sb2 = { ...sb, dispatchCollect: () => ({ id: 'DISP-000008', date: '1/2/2026', destination: '', warehouse: '' }) };
  vm.createContext(sb2);
  vm.runInContext(block, sb2);
  await sb2.dispatchSaveAndPrint();
  assert.equal(calls[1][2], 'DN_DISP-000008_122026', 'empty who falls back to DN');
});

test('every _printViaFrame call site passes a title (and the old ones still do)', () => {
  const files = {
    'receipts.js': recSrc, 'dispatch_notes.js': dispSrc, 'invoices.js': invSrc,
    'quotations.js': quoSrc, 'purchase_orders.js': poSrc,
  };
  for (const [name, src] of Object.entries(files)) {
    const lines = src.split('\n').filter(l => l.includes('_printViaFrame('));
    assert.ok(lines.length > 0, name + ': has call sites');
    for (const line of lines) {
      assert.match(line, /_printViaFrame\('[^']+',\s*[^,]+,\s*.+\)/,
        name + ': call passes template, id and docTitle → ' + line.trim());
    }
  }
  // The three originals keep their established title expressions.
  assert.ok(invSrc.includes("client+'_INV-'+num+'_'+date"), 'invoice title unchanged');
  assert.ok(quoSrc.includes("client+'_QUO-'+num+'_'+date"), 'quotation title unchanged');
  assert.ok(poSrc.includes("supplier + '_PO-' + num + '_' + date"), 'PO title unchanged');

  // Without a cache-bust the fix never reaches a returning browser.
  const html = read('public', 'index.html');
  assert.match(html, /modules\/receipts\.js\?v=\d{8}[a-z]/, 'receipts.js cache-busted');
  assert.match(html, /modules\/dispatch_notes\.js\?v=\d{8}[a-z]/, 'dispatch_notes.js cache-busted');
});
