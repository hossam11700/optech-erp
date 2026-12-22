'use strict';
// WhatsApp appointments (Phase 3) — demo/visit/pickup slots the AI
// agent proposes and the owner approves, edits or rejects from the
// WhatsApp section. Own collection (wa_appointments): the activities
// log is evicted at 100 records, so appointments must not live there;
// approved rows MIRROR into activities so they show up in CRM.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');
const waLocal = require('../lib/wa-local');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const COLLECTION = 'wa_appointments';
const UPCOMING_CAP = 50;

function _list() {
  const col = db.collection(COLLECTION);
  return Array.isArray(col) ? col.slice() : [];
}

function _today() {
  return new Date().toISOString().slice(0, 10);
}

function _pending(list) {
  return list
    .filter((a) => a && a.status === 'pending')
    .sort((a, b) => String(a.created || '').localeCompare(String(b.created || '')));
}

function _upcoming(list) {
  const today = _today();
  return list
    .filter((a) => a && a.status === 'approved' && String(a.date || '') >= today)
    .sort((a, b) => (String(a.date || '') + String(a.time || '')).localeCompare(String(b.date || '') + String(b.time || '')))
    .slice(0, UPCOMING_CAP);
}

function _escError(res, e) {
  const status = e && e.code === 'NOT_FOUND' ? 404 : e && e.code === 'DECIDED' ? 409 : 400;
  res.status(status).json({ ok: false, error: e.message });
}

function _fail(message, code) {
  const e = new Error(message);
  if (code) e.code = code;
  throw e;
}

router.get('/', requireWa, (req, res) => {
  const list = _list();
  res.json({ ok: true, pending: _pending(list), upcoming: _upcoming(list) });
});

const KIND_LABEL = { demo: 'معاينة', visit: 'زيارة', pickup: 'استلام' };
const MSG_REJECT_FALLBACK = 'الموعد ده مش متاح عندنا 😔 — اختارنا وقت تاني يناسبك ونحجزهولك.';
const EDITABLE = ['date', 'time', 'address', 'workType', 'orderRef', 'items', 'branch', 'product', 'qty', 'notes'];

function _msgApprove(a) {
  return 'أكّدنا موعدك ✅ — ' + (KIND_LABEL[a.kind] || '') + ' يوم ' + a.date + ' الساعة ' + a.time + '. هنبقى متواصلين معاك.';
}

// Decision first, send second: a dead WhatsApp connection must never
// roll the owner's decision back. Sets a.sent.
async function _send(a, text) {
  try {
    await waLocal.sendText(a.jid, text);
    a.sent = true;
  } catch (_) {
    a.sent = false;
  }
}

function _emit(a) {
  try {
    if (typeof waLocal.emitChat !== 'function') return;
    waLocal.emitChat({
      appointment: { id: a.id, status: a.status, kind: a.kind, jid: a.jid, date: a.date, time: a.time, customerName: a.customerName || '' }
    });
  } catch (_) { /* best effort — the card reloads on the next event */ }
}

// Approved rows mirror into the CRM activities log (created once,
// updated on later edits) so the CRM tab shows them with no CRM change.
async function _syncActivity(a, username) {
  const acts = db.collection('activities');
  const desc = (KIND_LABEL[a.kind] || a.kind) + ' — ' + (a.customerName || a.phone || '') + ' ' + a.date + ' ' + a.time;
  let row = acts.find((r) => r && String(r.appointmentId) === String(a.id));
  if (!row) {
    row = {
      id: Date.now(),
      type: 'appointment',
      category: 'work',
      desc: desc,
      date: a.date,
      time: a.time,
      user: username || 'admin',
      done: false,
      appointmentId: a.id,
      created: new Date().toISOString()
    };
    acts.unshift(row);
    if (acts.length > 100) acts.length = 100;
    a.activityId = row.id;
  } else {
    row.desc = desc;
    row.date = a.date;
    row.time = a.time;
  }
  await db.write();
}

function _find(list, id) {
  const a = list.find((r) => r && String(r.id) === String(id));
  if (!a) _fail('appointment not found', 'NOT_FOUND');
  return a;
}

router.post('/:id/approve', requireWa, async (req, res) => {
  try {
    const list = _list();
    const a = _find(list, req.params.id);
    if (a.status !== 'pending') _fail('appointment already decided', 'DECIDED');
    a.status = 'approved';
    a.decidedAt = new Date().toISOString();
    a.decidedBy = (req.user && req.user.username) || '';
    await db.setCollection(COLLECTION, list);   // the decision is committed first
    await _syncActivity(a, a.decidedBy);        // CRM mirror
    await _send(a, _msgApprove(a));             // best effort — sets a.sent
    await db.setCollection(COLLECTION, list);   // persist the sent flag
    _emit(a);
    res.json({ ok: true, appointment: a, sent: a.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.post('/:id/reject', requireWa, async (req, res) => {
  try {
    const list = _list();
    const a = _find(list, req.params.id);
    if (a.status !== 'pending') _fail('appointment already decided', 'DECIDED');
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    a.status = 'rejected';
    a.ownerNote = note;
    a.decidedAt = new Date().toISOString();
    a.decidedBy = (req.user && req.user.username) || '';
    await db.setCollection(COLLECTION, list);
    await _send(a, note || MSG_REJECT_FALLBACK); // the owner's own words, or the neutral line
    await db.setCollection(COLLECTION, list);
    _emit(a);
    res.json({ ok: true, appointment: a, sent: a.sent !== false });
  } catch (e) { _escError(res, e); }
});

router.put('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const a = _find(list, req.params.id);
    const body = req.body || {};
    const next = {};
    for (const k of EDITABLE) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (next.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(next.date)) _fail('date must be YYYY-MM-DD');
    if (next.time !== undefined && !/^\d{2}:\d{2}$/.test(next.time)) _fail('time must be HH:MM');
    Object.assign(a, next); // status is deliberately NOT editable
    // A reminder that already went out names the OLD date — the new
    // date must earn its own (Phase 5).
    if (next.date !== undefined && a.reminderSentAt) delete a.reminderSentAt;
    a.updated = new Date().toISOString();
    if (a.status === 'approved') await _syncActivity(a, (req.user && req.user.username) || '');
    await db.setCollection(COLLECTION, list);
    _emit(a);
    res.json({ ok: true, appointment: a });
  } catch (e) { _escError(res, e); }
});

router.delete('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('appointment not found', 'NOT_FOUND');
    if (list[idx].status === 'approved') _fail('approved appointments live in CRM — edit instead of deleting', 'DECIDED');
    const removed = list[idx];
    list.splice(idx, 1);
    await db.setCollection(COLLECTION, list);
    _emit(Object.assign({}, removed, { status: 'deleted' }));
    res.json({ ok: true });
  } catch (e) { _escError(res, e); }
});

// One label map: the reminder scheduler consumes it (no duplication).
router.KIND_LABEL = KIND_LABEL;
module.exports = router;
