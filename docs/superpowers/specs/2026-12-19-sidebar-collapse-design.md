# Design: Collapsible Sidebar (icon rail) — 2026-12-19

**Status:** approved by user 2026-12-19
**Scope:** frontend only — zero API, zero data changes.

## Problem

The sidebar is a fixed 260px rail on every screen. On smaller laptop
screens it eats space the tables and forms need. The user wants to
collapse it to gain room without losing one-tap navigation.

## Decisions (user-confirmed)

1. **Collapsed form:** icon-only rail (~64px) — labels hide, icons
   center, native `title` tooltips name each item. Not a full hide,
   not a two-stage collapse.
2. **Persistence:** the state is stored in
   `localStorage['optech_sidebar_collapsed']` (`'1'` = collapsed) and
   restored on load — per device/browser, surviving refresh and
   re-login.
3. **Toggle placement:** a chevron button (`‹` expanded / `›`
   collapsed) attached to the sidebar's outer edge, always visible,
   keyboard-focusable, with `aria-expanded`.
4. **Approach:** CSS-first (chosen over a JS rebuild and over a
   `font-size:0` trick) — see below.

## Approach

The whole layout already hangs on one custom property:

| Consumer | style.css line |
|---|---|
| `.sidebar { width: var(--sidebar-width) }` | 83 |
| `.main-content { margin-left / width }` | 189 / 192 |
| `.notif-panel { left: calc(var(--sidebar-width) + 8px) }` | 1059 |
| `body.rtl .main-content { margin-right }` | 2351 |

So collapsing is: `html.nav-collapsed { --sidebar-width: 64px }` and
every consumer follows. The only markup change is wrapping each nav
label in `<span class="nav-label">` so CSS can hide text while SVGs
(own width/height attributes) stay.

Rejected alternatives:
- **JS re-render from a nav array** — a large refactor of working
  markup for zero benefit here.
- **`font-size: 0` with no markup change** — smallest diff, but
  fragile: badges, the flag emoji, dropdown text and the mobile
  `!important` overrides interact badly with it.

## Mechanics

- **Early apply (no flash):** an inline `<script>` in `<head>` reads
  the localStorage key and adds `nav-collapsed` to
  `document.documentElement` before first paint.
- **Toggle:** `toggleSidebarNav()` in `public/js/main.js` — flips the
  class on `<html>`, writes localStorage, updates `aria-expanded` and
  the button's `title`. Wired via `onclick` on the chevron button
  inside `.sidebar`.
- **Transition:** ~0.2s on `.sidebar` width and `.main-content`
  margin, so the content reflows smoothly.
- **Desktop only:** every collapsed-state rule lives inside
  `@media (min-width: 769px)` (the mobile slide-in breakpoint is
  `max-width: 768px`). The mobile hamburger, `nav-open` transform and
  `#sidebar-overlay` behavior are untouched.

## Collapsed-state visuals (desktop, inside the min-width guard)

- **Logo:** image shrinks to ~36px; the `OPTECH` / `ERP System`
  text nodes hide.
- **Nav items:** `.nav-label` spans hide; icons center
  (`justify-content:center`, padding reset — the expanded-state
  hover shift `padding-left:24px` is neutralized). Each anchor keeps
  its `title` attribute as the tooltip and accessible name.
- **CRM dropdown:** `.nav-dropdown` is already `position:relative`
  (line 557) and opens via the `.open` class on
  `.nav-dropdown-content`. In the collapsed state the same class
  renders a **flyout to the right**:
  `position:absolute; left:100%; top:0; min-width:200px;
  background:#0a1e14; z-index:10001` — no JS changes.
- **User badge:** icon circle only; name/role divs hide.
- **Sidebar footer:** the bell / language / dark-mode / logout
  buttons shrink to icons — their text is wrapped in
  `<span class="nav-label">` too (the language flag emoji stays, it
  is inside a span that hides; the flag itself gets its own
  always-visible span). Unread badges (`#notif-badge`,
  `#wa-unread-badge`) stay visible.
- **Separators and the AI Agent item** (already icon-only styling)
  stay as-is.

## RTL

The app mirrors the sidebar under `body.rtl` (`right:0`, content
`margin-right`). Every collapsed-state rule is therefore written
twice: plain and `body.rtl`-qualified. The variable override itself
is direction-agnostic; the edge-anchored chevron and flyout flip side.

## Accessibility

- Chevron: real `<button>`, `aria-expanded`, `aria-label` /
  `title` localized (see i18n), visible focus ring.
- Tooltips: native `title` on each nav anchor — visible on hover for
  mouse users, and the accessible name for screen readers once the
  text is hidden.
- `Escape` already closes the CRM dropdown (existing behavior,
  unchanged).

## Print

`.sidebar` is already `no-print` — unaffected.

## Testing (TDD)

New `tests/sidebar-collapse.test.js` (source-regex style, matching
the repo's existing pattern), ~8 assertions:

1. `style.css` defines `html.nav-collapsed` (or `.nav-collapsed`)
   overriding `--sidebar-width` to `64px`.
2. That override is inside `@media (min-width: 769px)` — the
   collapsed rules never apply under the 768px mobile breakpoint.
3. `index.html` carries the early inline script referencing
   `optech_sidebar_collapsed`.
4. `main.js` defines `toggleSidebarNav` and persists the same key.
5. `index.html` wraps nav labels in `nav-label` spans (≥ 15 of them).
6. `style.css` contains a `body.rtl` collapsed-state rule.
7. i18n has Arabic for `Collapse sidebar` and `Expand sidebar`.
8. Cache-bust pins: `style.css` and `main.js` bumped in
   `index.html` and in every test that pins them (below).

## Cache-bust / pins

- `css/style.css?v=20261217a` → `20261219a` in `index.html` and in
  the 5 tests that pin it: `wa-labels.test.js:140`,
  `wa-desktop-ui.test.js:94`, `wa-message-actions.test.js:132`,
  `wa-inbox-ux.test.js:169`, `wa-inbox-layout.test.js:105`.
- `js/main.js?v=20261218g` → `20261219a` in `index.html` and in the
  4 tests that pin it: `wa-section-send.test.js:212`,
  `ai-ocr-fallback.test.js:107`, `wa-crm.test.js:182`,
  `ai-purchase-client.test.js:72`.

## Out of scope

- No API endpoints, no `data/` changes, no WooCommerce/Mobile
  changes, no reordering or renaming of nav items.
- No per-section memory (which section was open) — navigation state
  is unchanged.
