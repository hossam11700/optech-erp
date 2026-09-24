const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth, requireAdmin } = require('../middleware/requireAuth');

const router = Router();

const CFG_KEY = 'odoo_config';

function getConfig() {
  const col = db.collection(CFG_KEY);
  return col.find(x => x.id === 'odoo_config') || {};
}

function setConfig(data) {
  const col = db.collection(CFG_KEY);
  const idx = col.findIndex(x => x.id === 'odoo_config');
  const rec = { id: 'odoo_config', ...data };
  if (idx >= 0) col[idx] = rec;
  else col.push(rec);
  db.write();
  return rec;
}

function maskConfig(cfg) {
  const c = { ...cfg };
  if (c.password) c.password = c.password.slice(0, 2) + '••••' + c.password.slice(-2);
  return c;
}

let _odooSession = null;

async function odooLogin() {
  const cfg = getConfig();
  if (!cfg.host || !cfg.database || !cfg.username || !cfg.password) {
    throw new Error('Odoo not configured');
  }
  const baseUrl = cfg.host.replace(/\/+$/, '');
  const res = await fetch(baseUrl + '/web/session/authenticate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0', method: 'call',
      params: { db: cfg.database, login: cfg.username, password: cfg.password },
      id: Date.now()
    })
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.data?.message || data.error.message || 'Odoo request failed');
  const setCookieHeader = res.headers.get('set-cookie') || '';
  let finalCookie = '';
  if (typeof res.headers.getSetCookie === 'function') {
    finalCookie = res.headers.getSetCookie()
      .map(c => c.split(';')[0].trim())
      .join('; ');
  } else {
    finalCookie = setCookieHeader.split(',')
      .map(part => part.split(';')[0].trim())
      .filter(p => p)
      .join('; ');
  }
  const uid = data.result?.uid;
  if (!uid) throw new Error('Odoo authentication failed');
  _odooSession = { cookie: finalCookie, uid };
  logger.info('odoo.login', { uid, cookiePresent: !!finalCookie });
  return _odooSession;
}

async function odooFetch(model, method, args, kwargs, _retries = 2) {
  if (!_odooSession) await odooLogin();
  const cfg = getConfig();
  const baseUrl = cfg.host.replace(/\/+$/, '');
  const res = await fetch(baseUrl + '/web/dataset/call_kw', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': _odooSession.cookie },
    body: JSON.stringify({
      jsonrpc: '2.0', method: 'call',
      params: { model, method, args: args || [], kwargs: kwargs || {} },
      id: Date.now()
    })
  });
  const data = await res.json();
  if (data.error) {
    const msg = data.error.data?.message || data.error.message || 'Odoo request failed';
    if (_retries > 0 && (msg.includes('session') || msg.includes('AccessDenied') || msg.includes('Access Denied') || res.status === 401)) {
      _odooSession = null;
      await odooLogin();
      return odooFetch(model, method, args, kwargs, _retries - 1);
    }

    if (msg.includes('AccessDenied') || msg.includes('Access Denied')) {
      throw new Error(`Odoo Permission Error (${model}.${method}): The authenticated user does not have sufficient access rights to perform this action. Please check "Settings -> Users & Companies -> Users" in Odoo and ensure the user has the required groups and Access Rights for the "${model}" model.`);
    }
    throw new Error(`Odoo API error (${model}.${method}): ` + msg);
  }
  return data.result;
}

// ── Config ────────────────────────────────

router.get('/config', requireAuth, (req, res) => {
  res.json({ ok: true, config: maskConfig(getConfig()) });
});

router.post('/config', requireAdmin, (req, res) => {
  const { host, database, username, password } = req.body;
  if (!host) return res.status(400).json({ ok: false, error: 'Host URL is required' });
  if (!database) return res.status(400).json({ ok: false, error: 'Database name is required' });
  if (!username) return res.status(400).json({ ok: false, error: 'Username is required' });
  if (!password) return res.status(400).json({ ok: false, error: 'Password is required' });
  let pwd = password;
  if (password.includes('••••')) {
    const existing = getConfig();
    if (existing.password) pwd = existing.password;
  }
  const cfg = setConfig({ host: host.replace(/\/+$/, ''), database, username, password: pwd });
  _odooSession = null;
  logger.info('odoo.config.saved', { host: cfg.host });
  res.json({ ok: true, config: maskConfig(cfg) });
});

// ── Test connection ───────────────────────

router.post('/test', requireAuth, async (req, res) => {
  try {
    _odooSession = null;
    const session = await odooLogin();
    // Use 'read' instead of 'name_get' as name_get is deprecated in Odoo 17+
    // and can cause "Access Denied" errors in some configurations.
    const userRecords = await odooFetch('res.users', 'read', [[session.uid], ['name']]);
    const label = (Array.isArray(userRecords) && userRecords[0]?.name) ? userRecords[0].name : ('uid ' + session.uid);
    res.json({ ok: true, message: 'Connected to Odoo: ' + label });
  } catch (e) {
    logger.warn('odoo.test.failed', e.message);
    res.status(400).json({ ok: false, error: 'Odoo: ' + e.message });
  }
});

// ── Sync products (ERP → Odoo) ─────

router.post('/sync/products', requireAuth, async (req, res) => {
  try {
    const items = db.collection('inventory') || [];
    let created = 0, updated = 0, errors = 0;
    for (const item of items) {
      try {
        const productData = {
          name: item.name,
          default_code: item.sku || undefined,
          list_price: item.salePrice || 0,
          description_sale: item.description || '',
          type: 'product',
        };
        if (item.sku) {
          const existing = await odooFetch('product.template', 'search', [[['default_code', '=', item.sku]]]);
          if (Array.isArray(existing) && existing.length > 0) {
            await odooFetch('product.template', 'write', [existing, productData]);
            updated++;
          } else {
            await odooFetch('product.template', 'create', [productData]);
            created++;
          }
        } else {
          await odooFetch('product.template', 'create', [productData]);
          created++;
        }
      } catch (e) {
        logger.warn('odoo.sync.product.error', { item: item.name, error: e.message });
        errors++;
      }
    }
    const cfg = getConfig();
    cfg.lastSyncProducts = new Date().toISOString();
    setConfig(cfg);
    logger.info('odoo.sync.products', { created, updated, errors });
    res.json({ ok: true, message: `Products synced: ${created} created, ${updated} updated, ${errors} errors` });
  } catch (e) {
    logger.error('odoo.sync.products.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Sync customers (ERP → Odoo) ────

router.post('/sync/customers', requireAuth, async (req, res) => {
  try {
    const customers = db.collection('customers') || [];
    let created = 0, updated = 0, errors = 0;
    for (const c of customers) {
      try {
        const partnerData = {
          name: c.name || '',
          email: c.email || undefined,
          phone: c.phone || undefined,
          company_name: c.company || undefined,
          city: c.city || undefined,
        };
        if (c.email) {
          const existing = await odooFetch('res.partner', 'search', [[['email', '=', c.email]]]);
          if (Array.isArray(existing) && existing.length > 0) {
            await odooFetch('res.partner', 'write', [existing, partnerData]);
            updated++;
          } else {
            await odooFetch('res.partner', 'create', [partnerData]);
            created++;
          }
        } else {
          await odooFetch('res.partner', 'create', [partnerData]);
          created++;
        }
      } catch (e) {
        logger.warn('odoo.sync.customer.error', { customer: c.name, error: e.message });
        errors++;
      }
    }
    const cfg = getConfig();
    cfg.lastSyncCustomers = new Date().toISOString();
    setConfig(cfg);
    logger.info('odoo.sync.customers', { created, updated, errors });
    res.json({ ok: true, message: `Customers synced: ${created} created, ${updated} updated, ${errors} errors` });
  } catch (e) {
    logger.error('odoo.sync.customers.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Sync products (Odoo → ERP) ─────

router.post('/sync/products/import', requireAuth, async (req, res) => {
  logger.info('odoo.import.products.start');
  try {
    const ids = await odooFetch('product.template', 'search', [[]], { limit: 10000 });
    const products = await odooFetch('product.template', 'read', [ids, ['name', 'default_code', 'list_price', 'standard_price', 'qty_available', 'description_sale', 'categ_id']]);
    let imported = 0, updated = 0, errors = 0;
    const inventory = db.collection('inventory');
    for (const p of products) {
      try {
        const existing = inventory.findIndex(x => x.sku && x.sku.toLowerCase() === (p.default_code || '').toLowerCase());
        const catName = p.categ_id ? (await odooFetch('product.category', 'read', [[p.categ_id[0]], ['name']])) : null;
        const rec = {
          name: p.name || '',
          sku: p.default_code || '',
          category: (Array.isArray(catName) && catName[0]) ? catName[0].name : '',
          unit: 'pcs',
          costPrice: p.standard_price || 0,
          salePrice: p.list_price || 0,
          currentStock: p.qty_available || 0,
          minStock: 0,
          location: '',
          supplier: '',
          description: p.description_sale ? p.description_sale.replace(/<[^>]*>/g, '') : '',
        };
        if (existing >= 0) {
          inventory[existing] = { ...inventory[existing], ...rec, id: inventory[existing].id, created: inventory[existing].created };
          updated++;
        } else {
          const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          rec.id = id;
          rec.created = new Date().toLocaleDateString();
          inventory.push(rec);
          imported++;
        }
      } catch (e) {
        logger.warn('odoo.import.product.error', { product: p.name, error: e.message });
        errors++;
      }
    }
    await db.write();
    const cfg = getConfig();
    cfg.lastSyncProductsImport = new Date().toISOString();
    setConfig(cfg);
    logger.info('odoo.sync.products.import', { imported, updated, errors });
    res.json({ ok: true, message: `Products imported: ${imported} created, ${updated} updated, ${errors} errors` });
  } catch (e) {
    logger.error('odoo.sync.products.import.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── List Odoo orders ───────────────

router.get('/orders', requireAuth, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = Math.min(parseInt(req.query.per_page) || 20, 100);
    const ids = await odooFetch('sale.order', 'search', [[]], { offset: (page - 1) * perPage, limit: perPage, order: 'id desc' });
    const orders = ids.length ? await odooFetch('sale.order', 'read', [ids, ['name', 'partner_id', 'amount_total', 'date_order', 'state', 'order_line', 'note']]) : [];
    res.json({ ok: true, orders: Array.isArray(orders) ? orders : [], page, perPage });
  } catch (e) {
    logger.warn('odoo.orders.list.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Check for new orders (polling) ──

router.get('/orders/check', requireAuth, async (req, res) => {
  try {
    const cfg = getConfig();
    const lastChecked = cfg.lastCheckedOrderId || 0;
    const ids = await odooFetch('sale.order', 'search', [[['id', '>', lastChecked]]], { limit: 10, order: 'id desc' });
    const orders = ids.length ? await odooFetch('sale.order', 'read', [ids, ['id', 'name', 'partner_id', 'amount_total', 'date_order', 'state']]) : [];
    const maxId = ids.reduce((m, id) => Math.max(m, id), 0);
    cfg.lastCheckedOrderId = maxId;
    setConfig(cfg);
    const newOrders = lastChecked > 0 ? (Array.isArray(orders) ? orders : []) : [];
    logger.info('odoo.orders.check', { lastChecked, maxId, newCount: newOrders.length });
    res.json({ ok: true, orders: newOrders });
  } catch (e) {
    logger.warn('odoo.orders.check.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Get single order detail ─────────

router.get('/orders/:id', requireAuth, async (req, res) => {
  try {
    const order = await odooFetch('sale.order', 'read', [[parseInt(req.params.id)], ['name', 'partner_id', 'amount_total', 'date_order', 'state', 'order_line', 'note', 'invoice_ids', 'payment_term_id']]);
    if (!order || !order.length) return res.status(404).json({ ok: false, error: 'Order not found' });
    const o = order[0];
    if (o.partner_id) {
      const partner = await odooFetch('res.partner', 'read', [[o.partner_id[0]], ['name', 'email', 'phone', 'street', 'city', 'country_id']]);
      o.partner = Array.isArray(partner) ? partner[0] : null;
    }
    if (o.order_line && o.order_line.length) {
      const lines = await odooFetch('sale.order.line', 'read', [o.order_line, ['product_id', 'name', 'product_uom_qty', 'price_unit', 'price_subtotal']]);
      o.line_items = Array.isArray(lines) ? lines : [];
    }
    res.json({ ok: true, order: o });
  } catch (e) {
    logger.warn('odoo.order.detail.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Import Odoo order as invoice ───

router.post('/orders/:id/import', requireAuth, async (req, res) => {
  try {
    const result = await odooFetch('sale.order', 'read', [[parseInt(req.params.id)], ['name', 'partner_id', 'amount_total', 'date_order', 'order_line', 'note']]);
    if (!result || !result.length) return res.status(404).json({ ok: false, error: 'Order not found' });
    const order = result[0];
    let partnerName = 'Guest';
    if (order.partner_id) {
      const partner = await odooFetch('res.partner', 'read', [[order.partner_id[0]], ['name', 'email', 'phone', 'street', 'city', 'country_id']]);
      if (Array.isArray(partner) && partner[0]) partnerName = partner[0].name || 'Guest';
    }
    let lineItems = [];
    if (order.order_line && order.order_line.length) {
      const lines = await odooFetch('sale.order.line', 'read', [order.order_line, ['name', 'product_uom_qty', 'price_unit']]);
      lineItems = (Array.isArray(lines) ? lines : []).map(it => ({
        desc: it.name || 'Item',
        qty: it.product_uom_qty || 1,
        price: it.price_unit || 0
      }));
    }
    const invoice = {
      id: 'ODOO-' + order.id,
      client: partnerName,
      phone: '',
      date: order.date_order ? order.date_order.slice(0, 10) : new Date().toISOString().slice(0, 10),
      due: '',
      total: parseFloat(order.amount_total) || 0,
      _items: lineItems,
      _tax: 0, _ship: 0, _inst: 0, _instVal: 0, _disc: 0, _discVal: 0,
      _paid: parseFloat(order.amount_total) || 0,
      _terms: [],
      _odoo_order_id: order.id,
      _odoo_order_name: order.name,
      created: new Date().toLocaleDateString()
    };
    const col = db.collection('invoices');
    if (!col.find(x => x.id === invoice.id)) {
      col.push(invoice);
    } else {
      const idx = col.findIndex(x => x.id === invoice.id);
      col[idx] = invoice;
    }
    await db.write();
    logger.info('odoo.order.imported', { orderId: order.id, invoiceId: invoice.id });
    res.json({ ok: true, message: 'Order ' + (order.name || '#' + order.id) + ' imported as invoice ' + invoice.id, invoice });
  } catch (e) {
    logger.warn('odoo.order.import.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

module.exports = router;
module.exports.odooFetch = odooFetch;
module.exports.getConfig = getConfig;
module.exports.setConfig = setConfig;
module.exports.logger = logger;
