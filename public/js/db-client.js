/**
 * OPTECH DB Client v2
 * - Server mode  : reads/writes via /api/db (db.json on disk), requires auth token
 * - Local mode   : uses localStorage only (fallback when no server)
 */
const DbClient = (() => {
    const FETCH_TIMEOUT = 5000;

    // ── Token helpers ────────────────────────────────────────────────────
    function getToken()        { return sessionStorage.getItem('optech_token') || ''; }
    function setToken(t)       { sessionStorage.setItem('optech_token', t); }
    function clearToken()      { sessionStorage.removeItem('optech_token'); sessionStorage.removeItem('optech_user'); }
    function getCurrentUser()  { try { return JSON.parse(sessionStorage.getItem('optech_user') || 'null'); } catch { return null; } }
    function setCurrentUser(u) { sessionStorage.setItem('optech_user', JSON.stringify(u)); }

    // ── Mode detection ───────────────────────────────────────────────────
    const IS_SERVER = (location.protocol === 'http:' || location.protocol === 'https:');

    function headers(extra) {
        return { 'Content-Type': 'application/json', 'x-auth-token': getToken(), ...(extra||{}) };
    }

    function fetchWithTimeout(url, opts, ms) {
        const ctrl = new AbortController();
        const id = setTimeout(() => ctrl.abort(), ms || FETCH_TIMEOUT);
        return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(id));
    }

    // ── Auth ─────────────────────────────────────────────────────────────
    async function login(username, password) {
        if (!IS_SERVER) return { ok: false, error: 'No server — open via http://server-ip:3000' };
        try {
            const r = await fetchWithTimeout('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await r.json();
            if (data.ok) { setToken(data.token); setCurrentUser(data.user); }
            return data;
        } catch (e) { return { ok: false, error: 'Cannot reach server: ' + (e.name==='AbortError'?'Connection timed out':e.message) }; }
    }

    async function logout() {
        if (IS_SERVER && getToken()) {
            try { await fetchWithTimeout('/api/auth/logout', { method:'POST', headers: headers() }); } catch {}
        }
        clearToken();
    }

    async function ping() {
        if (!IS_SERVER) return false;
        try {
            const r = await fetchWithTimeout('/api/auth/ping', { cache: 'no-store', headers: headers() });
            if (r.status === 401) { if (getToken()) clearToken(); return false; }
            const d = await r.json();
            if (d.ok && d.user) setCurrentUser(d.user);
            return d.ok;
        } catch { return false; }
    }

    // ── Data ─────────────────────────────────────────────────────────────
    // Per-collection revision numbers for optimistic concurrency (see saveCollection).
    const revs = {};

    async function loadAll() {
        if (!IS_SERVER || !getToken()) return null;
        try {
            const r = await fetchWithTimeout('/api/db', { headers: headers(), cache: 'no-store' });
            if (r.status === 401) { clearToken(); return null; }
            if (!r.ok) return null;
            const payload = await r.json();
            if (payload && typeof payload._revs === 'object' && payload._revs) {
                Object.assign(revs, payload._revs);
            }
            if (payload) delete payload._revs;
            return payload;
        } catch { return null; }
    }

    /**
     * Save a whole collection. Sends the locally-known rev; on 409 (another
     * user saved first) reports the conflict instead of clobbering their data.
     * @returns {{ok:boolean, conflict?:boolean, serverRev?:number}}
     */
    async function saveCollection(collection, data) {
        try { _lss('optech_' + collection, JSON.stringify(data)); } catch {}
        if (!IS_SERVER || !getToken()) return { ok: true, localOnly: true };
        try {
            const q = revs[collection] !== undefined ? '?rev=' + encodeURIComponent(revs[collection]) : '';
            const r = await fetchWithTimeout('/api/db/' + collection + q, {
                method:  'POST',
                headers: headers(),
                body:    JSON.stringify(data)
            });
            const payload = await r.json().catch(() => ({}));
            if (r.status === 409) {
                if (payload.rev !== undefined) revs[collection] = payload.rev;
                console.warn('[DbClient] save conflict on ' + collection + ' (server rev ' + payload.rev + ')');
                return { ok: false, conflict: true, serverRev: payload.rev };
            }
            if (r.ok && payload.rev !== undefined) revs[collection] = payload.rev;
            return { ok: r.ok, ...payload };
        } catch (e) {
            console.warn('[DbClient] API save failed, localStorage-only:', e.message);
            return { ok: false, error: e.message };
        }
    }

    /* Fetch a single collection from GET /api/db/:col (bare array) and adopt
       the caller-supplied rev via setRev, so a subsequent saveDB() posts with
       the server's current rev instead of a stale one (409). */
    async function loadCollection(name) {
        const t = getToken();
        const r = await fetch('/api/db/' + encodeURIComponent(name), { headers: t ? { 'x-auth-token': t } : {} });
        if (r.status === 401) { clearToken(); return []; }
        if (!r.ok) return null;
        const data = await r.json();
        return Array.isArray(data) ? data : (data && data.items) || [];
    }

    /* The rev cache is the closure `revs` that loadAll()/saveCollection()
       already use — setRev writes THAT store (not sessionStorage), so the
       adopted rev is the one saveCollection sends as ?rev= and the next
       save cannot 409. */
    function getRev(name) { return revs[name]; }
    function setRev(name, rev) { revs[name] = Number(rev) || 0; }

    // ── Users (admin only) ───────────────────────────────────────────────
    async function getUsers() {
        if (!IS_SERVER) return [];
        try {
            const r = await fetchWithTimeout('/api/users', { headers: headers() });
            if (!r.ok) return [];
            return await r.json();
        } catch { return []; }
    }

    async function createUser(userData) {
        const r = await fetchWithTimeout('/api/users', {
            method: 'POST', headers: headers(), body: JSON.stringify(userData)
        });
        return await r.json();
    }

    async function updateUser(id, userData) {
        const r = await fetchWithTimeout('/api/users/' + id, {
            method: 'PUT', headers: headers(), body: JSON.stringify(userData)
        });
        return await r.json();
    }

    async function deleteUser(id) {
        const r = await fetchWithTimeout('/api/users/' + id, {
            method: 'DELETE', headers: headers()
        });
        return await r.json();
    }

    // ── Generic authenticated fetch ────────────────────────────────────────
    async function apiFetch(url, opts = {}) {
        if (!IS_SERVER || !getToken()) return { ok: false, error: 'Not authenticated' };
        try {
            const { headers: extraHeaders, timeout, ...fetchOpts } = opts;
            fetchOpts.method = (fetchOpts.method || 'GET').toUpperCase();
            fetchOpts.headers = headers(extraHeaders);
            const r = await fetchWithTimeout(url, fetchOpts, timeout || 30000);
            const data = await r.json().catch(() => ({ ok: false, error: 'Invalid JSON' }));
            return data;
        } catch (e) {
            return { ok: false, error: e.message };
        }
    }

    return {
        IS_SERVER,
        login, logout, ping,
        getToken, setToken, clearToken, getCurrentUser,
        loadAll, saveCollection, loadCollection,
        getRev, setRev,
        getUsers, createUser, updateUser, deleteUser,
        fetch: apiFetch
    };
})();
