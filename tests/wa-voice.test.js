'use strict';
// Phase 1b (user request, 2026-12-13): SEND voice notes, not just
// receive them. The browser's MediaRecorder yields webm/opus (Chrome)
// or mp4 (Safari); WhatsApp renders a real voice-note bubble only for
// ogg/opus with ptt:true, so the server transcodes through ffmpeg
// (present at /opt/homebrew/bin/ffmpeg — and launchd's PATH does NOT
// include homebrew, which is why the default must prefer that path).
// Pins:
//  1. lib: _voiceToOgg passes ogg through untouched and really turns a
//     WAV into OggS with ffmpeg (functional test, not a source pin).
//  2. lib: sendVoice sends ptt:true with the ogg mimetype, caches the
//     file and persists its url, and is exported.
//  3. route: /send-voice behind requireWa, validates input, calls the lib.
//  4. frontend: mic button + MediaRecorder + upload + i18n + cache-bust.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-local.js');
const routeSrc = read('server', 'routes', 'wa-local.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

// A tiny valid PCM WAV (16-bit mono 8kHz) — ffmpeg can always read it.
function makeWav(seconds) {
  const rate = 8000;
  const samples = Math.floor(rate * seconds);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin(i / 8) * 8000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);      // PCM
  h.writeUInt16LE(1, 22);      // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

test('voice lib: ffmpeg transcodes a real WAV into OggS', async () => {
  // The override keeps any require-time side effects out of the live
  // session dir (the fix from wa-auth-dir.test.js).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-voice-test-'));
  process.env.WA_AUTH_DIR = path.join(tmp, 'wa_baileys');
  const waLocal = require(path.join(ROOT, 'server', 'lib', 'wa-local.js'));
  assert.equal(typeof waLocal._voiceToOgg, 'function', '_voiceToOgg is exported for testing');
  const out = await waLocal._voiceToOgg(makeWav(0.25), 'audio/wav');
  assert.equal(out.buf.slice(0, 4).toString('latin1'), 'OggS', 'the output really is an Ogg container');
  assert.equal(out.mime, 'audio/ogg; codecs=opus', 'WhatsApp voice-note mimetype');
  assert.ok(out.buf.length > 200, 'it contains real audio, not an empty stub');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('voice lib: ogg input is passed through with no transcode', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-voice-test-'));
  process.env.WA_AUTH_DIR = path.join(tmp, 'wa_baileys');
  const waLocal = require(path.join(ROOT, 'server', 'lib', 'wa-local.js'));
  const buf = Buffer.from('OggS-not-really-audio-but-passthrough');
  const out = await waLocal._voiceToOgg(buf, 'audio/ogg; codecs=opus');
  assert.ok(out.buf.equals(buf), 'ogg bytes are used as-is (no ffmpeg round-trip)');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('voice lib: sendVoice pins (ptt, mimetype, cache, export, ffmpeg path)', () => {
  const fn = libSrc.slice(libSrc.indexOf('async function sendVoice('), libSrc.indexOf('module.exports'));
  assert.ok(fn.length > 100, 'sendVoice exists');
  assert.match(fn, /ptt:\s*true/, 'ptt:true is what makes it a voice note, not a file');
  assert.match(fn, /mimetype:\s*conv\.mime/, 'the message carries the converted mimetype');
  const helper = libSrc.slice(libSrc.indexOf('async function _voiceToOgg('), libSrc.indexOf('async function sendVoice('));
  assert.match(helper, /audio\/ogg; codecs=opus/, 'the helper produces the ogg/opus mimetype');
  assert.match(fn, /_voiceToOgg\(/, 'it transcodes through the helper');
  assert.match(fn, /sent-/, 'the bytes are cached on disk like every other send');
  assert.match(fn, /rec\.media\.url = '\/media\/wa\/'/, '…and the url is persisted for the thread');
  assert.match(fn, /emitChat\(chatEvent\(/, 'the open thread updates live');
  assert.match(libSrc, /module\.exports\s*=\s*\{[^}]*\bsendVoice\b/s, 'sendVoice is exported');
  assert.match(libSrc, /_voiceToOgg\b[^}]*module\.exports|module\.exports[^}]*_voiceToOgg/s, '_voiceToOgg is exported too');
  // launchd runs with PATH=/usr/bin:/bin:/usr/sbin:/sbin, so a bare
  // "ffmpeg" would not be found on this machine.
  assert.match(libSrc, /FFMPEG_PATH/, 'the binary is env-overridable');
  assert.match(libSrc, /\/opt\/homebrew\/bin\/ffmpeg/, '…and prefers the homebrew path by default');
});

test('voice route: validation and the lib call', async () => {
  const send = routeSrc.slice(routeSrc.indexOf("router.post('/send-voice'"), routeSrc.indexOf("router.post('/send-voice'") + 2600);
  assert.match(send, /requireWa/, 'behind the same auth as /send');
  assert.match(send, /audio/, 'takes an audio payload');
  assert.match(send, /waLocal\.sendVoice\(/, 'delegates to the lib');
  assert.match(send, /waMessageId/, 'returns the id for the optimistic bubble');
  // Behaviour against a spawned server with a temp (empty) auth dir:
  // validation fires before any connection is needed.
  const { startServer, api, login } = require('./helpers/server');
  const srv = await startServer();
  try {
    const noAuth = await api(srv.baseUrl, 'POST', '/api/wa-local/send-voice', { body: {} });
    assert.equal(noAuth.status, 401, 'unauthenticated is rejected');
    const { data: loginData } = await login(srv, 'admin', '1234');
    const token = loginData.token;
    const missing = await api(srv.baseUrl, 'POST', '/api/wa-local/send-voice', { token, body: { to: '201121450646' } });
    assert.equal(missing.status, 400, 'no audio at all → 400');
    const bad = await api(srv.baseUrl, 'POST', '/api/wa-local/send-voice', { token, body: { to: '201121450646', audio: { data: '' } } });
    assert.equal(bad.status, 400, 'empty base64 → 400');
    const noTo = await api(srv.baseUrl, 'POST', '/api/wa-local/send-voice', { token, body: { audio: { data: 'QUJD' } } });
    assert.equal(noTo.status, 400, 'no recipient → 400');
  } finally { await srv.stop(); }
});

test('voice frontend: mic button, recorder, upload, i18n, cache-bust', () => {
  const form = waSrc.slice(waSrc.indexOf('function _waInboxThread('), waSrc.indexOf('function _waInboxHtml('));
  assert.match(form, /wa-voice-btn/, 'the composer has a mic button');
  assert.match(form, /waVoiceToggle\(\)/, '…wired to the recorder');
  const rec = waSrc.slice(waSrc.indexOf('async function waVoiceToggle('), waSrc.indexOf('// ── Business API panel'));
  assert.match(rec, /getUserMedia\(\{ audio: true \}\)/, 'asks for the microphone');
  assert.match(rec, /Promise\.race\(\[/, 'the mic request is raced with a timeout (embedded browsers hang it)');
  assert.match(rec, /new MediaRecorder\(/, 'records with MediaRecorder');
  assert.match(rec, /\/send-voice/, 'uploads to the voice route');
  assert.match(rec, /FileReader|btoa/, 'the blob becomes base64');
  assert.match(rec, /wa-voice-stop|waVoiceStop/, 'a stop/send control exists');
  assert.match(rec, /waVoiceCancel/, '…and a cancel that discards the take');
  for (const key of ['Record voice note', 'Send voice note', 'Cancel', 'Recording', 'Microphone permission denied']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261216a/, 'whatsapp.js cache-busted for the mic');
});
