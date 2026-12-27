'use strict';
// WhatsApp document sends (Phase 6 gate, generalized in Phase 7) — no
// quotation, invoice, receipt or purchase order reaches a customer until
// the owner approves the send. Every send entry point (modals, done
// sheet, table rows, AI agent) queues a pending row here; Approve sends
// immediately (Arabic text summary or the document PDF), Edit works
// before the decision, Reject sends nothing, and a failed send stays
// approved + retryable.
// Own collection (wa_quotation_sends) — never in the generic /api/db
// allow-list, so an approved row can never be inserted directly.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');
const waLocal = require('../lib/wa-local');
const { DOCS, docTypeOf, buildDocPDF, docPdfFilename } = require('../lib/doc-pdf');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const COLLECTION = 'wa_quotation_sends';
const DECIDED_CAP = 20;
const EDITABLE = ['sendType', 'phone', 'jid', 'messageText'];

function _list() {
  const col = db.collection(COLLECTION);
  return Array.isArray(col) ? col.slice() : [];
}

function _pending(list) {
  return list
    .filter((s) => s && s.status === 'pending')
    .sort((a, b) => String(a.created || '').localeCompare(String(b.created || '')));
}

function _decided(list) {
  return list
    .filter((s) => s && (s.status === 'approved' || s.status === 'rejected'))
    .sort((a, b) => String(b.decidedAt || b.updated || '').localeCompare(String(a.decidedAt || a.updated || '')))
    .slice(0, DECIDED_CAP);
}

// Read-time docType default: legacy rows (and rows stored before Phase 7)
// have no docType and are treated as quotation sends. Stored rows are never
// rewritten — the live production pending row stays untouched.
function _present(s) {
  return Object.assign({}, s, { docType: docTypeOf(s && s.docType) });
}

function _fail(message, code, status) {
  const e = new Error(message);
  e.code = code;
  e.status = status || (code === 'NOT_FOUND' ? 404 : (code === 'DECIDED' || code === 'DUPLICATE') ? 409 : 400);
  throw e;
}

function _escError(res, e) {
  const status = (e && (e.status || (e.code === 'NOT_FOUND' ? 404 : e.code === 'DECIDED' || e.code === 'DUPLICATE' ? 409 : 400))) || 400;
  res.status(status).json({ ok: false, error: e.message, code: (e && e.code) || undefined });
}

function _find(list, id) {
  const s = list.find((r) => r && String(r.id) === String(id));
  if (!s) _fail('quotation send not found', 'NOT_FOUND');
  return s;
}

// Medium Arabic summary — greeting, up to 10 items (+ overflow),
// total, validity, signature, TAX ID. Deterministic for tests, and
// fully self-contained so the unit test can vm-execute the function
// slice on its own.
function buildSummary(q) {
  const qq = q || {};
  const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const maxItems = 10;
  const lines = ['أهلاً ' + (qq.client || '') + ' 👋', 'عرض السعر #' + (qq.id || '')];
  const items = (qq._items || []).filter((it) => it && String(it.desc || '').trim());
  for (const it of items.slice(0, maxItems)) {
    lines.push('• ' + it.desc + ' × ' + num(it.qty || 1) + ' — ' + num(it.price) + ' EGP');
  }
  if (items.length > maxItems) lines.push('• و' + (items.length - maxItems) + ' أصناف أخرى');
  const sum = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const total = (qq.total !== undefined && qq.total !== null && qq.total !== '') ? Number(qq.total) : sum;
  lines.push('الإجمالي: ' + num(total) + ' EGP');
  if (qq.validUntil) lines.push('العرض ساري حتى: ' + qq.validUntil);
  lines.push('— OPTECH IT Solutions');
  lines.push('الرقم الضريبي: 623-715-449');
  return lines.join('\n');
}

function buildInvoiceSummary(inv) {
  const r = inv || {};
  const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const maxItems = 10;
  const lines = ['أهلاً ' + (r.client || '') + ' 👋', 'فاتورة #' + (r.id || '')];
  const items = (r._items || []).filter((it) => it && String(it.desc || '').trim());
  for (const it of items.slice(0, maxItems)) {
    lines.push('• ' + it.desc + ' × ' + num(it.qty || 1) + ' — ' + num(it.price) + ' EGP');
  }
  if (items.length > maxItems) lines.push('• و' + (items.length - maxItems) + ' أصناف أخرى');
  const sum = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const total = (r.total !== undefined && r.total !== null && r.total !== '') ? Number(r.total) : sum;
  lines.push('الإجمالي: ' + num(total) + ' EGP');
  const paid = Number(r._paid) || 0;
  if (paid > 0) {
    lines.push('المدفوع: ' + num(paid) + ' EGP');
    lines.push('المتبقي: ' + num(total - paid) + ' EGP');
  }
  lines.push('— OPTECH IT Solutions');
  lines.push('الرقم الضريبي: 623-715-449');
  return lines.join('\n');
}

function buildReceiptSummary(rec) {
  const r = rec || {};
  const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const rawAmount = r.amount;
  const amountNum = Number(rawAmount);
  const amount = (rawAmount !== '' && rawAmount !== null && rawAmount !== undefined && Number.isFinite(amountNum))
    ? num(amountNum)
    : String(rawAmount || '');
  const lines = ['أهلاً ' + (r.from || '') + ' 👋', 'إيصال استلام #' + (r.id || '')];
  lines.push('المبلغ: ' + amount + ' EGP');
  if (r.method) lines.push('طريقة الدفع: ' + r.method);
  if (r.desc) lines.push('عن: ' + r.desc);
  if (r.date) lines.push('التاريخ: ' + r.date);
  lines.push('— OPTECH IT Solutions');
  lines.push('الرقم الضريبي: 623-715-449');
  return lines.join('\n');
}

function buildPurchaseOrderSummary(po) {
  const r = po || {};
  const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const maxItems = 10;
  const lines = ['أهلاً ' + (r.supplier || '') + ' 👋', 'أمر توريد #' + (r.id || '')];
  const items = (r._items || []).filter((it) => it && String(it.desc || '').trim());
  for (const it of items.slice(0, maxItems)) {
    lines.push('• ' + it.desc + ' × ' + num(it.qty || 1) + ' — ' + num(it.priceEGP) + ' EGP');
  }
  if (items.length > maxItems) lines.push('• و' + (items.length - maxItems) + ' أصناف أخرى');
  const sum = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.priceEGP) || 0), 0);
  const total = (r.totalCostEGP !== undefined && r.totalCostEGP !== null && r.totalCostEGP !== '') ? Number(r.totalCostEGP) : sum;
  lines.push('الإجمالي: ' + num(total) + ' EGP');
  if (r.deliveryDate) lines.push('تاريخ التسليم: ' + r.deliveryDate);
  lines.push('— OPTECH IT Solutions');
  lines.push('الرقم الضريبي: 623-715-449');
  return lines.join('\n');
}

function buildSummaryFor(docType, rec) {
  if (docType === 'invoice') return buildInvoiceSummary(rec);
  if (docType === 'receipt') return buildReceiptSummary(rec);
  if (docType === 'purchase-order') return buildPurchaseOrderSummary(rec);
  return buildSummary(rec);
}

function _normalize(v) { return String(v || '').replace(/[^0-9]/g, ''); }

function _emit(s) {
  try {
    if (typeof waLocal.emitChat !== 'function') return;
    waLocal.emitChat({
      quotationSend: {
        id: s.id, status: s.status, docType: docTypeOf(s.docType), sendType: s.sendType,
        quotationId: s.quotationId, sent: s.sent, customerName: s.customerName || ''
      }
    });
  } catch (_) { /* best effort — the card reloads on the next event */ }
}

// Decision first, send second: a dead WhatsApp connection must never
// roll the owner's decision back. Sets s.sent (true | false).
async function _send(s) {
  try {
    const type = docTypeOf(s.docType);
    const rec = db.get(DOCS[type].collection, s.quotationId);
    if (s.sendType === 'pdf') {
      if (!rec) throw new Error(type + ' not found');
      const pdf = buildDocPDF(type, rec);
      await waLocal.sendDocument(s.jid, { data: Buffer.from(pdf, 'utf8').toString('base64'), name: docPdfFilename(type, rec), mime: 'application/pdf' }, s.messageText || '');
    } else {
      await waLocal.sendText(s.jid, s.messageText || '');
    }
    s.sent = true;
  } catch (_) {
    s.sent = false;
  }
}

// Single queue gate: the HTTP POST / and the AI agent (add_quotation /
// add_invoice / add_receipt chains + propose_quotation_send) all call
// this. Never sends.
// input: { docType?, quotationId | docId, sendType?, jid?, phone?, messageText? }
async function createPending(input) {
  const body = input || {};
  const docType = docTypeOf(body.docType);
  const docId = String(body.quotationId || body.docId || '').trim();
  const rec = docId ? db.get(DOCS[docType].collection, docId) : null;
  if (!rec) _fail(docType + ' not found', 'NOT_FOUND');
  const sendType = body.sendType === 'pdf' ? 'pdf' : 'text';
  const rawPhone = body.phone || rec.phone || rec.supplierPhone || '';
  const phone = _normalize(rawPhone);
  let jid = String(body.jid || '').trim();
  if (!phone && !jid) _fail('No phone number for this client — add it first', 'NO_PHONE', 400);
  if (!jid && phone) jid = waLocal.normalizePhone(phone) + '@s.whatsapp.net';
  const list = _list();
  const dup = list.find((r) => r && docTypeOf(r.docType) === docType && String(r.quotationId) === String(docId) && r.sendType === sendType &&
    (r.status === 'pending' || (r.status === 'approved' && r.sent === false)));
  if (dup) _fail('This document send is already waiting for approval', 'DUPLICATE');
  const nowIso = new Date().toISOString();
  const record = {
    id: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    status: 'pending',
    docType,
    sendType,
    quotationId: String(rec.id),
    jid,
    phone: phone || String(rawPhone || ''),
    customerName: String(rec.client || rec.from || rec.supplier || ''),
    messageText: String(body.messageText || '').trim() || buildSummaryFor(docType, rec),
    created: nowIso,
    updated: nowIso,
    decidedAt: '',
    decidedBy: '',
    sent: null,
    ownerNote: ''
  };
  list.push(record);
  await db.setCollection(COLLECTION, list);
  _emit(record);
  return { ok: true, send: _present(record) };
}

router.get('/', requireWa, (req, res) => {
  const list = _list();
  res.json({ ok: true, pending: _pending(list).map(_present), decided: _decided(list).map(_present) });
});

router.post('/', requireWa, async (req, res) => {
  try {
    const r = await createPending(req.body || {});
    res.json(r);
  } catch (e) { _escError(res, e); }
});

router.post('/:id/approve', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (s.status !== 'pending') _fail('quotation send already decided', 'DECIDED');
    s.status = 'approved';
    s.decidedAt = new Date().toISOString();
    s.decidedBy = (req.user && req.user.username) || '';
    s.updated = s.decidedAt;
    await db.setCollection(COLLECTION, list);   // the decision is committed first
    await _send(s);                              // best effort — sets s.sent
    await db.setCollection(COLLECTION, list);   // persist the sent flag
    _emit(s);
    res.json({ ok: true, send: _present(s), sent: s.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.post('/:id/reject', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (s.status !== 'pending') _fail('quotation send already decided', 'DECIDED');
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    s.status = 'rejected';
    s.ownerNote = note;
    s.decidedAt = new Date().toISOString();
    s.decidedBy = (req.user && req.user.username) || '';
    s.updated = s.decidedAt;
    // Reject sends NOTHING to the customer.
    await db.setCollection(COLLECTION, list);
    _emit(s);
    res.json({ ok: true, send: _present(s) });
  } catch (e) { _escError(res, e); }
});

router.put('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (s.status !== 'pending') _fail('quotation send already decided', 'DECIDED');
    const body = req.body || {};
    const next = {};
    for (const k of EDITABLE) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (next.sendType !== undefined) next.sendType = next.sendType === 'pdf' ? 'pdf' : 'text';
    if (next.phone !== undefined) next.phone = _normalize(next.phone);
    // A phone change re-derives the jid unless a jid is given explicitly.
    if (next.phone !== undefined && next.jid === undefined) {
      next.jid = next.phone ? waLocal.normalizePhone(next.phone) + '@s.whatsapp.net' : '';
    }
    if (next.jid !== undefined && !next.jid && s.phone) {
      next.jid = waLocal.normalizePhone(s.phone) + '@s.whatsapp.net';
    }
    const finalPhone = next.phone !== undefined ? next.phone : s.phone;
    const finalJid = next.jid !== undefined ? next.jid : s.jid;
    if (!finalPhone && !finalJid) _fail('No phone number for this client — add it first', 'NO_PHONE', 400);
    Object.assign(s, next); // status is deliberately NOT editable
    s.updated = new Date().toISOString();
    await db.setCollection(COLLECTION, list);
    _emit(s);
    res.json({ ok: true, send: _present(s) });
  } catch (e) { _escError(res, e); }
});

router.post('/:id/retry', requireWa, async (req, res) => {
  try {
    const list = _list();
    const s = _find(list, req.params.id);
    if (!(s.status === 'approved' && s.sent === false)) _fail('only a failed send can be retried', 'DECIDED');
    await _send(s);
    s.updated = new Date().toISOString();
    await db.setCollection(COLLECTION, list);
    _emit(s);
    res.json({ ok: true, send: _present(s), sent: s.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.delete('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('quotation send not found', 'NOT_FOUND');
    if (list[idx].status === 'approved') _fail('approved sends are history — edit before approving instead', 'DECIDED');
    const removed = list[idx];
    list.splice(idx, 1);
    await db.setCollection(COLLECTION, list);
    _emit(Object.assign({}, removed, { status: 'deleted' }));
    res.json({ ok: true });
  } catch (e) { _escError(res, e); }
});

// Shared with the AI agent so both paths use one queue gate.
router.buildSummary = buildSummary;
router.buildSummaryFor = buildSummaryFor;
router.buildInvoiceSummary = buildInvoiceSummary;
router.buildReceiptSummary = buildReceiptSummary;
router.buildPurchaseOrderSummary = buildPurchaseOrderSummary;
router.createPending = createPending;
module.exports = router;
