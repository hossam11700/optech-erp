'use strict';
// Piece 3 — media parity with WhatsApp Web: a photo, voice note, video,
// sticker or document sent into a chat is downloaded on demand through
// the local engine, cached under data/wa_media and rendered inside the
// bubble (caption included) behind the signed /media/wa guard. Pins:
//  1. lib: messageRec captures a media ref (kind/pb/mime + the binary
//     fields base64 — JSON has no Buffers, a restart must not break the
//     ref); the jpegThumbnail base64 blob never enters the store; the
//     browser only ever receives the public shape (no ref, no mediaKey);
//     fetchMedia pulls the bytes once, caches the url and persists it.
//  2. routes: GET /api/wa-local/media behind requireAuth, jid+id
//     required, id charset locked, url signed with mediaAuth.
//  3. frontend: bubbles render img/audio/video/document with the
//     caption below; a missing url renders a pending tile carrying the
//     message id, the paint pulls each id once and patches the element
//     in place (no repaint → no scroll jump), failures toast once.
//  4. css + i18n: the tile styles and the Arabic failure string.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-local.js');
const routeSrc = read('server', 'routes', 'wa-local.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const i18n = read('public', 'js', 'i18n.js');

// esc as a marker so the VM tests can prove escaping without parsing HTML.
const escMark = (s) => '<E>' + String(s) + '</E>';

test('lib: a media ref is captured at arrival, thumbnails never stored', () => {
  const mediaOf = libSrc.slice(libSrc.indexOf('function mediaOf('), libSrc.indexOf('function addThreadMessage('));
  assert.match(mediaOf, /imageMessage[\s\S]*videoMessage[\s\S]*audioMessage[\s\S]*stickerMessage[\s\S]*documentMessage/,
    'all five media kinds recognised');
  assert.match(mediaOf, /'image'[\s\S]*'video'[\s\S]*'audio'[\s\S]*'sticker'[\s\S]*'document'/,
    'each maps to a display kind');
  assert.match(mediaOf, /mimetype/, 'the mime travels for the extension');
  assert.match(mediaOf, /fileName/, 'a document keeps its file name');
  assert.ok(!/jpegThumbnail/.test(mediaOf), 'the base64 thumbnail never enters the store');
  // JSON has no Buffers: the binary fields must be stored base64 or a
  // restart would hand plain objects to the decryptor.
  assert.match(mediaOf, /toString\('base64'\)/, 'binary fields stored base64');
  assert.match(mediaOf, /mediaKey[\s\S]*fileSha256[\s\S]*fileEncSha256/, 'exactly the fields the download needs');
  assert.ok(!/\/media\/wa\//.test(mediaOf), 'no local url exists before the bytes are pulled');

  const add = libSrc.slice(libSrc.indexOf('function addThreadMessage('), libSrc.indexOf('function messageRec('));
  assert.match(add, /media: mediaOf\(m\.message\)|if \(media\) rec\.media = media/, 'stored on the record');
  assert.match(add, /const text = extractText\(m\.message\)/, 'captions keep working as text');
});

test('lib: the browser gets the public shape — the ref stays server-side', () => {
  const pub = libSrc.slice(libSrc.indexOf('function publicMsg('), libSrc.indexOf('function getThread('));
  assert.match(pub, /kind[\s\S]*mime[\s\S]*url/, 'serves kind/mime/url');
  assert.ok(!/ref:/.test(pub), 'the raw ref (mediaKey/directPath) is never copied out');
  assert.ok(!/pb:/.test(pub), 'the protobuf field name stays server-side');
  // The stored url is a bare /media/wa/… path; production rejects it
  // unsigned, so every url leaving the server is signed on the way out.
  assert.match(pub, /mediaAuth\.signMediaUrl\(/, 'the url is signed on the way out');

  const getThread = libSrc.slice(libSrc.indexOf('function getThread('), libSrc.indexOf('async function fetchMedia('));
  assert.match(getThread, /publicMsg\(rec\)|\.map\(publicMsg\)/, 'thread reads go through the public shape');

  assert.match(libSrc, /ev\.msg = publicMsg\(rec\)/, 'the SSE chat event carries the public shape');

  const getChats = libSrc.slice(libSrc.indexOf('async function getChats('), libSrc.indexOf('async function getChatInfo('));
  assert.match(getChats, /preview: previewOf\(last\)/, 'the list serves a preview string');
  assert.ok(!/last,\s*\n/.test(getChats), 'the raw last record never leaves the server');
});

test('lib: fetchMedia pulls the bytes once, caches them, persists the url', () => {
  const fm = libSrc.slice(libSrc.indexOf('async function fetchMedia('), libSrc.indexOf('async function backfillNames('));
  assert.match(fm, /downloadMediaMessage\(/, 'uses the Baileys downloader');
  assert.match(fm, /extensionForMediaMessage\(/, 'extension derived from the protobuf');
  assert.match(fm, /reuploadRequest:\s*S\.sock\.updateMediaMessage/, 'expired links re-uploaded through the live socket');
  assert.match(fm, /if \(rec\.media\.url\) return rec\.media\.url/, 'a cached url is returned without a second pull');
  assert.match(fm, /Buffer\.from\([^)]*'base64'\)/, 'base64 fields revived right before the download');
  assert.match(fm, /data.*wa_media|wa_media/, 'bytes cached under data/wa_media');
  assert.match(fm, /rec\.media\.url = '\/media\/wa\//, 'the record remembers where it landed');
  assert.match(fm, /saveInbox\(\)/, 'and the url is persisted');
  assert.match(fm, /catch \(e\)[\s\S]*logger\.warn/, 'a failed pull logs, never throws');
  assert.match(fm, /!S\.sock/, 'no live socket → no download attempt');
  assert.match(fm, /unlink/, 'the encrypted temp file is cleaned up');
});

test('routes: GET /api/wa-local/media signs the url behind requireAuth', () => {
  assert.match(routeSrc, /router\.use\(requireAuth\)/, 'every route stays behind requireAuth');
  assert.match(routeSrc, /router\.get\('\/media'/, 'the route exists');
  const route = routeSrc.slice(routeSrc.indexOf("router.get('/media'"), routeSrc.indexOf("router.get('/media'") + 700);
  assert.match(route, /jid and id are required|'jid'[\s\S]*required/, 'jid and id are required');
  assert.match(route, /\[A-Za-z0-9_-\]\+/, 'the id is charset-locked before it touches the filesystem');
  assert.match(route, /mediaAuth\.signMediaUrl\(/, 'the url comes back signed for the /media/wa guard');
  assert.match(routeSrc, /require\('\.\.\/lib\/media-auth'\)|require\("\.\.\/lib\/media-auth"\)/, 'media-auth imported');
});

test('frontend: bubbles render media with the caption, pending tiles ask for it', () => {
  const html = waSrc.slice(waSrc.indexOf('function _waInboxMsgHtml('), waSrc.indexOf('function _waInboxMsgs('));
  const run = (m) => {
    const sb = { esc: escMark, __: (s) => s, _waInboxTime: () => '12:00', icon: () => '' };
    vm.runInNewContext(html, sb);
    return sb._waInboxMsgHtml(m);
  };

  // 1. A photo with a caption: the image, the escaped url, the caption
  //    as text, and no pending marker (the url is already known).
  const img = run({ id: 'M1', ts: 1, text: 'شوف الصورة', media: { kind: 'image', url: '/media/wa/M1.jpg?sig=a&b=1' } });
  assert.match(img, /<img/, 'renders an image');
  assert.match(img, /<E>\/media\/wa\/M1\.jpg\?sig=a&b=1<\/E>/, 'the url travels escaped');
  assert.match(img, /<E>شوف الصورة<\/E>/, 'the caption renders below as text');
  assert.ok(!/data-wa-media=/.test(img), 'nothing to fetch — the url is known');

  // 2. Voice note and video become players; a document becomes a chip
  //    with its file name (escaped).
  assert.match(run({ id: 'M2', ts: 2, media: { kind: 'audio', url: '/media/wa/M2.ogg' } }), /<audio[^>]*controls/, 'voice note plays inline');
  assert.match(run({ id: 'M3', ts: 3, media: { kind: 'video', url: '/media/wa/M3.mp4' } }), /<video[^>]*controls/, 'video plays inline');
  const doc = run({ id: 'M4', ts: 4, media: { kind: 'document', name: 'فاتورة "خاصة".pdf', url: '/media/wa/M4.pdf' } });
  assert.match(doc, /<a[\s\S]*target="_blank"/, 'document opens in a tab');
  assert.match(doc, /<E>فاتورة "خاصة"\.pdf<\/E>/, 'the file name is escaped');

  // 3. Media without a url yet: a pending tile carrying the message id
  //    so the paint can pull and patch it — no src, no broken image.
  const pend = run({ id: 'M5', ts: 5, media: { kind: 'image', url: '' } });
  assert.match(pend, /data-wa-media="<E>M5<\/E>"|data-wa-media="M5"/, 'the tile carries the message id');
  assert.ok(!/\ssrc=/.test(pend), 'no src until the bytes arrive');

  // 4. A sticker renders as an image too.
  assert.match(run({ id: 'M6', ts: 6, media: { kind: 'sticker', url: '/media/wa/M6.webp' } }), /<img/, 'sticker as image');

  // 5. A message without media keeps the old text/label bubble.
  const plain = run({ id: 'M7', ts: 7, text: 'أهلا' });
  assert.match(plain, /<E>أهلا<\/E>/, 'text messages unchanged');
  assert.match(run({ id: 'M8', ts: 8, label: '📷' }), /<E>📷<\/E>/, 'old media without a ref keeps its label');
});

test('frontend: paint pulls each id once, patches in place, one toast on failure', async () => {
  // ── _waMediaPatch: sets src/href on the tagged element, untagges it.
  const patchSrc = waSrc.slice(waSrc.indexOf('function _waMediaPatch('), waSrc.indexOf('async function _waMediaFetch('));
  {
    const els = {};
    const sb = {
      document: { querySelector: (sel) => { els.sel = sel; return els.el || null; } },
      esc: escMark
    };
    vm.runInNewContext(patchSrc, sb);
    els.el = { tagName: 'IMG', src: '', attrs: {}, classList: { removed: [], remove(c) { this.removed.push(c); } },
      removeAttribute(k) { this.attrs[k] = true; } };
    const ok = sb._waMediaPatch('M1', '/media/wa/M1.jpg?sig=x');
    assert.equal(ok, true, 'patched');
    assert.equal(els.sel, '[data-wa-media="M1"]', 'found by the message id');
    assert.equal(els.el.src, '/media/wa/M1.jpg?sig=x', 'src set in place — no repaint, no scroll jump');
    assert.equal(els.el.attrs['data-wa-media'], true, 'untagged so it is never fetched again');
    assert.ok(els.el.classList.removed.includes('wa-media-pending'), 'the placeholder styling drops');
    // An <a> chip gets href instead of src.
    els.el = { tagName: 'A', href: '', attrs: {}, classList: { remove() {} }, removeAttribute(k) { this.attrs[k] = true; } };
    sb._waMediaPatch('M4', '/media/wa/M4.pdf');
    assert.equal(els.el.href, '/media/wa/M4.pdf', 'document chips get href');
    // No element (scrolled away / other chat) → false, never throws.
    els.el = null;
    assert.equal(sb._waMediaPatch('NOPE', '/x'), false, 'missing element is a no-op');
  }

  // ── _waMediaFetch: success patches, failure toasts at most once per
  //    few seconds so five dead images do not bury the screen — AND
  //    releases the id for a later attempt. The Set is populated before
  //    the request (that is what stops repaint loops), and DbClient
  //    aborts at 30s while the server keeps downloading: three parallel
  //    photos timed out client-side, stayed in the Set, and rendered as
  //    blank tiles until a reload (found live on 2026-12-12).
  //    The contract is asserted behaviourally (how many requests go
  //    out), not by reading the Set: this slice declares its own
  //    `_waMediaAsked`, which shadows anything the sandbox passes in.
  const fetchSrc = waSrc.slice(waSrc.indexOf('async function _waMediaFetch('), waSrc.indexOf('// ── Business API panel'));
  {
    const calls = [];   // tiles patched in place
    const locals = [];  // actual requests — the retry contract
    const toasts = [];
    const timers = [];
    const sb = {
      _waLocal: async (p) => { locals.push(p); return sb.next; },
      next: { ok: true, url: '/media/wa/M1.jpg?sig=y' },
      _waMediaPatch: (id, url) => calls.push([id, url]),
      toast: (m, k) => toasts.push([m, k]),
      __: (s) => s,
      Date,
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); },
      document: { querySelector: () => (sb.tileGone ? null : { tagName: 'IMG' }) }
    };
    vm.runInNewContext(fetchSrc, sb);
    await (async () => {
      await sb._waMediaFetch('a@s.whatsapp.net', 'M1');
      assert.deepEqual(calls[0], ['M1', '/media/wa/M1.jpg?sig=y'], 'success patches the tile');
      assert.equal(locals.length, 1, 'and cost exactly one request');
      sb.next = { ok: false, error: 'not connected' };
      await sb._waMediaFetch('a@s.whatsapp.net', 'M2');
      await sb._waMediaFetch('a@s.whatsapp.net', 'M3');
      assert.equal(toasts.length, 1, 'two rapid failures still toast once');
      assert.match(toasts[0][0], /Could not load media/, 'the failure says what failed');
      assert.equal(timers.length, 2, 'each failure schedules a retry');
      assert.ok(timers.every(t => t.ms === 5000), 'gated by a 5s cooldown, not a hot loop');
      assert.equal(locals.length, 3, 'one request per attempt so far');

      // Tile still on screen → the id was released on failure, so the
      // retry asks AGAIN; the server has had 5s to finish downloading.
      sb.next = { ok: true, url: '/media/wa/M2.jpg?sig=z' };
      timers[0].fn();
      await new Promise((r) => setImmediate(r));
      assert.equal(locals.length, 4, 'the retry re-requests the same tile');
      assert.deepEqual(calls[calls.length - 1], ['M2', '/media/wa/M2.jpg?sig=z'], 'and patches it when the bytes arrive');

      // Tile gone (patched, scrolled away, other chat) → the retry
      // checks the DOM first and never asks for a dead tile.
      const before = locals.length;
      sb.tileGone = true;
      timers[1].fn();
      await new Promise((r) => setImmediate(r));
      assert.equal(locals.length, before, 'no fetch for a tile that is no longer on screen');
    })();
  }

  // ── _waInboxPaintMsgs: every pending tile in the fresh markup is
  //    asked for exactly once (the Set stops repeat repaints).
  const paintSrc = waSrc.slice(waSrc.indexOf('function _waInboxPaintMsgs('), waSrc.indexOf('function _waInboxPaintHead('));
  {
    const asked = [];
    const nodes = [
      { getAttribute: () => 'M1' }, { getAttribute: () => 'M2' }, { getAttribute: () => 'M1' }
    ];
    const el = {
      innerHTML: '', scrollTop: 0, scrollHeight: 10,
      querySelectorAll: (sel) => { el.sel = sel; return nodes; }
    };
    const sb = {
      document: { getElementById: (id) => (id === 'wa-inbox-msgs' ? el : null) },
      _waInbox: { jid: 'a@s.whatsapp.net', msgs: [] },
      _waMediaAsked: new Set(),
      _waMediaFetch: (jid, id) => asked.push([jid, id]),
      _waInboxMsgs: () => '<div>x</div>'
    };
    vm.runInNewContext(paintSrc, sb);
    sb._waInboxPaintMsgs();
    assert.equal(el.sel, '[data-wa-media]', 'looks for pending tiles');
    assert.deepEqual(asked, [
      ['a@s.whatsapp.net', 'M1'], ['a@s.whatsapp.net', 'M2']
    ], 'each id pulled once — the repeat is deduped');
  }
});

test('css + i18n: media tiles styled, the failure string translated', () => {
  const img = cssSrc.match(/\.wa-media-img\s*\{[^}]+\}/);
  assert.ok(img, '.wa-media-img exists in style.css');
  assert.match(img[0], /max-width:\s*100%/, 'never wider than the bubble');
  assert.match(img[0], /border-radius/, 'rounded like the bubble');
  const pend = cssSrc.match(/\.wa-media-img\.wa-media-pending\s*\{[^}]+\}/);
  assert.ok(pend, 'a pending tile has its own look');
  assert.match(cssSrc, /\.wa-media-audio/, 'voice notes styled');
  assert.match(cssSrc, /\.wa-media-doc/, 'document chips styled');
  assert.match(cssSrc, /\.wa-media-caption/, 'captions styled');

  assert.match(waSrc, /__\('Could not load media'\)/, 'the toast goes through __');
  assert.ok(i18n.includes('"Could not load media"'), 'i18n carries the failure string');
  assert.match(i18n, /"Could not load media":\s*"[^"]+"/, 'with an Arabic translation');
  assert.ok(i18n.includes('"Document"'), 'i18n carries the nameless-document fallback');
});
