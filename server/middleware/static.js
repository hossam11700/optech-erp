const fs = require('fs');
const path = require('path');
const logger = require('../lib/logger');
const mimes = { '.js':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.svg':'image/svg+xml','.ico':'image/x-icon','.html':'text/html','.json':'application/json','.woff2':'font/woff2','.woff':'font/woff' };

module.exports = function serveStatic(root) {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();

    let filePath = decodeURIComponent(req.path === '/' ? '/index.html' : req.path);
    const fullPath = path.normalize(path.join(root, filePath));
    if (!fullPath.startsWith(root)) return next();

    if (!fs.existsSync(fullPath)) return next();
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) return next();

    const ext = path.extname(fullPath).toLowerCase();
    res.set({
      'Content-Type': mimes[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Content-Length': stat.size
    });
    // EMFILE guard: an unhandled 'error' on the stream crashes the whole
    // process (seen as an EMFILE crash of the parent under fd exhaustion).
    // Degrade to 503 instead and let the client retry.
    const stream = fs.createReadStream(fullPath);
    stream.on('error', err => {
      logger.warn('static.stream.error', { path: req.path, code: err.code, error: err.message });
      if (res.headersSent) { try { res.destroy(); } catch (_) {} return; }
      res.status(503).json({ ok: false, error: 'Resource temporarily unavailable, retry' });
    });
    stream.pipe(res);
  };
};
