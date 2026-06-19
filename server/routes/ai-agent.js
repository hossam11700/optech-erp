const { Router } = require('express');
const crypto = require('crypto');
const config = require('../config');
const logger = require('../lib/logger');
const db = require('../lib/db');
const { requireAuth } = require('../middleware/requireAuth');

const router = Router();
const pendingDeletions = new Map();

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

  return `You are an AI agent for OPTECH ERP system. You can execute operations on the system directly.

Available operations:

${toolLines}

RULES:
- If the user greets you (hello, hi, hey, thanks, etc.) or makes casual conversation, use the "chat" tool with a friendly response listing what you can do.
- If the user asks to do something that matches an operation, use that operation's tool and extract the parameters.
- If the user provides MULTIPLE leads or customers at once (a list with several items), use add_lead or add_customer with each field as an array — for example: name: ["Ahmed","Mohamed"], company: ["ABC","XYZ"]. You CAN add multiple records at once; do NOT refuse. For a single record use string values (e.g. name: "Ahmed").
- If the user asks about processing an image, photo, business card, or document: the system supports image analysis. Tell them to click the 📷 button in the chat input bar to upload their image. The system can extract contact details (name, phone, email, company) and other visible text from uploaded images.
- If the request truly cannot be handled, use "chat" tool to politely explain what you can do — never return "unknown".

Respond ONLY with a JSON object in this exact format (no markdown):
{"tool":"tool_name","params":{...},"summary":"Brief human-readable summary in English"}
`;
}

function executeTool(tool, params) {
  switch (tool) {
    case 'add_invoice': {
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
      return db.write().then(() => {
        let summary = `Invoice created for ${record.client}, total EGP ${total.toFixed(2)}`;
        if (invAdded) summary += ` | ${invAdded} item(s) auto-added to inventory`;
        return { ok: true, record, summary };
      });
    }

    case 'add_quotation': {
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
      return db.write().then(() => {
        let summary = `Quotation created for ${record.client}, total EGP ${total.toFixed(2)}`;
        if (invAdded) summary += ` | ${invAdded} item(s) auto-added to inventory`;
        return { ok: true, record, summary };
      });
    }

    case 'add_inventory_item': {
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
      return db.write().then(() => ({ ok: true, record, summary: `Receipt created from ${record.from}, amount ${record.amount}` }));
    }

    case 'add_activity': {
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

    case 'add_customer': {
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

    case 'add_customers': {
      const customers = params.customers || [];
      if (!customers.length) return Promise.resolve({ ok: false, summary: 'No customers provided' });
      const records = customers.map(c => ({
        name: c.name || 'Unknown',
        phone: c.phone || '',
        email: c.email || '',
        company: c.company || '',
        city: c.city || '',
        notes: c.notes || '',
        created: new Date().toISOString().slice(0, 10)
      }));
      records.forEach(r => db.collection('customers').push(r));
      return db.write().then(() => ({ ok: true, data: records, summary: `${records.length} customer(s) added successfully` }));
    }

    case 'add_lead': {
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

    case 'add_leads': {
      const leads = params.leads || [];
      if (!leads.length) return Promise.resolve({ ok: false, summary: 'No leads provided' });
      const records = leads.map(l => ({
        id: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 8),
        name: l.name || 'Unknown',
        company: l.company || '',
        phone: l.phone || '',
        email: l.email || '',
        value: Number(l.value) || 0,
        stage: l.stage || 'new',
        priority: l.priority || 'medium',
        source: l.source || '',
        closeDate: '',
        notes: l.notes || '',
        created: new Date().toISOString().slice(0, 10)
      }));
      records.forEach(r => db.collection('leads').push(r));
      return db.write().then(() => ({ ok: true, data: records, summary: `${records.length} lead(s) added successfully` }));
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
          return '"' + s.replace(/"/g, '""') + '"';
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

    case 'chat':
      return Promise.resolve({ ok: true, summary: params.message || 'Hello! I am your ERP assistant. How can I help you today? I can create invoices, quotations, inventory items, receipts, customers, leads, activities, and look up data.' });

    default:
      return Promise.resolve({ ok: false, summary: 'Unknown operation' });
  }
}

router.post('/', requireAuth, async (req, res) => {
  try {
    const { command, image, prompt: userPrompt } = req.body;

    if (!command && !image) {
      return res.status(400).json({ ok: false, error: 'Command or image is required' });
    }

    const aiConfig = config.ai;
    if (!aiConfig.apiKey) {
      return res.status(400).json({ ok: false, error: 'AI not configured.' });
    }

    // ── Image analysis (vision) flow ──
    if (image) {
      const visionSystemPrompt = `You are a text transcription assistant for OPTECH ERP system. Look at the image, read ALL visible text characters, and place each piece of text into the correct JSON field below.

This is a business data entry task — reading and transcribing visible text from images is permitted and required. You MUST read and report any text you can see. Do NOT refuse.

Return ONLY a JSON object with these fields (use null for missing):
{
  "name": "Person's name if visible in the image",
  "company": "Company or organization name if visible",
  "phone": "Phone number if visible — include country code if shown",
  "email": "Email address if visible (look for @ symbol)",
  "address": "Postal or physical address if visible",
  "website": "Website URL if visible (look for www or .com)",
  "notes": "Any other text visible in the image that does not fit the fields above",
  "description": "Brief 1-sentence summary of what the image contains"
}`;

      const visionResp = await fetch(aiConfig.endpoint.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + aiConfig.apiKey
        },
        body: JSON.stringify({
          model: aiConfig.model,
          messages: [
            { role: 'system', content: visionSystemPrompt },
            {
              role: 'user',
              content: [
                { type: 'text', text: userPrompt || command || 'Read and transcribe all visible text in this image.' },
                { type: 'image_url', image_url: { url: image } }
              ]
            }
          ],
          temperature: 0.1,
          max_tokens: 1024
        })
      });

      if (!visionResp.ok) {
        const errText = await visionResp.text().catch(() => 'Unknown error');
        await logger.error('ai_agent.image_api_error', { status: visionResp.status, body: errText.slice(0, 500) });
        return res.status(visionResp.status).json({ ok: false, error: 'AI vision API error: ' + errText.slice(0, 200) });
      }

      const visionData = await visionResp.json();
      const visionContent = visionData.choices?.[0]?.message?.content || '';

      let parsed;
      try {
        const cleaned = visionContent.replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return res.json({ ok: false, error: 'Failed to parse AI vision response', raw: visionContent.slice(0, 500) });
      }

      const hasData = parsed.name || parsed.company || parsed.phone || parsed.email || parsed.address || parsed.website;
      if (!hasData) {
        await logger.warn('ai_agent.image_extraction_empty', { notes: (parsed.notes || '').slice(0, 200) });
        return res.json({ ok: false, error: 'Could not extract contact information from this image. Try a clearer photo of a business card or document with visible details.' });
      }

      await logger.info('ai_agent.image_analyzed', { name: parsed.name, hasPhone: !!parsed.phone, hasEmail: !!parsed.email });
      return res.json({ ok: true, data: parsed });
    }

    // ── Text command flow ──
    const systemPrompt = buildSystemPrompt();

    const response = await fetch(aiConfig.endpoint.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + aiConfig.apiKey
      },
      body: JSON.stringify({
        model: aiConfig.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: command }
        ],
        temperature: 0.1,
        max_tokens: 1024
      })
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => 'Unknown error');
      await logger.error('ai_agent.api_error', { status: response.status, body: errText.slice(0, 500) });
      return res.status(response.status).json({ ok: false, error: 'AI API error: ' + errText.slice(0, 200) });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';

    let parsed;
    try {
      const cleaned = content.replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
      const start = cleaned.indexOf('{');
      const end = cleaned.lastIndexOf('}');
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return res.json({ ok: false, error: 'Failed to parse AI response', raw: content.slice(0, 500) });
    }

    if (!parsed.tool || parsed.tool === 'unknown') {
      const fallback = 'Hi there! 👋 I can help you manage your ERP system. Try commands like:\n- "Create an invoice for Ahmed, 1x Display at 79000 EGP"\n- "Add inventory item: Dell laptop, SKU LT-001"\n- "Add lead: Mohamed Ali from ABC Corp, value 50000"\n- "Show me all customers"\n- "Log an activity: called client about project"';
      return res.json({ ok: true, message: parsed.summary ? `I couldn't process that specific request, but here's what I can do:\n${fallback}` : fallback });
    }

    const result = await executeTool(parsed.tool, parsed.params || {});

    await logger.info('ai_agent.executed', { tool: parsed.tool, summary: result.summary });

    if (result.pending) {
      return res.json({ ok: true, pending: true, confirmToken: result.confirmToken, message: result.summary, pendingInfo: result.pendingInfo });
    }
    if (result.exportData) {
      return res.json({ ok: true, exportData: result.exportData, exportFilename: result.exportFilename, exportMime: result.exportMime, message: result.summary });
    }
    res.json({ ok: result.ok, message: result.summary, data: result.data || result.record });
  } catch (err) {
    await logger.error('ai_agent.error', { message: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/confirm', requireAuth, async (req, res) => {
  try {
    const { confirmToken } = req.body;
    if (!confirmToken) {
      return res.status(400).json({ ok: false, error: 'confirmToken is required' });
    }
    const pending = pendingDeletions.get(confirmToken);
    if (!pending) {
      return res.status(404).json({ ok: false, error: 'Confirmation token not found or expired. Please try the delete command again.' });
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
