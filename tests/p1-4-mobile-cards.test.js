'use strict';
/**
 * P1-4 — Mobile card pattern for #inv-items, #po-items, #disp-items-table
 * (docs/ux-audit-2026-10-07.md, finding A3).
 *
 * The audit-tested #q-items stacked-card pattern is replicated CSS-only for
 * the three sibling wizards, with two print guarantees:
 *   1. Card mode lives ONLY inside `@media screen and (max-width: 768px)` —
 *      paper never matches a screen query, at any page width.
 *   2. A `@media print` safety net forces the tables back to table layout,
 *      drops the ::before labels, and re-asserts .no-print at ID specificity
 *      so it can never lose to the wizard's `.inv-step:not([hidden])` rule.
 * Print documents themselves are rendered by public/print/*.html which do
 * not link this stylesheet at all.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');

/** Slice one balanced block starting at the first index of `start`. */
function block(start, from = 0) {
  const i = css.indexOf(start, from);
  assert.ok(i > -1, `found: ${start}`);
  let depth = 0;
  for (let j = css.indexOf('{', i); j < css.length; j++) {
    if (css[j] === '{') depth++;
    else if (css[j] === '}') { depth--; if (depth === 0) return { text: css.slice(i, j + 1), start: i, end: j + 1 }; }
  }
  throw new Error(`unbalanced block: ${start}`);
}

test('card rules live in a screen-scoped media block (print can never match)', () => {
  const scr = block('@media screen and (max-width: 768px)');
  for (const sel of [
    '#invoice-modal-card #inv-items',
    '#po-modal-card #po-items',
    '#dispatch-modal-card #disp-items-table',
  ]) {
    assert.ok(scr.text.includes(sel), `card rules for ${sel} inside the screen block`);
  }
  // The print net must follow the card block (equal-specificity ties then
  // resolve toward the print rules); the desktop opt-out follows after it.
  const printNet = css.indexOf('@media print', scr.end);
  const optOut = css.indexOf('@media (min-width: 769px)', scr.end);
  assert.ok(printNet > scr.end, 'print safety net follows the card block');
  assert.ok(optOut > -1 && optOut > printNet, 'desktop opt-out follows the print net');
  // No un-scoped (media-type-agnostic) card rule may exist outside the screen block.
  const outside = css.slice(0, scr.start) + css.slice(scr.end);
  assert.ok(!/#invoice-modal-card #inv-items[^{]*\{[^}]*display:\s*block/.test(outside),
    'no un-scoped display:block rule for #inv-items outside the screen block');
});

test('each table gets the full q-items pattern: thead off, block table, card rows, strip cells, labels', () => {
  const scr = block('@media screen and (max-width: 768px)').text;
  const tables = [
    { sel: '#invoice-modal-card #inv-items', strip: [3, 4, 5], labels: ['الوصف', 'الكمية', 'السعر'] },
    { sel: '#po-modal-card #po-items', strip: [3, 4, 5], labels: ['الوصف', 'الكمية', 'السعر'] },
    { sel: '#dispatch-modal-card #disp-items-table', strip: [4, 5, 6, 7], labels: ['الكود', 'اسم الصنف', 'الوحدة', 'الكمية', 'مركز التكلفة', 'ملاحظات'] },
  ];
  for (const t of tables) {
    assert.ok(scr.includes(`${t.sel} thead { display: none !important; }`), `${t.sel}: thead hidden`);
    assert.ok(new RegExp(`${t.sel.replace(/[#]/g, '\\#')}\\s*\\{[^}]*display: block !important`).test(scr),
      `${t.sel}: table display:block`);
    assert.ok(scr.includes(`${t.sel} tbody tr {`), `${t.sel}: card row rule`);
    const row = block(`${t.sel} tbody tr {`, scr.indexOf(`${t.sel} tbody tr {`)).text;
    assert.ok(/display: flex !important/.test(row), `${t.sel}: rows are flex strips`);
    assert.ok(/border-radius: 12px/.test(row), `${t.sel}: rounded card`);
    assert.ok(/position: relative/.test(row), `${t.sel}: pinned corners need relative rows`);
    for (const n of t.strip) {
      assert.ok(scr.includes(`${t.sel} tbody tr > td:nth-child(${n}),`) || scr.includes(`${t.sel} tbody tr > td:nth-child(${n}) {`) || scr.includes(`${t.sel} tbody tr > td:nth-child(${n})`), `${t.sel}: strip cell td:nth-child(${n}) styled`);
    }
    for (const label of t.labels) {
      assert.ok(scr.includes(`content: '${label}`), `${t.sel}: ::before label ${label}`);
    }
    assert.ok(scr.includes(`${t.sel} tbody tr > td::before`) || scr.includes('td:nth-child(2)::before'), `${t.sel}: labels via ::before`);
  }
});

test('pinned corners + 44px remove target on dispatch (q-items parity)', () => {
  const scr = block('@media screen and (max-width: 768px)').text;
  assert.ok(scr.includes('#dispatch-modal-card #disp-items-table tbody tr > td:first-child'), 'dispatch row # pinned top-left');
  assert.ok(scr.includes('#dispatch-modal-card #disp-items-table tbody tr > td:last-child'), 'dispatch remove pinned top-right');
  const btn = block('#dispatch-modal-card #disp-items-table tbody tr > td:last-child button {', scr.indexOf('#dispatch-modal-card #disp-items-table tbody tr > td:last-child button {')).text;
  assert.ok(/min-width: 44px !important/.test(btn) && /min-height: 44px !important/.test(btn), 'remove button has a 44px touch target');
  assert.ok(scr.includes('#dispatch-modal-card #disp-items-table tbody input { min-width: 0 !important; }'),
    'inline min-widths cannot overflow a card cell');
});

test('old dispatch horizontal-scroll fallback is gone (cards replaced it)', () => {
  assert.ok(!css.includes('#dispatch-modal-card #disp-items-table { display: block; overflow-x: auto'),
    'overflow-x fallback removed');
  assert.ok(!/#dispatch-modal-card #disp-items-table th, #dispatch-modal-card #disp-items-table td \{ white-space: nowrap/.test(css),
    'nowrap fallback removed');
});

test('PO items table is also the .inv-step element — [hidden] must still win over the ID rules', () => {
  const scr = block('@media screen and (max-width: 768px)').text;
  assert.ok(scr.includes('#po-modal-card #po-items[hidden] { display: none !important; }'),
    'hidden step-2 table stays hidden despite the ID-scoped display:block');
  // Specificity: 2 IDs + [hidden] (2,1,0) > 2 IDs (2,0,0) — the step switch keeps working.
});

test('dispatch nests steps 2/3 inside step-1 — container re-shown while a nested step is active', () => {
  const scr = block('@media screen and (max-width: 768px)');
  // dispShowStep() hides .inv-step-1 when step 2/3 is active; because the
  // markup nests them inside step-1, that blanked the entire sheet on phones.
  assert.ok(scr.text.includes('#dispatch-modal-card .inv-step-1[hidden] { display: block !important; }'),
    'container re-shown while a nested step is active (screen block only)');
  assert.ok(scr.text.includes('#dispatch-modal-card .inv-step-1[hidden] > *:not(.inv-step) { display: none !important; }'),
    "step-1's own fields suppressed while it acts as container");
  // Markup really is nested — if the JS ever flattens it, this fix becomes dead weight.
  const dn = require('node:fs').readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'dispatch_notes.js'), 'utf8');
  const s1 = dn.indexOf("'<div class=\"inv-step inv-step-1\"");
  const s2 = dn.indexOf("'<div class=\"inv-step inv-step-2 no-print\"");
  assert.ok(s1 > -1 && s2 > s1, 'step-2 markup lives inside step-1');
  // Print keeps the original [hidden] behaviour: the re-show rules are screen-only.
  const pr = block('@media print', css.indexOf('@media print', css.indexOf('P1-4 print safety net'))).text;
  assert.ok(!pr.includes('.inv-step-1[hidden]'), 'print net never re-shows a hidden step-1');
});

test('print safety net: table restore, label drop, .no-print at ID specificity', () => {
  const pr = block('@media print', css.indexOf('@media print', css.indexOf('P1-4 print safety net'))).text;
  for (const sel of [
    '#invoice-modal-card #inv-items',
    '#po-modal-card #po-items',
    '#dispatch-modal-card #disp-items-table',
  ]) {
    assert.ok(pr.includes(sel), `print net covers ${sel}`);
  }
  assert.ok(/display: table !important/.test(pr), 'tables restored to table layout');
  assert.ok(/display: table-header-group !important/.test(pr), 'thead restored');
  assert.ok(/display: table-row !important/.test(pr), 'rows restored');
  assert.ok(/display: table-cell !important/.test(pr), 'cells restored');
  assert.ok(/content: none !important/.test(pr), '::before field labels dropped on paper');
  assert.ok(pr.includes('.inv-wiz-card .inv-step.no-print { display: none !important; }'),
    '.no-print beats the wizard step rules by specificity, not source order');
  assert.ok(pr.includes('#po-modal-card #po-items.no-print { display: none !important; }'),
    'PO table (which carries no-print itself) re-hidden');
  // The print net must come after the card block so equal-specificity ties resolve toward print.
  const cardEnd = block('@media screen and (max-width: 768px)').end;
  assert.ok(css.indexOf('@media print', cardEnd) > cardEnd, 'print net follows the card block');
});

test('print templates are structurally isolated from style.css', () => {
  const dir = path.join(__dirname, '..', 'public', 'print');
  const templates = fs.readdirSync(dir).filter(f => f.endsWith('.html'));
  assert.ok(templates.length >= 5, `templates present: ${templates.join(', ')}`);
  for (const f of templates) {
    const html = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.ok(!html.includes('style.css'), `${f}: does not link style.css`);
    assert.ok(!/<link[^>]+stylesheet/i.test(html), `${f}: no external stylesheet at all`);
  }
});

test('row builders keep the exact DOM the nth-child rules assume (CSS-only change)', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', f), 'utf8');
  const inv = read('invoices.js');
  const po = read('purchase_orders.js');
  const dn = read('dispatch_notes.js');

  // invoice row: handle | desc | qty | price | amount = 5 tds
  const invRow = inv.slice(inv.indexOf('function invRowHTML'), inv.indexOf('function invTermLine'));
  assert.equal((invRow.match(/<td /g) || []).length, 5, 'invoice row has 5 tds');
  assert.ok(invRow.includes('<tr class="inv-item-row">'), 'invoice row class present');

  // po row: # | desc | qty | price | total = 5 tds
  const poRow = po.slice(po.indexOf('function poRowHTML'), po.indexOf('function poAddRow'));
  assert.equal((poRow.match(/<td/g) || []).length, 5, 'PO row has 5 tds');

  // dispatch row: # | code | name | unit | qty | cost center | notes | remove = 8 tds
  const dispRow = dn.slice(dn.indexOf('function dispatchItemRowHtml'), dn.indexOf('function dispAddRow'));
  assert.equal((dispRow.match(/<td/g) || []).length, 8, 'dispatch row has 8 tds');
  assert.ok(dispRow.includes('dispRemoveRow(this)'), 'per-row remove button intact');

  // JS contract untouched: calculations still read the same tables/selectors.
  assert.ok(inv.includes("document.querySelectorAll('#inv-items tbody tr')"), 'invCalc reads #inv-items rows');
  assert.ok(po.includes("document.querySelectorAll('#po-items tbody tr')"), 'poCalc reads #po-items rows');
  assert.ok(dn.includes("querySelectorAll('input[data-disp-field]')"), 'dispatch collector reads data-disp-field');
});
