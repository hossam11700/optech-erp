# WhatsApp Learning Loop (Phase 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the agent learns from the owner's appointment decisions — an `OWNER DECISIONS` prompt block teaches rejections and booked facts, and a server guard inside `propose_appointment` mechanically blocks re-proposing an exact pending/rejected slot.

**Architecture:** two consumers of the existing `wa_appointments` collection (read-only — no schema change, no migration): a conditional `decisionsBlock()` system-prompt element in `server/lib/wa-ai.js`, and a duplicate check inside the existing `propose_appointment` case in `server/routes/ai-agent.js`. **No UI at all** — no `public/` file changes, no i18n, no CSS, therefore **no cache-pin bump** (assets stay `20261221a`).

**Tech Stack:** Express + `server/lib/db` (collection access), the `createWaAi({ db, waLocal, executeTool, complete })` factory with dependency injection for prompt tests (in-memory fake db, fake `complete` that captures messages — the `tests/wa-ai.test.js` pattern), `node:test` temp-server integration for the guard (`tests/helpers/server.js`).

## Global Constraints

- Tests baseline: **557** → expected **562** after this plan (5 new tests). TDD: write the failing test first, watch it fail, implement, watch it pass.
- **No cache-pin changes**: no `public/` file is touched; `20261221a` stays everywhere. A pin test already asserts this — it must keep passing untouched.
- No new user-visible strings → **no i18n changes**. Tool summaries and prompt text are English (model-facing); customer-facing text stays the Phase 3 Arabic templates.
- Commit style: `feat:` / `chore:` / `docs:` prefix, as in `git log`. Stage **exact paths only** — never `git add -A` or `git add .`.
- Never stage: `.claude/skills/*`, `.opencode/skills/*`, `.agents/`, `public/js/app.js.bak`, `public/print 2.zip`, root `index.html`/`login.html`/`Signature.png`/`optech_stamp.png`.
- Never edit legacy unloaded `public/js/app.js`, print templates, or WooCommerce.
- Never edit `data/optech.json` by hand. `data/wa_sessions`, `data/wa_media` untouched; `data/wa_baileys` never committed. Live smoke tests are **GET only**.
- Every commit, push and server restart needs explicit user approval (batching allowed).
- Live `wa_ai_config.mode` must remain `suggest`.
- Guard returns `ok:false` — **never throws** — so `autoReply` and `/api/wa-ai/apply` survive it.

---

## File Structure

| File | Action | Responsibility |
|---|---|---|
| `server/lib/wa-ai.js` | Modify (helper + system array) | `decisionsBlock()` + one conditional `OWNER DECISIONS` element |
| `server/routes/ai-agent.js` | Modify (one case) | exact-tuple duplicate guard inside `propose_appointment` |
| `tests/wa-appointments.test.js` | Modify (append) | 5 new tests: 2 prompt (factory harness), 3 guard (temp server + source) |
| `public/**` | *nothing* | no UI, no i18n, no CSS, no pins |

---

### Task 0: Commit the spec and this plan

**Files:**
- Create: `docs/superpowers/specs/2026-12-21-wa-learning-loop-design.md` (already written)
- Create: `docs/superpowers/plans/2026-12-21-wa-learning-loop.md` (this file)

- [ ] **Step 1: Stage exactly these two paths and commit** (ask the user for approval first)

```bash
git add docs/superpowers/specs/2026-12-21-wa-learning-loop-design.md docs/superpowers/plans/2026-12-21-wa-learning-loop.md
git commit -m "docs: design spec and implementation plan for WhatsApp learning loop"
```

Expected: commit created; working tree still shows unrelated pre-existing modifications (never staged).

---

### Task 1: `OWNER DECISIONS` prompt block

**Files:**
- Modify: `server/lib/wa-ai.js` — `decisionsBlock()` after `approvedBlock()` (line ~111), conditional element in `buildMessages` after the APPROVED ANSWERS line (line ~266)
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: `store.collection('wa_appointments')` (rows written by Phase 3: `status`, `kind`, `date`, `time`, `jid`, `customerName`, `phone`, `ownerNote`); the existing `.filter(Boolean)` system-array pattern in `buildMessages`.
- Produces: `decisionsBlock()` → `string` (empty when no decided rows); system prompt contains `OWNER DECISIONS (learned — never re-propose what the owner rejected; treat approved slots as booked facts):` only when at least one `approved`/`rejected` row exists. Test harness: local `fakeDb(extra)` + `makeAi(opts)` helpers (copies of the `tests/wa-ai.test.js` pattern) exposing `ai.suggestReply(jid)` with captured `prompts`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/wa-appointments.test.js`:

```js
// ── Phase 4: learning loop ─────────────────────────────────────
// The owner's approve/reject decisions on the agent's proposals feed
// back in two ways: an OWNER DECISIONS prompt block (this task) and a
// server guard against re-proposing (next task). Prompt tests use the
// createWaAi factory with an in-memory fake db — no server, no LLM.
function fakeDb(extra) {
  const cols = extra || {};
  return {
    collection: (name) => (cols[name] = cols[name] || []),
    insert: async (name, rec) => { (cols[name] = cols[name] || []).push(rec); return rec; },
    update: async (name, id, updates) => {
      const col = cols[name] || [];
      const idx = col.findIndex((r) => String(r.id) === String(id));
      if (idx === -1) return null;
      Object.assign(col[idx], updates, { id: col[idx].id });
      return col[idx];
    }
  };
}

function makeAi(opts) {
  const o = opts || {};
  const { createWaAi } = require(path.join(ROOT, 'server', 'lib', 'wa-ai.js'));
  const prompts = [];
  const db = fakeDb(o.dbCols || {});
  const ai = createWaAi({
    db,
    waLocal: {},
    executeTool: async () => ({ ok: true, summary: 'done' }),
    complete: async (messages) => {
      prompts.push(messages);
      return JSON.stringify({ reply: 'تمام يا فندم 🙏', action: null });
    }
  });
  return { ai, prompts, db };
}

const LEARN_JID = '20199887766@s.whatsapp.net';

test('prompt: OWNER DECISIONS block teaches rejections and booked slots', () => {
  assert.ok(waAiSrc.includes('decisionsBlock'), 'helper exists');
  assert.ok(waAiSrc.includes('OWNER DECISIONS (learned — never re-propose what the owner rejected; treat approved slots as booked facts)'), 'block header');
  assert.ok(waAiSrc.includes('const decisions = decisionsBlock();'), 'block is computed once');
  assert.ok(waAiSrc.includes("decisions ? 'OWNER DECISIONS"), 'element is conditional — absent when empty');
});

test('prompt: block appears only with decided rows (factory harness)', async () => {
  const sys = async (dbCols) => {
    const { ai, prompts } = makeAi({
      dbCols: Object.assign({ wa_ai_config: [{ mode: 'suggest', systemPrompt: 'notes' }] }, dbCols)
    });
    await ai.suggestReply(LEARN_JID);
    return prompts[0][0].content;
  };

  // no appointment rows at all → no block
  let s = await sys({});
  assert.ok(!s.includes('OWNER DECISIONS'), 'absent with no rows');

  // pending is NOT a decision → still absent
  s = await sys({ wa_appointments: [{ id: 1, status: 'pending', kind: 'demo', jid: LEARN_JID, date: '2027-01-10', time: '10:00' }] });
  assert.ok(!s.includes('OWNER DECISIONS'), 'absent with pending-only rows');

  // rejected → block with the raw kind, tuple and the owner's note
  s = await sys({ wa_appointments: [{ id: 2, status: 'rejected', kind: 'demo', jid: LEARN_JID, customerName: 'Ahmed', date: '2027-01-10', time: '10:00', ownerNote: 'الخم مش متاح' }] });
  assert.ok(s.includes('OWNER DECISIONS'), 'present with a rejected row');
  assert.ok(s.includes('- REJECTED demo 2027-01-10 10:00 — Ahmed — note: الخم مش متاح'), 'exact rejected line');

  // approved → booked fact wording
  s = await sys({ wa_appointments: [{ id: 3, status: 'approved', kind: 'visit', jid: LEARN_JID, phone: '20111222333', date: '2027-01-12', time: '11:00' }] });
  assert.ok(s.includes('- APPROVED visit 2027-01-12 11:00 — 20111222333 (already booked — state it as fact)'), 'exact approved line (phone fallback)');

  // rejected without a note → no note segment
  s = await sys({ wa_appointments: [{ id: 4, status: 'rejected', kind: 'pickup', jid: LEARN_JID, date: '2027-01-14', time: '09:00', ownerNote: '  ' }] });
  assert.ok(s.includes('- REJECTED pickup 2027-01-14 09:00'), 'line without note');
  assert.ok(!s.includes('note:'), 'empty note adds no segment');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 2 new tests FAIL (`decisionsBlock` not found / `OWNER DECISIONS` absent), 12 old tests still pass.

- [ ] **Step 3: Add `decisionsBlock()`**

In `server/lib/wa-ai.js`, insert immediately after `approvedBlock()` (right before the `// Owner-written quick replies` comment):

```js
  // Owner decisions on the agent's own proposals — the learning loop:
  // a rejection binds (never propose that slot again), an approval
  // becomes a booked fact the model may state. Empty when undecided.
  function decisionsBlock() {
    const col = store.collection('wa_appointments');
    const rows = (Array.isArray(col) ? col : [])
      .filter((a) => a && (a.status === 'approved' || a.status === 'rejected'))
      .slice(-20)
      .reverse();
    if (!rows.length) return '';
    return rows.map((a) => {
      const who = a.customerName || a.phone || a.jid || '';
      if (a.status === 'rejected') {
        const note = String(a.ownerNote || '').trim();
        return `- REJECTED ${a.kind} ${a.date} ${a.time} — ${who}` + (note ? ` — note: ${note}` : '');
      }
      return `- APPROVED ${a.kind} ${a.date} ${a.time} — ${who} (already booked — state it as fact)`;
    }).join('\n');
  }
```

- [ ] **Step 4: Add the conditional system element**

In `buildMessages`, change:

```js
      'APPROVED ANSWERS (owner-verified — the only trusted commercial source besides the data above):\n' + approvedBlock(),
      'QUICK REPLIES (owner-written — trusted; quote them when they fit the customer question):\n' + quickRepliesBlock(),
```

to:

```js
      'APPROVED ANSWERS (owner-verified — the only trusted commercial source besides the data above):\n' + approvedBlock(),
      decisions ? 'OWNER DECISIONS (learned — never re-propose what the owner rejected; treat approved slots as booked facts):\n' + decisions : '',
      'QUICK REPLIES (owner-written — trusted; quote them when they fit the customer question):\n' + quickRepliesBlock(),
```

and immediately **before** `const system = [` add:

```js
    const decisions = decisionsBlock();
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 14 tests pass (12 old + 2 new).

Also run the prompt-adjacent suites to prove nothing broke:

Run: `node --test --test-force-exit tests/wa-ai.test.js tests/wa-escalation.test.js tests/wa-quick-replies.test.js`
Expected: all pass (30 tests).

- [ ] **Step 6: Commit** (ask for approval)

```bash
git add server/lib/wa-ai.js tests/wa-appointments.test.js
git commit -m "feat: agent learns owner appointment decisions from the prompt"
```

---

### Task 2: Server guard — exact pending/rejected tuple

**Files:**
- Modify: `server/routes/ai-agent.js` — inside the `propose_appointment` case, after the validation `return` and before the `// The customer travels with the chat:` comment
- Test: `tests/wa-appointments.test.js` (append)

**Interfaces:**
- Consumes: `db.collection('wa_appointments')` rows (Phase 3 fields `jid/kind/date/time/status`); the existing `propose_appointment` case structure (`case 'propose_appointment': {` … ends before `case 'add_customer':`).
- Produces: `executeTool('propose_appointment', params, user)` returns `{ ok: false, summary }` when an exact `jid+kind+date+time` row exists with `status === 'pending'` (summary contains `already proposed and awaiting the owner decision`) or `status === 'rejected'` (summary contains `the owner rejected this exact slot`); `approved` matches pass through; **no row is inserted** on a blocked call.

- [ ] **Step 1: Write the failing tests**

Append to `tests/wa-appointments.test.js`:

```js
test('guard: exact pending/rejected tuple is blocked; a different tuple passes', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const apply = (params) => api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });
    const base = { jid: '20155667788@s.whatsapp.net', kind: 'demo', date: '2027-02-01', time: '10:00' };

    const first = await apply(base);
    assert.equal(first.data.ok, true, first.data.message);

    // exact pending duplicate → blocked with the awaiting-decision summary
    const dupPending = await apply(base);
    assert.equal(dupPending.data.ok, false, 'exact pending tuple is blocked');
    assert.ok(/already proposed and awaiting the owner decision/.test(dupPending.data.message), 'awaiting-decision wording');

    // different date, same chat → allowed (exact-match only)
    const other = await apply(Object.assign({}, base, { date: '2027-02-02' }));
    assert.equal(other.data.ok, true, other.data.message);

    // reject the first, then the exact tuple is blocked with the rejection summary
    const list0 = await api(srv.baseUrl, 'GET', '/api/wa-appointments', { token: tok });
    const row = list0.data.pending.find((r) => r.date === '2027-02-01');
    await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + row.id + '/reject', { token: tok, body: {} });
    const dupRejected = await apply(base);
    assert.equal(dupRejected.data.ok, false, 'exact rejected tuple is blocked');
    assert.ok(/the owner rejected this exact slot/.test(dupRejected.data.message), 'rejection wording');

    // no blocked call inserted a row: exactly the two allowed ones exist
    const data = await api(srv.baseUrl, 'GET', '/api/db', { token: tok });
    const rows = (data.data.wa_appointments || []).filter((r) => r.jid === base.jid);
    assert.equal(rows.length, 2, 'blocked proposals inserted nothing');
  } finally { await srv.stop(); }
});

test('guard: an approved exact tuple is allowed (prompt teaches it instead)', async () => {
  const srv = await startServer();
  try {
    const tok = (await login(srv, 'admin', '1234')).data.token;
    const params = { jid: '20144556677@s.whatsapp.net', kind: 'visit', date: '2027-02-05', time: '13:00' };
    const first = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });
    const id = first.data.data.id;
    await api(srv.baseUrl, 'POST', '/api/wa-appointments/' + id + '/approve', { token: tok, body: {} });

    const again = await api(srv.baseUrl, 'POST', '/api/wa-ai/apply', {
      token: tok, body: { tool: 'propose_appointment', params }
    });
    assert.equal(again.data.ok, true, 'approved rows do not trigger the guard');
  } finally { await srv.stop(); }
});

test('guard source: duplicate check is scoped to our case and pending||rejected', () => {
  const ours = agentSrc.slice(agentSrc.indexOf("case 'propose_appointment'"), agentSrc.indexOf("case 'add_customer'"));
  assert.ok(ours.length > 0, 'our switch case is found');
  assert.match(ours, /r\.jid === jid && r\.kind === kind && r\.date === date && r\.time === time/, 'exact tuple match');
  assert.match(ours, /r\.status === 'pending' \|\| r\.status === 'rejected'/, 'only pending and rejected bind');
  assert.match(ours, /dup\.status === 'pending'/, 'summary depends on which state matched');
  assert.ok(!/status === 'approved' \|\|/.test(ours), 'approved never triggers the guard');
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 3 new tests FAIL (duplicates currently succeed / guard absent), 14 old tests still pass.

- [ ] **Step 3: Add the guard**

In `server/routes/ai-agent.js`, inside `case 'propose_appointment':`, insert between the validation `return Promise.resolve({ ok: false, summary: 'propose_appointment needs jid, …' });` block and the `// The customer travels with the chat:` comment:

```js
      // Learning loop (Phase 4): the owner's decisions bind this tool.
      // An exact jid+kind+date+time that is still pending or was
      // rejected is blocked; approved rows are taught by the prompt
      // block instead and pass through.
      const dup = (db.collection('wa_appointments') || []).find((r) =>
        r && r.jid === jid && r.kind === kind && r.date === date && r.time === time &&
        (r.status === 'pending' || r.status === 'rejected'));
      if (dup) {
        return Promise.resolve({
          ok: false,
          summary: dup.status === 'pending'
            ? 'propose_appointment: this exact slot is already proposed and awaiting the owner decision — do not propose it again; tell the customer it is being confirmed.'
            : 'propose_appointment: the owner rejected this exact slot — propose a different date/time instead.'
        });
      }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test --test-force-exit tests/wa-appointments.test.js`
Expected: 17 tests pass (14 old + 3 new).

- [ ] **Step 5: Run the FULL suite**

Run: `npm test > /tmp/wa-learning-loop-suite.log 2>&1; echo exit=$?`
Expected: `exit=0`, **562** passing (557 baseline + 5 new). If a pin assertion fails, something under `public/` was touched — revert it (this plan must not change any pin).

- [ ] **Step 6: Commit** (ask for approval)

```bash
git add server/routes/ai-agent.js tests/wa-appointments.test.js
git commit -m "feat: guard blocks re-proposing pending or rejected slots"
```

---

## Post-plan verification (ask the user before any of it)

1. **Push**: `git push` (explicit approval).
2. **Server restart** (explicit approval): `launchctl kickstart -k gui/501/com.optech.erp`.
3. **Live read-only smoke (GET only)**: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/health` → `200`; login → `GET /api/wa-appointments` → `{"ok":true,…}`; `GET /api/wa-ai/config` → `mode=suggest` (must remain `suggest`); served `index.html` still shows `?v=20261221a` on all three assets (unchanged).
4. Never run approve/reject/PUT/DELETE/apply against production — those are writes.
