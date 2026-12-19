'use strict';
const { complete, getAiConfig, REASONING_TOKEN_BUDGET } = require('./ai-client');

const MAX_PAGES = 4;
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const MAX_TEXT_CHARS = 60000;

const PURCHASE_SYSTEM_PROMPT = [
  'Extract a purchase invoice as strict JSON only.',
  'Schema: invoiceNo, date, supplier, currency (USD|EGP), exchangeRate, customsEGP, shipping, notes, items[{desc,qty,price}], warnings[].',
  'Read Arabic and English (and Chinese) invoices.',
  'When spreadsheet text is provided it is the PRIMARY source: use its rows and amounts exactly.',
  'Freight / shipping / delivery fee rows go into shipping (in the invoice currency); customs and tax rows go into customsEGP; every other paid row is an item.',
  'item price is the UNIT price in the invoice currency; qty is the quantity.',
  'Never invent missing values: use empty strings and 0 and add a warning instead.',
  'If the document has no exchange rate, keep exchangeRate at 50 and add a warning that the rate must be confirmed.'
].join(' ');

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
  const rawRate = source.exchangeRate ?? source.rate;
  const hasRate = rawRate !== undefined && rawRate !== null && rawRate !== '' && Number.isFinite(Number(rawRate));
  const invoiceNo = String(source.invoiceNo || source.invoiceNumber || source.number || '');
  const supplier = String(source.supplier || source.vendor || '');
  if (currency === 'USD' && !hasRate) {
    warnings.push('Exchange rate was not found on the invoice — confirm it before saving');
  }
  if (!invoiceNo) warnings.push('Invoice number was not found — enter it before saving');
  if (!supplier) warnings.push('Supplier name was not found — enter it before saving');
  return {
    invoiceNo,
    date: String(source.date || ''),
    supplier,
    currency,
    exchangeRate: currency === 'USD' ? numberOr(rawRate, 50) : 1,
    customsEGP: numberOr(source.customsEGP ?? source.customs, 0),
    shipping: numberOr(source.shipping ?? source.shippingCost ?? source.shippingUSD ?? source.shippingEGP, 0),
    notes: String(source.notes || ''),
    items,
    warnings
  };
}

async function extractPurchaseDocument({ pages, text, textKind, prompt, fetchImpl, config }) {
  const pageList = Array.isArray(pages) ? pages : [];
  const rawText = typeof text === 'string' ? text : '';
  // 'pdf' = text extracted from a PDF's text layer, 'sheet' = spreadsheet
  // rows, 'ocr' = text read from an image/scanned PDF by local OCR in the
  // browser (used when the provider's vision service is unavailable).
  const kind = textKind === 'pdf' || textKind === 'ocr' ? textKind : (rawText.trim() ? 'sheet' : '');
  // A scanned PDF has (almost) no text layer: a handful of characters means
  // the pages must be read as images by the vision model instead. OCR text
  // has no such minimum — it only exists when the OCR actually read something.
  const usableText = kind === 'pdf'
    ? (rawText.replace(/\s+/g, '').length >= 40 ? rawText : '')
    : rawText.trim();
  if (!pageList.length && !usableText) {
    throw new Error('Provide an invoice document (page images or spreadsheet text)');
  }
  if (pageList.length > MAX_PAGES) throw new Error('Provide 1 to 4 images');
  if (usableText.length > MAX_TEXT_CHARS) throw new Error('Document text is too large');
  for (const page of pageList) {
    if (typeof page !== 'string' || !/^data:image\/(png|jpe?g|gif|webp);base64,/.test(page.slice(0, 100))) throw new Error('Each page must be a data:image base64 URL');
    if (Math.floor(page.length * 3 / 4) > MAX_PAGE_BYTES) throw new Error('Each image must be under 8MB');
  }
  const content = [];
  content.push({
    type: 'text',
    text: usableText
      ? (kind === 'pdf'
        ? `Extract this purchase invoice. The invoice was uploaded as a PDF — use this extracted page text as the source of truth:\n${usableText}`
        : kind === 'ocr'
          ? `Extract this purchase invoice. The invoice image was read with local OCR on the user's device — use this text as the source of truth:\n${usableText}`
          : `Extract this purchase invoice. The invoice was uploaded as a spreadsheet — use these rows as the source of truth:\n${usableText}`)
      : String(prompt || 'Extract this purchase invoice.')
  });
  // Images are only sent when there is no usable text: a text PDF (or a
  // spreadsheet) goes to the text model, a scan goes to the vision model.
  const useImages = !usableText && pageList.length > 0;
  for (const url of (useImages ? pageList : [])) content.push({ type: 'image_url', image_url: { url, detail: 'high' } });
  // Page images need a vision-capable model: the default text model
  // rejects image input ("multimodal processing is not enabled").
  const cfg = config || getAiConfig();
  const model = useImages ? (cfg.visionModel || cfg.model) : cfg.model;
  const answer = await complete({
    messages: [
      { role: 'system', content: PURCHASE_SYSTEM_PROMPT },
      { role: 'user', content }
    ],
    // Reasoning models (the ERP default is nemotron-3.5) spend thousands of
    // tokens thinking before the answer: with a small budget they return an
    // empty content and the extraction dies with "Failed to parse".
    maxTokens: REASONING_TOKEN_BUDGET,
    temperature: 0.1,
    fallbackToReasoning: true,
    fetchImpl,
    config: { ...cfg, model }
  });
  return normalizeInvoice(parseJson(answer));
}

module.exports = { normalizeInvoice, extractPurchaseDocument, PURCHASE_SYSTEM_PROMPT };
