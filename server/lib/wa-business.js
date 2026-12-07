'use strict';
// ═══════════════════════════════════════════════════════════════
// WhatsApp Business Cloud API client (official Meta API)
// ═══════════════════════════════════════════════════════════════
// Sends messages through graph.facebook.com and validates Meta's
// webhook callbacks. Zero npm dependencies (built-in fetch + crypto).
//
// Credentials live in the DB (whatsapp_config) so an admin can connect
// the account from the module UI without redeploying. The WhatsApp Web
// launcher stays as the free fallback until this is configured.
const crypto = require('crypto');
const db = require('./db');
const logger = require('./logger');

const GRAPH_BASE = 'https://graph.facebook.com';
const DEFAULT_API_VERSION = process.env.WA_BUSINESS_API_VERSION || 'v23.0';

// ── Config ──────────────────────────────────────────────────────
function getConfig() {
  let c = db.collection('whatsapp_config');
  if (Array.isArray(c)) c = c[0] || {};
  return c && typeof c === 'object' ? c : {};
}

function saveConfig(updates) {
  const current = getConfig();
  const next = { ...current };
  for (const [k, v] of Object.entries(updates || {})) {
    if (v === undefined) continue;
    if (v === null || v === '') delete next[k]; // explicit clear
    else next[k] = v;
  }
  return db.setCollection('whatsapp_config', next);
}

function isConfigured(cfg) {
  const c = cfg || getConfig();
  return Boolean(c.phoneNumberId && c.accessToken);
}

// Never expose raw secrets: booleans only.
function getPublicStatus() {
  const c = getConfig();
  const configured = isConfigured(c);
  return {
    configured,
    phoneNumberId: c.phoneNumberId || '',
    businessAccountId: c.businessAccountId || '',
    defaultTemplate: c.defaultTemplate || '',
    defaultTemplateLang: c.defaultTemplateLang || 'ar',
    tokenSet: Boolean(c.accessToken),
    verifyTokenSet: Boolean(c.webhookVerifyToken),
    appSecretSet: Boolean(c.appSecret),
    apiVersion: DEFAULT_API_VERSION
  };
}

// ── Helpers ─────────────────────────────────────────────────────
// Same rule as the WhatsApp Web launcher: digits only, 01… → 201….
function normalizePhone(phone) {
  const num = String(phone || '').replace(/[^0-9]/g, '');
  if (!num) return '';
  if (num.startsWith('01')) return '2' + num;
  return num;
}

function verifyChallenge(query, cfg) {
  const q = query || {};
  const c = cfg || getConfig();
  if (q['hub.mode'] !== 'subscribe') return null;
  if (!c.webhookVerifyToken || q['hub.verify_token'] !== c.webhookVerifyToken) return null;
  return q['hub.challenge'] || '';
}

// Meta signs the raw body: X-Hub-Signature-256: sha256=HMAC(secret, body).
// Fail closed when no app secret is configured.
function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || !rawBody || !header) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(String(header));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Flatten entry[].changes[].value into messages + delivery statuses.
function parseInbound(payload) {
  const out = { messages: [], statuses: [] };
  try {
    const entries = (payload && payload.entry) || [];
    for (const entry of entries) {
      for (const change of (entry && entry.changes) || []) {
        const value = (change && change.value) || {};
        for (const m of value.messages || []) {
          out.messages.push({
            waId: m.id || '',
            from: m.from || '',
            type: m.type || 'unknown',
            text: m.text && m.text.body ? m.text.body : '',
            timestamp: m.timestamp || ''
          });
        }
        for (const s of value.statuses || []) {
          out.statuses.push({
            waId: s.id || '',
            status: s.status || '',
            timestamp: s.timestamp || '',
            errorCode: s.errors && s.errors[0] ? String(s.errors[0].code || '') : ''
          });
        }
      }
    }
  } catch (e) {
    logger.warn('wa-business.parseInbound.failed', e.message);
  }
  return out;
}

// ── Graph API calls (fetch injectable for tests) ────────────────
async function graphPost(cfg, pathSuffix, body, opts) {
  const o = opts || {};
  const doFetch = o.fetchImpl || fetch;
  const url = `${GRAPH_BASE}/${cfg.apiVersion || DEFAULT_API_VERSION}/${pathSuffix}`;
  let res;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.accessToken },
      body: JSON.stringify(body)
    });
  } catch (e) {
    logger.error('wa-business.fetch.failed', e.message);
    throw new Error('WhatsApp API unreachable: ' + e.message);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = (data.error && data.error.message) || ('HTTP ' + res.status);
    logger.error('wa-business.graph.error', { status: res.status, message: msg });
    throw new Error(msg);
  }
  return data;
}

async function sendText(cfg, to, text, opts) {
  const c = cfg || getConfig();
  if (!isConfigured(c)) throw new Error('WhatsApp Business API is not configured');
  const data = await graphPost(c, `${c.phoneNumberId}/messages`, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalizePhone(to),
    type: 'text',
    text: { body: String(text || ''), preview_url: false }
  }, opts);
  return { waMessageId: (data.messages && data.messages[0] && data.messages[0].id) || '' };
}

async function sendTemplate(cfg, to, name, languageCode, params, opts) {
  const c = cfg || getConfig();
  if (!isConfigured(c)) throw new Error('WhatsApp Business API is not configured');
  const template = {
    name: String(name || ''),
    language: { code: String(languageCode || 'ar') }
  };
  const list = Array.isArray(params) ? params.filter(p => p !== undefined && p !== null && p !== '') : [];
  if (list.length) {
    template.components = [{
      type: 'body',
      parameters: list.map(p => ({ type: 'text', text: String(p) }))
    }];
  }
  const data = await graphPost(c, `${c.phoneNumberId}/messages`, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normalizePhone(to),
    type: 'template',
    template
  }, opts);
  return { waMessageId: (data.messages && data.messages[0] && data.messages[0].id) || '' };
}

// Templates live on the WABA, not the phone number.
async function listTemplates(cfg, opts) {
  const c = cfg || getConfig();
  if (!isConfigured(c)) throw new Error('WhatsApp Business API is not configured');
  if (!c.businessAccountId) throw new Error('Business Account ID (WABA) is not configured');
  const o = opts || {};
  const doFetch = o.fetchImpl || fetch;
  const url = `${GRAPH_BASE}/${c.apiVersion || DEFAULT_API_VERSION}/${c.businessAccountId}/message_templates?fields=id,name,languages,status,category&limit=100`;
  const res = await doFetch(url, { headers: { Authorization: 'Bearer ' + c.accessToken } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
  const list = (data.data || []).map(t => ({
    id: t.id, name: t.name, category: t.category,
    languages: (t.languages || []).map(l => (typeof l === 'string' ? l : l.language || ''))
  }));
  return list;
}

module.exports = {
  GRAPH_BASE, DEFAULT_API_VERSION,
  getConfig, saveConfig, isConfigured, getPublicStatus,
  normalizePhone, verifyChallenge, verifySignature, parseInbound,
  sendText, sendTemplate, listTemplates
};
