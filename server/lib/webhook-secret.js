// Shared secret used to authenticate WhatsApp worker -> server webhook calls.
// Auto-generated once and persisted to data/.webhook_secret (0600). The worker
// process receives it via env (WHATSAPP_WEBHOOK_SECRET) when it is spawned.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SECRET_PATH = path.join(__dirname, '..', '..', 'data', '.webhook_secret');

function loadWebhookSecret() {
  if (process.env.WHATSAPP_WEBHOOK_SECRET) return process.env.WHATSAPP_WEBHOOK_SECRET;
  try {
    if (!fs.existsSync(SECRET_PATH)) {
      const secret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(SECRET_PATH, secret, { mode: 0o600 });
    }
    const secret = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    process.env.WHATSAPP_WEBHOOK_SECRET = secret;
    return secret;
  } catch (e) {
    return process.env.WHATSAPP_WEBHOOK_SECRET || '';
  }
}

module.exports = { loadWebhookSecret, SECRET_PATH };