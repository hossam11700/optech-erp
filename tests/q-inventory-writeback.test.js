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
