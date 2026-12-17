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
  await assert.rejects(lib.extractPurchaseDocument({ pages: [] }), /1 to 4 images/);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:application/pdf;base64,QUJD'] }), /data:image/);
  await assert.rejects(lib.extractPurchaseDocument({ pages: ['data:image/jpeg;base64,' + 'A'.repeat(12 * 1024 * 1024)] }), /8MB/);
});
