const express = require('express');
const fs = require('fs');
const helmet = require('helmet');
const path = require('path');
const dns = require('dns').promises;
const rateLimit = require('express-rate-limit');
const config = require('./config');
const logger = require('./lib/logger');
const { guardBody } = require('./middleware/validate');
const { requireAuth } = require('./middleware/requireAuth');
const netSecurity = require('./lib/netSecurity');
const mediaAuth = require('./lib/media-auth');
const db = require('./lib/db');
const wcRouter = require('./routes/woocommerce');
const wcP = wcRouter.wcFetch;
const wpFetch = wcRouter.wpFetch;
const wcCfg = wcRouter.getConfig;
const wcSetCfg = wcRouter.setConfig;
const wcLog = wcRouter.logger;
const wcUpload = wcRouter.uploadImageToWooCommerce;

const bcrypt = require('bcryptjs');

async function bootstrap() {
  const db = require('./lib/db');
  if (!db.ensureWritable()) {
    logger.warn('db.startup.directory-not-writable', { path: config.DB_FILE });
  }
  const users = db.collection('users');
  let needWrite = false;
  for (const u of users) {
    if (u.password && !u.password.startsWith('$2b$') && !u.password.startsWith('$2a$')) {
      u.password = await bcrypt.hash(u.password, 10);
      needWrite = true;
    }
  }
  if (users.length === 0 || !users.find(u => u.id === '1')) {
    const hash = await bcrypt.hash('1234', 10);
    users.push({ id: '1', username: 'admin', password: hash, name: 'Administrator', role: 'admin', active: true, created: new Date().toISOString().slice(0, 10) });
    needWrite = true;
    logger.warn('auth.default-admin-seeded', { username: 'admin', hint: 'change the default password immediately' });
  }
  if (needWrite) await db.write();
  try {
    fs.chmodSync(path.join(__dirname, '..', 'data'), 0o700);
    fs.chmodSync(path.join(__dirname, '..', 'data', 'wa_media'), 0o700);
  } catch (e) {
    logger.warn('data.dir-chmod.failed', { error: e.message });
  }
}

const app = express();

app.set('trust proxy', netSecurity.parseTrustProxy(config.TRUST_PROXY, (m, d) => logger.warn(m, d)));
app.use(netSecurity.createHostGuard({
  allowed: netSecurity.normalizeAllowedHosts(config.ALLOWED_HOSTS),
  isProduction: config.NODE_ENV === 'production',
  logger,
  tag: 'index'
}));

app.use(helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: {
    directives: {
      "script-src-attr": ["'unsafe-inline'"],
      defaultSrc:["'self'"],
      // 'wasm-unsafe-eval' lets WebAssembly compile (the local OCR engine,
      // tesseract.js) — it does NOT allow JavaScript eval.
      scriptSrc:["'self'","'unsafe-inline'","'wasm-unsafe-eval'","https://cdn.jsdelivr.net","https://cdnjs.cloudflare.com"],
      styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"],
      fontSrc:["'self'","https://fonts.gstatic.com","data:"],
      imgSrc:["'self'","data:","blob:","*"],
      // tesseract.js runs OCR in a blob: worker (Chrome refuses cross-origin
      // workers), which downloads its core and English language data from
      // these two CDN origins.
      workerSrc:["'self'","blob:"],
      connectSrc:["'self'", ...(config.ai.endpoint ? [new URL(config.ai.endpoint).origin] : []), "https://cdn.jsdelivr.net", "https://tessdata.projectnaptha.com"],
      objectSrc:["'none'"],
      baseUri:["'self'"],
      frameAncestors:["'none'"],
      // helmet's default includes upgrade-insecure-requests, which silently
      // rewrites every http:// subresource to https:// — fatal on plain-HTTP
      // LAN deployments (phone requests http://mac:3000/css/x.css → browser
      // tries https:// → connection fails → unstyled, scriptless page).
      // Re-enable ONLY when TLS actually terminates in front of the app.
      upgradeInsecureRequests: null
    }
  }
}));

// Print templates are loaded into a hidden same-origin iframe by the
// save-and-print flows (invoices, quotations, receipts, POs, dispatch
// notes). helmet's global frame-ancestors 'none' blocks that iframe, so
// the print dialog never opens. Relax ONLY /print/ pages to allow
// same-origin framing; every other response keeps frame-ancestors 'none'
// (anti-clickjacking intact, foreign origins still blocked).
app.use((req, res, next) => {
  if (req.path.startsWith('/print/')) {
    const csp = res.getHeader('Content-Security-Policy');
    if (typeof csp === 'string') {
      res.setHeader('Content-Security-Policy', csp.replace(/frame-ancestors\s+'none'/, "frame-ancestors 'self'"));
    }
  }
  next();
});

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Try again in 60 seconds.' }
});
// Rate-limit login BEFORE body parsing so unauthenticated requests can't burn CPU on 50MB bodies.
app.use('/api/auth/login', loginLimiter);

// Stricter limiter for the server-side image proxy (authenticated but abusable).
const proxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many proxy requests. Try again in 60 seconds.' }
});

// verify: keep the raw body — Meta's webhook signs it (X-Hub-Signature-256).
app.use(express.json({
  limit: config.DATA_LIMIT,
  verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); }
}));
app.use('/api/images', express.json({ limit: '50mb' }));
app.use(guardBody);

// ── CORS: same-origin app + allowlisted extra origins ──
// The SPA is served by this same server, so browsers never need cross-origin
// grants for normal use. Anything beyond the allowlist gets no ACAO header.
const corsAllowlist = netSecurity.normalizeCorsOrigins(config.CORS_ORIGINS);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && corsAllowlist.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, x-auth-token');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(corsAllowlist.includes(origin) ? 200 : 403);
  next();
});

app.use((req, res, next) => {
  logger.info(req.method + ' ' + req.path);
  next();
});

const publicPath = path.resolve(__dirname, '..', 'public');
app.use(require('./middleware/static')(publicPath));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/audit', require('./routes/audit'));
app.use('/api/db', require('./routes/data'));
app.use('/api/activities', require('./routes/activities'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/ai/agent', require('./routes/ai-agent'));
app.get('/print/Dispatch-Note.html', requireAuth, (req, res) => {
  res.sendFile(path.join(publicPath, 'print', 'Dispatch-Note.html'));
});
app.use('/api/pdf', require('./routes/pdf'));
const odooRoutes = require('./routes/odoo');
app.use('/api/odoo', odooRoutes);
/* API key watchdog: Odoo keys expire, and an expired key silently kills the
   integration. The key is replaced while it is still valid — once it is dead
   Odoo can no longer mint a successor from it. */
setTimeout(() => { odooRoutes.maybeRotateOdooKey(); }, 60000);
setInterval(() => { odooRoutes.maybeRotateOdooKey(); }, 6 * 60 * 60 * 1000);
app.use('/api/images', require('./routes/images'));

// ── WhatsApp Business Cloud API (official Meta API + public webhook) ──
app.use('/api/wa-business', require('./routes/wa-business'));
app.use('/api/wa-local', require('./routes/wa-local'));
app.use('/api/wa-local/campaigns', require('./routes/wa-campaign'));
app.use('/api/wa-ai', require('./routes/wa-ai'));
app.use('/api/wa-quick-replies', require('./routes/wa-quick-replies'));
app.use('/api/wa-appointments', require('./routes/wa-appointments'));
app.use('/api/wa-quotation-sends', require('./routes/wa-quotation-sends'));
// Resume the linked device on boot: without this a restart silently
// stops incoming messages until someone presses Start again.
setTimeout(() => { try { require('./lib/wa-local').autoStart(); } catch (_) {} }, 2000);
// Appointment reminders (Phase 5): evening-before sends run on this
// tick; .unref() inside keeps it from holding the process open.
setTimeout(() => { try { require('./lib/wa-remind').start(); } catch (_) {} }, 2000);
// A restart (launchctl) delivers SIGTERM. `process.on('exit')` never runs
// for a signal, so flush the chat store first — a debounced second of
// updates would otherwise be lost on every restart.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { require('./lib/wa-remind').stop(); } catch (_) {}
    try { require('./lib/wa-local').shutdown(); } catch (_) {}
    process.exit(0);
  });
}

// ── WhatsApp media (historical attachments; signed URLs in production) ──
app.use('/media/wa', mediaAuth.createMediaGuard(), express.static(path.join(__dirname, '..', 'data', 'wa_media')));

// Inline handlers take priority over the router for these specific paths
app.post('/api/woocommerce/sync/products/import', requireAuth, async (req, res) => {
  try {
    const data = db.read();
    let page = 1, imported = 0, updated = 0, errors = 0;
    const inventory = data.inventory || [];
    while (true) {
      const products = await wcP('GET', `products?page=${page}&per_page=100`);
      if (!Array.isArray(products) || products.length === 0) break;
      for (const p of products) {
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
            name: p.name || '', sku: p.sku || '', category: cat, unit: 'pcs',
            costPrice: parseFloat(p.regular_price || 0), salePrice: parseFloat(p.regular_price || 0),
            currentStock: p.stock_quantity != null ? p.stock_quantity : (p.stock_status === 'instock' ? 1 : 0),
            minStock: 0, location: '', supplier: '',
            description: p.description ? p.description.replace(/<[^>]*>/g, '') : '', imgBase64
          };
          if (existing >= 0) {
            inventory[existing] = { ...inventory[existing], ...rec, id: inventory[existing].id, created: inventory[existing].created };
            updated++;
          } else {
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            rec.id = id; rec.created = new Date().toLocaleDateString();
            inventory.push(rec);
            imported++;
          }
        } catch (e) {
          wcLog.warn('woocommerce.inline.import.product.error', { product: p.name, error: e.message });
          errors++;
        }
      }
      page++;
    }
    data.inventory = inventory;
    await db.write();
    const cfg = wcCfg();
    cfg.lastSyncProductsImport = new Date().toISOString();
    wcSetCfg(cfg);
    res.json({ ok: true, message: `Products imported: ${imported} created, ${updated} updated, ${errors} errors` });
    wcLog.info('woocommerce.inline.import.products', { imported, updated, errors });
  } catch (e) {
    wcLog.error('woocommerce.inline.import.products.failed', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/woocommerce/orders/:id', requireAuth, async (req, res) => {
  try {
    const data = await wcP('GET', 'orders/' + req.params.id);
    if (!data || !data.id) return res.status(404).json({ ok: false, error: 'Order not found' });
    res.json({ ok: true, order: data });
  } catch (e) {
    wcLog.warn('woocommerce.inline.order.detail.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.get('/api/woocommerce/products', requireAuth, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = Math.min(parseInt(req.query.per_page) || 50, 100);
    const search = req.query.search || '';
    let path = `products?page=${page}&per_page=${perPage}`;
    if (search) path += '&search=' + encodeURIComponent(search);
    const data = await wcP('GET', path);
    res.json({ ok: true, products: Array.isArray(data) ? data : [], page, perPage });
  } catch (e) {
    wcLog.warn('woocommerce.inline.products.list.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.get('/api/woocommerce/products/:id', requireAuth, async (req, res) => {
  try {
    const data = await wcP('GET', 'products/' + req.params.id);
    if (!data || !data.id) return res.status(404).json({ ok: false, error: 'Product not found' });
    if (Array.isArray(data.images)) {
      data.images = await Promise.all(data.images.map(async img => {
        if (img.src && !img.src.startsWith('data:')) {
          try {
            const _ref = (() => { try { const _c = wcCfg(); return _c.siteUrl || img.src; } catch { return img.src; } })();
            const r = await fetch(img.src, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': _ref
              },
              signal: AbortSignal.timeout(8000)
            });
            if (r.ok) {
              const ct = r.headers.get('content-type') || '';
              if (ct.startsWith('image/')) {
                const buf = await r.arrayBuffer();
                img.src = 'data:' + ct + ';base64,' + Buffer.from(buf).toString('base64');
              }
            }
          } catch {}
        }
        return img;
      }));
    }
    res.json({ ok: true, product: data });
  } catch (e) {
    wcLog.warn('woocommerce.inline.products.detail.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.put('/api/woocommerce/products/:id', requireAuth, async (req, res) => {
  try {
    const body = { ...req.body };
    if (Array.isArray(body.images)) {
      body.images = body.images.filter(img => img && (img.id || img.src));
      body.images = await Promise.all(body.images.map(async img => {
        if (img.src && img.src.startsWith('data:')) {
          const uploaded = await wcUpload(img.src, 'product-image');
          return { id: uploaded.id };
        }
        return img;
      }));
    }
    const data = await wcP('PUT', 'products/' + req.params.id, body);
    res.json({ ok: true, product: data });
  } catch (e) {
    wcLog.warn('woocommerce.inline.products.update.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/woocommerce/products/:id/duplicate', requireAuth, async (req, res) => {
  try {
    const existing = await wcP('GET', 'products/' + req.params.id);
    if (!existing || !existing.id) return res.status(404).json({ ok: false, error: 'Product not found' });
    const dup = { ...existing };
    delete dup.id; delete dup.date_created; delete dup.date_modified;
    delete dup.slug; delete dup.permalink; delete dup.sku;
    if (Array.isArray(dup.images)) {
      dup.images = dup.images.filter(i => i && (i.id || i.src)).map(i => ({ id: i.id }));
    }
    const created = await wcP('POST', 'products', dup);
    res.json({ ok: true, product: created });
  } catch (e) {
    wcLog.warn('woocommerce.inline.products.duplicate.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.delete('/api/woocommerce/products/:id', requireAuth, async (req, res) => {
  try {
    await wcP('DELETE', 'products/' + req.params.id + '?force=true');
    res.json({ ok: true });
  } catch (e) {
    wcLog.warn('woocommerce.inline.products.delete.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Browse ALL WooCommerce images (fallback — sub-route handles first) ──
const allImagesHandler = require('./lib/wc-all-images');
app.get('/api/woocommerce/all-images', ...allImagesHandler(wcP, wcLog, wcCfg, requireAuth));

// ── WordPress Media Library CRUD (fallback — sub-route handles first) ──

app.get('/api/woocommerce/media', requireAuth, async (req, res) => {
  try {
    const cfg = wcCfg();
    if (!cfg.siteUrl || !cfg.wpUsername || !cfg.wpAppPassword) {
      return res.json({ ok: true, media: [] });
    }
    const search = req.query.search || '';
    const page = parseInt(req.query.page) || 1;
    let path = 'media?per_page=100&page=' + page;
    if (search) path += '&search=' + encodeURIComponent(search);
    const data = await wpFetch('GET', path);
    const media = Array.isArray(data) ? data.map(m => ({
      id: m.id,
      title: m.title?.rendered || '',
      alt: m.alt_text || '',
      caption: m.caption?.rendered || '',
      description: m.description?.rendered || '',
      src: m.source_url || '',
      date: m.date ? m.date.slice(0, 10) : '',
      mime: m.mime_type || '',
      sizes: m.media_details?.sizes || {}
    })) : [];
    res.json({ ok: true, media });
  } catch (e) {
    wcLog.error('woocommerce.media.list.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/woocommerce/media', requireAuth, async (req, res) => {
  try {
    const { data: base64Data, name, alt } = req.body;
    if (!base64Data) return res.status(400).json({ ok: false, error: 'Image data is required' });
    const uploaded = await wcUpload(base64Data, name || 'media-image');
    if (alt && uploaded.id) {
      try { await wpFetch('POST', 'media/' + uploaded.id, { alt_text: alt }); } catch {}
    }
    res.json({ ok: true, media: { id: uploaded.id, src: uploaded.src, name: name || 'media-image', alt: alt || '' } });
  } catch (e) {
    wcLog.error('woocommerce.media.upload.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/woocommerce/media/batch-delete', requireAuth, async (req, res) => {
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
    wcLog.info('woocommerce.media.batch-delete', { count: ids.length, deleted: results.deleted, errors: results.errors.length });
    res.json({ ok: true, deleted: results.deleted, errors: results.errors });
  } catch (e) {
    wcLog.error('woocommerce.media.batch-delete.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

// ── Param routes (must come after literal paths) ──
app.put('/api/woocommerce/media/:id', requireAuth, async (req, res) => {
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
    wcLog.error('woocommerce.media.update.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.delete('/api/woocommerce/media/:id', requireAuth, async (req, res) => {
  try {
    await wpFetch('DELETE', 'media/' + req.params.id + '?force=true');
    res.json({ ok: true });
  } catch (e) {
    wcLog.error('woocommerce.media.delete.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/woocommerce/media/:id/replace', requireAuth, async (req, res) => {
  try {
    const { data: base64Data, name } = req.body;
    if (!base64Data) return res.status(400).json({ ok: false, error: 'Image data is required' });
    const uploaded = await wcUpload(base64Data, name || 'media-image', req.params.id);
    wcLog.info('woocommerce.media.replace.success', { id: uploaded.id, src: uploaded.src });
    res.json({ ok: true, media: { id: uploaded.id, src: uploaded.src, name: name || 'media-image' } });
  } catch (e) {
    wcLog.error('woocommerce.media.replace.error', e.message);
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.use('/api/woocommerce', require('./routes/woocommerce'));

app.get('/api/proxy-image', requireAuth, proxyLimiter, async (req, res) => {
    const raw = req.query.url;
    if (!raw || typeof raw !== 'string') return res.status(400).end();
    try {
        const url = await assertSafeProxyUrl(raw);
        const r = await fetch(url.href, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': (() => { try { const c = wcCfg(); return c.siteUrl || url.href; } catch { return url.href; } })()
            },
            signal: AbortSignal.timeout(8000)
        });
        if (!r.ok) return res.status(r.status).end();
        const buf = await r.arrayBuffer();
        res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
        res.set('Cache-Control', 'public, max-age=86400');
        res.end(Buffer.from(buf));
    } catch (e) {
        res.status(400).end();
    }
});

function isBlockedIpv4(ip) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;                                  // unspecified / private-10 / loopback
    if (a === 169 && b === 254) return true;                                            // link-local (incl. cloud metadata 169.254.169.254)
    if (a === 100 && b >= 64 && b <= 127) return true;                                  // CGNAT
    if (a === 172 && b >= 16 && b <= 31) return true;                                   // private-172.16/12
    if (a === 192 && b === 168) return true;                                            // private-192.168/16
    if (a >= 224) return true;                                                          // multicast + reserved
    return false;
}

function isBlockedIp(ip) {
    if (ip.startsWith('::ffff:')) return isBlockedIpv4(ip.slice(7));                    // IPv4-mapped IPv6
    if (ip.includes(':')) {
        const lower = ip.toLowerCase();
        if (lower === '::1') return true;                                               // IPv6 loopback
        if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true; // link-local / ULA
        return false;
    }
    return isBlockedIpv4(ip);
}

async function assertSafeProxyUrl(rawUrl) {
    let u;
    try { u = new URL(rawUrl); } catch { throw new Error('Invalid URL'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Only http/https allowed');
    let hostname = u.hostname;
    if (hostname.startsWith('[')) hostname = hostname.slice(1, hostname.indexOf(']'));
    const addresses = await dns.lookup(hostname, { all: true });
    if (!addresses.length) throw new Error('Unresolvable host');
    for (const { address } of addresses) {
        if (isBlockedIp(address)) throw new Error('Destination blocked');
    }
    return u;
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'optech-erp', time: new Date().toISOString(), db: db.health() });
});

app.use('/api', (req, res) => {

  res.status(404).json({ ok: false, error: 'API endpoint not found' });
});

app.use((req, res) => {
  const candidates = [
    path.join(__dirname, '..', 'public', 'index.html'),
    path.join(__dirname, '..', 'index.html')
  ];
  const found = candidates.find(p => fs.existsSync(p));
  if (found) return res.sendFile(found);
  res.status(200).send('<!DOCTYPE html><html><head><meta charset="utf-8"><title>OPTECH ERP</title></head><body><h1>OPTECH ERP</h1><p>Server is running. <a href="/login.html">Login</a></p></body></html>');
});

bootstrap().then(() => {
  app.listen(config.PORT, config.HOST, () => {
    console.log('');
    console.log('  ╔══════════════════════════════════════════╗');
    console.log('  ║   OPTECH ERP v2  —  Server Running       ║');
    console.log(`  ║   http://${config.HOST === '0.0.0.0' ? 'localhost' : config.HOST}:${config.PORT}                 ║`);
    console.log('  ╚══════════════════════════════════════════╝');
    console.log('');
    logger.info('server.start', { port: config.PORT, host: config.HOST, env: config.NODE_ENV });
  });
}).catch(err => {
  console.error('Failed to bootstrap:', err);
  logger.error('bootstrap.failed', err.message);
  process.exit(1);
});
