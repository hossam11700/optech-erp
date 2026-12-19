'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const main = read('public', 'js', 'main.js');
const purchases = read('public', 'js', 'modules', 'purchases.js');
const i18n = read('public', 'js', 'i18n.js');

test('AI Agent separates contact and purchase uploads and renders at most four pages', () => {
  assert.match(main, /function openAgentUpload\(kind\)/);
  assert.match(main, /kind === 'purchase'/);
  assert.match(main, /application\/pdf/);
  assert.match(main, /Math\.min\(doc\.numPages, 4\)/);
  assert.match(main, /\/api\/ai\/agent\/purchase-document/);
  assert.match(main, /function agentReviewPurchaseInvoice\(/);
  assert.match(main, /pdf\.worker\.min\.js/);
});

test('the review action fills the existing new purchase modal without saving', () => {
  const fn = purchases.slice(purchases.indexOf('function openPurchaseModalFromAI('), purchases.indexOf('function pRowHTML('));
  assert.match(fn, /openPurchaseModal\(\)/);
  assert.match(fn, /p-supplier/);
  assert.match(fn, /p-shipping/);
  assert.match(fn, /pRowHTML\(it\.desc, it\.qty, it\.price\)/);
  assert.match(fn, /setPCurrency\(currency\)/);
  assert.match(fn, /pCalc\(\)/);
  assert.ok(!/pSave\(|saveDB\(/.test(fn));
});

test('upload limits are enforced and PDF pages are rendered locally', () => {
  assert.match(main, /12 \* 1024 \* 1024/);
  assert.match(main, /image\/png/);
  assert.match(main, /application\/pdf/);
  assert.match(main, /canvas\.toDataURL\('image\/jpeg'/);
  // The contact-image flow keeps using the generic agent endpoint
  assert.match(main, /\/api\/ai\/agent/);
});

test('new user-facing strings have Arabic translations', () => {
  for (const key of ['Extract purchase invoice', 'Review in Purchase Costs', 'No valid invoice items could be extracted']) {
    assert.ok(i18n.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});

test('spreadsheet invoices (xls/xlsx/csv) are parsed in the browser', () => {
  assert.match(main, /function _agentSheetText\(/);
  assert.match(main, /function _loadXlsxLib\(/);
  assert.match(main, /\/js\/vendor\/xlsx\/xlsx\.full\.min\.js/);
  assert.match(main, /application\/vnd\.ms-excel/);
  assert.match(main, /spreadsheetml\.sheet/);
  assert.match(main, /sheet_to_json/);
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'js', 'vendor', 'xlsx', 'xlsx.full.min.js')), 'SheetJS vendor build missing');
  // the sheet text travels to the extraction route
  assert.match(main, /text: sendingImage\.text/);
});

test('freight, customs and exchange rate can be corrected before the review opens', () => {
  assert.match(main, /id="agent-rate-input"/);
  assert.match(main, /id="agent-customs-input"/);
  assert.match(main, /id="agent-shipping-input"/);
  assert.match(main, /draft\.exchangeRate = readNum\('agent-rate-input'/);
  assert.match(main, /draft\.customsEGP = readNum\('agent-customs-input'/);
  assert.match(main, /draft\.shipping = readNum\('agent-shipping-input'/);
  assert.match(main, /openPurchaseModalFromAI\(draft\)/);
});

test('the changed client files are cache-busted', () => {
  const indexHtml = read('public', 'index.html');
  assert.match(indexHtml, /js\/main\.js\?v=20261219a/);
  assert.match(indexHtml, /js\/modules\/purchases\.js\?v=20261217b/);
  assert.match(indexHtml, /js\/i18n\.js\?v=20261218c/);
});
