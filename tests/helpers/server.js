'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const ROOT = path.resolve(__dirname, '..', '..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, proc, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error('server exited early (code ' + proc.exitCode + '): ' + lastErr);
    }
    try {
      const res = await fetch(baseUrl + '/api/health');
      if (res.ok) return;
      lastErr = 'health status ' + res.status;
    } catch (e) {
      lastErr = e.message;
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('server did not become healthy in time: ' + lastErr);
}

async function startServer(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'optech-test-'));
  const dbFile = path.join(dir, 'optech.json');
  const port = await getFreePort();
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DB_FILE: dbFile,
      // The engine must never see the production session: with no
      // creds.json in this dir autoStart() returns false, so no second
      // Baileys connection opens and inbox/media/images all stay
      // inside `dir` (removed on stop). See wa-auth-dir tests.
      WA_AUTH_DIR: path.join(dir, 'wa_baileys'),
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      ...(opts.env || {})
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  proc.stdout.on('data', d => { logs += d; });
  proc.stderr.on('data', d => { logs += d; });

  const baseUrl = 'http://127.0.0.1:' + port;
  try {
    await waitForHealth(baseUrl, proc);
  } catch (e) {
    try { proc.kill('SIGKILL'); } catch {}
    throw e;
  }

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    if (proc.exitCode === null) {
      await new Promise(resolve => {
        proc.once('exit', resolve);
        proc.kill('SIGTERM');
        setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} resolve(); }, 3000);
      });
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }

  return { baseUrl, dbFile, dataDir: dir, proc, stop, get logs() { return logs; } };
}

async function api(baseUrl, method, reqPath, { token, body } = {}) {
  const headers = {};
  if (token) headers['x-auth-token'] = token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(baseUrl + reqPath, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

function login(srv, username, password) {
  return api(srv.baseUrl, 'POST', '/api/auth/login', { body: { username, password } });
}

module.exports = { startServer, api, login, ROOT, getFreePort };