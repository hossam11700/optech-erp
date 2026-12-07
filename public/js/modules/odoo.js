// ═══════════════════════════════════════════
// ODOO WEBSITE INTEGRATION
// ═══════════════════════════════════════════

let _odooTab = 'settings';
/* The result of the last connection test. It lives here, not only in the
   DOM, because testOdooConnection() re-renders the settings tab — without
   this the green "Connected to Odoo as …" line was replaced by the generic
   "Configuration saved" text before the user could read it. */
let _odooConn = null;

async function odooFetch(method, path, body) {
    const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
    const opts = { method, headers: { 'x-auth-token': token } };
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch('/api/odoo' + path, opts);
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'Request failed');
    return d;
}

function renderOdoo(container) {
    container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h1>${icon('factory')} Odoo Integration</h1>
    </div>
    <div style="display:flex;gap:4px;background:var(--card-bg,white);border-radius:8px;padding:5px;width:fit-content;margin-bottom:18px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <button class="odoo-tab" data-tab="settings" onclick="switchOdooTab('settings')" style="${odooTabStyle('settings')}">${icon('gear')} Settings</button>
        <button class="odoo-tab" data-tab="products" onclick="switchOdooTab('products')" style="${odooTabStyle('products')}">${icon('package')} Products</button>
        <button class="odoo-tab" data-tab="website" onclick="switchOdooTab('website')" style="${odooTabStyle('website')}">${icon('clipboard')} ${__('Website Products')}</button>
        <button class="odoo-tab" data-tab="customers" onclick="switchOdooTab('customers')" style="${odooTabStyle('customers')}">${icon('users')} Customers</button>
        <button class="odoo-tab" data-tab="orders" onclick="switchOdooTab('orders')" style="${odooTabStyle('orders')}">${icon('clipboard')} Orders</button>
    </div>
    <div id="odoo-content"></div>`;
    switchOdooTab(_odooTab);
}

function odooTabStyle(t) {
    return _odooTab === t
        ? 'background:#1A4325;color:white;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:600;'
        : 'background:transparent;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:500;color:var(--text-muted,#6b8073);';
}

function switchOdooTab(t) {
    _odooTab = t;
    document.querySelectorAll('.odoo-tab').forEach(b => {
        const isActive = b.dataset.tab === t;
        b.style.background = isActive ? '#1A4325' : 'transparent';
        b.style.color = isActive ? 'white' : 'var(--text-muted,#6b8073)';
        b.style.fontWeight = isActive ? '600' : '500';
    });
    const el = document.getElementById('odoo-content');
    if (!el) return;
    if (t === 'settings') renderOdooSettings(el);
    else if (t === 'products') renderOdooProducts(el);
    else if (t === 'website') renderOdooWebsiteProducts(el);
    else if (t === 'customers') renderOdooCustomers(el);
    else if (t === 'orders') renderOdooOrders(el);
}

// ── Settings ──────────────────────────────

async function renderOdooSettings(el) {
    let cfg = { host: '', database: '', username: '', password: '', authMode: 'auto' };
    try { const d = await odooFetch('GET', '/config'); cfg = Object.assign(cfg, d.config || {}); } catch {}
    const mode = ['auto', 'key', 'password'].includes(cfg.authMode) ? cfg.authMode : 'auto';
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:600px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin-bottom:20px;display:flex;align-items:center;gap:8px;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg> Odoo API Settings</h3>
        <p style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;">Odoo 19: paste an <strong>API key</strong> (Preferences → Account Security → New API Key) — it is sent as a bearer token to the JSON-2 API, no login attempt and no lock-out. Older Odoo (≤ 18): use the account password.</p>
        <div style="display:flex;flex-direction:column;gap:14px;">
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Odoo Host URL</label>
            <input id="odoo-host" type="text" value="${escapeHtml(cfg.host)}" placeholder="https://my.odoo.com" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Database</label>
            <input id="odoo-db" type="text" value="${escapeHtml(cfg.database)}" placeholder="database_name" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Username / Email</label>
            <input id="odoo-user" type="text" value="${escapeHtml(cfg.username)}" placeholder="admin@example.com" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">API Key / Password</label>
            <input id="odoo-pass" type="password" value="${escapeHtml(cfg.password || '')}" placeholder="••••••••" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Authentication</label>
            <select id="odoo-auth-mode" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);">
                <option value="auto"${mode === 'auto' ? ' selected' : ''}>Auto — detect API key (recommended)</option>
                <option value="key"${mode === 'key' ? ' selected' : ''}>API key — Odoo 19+ JSON-2</option>
                <option value="password"${mode === 'password' ? ' selected' : ''}>Password — Odoo ≤ 18 session login</option>
            </select></div>
            <div style="display:flex;gap:10px;margin-top:6px;">
                <button onclick="saveOdooConfig()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Save</button>
                <button onclick="testOdooConnection()" style="background:#1565C0;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg> Test Connection</button>
            </div>
            <div id="odoo-conn-status" style="margin-top:6px;"></div>
        </div>
    </div>
    <div id="odoo-key-card" style="margin-top:16px;max-width:600px;"></div>`;
    if (_odooConn) {
        document.getElementById('odoo-conn-status').innerHTML = '<span style="color:' + (_odooConn.ok ? '#2E7D32' : '#c62828') + ';font-size:13px;">' + icon(_odooConn.ok ? 'check' : 'cross') + ' ' + escapeHtml(_odooConn.msg) + '</span>';
    } else if (cfg.host && cfg.username) {
        document.getElementById('odoo-conn-status').innerHTML = '<span style="color:#2E7D32;font-size:13px;">' + icon('check') + ' Configuration saved</span>';
    }
    renderOdooKeyCard();
}

/* ── API key lifecycle card ────────────────────────────────────────────────
   Odoo API keys expire. This card shows whether the key the ERP uses still
   works, when it expires, and offers a one-click replacement (a new key that
   never expires). The server also rotates it on its own before it expires. */
function _odooKeyBadge(st) {
    if (st.status === 'never') return { color: '#2E7D32', bg: '#E8F5E9', text: __('Never expires') };
    if (st.status === 'expiring') return { color: '#e65100', bg: '#FFF3E0', text: __('Expires in {days} days').replace('{days}', (st.active && st.active.daysLeft != null) ? st.active.daysLeft : '?') };
    if (st.status === 'expired') return { color: '#c62828', bg: '#FFEBEE', text: __('Expired') };
    if (st.status === 'ok') return { color: '#2E7D32', bg: '#E8F5E9', text: __('Active') };
    return { color: '#616161', bg: '#EEEEEE', text: __('Expiry unknown') };
}

async function renderOdooKeyCard() {
    const card = document.getElementById('odoo-key-card');
    if (!card) return;
    card.innerHTML = '<div style="background:var(--card-bg,white);border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);font-size:13px;color:var(--text-muted,#888);">' + __('Loading API key status…') + '</div>';
    try {
        const d = await odooFetch('GET', '/key/status');
        const badge = _odooKeyBadge(d);
        const a = d.active || {};
        const rows = [];
        if (d.authMode === 'password') {
            rows.push('<div style="margin-top:10px;font-size:12px;">' + __('This Odoo uses the legacy password login — there is no API key to expire.') + '</div>');
        } else {
            rows.push('<div style="margin-top:10px;display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-muted,#666);">');
            rows.push('<div><strong>' + __('Key:') + '</strong> ' + escapeHtml(a.name || 'ERP') + ' &nbsp;·&nbsp; <strong>' + __('Created:') + '</strong> ' + escapeHtml((a.created || '—').slice(0, 10)) + '</div>');
            if (a.expires) rows.push('<div><strong>' + __('Expires:') + '</strong> ' + escapeHtml(a.expires.slice(0, 16)) + '</div>');
            if (d.rotatedAt) rows.push('<div><strong>' + __('Last rotation:') + '</strong> ' + escapeHtml(d.rotatedAt.slice(0, 19).replace('T', ' ')) + '</div>');
            rows.push('</div>');
        }
        if (d.status === 'expiring') {
            rows.push('<div style="margin-top:10px;padding:8px 10px;border-radius:6px;background:#FFF3E0;color:#e65100;font-size:12px;">' + __('This key expires soon — it will be rotated automatically, or rotate it now.') + '</div>');
        }
        if (d.status === 'expired') {
            /* Odoo can only mint a successor from a WORKING key, so an expired
               key cannot be replaced by the rotate button — the user has to
               paste a fresh key in the settings above. */
            rows.push('<div style="margin-top:10px;padding:8px 10px;border-radius:6px;background:#FFEBEE;color:#c62828;font-size:12px;">' + __('This key has expired. Odoo cannot mint a replacement from an expired key — paste a new API key in the settings above.') + '</div>');
        }
        card.innerHTML = `
        <div style="background:var(--card-bg,white);border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                <h3 style="color:var(--text-color,#1A4325);font-size:14px;margin:0;display:flex;align-items:center;gap:8px;">${icon('gear')} ${__('API Key')}</h3>
                <span style="display:inline-block;padding:4px 10px;border-radius:20px;font-size:12px;font-weight:700;color:${badge.color};background:${badge.bg};">${escapeHtml(badge.text)}</span>
            </div>
            ${rows.join('')}
            <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;">
                <button onclick="rotateOdooKey()" style="background:#1A4325;color:white;border:none;padding:9px 18px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:700;">${icon('refresh')} ${__('Rotate key now')}</button>
                <button onclick="renderOdooKeyCard()" style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:9px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('refresh')} ${__('Refresh')}</button>
            </div>
        </div>`;
    } catch (e) {
        card.innerHTML = '<div style="background:var(--card-bg,white);border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</div>';
    }
}

async function rotateOdooKey() {
    const card = document.getElementById('odoo-key-card');
    if (card) card.innerHTML = '<div style="background:var(--card-bg,white);border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);font-size:13px;color:var(--text-muted,#888);">' + __('Rotating the API key…') + '</div>';
    try {
        const d = await odooFetch('POST', '/key/rotate');
        toast(d.message || __('Odoo API key rotated'));
        await renderOdooKeyCard();
    } catch (e) {
        toast(__('Rotation failed: ') + e.message, 'error');
        if (card) card.innerHTML = '<div style="background:var(--card-bg,white);border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</div>';
    }
}

async function saveOdooConfig() {
    const host = document.getElementById('odoo-host').value.trim();
    const database = document.getElementById('odoo-db').value.trim();
    const username = document.getElementById('odoo-user').value.trim();
    const password = document.getElementById('odoo-pass').value.trim();
    const authMode = (document.getElementById('odoo-auth-mode') || {}).value || 'auto';
    if (!host) { toast('Host URL is required', 'error'); return; }
    if (!database) { toast('Database name is required', 'error'); return; }
    if (!username) { toast('Username is required', 'error'); return; }
    if (!password) { toast('Password is required', 'error'); return; }
    const btn = document.querySelector('#odoo-content button:first-of-type');
    if (btn) { btn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Saving...'; btn.disabled = true; }
    try {
        await odooFetch('POST', '/config', { host, database, username, password, authMode });
        toast('Odoo configuration saved');
        switchOdooTab('settings');
    } catch (e) {
        toast('Save failed: ' + e.message, 'error');
    }
    if (btn) { btn.disabled = false; btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Save'; }
}

async function testOdooConnection() {
    const statusEl = document.getElementById('odoo-conn-status');
    if (!statusEl) { toast('Save configuration first', 'warn'); return; }
    const host = document.getElementById('odoo-host').value.trim();
    const database = document.getElementById('odoo-db').value.trim();
    const username = document.getElementById('odoo-user').value.trim();
    const password = document.getElementById('odoo-pass').value.trim();
    const authMode = (document.getElementById('odoo-auth-mode') || {}).value || 'auto';
    if (!host || !database || !username || !password) {
        statusEl.innerHTML = '<span style="color:#c62828;font-size:13px;">' + icon('cross') + ' Fill in all fields before testing</span>';
        return;
    }
    statusEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Testing connection...</span>';
    try {
        await odooFetch('POST', '/config', { host, database, username, password, authMode });
        const d = await odooFetch('POST', '/test');
        _odooConn = { ok: true, msg: d.message };
        statusEl.innerHTML = '<span style="color:#2E7D32;font-size:13px;">' + icon('check') + ' ' + escapeHtml(d.message) + '</span>';
        switchOdooTab('settings');
        toast('Connection successful');
    } catch (e) {
        _odooConn = { ok: false, msg: e.message };
        statusEl.innerHTML = '<span style="color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</span>';
        toast('Connection failed: ' + e.message, 'error');
    }
}

// ── Products Sync ─────────────────────────

function renderOdooProducts(el) {
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:700px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin-bottom:8px;">${icon('package')} Sync Products</h3>
        <p style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;">Push ERP inventory items to Odoo, or import products from Odoo into ERP inventory.</p>
        <div id="odoo-products-info" style="margin-bottom:14px;font-size:13px;color:var(--text-muted,#666);">
            ${icon('chart')} <strong>${db.inventory.length}</strong> items in inventory
        </div>
        <div style="display:flex;gap:10px;margin-bottom:14px;">
            <button onclick="syncOdooProducts()" style="background:#2E7D32;color:white;border:none;padding:12px 28px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:700;">${icon('upload')} Push to Odoo</button>
            <button onclick="importOdooProducts()" style="background:#1565C0;color:white;border:none;padding:12px 28px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:700;">${icon('download')} Import from Odoo</button>
        </div>
        <div id="odoo-products-result" style="margin-top:14px;"></div>
    </div>`;
}

async function syncOdooProducts() {
    const btns = document.querySelectorAll('#odoo-content button');
    const resultEl = document.getElementById('odoo-products-result');
    if (!resultEl) return;
    btns.forEach(b => { b.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Syncing...'; b.disabled = true; });
    resultEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Pushing products to Odoo...</span>';
    try {
        const d = await odooFetch('POST', '/sync/products');
        resultEl.innerHTML = '<span style="color:#2E7D32;font-size:13px;font-weight:600;">' + icon('check') + ' ' + escapeHtml(d.message) + '</span>';
        toast('Products synced');
    } catch (e) {
        resultEl.innerHTML = '<span style="color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</span>';
        toast('Sync failed: ' + e.message, 'error');
    }
    renderOdooProducts(document.getElementById('odoo-content'));
}

async function importOdooProducts() {
    const btns = document.querySelectorAll('#odoo-content button');
    const resultEl = document.getElementById('odoo-products-result');
    if (!resultEl) return;
    btns.forEach(b => { b.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Importing...'; b.disabled = true; });
    resultEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Importing products from Odoo...</span>';
    try {
        const d = await odooFetch('POST', '/sync/products/import');
        resultEl.innerHTML = '<span style="color:#2E7D32;font-size:13px;font-weight:600;">' + icon('check') + ' ' + escapeHtml(d.message) + '</span>';
        toast('Products imported');
    } catch (e) {
        resultEl.innerHTML = '<span style="color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</span>';
        toast('Import failed: ' + e.message, 'error');
    }
    renderOdooProducts(document.getElementById('odoo-content'));
}

// ── Website Products (the shop) ─────────────────────────

/* optech-eg.com IS the Odoo instance: what the customer sees on the website
   is a `product.template` with `is_published = true`. This tab lists those
   products — the live shop data, not the ERP inventory — and lets the user
   edit the basics, the image and the website categories.

   The server enforces the whitelist, so only the fields below can be
   written; the ERP never touches stock, routes or internal categories. */
let _odooWebProducts = { products: [], total: 0, search: '', published: 'true', category: '', page: 1, perPage: 100 };
let _odooWebCategories = [];
let _odooWebSearchTimer = null;
/* Set when the user removes the image in the edit modal: the next save clears
   the image on Odoo (image_1920 = false). */
let _odooWpRemoveImage = false;
/* The product the card is currently editing — the link preview needs its id
   and the origin of the public shop. */
let _odooWpCurrent = null;

/* Thousands separator without depending on the browser locale. */
function _odooFmtNum(n) {
    const num = Number(n || 0);
    if (!isFinite(num)) return '0';
    const parts = String(num).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
}

function _odooWebSearchTerm() {
    const el = document.getElementById('odoo-wp-search');
    return el && el.value ? String(el.value).trim() : '';
}

function _odooWebFilter() {
    const el = document.getElementById('odoo-wp-filter');
    const v = el && el.value ? String(el.value) : 'true';
    return ['true', 'false', 'all'].includes(v) ? v : 'true';
}

/* The website category the catalogue is filtered by ('' = every category). */
function _odooWebCategory() {
    const el = document.getElementById('odoo-wp-category');
    const v = el && el.value ? String(el.value).trim() : '';
    return /^\d+$/.test(v) ? v : '';
}

/* Fill the category dropdown with the website categories of the shop. */
function _renderOdooWebCategoryOptions(sel) {
    if (!sel) return;
    const current = _odooWebProducts.category || '';
    sel.innerHTML = '<option value="">' + escapeHtml(__('All categories')) + '</option>' +
        _odooWebCategories.map(c => '<option value="' + c.id + '">' + escapeHtml(c.name || '') + '</option>').join('');
    sel.value = current;
}

async function loadOdooWebsiteCategories() {
    const sel = document.getElementById('odoo-wp-category');
    try {
        const d = await odooFetch('GET', '/website/categories');
        _odooWebCategories = d.categories || [];
    } catch (e) {
        _odooWebCategories = [];
    }
    _renderOdooWebCategoryOptions(sel);
}

function filterOdooWebsiteCategory() {
    _odooWebProducts.category = _odooWebCategory();
    _odooWebProducts.page = 1;
    loadOdooWebsiteProducts();
}

/* Push published website products into Inventory (spec §3.5). Used by the
   toolbar button, the Inventory top bar and the once-per-session auto-sync
   (quiet: true → no success toast). */
async function syncWebsiteToInventory(btn, opts) {
    opts = opts || {};
    if (btn) showBtnSpinner(btn, __('Syncing…'));
    try {
        const t = DbClient.getToken();
        const r = await fetch('/api/odoo/sync/products/import', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, t ? { 'x-auth-token': t } : {})
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
        /* Adopt the server's inventory rows + rev before anything can save.
           A null from loadCollection (non-ok, non-401) adopts NEITHER: a
           silent stale-rows overwrite is not the designed protection — the
           409 on the next save is, and that needs the rev that matches the
           rows we actually hold. */
        const rows = await DbClient.loadCollection('inventory');
        if (Array.isArray(rows)) {
            db.inventory = rows;
            if (typeof d.rev === 'number') DbClient.setRev('inventory', d.rev);
        }
        if (_currentSection === 'inventory') renderInventory(document.getElementById('view-container'));
        else if (_currentSection === 'odoo') renderOdooWebsiteProducts(document.getElementById('odoo-content'));
        if (!opts.quiet) {
            toast(__('Synced: {created} created, {updated} updated, {kept} kept local, {images} images, {errors} errors')
                .replace('{created}', d.created || 0).replace('{updated}', d.updated || 0)
                .replace('{kept}', d.keptLocal || 0).replace('{images}', d.images || 0)
                .replace('{errors}', d.errors || 0), 'success');
        }
        return d;
    } catch (e) {
        toast(__('Sync failed. Check your API credentials.') + ' ' + e.message, 'warn');
        return null;
    } finally {
        if (btn) hideBtnSpinner(btn, __('Sync website products'));
    }
}

async function renderOdooWebsiteProducts(el) {
    if (!el) return;
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;margin-bottom:16px;">
            <div>
                <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin:0 0 4px;display:flex;align-items:center;gap:8px;">${icon('clipboard')} ${__('Website Products')}</h3>
                <p style="font-size:12px;color:var(--text-muted,#888);margin:0;">${__('The products published on the Odoo website — edit them here and they change on the shop.')}</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <input id="odoo-wp-search" type="text" placeholder="${escapeHtml(__('Search products...'))}" value="${escapeHtml(_odooWebProducts.search || '')}" oninput="searchOdooWebsiteProducts()" style="border:1.5px solid var(--border-color,#ddd);padding:8px 12px;border-radius:7px;font-size:13px;outline:none;min-width:210px;background:var(--card-bg,white);color:var(--text-color,#333);">
                <select id="odoo-wp-filter" onchange="filterOdooWebsiteProducts()" style="border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:13px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    <option value="true"${_odooWebProducts.published !== 'all' && _odooWebProducts.published !== 'false' ? ' selected' : ''}>${escapeHtml(__('Published only'))}</option>
                    <option value="all"${_odooWebProducts.published === 'all' ? ' selected' : ''}>${escapeHtml(__('All products'))}</option>
                </select>
                <select id="odoo-wp-category" onchange="filterOdooWebsiteCategory()" style="border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:13px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    <option value="">${escapeHtml(__('All categories'))}</option>
                    ${_odooWebCategories.map(c => `<option value="${c.id}">${escapeHtml(c.name || '')}</option>`).join('')}
                </select>
                <button onclick="searchOdooWebsiteProducts()" style="background:#1A4325;color:white;border:none;padding:8px 16px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:700;">${icon('search')} ${__('Search')}</button>
                <button onclick="loadOdooWebsiteProducts()" style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:8px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('refresh')} ${__('Refresh')}</button>
                <button class="btn btn-primary" onclick="syncWebsiteToInventory(this)">${icon('refresh')} ${__('Sync website products')}</button>
            </div>
        </div>
        <div id="odoo-wp-table"></div>
    </div>`;
    await loadOdooWebsiteCategories();
    await loadOdooWebsiteProducts();
}

function searchOdooWebsiteProducts() {
    _odooWebProducts.page = 1;
    if (_odooWebSearchTimer) clearTimeout(_odooWebSearchTimer);
    _odooWebSearchTimer = setTimeout(() => loadOdooWebsiteProducts(), 350);
}

function filterOdooWebsiteProducts() {
    _odooWebProducts.page = 1;
    loadOdooWebsiteProducts();
}

async function loadOdooWebsiteProducts() {
    const table = document.getElementById('odoo-wp-table');
    if (!table) return;
    const search = _odooWebSearchTerm();
    const published = _odooWebFilter();
    const category = _odooWebCategory();
    const page = Math.max(parseInt(_odooWebProducts.page) || 1, 1);
    const perPage = _odooWebProducts.perPage || 100;
    table.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> ' + escapeHtml(__('Loading products…')) + '</span>';
    try {
        let url = '/website/products?per_page=' + perPage + '&page=' + page + '&published=' + encodeURIComponent(published) + '&search=' + encodeURIComponent(search);
        if (category) url += '&category=' + encodeURIComponent(category);
        const d = await odooFetch('GET', url);
        const products = d.products || [];
        const total = d.total || 0;
        const pages = Math.max(Math.ceil(total / perPage), 1);
        _odooWebProducts = { products, total, search, published, category, page, perPage };
        if (!products.length) {
            table.innerHTML = '<div style="padding:28px;text-align:center;color:var(--text-muted,#888);font-size:13px;">' + icon('package') + ' ' + escapeHtml(search
                ? __('No published products match your search.')
                : __('No published products yet — publish a product in Odoo and it will show up here.')) + '</div>';
            return;
        }
        const shownFrom = (page - 1) * perPage + 1;
        const shownTo = Math.min(page * perPage, total);
        const pager = pages > 1 ? `
            <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--text-muted,#888);">
                <span>${escapeHtml(__('{shown} of {total}').replace('{shown}', shownFrom + '–' + shownTo).replace('{total}', total))}</span>
                <span style="display:flex;gap:6px;align-items:center;">
                    <button id="odoo-wp-prev" onclick="prevOdooWebsiteProductsPage()" ${page <= 1 ? 'disabled' : ''} style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:6px 12px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:700;">${escapeHtml(__('Previous'))}</button>
                    <span>${escapeHtml(__('Page {page} of {pages}').replace('{page}', page).replace('{pages}', pages))}</span>
                    <button id="odoo-wp-next" onclick="nextOdooWebsiteProductsPage()" ${page >= pages ? 'disabled' : ''} style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:6px 12px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:700;">${escapeHtml(__('Next'))}</button>
                </span>
            </div>` : `
            <div style="margin-top:8px;font-size:12px;color:var(--text-muted,#888);">${escapeHtml(__('{shown} of {total}').replace('{shown}', shownFrom + '–' + shownTo).replace('{total}', total))}</div>`;
        table.innerHTML = `<div style="overflow-x:auto;"><table class="data-table" style="width:100%;font-size:13px;">
            <thead><tr><th>${escapeHtml(__('Image'))}</th><th>${escapeHtml(__('Product'))}</th><th>${escapeHtml(__('SKU'))}</th><th>${escapeHtml(__('Price'))}</th><th>${escapeHtml(__('Cost'))}</th><th>${escapeHtml(__('Stock'))}</th><th>${escapeHtml(__('Categories'))}</th><th>${escapeHtml(__('Status'))}</th><th>${escapeHtml(__('Actions'))}</th></tr></thead>
            <tbody>${products.map(p => {
                const img = p.image || '';
                const cats = (p.categoryNames || []).join(', ');
                const siteLink = p.siteUrl && p.url ? p.siteUrl + p.url : '';
                const pubColor = p.published ? '#2E7D32' : '#c62828';
                return `<tr>
                    <td>${img ? '<img src="' + escapeHtml(img) + '" style="width:40px;height:40px;object-fit:cover;border-radius:4px;" onerror="this.style.visibility=\'hidden\'">' : '—'}</td>
                    <td><strong>${escapeHtml(p.name || '')}</strong>${siteLink ? '<br><a href="' + escapeHtml(siteLink) + '" target="_blank" rel="noopener" style="font-size:11px;color:#1565C0;">' + escapeHtml(p.url || '') + '</a>' : ''}</td>
                    <td style="font-family:monospace;font-size:12px;">${escapeHtml(p.sku || '') || '—'}</td>
                    <td>${escapeHtml(_odooFmtNum(p.price))}</td>
                    <td style="color:var(--text-muted,#888);">${escapeHtml(_odooFmtNum(p.cost))}</td>
                    <td>${escapeHtml(_odooFmtNum(p.stock))}</td>
                    <td style="font-size:12px;">${escapeHtml(cats) || '—'}</td>
                    <td><span style="color:${pubColor};font-weight:600;font-size:12px;">${escapeHtml(p.published ? __('Published') : __('Unpublished'))}</span></td>
                    <td style="white-space:nowrap;">
                        <button onclick="editOdooWebsiteProduct(${p.id})" style="background:#1565C0;color:white;border:none;padding:5px 12px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:700;">${escapeHtml(__('Edit'))}</button>
                    </td>
                </tr>`;
            }).join('')}</tbody>
        </table></div>
        ${pager}`;
    } catch (e) {
        table.innerHTML = '<span style="color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</span>';
    }
}

function nextOdooWebsiteProductsPage() {
    const perPage = _odooWebProducts.perPage || 100;
    const pages = Math.max(Math.ceil((_odooWebProducts.total || 0) / perPage), 1);
    if ((_odooWebProducts.page || 1) >= pages) return;
    _odooWebProducts.page = (_odooWebProducts.page || 1) + 1;
    loadOdooWebsiteProducts();
}

function prevOdooWebsiteProductsPage() {
    if ((_odooWebProducts.page || 1) <= 1) return;
    _odooWebProducts.page = (_odooWebProducts.page || 1) - 1;
    loadOdooWebsiteProducts();
}

async function editOdooWebsiteProduct(id) {
    _odooWpRemoveImage = false;
    try {
        const d = await odooFetch('GET', '/website/products/' + id);
        const p = d.product;
        if (!p || !p.id) { toast(__('Product not found'), 'error'); return; }
        _odooWpCurrent = p;
        let cats = [];
        try {
            const cd = await odooFetch('GET', '/website/categories');
            cats = cd.categories || [];
        } catch (e) { /* the categories are optional — the rest still works */ }
        const selected = Array.isArray(p.categories) ? p.categories.map(Number) : [];
        const bigImg = p.imageLarge || p.image || '';
        const html = `
        <div style="background:var(--card-bg,white);border-radius:12px;max-width:760px;width:100%;max-height:90vh;overflow-y:auto;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:2px solid #1A4325;position:sticky;top:0;background:var(--card-bg,white);z-index:1;">
                <h2 style="margin:0;font-size:18px;color:var(--text-color,#1A4325);">${icon('pencil')} ${escapeHtml(__('Edit website product'))}: ${escapeHtml(p.name || '')}</h2>
                <button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#888);line-height:1;">×</button>
            </div>
            <div style="padding:20px 24px;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Product name'))}</label>
                        <input id="odoo-wp-name" type="text" value="${escapeHtml(p.name || '')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('SKU'))}</label>
                        <input id="odoo-wp-sku" type="text" value="${escapeHtml(p.sku || '')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Product link (URL)'))}</label>
                        <input id="odoo-wp-slug" type="text" value="${escapeHtml(p.slug || '')}" oninput="previewOdooWebsiteSlug()" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                        <p id="odoo-wp-slug-preview" style="font-size:11px;color:var(--text-muted,#888);margin:6px 0 0;word-break:break-all;"></p>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Status'))}</label>
                        <label style="display:flex;align-items:center;gap:8px;font-size:13px;padding:9px 0;">
                            <input id="odoo-wp-published" type="checkbox" ${p.published ? 'checked' : ''} style="width:17px;height:17px;">
                            <span>${escapeHtml(__('Published on the website'))}</span>
                        </label>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Price'))}</label>
                        <input id="odoo-wp-price" type="number" step="0.01" value="${escapeHtml(String(p.price || 0))}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Cost'))}</label>
                        <input id="odoo-wp-cost" type="number" step="0.01" value="${escapeHtml(String(p.cost || 0))}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Website categories'))}</label>
                        <select id="odoo-wp-categories" multiple size="6" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:7px 10px;border-radius:7px;font-size:13px;outline:none;background:var(--card-bg,white);color:var(--text-color,#333);">
                            ${cats.map(c => `<option value="${c.id}"${selected.indexOf(Number(c.id)) !== -1 ? ' selected' : ''}>${escapeHtml(c.name || '')}</option>`).join('')}
                        </select>
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Image'))}</label>
                        <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;">
                            <div id="odoo-wp-image-preview" style="width:120px;height:120px;border:1.5px solid var(--border-color,#ddd);border-radius:8px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:var(--card-bg,white);">
                                ${bigImg ? '<img src="' + escapeHtml(bigImg) + '" style="width:100%;height:100%;object-fit:contain;" onerror="this.parentNode.innerHTML=\'<span style=\'color:#aaa;font-size:11px;\'>' + escapeHtml(__('No image')) + '</span>\'">' : '<span style="color:#aaa;font-size:11px;">' + escapeHtml(__('No image')) + '</span>'}
                            </div>
                            <div style="flex:1;min-width:200px;">
                                <input id="odoo-wp-image" type="file" accept="image/*" onchange="previewOdooWebsiteImage(this)" style="font-size:12px;">
                                <p style="font-size:11px;color:var(--text-muted,#888);margin:6px 0 0;">${escapeHtml(__('Choose a new image — it replaces the current one on the website.'))}</p>
                                <button onclick="removeOdooWebsiteImage()" style="margin-top:8px;background:var(--card-bg,white);color:#c62828;border:1.5px solid #c62828;padding:6px 12px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:700;">${icon('trash')} ${escapeHtml(__('Remove image'))}</button>
                            </div>
                        </div>
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${escapeHtml(__('Description'))}</label>
                        <textarea id="odoo-wp-description" rows="5" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);">${escapeHtml(p.description || '')}</textarea>
                    </div>
                </div>
                <div style="margin-top:20px;display:flex;gap:10px;justify-content:flex-end;">
                    <button onclick="closeModalShell()" style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:10px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${escapeHtml(__('Cancel'))}</button>
                    <button id="odoo-wp-save" onclick="saveOdooWebsiteProduct(${p.id})" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${escapeHtml(__('Save'))}</button>
                </div>
            </div>
        </div>`;
        openModalShell(html);
        /* Show the address the current slug produces. */
        previewOdooWebsiteSlug();
    } catch (e) {
        toast(__('Could not open the product') + ': ' + e.message, 'error');
    }
}

/* The slug Odoo builds the public URL from — the same normalization the server
   applies, so the preview shows the address the shop will publish. */
function _odooSlugify(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9-]+/g, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '');
}

/* Live preview of the shop address the slug produces. */
function previewOdooWebsiteSlug() {
    const el = document.getElementById('odoo-wp-slug');
    const box = document.getElementById('odoo-wp-slug-preview');
    if (!el || !box || !_odooWpCurrent) return;
    const origin = String(_odooWpCurrent.siteOrigin || _odooWpCurrent.siteUrl || '').replace(/\/+$/, '');
    const slug = _odooSlugify(el.value);
    if (!slug) {
        /* No slug: Odoo builds the address from the product name. */
        box.textContent = __('Leave empty to use the product name in the link') +
            (_odooWpCurrent.absoluteUrl ? ' — ' + _odooWpCurrent.absoluteUrl : '');
        return;
    }
    box.textContent = origin + '/shop/' + slug + '-' + _odooWpCurrent.id;
}

/* Preview the picked file before saving it. */
function previewOdooWebsiteImage(input) {
    const file = input && input.files && input.files[0];
    const box = document.getElementById('odoo-wp-image-preview');
    _odooWpRemoveImage = false;
    if (!file || !box) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        box.innerHTML = '<img src="' + ev.target.result + '" style="width:100%;height:100%;object-fit:contain;">';
    };
    reader.readAsDataURL(file);
}

/* Clear the image on the next save (Odoo: image_1920 = false). */
function removeOdooWebsiteImage() {
    _odooWpRemoveImage = true;
    const box = document.getElementById('odoo-wp-image-preview');
    if (box) box.innerHTML = '<span style="color:#c62828;font-size:11px;">' + escapeHtml(__('The image will be removed when you save.')) + '</span>';
    const input = document.getElementById('odoo-wp-image');
    if (input) input.value = '';
}

function _odooReadFileAsDataUri(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(ev.target.result);
        reader.onerror = () => reject(new Error('Could not read the image file'));
        reader.readAsDataURL(file);
    });
}

async function saveOdooWebsiteProduct(id) {
    const val = (elmId) => {
        const el = document.getElementById(elmId);
        return el && el.value != null ? el.value : '';
    };
    const body = {
        name: String(val('odoo-wp-name')).trim(),
        sku: String(val('odoo-wp-sku')).trim(),
        price: Number(val('odoo-wp-price')),
        cost: Number(val('odoo-wp-cost')),
        description: String(val('odoo-wp-description')),
        published: !!(document.getElementById('odoo-wp-published') || {}).checked
    };
    const sel = document.getElementById('odoo-wp-categories');
    body.categoryIds = sel && sel.selectedOptions
        ? Array.from(sel.selectedOptions).map(o => Number(o.value)).filter(n => !isNaN(n))
        : [];
    /* Only send the link when the card has the field — an older card must not
       wipe the slug of the product. */
    const slugEl = document.getElementById('odoo-wp-slug');
    if (slugEl) body.slug = String(slugEl.value || '').trim();

    const saveBtn = document.getElementById('odoo-wp-save');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = __('Saving…'); }

    try {
        const fileInput = document.getElementById('odoo-wp-image');
        const file = fileInput && fileInput.files && fileInput.files[0];
        if (file) body.image = await _odooReadFileAsDataUri(file);
        else if (_odooWpRemoveImage) body.image = false;
        await odooFetch('PUT', '/website/products/' + id, body);
        _odooWpRemoveImage = false;
        toast(__('Product updated'));
        closeModalShell();
        await loadOdooWebsiteProducts();
    } catch (e) {
        toast(__('Save failed: ') + e.message, 'error');
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = __('Save'); }
    }
}

// ── Customers Sync ────────────────────────

function renderOdooCustomers(el) {
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:700px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin-bottom:8px;">${icon('users')} Sync Customers to Odoo</h3>
        <p style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;">Push all customers from ERP to Odoo. Customers with matching email will be updated.</p>
        <div id="odoo-customers-info" style="margin-bottom:14px;font-size:13px;color:var(--text-muted,#666);">
            ${icon('chart')} <strong>${db.customers.length}</strong> customers in ERP
        </div>
        <button onclick="syncOdooCustomers()" style="background:#2E7D32;color:white;border:none;padding:12px 28px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:700;">${icon('upload')} Push Customers to Odoo</button>
        <div id="odoo-customers-result" style="margin-top:14px;"></div>
    </div>`;
}

async function syncOdooCustomers() {
    const btn = document.querySelector('#odoo-content button');
    const resultEl = document.getElementById('odoo-customers-result');
    if (!resultEl) return;
    if (btn) { btn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Syncing...'; btn.disabled = true; }
    resultEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Pushing customers to Odoo...</span>';
    try {
        const d = await odooFetch('POST', '/sync/customers');
        resultEl.innerHTML = '<span style="color:#2E7D32;font-size:13px;font-weight:600;">' + icon('check') + ' ' + escapeHtml(d.message) + '</span>';
        toast('Customers synced');
    } catch (e) {
        resultEl.innerHTML = '<span style="color:#c62828;font-size:13px;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</span>';
        toast('Sync failed: ' + e.message, 'error');
    }
    if (btn) { btn.innerHTML = icon('upload') + ' Push Customers to Odoo'; btn.disabled = false; }
}

// ── Orders ────────────────────────────────

function renderOdooOrders(el) {
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="color:var(--text-color,#1A4325);font-size:16px;">${icon('clipboard')} Odoo Orders</h3>
            <button onclick="loadOdooOrders()" style="background:#1565C0;color:white;border:none;padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('refresh')} Load Orders</button>
        </div>
        <div id="odoo-orders-list" style="font-size:13px;color:var(--text-muted,#888);">Click "Load Orders" to fetch from Odoo</div>
    </div>`;
}

async function loadOdooOrders() {
    const list = document.getElementById('odoo-orders-list');
    if (!list) return;
    list.innerHTML = '<span style="color:#888;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading orders...</span>';
    try {
        const d = await odooFetch('GET', '/orders?per_page=50');
        const orders = d.orders || [];
        if (!orders.length) {
            list.innerHTML = '<span style="color:var(--text-muted,#888);">No orders found</span>';
            return;
        }
        list.innerHTML = `<div style="overflow-x:auto;"><table class="data-table" style="width:100%;"><thead><tr>
            <th>Order</th><th>Customer</th><th>Total</th><th>Date</th><th>Status</th><th>Actions</th>
        </tr></thead><tbody>${orders.map(o => `
            <tr ondblclick="showOdooOrderDetail('${o.id}')" style="cursor:pointer;">
                <td><strong>${escapeHtml(o.name || '#' + o.id)}</strong></td>
                <td>${o.partner_id ? escapeHtml(o.partner_id[1] || '') : '—'}</td>
                <td>${parseFloat(o.amount_total || 0).toLocaleString()}</td>
                <td>${o.date_order ? o.date_order.slice(0, 10) : '—'}</td>
                <td><span style="background:#fff3e0;color:#e65100;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;">${escapeHtml(o.state || '')}</span></td>
                <td><button onclick="event.stopPropagation();importOdooOrder('${o.id}')" style="background:#2E7D32;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;">${icon('document')} Import</button></td>
            </tr>
        `).join('')}</tbody></table></div>`;
    } catch (e) {
        list.innerHTML = '<span style="color:#c62828;">' + icon('cross') + ' ' + escapeHtml(e.message) + '</span>';
    }
}

async function showOdooOrderDetail(id) {
    try {
        const d = await odooFetch('GET', '/orders/' + id);
        const o = d.order;
        const partner = o.partner || {};
        const items = o.line_items || [];
        const html = `
        <div style="background:var(--card-bg,white);border-radius:12px;max-width:720px;width:100%;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:2px solid #1A4325;">
                <h2 style="margin:0;font-size:18px;color:var(--text-color,#1A4325);">${icon('clipboard')} ${escapeHtml(o.name || 'Order #' + o.id)}</h2>
                <button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#888);line-height:1;">×</button>
            </div>
            <div style="padding:20px 24px;">
                <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:18px;">
                    <span><strong>Date:</strong> ${o.date_order ? o.date_order.slice(0,10) : '—'}</span>
                    <span><strong>Status:</strong> <span style="background:#fff3e0;color:#e65100;padding:3px 12px;border-radius:4px;font-size:12px;font-weight:700;">${escapeHtml(o.state || '')}</span></span>
                </div>
                ${o.note ? `<div style="background:#fff8e1;border:1px solid #ffe082;border-radius:6px;padding:10px;margin-bottom:16px;font-size:13px;"><strong>${icon('memo')} Notes:</strong> ${escapeHtml(o.note)}</div>` : ''}
                <div style="margin-bottom:18px;">
                    <h4 style="margin:0 0 6px;font-size:13px;color:var(--text-muted,#666);">Customer</h4>
                    <div style="font-size:13px;">
                        ${partner.name ? escapeHtml(partner.name) + '<br>' : ''}
                        ${partner.email ? escapeHtml(partner.email) + '<br>' : ''}
                        ${partner.phone ? escapeHtml(partner.phone) + '<br>' : ''}
                        ${partner.street ? escapeHtml(partner.street) + '<br>' : ''}
                        ${partner.city ? escapeHtml(partner.city) : ''}
                    </div>
                </div>
                <h4 style="margin:0 0 8px;font-size:13px;color:var(--text-muted,#666);">Order Lines</h4>
                <div style="overflow-x:auto;margin-bottom:14px;">
                <table style="width:100%;border-collapse:collapse;font-size:13px;">
                    <thead><tr style="background:#1A4325;color:white;">
                        <th style="padding:8px 10px;text-align:left;">Item</th>
                        <th style="padding:8px 10px;text-align:center;">Qty</th>
                        <th style="padding:8px 10px;text-align:right;">Price</th>
                        <th style="padding:8px 10px;text-align:right;">Total</th>
                    </tr></thead>
                    <tbody>${items.map(it => `
                        <tr style="border-bottom:1px solid var(--border-color,#eee);">
                            <td style="padding:7px 10px;">${escapeHtml(it.name || '')}</td>
                            <td style="padding:7px 10px;text-align:center;">${it.product_uom_qty || 0}</td>
                            <td style="padding:7px 10px;text-align:right;">${parseFloat(it.price_unit || 0).toLocaleString()}</td>
                            <td style="padding:7px 10px;text-align:right;font-weight:600;">${parseFloat(it.price_subtotal || 0).toLocaleString()}</td>
                        </tr>
                    `).join('')}</tbody>
                </table>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                    <div style="min-width:200px;">
                        <div style="display:flex;justify-content:space-between;padding:6px 0;font-size:14px;font-weight:700;border-top:2px solid #1A4325;"><span>Total</span><span>${parseFloat(o.amount_total || 0).toLocaleString()}</span></div>
                    </div>
                </div>
            </div>
            <div style="padding:12px 24px;border-top:1px solid var(--border-color,#eee);text-align:right;">
                <button onclick="closeModalShell()" style="background:var(--card-bg,white);border:1.5px solid var(--border-color,#ccc);padding:8px 22px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;color:var(--text-color,#333);">Close</button>
            </div>
        </div>`;
        openModalShell(html);
    } catch (e) {
        toast('Failed to load order details: ' + e.message, 'error');
    }
}

async function importOdooOrder(id) {
    if (!confirm('Import Odoo order #' + id + ' as an invoice?')) return;
    try {
        const d = await odooFetch('POST', '/orders/' + id + '/import');
        toast('Order #' + id + ' imported as invoice ' + d.invoice.id);
        loadOdooOrders();
    } catch (e) {
        toast('Import failed: ' + e.message, 'error');
    }
}
