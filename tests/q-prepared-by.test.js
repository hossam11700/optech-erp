'use strict';
/**
 * «Prepared By» opens with the logged-in user's name for every quotation
 * (new, duplicated, existing); falls back to the stored preparedBy when
 * the session has no name (spec §3.2).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', 'quotations.js'), 'utf8');

const iso = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const today = iso(new Date());

function boot(user) {
  const opened = [];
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
    _lss() {},
    TAX_RATE: 0.14,
    DbClient: { getCurrentUser: () => user },
    db: { quotations: [], inventory: [] },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    alert() {}, setTimeout, clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'quotations.js' });
  return { ctx, opened };
}

const byId = html => (html.match(/id="q-by" type="text" value="([^"]*)"/) || [])[1];

test('a new quotation opens with the session user name', () => {
  const { ctx, opened } = boot({ id: 1, username: 'ola', name: 'Ola Farid', role: 'admin' });
  ctx.openQuotationModal();
  assert.equal(byId(opened[0]), 'Ola Farid');
});

test('an existing quotation also shows the session user name', () => {
  const { ctx, opened } = boot({ id: 1, username: 'ola', name: 'Ola Farid', role: 'admin' });
  ctx.openQuotationModal({ id: 'QUO-260005', client: 'ACME', preparedBy: 'Ahmed', _items: [] });
  assert.equal(byId(opened[0]), 'Ola Farid', 'the logged-in user wins over the stored name');
});

test('a duplicated quotation shows the session user name', () => {
  const { ctx, opened } = boot({ id: 1, username: 'ola', name: 'Ola Farid', role: 'admin' });
  ctx.db.quotations.push({ id: 'QUO-260005', client: 'ACME', preparedBy: 'Ahmed', date: '2026-11-20', validUntil: '2030-01-01', _items: [] });
  ctx.duplicateQuotation('QUO-260005');
  assert.equal(byId(opened[opened.length - 1]), 'Ola Farid');
});

test('falls back to the stored preparedBy when the session has no name', () => {
  const { ctx, opened } = boot(null);
  ctx.openQuotationModal({ id: 'QUO-260005', preparedBy: 'Ahmed', _items: [] });
  assert.equal(byId(opened[0]), 'Ahmed');

  const fresh = boot({ id: 2, username: 'bob', name: '', role: 'sales' });
  fresh.ctx.openQuotationModal({ id: 'QUO-260006', preparedBy: 'Sara', _items: [] });
  assert.equal(byId(fresh.opened[0]), 'Sara', 'an empty session name also falls back');
});
