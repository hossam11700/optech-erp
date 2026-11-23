# Odoo key lifecycle + website products in the Integration page — design spec

Date: 2026-11-23
Status: approved by the user (rotation now + automatic, basics+images+categories, leave the WooCommerce tab alone)

## Facts established against the live instance (optech.odoo.com, Odoo 19.3, db `optech`)

1. The ERP credential in `data/optech.json → odoo_config.password` is a **40-hex Odoo 19
   API key**. It authenticates through JSON-2 (`POST /json/2/<model>/<method>` with
   `Authorization: bearer <key>` + `X-Odoo-Database`) and has been working since the
   transport fix in commit `1afcba6`.
2. `res.users.apikeys` is a real model (`_auto = False`, secret column hashed with
   passlib). Its exposed fields are `name`, `user_id`, `scope`, `create_date`,
   `expiration_date`. The plaintext key is **not** readable through the ORM.
3. The three keys that belong to the ERP user (`Hossam Salah`, uid 2):
   - `ERP` — expires `2040-01-01`
   - `erp2` — `expiration_date = false` (never expires)
   - `ai` — `expiration_date = false` (never expires)
4. The ERP user **is a system user**: `base.group_system` (res.groups id 4, "Role /
   Administrator") is in uid 2's `group_ids`. Consequences inside Odoo 19:
   - `res.users.apikeys._check_expiration_date()` returns immediately → a key may be
     created **without an expiration date** (`expiration_date = NULL` → never expires).
   - `res.users.apikeys.generate()` / `revoke()` are callable (`_ensure_can_manage_keys_programmatically()`
     passes through `env.is_system()`), so **no ICP (`base.enable_programmatic_api_keys`)
     and no Odoo-side setup is needed**.
5. `res.users.apikeys.generate(key, scope, name, expiration_date)` is a public `@api.model`
   method. `expiration_date=false` is converted by `fields.Datetime.from_string` →
   `to_datetime(False)` → `None` → the row is inserted with `expiration_date = NULL`.
   `scope` must be passed as an explicit **null** (a global key); `scope=''` would store an
   empty-string scope and the key would stop matching.
   Odoo's own docstring states the renewal order: *generate the new one, store it, and then
   call `revoke` on the previous one*.
6. `optech-eg.com` is an **Odoo e-commerce website** (not WordPress). The WooCommerce REST
   API on it returns 404, so the ERP's WooCommerce tab talks to nothing. It is left untouched
   per the user's decision.
7. 185 of 208 `product.template` records are published (`is_published = true`). Published
   products carry `website_url` (`/shop/<slug>-<id>`), `published_date`, `list_price`,
   `standard_price`, `qty_available`, `categ_id`, `public_categ_ids`,
   `description_sale`, and `image_1920`.
8. Public product images are served without authentication:
   `https://optech.odoo.com/web/image/product.template/<id>/image_128` (HTTP 200).

## Goal

1. The Odoo integration can never be silently cut off by an expiring API key: the ERP
   mints its own **never-expiring** key, rotates it before it expires, and shows the
   key's lifecycle state in the UI.
2. The products published on the Odoo website are listed **and editable** from the ERP's
   Odoo integration page (basics + image + website categories).

## Scope

**In scope**

| Area | Detail |
|---|---|
| Server (`server/routes/odoo.js`) | key status, key rotation, rotation watchdog |
| Server (`server/routes/odoo.js`) | website products list + categories + update |
| Client (`public/js/modules/odoo.js`) | API-key card in Settings, "Website Products" tab |
| Server (`server/index.js`) | 6-hourly watchdog tick |

**Out of scope**

- The WooCommerce tab (left exactly as it is).
- Changing the Odoo user, its groups, or any Odoo system parameter.
- Uploading *multiple* product images (only the main `image_1920`).
- Editing Odoo **internal** categories (`categ_id`) — only website categories
  (`public_categ_ids`).
- Bulk editing, and editing the 23 unpublished templates (the list can be filtered to
  show them, but they are not the default view).

## 1. Key lifecycle

### Server API

```
GET /api/odoo/key/status
  → { ok: true,
      authMode: 'key'|'password',
      status: 'never' | 'expiring' | 'expired' | 'unknown',
      active: { name, created, expires: string|null, daysLeft: number|null },
      keys: [ { id, name, created, expires } ],
      rotatedAt: string|null }

POST /api/odoo/key/rotate
  → { ok: true, message: 'New Odoo API key created (never expires); previous key revoked',
      status: 'never', rotatedAt: ISO }
  → 400 { ok: false, error: '…' } on any failure
```

### Rotation algorithm (server, `odooRotateKey()`)

1. Read config. Refuse in legacy password mode (`400`: "API key rotation needs the Odoo 19
   API-key authentication mode").
2. `POST /json/2/res.users.apikeys/generate` with
   `{ key: <current key>, scope: null, name: 'ERP', expiration_date: null }`
   → returns the new plaintext key.
3. **Verify** the new key: `res.users/context_get` with the new key as the bearer.
   If the verification fails → throw; the old key stays active and nothing is stored.
4. Store the new key in the config (`password`, `keyName`, `keyRotatedAt`), reset the
   in-memory legacy session.
5. **Then** revoke the old key: `POST /json/2/res.users.apikeys/revoke` with
   `{ key: <old key> }`.
   If the revoke fails, the rotation still succeeded — report it as a warning, never as a
   failure (the old key is simply still valid).

Order matters: mint → verify → store → revoke. A crash can only ever leave an extra
valid key behind, never a broken integration.

### Status

The active key is identified by `config.keyName` (default `ERP`) and the newest matching
`res.users.apikeys` record. `expiration_date = false` → `status: 'never'`. Otherwise
`daysLeft = (expiration - now) / 86400e3`; `daysLeft <= 0` → `expired`, `daysLeft <= 14`
→ `expiring`. If no matching record is found (e.g. the key was created outside Odoo) →
`unknown`, and the UI shows "active, expiry unknown".

### Watchdog

`maybeRotateOdooKey()` (exported from the route module) is called every **6 hours** by a
`setInterval` in `server/index.js` and once at boot (after a 60 s delay, so a restart never
delays the first Odoo call):

- only in `key` auth mode and only when a host/database/key are configured;
- reads the status; rotates **only** when `status === 'expiring'` (the key is still valid,
  so it can mint its successor) or when the stored key no longer authenticates while a
  valid alternative exists (not implementable — an invalid key cannot call `generate`);
- on failure: log `odoo.key.rotate.failed` and keep the old key. The next tick retries.
  No retry storm: one attempt per tick.

### UI (Odoo → Settings tab)

A card under the credentials form:

- a status badge — green **"Never expires"**, amber **"Expires in N days"** with the date,
  red **"Expired"**, grey **"Expiry unknown"**;
- key name, creation date, last rotation date;
- a **Rotate key now** button → `POST /api/odoo/key/rotate` → success/error toast, card
  re-rendered with the new state;
- an amber warning line when the key expires within 14 days.

## 2. Website products

### Server API

```
GET /api/odoo/website/products?search=&page=1&per_page=50&published=true|false|all
  → { ok: true, total, page, perPage,
      products: [ { id, name, sku, price, cost, stock,
                    image: 'https://…/web/image/product.template/<id>/image_128',
                    url: '/shop/<slug>-<id>',
                    categories: [ids], categoryNames: [names],
                    published: bool, publishedDate, description } ] }

GET /api/odoo/website/categories
  → { ok: true, categories: [ { id, name } ] }   // product.public.category

PUT /api/odoo/website/products/:id
  body: { name?, sku?, price?, cost?, description?, published?, image?, categoryIds? }
  → { ok: true, product: { …same shape as above… } }
  → 400 unknown/empty field, 404 unknown product
```

Field whitelist (server-enforced): `name`, `default_code`, `list_price`,
`standard_price`, `description_sale`, `is_published`, `image_1920`,
`public_categ_ids`. Anything else in the body is rejected with `400`.

- `image` is a base64 string (a `data:image/...;base64,` prefix is stripped); it is
  written to `image_1920`. Max 5 MB.
- `categoryIds` is an array of `product.public.category` ids → written to `public_categ_ids`.
- Numeric fields must be finite numbers; `sku` must be a string (empty clears it).

### UI (Odoo → new "Website Products" tab)

- Toolbar: search box (name/SKU), a "Published / All" filter, a reload button, and the
  total count.
- Table: image (64 px), name, SKU, price, stock, website categories, published badge,
  and an **Edit** button + an **Open on website** link.
- Edit modal: name, SKU, sale price, cost, sale description (textarea), website categories
  (multi-select), published toggle, and an image picker (file input + preview + "remove
  image"). Saving writes straight to Odoo and refreshes the row.
- Empty state: "No published products" / "No product matches the search".

## Error handling

| Situation | Result |
|---|---|
| Rotation in password mode | 400 "API key rotation needs the Odoo 19 API-key mode" |
| Odoo refuses to mint a key | 400 with Odoo's message (e.g. "Programmatic API keys are not enabled") |
| New key fails verification | 400, old key untouched, nothing stored |
| Revoke fails after a successful swap | 200 with a warning; the new key is already active |
| Website product not found | 404 |
| Unknown field in a product update | 400 |

## Testing

TDD for every behaviour (`node --test`), following the existing sandbox patterns:

- `tests/odoo-key.test.js` — transport of the generate/verify/store/revoke sequence and
  its ordering, status mapping, refusal in password mode, no-rotate-on-failure.
- `tests/odoo-watchdog.test.js` — rotates only when expiring, never when never/expired.
- `tests/odoo-website-products.test.js` — list payload shape, search, category names,
  whitelist enforcement, image base64 handling, 404.
- `tests/odoo-ui.test.js` — the key card renders the status and the rotate button calls
  the endpoint; the website-products tab renders rows and the edit modal saves.

Full suite must stay green, and the whole flow is verified in the browser against the
live Odoo instance.
