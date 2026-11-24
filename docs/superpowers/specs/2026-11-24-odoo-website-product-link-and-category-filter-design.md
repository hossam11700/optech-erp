# Odoo website products — editable product link + category filter — design spec

Date: 2026-11-24
Status: approved by the user (edit the website URL slug, keep the image upload as it is, add a category filter)

## Facts established against the live instance (optech.odoo.com, Odoo 19.3, db `optech`)

1. `product.template.website_url` is **readonly and computed** (`store=false`, verified with a live
   `fields_get`). It cannot be written directly.
2. The editable field behind the public URL is **`product.template.seo_name`** (`Char`, stored,
   writable — verified with a live `fields_get`).
3. `addons/website_sale/models/product_template.py:251-255` computes the URL as
   `/shop/<slug>` and `addons/website/models/ir_http.py:65-71` passes `seo_name` to
   `http_routing`'s `_slug`, which slugifies it and appends the id:
   `super()._slug((value.id, value.seo_name))` → `<slugified seo_name>-<id>`.
4. Live write test on product 453 (reversible, restored afterwards):
   - `seo_name = "Test Slug ABC 123"` → `website_url = /shop/test-slug-abc-123-453`
     → Odoo lowercases and turns spaces into dashes.
   - `seo_name = false` → `website_url = /shop/epson-eb-982w-projector-4200-lumens-wxga-453`
     → clearing the field makes Odoo rebuild the URL from the product name.
   - The original value (`epson-eb-992f-4000-lumens-wuxga`) was restored and re-verified.
5. The category domain `['public_categ_ids', 'in', [id]]` works on Odoo 19.3 with the
   field-first prefix notation and combines with the published/search conditions
   (`'&', ['is_published','=',true], ['public_categ_ids','in',[17]]]` → 32 matches;
   adding a name search → 9 matches).
6. The ERP already lets the user pick a new image file (preview + replace) and remove the
   current image from the product card. The user chose to keep that as it is — no
   download-from-URL (that would need a server-side fetch and its own SSRF review).

## Goal

From the ERP's **Website Products** tab the user can:

1. change the **public link** of a product (the slug Odoo builds the shop URL from), and
2. **filter the catalogue by category**.

## Scope

**In scope**

| Area | Detail |
|---|---|
| Server (`server/routes/odoo.js`) | read + write `seo_name`, category filter on the list endpoint |
| Client (`public/js/modules/odoo.js`) | category dropdown in the toolbar, link field in the edit modal |
| Client (`public/js/i18n.js`) | Arabic strings for the new labels |
| Tests (`tests/odoo-website-products.test.js`, `tests/odoo-ui.test.js`) | server + client coverage |

**Out of scope**

- The WooCommerce tab (it talks to a 404 Woo API — left untouched).
- An ERP-side link field (the user wants the real Odoo URL).
- Downloading an image from a URL (the user kept the file upload only).
- Any change to the image upload/remove flow that already works.

## API contracts

### `GET /api/odoo/website/products`

| Query | Values | Effect |
|---|---|---|
| `page` | int ≥ 1 | unchanged |
| `per_page` | int 1…200 | unchanged |
| `search` | text | unchanged (name OR SKU) |
| `published` | `true` \| `false` \| `all` | unchanged |
| `category` | positive int id | **new** — restricts the list to the products of that website category |

- `category` adds `['public_categ_ids', 'in', [id]]` to the domain, combined with the
  published/search conditions using the `'&'` prefix (Odoo 19.3 field-first notation).
- A `category` that is not a positive integer → `400 {"ok": false, "error": "Invalid category id"}`.
- No `category` → no category condition (unchanged behaviour).

### `PUT /api/odoo/website/products/:id`

New writable field (the whitelist stays the single gate):

| Body key | Odoo field | Rules |
|---|---|---|
| `slug` | `seo_name` | must be a string; normalized; empty clears the field |

Slug normalization (mirrors what Odoo does to the value when it builds the URL):

1. `trim()`
2. lower-case
3. spaces and `_` → `-`
4. drop every character that is not `a-z`, `0-9` or `-`
5. collapse repeated `-` and trim leading/trailing `-`
6. cut at 120 characters (on a `-` boundary)

- Empty input → `seo_name = false` → Odoo rebuilds the URL from the product name.
- A non-empty input that normalizes to an empty string → `400` with
  `"The product link must contain letters or digits"`.
- A non-string `slug` → `400` with `"The product link must be text"`.

### Product view (`_websiteProductView`)

| Field | Source | Notes |
|---|---|---|
| `slug` | `seo_name` | the editable slug (may be empty) |
| `url` | `website_url` | the path Odoo computed (`/shop/<slug>-<id>`) |
| `siteUrl` | config host | unchanged |
| `image` / `imageLarge` | config host + `/web/image/product.template/<id>/…` | unchanged |

## Client behaviour

### Toolbar

- A **Category** `<select id="odoo-wp-category">` next to the published filter.
- Options: `All categories` + every website category (`GET /website/categories`).
- Changing it resets to page 1 and reloads the list with `&category=<id>` (empty → no param).
- The selection survives a re-render of the tab (kept in `_odooWebProducts.category`).

### Edit modal

- A **Product link (URL)** text input (`id="odoo-wp-slug"`) holding the slug, with a live
  preview of the resulting address: `<siteUrl>/shop/<slug>-<id>`.
- The preview updates while typing; when the slug is empty it shows the name-based URL note.
- Saving sends `slug` in the PUT body.

### Image

Unchanged: pick a file → preview → save replaces `image_1920`; **Remove image** clears it.

## i18n

New Arabic strings in `public/js/i18n.js`: `Product link (URL)`, `All categories`,
`Category`, `The product link must contain letters or digits`, `Leave empty to use the
product name in the link`, and the link-preview labels.

## Testing

**Server** (`tests/odoo-website-products.test.js`)

- the category filter adds `['public_categ_ids','in',[17]]` to the domain;
- it combines with the published condition (`'&', …`);
- an invalid category is rejected with `400` and nothing is searched;
- `slug` is written to `seo_name`;
- the slug is normalized (spaces → dashes, upper case → lower case);
- an empty slug clears `seo_name` (`false`);
- a slug that normalizes to nothing is rejected with `400` and nothing is written;
- a non-string slug is rejected with `400`;
- the product view exposes `slug`.

**Client** (`tests/odoo-ui.test.js`)

- the toolbar renders the category dropdown;
- picking a category sends `category=<id>` to the list endpoint and resets the page;
- the edit modal renders the link input with the current slug;
- saving sends the `slug` in the PUT body.

## Risks

- Changing a slug changes a live URL — the old URL 404s unless Odoo keeps a redirect
  (it does not for `seo_name`). The UI shows the resulting URL before saving.
- The slug is normalized server-side, so the value Odoo stores may differ from what was
  typed; the response returns the fresh `url`, and the table shows it.
