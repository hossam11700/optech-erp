'use strict';
// When the provider's image service is down (503 safety screening) or the
// configured model cannot read images, the browser reads the image itself
// with local OCR (tesseract.js) and retries as plain text — so scanned
// invoices and photos keep working without any vision service.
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

test('OCR text goes to the TEXT model with no images and is labelled as OCR', async () => {
  await lib.extractPurchaseDocument({
    pages: [PNG_PAGE],
    text: 'PROFORMA INVOICE\nINV NO D20261201009\nOPTOMA BL-FP285A 4 x 58 USD\nSHIPMENT FEE 180\nTOTAL 1176.30 USD',
    textKind: 'ocr',
    config: CFG,
    fetchImpl: fakeFetch()
  });
  const body = fakeFetch.lastBody;
  assert.equal(body.model, 'text-only-model', 'OCR text must use the text model');
  const content = body.messages[1].content;
  assert.ok(Array.isArray(content), 'content must be parts');
  assert.ok(!content.some(c => c.type === 'image_url'), 'no image should be sent alongside OCR text');
  const text = content.map(c => c.text || '').join('\n');
  assert.match(text, /OCR/, 'the prompt must say the text came from local OCR');
  assert.match(text, /D20261201009/, 'the OCR text must reach the model');
});

test('short OCR text (a business-card style note) is enough on its own', async () => {
  await lib.extractPurchaseDocument({
    pages: [],
    text: 'PROFORMA\nOPTOMA | 4 | 58',
    textKind: 'ocr',
    config: CFG,
    fetchImpl: fakeFetch()
  });
  assert.equal(fakeFetch.lastBody.model, 'text-only-model');
});

test('the client has a local OCR fallback wired to the vision failure codes', () => {
  const main = fs.readFileSync(path.join(ROOT, 'public', 'js', 'main.js'), 'utf8');
  assert.match(main, /cdn\.jsdelivr\.net\/npm\/tesseract\.js/, 'tesseract.js must be loaded from a CDN');
  assert.match(main, /function _agentOcrText/, 'the browser needs a local OCR helper');
  assert.match(main, /_agentVisionFailed/, 'vision failures must be detected for the fallback');
  assert.match(main, /vision_unavailable/, 'the temporary outage must trigger OCR');
  assert.match(main, /vision_not_supported/, 'an image-blind model must trigger OCR too');
  assert.match(main, /textKind\s*[:=]\s*'ocr'/, 'the OCR retry must be marked as ocr text');
  assert.match(main, /textKind:\s*'ocr'/, 'the retry request must carry the ocr kind');
  // The app's CSP forbids JS eval but allows blob: workers + wasm (see the
  // CSP contract test below); fetch() refuses data: URLs, so every image is
  // decoded onto a canvas before the OCR reads it.
  assert.match(main, /createWorker\(/, 'OCR must run inside a tesseract worker');
  assert.match(main, /function _agentImageCanvas/, 'images must be decoded to a canvas before OCR');
});

test('the CSP allows the local OCR engine (blob worker, wasm, CDN downloads)', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
  assert.match(server, /workerSrc:[^\n]*blob:/, 'blob: workers must be allowed — tesseract runs in one');
  assert.match(server, /scriptSrc:[^\n]*'wasm-unsafe-eval'/, 'WebAssembly compilation must be allowed for the OCR core');
  assert.match(server, /connectSrc:[^\n]*cdn\.jsdelivr\.net/, 'the tesseract CDN must be reachable');
  assert.match(server, /connectSrc:[^\n]*tessdata\.projectnaptha\.com/, 'the OCR language data origin must be reachable');
});

test('the OCR fallback keeps the purchase path and the contact path working', () => {
  const main = fs.readFileSync(path.join(ROOT, 'public', 'js', 'main.js'), 'utf8');
  assert.match(main, /text: ocrText, textKind: 'ocr', prompt: command/, 'the purchase retry must hit the extractor with OCR text');
  assert.match(main, /command, text: ocrText, textKind: 'ocr'/, 'the contact retry must send OCR text too');
  assert.match(main, /_agentOcrImages/, 'the fallback must know which images to read');
});

test('the server accepts OCR text for contact extraction without any image', () => {
  const agent = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'ai-agent.js'), 'utf8');
  assert.match(agent, /const \{ command, image,[^}]*textKind[^}]*\} = req\.body/, 'the route must read the OCR text fields');
  assert.match(agent, /textKind === 'ocr'/, 'the route must recognise the ocr kind');
  assert.match(agent, /ocrText/, 'the route must pass the OCR text to the model');
});

test('the OCR messages are translated to Arabic', () => {
  const i18n = fs.readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');
  assert.match(i18n, /"Reading the image on your device \(OCR\)\.\.\.":\s*"[^"]*[؀-ۿ]/, 'the OCR toast needs Arabic');
  assert.match(i18n, /"Could not read any text in the image":\s*"[^"]*[؀-ۿ]/, 'the empty-OCR error needs Arabic');
});

test('the OCR reads Arabic too — Arabic-only invoices and cards are common', () => {
  const main = fs.readFileSync(path.join(ROOT, 'public', 'js', 'main.js'), 'utf8');
  assert.match(main, /createWorker\('eng\+ara'/, 'the OCR worker must load the English AND Arabic language models');
});

test('main.js is cache-busted for the OCR fallback', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.match(indexHtml, /js\/main\.js\?v=20261219a/);
});
