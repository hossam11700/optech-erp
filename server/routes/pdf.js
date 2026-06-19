const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');
const { buildInvoicePDF, buildQuotationPDF } = require('../lib/pdfgen');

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

module.exports = router;
