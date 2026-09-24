'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { guardBody, assertSafeKeys } = require('../server/middleware/validate');

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = function (c) { res.statusCode = c; return res; };
  res.json = function (payload) { res.body = payload; return res; };
  return res;
}

test('guardBody lets valid bodies through', () => {
  let called = false;
  const req = { body: { name: 'Acme & Sons', notes: '<b>bold</b>', meta: { nested: { deep: [1, 2] } } } };
  guardBody(req, mockRes(), () => { called = true; });
  assert.ok(called);
});

test('guardBody rejects prototype-polluting keys', () => {
  const req = { body: JSON.parse('{"name":"Acme","__proto__":{"isAdmin":true}}') };
  const res = mockRes();
  guardBody(req, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Invalid key/);
});

test('assertSafeKeys also guards constructor/prototype', () => {
  assert.throws(() => assertSafeKeys({ constructor: { prototype: { x: 1 } } }, 0), /Invalid key/);
  assert.throws(() => assertSafeKeys({ nested: { prototype: {} } }, 0), /Invalid key/);
});

test('deeply nested bodies are rejected as a DoS guard', () => {
  let obj = { leaf: true };
  for (let i = 0; i < 45; i++) obj = { child: obj };
  const res = mockRes();
  guardBody({ body: obj }, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /too deeply nested/);
});

test('shallow nesting within the depth budget passes', () => {
  let depth = 10;
  let obj;
  const leaf = { x: 1 };
  obj = leaf;
  for (let i = 0; i < depth; i++) obj = { child: obj };
  assert.doesNotThrow(() => assertSafeKeys(obj, 0));
});