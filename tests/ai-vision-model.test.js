'use strict';
// The ERP's default model (nemotron-3.5-lightning) is TEXT-ONLY: the API
// rejects image input with "multimodal processing is not enabled". So
// images (business cards, scanned invoices, PDF pages) need their own
// vision-capable model, configured separately from the text model.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, api, login } = require('./helpers/server');

const ROOT = path.resolve(__dirname, '..');
const lib = require(path.join(ROOT, 'server', 'lib', 'ai-purchase-document.js'));

let srv;
let adminToken;

before(async () => {
  srv = await startServer();
  const l = await login(srv, 'admin', '1234');
  adminToken = l.data.token;
});
after(async () => { if (srv) await srv.stop(); });

const PNG_PAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('AI settings keep a separate vision model', async () => {
  const saved = await api(srv.baseUrl, 'POST', '/api/ai/config', {
    token: adminToken,
    body: {
      endpoint: 'https://ai.test',
      apiKey: 'secret',
      model: 'text-only-model',
      visionModel: 'vision-model'
    }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));

  const got = await api(srv.baseUrl, 'GET', '/api/ai/config', { token: adminToken });
  assert.equal(got.status, 200);
  assert.equal(got.data.visionModel, 'vision-model');
  assert.equal(got.data.model, 'text-only-model');
});

test('invoice extraction sends page images to the vision model', async () => {
  let sentBody = null;
  const invoice = await lib.extractPurchaseDocument({
    pages: [PNG_PAGE],
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'text-only-model', visionModel: 'vision-model' },
    fetchImpl: async (url, opts) => {
      sentBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({ choices: [{ message: {
          content: '{"invoiceNo":"V-1","supplier":"OPTECH","currency":"USD","items":[{"desc":"Screen","qty":1,"price":100}]}'
        } }] })
      };
    }
  });
  assert.equal(sentBody.model, 'vision-model', 'page images must go to the vision model');
  assert.equal(invoice.invoiceNo, 'V-1');
});

test('invoice extraction keeps the text model for spreadsheet rows', async () => {
  let sentBody = null;
  await lib.extractPurchaseDocument({
    pages: [],
    text: 'OPTOMA | 4 | $58',
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'text-only-model', visionModel: 'vision-model' },
    fetchImpl: async (url, opts) => {
      sentBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({ choices: [{ message: {
          content: '{"invoiceNo":"T-1","supplier":"OPTECH","currency":"USD","items":[{"desc":"Screen","qty":1,"price":100}]}'
        } }] })
      };
    }
  });
  assert.equal(sentBody.model, 'text-only-model', 'spreadsheet text must stay on the text model');
});

test('without a vision model the image path falls back to the main model', async () => {
  let sentBody = null;
  await lib.extractPurchaseDocument({
    pages: [PNG_PAGE],
    config: { endpoint: 'https://ai.test', apiKey: 'secret', model: 'text-only-model' },
    fetchImpl: async (url, opts) => {
      sentBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({ choices: [{ message: {
          content: '{"invoiceNo":"F-1","supplier":"OPTECH","currency":"USD","items":[{"desc":"Screen","qty":1,"price":100}]}'
        } }] })
      };
    }
  });
  assert.equal(sentBody.model, 'text-only-model');
});

test('the agent uploads images to the vision model too', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'ai-agent.js'), 'utf8');
  assert.match(src, /visionModel/, 'the agent route must know about the vision model');
  assert.match(src, /visionModel\s*\|\|\s*aiConfig\.model/, 'the agent must prefer the vision model for images');
});

test('the settings screen exposes the vision model field in Arabic', () => {
  const reports = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'reports.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');
  assert.match(reports, /id="ai-vision-model"/, 'settings need a vision-model input');
  assert.match(reports, /visionModel/, 'settings must save and load the vision model');
  assert.match(i18n, /"Vision Model"/, 'the vision model label needs an Arabic translation');
  assert.match(i18n, /"Vision Model":\s*"[^"]*[؀-ۿ]/, 'the vision model label must be translated to Arabic');
});
