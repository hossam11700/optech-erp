'use strict';
/**
 * Customer-autocomplete regression tests.
 *
 * pickCustomerSuggest (shared, lives in invoices.js and is invoked by the
 * invoice, quotation and receipt client fields) filters db.customers by the
 * typed text, shows up to 6 matches in a floating list, and on selection
 * fills the paired phone/email fields. Free typing is never blocked.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULES_DIR = path.join(__dirname, '..', 'public', 'js', 'modules');
const src = fs.readFileSync(path.join(MODULES_DIR, 'invoices.js'), 'utf8');

function grabFn(name) {
  const i = src.indexOf(`function ${name}`);
  assert.ok(i > 0, `${name} found in invoices.js`);
  let d = 0, started = false, end = -1;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') { d++; started = true; }
    else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
  }
  return src.slice(i, end + 1);
}

function makeSandbox({ customers, typed }) {
  const listEl = { id: 'cust-suggest-list', innerHTML: '', style: {}, addEventListener() {}, removed: false, remove() { this.removed = true; } };
  let appended = null;
  const sandbox = {
    window: { addEventListener() {} },
    document: {
      getElementById(id) { return id === 'cust-suggest-list' && !listEl.removed ? listEl : null; },
      createElement() { return { id: '', style: {}, innerHTML: '', addEventListener() {}, appendChild() {} }; },
      addEventListener() {},
      body: { appendChild(el) { appended = el; } },
    },
    db: { customers },
    esc: s => String(s),
    __: k => k,
    __typed: typed,
  };
  // The real function reads the value from the input element.
  sandbox.__input = { value: typed, getBoundingClientRect: () => ({ left: 10, top: 10, bottom: 40, width: 200 }) };
  vm.createContext(sandbox);
  return { sandbox, listEl, getAppended: () => appended };
}

test('suggest filters customers by name/phone/company and caps at 6', () => {
  const customers = [
    { name: 'عميل أول', phone: '01000000001', company: '' },
    { name: 'عميل ثانٍ', phone: '01000000002', company: 'شركة المحمود' },
    { name: 'عميل ثالث', phone: '01000000003', company: '' },
    { name: 'عميل رابع', phone: '01000000004', company: '' },
    { name: 'عميل خامس', phone: '01000000005', company: '' },
    { name: 'عميل سادس', phone: '01000000006', company: '' },
    { name: 'عميل سابع', phone: '01000000007', company: '' },
    { name: 'عميل ثامن', phone: '01000000008', company: '' },
    { name: 'غير مطابق إطلاقا', phone: '999', company: '' },
  ];
  const { sandbox, getAppended } = makeSandbox({ customers, typed: 'عميل' });
  new vm.Script(grabFn('pickCustomerSuggest') + '\npickCustomerSuggest(__input, {phone:"p1", email:"e1"});').runInContext(sandbox);
  const box = getAppended();
  assert.ok(box, 'floating list appended to the body');
  assert.ok(box.innerHTML.includes('عميل أول'), 'first match listed');
  assert.ok(box.innerHTML.includes('شركة المحمود'), 'company text matched and shown');
  assert.ok(!box.innerHTML.includes('غير مطابق إطلاقا'), 'non-matching customer hidden');
  const rows = (box.innerHTML.match(/data-ci=/g) || []).length;
  assert.strictEqual(rows, 6, 'list capped at 6 suggestions');
});

test('selection fills the name into the input and the paired phone/email fields', () => {
  const customers = [{ name: 'شركة النيل للتجارة', phone: '0100 123 4567', email: 'nile@example.com', company: '' }];
  const { sandbox } = makeSandbox({ customers, typed: 'نيل' });
  const filled = {};
  sandbox.document.getElementById = id => {
    if (id === 'p1') return { set value(v) { filled.phone = v; }, get value() { return filled.phone; } };
    if (id === 'e1') return { set value(v) { filled.email = v; }, get value() { return filled.email; } };
    return null;
  };
  // A captured handler lets the test simulate the tap on a suggestion row.
  let rowHandler = null;
  sandbox.document.createElement = () => ({ id: '', style: {}, innerHTML: '', addEventListener(ev, fn) { if (ev === 'mousedown') rowHandler = fn; }, remove() {}, appendChild() {} });
  sandbox.document.body.appendChild = () => {};
  new vm.Script(grabFn('pickCustomerSuggest') + '\npickCustomerSuggest(__input, {phone:"p1", email:"e1"});').runInContext(sandbox);
  assert.ok(rowHandler, 'mousedown handler installed on the list');

  const stopped = { prevent: false };
  rowHandler({ target: { closest: sel => (sel === '[data-ci]' ? { dataset: { ci: '0' } } : null) }, preventDefault() { stopped.prevent = true; } });
  assert.ok(stopped.prevent, 'preventDefault keeps focus in the input');
  assert.strictEqual(sandbox.__input.value, 'شركة النيل للتجارة', 'input got the customer name');
  assert.strictEqual(filled.phone, '0100 123 4567', 'phone field filled');
  assert.strictEqual(filled.email, 'nile@example.com', 'email field filled');
});

test('no matches or empty query shows nothing (free typing stays untouched)', () => {
  const customers = [{ name: 'Mahmoud', phone: '010', company: '' }];
  const { sandbox, getAppended } = makeSandbox({ customers, typed: 'xyz' });
  new vm.Script(grabFn('pickCustomerSuggest') + '\npickCustomerSuggest(__input, {});').runInContext(sandbox);
  assert.strictEqual(getAppended(), null, 'no list for zero matches');

  const { sandbox: s2, getAppended: g2 } = makeSandbox({ customers, typed: '   ' });
  new vm.Script(grabFn('pickCustomerSuggest') + '\npickCustomerSuggest(__input, {});').runInContext(s2);
  assert.strictEqual(g2(), null, 'no list for an empty query');
});

test('the three wizard client fields are wired to the suggester', () => {
  const q = fs.readFileSync(path.join(MODULES_DIR, 'quotations.js'), 'utf8');
  const r = fs.readFileSync(path.join(MODULES_DIR, 'receipts.js'), 'utf8');
  assert.ok(src.includes("oninput=\"pickCustomerSuggest(this,{phone:'inv-phone'})\""), 'invoice client field wired (fills inv-phone)');
  assert.ok(q.includes("oninput=\"pickCustomerSuggest(this,{phone:'q-phone',email:'q-email'})\""), 'quotation client field wired (fills q-phone + q-email)');
  // recFld builds its attribute from a template literal, so match on the
  // suggester call + target field rather than the exact escaped quoting.
  assert.ok(r.includes('pickCustomerSuggest(this,{phone:') && r.includes("rec-phone'") && r.includes("id==='rec-from'"), 'receipt received-from field wired (fills rec-phone)');
  assert.ok((src.match(/onblur="setTimeout\(pickCustomerHide,150\)"/g) || []).length >= 1, 'invoice field hides the list on blur');
  assert.ok(q.includes('onblur="setTimeout(pickCustomerHide,150)"'), 'quotation field hides the list on blur');
  assert.ok(r.includes('onblur="setTimeout(pickCustomerHide,150)"'), 'receipt field hides the list on blur');
});

test('i18n: the list header is translated', () => {
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'i18n.js'), 'utf8');
  assert.ok(i18n.includes('"Registered customers"'), 'ar dictionary has the header key');
});
