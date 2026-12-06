'use strict';
/**
 * Duplicating a quotation must produce a fresh document: today's issue
 * date and a validity window recomputed from the quotation's terms —
 * never the original's validity date (spec §3.1).
 *
 * duplicateQuotation hands a copy straight to openQuotationModal, so the
 * assertions read the rendered modal fields.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'quotations.js'), 'utf8');

/* Same pure date helpers as main.js, so expectations match the app. */
const iso = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = iso(new Date());
const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

function boot() {
  const opened = [];   // HTML captured from openModalShell
  const ls = [];       // _lss(key, value) calls
  const ctx = {
    console,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    // main.js globals used while building the modal
    __: k => k,
    esc: s => String(s == null ? '' : s),
    icon: () => '',
    imgOrPlaceholder: (src, style, ph) => src ? `<img src="${src}" style="${style}">` : `<div style="${style}">${ph || ''}</div>`,
    B: () => '', FLD: () => '', TH: () => '', TD: () => '', DRAG_HANDLE: () => '',
    tRow: () => '', tRowCb: () => '',
    metaRow: (id, val, label) => `<input id="${id}" type="text" value="${val}">`,
    openModalShell: html => opened.push(html),
    closeModalShell() {},
    makeSortable() {},
    makeTableDraggable() {},
    showAIAssistant() {},
    openInventoryPicker() {},
    _isoDate: iso,
    _isoToday: () => today,
    _ls: () => null,
    _lss: (k, v) => ls.push([k, v]),
    TAX_RATE: 0.14,
    DbClient: { getCurrentUser: () => ({ name: 'Ola Farid' }) },
    db: { quotations: [], inventory: [] },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    alert() {}, setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'quotations.js' });
  return { ctx, opened, ls };
}

function field(html, id) {
  const m = html.match(new RegExp(`id="${id}" type="text" value="([^"]*)"`));
  return m ? m[1] : null;
}

test('duplicate opens a fresh document: today + validity from the terms', () => {
  const { ctx, opened, ls } = boot();
  ctx.db.quotations.push({
    id: 'QUO-260005', client: 'ACME', phone: '0100', date: '2026-11-20',
    validUntil: '2030-01-01', preparedBy: 'Ahmed', total: 5, status: 'pending',
    _items: [{ desc: 'Samsung Panel', spec: '4K', qty: 2, price: 100, imgBase64: '' }],
    _terms: ['الأسعار صالحة لمدة 30 يوم']
  });

  ctx.duplicateQuotation('QUO-260005');

  assert.equal(opened.length, 1, 'the duplicate opens in the quotation modal');
  const html = opened[0];
  assert.equal(field(html, 'q-date'), today, 'issue date is today');
  assert.equal(field(html, 'q-valid'), plusDays(30), 'validity recomputed from the first term (30 days)');
  assert.notEqual(field(html, 'q-valid'), '2030-01-01', "the original's validity date is gone");
  const no = field(html, 'q-no');
  assert.match(no, /^QUO-\d{6}$/, 'a new quotation number is shown');
  assert.notEqual(no, 'QUO-260005', 'the number is not the original id');
  assert.ok(html.includes('value="Samsung Panel"'), 'items preserved');
  assert.ok(html.includes('30 يوم'), 'terms preserved (they drive the new validity)');
  assert.ok(ls.some(([k, v]) => k === 'lastQuotationNum' && v === 260002), 'the quotation counter advanced');
});
