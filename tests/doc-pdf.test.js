'use strict';
/**
 * Document PDF endpoints for purchase orders and dispatch notes
 * (/api/pdf/purchase-order/:id, /api/pdf/dispatch-note/:id), mirroring
 * the existing invoice/quotation contract: 404 on missing record,
 * application/pdf + attachment Content-Disposition on success.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;
let token;

before(async () => {
  srv = await startServer();
  const auth = await login(srv, 'admin', '1234');
  assert.equal(auth.status, 200);
  token = auth.data.token;
});
after(async () => { if (srv) await srv.stop(); });

async function seed(collection, records) {
  const r = await api(srv.baseUrl, 'POST', '/api/db/' + collection, { token, body: records });
  assert.equal(r.status, 200, 'seed ' + collection + ': ' + JSON.stringify(r.data));
}

async function fetchPDF(pathname) {
  return fetch(srv.baseUrl + pathname, { headers: { 'x-auth-token': token } });
}

test('purchase order PDF: 404 for missing record, valid PDF for existing one', async () => {
  const missing = await fetchPDF('/api/pdf/purchase-order/PO-DOES-NOT-EXIST');
  assert.equal(missing.status, 404);

  await seed('purchase_orders', [{
    id: 'PO-1002', date: '2026-09-24', supplier: 'مورد تجريبي', supplierPhone: '01000000000',
    shipTo: 'المكتب الرئيسي', deliveryDate: '2026-10-01', status: 'pending',
    shippingEGP: 50, customsEGP: 0, taxRate: 14, totalCostEGP: 855,
    _items: [{ desc: 'شاشة تفاعلية 65 بوصة', qty: 1, priceEGP: 700 }],
    _terms: ['الدفع عند التسليم']
  }]);

  const res = await fetchPDF('/api/pdf/purchase-order/PO-1002');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/pdf/);
  assert.match(res.headers.get('content-disposition') || '', /attachment; filename=".*PO-1002.*\.pdf"/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.ok(buf.length > 500, 'non-trivial PDF body');
  assert.ok(buf.subarray(0, 5).toString('ascii').startsWith('%PDF'), 'PDF magic header');
  assert.ok(buf.includes('PURCHASE ORDER'), 'document title drawn into the PDF');
});

test('dispatch note PDF: 404 for missing record, valid PDF (with Arabic) for existing one', async () => {
  const missing = await fetchPDF('/api/pdf/dispatch-note/DISP-DOES-NOT-EXIST');
  assert.equal(missing.status, 404);

  await seed('dispatch_notes', [{
    id: 'DISP-000002', date: '2026/09/28', section: 'التركيبات', manager: 'م. أحمد',
    warehouse: 'المستودع الرئيسي', destination: 'فرع المعادي', status: 'pending',
    _items: [{ code: 'SCR-65', name: 'شاشة تفاعلية', unit: 'قطعة', qty: '2', costCenter: 'تركيبات', notes: '' }],
    receivedBy: 'أمين المخزن', receivedDate: '2026-09-28', warehouseOfficer: 'محمود'
  }]);

  const res = await fetchPDF('/api/pdf/dispatch-note/DISP-000002');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/pdf/);
  assert.match(res.headers.get('content-disposition') || '', /attachment; filename="DISPATCH-DISP-000002\.pdf"/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.ok(buf.length > 1000, 'non-trivial PDF body (Arabic font embedded)');
  assert.ok(buf.subarray(0, 5).toString('ascii').startsWith('%PDF'), 'PDF magic header');
});

test('receipt PDF: 404 for missing record, valid PDF with receipt fields for existing one', async () => {
  const missing = await fetchPDF('/api/pdf/receipt/REC-DOES-NOT-EXIST');
  assert.equal(missing.status, 404);

  await seed('receipts', [{
    id: '26041', date: '27/12/2026', from: 'شركة النيل', phone: '01012345678',
    email: 'a@b.com', amount: '5000', method: 'Cash', desc: 'دفعة مقدمة'
  }]);

  const res = await fetchPDF('/api/pdf/receipt/26041');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/pdf/);
  assert.match(res.headers.get('content-disposition') || '', /attachment; filename=".*REC-26041_27122026\.pdf"/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.ok(buf.length > 1000, 'non-trivial PDF body');
  assert.ok(buf.subarray(0, 5).toString('ascii').startsWith('%PDF'), 'PDF magic header');
  assert.ok(buf.includes('CASH RECEIPT'), 'document title drawn into the PDF');
  assert.ok(buf.includes('TAX ID: 623-715-449'), 'TAX ID on receipt');
});

test('unauthenticated PDF requests are rejected', async () => {
  const res = await fetch(srv.baseUrl + '/api/pdf/purchase-order/PO-1002');
  assert.equal(res.status, 401);
});
