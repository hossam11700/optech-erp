'use strict';
// The ERP's AI agent on WhatsApp: draft replies (suggest), a guarded
// auto-reply, and CRM actions (quotation / lead / customer) using the
// SAME JSON-tool protocol server/routes/ai-agent.js already speaks.
//
// Safety contract:
//  - mode 'off' is the default and refuses to generate anything;
//  - suggest NEVER executes a CRM write, it only proposes one for the
//    user's Apply button;
//  - auto replies only to incoming 1:1 text — never our own sends,
//    never groups — and is rate-limited per chat per hour;
//  - every automatic reply is logged as an activity.
const aiClient = require('./ai-client');
const waLocalDefault = require('./wa-local');
const dbDefault = require('./db');
const aiAgentRoute = require('../routes/ai-agent');
const logger = require('./logger');

const MAX_REPLIES_PER_CHAT_PER_HOUR = 5;

function createWaAi({ db, waLocal, executeTool, complete }) {
  const exec = executeTool || aiAgentRoute.executeTool;
  // Reasoning models (the ERP default is nemotron-3.5) think for thousands of
  // tokens before answering: with the default small budget they returned an
  // empty content and the WhatsApp assistant stayed silent. So the real
  // client gets the reasoning-sized budget and falls back to the model's
  // reasoning text when the answer itself is empty.
  const llm = complete || ((messages) => aiClient.complete({
    messages,
    maxTokens: aiClient.REASONING_TOKEN_BUDGET,
    fallbackToReasoning: true
  }));
  const local = waLocal || waLocalDefault;
  const store = db || dbDefault;
  const replyLog = new Map(); // jid → [timestamps]

  function getConfig() {
    const c = store.collection('wa_ai_config');
    const row = Array.isArray(c) ? (c[0] || {}) : (c || {});
    return { mode: row.mode || 'off', systemPrompt: row.systemPrompt || '' };
  }
  async function saveConfig(updates) {
    const cur = getConfig();
    const next = { ...cur };
    for (const [k, v] of Object.entries(updates || {})) {
      if (v === undefined) continue;
      next[k] = v;
    }
    if (!['off', 'suggest', 'auto'].includes(next.mode)) throw new Error('Unknown mode: ' + next.mode);
    await store.setCollection('wa_ai_config', next);
    return next;
  }

  function products() {
    const inv = store.collection('inventory') || [];
    // Keep the catalogue SHORT: a long prompt sends reasoning models
    // into an endless thinking loop (finish_reason=length, empty
    // content). 12 items with the real spec sheet is enough to sell.
    return inv.filter((p) => p && p.name && Number(p.salePrice) > 0).slice(0, 12)
      .map((p) => `- ${p.name}: ${p.salePrice} EGP` + (p.description ? ' — ' + String(p.description).replace(/\s+/g, ' ').trim().slice(0, 120) : ''))
      .join('\n') || '(no priced products)';
  }

  function customerFor(jid) {
    const digits = String(jid || '').split('@')[0].replace(/\D/g, '');
    const people = store.collection('customers') || [];
    const leads = store.collection('leads') || [];
    const match = (r) => {
      const p = String((r && r.phone) || '').replace(/\D/g, '');
      return p.length >= 8 && (p === digits || p.endsWith(digits) || digits.endsWith(p));
    };
    return people.find(match) || leads.find(match) || null;
  }

  function threadFor(jid) {
    if (typeof local.getThread !== 'function') return [];
    try {
      const t = local.getThread(jid, 12);
      const msgs = (t && t.messages) || (Array.isArray(t) ? t : []);
      return msgs.slice(-12).map((m) => `${m.fromMe ? 'US' : 'CUSTOMER'}: ${m.text || m.label || ''}`).join('\n');
    } catch (_) { return ''; }
  }

  function buildMessages(jid) {
    const cfg = getConfig();
    const person = customerFor(jid);
    const personLine = person
      ? `Name: ${person.name || ''}\nCompany: ${person.company || ''}\nLabels: ${(person.labels || []).join(', ') || 'none'}\nNotes: ${person.notes || ''}`
      : 'No CRM record for this number yet (a new contact).';
    const system = [
      'You are OPTECH WhatsApp sales assistant (Egyptian displays). Reply in short natural Egyptian Arabic, 1-3 lines, warm and professional.',
      cfg.systemPrompt ? 'Business notes: ' + cfg.systemPrompt : '',
      'Use ONLY the products/prices below; never invent specs, prices, discounts or stock. If the customer clearly orders, action={"tool":"add_quotation","params":{"client":"<name>","items":[{"desc":"<product>","qty":<n>,"price":<price>}]}}; for a new interested contact use add_lead or add_customer with name+phone; otherwise action=null.',
      'Output ONLY JSON: {"reply":"...","action":null}',
      'PRODUCTS:\n' + products()
    ].filter(Boolean).join('\n\n');
    const user = [
      'CHAT: ' + jid,
      'CUSTOMER RECORD:\n' + personLine,
      'RECENT MESSAGES (oldest to newest):\n' + (threadFor(jid) || '(none)'),
      'Draft the reply now as strict JSON.'
    ].join('\n\n');
    return [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ];
  }

  function parseJson(text) {
    const cleaned = String(text || '').replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('AI returned no JSON object');
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (!parsed || typeof parsed.reply !== 'string' || !parsed.reply.trim()) {
      throw new Error('AI returned no usable reply');
    }
    return { reply: parsed.reply.trim(), action: parsed.action && parsed.action.tool ? parsed.action : null };
  }

  async function suggestReply(jid) {
    if (getConfig().mode === 'off') throw new Error('AI assistant is off');
    const raw = await llm(buildMessages(jid));
    const parsed = parseJson(raw);
    // Suggest mode NEVER executes the action: the user applies it.
    return parsed;
  }

  function allowed(jid, msg) {
    if (getConfig().mode !== 'auto') return false;
    if (!msg || msg.fromMe) return false;
    if (!String(msg.text || '').trim()) return false;
    if (/@(g\.us|broadcast|newsletter)$/.test(String(jid || ''))) return false;
    const now = Date.now();
    const log = (replyLog.get(jid) || []).filter((t) => now - t < 3600000);
    if (log.length >= MAX_REPLIES_PER_CHAT_PER_HOUR) return false;
    replyLog.set(jid, log);
    return true;
  }

  async function autoReply(jid, msg) {
    if (!allowed(jid, msg)) return false;
    replyLog.get(jid).push(Date.now());
    try {
      const raw = await llm(buildMessages(jid));
      const { reply, action } = parseJson(raw);
      if (action && typeof exec === 'function') {
        try {
          await exec(action.tool, action.params || {}, { username: 'ai', role: 'admin' });
        } catch (e) { logger.warn('wa-ai.action.failed', e.message); }
      }
      await local.sendText(jid, reply);
      const acts = store.collection('activities') || [];
      const person = customerFor(jid);
      await store.insert('activities', {
        id: Date.now(),
        type: 'ai',
        category: 'work',
        desc: 'AI replied to ' + (person && person.name ? person.name : jid) + (action ? ' (+ ' + action.tool + ')' : ''),
        date: new Date().toISOString().slice(0, 10),
        done: true,
        created: new Date().toISOString()
      });
      if (acts.length > 100) { acts.splice(0, acts.length - 100); await store.write(); }
      return true;
    } catch (e) {
      logger.warn('wa-ai.reply.failed', e.message);
      return false;
    }
  }

  return { getConfig, saveConfig, suggestReply, autoReply, buildMessages };
}

const runner = createWaAi({});
module.exports = runner;
module.exports.createWaAi = createWaAi;
