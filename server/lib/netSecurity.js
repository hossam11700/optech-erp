function noop() {}

const TOKENS = new Set(['loopback', 'linklocal', 'uniquelocal']);
const MAX_HOPS = 10;

function parseTrustProxy(value, onWarn) {
  const warn = typeof onWarn === 'function' ? onWarn : noop;
  if (value === undefined || value === null || value === '') return 'loopback';
  const raw = String(value).trim();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^\d+$/.test(raw)) {
    const n = parseInt(raw, 10);
    if (n >= 1 && n <= MAX_HOPS) return n;
    warn('trust-proxy.invalid.hops', { value: raw });
    return false;
  }
  const items = raw.split(',').map(s => s.trim()).filter(Boolean);
  if (items.length > MAX_HOPS) {
    warn('trust-proxy.invalid.too-many-hops', { count: items.length });
    return false;
  }
  const valid = items.every(it => {
    if (it === 'true' || it === 'false' || TOKENS.has(it)) return true;
    if (/^\d+$/.test(it)) return parseInt(it, 10) >= 1 && parseInt(it, 10) <= MAX_HOPS;
    return false;
  });
  if (!valid) {
    warn('trust-proxy.invalid.value', { value: raw });
    return false;
  }
  return items.join(',');
}

function normalizeAllowedHosts(value) {
  if (!value) return [];
  return String(value).split(/[\s,]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
    .filter(h => h === '*' || /^(\*\.|\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(h))
    .reduce((seen, h) => (seen.includes(h) ? seen : [...seen, h]), []);
}

function isHostAllowed(host, list) {
  if (!host) return false;
  const h = String(host).toLowerCase().replace(/:\d+$/, '');
  for (const entry of list) {
    if (entry === '*') return true;
    if (entry.startsWith('.') && (h.endsWith(entry) || h === entry.slice(1))) return true;
    if (entry.startsWith('*.') && h.endsWith(entry.slice(1))) return true;
    if (entry === h) return true;
  }
  return false;
}

function createHostGuard({ allowed, isProduction, logger, tag }) {
  const list = Array.isArray(allowed) ? allowed : normalizeAllowedHosts(allowed || '');
  const log = logger && typeof logger.warn === 'function' ? logger : { warn: noop };
  let warnedEmpty = false;
  return function hostGuard(req, res, next) {
    if (!isProduction) return next();
    if (list.length === 0) {
      if (!warnedEmpty) {
        warnedEmpty = true;
        log.warn('host-guard.empty-allowlist', { tag });
      }
      return res.status(403).json({ ok: false, error: 'Host not allowed' });
    }
    const host = (req.hostname || '') || (req.headers && req.headers.host ? String(req.headers.host).split(':')[0] : '');
    if (!isHostAllowed(host, list)) {
      log.warn('host-guard.rejected', { host, tag });
      return res.status(403).json({ ok: false, error: 'Host not allowed' });
    }
    next();
  };
}

function normalizeCorsOrigins(value) {
  if (!value) return [];
  return String(value).split(/[\s,]+/).map(s => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean)
    .filter(o => o === '*' || /^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(o))
    .reduce((seen, o) => (seen.includes(o) ? seen : [...seen, o]), []);
}

module.exports = { parseTrustProxy, normalizeAllowedHosts, isHostAllowed, createHostGuard, normalizeCorsOrigins };