const { Router } = require('express');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { requireAuth } = require('../middleware/requireAuth');
const allImagesHandler = require('../lib/wc-all-images');

const router = Router();

// ── WordPress Media API Helper ──
async function wpFetch(method, path, body) {
  const cfg = getConfig();
  if (!cfg.siteUrl || !cfg.wpUsername || !cfg.wpAppPassword) {
    throw new Error('WordPress credentials not configured. Set WordPress Username and Application Password in WooCommerce Settings.');
  }
  const auth = 'Basic ' + Buffer.from(cfg.wpUsername + ':' + cfg.wpAppPassword).toString('base64');
  const baseUrl = cfg.siteUrl.replace(/\/+$/, '') + '/wp-json/wp/v2/' + path.replace(/^\//, '');
  const altUrl = cfg.siteUrl.replace(/\/+$/, '') + '?rest_route=/wp/v2/' + path.replace(/^\//, '');
  const opts = { method, headers: { 'Authorization': auth, 'Accept': 'application/json' } };
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let lastErr;
  for (const url of [baseUrl, altUrl]) {
    try {
      const res = await fetch(url, opts);
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      if (res.ok) return data;
      lastErr = { status: res.status, text: text.slice(0, 300), data };
    } catch (e) { lastErr = { error: e.message }; }
  }
  const msg = lastErr?.data?.message || (typeof lastErr?.text === 'string' ? lastErr.text : lastErr?.error || 'HTTP ' + (lastErr?.status || ''));
  throw new Error('WordPress API error: ' + msg);
}

// ── WordPress Media Library CRUD ──
router.get('/media', requireAuth, async (req, res) => {
  try {
    const cfg = getConfig();
    if (!cfg.siteUrl || !cfg.wpUsername || !cfg.wpAppPassword) {
      return res.json({ ok: true, media: [] });
    }
    const search = req.query.search || '';
    const page = parseInt(req.query.page) || 1;
    let path = 'media?per_page=100&page=' + page;
    if (search) path += '&search=' + encodeURIComponent(search);
    const data = await wpFetch('GET', path);
    const media = Array.isArray(data) ? data.map(m => ({
      id: m.id, title: m.title?.rendered || '', alt: m.alt_text || '',
      caption: m.caption?.rendered || '', description: m.description?.rendered || '',
      src: m.source_url || '', date: m.date ? m.date.slice(0, 10) : '',
      mime: m.mime_type || '', sizes: m.media_details?.sizes || {}
    })) : [];
    res.json({ ok: true, media });
  } catch (e) {
    logger.error('woocommerce.media.list.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/media', requireAuth, async (req, res) => {
  try {
    const { data: base64Data, name, alt } = req.body;
    if (!base64Data) return res.status(400).json({ ok: false, error: 'Image data is required' });
    const uploaded = await uploadImageToWooCommerce(base64Data, name || 'media-image');
    if (alt && uploaded.id) {
      try { await wpFetch('POST', 'media/' + uploaded.id, { alt_text: alt }); } catch {}
    }
    res.json({ ok: true, media: { id: uploaded.id, src: uploaded.src, name: name || 'media-image', alt: alt || '' } });
  } catch (e) {
    logger.error('woocommerce.media.upload.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/media/batch-delete', requireAuth, async (req, res) => {
  try {
    const ids = req.body.ids;
    if (!Array.isArray(ids) || !ids.length) {
      return res.status(400).json({ ok: false, error: 'ids array is required' });
    }
    const results = { deleted: 0, errors: [] };
    for (const id of ids) {
      try {
        await wpFetch('DELETE', 'media/' + id + '?force=true');
        results.deleted++;
      } catch (e) {
        results.errors.push({ id, error: e.message });
      }
    }
    logger.info('woocommerce.media.batch-delete', { count: ids.length, deleted: results.deleted, errors: results.errors.length });
    res.json({ ok: true, deleted: results.deleted, errors: results.errors });
  } catch (e) {
    logger.error('woocommerce.media.batch-delete.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Param routes (must come after literal paths) ──
router.put('/media/:id', requireAuth, async (req, res) => {
  try {
    const { title, alt } = req.body;
    const payload = {};
    if (title) payload.title = title;
    if (alt !== undefined) payload.alt_text = alt;
    const data = await wpFetch('POST', 'media/' + req.params.id, payload);
    res.json({ ok: true, media: {
      id: data.id, title: data.title?.rendered || '', alt: data.alt_text || '', src: data.source_url || ''
    }});
  } catch (e) {
    logger.error('woocommerce.media.update.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.delete('/media/:id', requireAuth, async (req, res) => {
  try {
    await wpFetch('DELETE', 'media/' + req.params.id + '?force=true');
    res.json({ ok: true });
  } catch (e) {
    logger.error('woocommerce.media.delete.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/media/:id/replace', requireAuth, async (req, res) => {
  try {
    const { data: base64Data, name } = req.body;
    if (!base64Data) return res.status(400).json({ ok: false, error: 'Image data is required' });
    const uploaded = await uploadImageToWooCommerce(base64Data, name || 'media-image', req.params.id);
    logger.info('woocommerce.media.replace.success', { id: uploaded.id, src: uploaded.src });
    res.json({ ok: true, media: { id: uploaded.id, src: uploaded.src, name: name || 'media-image' } });
  } catch (e) {
    logger.error('woocommerce.media.replace.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Browse ALL WooCommerce images (BEFORE other routes to avoid param capture) ──
router.get('/all-images', ...allImagesHandler(wcFetch, logger, getConfig, requireAuth));

const CFG_KEY = 'woocommerce_config';

function getConfig() {
  const col = db.collection(CFG_KEY);
  return col.find(x => x.id === 'wc_config') || {};
}

function setConfig(data) {
  const col = db.collection(CFG_KEY);
  const idx = col.findIndex(x => x.id === 'wc_config');
  const rec = { id: 'wc_config', ...data };
  if (idx >= 0) col[idx] = rec;
  else col.push(rec);
  db.write();
  return rec;
}

function maskConfig(cfg) {
  const c = { ...cfg };
  if (c.consumerSecret) c.consumerSecret = c.consumerSecret.slice(0, 4) + '••••' + c.consumerSecret.slice(-4);
  if (c.consumerKey) c.consumerKey = c.consumerKey.slice(0, 4) + '••••';
  if (c.wpAppPassword) c.wpAppPassword = c.wpAppPassword.slice(0, 4) + '••••';
  return c;
}

async function wcFetch(method, path, body, _retries = 3) {
  const cfg = getConfig();
  if (!cfg.siteUrl || !cfg.consumerKey || !cfg.consumerSecret) {
    throw new Error('WooCommerce not configured');
  }
  const url = cfg.siteUrl.replace(/\/+$/, '') + '/wp-json/wc/v3/' + path.replace(/^\//, '');
  const auth = Buffer.from(cfg.consumerKey + ':' + cfg.consumerSecret).toString('base64');
  const opts = {
    method,
    headers: {
      'Authorization': 'Basic ' + auth,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    }
  };
  if (body) {
    opts.body = JSON.stringify(body);
    const preview = typeof body.shipping_class !== 'undefined' ? ' shipping_class=' + JSON.stringify(body.shipping_class) : '';
    console.log('[WC] ' + method + ' ' + path + preview);
  } else {
    console.log('[WC] ' + method + ' ' + path);
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (res.status === 429 && _retries > 0) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '5', 10);
    const delay = Math.min(retryAfter * 1000, 30000);
    logger.warn('woocommerce.rate_limited', { path, retryAfter, retriesLeft: _retries - 1 });
    await new Promise(r => setTimeout(r, delay));
    return wcFetch(method, path, body, _retries - 1);
  }
  if (!res.ok) {
    if (res.status === 404 && path !== '' && !path.includes('?rest_route=')) {
      const fallbackUrl = cfg.siteUrl.replace(/\/+$/, '') + '?rest_route=/wc/v3/' + path.replace(/^\//, '');
      const fallbackOpts = { ...opts, url: fallbackUrl };
      try {
        const fallbackRes = await fetch(fallbackUrl, fallbackOpts);
        if (fallbackRes.ok) {
          const fallbackText = await fallbackRes.text();
          try { return JSON.parse(fallbackText); } catch { return fallbackText; }
        }
      } catch (_) {}
    }

    const code = data?.code || '';
    let msg = data?.message || code || '';
    if (!msg) {
      msg = typeof data === 'string' && data.includes('<html')
        ? 'Got HTML instead of JSON — check the site URL and ensure WooCommerce REST API is accessible (HTTP ' + res.status + ')'
        : 'HTTP ' + res.status;
    }
    if (res.status === 403 && (code.startsWith('woocommerce_rest_') || code.startsWith('rest_'))) {
      const resource = path.split('?')[0].split('/')[0] || path;
      logger.warn('woocommerce.permission_denied', { path, code, resource });
      throw new Error(`WooCommerce API error: insufficient permissions for "${resource}". Update API key permissions in WooCommerce → Settings → Advanced → REST API to include "${resource}".`);
    }
    throw new Error('WooCommerce API error: ' + msg);
  }
  return data;
}

// ── Media upload helper (base64 → WordPress media library) ──

async function uploadImageToWooCommerce(base64Data, fileName, mediaId) {
  const cfg = getConfig();
  const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
  if (!matches) throw new Error('Invalid base64 image data');
  const mimeType = matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  const ext = mimeType === 'image/png' ? 'png' : 'jpg';
  const safeName = (fileName || 'product-image').replace(/[^a-zA-Z0-9._-]/g, '_') + '.' + ext;
  if (!cfg.wpUsername || !cfg.wpAppPassword) {
    throw new Error('WordPress credentials not configured. Set "WordPress Username" and "Application Password" in WooCommerce Settings to enable image uploads. Generate from: WordPress Admin → Users → Profile → Application Passwords');
  }
  const auth = Buffer.from(cfg.wpUsername + ':' + cfg.wpAppPassword).toString('base64');
  const suffix = mediaId ? '/' + mediaId : '';
  const baseUrl = cfg.siteUrl.replace(/\/+$/, '') + '/wp-json/wp/v2/media' + suffix;
  const altUrl = cfg.siteUrl.replace(/\/+$/, '') + '?rest_route=/wp/v2/media' + suffix;
  const urls = [baseUrl, altUrl];
  const method = mediaId ? 'POST' : 'POST';
  let lastErr;
  for (const url of urls) {
    logger.info('woocommerce.media.upload.start', { fileName: safeName, size: buffer.length, url, method, replace: !!mediaId });
    const res = await fetch(url, {
      method,
      headers: {
        'Authorization': 'Basic ' + auth,
        'Content-Type': mimeType,
        'Content-Disposition': 'attachment; filename="' + safeName + '"'
      },
      body: buffer
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    if (res.ok) {
      logger.info('woocommerce.media.upload.success', { id: data.id, src: data.source_url, url, replace: !!mediaId });
      return { id: data.id, src: data.source_url };
    }
    lastErr = { status: res.status, text: text.slice(0, 300), data };
    logger.warn('woocommerce.media.upload.failed', { status: res.status, url, html: text.startsWith('<'), replace: !!mediaId });
  }
  const isHtml = typeof lastErr.text === 'string' && lastErr.text.startsWith('<');
  const hint = isHtml
    ? 'WordPress returned an HTML page (HTTP ' + lastErr.status + '). This usually means: (1) Application Password is incorrect — verify it in WP Admin → Users → Profile, (2) the user "' + cfg.wpUsername + '" does not have upload permissions, or (3) a security plugin is blocking the REST API. Check the Application Password and try re-saving it in WooCommerce Settings.'
    : (lastErr.data?.message || lastErr.text || 'HTTP ' + lastErr.status);
  throw new Error('Image ' + (mediaId ? 'replace' : 'upload') + ' failed: ' + hint);
}

// ── Config ────────────────────────────────

router.get('/config', requireAuth, (req, res) => {
  res.json({ ok: true, config: maskConfig(getConfig()) });
});

router.post('/config', requireAuth, (req, res) => {
  const { siteUrl, consumerKey, consumerSecret, wpUsername, wpAppPassword } = req.body;
  if (!siteUrl) return res.status(400).json({ ok: false, error: 'Site URL is required' });
  if (!consumerKey) return res.status(400).json({ ok: false, error: 'Consumer Key is required' });
  if (!consumerSecret) return res.status(400).json({ ok: false, error: 'Consumer Secret is required' });
  let key = consumerKey, secret = consumerSecret, wpPass = wpAppPassword || '';
  const existing = getConfig();
  if (consumerKey.includes('••••') && existing.consumerKey) key = existing.consumerKey;
  if (consumerSecret.includes('••••') && existing.consumerSecret) secret = existing.consumerSecret;
  if (wpAppPassword && wpAppPassword.includes('••••') && existing.wpAppPassword) wpPass = existing.wpAppPassword;
  const cfg = setConfig({
    siteUrl: siteUrl.replace(/\/+$/, ''),
    consumerKey: key,
    consumerSecret: secret,
    wpUsername: wpUsername || existing.wpUsername || '',
    wpAppPassword: wpPass
  });
  logger.info('woocommerce.config.saved', { siteUrl: cfg.siteUrl, hasWpAuth: !!cfg.wpAppPassword });
  res.json({ ok: true, config: maskConfig(cfg) });
});

// ── Test connection ───────────────────────

router.post('/test', requireAuth, async (req, res) => {
  try {
    let data, label;
    try {
      data = await wcFetch('GET', 'system_status');
      if (typeof data !== 'object' || data === null) throw new Error('Invalid response');
      label = data?.store?.site_name || data?.store?.site_url || 'OK';
    } catch (_) {
      try {
        data = await wcFetch('GET', '');
        if (typeof data !== 'object' || data === null) throw new Error('Invalid response');
        label = 'OK';
      } catch (_) {
        data = await wcFetch('GET', 'products?per_page=1');
        if (typeof data !== 'object' || data === null) throw new Error('Invalid response');
        label = 'OK (limited access)';
      }
    }
    res.json({ ok: true, message: 'Connected to WooCommerce: ' + label });
  } catch (e) {
    logger.warn('woocommerce.test.failed', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Sync products (ERP → WooCommerce) ─────

router.post('/sync/products', requireAuth, async (req, res) => {
  try {
    const items = db.collection('inventory') || [];
    let created = 0, updated = 0, errors = 0;
    for (const item of items) {
      try {
        const productData = {
          name: item.name,
          sku: item.sku || undefined,
          regular_price: String(item.salePrice || 0),
          description: item.description || '',
          stock_quantity: item.currentStock || 0,
          manage_stock: true,
          categories: item.category ? [{ name: item.category }] : []
        };
        if (item.sku) {
          const existing = await wcFetch('GET', 'products?sku=' + encodeURIComponent(item.sku));
          if (Array.isArray(existing) && existing.length > 0) {
            await wcFetch('PUT', 'products/' + existing[0].id, productData);
            updated++;
          } else {
            await wcFetch('POST', 'products', productData);
            created++;
          }
        } else {
          await wcFetch('POST', 'products', productData);
          created++;
        }
      } catch (e) {
        logger.warn('woocommerce.sync.product.error', { item: item.name, error: e.message });
        errors++;
      }
    }
    const cfg = getConfig();
    cfg.lastSyncProducts = new Date().toISOString();
    setConfig(cfg);
    logger.info('woocommerce.sync.products', { created, updated, errors });
    res.json({ ok: true, message: `Products synced: ${created} created, ${updated} updated, ${errors} errors` });
  } catch (e) {
    logger.error('woocommerce.sync.products.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Sync customers (ERP → WooCommerce) ────

router.post('/sync/customers', requireAuth, async (req, res) => {
  try {
    const customers = db.collection('customers') || [];
    let created = 0, updated = 0, errors = 0;
    for (const c of customers) {
      try {
        const customerData = {
          first_name: c.name || '',
          email: c.email || undefined,
          phone: c.phone || undefined,
          billing: {
            first_name: c.name || '',
            company: c.company || '',
            phone: c.phone || '',
            email: c.email || '',
            city: c.city || ''
          }
        };
        if (c.email) {
          const existing = await wcFetch('GET', 'customers?email=' + encodeURIComponent(c.email));
          if (Array.isArray(existing) && existing.length > 0) {
            await wcFetch('PUT', 'customers/' + existing[0].id, customerData);
            updated++;
          } else {
            await wcFetch('POST', 'customers', customerData);
            created++;
          }
        } else {
          await wcFetch('POST', 'customers', customerData);
          created++;
        }
      } catch (e) {
        logger.warn('woocommerce.sync.customer.error', { customer: c.name, error: e.message });
        errors++;
      }
    }
    const cfg = getConfig();
    cfg.lastSyncCustomers = new Date().toISOString();
    setConfig(cfg);
    logger.info('woocommerce.sync.customers', { created, updated, errors });
    res.json({ ok: true, message: `Customers synced: ${created} created, ${updated} updated, ${errors} errors` });
  } catch (e) {
    logger.error('woocommerce.sync.customers.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Shipping Classes ─────────────────────

router.get('/shipping_classes', requireAuth, async (req, res) => {
    const data = await wcFetch('GET', 'products/shipping_classes?per_page=100');
    const first = Array.isArray(data) && data[0] ? data[0] : null;
    console.log('[WC SC] count=' + (Array.isArray(data)?data.length:0) + ' first_slug=' + JSON.stringify(first?.slug) + ' first_slug_hex=' + (first?.slug ? Buffer.from(first.slug,'utf8').toString('hex') : 'none'));
    res.json({ ok: true, shipping_classes: Array.isArray(data) ? data : [] });
});

// ── Product Categories ──────────────────

router.get('/products/categories', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('GET', 'products/categories?per_page=100');
    res.json({ ok: true, categories: Array.isArray(data) ? data : [] });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});
// ── Variations ────────────────────────────

router.get('/products/:id/variations', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('GET', 'products/' + req.params.id + '/variations?per_page=100');
    res.json({ ok: true, variations: Array.isArray(data) ? data : [] });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.put('/products/:id/variations/:vid', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('PUT', 'products/' + req.params.id + '/variations/' + req.params.vid, req.body);
    res.json({ ok: true, variation: data });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/products/:id/variations', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('POST', 'products/' + req.params.id + '/variations', req.body || {});
    res.json({ ok: true, variation: data });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.delete('/products/:id/variations/:vid', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('DELETE', 'products/' + req.params.id + '/variations/' + req.params.vid);
    res.json({ ok: true, variation: data });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── List products ──────────────────────────
router.get('/products', requireAuth, async (req, res) => {
  try {
    if (req.query.all === 'true') {
      let page = 1, allProducts = [];
      while (true) {
        const data = await wcFetch('GET', `products?page=${page}&per_page=100`);
        if (!Array.isArray(data) || data.length === 0) break;
        allProducts = allProducts.concat(data);
        page++;
      }
      const variableProducts = allProducts.filter(p => p.type === 'variable');
      if (variableProducts.length > 0) {
        const varResults = await Promise.all(variableProducts.map(p =>
          wcFetch('GET', `products/${p.id}/variations?per_page=100`).catch(() => [])
        ));
        varResults.forEach((variations, idx) => {
          if (!Array.isArray(variations)) return;
          const parent = allProducts.find(p => p.id === variableProducts[idx].id);
          if (!parent) return;
          variations.forEach(v => {
            if (!v.image || !v.image.src) return;
            if (!Array.isArray(parent.images)) parent.images = [];
            if (parent.images.some(img => img.src === v.image.src)) return;
            const varLabel = Array.isArray(v.attributes) ? v.attributes.map(a => a.option).join(', ') : '';
            parent.images.push({
              src: v.image.src,
              name: v.image.name || (parent.name + (varLabel ? ' - ' + varLabel : '')) || 'Variation Image'
            });
          });
        });
      }
      try {
        const cfg = getConfig();
        if (cfg.wpUsername && cfg.wpAppPassword) {
          const wpauth = 'Basic ' + Buffer.from(cfg.wpUsername + ':' + cfg.wpAppPassword).toString('base64');
          const baseUrl = cfg.siteUrl.replace(/\/+$/, '');
          let mp = 1;
          const seen = new Set();
          allProducts.forEach(p => (p.images || []).forEach(img => { if (img.src) seen.add(img.src); }));
          while (true) {
            let mediaUrl = baseUrl + '/wp-json/wp/v2/media?per_page=100&page=' + mp;
            let mr = await fetch(mediaUrl, { headers: { 'Authorization': wpauth, 'Accept': 'application/json' } });
            if (mr.status === 404) {
              mediaUrl = baseUrl + '?rest_route=/wp/v2/media&per_page=100&page=' + mp;
              mr = await fetch(mediaUrl, { headers: { 'Authorization': wpauth, 'Accept': 'application/json' } });
            }
            if (!mr.ok) break;
            const media = await mr.json();
            if (!Array.isArray(media) || media.length === 0) break;
            media.forEach(item => {
              const src = item.source_url;
              if (src && !seen.has(src)) {
                seen.add(src);
                allProducts.push({
                  name: item.title?.rendered || item.alt_text || 'Media Image',
                  images: [{ src, name: item.alt_text || item.title?.rendered || 'Media Image' }]
                });
              }
            });
            mp++;
          }
        }
      } catch (_) { /* media fetch skipped */ }
      res.json({ ok: true, products: allProducts });
    } else {
      const page = parseInt(req.query.page) || 1;
      const perPage = Math.min(parseInt(req.query.per_page) || 50, 100);
      const search = req.query.search || '';
      let path = `products?page=${page}&per_page=${perPage}`;
      if (search) path += '&search=' + encodeURIComponent(search);
      const data = await wcFetch('GET', path);
      res.json({ ok: true, products: Array.isArray(data) ? data : [], page, perPage });
    }
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Get single product ─────────────────────
async function _wcImgToDataUrl(src) {
  if (!src || typeof src !== 'string' || src.startsWith('data:')) return src;
  try {
    const cfg = getConfig();
    const r = await fetch(src, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': cfg.siteUrl || src
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return src;
    const ct = r.headers.get('content-type') || '';
    if (!ct.startsWith('image/')) return src;
    const buf = await r.arrayBuffer();
    return 'data:' + ct + ';base64,' + Buffer.from(buf).toString('base64');
  } catch { return src; }
}

router.get('/products/:id', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('GET', 'products/' + req.params.id);
    if (!data || !data.id) return res.status(404).json({ ok: false, error: 'Product not found' });
    if (Array.isArray(data.images)) {
      data.images = await Promise.all(data.images.map(async img => {
        if (img.src) img.src = await _wcImgToDataUrl(img.src);
        return img;
      }));
    }
    res.json({ ok: true, product: data });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Update product ─────────────────────────
router.put('/products/:id', requireAuth, async (req, res) => {
  try {
    const body = { ...req.body };
    if (Array.isArray(body.images)) {
      body.images = body.images.filter(img => img && (img.id || img.src));
      body.images = await Promise.all(body.images.map(async img => {
        if (img.src && img.src.startsWith('data:')) {
          const uploaded = await uploadImageToWooCommerce(img.src, 'product-image');
          return { id: uploaded.id };
        }
        return img;
      }));
    }
    const data = await wcFetch('PUT', 'products/' + req.params.id, body);
    res.json({ ok: true, product: data });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Duplicate product ───────────────────────
router.post('/products/:id/duplicate', requireAuth, async (req, res) => {
  try {
    const existing = await wcFetch('GET', 'products/' + req.params.id);
    if (!existing || !existing.id) return res.status(404).json({ ok: false, error: 'Product not found' });
    const dup = { ...existing };
    delete dup.id; delete dup.date_created; delete dup.date_modified;
    delete dup.slug; delete dup.permalink; delete dup.sku;
    if (Array.isArray(dup.images)) {
      dup.images = dup.images.filter(i => i && (i.id || i.src)).map(i => ({ id: i.id }));
    }
    const created = await wcFetch('POST', 'products', dup);
    res.json({ ok: true, product: created });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Delete product ──────────────────────────
router.delete('/products/:id', requireAuth, async (req, res) => {
  try {
    await wcFetch('DELETE', 'products/' + req.params.id + '?force=true');
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Sync products (WooCommerce → ERP) ─────

router.post('/sync/products/import', requireAuth, async (req, res) => {
  logger.info('woocommerce.import.products.start');
  try {
    let page = 1, imported = 0, updated = 0, errors = 0;
    const inventory = db.collection('inventory');
    while (true) {
      const data = await wcFetch('GET', `products?page=${page}&per_page=100`);
      if (!Array.isArray(data) || data.length === 0) break;
      for (const p of data) {
        try {
          const existing = inventory.findIndex(x => x.sku && x.sku.toLowerCase() === (p.sku || '').toLowerCase());
          const cat = (Array.isArray(p.categories) && p.categories[0]) ? p.categories[0].name : '';
          let imgBase64 = '';
          if (Array.isArray(p.images) && p.images[0]?.src) {
            try {
              const imgRes = await fetch(p.images[0].src);
              const imgBuf = await imgRes.arrayBuffer();
              const mime = imgRes.headers.get('content-type') || 'image/jpeg';
              imgBase64 = 'data:' + mime + ';base64,' + Buffer.from(imgBuf).toString('base64');
            } catch (_) { imgBase64 = ''; }
          }
          const rec = {
            name: p.name || '',
            sku: p.sku || '',
            category: cat,
            unit: 'pcs',
            costPrice: parseFloat(p.regular_price || 0),
            salePrice: parseFloat(p.regular_price || 0),
            currentStock: p.stock_quantity != null ? p.stock_quantity : (p.stock_status === 'instock' ? 1 : 0),
            minStock: 0,
            location: '',
            supplier: '',
            description: p.description ? p.description.replace(/<[^>]*>/g, '') : '',
            imgBase64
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
          logger.warn('woocommerce.import.product.error', { product: p.name, error: e.message });
          errors++;
        }
      }
      page++;
    }
    await db.write();
    const cfg = getConfig();
    cfg.lastSyncProductsImport = new Date().toISOString();
    setConfig(cfg);
    logger.info('woocommerce.sync.products.import', { imported, updated, errors });
    res.json({ ok: true, message: `Products imported: ${imported} created, ${updated} updated, ${errors} errors` });
  } catch (e) {
    logger.error('woocommerce.sync.products.import.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── Get single order detail ──────────────

router.get('/orders/:id', requireAuth, async (req, res) => {
  try {
    const data = await wcFetch('GET', 'orders/' + req.params.id);
    if (!data || !data.id) return res.status(404).json({ ok: false, error: 'Order not found' });
    res.json({ ok: true, order: data });
  } catch (e) {
    logger.warn('woocommerce.order.detail.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── List WooCommerce orders ───────────────

router.get('/orders', requireAuth, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = Math.min(parseInt(req.query.per_page) || 20, 100);
    const data = await wcFetch('GET', `orders?page=${page}&per_page=${perPage}&status=any`);
    res.json({ ok: true, orders: Array.isArray(data) ? data : [], page, perPage });
  } catch (e) {
    logger.warn('woocommerce.orders.list.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Check for new orders (polling) ──────────

router.get('/orders/check', requireAuth, async (req, res) => {
  try {
    const cfg = getConfig();
    const lastChecked = cfg.lastCheckedOrderId || 0;
    const data = await wcFetch('GET', 'orders?per_page=5&orderby=id&order=desc');
    const orders = Array.isArray(data) ? data : [];
    const maxId = orders.reduce((m, o) => Math.max(m, o.id), 0);
    cfg.lastCheckedOrderId = maxId;
    setConfig(cfg);
    const newOrders = lastChecked > 0 ? orders.filter(o => o.id > lastChecked) : [];
    logger.info('woocommerce.orders.check', { lastChecked, maxId, newCount: newOrders.length });
    res.json({ ok: true, orders: newOrders });
  } catch (e) {
    logger.warn('woocommerce.orders.check.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Import WooCommerce order as invoice ───

router.post('/orders/:id/import', requireAuth, async (req, res) => {
  try {
    const order = await wcFetch('GET', 'orders/' + req.params.id);
    if (!order || !order.id) return res.status(404).json({ ok: false, error: 'Order not found' });

    const items = (order.line_items || []).map(it => ({
      desc: it.name,
      qty: it.quantity || 1,
      price: parseFloat(it.price) || 0
    }));

    const invoice = {
      id: 'WC-' + order.id,
      client: order.billing?.first_name + ' ' + (order.billing?.last_name || ''),
      phone: order.billing?.phone || '',
      date: order.date_created ? order.date_created.slice(0, 10) : new Date().toISOString().slice(0, 10),
      due: order.date_created ? order.date_created.slice(0, 10) : '',
      total: parseFloat(order.total) || 0,
      _items: items,
      _tax: 0,
      _ship: 0,
      _inst: 0,
      _instVal: 0,
      _disc: 0,
      _discVal: 0,
      _paid: parseFloat(order.total) || 0,
      _terms: [],
      _wc_order_id: order.id,
      _wc_order_status: order.status,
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

    logger.info('woocommerce.order.imported', { orderId: order.id, invoiceId: invoice.id });
    res.json({ ok: true, message: 'Order #' + order.id + ' imported as invoice WC-' + order.id, invoice });
  } catch (e) {
    logger.warn('woocommerce.order.import.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

module.exports = router;
module.exports.wcFetch = wcFetch;
module.exports.wpFetch = wpFetch;
module.exports.getConfig = getConfig;
module.exports.setConfig = setConfig;
module.exports.uploadImageToWooCommerce = uploadImageToWooCommerce;
module.exports.logger = logger;
