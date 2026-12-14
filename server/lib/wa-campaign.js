'use strict';
// Campaign runner — one promotion/notification to a GROUP of customers.
// Sends SEQUENTIALLY with a human-paced jittered delay and a hard
// 50-recipient cap: this engine is unofficial (Baileys), and bulk
// marketing sends are exactly what gets numbers restricted, so the cap
// and the delay are part of the contract, not a preference.
// Progress rides the existing SSE chat stream ({ campaign }) — the UI
// never polls. Results persist in their own `wa_campaigns` collection
// (public form only: no base64 images/documents in the database file).
const waLocalDefault = require('./wa-local');
const dbDefault = require('./db');
const logger = require('./logger');

const MAX_RECIPIENTS = 50;
const MIN_DELAY_MS = 2000;
const MAX_DELAY_MS = 30000;

function createCampaignRunner({ waLocal, db, sleep }) {
  const running = new Map(); // id → { cancel, done }
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));

  function validate({ recipients, text, delayMs }) {
    if (!Array.isArray(recipients) || recipients.length < 1) {
      throw new Error('At least one recipient is required');
    }
    if (recipients.length > MAX_RECIPIENTS) {
      throw new Error('A campaign is capped at ' + MAX_RECIPIENTS + ' recipients per batch');
    }
    if (!String(text || '').trim()) throw new Error('Message text is required');
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, Number(delayMs) || 5000));
  }

  // The public shape is what the SSE stream, the HTTP API and the
  // persisted history all share — no base64 payloads anywhere.
  function publicCampaign(c) {
    return {
      id: c.id,
      text: c.text,
      status: c.status,
      total: c.recipients.length,
      sent: c.sent,
      failed: c.failed,
      hasImage: !!c.image,
      hasDocument: !!c.document,
      documentName: c.document ? c.document.name : '',
      delayMs: c.delayMs,
      created: c.created,
      finishedAt: c.finishedAt || null,
      recipients: c.recipients.map((r) => ({
        phone: r.phone, name: r.name, status: r.status,
        waMessageId: r.waMessageId || '', error: r.error || ''
      }))
    };
  }

  async function persist(c) {
    try { await db.update('wa_campaigns', c.id, publicCampaign(c)); }
    catch (e) { logger.warn('wa-campaign.persist.failed', e.message); }
  }
  function emit(c) {
    try { waLocal.emitChat({ campaign: publicCampaign(c) }); } catch (_) {}
  }

  async function run(c) {
    for (const r of c.recipients) {
      const st = running.get(c.id);
      if (st && st.cancel) { r.status = 'skipped'; continue; }
      try {
        const out = c.document ? await waLocal.sendDocument(r.phone, c.document, c.text)
          : c.image ? await waLocal.sendImage(r.phone, c.image, c.text)
            : await waLocal.sendText(r.phone, c.text);
        r.status = 'sent';
        r.waMessageId = (out && out.waMessageId) || '';
        c.sent++;
      } catch (e) {
        r.status = 'failed';
        r.error = String((e && e.message) || e);
        c.failed++;
      }
      await persist(c);
      emit(c);
      // Human-paced jitter (±30%) between sends, never a machine gun.
      await wait(c.delayMs * (0.7 + Math.random() * 0.6));
    }
    const st = running.get(c.id);
    c.status = st && st.cancel ? 'stopped' : 'done';
    c.finishedAt = new Date().toISOString();
    await persist(c);
    emit(c);
    running.delete(c.id);
  }

  function startCampaign({ recipients, text, image, document, delayMs }) {
    const delay = validate({ recipients, text, delayMs });
    const c = {
      id: 'camp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      text: String(text),
      image: image || '',
      document: document || null,
      delayMs: delay,
      status: 'running',
      sent: 0,
      failed: 0,
      created: new Date().toISOString(),
      finishedAt: null,
      recipients: (() => {
        // Dedupe by phone, first name wins: two customers sharing a
        // number must get the promotion ONCE, not twice.
        const seen = new Set();
        const out = [];
        for (const r of recipients) {
          const phone = String((r && (r.phone || r.to)) || '');
          if (seen.has(phone)) continue;
          seen.add(phone);
          out.push({ phone, name: String((r && r.name) || ''), status: 'pending' });
        }
        return out;
      })()
    };
    Promise.resolve(db.insert('wa_campaigns', publicCampaign(c))).catch(() => {});
    running.set(c.id, { cancel: false });
    const done = run(c).catch(async (e) => {
      c.status = 'failed';
      c.finishedAt = new Date().toISOString();
      await persist(c);
      emit(c);
      running.delete(c.id);
      logger.error('wa-campaign.run.failed', e.message);
    });
    running.get(c.id).done = done;
    return c; // the live object: callers watch it mutate as it runs
  }

  function stopCampaign(id) {
    const st = running.get(id);
    if (st) st.cancel = true;
    return !!st;
  }

  function listCampaigns() {
    return (db.collection('wa_campaigns') || [])
      .slice()
      .sort((a, b) => String(b.created).localeCompare(String(a.created)))
      .slice(0, 50);
  }

  // Tests and the progress UI await the in-flight run without polling.
  async function whenIdle(id) {
    const st = running.get(id);
    if (st && st.done) await st.done;
  }

  return { startCampaign, stopCampaign, listCampaigns, whenIdle, publicCampaign };
}

const runner = createCampaignRunner({ waLocal: waLocalDefault, db: dbDefault });
module.exports = runner;
module.exports.createCampaignRunner = createCampaignRunner;
