const { Router } = require('express');
const fs = require('fs');
const path = require('path');
const { requireAuth } = require('../middleware/requireAuth');

const IMAGES_DIR = path.resolve(__dirname, '..', '..', 'data', 'images');
if (!fs.existsSync(IMAGES_DIR)) {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}

function safeFilenamePart(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'img';
}

function filePathInImagesDir(filename) {
  const resolved = path.resolve(IMAGES_DIR, path.basename(filename));
  if (resolved !== IMAGES_DIR && !resolved.startsWith(IMAGES_DIR + path.sep)) {
    throw new Error('Invalid image path');
  }
  return resolved;
}

const router = Router();

router.post('/upload', requireAuth, (req, res) => {
  try {
    const { data: base64Data, name } = req.body;
    if (!base64Data || typeof base64Data !== 'string') {
      return res.status(400).json({ ok: false, error: 'Image data is required' });
    }
    const matches = base64Data.match(/^data:(image\/\w+);base64,(.+)$/);
    if (!matches) return res.status(400).json({ ok: false, error: 'Invalid image data URL' });
    const mime = matches[1];
    const ext = mime.split('/')[1].replace('jpeg', 'jpg');
    const buf = Buffer.from(matches[2], 'base64');
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const filename = id + '.' + ext;
    fs.writeFileSync(filePathInImagesDir(filename), buf);
    const url = '/api/images/file/' + filename;
    res.json({ ok: true, url, filename, id });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.post('/migrate', requireAuth, (req, res) => {
  try {
    const db = require('../lib/db');
    const data = db.read();
    let migrated = 0;
    const lib = data.image_library || [];
    for (const img of lib) {
      if (img.data && img.data.startsWith('data:') && !img.data.startsWith('/api/images/file/')) {
        const matches = img.data.match(/^data:(image\/\w+);base64,(.+)$/);
        if (!matches) continue;
        const mime = matches[1];
        const ext = mime.split('/')[1].replace('jpeg', 'jpg');
        const buf = Buffer.from(matches[2], 'base64');
        const filename = safeFilenamePart(img.id) + '.' + ext;
        fs.writeFileSync(filePathInImagesDir(filename), buf);
        img.data = '/api/images/file/' + filename;
        migrated++;
      }
    }
    const inv = data.inventory || [];
    for (const it of inv) {
      if (it.imgBase64 && it.imgBase64.startsWith('data:')) {
        const matches = it.imgBase64.match(/^data:(image\/\w+);base64,(.+)$/);
        if (!matches) continue;
        const mime = matches[1];
        const ext = mime.split('/')[1].replace('jpeg', 'jpg');
        const buf = Buffer.from(matches[2], 'base64');
        const filename = 'inv_' + safeFilenamePart(it.id) + '.' + ext;
        if (!fs.existsSync(filePathInImagesDir(filename))) {
          fs.writeFileSync(filePathInImagesDir(filename), buf);
        }
        it.imgBase64 = '/api/images/file/' + filename;
        migrated++;
      }
    }
    db.write();
    res.json({ ok: true, migrated });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.get('/file/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const filepath = path.join(IMAGES_DIR, filename);
  if (!fs.existsSync(filepath)) return res.status(404).end();
  const ext = path.extname(filename).toLowerCase();
  const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
  res.set('Content-Type', mimeMap[ext] || 'application/octet-stream');
  res.set('Cache-Control', 'public, max-age=31536000');
  const stat = fs.statSync(filepath);
  res.set('Content-Length', stat.size);
  fs.createReadStream(filepath).pipe(res);
});

router.get('/status', requireAuth, (req, res) => {
  try {
    const db = require('../lib/db');
    const data = db.read();
    const libTotal = (data.image_library || []).length;
    const libMigrated = (data.image_library || []).filter(i => i.data && !i.data.startsWith('data:')).length;
    const invMigrated = (data.inventory || []).filter(i => i.imgBase64 && !i.imgBase64.startsWith('data:')).length;
    res.json({ ok: true, imageLibrary: { total: libTotal, migrated: libMigrated }, inventory: { migrated: invMigrated } });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
