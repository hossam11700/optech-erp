'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('./helpers/server');

let srv, dir, keyFile;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-mguard-'));
  keyFile = path.join(dir, '.media-key');
  srv = await startServer({
    env: {
      NODE_ENV: 'production',
      ALLOWED_HOSTS: '127.0.0.1,localhost',
      MEDIA_KEY_FILE: keyFile,
      MEDIA_SIGN_TTL_HOURS: '24'
    }
  });
});
after(async () => { if (srv) await srv.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('production: unsigned /media/wa request is rejected', async () => {
  const res = await fetch(srv.baseUrl + '/media/wa/definitely-missing.png');
  assert.equal(res.status, 403);
});

test('production: signed /media/wa request passes the guard', async () => {
  process.env.MEDIA_KEY_FILE = keyFile;
  process.env.MEDIA_SIGN_TTL_HOURS = '24';
  const mediaAuth = require('../server/lib/media-auth');
  const signed = mediaAuth.signMediaUrl('/media/wa/definitely-missing.png');
  const res = await fetch(srv.baseUrl + signed);
  assert.notEqual(res.status, 403, 'guard passed (signed); static then 404s/falls through for a missing file');
});

test('production: tampered signature is rejected', async () => {
  process.env.MEDIA_KEY_FILE = keyFile;
  const mediaAuth = require('../server/lib/media-auth');
  const signed = mediaAuth.signMediaUrl('/media/wa/definitely-missing.png');
  const tampered = signed.replace('definitely-missing.png', 'tampered.png');
  const res = await fetch(srv.baseUrl + tampered);
  assert.equal(res.status, 403);
});