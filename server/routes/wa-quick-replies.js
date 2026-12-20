'use strict';
// WhatsApp quick replies (Phase 2) — local saved replies the owner
// manages in the WhatsApp section and drops into a chat by typing "/".
// Stored in the existing whatsapp_quick_replies collection; no schema
// or migration is involved.
const express = require('express');
const router = express.Router();
const { requireAuth, requireModule } = require('../middleware/requireAuth');
const db = require('../lib/db');

router.use(requireAuth);
const requireWa = requireModule('whatsapp');

const COLLECTION = 'whatsapp_quick_replies';
const MAX_SHORTCUT = 30;
const MAX_TEXT = 2000;
const MAX_CATEGORY = 40;

function _list() {
  const col = db.collection(COLLECTION);
  return Array.isArray(col) ? col.slice() : [];
}

function _sorted(list) {
  return list.slice().sort((a, b) =>
    String((a && a.shortcut) || '').toLowerCase().localeCompare(String((b && b.shortcut) || '').toLowerCase()));
}

function _escError(res, e) {
  const status = e && e.code === 'NOT_FOUND' ? 404 : 400;
  res.status(status).json({ ok: false, error: e.message });
}

function _fail(message, code) {
  const e = new Error(message);
  if (code) e.code = code;
  throw e;
}

// Validates { shortcut, text, category } against the existing rows.
function _validate(body, list, selfId) {
  const b = body || {};
  const shortcut = String(b.shortcut || '').trim();
  const text = String(b.text || '').trim();
  const category = String(b.category || '').trim();
  if (!shortcut) _fail('shortcut is required');
  if (shortcut[0] !== '/') _fail('shortcut must start with /');
  if (shortcut.length < 2 || shortcut.length > MAX_SHORTCUT) _fail('shortcut must be 2-30 characters');
  if (/\s/.test(shortcut)) _fail('shortcut cannot contain spaces');
  const dup = list.some((r) => r && String(r.id) !== String(selfId) &&
    String(r.shortcut || '').toLowerCase() === shortcut.toLowerCase());
  if (dup) _fail('shortcut already exists');
  if (!text) _fail('reply text is required');
  if (text.length > MAX_TEXT) _fail('reply text is too long');
  if (category.length > MAX_CATEGORY) _fail('category is too long');
  return { shortcut, text, category };
}

router.get('/', (req, res) => {
  res.json({ ok: true, replies: _sorted(_list()) });
});

router.post('/', requireWa, async (req, res) => {
  try {
    const list = _list();
    const clean = _validate(req.body, list, null);
    const now = Date.now();
    const reply = {
      id: 'qr_' + now + '_' + Math.random().toString(36).slice(2, 9),
      shortcut: clean.shortcut,
      text: clean.text,
      category: clean.category,
      created: now,
      updatedAt: now
    };
    list.push(reply);
    await db.setCollection(COLLECTION, list);
    res.status(201).json({ ok: true, reply });
  } catch (e) { _escError(res, e); }
});

router.put('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('reply not found', 'NOT_FOUND');
    const clean = _validate(req.body, list, req.params.id);
    const next = { ...list[idx], ...clean, updatedAt: Date.now() };
    list[idx] = next;
    await db.setCollection(COLLECTION, list);
    res.json({ ok: true, reply: next });
  } catch (e) { _escError(res, e); }
});

router.delete('/:id', requireWa, async (req, res) => {
  try {
    const list = _list();
    const idx = list.findIndex((r) => r && String(r.id) === String(req.params.id));
    if (idx === -1) _fail('reply not found', 'NOT_FOUND');
    list.splice(idx, 1);
    await db.setCollection(COLLECTION, list);
    res.json({ ok: true });
  } catch (e) { _escError(res, e); }
});

module.exports = router;
