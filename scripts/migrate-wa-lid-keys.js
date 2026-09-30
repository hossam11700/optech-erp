#!/usr/bin/env node
'use strict';
// One-shot migration: re-key WhatsApp messages/conversations that were stored
// under internal LID digits (14-16 digit @lid serials) under the customer's
// real phone number, and neutralize status@broadcast noise rows.
//
// WHY: on WhatsApp Web build 2.3000.1048792267 the worker receives DM chats
// keyed by LID. getContactById(lid).number returns the LID itself (verified
// live 2026-09-30), so 1483/1906 incoming messages were stored under LID
// digits while outgoing replies (and older traffic) used the real phone.
// Same customer => two parallel conversations => the UI looked out of sync.
//
// Evidence sources for the mapping, in order:
//   1. data/wa_lid_map.json (learned by the worker / pushed via /lid-map)
//   2. Per-LID message history: quoted-message ids "true_<real>@c.us_<lid>_..."
//   3. Per-LID history: an outgoing (fromMe) message in the same LID thread
//      proves the real phone is the message's `to`.
//   4. Customer phone suffix match against the conv meta contactName.
// Unmapped LIDs keep their rows untouched (still visible, not deleted).
//
// SAFETY: refuses to run unless the ERP server is stopped (avoids racing the
// in-memory DB cache), and writes data/optech.pre-lid-migration.json first.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DB_FILE = path.join(ROOT, 'data', 'optech.json');
const MAP_FILE = path.join(ROOT, 'data', 'wa_lid_map.json');
const BACKUP = path.join(ROOT, 'data', 'optech.pre-lid-migration.json');

const isLid = s => /^[0-9]{14,16}$/.test(String(s || ''));
const isPhone = s => /^[0-9]{8,13}$/.test(String(s || ''));
const digits = s => String(s || '').replace(/@c\.us$|@lid$/i, '').replace(/[^0-9]/g, '').replace(/^0+/, '');

function fail(msg) { process.stderr.write(`[migrate] ${msg}\n`); process.exit(1); }

// Server must be down: it keeps optech.json in memory and writes whole-file
// snapshots, which would clobber this migration.
try {
  const out = require('child_process').execSync('lsof -nP -iTCP:3000 -sTCP:LISTEN || true', { encoding: 'utf8' });
  if (/LISTEN/.test(out)) {
    fail('ERP server is listening on :3000. Stop it first:\n' +
      '  launchctl bootout gui/$(id -u)/com.optech.erp   (then re-bootin after migration)\n' +
      'or: kill $(lsof -ti tcp:3000)');
  }
} catch (e) { fail(`lsof check failed: ${e.message}`); }

if (!fs.existsSync(DB_FILE)) fail('data/optech.json not found');
fs.copyFileSync(DB_FILE, BACKUP);
process.stdout.write(`[migrate] backup -> ${path.basename(BACKUP)}\n`);

const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const msgs = db.whatsapp_messages || [];
const convs = db.whatsapp_conversations || [];

// ── Build lid -> phone map ──
const lidMap = new Map();
try {
  const stored = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
  for (const [lid, phone] of Object.entries((stored && stored.mappings) || {})) {
    if (isLid(lid) && isPhone(phone)) lidMap.set(lid, phone);
  }
} catch (_) {}
process.stdout.write(`[migrate] seeded from wa_lid_map.json: ${lidMap.size}\n`);

const realToLids = new Map(); // phone -> Set(lid)
for (const [lid, phone] of lidMap) {
  if (!realToLids.has(phone)) realToLids.set(phone, new Set());
  realToLids.get(phone).add(lid);
}

// Evidence pass 2: quoted-message ids embed the real @c.us id.
// Format: "true_<senderReal>_<senderLid>_<seq>" or "false_<lid>_<seq>".
for (const m of msgs) {
  const sides = [m.from, m.to].map(digits);
  const lidSide = sides.find(isLid);
  if (!lidSide || lidMap.has(lidSide)) continue;
  const q = String(m.quotedMsgId || '');
  const cands = [...q.matchAll(/(?:^|_)([0-9]{8,13})@c\.us/gi)].map(x => digits(x[1]));
  for (const c of cands) {
    if (isPhone(c) && c !== lidSide) { lidMap.set(lidSide, c); break; }
  }
}

// Evidence pass 3: outgoing (fromMe) messages inside a LID-keyed thread —
// the ERP user typed to the real number, stored as to=<real> in that thread.
for (const m of msgs) {
  if (m.direction !== 'outgoing' && m.direction !== 'out') continue;
  const toD = digits(m.to);
  if (!isPhone(toD)) continue;
  const fromD = digits(m.from);
  if (isLid(fromD) && !lidMap.has(fromD)) lidMap.set(fromD, toD);
}

// Evidence pass 4: conversation meta contactName carries the real phone.
for (const c of convs) {
  const ph = digits(c.phone);
  if (!isLid(ph) || lidMap.has(ph)) continue;
  const nm = String(c.contactName || '');
  const cand = digits(nm);
  if (isPhone(cand) && cand.length >= 10) lidMap.set(ph, cand);
}

process.stdout.write(`[migrate] total mappings after evidence mining: ${lidMap.size}\n`);

// Persist the learned map for the running server to reuse.
try {
  const obj = { version: 1, updatedAt: new Date().toISOString(), mappings: Object.fromEntries(lidMap) };
  fs.writeFileSync(MAP_FILE + '.tmp', JSON.stringify(obj, null, 2));
  fs.renameSync(MAP_FILE + '.tmp', MAP_FILE);
} catch (_) {}

// ── Re-key messages ──
let rekeyed = 0, mergedDupes = 0, statusJunk = 0;
const byKey = new Map(); // newKey -> msg (first occurrence wins)
const out = [];
for (const m of msgs) {
  const fromD = digits(m.from), toD = digits(m.to);
  if (fromD === 'statusbroadcast' || toD === 'statusbroadcast' || String(m.from).includes('status@broadcast') || String(m.to).includes('status@broadcast')) {
    statusJunk++;
    continue; // drop status posts entirely
  }
  const incoming = m.direction === 'incoming' || m.direction === 'in';
  let peer = incoming ? fromD : toD;
  let real = peer;
  if (isLid(peer)) real = lidMap.get(peer) || peer;
  if (real !== peer) {
    if (incoming) { m.from = real; } else { m.to = real; }
    rekeyed++;
  }
  const key = (incoming ? 'i:' : 'o:') + real + ':' + (m.id || `${m.timestamp}:${(m.body || '').slice(0, 24)}`);
  if (byKey.has(key)) { mergedDupes++; continue; }
  byKey.set(key, true);
  out.push(m);
}
db.whatsapp_messages = out;

// ── Re-key + merge conversation meta ──
const convByKey = new Map();
const newConvs = [];
for (const c of convs) {
  const ph = digits(c.phone);
  const real = isLid(ph) ? (lidMap.get(ph) || ph) : ph;
  if (real !== ph) c.phone = real;
  const prev = convByKey.get(real);
  if (!prev) { convByKey.set(real, c); newConvs.push(c); continue; }
  // merge into the richer record; keep earlier created
  mergedDupes++;
  prev.created = Math.min(prev.created || Date.now(), c.created || Date.now());
  if ((c.lastMessageAt || 0) > (prev.lastMessageAt || 0)) {
    prev.lastMessageAt = c.lastMessageAt;
    prev.lastMessage = c.lastMessage || prev.lastMessage;
  }
  if (c.contactName && !prev.contactName) prev.contactName = c.contactName;
  if (c.contactProfilePic && !prev.contactProfilePic) prev.contactProfilePic = c.contactProfilePic;
  if (c.status && c.status !== 'open') prev.status = c.status;
  if (c.assignedTo && !prev.assignedTo) prev.assignedTo = c.assignedTo;
  for (const t of (c.tags || [])) if (!(prev.tags || []).includes(t)) (prev.tags = prev.tags || []).push(t);
  prev.unread = (prev.unread || 0) + (c.unread || 0);
}
db.whatsapp_conversations = newConvs;

fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 2));
fs.renameSync(DB_FILE + '.tmp', DB_FILE);

process.stdout.write(`[migrate] messages re-keyed: ${rekeyed}\n`);
process.stdout.write(`[migrate] status@broadcast rows dropped: ${statusJunk}\n`);
process.stdout.write(`[migrate] duplicates merged (messages+convs): ${mergedDupes}\n`);
process.stdout.write(`[migrate] conversations: ${convs.length} -> ${newConvs.length}\n`);
process.stdout.write('[migrate] DONE — start the ERP server now.\n');
