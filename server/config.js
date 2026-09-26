const path = require('path');

module.exports = {
  PORT: process.env.PORT || 3000,
  HOST: process.env.HOST || '0.0.0.0',
  NODE_ENV: process.env.NODE_ENV || 'development',
  LOG_LEVEL: process.env.LOG_LEVEL || 'info',
  DB_FILE: process.env.DB_FILE || path.join(__dirname, '..', 'data', 'optech.json'),
  // Image store lives beside the DB file so DB_FILE redirects (e.g. Render
  // persistent disk) move the images with it. Override with IMAGES_DIR.
  IMAGES_DIR: process.env.IMAGES_DIR || path.join(path.dirname(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'optech.json')), 'images'),
  SESSION_TTL_MS: parseInt(process.env.SESSION_TTL_HOURS || '24') * 60 * 60 * 1000,
  DATA_LIMIT: process.env.DATA_LIMIT || '50mb',
  TRUST_PROXY: process.env.TRUST_PROXY || 'loopback',
  ALLOWED_HOSTS: process.env.ALLOWED_HOSTS || '',
  CORS_ORIGINS: process.env.CORS_ORIGINS || '',
  MEDIA_SIGN_KEY: process.env.MEDIA_SIGN_KEY || '',
  MEDIA_SIGN_TTL_MS: parseInt(process.env.MEDIA_SIGN_TTL_HOURS || '24') * 60 * 60 * 1000,
  MEDIA_KEY_FILE: process.env.MEDIA_KEY_FILE || path.join(__dirname, '..', 'data', '.media-key'),
  AUDIT_LOG_FILE: process.env.AUDIT_LOG_FILE || path.join(__dirname, '..', 'logs', 'audit.log'),
  SESSION_MAX_PER_USER: parseInt(process.env.SESSION_MAX_PER_USER || '5', 10),
  SESSION_MAX_TOTAL: parseInt(process.env.SESSION_MAX_TOTAL || '2000', 10),
  ai: {
    endpoint: process.env.AI_ENDPOINT || 'https://openrouter.ai/api/v1',
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'openai/gpt-4o-mini'
  }
};
