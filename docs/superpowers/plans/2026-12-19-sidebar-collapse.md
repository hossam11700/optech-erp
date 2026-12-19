# Collapsible Sidebar (icon rail) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collapse the desktop sidebar to a 64px icon rail with one chevron click, remember the choice across refreshes, without touching mobile, RTL or print behavior.

**Architecture:** Frontend only. A single CSS custom property (`--sidebar-width`) already drives the sidebar width, the content margin and the floating notification panel — so collapsing is `html.nav-collapsed { --sidebar-width: 64px }` inside a desktop-only media guard. Nav labels get wrapped in `<span class="nav-label">` so CSS can hide text while SVG icons stay. A fixed chevron button calls `toggleSidebarNav()` in `main.js`, which flips the class on `<html>` and persists `localStorage['optech_sidebar_collapsed']`; an inline `<head>` script applies it before first paint.

**Tech Stack:** Vanilla CSS/JS, `localStorage`, native `title` tooltips, source-regex tests (node:test + node:assert/strict), i18n via `__()`.

**Spec:** `docs/superpowers/specs/2026-12-19-sidebar-collapse-design.md` (approved 2026-12-19, commit `07df729`)

## Global Constraints

- Test baseline before this work: **525/525 green** (`npm test`). Every task ends with the suite still green (except the planned red of this plan's own new file until its tasks land).
- Never `git add -A` / `git add .` — stage exact paths only. Never stage `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Never edit legacy unloaded `public/js/app.js` or print templates; WooCommerce untouched.
- Every git commit needs explicit user approval (ask at each commit step; may batch).
- Server restart (`launchctl kickstart -k gui/501/com.optech.erp`) needs explicit approval — required once in Task 5 before live testing.
- Data safety: no API changes, no `data/` changes, no `setInterval`, no server code touched at all.
- Every NEW user-visible English string added through `__()` needs an `_LANG_AR` entry in `public/js/i18n.js`. (Static strings that already exist in `index.html` — nav labels, "Dark Mode", "Logout" — are reused verbatim as `title` values and need no new keys.)
- Cache-bust pins must move together with their files: `style.css` → `20261219a`, `main.js` → `20261219a` (see Task 2 / Task 4 for the exact pin lists).
- Mobile breakpoint is `max-width: 768px` — the desktop guard is `@media (min-width: 769px)`. No collapsed-state rule may exist outside that guard.
- The two genuinely new strings are `Collapse sidebar` and `Expand sidebar`.

---

### Task 1: Failing test file

**Files:**
- Test: `tests/sidebar-collapse.test.js` (new)

**Interfaces:**
- Consumes: file contents of `public/css/style.css`, `public/index.html`, `public/js/main.js`, `public/js/i18n.js`.
- Produces: 8 tests that Tasks 2–4 turn green (width guard, chevron, early script, toggle, labels, RTL, i18n, pins).

- [ ] **Step 1: Write the failing tests**

Create `tests/sidebar-collapse.test.js`:

```js
'use strict';
// Collapsible sidebar (design 2026-12-19): desktop collapses to a
// 64px icon rail. The whole layout hangs on --sidebar-width, so the
// collapsed state only redefines that variable — inside a desktop
// guard, so the mobile slide-in (max-width: 768px) never sees it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const css = read('public', 'css', 'style.css');
const html = read('public', 'index.html');
const mainSrc = read('public', 'js', 'main.js');
const i18nSrc = read('public', 'js', 'i18n.js');

test('sidebar: the 64px override lives inside the desktop guard, no collapsed rules before it', () => {
  const guard = css.lastIndexOf('@media (min-width: 769px)');
  assert.ok(guard !== -1, 'the desktop guard exists');
  assert.match(css.slice(guard, guard + 1200), /--sidebar-width:\s*64px/, 'the width override follows the guard');
  assert.ok(css.indexOf('nav-collapsed') > guard, 'no collapsed-state rule exists outside the guard');
});

test('sidebar: the chevron button is in the markup, hidden by default, shown only in the guard', () => {
  assert.match(html, /id="sidebar-collapse-btn"/, 'the toggle button exists');
  assert.match(html, /onclick="toggleSidebarNav\(\)"/, 'it calls the toggle');
  assert.match(css, /\.sidebar-collapse-btn\s*\{[^}]*display:\s*none/, 'hidden by default (so mobile never sees it)');
  const guard = css.lastIndexOf('@media (min-width: 769px)');
  assert.match(css.slice(guard, guard + 400), /\.sidebar-collapse-btn\s*\{\s*display:\s*flex/, 'shown in the desktop guard');
});

test('sidebar: an inline head script restores the state before first paint', () => {
  assert.match(html, /localStorage\.getItem\('optech_sidebar_collapsed'\)/, 'reads the stored state');
  assert.match(html, /documentElement\.classList\.add\('nav-collapsed'\)/, 'applies the class to <html>');
});

test('sidebar: toggleSidebarNav flips the class and persists the choice', () => {
  assert.match(mainSrc, /function toggleSidebarNav\s*\(/, 'the toggle exists');
  assert.match(mainSrc, /classList\.toggle\('nav-collapsed'\)/, 'it toggles the html class');
  assert.match(mainSrc, /localStorage\.setItem\('optech_sidebar_collapsed'/, 'it persists to localStorage');
  assert.match(mainSrc, /aria-expanded/, 'it keeps aria-expanded in sync');
});

test('sidebar: every nav label is wrapped so CSS can hide it', () => {
  const spans = (html.match(/class="nav-label"/g) || []).length;
  assert.ok(spans >= 15, 'at least 15 nav-label spans, found ' + spans);
});

test('sidebar: RTL mirrors the chevron and the CRM flyout', () => {
  assert.match(css, /body\.rtl \.sidebar-collapse-btn\s*\{[^}]*right:\s*calc\(var\(--sidebar-width/, 'chevron flips in RTL');
  assert.match(css, /body\.rtl html\.nav-collapsed \.nav-dropdown-content\.open\s*\{[^}]*right:\s*100%/, 'flyout flips in RTL');
  assert.match(css, /body\.rtl html\.nav-collapsed \.nav-item:hover\s*\{[^}]*padding-right:\s*0/, 'hover shift is neutralized in RTL');
});

test('sidebar: the two new strings have Arabic', () => {
  assert.ok(i18nSrc.includes('"Collapse sidebar"'), 'missing Arabic for Collapse sidebar');
  assert.ok(i18nSrc.includes('"Expand sidebar"'), 'missing Arabic for Expand sidebar');
});

test('sidebar: style.css and main.js cache-bust pins moved to 20261219a', () => {
  assert.match(html, /css\/style\.css\?v=20261219a/, 'style.css pin bumped');
  assert.match(html, /js\/main\.js\?v=20261219a/, 'main.js pin bumped');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/sidebar-collapse.test.js 2>&1 | grep -E "^(not ok|# (pass|fail))"`
Expected: `# pass 0`, `# fail 8` (all red — nothing exists yet).

- [ ] **Step 3: No commit yet** — the file lands with Task 2's CSS (one logical unit: red test + first green slice). If you prefer, commit the red test alone first; either is acceptable.

---

### Task 2: CSS collapsed-state block + style.css pin bump

**Files:**
- Modify: `public/css/style.css` (append at end of file, after the last `@media (max-width: 768px)` block)
- Modify: `public/index.html:21` (`css/style.css?v=20261217a` → `20261219a`)
- Modify pins in: `tests/wa-labels.test.js:140`, `tests/wa-desktop-ui.test.js:94`, `tests/wa-message-actions.test.js:132`, `tests/wa-inbox-ux.test.js:169`, `tests/wa-inbox-layout.test.js:105` (all `20261217a` → `20261219a`, only on lines containing `style`)
- Test: `tests/sidebar-collapse.test.js` (the guard / chevron / RTL tests go green)

**Interfaces:**
- Consumes: `.sidebar` is `position:fixed` (line 82), `.nav-dropdown` is `position:relative` (line 557), CRM opens via `.nav-dropdown-content.open` (line 563), `.btn-secondary` is flex/centered (line 166), `body.rtl .nav-item:hover` shifts padding (line 2357).
- Produces: classes/selectors later tasks rely on — `html.nav-collapsed`, `.nav-label` (hidden when collapsed), `.sidebar-collapse-btn` (base `display:none`, `display:flex` in guard, `position:fixed; left: calc(var(--sidebar-width) - 12px)`), `body.rtl` variants.

- [ ] **Step 1: Append the CSS block**

Add exactly this at the very end of `public/css/style.css`:

```css

/* ─── COLLAPSIBLE SIDEBAR (icon rail) — desktop only ─── */
/* The chevron sits half-on the rail edge: left follows the variable,
   so it tracks the rail in both states. Hidden by default so the
   mobile slide-in never shows it (mobile = max-width 768px). */
.sidebar-collapse-btn {
    display: none;
    position: fixed;
    top: 50%;
    left: calc(var(--sidebar-width, 260px) - 12px);
    transform: translateY(-50%);
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid rgba(255,255,255,.25);
    background: #0a1e14;
    color: rgba(255,255,255,.85);
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    z-index: 10000;
    align-items: center;
    justify-content: center;
    padding: 0;
    transition: left .2s ease, right .2s ease, background .2s ease;
}
.sidebar-collapse-btn:hover { background: rgba(255,255,255,.15); color: #fff; }

@media (min-width: 769px) {
    .sidebar-collapse-btn { display: flex; }
    html.nav-collapsed { --sidebar-width: 64px; }
    .sidebar { transition: width .2s ease; }
    .main-content { transition: margin-left .2s ease, margin-right .2s ease; }

    /* logo + user badge: icon only */
    html.nav-collapsed .sidebar-logo { padding: 16px 8px; }
    html.nav-collapsed .sidebar-logo img { width: 36px !important; margin: 0 auto !important; }
    html.nav-collapsed .sidebar-logo h2,
    html.nav-collapsed .sidebar-logo p { display: none; }
    html.nav-collapsed #user-badge { justify-content: center; padding: 10px 4px; }
    html.nav-collapsed #user-badge > div:last-child { display: none; }

    /* nav: labels hide, icons center */
    html.nav-collapsed .nav-label { display: none; }
    html.nav-collapsed .nav-item { justify-content: center; padding: 12px 0; gap: 0; }
    html.nav-collapsed .nav-item:hover { padding-left: 0; }
    html.nav-collapsed .nav-separator { margin: 4px 12px; }

    /* CRM opens as a flyout to the right of the rail */
    html.nav-collapsed .nav-dropdown-content.open {
        position: absolute;
        left: 100%;
        top: 0;
        min-width: 210px;
        background: #0a1e14;
        box-shadow: 6px 0 18px rgba(0,0,0,.35);
        z-index: 10001;
        padding: 6px 0;
    }
    html.nav-collapsed .nav-subitem { padding: 10px 16px !important; white-space: nowrap; }

    /* footer buttons keep their icons, lose their text */
    html.nav-collapsed .sidebar-footer { padding: 10px 8px; gap: 8px; }

    /* RTL: chevron flips side, flyout opens left, hover shift dies */
    body.rtl .sidebar-collapse-btn { left: auto; right: calc(var(--sidebar-width, 260px) - 12px); }
    body.rtl html.nav-collapsed .nav-dropdown-content.open {
        left: auto;
        right: 100%;
        box-shadow: -6px 0 18px rgba(0,0,0,.35);
    }
    body.rtl html.nav-collapsed .nav-item:hover { padding-left: 0; padding-right: 0; }
}
```

Notes (why each rule is safe):
- `.sidebar { overflow-y: auto }` would clip a child sticking outside the rail — that is why the chevron is a `position:fixed` **sibling** of `.sidebar` in `index.html` (Task 3), not a child.
- `body.rtl html.nav-collapsed …` (specificity 0,4,1) beats `body.rtl .nav-item:hover` (0,3,1) at line 2357, and the block is last in the file anyway.
- The `.notif-panel` (`left: calc(var(--sidebar-width, 260px) + 8px)`, line 1059) follows the variable automatically — no rule needed.
- `prefers-reduced-motion` (line 2335) already kills our transitions for users who ask for it.

- [ ] **Step 2: Bump the style.css pin**

In `public/index.html` line 21: `href="css/style.css?v=20261217a"` → `href="css/style.css?v=20261219a"`.

Update the 5 test pins (only lines containing `style`, so the whatsapp pins are untouched):

```bash
cd /Users/hossa/Downloads/optech-erp
perl -pi -e 's/20261217a/20261219a/g if /style\.css/' tests/wa-labels.test.js tests/wa-desktop-ui.test.js tests/wa-message-actions.test.js tests/wa-inbox-ux.test.js tests/wa-inbox-layout.test.js
```

Verify no stale pin remains:

```bash
grep -rn "style..css..v=20261217a" tests/ public/ ; echo "exit=$?"
```
Expected: no matches (exit=1).

- [ ] **Step 3: Run the tests**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/sidebar-collapse.test.js 2>&1 | grep -E "^(not ok|# (pass|fail))"`
Expected: `# pass 2` (guard + RTL — both pure CSS), `# fail 6` (chevron markup, script, toggle, labels, i18n, pins — Tasks 3–4).

- [ ] **Step 4: Regression — the style.css pin consumers**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/wa-labels.test.js tests/wa-desktop-ui.test.js tests/wa-message-actions.test.js tests/wa-inbox-ux.test.js tests/wa-inbox-layout.test.js 2>&1 | grep -E "^# (pass|fail)"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit (ask user for approval first)**

```bash
git add public/css/style.css public/index.html tests/wa-labels.test.js tests/wa-desktop-ui.test.js tests/wa-message-actions.test.js tests/wa-inbox-ux.test.js tests/wa-inbox-layout.test.js tests/sidebar-collapse.test.js
git commit -m "feat: desktop icon-rail collapsed state for the sidebar (CSS)"
```

---

### Task 3: index.html markup — labels, chevron, early script

**Files:**
- Modify: `public/index.html`
  - after line 21 (the stylesheet link): the early `<head>` script
  - line 52→53 area: the chevron button, inserted **after** the closing `</div>` of `.sidebar-logo` and **before** the `<!-- Current user badge -->` comment
  - nav anchors lines 64–93: wrap labels + add `title`
  - footer buttons lines 100–102: wrap labels
- Test: `tests/sidebar-collapse.test.js` (early script + labels + chevron markup tests go green)

**Interfaces:**
- Consumes: `.nav-label` CSS from Task 2; `toggleSidebarNav()` from Task 4 (the button references it — harmless until Task 4 lands, the click just no-ops for one commit).
- Produces: `#sidebar-collapse-btn` (Task 4 updates its `aria-expanded`/`title`), ≥15 `<span class="nav-label">` elements, `localStorage` bootstrap script.

- [ ] **Step 1: Add the early script in `<head>`**

Immediately after line 21 (`<link rel="stylesheet" href="css/style.css?v=20261219a">`), add:

```html
    <script>try{if(localStorage.getItem('optech_sidebar_collapsed')==='1')document.documentElement.classList.add('nav-collapsed')}catch(e){}</script>
```

- [ ] **Step 2: Add the chevron button**

Between the `.sidebar-logo` closing `</div>` (line 52) and `<!-- Current user badge -->` (line 54), insert:

```html

        <button id="sidebar-collapse-btn" class="sidebar-collapse-btn no-print" onclick="toggleSidebarNav()" aria-expanded="true" aria-label="Collapse sidebar" title="Collapse sidebar">‹</button>
```

(`no-print` so print output stays clean like the rest of the sidebar; `aria-label`/`title` are updated by JS on every toggle.)

- [ ] **Step 3: Wrap the nav labels + add titles**

For each plain nav anchor below, make exactly two edits to that line:
(a) append ` title="X"` as the last attribute of the opening `<a …>` tag (right before its final `>`), and
(b) wrap the label text after `</svg>` in `<span class="nav-label">…</span>`.

| line | label X (title and span text are identical) |
|---|---|
| 64 | `Dashboard` |
| 66 | `Invoices` |
| 67 | `Cash Receipts` |
| 68 | `Quotations` |
| 69 | `Purchase Orders` |
| 70 | `أذون الصرف` |
| 71 | `Purchase Costs` |
| 82 | `Inventory` |
| 83 | `Suppliers` |
| 84 | `Customers` |
| 86 | `Images` |
| 87 | `WooCommerce` |
| 88 | `Odoo` |
| 90 | `Reports` |
| 93 | `Admin` |

Example — line 64 goes from:

```html
            <a href="javascript:void(0)" onclick="showSection('dashboard')"  class="nav-item active"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg> Dashboard</a>
```

to:

```html
            <a href="javascript:void(0)" onclick="showSection('dashboard')"  class="nav-item active" title="Dashboard"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg> <span class="nav-label">Dashboard</span></a>
```

- [ ] **Step 4: Wrap the three special anchors (full replacements)**

**Line 74 (CRM)** →:

```html
                <a href="javascript:void(0)" onclick="toggleCRMDropdown()"   class="nav-item" id="crm-nav-toggle" title="CRM"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> <span class="nav-label">CRM ▾</span></a>
```

**Line 89 (WhatsApp — the badge stays outside the span)** →:

```html
            <a href="javascript:void(0)" onclick="showSection('whatsapp')" class="nav-item" style="position:relative;" title="WhatsApp"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg> <span class="nav-label">WhatsApp</span><span id="wa-unread-badge" class="notif-badge" style="display:none;background:#128C7E;">0</span></a>
```

**Line 92 (AI Agent — inline style preserved)** →:

```html
            <a href="javascript:void(0)" onclick="showAIAgent()"             class="nav-item" style="background:rgba(156,39,176,.15);border:1px solid rgba(156,39,176,.3);margin-top:4px;" title="AI Agent"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2Q12 9 16 12Q12 15 12 22Q12 15 8 12Q12 9 12 2Z"/></svg> <span class="nav-label">AI Agent</span></a>
```

Do **not** touch the four `.nav-subitem` links (lines 76–79): they only ever appear inside the dropdown, which in collapsed mode is a flyout where text must stay visible.

- [ ] **Step 5: Wrap the footer button labels (full replacements)**

**Line 100 (language — flag stays visible)** →:

```html
            <button onclick="setLanguage(window._lang === 'ar' ? 'en' : 'ar')" id="lang-toggle" class="btn-secondary" title="Language"><span class="nav-flag">🇸🇦</span><span class="nav-label"> AR</span></button>
```

**Line 101 (dark mode)** → (add `title="Dark Mode"`, wrap text):

```html
            <button onclick="toggleDarkMode()" class="btn-secondary" title="Dark Mode"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span class="nav-label">Dark Mode</span></button>
```

**Line 102 (logout)** →:

```html
            <button onclick="doLogout()"        class="btn-secondary" style="background:rgba(198,40,40,.3);" title="Logout"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg><span class="nav-label">Logout</span></button>
```

The bell button (line 97) is already icon-only — no change.

- [ ] **Step 6: Run the tests**

Run: `cd /Users/hossa/Downloads/optech-erp && node --test tests/sidebar-collapse.test.js 2>&1 | grep -E "^(not ok|# (pass|fail))"`
Expected: `# pass 5` (guard, chevron, early script, labels, RTL, minus pins — pins need both bumps), `# fail 3` (toggle JS, i18n, pins — Task 4).

- [ ] **Step 7: Commit (ask user for approval first)**

```bash
git add public/index.html
git commit -m "feat: sidebar collapse markup — labels, chevron, early state restore"
```

---

### Task 4: toggleSidebarNav + i18n + main.js pin bump

**Files:**
- Modify: `public/js/main.js` (insert after `toggleCRMDropdown()` which ends at line 230)
- Modify: `public/js/i18n.js` (after the `"Dismissed": "متجاهَل",` entry added in the escalation work, ~line 68)
- Modify: `public/index.html:113` (`js/main.js?v=20261218g` → `20261219a`)
- Modify pins in: `tests/wa-section-send.test.js:212`, `tests/ai-ocr-fallback.test.js:107`, `tests/wa-crm.test.js:182`, `tests/ai-purchase-client.test.js:72` (all `20261218g` → `20261219a`, only on lines containing `main`)
- Test: `tests/sidebar-collapse.test.js` (last 2 tests go green)

**Interfaces:**
- Consumes: `#sidebar-collapse-btn` (Task 3), `html.nav-collapsed` CSS (Task 2), `__()` from `public/js/i18n.js`.
- Produces: global `toggleSidebarNav()` — no arguments, returns nothing; updates `aria-expanded`, `title`, `aria-label` on the button each call.

- [ ] **Step 1: Add the toggle function**

In `public/js/main.js`, immediately after `toggleCRMDropdown()` (lines 227–230), insert:

```js
function toggleSidebarNav() {
    const collapsed = document.documentElement.classList.toggle('nav-collapsed');
    try { localStorage.setItem('optech_sidebar_collapsed', collapsed ? '1' : '0'); } catch (e) {}
    const btn = document.getElementById('sidebar-collapse-btn');
    if (btn) {
        const label = collapsed ? __('Expand sidebar') : __('Collapse sidebar');
        btn.textContent = collapsed ? '›' : '‹';
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
}
```

- [ ] **Step 2: Add the Arabic entries**

In `public/js/i18n.js`, right after `"Dismissed": "متجاهَل",` add:

```js
    "Collapse sidebar": "طي السايدبار",
    "Expand sidebar": "توسيع السايدبار",
```

If `"Dismissed"` is not found (search first: `grep -n '"Dismissed"' public/js/i18n.js`), append both keys next to the existing `"Agent escalation"` entry instead — one key per line, comma-separated like its neighbors.

- [ ] **Step 3: Bump the main.js pin**

In `public/index.html` line 113: `js/main.js?v=20261218g` → `js/main.js?v=20261219a`.

Update the 4 test pins (only lines containing `main`):

```bash
cd /Users/hossa/Downloads/optech-erp
perl -pi -e 's/20261218g/20261219a/g if /main/' tests/wa-section-send.test.js tests/ai-ocr-fallback.test.js tests/wa-crm.test.js tests/ai-purchase-client.test.js
```

Verify no stale pin remains:

```bash
grep -rn "main..js..v=20261218g" tests/ public/ ; echo "exit=$?"
```
Expected: no matches (exit=1).

- [ ] **Step 4: Syntax checks + run the tests**

Run: `cd /Users/hossa/Downloads/optech-erp && node --check public/js/main.js && node --test tests/sidebar-collapse.test.js 2>&1 | grep -E "^(not ok|# (pass|fail))"`
Expected: `# pass 8`, `# fail 0`.

- [ ] **Step 5: Commit (ask user for approval first)**

```bash
git add public/js/main.js public/js/i18n.js public/index.html tests/wa-section-send.test.js tests/ai-ocr-fallback.test.js tests/wa-crm.test.js tests/ai-purchase-client.test.js tests/sidebar-collapse.test.js
git commit -m "feat: sidebar collapse toggle with persistence and RTL-aware chevron"
```

---

### Task 5: Full suite, restart, live verification

**Files:** none new — verification only (plus fixes if anything is red).

- [ ] **Step 1: Full suite**

Run: `cd /Users/hossa/Downloads/optech-erp && npm test > /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-sidebar.out 2>&1; echo "exit=$?"; grep -E "^# (tests|pass|fail)" /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-sidebar.out; grep -n "^not ok" /private/var/folders/kd/3hwmny_16_q_688tdxtsctfc0000gn/T/opencode/suite-sidebar.out | head`
Expected: `exit=0`, **533/533** (525 baseline + 8 new). If the suite hangs (defunct node children), kill and re-run.

- [ ] **Step 2: Ask the user for server restart approval, then restart**

```bash
launchctl kickstart -k gui/501/com.optech.erp && sleep 4 && curl -s -o /dev/null -w "health=%{http_code}\n" http://localhost:3000/
```
Expected: `health=200`. (Ask approval first — hard constraint.)

- [ ] **Step 3: Static live checks (curl — no browser needed)**

```bash
curl -s http://localhost:3000/ | grep -o 'style.css?v=[0-9]*[a-z]*\|main.js?v=[0-9]*[a-z]*' | sort -u
curl -s http://localhost:3000/css/style.css | grep -c 'nav-collapsed'
curl -s http://localhost:3000/ | grep -c 'sidebar-collapse-btn'
```
Expected: `style.css?v=20261219a` + `main.js?v=20261219a`; `nav-collapsed` count > 0; button count ≥ 2 (markup + nothing else).

- [ ] **Step 4: Visual check in the browser (if the blocking popup is gone)**

Browser tab on `http://localhost:3000/` (login `admin`/`1234` if the session dropped):
1. Reload — no flash of a wide sidebar for a previously-collapsed user (first visit is expanded by default).
2. Click the chevron — rail shrinks to 64px, labels vanish, content reflows smoothly, chevron flips to `›`.
3. Hover a nav icon — native tooltip shows the name.
4. Open CRM — flyout appears to the right of the rail with all four sub-items readable.
5. Footer: bell / 🇸🇦 / moon / logout icons only; unread badges still visible if any.
6. Refresh — stays collapsed. Click chevron again — expands and stays expanded.
7. Switch language to العربية — sidebar mirrors to the right, chevron flips to the left edge, flyout opens leftward, hover no longer shifts padding.
8. Narrow the window below 768px — mobile hamburger behavior identical to before (slide-in, no chevron visible).
9. Print preview (⌘P) — no sidebar, no chevron.

- [ ] **Step 5: Report and ask for commit/push approval if anything changed**

If Step 1–4 produced fixes, stage exact paths only and ask for commit approval. Ask separately for push approval.

---

## Self-Review (executed at write time)

1. **Spec coverage:** desktop-only guard ✓ (Task 2 block + test 1); 64px via the variable ✓; no-flash early script ✓ (Task 3 step 1 + test 3); chevron on the edge with aria-expanded + localized title ✓ (Tasks 2–4); persistence key `optech_sidebar_collapsed` ✓ (test 4 + Task 4); icon-only logo/user/footer ✓ (Task 2 CSS); nav labels hidden + centered icons + hover neutralized ✓; CRM flyout ✓; RTL written twice ✓ (test 6); mobile untouched — base `display:none` + everything inside min-width guard ✓ (tests 1–2); print `no-print` ✓ (Task 3 step 2); i18n keys ✓ (test 7); pins for both changed files ✓ (test 8 + Task 2/4 verification greps); tests `tests/sidebar-collapse.test.js` 8 tests ✓; zero API/data ✓ (Global Constraints).
2. **Placeholder scan:** every step carries full code or an exact mechanical rule with a complete example; commands have expected outputs; no TBD/TODO/"similar to".
3. **Type consistency:** `toggleSidebarNav()` spelled identically in the button `onclick` (Task 3), `main.js` (Task 4) and test 4; `nav-collapsed` class identical in head script, CSS and JS; `sidebar-collapse-btn` id/class identical across HTML/CSS/tests; pin value `20261219a` identical everywhere (both files); the spec's `20261217a→20261219a` / `20261218g→20261219a` lists match the task file lists exactly (5 + 4 tests).
