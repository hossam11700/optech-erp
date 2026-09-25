const fs = require('fs');
const path = require('path');
const config = require('../config');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const THRESHOLD = LEVELS[config.LOG_LEVEL] ?? 2;
const MAX_LOG_AGE_DAYS = 30;

function rotateLogs() {
  try {
    const files = fs.readdirSync(LOG_DIR);
    const now = Date.now();
    for (const f of files) {
      if (!f.endsWith('.log')) continue;
      const fp = path.join(LOG_DIR, f);
      const stat = fs.statSync(fp);
      if (now - stat.mtimeMs > MAX_LOG_AGE_DAYS * 86400000) {
        fs.unlinkSync(fp);
      }
    }
  } catch (e) {
    process.stderr.write('[logger] rotate failed: ' + e.message + '\n');
  }
}
setInterval(rotateLogs, 86400000).unref();
setTimeout(rotateLogs, 10000).unref();

function log(level, msg, data) {
  if (LEVELS[level] === undefined || LEVELS[level] > THRESHOLD) return;
  const entry = JSON.stringify({
    t: new Date().toISOString(), l: level, m: msg,
    ...(data ? { d: data } : {})
  }) + '\n';
  const today = new Date().toISOString().slice(0, 10);
  fs.appendFile(path.join(LOG_DIR, today + '.log'), entry, (err) => {
    if (err) process.stderr.write('[logger] write failed: ' + err.message + '\n');
  });
  if (config.NODE_ENV !== 'production') process.stdout.write(entry);
}

module.exports = {
  error: (m, d) => log('error', m, d),
  warn: (m, d) => log('warn', m, d),
  info: (m, d) => log('info', m, d),
  debug: (m, d) => log('debug', m, d)
};
