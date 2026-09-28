'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;

before(async () => { srv = await startServer(); });
after(async () => { if (srv) await srv.stop(); });

async function getHeaders(pathname, token) {
  const res = await fetch(srv.baseUrl + pathname, {
    headers: token ? { 'x-auth-token': token } : {}
  });
  assert.ok(res.ok, pathname + ' is served (status ' + res.status + ')');
  return res.headers.get('content-security-policy');
}

test('CSP on /print/ pages allows same-origin framing (hidden print iframe must load)', async () => {
  const auth = await login(srv, 'admin', '1234');
  assert.equal(auth.status, 200);
  const token = auth.data.token;

  for (const page of ['/print/Quotation.html', '/print/INVOICE.html', '/print/PURCHASE_ORDER.html']) {
    const csp = await getHeaders(page, token);
    assert.ok(csp, 'CSP header present on ' + page);
    assert.match(csp, /frame-ancestors\s+'self'/, page + ': frame-ancestors self (iframe allowed)');
    assert.doesNotMatch(csp, /frame-ancestors\s+'none'/, page + ': frame-ancestors none removed');
    // Anti-clickjacking stays intact on the rest of the policy
    assert.match(csp, /object-src\s+'none'/, page + ': object-src none kept');
  }
});

test('non-print pages keep frame-ancestors none (clickjacking protection intact)', async () => {
  const csp = await getHeaders('/');
  assert.ok(csp, 'CSP header present on /');
  assert.match(csp, /frame-ancestors\s+'none'/, 'app shell still blocks framing');
});
