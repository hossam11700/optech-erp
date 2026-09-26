'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, api, login } = require('./helpers/server');

let srv;
let token;

before(async () => {
  srv = await startServer();
  const l = await login(srv, 'admin', '1234');
  token = l.data.token;
});
after(async () => { if (srv) await srv.stop(); });

test('proxy-image requires authentication', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/proxy-image?url=https://example.com/x.png');
  assert.equal(r.status, 401);
});

test('proxy-image blocks SSRF destinations', async () => {
  const blocked = [
    'http://127.0.0.1:9999/secret',        // IPv4 loopback
    'http://10.0.0.1/secret',              // private-10
    'http://192.168.1.1/x',                // private-192.168
    'http://169.254.169.254/latest/meta-data', // cloud metadata
    'http://[::1]:9999/x',                 // IPv6 loopback
    'file:///etc/passwd',                  // non-http protocol
    'ftp://example.com/x',                 // non-http protocol
    'javascript:alert(1)'                  // non-http protocol
  ];
  for (const url of blocked) {
    const r = await api(srv.baseUrl, 'GET', '/api/proxy-image?url=' + encodeURIComponent(url), { token });
    assert.equal(r.status, 400, url + ' must be rejected');
  }
});

test('proxy-image with no url returns 400', async () => {
  const r = await api(srv.baseUrl, 'GET', '/api/proxy-image', { token });
  assert.equal(r.status, 400);
});