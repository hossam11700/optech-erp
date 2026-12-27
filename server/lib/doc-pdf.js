'use strict';
// Shared document-PDF registry — one source of truth for the four
// customer/supplier documents so the preview route (/api/pdf/<kind>/:id) and
// the WhatsApp approval gate always produce the exact same bytes and filename.
// Pure module: no db / route / whatsapp dependencies.
const {
  buildQuotationPDF,
  buildInvoicePDF,
  buildReceiptPDF,
  buildPurchaseOrderPDF
} = require('./pdfgen');

const DOCS = {
  quotation:        { collection: 'quotations',      build: buildQuotationPDF,     name: q => q.client,   fallback: 'Client',   prefix: 'QUO' },
  invoice:          { collection: 'invoices',        build: buildInvoicePDF,       name: i => i.client,   fallback: 'Client',   prefix: 'INV' },
  receipt:          { collection: 'receipts',        build: buildReceiptPDF,       name: r => r.from,     fallback: 'Client',   prefix: 'REC' },
  'purchase-order': { collection: 'purchase_orders', build: buildPurchaseOrderPDF, name: p => p.supplier, fallback: 'Supplier', prefix: 'PO' }
};

function docTypeOf(v) {
  return Object.prototype.hasOwnProperty.call(DOCS, v) ? v : 'quotation';
}

function buildDocPDF(docType, rec) {
  const type = docTypeOf(docType);
  return DOCS[type].build(rec);
}

const sanitize = s => String(s || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');

function docPdfFilename(docType, rec) {
  const type = docTypeOf(docType);
  const meta = DOCS[type];
  const r = rec || {};
  const name = sanitize(meta.name(r) || meta.fallback);
  const num = sanitize(r.id || '000');
  const date = String(r.date || '').replace(/-/g, '').replace(/\//g, '');
  return `${name}_${meta.prefix}-${num}_${date}.pdf`;
}

module.exports = { DOCS, docTypeOf, buildDocPDF, docPdfFilename };
