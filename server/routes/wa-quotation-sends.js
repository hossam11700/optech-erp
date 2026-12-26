'use strict';
// WhatsApp quotation sends (Phase 6) — no quotation reaches a customer
// until the owner approves the send. Every send entry point (modal,
// done sheet, table row text, table row PDF) and the AI agent queue a
// pending row here; Approve sends immediately (Arabic text summary or
// the quotation PDF), Edit works before the decision, Reject sends
// nothing, and a failed send stays approved + retryable.
// Own collection (wa_quotation_sends) — never in the generic /api/db
// allow-list, so an approved row can never be inserted directly.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');
const waLocal = require('../lib/wa-local');
const { buildQuotationPDF } = require('../lib/pdfgen');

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

function _normalize(v) { return String(v || '').replace(/[^0-9]/g, ''); }

function _pdfFilename(q) {
  const client = String((q && q.client) || 'Client').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
  const num = String((q && q.id) || '000').replace(/[^a-zA-Z0-9_\-]/g, '_');
  const date = String((q && q.date) || '').replace(/-/g, '').replace(/\//g, '');
  return `${client}_QUO-${num}_${date}.pdf`;
}

function _emit(s) {
  try {
    if (typeof waLocal.emitChat !== 'function') return;
    waLocal.emitChat({
      quotationSend: {
        id: s.id, status: s.status, sendType: s.sendType, quotationId: s.quotationId,
        sent: s.sent, customerName: s.customerName || ''
      }
    });
  } catch (_) { /* best effort — the card reloads on the next event */ }
}

// Decision first, send second: a dead WhatsApp connection must never
// roll the owner's decision back. Sets s.sent (true | false).
async function _send(s) {
  try {
    const q = db.collection('quotations').find((x) => x && String(x.id) === String(s.quotationId));
    if (s.sendType === 'pdf') {
      if (!q) throw new Error('quotation not found');
      const pdf = buildQuotationPDF(q);
      await waLocal.sendDocument(s.jid, { data: Buffer.from(pdf, 'utf8').toString('base64'), name: _pdfFilename(q), mime: 'application/pdf' }, s.messageText || '');
    } else {
      await waLocal.sendText(s.jid, s.messageText || '');
    }
    s.sent = true;
  } catch (_) {
    s.sent = false;
  }
}

// Single queue gate: the HTTP POST / and the AI agent (add_quotation
// chain + propose_quotation_send) all call this. Never sends.
// input: { quotationId, sendType?, jid?, phone?, messageText? }
async function createPending(input) {
  const body = input || {};
  const quotationId = String(body.quotationId || '').trim();
  const q = quotationId ? db.get('quotations', quotationId) : null;
  if (!q) _fail('quotation not found', 'NOT_FOUND');
  const sendType = body.sendType === 'pdf' ? 'pdf' : 'text';
  const phone = _normalize(body.phone || q.phone || '');
  let jid = String(body.jid || '').trim();
  if (!phone && !jid) _fail('No phone number for this client — add it first', 'NO_PHONE', 400);
  if (!jid && phone) jid = waLocal.normalizePhone(phone) + '@s.whatsapp.net';
  const list = _list();
  const dup = list.find((r) => r && String(r.quotationId) === String(quotationId) && r.sendType === sendType &&
    (r.status === 'pending' || (r.status === 'approved' && r.sent === false)));
  if (dup) _fail('This quotation send is already waiting for approval', 'DUPLICATE');
  const nowIso = new Date().toISOString();
  const record = {
    id: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    status: 'pending',
    sendType,
    quotationId: String(q.id),
    jid,
    phone: phone || String(body.phone || q.phone || ''),
    customerName: String(q.client || ''),
    messageText: String(body.messageText || '').trim() || buildSummary(q),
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
  return { ok: true, send: record };
}

router.get('/', requireWa, (req, res) => {
  const list = _list();
  res.json({ ok: true, pending: _pending(list), decided: _decided(list) });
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
    res.json({ ok: true, send: s, sent: s.sent !== false });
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
    res.json({ ok: true, send: s });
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
    res.json({ ok: true, send: s });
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
    res.json({ ok: true, send: s, sent: s.sent !== false });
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
router.createPending = createPending;
module.exports = router;
