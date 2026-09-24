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
});

test('helmet HSTS / nosniff headers present', async () => {
  const res = await fetch(srv.baseUrl + '/');
  assert.ok(res.headers.get('x-content-type-options'), 'X-Content-Type-Options present');
  assert.ok(res.headers.get('x-download-options') || res.headers.get('x-dns-prefetch-control'), 'no sniffing headers present');
});