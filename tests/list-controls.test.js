'use strict';
/**
 * List controls (public/js/list-controls.js) — the shared column sort,
 * row count and search used by every business data table.
 *
 * What is guarded here:
 *   1. Wiring      — the script is actually loaded, after i18n and before the
 *                    modules; every id in LC_DEFS is rendered by some source,
 *                    so renaming a table id cannot silently disable sorting.
 *   2. Search      — matching is restricted to the declared data columns. The
 *                    Actions column carries Edit/Dup/Print buttons, and the
 *                    old whole-row textContent match meant a query like "dup"
 *                    hit every row.
 *   3. Sort semantics — money/date/string normalisation, nulls-last in BOTH
 *                    directions, stable ordering, desc flipping.
 *   4. Loop guards — the MutationObserver re-runs attach on every DOM change,
 *                    so writes must be no-ops when nothing changed or the
 *                    observer would never settle.
 *   5. Inventory   — one shared row builder with 10 cells against a 10-column
 *                    header. filterInv() used to emit its own 9-cell row (it
 *                    dropped the thumbnail), shifting every column left the
 *                    moment a search term was typed.
 *   6. data-search — a cell may hide searchable text (the Purchase Costs /
 *                    PO Items cells show a count but must match on product
 *                    names) without that text ever reaching the sort key.
 *
 * Behavioural cases run the shipped source in a vm sandbox with minimal DOM
 * stubs, the same approach as p0-ux-safety.test.js and print-guard.test.js.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const LC_SRC = read('public/js/list-controls.js');
const INDEX_SRC = read('public/index.html');
const CSS_SRC = read('public/css/style.css');
const I18N_SRC = read('public/js/i18n.js');
const MAIN_SRC = read('public/js/main.js');
const INV_SRC = read('public/js/modules/inventory.js');

// ── helpers ────────────────────────────────────────────────────────────────

/** Extract `function name(...){...}` by brace matching. Every function under
 *  test here has balanced braces, including inside its template literals. */
function extractFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start > -1, `function ${name} exists`);
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces in ${name}`);
}

/** Substring between two anchors — avoids brace matching where a body is
 *  dense with template literals. */
function between(src, from, to) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + 1);
  assert.ok(a > -1 && b > a, `anchors ${from} / ${to}`);
  return src.slice(a, b);
}

/** Boot list-controls.js in a sandbox where every getElementById() misses, so
 *  the module's own bootstrap does nothing. The caller then installs fake
 *  tables to drive LC.search() directly. */
function boot() {
  const document = {
    readyState: 'complete',
    getElementById: () => null,
    querySelector: () => null,
    addEventListener() {},
    createElement: () => ({
      style: {},
      setAttribute() {},
      getAttribute: () => null,
      appendChild() {},
      addEventListener() {}
    })
  };
  const sandbox = { console, setTimeout, clearTimeout, document, window: {} };
  vm.createContext(sandbox);
  vm.runInContext(LC_SRC, sandbox, { filename: 'list-controls.js' });
  assert.ok(sandbox.window.LC, 'module exported window.LC');
  return { document, LC: sandbox.window.LC, defs: sandbox.window.LC_DEFS };
}

/** A row shaped the way the real DOM provides it to searchRows().
 *  `searchAttrs` maps a cell index to a data-search attribute value, which is
 *  how the Purchase Costs / PO "Items" cells expose product names that are
 *  searchable but not displayed. */
function makeRow(texts, display, searchAttrs) {
  return {
    cells: texts.map((t, i) => ({
      textContent: t,
      getAttribute: name => (name === 'data-search' && searchAttrs && searchAttrs[i] != null
        ? searchAttrs[i] : null)
    })),
    style: { display: display || '' },
    hasAttribute: () => false,
    getAttribute: () => null,
    setAttribute() {}
  };
}

// ── 1. wiring ──────────────────────────────────────────────────────────────

test('list-controls.js loads after i18n and before the feature modules', () => {
  const i18n = INDEX_SRC.indexOf('js/i18n.js');
  const lc = INDEX_SRC.indexOf('js/list-controls.js');
  const firstModule = INDEX_SRC.indexOf('js/modules/todos.js');
  assert.ok(i18n > -1, 'i18n is present');
  assert.ok(lc > -1, 'list-controls is present');
  assert.ok(lc > i18n, 'loads after i18n (it calls __)');
  assert.ok(firstModule > lc, 'loads before the modules (they call LC)');
});

test('every registered table id is actually rendered somewhere', () => {
  const ids = [...LC_SRC.matchAll(/'([a-z0-9-]+)':\s*\{[^}]*cols:/g)].map(m => m[1]);
  assert.ok(ids.length >= 11, `expected 11 registered tables, got ${ids.length}`);

  const sources = [
    MAIN_SRC,
    INV_SRC,
    read('public/js/modules/customers.js'),
    read('public/js/modules/crm.js'),
    read('public/js/modules/purchase_orders.js'),
    read('public/js/modules/purchases.js'),
    read('public/js/modules/dispatch_notes.js')
  ].join('\n');

  for (const id of ids) {
    assert.ok(sources.includes(`id="${id}"`), `id="${id}" is rendered by a module`);
  }
});

test('new UI strings have Arabic translations', () => {
  for (const key of ['Sort by', 'Original order', 'Sort direction', 'Ascending', 'Descending', '{shown} of {total}']) {
    assert.ok(I18N_SRC.includes(`"${key}":`), `AR key present for "${key}"`);
  }
  assert.ok(I18N_SRC.includes('"Reset":'), 'AR key present for "Reset" (reused)');
});

test('toolbar and sortable-header styles ship in style.css', () => {
  assert.ok(/\.lc-bar\s*\{/.test(CSS_SRC), '.lc-bar block exists');
  assert.ok(/th\.lc-th\[aria-sort="descending"\]/.test(CSS_SRC), 'desc arrow rule exists');
  assert.ok(/th\.lc-th:focus-visible/.test(CSS_SRC), 'keyboard focus ring exists');
  /* Guard against re-breaking p1-4-mobile-cards: it resolves the FIRST
     screen-scoped 768px query by plain indexOf, and that must stay the
     wizard card block, not something added up here. */
  const first = CSS_SRC.indexOf('@media screen and (max-width: 768px)');
  assert.ok(first > -1);
  assert.ok(first > CSS_SRC.indexOf('.lc-bar'), 'no 768px query added above .lc-bar');
});

// ── 2. search scope ────────────────────────────────────────────────────────

test('search ignores the Actions column, so button labels never match', () => {
  const { document, LC } = boot();
  /* inv-table declares columns 0..4; column 5 is Actions and holds the
     View/Dup/Print buttons. */
  const rows = [
    makeRow(['INV-1', 'Acme Traders', '2026-03-01', '5,000 EGP', 'Paid', 'View / Dup / Print']),
    makeRow(['INV-2', 'Beta LLC', '2026-03-02', '7,500 EGP', 'Unpaid', 'View / Dup / Print'])
  ];
  document.getElementById = id => (id === 'inv-table' ? { tBodies: [{ rows }] } : null);

  LC.search('inv-table', 'dup');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['none', 'none'],
    'a query that only appears in Actions must match nothing');

  LC.search('inv-table', '');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['', ''],
    'clearing the query restores every row');

  LC.search('inv-table', 'acme');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['', 'none'],
    'a real data-column value still matches');
});

test('pure index columns are excluded from matching via noSearch', () => {
  const { document, LC, defs } = boot();
  assert.ok(defs['customers-table'].cols[0].noSearch, 'customers "#" is marked noSearch');
  assert.ok(defs['leads-tbl'].cols[0].noSearch, 'leads "#" is marked noSearch');

  /* Phones deliberately avoid the digit being searched, otherwise the
     noSearch column would not be the only reason for a miss. */
  const rows = [
    makeRow(['1', 'Ahmed Ali', '0777', 'a@x.com', 'ACME', 'Cairo', 'Edit']),
    makeRow(['2', 'Sara Hassan', '0888', 's@x.com', 'Beta', 'Giza', 'Edit'])
  ];
  document.getElementById = id => (id === 'customers-table' ? { tBodies: [{ rows }] } : null);

  LC.search('customers-table', '1');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['none', 'none'],
    'the row counter must not make "1" match row 1');

  LC.search('customers-table', 'sara');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['none', ''],
    'name matching still works');
});

test('search tolerates a missing table and a null query', () => {
  const { document, LC } = boot();
  document.getElementById = () => null;
  assert.doesNotThrow(() => LC.search('no-such-table', 'x'), 'unknown id is a no-op');
  assert.doesNotThrow(() => LC.search('inv-table', null), 'null query is a no-op');
});

test('data-search text is matched by search but never by sort', () => {
  const { document, LC } = boot();
  /* Purchases row: the Items cell (index 3) renders only a count, while the
     real product names live in its data-search attribute. */
  const rows = [
    makeRow(['101', '2026-03-01', 'Supplier A', '2', '150.00'], '', { 3: 'EPSON ELPLP91 OM · FUSER UNIT' }),
    makeRow(['102', '2026-03-02', 'Supplier B', '1', '90.00'], '', { 3: 'RIBON ROLL' })
  ];
  document.getElementById = id => (id === 'purch-table' ? { tBodies: [{ rows }] } : null);

  LC.search('purch-table', 'epson');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['', 'none'],
    'a product name hidden in data-search matches');

  LC.search('purch-table', 'fuser unit');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['', 'none'],
    'multi-word item queries match across the joined name');

  LC.search('purch-table', 'nomatch-xyz');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['none', 'none'],
    'a non-existent item hides every row');

  LC.search('purch-table', '');
  assert.deepStrictEqual(rows.map(r => r.style.display), ['', ''],
    'clearing the query restores every row');

  /* Sorting must keep reading textContent: the visible value of that cell is
     the count, so the Items column still sorts numerically. */
  assert.strictEqual(LC._cellVal({ textContent: '2', getAttribute: () => 'EPSON' }, 'number'), 2,
    'data-search never leaks into the sort key');
  assert.strictEqual(LC._cellVal({ textContent: '12', getAttribute: () => 'EPSON · RIBON' }, 'number'), 12);
});

test('purchase lists hand item names to search and ask for a product query', () => {
  for (const file of ['public/js/modules/purchases.js', 'public/js/modules/purchase_orders.js']) {
    const src = read(file);
    assert.ok(/data-search="\$\{escapeHtml\(/.test(src), `${file}: Items cell carries data-search`);
    assert.ok(/it\.desc \|\| ''/.test(src), `${file}: joins the item descriptions`);
    assert.ok(src.includes('.replace(/"/g,\'&quot;\')'),
      `${file}: quotes in a product name cannot break the attribute`);
    assert.ok(src.includes("__('Search by product name...')"),
      `${file}: placeholder asks for the product name`);
    assert.ok(src.includes('length}</td>'),
      `${file}: visible cell still renders the item count, not the names`);
  }
  assert.ok(I18N_SRC.includes('"Search by product name...":'),
    'Arabic translation present for the new placeholder');
});

// ── 3. sort semantics ──────────────────────────────────────────────────────

test('money and numbers are read by value, not by formatted text', () => {
  const { LC } = boot();
  assert.strictEqual(LC._num('EGP 1,234.50'), 1234.5);
  assert.strictEqual(LC._num('12,000'), 12000);
  assert.strictEqual(LC._num('-3'), -3);
  assert.strictEqual(LC._num('—'), null, 'em dash is not a number');
  assert.strictEqual(LC._num(''), null);
  assert.strictEqual(LC._num('-'), null);

  /* 9000 > 1000 numerically, but as text "1,000" sorts before "9,000". */
  assert.ok(LC._compare(LC._num('9,000'), LC._num('1,000'), 'money', 'asc') > 0);
});

test('dates parse ISO and day-first forms, and reject nonsense', () => {
  const { LC } = boot();
  assert.ok(LC._date('2026-03-09') > LC._date('2026-03-08'), 'ISO dates order correctly');
  assert.strictEqual(LC._date('05/01/2026'), new Date(2026, 0, 5).getTime(),
    'ambiguous day-first form resolves day-first (this app locale)');
  assert.strictEqual(LC._date('25/12/2026'), new Date(2026, 11, 25).getTime(),
    'day above 12 is unambiguous');
  assert.strictEqual(LC._date(''), null);
  assert.strictEqual(LC._date('—'), null);
  assert.strictEqual(LC._date('whenever'), null);
});

test('unparseable values sort last in BOTH directions', () => {
  const { LC } = boot();
  assert.ok(LC._compare(null, 5, 'money', 'asc') > 0, 'null last when ascending');
  assert.ok(LC._compare(null, 5, 'money', 'desc') > 0, 'null STILL last when descending');
  assert.ok(LC._compare(5, null, 'money', 'asc') < 0);
  assert.strictEqual(LC._compare(null, null, 'money', 'asc'), 0);
});

test('string comparison is case-insensitive and numerically aware', () => {
  const { LC } = boot();
  assert.ok(LC._compare('Apple', 'banana', 'string', 'asc') < 0, 'case does not dominate');
  assert.ok(LC._compare('item2', 'item10', 'string', 'asc') < 0, 'item2 < item10, not item10 < item2');
  assert.strictEqual(LC._compare('a', 'a', 'string', 'asc'), 0);
});

test('direction flips the result, and equal values are a tie', () => {
  const { LC } = boot();
  assert.ok(LC._compare(1, 2, 'number', 'asc') < 0);
  assert.ok(LC._compare(1, 2, 'number', 'desc') > 0);
  assert.strictEqual(LC._compare(2, 2, 'number', 'desc'), 0);
  assert.strictEqual(LC._compare('x', 'x', 'string', 'desc'), 0);
});

// ── 4. loop guards ─────────────────────────────────────────────────────────

test('writes that would re-trigger the observer are guarded', () => {
  /* attachAllListControls() is re-run by a MutationObserver on every DOM
     change, so each pass must be able to do nothing. */
  assert.ok(/if \(el\.textContent !== txt\)/.test(LC_SRC), 'count text written only when changed');
  assert.ok(/if \(!changed\) return;/.test(LC_SRC), 'rows reordered only when order changes');
  assert.ok(/if \(r\.style\.display !== want\)/.test(LC_SRC), 'display written only when changed');
  assert.ok(/if \(sel && sel\.value !== String\(state\.col\)\)/.test(LC_SRC), 'select value written only when changed');
  assert.ok(/childList: true, subtree: true/.test(LC_SRC), 'observer watches childList only (not attributes)');
});

test('empty-state placeholder rows are never sorted', () => {
  assert.ok(/hasAttribute\('colspan'\)/.test(LC_SRC),
    'colspan rows are treated as placeholders and pinned to the end');
});

// ── 5. filter delegation ───────────────────────────────────────────────────

test('all nine list filters delegate to LC.search', () => {
  const cases = [
    ['public/js/main.js', 'filterInvoices', 'inv-table'],
    ['public/js/main.js', 'filterQuotations', 'q-table'],
    ['public/js/main.js', 'filterReceipts', 'rec-table'],
    ['public/js/modules/customers.js', 'filterCustomers', 'customers-table'],
    ['public/js/modules/crm.js', 'filterLeads', 'leads-tbl'],
    ['public/js/modules/purchase_orders.js', 'filterPO', 'po-table'],
    ['public/js/modules/purchases.js', 'filterPurchases', 'purch-table'],
    ['public/js/modules/dispatch_notes.js', 'filterDispatch', 'dispatch-list-table']
  ];

  for (const [file, fn, tableId] of cases) {
    const body = extractFn(read(file), fn);
    assert.ok(body.includes(`LC.search('${tableId}'`),
      `${fn} delegates to LC.search('${tableId}')`);
    assert.ok(!body.includes('textContent'),
      `${fn} no longer matches whole-row textContent (that matched button labels)`);
  }
});

test('inventory search keeps its card/input plumbing but delegates row matching', () => {
  const body = extractFn(INV_SRC, 'filterInv');
  assert.ok(body.includes(`LC.search('inv-items-table'`), 'delegates to LC.search');
  assert.ok(body.includes('_invSearchQuery'), 'still tracks state for the cards view');
  assert.ok(/getElementById\(['"]inv-search-top['"]\)/.test(body), 'still syncs both search boxes');
  assert.ok(!body.includes('innerHTML=rows.map'), 'no longer re-renders tbody (that reset any sort)');
});

// ── 6. inventory column-count regression ───────────────────────────────────

test('inventory item rows and header agree on 10 columns', () => {
  const header = between(INV_SRC, 'function renderItemsTable(', 'function _invItemRow(');
  const row = between(INV_SRC, 'function _invItemRow(', 'function renderItemsCards(');

  const th = (header.match(/<th[\s>]/g) || []).length;
  const td = (row.match(/<td[\s>]/g) || []).length;

  assert.strictEqual(th, 10, `renderItemsTable emits ${th} headers`);
  assert.strictEqual(td, 10, `_invItemRow emits ${td} cells`);
  assert.strictEqual(td, th, 'cells must line up with headers');
});

test('inventory has exactly one item-row builder, used by both render paths', () => {
  assert.strictEqual((INV_SRC.match(/function _invItemRow\(/g) || []).length, 1,
    'no second inline template left behind');
  assert.ok(/items\.map\(_invItemRow\)/.test(INV_SRC), 'renderItemsTable uses it');
  /* filterInv() no longer maps rows at all — it hides them through
     LC.search('inv-items-table') so an active sort survives a search. */
  const body = extractFn(INV_SRC, 'filterInv');
  assert.ok(!/rows\.map\(_invItemRow\)/.test(body), 'filterInv does not rebuild rows itself');
  assert.ok(!/rows\.map\(it=>\{/.test(INV_SRC), 'the old inline builder is gone');
});

test('inventory table ids exist so the toolbar can attach', () => {
  for (const id of ['inv-items-table', 'inv-movements-table', 'inv-lowstock-table']) {
    assert.ok(INV_SRC.includes(`id="${id}"`), `${id} present`);
  }
  assert.ok(read('public/js/modules/dispatch_notes.js').includes('id="dispatch-list-table"'),
    'dispatch list table present');
});

test('inventory search state is reset on section entry', () => {
  const body = between(INV_SRC, 'function renderInventory(', 'function invTabStyle(');
  assert.ok(body.includes("_invSearchQuery=''"),
    'a stale query must not hide rows while the recreated input shows empty');
  const tab = extractFn(INV_SRC, 'renderInvTab');
  assert.ok(tab.includes("LC.search('inv-items-table'"),
    'a tab/category switch re-applies an active query');
});

// ── 7. default order is the date column ─────────────────────────────────────

test('a list with a date column defaults to that column, newest first', () => {
  const { LC, defs } = boot();
  const expected = {
    'inv-table': 2,                 // #, Client, Date
    'q-table': 2,                   // #, Client, Date, Valid Until
    'rec-table': 3,                 // Ref No., From, Amount, Date
    'leads-tbl': 8,                 // ... Close Date
    'inv-movements-table': 0,       // Date first
    'po-table': 1,                  // PO#, Date
    'purch-table': 1,               // #, Date
    'dispatch-list-table': 1        // رقم, التاريخ
  };
  for (const [id, col] of Object.entries(expected)) {
    const d = LC._defaultSort(defs[id]);
    /* scalar compare: the object comes from the vm sandbox, so its
       prototype is not the host realm's and deepStrictEqual would fail */
    assert.strictEqual(d.col, col, `${id} opens sorted by its date column (index ${col})`);
    assert.strictEqual(d.dir, 'desc', `${id} opens newest first`);
  }
});

test('a list without a date column keeps the order the data came in', () => {
  const { LC, defs } = boot();
  for (const id of ['customers-table', 'inv-items-table', 'inv-lowstock-table']) {
    const d = LC._defaultSort(defs[id]);
    assert.strictEqual(d.col, -1, `${id} has no date column, so it keeps the original order`);
    assert.strictEqual(d.dir, 'asc');
  }
});

test('the stored sort state starts on the default date column', () => {
  const { LC } = boot();
  const inv = LC._state('inv-table');
  assert.strictEqual(inv.col, 2, 'a fresh list starts on its date column');
  assert.strictEqual(inv.dir, 'desc');
  const cust = LC._state('customers-table');
  assert.strictEqual(cust.col, -1, 'a list without a date column starts on the original order');
  assert.strictEqual(cust.dir, 'asc');
});

test('Reset puts the list back on its default (date) order', () => {
  const { LC, defs } = boot();
  const st = { col: 4, dir: 'asc' };
  LC._resetState(defs['purch-table'], st);
  assert.deepStrictEqual(st, { col: 1, dir: 'desc' },
    'Reset returns to the date default, not to the raw insertion order');
});

test('the toolbar offers the original order next to the date default', () => {
  /* "Original order" = the order the rows were rendered in; the default
     (date, newest first) is what the list opens with. */
  assert.ok(LC_SRC.includes("none.textContent = _t('Original order')"),
    'the -1 option is labelled as the original order');
  assert.ok(I18N_SRC.includes('"Original order":'), 'Arabic translation present');
});
