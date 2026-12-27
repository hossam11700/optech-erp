'use strict';
// Phase 7 (design 2026-12-27): owner-approval gate for every document send
// (quotation / invoice / receipt / purchase order) + receipt PDF + shared
// doc-pdf registry + Review PDF before approval. Route tests run against a
// real spawned server with a temp DB file, never against production data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { startServer, api, login } = require('./helpers/server');
const { buildReceiptPDF, buildInvoicePDF } = require('../server/lib/pdfgen');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const TAX = 'TAX ID: 623-715-449';

function contentStream(buf) {
  const s = buf.toString('latin1');
  const m = s.match(/stream\n([\s\S]*?)\nendstream/);
  return m ? m[1] : '';
}

const san = s => String(s || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');

test('receipt pdf: buildReceiptPDF emits CASH RECEIPT, receipt fields, TAX ID, Description block', () => {
  assert.equal(typeof buildReceiptPDF, 'function', 'buildReceiptPDF is exported from pdfgen');
  const pdf = buildReceiptPDF({
    id: '26041', date: '27/12/2026', from: 'شركة النيل', phone: '01012345678',
    email: 'a@b.com', amount: '5000', method: 'Cash', desc: 'دفعة مقدمة'
  });
  assert.ok(pdf.startsWith('%PDF'), 'valid PDF header');
  const cs = contentStream(Buffer.from(pdf, 'latin1'));
  for (const s of [
    'CASH RECEIPT', 'Receipt No: 26041', 'Date: 27/12/2026', 'Phone: 01012345678',
    'Email: a@b.com', 'Payment Method: Cash', TAX, 'Description', 'Total Amount',
    'Authorized Signature'
  ]) {
    assert.ok(cs.includes(s), 'receipt PDF draws ' + s);
  }
  assert.ok(!cs.includes('Terms & Conditions:'), 'receipt uses its own Description title');
  assert.ok(pdf.includes('NotoNaskhArabic'), 'Arabic fields embed the Arabic font');
  assert.ok(/\/F3 \d+ Tf[^\n]*<\w+> Tj/.test(cs), 'Arabic fields drawn with /F3 hex glyphs');

  // Latin-only receipt: fields are literal, formatted amount, no Arabic font.
  const plain = buildReceiptPDF({
    id: '26042', date: '27/12/2026', from: 'Acme', phone: '01012345678',
    email: 'a@b.com', amount: '5000', method: 'Cash', desc: 'Deposit'
  });
  const pcs = contentStream(Buffer.from(plain, 'latin1'));
  assert.ok(pcs.includes('Received From: Acme'), 'received-from line');
  assert.ok(pcs.includes('Deposit'), 'description drawn under its title');
  assert.ok(pcs.includes('5,000'), 'numeric amount is formatted');
  assert.ok(!plain.includes('NotoNaskhArabic'), 'Latin-only receipt embeds no Arabic font');

  // Non-numeric amount is echoed verbatim.
  const raw = buildReceiptPDF({ id: '26043', from: 'Acme', amount: 'abc' });
  assert.ok(contentStream(Buffer.from(raw, 'latin1')).includes('abc'), 'non-numeric amount echoed');
});

test('genPDF: termsTitle defaults to Terms & Conditions; receipt switches to Description', () => {
  const inv = buildInvoicePDF({ id: '1', client: 'Acme', date: '2026-12-27', _items: [] });
  const ics = contentStream(Buffer.from(inv, 'latin1'));
  assert.ok(ics.includes('Terms & Conditions:'), 'existing builders keep the default title');

  const rc = buildReceiptPDF({ id: '1', from: 'Acme', amount: '10' });
  const rcs = contentStream(Buffer.from(rc, 'latin1'));
  assert.ok(rcs.includes('Description'), 'receipt title drawn');
  assert.ok(!rcs.includes('Terms & Conditions:'), 'old title absent on receipts');
});

test('registry: docTypeOf, buildDocPDF, docPdfFilename, preview == send wiring', () => {
  const reg = require('../server/lib/doc-pdf');
  assert.equal(reg.docTypeOf(undefined), 'quotation', 'legacy rows default to quotation');
  assert.equal(reg.docTypeOf('bogus'), 'quotation', 'unknown type defaults to quotation');
  for (const t of ['quotation', 'invoice', 'receipt', 'purchase-order']) {
    assert.equal(reg.docTypeOf(t), t);
  }

  assert.equal(
    reg.docPdfFilename('invoice', { id: 'INV/1', client: 'Acme Ltd', date: '2026-12-27' }),
    san('Acme Ltd') + '_INV-' + san('INV/1') + '_20261227.pdf',
    'invoice filename mirrors the old route'
  );
  assert.equal(
    reg.docPdfFilename('quotation', { id: '1798343003188', client: 'شركة النيل', date: '2026-12-26' }),
    san('شركة النيل') + '_QUO-1798343003188_20261226.pdf',
    'quotation filename mirrors the old route'
  );
  assert.equal(
    reg.docPdfFilename('receipt', { id: '26041', from: 'Acme', date: '27/12/2026' }),
    'Acme_REC-26041_27122026.pdf',
    'receipt filename'
  );
  assert.equal(
    reg.docPdfFilename('purchase-order', { id: '9', supplier: '', date: '' }),
    'Supplier_PO-9_.pdf',
    'empty supplier/date fallbacks'
  );

  for (const [type, rec] of [
    ['quotation', { id: 'Q1', client: 'A', _items: [] }],
    ['invoice', { id: 'I1', client: 'A', _items: [] }],
    ['receipt', { id: 'R1', from: 'A', amount: '10' }],
    ['purchase-order', { id: 'P1', supplier: 'A', _items: [] }],
  ]) {
    const pdf = reg.buildDocPDF(type, rec);
    assert.ok(typeof pdf === 'string' && pdf.startsWith('%PDF'), type + ' builds a PDF');
  }

  const docPdfSrc = read('server', 'lib', 'doc-pdf.js');
  assert.ok(!/require\(['"]\.\/db['"]\)/.test(docPdfSrc), 'registry is pure (no db)');
});

test('routes: /api/pdf refactored onto the shared registry + new receipt endpoint', () => {
  const pdfRoutes = read('server', 'routes', 'pdf.js');
  assert.ok(pdfRoutes.includes("require('../lib/doc-pdf')"), 'pdf routes use the shared registry');
  assert.ok(pdfRoutes.includes("router.get('/receipt/:id'"), 'receipt PDF route exists');
  assert.ok(!pdfRoutes.includes('buildInvoicePDF('), 'invoice route no longer calls the builder directly');
  assert.ok(!pdfRoutes.includes('buildQuotationPDF('), 'quotation route no longer calls the builder directly');
  assert.ok(!pdfRoutes.includes('buildPurchaseOrderPDF('), 'PO route no longer calls the builder directly');
  assert.ok(pdfRoutes.includes('docPdfFilename('), 'routes share the filename helper');
  assert.ok(pdfRoutes.includes('buildDocPDF('), 'routes share the builder dispatcher');
  assert.ok(pdfRoutes.includes('DOCS[docTypeOf(docType)]') && pdfRoutes.includes('db.get(meta.collection'), 'lookup goes through the registry collection');
  assert.ok(pdfRoutes.includes('/dispatch-note/:id'), 'dispatch-note route untouched');
});

// ── Task 3: generalized gate route ────────────────────────────────────────

const routeSrc = read('server', 'routes', 'wa-quotation-sends.js');

test('summary: invoice / receipt / purchase order builders + dispatch', () => {
  const fn = routeSrc.slice(routeSrc.indexOf('function buildSummary'), routeSrc.indexOf('async function createPending'));
  assert.ok(fn.includes('function buildInvoiceSummary'), 'invoice summary builder in the slice');
  assert.ok(fn.includes('function buildReceiptSummary'), 'receipt summary builder in the slice');
  assert.ok(fn.includes('function buildPurchaseOrderSummary'), 'PO summary builder in the slice');
  assert.ok(fn.includes('function buildSummaryFor'), 'dispatcher in the slice');
  const sandbox = {};
  vm.runInNewContext(fn + '\nthis.buildSummary=buildSummary;this.buildInvoiceSummary=buildInvoiceSummary;this.buildReceiptSummary=buildReceiptSummary;this.buildPurchaseOrderSummary=buildPurchaseOrderSummary;this.buildSummaryFor=buildSummaryFor;', sandbox);

  const items = Array.from({ length: 12 }, (_, i) => ({ desc: 'Product ' + (i + 1), qty: 1, price: 1000 }));
  const inv = sandbox.buildInvoiceSummary({ id: 'INV-1', client: 'شركة النيل', total: 13500, _paid: 5000, _items: items });
  assert.ok(inv.startsWith('أهلاً شركة النيل 👋'), 'invoice greeting');
  assert.ok(inv.includes('فاتورة #INV-1'), 'invoice number');
  assert.ok(inv.includes('• Product 1 × 1 — 1,000 EGP'), 'first item line');
  assert.ok(!inv.includes('Product 11'), '11th item omitted');
  assert.ok(inv.includes('• و2 أصناف أخرى'), 'overflow line');
  assert.ok(inv.includes('الإجمالي: 13,500 EGP'), 'total prefers inv.total');
  assert.ok(inv.includes('المدفوع: 5,000 EGP'), 'paid line when _paid > 0');
  assert.ok(inv.includes('المتبقي: 8,500 EGP'), 'balance line when _paid > 0');
  assert.ok(inv.includes('— OPTECH IT Solutions'), 'signature');
  assert.ok(inv.includes('الرقم الضريبي: 623-715-449'), 'TAX ID');
  const invNoPaid = sandbox.buildInvoiceSummary({ id: 'INV-2', client: 'Sara', _items: [{ desc: 'X', qty: 2, price: 100 }] });
  assert.ok(!invNoPaid.includes('المدفوع'), 'no paid line without _paid');
  assert.ok(invNoPaid.includes('الإجمالي: 200 EGP'), 'total falls back to item sum');

  const rec = sandbox.buildReceiptSummary({ id: '26041', from: 'أحمد', amount: '5000', method: 'Cash', desc: 'دفعة', date: '27/12/2026' });
  assert.ok(rec.startsWith('أهلاً أحمد 👋'), 'receipt greeting');
  assert.ok(rec.includes('إيصال استلام #26041'), 'receipt number');
  assert.ok(rec.includes('المبلغ: 5,000 EGP'), 'formatted amount');
  assert.ok(rec.includes('طريقة الدفع: Cash'), 'method line');
  assert.ok(rec.includes('عن: دفعة'), 'description line');
  assert.ok(rec.includes('التاريخ: 27/12/2026'), 'date line');
  assert.ok(rec.includes('— OPTECH IT Solutions') && rec.includes('الرقم الضريبي: 623-715-449'), 'signature + TAX ID');
  const bareRec = sandbox.buildReceiptSummary({ id: '26042', from: 'Sara', amount: 'abc' });
  assert.ok(bareRec.includes('المبلغ: abc EGP'), 'non-numeric amount echoed');
  assert.ok(!bareRec.includes('طريقة الدفع') && !bareRec.includes('عن:') && !bareRec.includes('التاريخ:'), 'optional lines omitted');

  const po = sandbox.buildPurchaseOrderSummary({ id: 'PO-9', supplier: 'مورد', deliveryDate: '2027-01-05', totalCostEGP: 855, _items: [{ desc: 'شاشة', qty: 1, priceEGP: 700 }] });
  assert.ok(po.startsWith('أهلاً مورد 👋'), 'PO greeting');
  assert.ok(po.includes('أمر توريد #PO-9'), 'PO number');
  assert.ok(po.includes('• شاشة × 1 — 700 EGP'), 'PO item line');
  assert.ok(po.includes('الإجمالي: 855 EGP'), 'PO total');
  assert.ok(po.includes('تاريخ التسليم: 2027-01-05'), 'delivery date');
  assert.ok(po.includes('الرقم الضريبي: 623-715-449'), 'PO TAX ID');
  const poSum = sandbox.buildPurchaseOrderSummary({ id: 'PO-10', supplier: 'S', _items: [{ desc: 'A', qty: 2, priceEGP: 50 }] });
  assert.ok(poSum.includes('الإجمالي: 100 EGP'), 'PO total falls back to item sum');
  assert.ok(!poSum.includes('تاريخ التسليم'), 'no delivery line when unset');

  const q = { id: 'Q1', client: 'Ahmed', validUntil: '2027-01-10', total: 500, _items: [{ desc: 'P', qty: 1, price: 500 }] };
  assert.equal(sandbox.buildSummaryFor('quotation', q), sandbox.buildSummary(q), 'quotation dispatch unchanged');
  assert.equal(sandbox.buildSummaryFor('bogus', q), sandbox.buildSummary(q), 'unknown type falls back to quotation');
});

test('gate source: docType, registry PDF send, legacy _present default, SSE docType', () => {
  assert.ok(routeSrc.includes("require('../lib/doc-pdf')"), 'gate uses the shared registry');
  assert.ok(!routeSrc.includes('buildQuotationPDF('), 'gate no longer calls the quotation builder directly');
  assert.ok(!routeSrc.includes('function _pdfFilename'), 'old filename helper removed');
  assert.match(routeSrc, /const \{ DOCS, docTypeOf, buildDocPDF, docPdfFilename \} = require\('\.\.\/lib\/doc-pdf'\)/);
  assert.ok(routeSrc.includes('buildDocPDF(type, rec)'), 'send uses the shared builder');
  assert.ok(routeSrc.includes('docPdfFilename(type, rec)'), 'send uses the shared filename');
  assert.ok(routeSrc.includes('docTypeOf(body.docType)'), 'input docType defaulted');
  assert.ok(routeSrc.includes('body.quotationId || body.docId'), 'docId accepted as an alias');
  assert.ok(routeSrc.includes("rec.supplierPhone"), 'PO phone falls back to supplierPhone');
  assert.ok(routeSrc.includes('docType: docTypeOf(s.docType)'), 'SSE payload carries docType');
  assert.ok(routeSrc.includes('quotationSend: {'), 'SSE keeps the quotationSend key');
  assert.ok(routeSrc.includes('waLocal.emitChat({'), 'SSE via emitChat');

  const presentFn = routeSrc.slice(routeSrc.indexOf('function _present'), routeSrc.indexOf('function _fail'));
  assert.ok(presentFn.length > 0, '_present defined before _fail');
  const { docTypeOf } = require('../server/lib/doc-pdf');
  const sandbox = { docTypeOf };
  vm.runInNewContext(presentFn + '\nthis._present=_present;', sandbox);
  const legacy = sandbox._present({ id: 'my5azq00_7cw9', status: 'pending', quotationId: '1798343003188', sendType: 'text' });
  assert.equal(legacy.docType, 'quotation', 'legacy row defaults to quotation on read');
  assert.equal(legacy.id, 'my5azq00_7cw9', 'row otherwise untouched');
  assert.equal(sandbox._present({ docType: 'invoice' }).docType, 'invoice');
});

test('integration: gate handles invoice / receipt / purchase order + legacy defaults', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const seed = async (col, rows) => {
      const r = await api(srv.baseUrl, 'POST', '/api/db/' + col, { token: tok, body: rows });
      assert.equal(r.status, 200, 'seed ' + col + ': ' + JSON.stringify(r.data));
    };
    await seed('invoices', [{ id: 'INV-1', client: 'شركة النيل', phone: '01012345678', total: 20000, _items: [{ desc: 'شاشة', qty: 1, price: 20000 }], _paid: 5000 }]);
    await seed('receipts', [{ id: '26041', from: 'أحمد', phone: '01098765432', amount: '5000', method: 'Cash', date: '27/12/2026' }]);
    await seed('purchase_orders', [{ id: 'PO-1', supplier: 'مورد', supplierPhone: '01055555555', totalCostEGP: 855, _items: [{ desc: 'شاشة', qty: 1, priceEGP: 700 }] }]);
    await seed('quotations', [{ id: 'INV-1', client: 'عرض', phone: '01000000001', _items: [] }]);

    const inv = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'invoice', docId: 'INV-1' } });
    assert.equal(inv.status, 200, 'invoice queued: ' + JSON.stringify(inv.data));
    assert.equal(inv.data.send.docType, 'invoice');
    assert.equal(inv.data.send.quotationId, 'INV-1', 'legacy id field reused');
    assert.equal(inv.data.send.customerName, 'شركة النيل');
    assert.equal(inv.data.send.jid, '201012345678@s.whatsapp.net');
    assert.ok(inv.data.send.messageText.includes('فاتورة #INV-1'), 'invoice summary');
    assert.ok(inv.data.send.messageText.includes('الرقم الضريبي: 623-715-449'), 'TAX ID in summary');

    const rc = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'receipt', quotationId: '26041', phone: '01098765432' } });
    assert.equal(rc.status, 200);
    assert.equal(rc.data.send.docType, 'receipt');
    assert.equal(rc.data.send.customerName, 'أحمد');
    assert.ok(rc.data.send.messageText.includes('إيصال استلام #26041'));
    assert.ok(rc.data.send.messageText.includes('المبلغ: 5,000 EGP'));

    const po = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'purchase-order', quotationId: 'PO-1' } });
    assert.equal(po.status, 200);
    assert.equal(po.data.send.jid, '201055555555@s.whatsapp.net', 'phone from supplierPhone');
    assert.equal(po.data.send.customerName, 'مورد');
    assert.ok(po.data.send.messageText.includes('أمر توريد #PO-1'));

    // Unknown docType falls back to quotation (quotation with the same id exists).
    const bogus = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'bogus', quotationId: 'INV-1' } });
    assert.equal(bogus.status, 200, 'unknown docType treated as quotation');
    assert.equal(bogus.data.send.docType, 'quotation');
    assert.ok(bogus.data.send.messageText.includes('عرض السعر #INV-1'));

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(list.data.pending.length, 4);
    for (const row of list.data.pending) assert.ok(row.docType, 'GET rows carry docType: ' + row.id);

    // Missing doc → 404; phone-less doc → 400.
    const missing = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'receipt', quotationId: 'NOPE' } });
    assert.equal(missing.status, 404);
    assert.equal(missing.data.code, 'NOT_FOUND');
    assert.match(missing.data.error, /not found/i);
    await seed('receipts', [{ id: '26099', from: 'بلا هاتف', amount: '10' }]);
    const noPhone = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'receipt', quotationId: '26099' } });
    assert.equal(noPhone.status, 400);
    assert.equal(noPhone.data.code, 'NO_PHONE');

    // Duplicate guard keyed on (docType, quotationId, sendType).
    const dup = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'invoice', docId: 'INV-1' } });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'DUPLICATE');
    assert.match(dup.data.error, /already waiting for approval/i);
    const pdf = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends', { token: tok, body: { docType: 'invoice', docId: 'INV-1', sendType: 'pdf' } });
    assert.equal(pdf.status, 200, 'a different sendType is allowed');
    assert.equal(pdf.data.send.sendType, 'pdf');

    // Approve a PDF row while offline → approved + sent:false; retry stays false.
    const ap = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + pdf.data.send.id + '/approve', { token: tok, body: {} });
    assert.equal(ap.status, 200);
    assert.equal(ap.data.send.status, 'approved');
    assert.equal(ap.data.send.sent, false, 'offline send reported as failed');
    assert.equal(ap.data.send.docType, 'invoice');
    const retry = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + pdf.data.send.id + '/retry', { token: tok, body: {} });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.sent, false);
    const pendingRetry = await api(srv.baseUrl, 'POST', '/api/wa-quotation-sends/' + inv.data.send.id + '/retry', { token: tok, body: {} });
    assert.equal(pendingRetry.status, 409, 'pending rows are not retryable');
  } finally { await srv.stop(); }
});

// ── Task 4: AI agent chains add_invoice / add_receipt + prompt honesty ────

test('agent source: add_invoice / add_receipt chains reuse the one queue gate + prompt honesty', () => {
  const agentSrc = read('server', 'routes', 'ai-agent.js');
  const waAiSrc = read('server', 'lib', 'wa-ai.js');

  const invCase = agentSrc.slice(agentSrc.indexOf("case 'add_invoice'"), agentSrc.indexOf("case 'add_quotation'"));
  assert.ok(invCase.length > 0, 'add_invoice case found');
  assert.match(invCase, /ctx && ctx\.jid/, 'chain only for chat-driven invoices');
  assert.match(invCase, /createPending\(/, 'reuses the one queue gate');
  assert.match(invCase, /docType: 'invoice'/, 'queues an invoice send');
  assert.match(invCase, /quotationSend/, 'pending row returned to the caller');
  assert.match(invCase, /try \{[\s\S]*catch/, 'queue failure never blocks the save');

  const recCase = agentSrc.slice(agentSrc.indexOf("case 'add_receipt'"), agentSrc.indexOf("case 'add_activity'"));
  assert.ok(recCase.length > 0, 'add_receipt case found');
  assert.match(recCase, /ctx && ctx\.jid/, 'chain only for chat-driven receipts');
  assert.match(recCase, /createPending\(/, 'reuses the one queue gate');
  assert.match(recCase, /docType: 'receipt'/, 'queues a receipt send');
  assert.match(recCase, /quotationSend/, 'pending row returned to the caller');
  assert.match(recCase, /try \{[\s\S]*catch/, 'queue failure never blocks the save');

  assert.ok(waAiSrc.includes('الفاتورة جاهزة — هنبعتهالك حالاً بعد موافقة الإدارة 👍'), 'invoice holding wording');
  assert.ok(waAiSrc.includes('الإيصال جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍'), 'receipt holding wording');
  assert.ok(waAiSrc.includes('NEVER tell the customer the invoice or receipt was already sent'), 'never claim already sent');
  assert.ok(waAiSrc.includes('DOCUMENTS:'), 'documents prompt line exists');
  assert.ok(waAiSrc.includes('عرض السعر جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍'), 'quotation wording untouched');

  const tool = agentSrc.slice(agentSrc.indexOf("case 'propose_quotation_send'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(!tool.includes('sendText') && !tool.includes('sendDocument'), 'the resend tool never sends');
});

test('integration: agent add_invoice / add_receipt with jid queue pending sends', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const jid = '201012345678@s.whatsapp.net';

    const inv = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_invoice', jid, params: { client: 'عميل فاتورة', phone: '01012345678', items: [{ desc: 'شاشة', qty: 1, price: 5000 }] } }
    });
    assert.equal(inv.data.ok, true, 'invoice saved: ' + JSON.stringify(inv.data));
    assert.ok(inv.data.data && inv.data.data.id, 'record returned');
    assert.ok(inv.data.quotationSend && inv.data.quotationSend.id, 'pending send returned with the save');
    assert.equal(inv.data.quotationSend.docType, 'invoice');
    assert.equal(inv.data.quotationSend.quotationId, inv.data.data.id);
    assert.equal(inv.data.quotationSend.jid, jid, 'the open chat jid is the recipient');
    assert.ok(inv.data.quotationSend.messageText.includes('فاتورة #'), 'invoice summary pre-built');

    const rc = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_receipt', jid, params: { from: 'عميل إيصال', phone: '01098765432', amount: '5000' } }
    });
    assert.equal(rc.data.ok, true, 'receipt saved: ' + JSON.stringify(rc.data));
    assert.ok(rc.data.quotationSend && rc.data.quotationSend.id, 'pending send returned with the save');
    assert.equal(rc.data.quotationSend.docType, 'receipt');
    assert.ok(rc.data.quotationSend.messageText.includes('إيصال استلام #'));

    const list = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(list.data.pending.length, 2, 'invoice + receipt queued');
    assert.deepEqual(list.data.pending.map(r => r.docType).sort(), ['invoice', 'receipt']);

    // Without a chat jid nothing is queued (manual entry points queue instead).
    const noJid = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok,
      body: { tool: 'add_invoice', params: { client: 'بلا شات', phone: '01011111111', items: [{ desc: 'شاشة', qty: 1, price: 100 }] } }
    });
    assert.equal(noJid.data.ok, true);
    assert.ok(!noJid.data.quotationSend, 'no pending row without a chat');
    const after = await api(srv.baseUrl, 'GET', '/api/wa-quotation-sends', { token: tok });
    assert.equal(after.data.pending.length, 2, 'pending list unchanged');
  } finally { await srv.stop(); }
});

// ── Task 5: Document sends card + Review PDF overlay + i18n ──────────────

const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const i18nSrc = read('public', 'js', 'i18n.js');

test('frontend: Document sends card — doc-type chip, Review PDF only for pdf rows, overlay fetches with header', () => {
  assert.ok(waSrc.includes("__('Document sends')"), 'card retitled Document sends');
  assert.ok(waSrc.includes("__('Quotations, invoices, receipts and purchase orders waiting for your approval before they reach the customer')"), 'subtitle covers all four types');
  assert.ok(waSrc.includes("__('No pending document sends')"), 'empty pending copy');
  assert.ok(waSrc.includes("__('No recent document sends')"), 'empty recent copy');
  assert.ok(waSrc.includes('id="wa-qs-card"'), 'card id unchanged');
  assert.match(waSrc, /(async )?function _waQsDocChip\(/, '_waQsDocChip defined');
  const chip = waSrc.slice(waSrc.indexOf('function _waQsDocChip'), waSrc.indexOf('function _waQsTypeChip'));
  for (const t of ["__('Quotation')", "__('Invoice')", "__('Receipt')", "__('Purchase order')"]) {
    assert.ok(chip.includes(t), 'doc chip label ' + t);
  }

  const pendingRow = waSrc.slice(waSrc.indexOf('function _waQsPendingRow'), waSrc.indexOf('function _waQsDecidedRow'));
  assert.ok(pendingRow.indexOf('_waQsDocChip(') > -1 && pendingRow.indexOf('_waQsDocChip(') < pendingRow.indexOf('_waQsTypeChip('), 'doc-type chip before the Text/PDF chip');
  assert.ok(pendingRow.includes("s.sendType === 'pdf'"), 'Review PDF only for pdf rows');
  assert.ok(pendingRow.includes('waQsReviewPDF('), 'Review PDF action wired');
  assert.ok(pendingRow.includes("__('Review PDF')"), 'Review PDF label');
  const decidedRow = waSrc.slice(waSrc.indexOf('function _waQsDecidedRow'), waSrc.indexOf('function waQsRender'));
  assert.ok(decidedRow.includes('_waQsDocChip('), 'decided rows carry the doc-type chip too');

  const review = waSrc.slice(waSrc.indexOf('async function waQsReviewPDF'), waSrc.indexOf('function waQsPdfClose'));
  assert.ok(review.length > 0, 'waQsReviewPDF defined');
  assert.ok(review.includes('x-auth-token'), 'token sent in the header');
  assert.ok(review.includes('/api/pdf/'), 'hits the shared PDF route');
  assert.ok(review.includes('encodeURIComponent(docId)'), 'doc id encoded');
  assert.ok(review.includes('createObjectURL'), 'blob object URL');
  assert.ok(review.includes('wa-qs-pdf-overlay'), 'overlay id');
  assert.ok(review.includes('<iframe'), 'iframe preview');
  assert.ok(review.includes("__('Open in new tab')"), 'open-in-new-tab action');
  assert.ok(review.includes("__('PDF preview')"), 'preview title');
  assert.ok(review.includes("__('Document not found — it may have been deleted')"), '404 message');
  assert.ok(review.includes("__('Failed to load the PDF')"), 'generic failure message');
  assert.ok(!/token=/.test(review), 'token never placed in a URL');

  const close = waSrc.slice(waSrc.indexOf('function waQsPdfClose'), waSrc.indexOf('function waQsPdfClose') + 600);
  assert.ok(close.includes('revokeObjectURL'), 'blob URL revoked');
  assert.ok(close.includes('wa-qs-pdf-overlay'), 'overlay removed');

  assert.ok(!/\bsetInterval\s*\(/.test(waSrc), 'SSE only — no polling');
  assert.match(waSrc, /if \(d && d\.quotationSend\) \{ _waQsEvent\(d\.quotationSend\); return; \}/, 'SSE branch kept');

  for (const oldKey of [
    'Quotation send queued for owner approval',
    'Quotation send approved',
    'Could not update the quotation send',
    'No pending quotation sends'
  ]) {
    assert.ok(!waSrc.includes(oldKey), 'old copy no longer referenced: ' + oldKey);
  }
});

test('i18n: every new document-send string is translated to Arabic', () => {
  const keys = [
    'Document sends',
    'Quotations, invoices, receipts and purchase orders waiting for your approval before they reach the customer',
    'No pending document sends',
    'No recent document sends',
    'Purchase order',
    'Review PDF',
    'PDF preview',
    'Open in new tab',
    'Document not found — it may have been deleted',
    'Failed to load the PDF',
    'Document send queued for owner approval',
    'This document send is already waiting for approval',
    'Could not queue the document send',
    'Document send approved',
    'Document send rejected',
    'Document send updated',
    'Could not update the document send'
  ];
  for (const k of keys) {
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = i18nSrc.match(new RegExp('"' + esc + '":\\s*"([^"]+)"'));
    assert.ok(m, 'key present: ' + k);
    assert.notEqual(m[1], k, 'translated: ' + k);
  }
  for (const k of [
    'Quotation', 'Invoice', 'Receipt', 'Text', 'PDF', 'Send PDF via WhatsApp', 'Approve', 'Edit', 'Reject',
    'Message preview', 'Hide message', 'Retry sending', 'Open chat', 'Pending', 'Recent', 'Sent', 'Not sent',
    'Rejected', 'Save', 'Cancel', 'Close', 'Confirm reject', 'Reject reason (optional)', 'Client phone number',
    'Failed to send to the customer', 'Send to Customer', 'WA PDF', 'Send WhatsApp'
  ]) {
    assert.ok(i18nSrc.includes('"' + k + '":'), 'reused key exists: ' + k);
  }
});

// ── Task 6: every manual entry point queues via docProposeSend ───────────

const docMainSrc = read('public', 'js', 'main.js');
const docQSrc = read('public', 'js', 'modules', 'quotations.js');
const docRecSrc = read('public', 'js', 'modules', 'receipts.js');
const docPoSrc = read('public', 'js', 'modules', 'purchase_orders.js');

test('frontend: docProposeSend is the one queue helper; no document table sends directly', () => {
  assert.match(docMainSrc, /async function docProposeSend\(docType, id, sendType\)/, 'global queue helper defined');
  const helper = docMainSrc.slice(docMainSrc.indexOf('async function docProposeSend('), docMainSrc.indexOf('// Open the print template'));
  assert.ok(helper.length > 0, 'helper slice found');
  assert.ok(helper.indexOf('async function docProposeSend(') === 0, 'slice starts at the helper');
  assert.ok(helper.includes('/api/wa-quotation-sends'), 'posts to the gate');
  assert.ok(helper.includes("No phone number for this client — add it first"), 'phone guard');
  assert.ok(helper.includes('supplierPhone'), 'PO phone fallback');
  assert.ok(helper.includes('DUPLICATE'), 'duplicate handling');
  assert.ok(helper.includes("__('This document send is already waiting for approval')"), 'duplicate copy');
  assert.ok(helper.includes("__('Document send queued for owner approval')"), 'queued toast');
  assert.ok(helper.includes("__('Could not queue the document send')"), 'failure toast');
  assert.ok(helper.includes('waQsLoad()'), 'card reloads after queueing');
  assert.ok(helper.includes('docType:kind'), 'docType sent');
  assert.ok(helper.includes("COLL={quotation:'quotations',invoice:'invoices',receipt:'receipts','purchase-order':'purchase_orders'}"), 'collection map');

  // Invoice rows queue instead of sending directly; the shared CRM senders survive.
  assert.ok(docMainSrc.includes("docProposeSend('invoice','${inv.id}','text')"), 'invoice text button queues');
  assert.ok(docMainSrc.includes("docProposeSend('invoice','${inv.id}','pdf')"), 'invoice PDF button queues');
  assert.ok(!docMainSrc.includes("sendWhatsApp('${esc(inv.phone||'')}','Invoice'"), 'invoice rows never send directly');
  assert.ok(!docMainSrc.includes("sendWhatsAppPDF('${esc(inv.phone||'')}','Invoice'"), 'invoice PDF rows never send directly');
  assert.match(docMainSrc, /function sendWhatsApp\(/, 'shared sender still exists');
  assert.match(docMainSrc, /async function sendWhatsAppPDF\(/, 'shared PDF sender still exists');

  // Receipt rows carry both queue buttons before Delete.
  assert.ok(docMainSrc.includes("docProposeSend('receipt','${rec.id}','text')"), 'receipt text button queues');
  assert.ok(docMainSrc.includes("docProposeSend('receipt','${rec.id}','pdf')"), 'receipt PDF button queues');

  // Purchase order rows queue instead of sending directly.
  assert.ok(docPoSrc.includes("docProposeSend('purchase-order','${p.id}','text')"), 'PO text button queues');
  assert.ok(docPoSrc.includes("docProposeSend('purchase-order','${p.id}','pdf')"), 'PO PDF button queues');
  assert.ok(!docPoSrc.includes("sendWhatsApp('${esc(p.supplierPhone||'')}','PO'"), 'PO rows never send directly');
  assert.ok(!docPoSrc.includes("sendWhatsAppPDF('${esc(p.supplierPhone||'')}','PO'"), 'PO PDF rows never send directly');

  // Receipt modal: save then queue, modal stays open on the saved record.
  assert.ok(docRecSrc.includes('recSendWhatsApp(this)'), 'receipt modal text button');
  assert.ok(docRecSrc.includes('recSendWhatsAppPDF(this)'), 'receipt modal PDF button');
  assert.match(docRecSrc, /async function _recSaveThenSend\(btn, sendType\)/, 'shared save+queue helper');
  assert.match(docRecSrc, /function recSendWhatsApp\(btn\)\{ return _recSaveThenSend\(btn,'text'\); \}/, 'text entry point');
  assert.match(docRecSrc, /function recSendWhatsAppPDF\(btn\)\{ return _recSaveThenSend\(btn,'pdf'\); \}/, 'pdf entry point');
  const recSave = docRecSrc.slice(docRecSrc.indexOf('async function _recSaveThenSend'), docRecSrc.indexOf('function recSendWhatsApp'));
  assert.ok(recSave.indexOf('_pushReceipt(') < recSave.indexOf("docProposeSend('receipt'"), 'saves before queueing');
  assert.ok(recSave.includes('_recSaveThenSend._busy'), 'reentrancy guard');
  assert.ok(recSave.includes('finally'), 'busy released in finally');

  // Quotations: qProposeSend delegates; modal + done sheet reach the PDF path.
  const qHelper = docQSrc.slice(docQSrc.indexOf('async function qProposeSend('), docQSrc.indexOf('// ═══ Send the quotation to the client on WhatsApp ═══'));
  assert.match(qHelper, /docProposeSend\('quotation'/, 'qProposeSend delegates to the shared helper');
  assert.ok(docQSrc.includes('qSendWhatsAppPDF(this)'), 'quotation modal PDF button');
  const qPdf = docQSrc.slice(docQSrc.indexOf('async function qSendWhatsAppPDF('), docQSrc.indexOf('// ═══ MOBILE STEPPER WIZARD'));
  assert.ok(qPdf.length > 0, 'qSendWhatsAppPDF defined');
  assert.match(qPdf, /qProposeSend\(rec\.id,'pdf'\)/, 'modal PDF queues after saving');
  assert.ok(qPdf.includes('qSendWhatsAppPDF._busy'), 'modal PDF is reentrancy-guarded');
  assert.ok(docQSrc.includes('qDoneWhatsAppPDF()'), 'done sheet PDF button');
  const qDonePdf = docQSrc.slice(docQSrc.indexOf('function qDoneWhatsAppPDF()'), docQSrc.indexOf('function qDonePDF()'));
  assert.ok(qDonePdf.length > 0, 'qDoneWhatsAppPDF defined');
  assert.ok(qDonePdf.indexOf('qCloseDoneSheet()') < qDonePdf.indexOf("qProposeSend(qDoneId,'pdf')"), 'done sheet closes before queueing');
});

// ── Task 7: cache pins ───────────────────────────────────────────────────

test('pins: six scripts → 20261227a; style.css stays 20261221a; invoices.js stays 20261226a', () => {
  const html = read('public', 'index.html');
  for (const s of [
    'js/i18n.js?v=20261227a',
    'js/main.js?v=20261227a',
    'js/modules/quotations.js?v=20261227a',
    'js/modules/receipts.js?v=20261227a',
    'js/modules/purchase_orders.js?v=20261227a',
    'js/modules/whatsapp.js?v=20261227a'
  ]) {
    assert.ok(html.includes(s), 'index.html pins ' + s);
  }
  assert.ok(html.includes('css/style.css?v=20261221a'), 'style.css pin untouched');
  assert.ok(html.includes('js/modules/invoices.js?v=20261226a'), 'invoices.js pin untouched');
  assert.ok(!html.includes('20261226b'), 'no stale 20261226b pin left in index.html');

  const qr = read('tests', 'wa-quick-replies.test.js');
  assert.ok(qr.includes('modules\\/whatsapp\\.js\\?v=20261227a'), 'quick-replies whatsapp pin loop moved');
  assert.ok(qr.includes('js\\/i18n\\.js\\?v=20261227a'), 'quick-replies i18n pin loop moved');
  const ap = read('tests', 'wa-appointments.test.js');
  assert.ok(ap.includes('modules\\/whatsapp\\.js\\?v=20261227a'), 'appointments whatsapp pin loop moved');
  assert.ok(ap.includes('js\\/i18n\\.js\\?v=20261227a'), 'appointments i18n pin loop moved');
});
