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
  await assert.rejects(lib.extractPurchaseDocument({ pages: [], text: '' }), /invoice document/i);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:application/pdf;base64,QUJD'] }), /data:image/);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:image/jpeg;base64,' + 'A'.repeat(12 * 1024 * 1024)] }), /8MB/);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:image/jpeg;base64,QUJD', 'data:image/jpeg;base64,QUJD', 'data:image/jpeg;base64,QUJD', 'data:image/jpeg;base64,QUJD', 'data:image/jpeg;base64,QUJD'] }), /1 to 4 images/);
});

test('accepts spreadsheet text as the primary source (no images needed)', async () => {
  const captured = [];
  const invoice = await lib.extractPurchaseDocument({
    pages: [],
    text: 'Goods | Qty | Unit price\nOPTOMA BL-FP285A | 4 | $58.0\nShipment fee | 1 | $180',
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'vision-test' },
    fetchImpl: async (url, opts) => {
      captured.push(JSON.parse(opts.body));
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: JSON.stringify({
          invoiceNo: 'D20261201009', supplier: 'GUANGZHOU YUE YU', currency: 'USD',
          items: [{ desc: 'OPTOMA BL-FP285A', qty: 4, price: 58 }],
          shipping: 180
        }) } }] })
      };
    }
  });
  assert.equal(invoice.invoiceNo, 'D20261201009');
  assert.equal(invoice.shipping, 180);
  const body = captured[0];
  const user = body.messages.find(m => m.role === 'user');
  const textPart = user.content.find(p => p.type === 'text' && /Shipment fee/.test(p.text));
  assert.ok(textPart, 'spreadsheet text must reach the model');
});

test('rejects a request with neither images nor spreadsheet text', async () => {
  await assert.rejects(lib.extractPurchaseDocument({ pages: [], text: '' }), /invoice document/i);
  await assert.rejects(lib.extractPurchaseDocument({ pages: [] }), /invoice document/i);
});

test('rejects oversized spreadsheet text', async () => {
  await assert.rejects(lib.extractPurchaseDocument({ pages: [], text: 'x'.repeat(200000) }), /too large/i);
});

test('warns when the invoice has no exchange rate so the user sets it', () => {
  const invoice = lib.normalizeInvoice({ currency: 'USD', items: [{ desc: 'Screen', qty: 1, price: 100 }] });
  assert.equal(invoice.exchangeRate, 50);
  assert.ok(invoice.warnings.some(w => /exchange rate/i.test(w)), 'missing exchange-rate warning');
});

test('reasoning models get a big token budget and a reasoning fallback', async () => {
  let sentBody = null;
  const invoice = await lib.extractPurchaseDocument({
    pages: [],
    text: 'OPTOMA | 4 | $58',
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'reasoning-model' },
    fetchImpl: async (url, opts) => {
      sentBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({ choices: [{ message: {
          content: '',
          reasoning_content: '{"invoiceNo":"R-1","items":[{"desc":"OPTOMA","qty":4,"price":58}]}'
        } }] })
      };
    }
  });
  assert.equal(sentBody.max_tokens, 16000);
  assert.equal(invoice.invoiceNo, 'R-1');
  assert.equal(invoice.items[0].price, 58);
});
