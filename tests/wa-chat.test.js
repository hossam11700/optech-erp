'use strict';
// Chat UI — "talk to anyone, see their name and picture":
// the embedded engine now exposes a real WhatsApp Web-style inbox:
//  1. lib: in-memory thread store seeded by messaging-history.set
//     (chats + contacts + messages), incremental chats.*/contacts.*/
//     messages.* updates, name resolution (saved name > chat name >
//     push name > phone), avatar fetched once and cached as a data URL,
//     per-thread messages deduped by message id.
//  2. routes: GET /chats (list w/ name+avatar+preview), GET /thread (one
//     conversation), send accepts a raw jid, all behind requireAuth; a
//     `chat` SSE event pushes new messages to the open conversation.
//  3. frontend: two-pane inbox (list + thread + composer), every dynamic
//     value through esc(), no setInterval, SSE-driven updates.
//  4. lib: system customers seed the list (phone → jid, name resolved),
//     so a chat can be opened with anyone before any message exists.
//  5. lib: the store is mirrored to data/wa_baileys/inbox.json and
//     reloaded on boot — WhatsApp never re-seeds a known device.
//  6. i18n: Arabic copy for the inbox.
//  7. lib: a restart resumes the linked device on its own, and LID-keyed
//     chats resolve to the real name/number WhatsApp Web shows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const libSrc = read('server', 'lib', 'wa-local.js');
const routes = read('server', 'routes', 'wa-local.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const i18n = read('public', 'js', 'i18n.js');
const indexSrc = read('server', 'index.js');

test('lib: thread store — history seeds chats/contacts/messages, dedupe, name + avatar', () => {
  // History sync is the source of the chat list.
  assert.match(libSrc, /messaging-history\.set/, 'history sync must seed the store');
  assert.match(libSrc, /contacts\.(upsert|update)/, 'contact updates must be applied');
  assert.match(libSrc, /chats\.(upsert|update)/, 'chat updates must be applied');
  assert.match(libSrc, /profilePictureUrl/, 'avatars come from the socket');
  assert.match(libSrc, /data:/, 'avatars are cached as data URLs');
  // Name resolution is a pure function with an explicit priority.
  assert.match(libSrc, /function\s+pickName\s*\(/, 'name resolution must be a pure function');
  assert.match(libSrc, /module\.exports\s*=\s*\{[^}]*\bpickName\b/s, 'pickName must be exported for tests');
  // Threads keyed by jid, deduped by message id.
  assert.match(libSrc, /getChats\s*\(|function\s+getChats\s*\(/, 'chat list accessor');
  assert.match(libSrc, /getThread\s*\(|function\s+getThread\s*\(/, 'thread accessor');
  // The socket must be asked for full history so the inbox has content.
  assert.match(libSrc, /syncFullHistory/, 'request full history on connect');
});

test('routes: /chats + /thread behind auth, send accepts a jid, chat SSE event', () => {
  const idxAuth = routes.indexOf('router.use(requireAuth)');
  assert.ok(idxAuth > 0, 'auth gate must exist');
  for (const r of ["router.get('/chats'", "router.get('/thread'"]) {
    const i = routes.indexOf(r);
    assert.ok(i >= 0, 'route missing: ' + r);
    assert.ok(i > idxAuth, r + ' must sit behind requireAuth');
  }
  // send must accept a raw jid (thread target) as well as a bare phone.
  const sendIdx = routes.indexOf("router.post('/send'");
  assert.ok(sendIdx > idxAuth, '/send must sit behind requireAuth');
  const sendSlice = routes.slice(sendIdx, sendIdx + 900);
  assert.match(sendSlice, /\bjid\b/, '/send must accept a jid');
  // New messages are pushed as `chat` events on the existing stream.
  assert.match(routes, /sseSend\('chat'/, 'new messages must be pushed as chat events');
  assert.match(routes, /onChat/, 'the route must subscribe to chat events');
});

test('frontend: two-pane inbox — list, thread, composer, esc() on every dynamic value', () => {
  assert.ok(waSrc.includes("'/chats'"), 'module must call /chats');
  assert.ok(waSrc.includes("'/thread'"), 'module must call /thread');
  assert.ok(waSrc.includes("'/send'"), 'module must call /send');
  // No polling — chat events arrive on the SSE stream.
  assert.ok(!/\bsetInterval\s*\(/.test(waSrc), 'no polling — events push chats');
  assert.match(waSrc, /'chat'/, 'the stream consumer must handle chat events');
  // Dynamic values must be escaped (names, previews, message bodies).
  assert.match(waSrc, /esc\(/, 'dynamic values must go through esc()');
  for (const raw of ['${c.name', '${chat.name', '${m.text', '${msg.text', '${t.text']) {
    assert.ok(!waSrc.includes(raw), 'unescaped dynamic value: ' + raw);
  }
  // The WhatsApp Web fallback and launcher stay.
  assert.match(waSrc, /web\.whatsapp\.com/, 'the WhatsApp Web fallback must stay');
  assert.match(waSrc, /function\s+renderWhatsApp\s*\(/);
  // A thread WhatsApp still keys by a serial must still have a readable
  // title — never an empty line and never the raw LID.
  assert.match(waSrc, /Unknown contact/, 'unresolved chats fall back to a label');
});

test('lib: ERP customers seed the inbox — phone → jid, name shown, read-only', () => {
  // WhatsApp only pushes history to a *newly linked* device, so the list
  // is also fed by the customers already stored in the system: open a
  // chat with anyone and their name (and picture) is there from the start.
  assert.match(libSrc, /function\s+customerContacts\s*\(/, 'customers must become contacts');
  assert.ok(libSrc.includes("collection('customers')"), 'reads the customers collection');
  assert.match(
    libSrc,
    /module\.exports\s*=\s*\{[^}]*\bcustomerContacts\b/s,
    'customerContacts must be exported for tests'
  );
  // Phone → WhatsApp JID reuses the launcher's normalisation rule.
  assert.match(libSrc, /normalizePhone\s*\(/, 'phone normalisation is shared with the launcher');
  assert.match(libSrc, /@s\.whatsapp\.net/, 'a customer phone becomes a JID');
  // The list and an opened thread both resolve the customer name.
  const listSrc = libSrc.slice(libSrc.indexOf('function getChats'), libSrc.indexOf('function getChatInfo'));
  assert.match(listSrc, /customerContacts\(\)/, 'the chat list must merge customers');
  const infoSrc = libSrc.slice(libSrc.indexOf('function getChatInfo'), libSrc.indexOf('function getThread'));
  assert.match(infoSrc, /customerContacts\(\)/, 'an opened chat must resolve the customer name');
  // Read-only: the inbox never writes customer records.
  assert.ok(!/insert\(\s*'customers'/.test(libSrc), 'customers are never inserted from here');
  assert.ok(!/update\(\s*'customers'/.test(libSrc), 'customers are never updated from here');
});

test('lib: the inbox survives a restart — chats, contacts and threads mirrored to disk', () => {
  // WhatsApp only seeds a freshly linked device, so the store is the
  // only copy there is: mirror it next to the auth state and reload it.
  assert.match(libSrc, /inbox\.json/, 'the store has its own file under data/wa_baileys');
  assert.match(libSrc, /function\s+loadInbox\s*\(/, 'the store is reloaded on boot');
  assert.match(libSrc, /function\s+flushInbox\s*\(/, 'a synchronous flush exists for shutdown');
  assert.match(libSrc, /function\s+saveInbox\s*\(/, 'mutations schedule a save');
  assert.match(libSrc, /process\.on\('exit'/, 'pending writes are flushed on exit');
  assert.ok(libSrc.includes('flushInbox();'), 'stopping the engine flushes the store');
  // Every mutation path must schedule the save.
  const saves = (libSrc.match(/\bsaveInbox\(\);/g) || []).length;
  assert.ok(saves >= 3, 'all three mutators must schedule a save, found ' + saves);
  // Bursty (a full history sync) and unbounded growth are both refused.
  assert.match(libSrc, /SAVE_DEBOUNCE_MS/, 'writes are debounced, never per-message');
  assert.match(libSrc, /MAX_PERSIST_CHATS/, 'the persisted chat list is capped');
  assert.match(libSrc, /MAX_PERSIST_MSGS/, 'persisted threads are capped');
  // Read-only against the ERP database — invoices/customers never rewritten.
  assert.ok(!/optech\.json/.test(libSrc), 'the ERP database file is never touched');
});

test('lib: LID chats resolve to real names — contact id, lid map, ERP match', () => {
  // WhatsApp keys DM chats by an internal LID serial and contact records
  // by `id` (not `jid`). Dropping them is exactly why the synced list
  // rendered raw serials instead of the names WhatsApp Web shows.
  assert.match(libSrc, /c\.jid\s*\|\|\s*c\.id|c\.id\s*\|\|\s*c\.jid/, 'contacts arrive keyed by id');
  assert.match(libSrc, /lid-map/, 'the existing durable LID → phone map is reused');
  assert.match(libSrc, /function\s+phoneJidOf\s*\(/, 'a LID chat resolves to its phone jid');
  // History and live events both carry the mapping — ingest them so it grows.
  assert.match(libSrc, /lidPnMappings/, 'history LID mappings are ingested');
  assert.match(libSrc, /lid-mapping\.update/, 'live LID mappings are ingested');
  const listSrc = libSrc.slice(libSrc.indexOf('function getChats'), libSrc.indexOf('function getChatInfo'));
  assert.match(listSrc, /phoneJidOf\(/, 'the list resolves the phone behind a LID');
  assert.match(listSrc, /\bphone\b/, 'rows expose the phone for display');
  // A customer must not appear twice: dedupe against what is on screen,
  // including the LID row that resolves to the same number.
  assert.match(listSrc, /seen\.add/, 'the merge dedupes by jid and by resolved phone');
  // Contacts are looked up under either key form.
  assert.match(libSrc, /function\s+contactFor\s*\(/, 'contact lookup tolerates id/jid + LID/PN');
  // WhatsApp already knows the pairs (history stored them in Baileys'
  // own key store) — copy them into the durable map on connect.
  assert.match(libSrc, /function\s+hydrateLidMap\s*\(/, 'the mapping store is drained on connect');
  assert.match(libSrc, /getPNsForLIDs/, 'reads Baileys local LID store, no re-sync needed');
  assert.match(libSrc, /hydrateLidMap\(\)\.catch/, 'hydration runs after connecting, never blocking');
  // The list must not crowd out the customers you already have: real
  // chats first, then everyone in the system, all of them on screen.
  const cap = /const\s+MAX_CHATS\s*=\s*(\d+)/.exec(libSrc);
  assert.ok(cap, 'the list has an explicit cap');
  assert.ok(Number(cap[1]) >= 200, 'the cap fits chats + ERP customers, got ' + cap[1]);
  // A serial or a stub like "0@s.whatsapp.net" is never shown as a number.
  assert.match(libSrc, /function\s+displayPhone\s*\(/, 'numbers are formatted for humans');
  assert.match(libSrc, /raw\.length\s*>=\s*7/, 'stub jids are not rendered as phone numbers');
  // The number WhatsApp resolved for a chat is persisted with it, so the
  // list still shows names and numbers right after a restart — before
  // the live LID map has had a chance to hydrate.
  assert.match(libSrc, /phoneJidOf\(jid\) \|\| pnJid \|\| jid/, 'name resolution falls back to the stored pnJid');
  assert.match(listSrc, /displayPhone\(jid\) \|\| displayPhone\(chat\.pnJid\)/, 'the stored number is a fallback after restart');
});

test('lib: a re-link sends no contact list — names come from push names', () => {
  // WhatsApp hands a linked device its contact list only once. On a
  // re-link `messaging-history.set` carries chats and messages but
  // almost no contacts, so the only name most people ever have is the
  // display name attached to each message they sent.
  assert.match(libSrc, /m\.pushName/, 'the sender display name is read from every message');
  // It is stored as a contact so it survives a restart, and it must
  // never overwrite a name you saved yourself.
  assert.match(libSrc, /notify: c\.notify \|\| prev\.notify/, 'a push name never overwrites a saved name');
  assert.match(libSrc, /contacts: \[\.\.\.T\.contacts\.entries\(\)\]/, 'resolved contacts are persisted with the inbox');
});

test('lib: chats WhatsApp never named are filled in from older messages', () => {
  // A re-link hands back no contact list, so those conversations would
  // show "جهة اتصال" forever. Ask for the older messages in exactly the
  // chats that have neither a name nor a number — one at a time, the
  // way scrolling up in WhatsApp Web does — and take the display name
  // off the messages that come back.
  assert.match(libSrc, /function\s+backfillNames\s*\(/, 'the backfill exists');
  assert.match(libSrc, /fetchMessageHistory/, 'older messages are requested from WhatsApp');
  assert.match(libSrc, /if \(resolveName\(contactFor\(jid\), chat, jid\)\) continue;/, 'only chats with no name and no number are looked up');
  assert.match(libSrc, /setTimeout\(r, 1000\)/, 'requests are throttled, one chat at a time');
  assert.match(libSrc, /backfillNames\(\)\.catch/, 'it runs once after connecting, never blocking');
});

test('lib: a restart must not leave WhatsApp disconnected', () => {
  // The engine is only reachable through the module — if the server
  // boots and nobody presses Start, messages silently stop arriving.
  assert.match(libSrc, /function\s+autoStart\s*\(/, 'the engine can resume on boot');
  assert.match(libSrc, /creds\.json/, 'auto-start only when this device is already linked');
  assert.match(libSrc, /module\.exports\s*=\s*\{[^}]*\bautoStart\b/s, 'autoStart must be exported');
  assert.match(indexSrc, /wa-local['"]\)\.autoStart|autoStart\(\)/, 'index.js resumes it on boot');
});

test('sync: the stream reconnects itself — a dropped connection must not freeze the inbox', () => {
  // The stream is the only thing that moves the list. If it dies (server
  // restart, network blip) and nothing re-opens it, the inbox silently
  // stops updating while the user keeps staring at it.
  const i = waSrc.indexOf('async function waLocalStream');
  const j = waSrc.indexOf('async function waLocalStart');
  assert.ok(i >= 0 && j > i, 'the stream function must exist');
  const streamSrc = waSrc.slice(i, j);
  assert.match(streamSrc, /_waStreamTimer/, 'a retry must be scheduled when the stream ends');
  assert.match(streamSrc, /clearTimeout\(_waStreamTimer\)/, 'one stream at a time — a retry never doubles up');
  assert.match(streamSrc, /_waStreamRetry/, 'retries back off instead of hammering the server');
  assert.match(streamSrc, /30000/, 'the backoff is capped');
  assert.match(streamSrc, /401|403/, 'a rejected token is never retried in a loop');
  // The reconnect must not be a polling timer.
  assert.ok(!/\bsetInterval\s*\(/.test(streamSrc), 'reconnecting SSE is not polling');
});

test('sync: Stop really stops — a pending reconnect is cancelled', () => {
  // The close handler schedules `start()` a few seconds out. Without a
  // stored handle the Stop button is ignored: the engine comes back on
  // its own right after the user asked it to stay down.
  assert.match(libSrc, /reconnectTimer\s*=/, 'the scheduled reconnect is kept in a handle');
  assert.match(libSrc, /clearTimeout\(reconnectTimer\)/, 'stop() cancels the pending reconnect');
  assert.match(libSrc, /if \(S\.stopping\) return;/, 'the scheduled reconnect checks it was not stopped');
});

test('sync: a restart flushes the store — SIGTERM must not lose the last second', () => {
  // Writes are debounced by a second. `process.on('exit')` only runs for
  // process.exit() and a drained loop — a launchctl restart kills the
  // process with a signal, so the pending write has to be flushed first.
  assert.match(libSrc, /function\s+shutdown\s*\(/, 'a synchronous shutdown flush exists');
  assert.match(libSrc, /module\.exports\s*=\s*\{[^}]*\bshutdown\b/s, 'shutdown must be exported');
  assert.match(indexSrc, /SIGTERM/, 'the restart signal is handled');
  assert.match(indexSrc, /shutdown/, 'the handler flushes the store before dying');
});

test('sync: opening a chat never hangs on an uncached avatar', () => {
  // /thread waits for the picture before answering. The picture query
  // defaults to a 60s socket timeout and the download has none at all,
  // so one stalled CDN stalls the whole conversation.
  assert.match(libSrc, /profilePictureUrl\(jid, 'preview', [^)]+\)/, 'the picture query carries its own timeout');
  assert.match(libSrc, /AbortSignal\.timeout/, 'the picture download is bounded');
  // A transient failure must be retried soon — caching it for hours is
  // exactly the "pictures never show up" complaint.
  assert.match(libSrc, /AVATAR_ERR_TTL/, 'transient failures expire quickly, not with the picture TTL');
});

test("sync: a group member's push name belongs to them, not to the group", () => {
  // pushName is recorded against `remoteJid`. In a group that is the
  // group itself, so every member's display name would overwrite one
  // contact record — and could surface as the group's own name.
  assert.match(libSrc, /isGroupJid\(jid\) && m\.key\.participant/, 'the sender is the participant inside a group');
});

test('sync: an unreadable inbox is preserved, never overwritten', () => {
  // If inbox.json cannot be parsed the store loads empty, and the very
  // first save would replace the file with that empty snapshot — the
  // chat history would be gone for good.
  assert.match(libSrc, /\.corrupt/, 'an unreadable store is moved aside before any write');
});

test('sync: deleted and edited messages follow WhatsApp', () => {
  // WhatsApp revokes a message as `messages.update` with `message: null`
  // (the only such emit in Baileys), edits arrive as `editedMessage`, and
  // a delete-for-me comes as `messages.delete`. None of them were handled,
  // so the ERP kept showing messages that no longer exist.
  assert.match(libSrc, /messages\.delete/, 'delete-for-me is handled');
  assert.match(libSrc, /editedMessage/, 'an edit replaces the message text');
  assert.match(libSrc, /update\.message === null|upd\.message === null/, 'a revoked message is recognised');
  assert.match(libSrc, /function\s+removeMessage\s*\(/, 'removal is a function');
  assert.match(libSrc, /function\s+editMessage\s*\(/, 'an edit is a function');
  assert.match(libSrc, /module\.exports\s*=\s*\{[^}]*\bremoveMessage\b/s, 'removable for tests');
  // Both notify the open conversation, not just the list.
  assert.match(routes, /sseSend\('chat'/, 'the change still travels on the chat stream');
  const i = waSrc.indexOf('function _waInboxEvent');
  const evSrc = waSrc.slice(i, i + 4000);
  assert.match(evSrc, /d\.removed/, 'the open thread drops a deleted message');
  assert.match(evSrc, /d\.edit/, 'the open thread re-renders an edited message');
  const paintSrc = waSrc.slice(waSrc.indexOf('function _waInboxMsgHtml'), waSrc.indexOf('function _waInboxMsgs'));
  assert.match(paintSrc, /esc\(String\(m\.text/, 'an edited body is escaped when painted');
});

test('sync: the stream re-opens itself — behaviour, not just wiring', () => {
  // The regex pins above prove the retry exists. This runs the real
  // function in a sandbox to prove it actually reconnects: a stream that
  // ends schedules a retry, a second entry never doubles up, and a
  // rejected token stops the loop instead of hammering the server.
  const i = waSrc.indexOf('async function waLocalStream');
  const j = waSrc.indexOf('async function waLocalStart');
  const code = waSrc.slice(i, j);
  const scheduled = [];
  const cleared = [];
  let mode = 'ok';
  const sandbox = {
    _waLocalStreamOpen: false,
    _waStreamTimer: null,
    _waStreamRetry: 0,
    DbClient: { getToken: () => 'tok' },
    _waLocalEvent: () => {},
    TextDecoder: class { decode() { return ''; } },
    fetch: async () => (mode === 'ok'
      ? {
          ok: true, status: 200,
          headers: { get: () => 'text/event-stream' },
          body: { getReader: () => ({ read: async () => ({ done: true, value: undefined }) }) }
        }
      : { ok: false, status: 401, headers: { get: () => '' } }),
    setTimeout: (fn, ms) => { const h = { fn, ms }; scheduled.push(h); return h; },
    clearTimeout: (h) => { cleared.push(h); }
  };
  vm.runInNewContext(code, sandbox);

  return (async () => {
    await sandbox.waLocalStream();
    assert.equal(scheduled.length, 1, 'a dropped stream schedules a reconnect');
    assert.equal(scheduled[0].ms, 1000, 'the first retry waits a second');

    await sandbox.waLocalStream();
    assert.equal(cleared.length, 1, 'a pending retry is cancelled, not doubled');
    assert.equal(scheduled[1].ms, 2000, 'the retry backs off');

    mode = '401';
    await sandbox.waLocalStream();
    assert.equal(cleared.length, 2, 'the stale timer is cleared again');
    assert.equal(scheduled.length, 2, 'a rejected token is never retried');
    assert.equal(sandbox._waLocalStreamOpen, false, 'the stream flag is released on every path');
  })();
});

test('i18n: Arabic copy for the chat inbox', () => {
  const keys = [
    'Chats',
    'New chat',
    'Type a message',
    'No chats yet',
    'Open a chat with any number',
    'No messages in this chat yet',
    'Enter a phone number first',
    'Group',
    'Unknown contact'
  ];
  for (const k of keys) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n must carry key: ' + k);
  }
});
