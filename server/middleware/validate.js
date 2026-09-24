// Body guard — replaces the old global sanitizer which silently stripped `<`/`>`
// from every request body (corrupting passwords, notes, HTML, formulas, URLs).
//
// The guard only protects against prototype pollution and deep-JSON stack-overflow
// DoS. It does NOT transform user data; escaping/validation is done per-field in
// the routes and at render time on the client.

const MAX_DEPTH = 40;
const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];

function assertSafeKeys(obj, depth) {
  if (depth > MAX_DEPTH) throw new Error('Body too deeply nested');
  if (!obj || typeof obj !== 'object') return obj;
  for (const k of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.includes(k)) {
      throw new Error('Invalid key in request body');
    }
    const v = obj[k];
    if (v && typeof v === 'object') assertSafeKeys(v, depth + 1);
  }
  return obj;
}

function guardBody(req, res, next) {
  try {
    if (req.body) assertSafeKeys(req.body, 0);
    next();
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
}

module.exports = { guardBody, assertSafeKeys };