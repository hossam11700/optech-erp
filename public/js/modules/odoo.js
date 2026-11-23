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
            rows.push('<div style="margin-top:10px;padding:8px 10px;border-radius:6px;background:#FFEBEE;color:#c62828;font-size:12px;">' + __('This key has expired. Rotate it now — the integration cannot work until you do.') + '</div>');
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
