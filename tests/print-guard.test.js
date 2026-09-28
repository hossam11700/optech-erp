'use strict';
/**
 * Print-guard regression tests.
 *
 * Root cause being guarded against: the document modules print through a
 * hidden iframe whose onload handler calls iframe.contentWindow.print().
 * If that call throws (headless/preview environments, blocked printers,
 * ...), unguarded code never removes the iframe, so failed prints leak
 * hidden iframes into the document. The fix wraps print() in
 * try/catch/finally with a guaranteed iframe.remove() + document.title
 * restore, and tags every print iframe with the `optech-print-frame`
 * class so a new print sweeps away any leftovers before spawning a
 * fresh one.
 *
 * The pipeline is now CONSOLIDATED: one implementation lives in
 * main.js (`_printViaFrame`), and each module file (invoices,
 * quotations, receipts, purchase orders, dispatch notes) delegates to
 * it with its template path. These tests verify the single real onload
 * block executes correctly in a sandboxed fake-DOM context in both
 * failure and success modes, and that no module still carries a
 * duplicated copy of the pipeline.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULES_DIR = path.join(__dirname, '..', 'public', 'js', 'modules');
const MAIN_SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');

// file -> expected number of _printViaFrame(...) call sites
const PRINT_CALLS = {
  'invoices.js': 2,        // invSaveAndPrint + printInvoiceDirect
  'quotations.js': 1,      // qSaveAndPrint
  'receipts.js': 1,        // recSaveAndPrint
  'purchase_orders.js': 2, // poSaveAndPrint + printPO
  'dispatch_notes.js': 1,  // dispatchSaveAndPrint
};

const TEMPLATES = {
  'invoices.js': 'print/INVOICE.html',
  'quotations.js': 'print/Quotation.html',
  'receipts.js': 'print/Cash-Receipt.html',
  'purchase_orders.js': 'print/PURCHASE_ORDER.html',
  'dispatch_notes.js': 'print/Dispatch-Note.html',
};

/** Extract every `iframe.onload = function ... ;` statement from source. */
function extractOnloadBlocks(src) {
  const blocks = [];
  let idx = 0;
  while ((idx = src.indexOf('iframe.onload', idx)) !== -1) {
    const assignStart = src.indexOf('=', idx) + 1;
    const bodyStart = src.indexOf('{', assignStart);
    assert.ok(bodyStart > assignStart, 'onload assignment must open a function body');
    let depth = 0;
    let end = -1;
    for (let i = bodyStart; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    assert.ok(end > bodyStart, 'onload function body must close');
    let stmtEnd = end + 1;
    if (src[stmtEnd] === ';') stmtEnd++;
    // Push the bare function expression (no trailing ';') so it can be
    // evaluated as `(expr)` in the sandbox.
    blocks.push(src.slice(assignStart, stmtEnd).trim().replace(/;$/, ''));
    idx = stmtEnd;
  }
  return blocks;
}

/** Execute one onload block against a fake iframe; return observables. */
function runOnloadBlock(block, { printThrows }) {
  const observed = { removed: 0, printCalls: 0, titleAfter: undefined };
  const iframe = {
    contentWindow: {
      print() {
        observed.printCalls++;
        if (printThrows) throw new Error('simulated print failure');
      },
    },
    remove() { observed.removed++; },
  };
  const sandbox = {
    iframe,
    origTitle: 'RESTORED_TITLE',
    document: { title: 'GUARD_TEST' },
    // run deferred callbacks synchronously so the test is deterministic
    setTimeout: (fn) => fn(),
    console: { warn() {}, error() {} },
  };
  vm.createContext(sandbox);
  // An unguarded block rethrows the print error here and fails the test.
  // The extracted text is a function expression, so wrap it in parens.
  iframe.onload = new vm.Script('(' + block + ')').runInContext(sandbox);
  iframe.onload();
  observed.titleAfter = sandbox.document.title;
  return observed;
}

test('the print pipeline exists exactly once, in main.js (_printViaFrame)', () => {
  // Exactly one real iframe print implementation, in main.js.
  const printSites = (MAIN_SRC.match(/contentWindow\.print\(\)/g) || []).length;
  assert.strictEqual(printSites, 1, 'main.js: single contentWindow.print() call site');
  const blocks = extractOnloadBlocks(MAIN_SRC);
  assert.strictEqual(blocks.length, 1, 'main.js: single iframe.onload handler');

  // Each new print sweeps leftover print iframes and tags its own frame.
  const sweeps = (MAIN_SRC.match(/querySelectorAll\('iframe\.optech-print-frame'\)/g) || []).length;
  const tags = (MAIN_SRC.match(/className = 'optech-print-frame'/g) || []).length;
  assert.strictEqual(sweeps, 1, 'main.js: leftover-iframe sweep before each print');
  assert.strictEqual(tags, 1, 'main.js: optech-print-frame class tag');
});

test('every module delegates to the shared pipeline with its own template', () => {
  for (const [file, expectedCalls] of Object.entries(PRINT_CALLS)) {
    const src = fs.readFileSync(path.join(MODULES_DIR, file), 'utf8');

    // No duplicated pipeline left behind in module files.
    const sites = (src.match(/contentWindow\.print\(\)/g) || []).length;
    assert.strictEqual(sites, 0, `${file}: no inline contentWindow.print() (consolidated)`);
    assert.ok(!src.includes('iframe.onload'), `${file}: no inline iframe.onload handler`);
    assert.ok(!src.includes('optech-print-frame'), `${file}: no leftover sweep/tag code`);

    // Delegation happens the right number of times, with the right template.
    const calls = (src.match(/_printViaFrame\(/g) || []).length;
    assert.strictEqual(calls, expectedCalls, `${file}: _printViaFrame call sites`);
    assert.ok(src.includes(`_printViaFrame('${TEMPLATES[file]}'`),
      `${file}: prints via ${TEMPLATES[file]}`);
  }
});

test('the shared onload block is guarded, cleans up on failure and success', () => {
  const blocks = extractOnloadBlocks(MAIN_SRC);
  assert.strictEqual(blocks.length, 1, 'main.js: onload block present');

  // Failure mode: print() throws -> iframe must STILL be removed + title restored.
  const failed = runOnloadBlock(blocks[0], { printThrows: true });
  assert.strictEqual(failed.printCalls, 1, 'print() attempted once on failure path');
  assert.strictEqual(failed.removed, 1, 'iframe removed even when print() throws');
  assert.strictEqual(failed.titleAfter, 'RESTORED_TITLE',
    'document.title restored even when print() throws');

  // Success mode: print() returns -> iframe removed exactly once.
  const ok = runOnloadBlock(blocks[0], { printThrows: false });
  assert.strictEqual(ok.printCalls, 1, 'print() attempted once on success path');
  assert.strictEqual(ok.removed, 1, 'iframe removed after successful print');
  assert.strictEqual(ok.titleAfter, 'RESTORED_TITLE',
    'document.title restored after successful print');
});
