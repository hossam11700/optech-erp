'use strict';
/**
 * Print-guard regression tests.
 *
 * Root cause being guarded against: every module prints through a hidden
 * iframe whose onload handler calls iframe.contentWindow.print(). If that
 * call throws (headless/preview environments, blocked printers, ...), the
 * old code never removed the iframe, so failed prints leaked hidden
 * iframes into the document. The fix wraps print() in try/catch/finally
 * with a guaranteed iframe.remove() + document.title restore, and tags
 * every print iframe with the `optech-print-frame` class so a new print
 * sweeps away any leftovers before spawning a fresh one.
 *
 * These tests execute the REAL onload blocks extracted from the module
 * sources inside a sandboxed fake-DOM context, in both failure and
 * success modes.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULES_DIR = path.join(__dirname, '..', 'public', 'js', 'modules');

// file -> expected number of iframe.print() call sites
const EXPECTED_SITES = {
  'invoices.js': 2,        // invSaveAndPrint + printInvoiceDirect
  'quotations.js': 1,      // qSaveAndPrint
  'receipts.js': 1,        // recSaveAndPrint
  'purchase_orders.js': 2, // poSaveAndPrint + printPO
  'dispatch_notes.js': 1,  // dispatchSaveAndPrint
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

test('every print iframe path is guarded, cleans up on failure and success', () => {
  for (const [file, expectedSites] of Object.entries(EXPECTED_SITES)) {
    const src = fs.readFileSync(path.join(MODULES_DIR, file), 'utf8');

    // Exactly the expected number of print call sites and onload handlers.
    const printSites = (src.match(/contentWindow\.print\(\)/g) || []).length;
    assert.strictEqual(printSites, expectedSites, `${file}: contentWindow.print() call sites`);
    const blocks = extractOnloadBlocks(src);
    assert.strictEqual(blocks.length, expectedSites, `${file}: iframe.onload handlers`);

    // Each new print sweeps leftover print iframes and tags its own frame.
    const sweeps = (src.match(/querySelectorAll\('iframe\.optech-print-frame'\)/g) || []).length;
    const tags = (src.match(/className = 'optech-print-frame'/g) || []).length;
    assert.strictEqual(sweeps, expectedSites, `${file}: leftover-iframe sweep before each print`);
    assert.strictEqual(tags, expectedSites, `${file}: optech-print-frame class tag`);

    for (let i = 0; i < blocks.length; i++) {
      const label = `${file} onload block #${i + 1}`;

      // Failure mode: print() throws -> iframe must STILL be removed.
      const failed = runOnloadBlock(blocks[i], { printThrows: true });
      assert.strictEqual(failed.printCalls, 1, `${label}: print() attempted once on failure path`);
      assert.strictEqual(failed.removed, 1, `${label}: iframe removed even when print() throws`);

      // Success mode: print() returns -> iframe removed exactly once.
      const ok = runOnloadBlock(blocks[i], { printThrows: false });
      assert.strictEqual(ok.printCalls, 1, `${label}: print() attempted once on success path`);
      assert.strictEqual(ok.removed, 1, `${label}: iframe removed after successful print`);

      // Title restore: only expected in modules that rename document.title.
      if (blocks[i].includes('origTitle')) {
        assert.strictEqual(failed.titleAfter, 'RESTORED_TITLE',
          `${label}: document.title restored even when print() throws`);
      }
    }
  }
});

test('no unguarded removeChild-based cleanup remains in active modules', () => {
  for (const file of Object.keys(EXPECTED_SITES)) {
    const src = fs.readFileSync(path.join(MODULES_DIR, file), 'utf8');
    assert.ok(!src.includes('removeChild(iframe)'),
      `${file}: legacy document.body.removeChild(iframe) cleanup must be gone`);
  }
});
