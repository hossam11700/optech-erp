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
      { role: 'user', content: [{ type: 'text', text: String(prompt || 'Extract this purchase invoice.') }, ...pages.map((url) => ({ type: 'image_url', image_url: { url, detail: 'high' } }))] }
    ],
    maxTokens: 4000, temperature: 0.1, fetchImpl, config
  });
  return normalizeInvoice(parseJson(content));
}

module.exports = { normalizeInvoice, extractPurchaseDocument };
