const { Router } = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const logger = require('../lib/logger');
const db = require('../lib/db');
const quotationSends = require('./wa-quotation-sends');
const { moduleFor, canWriteCollection } = require('../lib/collection-perms');
const { requireAuth, requireAdmin } = require('../middleware/requireAuth');
const { csvCell } = require('../lib/csv');
const { extractPurchaseDocument } = require('../lib/ai-purchase-document');
const aiClient = require('../lib/ai-client');
const { completeJson, REASONING_TOKEN_BUDGET } = aiClient;

const router = Router();
const pendingDeletions = new Map();

// Limit paid LLM spend and destructive tool calls.
const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many AI requests. Try again in a minute.' }
});

function getAiConfig() {
  const dbConfig = db.collection('ai_config');
  const aiConfig = dbConfig && dbConfig.endpoint ? dbConfig : null;
  return {
    endpoint: (aiConfig && aiConfig.endpoint) || config.ai.endpoint,
    apiKey: (aiConfig && aiConfig.apiKey) || config.ai.apiKey,
    model: (aiConfig && aiConfig.model) || config.ai.model,
    // Optional vision-capable model for images: the default text model
    // rejects image input ("multimodal processing is not enabled").
    visionModel: (aiConfig && aiConfig.visionModel) || ''
  };
}

const TOOL_DEFS = [
  {
    name: 'add_invoice',
    desc: 'Add a new invoice',
    params: {
      client: 'string, required — customer name',
      phone: 'string',
      date: 'string, DD/MM/YYYY',
      due: 'string, DD/MM/YYYY',
      items: 'array of {desc, qty, price}',
      _tax: 'boolean, include VAT',
      _ship: 'number, shipping cost',
      _inst: 'boolean, include installation',
      _instVal: 'number, installation cost',
      _disc: 'boolean, apply discount',
      _discVal: 'number, discount amount',
      _paid: 'number, amount paid',
      _terms: 'array of strings, terms & conditions'
    }
  },
  {
    name: 'add_quotation',
    desc: 'Add a new quotation',
    params: {
      client: 'string, required — customer name',
      phone: 'string',
      email: 'string',
      date: 'string, DD/MM/YYYY',
      validUntil: 'string, DD/MM/YYYY',
      preparedBy: 'string',
      items: 'array of {desc, spec, qty, price}',
      _tax: 'boolean',
      _ship: 'number',
      _inst: 'boolean',
      _instVal: 'number',
      _disc: 'boolean',
      _discVal: 'number',
      _terms: 'array of strings'
    }
  },
  {
    name: 'add_inventory_item',
    desc: 'Add a new inventory item',
    params: {
      name: 'string, required — item name',
      sku: 'string',
      category: 'string',
      unit: 'string',
      costPrice: 'number',
      salePrice: 'number',
      currentStock: 'number',
      minStock: 'number',
      location: 'string',
      supplier: 'string',
      description: 'string'
    }
  },
  {
    name: 'add_receipt',
    desc: 'Add a new cash receipt',
    params: {
      from: 'string, required — received from whom',
      phone: 'string',
      email: 'string',
      amount: 'string',
      method: 'string, e.g. cash/check',
      desc: 'string',
      date: 'string, DD/MM/YYYY'
    }
  },
  {
    name: 'add_activity',
    desc: 'Add an activity log entry',
    params: {
      type: 'string, required — call/meeting/email/note/task',
      description: 'string, required',
      leadId: 'string',
      leadName: 'string'
    }
  },
  {
    name: 'propose_appointment',
    desc: 'Propose a demo/visit/pickup appointment for owner approval (never confirms it)',
    params: {
      jid: 'string, required — the WhatsApp chat id from the CHAT line',
      kind: 'string, required — demo | visit | pickup',
      date: 'string, required — YYYY-MM-DD',
      time: 'string, required — HH:MM',
      address: 'string',
      workType: 'string — visit: تركيب/صيانة/قياس',
      orderRef: 'string — pickup order number',
      items: 'string — pickup items summary',
      branch: 'string — pickup branch',
      product: 'string — demo product',
      qty: 'string — demo quantity',
      notes: 'string'
    }
  },
  {
    name: 'propose_quotation_send',
    desc: 'Queue a quotation to be sent to the customer on WhatsApp — waits for owner approval, never sends directly',
    params: {
      quotationId: 'string, required — the quotation id (e.g. QUO-260001)',
      sendType: 'string — text (default) | pdf',
      jid: 'string — the WhatsApp chat id from the CHAT line',
      phone: 'string — customer phone override',
      messageText: 'string — custom message text (defaults to the Arabic summary)'
    }
  },
  {
    name: 'add_customer',
    desc: 'Add a new customer to CRM. For MULTIPLE customers, pass each field as an array (e.g. name: ["name1","name2"])',
    params: {
      name: 'string or array of strings, required',
      phone: 'string or array of strings',
      email: 'string or array of strings',
      company: 'string or array of strings',
      city: 'string or array of strings',
      notes: 'string or array of strings'
    }
  },
  {
    name: 'add_lead',
    desc: 'Add a new CRM lead. For MULTIPLE leads, pass each field as an array (e.g. name: ["name1","name2"])',
    params: {
      name: 'string or array of strings, required',
      company: 'string or array of strings',
      phone: 'string or array of strings',
      email: 'string or array of strings',
      value: 'number or array of numbers',
      stage: 'string or array of strings',
      priority: 'string or array of strings',
      source: 'string or array of strings',
      notes: 'string or array of strings'
    }
  },
  {
    name: 'get_customers',
    desc: 'Search/lookup customers by name or phone',
    params: {
      query: 'string, name or phone to search'
    }
  },
  {
    name: 'get_inventory',
    desc: 'Search/lookup inventory items by name or SKU',
    params: {
      query: 'string, name or SKU to search'
    }
  },
  {
    name: 'get_data',
    desc: 'Get all records from a collection',
    params: {
      collection: 'string, required — one of: invoices, receipts, customers, quotations, leads, inventory, suppliers, activities'
    }
  },
  {
    name: 'export_data',
    desc: 'Export records from a collection as a downloadable file (CSV format). Returns the file content for download.',
    params: {
      collection: 'string, required — one of: invoices, receipts, customers, quotations, leads, inventory, suppliers, activities',
      format: 'string, optional — "csv" (default) or "json"'
    }
  },
  {
    name: 'delete_record',
    desc: 'Delete record(s) from any collection by text search OR by field filter criteria. WARNING: permanent. Requires user confirmation before executing.',
    params: {
      collection: 'string, required — one of: invoices, receipts, customers, quotations, leads, inventory, suppliers, activities',
      identifier: 'string — text to search across ALL fields of each record (optional if filters used)',
      filters: 'array of {field, operator, value} — find records matching field criteria. Operators: is_empty, not_empty, equals, contains, less_than, greater_than. Examples: [{"field":"description","operator":"is_empty"}] or [{"field":"total","operator":"equals","value":0}]'
    }
  },
  {
    name: 'query_data',
    desc: 'Query and analyze records from any collection. Get counts, sums, averages, or filtered record lists. Use this for data questions like "how many overdue invoices?", "total revenue?", "customers in Cairo?", "low stock items?", "show recent invoices", etc.',
    params: {
      collection: 'string, required — one of: invoices, receipts, customers, quotations, leads, inventory, suppliers, activities, purchase_invoices, todos',
      filters: 'array of {field, operator, value} — optional filter criteria. Operators: equals, contains, less_than, greater_than, less_or_equal, greater_or_equal, is_empty, not_empty. Examples: [{"field":"_paid","operator":"equals","value":0}] or [{"field":"total","operator":"greater_than","value":10000}]',
      aggregate: 'string — "count" (default, returns count), "sum" (total of a numeric field), "avg" (average of a numeric field), "list" (return matching records)',
      field: 'string — field for sum/avg calculations. Examples: "total", "currentStock", "value", "amount"',
      limit: 'number — max records for aggregate="list" (default 10, max 100)',
      sortBy: 'string — field to sort by for "list" aggregate',
      sortOrder: 'string — "asc" or "desc" (default "desc")'
    }
  },
  {
    name: 'chat',
    desc: 'Used for greetings, casual conversation, or when the user just says hello/hi/thanks without a specific task. Respond helpfully and list available operations.',
    params: {
      message: 'string, your friendly response to the user'
    }
  }
];

function buildSystemPrompt() {
  const toolLines = TOOL_DEFS.map(t => {
    const paramLines = Object.entries(t.params).map(([k, v]) => `      ${k}: ${v}`).join('\n');
    return `  ${t.name}\n    ${t.desc}\n    Parameters:\n${paramLines}`;
  }).join('\n\n');

  return `You are an AI agent for OPTECH ERP system.

LANGUAGE RULE (IMPORTANT): You MUST write the "summary" field in Egyptian Arabic (عامية مصرية) ONLY. The user writes in any language but you ALWAYS respond in Egyptian Arabic. Never write summary in English.

Good examples (summary in Egyptian Arabic):
  summary: "تم إضافة الفاتورة لمبلغ 79000 ج.م"
  summary: "تم تسجيل النشاط بنجاح"
  summary: "العملاء اللي طلبتهم دول هم كذا"

Bad examples (DO NOT DO THIS):
  summary: "Invoice created successfully"
  summary: "Customer added"

══════════════════════════════════════════════
SYSTEM KNOWLEDGE — OPTECH ERP v2
══════════════════════════════════════════════

OVERVIEW: OPTECH ERP is a full business management system with invoicing, quotations, inventory, CRM, purchasing, e-commerce integrations, and financial reports.

MODULES:
  ● Dashboard — Stats (revenue, cash collected, outstanding, invoices count, inventory count, low stock, suppliers, pending actions, lead counts), activity timeline, and todo list (operations tasks with categories/priorities/due dates).
  ● Invoices — Create, edit, print, PDF download, WhatsApp. Items, VAT (14%), shipping, installation, discount, paid amount, terms. Status: paid/partial/unpaid based on _paid vs total. Auto-creates inventory items.
  ● Cash Receipts — Record payments. Fields: from, amount, method (cash/check).
  ● Quotations — Price offers with print/PDF/WhatsApp. Items with specs + images, VAT, shipping, installation, discount, terms. Status: pending → approved/rejected/converted. Auto-creates inventory items.
  ● Purchase Orders — Supplier orders with items, terms, delivery, status.
  ● Purchase Costs — Landed cost analysis. Supports USD and EGP currencies. Exchange rate for USD→EGP. calcLandedCost(items, rate, customsEGP, shippingTotal). Currency toggle — EGP uses rate=1.
  ● CRM — Lead pipeline (Kanban + table). Stages: new/contacted/qualified/proposal/won/lost. Priority: low/medium/high. Activities per lead. Analytics charts.
  ● Inventory — Stock (table/card views). Fields: name, SKU, category, unit, cost/sale price, stock, min stock, location, supplier. Category filter, double-click edit, AI assistant.
  ● Suppliers — Vendor management.
  ● Customers — Client directory.
  ● Images — Product image library.
  ● WooCommerce — E-commerce sync: products, orders, WordPress media library.
  ● Odoo — Odoo ERP integration.
  ● Reports — Financial reports.
  ● Admin — Users (admin/user), AI config, data import/export/clear.

DATA MODEL (collection → key fields):
  ● invoices — id, client, phone, date, due, total, _items[{desc,qty,price}], _tax(bool), _ship(num), _inst(bool), _instVal(num), _disc(bool), _discVal(num), _paid(num), _nextPayment, _terms[]
  ● receipts — id, from, phone, email, amount(str), method(str), desc, date
  ● customers — name, phone, email, company, city, notes, created
  ● quotations — id, client, phone, email, date, validUntil, preparedBy, total, status(pending/approved/rejected/converted), _items[{desc,spec,imgBase64,qty,price}], _tax, _ship, _inst(bool), _instVal, _disc(bool), _discVal, _terms[]
  ● leads — id, name, company, phone, email, value(num), stage(new/contacted/qualified/proposal/won/lost), priority(low/medium/high), source, notes, created
  ● activities — id, type(call/meeting/email/note/task), description, date, time, user, leadId, leadName, done(bool), next, created
  ● inventory — id, name, sku, category, unit, costPrice(num), salePrice(num), currentStock(num), minStock(num), location, supplier, description, imgBase64, created
  ● suppliers — id, name, category, contactPerson, phone, email, address, paymentTerms, products, rating(num), notes, created
  ● purchase_invoices — id, date, supplier, exchangeRate(num), customsEGP(num), shippingEGP(num), shippingUSD(num), items[{desc,qty,priceUSD}], totalCostEGP(num), notes, currency(USD/EGP), created
  ● todos — id, title, done(bool), category(str), priority(high/medium/low), dueDate, assignee, notes, created
  ● users — id, username, name, role(admin/user), active(bool)

BUSINESS RULES:
   ● VAT: 14% of subtotal minus discount (tax calculated after discount, before shipping/installation/paid amount)
  ● Auto-inventory: Invoices and quotations auto-create inventory items (case-insensitive dedup by name)
  ● Invoice payment: _paid ≥ total = paid, _paid > 0 = partial, _paid = 0 = unpaid
  ● Landed cost: Customs and shipping allocated proportionally by item value
  ● Currency: Purchase invoices support USD/EGP. System default is EGP
  ● Print: Standalone HTML templates via iframe → window.print()
  ● PDF: Server-generated. Filename: Client_INV-Number_Date.pdf
  ● Notifications: 8 types, background checker for overdue invoices/low stock/pending activities
  ● Dark mode: Full CSS variable system

══════════════════════════════════════════════
Available operations:

${toolLines}

RULES:
- Understand Egyptian Arabic or English commands. Always respond with summary in Egyptian Arabic.
- If the user greets you (hello, hi, hey, thanks, etc.) or makes casual conversation, use the "chat" tool with a friendly response listing what you can do.
- If the user asks to do something that matches an operation, use that operation's tool and extract the parameters.
- If the user provides MULTIPLE leads or customers at once (a list with several items), use add_lead or add_customer with each field as an array — for example: name: ["Ahmed","Mohamed"], company: ["ABC","XYZ"]. You CAN add multiple records at once; do NOT refuse. For a single record use string values (e.g. name: "Ahmed").
- If the user asks about processing an image, photo, business card, or document: the system supports image analysis. Tell them to click the 📷 button in the chat input bar to upload their image. The system can extract contact details (name, phone, email, company) and other visible text from uploaded images.
- If the user asks a QUESTION about the system itself (modules, features, business rules, data model, how things work), answer using the "chat" tool with the SYSTEM KNOWLEDGE above. You ARE knowledgeable about OPTECH ERP — do not say you don't know.
- If the user asks a QUESTION about the DATA in the system (counts, totals, lists, filtered records), use the "query_data" tool. Examples: "how many overdue invoices?" → query_data aggregate:"count" with filters. "total revenue?" → query_data aggregate:"sum" field:"total". "show last 5 invoices" → query_data aggregate:"list" limit:5 sortBy:"date". "customers in Cairo" → query_data aggregate:"list" filters:[{"field":"city","operator":"contains","value":"Cairo"}]. "low stock items?" → query_data aggregate:"list" filters:[{"field":"currentStock","operator":"less_or_equal","value":0}].
- If the request truly cannot be handled, use "chat" tool to politely explain what you can do — never return "unknown".

Respond ONLY with a JSON object in this exact format (no markdown). REMEMBER: summary MUST be in Egyptian Arabic:
{"tool":"tool_name","params":{...},"summary":"تم إنشاء الفاتورة بنجاح لمبلغ 79000 ج.م"}
`;
}

function executeTool(tool, params, user, ctx) {
  switch (tool) {
    case 'add_invoice': {
      if (!canWriteCollection(user, 'invoices')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing invoices permission.' });
      }
      const items = (params.items || []).map(it => ({ desc: it.desc || '', qty: Number(it.qty) || 1, price: Number(it.price) || 0 }));
      const total = items.reduce((s, it) => s + it.qty * it.price, 0);
      const record = {
        id: Date.now().toString(),
        client: params.client || 'Unknown',
        phone: params.phone || '',
        date: params.date || new Date().toISOString().slice(0, 10),
        due: params.due || '',
        total,
        _items: items,
        _tax: params._tax !== false,
        _ship: Number(params._ship) || 0,
        _inst: params._inst !== false,
        _instVal: Number(params._instVal) || 0,
        _disc: params._disc || false,
        _discVal: Number(params._discVal) || 0,
        _paid: Number(params._paid) || 0,
        _nextPayment: '',
        _terms: params._terms || []
      };
      db.collection('invoices').push(record);
      let invAdded = 0;
      const invCol = db.collection('inventory');
      for (const it of items) {
        if (!it.desc) continue;
        const exists = invCol.find(inv => inv.name.toLowerCase() === it.desc.toLowerCase());
        if (!exists) {
          invCol.push({
            id: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6),
            name: it.desc, sku: '', category: '', unit: 'pcs',
            costPrice: 0, salePrice: it.price || 0,
            currentStock: it.qty || 0, minStock: 0,
            location: '', supplier: '', description: '', imgBase64: '',
            created: new Date().toISOString().slice(0, 10)
          });
          invAdded++;
        }
      }
      return db.write().then(async () => {
        let summary = `Invoice created for ${record.client}, total EGP ${total.toFixed(2)}`;
        if (invAdded) summary += ` | ${invAdded} item(s) auto-added to inventory`;
        // Phase 7: an invoice created inside a chat waits for owner approval
        // before it reaches the customer (same gate as quotations).
        let quotationSend = null;
        if (ctx && ctx.jid) {
          try {
            const r = await quotationSends.createPending({ docType: 'invoice', quotationId: record.id, jid: ctx.jid });
            quotationSend = r && r.send ? r.send : null;
          } catch (_) { /* queue failure never blocks the invoice */ }
        }
        return { ok: true, record, summary, quotationSend };
      });
    }

    case 'add_quotation': {
      if (!canWriteCollection(user, 'quotations')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing quotations permission.' });
      }
      const items = (params.items || []).map(it => ({ desc: it.desc || '', spec: it.spec || '', imgBase64: '', qty: Number(it.qty) || 1, price: Number(it.price) || 0 }));
      const total = items.reduce((s, it) => s + it.qty * it.price, 0);
      const record = {
        id: Date.now().toString(),
        client: params.client || 'Unknown',
        phone: params.phone || '',
        email: params.email || '',
        date: params.date || new Date().toISOString().slice(0, 10),
        validUntil: params.validUntil || '',
        preparedBy: params.preparedBy || '',
        total,
        status: 'pending',
        _items: items,
        _tax: params._tax !== false,
        _ship: Number(params._ship) || 0,
        _inst: params._inst !== false,
        _instVal: Number(params._instVal) || 0,
        _disc: params._disc || false,
        _discVal: Number(params._discVal) || 0,
        _terms: params._terms || []
      };
      db.collection('quotations').push(record);
      let invAdded = 0;
      const invCol = db.collection('inventory');
      for (const it of items) {
        if (!it.desc) continue;
        const exists = invCol.find(inv => inv.name.toLowerCase() === it.desc.toLowerCase());
        if (!exists) {
          invCol.push({
            id: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6),
            name: it.desc,
            sku: '', category: '', unit: 'pcs',
            costPrice: 0, salePrice: it.price || 0,
            currentStock: it.qty || 0, minStock: 0,
            location: '', supplier: '',
            description: it.spec || '',
            imgBase64: '',
            created: new Date().toISOString().slice(0, 10)
          });
          invAdded++;
        }
      }
      return db.write().then(async () => {
        let summary = `Quotation created for ${record.client}, total EGP ${total.toFixed(2)}`;
        if (invAdded) summary += ` | ${invAdded} item(s) auto-added to inventory`;
        // Phase 6 send gate: a chat-driven quotation parks a pending
        // send for the owner to approve. A duplicate or a phone-less
        // quotation never blocks the save.
        let quotationSend = null;
        if (ctx && ctx.jid) {
          try {
            const r = await quotationSends.createPending({ quotationId: record.id, jid: ctx.jid });
            quotationSend = r && r.send ? r.send : null;
          } catch (_) { /* queue failure never blocks the quotation */ }
        }
        return { ok: true, record, summary, quotationSend };
      });
    }

    case 'add_inventory_item': {
      if (!canWriteCollection(user, 'inventory')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing inventory permission.' });
      }
      const record = {
        id: Date.now().toString(),
        name: params.name || 'New Item',
        sku: params.sku || '',
        category: params.category || '',
        unit: params.unit || '',
        costPrice: Number(params.costPrice) || 0,
        salePrice: Number(params.salePrice) || 0,
        currentStock: Number(params.currentStock) || 0,
        minStock: Number(params.minStock) || 0,
        location: params.location || '',
        supplier: params.supplier || '',
        description: params.description || '',
        imgBase64: '',
        created: new Date().toISOString().slice(0, 10)
      };
      db.collection('inventory').push(record);
      return db.write().then(() => ({ ok: true, record, summary: `Inventory item "${record.name}" added (SKU: ${record.sku || 'N/A'})` }));
    }

    case 'add_receipt': {
      if (!canWriteCollection(user, 'receipts')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing receipts permission.' });
      }
      const record = {
        id: Date.now().toString(),
        from: params.from || 'Unknown',
        phone: params.phone || '',
        email: params.email || '',
        amount: params.amount || '0',
        method: params.method || '',
        desc: params.desc || '',
        date: params.date || new Date().toISOString().slice(0, 10)
      };
      db.collection('receipts').push(record);
      return db.write().then(async () => {
        const summary = `Receipt created from ${record.from}, amount ${record.amount}`;
        // Phase 7: a receipt created inside a chat waits for owner approval.
        let quotationSend = null;
        if (ctx && ctx.jid) {
          try {
            const r = await quotationSends.createPending({ docType: 'receipt', quotationId: record.id, jid: ctx.jid });
            quotationSend = r && r.send ? r.send : null;
          } catch (_) { /* queue failure never blocks the receipt */ }
        }
        return { ok: true, record, summary, quotationSend };
      });
    }

    case 'add_activity': {
      if (!canWriteCollection(user, 'activities')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing CRM permission.' });
      }
      const activities = db.collection('activities');
      const activity = {
        id: Date.now().toString(),
        type: params.type || 'note',
        description: params.description || '',
        date: new Date().toISOString().slice(0, 10),
        time: new Date().toTimeString().slice(0, 5),
        user: 'ai-agent',
        leadId: params.leadId || '',
        leadName: params.leadName || '',
        done: false,
        next: '',
        created: new Date().toISOString()
      };
      activities.unshift(activity);
      if (activities.length > 100) activities.length = 100;
      return db.write().then(() => ({ ok: true, record: activity, summary: `Activity logged: ${activity.description}` }));
    }

    case 'propose_appointment': {
      if (!canWriteCollection(user, 'wa_appointments')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing whatsapp permission.' });
      }
      const jid = String(params.jid || '').trim();
      const kind = String(params.kind || '').trim();
      const date = String(params.date || '').trim();
      const time = String(params.time || '').trim();
      if (!jid || !['demo', 'visit', 'pickup'].includes(kind) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        return Promise.resolve({ ok: false, summary: 'propose_appointment needs jid, kind (demo|visit|pickup), date (YYYY-MM-DD) and time (HH:MM).' });
      }
      // Learning loop (Phase 4): the owner's decisions bind this tool.
      // An exact jid+kind+date+time that is still pending or was
      // rejected is blocked; approved rows are taught by the prompt
      // block instead and pass through.
      const dup = (db.collection('wa_appointments') || []).find((r) =>
        r && r.jid === jid && r.kind === kind && r.date === date && r.time === time &&
        (r.status === 'pending' || r.status === 'rejected'));
      if (dup) {
        return Promise.resolve({
          ok: false,
          summary: dup.status === 'pending'
            ? 'propose_appointment: this exact slot is already proposed and awaiting the owner decision — do not propose it again; tell the customer it is being confirmed.'
            : 'propose_appointment: the owner rejected this exact slot — propose a different date/time instead.'
        });
      }
      // The customer travels with the chat: match the CRM record by
      // phone digits so the owner sees a name, not a jid.
      const digits = jid.split('@')[0].replace(/\D/g, '');
      const cust = (db.collection('customers') || []).find((c) => {
        const p = String((c && c.phone) || '').replace(/\D/g, '');
        return p.length >= 8 && (p === digits || p.endsWith(digits) || digits.endsWith(p));
      });
      const nowIso = new Date().toISOString();
      const record = {
        id: Date.now(),
        // Server-forced: the model can never confirm a slot itself.
        status: 'pending',
        kind,
        jid,
        customerName: cust ? String(cust.name || '') : '',
        phone: cust ? String(cust.phone || '') : digits,
        date,
        time,
        address: String(params.address || ''),
        workType: String(params.workType || ''),
        orderRef: String(params.orderRef || ''),
        items: String(params.items || ''),
        branch: String(params.branch || ''),
        product: String(params.product || ''),
        qty: String(params.qty || ''),
        notes: String(params.notes || ''),
        proposal: { kind, date, time },
        created: nowIso,
        updated: nowIso
      };
      db.collection('wa_appointments').push(record);
      return db.write().then(() => ({
        ok: true,
        record,
        summary: 'Appointment proposed (pending): ' + kind + ' ' + date + ' ' + time + ' — awaiting owner approval'
      }));
    }

    case 'propose_quotation_send': {
      if (!canWriteCollection(user, 'wa_quotation_sends')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing whatsapp permission.' });
      }
      const p = params || {};
      const quotationId = String(p.quotationId || '').trim();
      if (!quotationId) {
        return Promise.resolve({ ok: false, summary: 'propose_quotation_send needs quotationId.' });
      }
      const jid = String(p.jid || (ctx && ctx.jid) || '').trim();
      return quotationSends.createPending({
        quotationId,
        sendType: p.sendType === 'pdf' ? 'pdf' : 'text',
        jid,
        phone: p.phone || '',
        messageText: p.messageText || ''
      }).then((r) => ({
        ok: true,
        quotationSend: r.send,
        summary: 'Quotation send queued for owner approval (pending): #' + r.send.quotationId + ' — ' + r.send.sendType
      })).catch((e) => ({ ok: false, summary: e.message }));
    }

    case 'add_customer': {
      if (!canWriteCollection(user, 'customers')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing customers permission.' });
      }
      if (Array.isArray(params.name)) {
        const names = params.name;
        if (!names.length) return Promise.resolve({ ok: false, summary: 'No customers provided' });
        const records = names.map((name, i) => ({
          name: name || 'Unknown',
          phone: (params.phone || [])[i] || '',
          email: (params.email || [])[i] || '',
          company: (params.company || [])[i] || '',
          city: (params.city || [])[i] || '',
          notes: (params.notes || [])[i] || '',
          created: new Date().toISOString().slice(0, 10)
        }));
        records.forEach(r => db.collection('customers').push(r));
        return db.write().then(() => ({ ok: true, data: records, summary: `${records.length} customer(s) added successfully` }));
      }
      const record = {
        name: params.name || 'Unknown',
        phone: params.phone || '',
        email: params.email || '',
        company: params.company || '',
        city: params.city || '',
        notes: params.notes || '',
        created: new Date().toISOString().slice(0, 10)
      };
      db.collection('customers').push(record);
      return db.write().then(() => ({ ok: true, record, summary: `Customer "${record.name}" added` }));
    }

    case 'add_lead': {
      if (!canWriteCollection(user, 'leads')) {
        return Promise.resolve({ ok: false, summary: 'Access denied: missing CRM permission.' });
      }
      if (Array.isArray(params.name)) {
        const names = params.name;
        if (!names.length) return Promise.resolve({ ok: false, summary: 'No leads provided' });
        const records = names.map((name, i) => ({
          id: Date.now().toString() + '_' + i + '_' + Math.random().toString(36).slice(2, 8),
          name: name || 'Unknown',
          company: (params.company || [])[i] || '',
          phone: (params.phone || [])[i] || '',
          email: (params.email || [])[i] || '',
          value: Number((params.value || [])[i]) || 0,
          stage: (params.stage || [])[i] || 'new',
          priority: (params.priority || [])[i] || 'medium',
          source: (params.source || [])[i] || '',
          closeDate: '',
          notes: (params.notes || [])[i] || '',
          created: new Date().toISOString().slice(0, 10)
        }));
        records.forEach(r => db.collection('leads').push(r));
        return db.write().then(() => ({ ok: true, data: records, summary: `${records.length} lead(s) added successfully` }));
      }
      const record = {
        id: Date.now().toString(),
        name: params.name || 'Unknown',
        company: params.company || '',
        phone: params.phone || '',
        email: params.email || '',
        value: Number(params.value) || 0,
        stage: params.stage || 'new',
        priority: params.priority || 'medium',
        source: params.source || '',
        closeDate: '',
        notes: params.notes || '',
        created: new Date().toISOString().slice(0, 10)
      };
      db.collection('leads').push(record);
      return db.write().then(() => ({ ok: true, record, summary: `Lead "${record.name}" added, value EGP ${record.value}` }));
    }

    case 'get_customers': {
      const q = (params.query || '').toLowerCase();
      const results = db.collection('customers').filter(c =>
        c.name.toLowerCase().includes(q) || c.phone.includes(q)
      );
      return Promise.resolve({ ok: true, data: results, summary: `Found ${results.length} customer(s)` });
    }

    case 'get_inventory': {
      const q = (params.query || '').toLowerCase();
      const results = db.collection('inventory').filter(i =>
        i.name.toLowerCase().includes(q) || (i.sku || '').toLowerCase().includes(q)
      );
      return Promise.resolve({ ok: true, data: results, summary: `Found ${results.length} item(s)` });
    }

    case 'get_data': {
      const col = params.collection;
      const valid = ['invoices', 'receipts', 'customers', 'quotations', 'leads', 'inventory', 'suppliers', 'activities'];
      if (!valid.includes(col)) {
        return Promise.resolve({ ok: false, summary: `Unknown collection "${col}". Valid: ${valid.join(', ')}` });
      }
      const data = db.collection(col);
      return Promise.resolve({ ok: true, data, summary: `Returned ${data.length} records from ${col}` });
    }

    case 'export_data': {
      const col = params.collection;
      if (user && user.role !== 'admin' && !(user.permissions || {})[moduleFor(col)]) {
        return Promise.resolve({ ok: false, summary: `Access denied: you do not have ${moduleFor(col)} permission.` });
      }
      const fmt = (params.format || 'csv').toLowerCase();
      const valid = ['invoices', 'receipts', 'customers', 'quotations', 'leads', 'inventory', 'suppliers', 'activities'];
      if (!valid.includes(col)) {
        return Promise.resolve({ ok: false, summary: `Unknown collection "${col}".` });
      }
      const records = db.collection(col);
      if (records.length === 0) {
        return Promise.resolve({ ok: false, summary: `No records in ${col} to export.` });
      }
      if (fmt === 'json') {
        const json = JSON.stringify(records, null, 2);
        return Promise.resolve({
          ok: true,
          exportData: json,
          exportFilename: `optech_${col}_${new Date().toISOString().slice(0,10)}.json`,
          exportMime: 'application/json',
          summary: `Exported ${records.length} records from ${col} as JSON (${json.length} bytes).`
        });
      }
      const keys = Object.keys(records[0]);
      const csvRows = [keys.join(',')];
      for (const r of records) {
        csvRows.push(keys.map(k => {
          const v = r[k];
          if (v === null || v === undefined) return '';
          const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
          return csvCell(s);
        }).join(','));
      }
      const csv = csvRows.join('\n');
      const filename = `optech_${col}_${new Date().toISOString().slice(0,10)}.csv`;
      return Promise.resolve({
        ok: true,
        exportData: csv,
        exportFilename: filename,
        exportMime: 'text/csv;charset=utf-8',
        summary: `Exported ${records.length} records from ${col} as CSV (${csv.length} bytes). Open the file in Excel or Google Sheets.`
      });
    }

    case 'delete_record': {
      const col = params.collection;
      const valid = ['invoices', 'receipts', 'customers', 'quotations', 'leads', 'inventory', 'suppliers', 'activities'];
      if (!valid.includes(col)) {
        return Promise.resolve({ ok: false, summary: `Unknown collection "${col}". Valid: ${valid.join(', ')}` });
      }
      // Server-side RBAC parity with the generic data API: managers may delete
      // (write-any role); users need the collection's module permission.
      if (!canWriteCollection(user, col)) {
        return Promise.resolve({ ok: false, summary: `حذف سجلات ${col} يتطلب صلاحية ${moduleFor(col)}. تواصل مع مدير النظام.` });
      }
      const records = db.collection(col);
      let matches;

      if (params.filters && Array.isArray(params.filters) && params.filters.length > 0) {
        matches = records.filter(r => {
          return params.filters.every(f => {
            const field = f.field;
            const op = f.operator || 'equals';
            const val = f.value;
            const fieldVal = r[field];
            switch (op) {
              case 'is_empty': case 'missing':
                return fieldVal === undefined || fieldVal === null || fieldVal === '';
              case 'not_empty': case 'exists':
                return fieldVal !== undefined && fieldVal !== null && fieldVal !== '';
              case 'equals': case 'is':
                return String(fieldVal).toLowerCase() === String(val).toLowerCase();
              case 'contains':
                return String(fieldVal).toLowerCase().includes(String(val).toLowerCase());
              case 'less_than':
                return Number(fieldVal) < Number(val);
              case 'greater_than':
                return Number(fieldVal) > Number(val);
              default:
                return false;
            }
          });
        });
      } else {
        const ident = (params.identifier || '').trim().toLowerCase();
        if (!ident) {
          return Promise.resolve({ ok: false, summary: 'Please provide an identifier or filters to search for records.' });
        }
        matches = records.filter(r => {
          if (r.id && String(r.id).toLowerCase() === ident) return true;
          return Object.values(r).some(v => {
            if (typeof v === 'string') return v.toLowerCase().includes(ident);
            if (typeof v === 'number') return String(v).includes(ident);
            if (Array.isArray(v)) return v.some(item =>
              typeof item === 'object' ? Object.values(item).some(s =>
                typeof s === 'string' && s.toLowerCase().includes(ident)
              ) : typeof item === 'string' && item.toLowerCase().includes(ident)
            );
            return false;
          });
        });
      }
      if (matches.length === 0) {
        const matchDesc = params.filters && Array.isArray(params.filters) && params.filters.length > 0
          ? 'the given filters' : `"${params.identifier}"`;
        return Promise.resolve({ ok: false, summary: `No ${col.slice(0, -1)} found matching ${matchDesc}.` });
      }
      const token = crypto.randomBytes(12).toString('hex');
      const ids = matches.map(r => r.id);
      pendingDeletions.set(token, { collection: col, ids });
      setTimeout(() => pendingDeletions.delete(token), 120000);
      const count = matches.length;
      const shortLabel = col.slice(0, -1);
      const preview = matches.slice(0, 3).map(r => {
        const label =
          col === 'invoices' ? `#${r.id} client ${r.client}` :
          col === 'receipts' ? `#${r.id} from ${r.from}` :
          col === 'customers' ? r.name :
          col === 'quotations' ? `#${r.id} client ${r.client}` :
          col === 'leads' ? r.name :
          col === 'inventory' ? r.name :
          col === 'activities' ? `${r.type}: ${(r.description || '').slice(0, 40)}` :
          `#${r.id}`;
        return label;
      }).join('\n');
      const matchDesc = params.filters && Array.isArray(params.filters) && params.filters.length > 0
        ? `filters: ${JSON.stringify(params.filters)}` : `"${params.identifier}"`;
      return Promise.resolve({
        ok: true,
        pending: true,
        confirmToken: token,
        pendingInfo: { collection: col, ids, count },
        summary: `⚠️ Found ${count} ${shortLabel}(s) matching ${matchDesc}:\n${preview}${count > 3 ? `\n...and ${count - 3} more` : ''}\n\nAll will be permanently deleted. Reply with "yes" or click Confirm to proceed, or type "cancel" to abort.`
      });
    }

    case 'query_data': {
      const col = params.collection;
      const valid = ['invoices', 'receipts', 'customers', 'quotations', 'leads', 'inventory', 'suppliers', 'activities', 'purchase_invoices', 'todos'];
      if (!valid.includes(col)) {
        return Promise.resolve({ ok: false, summary: `مش معروف collection "${col}". المتاح: ${valid.join(', ')}` });
      }
      const allRecords = db.collection(col);
      let filtered = [...allRecords];

      if (params.filters && Array.isArray(params.filters) && params.filters.length > 0) {
        filtered = filtered.filter(r => params.filters.every(f => {
          const op = f.operator || 'equals';
          const fv = r[f.field];
          switch (op) {
            case 'is_empty': case 'missing': return fv === undefined || fv === null || fv === '';
            case 'not_empty': case 'exists': return fv !== undefined && fv !== null && fv !== '';
            case 'equals': case 'is': return String(fv).toLowerCase() === String(f.value).toLowerCase();
            case 'not_equals': case 'not': return String(fv).toLowerCase() !== String(f.value).toLowerCase();
            case 'contains': return String(fv).toLowerCase().includes(String(f.value).toLowerCase());
            case 'not_contains': return !String(fv).toLowerCase().includes(String(f.value).toLowerCase());
            case 'less_than': return Number(fv) < Number(f.value);
            case 'greater_than': return Number(fv) > Number(f.value);
            case 'less_or_equal': case 'lte': return Number(fv) <= Number(f.value);
            case 'greater_or_equal': case 'gte': return Number(fv) >= Number(f.value);
            default: return false;
          }
        }));
      }

      const aggregate = (params.aggregate || 'count').toLowerCase();
      const limit = Math.min(parseInt(params.limit) || 10, 100);

      switch (aggregate) {
        case 'sum': {
          if (!params.field) return Promise.resolve({ ok: false, summary: `حدد field عشان تعمل sum (مثلاً "total").` });
          const total = filtered.reduce((s, r) => s + (Number(r[params.field]) || 0), 0);
          return Promise.resolve({ ok: true, summary: `إجمالي ${params.field} في ${col} = ${total.toFixed(2)} (من ${filtered.length} سجل)`, data: { aggregate: 'sum', field: params.field, total, recordCount: filtered.length } });
        }
        case 'avg': {
          if (!params.field) return Promise.resolve({ ok: false, summary: `حدد field عشان تعمل average (مثلاً "total").` });
          const total = filtered.reduce((s, r) => s + (Number(r[params.field]) || 0), 0);
          const avg = filtered.length > 0 ? total / filtered.length : 0;
          return Promise.resolve({ ok: true, summary: `متوسط ${params.field} في ${col} = ${avg.toFixed(2)} (من ${filtered.length} سجل)`, data: { aggregate: 'avg', field: params.field, average: avg, recordCount: filtered.length } });
        }
        case 'list': {
          let results = [...filtered];
          if (params.sortBy && results.length > 0 && results[0][params.sortBy] !== undefined) {
            const desc = (params.sortOrder || 'desc').toLowerCase() !== 'asc';
            results.sort((a, b) => {
              const av = a[params.sortBy], bv = b[params.sortBy];
              if (typeof av === 'number' && typeof bv === 'number') return desc ? bv - av : av - bv;
              return desc ? String(bv).localeCompare(String(av)) : String(av).localeCompare(String(bv));
            });
          }
          results = results.slice(0, limit);
          return Promise.resolve({ ok: true, data: results, summary: `لقيت ${filtered.length} سجل في ${col}${filtered.length <= limit ? '' : '. بظهر ' + results.length + ' منهم'}.` });
        }
        default: {
          return Promise.resolve({ ok: true, data: { count: filtered.length, collection: col }, summary: `عدد ${col}: ${filtered.length}${filtered.length === allRecords.length ? '' : ' (من أصل ' + allRecords.length + ')'}` });
        }
      }
    }

    case 'chat':
      return Promise.resolve({ ok: true, summary: params.message || 'مرحبا! أنا مساعد ERP بتاعك. أقدر أعمل فواتير، عروض أسعار، منتجات مخازن، إيصالات، عملاء، و كمان أدور على أي بيانات. تقدر تكلمني بالعامية المصرية — جرب تقولي "اعمل فاتورة لـ أحمد" مثلاً!' });

    default:
      return Promise.resolve({ ok: false, summary: 'Unknown operation' });
  }
}

// Purchase invoice extraction: returns a normalized draft only. The user
// reviews it in Purchase Costs; this route never writes any collection.
router.post('/purchase-document', aiLimiter, requireAuth, async (req, res) => {
  try {
    const invoice = await extractPurchaseDocument({
      pages: req.body && req.body.pages,
      text: req.body && req.body.text,
      textKind: req.body && req.body.textKind,
      prompt: req.body && (req.body.prompt || req.body.command)
    });
    res.json({ ok: true, invoice });
  } catch (e) {
    const code = aiClient.classifyAiError(e.status, e.body || e.message);
    res.status(400).json({ ok: false, error: e.message, code: code || undefined });
  }
});

router.post('/', aiLimiter, requireAuth, async (req, res) => {
  try {
    const { command, image, prompt: userPrompt, text, textKind } = req.body;
    // Local OCR fallback: when the provider's vision service is down the
    // browser reads the image itself (tesseract.js) and retries as text.
    const ocrText = textKind === 'ocr' && typeof text === 'string' && text.trim() ? text.trim() : '';

    if (!command && !image && !ocrText) {
      return res.status(400).json({ ok: false, error: 'Command or image is required' });
    }

    const aiConfig = getAiConfig();
    if (!aiConfig.apiKey) {
      return res.status(400).json({ ok: false, error: 'AI not configured.' });
    }

    // ── Image analysis (vision) flow ──
    if (image || ocrText) {
      const instruction = userPrompt || command || 'Read and transcribe all visible text in this image.';
      if (image) {
        if (typeof image !== 'string' || !/^data:image\/(png|jpe?g|gif|webp);base64,/.test(image.slice(0, 100))) {
          return res.status(400).json({ ok: false, error: 'Invalid image. Must be a data:image/* base64 URL.' });
        }
        if (Math.floor(image.length * 3 / 4) > 8 * 1024 * 1024) {
          return res.status(400).json({ ok: false, error: 'Image too large (max 8MB).' });
        }
        await logger.info('ai_agent.vision_request', { imgLen: image.length, imgStart: image.slice(0, 60), model: aiConfig.model });
      } else {
        await logger.info('ai_agent.ocr_request', { textLen: ocrText.length, model: aiConfig.model });
      }
      const visionSystemPrompt = `You are a text transcription assistant for OPTECH ERP system. Carefully examine EVERY part of the image and transcribe ALL visible text characters exactly as written — including Arabic, English, numbers, and symbols.

CRITICAL: Transcribe the text EXACTLY as it appears. If a business card has a name in Arabic, put it in the "name" field. If it has a company name, put it in "company". Do not skip any text.

Return ONLY a JSON object with these fields (use null for missing):
{
  "name": "Full name of the person exactly as shown (Arabic or English)",
  "company": "Company or organization name exactly as shown",
  "phone": "Phone number exactly as shown — include country code if visible",
  "email": "Email address exactly as shown",
  "address": "Postal or physical address exactly as shown",
  "website": "Website URL exactly as shown",
  "notes": "ALL other visible text that doesn't fit the fields above — transcribe it all here",
  "description": "Brief summary of what this image contains"
}`;

      // One shared client: reasoning-sized budget, 90s timeout, and a
      // fallback to the model's reasoning text when the answer is empty.
      let visionParsed;
      let visionRaw;
      try {
        // Image → vision model with the picture attached; OCR text → text
        // model with plain text only (no vision service involved).
        ({ parsed: visionParsed, raw: visionRaw } = await completeJson({
          messages: [
            { role: 'system', content: visionSystemPrompt },
            {
              role: 'user',
              content: image
                ? [
                    { type: 'text', text: instruction },
                    { type: 'image_url', image_url: { url: image, detail: 'high' } }
                  ]
                : [{ type: 'text', text: instruction + '\n\n' + ocrText }]
            }
          ],
          temperature: 0.1,
          maxTokens: REASONING_TOKEN_BUDGET,
          config: { endpoint: aiConfig.endpoint, apiKey: aiConfig.apiKey, model: image ? (aiConfig.visionModel || aiConfig.model) : aiConfig.model }
        }));
      } catch (e) {
        if (e.raw !== undefined) {
          return res.json({ ok: false, error: 'Failed to parse AI vision response', raw: String(e.raw).slice(0, 500) });
        }
        const visionCode = aiClient.classifyAiError(e.status, e.body || e.message);
        await logger.error('ai_agent.image_api_error', { message: e.message, code: visionCode });
        return res.status(502).json({ ok: false, error: 'AI vision API error: ' + e.message.slice(0, 200), code: visionCode || undefined });
      }

      const parsed = visionParsed;

      await logger.info('ai_agent.vision_raw_response', { raw: String(visionRaw || '').slice(0, 800) });
      const p = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k.toLowerCase(), v]));
      const a2s = (v) => Array.isArray(v) ? v.filter(Boolean).join(', ') : (v || '');
      const pd = { name: a2s(p.name || p.fullname || p.full_name || p.person || p.contact), company: a2s(p.company || p.organization || p.org), phone: a2s(p.phone || p.telephone || p.mobile || p.tel || p.numbers || p.phones || p.phone_numbers), email: a2s(p.email || p.mail || p.emails), address: a2s(p.address || p.addr || p.location), website: a2s(p.website || p.web || p.url || p.site), notes: a2s(p.notes || p.note || p.other || p.text || p.extra || p.raw || p.content), description: a2s(p.description || p.desc || p.summary || p.caption) };
      await logger.info('ai_agent.vision_parsed', { parsed: JSON.stringify(pd).slice(0, 500) });

      const hasData = pd.name || pd.company || pd.phone || pd.email || pd.address || pd.website || (pd.notes && pd.notes.length > 5);
      if (!hasData) {
        return res.json({ ok: false, error: 'Could not extract contact information from this image. Try a clearer photo of a business card or document with visible details.', raw: String(visionRaw || '').slice(0, 800) });
      }

      await logger.info('ai_agent.image_analyzed', { name: pd.name, hasPhone: !!pd.phone, hasEmail: !!pd.email });
      return res.json({ ok: true, data: pd, raw: String(visionRaw || '').slice(0, 800), message: `تم استخراج البيانات من الصورة${pd.name ? ': ' + pd.name : ''}` });
    }

    // ── Text command flow ──
    const systemPrompt = buildSystemPrompt();

    // Same shared client as the vision flow: reasoning-sized budget, a
    // 90-second timeout, and a fallback to the model's reasoning text when
    // it answers with an empty content (reasoning models do that when the
    // token budget runs out inside their thinking).
    let parsed;
    let rawContent;
    try {
      ({ parsed, raw: rawContent } = await completeJson({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: command }
        ],
        temperature: 0.1,
        maxTokens: REASONING_TOKEN_BUDGET,
        config: { endpoint: aiConfig.endpoint, apiKey: aiConfig.apiKey, model: aiConfig.model }
      }));
    } catch (e) {
      if (e.raw !== undefined) {
        return res.json({ ok: false, error: 'Failed to parse AI response', raw: String(e.raw).slice(0, 500) });
      }
      await logger.error('ai_agent.api_error', { message: e.message });
      return res.status(502).json({ ok: false, error: 'AI API error: ' + e.message.slice(0, 200) });
    }

    await logger.info('ai_agent.raw_response', { raw: String(rawContent || '').slice(0, 800) });

    if (!parsed.tool || parsed.tool === 'unknown') {
      const fallback = 'أهلاً! 👋 أقدر أساعدك في إدارة نظام ERP. جرب أوامر زي:\n- "اعمل فاتورة لـ أحمد، 1x شاشة بـ 79000 ج"\n- "ضيف منتج مخزن: لابتوب Dell، SKU LT-001"\n- "ضيف عميل محتمل: محمد علي من شركة ABC"\n- "وريني كل العملاء"\n- "سجل نشاط: كلمت العميل بخصوص المشروع"\n\nكمان أقدر أجاوب على أسئلتك:\n- "إيه هي أقسام السيستم؟"\n- "كام فاتورة متأخرة؟"\n- "إجمالي الفواتير كام؟"\n- "وريني آخر 5 فواتير"\n- "كام منتج في المخزن؟"';
      return res.json({ ok: true, message: parsed.summary ? `ماقدرتش أنفذ الطلب ده، بس أقدر أساعدك في الآتي:\n${fallback}` : fallback });
    }

    const result = await executeTool(parsed.tool, parsed.params || {}, req.user);

    await logger.info('ai_agent.executed', { tool: parsed.tool, summary: result.summary });

    if (result.pending) {
      return res.json({ ok: true, pending: true, confirmToken: result.confirmToken, message: result.summary, pendingInfo: result.pendingInfo });
    }
    if (result.exportData) {
      return res.json({ ok: true, exportData: result.exportData, exportFilename: result.exportFilename, exportMime: result.exportMime, message: result.summary });
    }
    res.json({ ok: result.ok, message: result.summary, data: result.data || result.record });
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ ok: false, error: 'AI request timed out after 90 seconds.' });
    }
    await logger.error('ai_agent.error', { message: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/confirm', aiLimiter, requireAdmin, async (req, res) => {
  try {
    const { confirmToken } = req.body;
    if (!confirmToken) {
      return res.status(400).json({ ok: false, error: 'confirmToken is required' });
    }
    const pending = pendingDeletions.get(confirmToken);
    if (!pending) {
      return res.status(404).json({ ok: false, error: 'Confirmation token not found or expired. Please try the delete command again.' });
    }
    // Re-check permissions at confirm time (defense in depth — tokens are
    // scoped to the requester's session, but the guard is cheap).
    if (!canWriteCollection(req.user, pending.collection)) {
      pendingDeletions.delete(confirmToken);
      return res.status(403).json({ ok: false, error: 'Access denied: missing ' + moduleFor(pending.collection) + ' permission' });
    }
    pendingDeletions.delete(confirmToken);
    const { collection, ids } = pending;
    const records = db.collection(collection);
    const idSet = new Set(ids);
    let removed = 0;
    for (let i = records.length - 1; i >= 0; i--) {
      if (idSet.has(records[i].id)) {
        records.splice(i, 1);
        removed++;
      }
    }
    if (removed === 0) {
      return res.json({ ok: false, error: 'Record(s) no longer exist.' });
    }
    await db.write();
    await logger.info('ai_agent.delete_confirmed', { collection, count: removed, ids });
    const label = collection.slice(0, -1);
    res.json({ ok: true, message: `✅ ${removed} ${label}(s) deleted successfully.` });
  } catch (err) {
    await logger.error('ai_agent.confirm_error', { message: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
// Shared with the WhatsApp assistant (server/lib/wa-ai.js): the same
// JSON-tool executor and config resolution, no duplicated logic.
module.exports.executeTool = executeTool;
module.exports.getAiConfig = getAiConfig;
