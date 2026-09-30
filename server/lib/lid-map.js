// Persistent LID → real phone mapping.
//
// WhatsApp Web build 2.3000.1048792267 keys many DM chats by an internal LID
// (a 14-16 digit serial ending in @lid) instead of the real phone number. The
// worker can rarely recover the real number from the contact record (verified
// live 2026-09-30: getContactById(lid).number returns the LID itself), so the
// server also maintains its own evidence: a durable mapping learned from
// worker pushes and from any historical message that carried the real number.
// Every incoming webhook for an unmapped LID consults this map, so messages
// land under the customer's real phone the moment any evidence exists.
//
// Storage: data/wa_lid_map.json — deliberately separate from optech.json so
// the ERP data file is never rewritten by the WhatsApp pipeline on its own.

const fs = require('fs');
const path = require('path');

// Tests redirect the store into a temp dir via WA_LID_MAP_FILE so they never
// touch the production mapping file.
const MAP_FILE = process.env.WA_LID_MAP_FILE || path.join(__dirname, '..', '..', 'data', 'wa_lid_map.json');

// WhatsApp LID serials observed in this deployment are 14-16 digits; customer
// phones (Egypt) are 10-13 digits when stripped (e.g. 201121450646).
function isLidDigits(s) {
  return /^[0-9]{14,16}$/.test(String(s || ''));
}
function isPhoneDigits(s) {
  return /^[0-9]{8,13}$/.test(String(s || ''));
}

let map = null;
let dirty = false;

function load() {
  if (map) return map;
  try {
    if (fs.existsSync(MAP_FILE)) {
      const raw = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
      map = (raw && typeof raw.mappings === 'object' && raw.mappings) || {};
    } else {
      map = {};
    }
  } catch (_) {
    map = {};
  }
  return map;
}

function persist() {
  if (!dirty) return;
  try {
    const tmp = MAP_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), mappings: map }, null, 2));
    fs.renameSync(tmp, MAP_FILE);
    dirty = false;
  } catch (_) {}
}

function get(lidDigits) {
  return load()[String(lidDigits)] || null;
}

function set(lidDigits, phoneDigits) {
  if (!isLidDigits(lidDigits) || !isPhoneDigits(phoneDigits)) return false;
  if (lidDigits === phoneDigits) return false;
  const m = load();
  if (m[lidDigits] === phoneDigits) return true;
  m[lidDigits] = phoneDigits;
  dirty = true;
  persist();
  return true;
}

function size() {
  return Object.keys(load()).length;
}

// Persist opportunistically on a slow timer so batch updates (migration,
// worker pushes) coalesce into one write.
setInterval(persist, 5000).unref();

module.exports = { get, set, size, isLidDigits, isPhoneDigits, MAP_FILE };
