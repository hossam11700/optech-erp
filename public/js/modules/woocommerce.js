// ═══════════════════════════════════════════
// WOOCOMMERCE INTEGRATION
// ═══════════════════════════════════════════

let _wcTab = 'settings';
let _wcEditImages = [];
let _wcSelectedMedia = [];
let _wcShippingClasses = [];
let _wcCategories = [];
var _wcNoImg = 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2280%22%20height%3D%2280%22%3E%3Crect%20width%3D%2280%22%20height%3D%2280%22%20fill%3D%22%23f5f5f5%22%2F%3E%3Crect%20x%3D%221%22%20y%3D%221%22%20width%3D%2278%22%20height%3D%2278%22%20fill%3D%22none%22%20stroke%3D%22%23ddd%22%20stroke-width%3D%221.5%22%2F%3E%3Cline%20x1%3D%2228%22%20y1%3D%2228%22%20x2%3D%2252%22%20y2%3D%2252%22%20stroke%3D%22%23ccc%22%20stroke-width%3D%222.5%22%2F%3E%3Cline%20x1%3D%2252%22%20y1%3D%2228%22%20x2%3D%2228%22%20y2%3D%2252%22%20stroke%3D%22%23ccc%22%20stroke-width%3D%222.5%22%2F%3E%3C%2Fsvg%3E';

function wcImgSrc(src) {
    if (src && typeof src === 'string' && src.startsWith('data:')) return src;
    return '/api/proxy-image?url=' + encodeURIComponent(src || '');
}

async function wcFetch(method, path, body) {
    const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
    const opts = { method, headers: { 'x-auth-token': token } };
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch('/api/woocommerce' + path, opts);
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'Request failed');
    return d;
}

function renderWooCommerce(container) {
    container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h1>${icon('?')} WooCommerce Integration</h1>
    </div>
    <div style="display:flex;gap:4px;background:var(--card-bg,white);border-radius:8px;padding:5px;width:fit-content;margin-bottom:18px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <button class="wc-tab" data-tab="settings" onclick="switchWCTab('settings')" style="${wcTabStyle('settings')}">${icon('o')} Settings</button>
        <button class="wc-tab" data-tab="products" onclick="switchWCTab('products')" style="${wcTabStyle('products')}">${icon('p')} Products</button>
        <button class="wc-tab" data-tab="customers" onclick="switchWCTab('customers')" style="${wcTabStyle('customers')}">${icon('v')} Customers</button>
        <button class="wc-tab" data-tab="orders" onclick="switchWCTab('orders')" style="${wcTabStyle('orders')}">${icon('c')} Orders</button>
        <button class="wc-tab" data-tab="media" onclick="switchWCTab('media')" style="${wcTabStyle('media')}">${icon('?')} Images</button>
    </div>
    <div id="wc-content"></div>`;
    switchWCTab(_wcTab);
}

function wcTabStyle(t) {
    return _wcTab === t
        ? 'background:#1A4325;color:white;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:600;'
        : 'background:transparent;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:500;color:var(--text-muted,#6b8073);';
}

function switchWCTab(t) {
    _wcTab = t;
    document.querySelectorAll('.wc-tab').forEach(b => {
        const isActive = b.dataset.tab === t;
        b.style.background = isActive ? '#1A4325' : 'transparent';
        b.style.color = isActive ? 'white' : 'var(--text-muted,#6b8073)';
        b.style.fontWeight = isActive ? '600' : '500';
    });
    const el = document.getElementById('wc-content');
    if (!el) return;
    if (t === 'settings') renderWCSettings(el);
    else if (t === 'products') renderWCProducts(el);
    else if (t === 'customers') renderWCCustomers(el);
    else if (t === 'orders') renderWCOrders(el);
    else if (t === 'media') renderWCMediaTab(el);
}

// ── Settings ──────────────────────────────

async function renderWCSettings(el) {
    let cfg = { siteUrl: '', consumerKey: '', consumerSecret: '' };
    try { const d = await wcFetch('GET', '/config'); cfg = d.config || cfg; } catch {}
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:600px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin-bottom:20px;">${icon('j')} WooCommerce API Settings</h3>
        <p style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;">Enter your WooCommerce site credentials. Generate API keys from: <strong>WooCommerce → Settings → Advanced → REST API</strong></p>
        <div style="display:flex;flex-direction:column;gap:14px;">
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Site URL</label>
            <input id="wc-url" type="text" value="${escapeHtml(cfg.siteUrl)}" placeholder="https://yourstore.com" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Consumer Key</label>
            <input id="wc-key" type="text" value="${escapeHtml(cfg.consumerKey)}" placeholder="ck_xxxxxxxxxxxx" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Consumer Secret</label>
            <input id="wc-secret" type="password" value="${escapeHtml(cfg.consumerSecret || '')}" placeholder="cs_xxxxxxxxxxxx" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
            <div style="border-top:1px solid var(--border-color,#eee);margin:6px 0 4px;padding-top:12px;">
                <p style="font-size:11px;color:var(--text-muted,#888);margin:0 0 10px;"><strong>${icon('upload')} WordPress Media Access</strong> — Required for uploading images from Library/PC. Generate from: <strong>WordPress Admin → Users → Profile → Application Passwords</strong></p>
                <div style="display:flex;gap:10px;">
                    <div style="flex:1;"><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">WP Username</label>
                    <input id="wc-wp-user" type="text" value="${escapeHtml(cfg.wpUsername || '')}" placeholder="admin" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
                    <div style="flex:1;"><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Application Password</label>
                    <input id="wc-wp-pass" type="password" value="${escapeHtml(cfg.wpAppPassword || '')}" placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);color:var(--text-color,#333);"></div>
                </div>
            </div>
            <div style="display:flex;gap:10px;margin-top:6px;">
                <button onclick="saveWCConfig()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('s')} Save</button>
                <button onclick="testWCConnection()" style="background:#1565C0;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('e')} Test Connection</button>
            </div>
            <div id="wc-conn-status" style="margin-top:6px;"></div>
        </div>
    </div>`;
    if (cfg.siteUrl && cfg.consumerKey) {
        document.getElementById('wc-conn-status').innerHTML = `<span style="color:#2E7D32;font-size:13px;">${icon('t')} Configuration saved</span>`;
    }
}

async function saveWCConfig() {
    const siteUrl = document.getElementById('wc-url').value.trim();
    const consumerKey = document.getElementById('wc-key').value.trim();
    const consumerSecret = document.getElementById('wc-secret').value.trim();
    const wpUsername = document.getElementById('wc-wp-user')?.value.trim() || '';
    const wpAppPassword = document.getElementById('wc-wp-pass')?.value.trim() || '';
    if (!siteUrl) { toast('Site URL is required', 'error'); return; }
    if (!consumerKey) { toast('Consumer Key is required', 'error'); return; }
    if (!consumerSecret) { toast('Consumer Secret is required', 'error'); return; }
    const btn = document.querySelector('#wc-content button:first-of-type');
    if (btn) { btn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Saving...'; btn.disabled = true; }
    try {
        await wcFetch('POST', '/config', { siteUrl, consumerKey, consumerSecret, wpUsername, wpAppPassword });
        toast('WooCommerce configuration saved');
        switchWCTab('settings');
    } catch (e) {
        toast('Save failed: ' + e.message, 'error');
    }
    if (btn) { btn.textContent = `${icon('s')} Save`; btn.disabled = false; }
}

async function testWCConnection() {
    const statusEl = document.getElementById('wc-conn-status');
    if (!statusEl) { toast('Save configuration first', 'warn'); return; }
    const siteUrl = document.getElementById('wc-url').value.trim();
    const consumerKey = document.getElementById('wc-key').value.trim();
    const consumerSecret = document.getElementById('wc-secret').value.trim();
    if (!siteUrl || !consumerKey || !consumerSecret) {
        statusEl.innerHTML = `<span style="color:#c62828;font-size:13px;">${icon('x')} Fill in all fields before testing</span>`;
        return;
    }
    statusEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Testing connection...</span>';
    const wpUsername = document.getElementById('wc-wp-user')?.value.trim() || '';
    const wpAppPassword = document.getElementById('wc-wp-pass')?.value.trim() || '';
    try {
        await wcFetch('POST', '/config', { siteUrl, consumerKey, consumerSecret, wpUsername, wpAppPassword });
        const d = await wcFetch('POST', '/test');
        statusEl.innerHTML = `<span style="color:#2E7D32;font-size:13px;">${icon('t')} ` + escapeHtml(d.message) + `</span>`;
        switchWCTab('settings');
        toast('Connection successful');
    } catch (e) {
        statusEl.innerHTML = `<span style="color:#c62828;font-size:13px;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
        toast('Connection failed: ' + e.message, 'error');
    }
}

// ── Products ──────────────────────────────

function renderWCProducts(el) {
    el.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin:0;">${icon('p')} WooCommerce Products</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input id="wc-prod-search" type="text" placeholder="Search products..." onkeydown="if(event.key==='Enter')loadWCProducts()" style="padding:7px 10px 7px 32px;border:1.5px solid var(--border-color,#ddd);border-radius:7px;font-size:13px;outline:none;width:180px;box-sizing:border-box;"></div>
            <button onclick="loadWCProducts()" style="background:#1A4325;color:white;border:none;padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('r')} Load Products</button>
            <button onclick="renderWCSync(document.getElementById('wc-content'))" style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:8px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('upload')} Sync / Import</button>
        </div>
    </div>
    <div id="wc-products-table" style="font-size:13px;color:var(--text-muted,#888);padding:20px;text-align:center;">
        <span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading products...
    </div>`;
    loadWCProducts();
}

function renderWCSync(el) {
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin:0;">${icon('p')} Sync / Import Products</h3>
            <button onclick="renderWCProducts(document.getElementById('wc-content'))" style="background:var(--card-bg,white);border:1.5px solid var(--border-color,#ddd);padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">← Back to Products</button>
        </div>
        <p style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;">Push ERP inventory items to WooCommerce, or import products from WooCommerce into ERP inventory.</p>
        <div id="wc-products-info" style="margin-bottom:14px;font-size:13px;color:var(--text-muted,#666);">
            ${icon('g')} <strong>${db.inventory.length}</strong> items in inventory
        </div>
        <div style="display:flex;gap:10px;margin-bottom:14px;">
            <button onclick="syncWCProducts()" style="background:#2E7D32;color:white;border:none;padding:12px 28px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:700;">${icon('upload')} Push to WooCommerce</button>
            <button onclick="importWCProducts()" style="background:#1565C0;color:white;border:none;padding:12px 28px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:700;">${icon('download')} Import from WooCommerce</button>
        </div>
        <div id="wc-products-result" style="margin-top:14px;"></div>
    </div>`;
}

async function syncWCProducts() {
    const btns = document.querySelectorAll('#wc-content button');
    const resultEl = document.getElementById('wc-products-result');
    if (!resultEl) return;
    btns.forEach(b => { b.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Syncing...'; b.disabled = true; });
    resultEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Pushing products to WooCommerce...</span>';
    try {
        const d = await wcFetch('POST', '/sync/products');
        resultEl.innerHTML = `<span style="color:#2E7D32;font-size:13px;font-weight:600;">${icon('t')} ` + escapeHtml(d.message) + `</span>`;
        toast('Products synced');
    } catch (e) {
        resultEl.innerHTML = `<span style="color:#c62828;font-size:13px;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
        toast('Sync failed: ' + e.message, 'error');
    }
    btns.forEach(b => { b.disabled = false; });
}

async function importWCProducts() {
    const btns = document.querySelectorAll('#wc-content button');
    const resultEl = document.getElementById('wc-products-result');
    if (!resultEl) return;
    btns.forEach(b => { b.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Importing...'; b.disabled = true; });
    resultEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Importing products from WooCommerce...</span>';
    try {
        const d = await wcFetch('POST', '/sync/products/import');
        resultEl.innerHTML = `<span style="color:#2E7D32;font-size:13px;font-weight:600;">${icon('t')} ` + escapeHtml(d.message) + `</span>`;
        toast('Products imported');
    } catch (e) {
        resultEl.innerHTML = `<span style="color:#c62828;font-size:13px;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
        toast('Import failed: ' + e.message, 'error');
    }
    btns.forEach(b => { b.disabled = false; });
}

async function loadWCProducts() {
    const table = document.getElementById('wc-products-table');
    if (!table) return;
    const search = document.getElementById('wc-prod-search')?.value || '';
    table.innerHTML = '<span style="color:#888;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading products...</span>';
    try {
        const d = await wcFetch('GET', '/products?per_page=100&search=' + encodeURIComponent(search));
        const products = d.products || [];
        if (!products.length) {
            table.innerHTML = '<span style="color:var(--text-muted,#888);">No products found' + (search ? ' for "' + escapeHtml(search) + '"' : '') + '</span>';
            return;
        }
        table.innerHTML = `<div style="overflow-x:auto;"><table class="data-table" style="width:100%;font-size:13px;">
            <thead><tr><th>Image</th><th>Name</th><th>SKU</th><th>Price</th><th>Stock</th><th>Categories</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>${products.map(p => {
                const img = p.images?.[0]?.src || '';
                const cat = (p.categories||[]).map(c => c.name).join(', ');
                const stockColor = p.stock_status === 'instock' ? '#2E7D32' : (p.stock_status === 'outofstock' ? '#c62828' : '#e65100');
                return `<tr>
                    <td>${img ? '<img src="' + escapeHtml(wcImgSrc(img)) + '" style="width:40px;height:40px;object-fit:cover;border-radius:4px;" onerror="if(!this.dataset.wcR){this.dataset.wcR=\'1\';this.src=this.dataset.wcO}else if(this.src!==_wcNoImg)this.src=_wcNoImg" data-wc-o="' + escapeHtml(img) + '">' : '—'}</td>
                    <td><strong>${escapeHtml(p.name||'')}</strong></td>
                    <td style="font-family:monospace;font-size:12px;">${escapeHtml(p.sku||'') || '—'}</td>
                    <td>${p.regular_price ? parseFloat(p.regular_price).toLocaleString()+' EGP' : '—'}</td>
                    <td><span style="color:${stockColor};font-weight:600;">${escapeHtml(p.stock_status||'—')}</span>${p.stock_quantity != null ? ' ('+p.stock_quantity+')' : ''}</td>
                    <td style="font-size:12px;">${escapeHtml(cat) || '—'}</td>
                    <td><span style="text-transform:capitalize;font-size:11px;">${escapeHtml(p.status||'—')}</span></td>
                    <td style="white-space:nowrap;">
                        <button onclick="editWCProduct('${p.id}')" style="background:#1565C0;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;">Edit</button>
                        <button onclick="duplicateWCProduct('${p.id}')" style="background:#ff9800;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;">Dup</button>
                        <button onclick="deleteWCProduct('${p.id}')" style="background:#c62828;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;">Del</button>
                    </td>
                </tr>`;
            }).join('')}</tbody>
        </table></div>
        <div style="margin-top:8px;font-size:12px;color:var(--text-muted,#888);">${products.length} product(s) loaded</div>`;
    } catch (e) {
        table.innerHTML = `<span style="color:#c62828;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
    }
}

async function editWCProduct(id) {
    try {
        const d = await wcFetch('GET', '/products/' + id);
        const p = d.product;
        if (!p || !p.id) { toast('Product not found', 'error'); return; }
        const images = p.images || [];
        const categories = (p.categories || []).map(c => c.name).join(', ');
        const tags = (p.tags || []).map(t => t.name).join(', ');
        const dim = p.dimensions || {};
        const html = `
        <div style="background:var(--card-bg,white);border-radius:12px;max-width:800px;width:100%;max-height:90vh;overflow-y:auto;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:2px solid #1A4325;position:sticky;top:0;background:var(--card-bg,white);z-index:1;">
                <h2 style="margin:0;font-size:18px;color:var(--text-color,#1A4325);">${icon('e')} Edit: ${escapeHtml(p.name||'')}</h2>
                <button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#888);line-height:1;">×</button>
            </div>
            <div style="padding:20px 24px;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Product Name</label>
                        <input id="wcp-name" type="text" value="${escapeHtml(p.name||'')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">SKU</label>
                        <input id="wcp-sku" type="text" value="${escapeHtml(p.sku||'')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Status</label>
                        <select id="wcp-status" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                            <option value="publish" ${p.status==='publish'?'selected':''}>Published</option>
                            <option value="draft" ${p.status==='draft'?'selected':''}>Draft</option>
                            <option value="pending" ${p.status==='pending'?'selected':''}>Pending</option>
                            <option value="private" ${p.status==='private'?'selected':''}>Private</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Regular Price</label>
                        <input id="wcp-price" type="number" step="0.01" value="${p.regular_price||''}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Sale Price</label>
                        <input id="wcp-sale" type="number" step="0.01" value="${p.sale_price||''}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Featured</label>
                        <select id="wcp-featured" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                            <option value="true" ${p.featured?'selected':''}>Yes</option>
                            <option value="false" ${!p.featured?'selected':''}>No</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Catalog Visibility</label>
                        <select id="wcp-visibility" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                            <option value="visible" ${(p.catalog_visibility||'visible')==='visible'?'selected':''}>Shop & Search</option>
                            <option value="catalog" ${p.catalog_visibility==='catalog'?'selected':''}>Shop only</option>
                            <option value="search" ${p.catalog_visibility==='search'?'selected':''}>Search only</option>
                            <option value="hidden" ${p.catalog_visibility==='hidden'?'selected':''}>Hidden</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Stock Status</label>
                        <select id="wcp-stock-status" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                            <option value="instock" ${p.stock_status==='instock'?'selected':''}>In Stock</option>
                            <option value="outofstock" ${p.stock_status==='outofstock'?'selected':''}>Out of Stock</option>
                            <option value="onbackorder" ${p.stock_status==='onbackorder'?'selected':''}>On Backorder</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Stock Qty</label>
                        <input id="wcp-stock-qty" type="number" value="${p.stock_quantity??''}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Weight</label>
                        <input id="wcp-weight" type="text" value="${escapeHtml(p.weight||'')}" placeholder="kg" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
                        <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Length</label>
                        <input id="wcp-dim-l" type="text" value="${escapeHtml(String(dim.length||''))}" placeholder="cm" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;"></div>
                        <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Width</label>
                        <input id="wcp-dim-w" type="text" value="${escapeHtml(String(dim.width||''))}" placeholder="cm" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;"></div>
                        <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Height</label>
                        <input id="wcp-dim-h" type="text" value="${escapeHtml(String(dim.height||''))}" placeholder="cm" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;"></div>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Categories</label>
                        <select id="wcp-categories" multiple style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:7px 10px;border-radius:7px;font-size:13px;outline:none;min-height:80px;">
                            <option value="">— Loading categories —</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Shipping Class</label>
                        <select id="wcp-shipping-class" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;">
                            <option value="">— No shipping class —</option>
                        </select>
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Images</label>
                        <div id="wc-images-preview" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px;">${images.filter(i => i.src).map((i,idx) => `
                            <div data-wc-img-idx="${idx}" style="position:relative;display:inline-block;">
                                <img src="${escapeHtml(wcImgSrc(i.src))}" style="width:80px;height:80px;object-fit:cover;border-radius:6px;border:1.5px solid var(--border-color,#ddd);" onerror="if(!this.dataset.wcR){this.dataset.wcR='1';this.src=this.dataset.wcO}else if(this.src!==_wcNoImg)this.src=_wcNoImg" data-wc-o="${escapeHtml(i.src)}">
                                <span onclick="removeWCImage(${idx})" style="position:absolute;top:-7px;right:-7px;background:#c62828;color:white;border-radius:50%;width:20px;height:20px;font-size:13px;line-height:20px;text-align:center;cursor:pointer;box-shadow:0 2px 4px rgba(0,0,0,.3);font-weight:700;">×</span>
                            </div>
                        `).join('')}</div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                            <button onclick="wcPickLibraryImage()" style="background:#5c6bc0;color:white;border:none;padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('?')} Library</button>
                            <button onclick="wcUploadPCImage()" style="background:#1565C0;color:white;border:none;padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('m')} Upload</button>
                            <button onclick="wcBrowseWooImages()" style="background:#e65100;color:white;border:none;padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('?')} WC Images</button>
                            <input id="wcp-new-image-url" type="text" placeholder="Paste image URL..." style="flex:1;min-width:140px;border:1.5px solid var(--border-color,#ddd);padding:7px 10px;border-radius:6px;font-size:13px;outline:none;">
                            <button onclick="addWCImage()" style="background:#1A4325;color:white;border:none;padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('h')} URL</button>
                        </div>
                        <input id="wcp-images-json" type="hidden" value='${escapeHtml(JSON.stringify(images.map(i => ({ id: i.id || null, src: i.src }))))}'>
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Description</label>
                        <div id="wcp-description" contenteditable="true" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:13px;min-height:80px;background:var(--card-bg,#fff);color:var(--text-color,#333);line-height:1.6;outline:none;overflow-y:auto;white-space:pre-wrap;word-wrap:break-word;">${escapeHtml(p.description||'')}</div>
                    </div>
                    <div style="grid-column:1/-1;">
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Short Description</label>
                        <div id="wcp-short-desc" contenteditable="true" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:13px;min-height:60px;background:var(--card-bg,#fff);color:var(--text-color,#333);line-height:1.6;outline:none;overflow-y:auto;white-space:pre-wrap;word-wrap:break-word;">${escapeHtml(p.short_description||'')}</div>
                    </div>
                    <div>
                        <label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Tags</label>
                        <textarea id="wcp-tags" rows="5" placeholder="comma-separated (e.g. tag1, tag2, tag3)" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:7px 10px;border-radius:7px;font-size:13px;outline:none;resize:vertical;font-family:inherit;">${escapeHtml(tags)}</textarea>
                    </div>
                    ${p.type === 'variable' ? `<div id="wc-variations-section" style="grid-column:1/-1;margin-top:8px;"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><h4 style="font-size:14px;color:var(--text-color,#1A4325);margin:0;">${icon('g')} Variations</h4><button onclick="wcAddVariation(' + p.id + ')" style="background:#2E7D32;color:white;border:none;padding:5px 12px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;">${icon('h')} Add Variation</button></div><div id="wc-variations-loading" style="color:var(--text-muted,#888);font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading variations...</div><div id="wc-variations-table"></div></div>` : ''}
                </div>
            </div>
            <div style="padding:12px 24px;border-top:1px solid var(--border-color,#eee);display:flex;gap:10px;justify-content:flex-end;position:sticky;bottom:0;background:var(--card-bg,white);">
                <button onclick="closeModalShell()" style="background:var(--card-bg,white);border:1.5px solid var(--border-color,#ccc);padding:9px 22px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;color:var(--text-color,#333);">Cancel</button>
                <button onclick="saveWCProduct('${p.id}')" style="background:#1A4325;color:white;border:none;padding:9px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('s')} Save to WooCommerce</button>
            </div>
        </div>`;
        openModalShell(html);
        _wcEditImages = (p.images||[]).map(i => ({ id: i.id || null, src: i.src })).filter(i => i.src);
        document.getElementById('wcp-images-json').value = JSON.stringify(_wcEditImages);
        loadWCShippingClasses(p.shipping_class||'');
        loadWCCategories(p.categories||[]);
        if (p.type === 'variable') loadWCVariations(p.id);
    } catch (e) {
        toast('Failed to load product details: ' + e.message, 'error');
    }
}

async function duplicateWCProduct(id) {
    if (!confirm('Duplicate WooCommerce product #' + id + '?')) return;
    try {
        const btn = event?.target;
        if (btn) { btn.textContent = '...'; btn.disabled = true; }
        const d = await wcFetch('POST', '/products/' + id + '/duplicate');
        toast(`${icon('t')} Product duplicated as #` + (d.product?.id || ''));
        loadWCProducts();
    } catch (e) {
        toast(`${icon('x')} Duplicate failed: ` + e.message, 'error');
    }
}

async function deleteWCProduct(id) {
    try {
        const btn = event?.target;
        if (btn) { btn.textContent = '...'; btn.disabled = true; }
        await wcFetch('DELETE', '/products/' + id);
        toast(`${icon('t')} Product #` + id + ' deleted');
        loadWCProducts();
    } catch (e) {
        toast(`${icon('x')} Delete failed: ` + e.message, 'error');
    }
}

async function loadWCShippingClasses(selected) {
    try {
        const d = await wcFetch('GET', '/shipping_classes');
        _wcShippingClasses = d.shipping_classes || [];
        const sel = document.getElementById('wcp-shipping-class');
        if (!sel) return;
        sel.innerHTML = '<option value="">— No shipping class —</option>'
            + _wcShippingClasses.map(sc => {
                const slug = (()=>{try{return decodeURIComponent(sc.slug);}catch(e){return sc.slug;}})();
                const selDecoded = (()=>{try{return decodeURIComponent(selected||'');}catch(e){return selected||'';}})();
                return '<option value="' + escapeHtml(sc.slug) + '"' + (slug === selDecoded ? ' selected' : '') + '>'
                    + escapeHtml(sc.name) + '</option>';
            }).join('');
        if (selected && !_wcShippingClasses.find(sc => {
            try { return decodeURIComponent(sc.slug) === decodeURIComponent(selected); }
            catch(e) { return sc.slug === selected; }
        })) {
            sel.innerHTML += '<option value="' + escapeHtml(selected) + '" selected>' + escapeHtml(selected) + '</option>';
        }
    } catch (e) {
        console.warn('Failed to load shipping classes:', e.message);
    }
}

async function loadWCCategories(selected) {
    try {
        const d = await wcFetch('GET', '/products/categories');
        _wcCategories = d.categories || [];
        const sel = document.getElementById('wcp-categories');
        if (!sel) return;
        const selectedIds = (selected||[]).map(c => c.id);
        sel.innerHTML = _wcCategories.map(cat =>
            '<option value="' + cat.id + '"' + (selectedIds.includes(cat.id) ? ' selected' : '') + '>'
            + escapeHtml(cat.name) + (cat.count != null ? ' (' + cat.count + ')' : '') + '</option>'
        ).join('');
    } catch (e) {
        console.warn('Failed to load categories:', e.message);
        const sel = document.getElementById('wcp-categories');
        if (sel) sel.innerHTML = '<option value="">— Failed to load —</option>';
    }
}

function wcPickLibraryImage() {
    if (typeof openImagePicker !== 'function') {
        toast('Image library not available', 'error');
        return;
    }
    openImagePicker(function(images) {
        images.forEach(function(img) {
            _wcEditImages.push({ id: null, src: img.data });
        });
        renderWCImages();
        document.getElementById('wcp-images-json').value = JSON.stringify(_wcEditImages);
    });
}

function wcUploadPCImage() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = function(e) {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function(ev) {
            const dataUrl = ev.target.result;
            _wcEditImages.push({ id: null, src: dataUrl });
            renderWCImages();
            document.getElementById('wcp-images-json').value = JSON.stringify(_wcEditImages);
        };
        reader.readAsDataURL(file);
    };
    input.click();
}

function addWCImage() {
    const input = document.getElementById('wcp-new-image-url');
    const url = input?.value.trim();
    if (!url) { toast('Enter an image URL', 'warn'); return; }
    _wcEditImages.push({ id: null, src: url });
    input.value = '';
    renderWCImages();
    document.getElementById('wcp-images-json').value = JSON.stringify(_wcEditImages);
}

async function wcBrowseWooImages() {
    var overlay = document.createElement('div');
    overlay.id = 'wc-img-browse-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;';
    overlay.innerHTML = '<div style="background:var(--card-bg,white);border-radius:14px;padding:40px;text-align:center;"><div style="width:40px;height:40px;margin:0 auto 12px;border:4px solid var(--border-color,rgba(0,0,0,.07));border-top-color:var(--accent-green,#2E7D32);border-radius:50%;animation:spin .7s linear infinite;"></div><div style="color:var(--text-muted,#888);font-size:14px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading media library...</div></div>';
    overlay.addEventListener('mousedown', function(e) { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    try {
        var d = await wcFetch('GET', '/media?per_page=200');
        var images = (d.media || []).map(function(m) { return { id: m.id, src: m.src, name: m.title || m.alt || 'Untitled' }; });
        if (!images.length) { overlay.remove(); toast('No WordPress media found', 'warn'); return; }
        overlay.innerHTML = '<div style="background:var(--card-bg,white);border-radius:14px;padding:24px;max-width:760px;width:100%;max-height:85vh;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,.3);">'
            + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-shrink:0;">'
            + `<h3 style="color:var(--text-color,#1A4325);font-size:16px;">${icon('?')} WordPress Media Library</h3>`
            + '<button onclick="document.getElementById(\'wc-img-browse-overlay\').remove()" style="background:none;border:none;font-size:24px;cursor:pointer;color:var(--text-muted,#aaa);line-height:1;">×</button>'
            + '</div>'
            + '<div id="wc-img-browse-grid" style="flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:4px;">'
            + images.map(function(img) {
                return '<div onclick="wcToggleBrowseImg(this,\'' + encodeURIComponent(img.src) + '\',\'' + escapeHtml(img.name.replace(/'/g,"\\'")) + '\',' + (img.id || 'null') + ')" class="wc-browse-img-card" data-src="' + encodeURIComponent(img.src) + '" data-sel="0" style="cursor:pointer;border:2px solid var(--border-color,#e0e0e0);border-radius:10px;overflow:hidden;background:var(--card-bg,white);transition:.15s;position:relative;min-height:120px;">'
                + '<div class="img-loader" style="position:relative;width:100%;padding-bottom:100%;height:0;overflow:hidden;"><img src="' + escapeHtml(wcImgSrc(img.src)) + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;" onerror="if(!this.dataset.wcR){this.dataset.wcR=\'1\';this.src=this.dataset.wcO}else this.src=\'' + _wcNoImg.replace(/'/g,"\\'") + '\'" data-wc-o="' + escapeHtml(img.src) + '"></div>'
                + '<div style="padding:6px 8px;font-size:11px;font-weight:600;color:var(--text-color,#1A4325);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(img.name) + '</div>'
                + `<div class="wc-browse-ck" style="display:none;position:absolute;top:6px;right:6px;width:24px;height:24px;background:#2E7D32;border-radius:50%;color:white;font-size:14px;line-height:24px;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.3);">${icon('t')}</div>`
                + '</div>';
            }).join('')
            + '</div>'
            + '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-shrink:0;border-top:1px solid var(--border-color,#eee);padding-top:14px;">'
            + '<button onclick="document.getElementById(\'wc-img-browse-overlay\').remove()" style="background:var(--card-bg,white);border:1.5px solid var(--border-color,#ddd);padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;color:var(--text-color,#333);">Cancel</button>'
            + '<button onclick="wcConfirmBrowseImg()" id="wc-browse-use-btn" style="background:#1A4325;color:white;border:none;padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;display:none;">Use Selected</button>'
            + '</div>'
            + '</div>';
        window._wcBrowseSelected = [];
    } catch (e) {
        overlay.remove();
        toast('Failed to load media library: ' + e.message, 'error');
    }
}

function wcToggleBrowseImg(el, encodedSrc, name, id) {
    var src = decodeURIComponent(encodedSrc);
    var sel = window._wcBrowseSelected || [];
    var idx = -1;
    for (var i = 0; i < sel.length; i++) { if (sel[i].src === src) { idx = i; break; } }
    if (idx > -1) {
        sel.splice(idx, 1);
    } else {
        sel.push({ id: id, src: src, name: name });
    }
    window._wcBrowseSelected = sel;
    var cards = document.querySelectorAll('.wc-browse-img-card');
    cards.forEach(function(c) {
        var cSrc = decodeURIComponent(c.dataset.src || '');
        var isSel = sel.some(function(s) { return s.src === cSrc; });
        c.dataset.sel = isSel ? '1' : '0';
        c.style.borderColor = isSel ? '#2E7D32' : 'var(--border-color,#e0e0e0)';
        c.style.boxShadow = isSel ? '0 0 0 3px rgba(46,125,50,.3)' : 'none';
        var ck = c.querySelector('.wc-browse-ck');
        if (ck) ck.style.display = isSel ? 'block' : 'none';
    });
    var btn = document.getElementById('wc-browse-use-btn');
    if (btn) {
        btn.style.display = sel.length ? 'inline-block' : 'none';
        btn.textContent = 'Use Selected (' + sel.length + ')';
    }
}

document.addEventListener('mouseover', function(e) {
    var card = e.target.closest('.wc-browse-img-card');
    if (card && card.dataset.sel !== '1') {
        card.style.borderColor = '#2E7D32';
    }
});
document.addEventListener('mouseout', function(e) {
    var card = e.target.closest('.wc-browse-img-card');
    if (card && card.dataset.sel !== '1') {
        card.style.borderColor = 'var(--border-color,#e0e0e0)';
    }
});

function wcConfirmBrowseImg() {
    var sel = window._wcBrowseSelected || [];
    if (!sel.length) return;
    sel.forEach(function(img) {
        _wcEditImages.push({ id: img.id || null, src: img.src });
    });
    renderWCImages();
    document.getElementById('wcp-images-json').value = JSON.stringify(_wcEditImages);
    var o = document.getElementById('wc-img-browse-overlay');
    if (o) o.remove();
    toast('Added ' + sel.length + ' image(s)');
    window._wcBrowseSelected = null;
}

function removeWCImage(idx) {
    _wcEditImages.splice(idx, 1);
    renderWCImages();
    document.getElementById('wcp-images-json').value = JSON.stringify(_wcEditImages);
}

function renderWCImages() {
    const container = document.getElementById('wc-images-preview');
    if (!container) return;
    container.innerHTML = _wcEditImages.map((img, idx) =>
        '<div data-wc-img-idx="' + idx + '" style="position:relative;display:inline-block;">'
        + '<img src="' + escapeHtml(wcImgSrc(img.src)) + '" style="width:80px;height:80px;object-fit:cover;border-radius:6px;border:1.5px solid var(--border-color,#ddd);" onerror="if(!this.dataset.wcR){this.dataset.wcR=\'1\';this.src=this.dataset.wcO}else if(this.src!==_wcNoImg)this.src=_wcNoImg" data-wc-o="' + escapeHtml(img.src) + '">'
        + '<span onclick="removeWCImage(' + idx + ')" style="position:absolute;top:-7px;right:-7px;background:#c62828;color:white;border-radius:50%;width:20px;height:20px;font-size:13px;line-height:20px;text-align:center;cursor:pointer;box-shadow:0 2px 4px rgba(0,0,0,.3);font-weight:700;">×</span>'
        + '</div>'
    ).join('');
}

async function loadWCVariations(productId) {
    try {
        const d = await wcFetch('GET', '/products/' + productId + '/variations');
        const variations = d.variations || [];
        document.getElementById('wc-variations-loading').style.display = 'none';
        const container = document.getElementById('wc-variations-table');
        if (!variations.length) {
            container.innerHTML = '<div style="color:var(--text-muted,#888);font-size:13px;padding:10px 0;">No variations found.</div>';
            return;
        }
        container.innerHTML = `<div style="overflow-x:auto;max-height:400px;overflow-y:auto;border:1px solid var(--border-color,#ddd);border-radius:6px;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead><tr style="background:var(--card-bg,#f5f7f6);position:sticky;top:0;">
                <th style="padding:6px 8px;text-align:left;">Attributes</th>
                <th style="padding:6px 8px;text-align:left;">SKU</th>
                <th style="padding:6px 8px;text-align:right;">Price</th>
                <th style="padding:6px 8px;text-align:right;">Sale</th>
                <th style="padding:6px 8px;text-align:center;">Stock</th>
                <th style="padding:6px 8px;text-align:center;">Status</th>
                <th style="padding:6px 8px;text-align:left;">Description</th>
                <th style="padding:6px 8px;text-align:center;">Action</th>
            </tr></thead>
            <tbody>${variations.map(v => {
                const varAttrs = v.attributes || [];
                const vid = v.id;
                return `<tr data-var-id="${vid}" style="border-bottom:1px solid var(--border-color,#eee);">
                    <td style="padding:5px 8px;">
                        <div id="wc-var-${vid}-attrs">${varAttrs.map((a, ai) =>
                            '<div style="display:flex;gap:3px;margin-bottom:2px;align-items:center;">'
                            + '<input id="wc-var-' + vid + '-attr-name-' + ai + '" type="text" value="' + escapeHtml(a.name||'') + '" placeholder="name" style="width:50px;border:1px solid var(--border-color,#ddd);padding:2px 4px;border-radius:3px;font-size:11px;outline:none;">'
                            + '<span style="color:var(--text-muted,#888);font-size:11px;">:</span>'
                            + '<input id="wc-var-' + vid + '-attr-val-' + ai + '" type="text" value="' + escapeHtml(a.option||'') + '" placeholder="value" style="width:55px;border:1px solid var(--border-color,#ddd);padding:2px 4px;border-radius:3px;font-size:11px;outline:none;">'
                            + '<span onclick="wcRemoveVarAttr(' + vid + ',' + ai + ')" style="cursor:pointer;color:#c62828;font-size:13px;font-weight:700;line-height:1;">×</span>'
                            + '</div>'
                        ).join('')}
                        <span onclick="wcAddVarAttr(${vid})" style="cursor:pointer;color:#1565C0;font-size:11px;font-weight:600;">＋ Add</span>
                    </td>
                    <td style="padding:5px 8px;"><input id="wcp-var-${vid}-sku" type="text" value="${escapeHtml(v.sku||'')}" style="width:70px;border:1px solid var(--border-color,#ddd);padding:4px 6px;border-radius:4px;font-size:12px;outline:none;"></td>
                    <td style="padding:5px 8px;"><input id="wcp-var-${vid}-price" type="number" step="0.01" value="${v.regular_price||''}" style="width:65px;border:1px solid var(--border-color,#ddd);padding:4px 6px;border-radius:4px;font-size:12px;outline:none;text-align:right;"></td>
                    <td style="padding:5px 8px;"><input id="wcp-var-${vid}-sale" type="number" step="0.01" value="${v.sale_price||''}" style="width:65px;border:1px solid var(--border-color,#ddd);padding:4px 6px;border-radius:4px;font-size:12px;outline:none;text-align:right;"></td>
                    <td style="padding:5px 8px;"><input id="wcp-var-${vid}-stock" type="number" value="${v.stock_quantity??''}" style="width:50px;border:1px solid var(--border-color,#ddd);padding:4px 6px;border-radius:4px;font-size:12px;outline:none;text-align:center;"></td>
                    <td style="padding:5px 8px;"><select id="wcp-var-${vid}-status" style="border:1px solid var(--border-color,#ddd);padding:4px 4px;border-radius:4px;font-size:11px;outline:none;">
                        <option value="instock" ${(v.stock_status||'instock')==='instock'?'selected':''}>In Stock</option>
                        <option value="outofstock" ${v.stock_status==='outofstock'?'selected':''}>Out of Stock</option>
                        <option value="onbackorder" ${v.stock_status==='onbackorder'?'selected':''}>Backorder</option>
                    </select></td>
                    <td style="padding:5px 8px;"><input id="wcp-var-${vid}-desc" type="text" value="${escapeHtml(v.description||'')}" style="width:120px;border:1px solid var(--border-color,#ddd);padding:4px 6px;border-radius:4px;font-size:12px;outline:none;" placeholder="description"></td>
                    <td style="padding:5px 8px;text-align:center;"><span onclick="wcDeleteVariation('${productId}',${vid})" style="cursor:pointer;color:#c62828;font-size:15px;font-weight:700;line-height:1;" title="Delete variation">${icon('k')}</span></td>
                </tr>`;
            }).join('')}</tbody>
        </table></div>
        <div style="margin-top:6px;font-size:11px;color:var(--text-muted,#888);">${variations.length} variation(s) — edit fields above, they save with the main product.</div>`;
    } catch (e) {
        const loading = document.getElementById('wc-variations-loading');
        if (loading) loading.innerHTML = `<span style="color:#c62828;font-size:12px;">${icon('x')} Failed to load variations: ` + escapeHtml(e.message) + `</span>`;
    }
}

function wcAddVarAttr(vid) {
    const container = document.getElementById('wc-var-' + vid + '-attrs');
    if (!container) return;
    const ai = container.children.length;
    const div = document.createElement('div');
    div.style.cssText = 'display:flex;gap:3px;margin-bottom:2px;align-items:center;';
    div.innerHTML = '<input id="wc-var-' + vid + '-attr-name-' + ai + '" type="text" placeholder="name" style="width:50px;border:1px solid var(--border-color,#ddd);padding:2px 4px;border-radius:3px;font-size:11px;outline:none;">'
        + '<span style="color:var(--text-muted,#888);font-size:11px;">:</span>'
        + '<input id="wc-var-' + vid + '-attr-val-' + ai + '" type="text" placeholder="value" style="width:55px;border:1px solid var(--border-color,#ddd);padding:2px 4px;border-radius:3px;font-size:11px;outline:none;">'
        + '<span onclick="wcRemoveVarAttr(' + vid + ',' + ai + ')" style="cursor:pointer;color:#c62828;font-size:13px;font-weight:700;line-height:1;">×</span>';
    container.appendChild(div);
}

function wcRemoveVarAttr(vid, idx) {
    const container = document.getElementById('wc-var-' + vid + '-attrs');
    if (!container) return;
    const children = container.children;
    for (let i = idx + 1; i < children.length; i++) {
        const nameInput = children[i].querySelector('input[id*="-attr-name-"]');
        const valInput = children[i].querySelector('input[id*="-attr-val-"]');
        if (nameInput) nameInput.id = 'wc-var-' + vid + '-attr-name-' + (i - 1);
        if (valInput) valInput.id = 'wc-var-' + vid + '-attr-val-' + (i - 1);
        const delSpan = children[i].querySelector('span:last-child');
        if (delSpan) delSpan.setAttribute('onclick', 'wcRemoveVarAttr(' + vid + ',' + (i - 1) + ')');
    }
    if (children[idx]) children[idx].remove();
}

async function saveWCProduct(id) {
    const btn = document.querySelector('#app-modal-overlay button:last-of-type');
    if (btn) { btn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Saving...'; btn.disabled = true; }
    const _wcDecodeEntities = function _wcDecodeEntities(s){
        if (!s) return s;
        return String(s).replace(/&#0*39;|&#x0*27;/gi, "'").replace(/&quot;/gi, '"').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
    };
    const name = document.getElementById('wcp-name')?.value.trim();
    if (!name) { toast('Product name is required', 'error'); if (btn) { btn.textContent = `${icon('s')} Save to WooCommerce`; btn.disabled = false; } return; }
    const catSel = document.getElementById('wcp-categories');
    const categories = catSel ? Array.from(catSel.selectedOptions).map(o => o.value).filter(Boolean) : [];
    const tags = (document.getElementById('wcp-tags')?.value || '').split(',').map(s => s.trim()).filter(Boolean);
    const imagesJson = document.getElementById('wcp-images-json')?.value;
    let images = [];
    try { images = JSON.parse(imagesJson || '[]'); } catch { images = _wcEditImages; }
    images = images.filter(Boolean);
    images = images.filter(img => img.id || img.src);
    (async()=>{try{const scEl=document.getElementById('wcp-shipping-class');const scV=scEl?.value;const chars=Array.from(scV||'').map(c=>'U+' + c.charCodeAt(0).toString(16).padStart(4,'0')).join(' ');await fetch('/api/debug/log',{method:'POST',headers:{'Content-Type':'application/json','x-auth-token':(typeof DbClient.getToken==='function'?DbClient.getToken():'')},body:JSON.stringify({msg:'[WC SAVE] sc_value='+JSON.stringify(scV)+' sc_type='+(typeof scV)+' sc_len='+((scV||'').length)+' chars='+chars})});}catch(e){console.warn(e);}})();
    const payload = {
        name,
        sku: document.getElementById('wcp-sku')?.value.trim() || '',
        regular_price: document.getElementById('wcp-price')?.value || '',
        sale_price: document.getElementById('wcp-sale')?.value || '',
        description: _wcDecodeEntities(document.getElementById('wcp-description')?.innerHTML || ''),
        short_description: _wcDecodeEntities(document.getElementById('wcp-short-desc')?.innerHTML || ''),
        status: document.getElementById('wcp-status')?.value || 'draft',
        featured: document.getElementById('wcp-featured')?.value === 'true',
        catalog_visibility: document.getElementById('wcp-visibility')?.value || 'visible',
        stock_status: document.getElementById('wcp-stock-status')?.value || 'instock',
        stock_quantity: parseInt(document.getElementById('wcp-stock-qty')?.value) || null,
        weight: document.getElementById('wcp-weight')?.value || '',
        dimensions: {
            length: document.getElementById('wcp-dim-l')?.value || '',
            width: document.getElementById('wcp-dim-w')?.value || '',
            height: document.getElementById('wcp-dim-h')?.value || ''
        },
        shipping_class: (function(){ const v = document.getElementById('wcp-shipping-class')?.value; console.log('[WC SAVE] shipping_class dropdown value type=' + typeof v + ' len=' + (v||'').length + ' hex=' + Array.from(v||'').map(c=>'0x'+c.charCodeAt(0).toString(16)).join(' ')); try { return decodeURIComponent(v || ''); } catch(e) { return v || ''; } })(),
        categories: categories.map(n => ({ id: parseInt(n, 10) })),
        tags: tags.map(n => ({ name: n })),
        images: images.map(img => img.id ? { id: img.id } : { src: img.src })
    };
    const scFound = _wcShippingClasses.find(sc => {
        try { return decodeURIComponent(sc.slug) === payload.shipping_class; }
        catch(e) { return sc.slug === payload.shipping_class; }
    });
    if (scFound) {
        payload.shipping_class_id = scFound.id;
    }
    if (!payload.sku) delete payload.sku;
    if (!payload.sale_price) delete payload.sale_price;
    if (payload.stock_quantity === null) delete payload.stock_quantity;
    if (!payload.weight) delete payload.weight;
    if (!payload.dimensions.length && !payload.dimensions.width && !payload.dimensions.height) delete payload.dimensions;
    
    try {
        const d = await wcFetch('PUT', '/products/' + id, payload);
        const varRows = document.querySelectorAll('[data-var-id]');
        for (const row of varRows) {
            const vid = row.dataset.varId;
            const attrsContainer = document.getElementById('wc-var-' + vid + '-attrs');
            const attributes = [];
            if (attrsContainer) {
                const attrDivs = attrsContainer.querySelectorAll('div');
                attrDivs.forEach(div => {
                    const nameInput = div.querySelector('input[id*="-attr-name-"]');
                    const valInput = div.querySelector('input[id*="-attr-val-"]');
                    const n = nameInput?.value.trim();
                    const v = valInput?.value.trim();
                    if (n || v) attributes.push({ name: n || '', option: v || '' });
                });
            }
            const varPayload = {
                sku: document.getElementById('wcp-var-' + vid + '-sku')?.value.trim() || '',
                regular_price: document.getElementById('wcp-var-' + vid + '-price')?.value || '',
                sale_price: document.getElementById('wcp-var-' + vid + '-sale')?.value || '',
                stock_quantity: parseInt(document.getElementById('wcp-var-' + vid + '-stock')?.value) || null,
                stock_status: document.getElementById('wcp-var-' + vid + '-status')?.value || 'instock',
                description: document.getElementById('wcp-var-' + vid + '-desc')?.value || '',
                attributes
            };
            if (!varPayload.sku) delete varPayload.sku;
            if (!varPayload.sale_price) delete varPayload.sale_price;
            if (varPayload.stock_quantity === null) delete varPayload.stock_quantity;
            await wcFetch('PUT', '/products/' + id + '/variations/' + vid, varPayload);
        }
        toast(`${icon('t')} Product "` + (d.product?.name || name) + '" saved' + (varRows.length ? ' (' + varRows.length + ' variation(s) updated)' : ''));
        closeModalShell();
        loadWCProducts();
    } catch (e) {
        toast(`${icon('x')} Save failed: ` + e.message, 'error');
    }
    if (btn) { btn.textContent = `${icon('s')} Save to WooCommerce`; btn.disabled = false; }
}

async function wcAddVariation(productId) {
    if (!confirm('Add a new variation to this product?')) return;
    try {
        const d = await wcFetch('POST', '/products/' + productId + '/variations', {
            regular_price: '0',
            stock_quantity: null,
            stock_status: 'instock',
            attributes: []
        });
        toast(`${icon('t')} Variation #` + (d.variation?.id || '') + ' added');
        loadWCVariations(productId);
    } catch (e) {
        toast(`${icon('x')} Failed to add variation: ` + e.message, 'error');
    }
}

async function wcDeleteVariation(productId, vid) {
    try {
        await wcFetch('DELETE', '/products/' + productId + '/variations/' + vid);
        toast(`${icon('t')} Variation #` + vid + ' deleted');
        loadWCVariations(productId);
    } catch (e) {
        toast(`${icon('x')} Failed to delete variation: ` + e.message, 'error');
    }
}

// ── Customers Sync ────────────────────────

function renderWCCustomers(el) {
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:700px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin-bottom:8px;">${icon('v')} Sync Customers to WooCommerce</h3>
        <p style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;">Push all customers from ERP to WooCommerce. Customers with matching email will be updated.</p>
        <div id="wc-customers-info" style="margin-bottom:14px;font-size:13px;color:var(--text-muted,#666);">
            ${icon('g')} <strong>${db.customers.length}</strong> customers in ERP
        </div>
        <button onclick="syncWCCustomers()" style="background:#2E7D32;color:white;border:none;padding:12px 28px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:700;">${icon('upload')} Push Customers to WooCommerce</button>
        <div id="wc-customers-result" style="margin-top:14px;"></div>
    </div>`;
}

async function syncWCCustomers() {
    const btn = document.querySelector('#wc-content button');
    const resultEl = document.getElementById('wc-customers-result');
    if (!resultEl) return;
    if (btn) { btn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Syncing...'; btn.disabled = true; }
    resultEl.innerHTML = '<span style="color:#888;font-size:13px;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Pushing customers to WooCommerce...</span>';
    try {
        const d = await wcFetch('POST', '/sync/customers');
        resultEl.innerHTML = `<span style="color:#2E7D32;font-size:13px;font-weight:600;">${icon('t')} ` + escapeHtml(d.message) + `</span>`;
        toast('Customers synced');
    } catch (e) {
        resultEl.innerHTML = `<span style="color:#c62828;font-size:13px;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
        toast('Sync failed: ' + e.message, 'error');
    }
    if (btn) { btn.innerHTML = icon('upload') + ' Push Customers to WooCommerce'; btn.disabled = false; }
}

// ── Orders ────────────────────────────────

function renderWCOrders(el) {
    el.innerHTML = `
    <div style="background:var(--card-bg,white);border-radius:12px;padding:24px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="color:var(--text-color,#1A4325);font-size:16px;">${icon('c')} WooCommerce Orders</h3>
            <button onclick="loadWCOrders()" style="background:#1565C0;color:white;border:none;padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('r')} Load Orders</button>
        </div>
        <div id="wc-orders-list" style="font-size:13px;color:var(--text-muted,#888);"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading orders...</div>
    </div>`;
    loadWCOrders();
}

async function loadWCOrders() {
    const list = document.getElementById('wc-orders-list');
    if (!list) return;
    list.innerHTML = '<span style="color:#888;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading orders...</span>';
    try {
        const d = await wcFetch('GET', '/orders?per_page=50');
        const orders = d.orders || [];
        if (!orders.length) {
            list.innerHTML = '<span style="color:var(--text-muted,#888);">No orders found</span>';
            return;
        }
        list.innerHTML = `<div style="overflow-x:auto;"><table class="data-table" style="width:100%;"><thead><tr>
            <th>Order</th><th>Customer</th><th>Total</th><th>Date</th><th>Status</th><th>Actions</th>
        </tr></thead><tbody>${orders.map(o => `
            <tr ondblclick="showWCOrderDetail('${o.id}')" style="cursor:pointer;">
                <td><strong>#${o.id}</strong></td>
                <td>${escapeHtml(o.billing?.first_name || '')} ${escapeHtml(o.billing?.last_name || '')}</td>
                <td>${parseFloat(o.total || 0).toLocaleString()} ${o.currency || 'EGP'}</td>
                <td>${o.date_created ? o.date_created.slice(0, 10) : '—'}</td>
                <td><span style="background:#fff3e0;color:#e65100;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;">${o.status}</span></td>
                <td><button onclick="event.stopPropagation();importWCOrder('${o.id}')" style="background:#2E7D32;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;font-weight:600;">${icon('f')} Import</button></td>
            </tr>
        `).join('')}</tbody></table></div>`;
    } catch (e) {
        list.innerHTML = `<span style="color:#c62828;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
    }
}

async function showWCOrderDetail(id) {
    try {
        const d = await wcFetch('GET', '/orders/' + id);
        const o = d.order;
        const billing = o.billing || {};
        const shipping = o.shipping || {};
        const items = o.line_items || [];
        const statusColors = {
            pending:'#fff3e0;#e65100', processing:'#e3f2fd;#1565c0',
            'on-hold':'#fce4ec;#c62828', completed:'#e8f5e9;#2e7d32',
            cancelled:'#f5f5f5;#616161', refunded:'#f3e5f5;#7b1fa2',
            failed:'#ffebee;#b71c1c', trash:'#eeeeee;#9e9e9e'
        };
        const sc = statusColors[o.status] || '#fff3e0;#e65100';
        const statusStyle = `background:${sc.split(';')[0]};color:${sc.split(';')[1]};padding:3px 12px;border-radius:4px;font-size:12px;font-weight:700;`;
        const html = `
        <div style="background:var(--card-bg,white);border-radius:12px;max-width:720px;width:100%;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 24px;border-bottom:2px solid #1A4325;">
                <h2 style="margin:0;font-size:18px;color:var(--text-color,#1A4325);">${icon('c')} Order #${o.id}</h2>
                <button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#888);line-height:1;">×</button>
            </div>
            <div style="padding:20px 24px;">
                <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:18px;">
                    <span><strong>Date:</strong> ${o.date_created ? o.date_created.slice(0,10) : '—'}</span>
                    <span><strong>Status:</strong> <span style="${statusStyle}">${escapeHtml(o.status)}</span></span>
                    <span><strong>Payment:</strong> ${escapeHtml(o.payment_method_title || '—')}</span>
                    <span><strong>Currency:</strong> ${o.currency || 'EGP'}</span>
                </div>
                ${o.customer_note ? `<div style="background:#fff8e1;border:1px solid #ffe082;border-radius:6px;padding:10px;margin-bottom:16px;font-size:13px;"><strong>${icon('i')} Customer Note:</strong> ${escapeHtml(o.customer_note)}</div>` : ''}
                <div style="display:flex;gap:24px;margin-bottom:18px;flex-wrap:wrap;">
                    <div style="flex:1;min-width:200px;">
                        <h4 style="margin:0 0 6px;font-size:13px;color:var(--text-muted,#666);">Billing</h4>
                        <div style="font-size:13px;">
                            ${escapeHtml(billing.first_name||'')} ${escapeHtml(billing.last_name||'')}<br>
                            ${billing.email ? escapeHtml(billing.email) + '<br>' : ''}
                            ${billing.phone ? escapeHtml(billing.phone) + '<br>' : ''}
                            ${billing.company ? escapeHtml(billing.company) + '<br>' : ''}
                            ${billing.address_1 ? escapeHtml(billing.address_1) + '<br>' : ''}
                            ${billing.city ? escapeHtml(billing.city) : ''} ${billing.state || ''} ${billing.postcode || ''}
                            ${billing.country ? '<br>' + escapeHtml(billing.country) : ''}
                        </div>
                    </div>
                    ${shipping.first_name ? `<div style="flex:1;min-width:200px;">
                        <h4 style="margin:0 0 6px;font-size:13px;color:var(--text-muted,#666);">Shipping</h4>
                        <div style="font-size:13px;">
                            ${escapeHtml(shipping.first_name||'')} ${escapeHtml(shipping.last_name||'')}<br>
                            ${shipping.company ? escapeHtml(shipping.company) + '<br>' : ''}
                            ${shipping.address_1 ? escapeHtml(shipping.address_1) + '<br>' : ''}
                            ${shipping.city ? escapeHtml(shipping.city) : ''} ${shipping.state || ''} ${shipping.postcode || ''}
                            ${shipping.country ? '<br>' + escapeHtml(shipping.country) : ''}
                        </div>
                    </div>` : ''}
                </div>
                <h4 style="margin:0 0 8px;font-size:13px;color:var(--text-muted,#666);">Line Items</h4>
                <div style="overflow-x:auto;margin-bottom:14px;">
                <table style="width:100%;border-collapse:collapse;font-size:13px;">
                    <thead><tr style="background:#1A4325;color:white;">
                        <th style="padding:8px 10px;text-align:left;">Item</th>
                        <th style="padding:8px 10px;text-align:center;">SKU</th>
                        <th style="padding:8px 10px;text-align:center;">Qty</th>
                        <th style="padding:8px 10px;text-align:right;">Price</th>
                        <th style="padding:8px 10px;text-align:right;">Total</th>
                    </tr></thead>
                    <tbody>${items.map(it => `
                        <tr style="border-bottom:1px solid var(--border-color,#eee);">
                            <td style="padding:7px 10px;">
                                ${it.image?.src ? `<img src="${escapeHtml(it.image.src)}" style="width:32px;height:32px;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:8px;">` : ''}
                                ${escapeHtml(it.name || '')}
                            </td>
                            <td style="padding:7px 10px;text-align:center;color:var(--text-muted,#888);">${escapeHtml(it.sku || '—')}</td>
                            <td style="padding:7px 10px;text-align:center;">${it.quantity || 0}</td>
                            <td style="padding:7px 10px;text-align:right;">${parseFloat(it.price || 0).toLocaleString()} ${o.currency || ''}</td>
                            <td style="padding:7px 10px;text-align:right;font-weight:600;">${parseFloat(it.total || 0).toLocaleString()} ${o.currency || ''}</td>
                        </tr>
                    `).join('')}</tbody>
                </table>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                    <div style="min-width:200px;">
                        ${o.subtotal ? `<div style="display:flex;justify-content:space-between;padding:3px 0;font-size:13px;"><span>Subtotal</span><span>${parseFloat(o.subtotal).toLocaleString()} ${o.currency || ''}</span></div>` : ''}
                        ${o.shipping_total ? `<div style="display:flex;justify-content:space-between;padding:3px 0;font-size:13px;"><span>Shipping</span><span>${parseFloat(o.shipping_total).toLocaleString()} ${o.currency || ''}</span></div>` : ''}
                        ${o.total_tax ? `<div style="display:flex;justify-content:space-between;padding:3px 0;font-size:13px;"><span>Tax</span><span>${parseFloat(o.total_tax).toLocaleString()} ${o.currency || ''}</span></div>` : ''}
                        ${o.discount_total ? `<div style="display:flex;justify-content:space-between;padding:3px 0;font-size:13px;"><span>Discount</span><span style="color:#c62828;">−${parseFloat(o.discount_total).toLocaleString()} ${o.currency || ''}</span></div>` : ''}
                        <div style="display:flex;justify-content:space-between;padding:6px 0;font-size:14px;font-weight:700;border-top:2px solid #1A4325;margin-top:3px;"><span>Total</span><span>${parseFloat(o.total || 0).toLocaleString()} ${o.currency || ''}</span></div>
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

async function importWCOrder(id) {
    if (!confirm('Import WooCommerce order #' + id + ' as an invoice?')) return;
    try {
        const d = await wcFetch('POST', '/orders/' + id + '/import');
        toast('Order #' + id + ' imported as invoice ' + d.invoice.id);
        loadWCOrders();
    } catch (e) {
        toast('Import failed: ' + e.message, 'error');
    }
}

// ── WordPress Media Library Tab ────────────

async function renderWCMediaTab(el) {
    el.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <h3 style="color:var(--text-color,#1A4325);font-size:16px;margin:0;">${icon('?')} WordPress Media Library</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <div style="position:relative;">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                <input id="wc-media-search" type="text" placeholder="Search images..." onkeydown="if(event.key==='Enter')loadWCMedia()" style="padding:7px 10px 7px 32px;border:1.5px solid var(--border-color,#ddd);border-radius:7px;font-size:13px;outline:none;width:180px;box-sizing:border-box;">
            </div>
            <button onclick="loadWCMedia()" style="background:#1A4325;color:white;border:none;padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('r')} Load</button>
            <button onclick="uploadWCMedia()" style="background:#1565C0;color:white;border:none;padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('m')} Upload</button>
            <button onclick="_selectAllMedia(true)" style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:8px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('select-all')} Select All</button>
            <button onclick="addWCMediaUrl()" style="background:var(--card-bg,white);color:var(--text-color,#333);border:1.5px solid var(--border-color,#ddd);padding:8px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('e')} Add URL</button>
        </div>
    </div>
    <div id="wc-media-batch-bar" style="display:none;align-items:center;gap:10px;margin-bottom:10px;padding:10px 14px;background:#e3f2fd;border-radius:8px;">
        <span id="wc-media-sel-count" style="font-size:13px;font-weight:600;color:#1565C0;">0 selected</span>
        <button onclick="deleteSelectedMedia()" style="background:#c62828;color:white;border:none;padding:7px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;">${icon('k')} Delete Selected</button>
        <button onclick="_selectAllMedia(false)" style="background:transparent;border:1px solid var(--border-color,#ccc);padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;color:var(--text-color,#333);">Deselect All</button>
    </div>
    <div id="wc-media-grid" style="font-size:13px;color:var(--text-muted,#888);padding:20px;text-align:center;">
        <span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading media library...
    </div>`;
    _wcSelectedMedia = [];
    await loadWCMedia();
}

async function loadWCMedia() {
    const grid = document.getElementById('wc-media-grid');
    if (!grid) return;
    const search = document.getElementById('wc-media-search')?.value || '';
    grid.innerHTML = '<span style="color:#888;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Loading media...</span>';
    try {
        const d = await wcFetch('GET', '/media?per_page=100&search=' + encodeURIComponent(search));
        const media = d.media || [];
        if (!media.length) {
            grid.innerHTML = `<div style="text-align:center;padding:60px 20px;color:var(--text-muted,#aaa);font-size:15px;">${icon('image')} No images found` + (search ? ' for "' + escapeHtml(search) + '"' : ' — upload from your PC or add a URL') + `</div>`;
            return;
        }
        grid.innerHTML = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;">'
            + media.map(m => _wcMediaCard(m)).join('')
            + '</div>'
            + '<div style="margin-top:12px;font-size:12px;color:var(--text-muted,#888);text-align:center;">' + media.length + ' image(s) loaded</div>';
        _wcSelectedMedia = [];
        _updateBatchUI();
    } catch (e) {
        grid.innerHTML = `<span style="color:#c62828;">${icon('x')} ` + escapeHtml(e.message) + `</span>`;
    }
}

function _wcMediaCard(m) {
    const src = wcImgSrc(m.src);
    const title = m.title || m.alt || 'Untitled';
    const checked = _wcSelectedMedia.includes(String(m.id)) ? ' checked' : '';
    return '<div class="wc-mcard" style="border:1.5px solid var(--border-color,#e0e0e0);border-radius:10px;overflow:hidden;background:var(--card-bg,white);transition:.15s;position:relative;" onmouseover="this.style.borderColor=\'#2E7D32\';this.style.boxShadow=\'0 2px 8px rgba(0,0,0,.08)\'" onmouseout="var c=this.querySelector(\'input[type=checkbox]\');if(!c||!c.checked){this.style.borderColor=\'var(--border-color)\';this.style.boxShadow=\'none\'}">'
        + '<div style="position:relative;width:100%;padding-bottom:100%;height:0;overflow:hidden;background:#f9f9f9;cursor:pointer;" onclick="if(event.target.tagName!==\'INPUT\'){var cb=this.querySelector(\'input[type=checkbox]\');if(cb){cb.checked=!cb.checked;cb.dispatchEvent(new Event(\'change\',{bubbles:true}))}}">'
        + '<input type="checkbox" data-id="' + m.id + '" onchange="_toggleSelectMedia(this.dataset.id)"' + checked + ' style="position:absolute;top:8px;left:8px;z-index:2;width:18px;height:18px;cursor:pointer;accent-color:#1565C0;">'
        + '<img src="' + escapeHtml(src) + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;" onerror="this.style.display=\'none\';this.parentNode.innerHTML=\'<div style=\\\'display:flex;align-items:center;justify-content:center;height:100%;color:#ccc;font-size:32px;\\\'>' + icon('?') + '</div>\'">'
        + '</div>'
        + '<div style="padding:10px;">'
        + '<div style="font-size:12px;font-weight:700;color:var(--text-color,#1A4325);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + escapeHtml(title) + '">' + escapeHtml(title) + '</div>'
        + `<div style="font-size:10px;color:var(--text-muted,#888);margin-top:3px;">${icon('y')} ` + (m.date || '—') + `</div>`
        + '<div style="font-size:10px;color:var(--text-muted,#888);">' + (m.mime || '') + '</div>'
        + '<div style="display:flex;gap:4px;margin-top:8px;">'
        + '<button onclick="editWCMedia(\'' + m.id + '\',\'' + escapeHtml(title.replace(/'/g,"\\'")) + '\')" style="flex:1;background:#1565C0;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">Edit</button>'
        + '<button onclick="replaceWCMedia(\'' + m.id + '\')" style="flex:1;background:#e65100;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">Replace</button>'
        + '<button onclick="copyWCMedia(\'' + escapeHtml(src.replace(/'/g,"\\'")) + '\')" style="flex:1;background:#2E7D32;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">Copy</button>'
        + '<button onclick="downloadWCMedia(\'' + escapeHtml(m.src.replace(/'/g,"\\'")) + '\',\'' + escapeHtml(title.replace(/'/g,"\\'")) + '\')" style="flex:1;background:#6d4c41;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">DL</button>'
        + '<button onclick="deleteWCMedia(\'' + m.id + '\')" style="flex:1;background:#c62828;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">Del</button>'
        + '</div>'
        + '</div>'
        + '</div>';
}

function editWCMedia(id, currentTitle) {
    const overlay = document.createElement('div');
    overlay.id = 'wc-media-edit-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = '<div style="background:var(--card-bg,white);border-radius:14px;padding:24px;max-width:400px;width:100%;box-shadow:0 24px 64px rgba(0,0,0,.3);">'
        + `<h3 style="color:var(--text-color,#1A4325);font-size:16px;margin:0 0 16px;">${icon('e')} Edit Image</h3>`
        + '<div style="margin-bottom:12px;"><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Title</label>'
        + '<input id="wcm-edit-title" type="text" value="' + escapeHtml(currentTitle) + '" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 12px;border-radius:7px;font-size:14px;outline:none;box-sizing:border-box;"></div>'
        + '<div style="display:flex;gap:10px;justify-content:flex-end;">'
        + '<button onclick="document.getElementById(\'wc-media-edit-overlay\').remove()" style="background:var(--card-bg,white);border:1.5px solid var(--border-color,#ccc);padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;color:var(--text-color,#333);">Cancel</button>'
        + `<button onclick="saveWCMedia('` + id + `')" style="background:#1A4325;color:white;border:none;padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('s')} Save</button>`
        + '</div></div>';
    overlay.addEventListener('mousedown', function(e) { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    setTimeout(function() { document.getElementById('wcm-edit-title')?.focus(); }, 50);
}

function replaceWCMedia(id) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = function() {
        const file = this.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async function(ev) {
            try {
                await wcFetch('POST', '/media/' + id + '/replace', { data: ev.target.result, name: file.name.replace(/\.[^.]+$/, '') });
                toast('Image replaced successfully — same URL preserved');
                loadWCMedia();
            } catch (e) {
                toast('Replace failed: ' + e.message, 'error');
            }
        };
        reader.readAsDataURL(file);
    };
    input.click();
}

async function saveWCMedia(id) {
    const title = document.getElementById('wcm-edit-title')?.value.trim();
    if (!title) { toast('Title is required', 'warn'); return; }
    const btn = document.querySelector('#wc-media-edit-overlay button:last-of-type');
    if (btn) { btn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> Saving...'; btn.disabled = true; }
    try {
        await wcFetch('PUT', '/media/' + id, { title: title });
        toast('Image updated');
        document.getElementById('wc-media-edit-overlay')?.remove();
        loadWCMedia();
    } catch (e) {
        toast('Update failed: ' + e.message, 'error');
    }
    if (btn) { btn.textContent = `${icon('s')} Save`; btn.disabled = false; }
}

function uploadWCMedia() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.onchange = function() {
        const files = Array.from(this.files);
        if (!files.length) return;
        let uploaded = 0, errors = 0;
        files.forEach(function(file) {
            const reader = new FileReader();
            reader.onload = async function(ev) {
                try {
                    await wcFetch('POST', '/media', { data: ev.target.result, name: file.name.replace(/\.[^.]+$/, '') });
                    uploaded++;
                } catch (e) { errors++; }
                if (uploaded + errors === files.length) {
                    toast((uploaded > 0 ? 'Uploaded ' + uploaded + ' image(s)' : '') + (errors > 0 ? ', ' + errors + ' failed' : ''));
                    loadWCMedia();
                }
            };
            reader.readAsDataURL(file);
        });
    };
    input.click();
}

function deleteWCMedia(id) {
    (async function() {
        try {
            await wcFetch('DELETE', '/media/' + id);
            toast('Image deleted');
            loadWCMedia();
        } catch (e) {
            toast('Delete failed: ' + e.message, 'error');
        }
    })();
}

function _toggleSelectMedia(id) {
    id = String(id);
    const idx = _wcSelectedMedia.indexOf(id);
    if (idx >= 0) { _wcSelectedMedia.splice(idx, 1); } else { _wcSelectedMedia.push(id); }
    document.querySelectorAll('.wc-mcard').forEach(function(card) {
        var cb = card.querySelector('input[type="checkbox"]');
        if (cb && cb.checked) { card.style.borderColor = '#1565C0'; card.style.boxShadow = '0 0 0 2px #1565C0'; }
        else { card.style.borderColor = ''; card.style.boxShadow = ''; }
    });
    _updateBatchUI();
}

function _selectAllMedia(select) {
    document.querySelectorAll('.wc-mcard input[type="checkbox"]').forEach(function(cb) { cb.checked = select; });
    if (select) {
        _wcSelectedMedia = Array.from(document.querySelectorAll('.wc-mcard input[type="checkbox"]')).map(function(cb) { return cb.dataset.id; }).filter(Boolean);
    } else {
        _wcSelectedMedia = [];
    }
    document.querySelectorAll('.wc-mcard').forEach(function(card) {
        var cb = card.querySelector('input[type="checkbox"]');
        card.style.borderColor = (cb && cb.checked) ? '#1565C0' : '';
        card.style.boxShadow = (cb && cb.checked) ? '0 0 0 2px #1565C0' : '';
    });
    _updateBatchUI();
}

function _updateBatchUI() {
    var bar = document.getElementById('wc-media-batch-bar');
    var count = document.getElementById('wc-media-sel-count');
    if (!bar || !count) return;
    var n = _wcSelectedMedia.length;
    if (n > 0) { bar.style.display = 'flex'; count.textContent = n + ' selected'; }
    else { bar.style.display = 'none'; }
}

async function deleteSelectedMedia() {
    var ids = _wcSelectedMedia;
    if (!ids.length) return;
    try {
        var r = await wcFetch('POST', '/media/batch-delete', { ids: ids.map(String) });
        var msg = 'Deleted ' + r.deleted + ' image(s)';
        if (r.errors && r.errors.length) msg += ', ' + r.errors.length + ' failed';
        toast(msg);
        _wcSelectedMedia = [];
        loadWCMedia();
    } catch (e) {
        toast('Delete failed: ' + e.message, 'error');
    }
}

function copyWCMedia(src) {
    const el = document.createElement('textarea');
    el.value = src;
    document.body.appendChild(el);
    el.select();
    try { document.execCommand('copy'); toast('Image URL copied'); } catch { toast('Copy failed', 'error'); }
    document.body.removeChild(el);
}

async function downloadWCMedia(src, title) {
    try {
        const r = await fetch('/api/proxy-image?url=' + encodeURIComponent(src));
        if (!r.ok) throw new Error('Could not fetch image');
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const ext = (src.split('.').pop() || 'jpg').split('?')[0];
        const a = document.createElement('a');
        a.href = url;
        a.download = (title || 'image').replace(/[^a-zA-Z0-9\-_\s]/g, '') + '.' + ext;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast('Download started');
    } catch (e) {
        toast('Download failed: ' + e.message, 'error');
    }
}

function addWCMediaUrl() {
    const url = prompt('Enter image URL to add to WordPress Media Library:');
    if (!url || !url.trim()) return;
    (async function() {
        try {
            const proxyUrl = '/api/proxy-image?url=' + encodeURIComponent(url.trim());
            const r = await fetch(proxyUrl);
            if (!r.ok) throw new Error('Could not fetch image from URL');
            const blob = await r.blob();
            const reader = new FileReader();
            reader.onload = async function(ev) {
                try {
                    const fileName = url.trim().split('/').pop().split('?')[0] || 'from-url';
                    await wcFetch('POST', '/media', { data: ev.target.result, name: fileName.replace(/\.[^.]+$/, '') });
                    toast('Image added from URL');
                    loadWCMedia();
                } catch (e) {
                    toast('Failed: ' + e.message, 'error');
                }
            };
            reader.readAsDataURL(blob);
        } catch (e) {
            toast('Failed to fetch URL: ' + e.message, 'error');
        }
    })();
}


