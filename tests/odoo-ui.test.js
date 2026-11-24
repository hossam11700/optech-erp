'use strict';
/**
 * Odoo module UI (public/js/modules/odoo.js) — connection feedback.
 *
 * testOdooConnection() re-renders the settings tab when it succeeds, and the
 * re-render used to overwrite the green "Connected to Odoo as …" line with the
 * generic "Configuration saved" text — the user never saw the answer to the
 * question they just asked. The result now lives in module state and is
 * re-rendered with the tab.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'public/js/modules/odoo.js'), 'utf8');

function boot({ fetchImpl }) {
  const statusEl = { innerHTML: '' };
  const keyCardEl = { innerHTML: '' };
  /* In the real DOM #odoo-wp-table lives INSIDE #odoo-content, so the content
     markup contains both the toolbar and whatever is rendered into the table. */
  const tableEl = { innerHTML: '' };
  const contentEl = {
    _html: '',
    get innerHTML() { return contentEl._html + tableEl.innerHTML; },
    set innerHTML(v) { contentEl._html = v; }
  };
  const els = { 'odoo-conn-status': statusEl, 'odoo-content': contentEl, 'odoo-key-card': keyCardEl, 'odoo-wp-table': tableEl, 'odoo-wp-filter': { value: 'true' }, 'odoo-wp-category': { value: '' }, 'odoo-wp-slug-preview': { textContent: '' } };
  const inputs = {
    'odoo-host': { value: 'https://optech.odoo.com' },
    'odoo-db': { value: 'optech' },
    'odoo-user': { value: 'info@optech-eg.com' },
    'odoo-pass': { value: 'secret' },
    'odoo-auth-mode': { value: 'auto' },
    'odoo-wp-slug': { value: 'epson-eb-982w' }
  };
  const toasts = [];
  let modalHtml = '';
  const sandbox = {
    console, setTimeout, clearTimeout, JSON, Promise,
    fetch: fetchImpl,
    document: {
      getElementById(id) {
        if (els[id]) return els[id];
        if (inputs[id]) return inputs[id];
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => []
    },
    escapeHtml: s => String(s == null ? '' : s),
    icon: () => '',
    __: k => k,
    DbClient: { getToken: () => 'test-token' },
    toast: (msg, kind) => toasts.push({ msg, kind }),
    confirm: () => true,
    openModalShell: (html) => { modalHtml = html; },
    closeModalShell: () => { modalHtml = ''; }
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'odoo.js' });
  return {
    sandbox, statusEl, contentEl, keyCardEl, toasts, els,
    getModal: () => modalHtml
  };
}

function jsonReply(body) {
  return { ok: true, status: 200, json: async () => body };
}

test('a successful connection keeps its message when the settings tab re-renders', async () => {
  const { sandbox, statusEl, toasts } = boot({
    fetchImpl: async (url) => {
      if (String(url).endsWith('/config')) return jsonReply({ ok: true, config: { host: 'https://optech.odoo.com', database: 'optech', username: 'info@optech-eg.com', password: 'aa••bb', authMode: 'auto' } });
      return jsonReply({ ok: true, message: 'Connected to Odoo as Hossam Salah (API key)' });
    }
  });

  await sandbox.testOdooConnection();
  /* switchOdooTab() re-renders the settings tab asynchronously; wait for that
     pending render, otherwise the assertion races it and passes by luck. */
  await new Promise(r => setTimeout(r, 20));

  assert.ok(statusEl.innerHTML.includes('Connected to Odoo as Hossam Salah (API key)'),
    'the success message survives the re-render: ' + statusEl.innerHTML);
  assert.ok(toasts.some(t => /Connection successful/.test(t.msg)), 'the toast still fires');
});

test('a failed connection is remembered and shown as an error', async () => {
  const { sandbox, statusEl } = boot({
    fetchImpl: async (url) => {
      if (String(url).endsWith('/config')) return jsonReply({ ok: true, config: {} });
      return { ok: false, status: 400, json: async () => ({ ok: false, error: 'Odoo: Odoo API key rejected: Invalid apikey.' }) };
    }
  });

  await sandbox.testOdooConnection();
  await new Promise(r => setTimeout(r, 20));

  assert.ok(/API key rejected/.test(statusEl.innerHTML), 'the error text is shown: ' + statusEl.innerHTML);
  assert.ok(!/Configuration saved/.test(statusEl.innerHTML), 'the generic "saved" line must not replace the error');
});

test('the connection result is kept in module state, not only in the DOM', () => {
  assert.ok(/_odooConn\b/.test(SRC), 'the result is stored on the module');
  assert.ok(/_odooConn\s*=\s*\{\s*ok:\s*true/.test(SRC), 'success is recorded');
  assert.ok(/_odooConn\s*=\s*\{\s*ok:\s*false/.test(SRC), 'failure is recorded');
});

// ── the API key card ───────────────────────────────────────────────────────

/** Answers the three calls the settings tab makes. */
function keyStatusFetch(status, extra = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    if (u.endsWith('/config')) return jsonReply({ ok: true, config: { host: 'https://optech.odoo.com', database: 'optech', username: 'info@optech-eg.com', password: 'aa••bb', authMode: 'auto' } });
    if (u.endsWith('/key/rotate')) return jsonReply({ ok: true, message: 'New Odoo API key created (never expires); previous key revoked', status: 'never' });
    if (u.endsWith('/key/status')) {
      return jsonReply(Object.assign({
        ok: true,
        authMode: 'key',
        status,
        active: { name: 'ERP', created: '2026-05-14 15:38:31', expires: null, daysLeft: null },
        keys: [{ id: 1, name: 'ERP', created: '2026-05-14 15:38:31', expires: null }],
        rotatedAt: null
      }, extra));
    }
    return jsonReply({ ok: true });
  };
}

test('the settings tab shows that the key never expires', async () => {
  const { sandbox, keyCardEl } = boot({ fetchImpl: keyStatusFetch('never') });

  await sandbox.renderOdooSettings(sandbox.document.getElementById('odoo-content'));
  await new Promise(r => setTimeout(r, 20));

  assert.match(keyCardEl.innerHTML, /Never expires/, 'the badge says the key never expires: ' + keyCardEl.innerHTML);
  assert.match(keyCardEl.innerHTML, /ERP/, 'the key name is shown');
  assert.match(keyCardEl.innerHTML, /rotateOdooKey\(\)/, 'the rotate button is there');
});

test('a key that expires soon is shown with a warning', async () => {
  const { sandbox, keyCardEl } = boot({
    fetchImpl: keyStatusFetch('expiring', {
      active: { name: 'ERP', created: '2026-05-14 15:38:31', expires: '2026-11-28 12:00:00', daysLeft: 5 }
    })
  });

  await sandbox.renderOdooSettings(sandbox.document.getElementById('odoo-content'));
  await new Promise(r => setTimeout(r, 20));

  assert.match(keyCardEl.innerHTML, /Expires in 5 days/, 'the remaining days are shown: ' + keyCardEl.innerHTML);
  assert.match(keyCardEl.innerHTML, /rotated automatically/i, 'the user is warned that it will be replaced');
});

test('the rotate button calls the rotate endpoint and refreshes the card', async () => {
  const calls = [];
  const { sandbox, keyCardEl, toasts } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push({ url: String(url), method: opts.method || 'GET' });
      return keyStatusFetch('never')(url, opts);
    }
  });

  await sandbox.rotateOdooKey();
  await new Promise(r => setTimeout(r, 20));

  assert.ok(calls.some(c => c.url.endsWith('/key/rotate') && c.method === 'POST'), 'the rotate endpoint was called');
  assert.match(keyCardEl.innerHTML, /Never expires/, 'the card shows the new state');
  assert.ok(toasts.some(t => /never expires/i.test(t.msg)), 'the user is told what happened: ' + JSON.stringify(toasts));
});

test('a failed rotation is reported instead of silently ignored', async () => {
  const { sandbox, keyCardEl, toasts } = boot({
    fetchImpl: async (url, opts = {}) => {
      const u = String(url);
      if (u.endsWith('/key/rotate')) return { ok: false, status: 400, json: async () => ({ ok: false, error: 'Odoo: Programmatic API keys are not enabled' }) };
      return keyStatusFetch('never')(url, opts);
    }
  });

  await sandbox.rotateOdooKey();
  await new Promise(r => setTimeout(r, 20));

  assert.ok(toasts.some(t => /not enabled/.test(t.msg)), 'the error reaches the user: ' + JSON.stringify(toasts));
  assert.match(keyCardEl.innerHTML, /not enabled/, 'the card shows the error');
});

// ── the website products tab ───────────────────────────────────────────────

const WP_PRODUCT = {
  id: 453,
  name: 'Epson EB-982W Projector',
  sku: 'EPS-982',
  price: 43999,
  cost: 40000,
  stock: 3,
  image: 'https://optech.odoo.com/web/image/product.template/453/image_128',
  url: '/shop/epson-eb-982w-453',
  slug: 'epson-eb-982w',
  absoluteUrl: 'https://optech-eg.com/shop/epson-eb-982w-453',
  siteOrigin: 'https://optech-eg.com',
  categories: [17],
  categoryNames: ['Projectors'],
  published: true,
  publishedDate: '2026-11-23 09:50:03',
  description: 'A projector'
};

function websiteFetch(products = [WP_PRODUCT]) {
  return async (url, opts = {}) => {
    const u = String(url).split('?')[0];
    if (u.endsWith('/website/products')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, total: products.length, page: 1, perPage: 100, products }) };
    }
    if (u.endsWith('/website/categories')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, categories: [{ id: 17, name: 'Projectors' }, { id: 21, name: 'Interactive Panels' }] }) };
    }
    if (u.endsWith('/website/products/453')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, product: WP_PRODUCT }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
}

test('the website products tab lists the products published on the shop', async () => {
  const { sandbox, contentEl } = boot({ fetchImpl: websiteFetch() });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  assert.match(contentEl.innerHTML, /Epson EB-982W Projector/, 'the product name is listed');
  assert.match(contentEl.innerHTML, /43,999/, 'the price is listed');
  assert.match(contentEl.innerHTML, /image_128/, 'the product image is listed');
  assert.match(contentEl.innerHTML, /Projectors/, 'the website category is listed');
});

test('an empty list shows a friendly empty state', async () => {
  const { sandbox, contentEl } = boot({ fetchImpl: websiteFetch([]) });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  assert.match(contentEl.innerHTML, /No published products/i, 'the empty state is shown');
});

test('the edit modal opens with the product and saves the edited fields back to Odoo', async () => {
  const calls = [];
  const { sandbox, contentEl, els, getModal, toasts } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  await sandbox.editOdooWebsiteProduct(453);
  assert.match(getModal(), /Epson EB-982W Projector/, 'the modal shows the product');

  /* the user edits the form */
  els['odoo-wp-name'] = { value: 'Epson EB-982W Projector (2026)' };
  els['odoo-wp-sku'] = { value: 'EPS-982' };
  els['odoo-wp-price'] = { value: '42500' };
  els['odoo-wp-cost'] = { value: '39000' };
  els['odoo-wp-description'] = { value: 'Updated description' };
  els['odoo-wp-published'] = { checked: false };
  els['odoo-wp-categories'] = { selectedOptions: [{ value: '21' }] };
  els['odoo-wp-image'] = { files: [] };

  await sandbox.saveOdooWebsiteProduct(453);

  const put = calls.find(c => c.method === 'PUT' && c.url.endsWith('/website/products/453'));
  assert.ok(put, 'the product was saved');
  assert.strictEqual(put.body.name, 'Epson EB-982W Projector (2026)');
  assert.strictEqual(put.body.price, 42500);
  assert.strictEqual(put.body.cost, 39000);
  assert.strictEqual(put.body.description, 'Updated description');
  assert.strictEqual(put.body.published, false);
  assert.deepStrictEqual(put.body.categoryIds, [21]);
  assert.ok(toasts.some(t => /saved|updated/i.test(t.msg)), 'the user is told it worked: ' + JSON.stringify(toasts));
});

test('the edit modal shows the product link and saves the edited one', async () => {
  const calls = [];
  const { sandbox, contentEl, els, getModal } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));
  await sandbox.editOdooWebsiteProduct(453);

  assert.match(getModal(), /odoo-wp-slug/, 'the link field is there');
  assert.match(getModal(), /epson-eb-982w/, 'the current slug is in the field');

  els['odoo-wp-name'] = { value: 'Epson' };
  els['odoo-wp-sku'] = { value: '' };
  els['odoo-wp-price'] = { value: '1' };
  els['odoo-wp-cost'] = { value: '1' };
  els['odoo-wp-description'] = { value: '' };
  els['odoo-wp-published'] = { checked: true };
  els['odoo-wp-categories'] = { selectedOptions: [] };
  els['odoo-wp-image'] = { files: [] };
  els['odoo-wp-slug'] = { value: 'epson-projector-x' };

  await sandbox.saveOdooWebsiteProduct(453);

  const put = calls.find(c => c.method === 'PUT' && c.url.endsWith('/website/products/453'));
  assert.ok(put, 'the product was saved');
  assert.strictEqual(put.body.slug, 'epson-projector-x', 'the edited link is saved');
});

test('the link preview shows the address the slug produces', async () => {
  const { sandbox, contentEl, els } = boot({ fetchImpl: websiteFetch() });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));
  await sandbox.editOdooWebsiteProduct(453);

  assert.match(els['odoo-wp-slug-preview'].textContent, /optech-eg\.com\/shop\/epson-eb-982w-453/,
    'the preview shows the public address: ' + els['odoo-wp-slug-preview'].textContent);
});

test('a failed save is reported', async () => {
  const { sandbox, contentEl, els, toasts } = boot({
    fetchImpl: async (url, opts = {}) => {
      if (String(url).endsWith('/website/products/453') && (opts.method || 'GET') === 'PUT') {
        return { ok: false, status: 400, json: async () => ({ ok: false, error: 'Odoo: The price must be a number' }) };
      }
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));
  els['odoo-wp-name'] = { value: 'X' };
  els['odoo-wp-sku'] = { value: '' };
  els['odoo-wp-price'] = { value: '1' };
  els['odoo-wp-cost'] = { value: '1' };
  els['odoo-wp-description'] = { value: '' };
  els['odoo-wp-published'] = { checked: true };
  els['odoo-wp-categories'] = { selectedOptions: [] };
  els['odoo-wp-image'] = { files: [] };

  await sandbox.saveOdooWebsiteProduct(453);

  assert.ok(toasts.some(t => /must be a number/.test(t.msg)), 'the error reaches the user: ' + JSON.stringify(toasts));
});

test('the toolbar can switch between the published products and all of them', async () => {
  const calls = [];
  const { sandbox, contentEl } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push(String(url));
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  assert.match(contentEl.innerHTML, /odoo-wp-filter/, 'the filter is there');

  sandbox.document.getElementById('odoo-wp-filter').value = 'all';
  await sandbox.loadOdooWebsiteProducts();
  await new Promise(r => setTimeout(r, 20));

  assert.ok(calls.some(u => u.includes('published=all')), 'the filter reaches the server: ' + JSON.stringify(calls));
});

test('the toolbar filters the catalogue by category', async () => {
  const calls = [];
  const { sandbox, contentEl } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push(String(url));
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  const sel = sandbox.document.getElementById('odoo-wp-category');
  assert.ok(sel, 'the category filter is there');
  assert.match(sel.innerHTML, /Projectors/, 'the website categories are offered');

  sel.value = '17';
  await sandbox.filterOdooWebsiteCategory();
  await new Promise(r => setTimeout(r, 20));

  assert.ok(calls.some(u => u.includes('category=17')), 'the category reaches the server: ' + JSON.stringify(calls));
});

test('a large catalogue is paged through', async () => {
  const calls = [];
  const { sandbox, contentEl } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push(String(url));
      const u = String(url).split('?')[0];
      if (u.endsWith('/website/products')) {
        return {
          ok: true, status: 200,
          json: async () => ({ ok: true, total: 250, page: 1, perPage: 100, products: [WP_PRODUCT] })
        };
      }
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  assert.match(contentEl.innerHTML, /odoo-wp-next/, 'the next button is there');
  assert.match(contentEl.innerHTML, /100 of 250/, 'the counts are shown');

  await sandbox.nextOdooWebsiteProductsPage();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(calls.some(u => u.includes('page=2')), 'page 2 is requested: ' + JSON.stringify(calls));

  await sandbox.prevOdooWebsiteProductsPage();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(calls.some(u => u.includes('page=1')), 'page 1 is requested again: ' + JSON.stringify(calls));
});

test('a small catalogue shows no paging controls', async () => {
  const { sandbox, contentEl } = boot({ fetchImpl: websiteFetch() });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));

  assert.doesNotMatch(contentEl.innerHTML, /odoo-wp-next/, 'no paging needed');
});

test('the edit modal can remove the image', async () => {  const calls = [];
  const { sandbox, contentEl, els, getModal } = boot({
    fetchImpl: async (url, opts = {}) => {
      calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
      return websiteFetch()(url, opts);
    }
  });

  await sandbox.renderOdooWebsiteProducts(contentEl);
  await new Promise(r => setTimeout(r, 20));
  await sandbox.editOdooWebsiteProduct(453);
  assert.match(getModal(), /removeOdooWebsiteImage\(\)/, 'the remove button is there');

  els['odoo-wp-name'] = { value: 'Epson' };
  els['odoo-wp-sku'] = { value: '' };
  els['odoo-wp-price'] = { value: '1' };
  els['odoo-wp-cost'] = { value: '1' };
  els['odoo-wp-description'] = { value: '' };
  els['odoo-wp-published'] = { checked: true };
  els['odoo-wp-categories'] = { selectedOptions: [] };
  els['odoo-wp-image'] = { files: [] };

  sandbox.removeOdooWebsiteImage();
  await sandbox.saveOdooWebsiteProduct(453);

  const put = calls.find(c => c.method === 'PUT');
  assert.strictEqual(put.body.image, false, 'the image is cleared on Odoo');
});
