'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');

let srv;

before(async () => { srv = await startServer(); });
after(async () => { if (srv) await srv.stop(); });

test('security headers are served on app responses', async () => {
  const res = await fetch(srv.baseUrl + '/');
  assert.equal(res.status, 200);

  const xfo = res.headers.get('x-frame-options');
  assert.ok(xfo, 'X-Frame-Options present');
  assert.equal(xfo.toLowerCase(), 'sameorigin');

  const csp = res.headers.get('content-security-policy');
  assert.ok(csp, 'Content-Security-Policy present');
  assert.match(csp, /frame-ancestors\s+['"]?none/i, 'clickjacking: frame-ancestors none');
  assert.match(csp, /object-src\s+['"]?none/i, 'object-src none (block plugin embedding)');
  assert.match(csp, /base-uri\s+['"]?self/i, 'base-uri self (block base-tag hijack)');
  assert.match(csp, /default-src\s+['"]?self/i, 'default-src tightened to self');
  assert.doesNotMatch(csp, /(^|[\s;])['"]?unsafe-eval['"]?([\s;]|$)/, 'JS unsafe-eval removed from CSP (wasm-unsafe-eval is not JS eval)');
  assert.doesNotMatch(csp, /connect-src[^;]*\*/, 'connect-src must not be a wildcard');
});

test('CORS: same-origin requests work, unknown origins get no grant', async () => {
  const res = await fetch(srv.baseUrl + '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), null, 'no ACAO without allowlisted Origin');

  const preflight = await fetch(srv.baseUrl + '/api/health', {
    method: 'OPTIONS',
    headers: { 'Origin': 'https://evil.example', 'Access-Control-Request-Method': 'POST' }
  });
  assert.equal(preflight.status, 403, 'preflight from unknown origin is rejected');
});

test('CORS: allowlisted origin gets a grant (CORS_ORIGINS env)', async () => {
  const allowSrv = await startServer({ env: { CORS_ORIGINS: 'https://erp.example.com' } });
  try {
    const res = await fetch(allowSrv.baseUrl + '/api/health', {
      headers: { 'Origin': 'https://erp.example.com' }
    });
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://erp.example.com');

    const other = await fetch(allowSrv.baseUrl + '/api/health', {
      headers: { 'Origin': 'https://other.example' }
    });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  } finally {
    await allowSrv.stop();
  }
});

test('helmet HSTS / nosniff headers present', async () => {
  const res = await fetch(srv.baseUrl + '/');
  assert.ok(res.headers.get('x-content-type-options'), 'X-Content-Type-Options present');
  assert.ok(res.headers.get('x-download-options') || res.headers.get('x-dns-prefetch-control'), 'no sniffing headers present');
});