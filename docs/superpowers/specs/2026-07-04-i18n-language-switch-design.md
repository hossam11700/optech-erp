# Design: Arabic/English Language Switch — OPTECH ERP

## Goal
Add a language toggle that switches the entire system UI between English and Arabic, including RTL layout support.

## Architecture

### Core: `public/js/i18n.js` (new file)
- `LANG.ar` — object mapping every English UI string → Arabic translation
- `__(key)` — global function: looks up `key` in `LANG[currentLang]`, falls back to `key`
- `setLanguage(lang)` — saves to `localStorage('optech_lang')`, sets `<html dir="rtl/ltr" lang="ar/en">`, triggers `_refreshView()` to re-render
- Boot reads `localStorage` and applies on page load

### Translation Strategy
- **Key = English text as written in code**: `__('Invoices')`, `__('Search customers...')`
- **Data-bound strings** (status values) also wrapped — display-only, not stored:
  - Invoice: `paid`, `unpaid`, `partial`
  - Quotation: `pending`, `approved`, `rejected`
  - PO: `draft`, `sent`, `received`, `cancelled`
  - Others: `High`, `Medium`, `Low`, `Won`, `Lost`, `Done`
- **Template strings** with variables: split into static parts around the variable, each wrapped in `__()`. Example:
  ```js
  // Before:
  'Added ' + n + ' item(s) to "' + cat + '"'
  // After:
  __('Added ') + n + __(' item(s) to "') + cat + '"'
  ```
  For strings with emoji prefixes or HTML: wrap only the translatable portion, e.g.:
  ```js
  __('📦 Items')  →  __('📦 Items')  // emoji is part of key
  ```

### Toggle UI
- Globe icon (🌐) button in sidebar footer, next to notification bell
- Shows current language: `🇸🇦 AR` or `🇬🇧 EN`
- On click: calls `setLanguage()`, toggles icon appearance
- CSS: same button pattern as the existing notification/dark-mode toggles

### RTL CSS
- Added to `public/css/style.css` using `[dir="rtl"]` prefix selectors
- Flips: sidebar direction, nav-item padding, stats-grid, table headers, modal layouts, form inputs
- Uses the existing CSS variable system for colors; no color changes

### Scope of Changes
Every file with hardcoded English UI text gets each string wrapped:
- `public/js/main.js` (~60 strings)
- `public/js/modules/invoices.js`, `quotations.js`, `receipts.js`, `inventory.js`, `customers.js`, `suppliers.js`, `purchases.js`, `purchase_orders.js`, `dispatch_notes.js`, `reports.js`, `todos.js`, `dashboard.js`, `crm.js`, `auth.js`, `images.js`, `woocommerce.js`, `odoo.js` (~350 strings total)
- `public/js/app.js` (~15 strings)
- `public/index.html` (~25 nav/shell strings)
- `public/login.html` (~20 strings)
- `public/CRM.html` (~60 strings)
- `public/js/db-client.js` (~5 strings)

### Non-Goals
- NO refactoring of code structure or logic
- NO formatting/whitespace changes
- NO translation of server-side strings (error messages sent from server remain English — future enhancement)
- NO translation of user-generated data (client names, product descriptions, etc.)
- NO animation or visual redesign beyond RTL mirroring
