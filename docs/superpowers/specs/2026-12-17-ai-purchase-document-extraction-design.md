# AI Purchase Document Extraction

**Date:** 2026-12-17  
**Status:** Approved design  
**Scope:** AI Agent upload flow, a read-only AI extraction endpoint, and the existing Purchase Costs modal

## Goal

Allow the user to give AI Agent an invoice PDF or image, extract structured purchase data, and open the existing Purchase Invoice form prefilled for review. Nothing is saved until the user explicitly clicks **Save Purchase Invoice**.

## Chosen approach

Use PDF.js in the browser to render PDF pages to images, then send those images (or an uploaded image directly) to a dedicated OpenAI-compatible vision route. This avoids native PDF/OCR dependencies and handles digital or scanned Arabic/English invoices.

Alternatives rejected:

- Server-only PDF parsing/rendering: more native dependencies and a larger deployment surface.
- Text-only extraction: fails for scanned invoices and invoice photos.

## Limits and input contract

- Accepted files: PNG, JPEG, WebP, GIF, PDF, XLS, XLSX and CSV.
- Maximum source size: 12 MB.
- Maximum rendered PDF pages: 4. The UI clearly states when a longer PDF is truncated.
- Each page is sent as a data-image URL. The server accepts 1–4 images, validates MIME/base64 and an 8 MB decoded-size cap per page.
- Spreadsheets are parsed in the browser (vendored SheetJS): the first populated sheet becomes plain text rows (max 60,000 characters) and travels as the primary source — the file itself never leaves the browser.
- A request must carry page images, spreadsheet text, or both.
- Existing business-card/contact image extraction remains a separate flow and is not rerouted.

## Server

Add `POST /api/ai/agent/purchase-document` (the AI agent router is mounted at `/api/ai/agent`) behind the existing `requireAuth` and `aiLimiter`.

Input:

```json
{ "pages": ["data:image/jpeg;base64,..."], "text": "optional spreadsheet rows", "prompt": "optional user instruction" }
```

The route calls the configured OpenAI-compatible `/chat/completions` endpoint with a purchase-specific system prompt. It never inserts or updates any database collection.

Expected normalized result:

```json
{
  "ok": true,
  "invoice": {
    "invoiceNo": "string",
    "date": "DD/MM/YYYY",
    "supplier": "string",
    "currency": "USD or EGP",
    "exchangeRate": 50,
    "customsEGP": 0,
    "shipping": 0,
    "notes": "string",
    "items": [{ "desc": "string", "qty": 1, "price": 100 }],
    "warnings": ["unclear or missing information"]
  }
}
```

Validation:

- Currency is only USD or EGP, defaulting to USD when uncertain.
- Quantities and prices are finite non-negative numbers; invalid items are omitted with a warning.
- Empty item arrays are rejected instead of creating an empty purchase invoice.
- The AI's prose is never executed as a tool or written directly to the database.
- API/config errors and malformed AI responses return actionable errors without raw secrets.

## Browser flow

1. A dedicated **Extract purchase invoice** button sits beside the existing contact-image button.
2. The file input accepts images, PDF and spreadsheets. Images use their original data URL; PDF pages are rendered locally with PDF.js and capped at four; spreadsheets are parsed locally with SheetJS into text rows.
3. The preview shows file name and page count (or "Spreadsheet"). Sending disables the composer and shows processing feedback.
4. The new route returns the normalized invoice and warnings. No Purchase Costs record is created.
5. The result card shows the extracted lines, the warnings, and three editable values — exchange rate, customs (EGP) and shipping (invoice currency) — so freight and rate can be corrected before the form opens.
6. A **Review in Purchase Costs** action calls `openPurchaseModalFromAI(invoice)` in `public/js/modules/purchases.js`.
7. `openPurchaseModalFromAI` calls the existing `openPurchaseModal()` for a new invoice, then fills the fields and item rows and calls `setPCurrency`/`pCalc`. It does not alter purchase numbering or saving behavior. If the invoice number already exists, a warning says that saving will update that record.
8. The user reviews and clicks **Save Purchase Invoice**. Existing inventory cost updates remain the responsibility of the existing `pSave` flow.

## PDF.js and SheetJS delivery

- Add `pdfjs-dist` and `xlsx` through the project package manifest.
- Vendor the browser builds under `public/js/vendor/pdfjs/` and `public/js/vendor/xlsx/` and load them locally; no CDN dependency at runtime.
- Keep `package-lock.json` reproducible. No global package installation.

## Errors and edge cases

- Unsupported type/oversize: clear toast, no request.
- Long PDF: first four pages plus a visible truncation warning.
- Blurry image or unreadable fields: warnings shown; the user decides whether to edit or discard.
- No valid items: no review modal and no save action.
- Modal closed or AI fails: nothing is inserted into `purchase_invoices`.
- A sheet with no readable rows: clear error, no request.
- Freight, customs and rate are never guessed silently: missing exchange rate produces a warning, and all three stay editable on the result card.

## Copy and accessibility

New English strings receive Arabic entries. Buttons have accessible names and the preview has an accessible file/page label. No user-facing text is inserted unescaped.

## Verification

- Route tests with injected/fake fetch: prompt schema, normalized mapping, malformed JSON, invalid items, no valid items, input limits, and zero database writes.
- Client mapping test for supplier/currency/shipping/items and calling the existing new-invoice modal once.
- PDF page cap and file validation contract tests.
- Full suite and browser verification with a synthetic extraction response; no real AI request and no purchase record saved during automated verification.
- A real invoice extraction requires a separate user-approved live AI test.
