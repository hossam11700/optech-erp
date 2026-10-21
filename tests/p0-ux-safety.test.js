'use strict';
/**
 * P0 UX-safety regression tests (docs/ux-audit-2026-10-07.md, Part 3).
 *
 * Guards the eight P0 items so they cannot silently rot:
 *   P0-1   <html dir> flips with the UI language (no LTR shell for Arabic)
 *   P0-1b  i18n dictionary has no duplicate keys; misses warn in devtools and
 *          fall back to the English source string instead of a raw key
 *   P0-2   openModalShell exposes role=dialog/aria-modal + focus is moved in
 *          and restored to the opener on close
 *   P0-2b  Escape closes the REAL overlay (#app-modal-overlay) through
 *          closeModalShell, topmost-first, never the dead class list
 *   P0-3   deleteRecord/deleteCustomer are two-step (armConfirm), no
 *          single-click destruction
 *   P0-4   toast() is a role=status live region with an action slot
 *   P0-5   the 500-entry activity cap never eats an undo snapshot; snapshots
 *          are mirrored outside the capped array
 *   P0-6   --z-* layer tokens exist and the shell/picker/float rules use them
 *
 * Static assertions read the shipped sources; behavioural ones run the actual
 * function bodies in a vm sandbox with minimal DOM stubs (same style as
 * print-guard.test.js).
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const I18N_SRC = read('public/js/i18n.js');
const MAIN_SRC = read('public/js/main.js');
const INDEX_SRC = read('public/index.html');
const CUSTOMERS_SRC = read('public/js/modules/customers.js');
const CSS_SRC = read('public/css/style.css');

// ── helpers ────────────────────────────────────────────────────────────────

/** Extract `function name(...){...}` by brace matching (no braces in strings
 *  inside the extracted bodies — true for every function under test here). */
function extractFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} not found`);
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error(`unbalanced braces while extracting ${name}`);
}

function sandbox(extra = {}) {
  const timers = [];
  const sb = {
    timers,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    console,
    ...extra
  };
  vm.createContext(sb);
  sb.window = sb; // browser semantics: window IS the global object
  return sb;
}

function run(sb, code) { return vm.runInContext(code, sb); }

// ── P0-1: direction follows the language ───────────────────────────────────

test('P0-1: setLanguage flips <html dir> and lang together', () => {
  assert.match(I18N_SRC, /document\.documentElement\.dir = lang === 'ar' \? 'rtl' : 'ltr'/);
  assert.match(I18N_SRC, /document\.documentElement\.lang = lang;/);
  assert.match(I18N_SRC, /document\.body\.classList\.toggle\('rtl', lang === 'ar'\)/);
});

test('P0-1: index.html applies the saved direction before first paint', () => {
  // Boot script in <head>, ahead of the stylesheet: an Arabic session must not
  // flash an LTR shell while js/i18n.js (end of body) is still loading.
  const head = INDEX_SRC.slice(0, INDEX_SRC.indexOf('</head>'));
  assert.match(head, /localStorage\.getItem\('optech_lang'\)/);
  assert.match(head, /document\.documentElement\.dir = \(l === 'ar'\) \? 'rtl' : 'ltr'/);
  assert.ok(head.indexOf('optech_lang') < INDEX_SRC.indexOf('css/style.css'),
    'direction bootstrap must precede the stylesheet link');
});

test('P0-1: setLanguage really flips dir/lang at runtime (executed)', () => {
  const applied = {};
  const doc = {
    documentElement: {},
    readyState: 'complete',
    body: { classList: { toggle(c, on) { applied.bodyClass = { c, on }; } } },
    addEventListener: () => {},
    getElementById: () => null
  };
  const sb = sandbox({
    localStorage: { getItem: () => 'en', setItem: () => {} },
    document: doc
  });
  run(sb, I18N_SRC);
  run(sb, "setLanguage('ar')");
  assert.equal(sb.window._lang, 'ar');
  assert.equal(doc.documentElement.dir, 'rtl');
  assert.equal(doc.documentElement.lang, 'ar');
  assert.deepEqual(applied.bodyClass, { c: 'rtl', on: true });
  run(sb, "setLanguage('en')");
  assert.equal(doc.documentElement.dir, 'ltr');
  assert.equal(doc.documentElement.lang, 'en');
});

// ── P0-1b: i18n hygiene ────────────────────────────────────────────────────

test('P0-1b: _LANG_AR has no duplicate keys', () => {
  const lines = I18N_SRC.split('\n');
  const start = lines.findIndex(l => l.includes('window._LANG_AR = {'));
  assert.ok(start >= 0, 'dictionary not found');
  let end = -1;
  for (let i = start + 1; i < lines.length; i++) if (/^\s*\};\s*$/.test(lines[i])) { end = i; break; }
  assert.ok(end > start, 'dictionary terminator not found');

  const entry = /^\s*("(?:[^"\\]|\\.)*")\s*:/;
  const seen = new Set();
  const dupes = [];
  for (let i = start + 1; i < end; i++) {
    const m = lines[i].match(entry);
    if (!m) continue;
    if (seen.has(m[1])) dupes.push(`${m[1]} (line ${i + 1})`);
    seen.add(m[1]);
  }
  assert.deepEqual(dupes, [], `duplicate keys win silently (last one): ${dupes.join(', ')}`);
  assert.ok(seen.size > 700, `expected a full dictionary, saw ${seen.size} keys`);
});

test('P0-1b: the dead "Content-Type" mistranslation entry is gone', () => {
  assert.ok(!/"Content-Type"\s*:/.test(I18N_SRC),
    'Content-Type is an HTTP header, not a UI string — it must not be a translation key');
});

test('P0-1b: missing translations warn once in devtools, English source fallback', () => {
  const warns = [];
  const sb = sandbox({
    localStorage: { getItem: () => 'ar', setItem: () => {} },
    console: { warn: (...a) => warns.push(a), error: console.error },
    document: {
      documentElement: {}, readyState: 'complete',
      body: { classList: { toggle() {} } },
      addEventListener: () => {}, getElementById: () => null
    }
  });
  run(sb, I18N_SRC);
  // known key → Arabic
  assert.equal(run(sb, "window.__('Dashboard')"), sb.window._LANG_AR['Dashboard']);
  assert.equal(run(sb, "window.__('Today')"), sb.window._LANG_AR['Today']);
  // unknown key → the English source string (never an internal id), warned once
  assert.equal(run(sb, "window.__('Totally Missing Key')"), 'Totally Missing Key');
  assert.equal(run(sb, "window.__('Totally Missing Key')"), 'Totally Missing Key');
  assert.equal(warns.length, 1, 'exactly one devtools warning per missing key');
  assert.match(String(warns[0][0]), /i18n/);
  // English mode must not warn at all
  warns.length = 0;
  run(sb, "setLanguage('en')");
  assert.equal(run(sb, "window.__('Another Missing Key')"), 'Another Missing Key');
  assert.equal(warns.length, 0);
});

// ── P0-2 / P0-2b: modal focus + Escape ─────────────────────────────────────

test('P0-2: modal shell is announced as a dialog', () => {
  assert.match(MAIN_SRC, /o\.setAttribute\('role','dialog'\)/);
  assert.match(MAIN_SRC, /o\.setAttribute\('aria-modal','true'\)/);
  assert.match(MAIN_SRC, /aria-labelledby/);
  assert.match(MAIN_SRC, /_modalOpener/);
  // focus in …
  assert.match(MAIN_SRC, /target\.focus\(/);
  // … and back out on close
  const close = extractFn(MAIN_SRC, 'closeModalShell');
  assert.match(close, /_modalOpener/);
  assert.match(close, /opener\.focus\(/);
  assert.match(close, /document\.body\.contains\(opener\)/);
  assert.match(MAIN_SRC, /function _trapTabInModal\(/, 'Tab must not escape behind the overlay');
});

test('P0-2b: Escape closes #app-modal-overlay via closeModalShell', () => {
  const esc = MAIN_SRC.indexOf("e.key === 'Escape'");
  assert.ok(esc > 0, 'Escape branch missing');
  assert.match(MAIN_SRC, /if\(_closeTopOverlay\(\)\) e\.preventDefault\(\)/);
  assert.match(MAIN_SRC, /getElementById\('app-modal-overlay'\)/);
  assert.match(extractFn(MAIN_SRC, '_closeTopOverlay'), /closeModalShell\(\)/);
  // the dead selector list (classes no element ever had) must be gone
  assert.ok(!/modal-shell-overlay/.test(MAIN_SRC), 'dead Escape selectors still present');
  assert.ok(!/\[onclick\*="close"\]/.test(MAIN_SRC), 'blind close-button click still present');
  // nested overlays close before the shell underneath them
  const order = ['crm-overlay', 'q-done-overlay', 'cost-overlay', 'inv-picker-overlay', 'ai-assistant-overlay']
    .map(id => MAIN_SRC.indexOf(`'#${id}'`));
  order.forEach((pos, i) => assert.ok(pos > 0, `#${['crm', 'q-done', 'cost', 'inv-picker', 'ai'][i]} not registered`));
  const shellPos = MAIN_SRC.indexOf("const shell = document.getElementById('app-modal-overlay')");
  assert.ok(shellPos > order[4], 'the shell must be checked AFTER the nested overlays');
});

// ── P0-3: safe two-step delete ─────────────────────────────────────────────

test('P0-3: destructive deletes are two-step', () => {
  const arm = extractFn(MAIN_SRC, 'armConfirm');
  assert.match(arm, /dataset\.armed/);
  assert.match(arm, /3000/);
  assert.match(MAIN_SRC, /async function deleteRecord\(collection,id,btn\)/);
  assert.match(MAIN_SRC, /armConfirm\(btn, async \(\) => \{/);
  // every call site passes the button element
  const calls = MAIN_SRC.match(/deleteRecord\('(?:invoices|quotations|receipts)'[^)]*\)/g) || [];
  assert.ok(calls.length >= 3, `expected 3 deleteRecord call sites, saw ${calls.length}`);
  calls.forEach(c => assert.match(c, /this\)/, `call site does not pass the button: ${c}`));
  // deleteCustomer joins the same path (two-step + undo toast)
  assert.match(CUSTOMERS_SRC, /deleteCustomer\(\$\{i\}, this\)/);
  assert.match(CUSTOMERS_SRC, /armConfirm\(btn/);
  assert.match(CUSTOMERS_SRC, /actionLabel:\s*__\('Undo'\)/);
});

test('P0-3: armConfirm arms on first press and runs on the second', () => {
  const mkBtn = html => ({
    dataset: {}, style: {}, innerHTML: html, _t: undefined,
    set textContent(v) { this._t = v; }, get textContent() { return this._t; }
  });

  // press 1 → armed + relabelled, action NOT run
  const btn = mkBtn('<b>Delete</b>');
  const sb = sandbox({ document: { body: { contains: () => true } }, __: k => k });
  run(sb, extractFn(MAIN_SRC, 'armConfirm'));
  sb.__btn = btn; sb.__ran = 0;
  run(sb, "armConfirm(__btn, () => { __ran++; }, {label:'Confirm?'})");
  assert.equal(btn.dataset.armed, '1');
  assert.equal(btn.textContent, 'Confirm?');
  assert.equal(sb.__ran, 0);

  // press 2 within the window → action runs, label restored
  run(sb, "armConfirm(__btn, () => { __ran++; }, {label:'Confirm?'})");
  assert.equal(sb.__ran, 1);
  assert.equal(btn.dataset.armed, undefined);
  assert.equal(btn.innerHTML, '<b>Delete</b>');

  // an armed button reverts after 3s untouched
  const btn2 = mkBtn('X');
  const sb2 = sandbox({ document: { body: { contains: () => true } }, __: k => k });
  run(sb2, extractFn(MAIN_SRC, 'armConfirm'));
  sb2.__btn = btn2;
  run(sb2, "armConfirm(__btn, () => {}, {label:'Confirm?'})");
  assert.equal(btn2.dataset.armed, '1');
  const revert = sb2.timers.find(t => t.ms === 3000);
  assert.ok(revert, '3s re-arm timer missing');
  revert.fn();
  assert.equal(btn2.dataset.armed, undefined);
  assert.equal(btn2.innerHTML, 'X');

  // no button element → immediate action (programmatic callers keep working)
  const sb3 = sandbox({ document: { body: { contains: () => true } }, __: k => k });
  run(sb3, extractFn(MAIN_SRC, 'armConfirm'));
  run(sb3, 'globalThis.__out = false; armConfirm(null, () => { globalThis.__out = true; });');
  assert.equal(sb3.__out, true);
});

// ── P0-4: toast action slot + role=status ──────────────────────────────────

test('P0-4: toast is a status live region with an action slot', () => {
  assert.match(MAIN_SRC, /function toast\(msg, opts\)/);
  const body = extractFn(MAIN_SRC, 'toast');
  assert.match(body, /setAttribute\('role', 'status'\)/);
  assert.match(body, /aria-live/);
  assert.match(body, /actionLabel/);
  assert.match(body, /onAction/);
  assert.match(body, /var\(--z-toast\)/, 'toast must use the z-index token');
  // legacy call sites keep working (string second argument)
  assert.match(body, /typeof opts === 'string'/, 'backwards compatibility for toast(msg, "error") dropped');
  const legacy = (MAIN_SRC.match(/toast\(/g) || []);
  assert.ok(legacy.length > 10, `expected many legacy toast call sites, saw ${legacy.length}`);
  // the delete flow is the first consumer
  assert.match(MAIN_SRC, /actionLabel:\s*__\('Undo'\),\s*onAction:\s*\(\)\s*=>\s*undoActivity\(act\.id\)/);
});

test('P0-4: toast renders the action button and fires it on click', () => {
  const appended = [];
  const doc = {
    createElement: () => {
      const el = {
        style: {}, listeners: {},
        setAttribute(k, v) { this[k] = v; },
        addEventListener(ev, fn) { this.listeners[ev] = fn; },
        appendChild(c) { (this.children = this.children || []).push(c); },
        remove() { this.removed = true; }
      };
      return el;
    },
    body: { appendChild: el => appended.push(el) },
    querySelectorAll: () => []
  };
  const sb = sandbox({ document: doc, __: k => k });
  run(sb, extractFn(MAIN_SRC, 'toast'));
  sb.__fired = 0;
  run(sb, "toast('deleted', {type:'info', actionLabel:'Undo', onAction:() => { __fired++; }, timeout:8000})");
  assert.equal(appended.length, 1);
  const el = appended[0];
  assert.equal(el.role, 'status');
  assert.equal(el['aria-live'], 'polite');
  const btn = (el.children || [])[0];
  assert.ok(btn, 'action button missing');
  assert.equal(btn.textContent, 'Undo');
  assert.ok(sb.timers.some(t => t.ms === 8000), 'custom timeout ignored');
  btn.listeners.click();
  assert.equal(sb.__fired, 1);
  assert.equal(el.style.opacity, '0', 'toast must dismiss after the action');
});

// ── P0-5: undo hardening ───────────────────────────────────────────────────

test('P0-5: activity cap evicts plain entries before snapshot-bearing ones', () => {
  const sb = sandbox({ _forgetUndo: () => {} });
  run(sb, 'var db = { activities: [] };');
  run(sb, extractFn(MAIN_SRC, '_capActivities'));
  // Newest first (log is unshifted): 40 recent snapshot rows, 480 older plain
  // rows = 520 entries.
  run(sb, `db.activities = [];
    for (let i = 0; i < 40; i++) db.activities.push({ id: 's' + i, undo: { action: 'delete' } });
    for (let i = 0; i < 480; i++) db.activities.push({ id: 'p' + i, undo: null });`);
  run(sb, '_capActivities()');
  assert.equal(run(sb, 'db.activities.length'), 500, 'cap must still hold at 500');
  assert.equal(run(sb, 'db.activities.filter(a => a.undo).length'), 40, 'every snapshot must survive the cap');
  // the 20 evicted rows are the OLDEST plain ones (tail), order preserved
  assert.equal(run(sb, 'db.activities[0].id'), 's0', 'newest entries come first');
  assert.equal(run(sb, 'db.activities[39].id'), 's39');
  assert.equal(run(sb, 'db.activities[40].id'), 'p0');
  assert.equal(run(sb, 'db.activities[499].id'), 'p459', 'oldest plain rows were evicted');
  // a log that is nothing but snapshots still gets capped (bounded growth)
  run(sb, `db.activities = []; for (let i = 0; i < 520; i++) db.activities.push({ id: 's' + i, undo: { action: 'delete' } });`);
  run(sb, '_capActivities()');
  assert.equal(run(sb, 'db.activities.length'), 500);
  assert.equal(run(sb, 'db.activities[0].id'), 's0', 'newest entries are kept');
  assert.equal(run(sb, 'db.activities[499].id'), 's499');
});

test('P0-5: logActivity caps through _capActivities, mirrors snapshots, returns the activity', () => {
  assert.match(MAIN_SRC, /_capActivities\(\);/);
  assert.ok(!/if\(db\.activities\.length > 500\) \{\s*\n\s*db\.activities = db\.activities\.slice\(0, 500\);/.test(MAIN_SRC),
    'the old blind slice is still there');
  assert.match(MAIN_SRC, /function _rememberUndo\(/);
  assert.match(MAIN_SRC, /function _lookupUndo\(/);
  assert.match(MAIN_SRC, /function _forgetUndo\(/);
  assert.match(MAIN_SRC, /localStorage\.setItem\(_UNDO_KEY/, 'snapshots must be persisted outside the capped array');
  const logBody = extractFn(MAIN_SRC, 'logActivity');
  assert.match(logBody, /_rememberUndo\(activity\.id, snapshot\)/);
  assert.match(logBody, /return activity;/, 'callers need the activity id for the undo toast');
  // undo reads the mirror as a fallback and clears it once applied
  const undo = extractFn(MAIN_SRC, 'undoActivity');
  assert.match(undo, /_lookupUndo\(act\)/);
  assert.match(undo, /_forgetUndo\(act\.id\)/);
});

test('P0-5: snapshot mirror is bounded and survives a reload', () => {
  const store = {};
  const sb = sandbox({ localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = v; }
  } });
  run(sb, extractFn(MAIN_SRC, '_readUndoMirror'));
  run(sb, extractFn(MAIN_SRC, '_rememberUndo'));
  run(sb, extractFn(MAIN_SRC, '_forgetUndo'));
  run(sb, extractFn(MAIN_SRC, '_lookupUndo'));
  run(sb, "const _UNDO_KEY = 'optech_undo', _UNDO_MAX = 50;");
  for (let i = 0; i < 60; i++) run(sb, `_rememberUndo('id${i}', { action: 'delete', data: '${i}' })`);
  const mirror = JSON.parse(store.optech_undo);
  assert.equal(Object.keys(mirror).length, 50, 'mirror must stay bounded');
  assert.ok(mirror.id59 && !mirror.id9, 'oldest snapshots are dropped first');
  // lookup falls back to the mirror when the activity entry was capped away
  assert.equal(run(sb, "_lookupUndo({ id: 'id59', undo: null })").data, '59');
  assert.equal(run(sb, "_lookupUndo({ id: 'id59', undo: { data: 'live' } })").data, 'live');
  run(sb, "_forgetUndo('id59')");
  assert.equal(run(sb, "_lookupUndo({ id: 'id59', undo: null })"), null);
});

// ── refresh map (found while live-verifying P0-4) ───────────────────────
// undoActivity()/setLanguage() call _refreshView(). Its switch used to lack
// customers/suppliers/reports/auth, so the `default` branch rendered the
// dashboard: a delete-undo or a language switch silently kicked the user out
// of the page they were on.

test('P0-4: _refreshView covers exactly the sections showSection can open', () => {
  const casesOf = fn => {
    const i = MAIN_SRC.indexOf(`function ${fn}(`);
    assert.ok(i > 0, `${fn} not found`);
    const j = MAIN_SRC.indexOf('\nfunction ', i + 10);
    const slice = MAIN_SRC.slice(i, j > 0 ? j : i + 4000);
    return new Set([...slice.matchAll(/case '([a-z-]+)':/g)].map(m => m[1]));
  };
  const nav = casesOf('showSection');
  const refresh = casesOf('_refreshView');
  const missing = [...nav].filter(s => !refresh.has(s));
  assert.deepEqual(missing, [], `_refreshView falls back to the dashboard for: ${missing.join(', ')}`);
  const extra = [...refresh].filter(s => !nav.has(s));
  assert.deepEqual(extra, [], `_refreshView renders unknown sections: ${extra.join(', ')}`);
  assert.ok(nav.size >= 15, `expected a full nav map, saw ${nav.size} sections`);
});

// ── P0-6: z-index token layer ──────────────────────────────────────────────

test('P0-6: documented z-index tokens exist and the shell/pickers use them', () => {
  const root = CSS_SRC.slice(0, CSS_SRC.indexOf('/* ─── DARK MODE'));
  for (const [token, value] of [
    ['--z-base', '1'], ['--z-sticky', '5000'], ['--z-modal', '9999'],
    ['--z-wizard', '12000'], ['--z-picker', '13000'], ['--z-float', '13500'],
    ['--z-toast', '99999']
  ]) {
    assert.match(root, new RegExp(`${token}:\\s*${value}\\b`), `${token}: ${value} missing from :root`);
  }
  // shell + wizard + pickers + floats + toast route through the tokens
  assert.match(CSS_SRC, /#app-modal-overlay \{ z-index: var\(--z-modal\)/);
  assert.match(CSS_SRC, /#app-modal-overlay:has\(\.inv-wiz-card\) \{\s*\n\s*z-index: var\(--z-wizard\) !important/);
  assert.match(CSS_SRC, /#inv-picker-overlay, #ai-assistant-overlay \{ z-index: var\(--z-picker\) !important/);
  assert.equal((CSS_SRC.match(/z-index: var\(--z-float\) !important/g) || []).length, 2, 'cost + q-done overlays');
  assert.match(MAIN_SRC, /z-index:var\(--z-modal\)/, 'modal shell inline style must use the token');
  assert.match(MAIN_SRC, /zIndex: 'var\(--z-toast\)'/, 'toast inline style must use the token');
  // no stray literal 13000/13500 left in CSS (JS sweep is P3)
  assert.ok(!/z-index:\s*13000/.test(CSS_SRC));
  assert.ok(!/z-index:\s*13500/.test(CSS_SRC));
});
