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

/* ── Auth mode ──────────────────────────────────────────────────────────────
   Odoo 19 replaced "log in with a password" for integrations with an API
   key sent as a bearer token against the JSON-2 endpoint. The credential we
   had stored IS such a key (40 hex chars) — it was being sent to the legacy
   password login, Odoo rejected it with AccessDenied, and the retry loop
   kept re-authenticating until Odoo's own login cooldown ("Too many login
   failures") locked the database.

   A 40-hex credential is therefore treated as an API key; anything else is
   treated as a password for older instances (self-hosted Odoo <= 18), which
   still use the session login. `authMode` in the settings overrides the
   detection. */
function _isApiKey(secret) {
  return /^[0-9a-f]{40}$/i.test(String(secret || '').trim());
}

function _authMode(cfg) {
  const mode = (cfg && cfg.authMode) || 'auto';
  if (mode === 'key' || mode === 'password') return mode;
  return _isApiKey(cfg && cfg.password) ? 'key' : 'password';
}

/* ── JSON-2 transport (Odoo 19) ─────────────────────────────────────────────
   POST {host}/json/2/{model}/{method}
   Authorization: bearer <API key>
   X-Odoo-Database: <database>
   Body: the method's arguments, all NAMED (plus ids / context). */
function _json2Error(model, method, status, data) {
  const name = (data && data.name) || '';
  const msg = (data && data.message) || ('HTTP ' + status);
  if (status === 401) {
    if (/apikey|api key/i.test(msg + ' ' + name)) {
      return new Error(`Odoo API key rejected (${model}.${method}): ${msg}. Create a new API key in Odoo (Preferences -> Account Security -> New API Key) and paste it into the Odoo settings.`);
    }
    return new Error(`Odoo authentication failed (${model}.${method}): ${msg}. Check the API key, the database name and the host URL.`);
  }
  if (status === 403 || /AccessError|AccessDenied/i.test(name + ' ' + msg)) {
    return new Error(`Odoo Permission Error (${model}.${method}): ${msg}. The Odoo user needs the rights for "${model}" — check Settings -> Users & Companies -> Users.`);
  }
  if (status === 422) {
    return new Error(`Odoo rejected the request (${model}.${method}): ${msg}`);
  }
  return new Error(`Odoo API error (${model}.${method}): ${msg}`);
}

/* `opts.key` overrides the bearer token (used to verify a freshly minted
   key before it replaces the stored one). `null` and `false` are kept in the
   body: Odoo's key API needs an explicit null scope (a global key) and an
   explicit null expiration date (a key that never expires). */
async function odooCall(model, method, params, opts = {}) {
  const cfg = getConfig();
  const key = opts.key || cfg.password;
  if (!cfg.host || !cfg.database || !key) throw new Error('Odoo not configured');
  const baseUrl = cfg.host.replace(/\/+$/, '');
  const body = {};
  Object.keys(params || {}).forEach(k => {
    if (params[k] !== undefined) body[k] = params[k];
  });
  const res = await fetch(baseUrl + '/json/2/' + model + '/' + method, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'bearer ' + key,
      'X-Odoo-Database': cfg.database,
      'User-Agent': 'optech-erp/1.0'
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
  if (!res.ok) throw _json2Error(model, method, res.status, data);
  return data;
}

/* ── Legacy transport (Odoo <= 18): session login + call_kw ─────────────── */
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
  const data = await res.json().catch(() => ({}));
  if (data.error) {
    const msg = data.error.data?.message || data.error.message || 'Odoo request failed';
    if (/too many login failures/i.test(msg)) {
      throw new Error(`Odoo login is temporarily blocked: ${msg} — wait a minute, then check the credentials in the Odoo settings.`);
    }
    throw new Error(`Odoo login failed (invalid credentials): ${msg}`);
  }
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
  if (!uid) throw new Error('Odoo authentication failed — check the username and password.');
  _odooSession = { cookie: finalCookie, uid };
  logger.info('odoo.login', { uid, cookiePresent: !!finalCookie });
  return _odooSession;
}

async function odooFetch(model, method, args, kwargs, _retried) {
  const retried = _retried === true;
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
  const data = await res.json().catch(() => ({}));
  if (data.error) {
    const msg = data.error.data?.message || data.error.message || 'Odoo request failed';
    const name = data.error.data?.name || '';
    const isAccess = /AccessError|AccessDenied|Access Denied/i.test(name + ' ' + msg);
    const sessionGone = /SessionExpired|Session Expired|user is not connected/i.test(msg + ' ' + name)
      || (res.status === 401 && !isAccess);

    /* Only a genuinely expired session is worth another login. Re-logging
       in on an access error is what hammered Odoo into the login cooldown. */
    if (sessionGone && !retried) {
      _odooSession = null;
      await odooLogin();
      return odooFetch(model, method, args, kwargs, true);
    }
    if (isAccess) {
      throw new Error(`Odoo Permission Error (${model}.${method}): ${msg}. The Odoo user needs the rights for "${model}" — check Settings -> Users & Companies -> Users.`);
    }
    throw new Error(`Odoo API error (${model}.${method}): ` + msg);
  }
  return data.result;
}

/* ── One call, either transport ───────────────────────────────────────────
   Named arguments everywhere (ids / domain / fields / vals / vals_list /
   limit / offset / order). JSON-2 uses them as-is; the legacy transport
   translates them into the positional call_kw signature. */
function _pick(obj, keys) {
  const out = {};
  keys.forEach(k => { if (obj[k] !== undefined && obj[k] !== null) out[k] = obj[k]; });
  return out;
}

function _legacyArgs(method, params) {
  const p = params || {};
  switch (method) {
    case 'search':
      return { args: [p.domain || []], kwargs: _pick(p, ['offset', 'limit', 'order', 'count']) };
    case 'search_read':
      return { args: [p.domain || [], p.fields || []], kwargs: _pick(p, ['offset', 'limit', 'order', 'count']) };
    case 'read':
      return { args: [p.ids || [], p.fields || []], kwargs: {} };
    case 'create':
      return { args: [p.vals_list || (p.vals ? [p.vals] : [])], kwargs: {} };
    case 'write':
      return { args: [p.ids || [], p.vals || {}], kwargs: {} };
    case 'unlink':
      return { args: [p.ids || []], kwargs: {} };
    default:
      return { args: [], kwargs: p };
  }
}

async function odooRpc(model, method, params) {
  const cfg = getConfig();
  if (_authMode(cfg) === 'key') return odooCall(model, method, params);
  const legacy = _legacyArgs(method, params);
  return odooFetch(model, method, legacy.args, legacy.kwargs);
}

// ── Config ────────────────────────────────

router.get('/config', requireAuth, (req, res) => {
  res.json({ ok: true, config: maskConfig(getConfig()) });
});

router.post('/config', requireAdmin, (req, res) => {
  const { host, database, username, password, authMode } = req.body;
  if (!host) return res.status(400).json({ ok: false, error: 'Host URL is required' });
  if (!database) return res.status(400).json({ ok: false, error: 'Database name is required' });
  if (!username) return res.status(400).json({ ok: false, error: 'Username is required' });
  if (!password) return res.status(400).json({ ok: false, error: 'Password or API key is required' });
  let pwd = password;
  if (password.includes('••••')) {
    const existing = getConfig();
    if (existing.password) pwd = existing.password;
  }
  const cfg = setConfig({
    host: host.replace(/\/+$/, ''),
    database,
    username,
    password: pwd,
    authMode: ['auto', 'key', 'password'].includes(authMode) ? authMode : 'auto'
  });
  _odooSession = null;
  logger.info('odoo.config.saved', { host: cfg.host, authMode: cfg.authMode });
  res.json({ ok: true, config: maskConfig(cfg) });
});

// ── Test connection ───────────────────────

router.post('/test', requireAuth, async (req, res) => {
  try {
    _odooSession = null;
    const cfg = getConfig();
    if (_authMode(cfg) === 'key') {
      /* Odoo 19: the API key identifies the user, so there is no session
         and no login attempt — nothing that can trip the login cooldown. */
      const ctx = await odooCall('res.users', 'context_get', {});
      const uid = ctx && ctx.uid;
      let label = uid ? ('uid ' + uid) : 'the API key owner';
      if (uid) {
        const recs = await odooCall('res.users', 'read', { ids: [uid], fields: ['name'] });
        if (Array.isArray(recs) && recs[0] && recs[0].name) label = recs[0].name;
      }
      res.json({ ok: true, message: 'Connected to Odoo as ' + label + ' (API key)' });
      return;
    }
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

// ── API key lifecycle ───────────────────

/* Odoo API keys expire. A key that expires silently kills the integration
   (the 2-minute order poll starts failing with 401) — so the ERP watches its
   own key and mints a replacement before that can happen.

   Odoo 19 supports this officially:
     POST /json/2/res.users.apikeys/generate  {key, scope, name, expiration_date}
     POST /json/2/res.users.apikeys/revoke    {key}
   `expiration_date: null` is stored as NULL → the key never expires (the ERP
   user is a system user, so Odoo's duration limits do not apply). The order
   is Odoo's own: generate the new key, store it, then revoke the previous one.
   Here the new key is additionally verified before the old one is touched. */
const KEY_ROTATION_WINDOW_DAYS = 14;

function _parseOdooDate(value) {
  if (!value) return null;
  const s = String(value).replace(' ', 'T');
  const d = new Date(/[Z+]/.test(s) ? s : s + 'Z');
  return isNaN(d.getTime()) ? null : d;
}

async function odooKeyStatus() {
  const cfg = getConfig();
  const mode = _authMode(cfg);
  const base = { authMode: mode, rotatedAt: cfg.keyRotatedAt || null };
  if (mode !== 'key') {
    return { ...base, status: 'unknown', active: null, keys: [] };
  }
  const ctx = await odooCall('res.users', 'context_get', {});
  const uid = ctx && ctx.uid;
  const ids = uid
    ? await odooCall('res.users.apikeys', 'search', { domain: [['user_id', '=', uid]] })
    : [];
  const recs = (ids && ids.length)
    ? await odooCall('res.users.apikeys', 'read', { ids, fields: ['name', 'create_date', 'expiration_date'] })
    : [];
  const keys = (recs || []).map(r => ({
    id: r.id,
    name: r.name,
    created: r.create_date || null,
    expires: r.expiration_date || null
  }));
  const name = cfg.keyName || 'ERP';
  const active = keys
    .filter(k => k.name === name)
    .sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')))[0] || null;

  let status = 'unknown';
  if (active) {
    if (!active.expires) {
      status = 'never';
    } else {
      const expires = _parseOdooDate(active.expires);
      const daysLeft = expires ? Math.floor((expires.getTime() - Date.now()) / 86400000) : null;
      active.daysLeft = daysLeft;
      if (daysLeft === null) status = 'unknown';
      else if (daysLeft <= 0) status = 'expired';
      else if (daysLeft <= KEY_ROTATION_WINDOW_DAYS) status = 'expiring';
      else status = 'ok';
    }
  }
  return { ...base, status, active, keys };
}

async function odooRotateKey() {
  const cfg = getConfig();
  if (_authMode(cfg) !== 'key') {
    throw new Error('API key rotation needs the Odoo 19 API-key mode (set Authentication to "API key").');
  }
  const oldKey = cfg.password;
  const name = cfg.keyName || 'ERP';

  /* scope: null → a global key (access to any rpc).
     expiration_date: null → stored as NULL → the key never expires. */
  const newKey = await odooCall('res.users.apikeys', 'generate', {
    key: oldKey, scope: null, name, expiration_date: null
  });
  if (!newKey || typeof newKey !== 'string') {
    throw new Error('Odoo did not return a new API key.');
  }

  /* Verify the new key BEFORE the old one is revoked — otherwise a broken
     key would take the whole integration down. */
  await odooCall('res.users', 'context_get', {}, { key: newKey });

  const next = { ...cfg, password: newKey, keyName: name, keyRotatedAt: new Date().toISOString() };
  setConfig(next);
  _odooSession = null;

  let warning = '';
  try {
    await odooCall('res.users.apikeys', 'revoke', { key: oldKey });
  } catch (e) {
    warning = ' (the previous key could not be revoked: ' + e.message + ')';
    logger.warn('odoo.key.revoke.failed', e.message);
  }
  logger.info('odoo.key.rotated', { name, at: next.keyRotatedAt });
  return {
    ok: true,
    message: 'New Odoo API key created (never expires); previous key revoked' + warning,
    status: 'never',
    rotatedAt: next.keyRotatedAt
  };
}

/* The watchdog: called on a timer by server/index.js. It rotates the key while
   it is still valid — Odoo can only mint a successor from a working key, so the
   replacement has to happen BEFORE the expiry. One attempt per tick, no retry
   storm, and the old key survives any failure. */
async function maybeRotateOdooKey() {
  const cfg = getConfig();
  if (!cfg.host || !cfg.database || !cfg.password) return { rotated: false, reason: 'not-configured' };
  if (_authMode(cfg) !== 'key') return { rotated: false, reason: 'not-in-key-mode' };
  try {
    const status = await odooKeyStatus();
    if (status.status !== 'expiring') return { rotated: false, reason: status.status };
    const out = await odooRotateKey();
    logger.info('odoo.key.auto_rotated', { at: out.rotatedAt });
    return { rotated: true, rotatedAt: out.rotatedAt };
  } catch (e) {
    logger.warn('odoo.key.rotate.failed', e.message);
    return { rotated: false, reason: e.message };
  }
}

router.get('/key/status', requireAuth, async (req, res) => {
  try {
    const st = await odooKeyStatus();
    res.json({ ok: true, ...st });
  } catch (e) {
    logger.warn('odoo.key.status.failed', e.message);
    res.status(400).json({ ok: false, error: 'Odoo: ' + e.message });
  }
});

router.post('/key/rotate', requireAdmin, async (req, res) => {
  try {
    const out = await odooRotateKey();
    res.json(out);
  } catch (e) {
    logger.warn('odoo.key.rotate.failed', e.message);
    res.status(400).json({ ok: false, error: 'Odoo: ' + e.message });
  }
});

// ── Website products (published on the Odoo website) ─────

/* The shop (optech-eg.com) IS the Odoo instance: what the customer sees is a
   `product.template` with `is_published = true`. These endpoints list those
   products and let the ERP edit them. */
const WEBSITE_PRODUCT_FIELDS = [
  'name', 'default_code', 'list_price', 'standard_price', 'qty_available',
  'description_sale', 'is_published', 'public_categ_ids', 'website_url', 'published_date',
  'seo_name', 'website_absolute_url'
];

/* The ONLY fields an update may touch. Everything else is rejected, so a
   stray request cannot rewrite stock, routes or internal categories of the
   live shop from the ERP. */
const WEBSITE_PRODUCT_WRITABLE = {
  name: 'name',
  sku: 'default_code',
  price: 'list_price',
  cost: 'standard_price',
  description: 'description_sale',
  published: 'is_published',
  image: 'image_1920',
  categoryIds: 'public_categ_ids',
  slug: 'seo_name'
};

/* The slug Odoo builds the public URL from. `website_url` itself is readonly
   and computed (ir.http._slug → _slugify), so the editable field is
   `seo_name` — Odoo lower-cases it and turns the spaces into dashes, and the
   ERP normalizes it the same way before writing it: what the user sees is
   what the shop publishes. */
function _normalizeSlug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/g, '');
}

function _websiteProductView(p, categoryNames, host) {
  const absolute = p.website_absolute_url || '';
  return {
    id: p.id,
    name: p.name || '',
    sku: p.default_code || '',
    price: typeof p.list_price === 'number' ? p.list_price : 0,
    cost: typeof p.standard_price === 'number' ? p.standard_price : 0,
    stock: typeof p.qty_available === 'number' ? p.qty_available : 0,
    image: host + '/web/image/product.template/' + p.id + '/image_128',
    imageLarge: host + '/web/image/product.template/' + p.id + '/image_1024',
    siteUrl: host,
    /* The public shop can live on another domain than the Odoo host. */
    siteOrigin: absolute ? absolute.replace(/\/shop\/.*$/, '') : host,
    url: p.website_url || '',
    absoluteUrl: absolute || (host + (p.website_url || '')),
    /* The editable part of the link (empty → Odoo builds it from the name). */
    slug: p.seo_name || '',
    categories: Array.isArray(p.public_categ_ids) ? p.public_categ_ids : [],
    categoryNames: categoryNames || [],
    published: !!p.is_published,
    publishedDate: p.published_date || null,
    description: p.description_sale || ''
  };
}

async function _websiteCategoryMap(catIds) {
  const ids = Array.from(new Set((catIds || []).filter(x => Number.isInteger(x))));
  if (!ids.length) return {};
  const cats = await odooRpc('product.public.category', 'read', { ids, fields: ['name'] });
  const map = {};
  (cats || []).forEach(c => { map[c.id] = c.name; });
  return map;
}

router.get('/website/products', requireAuth, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const perPage = Math.min(Math.max(parseInt(req.query.per_page) || 50, 1), 200);
    const search = String(req.query.search || '').trim();
    const mode = String(req.query.published || 'true');

    /* Odoo 19.3's JSON-2 endpoint takes the domain in the PREFIX notation with
       the field FIRST: ['name', 'ilike', 'x']. The legacy operator-first form
       (['ilike', 'name', 'x']) is rejected ("Invalid operator in condition")
       and a nested ['|', A, B] is rejected too ("cannot use 'list' as a set
       element") — so the OR is spelled out in the prefix. */
    const domain = [];
    if (mode !== 'all') domain.push(['is_published', '=', mode === 'false' ? false : true]);
    if (search) {
      if (domain.length) domain.unshift('&');
      /* The search covers the name OR the SKU — the shop shows both. */
      domain.push('|', ['name', 'ilike', search], ['default_code', 'ilike', search]);
    }
    const category = String(req.query.category || '').trim();
    if (category) {
      const catId = Number(category);
      if (!Number.isInteger(catId) || catId <= 0) {
        return res.status(400).json({ ok: false, error: 'Invalid category id' });
      }
      if (domain.length) domain.unshift('&');
      /* Field-first prefix notation — verified live on Odoo 19.3:
         ['public_categ_ids', 'in', [17]] matches the products of the category. */
      domain.push(['public_categ_ids', 'in', [catId]]);
    }

    const total = await odooRpc('product.template', 'search_count', { domain });
    const ids = await odooRpc('product.template', 'search', {
      domain, offset: (page - 1) * perPage, limit: perPage, order: 'id desc'
    });
    const recs = (ids && ids.length)
      ? await odooRpc('product.template', 'read', { ids, fields: WEBSITE_PRODUCT_FIELDS })
      : [];
    const catIds = [];
    recs.forEach(p => (p.public_categ_ids || []).forEach(id => catIds.push(id)));
    const catMap = await _websiteCategoryMap(catIds);
    const host = (getConfig().host || '').replace(/\/+$/, '');
    const products = recs.map(p => _websiteProductView(
      p,
      (p.public_categ_ids || []).map(id => catMap[id]).filter(Boolean),
      host
    ));
    res.json({ ok: true, total, page, perPage, products });
  } catch (e) {
    logger.warn('odoo.website.products.failed', e.message);
    res.status(400).json({ ok: false, error: 'Odoo: ' + e.message });
  }
});

router.get('/website/categories', requireAuth, async (req, res) => {
  try {
    const ids = await odooRpc('product.public.category', 'search', { domain: [], limit: 500, order: 'name asc' });
    const cats = ids && ids.length
      ? await odooRpc('product.public.category', 'read', { ids, fields: ['name'] })
      : [];
    res.json({
      ok: true,
      categories: (cats || []).map(c => ({ id: c.id, name: c.name }))
    });
  } catch (e) {
    logger.warn('odoo.website.categories.failed', e.message);
    res.status(400).json({ ok: false, error: 'Odoo: ' + e.message });
  }
});

router.get('/website/products/:id', requireAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid product id' });
    const rec = await odooRpc('product.template', 'read', { ids: [id], fields: WEBSITE_PRODUCT_FIELDS });
    if (!rec || !rec.length) {
      return res.status(404).json({ ok: false, error: 'Product not found' });
    }
    const p = rec[0];
    const catMap = await _websiteCategoryMap(p.public_categ_ids || []);
    const host = (getConfig().host || '').replace(/\/+$/, '');
    res.json({
      ok: true,
      product: _websiteProductView(p, (p.public_categ_ids || []).map(x => catMap[x]).filter(Boolean), host)
    });
  } catch (e) {
    logger.warn('odoo.website.product.read.failed', e.message);
    res.status(400).json({ ok: false, error: 'Odoo: ' + e.message });
  }
});

router.put('/website/products/:id', requireAuth, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid product id' });
    const body = req.body || {};

    for (const key of Object.keys(body)) {
      if (!Object.prototype.hasOwnProperty.call(WEBSITE_PRODUCT_WRITABLE, key)) {
        return res.status(400).json({ ok: false, error: 'The field "' + key + '" cannot be edited from here' });
      }
    }

    const vals = {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        return res.status(400).json({ ok: false, error: 'The product name is required' });
      }
      vals.name = body.name.trim();
    }
    if (body.sku !== undefined) {
      if (typeof body.sku !== 'string') {
        return res.status(400).json({ ok: false, error: 'The SKU must be text' });
      }
      vals.default_code = body.sku.trim() || false;
    }
    for (const pair of [['price', 'list_price'], ['cost', 'standard_price']]) {
      if (body[pair[0]] === undefined) continue;
      const n = Number(body[pair[0]]);
      if (!isFinite(n)) {
        return res.status(400).json({ ok: false, error: 'The ' + pair[0] + ' must be a number' });
      }
      vals[pair[1]] = n;
    }
    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        return res.status(400).json({ ok: false, error: 'The description must be text' });
      }
      vals.description_sale = body.description;
    }
    if (body.published !== undefined) {
      if (typeof body.published !== 'boolean') {
        return res.status(400).json({ ok: false, error: 'The published flag must be true or false' });
      }
      vals.is_published = body.published;
    }
    if (body.image !== undefined) {
      if (body.image === false || body.image === '') {
        vals.image_1920 = false;
      } else if (typeof body.image === 'string') {
        const b64 = body.image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
        if (!b64) return res.status(400).json({ ok: false, error: 'The image is empty' });
        if (b64.length > 7 * 1024 * 1024) {
          return res.status(400).json({ ok: false, error: 'The image is too large (max 5 MB)' });
        }
        vals.image_1920 = b64;
      } else {
        return res.status(400).json({ ok: false, error: 'The image must be a file' });
      }
    }
    if (body.categoryIds !== undefined) {
      if (!Array.isArray(body.categoryIds) || body.categoryIds.some(x => !Number.isInteger(Number(x)))) {
        return res.status(400).json({ ok: false, error: 'The categories must be a list of ids' });
      }
      vals.public_categ_ids = body.categoryIds.map(Number);
    }
    if (body.slug !== undefined) {
      if (typeof body.slug !== 'string') {
        return res.status(400).json({ ok: false, error: 'The product link must be text' });
      }
      const slug = _normalizeSlug(body.slug);
      if (!slug && body.slug.trim()) {
        return res.status(400).json({ ok: false, error: 'The product link must contain letters or digits' });
      }
      /* An empty slug clears the field: Odoo then rebuilds the URL from the
         product name. */
      vals.seo_name = slug || false;
    }

    const existing = await odooRpc('product.template', 'read', { ids: [id], fields: ['name'] });
    if (!existing || !existing.length) {
      return res.status(404).json({ ok: false, error: 'Product not found' });
    }
    if (Object.keys(vals).length) {
      await odooRpc('product.template', 'write', { ids: [id], vals });
      logger.info('odoo.website.product.updated', { id, fields: Object.keys(vals) });
    }

    const rec = await odooRpc('product.template', 'read', { ids: [id], fields: WEBSITE_PRODUCT_FIELDS });
    const p = (rec && rec[0]) || existing[0];
    const catMap = await _websiteCategoryMap(p.public_categ_ids || []);
    const host = (getConfig().host || '').replace(/\/+$/, '');
    res.json({
      ok: true,
      product: _websiteProductView(p, (p.public_categ_ids || []).map(x => catMap[x]).filter(Boolean), host)
    });
  } catch (e) {
    logger.warn('odoo.website.product.update.failed', e.message);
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
          const existing = await odooRpc('product.template', 'search', { domain: [['default_code', '=', item.sku]] });
          if (Array.isArray(existing) && existing.length > 0) {
            await odooRpc('product.template', 'write', { ids: existing, vals: productData });
            updated++;
          } else {
            await odooRpc('product.template', 'create', { vals_list: [productData] });
            created++;
          }
        } else {
          await odooRpc('product.template', 'create', { vals_list: [productData] });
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
          const existing = await odooRpc('res.partner', 'search', { domain: [['email', '=', c.email]] });
          if (Array.isArray(existing) && existing.length > 0) {
            await odooRpc('res.partner', 'write', { ids: existing, vals: partnerData });
            updated++;
          } else {
            await odooRpc('res.partner', 'create', { vals_list: [partnerData] });
            created++;
          }
        } else {
          await odooRpc('res.partner', 'create', { vals_list: [partnerData] });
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

// ── Sync website products (Odoo → Inventory) ─────────────────────────────
// Published shop products only, matched odooId → non-empty sku → normalized
// name (an empty SKU never matches — that was the old duplicate bug).
// Per-field local-edit locks (spec §3.5): a field the user changed after its
// last sync keeps its value; everything else flows in and re-stamps _synced.
// NOTE: fs/path/config are required lazily — the existing route tests boot
// this module with a require stub that only knows express/db/logger/auth.

const SYNC_PRODUCT_FIELDS = ['name', 'default_code', 'list_price', 'standard_price', 'qty_available', 'description_sale', 'public_categ_ids', 'image_512'];
const SYNC_LOCKED_FIELDS = ['name', 'sku', 'salePrice', 'costPrice', 'description', 'category'];
const SYNC_CHUNK = 50;

function _syncNorm(s) { return String(s || '').trim().toLowerCase(); }
function _syncStripHtml(s) { return String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); }
function _syncSafeId(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '_'); }

router.post('/sync/products/import', requireAuth, async (req, res) => {
  logger.info('odoo.sync.products.start');
  try {
    const fs = require('fs');
    const path = require('path');
    const config = require('../config');
    const host = String(getConfig().host || '').replace(/\/+$/, '');

    /* Published products only, read in chunks of 50 (spec §3.5 scope). */
    const ids = await odooRpc('product.template', 'search', { domain: [['is_published', '=', true]], limit: 10000 });
    const products = [];
    for (let i = 0; i < (ids || []).length; i += SYNC_CHUNK) {
      const chunk = ids.slice(i, i + SYNC_CHUNK);
      const rows = chunk.length ? await odooRpc('product.template', 'read', { ids: chunk, fields: SYNC_PRODUCT_FIELDS }) : [];
      products.push(...(rows || []));
    }

    /* One category read for every public category any product references. */
    const catIds = [];
    products.forEach(p => (Array.isArray(p.public_categ_ids) ? p.public_categ_ids : []).forEach(x => { if (Number.isInteger(x)) catIds.push(x); }));
    const catMap = await _websiteCategoryMap(catIds);

    const inventory = db.collection('inventory');
    const now = Date.now();
    let created = 0, updated = 0, keptLocal = 0, images = 0, errors = 0, dirty = false;

    const imageFileOk = ref => {
      if (typeof ref !== 'string' || !ref.startsWith('/api/images/file/')) return false;
      try { return fs.statSync(path.join(config.IMAGES_DIR, ref.slice('/api/images/file/'.length))).size > 0; } catch { return false; }
    };

    for (const p of products) {
      try {
        /* ── match: odooId → non-empty sku → normalized name ── */
        let idx = inventory.findIndex(x => x.odooId === p.id);
        if (idx < 0 && p.default_code) {
          const sku = String(p.default_code).toLowerCase();
          idx = inventory.findIndex(x => x.sku && String(x.sku).toLowerCase() === sku);
        }
        if (idx < 0 && p.name) {
          const n = _syncNorm(p.name);
          idx = inventory.findIndex(x => _syncNorm(x.name) === n);
        }

        const isNew = idx < 0;
        const rec = isNew
          ? { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
              created: new Date().toLocaleDateString(),
              unit: 'pcs', minStock: 0, location: '', supplier: '',
              currentStock: typeof p.qty_available === 'number' ? p.qty_available : 0 }
          : inventory[idx];
        if (!rec._synced) rec._synced = {};

        const vals = {
          name: p.name || '',
          sku: p.default_code || '',
          salePrice: typeof p.list_price === 'number' ? p.list_price : 0,
          costPrice: typeof p.standard_price === 'number' ? p.standard_price : 0,
          description: _syncStripHtml(p.description_sale),
          category: (catMap[Array.isArray(p.public_categ_ids) ? p.public_categ_ids[0] : undefined] || '')
        };

        /* ── per-field lock (spec §3.5, verbatim rule) ── */
        for (const f of SYNC_LOCKED_FIELDS) {
          const local = (rec._local && rec._local[f]) || 0;
          const synced = rec._synced[f] || 0;
          if (local > synced) { keptLocal++; continue; }
          rec[f] = vals[f];
          rec._synced[f] = now;
          dirty = true;
        }
        if (rec.odooId !== p.id) { rec.odooId = p.id; dirty = true; }   // never lockable

        /* ── image: only when Odoo has one and the record has no working
           image (its own ref resolves on disk, or it carries a data:/http(s):
           URL). Failed downloads are logged and skipped, never fatal. ── */
        if (p.image_512) {
          const imgLocked = ((rec._local && rec._local.imgBase64) || 0) > (rec._synced.imgBase64 || 0);
          const cur = rec.imgBase64 || '';
          const curOk = cur.startsWith('data:') || /^https?:/.test(cur) || imageFileOk(cur);
          if (imgLocked) {
            keptLocal++;
          } else if (!curOk) {
            const fileName = 'inv_' + _syncSafeId(rec.id) + '.jpg';
            const ref = '/api/images/file/' + fileName;
            if (imageFileOk(ref)) {
              if (rec.imgBase64 !== ref) { rec.imgBase64 = ref; dirty = true; }
            } else {
              try {
                const r = await fetch(host + '/web/image/product.template/' + p.id + '/image_512');
                if (r.ok) {
                  const buf = Buffer.from(await r.arrayBuffer());
                  if (buf.length) {
                    fs.mkdirSync(config.IMAGES_DIR, { recursive: true });
                    fs.writeFileSync(path.join(config.IMAGES_DIR, fileName), buf);
                    rec.imgBase64 = ref;
                    rec._synced.imgBase64 = now;
                    images++;
                    dirty = true;
                  }
                } else {
                  logger.warn('odoo.sync.product.image.http', { product: p.name, status: r.status });
                }
              } catch (e) {
                logger.warn('odoo.sync.product.image.failed', { product: p.name, error: e.message });
              }
            }
          } else {
            rec._synced.imgBase64 = now;
            dirty = true;
          }
        }

        if (isNew) { inventory.push(rec); created++; dirty = true; }
        else updated++;
      } catch (e) {
        logger.warn('odoo.sync.product.error', { product: p.name, error: e.message });
        errors++;
      }
    }

    const c = getConfig();
    c.lastSyncProductsImport = new Date().toISOString();
    setConfig(c);
    if (dirty) db.bumpRev('inventory');
    await db.write();
    const message = `Website products synced: ${created} created, ${updated} updated, ${keptLocal} kept local, ${images} images, ${errors} errors`;
    logger.info('odoo.sync.products', { created, updated, keptLocal, images, errors, total: products.length });
    res.json({ ok: true, created, updated, keptLocal, images, errors, total: products.length, rev: db.getRev('inventory'), message });
  } catch (e) {
    logger.error('odoo.sync.products.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── List Odoo orders ───────────────

router.get('/orders', requireAuth, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = Math.min(parseInt(req.query.per_page) || 20, 100);
    const ids = await odooRpc('sale.order', 'search', { domain: [], offset: (page - 1) * perPage, limit: perPage, order: 'id desc' });
    const orders = ids.length ? await odooRpc('sale.order', 'read', { ids, fields: ['name', 'partner_id', 'amount_total', 'date_order', 'state', 'order_line', 'note'] }) : [];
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
    const ids = await odooRpc('sale.order', 'search', { domain: [['id', '>', lastChecked]], limit: 10, order: 'id desc' });
    const orders = ids.length ? await odooRpc('sale.order', 'read', { ids, fields: ['id', 'name', 'partner_id', 'amount_total', 'date_order', 'state'] }) : [];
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
    const order = await odooRpc('sale.order', 'read', { ids: [parseInt(req.params.id)], fields: ['name', 'partner_id', 'amount_total', 'date_order', 'state', 'order_line', 'note', 'invoice_ids', 'payment_term_id'] });
    if (!order || !order.length) return res.status(404).json({ ok: false, error: 'Order not found' });
    const o = order[0];
    if (o.partner_id) {
      const partner = await odooRpc('res.partner', 'read', { ids: [o.partner_id[0]], fields: ['name', 'email', 'phone', 'street', 'city', 'country_id'] });
      o.partner = Array.isArray(partner) ? partner[0] : null;
    }
    if (o.order_line && o.order_line.length) {
      const lines = await odooRpc('sale.order.line', 'read', { ids: o.order_line, fields: ['product_id', 'name', 'product_uom_qty', 'price_unit', 'price_subtotal'] });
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
    const result = await odooRpc('sale.order', 'read', { ids: [parseInt(req.params.id)], fields: ['name', 'partner_id', 'amount_total', 'date_order', 'order_line', 'note'] });
    if (!result || !result.length) return res.status(404).json({ ok: false, error: 'Order not found' });
    const order = result[0];
    let partnerName = 'Guest';
    if (order.partner_id) {
      const partner = await odooRpc('res.partner', 'read', { ids: [order.partner_id[0]], fields: ['name', 'email', 'phone', 'street', 'city', 'country_id'] });
      if (Array.isArray(partner) && partner[0]) partnerName = partner[0].name || 'Guest';
    }
    let lineItems = [];
    if (order.order_line && order.order_line.length) {
      const lines = await odooRpc('sale.order.line', 'read', { ids: order.order_line, fields: ['name', 'product_uom_qty', 'price_unit'] });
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
module.exports.odooRpc = odooRpc;
module.exports.odooCall = odooCall;
module.exports.odooFetch = odooFetch;
module.exports.odooKeyStatus = odooKeyStatus;
module.exports.odooRotateKey = odooRotateKey;
module.exports.maybeRotateOdooKey = maybeRotateOdooKey;
module.exports.getConfig = getConfig;
module.exports.setConfig = setConfig;
module.exports.logger = logger;
