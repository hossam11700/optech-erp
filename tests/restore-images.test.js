'use strict';
/**
 * Image restore module (spec §3.4): backup decode → Odoo fallback → clear.
 * Driven entirely against an in-memory fs — real data is never touched
 * (the CLI run happens in the final task, against a copy first).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { restoreImages } = require('../scripts/lib/restore-images');

function memFs(files = {}) {
  return {
    files,
    read(f) { if (!(f in files)) throw new Error('ENOENT ' + f); return files[f]; },
    write(f, b) { files[f] = b; }
  };
}

const PNG = Buffer.from('89504e470d0a1a0a0d0a0000', 'hex'); // stand-in image bytes
const dataUrl = 'data:image/png;base64,' + PNG.toString('base64');

test('a broken ref is restored from the backup under its exact filename', async () => {
  const fsOps = memFs();
  const data = { inventory: [{ id: 'inv1', name: 'Widget', imgBase64: '/api/images/file/legacy_abc.jpg' }] };
  const backup = { inventory: [{ id: 'inv1', name: 'Widget', imgBase64: dataUrl }] };

  const stats = await restoreImages({ data, backup, imagesDir: '/img', fs: fsOps, write: true });

  assert.deepEqual(fsOps.files['/img/legacy_abc.jpg'], PNG, 'bytes written under the referenced filename');
  assert.equal(data.inventory[0].imgBase64, '/api/images/file/legacy_abc.jpg', 'record untouched');
  assert.equal(stats.inventory.fixed, 1);
  assert.equal(stats.dataChanged, false, 'record-only fixes never rewrite the data file');
});

test('no usable backup image → Odoo fallback, then clearing', async () => {
  const fsOps = memFs();
  const data = { inventory: [
    { id: 'a1', name: 'Odoo Product', imgBase64: '/api/images/file/inv_a1.jpg' },
    { id: 'a2', name: 'Lost Product', imgBase64: '/api/images/file/inv_a2.jpg' }
  ] };
  const asked = [];

  const stats = await restoreImages({
    data, backup: { inventory: [] }, imagesDir: '/img', fs: fsOps, write: true,
    odooImageFor: async name => { asked.push(name); return name === 'Odoo Product' ? PNG : null; }
  });

  assert.deepEqual(asked, ['Odoo Product', 'Lost Product'], 'both names tried, in order');
  assert.deepEqual(fsOps.files['/img/inv_a1.jpg'], PNG);
  assert.equal(data.inventory[0].imgBase64, '/api/images/file/inv_a1.jpg', 're-pointed at the downloaded file');
  assert.equal(data.inventory[1].imgBase64, '', 'unrecoverable ref cleared');
  assert.equal(stats.inventory.odoo, 1);
  assert.equal(stats.inventory.cleared, 1);
  assert.equal(stats.dataChanged, true, 'clearing/re-pointing rewrites the data file');
});

test('valid refs and data-URL images are left alone (idempotent)', async () => {
  const fsOps = memFs({ '/img/inv_ok.jpg': PNG });
  const data = { inventory: [
    { id: 'ok', name: 'A', imgBase64: '/api/images/file/inv_ok.jpg' },
    { id: 'b64', name: 'B', imgBase64: dataUrl },
    { id: 'none', name: 'C', imgBase64: '' }
  ] };

  const stats = await restoreImages({
    data, backup: null, imagesDir: '/img', fs: fsOps, write: true,
    odooImageFor: async () => { throw new Error('must not be called for resolvable images'); }
  });

  assert.equal(stats.inventory.kept, 1);
  assert.equal(stats.inventory.fixed + stats.inventory.odoo + stats.inventory.cleared, 0);
  assert.deepEqual(Object.keys(fsOps.files), ['/img/inv_ok.jpg'], 'nothing written');

  const again = await restoreImages({ data, backup: null, imagesDir: '/img', fs: fsOps, write: true });
  assert.equal(again.inventory.fixed + again.inventory.odoo + again.inventory.cleared + again.inventory.kept, 1,
    'a second run does no new work');
});

test('image_library and document items get the same three steps', async () => {
  const fsOps = memFs();
  const data = {
    image_library: [
      { id: 'lib1', name: 'Odoo Product', data: '/api/images/file/1781565783409_cqtt.jpg' },
      { id: 'lib2', name: 'Gone', data: '/api/images/file/1781565783409_zzz.jpg' }
    ],
    quotations: [{ id: 'QUO-1', _items: [
      { desc: 'Odoo Product', imgBase64: '/api/images/file/inv_1778686649447.jpg' },
      { desc: 'no image', imgBase64: '' }
    ] }],
    invoices: [{ id: 'INV-1', _items: [{ desc: 'Gone', imgBase64: '/api/images/file/qit_x.jpg' }] }]
  };
  const backup = { quotations: [{ id: 'QUO-1', _items: [
    { desc: 'Odoo Product', imgBase64: dataUrl },
    { desc: 'no image', imgBase64: '' }
  ] }] };

  const stats = await restoreImages({
    data, backup, imagesDir: '/img', fs: fsOps, write: true,
    odooImageFor: async name => (name === 'Odoo Product' ? PNG : null)
  });

  assert.equal(data.image_library[0].data, '/api/images/file/lib_lib1.jpg', 'library → odoo file');
  assert.equal(data.image_library[1].data, '', 'library → cleared');
  assert.deepEqual(fsOps.files['/img/inv_1778686649447.jpg'], PNG, 'item restored from backup');
  assert.equal(data.quotations[0]._items[0].imgBase64, '/api/images/file/inv_1778686649447.jpg', 'item ref untouched');
  assert.equal(data.invoices[0]._items[0].imgBase64, '', 'invoice item → cleared');
  assert.equal(stats.library.odoo, 1);
  assert.equal(stats.library.cleared, 1);
  assert.equal(stats.items.fixed, 1);
  assert.equal(stats.items.cleared, 1);
});

test('write:false is a pure dry run', async () => {
  const fsOps = memFs();
  const data = { inventory: [{ id: 'a1', name: 'Odoo Product', imgBase64: '/api/images/file/inv_a1.jpg' }] };
  const stats = await restoreImages({
    data, backup: null, imagesDir: '/img', fs: fsOps, write: false,
    odooImageFor: async () => PNG
  });
  assert.equal(stats.inventory.odoo, 1, 'the planned action is reported');
  assert.deepEqual(fsOps.files, {}, 'no file written');
  assert.equal(data.inventory[0].imgBase64, '/api/images/file/inv_a1.jpg', 'record not mutated');
  assert.equal(stats.dataChanged, false);
});
