'use strict';
// Webhook-only reverse proxy — the PUBLIC side of the Business API
// inbound path. The tunnel exposes THIS port, never the ERP: only
// /api/wa-business/webhook is forwarded to the local server, and every
// other path is a local 404 that never touches the ERP. The login page
// and the rest of the API stay unreachable from the internet.
//
//   cloudflared tunnel --url http://127.0.0.1:3001
//     → https://<random>.trycloudflare.com/api/wa-business/webhook
//     → this proxy → http://127.0.0.1:3000/api/wa-business/webhook
//
// Run:    node server/webhook-proxy.js
// Env:    WA_PROXY_PORT (3001) · WA_PROXY_HOST (127.0.0.1)
//         WA_PROXY_TARGET (http://127.0.0.1:3000) · WA_PROXY_TIMEOUT_MS
// Deps:   none (node:http only). Requiring this file starts nothing.
const http = require('http');

const WEBHOOK_PATH = '/api/wa-business/webhook';

// Only what Meta actually sends. Client cookies/authorization are not
// forwarded: the webhook is public by design (verify token + HMAC), and
// nothing else should ride through a public socket.
const FORWARD_HEADERS = ['content-type', 'x-hub-signature-256', 'user-agent', 'accept'];

function createWebhookProxy(opts) {
  const options = opts || {};
  const target = new URL(options.target || process.env.WA_PROXY_TARGET || 'http://127.0.0.1:3000');
  const timeoutMs = options.timeoutMs || Number(process.env.WA_PROXY_TIMEOUT_MS) || 15000;
  const logger = options.logger || console;

  return http.createServer((req, res) => {
    const pathname = (req.url || '').split('?')[0];
    const allowedMethod = req.method === 'GET' || req.method === 'POST';
    if (pathname !== WEBHOOK_PATH || !allowedMethod) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('error', () => { try { res.writeHead(400); res.end(); } catch {} });
    req.on('end', () => {
      // Buffer the RAW bytes: X-Hub-Signature-256 is an HMAC over them,
      // so the body must reach the ERP byte-identical (verified in
      // tests/wa-webhook-proxy.test.js with Arabic + non-UTF8 bytes).
      const body = Buffer.concat(chunks);
      const headers = { host: target.host };
      for (const name of FORWARD_HEADERS) {
        if (req.headers[name] !== undefined) headers[name] = req.headers[name];
      }
      headers['content-length'] = body.length;
      headers['x-forwarded-for'] = req.socket.remoteAddress || '';
      headers['x-forwarded-proto'] = 'https';

      const badGateway = (why) => {
        logger.warn('wa-webhook-proxy: upstream failed — ' + why);
        if (res.writableEnded) return;
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Gateway — upstream unreachable');
      };

      const up = http.request({
        hostname: target.hostname,
        port: target.port || 80,
        method: req.method,
        path: req.url, // path + query, untouched (Meta's challenge lives there)
        headers,
        timeout: timeoutMs
      }, (upRes) => {
        const out = [];
        upRes.on('data', (c) => out.push(c));
        upRes.on('error', () => badGateway('response stream error'));
        upRes.on('end', () => {
          if (res.writableEnded) return;
          res.writeHead(upRes.statusCode || 502, {
            'Content-Type': upRes.headers['content-type'] || 'text/plain; charset=utf-8'
          });
          res.end(Buffer.concat(out));
        });
      });
      up.on('timeout', () => up.destroy(new Error('upstream timeout after ' + timeoutMs + 'ms')));
      up.on('error', (e) => badGateway(e.message));
      up.end(body);
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.WA_PROXY_PORT) || 3001;
  const host = process.env.WA_PROXY_HOST || '127.0.0.1';
  const target = process.env.WA_PROXY_TARGET || 'http://127.0.0.1:3000';
  const server = createWebhookProxy({ target });
  server.listen(port, host, () => {
    console.log('wa-webhook-proxy: http://' + host + ':' + port + WEBHOOK_PATH + ' → ' + target + WEBHOOK_PATH);
    console.log('wa-webhook-proxy: every other path answers 404 locally — the ERP is not exposed.');
  });
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { server.close(() => process.exit(0)); });
  }
}

module.exports = { createWebhookProxy, WEBHOOK_PATH };
