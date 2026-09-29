'use strict';
/**
 * Mobile document-wizard regression tests.
 *
 * The invoice modal's 3-step mobile wizard (≤768px: progress dots, per-step
 * helper bar, Back/Next/Done nav) is now shared by the quotation and cash
 * receipt modals. All three reuse the same DOM: CSS shows one .inv-step at
 * a time, so the desktop print sheet stays intact and every existing
 * function keeps working.
 *
 * These tests check the wiring structurally (each modal got the wizard
 * chrome, step classes, init call and mobile close-on-save) and functionally
 * (the real ShowStep/NextStep implementations drive a fake DOM correctly).
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULES_DIR = path.join(__dirname, '..', 'public', 'js', 'modules');
const read = f => fs.readFileSync(path.join(MODULES_DIR, f), 'utf8');

test('invoice wizard wiring is intact (the shared reference implementation)', () => {
  const src = read('invoices.js');
  assert.ok(src.includes('function invInitWizard()'), 'invInitWizard exists');
  assert.ok(src.includes('function invShowStep('), 'invShowStep exists');
  assert.ok(src.match(/invInitWizard\(\);/), 'openInvoiceModal calls invInitWizard');
  assert.ok(src.includes("window._wizShellPatched"), 'installs the shared shell patch');
  assert.ok(src.includes("window._wizOnModalReopen"), 'reopen hook shared across wizards');
  assert.ok(src.includes("quotation-modal-card"), 'shell dispatcher covers the quotation card');
  assert.ok(src.includes("receipt-modal-card"), 'shell dispatcher covers the receipt card');
});

test('quotation modal carries the same 3-step wizard as the invoice', () => {
  const src = read('quotations.js');

  // Step classes wrap the sheet's own sections (desktop DOM untouched).
  assert.ok(src.includes('class="inv-step inv-step-1"'), 'step 1 (client) marked');
  assert.ok(src.includes('class="inv-step inv-step-2'), 'step 2 (items) marked');
  assert.ok((src.match(/class="inv-step inv-step-3 no-print"/g) || []).length >= 3, 'step 3 (review) covers totals, signature, footer');

  // Wizard chrome + init + nav functions.
  assert.ok(src.includes('id="quotation-modal-card" class="inv-wiz-card"'), 'card joins the wizard CSS');
  assert.ok(src.includes('class="inv-wiz-progress no-print-in-modal"'), 'progress dots present');
  assert.ok(src.includes('onclick="qShowStep(1)"') && src.includes('onclick="qShowStep(2)"') && src.includes('onclick="qShowStep(3)"'), 'dots jump to steps');
  assert.ok(src.includes('qInitWizard();'), 'openQuotationModal calls qInitWizard');
  for (const fn of ['function qInitWizard()', 'function qCurStep()', 'function qShowStep(', 'function qValidateStep(', 'function qNextStep()', 'function qPrevStep()']) {
    assert.ok(src.includes(fn), `defines ${fn.replace(/[$(){}]/g, '')}`);
  }
  assert.ok(src.includes("onclick=\"qPrevStep()\"") && src.includes("onclick=\"qNextStep()\"") && src.includes("onclick=\"qSaveAndPrint()\""), 'nav buttons wired');

  // Mobile: saving ends the flow (same as invoices).
  const saveAndPrint = src.slice(src.indexOf('async function qSaveAndPrint()'), src.indexOf('_lss(\'printQuotationData\''));
  assert.ok(saveAndPrint.includes('closeModalShell()'), 'mobile Done closes the modal after save');
  assert.ok(saveAndPrint.includes('max-width:768px'), 'mobile-only close guard');
});

test('receipt modal carries the 3-step wizard (Details → Amount → Review)', () => {
  const src = read('receipts.js');

  assert.ok(src.includes('class="inv-step inv-step-1"'), 'step 1 (details) marked');
  assert.ok(src.includes('class="inv-step inv-step-2 no-print"'), 'step 2 (amount) marked');
  assert.ok(src.includes('id="rec-review"'), 'review summary container present');
  assert.ok(src.match(/class="inv-step inv-step-3 no-print"/g)?.length >= 2, 'signature + summary live on step 3');

  assert.ok(src.includes('id="receipt-modal-card" class="inv-wiz-card"'), 'card joins the wizard CSS');
  assert.ok(src.includes('onclick="recShowStep(1)"') && src.includes('onclick="recShowStep(2)"') && src.includes('onclick="recShowStep(3)"'), 'dots jump to steps');
  assert.ok(src.includes('recInitWizard();'), 'openReceiptModal calls recInitWizard');
  for (const fn of ['function recInitWizard()', 'function recCurStep()', 'function recShowStep(', 'function recFillReview()', 'function recValidateStep(', 'function recNextStep()', 'function recPrevStep()']) {
    assert.ok(src.includes(fn), `defines ${fn.replace(/[$(){}]/g, '')}`);
  }

  const saveAndPrint = src.slice(src.indexOf('async function recSaveAndPrint()'), src.indexOf('_lss(\'printReceiptData\''));
  assert.ok(saveAndPrint.includes('closeModalShell()'), 'mobile Done closes the modal after save');
});

test('save functions are reentrancy-guarded (same pattern as qSaveAndPrint)', () => {
  // A re-fired save once duplicated records and overwrote real ones — the
  // guard makes any second concurrent invocation a no-op (same pattern as
  // qSaveAndPrint/qSaveOnly in quotations.js).
  const inv = read('invoices.js');
  const rec = read('receipts.js');
  assert.ok(inv.includes('if(invSaveAndPrint._busy) return;'), 'invSaveAndPrint early-returns while busy');
  assert.ok(/invSaveAndPrint\._busy=true;[\s\S]*finally\{ invSaveAndPrint\._busy=false; \}/.test(inv), 'invSaveAndPrint guard released in finally');
  assert.ok(inv.includes('if(invSaveOnly._busy)return;'), 'invSaveOnly early-returns while busy');
  assert.ok(/finally\{invSaveOnly\._busy=false;\}/.test(inv), 'invSaveOnly guard released in finally');
  assert.ok(rec.includes('if(recSaveAndPrint._busy) return;'), 'recSaveAndPrint early-returns while busy');
  assert.ok(/recSaveAndPrint\._busy=true;[\s\S]*finally\{ recSaveAndPrint\._busy=false; \}/.test(rec), 'recSaveAndPrint guard released in finally');
  assert.ok(rec.includes('if(recSaveOnly._busy)return;'), 'recSaveOnly early-returns while busy');
  assert.ok(/finally\{recSaveOnly\._busy=false;\}/.test(rec), 'recSaveOnly guard released in finally');
});

test('new wizard strings are translated (ar dictionary in i18n.js)', () => {
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'i18n.js'), 'utf8');
  for (const key of ['"Details"', '"Enter amount and received-from to continue"', '"Review before saving"', '"AI Fill"', '"Client name is required"']) {
    assert.ok(i18n.includes(key), `ar dictionary has ${key}`);
  }
});

test('shared wizard CSS covers quotation + receipt cards (style.css)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('#quotation-modal-card #q-items'), 'quotation items table compacted');
  assert.ok(css.includes('#quotation-modal-card .inv-step-1'), 'quotation step-1 scoped rules');
  assert.ok(css.includes('#receipt-modal-card .inv-step'), 'receipt step rules scoped to its card');
  assert.ok(css.includes('#invoice-modal-card > div:nth-child(2)'), 'invoice letterhead compaction scoped (not shared with receipt fields)');
  assert.ok(css.includes('MOBILE DOCUMENT WIZARD'), 'header comment documents the shared scope');
});

test('real recShowStep drives the fake DOM: steps toggle, review fills, buttons flip', () => {
  const src = read('receipts.js');

  // Extract the three functions that need a DOM and run them for real.
  const grab = name => {
    const i = src.indexOf(`function ${name}`);
    assert.ok(i > 0, `${name} found`);
    let d = 0, started = false, end = -1;
    for (let j = src.indexOf('{', i); j < src.length; j++) {
      if (src[j] === '{') { d++; started = true; }
      else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
    }
    return src.slice(i, end + 1);
  };

  const byId = {};
  const mkCard = () => {
    const steps = [1, 2, 3].map(n => ({
      className: `inv-step inv-step-${n}` + (n > 1 ? ' no-print' : ''),
      hidden: n !== 1,
    }));
    const btns = ['inv-wiz-back', 'inv-wiz-next', 'inv-wiz-done'].map(c => ({ className: c, hidden: false }));
    const err = { className: 'inv-wiz-nav-err', textContent: 'stale', style: {} };
    const card = {
      id: 'receipt-modal-card',
      className: 'inv-wiz-card',
      steps, btns, err,
      querySelector(sel) {
        if (sel === '.inv-wiz-back') return this.btns[0];
        if (sel === '.inv-wiz-next') return this.btns[1];
        if (sel === '.inv-wiz-done') return this.btns[2];
        if (sel === '.inv-wiz-nav-err') return this.err;
        return null;
      },
      querySelectorAll(sel) { return sel === '.inv-step' ? this.steps : []; },
    };
    return card;
  };

  const card = mkCard();
  const dots = [1, 2, 3].map(n => ({ dataset: { s: String(n) }, classList: { toggle() {} } }));
  const groups = ['inv-wiz-actions-s1', 'inv-wiz-actions-s2', 'inv-wiz-actions-s3'].map(c => ({ className: c, style: { display: 'none' } }));
  const reviewBox = { id: 'rec-review', innerHTML: '' };
  byId['rec-review'] = reviewBox;

  const sandbox = {
    window: { matchMedia: q => ({ matches: q.includes('max-width:768px') }) },
    document: {
      getElementById(id) {
        if (id === 'receipt-modal-card') return card;
        if (id === 'app-modal-overlay') return { scrollTop: 0 };
        return byId[id] || null;
      },
      querySelector(sel) {
        if (sel === '.inv-wiz-card .inv-step:not([hidden])') return card.steps.find(s => !s.hidden);
        if (sel === '.inv-wiz-actions') return { style: {} };
        if (sel === '.inv-wiz-progress') return { style: {} };
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '.inv-wiz-dot') return dots;
        if (sel.startsWith('.inv-wiz-actions [class*=')) return groups;
        return [];
      },
    },
    recCollect() { return { from: 'شركة النيل', amount: '2500', method: 'Cash', date: '2026/09/28', phone: '010', email: '', desc: '' }; },
    esc: s => String(s),
    __: k => k,
  };
  vm.createContext(sandbox);
  for (const fn of ['recCurStep', 'recShowStep', 'recFillReview']) {
    new vm.Script(grab(fn)).runInContext(sandbox);
  }

  // Step 2: amount fields visible, others hidden, Next shown, Done hidden.
  sandbox.recShowStep(2);
  assert.deepStrictEqual(card.steps.map(s => s.hidden), [true, false, true], 'step 2 shows only the amount step');
  assert.strictEqual(card.btns[1].hidden, false, 'Next visible on step 2');
  assert.strictEqual(card.btns[2].hidden, true, 'Done hidden on step 2');
  assert.strictEqual(groups[1].style.display, 'flex', 'step-2 helper group shown');

  // Step 3: review summary filled, Done swapped in.
  sandbox.recShowStep(3);
  assert.ok(reviewBox.innerHTML.includes('شركة النيل'), 'review lists received-from');
  assert.ok(reviewBox.innerHTML.includes('2500'), 'review lists amount');
  assert.strictEqual(card.btns[1].hidden, true, 'Next hidden on review');
  assert.strictEqual(card.btns[2].hidden, false, 'Done visible on review');
  assert.deepStrictEqual(card.steps.map(s => s.hidden), [true, true, false], 'step 3 shows only the review');

  // CurStep reads the visible step's class.
  assert.strictEqual(sandbox.recCurStep(), 3, 'recCurStep matches the visible step');
});

test('quotation validation blocks empty client and empty items', () => {
  const src = read('quotations.js');
  const grab = name => {
    const i = src.indexOf(`function ${name}`);
    let d = 0, started = false, end = -1;
    for (let j = src.indexOf('{', i); j < src.length; j++) {
      if (src[j] === '{') { d++; started = true; }
      else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
    }
    return src.slice(i, end + 1);
  };
  const sandbox = {
    document: {
      getElementById: id => (id === 'q-client' ? { value: '   ', focus() {} } : null),
      querySelectorAll: sel => (sel === '#q-items tbody tr'
        ? [{ querySelector: c => (c === '.q-desc' ? { value: '' } : { value: '0' }) }]
        : []),
    },
    __: k => k,
  };
  vm.createContext(sandbox);
  new vm.Script(grab('qValidateStep')).runInContext(sandbox);
  assert.notStrictEqual(sandbox.qValidateStep(1), '', 'empty client name is rejected');
  assert.notStrictEqual(sandbox.qValidateStep(2), '', 'items table without a filled row is rejected');
});
