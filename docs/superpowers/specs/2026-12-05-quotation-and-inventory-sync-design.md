# Quotation fixes + Inventory images + Website → Inventory sync

**Date:** 2026-12-05
**Status:** approved (design reviewed with the user, four questions answered)
**Covers:** four reported problems in one cycle.

---

## 1. Problem

| # | Reported | Root cause found in the code |
|---|----------|------------------------------|
| 1 | Duplicating a quotation keeps the old validity date | `duplicateQuotation` sets `copy.date = today` but keeps `copy.validUntil`; `openQuotationModal` prefers `rec.validUntil` when present (`public/js/modules/quotations.js:26`) |
| 2 | The salesperson name has to be typed by hand | `q-by` is rendered from `rec.preparedBy \|\| ''` — empty on every new quotation (`quotations.js:27`) |
| 3 | Product images in Inventory are broken | 201 inventory records point at `/api/images/file/inv_…` files that are **not on disk** (`data/images/` holds 132 files, none of them `inv_*`). The browser gets 404 — the same 404s seen in the console. 185 `image_library` entries and 28 quotation line items are broken the same way |
| 4a | Website products must exist in Inventory, up to date | `POST /api/odoo/sync/products/import` exists but: imports **all** Odoo products (not the shop), fetches **no images**, matches by SKU only, and **creates a duplicate every run** for products without a SKU (`existing` never matches an empty `default_code`) |
| 4b | Fixes made while building a quotation (model / description / price / image) must land in Inventory | `_pushQuotation` only **adds** an item when no inventory record has that exact name — it never updates an existing one (`quotations.js:122`) |

### Image recovery facts (measured, not assumed)

| Collection | Broken refs | Recoverable from `data/optech.backup-2026-06-22T11-24-11-358Z.json` (base64 by record `id`) | Other source |
|---|---|---|---|
| `inventory` | 201 | **182** | 19: Odoo `/web/image` by product name, else clear the ref |
| `image_library` | 185 | 3 | Odoo by name, else clear |
| `quotations` / `invoices` `_items[]` | 28 | 4 | clear |

The June-22 backup is the last one taken **before** `POST /api/images/migrate` converted inline base64 into file paths; the files it wrote were later lost.

---

## 2. Design decisions (answered by the user)

1. **Sync trigger:** a manual «sync» button on the Odoo page *and* in Inventory, plus an automatic lightweight sync the first time Inventory is opened in a session.
2. **Conflict rule:** Odoo goes first, **local edits win** — a field changed locally after its last sync is never overwritten by a later sync.
3. **`preparedBy`:** always the currently logged-in user's name (new, duplicated and edited quotations alike); the field stays editable.
4. **Quotation price:** the unit price in a quotation always becomes the inventory `salePrice`.
5. **Row → product matching:** inventory `id` first (rows picked *From Inventory*), then name (trimmed, case-insensitive), else create a new product.

---

## 3. Behaviour

### 3.1 Duplicate → today's date + fresh validity

`duplicateQuotation(id)` (public/js/modules/quotations.js:193):

```js
copy.date = _isoDate(new Date());
delete copy.validUntil;   // openQuotationModal recomputes it
```

`openQuotationModal` already derives `vDate` from the first stored term
(`today + N days`, `N` = the first number found in the term, default 7), so the
duplicate gets today's issue date and a validity window measured from today.
Terms, items, client and totals are untouched. A fresh quotation number is
already assigned (`qNum++`).

### 3.2 `preparedBy` = current user, always

In the modal header (`quotations.js:27`):

```js
const who = (DbClient.getCurrentUser() && DbClient.getCurrentUser().name) || rec.preparedBy || '';
```

`who` is rendered into `q-by`. Login stores `{ id, username, name, role }` in
`sessionStorage.optech_user`, so `name` is always available for an authenticated
session. The input remains editable; `qCollect` keeps reading it as before.

### 3.3 Quotation save → inventory write-back

**Linking.** `pickInventoryItem` (inventory.js:309) adds a hidden input
`.q-invid` carrying the inventory record id; `qRowHTML` renders it for rows
loaded from an existing quotation; `qCollect` returns it as `invId`.

**Resolution, per line item with a non-empty `desc`:**

1. `db.inventory.find(x => x.id === it.invId)` — exact id match.
2. else `db.inventory.find(x => normalize(x.name) === normalize(it.desc))`
   where `normalize = trim + toLowerCase` (today's behaviour).
3. else create a new record (today's behaviour: `salePrice = price`,
   `description = spec`, `imgBase64 = img`, `currentStock = qty`, `created = today`).

**Update, when a record matched:**

| Inventory field | Source | Rule |
|---|---|---|
| `name` | `it.desc` | only when non-empty |
| `description` | `it.spec` | only when non-empty, after stripping generated lines (see below) |
| `salePrice` | `it.price` | always |
| `imgBase64` | `it.imgBase64` | only when the row carries an image (clearing a row image never deletes the product image) |

Every field that actually changed gets a stamp in `rec._local`
(`{ name: <ms>, description: <ms>, salePrice: <ms>, imgBase64: <ms>, … }`).
Stamps are what §3.5 respects.

**Generated-line stripping.** The picker composes `spec` as
`description + "\nCategory: X" + "\nUnit: pcs"` (`inventory.js:310`). Lines whose
text starts with `Category:`, `Unit:`, `التصنيف:` or `الوحدة:` are dropped
before writing back, so repeated save→edit→save cycles do not grow the
description.

Manual edits in the Inventory modal (`saveItem`) stamp the same way: a field is
stamped only when its value differs from the stored record.

### 3.4 Broken images

`scripts/restore-inventory-images.js` (idempotent, re-runnable, reads only
`data/`):

1. For every `inventory` record whose `imgBase64` starts with
   `/api/images/file/` **and** whose file is missing: look the record up by
   `id` in the June-22 backup, decode the base64 and write it to the exact
   filename the record already references → the record needs no edit at all.
2. Records still unreferenced → try Odoo: find a published `product.template`
   with the same normalized name and download
   `/web/image/product.template/<id>/image_512` into
   `data/images/inv_<safeId>.jpg`, then point the record at it.
3. Whatever is still broken → set `imgBase64 = ''` so the UI shows its
   placeholder instead of a broken image.
4. Same three steps for `image_library[].data` and
   `quotations|invoices[]._items[].imgBase64`.

**Guard:** inventory thumbnails render through a tiny helper that adds
`onerror` → replace the `<img>` with the existing placeholder markup, so a file
that goes missing again degrades to a placeholder instead of a broken icon.

The script is a maintenance tool: it is *not* part of `npm test` (it touches
real data), but its matching/restore logic lives in a require-able module so
tests can drive it against fixtures.

### 3.5 Website → Inventory sync

**Endpoint:** `POST /api/odoo/sync/products/import` (kept — the UI already
calls it), rewritten to the rules below.

**Scope.** Published website products only: domain
`[['is_published','=',true]]`, read with `name, default_code, list_price,
standard_price, qty_available, description_sale, public_categ_ids, image_512`,
in chunks of 50 ids.

**Matching, in order:**

1. `record.odooId === p.id` (written on every create/update — stable from then on)
2. else non-empty `sku` equals `default_code` (case-insensitive)
3. else normalized `name` equals normalized `p.name`
4. else create.

No match on an empty SKU ⇒ **never** a duplicate.

**Written fields:** `name`, `sku`, `salePrice` (`list_price`), `costPrice`
(`standard_price`), `description` (HTML stripped), `category` (first public
category name), `imgBase64`, `odooId`. `currentStock` is set **only when
creating** (`qty_available`); an existing record's stock is never touched.

**Local-edit rule (per field).** Before writing field `f`:

```js
const local = (rec._local && rec._local[f]) || 0;
const synced = (rec._synced && rec._synced[f]) || 0;
if (local > synced) continue;          // edited locally after its last sync → keep
rec[f] = value; rec._synced[f] = Date.now();
```

A field the user changed locally therefore keeps its value through any number
of syncs; once Odoo's value is newer than the local stamp it flows in again.
`_synced` is stamped per field, per record.

**Images.** Downloaded over plain HTTP from the configured Odoo host
(`/web/image/product.template/<id>/image_512`, verified public/200) and written
to `data/images/inv_<safeId>.jpg` (overwrite — the name is deterministic per
inventory record). The record stores `/api/images/file/inv_<safeId>.jpg`. A
failed download is logged and skipped, never fatal. The image field is skipped
when locally locked, exactly like any other field.

**Client.** After a successful sync the client reloads **only** the inventory
collection (`GET /api/db/inventory`) and re-renders when the Inventory section
is on screen — no full `loadAll()`, so unrelated unsaved state is untouched.
`POST` bodies keep the existing optimistic-concurrency `?rev=` behaviour, so a
stale client save conflicts loudly instead of clobbering the sync.

**Triggers.**

- Buttons: «Sync website products» in the Odoo → Website Products toolbar and in
  Inventory's top actions (both call the same endpoint, spinner while running,
  result toast `created / updated / kept-local / images / errors`).
- Automatic: first `renderInventory()` per browser session
  (`sessionStorage.optech_inv_synced`), fire-and-forget; the toast is quiet on
  success and only warns on failure.

### 3.6 Out of scope

- The ERP → Odoo «Push to Odoo» and «Push Customers» endpoints.
- Writing quotation edits back to Odoo (explicitly declined).
- WooCommerce.
- The no-SKU duplicate bug in the *old* all-products import behaviour — the
  endpoint is rewritten instead of patched, so the bug disappears with it.

---

## 4. Testing (TDD — failing test first for every behaviour)

| File | Asserts |
|---|---|
| `tests/q-duplicate.test.js` | running `duplicateQuotation` yields `date === today`, no `validUntil` on the copy, new quotation number, items/terms/client preserved |
| `tests/q-prepared-by.test.js` | the modal renders `q-by` with the session user's name for new, duplicated and existing quotations; falls back to `rec.preparedBy` when there is no session name |
| `tests/q-inventory-writeback.test.js` | id match wins over name; name match used when no id; unmatched → new record; `name`/`description`/`salePrice`/`imgBase64` rules; `Category:`/`Unit:` lines stripped; `_local` stamps written only for changed fields |
| `tests/odoo-website-sync.test.js` | published-only domain; odooId → sku → name matching; no duplicate for SKU-less products; local-locked fields skipped; `currentStock` untouched on update, set on create; image written and referenced |
| `tests/restore-images.test.js` | missing file restored under its original name from backup base64; unrecoverable ref cleared; already-valid refs untouched (idempotent) |

Plus: `npm test` (currently 296) must stay green, `node --check` on every
changed file, and a real run of the restore script against a **copy** of `data/`
before it touches the live one.

## 5. Acceptance

1. Duplicate → issue date = today, validity = today + N from the first term.
2. Every quotation opens with the logged-in user's name in «Prepared By».
3. Inventory shows no broken image icons; recovered products show their photo.
4. «Sync website products» puts every published shop product into Inventory
   with name, price, description, category and image — once, no duplicates.
5. Editing a product line inside a quotation updates that product in Inventory
   on save, and a later sync does not undo it.
