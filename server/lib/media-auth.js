const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('./logger');

function noop() {}

// URL path prefixes protected by HMAC signatures.
const SIGNED_PREFIXES = ['/media/wa/', '/api/images/file/'];

function isSignedPath(urlPath) {
  return SIGNED_PREFIXES.some(p => urlPath.startsWith(p));
}

function ensureKey() {
  if (config.MEDIA_SIGN_KEY) return config.MEDIA_SIGN_KEY;
  const keyFile = config.MEDIA_KEY_FILE;
  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf8').trim();
      if (existing) return existing;
    }
    const key = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, key, { mode: 0o600 });
    try { fs.chmodSync(keyFile, 0o600); } catch {}
    logger.info('media-auth.key-created', { file: keyFile });
    return key;
  } catch (e) {
    logger.warn('media-auth.key-file-failed', e.message);
    return crypto.randomBytes(32).toString('hex');
  }
}

const SIG_RE = /([?&])sig=[^&]*/;

function stripSig(url) {
  return url.replace(SIG_RE, '');
}

function signMediaUrl(url) {
  if (!url) return url;
  const s = String(url);
  if (!isSignedPath(s)) return s;
  const base = stripSig(s);
  const key = ensureKey();
  const ts = Date.now();
  const digest = crypto.createHmac('sha256', key).update(ts + ':' + base).digest('hex');
  const sig = ts.toString(36) + '.' + digest;
  return base + (base.includes('?') ? '&' : '?') + 'sig=' + sig;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function verifyMediaRequest(req, opts) {
  const { ttlMs } = opts || {};
  if (!ttlMs) return false;
  if (process.env.NODE_ENV !== 'production') return true;
  const url = req.originalUrl || req.url || '';
  const qIdx = url.indexOf('?');
  const base = qIdx === -1 ? url : url.slice(0, qIdx);
  if (!isSignedPath(base)) return false;
  const params = new URLSearchParams(qIdx === -1 ? '' : url.slice(qIdx + 1));
  const sig = params.get('sig');
  if (!sig) return false;
  const dot = sig.indexOf('.');
  if (dot === -1) return false;
  const tsStr = sig.slice(0, dot);
  const digest = sig.slice(dot + 1);
  const ts = parseInt(tsStr, 36);
  if (!Number.isFinite(ts) || ts <= 0 || Date.now() - ts > ttlMs || ts > Date.now() + 60000) return false;
  const key = ensureKey();
  const expected = crypto.createHmac('sha256', key).update(ts + ':' + base).digest('hex');
  return timingSafeEqualHex(expected, digest);
}

function createMediaGuard({ ttlMs } = {}) {
  const effectiveTtl = ttlMs || config.MEDIA_SIGN_TTL_MS;
  return function mediaGuard(req, res, next) {
    if (verifyMediaRequest(req, { ttlMs: effectiveTtl })) return next();
    logger.warn('media-auth.rejected', { url: req.originalUrl });
    return res.status(403).json({ ok: false, error: 'Media access denied' });
  };
}

module.exports = { signMediaUrl, verifyMediaRequest, createMediaGuard, ensureKey, stripSig, SIGNED_PREFIXES, isSignedPath };
