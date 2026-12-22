'use strict';
// WhatsApp appointment reminders (Phase 5) — ping the customer the
// evening before an APPROVED appointment. Server-side scheduling only:
// the interval is .unref()'d (never holds the process open) and is
// stopped from the SIGTERM handler. The frontend "no setInterval —
// SSE only" rule is untouched: no public/ file gains a timer.
//
// Due window: local 20:00–23:59 the evening before (one fixed send
// time — not morning-of, not both). Idempotency: a sent reminder sets
// reminderSentAt; a failed send leaves it unset so the next tick
// retries — and after midnight the date condition stops matching, so
// retries end by themselves (no spam).
const SEND_AFTER_HOUR = 20;
const TICK_MS = 60000;

function _ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Local-time tomorrow — toISOString() is UTC and would drift after
// 22:00 local; setDate is DST-safe where +86400000 ms is not.
function _tomorrow(now) {
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  return _ymd(t);
}

function _msg(a, labels) {
  const label = labels[a.kind] || a.kind;
  const addr = String(a.address || '').trim();
  return 'تذكير بموعدك غداً ✅ — ' + label + ' يوم ' + a.date + ' الساعة ' + a.time + (addr ? ' — ' + addr : '') + '. ننتظرك!';
}

function createReminders(deps) {
  const d = deps || {};
  const store = d.db || require('./db');
  const local = d.waLocal || require('./wa-local');
  // One label map — the route owns it (router.KIND_LABEL); until Task 2
  // exports it, fall back to the raw kind (guarded, never throws).
  const labels = require('../routes/wa-appointments').KIND_LABEL || {};
  let timer = null;
  let busy = false;

  async function checkDue(now) {
    const at = now || new Date();
    if (at.getHours() < SEND_AFTER_HOUR) return 0;
    if (busy) return 0;
    busy = true;
    let sent = 0;
    try {
      const col = store.collection('wa_appointments');
      const list = Array.isArray(col) ? col : [];
      const tomorrow = _tomorrow(at);
      for (const a of list) {
        if (!a || a.status !== 'approved' || !a.jid || a.reminderSentAt) continue;
        if (String(a.date || '') !== tomorrow) continue;
        try {
          await local.sendText(a.jid, _msg(a, labels));
          a.reminderSentAt = at.toISOString();
          sent++;
        } catch (_) { /* retry next tick — the window ends at midnight */ }
      }
      if (sent && typeof store.write === 'function') await store.write();
    } finally {
      busy = false;
    }
    return sent;
  }

  function start() {
    if (timer) return;
    checkDue().catch(() => {});
    timer = setInterval(() => { checkDue().catch(() => {}); }, TICK_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  return { checkDue, start, stop };
}

// Lazy default instance: tests inject deps and never touch the real
// db / wa-local just by requiring this file.
let defaultInstance = null;
function _default() {
  if (!defaultInstance) defaultInstance = createReminders();
  return defaultInstance;
}

module.exports = {
  createReminders,
  start: () => _default().start(),
  stop: () => _default().stop()
};
