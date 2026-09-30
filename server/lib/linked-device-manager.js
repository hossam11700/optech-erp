const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { loadWebhookSecret } = require('./webhook-secret');

const WORKER_PATH = path.join(__dirname, 'linked-device-worker.js');
const SESSION_PATH = path.join(__dirname, '..', '..', 'data', 'wa_sessions');
const PUPPETEER_CACHE_DIR = path.join(require('os').homedir(), '.cache', 'puppeteer');

// Ensure puppeteer finds Chrome in the global cache
process.env.PUPPETEER_CACHE_DIR = PUPPETEER_CACHE_DIR;

function findChromium() {
  const globalCache = path.join(require('os').homedir(), '.cache', 'puppeteer', 'chrome');
  if (fs.existsSync(globalCache)) {
    const versions = fs.readdirSync(globalCache).sort().reverse();
    for (const version of versions) {
      for (const arch of ['chrome-mac-arm64', 'chrome-mac-x64']) {
        const chromePath = path.join(globalCache, version, arch, 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
        if (fs.existsSync(chromePath)) return chromePath;
      }
    }
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/local/bin/chromium',
    '/opt/homebrew/bin/chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

class LinkedDeviceManager {
  constructor(parentUrl) {
    this.parentUrl = parentUrl;
    this.child = null;
    this.childPort = null;
    this.restartCount = 0;
    this.maxRestarts = 5;
    // Timestamps (epoch ms) of worker self-restarts seen on stderr, pruned to
    // the last hour. The worker recycles itself silently, so this counter is
    // the only way to notice a self-heal loop (which drops incoming messages)
    // — surfaced via status().restartsLastHour for ops checks. Window is per
    // parent-process lifetime (a parent restart resets it, which is fine:
    // everything restarts with it).
    this.restartEvents = [];
    this.childStartedAt = 0;
  }

  async start() {
    if (this.child) return { ok: true, message: 'Already running' };
    return this._spawn();
  }

  async _spawn() {
    let chromiumPath = findChromium();
    const env = {
      ...process.env,
      PARENT_URL: this.parentUrl,
      WHATSAPP_WEBHOOK_SECRET: loadWebhookSecret(),
      SESSION_PATH: SESSION_PATH
    };
    try {
      const puppeteer = require('puppeteer');
      // puppeteer >=25 returns a Promise from executablePath(); older versions
      // returned a string. Handle both so either major works.
      let defaultPath = puppeteer.executablePath();
      if (defaultPath && typeof defaultPath.then === 'function') defaultPath = await defaultPath;
      if (defaultPath && fs.existsSync(defaultPath)) chromiumPath = defaultPath;
    } catch (_) {}
    if (chromiumPath) env.CHROMIUM_PATH = chromiumPath;

    if (!fs.existsSync(SESSION_PATH)) {
      fs.mkdirSync(SESSION_PATH, { recursive: true });
    }

    this.child = spawn(process.execPath, [WORKER_PATH], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: false
    });
    this.childStartedAt = Date.now();

    this.child.stdout.on('data', data => {
      const text = data.toString();
      const match = text.match(/PORT:(\d+)/);
      if (match) this.childPort = parseInt(match[1]);
    });

    this.child.stderr.on('data', data => {
      const text = data.toString();
      process.stderr.write(`[linked-device] ${text}`);
      if (/restarting client/.test(text)) {
        const now = Date.now();
        this.restartEvents.push(now);
        this.restartEvents = this.restartEvents.filter(t => now - t < 3600000);
      }
    });

    this.child.on('exit', (code, signal) => {
      this.childPort = null;
      this.child = null;
      this.childStartedAt = 0;
      if (this.restartCount < this.maxRestarts) {
        this.restartCount++;
        setTimeout(() => { this._spawn().catch(() => {}); }, 2000);
      }
    });

    return new Promise(resolve => {
      const check = setInterval(() => {
        if (this.childPort) {
          clearInterval(check);
          this.restartCount = 0;
          resolve({ ok: true, port: this.childPort });
        }
      }, 200);
      setTimeout(() => {
        clearInterval(check);
        if (!this.childPort) resolve({ ok: false, error: 'Worker did not start in time' });
      }, 15000);
    });
  }

  async _fetch(path, options = {}) {
    if (!this.childPort) return { ok: false, error: 'Worker not running', state: 'disconnected', connected: false, phone: null, qr: null };
    try {
      const res = await fetch(`http://127.0.0.1:${this.childPort}${path}`, {
        headers: { 'Content-Type': 'application/json' },
        ...options
      });
      return await res.json();
    } catch (e) {
      return { ok: false, error: e.message, state: 'error', connected: false, phone: null, qr: null };
    }
  }

  async status() {
    const s = await this._fetch('/status');
    const now = Date.now();
    this.restartEvents = this.restartEvents.filter(t => now - t < 3600000);
    return {
      ...s,
      restartsLastHour: this.restartEvents.length,
      workerUptimeSec: (this.child && this.childStartedAt) ? Math.floor((now - this.childStartedAt) / 1000) : 0
    };
  }

  async restart() {
    return this._fetch('/restart', { method: 'POST' });
  }

  async logout() {
    const result = await this._fetch('/logout', { method: 'POST' });
    return result;
  }

  async send(to, text, opts = {}) {
    return this._fetch('/send', {
      method: 'POST',
      body: JSON.stringify({ to, text, quotedMsgId: opts.quotedMsgId || null })
    });
  }

  async sendMedia(to, filePath, mimetype, filename, opts = {}) {
    return this._fetch('/send-media', {
      method: 'POST',
      body: JSON.stringify({ to, filePath, mimetype, filename, asVoice: !!opts.asVoice, quotedMsgId: opts.quotedMsgId || null })
    });
  }

  async history(phone) {
    return this._fetch(`/history?phone=${encodeURIComponent(phone)}`);
  }

  _typingState(from, action, timestamp) {
    // Typing state tracking — stored in memory
    if (!this._typing) this._typing = {};
    this._typing[from] = { action, timestamp };
    // Clear typing after 10s of inactivity
    if (this._typingTimers && this._typingTimers[from]) clearTimeout(this._typingTimers[from]);
    if (!this._typingTimers) this._typingTimers = {};
    this._typingTimers[from] = setTimeout(() => {
      if (this._typing) delete this._typing[from];
    }, 10000);
  }

  async typingStatus() {
    if (!this._typing) this._typing = {};
    // Return only recent typing states (< 10s old)
    const now = Math.floor(Date.now() / 1000);
    const result = {};
    for (const [from, state] of Object.entries(this._typing)) {
      if (now - (state.timestamp || 0) < 10) result[from] = state.action;
    }
    return result;
  }

  isRunning() {
    return this.child !== null && this.childPort !== null;
  }
}

module.exports = LinkedDeviceManager;
