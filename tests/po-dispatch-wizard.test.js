'use strict';
/**
 * Mobile wizard for purchase orders + dispatch notes regression tests.
 *
 * Both modals now join the shared document-wizard family (same .inv-wiz-*
 * chrome, .inv-step-* classes, mobile-only via CSS). On ≤768px saving ends
 * the flow (no print dialog); desktop keeps the full printable sheet.
 * Save functions carry the same reentrancy guards that protect the other
 * wizards against re-fired evaluations mass-duplicating records.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', name), 'utf8');
const po = read('purchase_orders.js');
const dn = read('dispatch_notes.js');

test('purchase order modal carries the shared 3-step wizard (Vendor → Items → Review)', () => {
  assert.ok((po.match(/class="inv-step inv-step-1"/g) || []).length === 1, 'step 1 (vendor+ship-to grid) marked');
  assert.ok(po.includes('<table id="po-items" class="inv-step inv-step-2 no-print"'), 'step 2 (items table) marked');
  assert.ok((po.match(/class="inv-step inv-step-3 no-print"/g) || []).length >= 2, 'step 3 (totals + footer) marked');
  assert.ok(po.includes('id="po-modal-card" class="inv-wiz-card"'), 'card joins the wizard CSS');
  assert.ok(po.includes('class="inv-wiz-progress no-print-in-modal"'), 'progress dots present');
  assert.ok(po.includes('onclick="poShowStep(1)"') && po.includes('onclick="poShowStep(2)"') && po.includes('onclick="poShowStep(3)"'), 'dots jump to steps');
  assert.ok(po.includes('poInitWizard();'), 'openPOModal calls poInitWizard');
  for (const fn of ['function poInitWizard()', 'function poCurStep()', 'function poShowStep(', 'function poValidateStep(', 'function poNextStep()', 'function poPrevStep()']) {
    assert.ok(po.includes(fn), `defines ${fn.replace(/[$(){}]/g, '')}`);
  }
  assert.ok(po.includes('onclick="poPrevStep()"') && po.includes('onclick="poNextStep()"') && po.includes('onclick="poSaveAndPrint()"'), 'nav buttons wired');
});

test('dispatch note modal carries the shared 3-step wizard (البيانات → الأصناف → الاستلام)', () => {
  assert.ok((dn.match(/class="inv-step inv-step-1"/g) || []).length === 1, 'step 1 (fields body) marked');
  assert.ok(dn.includes('<div class="inv-step inv-step-2 no-print"'), 'step 2 (items) marked');
  assert.ok(dn.includes('<div class="inv-step inv-step-3 no-print"'), 'step 3 (receiving) marked');
  assert.ok(dn.includes('id="dispatch-modal-card" class="inv-wiz-card"'), 'card joins the wizard CSS');
  assert.ok(dn.includes('onclick="dispShowStep(1)"') && dn.includes('onclick="dispShowStep(2)"') && dn.includes('onclick="dispShowStep(3)"'), 'dots jump to steps');
  assert.ok(dn.includes('dispInitWizard();'), 'openDispatchModal calls dispInitWizard');
  for (const fn of ['function dispInitWizard()', 'function dispCurStep()', 'function dispShowStep(', 'function dispValidateStep(', 'function dispNextStep()', 'function dispPrevStep()']) {
    assert.ok(dn.includes(fn), `defines ${fn.replace(/[$(){}]/g, '')}`);
  }
  assert.ok(dn.includes("onclick=\"dispPrevStep()\"") && dn.includes("onclick=\"dispNextStep()\"") && dn.includes("onclick=\"dispatchSaveAndPrint()\""), 'nav buttons wired');
});

test('mobile saving ends the flow for both documents (no print dialog)', () => {
  const poSave = po.slice(po.indexOf('async function poSaveAndPrint()'), po.indexOf("_lss('printPOData'"));
  assert.ok(poSave.includes('max-width:768px'), 'PO: mobile-only guard');
  assert.ok(poSave.includes('closeModalShell()'), 'PO: mobile Done closes the modal after save');

  const dnSave = dn.slice(dn.indexOf('async function dispatchSaveAndPrint()'), dn.indexOf("_lss('printDispatchData'"));
  assert.ok(dnSave.includes('max-width:768px'), 'dispatch: mobile-only guard');
  assert.ok(dnSave.includes('closeModalShell()'), 'dispatch: mobile Done closes the modal after save');

  // Save-Only closes on mobile too (instead of the desktop re-render path).
  assert.ok(po.slice(po.indexOf('async function poSaveOnly(btn)'), po.indexOf('async function poSaveAndPrint()')).includes("closeModalShell(); return;"), 'PO save-only closes on mobile');
  assert.ok(dn.slice(dn.indexOf('async function dispatchSaveOnly(btn)'), dn.indexOf('async function dispatchSaveAndPrint()')).includes("closeModalShell(); return;"), 'dispatch save-only closes on mobile');
});

test('desktop print flows are untouched', () => {
  assert.ok(po.includes("_printViaFrame('print/PURCHASE_ORDER.html'"), 'PO still drives the shared print iframe');
  assert.ok(po.includes('setTimeout(async () => await _pushPO(rec), 50)'), 'PO still defers its push behind the print kickoff');
  assert.ok(dn.includes("_printViaFrame('print/Dispatch-Note.html'"), 'dispatch still drives the shared print iframe');
  assert.ok(po.includes("_lss('printPOData'"), 'PO still stores print data for the template');
  assert.ok(dn.includes("_lss('printDispatchData'"), 'dispatch still stores print data for the template');
});

test('save functions are reentrancy-guarded like the other wizards', () => {
  for (const [src, name] of [[po, 'poSaveAndPrint'], [po, 'poSaveOnly'], [dn, 'dispatchSaveAndPrint'], [dn, 'dispatchSaveOnly']]) {
    assert.ok(src.includes(`if(${name}._busy)`), `${name} early-returns while busy`);
  }
  assert.ok(/poSaveAndPrint\._busy=true;[\s\S]*finally\{ poSaveAndPrint\._busy=false; \}/.test(po), 'poSaveAndPrint guard released in finally');
  assert.ok(/dispatchSaveAndPrint\._busy=true;[\s\S]*finally\{ dispatchSaveAndPrint\._busy=false; \}/.test(dn), 'dispatchSaveAndPrint guard released in finally');
});

test('both cards are covered by the shared shell dispatcher', () => {
  const dispatcher = po.slice(po.indexOf('window._wizOnModalReopen'), po.indexOf('window.closeModalShell=function'));
  assert.ok(dispatcher.includes("'po-modal-card'"), 'shell dispatcher covers the PO card');
  assert.ok(dispatcher.includes("'dispatch-modal-card'"), 'shell dispatcher covers the dispatch card');
  assert.ok(dispatcher.includes('poShowStep(poCurStep())') && dispatcher.includes('dispShowStep(dispCurStep())'), 'reopen re-applies the current step');
});

test('new wizard strings are translated (ar dictionary in i18n.js)', () => {
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'i18n.js'), 'utf8');
  for (const key of ['"Vendor"', '"Supplier name is required"', '"Warehouse is required"', '"Destination is required"', '"Add at least one item"']) {
    assert.ok(i18n.includes(key), `ar dictionary has ${key}`);
  }
});

test('scoped mobile CSS covers both cards (style.css)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  for (const sel of ['#po-modal-card .inv-step-1', '#po-modal-card #po-items', '#dispatch-modal-card .inv-step', '#dispatch-modal-card #disp-items-table']) {
    assert.ok(css.includes(sel), `wizard CSS covers ${sel}`);
  }
  assert.ok(css.includes('button[onclick*="poSaveAndPrint"]'), 'PO toolbar hidden on mobile');
  assert.ok(css.includes('button[onclick*="dispatchSaveAndPrint"]'), 'dispatch toolbar hidden on mobile');
  // The un-scoped :has() variant kills the flash before the wizard inits.
  assert.ok(/#app-modal-overlay div\.no-print-in-modal:has\(button\[onclick\*=\"poSaveAndPrint\"\]\)/.test(css), 'un-scoped toolbar kill rule (no pre-wizard flash) for PO');
  assert.ok(/#app-modal-overlay div\.no-print-in-modal:has\(button\[onclick\*=\"dispatchSaveAndPrint\"\]\)/.test(css), 'un-scoped toolbar kill rule for dispatch');
});

test('real poShowStep drives a fake DOM: steps toggle, buttons flip, bar follows', () => {
  const grab = (src, name) => {
    const i = src.indexOf(`function ${name}`);
    assert.ok(i > 0, `${name} found`);
    let d = 0, started = false, end = -1;
    for (let j = src.indexOf('{', i); j < src.length; j++) {
      if (src[j] === '{') { d++; started = true; }
      else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
    }
    return src.slice(i, end + 1);
  };

  const mkCard = id => {
    const steps = [1, 2, 3].map(n => ({ className: `inv-step inv-step-${n}` + (n > 1 ? ' no-print' : ''), hidden: n !== 1 }));
    const btns = ['inv-wiz-back', 'inv-wiz-next', 'inv-wiz-done'].map(c => ({ className: c, hidden: false }));
    const err = { className: 'inv-wiz-nav-err', textContent: 'stale', style: {} };
    return {
      id, className: 'inv-wiz-card', steps, btns, err,
      querySelector(sel) {
        if (sel === '.inv-wiz-back') return this.btns[0];
        if (sel === '.inv-wiz-next') return this.btns[1];
        if (sel === '.inv-wiz-done') return this.btns[2];
        if (sel === '.inv-wiz-nav-err') return this.err;
        return null;
      },
      querySelectorAll(sel) { return sel === '.inv-step' ? this.steps : []; },
    };
  };

  const card = mkCard('po-modal-card');
  const dots = [1, 2, 3].map(n => ({ dataset: { s: String(n) }, classList: { toggle() {} } }));
  const groups = ['inv-wiz-actions-s1', 'inv-wiz-actions-s2', 'inv-wiz-actions-s3'].map(c => ({ className: c, style: { display: 'none' } }));
  const byQ = {
    '.inv-wiz-dot': dots, '.inv-wiz-actions [class*=inv-wiz-actions-s]': groups,
  };

  const sandbox = {
    __: s => s, // i18n identity stub (poValidateStep returns translated errors)
    window: { matchMedia: q => ({ matches: q.includes('max-width:768px') }) },
    document: {
      getElementById(id) { return id === 'po-modal-card' ? card : (id === 'app-modal-overlay' ? { scrollTop: 0 } : null); },
      querySelector(sel) { return sel === '.inv-wiz-card .inv-step:not([hidden])' ? card.steps.find(s => !s.hidden) : (byQ[sel] || null); },
      querySelectorAll(sel) {
        if (sel === '.inv-wiz-dot') return dots;
        if (sel === '.inv-wiz-actions [class*=inv-wiz-actions-s]') return groups;
        if (sel === '.inv-wiz-actions') return [{ style: { display: 'none' } }];
        if (sel === '.inv-wiz-progress') return [{ style: { display: 'none' } }];
        if (sel === '.app-modal-overlay-scroll') return [{ scrollTop: 0 }];
        return [];
      },
    },
  };

  vm.runInNewContext([grab(po, 'poCurStep'), grab(po, 'poShowStep'), grab(po, 'poValidateStep'), grab(po, 'poNextStep'), grab(po, 'poPrevStep')].join('\n'), sandbox);

  assert.strictEqual(sandbox.poCurStep(), 1, 'starts on step 1');
  sandbox.poShowStep(2);
  assert.strictEqual(sandbox.poCurStep(), 2, 'moves to step 2');
  assert.ok(card.steps[0].hidden && !card.steps[1].hidden, 'only step 2 visible');
  assert.ok(card.btns[0].hidden === false && card.btns[1].hidden === false && card.btns[2].hidden === true, 'back+next visible, done hidden on step 2');
  assert.strictEqual(groups[1].style.display, 'flex', 'step-2 helper bar shown');
  assert.strictEqual(groups[0].style.display, 'none', 'step-1 helper bar hidden');

  // Validation blocks step 2 → 3 without a filled item row.
  sandbox.document.querySelectorAll = sel => {
    if (sel === '#po-items tbody tr') return [{ querySelector: () => ({ value: '' }) }];
    if (sel === '.inv-wiz-dot') return dots;
    if (sel === '.inv-wiz-actions [class*=inv-wiz-actions-s]') return groups;
    if (sel === '.inv-wiz-actions') return [{ style: { display: 'flex' } }];
    if (sel === '.inv-wiz-progress') return [{ style: { display: 'block' } }];
    if (sel === '.app-modal-overlay-scroll') return [{ scrollTop: 0 }];
    return [];
  };
  sandbox.document.querySelector = sel => sel === '.inv-wiz-card .inv-step:not([hidden])' ? card.steps.find(s => !s.hidden) : (sel === '.inv-wiz-card .inv-wiz-nav-err' ? card.err : (byQ[sel] || null));
  let toasted = '';
  sandbox.toast = m => { toasted = m; };
  sandbox.poNextStep();
  assert.ok(card.err.textContent.includes('item'), 'empty items blocked with an error message');
  assert.strictEqual(sandbox.poCurStep(), 2, 'still on step 2 after failed validation');

  // Now with a filled row it advances.
  sandbox.document.querySelectorAll = sel => {
    if (sel === '#po-items tbody tr') return [{ querySelector: c => ({ value: c === '.po-desc' ? 'شاشة' : '2' }) }];
    if (sel === '.inv-wiz-dot') return dots;
    if (sel === '.inv-wiz-actions [class*=inv-wiz-actions-s]') return groups;
    if (sel === '.inv-wiz-actions') return [{ style: { display: 'flex' } }];
    if (sel === '.inv-wiz-progress') return [{ style: { display: 'block' } }];
    if (sel === '.app-modal-overlay-scroll') return [{ scrollTop: 0 }];
    return [];
  };
  sandbox.poNextStep();
  assert.strictEqual(sandbox.poCurStep(), 3, 'advances to step 3 with a valid row');

  // Step 1 validation: missing supplier blocks.
  sandbox.document.getElementById = id => id === 'po-modal-card' ? card : { value: '' };
  assert.ok(sandbox.poValidateStep(1).length > 0, 'missing supplier blocks step 1');
});

test('real dispValidateStep enforces warehouse/destination/items', () => {
  const grab = (src, name) => {
    const i = src.indexOf(`function ${name}`);
    let d = 0, started = false, end = -1;
    for (let j = src.indexOf('{', i); j < src.length; j++) {
      if (src[j] === '{') { d++; started = true; }
      else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
    }
    return src.slice(i, end + 1);
  };
  const fields = { 'disp-warehouse': { value: '' }, 'disp-destination': { value: '' } };
  const sandbox = {
    __: s => s,
    document: { getElementById: id => fields[id] || null, querySelectorAll: () => [] },
  };
  vm.runInNewContext(grab(dn, 'dispValidateStep'), sandbox);
  assert.ok(sandbox.dispValidateStep(1).length > 0, 'empty warehouse blocks');
  fields['disp-warehouse'] = { value: 'الرئيسي' };
  assert.ok(sandbox.dispValidateStep(1).length > 0, 'empty destination still blocks');
  fields['disp-destination'] = { value: 'قسم المبيعات' };
  assert.strictEqual(sandbox.dispValidateStep(1), '', 'valid step 1 passes');
  assert.ok(sandbox.dispValidateStep(2).length > 0, 'empty items block step 2');
});
