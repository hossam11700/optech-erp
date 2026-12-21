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

module.exports = router;
