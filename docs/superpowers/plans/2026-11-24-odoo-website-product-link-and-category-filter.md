# Odoo website products — product link + category filter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user edit the public link (slug) of a product published on the Odoo website and filter the ERP's website-product catalogue by category.

**Architecture:** The ERP talks to Odoo 19.3 through JSON-2. `product.template.website_url` is readonly/computed; the editable field behind it is `product.template.seo_name` (verified live: writing it changes the URL, clearing it makes Odoo rebuild the URL from the product name). The server owns the write whitelist and normalizes the slug the same way Odoo does; the client adds a category dropdown to the toolbar and a link field with a live URL preview to the product card.

**Tech Stack:** Node.js (Express 4, `node:test`), vanilla JS client modules, Odoo 19.3 JSON-2 API.

## Global Constraints

- The server write whitelist is the ONLY gate: `WEBSITE_PRODUCT_WRITABLE` in `server/routes/odoo.js`.
- Odoo 19.3 domains use the **field-first prefix notation**: `['field', 'op', value]`, combined with `'&'` / `'|'` tokens — never `['op', 'field', value]` and never a nested `['|', A, B]`.
- Never write `website_url` (readonly, computed). Write `seo_name`.
- Slug normalization (server + client preview): trim → lower-case → spaces/`_` → `-` → drop everything that is not `a-z0-9-` → collapse repeated `-` → trim leading/trailing `-` → cut at 120 characters.
- The image upload/remove flow is **not** touched (the user kept it as it is).
- The WooCommerce tab is not touched.
- Never `git add -A` / `git add .` — stage the explicit paths only. Never commit `.claude/skills/ui-ux-pro-max/*`, `.opencode/skills/ui-ux-pro-max/*`, `public/js/app.js.bak`, `public/print.zip`.
- Do not restart the ERP server or the WhatsApp worker without the user's approval.
- Every user-facing string goes through `__()` and gets an Arabic entry in `public/js/i18n.js`.

---

### Task 1: Server — filter the website products by category

**Files:**
- Modify: `tests/odoo-website-products.test.js`
- Modify: `server/routes/odoo.js` (`GET /website/products`, around line 484)

**Interfaces:**
- Consumes: `odooRpc('product.template', 'search_count' | 'search', { domain })`.
- Produces: `GET /api/odoo/website/products?category=<id>` → the same body as before (`{ ok, total, page, perPage, products }`).

- [x] **Step 1: Write the failing tests**

Add to `tests/odoo-website-products.test.js`:

```js
test('a category filter restricts the list to that website category', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { category: '17' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '&',
    ['is_published', '=', true],
    ['public_categ_ids', 'in', [17]]
  ], 'the category condition is added to the domain');
});

test('the category filter combines with the published condition and the search', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('GET', '/website/products', { query: { category: '17', search: 'epson' } });

  const search = calls.find(c => c.url.endsWith('/product.template/search'));
  assert.deepStrictEqual(search.body.domain, [
    '&', '&',
    ['is_published', '=', true],
    '|',
    ['name', 'ilike', 'epson'],
    ['default_code', 'ilike', 'epson'],
    ['public_categ_ids', 'in', [17]]
  ], 'published AND search AND category');
});

test('an invalid category is rejected and nothing is searched', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/products', { query: { category: 'abc' } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!res.body.ok);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/search')), 'nothing was searched');
});
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/odoo-website-products.test.js`
Expected: the three new tests FAIL — the category is ignored, so the domain has no `public_categ_ids` condition and the invalid category returns 200.

- [x] **Step 3: Write the minimal implementation**

In `server/routes/odoo.js`, inside `router.get('/website/products', ...)`, after the `search` block:

```js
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
```

- [x] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/odoo-website-products.test.js`
Expected: PASS (all the tests of the file, the new ones included).

- [x] **Step 5: Commit**

```bash
git add tests/odoo-website-products.test.js server/routes/odoo.js
git commit -m "feat(odoo): filter the website products by category"
```

---

### Task 2: Server — read and write the product link (slug)

**Files:**
- Modify: `tests/odoo-website-products.test.js`
- Modify: `server/routes/odoo.js` (`WEBSITE_PRODUCT_FIELDS`, `WEBSITE_PRODUCT_WRITABLE`, `_websiteProductView`, `PUT /website/products/:id`)

**Interfaces:**
- Consumes: `odooRpc('product.template', 'read' | 'write', ...)`.
- Produces: the product view gains `slug` (the raw `seo_name`) and `absoluteUrl` (the public address Odoo computed); `PUT` accepts the body key `slug`.

- [x] **Step 1: Write the failing tests**

Add `seo_name: 'epson-eb-982w'` to the `PRODUCT` fixture in `tests/odoo-website-products.test.js`, then add:

```js
test('the product view exposes the editable slug', async () => {
  const { call } = boot({ fetchImpl: odooFetch() });

  const res = await call('GET', '/website/products');

  assert.strictEqual(res.body.products[0].slug, 'epson-eb-982w');
});

test('a slug is written to the seo_name field', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { slug: 'epson-projector' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.seo_name, 'epson-projector');
});

test('the slug is normalized the way Odoo normalizes it', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { slug: 'Epson EB 982W_Projector!' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.seo_name, 'epson-eb-982w-projector',
    'lower case, spaces and underscores become dashes, the rest is dropped');
});

test('an empty slug clears seo_name so Odoo rebuilds the url from the name', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  await call('PUT', '/website/products/453', { body: { slug: '' } });

  const write = calls.find(c => c.url.endsWith('/product.template/write'));
  assert.strictEqual(write.body.vals.seo_name, false);
});

test('a slug without letters or digits is rejected and nothing is written', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', { body: { slug: '!!!' } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!res.body.ok);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/write')), 'nothing was written');
});

test('a slug that is not text is rejected and nothing is written', async () => {
  const { call, calls } = boot({ fetchImpl: odooFetch() });

  const res = await call('PUT', '/website/products/453', { body: { slug: 42 } });

  assert.strictEqual(res.statusCode, 400);
  assert.ok(!calls.some(c => c.url.endsWith('/product.template/write')), 'nothing was written');
});
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/odoo-website-products.test.js`
Expected: FAIL — `slug` is not in the product view, and the PUT answers `400 The field "slug" cannot be edited from here`.

- [x] **Step 3: Write the minimal implementation**

In `server/routes/odoo.js`:

1. `WEBSITE_PRODUCT_FIELDS` — append `'seo_name', 'website_absolute_url'`:

```js
const WEBSITE_PRODUCT_FIELDS = [
  'name', 'default_code', 'list_price', 'standard_price', 'qty_available',
  'description_sale', 'is_published', 'public_categ_ids', 'website_url', 'published_date',
  'seo_name', 'website_absolute_url'
];
```

2. `WEBSITE_PRODUCT_WRITABLE` — append the slug:

```js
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
```

3. Add the normalizer above `_websiteProductView`:

```js
/* The slug Odoo builds the public URL from. Odoo lower-cases it and turns the
   spaces into dashes (ir.http._slug → _slugify), so the ERP normalizes the
   value the same way before writing it: what the user sees is what the shop
   publishes. */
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
```

4. `_websiteProductView` — expose the slug and the public address:

```js
    const absolute = p.website_absolute_url || '';
    return {
      ...
      siteUrl: host,
      siteOrigin: absolute ? absolute.replace(/\/shop\/.*$/, '') : host,
      url: p.website_url || '',
      absoluteUrl: absolute || (host + (p.website_url || '')),
      slug: p.seo_name || '',
      ...
    };
```

5. `PUT /website/products/:id` — accept the slug (add after the `categoryIds` block):

```js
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
```

- [x] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/odoo-website-products.test.js`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-website-products.test.js server/routes/odoo.js
git commit -m "feat(odoo): edit the website product link from the erp"
```

---

### Task 3: Client — filter the catalogue by category

**Files:**
- Modify: `tests/odoo-ui.test.js` (the `boot()` element map + a new test)
- Modify: `public/js/modules/odoo.js` (`_odooWebProducts`, `renderOdooWebsiteProducts`, `loadOdooWebsiteProducts`)

**Interfaces:**
- Consumes: `GET /website/categories` → `{ ok, categories: [{ id, name }] }`; `GET /website/products?...&category=<id>`.
- Produces: `odoo-wp-category` `<select>` in the toolbar; `filterOdooWebsiteCategory()`; `_odooWebProducts.category`.

- [x] **Step 1: Write the failing test**

In `tests/odoo-ui.test.js`, add `'odoo-wp-category': { value: '' }` to the `els` map in `boot()`, then add:

```js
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
```

- [x] **Step 2: Run the test to verify it fails**

Run: `node --test tests/odoo-ui.test.js`
Expected: FAIL — there is no `odoo-wp-category` element and no `filterOdooWebsiteCategory` function.

- [x] **Step 3: Write the minimal implementation**

In `public/js/modules/odoo.js`:

1. Module state:

```js
let _odooWebProducts = { products: [], total: 0, search: '', published: 'true', category: '', page: 1, perPage: 100 };
let _odooWebCategories = [];
```

2. Add the helpers (next to `_odooWebFilter()`):

```js
function _odooWebCategory() {
    const el = document.getElementById('odoo-wp-category');
    const v = el && el.value ? String(el.value).trim() : '';
    return /^\d+$/.test(v) ? v : '';
}

/* Fill the category dropdown with the website categories. */
function _renderOdooWebCategoryOptions(sel) {
    if (!sel) return;
    const current = _odooWebProducts.category || '';
    sel.innerHTML = '<option value="">' + escapeHtml(__('All categories')) + '</option>' +
        _odooWebCategories.map(c => '<option value="' + c.id + '">' + escapeHtml(c.name || '') + '</option>').join('');
    sel.value = current;
}

async function loadOdooWebsiteCategories() {
    const sel = document.getElementById('odoo-wp-category');
    try {
        const d = await odooFetch('GET', '/website/categories');
        _odooWebCategories = d.categories || [];
    } catch (e) {
        _odooWebCategories = [];
    }
    _renderOdooWebCategoryOptions(sel);
}

function filterOdooWebsiteCategory() {
    _odooWebProducts.category = _odooWebCategory();
    _odooWebProducts.page = 1;
    loadOdooWebsiteProducts();
}
```

3. Toolbar — add the select next to the published filter:

```html
                <select id="odoo-wp-category" onchange="filterOdooWebsiteCategory()" style="border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:13px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    <option value="">${escapeHtml(__('All categories'))}</option>
                    ${_odooWebCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name || '')}</option>`).join('')}
                </select>
```

4. `renderOdooWebsiteProducts` — load the categories before the products:

```js
    await loadOdooWebsiteCategories();
    await loadOdooWebsiteProducts();
```

5. `loadOdooWebsiteProducts` — send the filter and keep it in the state:

```js
    const category = _odooWebCategory();
    ...
    let url = '/website/products?per_page=' + perPage + '&page=' + page + '&published=' + encodeURIComponent(published) + '&search=' + encodeURIComponent(search);
    if (category) url += '&category=' + encodeURIComponent(category);
    const d = await odooFetch('GET', url);
    ...
    _odooWebProducts = { products, total, search, published, category, page, perPage };
```

- [x] **Step 4: Run the test to verify it passes**

Run: `node --test tests/odoo-ui.test.js`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-ui.test.js public/js/modules/odoo.js
git commit -m "feat(odoo): filter the website products by category in the erp"
```

---

### Task 4: Client — edit the product link in the product card

**Files:**
- Modify: `tests/odoo-ui.test.js`
- Modify: `public/js/modules/odoo.js` (`editOdooWebsiteProduct`, `saveOdooWebsiteProduct`, new `previewOdooWebsiteSlug`)

**Interfaces:**
- Consumes: `PUT /website/products/:id` with the body key `slug`.
- Produces: the `odoo-wp-slug` input, the `odoo-wp-slug-preview` paragraph, `previewOdooWebsiteSlug()`.

- [x] **Step 1: Write the failing test**

Add `slug: 'epson-eb-982w'` to the `WP_PRODUCT` fixture in `tests/odoo-ui.test.js`, then add:

```js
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
```

- [x] **Step 2: Run the test to verify it fails**

Run: `node --test tests/odoo-ui.test.js`
Expected: FAIL — the modal has no `odoo-wp-slug` field and the PUT body has no `slug`.

- [x] **Step 3: Write the minimal implementation**

In `public/js/modules/odoo.js`:

1. Keep the opened product for the preview:

```js
/* The product the card is currently editing (the link preview needs its id
   and the shop origin). */
let _odooWpCurrent = null;
```

Set it in `editOdooWebsiteProduct` (right after `const p = d.product;`):

```js
        _odooWpCurrent = p;
```

2. Add the preview helper (next to `previewOdooWebsiteImage`):

```js
/* The slug Odoo builds the public URL from — the same normalization the server
   applies, so the preview shows the address the shop will publish. */
function _odooSlugify(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]+/g, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '');
}

/* Live preview of the shop address the slug produces. */
function previewOdooWebsiteSlug() {
    const el = document.getElementById('odoo-wp-slug');
    const box = document.getElementById('odoo-wp-slug-preview');
    if (!el || !box || !_odooWpCurrent) return;
    const origin = String(_odooWpCurrent.siteOrigin || _odooWpCurrent.siteUrl || '').replace(/\/+$/, '');
    const slug = _odooSlugify(el.value);
    if (!slug) {
        box.textContent = __('Leave empty to use the product name in the link') +
            ( _odooWpCurrent.absoluteUrl ? ' — ' + _odooWpCurrent.absoluteUrl : '' );
        return;
    }
    box.textContent = origin + '/shop/' + slug + '-' + _odooWpCurrent.id;
}
```

3. The modal field — add it after the SKU field (inside the `grid`):

```html
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Product link (URL)'))}</label>
                        <input id="odoo-wp-slug" type="text" value="${escapeHtml(p.slug || '')}" oninput="previewOdooWebsiteSlug()" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                        <p id="odoo-wp-slug-preview" style="font-size:11px;color:var(--text-muted,#888);margin:6px 0 0;word-break:break-all;"></p>
                    </div>
```

4. `saveOdooWebsiteProduct` — send the slug (only when the field exists, so an older card never wipes the slug):

```js
    const slugEl = document.getElementById('odoo-wp-slug');
    if (slugEl) body.slug = String(slugEl.value || '').trim();
```

- [x] **Step 4: Run the test to verify it passes**

Run: `node --test tests/odoo-ui.test.js`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-ui.test.js public/js/modules/odoo.js
git commit -m "feat(odoo): edit the website product link from the product card"
```

---

### Task 5: Arabic strings, full suite, live check

**Files:**
- Modify: `public/js/i18n.js`
- Modify: `docs/superpowers/plans/2026-11-24-odoo-website-product-link-and-category-filter.md` (tick the boxes)

**Interfaces:**
- Consumes: the strings used by Tasks 3 and 4.
- Produces: the Arabic translations of the new labels.

- [x] **Step 1: Add the Arabic translations**

In `public/js/i18n.js`, in the `_LANG_AR` object next to the other website-product strings:

```js
    "All categories": "كل التصنيفات",
    "Category": "التصنيف",
    "Product link (URL)": "لينك المنتج (الرابط)",
    "Leave empty to use the product name in the link": "سيبه فاضي عشان اسم المنتج يتحول للرابط.",
```

- [x] **Step 2: Run the whole suite**

Run: `npm test`
Expected: every test passes (the suite was 284 green before this work).

- [x] **Step 3: Check the changed files**

Run: `node --check server/routes/odoo.js && node --check public/js/modules/odoo.js && node --check public/js/i18n.js`
Expected: no output (no syntax errors).

- [x] **Step 4: Verify against the live Odoo instance**

The running ERP on `localhost:3000` already serves the new code only after the server is restarted — **ask the user before restarting** (`launchctl kickstart -k gui/$(id -u)/com.optech.erp`). Once it is restarted:

1. `GET /api/odoo/website/products?category=17` returns only the products of category 17.
2. `PUT /api/odoo/website/products/453` with `{"slug": "epson-eb-982w-test"}` changes the URL to `/shop/epson-eb-982w-test-453`, and the next read shows it.
3. Restore the original slug `epson-eb-992f-4000-lumens-wuxga` and verify the URL is back.

- [x] **Step 5: Tick the plan and commit**

> **Outcome (2026-11-24):** all five tasks are done — 296/296 tests green (284 before),
> `node --check` clean on the three changed files. The ERP was restarted with the
> user's approval (PID 22582) and the live check passed:
>
> - `GET /api/odoo/website/products?category=17` → 32 products, all in "Projectors";
>   an invalid category → `400 Invalid category id`.
> - `PUT /api/odoo/website/products/453` with a slug → the URL follows
>   (`/shop/<slug>-453`); the slug is normalized; an empty slug clears it and Odoo
>   rebuilds the URL from the product name; `!!!` is rejected. The original slug of
>   product 453 was restored and re-verified.
> - In the browser: the category dropdown lists the 15 shop categories, picking
>   "Projectors" narrows 100 rows to 32, the product card shows **لينك المنتج (الرابط)**
>   with the live preview `https://optech-eg.com/shop/<slug>-453`, and saving the
>   unchanged slug keeps the shop identical.

```bash
git add public/js/i18n.js docs/superpowers/plans/2026-11-24-odoo-website-product-link-and-category-filter.md
git commit -m "docs(odoo): add the arabic strings for the product link and the category filter"
```
