'use strict';
/**
 * Odoo module UI (public/js/modules/odoo.js) — connection feedback.
 *
 * testOdooConnection() re-renders the settings tab when it succeeds, and the
 * re-render used to overwrite the green "Connected to Odoo as …" line with the
 * generic "Configuration saved" text — the user never saw the answer to the
 * question they just asked. The result now lives in module state and is
 * re-rendered with the tab.
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'public/js/modules/odoo.js'), 'utf8');

function boot({ fetchImpl }) {
  const statusEl = { innerHTML: '' };
  const contentEl = { innerHTML: '' };
  const inputs = {
    'odoo-host': { value: 'https://optech.odoo.com' },
    'odoo-db': { value: 'optech' },
    'odoo-user': { value: 'info@optech-eg.com' },
    'odoo-pass': { value: 'secret' },
    'odoo-auth-mode': { value: 'auto' }
  };
  const toasts = [];
  const sandbox = {
    console, setTimeout, clearTimeout, JSON, Promise,
    fetch: fetchImpl,
    document: {
      getElementById(id) {
        if (id === 'odoo-conn-status') return statusEl;
        if (id === 'odoo-content') return contentEl;
        if (inputs[id]) return inputs[id];
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => []
    },
    escapeHtml: s => String(s == null ? '' : s),
    icon: () => '',
    DbClient: { getToken: () => 'test-token' },
    toast: (msg, kind) => toasts.push({ msg, kind }),
    confirm: () => true
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'odoo.js' });
  return { sandbox, statusEl, contentEl, toasts };
}

function jsonReply(body) {
  return { ok: true, status: 200, json: async () => body };
}

test('a successful connection keeps its message when the settings tab re-renders', async () => {
  const { sandbox, statusEl, toasts } = boot({
    fetchImpl: async (url) => {
      if (String(url).endsWith('/config')) return jsonReply({ ok: true, config: { host: 'https://optech.odoo.com', database: 'optech', username: 'info@optech-eg.com', password: 'aa••bb', authMode: 'auto' } });
      return jsonReply({ ok: true, message: 'Connected to Odoo as Hossam Salah (API key)' });
    }
  });

  await sandbox.testOdooConnection();
  /* switchOdooTab() re-renders the settings tab asynchronously; wait for that
     pending render, otherwise the assertion races it and passes by luck. */
  await new Promise(r => setTimeout(r, 20));

  assert.ok(statusEl.innerHTML.includes('Connected to Odoo as Hossam Salah (API key)'),
    'the success message survives the re-render: ' + statusEl.innerHTML);
  assert.ok(toasts.some(t => /Connection successful/.test(t.msg)), 'the toast still fires');
});

test('a failed connection is remembered and shown as an error', async () => {
  const { sandbox, statusEl } = boot({
    fetchImpl: async (url) => {
      if (String(url).endsWith('/config')) return jsonReply({ ok: true, config: {} });
      return { ok: false, status: 400, json: async () => ({ ok: false, error: 'Odoo: Odoo API key rejected: Invalid apikey.' }) };
    }
  });

  await sandbox.testOdooConnection();
  await new Promise(r => setTimeout(r, 20));

  assert.ok(/API key rejected/.test(statusEl.innerHTML), 'the error text is shown: ' + statusEl.innerHTML);
  assert.ok(!/Configuration saved/.test(statusEl.innerHTML), 'the generic "saved" line must not replace the error');
});

test('the connection result is kept in module state, not only in the DOM', () => {
  assert.ok(/_odooConn\b/.test(SRC), 'the result is stored on the module');
  assert.ok(/_odooConn\s*=\s*\{\s*ok:\s*true/.test(SRC), 'success is recorded');
  assert.ok(/_odooConn\s*=\s*\{\s*ok:\s*false/.test(SRC), 'failure is recorded');
});
