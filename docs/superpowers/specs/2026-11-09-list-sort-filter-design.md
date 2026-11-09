# Unified list sort + filter — design spec

Date: 2026-11-09
Status: approved (scope narrowed by reviewer to tables only)

## Problem

Every data list in the ERP renders as an HTML string with a `<table>` and a
per-list search box. There is **no column sorting anywhere** in the frontend —
`grep` finds no `<th onclick>`, no `Array.prototype.sort` applied to a rendered
list, and no sort UI. Users must scan a list manually to find the newest invoice,
the largest quotation, or a customer by name.

Existing search is also duplicated: each of the nine business lists carries its
own copy of the same row-hiding filter (`filterInvoices`, `filterQuotations`,
`filterReceipts`, `filterCustomers`, `filterPO`, `filterPurchases`,
`filterDispatch`, `filterLeads`, `filterInv`), all with identical bodies.

## Goal

One shared sort + filter control surface applied to every business table, with
no per-module reimplementation.

## Scope (as approved)

**In scope — tables:**

| List | File | Table hook |
|---|---|---|
| Invoices | `public/js/main.js:1588` | `#inv-table` |
| Quotations | `public/js/main.js:1594` | `#q-table` |
| Receipts | `public/js/main.js:1601` | `#rec-table` |
| Customers | `public/js/modules/customers.js:1` | `#customers-table` |
| CRM leads | `public/js/modules/crm.js:194` | `#leads-tbl` |
| Inventory items | `public/js/modules/inventory.js:116` | `#inv-items-table` (new) |
| Inventory movements | `public/js/modules/inventory.js:154` | `#inv-movements-table` (new) |
| Inventory low stock | `public/js/modules/inventory.js:159` | `#inv-lowstock-table` (new) |
| Purchase orders | `public/js/modules/purchase_orders.js:31` | `#po-table` |
| Purchase costs | `public/js/modules/purchases.js:33` | `#purch-table` |
| Dispatch notes | `public/js/modules/dispatch_notes.js:25` | `#dispatch-list-table` (new) |

**Out of scope (deferred):** dashboard, reports, Odoo, WooCommerce, and every
card/grid list (suppliers, images, todos, WhatsApp conversations, CRM pipeline
and activities, WC media, inventory cards view).

## Approach

A single new module, `public/js/list-controls.js`, loaded from `index.html`
after `main.js` and before the feature modules. It exposes:

- `attachAllListControls()` — idempotent; walks a declarative registry and
  attaches controls to whichever registered tables currently exist in the DOM.
- A `MutationObserver` on `#view-container` that schedules
  `attachAllListControls()` after any DOM change, so controls survive
  `_refreshView()`, `setLanguage()`, tab switches, and `tbody`-only re-renders
  (customer save/delete, `filterInv`).

### Why declarative column specs rather than reading cell text

Sorting reads the cell at an explicit column index and normalises it by declared
type. Reading "whatever text is in the cell" would mis-sort `#` index columns,
`EGP 1,234` money cells, and RTL labels. The spec is:

```js
{ i: 3, type: 'money' }   // column index, type: string | number | date | money
```

Column *labels* for the sort dropdown are read from the existing `<th>`
textContent at attach time, so i18n stays automatic and no label is duplicated.

### Sorting

- Row reordering only — never cell reordering. This keeps the existing mobile
  `td:nth-child` card CSS and every `filterX()` row-hiding filter intact.
- Stable sort (index tie-break) so equal keys keep their relative order.
- `null`/unparseable values always sort last, in both directions.
- Default direction: `desc` for `date` (newest first), `asc` otherwise.
- Rows carrying a `colspan` attribute are treated as empty-state placeholders and
  pinned to the end rather than sorted.
- Type normalisation: `money`/`number` strip currency and grouping separators;
  `date` accepts ISO and common `dd/mm/yyyy` forms; `string` uses
  `localeCompare(..., { numeric: true, sensitivity: 'base' })` so Arabic and
  embedded numbers compare correctly.

### Toolbar

Injected immediately above the table (or above its single-child scroll wrapper),
containing: a sort-by `<select>` built from the sortable columns, a direction
toggle, a live `N / M rows` count, and a Clear button. Existing per-list search
inputs are left in place — they already work, they already match the Cmd/Ctrl+F
selector in `main.js:1542`, and replacing them would be churn without benefit.

Sort state lives in `window._listState[tableId]` (in memory), which is what makes
it survive re-render without persisting to disk.

### Accessibility

- Sortable `<th>` get `tabindex="0"`, `role="columnheader"`, and `aria-sort` of
  `ascending` / `descending` / `none`.
- Enter and Space activate the header, matching native button behaviour.
- The direction toggle carries an `aria-label`.

## Bugs found during exploration

1. **Inventory search drops a column** — `filterInv` (`inventory.js:150`)
   rebuilds `tbody` with 9 `<td>` per row while `renderItemsTable`
   (`inventory.js:116`) emits 10 (it omits the `IMG` cell). After typing in the
   inventory search box, every cell shifts one column left against a 10-column
   header, so the Actions header sits over Location data.
   **Fix:** extract a shared `_invItemRow(it)` used by both render paths.

## Testing

- New `tests/list-controls.test.js` in the repo's existing static-assertion
  style (no jsdom in this project; `node_modules` has no DOM implementation).
- Existing 38 tests must stay green — in particular `p0-ux-safety`,
  `p1-4-mobile-cards`, `xss-render` (relies on `esc()` / `csvSafe()`), and
  `print-guard` (exactly one `contentWindow.print()` in `main.js`).
- Manual verification in the browser against the running dev server (PID 1263).

## Risks

- The `MutationObserver` must be idempotent or it can loop. Guard: every pass is
  a no-op when nothing changed (toolbar already present, order already correct,
  count text unchanged), so the observer converges after at most two passes.
- Adding `id` attributes to the inventory and dispatch tables must not collide
  with existing ids — `#inv-items` and `#disp-items-table` are already used by
  modal/wizard tables and are deliberately avoided.
