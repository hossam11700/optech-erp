'use strict';
/**
 * Cost-calculator overlay regression tests.
 *
 * openCostCalculator used to run through openModalShell, destroying the
 * invoice modal underneath (and on mobile leaving the wizard without its
 * chrome). It now builds its own #cost-overlay above the modal so the
 * invoice stays open; closeCostCalculator removes only that overlay and
 * re-asserts the body scroll lock the modal still owns.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'invoices.js'), 'utf8');

test('the calculator renders in its own overlay, not the app modal shell', () => {
  const fnStart = src.indexOf('function openCostCalculator()');
  const fnEnd = src.indexOf('function calcCost()');
  assert.ok(fnStart > 0 && fnEnd > fnStart, 'openCostCalculator found before calcCost');
  const fn = src.slice(fnStart, fnEnd);

  assert.ok(fn.includes("createElement('div')"), 'builds a detached overlay element');
  assert.ok(fn.includes("id='cost-overlay'") || fn.includes("id=\"cost-overlay\""), 'overlay id: cost-overlay');
  assert.ok(!fn.includes('openModalShell'), 'no longer runs through openModalShell');
  assert.ok(fn.includes("closeCostCalculator()"), 'its close buttons close the overlay, not the shell');
  assert.ok(!fn.slice(fn.indexOf('ov.innerHTML')).includes('closeModalShell()'), 'no shell close inside the overlay markup');
  assert.ok(fn.includes('13500'), 'z-index 13500 (above the wizard 12000 and pickers 13000)');
  assert.ok(fn.includes('#inv-items tbody tr'), 'items snapshot read from the invoice table');
});

test('closeCostCalculator removes only the overlay and keeps the scroll lock', () => {
  const i = src.indexOf('function closeCostCalculator()');
  assert.ok(i > 0, 'closeCostCalculator exists');
  const fn = src.slice(i, src.indexOf('}', src.indexOf("getElementById('cost-overlay')?.remove()", i)));
  assert.ok(fn.includes("getElementById('cost-overlay')?.remove()"), 'removes the cost overlay');
  assert.ok(fn.includes("document.body.style.overflow='hidden'"), 're-asserts the modal scroll lock');
  assert.ok(!fn.includes('closeModalShell'), 'never touches the app modal shell');
});

test('items snapshot is taken before opening (invoice DOM untouched by the overlay)', () => {
  const fnStart = src.indexOf('function openCostCalculator()');
  const fn = src.slice(fnStart, src.indexOf('function calcCost()'));
  const readIdx = fn.indexOf("document.querySelectorAll('#inv-items tbody tr')");
  const openIdx = fn.indexOf("document.createElement('div')");
  assert.ok(readIdx > -1 && openIdx > readIdx, 'reads #inv-items before building the overlay');
});

test('mobile wizard exposes Cost Calc on step 2 (previously desktop-only)', () => {
  assert.ok(!src.includes('inv-wiz-deskonly'), 'desktop-only class removed');
  const actionsStart = src.indexOf('inv-wiz-actions-s2');
  const actionsChunk = src.slice(actionsStart, src.indexOf('</div>', actionsStart));
  assert.ok(actionsChunk.includes('openCostCalculator()'), 'step-2 helper bar includes Cost Calc');
});

test('mobile overlay styles scoped to #cost-overlay (style.css)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  assert.ok(css.includes('#cost-overlay'), 'overlay rules present');
  assert.ok(css.includes('13500'), 'z-index rule present');
  assert.ok(css.includes('#cost-overlay table'), 'table gets horizontal scrolling');
});
