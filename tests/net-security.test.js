'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

let dir;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-nets-'));
  process.env.MEDIA_KEY_FILE = path.join(dir, '.media-key');
  process.env.MEDIA_SIGN_TTL_HOURS = '24';
});
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const netSec = require('../server/lib/netSecurity');
const mediaAuth = require('../server/lib/media-auth');

function fakeReq(host, url) {
  return { hostname: host, originalUrl: url, url, headers: { host } };
}
function fakeRes() {
  const res = { statusCode: 0, body: null, calls: [] };
  res.status = function (code) { res.statusCode = code; res.calls.push(['status', code]); return res; };
  res.json = function (data) { res.calls.push(['json', data]); return res; };
  res.send = function (data) { res.calls.push(['send', data]); return res; };
  return res;
}
const called = () => ({ called: true });

test('parseTrustProxy: defaults and booleans', () => {
  assert.equal(netSec.parseTrustProxy(undefined), 'loopback');
  assert.equal(netSec.parseTrustProxy(''), 'loopback');
  assert.equal(netSec.parseTrustProxy('true'), true);
  assert.equal(netSec.parseTrustProxy('false'), false);
});

test('parseTrustProxy: hop count bounds', () => {
  assert.equal(netSec.parseTrustProxy('1'), 1);
  assert.equal(netSec.parseTrustProxy('10'), 10);
  let warned = 0;
  assert.equal(netSec.parseTrustProxy('0', () => warned++), false);
  assert.equal(netSec.parseTrustProxy('99', () => warned++), false);
  assert.ok(warned >= 2);
});

test('parseTrustProxy: tokens and lists', () => {
  assert.equal(netSec.parseTrustProxy('loopback'), 'loopback');
  assert.equal(netSec.parseTrustProxy('linklocal'), 'linklocal');
  assert.equal(netSec.parseTrustProxy('linklocal,1,loopback'), 'linklocal,1,loopback');
  assert.equal(netSec.parseTrustProxy('all', () => {}), false);
  assert.equal(netSec.parseTrustProxy('garbage', () => {}), false);
  assert.equal(netSec.parseTrustProxy('loopback,99', () => {}), false);
  assert.equal(netSec.parseTrustProxy('a,b,c,d,e,f,g,h,i,j,k', () => {}), false);
});

test('normalizeAllowedHosts: split, lower, dedupe, sanitize', () => {
  assert.deepEqual(netSec.normalizeAllowedHosts(''), []);
  assert.deepEqual(netSec.normalizeAllowedHosts(undefined), []);
  assert.deepEqual(netSec.normalizeAllowedHosts('A.com, blue.example ,.x.org *'), ['a.com', 'blue.example', '.x.org', '*']);
  assert.deepEqual(netSec.normalizeAllowedHosts('bad host!,a.com'), ['bad', 'a.com']);
  assert.deepEqual(netSec.normalizeAllowedHosts('under_score.com,.ok.org'), ['.ok.org']);
});

test('isHostAllowed: exact, wildcard, subdomain, port strip', () => {
  assert.equal(netSec.isHostAllowed('example.com', ['example.com']), true);
  assert.equal(netSec.isHostAllowed('example.com:8080', ['example.com']), true);
  assert.equal(netSec.isHostAllowed('sub.example.com', ['.example.com']), true);
  assert.equal(netSec.isHostAllowed('example.com', ['.example.com']), true);
  assert.equal(netSec.isHostAllowed('evilcxample.com', ['.example.com']), false);
  assert.equal(netSec.isHostAllowed('anything.io', ['*']), true);
  assert.equal(netSec.isHostAllowed(null, ['*']), false);
  assert.equal(netSec.isHostAllowed('', ['*']), false);
});

test('createHostGuard: dev always allows', () => {
  const guard = netSec.createHostGuard({ allowed: [], isProduction: false });
  guard(fakeReq('whatever', '/'), fakeRes(), called);
  assert.equal(called().called, true);
});

test('createHostGuard: production allowlist enforcement', () => {
  const guard = netSec.createHostGuard({ allowed: ['erp.example.com'], isProduction: true });
  let next = 0;
  guard(fakeReq('erp.example.com', '/'), fakeRes(), () => next++);
  assert.equal(next, 1);
  const res = fakeRes();
  guard(fakeReq('evil.example.org', '/'), res, () => next++);
  assert.equal(next, 1);
  assert.equal(res.statusCode, 403);
});

test('createHostGuard: production empty allowlist fails closed with one warning', () => {
  let warns = 0;
  const guard = netSec.createHostGuard({ allowed: [], isProduction: true, logger: { warn: () => warns++ } });
  const res1 = fakeRes();
  guard(fakeReq('anything', '/'), res1, () => {});
  assert.equal(res1.statusCode, 403);
  const res2 = fakeRes();
  guard(fakeReq('anything', '/'), res2, () => {});
  assert.equal(res2.statusCode, 403);
  assert.equal(warns, 1);
});

test('media-auth: signs only /media/wa URLs, stable format', () => {
  const signed = mediaAuth.signMediaUrl('/media/wa/photo.png');
  assert.match(signed, /^\/media\/wa\/photo\.png[?&]sig=[0-9a-z]+\.[0-9a-f]{64}$/);
  assert.equal(mediaAuth.signMediaUrl('/x.png'), '/x.png');
  assert.equal(mediaAuth.signMediaUrl(''), '');
});

test('media-auth: verify allows in non-production', () => {
  assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', '/media/wa/a.png'), { ttlMs: 1000 }), true);
});

test('media-auth: sign→verify roundtrip, tamper and expiry detection', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const signed = mediaAuth.signMediaUrl('/media/wa/roundtrip.png');
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', signed), { ttlMs: 3600 * 1000 }), true);

    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', signed.replace('roundtrip.png', 'evil.png')), { ttlMs: 3600 * 1000 }), false);
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', signed + 'x'), { ttlMs: 3600 * 1000 }), false);
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', '/media/wa/nosig.png'), { ttlMs: 3600 * 1000 }), false);
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', '/x.png'), { ttlMs: 3600 * 1000 }), false);

    const ts = String(Date.now() - 2 * 3600 * 1000);
    const old = ts + '.' + crypto.createHmac('sha256', mediaAuth.ensureKey()).update(ts + ':/media/wa/old.png').digest('hex');
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', '/media/wa/old.png?sig=' + old), { ttlMs: 60 * 1000 }), false);
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

test('media-auth: key rotation invalidates prior signatures', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const keyFile = process.env.MEDIA_KEY_FILE;
  const signed = mediaAuth.signMediaUrl('/media/wa/rotate.png');
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', signed), { ttlMs: 3600 * 1000 }), true);
    fs.writeFileSync(keyFile, 'rotated-secret-value-2b47b');
    assert.equal(mediaAuth.verifyMediaRequest(fakeReq('h', signed), { ttlMs: 3600 * 1000 }), false);
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
});