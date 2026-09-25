'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const logger = require('../lib/logger');

const MAX_SIZE = 25 * 1024 * 1024;

function auditFilePath() {
  return path.resolve(__dirname, '..', '..', config.AUDIT_LOG_FILE);
}

function hashLine(line) {
  return crypto.createHash('sha256').update(line, 'utf8').digest('hex');
}

function rotateIfNeeded(file) {
  try {
    const st = fs.statSync(file);
    if (st.size <= MAX_SIZE) return false;
    fs.renameSync(file, file + '.1');
    return true;
  } catch (e) {
    if (e.code !== 'ENOENT') logger.warn('audit.rotate.failed', { error: e.message });
    return false;
  }
}

function loadPrev(file) {
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    const last = lines[lines.length - 1];
    return last ? hashLine(last) : null;
  } catch (e) {
    if (e.code !== 'ENOENT') logger.warn('audit.read.failed', { error: e.message });
    return null;
  }
}

function ensureDir(dir) {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      try { fs.chmodSync(dir, 0o700); } catch (e) { /* best effort */ }
    }
  } catch (e) {
    logger.warn('audit.mkdir.failed', { error: e.message });
  }
}

function recordAudit({ req, actor, action, detail, t } = {}) {
  try {
    const file = auditFilePath();
    ensureDir(path.dirname(file));
    const rotated = rotateIfNeeded(file);
    const prev = rotated ? null : loadPrev(file);
    const line = JSON.stringify({
      t: t || new Date().toISOString(),
      actor: actor || (req && req.user && req.user.username) || 'system',
      action,
      detail: detail || {},
      ip: req && req.ip ? req.ip : '127.0.0.1',
      ua: req && req.headers && req.headers['user-agent'] ? String(req.headers['user-agent']).slice(0, 200) : '',
      prev,
      rotated
    });
    fs.appendFileSync(file, line + '\n');
    return { rotated };
  } catch (e) {
    logger.warn('audit.record.failed', { action, error: e.message });
    return { rotated: false };
  }
}

function readAudit(limit = 100) {
  const file = auditFilePath();
  let rotated = false;
  let lines = [];
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch (e) {
    if (e.code !== 'ENOENT') logger.warn('audit.read.failed', { error: e.message });
    return { entries: [], verified: true, brokenAt: null, rotated: false };
  }
  rotated = lines.some(l => { try { return JSON.parse(l).rotated === true; } catch (e) { return false; } });
  const saved = lines.slice(-limit);
  const entries = saved.map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).reverse();
  const { verified, brokenAt } = verifyAudit();
  return { entries, verified, brokenAt, rotated };
}

function verifyAudit() {
  const file = auditFilePath();
  let lines;
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch (e) {
    if (e.code === 'ENOENT') return { verified: true, count: 0, brokenAt: null };
    logger.warn('audit.verify.failed', { error: e.message });
    return { verified: false, count: 0, brokenAt: 0 };
  }
  let expected = null;
  for (let i = 0; i < lines.length; i++) {
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch (e) {
      return { verified: false, count: lines.length, brokenAt: i };
    }
    if (entry.prev !== expected) {
      return { verified: false, count: lines.length, brokenAt: i };
    }
    expected = hashLine(lines[i]);
  }
  return { verified: true, count: lines.length, brokenAt: null };
}

module.exports = { recordAudit, readAudit, verifyAudit, auditFilePath };