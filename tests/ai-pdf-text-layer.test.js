'use strict';
// A PDF that was born-digital (exported from Excel/Word) carries a TEXT
// layer. Reading it in the browser gives the AI a clean, provider-
// independent source — and keeps PDF invoices working even while the
// provider's image (vision) service is down.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const lib = require(path.join(ROOT, 'server', 'lib', 'ai-purchase-document.js'));

const PNG_PAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const CFG = { endpoint: 'https://ai.test', apiKey: 'secret', model: 'text-only-model', visionModel: 'vision-model' };

function fakeFetch(answer) {
  return async (url, opts) => {
    fakeFetch.lastBody = JSON.parse(opts.body);
    fakeFetch.lastUrl = url;
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: answer || '{"invoiceNo":"P-1","supplier":"OPTECH","currency":"USD","items":[{"desc":"Screen","qty":1,"price":100}]}' } }] })
    };
  };
}

test('a PDF text layer is sent as text to the TEXT model, with no image', async () => {
  await lib.extractPurchaseDocument({
    pages: [PNG_PAGE],
    text: 'PI NO D20261201009\nSUPPLIER GUANGZHOU YUE YU\nOPTOMA BL-FP285A 4 x 58 USD\nTOTAL 1176.30 USD',
    textKind: 'pdf',
    config: CFG,
    fetchImpl: fakeFetch()
  });
  const body = fakeFetch.lastBody;
  assert.equal(body.model, 'text-only-model', 'PDF text must use the text model');
  const content = body.messages[1].content;
  assert.ok(!Array.isArray(content) || !content.some(c => c.type === 'image_url'), 'no image should be sent');
  const text = Array.isArray(content) ? content.map(c => c.text || '').join('\n') : String(content);
  assert.match(text, /D20261201009/, 'the PDF text must reach the model');
});

test('a scanned PDF (thin text layer) still goes to the vision model as images', async () => {
  await lib.extractPurchaseDocument({
    pages: [PNG_PAGE],
    text: 'x',
    textKind: 'pdf',
    config: CFG,
    fetchImpl: fakeFetch()
  });
  const body = fakeFetch.lastBody;
  assert.equal(body.model, 'vision-model', 'a scan must use the vision model');
  const content = body.messages[1].content;
  assert.ok(Array.isArray(content) && content.some(c => c.type === 'image_url'), 'the page image must be sent');
});

test('spreadsheet rows keep using the text model', async () => {
  await lib.extractPurchaseDocument({
    pages: [],
    text: 'OPTOMA | 4 | $58',
    textKind: 'sheet',
    config: CFG,
    fetchImpl: fakeFetch()
  });
  assert.equal(fakeFetch.lastBody.model, 'text-only-model');
});

test('the client reads the PDF text layer and tells the server its kind', () => {
  const main = fs.readFileSync(path.join(ROOT, 'public', 'js', 'main.js'), 'utf8');
  assert.match(main, /getTextContent/, 'the PDF reader must ask PDF.js for the text layer');
  assert.match(main, /textKind\s*[:=]\s*'pdf'/, 'PDF text must be marked as pdf text');
  assert.match(main, /textKind\s*[:=]\s*'sheet'/, 'spreadsheet rows must be marked as sheet text');
  assert.match(main, /textKind:\s*sendingImage\.textKind/, 'the request must carry the text kind');
});

test('the server route forwards the text kind', () => {
  const agent = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'ai-agent.js'), 'utf8');
  assert.match(agent, /textKind:\s*req\.body\s*&&\s*req\.body\.textKind/, 'the route must forward textKind');
});
