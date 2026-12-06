'use strict';
/**
 * Quotation → inventory write-back (spec §3.3).
 * Part A (Task 3): the row carries its inventory id and qCollect harvests it.
 * Part B (Task 4): _pushQuotation resolves id → normalized name → create,
 * applies the field rules and stamps _local only on real changes.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULES = path.join(__dirname, '..', 'public', 'js', 'modules');
const read = f => fs.readFileSync(path.join(MODULES, f), 'utf8');
const Q_SRC = read('quotations.js');

const iso = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = iso(new Date());

/* Shared sandbox: enough main.js globals to boot quotations.js and drive
   the modal, qCollect and _pushQuotation. */
function boot({ user = { name: 'Ola Farid' }, rows = [], fields = {} } = {}) {
  const calls = { opened: [], saved: [], activity: [], notifications: [] };
  const baseFields = {
    'q-grand': { textContent: 'EGP 0.00' },
    'q-no': { value: 'QUO-260005' }, 'q-client': { value: 'ACME' },
    'q-phone': { value: '' }, 'q-email': { value: '' },
    'q-date': { value: today }, 'q-valid': { value: '' }, 'q-by': { value: '' },
    'q-tax-cb': { checked: true }, 'q-inst-cb': { checked: true }, 'q-disc-cb': { checked: false },
    'q-disc': { value: '0' }, 'q-ship': { value: '0' }, 'q-inst': { value: '0' },
    ...fields
  };
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: id => baseFields[id] || null,
      querySelectorAll: sel => (sel === '#q-items tbody tr' ? rows : []),
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    __: k => k,
    esc: s => String(s == null ? '' : s),
    icon: () => '',
    imgOrPlaceholder: (src, style, ph) => src ? `<img src="${src}" style="${style}">` : `<div style="${style}">${ph || ''}</div>`,
    B: () => '', FLD: () => '', TH: () => '', TD: () => '', DRAG_HANDLE: () => '',
    tRow: () => '', tRowCb: () => '',
    metaRow: (id, val) => `<input id="${id}" type="text" value="${val}">`,
    openModalShell: html => calls.opened.push(html),
    closeModalShell() {},
    makeSortable() {}, makeTableDraggable() {}, showAIAssistant() {}, openInventoryPicker() {},
    _isoDate: iso, _isoToday: () => today,
    _ls: () => null, _lss() {},
    TAX_RATE: 0.14,
    DbClient: { getCurrentUser: () => user },
    db: { quotations: [], inventory: [] },
    saveDB: async k => { calls.saved.push(k); },
    logActivity: (t, m) => { calls.activity.push([t, m]); },
    addNotification: (...a) => calls.notifications.push(a),
    autoRegisterCustomer() {},
    _refreshView() {},
    toast() {}, alert() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(Q_SRC, ctx, { filename: 'quotations.js' });
  return { ctx, calls };
}

/* A fake #q-items row exposing the inputs qCollect reads. */
function fakeRow(vals) {
  return { querySelector: sel => vals[sel] };
}

// ── Part A: the id rides along with the row ────────────────────────────

test('qRowHTML renders the hidden inventory id for a picked row', () => {
  const { ctx } = boot();
  const html = ctx.qRowHTML({ desc: 'Widget', invId: 'inv-9' });
  assert.ok(html.includes('class="q-invid" value="inv-9"'), 'hidden .q-invid carries the id');
});

test('qRowHTML works for rows without an inventory id', () => {
  const { ctx } = boot();
  const html = ctx.qRowHTML({ desc: 'Typed by hand' });
  assert.ok(html.includes('class="q-invid" value=""'), 'empty id, no crash');
});

test('qCollect harvests invId from every row', () => {
  const { ctx } = boot({
    rows: [
      fakeRow({
        '.q-desc': { value: 'Widget' }, '.q-spec': { value: 'spec' },
        '.q-img-data': { value: '' }, '.q-qty': { value: '2' },
        '.q-price': { value: '100' }, '.q-invid': { value: 'inv-1' }
      }),
      fakeRow({
        '.q-desc': { value: 'Hand typed' }, '.q-spec': { value: '' },
        '.q-img-data': { value: '' }, '.q-qty': { value: '1' },
        '.q-price': { value: '5' }, '.q-invid': { value: '' }
      })
    ]
  });
  const rec = ctx.qCollect();
  assert.equal(rec._items.length, 2);
  assert.equal(rec._items[0].invId, 'inv-1');
  assert.equal(rec._items[1].invId, '');
});

test('pickInventoryItem stamps the inventory id into the new quotation row', () => {
  const { ctx } = boot();
  // Brief defect: boot() loads only quotations.js, but this test drives
  // pickInventoryItem, which lives in inventory.js — load it into the SAME
  // context here. boot()/fakeRow() stay byte-identical to the brief for Task 4.
  vm.runInContext(read('inventory.js'), ctx, { filename: 'inventory.js' });
  ctx.db.inventory.push({ id: 'inv-7', name: 'Projector', description: 'A projector', category: 'AV', unit: 'pcs', salePrice: 500, imgBase64: '' });
  let inserted = '';
  ctx.document.querySelector = sel => (sel === '#q-items tbody'
    ? { insertAdjacentHTML: (pos, html) => { inserted = html; } }
    : null);
  ctx.pickInventoryItem('inv-7', 'quotation');
  assert.ok(inserted, 'a row was appended');
  assert.ok(inserted.includes('class="q-invid" value="inv-7"'), 'the row carries invId');
});

// ── Part B: write-back on save ────────────────────────────────────────

test('id match wins over a colliding name', async () => {
  const { ctx, calls } = boot();
  ctx.db.inventory = [
    { id: 'inv-1', name: 'Widget', salePrice: 10, description: 'first' },
    { id: 'inv-2', name: 'Widget', salePrice: 99, description: 'second' }
  ];
  await ctx._pushQuotation({
    id: 'QUO-260005', client: 'ACME', total: 1,
    _items: [{ desc: 'Widget', spec: 'fresh', price: 55, qty: 2, imgBase64: '', invId: 'inv-2' }]
  });
  assert.equal(ctx.db.inventory[1].salePrice, 55, 'the id-matched record is updated');
  assert.equal(ctx.db.inventory[1].description, 'fresh');
  assert.equal(ctx.db.inventory[0].salePrice, 10, 'the name-colliding record is untouched');
  assert.equal(ctx.db.inventory[0]._local, undefined, 'untouched records get no stamps');
  assert.equal(typeof ctx.db.inventory[1]._local.salePrice, 'number', 'changed field is stamped');
  assert.ok(calls.saved.includes('inventory'), 'inventory persisted');
});

test('falls back to normalized name when the row has no id', async () => {
  const { ctx } = boot();
  ctx.db.inventory = [{ id: 'inv-1', name: '  Widget ', salePrice: 10 }];
  await ctx._pushQuotation({
    id: 'QUO-260006', client: 'X', total: 1,
    _items: [{ desc: 'widget', spec: '', price: 20, qty: 1, imgBase64: '' }]
  });
  assert.equal(ctx.db.inventory[0].salePrice, 20, 'trim + case-insensitive name match');
  assert.equal(typeof ctx.db.inventory[0]._local.salePrice, 'number');
});

test('an unmatched line creates a new inventory record without stamps', async () => {
  const { ctx, calls } = boot();
  ctx.db.inventory = [];
  await ctx._pushQuotation({
    id: 'QUO-260007', client: 'X', total: 1,
    _items: [{ desc: 'Brand New Gadget', spec: 'nice', price: 42, qty: 3, imgBase64: 'data:image/png;base64,AA' }]
  });
  assert.equal(ctx.db.inventory.length, 1);
  const rec = ctx.db.inventory[0];
  assert.equal(rec.name, 'Brand New Gadget');
  assert.equal(rec.salePrice, 42);
  assert.equal(rec.currentStock, 3);
  assert.equal(rec.description, 'nice');
  assert.equal(rec.imgBase64, 'data:image/png;base64,AA');
  assert.equal(rec.created, today);
  assert.equal(rec._local, undefined, 'new records carry no local stamps');
  assert.ok(calls.saved.includes('inventory'));
});

test('generated Category/Unit lines are stripped before writing the description', async () => {
  const { ctx } = boot();
  ctx.db.inventory = [{ id: 'inv-1', name: 'Widget', salePrice: 10, description: 'keep me' }];
  await ctx._pushQuotation({
    id: 'QUO-260008', client: 'X', total: 1,
    _items: [{ desc: 'Widget',
      spec: 'Great screen\nCategory: AV\nUnit: pcs\nالتصنيف: شاشات\nالوحدة: حبة',
      price: 10, qty: 1, imgBase64: '' }]
  });
  assert.equal(ctx.db.inventory[0].description, 'Great screen');
  assert.equal(typeof ctx.db.inventory[0]._local.description, 'number');
});

test('a row with only generated lines never clobbers the stored description', async () => {
  const { ctx } = boot();
  ctx.db.inventory = [{ id: 'inv-1', name: 'Widget', salePrice: 10, description: 'keep me' }];
  await ctx._pushQuotation({
    id: 'QUO-260009', client: 'X', total: 1,
    _items: [{ desc: 'Widget', spec: 'Category: AV\nUnit: pcs', price: 10, qty: 1, imgBase64: '' }]
  });
  assert.equal(ctx.db.inventory[0].description, 'keep me');
  assert.equal(ctx.db.inventory[0]._local, undefined, 'nothing changed → no stamps');
});

test('clearing a row image never deletes the product image; setting one updates it', async () => {
  const { ctx } = boot();
  const img = 'data:image/png;base64,BB';
  ctx.db.inventory = [
    { id: 'inv-1', name: 'Alpha', salePrice: 1, imgBase64: img },
    { id: 'inv-2', name: 'Beta', salePrice: 1, imgBase64: img }
  ];
  await ctx._pushQuotation({
    id: 'QUO-260010', client: 'X', total: 1,
    _items: [
      { desc: 'Alpha', spec: '', price: 1, qty: 1, imgBase64: '' },
      { desc: 'Beta', spec: '', price: 1, qty: 1, imgBase64: 'data:image/png;base64,CC' }
    ]
  });
  assert.equal(ctx.db.inventory[0].imgBase64, img, 'empty row image leaves the product image alone');
  assert.equal(ctx.db.inventory[0]._local, undefined);
  assert.equal(ctx.db.inventory[1].imgBase64, 'data:image/png;base64,CC');
  assert.equal(typeof ctx.db.inventory[1]._local.imgBase64, 'number');
});

// ── Part B2: the Inventory modal stamps the same way ──────────────────

function bootInventory({ fields, records }) {
  const calls = { saved: [] };
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: id => (id in fields ? { value: fields[id] == null ? '' : fields[id], style: {} } : null),
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    __: k => k,
    esc: s => String(s == null ? '' : s),
    escapeHtml: s => String(s == null ? '' : s),
    icon: () => '',
    imgOrPlaceholder: (src, style, ph) => src ? `<img src="${src}" style="${style}">` : `<div style="${style}">${ph || ''}</div>`,
    db: { inventory: records, inventory_movements: [], quotations: [] },
    _isoDate: iso, _isoToday: () => today,
    saveDB: async k => calls.saved.push(k),
    closeModalShell() {}, renderInvTab() {}, updateInvTopActions() {}, _refreshView() {},
    toast() {}, alert() {}, logActivity() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(read('inventory.js'), ctx, { filename: 'inventory.js' });
  return { ctx, calls };
}

test('saveItem stamps only changed fields and keeps sync metadata', async () => {
  const fields = {
    'it-name': 'Widget', 'it-sku': 'SK-1', 'it-category': 'AV', 'it-cat-new': null,
    'it-unit': 'pcs', 'it-cost': '10', 'it-sale': '77', 'it-current': '5',
    'it-min': '2', 'it-location': 'A1', 'it-supplier': 'S', 'it-desc': 'desc',
    'it-img': 'data:image/png;base64,DD'
  };
  const { ctx, calls } = bootInventory({
    fields,
    records: [{ id: 'inv-1', name: 'Widget', sku: 'SK-1', category: 'AV', unit: 'pcs',
      costPrice: 10, salePrice: 10, currentStock: 5, minStock: 2, location: 'A1',
      supplier: 'S', description: 'desc', imgBase64: 'data:image/png;base64,DD',
      created: '2026-01-01', odooId: 453, _synced: { salePrice: 123 }, _local: { name: 111 } }]
  });
  await ctx.saveItem('inv-1');
  const rec = ctx.db.inventory[0];
  assert.equal(rec.odooId, 453, 'odooId survives the modal save');
  assert.deepEqual(rec._synced, { salePrice: 123 }, '_synced survives');
  assert.equal(rec.salePrice, 77, 'the new price is written');
  assert.equal(typeof rec._local.salePrice, 'number', 'the changed price is stamped');
  assert.equal(rec._local.name, 111, 'pre-existing stamps are kept');
  assert.equal(rec._local.currentStock, undefined, 'unchanged fields are not stamped');
  assert.equal(rec.created, '2026-01-01', 'created is preserved');
  assert.ok(calls.saved.includes('inventory'));
});
