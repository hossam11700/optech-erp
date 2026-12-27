'use strict';
/**
 * Post-save action sheet (mobile quotation wizard) regression tests.
 *
 * Done used to save, close the sheet and leave the user on the quotations
 * list while the desktop print iframe spawned underneath. On phones the
 * flow now ends with a small action sheet — send the quotation to the
 * client on WhatsApp or download the PDF — built as its own #q-done-overlay
 * (never through openModalShell) with an independent closer, mirroring the
 * cost-calculator overlay pattern. Desktop keeps the print flow untouched.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'modules', name), 'utf8');
const src = read('quotations.js');

test('mobile Done opens the post-save action sheet instead of printing', () => {
  const fn = src.slice(src.indexOf('async function qSaveAndPrint()'), src.indexOf("_lss('printQuotationData'"));
  assert.ok(fn.includes('max-width:768px'), 'mobile-only guard still present');
  assert.ok(fn.includes('closeModalShell()'), 'modal shell still closed after save');
  assert.ok(fn.includes('qOpenDoneSheet('), 'mobile path opens the action sheet');
  assert.ok(/return;/.test(fn.split('qOpenDoneSheet(')[1] || ''), 'mobile path returns before the print flow');
});

test('the sheet is its own overlay, not the modal shell (cost-overlay pattern)', () => {
  const fn = src.slice(src.indexOf('function qOpenDoneSheet('), src.indexOf('async function qSaveAndPrint()'));
  assert.ok(fn.includes("id='q-done-overlay'") || fn.includes('id="q-done-overlay"') || fn.includes("ov.id='q-done-overlay'"), 'overlay id: q-done-overlay');
  assert.ok(!fn.includes('openModalShell') && !fn.includes('closeModalShell()'), 'never built/closed through the modal shell');
  assert.ok(fn.includes('qCloseDoneSheet()'), 'buttons close the overlay, not the shell');
  assert.ok(fn.includes("createElement('div')"), 'builds a detached overlay element');
  assert.ok(fn.includes('qDoneWhatsApp') && fn.includes('qDonePDF'), 'WhatsApp + PDF actions wired');
  assert.ok(fn.includes('qDoneWhatsAppPDF'), 'Phase 7: PDF-via-WhatsApp action wired');
  assert.ok(fn.includes('qDoneId'), 'operates on the just-saved quotation id');
});

test('WhatsApp / PDF buttons dispatch with the saved quotation id and close first', () => {
  const wa = src.slice(src.indexOf('function qDoneWhatsApp()'), src.indexOf('function qDonePDF()'));
  assert.ok(wa.includes('qProposeSend(') && wa.includes("'text'"), 'WhatsApp queues a gated text send');
  assert.ok(wa.indexOf('qCloseDoneSheet()') < wa.indexOf('qProposeSend('), 'sheet closes before queueing');

  const pdfWa = src.slice(src.indexOf('function qDoneWhatsAppPDF()'), src.indexOf('function qDonePDF()'));
  assert.ok(pdfWa.includes("qProposeSend(qDoneId,'pdf')"), 'Phase 7: PDF-via-WhatsApp queues a gated pdf send');
  assert.ok(pdfWa.indexOf('qCloseDoneSheet()') < pdfWa.indexOf('qProposeSend('), 'sheet closes before queueing the PDF');

  const pdf = src.slice(src.indexOf('function qDonePDF()'), src.indexOf('async function qSaveAndPrint()'));
  assert.ok(pdf.includes('downloadQuotationPDF('), 'PDF reuses the existing quotation downloader');
  assert.ok(pdf.indexOf('qCloseDoneSheet()') < pdf.indexOf('downloadQuotationPDF('), 'sheet closes before dispatch');

  const closer = src.slice(src.indexOf('function qCloseDoneSheet()'), src.indexOf('function qDoneWhatsApp()'));
  assert.ok(closer.includes("getElementById('q-done-overlay')"), 'closer removes only its own overlay');
  assert.ok(!closer.includes('closeModalShell'), 'closer never touches the modal shell');
});

test('save functions are reentrancy-guarded (one save per invocation)', () => {
  // A re-fired qSaveAndPrint once created thousands of duplicates and
  // overwrote real quotations — the guard makes a second concurrent
  // invocation a no-op.
  assert.ok(src.includes('if(qSaveAndPrint._busy) return;'), 'qSaveAndPrint early-returns while busy');
  assert.ok(/qSaveAndPrint\._busy=true;[\s\S]*finally\{ qSaveAndPrint\._busy=false; \}/.test(src), 'guard released in finally');
  assert.ok(src.includes('if(qSaveOnly._busy)return;'), 'qSaveOnly early-returns while busy');
});

test('desktop print flow is untouched (no sheet, same iframe path)', () => {
  const i = src.indexOf('async function qSaveAndPrint()');
  const after = src.slice(i, src.indexOf('function duplicateQuotation('));
  assert.ok(after.includes("_lss('printQuotationData'"), 'desktop still stores print data');
  assert.ok(after.includes("_printViaFrame('print/Quotation.html'"), 'desktop still drives the print iframe');
  const main = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');
  assert.ok(main.includes("iframe.contentWindow.print()"), 'desktop still calls print (guarded, shared pipeline)');
  const fn = src.slice(i, src.indexOf("_lss('printQuotationData'"));
  assert.ok(!fn.includes('qOpenDoneSheet') || fn.includes('if(window.matchMedia'), 'sheet is behind the mobile guard only');
});

test('sheet strings are translated (ar dictionary in i18n.js)', () => {
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'i18n.js'), 'utf8');
  for (const key of ['"Quotation saved"', '"Send via WhatsApp"', '"Download PDF"', '"Close"', '"No phone number saved for this client"']) {
    assert.ok(i18n.includes(key), `ar dictionary has ${key}`);
  }
});

test('bottom-sheet CSS is scoped, mobile-only and above the wizard z-order', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  const block = css.slice(css.indexOf('#q-done-overlay {'), css.indexOf('@keyframes q-done-up'));
  assert.ok(block.length > 0 && block.length < 2000, 'overlay rules live inside the wizard media query block');
  assert.ok(css.includes('#q-done-sheet'), 'bottom-sheet content styled');
  // P0-6 moved the raw number into the documented token layer; the ordering
  // property this assertion guarded is unchanged (and now also checked).
  const tok = v => { const m = new RegExp(`--z-${v}:\\s*(\\d+)`).exec(css); return m ? +m[1] : null; };
  assert.ok(block.includes('z-index: var(--z-float)'), 'sheet uses the float layer token');
  assert.equal(tok('float'), 13500, 'z-index 13500 (above wizard 12000, pickers 13000)');
  assert.ok(tok('float') > tok('wizard') && tok('float') > tok('picker'), 'float layer sits above wizard and pickers');
  assert.ok(css.includes('safe-area-inset-bottom'), 'respects the iOS home-indicator inset');
  // Desktop opt-out: the sheet must never render above 768px.
  const idx = css.indexOf('@media (max-width: 768px) {', css.indexOf('MOBILE DOCUMENT WIZARD'));
  const optOut = css.indexOf('@media (min-width: 769px)', idx);
  const sheet = css.indexOf('#q-done-overlay');
  assert.ok(idx > 0 && sheet > idx && optOut > sheet, 'sheet CSS sits inside the wizard media query, before the desktop opt-out');
});

test('real sheet functions drive a fake DOM: build, act, close', () => {
  const grab = name => {
    const i = src.indexOf(`function ${name}`);
    assert.ok(i > 0, `${name} found`);
    let d = 0, started = false, end = -1;
    for (let j = src.indexOf('{', i); j < src.length; j++) {
      if (src[j] === '{') { d++; started = true; }
      else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
    }
    return src.slice(i, end + 1);
  };

  let appended = null, removed = 0, bodyOverflow = 'hidden';
  const overlay = {
    id: '', innerHTML: '', listeners: [],
    addEventListener(type, fn) { this.listeners.push([type, fn]); },
    remove() { removed++; },
  };
  const sandbox = {
    document: {
      getElementById() { return appended ? overlay : null; },
      createElement() { return overlay; },
      body: { appendChild(el) { appended = el; }, style: { set overflow(v) { bodyOverflow = v; }, get overflow() { return bodyOverflow; } } },
    },
    db: { quotations: [{ id: 'QUO-260001', client: 'شركة النيل', phone: '01012345678' }] },
    qDoneId: 'QUO-260001',
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'),
    __: s => s, // i18n identity stub
  };

  const code = [grab('qOpenDoneSheet'), grab('qCloseDoneSheet'), grab('qDoneWhatsApp'), grab('qDoneWhatsAppPDF'), grab('qDonePDF')].join('\n');
  vm.runInNewContext(code, sandbox);

  sandbox.qOpenDoneSheet({ id: 'QUO-260001', client: 'شركة النيل', phone: '01012345678' });
  assert.ok(appended, 'overlay appended to body');
  assert.strictEqual(appended.id, 'q-done-overlay', 'overlay id set');
  assert.ok(appended.innerHTML.includes('QUO-260001') && appended.innerHTML.includes('شركة النيل'), 'sheet shows the saved quotation + client');
  assert.ok(appended.innerHTML.includes('qDoneWhatsApp()') && appended.innerHTML.includes('qDonePDF()'), 'action buttons wired in markup');
  assert.ok(appended.innerHTML.includes('qDoneWhatsAppPDF()'), 'PDF-via-WhatsApp button wired in markup');
  assert.ok(appended.innerHTML.includes('qCloseDoneSheet()'), 'Close button wired in markup');
  assert.strictEqual(appended.listeners.length, 1, 'backdrop click listener attached');

  let dispatched = [];
  sandbox.qProposeSend = (id, type) => dispatched.push(['wa', id, type]);
  sandbox.downloadQuotationPDF = id => dispatched.push(['pdf', id]);
  sandbox.qDoneWhatsApp();
  assert.deepStrictEqual(dispatched, [['wa', 'QUO-260001', 'text']], 'gated send queued with the saved quotation id');
  assert.strictEqual(removed, 1, 'sheet closed before queueing');

  sandbox.qOpenDoneSheet({ id: 'QUO-260001', client: 'شركة النيل', phone: '01012345678' });
  sandbox.qDoneWhatsAppPDF();
  assert.deepStrictEqual(dispatched[1], ['wa', 'QUO-260001', 'pdf'], 'Phase 7: PDF gated send queued with the saved id');

  sandbox.qOpenDoneSheet({ id: 'QUO-260001', client: 'شركة النيل', phone: '' });
  sandbox.qDonePDF();
  assert.deepStrictEqual(dispatched[2], ['pdf', 'QUO-260001'], 'PDF dispatched with the saved id');
  assert.strictEqual(removed, 5, 'sheet closed again (rebuild + close-before-dispatch)');

  sandbox.qCloseDoneSheet();
  assert.strictEqual(removed, 6, 'closer removes only the overlay');
  assert.strictEqual(bodyOverflow, '', 'body scroll lock released (shell already closed)');
});
