#!/usr/bin/env node
'use strict';
// Restore broken product images in the ERP data file (spec §3.4).
//
// Usage:
//   node scripts/restore-inventory-images.js [--data <dir>] [--backup <file>]
//                                            [--dry-run] [--no-odoo]
//
//   --data <dir>   directory holding optech.json + images/ (default: data/)
//   --backup <f>   backup JSON with the June-22 images (default: newest
//                  optech.backup-*.json found in --data)
//   --dry-run      report what would happen, touch nothing
//   --no-odoo      skip the Odoo download fallback (clear instead)
//
// SAFETY: idempotent — safe to re-run. Run it against a COPY of data/ first.
// The live pass must happen immediately before the one approved ERP restart:
// the running server rewrites data/optech.json from memory and would
// otherwise clobber any change made to the data file while it is up.

const fs = require('fs');
const path = require('path');
const { restoreImages } = require('./lib/restore-images');

function arg(name, def) { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def; }
const dryRun = process.argv.includes('--dry-run');
const noOdoo = process.argv.includes('--no-odoo');

const dataDir = path.resolve(arg('--data', path.join(__dirname, '..', 'data')));
const dataFile = path.join(dataDir, 'optech.json');
const imagesDir = path.join(dataDir, 'images');
if (!fs.existsSync(dataFile)) { console.error('No data file at ' + dataFile); process.exit(1); }

let backupFile = arg('--backup', null);
if (!backupFile) {
  const candidates = fs.readdirSync(dataDir).filter(f => /^optech\.backup-.*\.json$/.test(f)).sort();
  backupFile = candidates.length ? path.join(dataDir, candidates[candidates.length - 1]) : null;
} else if (!fs.existsSync(backupFile)) {
  console.error('Backup file not found: ' + backupFile);
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const backup = backupFile && fs.existsSync(backupFile) ? JSON.parse(fs.readFileSync(backupFile, 'utf8')) : null;
console.log('data:   ' + dataFile);
console.log('backup: ' + (backupFile || '(none — backup step skipped)'));
console.log('mode:   ' + (dryRun ? 'DRY RUN — nothing written' : 'WRITE'));

/* Odoo fallback: first published product whose name matches → its image. */
let odooImageFor = null;
if (!noOdoo) {
  const cfg = (data.odoo_config || []).find(x => x && x.id === 'odoo_config') || {};
  if (cfg.host && cfg.password) {
    const base = String(cfg.host).replace(/\/+$/, '');
    odooImageFor = async name => {
      const r = await fetch(base + '/json/2/product.template/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'bearer ' + cfg.password, 'X-Odoo-Database': cfg.database, 'User-Agent': 'optech-erp/1.0' },
        body: JSON.stringify({ domain: ['&', ['name', 'ilike', name], ['is_published', '=', true]], limit: 1 })
      });
      if (!r.ok) throw new Error('odoo search → HTTP ' + r.status);
      const ids = await r.json();
      if (!Array.isArray(ids) || !ids.length) return null;
      const img = await fetch(base + '/web/image/product.template/' + ids[0] + '/image_512');
      if (!img.ok) return null;
      const buf = Buffer.from(await img.arrayBuffer());
      return buf.length ? buf : null;
    };
    console.log('odoo:   fallback enabled (' + base + ')');
  } else {
    console.log('odoo:   not configured in this data file — download fallback disabled');
  }
}

(async () => {
  const stats = await restoreImages({ data, backup, imagesDir, odooImageFor, write: !dryRun, log: m => console.log('  ! ' + m) });
  const line = (label, s) => console.log('  ' + label.padEnd(11) +
    'from-backup ' + String(s.fixed).padStart(4) +
    '   via-odoo ' + String(s.odoo).padStart(4) +
    '   cleared ' + String(s.cleared).padStart(4) +
    '   already-ok ' + String(s.kept).padStart(4));
  console.log('');
  line('inventory', stats.inventory);
  line('image_lib', stats.library);
  line('doc items', stats.items);
  console.log('  files written: ' + stats.filesWritten);

  if (dryRun) { console.log('\nDry run — data file and images untouched.'); return; }
  if (stats.dataChanged) {
    const tmp = dataFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));  // same format as server/lib/db.js
    fs.renameSync(tmp, dataFile);
    console.log('\nUpdated ' + dataFile);
    console.log('Run the live pass immediately before the approved ERP restart.');
  } else {
    console.log('\nData file unchanged (only files under ' + imagesDir + ' were written).');
  }
})().catch(e => { console.error(e); process.exit(1); });
