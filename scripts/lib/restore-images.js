'use strict';
/**
 * Restore broken /api/images/file/ references inside the ERP data file
 * (spec §3.4). Idempotent; side-effect free unless `write: true`.
 *
 * Per slot — inventory.imgBase64, image_library.data,
 * quotations|invoices[]._items[].imgBase64 — three steps:
 *   1. the referenced file is missing → look the VALUE up in the backup by
 *      id (items: parent doc id + item index), decode the backup's data URL
 *      and write it under the exact filename the record already references
 *      → the record itself is not touched;
 *   2. still unreferenced → odooImageFor(name) (optional) → write
 *      <targetName> and re-point the record at it;
 *   3. otherwise clear the reference so the UI shows its placeholder.
 *
 * Everything external is injected: `fs` (read/write), `odooImageFor`,
 * `imagesDir`. `write: false` counts the planned actions without touching
 * disk or data (dry run).
 */
const fs = require('fs');
const path = require('path');

const REF = '/api/images/file/';

function isRef(v) { return typeof v === 'string' && v.startsWith(REF); }
function fileNameOf(ref) { return String(ref).slice(REF.length).split('?')[0]; }
function safeId(id) { return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '_'); }
function indexById(arr) {
  const m = Object.create(null);
  (arr || []).forEach(x => { if (x && x.id != null) m[x.id] = x; });
  return m;
}
function decodeDataUrl(v) {
  if (typeof v !== 'string' || !v.startsWith('data:')) return null;
  const i = v.indexOf(','); if (i < 0) return null;
  if (!/;base64$/i.test(v.slice(5, i))) return Buffer.from(v.slice(i + 1), 'utf8');
  try { return Buffer.from(v.slice(i + 1), 'base64'); } catch { return null; }
}

async function restoreImages(opts) {
  const data = opts.data || {};
  const backup = opts.backup || null;
  const imagesDir = opts.imagesDir;
  const odooImageFor = typeof opts.odooImageFor === 'function' ? opts.odooImageFor : null;
  const write = opts.write !== false;
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const io = opts.fs || {
    read: f => fs.readFileSync(f),
    write: (f, b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); }
  };

  const blank = () => ({ fixed: 0, odoo: 0, cleared: 0, kept: 0 });
  const stats = { inventory: blank(), library: blank(), items: blank(), filesWritten: 0, dataChanged: false };

  const fileOk = ref => {
    try { return io.read(path.join(imagesDir, fileNameOf(ref))).length > 0; } catch { return false; }
  };

  /* Returns the new reference to store, or null when the record stays as-is. */
  const restore = async (slot, cur, name, backupValue, targetName) => {
    if (!isRef(cur)) return null;                       // data: / http(s): / '' → nothing to fix
    if (fileOk(cur)) { stats[slot].kept++; return null; }
    const fromBackup = decodeDataUrl(backupValue);
    if (fromBackup && fromBackup.length) {
      if (write) io.write(path.join(imagesDir, fileNameOf(cur)), fromBackup);
      stats[slot].fixed++; if (write) stats.filesWritten++;
      return null;                                      // record untouched — its ref now resolves
    }
    if (odooImageFor) {
      try {
        const bytes = await odooImageFor(name);
        if (bytes && bytes.length) {
          if (write) io.write(path.join(imagesDir, targetName), bytes);
          stats[slot].odoo++; if (write) stats.filesWritten++;
          return REF + targetName;
        }
      } catch (e) { log(`odoo image failed for "${name}": ${e.message}`); }
    }
    stats[slot].cleared++;
    return '';
  };

  const apply = (rec, key, newRef) => {
    if (newRef === null) return;
    if (write) { rec[key] = newRef; stats.dataChanged = true; }
  };

  const bInv = indexById(backup && backup.inventory);
  for (const rec of data.inventory || []) {
    const r = await restore('inventory', rec.imgBase64, rec.name,
      bInv[rec.id] ? bInv[rec.id].imgBase64 : null, 'inv_' + safeId(rec.id) + '.jpg');
    apply(rec, 'imgBase64', r);
  }

  const bLib = indexById(backup && backup.image_library);
  for (const rec of data.image_library || []) {
    const r = await restore('library', rec.data, rec.name,
      bLib[rec.id] ? bLib[rec.id].data : null, 'lib_' + safeId(rec.id) + '.jpg');
    apply(rec, 'data', r);
  }

  for (const kind of ['quotations', 'invoices']) {
    const bDocs = indexById(backup && backup[kind]);
    for (const doc of data[kind] || []) {
      const items = doc._items || [];
      for (let i = 0; i < items.length; i++) {
        const bDoc = bDocs[doc.id];
        const bVal = bDoc && bDoc._items && bDoc._items[i] ? bDoc._items[i].imgBase64 : null;
        const r = await restore('items', items[i].imgBase64, items[i].desc, bVal,
          'qit_' + safeId(doc.id) + '_' + i + '.jpg');
        apply(items[i], 'imgBase64', r);
      }
    }
  }

  return stats;
}

module.exports = { restoreImages };
