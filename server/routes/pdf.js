const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');
const { buildInvoicePDF, buildQuotationPDF, buildPurchaseOrderPDF, buildDispatchNotePDF } = require('../lib/pdfgen');

const router = Router();

router.get('/invoice/:id', requireAuth, (req, res) => {
  try {
    const invoice = db.get('invoices', req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
    const pdfBuffer = buildInvoicePDF(invoice);
    const client = (invoice.client || 'Client').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
    const num = (invoice.id || '000').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const date = (invoice.date || '').replace(/-/g, '').replace(/\//g, '');
    const filename = `${client}_INV-${num}_${date}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(pdfBuffer, 'utf8'));
    logger.info('pdf.download', { type: 'invoice', id: req.params.id, filename });
  } catch (e) {
    logger.error('pdf.download.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

router.get('/quotation/:id', requireAuth, (req, res) => {
  try {
    const quotation = db.get('quotations', req.params.id);
    if (!quotation) return res.status(404).json({ error: 'Quotation not found' });
    const pdfBuffer = buildQuotationPDF(quotation);
    const client = (quotation.client || 'Client').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
    const num = (quotation.id || '000').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const date = (quotation.date || '').replace(/-/g, '').replace(/\//g, '');
    const filename = `${client}_QUO-${num}_${date}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(pdfBuffer, 'utf8'));
    logger.info('pdf.download', { type: 'quotation', id: req.params.id, filename });
  } catch (e) {
    logger.error('pdf.download.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

router.get('/purchase-order/:id', requireAuth, (req, res) => {
  try {
    const po = db.get('purchase_orders', req.params.id);
    if (!po) return res.status(404).json({ error: 'Purchase order not found' });
    const pdfBuffer = buildPurchaseOrderPDF(po);
    const supplier = (po.supplier || 'Supplier').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
    const num = (po.id || '000').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const date = (po.date || '').replace(/-/g, '').replace(/\//g, '');
    const filename = `${supplier}_PO-${num}_${date}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(pdfBuffer, 'utf8'));
    logger.info('pdf.download', { type: 'purchase_order', id: req.params.id, filename });
  } catch (e) {
    logger.error('pdf.download.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

router.get('/dispatch-note/:id', requireAuth, (req, res) => {
  try {
    const note = db.get('dispatch_notes', req.params.id);
    if (!note) return res.status(404).json({ error: 'Dispatch note not found' });
    const pdfBuffer = buildDispatchNotePDF(note);
    const num = (note.id || '000').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const filename = `DISPATCH-${num}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(pdfBuffer, 'utf8'));
    logger.info('pdf.download', { type: 'dispatch_note', id: req.params.id, filename });
  } catch (e) {
    logger.error('pdf.download.error', e.message);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
