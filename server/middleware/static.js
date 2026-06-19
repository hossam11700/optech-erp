const fs = require('fs');
const path = require('path');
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
    res.type(mimes[ext] || 'application/octet-stream');
    res.sendFile(fullPath);
  };
};
