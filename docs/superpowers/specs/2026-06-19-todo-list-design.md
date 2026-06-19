# Todo List — Operations Task Management

## Overview

Add a lightweight operations task management section to the dashboard. Tasks are stored as a new `db.todos` collection and managed entirely inline — no modals.

## Data Model

```js
{
  id: "1712345678901",          // Date.now() string
  title: "Install projector",   // required
  done: false,                  // toggled by checkbox
  category: "Installation",     // Installation | Support | Admin | Client | Supply
  priority: "high",             // low | medium | high
  dueDate: "2026-06-25",       // ISO date or ""
  assignee: "Ahmed",           // free text
  notes: "",                   // free text, expandable
  created: "2026-06-19"        // _isoToday()
}
```

### Collection

- New `db.todos` array, initialized in `main.js:4` alongside existing collections.
- Max 200 items; when exceeded, trim oldest `done` items.
- Saved via `saveDB('todos')` after every mutation.
- Logged via `logActivity('todo', ...)` for add/delete.

## File Structure

- **New**: `public/js/modules/todos.js` — `renderTodoSection(container)` + all interaction handlers.
- **Modified**: `public/index.html` — add `<script src="js/modules/todos.js">` after dashboard.js.
- **Modified**: `public/js/modules/dashboard.js` — call `renderTodoSection()` between the invoices table and activities section.
- **Modified**: `public/js/main.js` — add `todos:[]` to default db, add `todos` to `initDB()` collections.

## Dashboard Layout

Card positioned between the Recent Invoices table and the Next/Recent activities section. Two-column split:

### Left column (~2/3) — Task list

**Header:** "Operations Tasks" + count badge + priority summary

**Quick-add bar** (collapsed by default, shown on "Add Task" click):
```
[ Title input       ] [Category ▼] [Priority ▼] [Due date] [+ Add]
```

**Grouped task list:**

Groups rendered in order:
1. **Overdue** — `dueDate` is past and `done === false`. Red left border, high visibility.
2. **Today** — `dueDate === today`. Amber accent.
3. **This Week** — `dueDate` within next 7 days. Blue accent.
4. **Later** — no due date or beyond 7 days. No accent.

Each group has a sticky header with count.

**Task row:**
```
[☐] Title text  [Category tag] [● Priority] [Jun 25] [👤 assignee] [✏️] [🗑]
```

- Checkbox toggles `done` on click (strikethrough title, move to bottom of group).
- Click title → inline input for editing.
- Click category/priority/due/assignee → inline select/input/date for editing.
- Save on blur or Enter, cancel on Escape.
- Delete icon removes with undo toast.

### Right column (~1/3) — Summary widget

```
[Summary]
Total: 12   Done: 5   Overdue: 3
[Category breakdown]
Installation: 4   Support: 3   ...
[Filter chips: All | Active | Done]
```

## Storage & Sync

- Uses existing `DbClient.loadAll()` / `saveDB()` pattern.
- Initialized in `main.js` default db object.
- Included in `initDB()` localStorage/API load list.
- Included in `exportAllData()` / `importData()` / `clearAllData()` in auth.js.

## Interactions

| Action | Trigger | Behavior |
|--------|---------|----------|
| Add | Click "+ Add" in quick-add bar | Validate title, create todo, `saveDB`, re-render section |
| Toggle done | Click checkbox | Flip `done`, `saveDB`, re-render (move to bottom of group) |
| Edit title | Click title text | Replace text with `<input>`, save on blur/Enter |
| Edit category | Click category tag | Replace with `<select>`, save on change |
| Edit priority | Click priority badge | Replace with `<select>`, save on change |
| Edit due date | Click due date | Replace with `<input type="date">`, save on change |
| Edit assignee | Click assignee | Replace with `<input>`, save on blur/Enter |
| Delete | Click trash icon | Remove from array, `saveDB`, toast with undo support |
| Expand notes | Click notes icon | Toggle inline `<textarea>` below row |

## Empty State

When no todos exist:
```
[Empty illustration / SVG]
No operations tasks yet
"Add your first task" button
```

## Categories & Colors

| Category | Color |
|----------|-------|
| Installation | Purple (#6a1b9a) |
| Support | Blue (#1565C0) |
| Admin | Green (#2E7D32) |
| Client | Orange (#e65100) |
| Supply | Teal (#00897B) |

## Edge Cases

- **No due date**: treated as "Later" group, never shows as overdue.
- **Overdue + done**: treated as done, shows in "Done" state, no overdue highlight.
- **Max 200 items**: when a new add would exceed 200, trim the oldest 10 `done` items (or oldest items if few done).
- **Empty title**: "+ Add" button disabled until title has at least 1 non-space char.
- **Rapid adds**: debounce save to 300ms to avoid write contention.

## Non-goals

- No separate "Todo" section in sidebar — dashboard-only.
- No modals for add/edit — all inline.
- No drag-to-reorder — sorting is by due-date grouping.
- No sharing/team features — single-user ERP context.
