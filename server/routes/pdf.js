const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');
const { buildDispatchNotePDF } = require('../lib/pdfgen');
const { DOCS, docTypeOf, buildDocPDF, docPdfFilename } = require('../lib/doc-pdf');

const router = Router();

// Shared handler for the four customer/supplier documents. Keeps the explicit
// routes below (stable 404 messages + log types) while the builder + filename
// come from the shared registry, so preview and WhatsApp send can never drift.
function _sendDocPDF(req, res, docType, notFoundMsg, logType) {
  try {
    const meta = DOCS[docTypeOf(docType)];
    const rec = db.get(meta.collection, req.params.id);
    if (!rec) return res.status(404).json({ error: notFoundMsg });
    const pdfBuffer = buildDocPDF(docType, rec);
    const filename = docPdfFilename(docType, rec);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(pdfBuffer, 'utf8'));
    logger.info('pdf.download', { type: logType, id: req.params.id, filename });
  } catch (e) {
    logger.error('pdf.download.error', e.message);
    res.status(500).json({ error: e.message });
  }
}

router.get('/invoice/:id', requireAuth, (req, res) =>
  _sendDocPDF(req, res, 'invoice', 'Invoice not found', 'invoice'));

router.get('/quotation/:id', requireAuth, (req, res) =>
  _sendDocPDF(req, res, 'quotation', 'Quotation not found', 'quotation'));

router.get('/receipt/:id', requireAuth, (req, res) =>
  _sendDocPDF(req, res, 'receipt', 'Receipt not found', 'receipt'));

router.get('/purchase-order/:id', requireAuth, (req, res) =>
  _sendDocPDF(req, res, 'purchase-order', 'Purchase order not found', 'purchase_order'));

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
