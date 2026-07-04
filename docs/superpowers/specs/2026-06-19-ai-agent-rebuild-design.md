# AI Agent Rebuild — Design Spec

## Problem
AI Agent and AI Assistant return "AI not configured" because `AI_API_KEY` env var is not set. The only way to configure AI is through terminal env vars — no UI exists for this. Additionally, AI API calls have no timeout, and there's dead code in the server.

## Solution
Add an AI Settings UI in the Admin page that stores API key, endpoint, and model in `db.ai_config`. The server reads from DB at request time, falling back to env vars then defaults. This lets the user configure AI from the browser without server restarts.

## Data Model
New collection `ai_config` (object, not array):
```js
{ apiKey: 'sk-or-v1-...', endpoint: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' }
```
Stored in `db.ai_config`, persisted via `saveDB('ai_config')`. Added to all DB schemas (`main.js`, `app.js`, `server/lib/db.js`, `server/routes/data.js`).

## Server Changes

### Config priority (runtime, per-request)
1. If `db.ai_config.apiKey` is set → use it
2. Else if `AI_API_KEY` env var is set → use it
3. Else → "AI not configured"

Same priority for endpoint and model.

### New endpoint: `POST /api/ai/config`
- Auth required
- Accepts `{ apiKey, endpoint, model }`
- Saves to `db.ai_config`, writes DB
- Returns `{ ok: true }`
- **Security**: Only admins can access (checked via `req.user.role === 'admin'`)

### Enhanced endpoint: `GET /api/ai/config`
- Now returns full config: `{ configured, model, endpoint, hasKey (boolean, masked) }`

### Modified routes
- `server/routes/ai.js` — reads `db.ai_config` at request time (imports db module), adds 30s fetch timeout
- `server/routes/ai-agent.js` — same config-read + timeout pattern

### Dead code removed
- Remove `add_customers` and `add_leads` cases from `executeTool()` in `ai-agent.js`

## Client Changes

### Admin page (`auth.js`)
New "AI Settings" card in `renderAuth()`, below System Log:
- **API Key** — `<input type="password">` with show/hide toggle
- **Endpoint** — `<input>` with OpenRouter default
- **Model** — `<input>` with `openai/gpt-4o-mini` default
- **Save** button — calls `POST /api/ai/config`, shows toast
- **Test Connection** button — calls `POST /api/ai/complete` with a test prompt, shows pass/fail toast
- **Status indicator** — shows "✅ Configured" or "⚠️ Not configured" based on `GET /api/ai/config`

### Fix in `main.js`
- Line 894 `msgShort` reference: ensure `data.message` exists before using it (guard with `|| ''`)

## Error Handling
- 30s timeout on all AI API `fetch()` calls (both routes)
- Non-JSON AI responses handled gracefully (user sees error message, not silent failure)
- Save button disabled while saving, shows spinner
- Test button shows inline result (green check / red x)

## Files Changed
- `server/config.js` — no change (env fallback kept)
- `server/routes/ai.js` — add DB config read, 30s timeout
- `server/routes/ai-agent.js` — add DB config read, 30s timeout, remove dead code
- `public/js/main.js` — add `ai_config` to schema, fix msgShort
- `public/js/app.js` — add `ai_config` to schema (legacy)
- `public/js/modules/auth.js` — add AI Settings card UI
- `server/lib/db.js` — add `ai_config: {}` to EMPTY_DB
- `server.js` — add `ai_config` to inline schemas
- `server/routes/data.js` — add `ai_config` to COLLECTIONS
- `data/optech.json` — auto-populated (runtime)

## Test Plan
1. Open Admin page → see AI Settings card with "⚠️ Not configured"
2. Enter an OpenRouter API key → Save → "✅ Configured"
3. Click Test Connection → green check "Connection successful"
4. Open Dashboard → AI Agent floating icon → type a command → AI responds
5. Refresh page → config persists (key still shown as masked)
6. Clear key → Save → "⚠️ Not configured" → AI shows error
