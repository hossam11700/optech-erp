# AI Purchase Document Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upload an invoice PDF/image to AI Agent, normalize its purchase fields with a dedicated vision route, and open the existing Purchase Costs form prefilled for explicit review.

**Architecture:** PDF.js renders pages locally in the browser. A small server helper owns the purchase prompt, JSON parsing and normalization; `server/routes/ai-agent.js` only validates input and returns the invoice. The client keeps contact-image and purchase-invoice flows separate and calls the existing new-purchase modal without changing save behavior.

**Tech Stack:** Node/Express, OpenAI-compatible vision messages, PDF.js in the browser, Node `node:test`, existing Purchase Costs JavaScript.

## Global Constraints

- Work on `main` with the user's approval; each commit needs explicit approval and exact paths.
- No database write during extraction. Saving happens only when the user clicks the existing **Save Purchase Invoice** button.
- No real AI request during automated tests and no campaign/message sends.
- Do not edit legacy `public/js/app.js`, print templates, WooCommerce, or any data file.
- Accept images/PDF up to 12 MB and at most 4 rendered pages; 8 MB decoded-size cap per page on the server.
- New English strings get Arabic entries in `public/js/i18n.js`.
- `pdfjs-dist` is installed locally in this project; no global package or CDN.

---

### Task 1: Read-only purchase vision endpoint and normalizer

**Files:**
- Create: `server/lib/ai-purchase-document.js`
- Modify: `server/routes/ai-agent.js`
- Test: `tests/ai-purchase-document.test.js`

**Interfaces:**
- Consumes: `complete({messages,maxTokens,temperature,fetchImpl,config})` from `server/lib/ai-client.js`.
- Produces: `normalizeInvoice(raw)`, `extractPurchaseDocument({pages,text,prompt,fetchImpl,config})`, and `POST /api/ai/agent/purchase-document` (the router is mounted at `/api/ai/agent`).

- [ ] **Step 1: Write failing server tests**

Create `tests/ai-purchase-document.test.js`:

```js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const lib = require(path.join(ROOT, 'server', 'lib', 'ai-purchase-document.js'));

test('normalizes supplier, currency, shipping and items without any DB write', async () => {
  const result = await lib.extractPurchaseDocument({
    pages: ['data:image/jpeg;base64,QUJD'],
    prompt: '',
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'vision-test' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({
        invoiceNo: 'INV-9', date: '17/12/2026', supplier: 'ABC', currency: 'USD',
        exchangeRate: 48.5, customsEGP: 120, shipping: 300,
        items: [{ desc: 'Screen', qty: 2, price: 100 }, { desc: 'Cable', qty: 1, price: 10 }]
      }) } }] })
    })
  });
  assert.equal(result.supplier, 'ABC');
  assert.equal(result.currency, 'USD');
  assert.equal(result.shipping, 300);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].price, 100);
  const route = require('fs').readFileSync(path.join(ROOT, 'server', 'routes', 'ai-agent.js'), 'utf8');
  assert.ok(!/purchase-document[\s\S]{0,1500}db\.(insert|update)/.test(route));
});

test('rejects malformed AI JSON and invoices with no valid items', async () => {
  assert.throws(() => lib.normalizeInvoice({ items: [{ desc: '', qty: 0, price: 0 }] }), /No valid invoice items/);
  await assert.rejects(lib.extractPurchaseDocument({
    pages: ['data:image/jpeg;base64,QUJD'],
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'vision-test' },
    fetchImpl: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'not-json' } }] }) })
  }), /Failed to parse AI response/);
});

test('page contract: one to four data images only', async () => {
  await assert.rejects(lib.extractPurchaseDocument({ pages: [] }), /1 to 4 images/);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:application/pdf;base64,QUJD'] }), /data:image/);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:image/jpeg;base64,' + 'A'.repeat(12 * 1024 * 1024)] }), /8MB/);
});
```

- [ ] **Step 2: Verify RED**

Run: `node --test tests/ai-purchase-document.test.js`  
Expected: FAIL because `server/lib/ai-purchase-document.js` does not exist.

- [ ] **Step 3: Implement the helper**

```js
'use strict';
const { complete } = require('./ai-client');

function parseJson(content) {
  const cleaned = String(content || '').replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Failed to parse AI response');
  try { return JSON.parse(cleaned.slice(start, end + 1)); }
  catch (_) { throw new Error('Failed to parse AI response'); }
}

function normalizeInvoice(raw) {
  const source = raw && raw.invoice ? raw.invoice : (raw || {});
  const warnings = Array.isArray(source.warnings) ? source.warnings.map(String) : [];
  const items = [];
  for (const row of (Array.isArray(source.items) ? source.items : []).slice(0, 100)) {
    const desc = String(row.desc || row.description || row.name || row.product || '').trim();
    const qty = Number(row.qty ?? row.quantity ?? 1);
    const price = Number(row.price ?? row.unitPrice ?? row.priceUSD ?? row.cost ?? row.unitCost ?? 0);
    if (!desc || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      warnings.push('An invalid item was omitted'); continue;
    }
    items.push({ desc, qty, price });
  }
  if (!items.length) throw new Error('No valid invoice items could be extracted');
  const currency = String(source.currency || '').toUpperCase() === 'EGP' ? 'EGP' : 'USD';
  const numberOr = (v, fallback) => Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback;
  return {
    invoiceNo: String(source.invoiceNo || source.invoiceNumber || source.number || ''),
    date: String(source.date || ''),
    supplier: String(source.supplier || source.vendor || ''),
    currency,
    exchangeRate: currency === 'USD' ? numberOr(source.exchangeRate ?? source.rate, 50) : 1,
    customsEGP: numberOr(source.customsEGP ?? source.customs, 0),
    shipping: numberOr(source.shipping ?? source.shippingCost ?? source.shippingUSD ?? source.shippingEGP, 0),
    notes: String(source.notes || ''),
    items,
    warnings
  };
}

async function extractPurchaseDocument({ pages, prompt, fetchImpl, config }) {
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > 4) throw new Error('Provide 1 to 4 images');
  for (const page of pages) {
    if (typeof page !== 'string' || !/^data:image\/(png|jpe?g|gif|webp);base64,/.test(page.slice(0, 100))) throw new Error('Each page must be a data:image base64 URL');
    if (Math.floor(page.length * 3 / 4) > 8 * 1024 * 1024) throw new Error('Each image must be under 8MB');
  }
  const content = await complete({
    messages: [
      { role: 'system', content: 'Extract a purchase invoice as strict JSON only: invoiceNo,date,supplier,currency(USD|EGP),exchangeRate,customsEGP,shipping,notes,items[{desc,qty,price}],warnings[]. Read Arabic and English. Never invent missing values; use empty strings/0 and add warnings.' },
      { role: 'user', content: [{ type: 'text', text: String(prompt || 'Extract this purchase invoice.') }, ...pages.map((url) => ({ type: 'image_url', image_url: { url, detail: 'high' } }))]
    ],
    maxTokens: 4000, temperature: 0.1, fetchImpl, config
  });
  return normalizeInvoice(parseJson(content));
}

module.exports = { normalizeInvoice, extractPurchaseDocument };
```

- [ ] **Step 4: Add the authenticated route**

In `server/routes/ai-agent.js` import `extractPurchaseDocument`, then add before the generic `/` handler:

```js
router.post('/purchase-document', aiLimiter, requireAuth, async (req, res) => {
  try {
    const invoice = await extractPurchaseDocument({ pages: req.body && req.body.pages, prompt: req.body && (req.body.prompt || req.body.command) });
    res.json({ ok: true, invoice });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});
```

Run: `node --test tests/ai-purchase-document.test.js`  
Expected: PASS, zero failures and no real fetch.

- [ ] **Step 5: Commit after explicit approval**

```bash
git add -- server/lib/ai-purchase-document.js server/routes/ai-agent.js tests/ai-purchase-document.test.js
git commit -m "feat: extract purchase invoices with AI vision"
```

---

### Task 2: PDF upload flow and Purchase Costs review mapping

**Files:**
- Modify: `package.json`, `package-lock.json`
- Create: `public/js/vendor/pdfjs/pdf.min.mjs`, `public/js/vendor/pdfjs/pdf.worker.min.mjs`
- Modify: `public/js/main.js` (upload kind, PDF pages, purchase response)
- Modify: `public/js/modules/purchases.js` (`openPurchaseModalFromAI`)
- Modify: `public/js/i18n.js`
- Test: `tests/ai-purchase-client.test.js`

**Interfaces:**
- Consumes: Task 1 response `{ok:true,invoice}` and existing `openPurchaseModal()`, `setPCurrency`, `pRowHTML`, `pCalc`.
- Produces: `openAgentUpload(kind)`, `_agentPdfPages(file)`, `agentReviewPurchaseInvoice()`, `openPurchaseModalFromAI(invoice)`.

- [ ] **Step 1: Install and vendor PDF.js**

```bash
npm install pdfjs-dist --save-exact
mkdir -p public/js/vendor/pdfjs
cp node_modules/pdfjs-dist/build/pdf.min.mjs public/js/vendor/pdfjs/pdf.min.js
cp node_modules/pdfjs-dist/build/pdf.worker.min.mjs public/js/vendor/pdfjs/pdf.worker.min.js
```

The vendored files MUST end in `.js`: the ERP server serves `.mjs` as
`application/octet-stream`, and the browser then refuses to load the module
("Failed to fetch dynamically imported module"). `.js` is served as
`application/javascript` and works for both the dynamic import and the
module worker PDF.js spawns.

- [ ] **Step 2: Write failing client contracts**

```js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const main = read('public', 'js', 'main.js');
const purchases = read('public', 'js', 'modules', 'purchases.js');
const i18n = read('public', 'js', 'i18n.js');

test('AI Agent separates contact and purchase uploads and renders at most four pages', () => {
  assert.match(main, /function openAgentUpload\(kind\)/);
  assert.match(main, /kind === 'purchase'/);
  assert.match(main, /application\/pdf/);
  assert.match(main, /Math\.min\(doc\.numPages, 4\)/);
  assert.match(main, /\/api\/ai-agent\/purchase-document/);
  assert.match(main, /function agentReviewPurchaseInvoice\(/);
  assert.match(main, /pdf\.worker\.min\.mjs/);
});

test('the review action fills the existing new purchase modal without saving', () => {
  const fn = purchases.slice(purchases.indexOf('function openPurchaseModalFromAI('), purchases.indexOf('function pRowHTML('));
  assert.match(fn, /openPurchaseModal\(\)/);
  assert.match(fn, /p-supplier/);
  assert.match(fn, /p-shipping/);
  assert.match(fn, /pRowHTML\(it\.desc, it\.qty, it\.price\)/);
  assert.match(fn, /setPCurrency\(currency\)/);
  assert.match(fn, /pCalc\(\)/);
  assert.ok(!/pSave\(|saveDB\(/.test(fn));
  for (const key of ['Extract purchase invoice', 'Review in Purchase Costs', 'No valid invoice items could be extracted']) {
    assert.ok(i18n.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});
```

Run: `node --test tests/ai-purchase-client.test.js`  
Expected: FAIL because the functions are absent.

- [ ] **Step 3: Implement PDF/image selection and page rendering**

Add `let _agentUploadKind = 'contact';` and:

```js
function openAgentUpload(kind) {
  _agentUploadKind = kind === 'purchase' ? 'purchase' : 'contact';
  const input = document.getElementById('agent-image-input');
  input.accept = _agentUploadKind === 'purchase' ? 'image/*,application/pdf' : 'image/*';
  input.click();
}

async function _agentPdfPages(file) {
  const pdfjs = await import('/js/vendor/pdfjs/pdf.min.js');
  pdfjs.GlobalWorkerOptions.workerSrc = '/js/vendor/pdfjs/pdf.worker.min.js';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let number = 1; number <= Math.min(doc.numPages, 4); number++) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    pages.push(canvas.toDataURL('image/jpeg', 0.85));
  }
  return { pages, truncated: doc.numPages > 4 };
}
```

In `handleImageUpload`, reject unsupported files and >12 MB. For a purchase PDF call `_agentPdfPages`; for all other files use the existing FileReader. Set `_pendingImage = { base64, name:file.name, kind:_agentUploadKind, pages, truncated }` and show the page count in the preview. Replace both existing button handlers with `openAgentUpload('contact')`, and add an **Extract purchase invoice** button using `openAgentUpload('purchase')`.

- [ ] **Step 4: Implement purchase response and review mapping**

In `sendAgentMessage`, when `sendingImage.kind === 'purchase'`, POST `{pages:sendingImage.pages, text:sendingImage.text, prompt:command}` to `/api/ai/agent/purchase-document`; contact images keep the existing `/api/ai/agent` body. Add `_agentPurchaseDraft = data.invoice`, show warnings, and a `Review in Purchase Costs` button calling `agentReviewPurchaseInvoice()`:

```js
let _agentPurchaseDraft = null;
function agentReviewPurchaseInvoice() {
  if (_agentPurchaseDraft) openPurchaseModalFromAI(_agentPurchaseDraft);
}
```

In `purchases.js` add:

```js
function openPurchaseModalFromAI(invoice) {
  if (!invoice || !Array.isArray(invoice.items) || !invoice.items.length) return;
  openPurchaseModal();
  const currency = invoice.currency === 'EGP' ? 'EGP' : 'USD';
  setPCurrency(currency);
  const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value == null ? '' : String(value); };
  if (invoice.invoiceNo) set('p-no', invoice.invoiceNo);
  set('p-date', invoice.date || '');
  set('p-supplier', invoice.supplier || '');
  set('p-rate', currency === 'USD' ? (invoice.exchangeRate || 50) : 1);
  set('p-customs', invoice.customsEGP || 0);
  set('p-shipping', invoice.shipping || 0);
  set('p-notes', invoice.notes || '');
  const tbody = document.querySelector('#p-items tbody');
  if (tbody) tbody.innerHTML = invoice.items.map((it) => pRowHTML(it.desc, it.qty, it.price)).join('');
  pCalc();
}
```

Add Arabic for `Extract purchase invoice`, `Review in Purchase Costs`, and `No valid invoice items could be extracted`.

- [ ] **Step 5: Verify client contracts and existing purchases tests**

Run: `node --test tests/ai-purchase-client.test.js tests/purchases.test.js`  
If `tests/purchases.test.js` does not exist, run `node --test tests/ai-purchase-client.test.js` plus the closest existing purchase test files. Expected: PASS.

- [ ] **Step 6: Commit after explicit approval**

```bash
git add -- package.json package-lock.json public/js/vendor/pdfjs public/js/main.js public/js/modules/purchases.js public/js/i18n.js tests/ai-purchase-client.test.js
git commit -m "feat: review AI-extracted invoices in purchase costs"
```

---

### Task 3: Cache-busts and complete verification

**Files:**
- Modify: `public/index.html`
- Modify: affected cache-bust test pins

- [ ] **Step 1: Update versions and run the full suite**

Set `main.js` and `purchases.js` to `?v=20261217b`, and `i18n.js` to `?v=20261217b`. Update affected test pins.

```bash
node --check public/js/main.js
node --check public/js/modules/purchases.js
node --check server/lib/ai-purchase-document.js
node --check server/routes/ai-agent.js
git diff --check -- public/js/main.js public/js/modules/purchases.js public/js/i18n.js public/index.html server/lib/ai-purchase-document.js server/routes/ai-agent.js tests
npm test > /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-ai-purchase-document.out 2>&1
```

Expected: all checks pass and the suite reports `fail 0`.

- [ ] **Step 2: Browser verification without saving**

Use a synthetic `window._agentPurchaseDraft` or a stubbed `/api/ai/agent/purchase-document` response to verify the Review action fills supplier/currency/shipping/items and calls `openPurchaseModal` once. Do not click `pSave` and do not call the real AI endpoint. Confirm no new `purchase_invoices` record is created.

- [ ] **Step 3: Final commit after explicit approval**

```bash
git add -- public/index.html tests/ai-purchase-document.test.js tests/ai-purchase-client.test.js tests/wa-message-actions.test.js tests/wa-desktop-ui.test.js tests/wa-ai.test.js tests/wa-crm.test.js tests/wa-inbox-layout.test.js tests/wa-campaign.test.js tests/wa-voice.test.js tests/wa-inbox-ux.test.js tests/wa-labels.test.js tests/wa-campaign-labels.test.js
git commit -m "test: verify AI purchase document extraction"
```

A real invoice/AI extraction is a separate live test requiring the user's approval and an approved server restart for the new route.
