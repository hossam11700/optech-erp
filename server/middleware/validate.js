function sanitize(str) {
  if (typeof str !== 'string') return str;
  return str.replace(/[<>]/g, '').trim();
}

function sanitizeObj(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = typeof v === 'string' ? sanitize(v) : (typeof v === 'object' && v ? sanitizeObj(v) : v);
  }
  return out;
}

function sanitizeBody(req, res, next) {
  if (req.body) req.body = sanitizeObj(req.body);
  next();
}

module.exports = { sanitize, sanitizeObj, sanitizeBody };
