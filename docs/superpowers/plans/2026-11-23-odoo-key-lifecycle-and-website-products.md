# Odoo key lifecycle + website products — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Odoo API key never expire (mint + rotate + monitor it from the ERP) and let the user list and edit the products published on the Odoo website from the ERP's Odoo integration page.

**Architecture:** All Odoo traffic goes through one transport helper in `server/routes/odoo.js` (`odooCall` for JSON-2, `odooRpc` for the legacy password fallback). The key lifecycle lives next to it (`odooKeyStatus`, `odooRotateKey`, `maybeRotateOdooKey`) and is exposed as two HTTP endpoints plus a 6-hourly watchdog tick in `server/index.js`. The website products live in two more endpoints (`GET /website/products`, `GET /website/categories`, `PUT /website/products/:id`) and a new client tab in `public/js/modules/odoo.js`.

**Tech Stack:** Node.js (Express, no new dependencies), Odoo 19 JSON-2 external API (`POST /json/2/<model>/<method>`), vanilla JS client modules, `node:test` for unit tests.

## Global Constraints

- The Odoo user (uid 2) is a **system user**: keys may be created with `expiration_date = null` → they never expire. No Odoo-side setup, no ICP change.
- `scope` must be sent as an explicit **null** (global key). `scope: ''` would store an empty scope and break authentication.
- Rotation order is fixed: **mint → verify → store → revoke**. The old key is never revoked before the new one is verified.
- JSON-2 request bodies keep `null` and `false` values; only `undefined` is dropped.
- Product updates are server-side whitelisted: `name`, `default_code`, `list_price`, `standard_price`, `description_sale`, `is_published`, `image_1920`, `public_categ_ids`.
- Images are written to `image_1920` as base64 (a `data:...;base64,` prefix is stripped), max 5 MB.
- The WooCommerce tab and everything in `public/js/modules/woocommerce.js` stay untouched.
- Never `git add -A` / `git add .` — stage explicit paths only.
- Do not restart the ERP server or the WhatsApp worker without the user's approval.
- All user-facing strings are English in the source and translated in `public/js/i18n.js`.

---

### Task 1: Key status + rotation endpoints (server)

**Files:**
- Create: `tests/odoo-key.test.js`
- Modify: `server/routes/odoo.js`

**Interfaces:**
- Consumes: `odooCall(model, method, params)` — existing JSON-2 helper.
- Produces:
  - `odooCall(model, method, params, opts)` where `opts.key` overrides the bearer token and `opts.keepNull` (default `true`) keeps explicit `null`/`false` body values.
  - `odooKeyStatus()` → `{ authMode, status, active, keys, rotatedAt }`
  - `odooRotateKey()` → `{ ok, message, status, rotatedAt }`
  - HTTP: `GET /api/odoo/key/status`, `POST /api/odoo/key/rotate`

- [x] **Step 1: Write the failing tests** in `tests/odoo-key.test.js`, using the sandbox
      pattern of `tests/odoo-json2.test.js` (stubbed `express`, `../lib/db`, `../lib/logger`,
      `../middleware/requireAuth`, and a recording `fetch`):

```js
test('rotation mints a never-expiring key, verifies it, stores it, then revokes the old one', async () => {
  // fetch stub records the order of calls:
  //   1) POST /json/2/res.users.apikeys/generate  body {key: OLD, scope: null, name: 'ERP', expiration_date: null}
  //   2) POST /json/2/res.users/context_get        Authorization: bearer NEW
  //   3) POST /json/2/res.users.apikeys/revoke     body {key: OLD}
  // assertions: the stored config password === NEW, the revoke call happened AFTER the
  // verification call, and the generate body carried scope: null + expiration_date: null.
});

test('a new key that fails verification is never stored and the old key is never revoked', async () => {
  // the context_get call answers 401 → odooRotateKey() rejects, config.password is still OLD,
  // no /revoke call was made.
});

test('a revoke failure after a successful swap is reported as a warning, not an error', async () => {
  // generate + verify succeed, revoke answers 500 → the result is still ok:true and the
  // message mentions that the previous key could not be revoked.
});

test('rotation is refused when the ERP is in legacy password mode', async () => {
  // config.password is not 40-hex → odooRotateKey() rejects with a message mentioning
  // "API-key mode"; no HTTP call was made.
});

test('the key status maps a null expiration to never, a near date to expiring and a past date to expired', async () => {
  // three res.users.apikeys read payloads → status 'never' | 'expiring' | 'expired'.
});
```

- [x] **Step 2: Run the tests and watch them fail**

Run: `node --test tests/odoo-key.test.js`
Expected: FAIL — `exports.odooRotateKey is not a function` / `exports.odooKeyStatus is not a function`.

- [x] **Step 3: Implement**

In `server/routes/odoo.js`:

```js
// odooCall gains an options bag
async function odooCall(model, method, params, opts = {}) {
  const cfg = getConfig();
  const key = opts.key || cfg.password;
  const body = {};
  Object.keys(params || {}).forEach(k => {
    if (params[k] !== undefined) body[k] = params[k];   // keep null and false
  });
  // ... headers: { 'Authorization': 'bearer ' + key, 'X-Odoo-Database': cfg.database, ... }
}

const KEY_ROTATION_WINDOW_DAYS = 14;

async function odooKeyStatus() {
  const cfg = getConfig();
  const mode = _authMode(cfg);
  const base = { authMode: mode, rotatedAt: cfg.keyRotatedAt || null };
  if (mode !== 'key') return { ...base, status: 'unknown', active: null, keys: [] };
  const uid = (await odooCall('res.users', 'context_get', {})).uid;
  const ids = await odooCall('res.users.apikeys', 'search',
    { domain: [['user_id', '=', uid]] });
  const recs = ids.length
    ? await odooCall('res.users.apikeys', 'read',
        { ids, fields: ['name', 'create_date', 'expiration_date'] })
    : [];
  const keys = recs.map(r => ({
    id: r.id, name: r.name, created: r.create_date || null,
    expires: r.expiration_date || null
  }));
  const name = cfg.keyName || 'ERP';
  const active = keys.filter(k => k.name === name)
    .sort((a, b) => String(b.created).localeCompare(String(a.created)))[0] || null;
  let status = 'unknown';
  if (active) {
    if (!active.expires) status = 'never';
    else {
      const daysLeft = (new Date(active.expires.replace(' ', 'T') + 'Z') - Date.now()) / 86400000;
      active.daysLeft = Math.floor(daysLeft);
      status = daysLeft <= 0 ? 'expired' : (daysLeft <= KEY_ROTATION_WINDOW_DAYS ? 'expiring' : 'ok');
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
  const newKey = await odooCall('res.users.apikeys', 'generate',
    { key: oldKey, scope: null, name: cfg.keyName || 'ERP', expiration_date: null });
  if (!newKey) throw new Error('Odoo did not return a new API key.');
  // verify BEFORE touching anything
  await odooCall('res.users', 'context_get', {}, { key: newKey });
  const next = Object.assign({}, cfg, {
    password: newKey,
    keyName: cfg.keyName || 'ERP',
    keyRotatedAt: new Date().toISOString()
  });
  setConfig(next);
  _odooSession = null;
  let warning = '';
  try {
    await odooCall('res.users.apikeys', 'revoke', { key: oldKey });
  } catch (e) {
    warning = ' (the previous key could not be revoked: ' + e.message + ')';
    logger.warn('odoo.key.revoke.failed', e.message);
  }
  logger.info('odoo.key.rotated', { name: next.keyName, at: next.keyRotatedAt });
  return { ok: true, message: 'New Odoo API key created (never expires); previous key revoked' + warning };
}
```

plus the two routes (`GET /key/status`, `POST /key/rotate`) that call them and return
`res.json(...)` / `res.status(400).json({ ok: false, error: 'Odoo: ' + e.message })`.

- [x] **Step 4: Run the tests and watch them pass**

Run: `node --test tests/odoo-key.test.js` → Expected: all pass.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-key.test.js server/routes/odoo.js
git commit -m "feat(odoo): rotate the API key to a never-expiring one"
```

---

### Task 2: Rotation watchdog

**Files:**
- Create: `tests/odoo-watchdog.test.js`
- Modify: `server/routes/odoo.js`, `server/index.js`

**Interfaces:**
- Consumes: `odooKeyStatus()`, `odooRotateKey()` from Task 1.
- Produces: `maybeRotateOdooKey()` exported from `server/routes/odoo.js`; a 6-hourly
  `setInterval` + a 60 s boot delay in `server/index.js`.

- [x] **Step 1: Write the failing tests** in `tests/odoo-watchdog.test.js`:

```js
test('the watchdog rotates a key that expires within the window', async () => {
  // odooKeyStatus stub → { status: 'expiring', active: { daysLeft: 3 } }
  // assert odooRotateKey was called once.
});

test('the watchdog leaves a never-expiring key alone', async () => {
  // status 'never' → odooRotateKey NOT called.
});

test('the watchdog does nothing in legacy password mode', async () => {
  // authMode 'password' → neither status nor rotate is called.
});

test('a failed rotation is logged and never retried in a loop', async () => {
  // odooRotateKey throws → the watchdog resolves without throwing and is called once.
});
```

- [x] **Step 2: Run and watch it fail**: `node --test tests/odoo-watchdog.test.js` → FAIL
      (`exports.maybeRotateOdooKey is not a function`).

- [x] **Step 3: Implement**

```js
async function maybeRotateOdooKey() {
  const cfg = getConfig();
  if (_authMode(cfg) !== 'key') return { rotated: false, reason: 'not-in-key-mode' };
  try {
    const status = await odooKeyStatus();
    if (status.status !== 'expiring') return { rotated: false, reason: status.status };
    const res = await odooRotateKey();
    logger.info('odoo.key.auto_rotated', { at: res.rotatedAt });
    return { rotated: true };
  } catch (e) {
    logger.warn('odoo.key.rotate.failed', e.message);
    return { rotated: false, reason: e.message };
  }
}
```

In `server/index.js`, next to the other route mounts:

```js
const odooRoutes = require('./routes/odoo');
app.use('/api/odoo', odooRoutes);
setTimeout(() => { odooRoutes.maybeRotateOdooKey(); }, 60000);
setInterval(() => { odooRoutes.maybeRotateOdooKey(); }, 6 * 60 * 60 * 1000);
```

- [x] **Step 4: Run and watch it pass**: `node --test tests/odoo-watchdog.test.js` → all pass.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-watchdog.test.js server/routes/odoo.js server/index.js
git commit -m "feat(odoo): rotate the API key automatically before it expires"
```

---

### Task 3: API-key card in the Odoo settings tab (client)

**Files:**
- Modify: `tests/odoo-ui.test.js`, `public/js/modules/odoo.js`

**Interfaces:**
- Consumes: `GET /api/odoo/key/status`, `POST /api/odoo/key/rotate` (through `odooFetch`).
- Produces: `renderOdooKeyCard()` + the markup inside `#odoo-key-card`, and the
  `rotateOdooKey()` action.

- [x] **Step 1: Write the failing tests** (extend the existing vm sandbox in
      `tests/odoo-ui.test.js`):

```js
test('the settings tab shows the key status', async () => {
  // fetch stub answers {status:'never', active:{name:'ERP', expires:null}, keys:[…]}
  // assert the rendered card contains "Never expires" and the key name.
});

test('an expiring key is shown with a warning', async () => {
  // status 'expiring', active.daysLeft 5 → the card contains the date and a warning.
});

test('the rotate button calls the rotate endpoint and refreshes the card', async () => {
  // click / call rotateOdooKey() → POST /key/rotate was called → the card is re-rendered
  // with the status returned by the (stubbed) status endpoint.
});
```

- [x] **Step 2: Run and watch it fail**: `node --test tests/odoo-ui.test.js` → FAIL
      (no key card in the DOM).

- [x] **Step 3: Implement** in `public/js/modules/odoo.js`:

  - `renderOdooKeyCard(el)` fetches `/key/status` and renders a card with the badge
    (green "Never expires" / amber "Expires in N days" / red "Expired" / grey
    "Expiry unknown"), the key name, created date, last rotation, a warning line when
    `status === 'expiring'`, and a **Rotate key now** button.
  - `rotateOdooKey()` → `odooFetch('POST', '/key/rotate')` → toast → re-render the card.
  - `renderOdooSettings()` calls `renderOdooKeyCard()` after the credentials form.
  - Add the Arabic translation of the new strings to `public/js/i18n.js`.

- [x] **Step 4: Run and watch it pass**: `node --test tests/odoo-ui.test.js` → all pass.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-ui.test.js public/js/modules/odoo.js public/js/i18n.js
git commit -m "feat(odoo): show the API key lifecycle in the settings tab"
```

---

### Task 4: Website products endpoints (server)

**Files:**
- Create: `tests/odoo-website-products.test.js`
- Modify: `server/routes/odoo.js`

**Interfaces:**
- Consumes: `odooCall`, `odooRpc`.
- Produces:
  - `GET /api/odoo/website/products` → `{ ok, total, page, perPage, products[] }`
  - `GET /api/odoo/website/categories` → `{ ok, categories: [{id,name}] }`
  - `PUT /api/odoo/website/products/:id` → `{ ok, product }`

- [x] **Step 1: Write the failing tests** in `tests/odoo-website-products.test.js`:

```js
test('the products list returns the published templates with an image URL and the website URL', async () => {
  // search → [453]; read → one published record; assert the payload contains
  // image 'https://odoo.test/web/image/product.template/453/image_128',
  // url '/shop/slug-453', published true, price 43999.
});

test('category names are resolved for every product', async () => {
  // product.public.category read → [{id:17,name:'Projectors'}] → categoryNames ['Projectors'].
});

test('the search filters by name', async () => {
  // assert the domain sent to Odoo contains ['ilike','name','epson'].
});

test('an update writes only the whitelisted fields', async () => {
  // PUT with {name, list_price, is_published} → write called with
  // {ids:[453], vals:{name, list_price, is_published}} and nothing else.
});

test('an unknown field is rejected', async () => {
  // PUT with {evil:'x'} → 400 and no Odoo write call.
});

test('an image is written as raw base64', async () => {
  // PUT with {image:'data:image/png;base64,AAA'} → write vals.image_1920 === 'AAA'.
});

test('an unknown product returns 404', async () => {
  // read → [] → 404.
});
```

- [x] **Step 2: Run and watch it fail**: `node --test tests/odoo-website-products.test.js`
      → FAIL (route missing).

- [x] **Step 3: Implement** the three routes in `server/routes/odoo.js`:

```js
const WEBSITE_PRODUCT_FIELDS = {
  name: 'name', sku: 'default_code', price: 'list_price', cost: 'standard_price',
  description: 'description_sale', published: 'is_published',
  image: 'image_1920', categoryIds: 'public_categ_ids'
};
```

  - list: `search` with domain `[['is_published','=',true]]` (+ `['ilike','name',search]`
    when a search term is given), `read` the fields, build the image URL from
    `cfg.host + '/web/image/product.template/' + id + '/image_128'`, resolve
    `public_categ_ids` names in one `product.public.category` read.
  - update: map the incoming keys through the whitelist, drop unknown keys, validate
    numbers/strings, strip the `data:` prefix from the image, `read` the product first
    (404 when missing), then `write`.

- [x] **Step 4: Run and watch it pass**: `node --test tests/odoo-website-products.test.js`
      → all pass.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-website-products.test.js server/routes/odoo.js
git commit -m "feat(odoo): list and edit the products published on the website"
```

---

### Task 5: "Website Products" tab (client)

**Files:**
- Modify: `tests/odoo-ui.test.js`, `public/js/modules/odoo.js`

**Interfaces:**
- Consumes: the three endpoints of Task 4.
- Produces: a new tab `website` in the Odoo module, `renderOdooWebsiteProducts(el)`,
  `loadOdooWebsiteProducts()`, `editOdooWebsiteProduct(id)`, `saveOdooWebsiteProduct(id)`.

- [x] **Step 1: Write the failing tests** (extend `tests/odoo-ui.test.js`):

```js
test('the website products tab lists the published products', async () => {
  // fetch stub answers {products:[{id:453,name:'Epson…',price:43999,image:'…'}],total:1}
  // assert the table contains the product name, the price and the image src.
});

test('the edit modal saves the edited fields', async () => {
  // editOdooWebsiteProduct(453) fills the form; saveOdooWebsiteProduct(453) → PUT
  // /website/products/453 with {name, list_price, is_published, …}.
});

test('an empty list shows a friendly empty state', async () => {
  // products: [] → the table shows "No published products".
});
```

- [x] **Step 2: Run and watch it fail**: `node --test tests/odoo-ui.test.js` → FAIL.

- [x] **Step 3: Implement** in `public/js/modules/odoo.js`:

  - add the tab button `website` to `renderOdoo()` and the branch in `switchOdooTab()`;
  - `renderOdooWebsiteProducts(el)` renders the toolbar + table shell;
  - `loadOdooWebsiteProducts()` fills the table (image, name, SKU, price, stock,
    categories, published badge, Edit / Open-on-website);
  - `editOdooWebsiteProduct(id)` opens the modal (name, SKU, price, cost, description,
    categories multi-select, published toggle, image picker);
  - `saveOdooWebsiteProduct(id)` sends the PUT and refreshes the row;
  - translate the new strings in `public/js/i18n.js`.

- [x] **Step 4: Run and watch it pass**: `node --test tests/odoo-ui.test.js` → all pass.

- [x] **Step 5: Commit**

```bash
git add tests/odoo-ui.test.js public/js/modules/odoo.js public/js/i18n.js
git commit -m "feat(odoo): website products tab in the integration page"
```

---

### Task 6: End-to-end verification

**Files:** none (verification only).

- [x] **Step 1: Full suite**

Run: `npm test` → Expected: every test passes (the suite was 243 before this plan).

- [x] **Step 2: Syntax check**

Run: `node --check server/routes/odoo.js && node --check server/index.js && node --check public/js/modules/odoo.js`

- [x] **Step 3: Live check against the real Odoo** (isolated instance on :3100 with a copy
      of `data/optech.json`, so the running server on :3000 is untouched):

```bash
curl -s -X POST http://127.0.0.1:3100/api/odoo/test  -H "x-auth-token: $TOKEN"
curl -s http://127.0.0.1:3100/api/odoo/key/status     -H "x-auth-token: $TOKEN"
curl -s -X POST http://127.0.0.1:3100/api/odoo/key/rotate -H "x-auth-token: $TOKEN"
curl -s http://127.0.0.1:3100/api/odoo/website/products?per_page=3 -H "x-auth-token: $TOKEN"
```

Expected: the connection test succeeds, the key status is `never`, the rotation
returns a new never-expiring key, and the website products endpoint returns real
published products.

- [x] **Step 4: Browser verification** with the Playwright MCP against the running ERP:
  the Odoo → Settings tab shows "Never expires" and the Rotate button; the new
  "Website Products" tab lists real published products and editing one writes to Odoo.

- [x] **Step 5: Restart the ERP server** (only with the user's approval):
  `launchctl kickstart -k gui/$(id -u)/com.optech.erp` — the WhatsApp worker is not touched.

- [x] **Step 6: Final commit** (if anything is still uncommitted):

```bash
git status --short -- public server tests data
git add <explicit paths>
git commit -m "chore: odoo key lifecycle and website products — final checks"
```

---

## Outcome (verified on the live instance, 2026-11-24)

The suite grew from 243 to **284 tests, all green**. Beyond the plan, the live
run surfaced three things the unit tests could not, all fixed and covered:

1. `GET /website/products/:id` was missing — the edit modal had nothing to
   open (commit `503ab59`).
2. The client read `per_page=200`, so a catalogue of 208 truncated silently —
   the list now pages 100 at a time (`b05ab68`).
3. **Odoo 19.3's JSON-2 endpoint rejects the legacy domain notation.** It wants
   the prefix form with the field first — `['&', cond, '|', ['name','ilike',x],
   ['default_code','ilike',x]]`. The operator-first form
   (`['ilike','name',x]`) fails with *"Invalid operator in condition"* and a
   nested `['|', A, B]` fails with *"cannot use 'list' as a set element"*
   (commit `df11a00`).

Live state after the restart:

- The ERP's Odoo key is `ERP` id 5, `expiration_date = NULL` → **never expires**;
  the previous key returns HTTP 401 *"Invalid apikey"* on Odoo.
- The key card reads "Never expires", `rotatedAt` is recorded.
- 185 published products, 15 website categories, 208 templates in total.
- The watchdog is armed (60 s after boot, then every 6 h) and correctly does
  nothing while the key never expires.
