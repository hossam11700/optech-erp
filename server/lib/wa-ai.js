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
//  - the auto-reply has an uncertainty gate: unsure or malformed output
//    escalates to the owner's panel (one open per chat) with a neutral
//    holding message to the customer — it never invents an answer.
const aiClient = require('./ai-client');
const waLocalDefault = require('./wa-local');
const dbDefault = require('./db');
const aiAgentRoute = require('../routes/ai-agent');
const logger = require('./logger');

const MAX_REPLIES_PER_CHAT_PER_HOUR = 5;

// The fixed neutral holding message sent while an escalation is open:
// no promises, no facts, nothing invented.
const HOLDING_MESSAGE = 'هنراجع طلبك ونرد عليك في أقرب وقت';
const ESCALATIONS_CAP = 200;
const APPROVED_ANSWERS_CAP = 100;
// Quick replies are owner-written local texts: they join the trusted
// sources of the certainty gate. Both caps keep reasoning models from
// looping on a long prompt (same rationale as products()).
const QUICK_REPLIES_CAP = 20;
const QUICK_REPLY_MAX_CHARS = 600;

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

  // ── Uncertainty gate store ─────────────────────────────────────
  function escalationsCol() { return store.collection('wa_escalations') || []; }
  function approvedCol() { return store.collection('wa_approved_answers') || []; }
  function openEscalationFor(jid) {
    return escalationsCol().find((e) => e && e.jid === jid && e.status === 'open') || null;
  }

  // The owner-verified answers become part of the certainty source: the
  // model may quote them verbatim, nothing else commercial is trusted.
  function approvedBlock() {
    const rows = approvedCol().slice(-20).reverse();
    if (!rows.length) return '(none yet)';
    return rows.map((a) => `- Q: ${a.question}\n  A: ${a.answer}`).join('\n');
  }

  // Owner decisions on the agent's own proposals — the learning loop:
  // a rejection binds (never propose that slot again), an approval
  // becomes a booked fact the model may state. Empty when undecided.
  function decisionsBlock() {
    const col = store.collection('wa_appointments');
    const rows = (Array.isArray(col) ? col : [])
      .filter((a) => a && (a.status === 'approved' || a.status === 'rejected'))
      .slice(-20)
      .reverse();
    if (!rows.length) return '';
    return rows.map((a) => {
      const who = a.customerName || a.phone || a.jid || '';
      if (a.status === 'rejected') {
        const note = String(a.ownerNote || '').trim();
        return `- REJECTED ${a.kind} ${a.date} ${a.time} — ${who}` + (note ? ` — note: ${note}` : '');
      }
      return `- APPROVED ${a.kind} ${a.date} ${a.time} — ${who} (already booked — state it as fact)`;
    }).join('\n');
  }

  // Owner-written quick replies — trusted text the model may quote.
  function quickRepliesBlock() {
    const col = store.collection('whatsapp_quick_replies') || [];
    const rows = (Array.isArray(col) ? col : [])
      .filter((r) => r && r.shortcut && r.text)
      .slice(0, QUICK_REPLIES_CAP);
    if (!rows.length) return '(none yet)';
    return rows.map((r) => `- ${r.shortcut}: ${String(r.text).replace(/\s+/g, ' ').trim().slice(0, QUICK_REPLY_MAX_CHARS)}`).join('\n');
  }

  async function escalate(jid, question, ownerQuestion, draft) {
    const existing = openEscalationFor(jid);
    if (existing) {
      // One open escalation per chat: later messages become context.
      existing.context = (existing.context || []).concat(String(question || '').slice(0, 300)).slice(-10);
      if (typeof store.write === 'function') await store.write();
      return { escalation: existing, isNew: false };
    }
    const person = customerFor(jid);
    const esc = {
      id: 'esc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      jid,
      phone: String(jid).split('@')[0],
      customerName: (person && person.name) || '',
      question: String(question || '').slice(0, 500),
      ownerQuestion: String(ownerQuestion || '').slice(0, 500),
      draft: String(draft || '').slice(0, 1000),
      context: [],
      status: 'open',
      createdAt: new Date().toISOString(),
      answeredAt: null,
      answer: '',
      answeredBy: null,
      sent: false
    };
    const col = escalationsCol();
    col.push(esc);
    // Cap the log: evict the oldest CLOSED record first, never an open one.
    while (col.length > ESCALATIONS_CAP) {
      const i = col.findIndex((e) => e.status !== 'open');
      if (i === -1) break;
      col.splice(i, 1);
    }
    if (typeof store.write === 'function') await store.write();
    return { escalation: esc, isNew: true };
  }

  async function logEscalationActivity(desc) {
    const acts = store.collection('activities') || [];
    await store.insert('activities', {
      id: Date.now(),
      type: 'ai',
      category: 'work',
      desc,
      date: new Date().toISOString().slice(0, 10),
      done: true,
      created: new Date().toISOString()
    });
    if (acts.length > 100) { acts.splice(0, acts.length - 100); if (typeof store.write === 'function') await store.write(); }
  }

  function emitEscalation(esc) {
    if (typeof local.emitChat === 'function') {
      local.emitChat({
        escalation: {
          id: esc.id,
          jid: esc.jid,
          phone: esc.phone,
          customerName: esc.customerName,
          question: esc.question,
          status: esc.status
        }
      });
    }
  }

  async function createEscalationAndHold(jid, question, ownerQuestion, draft) {
    const { escalation, isNew } = await escalate(jid, question, ownerQuestion, draft);
    if (isNew) {
      await local.sendText(jid, HOLDING_MESSAGE);
      await logEscalationActivity('AI escalated to owner: ' + (question || '').slice(0, 80));
    }
    emitEscalation(escalation);
    return escalation;
  }

  function listEscalations() {
    const order = { open: 0, answered: 1, dismissed: 2 };
    return escalationsCol().slice()
      .sort((a, b) => (order[a.status] - order[b.status]) || String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 50);
  }

  async function answerEscalation(id, answer, user) {
    const esc = escalationsCol().find((e) => e && e.id === id);
    if (!esc) { const err = new Error('Escalation not found'); err.code = 'NOT_FOUND'; throw err; }
    if (esc.status === 'dismissed') { const err = new Error('Escalation already closed'); err.code = 'CLOSED'; throw err; }
    if (esc.status === 'answered' && esc.sent) { const err = new Error('Escalation already answered'); err.code = 'ALREADY_ANSWERED'; throw err; }
    esc.answer = String(answer || '').trim().slice(0, 4000);
    esc.answeredBy = (user && user.username) || '';
    esc.answeredAt = new Date().toISOString();
    esc.status = 'answered';
    // A failed send keeps sent:false so the panel can retry; the answer
    // itself is still saved (it is the owner's verified knowledge).
    try {
      await local.sendText(esc.jid, esc.answer);
      esc.sent = true;
    } catch (e) {
      esc.sent = false;
      logger.warn('wa-ai.escalation.send_failed', e.message);
    }
    const ans = approvedCol();
    if (!ans.some((a) => a.escalationId === esc.id)) {
      ans.push({
        id: 'ans_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        escalationId: esc.id,
        question: esc.question,
        answer: esc.answer,
        source: 'escalation',
        createdAt: new Date().toISOString(),
        usedCount: 0
      });
      while (ans.length > APPROVED_ANSWERS_CAP) ans.splice(0, 1);
    }
    if (typeof store.write === 'function') await store.write();
    await logEscalationActivity('Owner answered escalation for ' + (esc.customerName || esc.phone));
    emitEscalation(esc);
    return esc;
  }

  async function dismissEscalation(id) {
    const esc = escalationsCol().find((e) => e && e.id === id);
    if (!esc) { const err = new Error('Escalation not found'); err.code = 'NOT_FOUND'; throw err; }
    esc.status = 'dismissed';
    esc.answeredAt = new Date().toISOString();
    if (typeof store.write === 'function') await store.write();
    emitEscalation(esc);
    return esc;
  }

  function buildMessages(jid) {
    const cfg = getConfig();
    const person = customerFor(jid);
    const personLine = person
      ? `Name: ${person.name || ''}\nCompany: ${person.company || ''}\nLabels: ${(person.labels || []).join(', ') || 'none'}\nNotes: ${person.notes || ''}`
      : 'No CRM record for this number yet (a new contact).';
    const decisions = decisionsBlock();
    const system = [
      'You are OPTECH WhatsApp sales assistant (Egyptian displays). Reply in short natural Egyptian Arabic, 1-3 lines, warm and professional.',
      cfg.systemPrompt ? 'Business notes: ' + cfg.systemPrompt : '',
      'Use ONLY the products/prices below; never invent specs, prices, discounts or stock. If the customer clearly orders, action={"tool":"add_quotation","params":{"client":"<name>","items":[{"desc":"<product>","qty":<n>,"price":<price>}]}}; for a new interested contact use add_lead or add_customer with name+phone; otherwise action=null.',
      'QUOTATIONS: after add_quotation, reply that the quotation is ready and will be sent to the customer after management approval — e.g. "عرض السعر جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍". NEVER tell the customer the quotation was already sent. If the customer asks to resend an existing quotation, use action={"tool":"propose_quotation_send","params":{"quotationId":"<id>","sendType":"text|pdf"}} — it also waits for owner approval.',
      'DOCUMENTS: after add_invoice or add_receipt, reply that the document is ready and will be sent after management approval — e.g. "الفاتورة جاهزة — هنبعتهالك حالاً بعد موافقة الإدارة 👍" for an invoice, "الإيصال جاهز — هنبعتهولك حالاً بعد موافقة الإدارة 👍" for a receipt. NEVER tell the customer the invoice or receipt was already sent.',
      'APPOINTMENTS: if the customer asks to book a demo/site visit/pickup and you have date + time (details per kind optional: demo→address/product, visit→address/workType, pickup→orderRef/items/branch), reply in natural Egyptian Arabic meaning "تمام — هحجزلك الموعد ونأكدهولك بعد موافقة الإدارة" and set action={"tool":"propose_appointment","params":{"jid":"<the CHAT id>","kind":"demo|visit|pickup","date":"YYYY-MM-DD","time":"HH:MM"}} plus any optional details. NEVER tell the customer the appointment is confirmed — it stays proposed until the owner approves. If date/time or required details are missing, use the questionToCustomer form.',
      'CERTAINTY GATE: be 100% sure or escalate — never guess. You may only state commercial facts (price, stock, discount, dates, appointments, policies, order status) that come from the CUSTOMER RECORD, the PRODUCTS list, the APPROVED ANSWERS below, or the QUICK REPLIES below (quote them verbatim). Greetings and basic company info are allowed. When you are not sure: if the missing info is about the customer themselves (name, branch preference, contact details, quantities) output {"reply":"","action":null,"confident":false,"questionToCustomer":"<the exact question to ask the customer>"}; for anything else output {"reply":"","action":null,"confident":false,"question":"<the exact question the owner must answer>"}.',
      'Output ONLY JSON: {"reply":"...","action":null,"confident":true} — or the confident:false forms from the CERTAINTY GATE.',
      'APPROVED ANSWERS (owner-verified — the only trusted commercial source besides the data above):\n' + approvedBlock(),
      decisions ? 'OWNER DECISIONS (learned — never re-propose what the owner rejected; treat approved slots as booked facts):\n' + decisions : '',
      'QUICK REPLIES (owner-written — trusted; quote them when they fit the customer question):\n' + quickRepliesBlock(),
      'PRODUCTS:\n' + products()
    ].filter(Boolean).join('\n\n');
    // The approved-answers block was just injected — count its use
    // (best effort; the prompt must not wait on disk).
    const rows = approvedCol();
    if (rows.length) {
      for (const r of rows) r.usedCount = (r.usedCount || 0) + 1;
      if (typeof store.write === 'function') store.write().catch(() => {});
    }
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

  // Parses the model's JSON. The gate contract: confident answers carry
  // a reply; unsure ones carry confident:false with either an owner
  // question or a customer clarifier. Anything unusable comes back as
  // confident:false so the caller escalates instead of guessing.
  function parseJson(text) {
    const cleaned = String(text || '').replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    const unsure = { reply: '', action: null, confident: false, question: '', questionToCustomer: '' };
    if (start === -1 || end === -1) return unsure;
    let parsed = null;
    try { parsed = JSON.parse(cleaned.slice(start, end + 1)); } catch (_) { return unsure; }
    if (!parsed || typeof parsed !== 'object') return unsure;
    const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
    const action = parsed.action && parsed.action.tool ? parsed.action : null;
    if (!reply) {
      // No usable reply: unsure (or garbage) — the gate decides.
      return {
        reply: '',
        action: null,
        confident: false,
        question: String(parsed.question || '').trim(),
        questionToCustomer: String(parsed.questionToCustomer || '').trim()
      };
    }
    return { reply, action, confident: parsed.confident !== false, question: '', questionToCustomer: '' };
  }

  async function suggestReply(jid) {
    if (getConfig().mode === 'off') throw new Error('AI assistant is off');
    const raw = await llm(buildMessages(jid));
    const parsed = parseJson(raw);
    if (!parsed.reply) throw new Error('AI returned no usable reply');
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
    // One open escalation per chat: later messages become its context
    // (no second model call, no duplicate holding message).
    const open = openEscalationFor(jid);
    if (open) {
      open.context = (open.context || []).concat(String(msg.text || '').slice(0, 300)).slice(-10);
      if (typeof store.write === 'function') await store.write();
      return false;
    }
    let raw;
    try {
      raw = await llm(buildMessages(jid));
    } catch (e) {
      // Provider down/timeout: stay silent — a real outage must not
      // queue false escalations.
      logger.warn('wa-ai.reply.failed', e.message);
      return false;
    }
    const parsed = parseJson(raw);
    if (parsed.confident === false) {
      try {
        if (parsed.questionToCustomer) {
          // Missing info is about the customer themselves: ask them
          // directly — a clarifier is not an answer, so no invention.
          await local.sendText(jid, parsed.questionToCustomer);
          await logEscalationActivity('AI asked customer: ' + parsed.questionToCustomer.slice(0, 80));
          return true;
        }
        await createEscalationAndHold(jid, msg.text, parsed.question, parsed.reply);
        return true;
      } catch (e) {
        logger.warn('wa-ai.escalation.failed', e.message);
        return false;
      }
    }
    const { reply, action } = parsed;
    if (action && typeof exec === 'function') {
      try {
        await exec(action.tool, action.params || {}, { username: 'ai', role: 'admin' }, { jid });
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
  }

  return { getConfig, saveConfig, suggestReply, autoReply, buildMessages, listEscalations, answerEscalation, dismissEscalation };
}

const runner = createWaAi({});
module.exports = runner;
module.exports.createWaAi = createWaAi;
