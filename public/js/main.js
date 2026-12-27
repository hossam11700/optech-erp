// ═══════════════════════════════════════════
// DATABASE
// ═══════════════════════════════════════════
let db = { invoices:[], receipts:[], customers:[], quotations:[], leads:[], activities:[], inventory:[], inventory_movements:[], suppliers:[], purchase_invoices:[], purchase_orders:[], image_library:[], todos:[], dispatch_notes:[] };

async function initDB() {
    const serverData = await DbClient.loadAll();
    if (serverData) {
        db = { ...db, ...serverData };
        Object.keys(db).forEach(k => { try { _lss('optech_' + k, JSON.stringify(db[k]||[])); } catch {} });
    } else {
        ['invoices','receipts','customers','quotations','leads','activities','inventory','inventory_movements','suppliers','purchase_invoices','purchase_orders','image_library','todos'].forEach(k => {
            try { const v = JSON.parse(_ls('optech_' + k)); if (Array.isArray(v)) db[k] = v; } catch {}
        });
    }
}
async function saveDB(k){
    db[k]=db[k]||[];
    // Disable the triggering button during the async save (loading-buttons UX).
    const btn = (typeof event !== 'undefined' && event && event.currentTarget instanceof HTMLButtonElement) ? event.currentTarget : null;
    if (btn) { btn.disabled = true; if (!btn.dataset.label) btn.dataset.label = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span> ' + __('Saving…'); }
    try {
        const res = await DbClient.saveCollection(k, db[k]);
        if (res && res.conflict) {
            // Another user saved this collection first — reload server state so
            // local edits aren't silently clobbered; surface it loudly.
            toast(__('Save conflict: ') + k + __(' was just modified by someone else. Reloading latest data…'), 'warn');
            const fresh = await DbClient.loadAll();
            if (fresh) { db = { ...db, ...fresh }; }
            if (typeof _refreshView === 'function') _refreshView();
        }
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.label; }
    }
}

function getPin(){ return _ls('optech_pin','1234'); }
function setPin(p){ _lss('optech_pin',p); }
let authUnlocked = false;

// ═══════════════════════════════════════════
// PRINT HELPER
// ═══════════════════════════════════════════
(function(){
    const s=document.createElement('style');
    s.textContent=`@media print{body>*{display:none!important}#modal-print-area{display:block!important}.no-print-in-modal{display:none!important}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}@page{margin:0}}#modal-print-area{display:none}`;
    document.head.appendChild(s);
    const d=document.createElement('div'); d.id='modal-print-area'; document.body.appendChild(d);
})();
function printModal(cardId){ document.getElementById('modal-print-area').innerHTML=document.getElementById(cardId).outerHTML; window.print(); }

// ═══════════════════════════════════════════
// DARK MODE
// ═══════════════════════════════════════════
function toggleDarkMode(){ const d=document.body.classList.toggle('dark-mode'); _lss('optech_dark',d?'1':'0'); }
function applyDarkMode(){
  const mq=window.matchMedia('(prefers-color-scheme: dark)');
  function sync(dark){ if(dark) document.body.classList.add('dark-mode'); else document.body.classList.remove('dark-mode'); }
  sync(mq.matches);
  mq.addEventListener('change', e => sync(e.matches));
}

// ═══════════════════════════════════════════
// SVG ICONS (shared)
// ═══════════════════════════════════════════
const _S={
  // eslint-disable-next-line
  p:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M16.5 9.4 7.55 4.24"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/></svg>',
  e:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
  a:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  c:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/></svg>',
  f:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
  s:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>',
  t:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><polyline points="6 9 12 15 18 9"/></svg>',
  x:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  w:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  u:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  v:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  d:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
  g:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  i:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  l:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  h:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M12 12v6"/></svg>',
  k:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  r:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  y:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/></svg>',
  n:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  m:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
  b:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
  j:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  o:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/><line x1="17" y1="17" x2="22" y2="17"/></svg>',
  q:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  z:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/></svg>',
  '?':'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;display:inline-block"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>'
};
function icon(n){return _S[n]||(window._ICONS&&window._ICONS[n])||'';}
function _isoToday(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function _isoDate(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function _ls(k,d){try{const v=localStorage.getItem(k);return v!==null?v:d;}catch{return d;}}
function _lss(k,v){try{localStorage.setItem(k,v);}catch{}}
function _lsr(k){try{localStorage.removeItem(k);}catch{}}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');}
/* ── Broken-image guard (spec §3.4) ───────────────────────────────────
   Render any product thumbnail with imgOrPlaceholder(src, style, ph):
   if the file behind src disappears, onerror swaps the <img> for the
   dashed placeholder instead of the browser's broken-image icon. The
   placeholder HTML travels URI-encoded in data-ph (quotes included), so
   it can never break out of the attribute. `style` is shared by both
   branches and must end with a semicolon; it may carry font-size (the
   placeholder icons scale with it, exactly like the old inline divs). */
function _placeholderHTML(style,ph){
    const s=String(style||'').replace(/;?$/,';');
    return `<div style="${s}border:2px dashed var(--border-color,#ddd);display:flex;align-items:center;justify-content:center;color:var(--text-muted,#aaa);overflow:hidden;text-align:center;">${ph||''}</div>`;
}
function imgOrPlaceholder(src,style,ph){
    if(!src)return _placeholderHTML(style,ph);
    return `<img src="${src}" style="${String(style||'').replace(/;?$/,';')}" onerror="_imgFail(this)" data-ph="${encodeURIComponent(_placeholderHTML(style,ph))}">`;
}
function _imgFail(img){
    try{
        const ph=img&&img.getAttribute&&img.getAttribute('data-ph');
        if(ph&&img.parentNode)img.outerHTML=decodeURIComponent(ph);
    }catch(e){/* degrade to the broken img rather than throw mid-render */}
}
function csvSafe(v){
  if (v === null || v === undefined) return '""';
  let s = String(v);
  if (/^[=+\-@\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
const TAX_RATE=0.14;

// ═══════════════════════════════════════════
// NAVIGATION
// ═══════════════════════════════════════════
let _loadingTimer = null;

function showLoadingOverlay() {
    const o = document.getElementById('loading-overlay');
    if (o) { o.style.display = 'flex'; o.style.opacity = '1'; }
}
function hideLoadingOverlay() {
    const o = document.getElementById('loading-overlay');
    if (o) { o.style.opacity = '0'; setTimeout(() => { if (o && o.style.opacity === '0') o.style.display = 'none'; }, 350); }
}

// Safety net: force-hide loading overlay after 8s no matter what
setTimeout(function __overlaySafetyNet() {
    const o = document.getElementById('loading-overlay');
    if (o && o.style.display !== 'none') {
        o.style.opacity = '0';
        setTimeout(function(){ if (o) o.style.display = 'none'; }, 400);
    }
}, 8000);

function _renderSkeleton(container, section) {
    if (!container) { console.warn('[Skeleton] null container for', section); return; }
    if (section === 'dashboard') {
        container.innerHTML = `
            <div class="skel-stats">
                <div class="skeleton skel-stat-lg"></div>
                <div class="skeleton skel-stat-lg"></div>
                <div class="skeleton skel-stat-lg"></div>
                <div class="skeleton skel-stat-lg"></div>
                <div class="skeleton skel-stat-lg"></div>
                <div class="skeleton skel-stat-lg"></div>
            </div>
            <div class="skeleton skel-table"></div>
            <div class="skel-two-col">
                <div class="skeleton"></div>
                <div class="skeleton"></div>
            </div>`;
    } else if (section === 'crm' || section === 'crm-leads' || section === 'crm-activities' || section === 'crm-analytics') {
        container.innerHTML = `
            <div style="display:flex;gap:12px;margin-bottom:20px;">
                <div class="skeleton" style="width:90px;height:32px;border-radius:8px;"></div>
                <div class="skeleton" style="width:90px;height:32px;border-radius:8px;"></div>
                <div class="skeleton" style="width:90px;height:32px;border-radius:8px;"></div>
                <div class="skeleton" style="width:90px;height:32px;border-radius:8px;"></div>
            </div>
            <div class="skel-stats">
                <div class="skeleton skel-stat"></div>
                <div class="skeleton skel-stat"></div>
                <div class="skeleton skel-stat"></div>
                <div class="skeleton skel-stat"></div>
            </div>
            <div class="skeleton skel-table"></div>`;
    } else {
        container.innerHTML = `
            <div style="display:flex;justify-content:space-between;margin-bottom:20px;gap:10px;flex-wrap:wrap;">
                <div class="skeleton skel-title"></div>
                <div style="display:flex;gap:8px;">
                    <div class="skeleton skel-toolbar"></div>
                    <div class="skeleton" style="width:100px;height:36px;border-radius:8px;"></div>
                </div>
            </div>
            <div class="skeleton skel-table"></div>`;
    }
}

function toggleMobileNav(){ document.querySelector('.sidebar').classList.toggle('nav-open'); }

// ── Mobile bottom navigation ──
// Keep the bar's active state in sync with showSection() and hide entries
// the signed-in user has no permission for (same model as the sidebar).
function _setBottomNavActive(section){
    const bar = document.getElementById('bottom-nav');
    if (!bar) return;
    const map = { 'crm':'dashboard', 'crm-leads':'dashboard', 'crm-activities':'dashboard', 'crm-analytics':'dashboard',
                  'purchase-orders':null, 'dispatch-notes':null, 'purchases':null, 'suppliers':null,
                  'customers':null, 'images':null, 'woocommerce':null, 'odoo':null, 'whatsapp':null,
                  'reports':null, 'auth':null };
    const activeKey = section === 'dashboard' ? 'dashboard' : (section in map ? (map[section] || '') : section);
    bar.querySelectorAll('a[data-bn]').forEach(a => {
        a.classList.toggle('active', a.dataset.bn === activeKey);
    });
}
function _filterBottomNav(){
    const bar = document.getElementById('bottom-nav');
    if (!bar) return;
    bar.querySelectorAll('a[data-bn]').forEach(a => {
        const key = a.dataset.bn;
        if (key === 'more') { a.style.display = ''; return; }
        a.style.display = _hasModuleAccess(key) ? '' : 'none';
    });
}
function toggleCRMDropdown() {
    const dd = document.getElementById('crm-dropdown');
    if (dd) dd.classList.toggle('open');
}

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

function _hasModuleAccess(section){
    if (!DbClient.IS_SERVER) return true;
    const user = DbClient.getCurrentUser();
    if (!user) return false;
    if (user.role === 'admin') return true;
    const perms = user.permissions || {};
    const map = { 'dashboard':'dashboard', 'invoices':'invoices', 'receipts':'receipts', 'quotations':'quotations', 'purchase-orders':'purchase_orders', 'dispatch-notes':'dispatch_notes', 'purchases':'purchases', 'crm':'crm', 'crm-leads':'crm', 'crm-activities':'crm', 'crm-analytics':'crm', 'inventory':'inventory', 'suppliers':'suppliers', 'customers':'customers', 'images':'images', 'woocommerce':'woocommerce', 'odoo':'odoo', 'reports':'reports', 'auth':'auth', 'whatsapp':'whatsapp' };
    return !!perms[map[section] || section];
}
function _filterNavByPermissions(){
    document.querySelectorAll('nav a[onclick*="showSection"]').forEach(a => {
        const m = a.getAttribute('onclick').match(/'([^']+)'/);
        if (m && !_hasModuleAccess(m[1])) a.style.display = 'none';
    });
    if (!_hasModuleAccess('crm')) {
        const dd = document.querySelector('.nav-dropdown');
        if (dd) dd.style.display = 'none';
    }
}
function _setUserBadge(){
    const u = DbClient.getCurrentUser();
    const nb = document.getElementById('user-name');
    const rb = document.getElementById('user-role');
    if (u) {
        if (nb) nb.textContent = u.name || u.username || __('User');
        if (rb) rb.textContent = u.role || '—';
    } else {
        if (nb) nb.textContent = __('Offline');
        if (rb) rb.textContent = __('local mode');
    }
}

function showSection(section){
    if (!_hasModuleAccess(section)) {
        toast(__('Access denied'), 'error');
        section = 'dashboard';
        if (!_hasModuleAccess('dashboard')) {
            const c = document.getElementById('view-container');
            if (c) c.innerHTML = '<div style="text-align:center;padding:60px;color:var(--text-muted,#888);"><h2>'+__('Access Denied')+'</h2><p style="margin-top:12px;">'+__('You do not have permission to access any section. Contact your administrator.')+'</p></div>';
            _currentSection = '';
            document.querySelectorAll('.nav-item, .nav-subitem').forEach(el=>el.classList.remove('active'));
            return;
        }
    }
    const c=document.getElementById('view-container');
    console.log('[showSection]', section, 'container:', !!c);
    if (_loadingTimer) { clearTimeout(_loadingTimer); _loadingTimer = null; }
    document.querySelector('.sidebar')?.classList.remove('nav-open');
    document.querySelectorAll('.nav-item, .nav-subitem').forEach(el=>el.classList.remove('active'));
    if (section.startsWith('crm')) {
        document.getElementById('crm-nav-toggle')?.classList?.add('active');
    } else {
        const target = document.querySelector(`.nav-item[onclick*="'${section}'"]`);
        if (target) target.classList.add('active');
    }
    const dd = document.getElementById('crm-dropdown');
    if (dd) dd.classList.remove('open');
    _currentSection = section;
    _setBottomNavActive(section);
    _renderSkeleton(c, section);
    _loadingTimer = setTimeout(() => {
        _loadingTimer = null;
        try { switch(section){
            case 'dashboard':  renderDashboard(c);  break;
            case 'invoices':   renderInvoices(c);   break;
            case 'receipts':   renderReceipts(c);   break;
            case 'customers':  renderCustomers(c);  break;
            case 'quotations': renderQuotations(c); break;
            case 'inventory':  renderInventory(c);  break;
            case 'suppliers':  renderSuppliers(c);  break;
            case 'reports':    renderReports(c);    break;
            case 'auth':       renderAuth(c);       break;
            case 'purchases':  renderPurchases(c); break;
            case 'purchase-orders': renderPurchaseOrders(c); break;
            case 'dispatch-notes': renderDispatchNotes(c); break;
            case 'images':     renderImageManager(c); break;
            case 'woocommerce': renderWooCommerce(c); break;
            case 'odoo':       renderOdoo(c); break;
            case 'whatsapp':   renderWhatsApp(c); break;
            case 'crm':        renderCRM(c, 'pipeline'); break;
            case 'crm-leads':      renderCRM(c, 'leads'); break;
            case 'crm-activities': renderCRM(c, 'activities'); break;
            case 'crm-analytics':  renderCRM(c, 'analytics'); break;
            default:           renderDashboard(c);
        }
        } catch(e) { console.error('[Render]', section, e); }
    }, 280);
}

// ═══════════════════════════════════════════
// MODAL SHELL
// ═══════════════════════════════════════════
// Focus follows the dialog: remember what opened it, move focus inside
// (role=dialog), restore it on close. Re-renders (wizard steps) keep the
// original opener so Escape always lands the user back where they started.
let _modalOpener = null;

function openModalShell(html){
    let o=document.getElementById('app-modal-overlay');
    const wasOpen = !!(o && o.style.display !== 'none' && o.innerHTML);
    if(!o){
        o=document.createElement('div'); o.id='app-modal-overlay';
        o.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;z-index:var(--z-modal);overflow-y:auto;padding:30px 20px;';
        o.addEventListener('mousedown',e=>{if(e.target===o)closeModalShell();});
        _trapTabInModal(o);
        document.body.appendChild(o);
    }
    o.innerHTML=html; o.style.display='flex'; document.body.style.overflow='hidden';
    _presentModal(o, wasOpen);
}

function _presentModal(o, wasOpen){
    o.setAttribute('role','dialog');
    o.setAttribute('aria-modal','true');
    const heading = o.querySelector('h1,h2,h3,h4');
    if(heading){
        if(!heading.id) heading.id = 'app-modal-title';
        o.setAttribute('aria-labelledby', heading.id);
    } else {
        o.removeAttribute('aria-labelledby');
        o.setAttribute('aria-label', __('Dialog'));
    }
    // Only the first open records the opener — wizard step re-renders must not
    // capture focus from inside the dialog itself.
    if(!wasOpen){
        const ae = document.activeElement;
        _modalOpener = (ae && ae !== document.body && o !== ae && !o.contains(ae)) ? ae : null;
    }
    // First field on fine pointers; on touch a focused input would pop the
    // keyboard the moment the sheet opens, so focus the dialog/heading there.
    const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const target = (!coarse && o.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea,select'))
                || heading || o;
    if(!target.hasAttribute('tabindex')) target.setAttribute('tabindex','-1');
    try { target.focus({preventScroll:true}); } catch(_) { try { target.focus(); } catch(__) {} }
}

// Keyboard users must not tab out of the dialog into the page behind it.
// Listener lives on the overlay, so keys pressed inside a body-level nested
// overlay (picker / cost / AI) are never intercepted here.
function _trapTabInModal(o){
    o.addEventListener('keydown', e => {
        if(e.key !== 'Tab' || !o.contains(document.activeElement)) return;
        const f = Array.from(o.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'))
            .filter(el => el.getClientRects().length > 0);
        if(!f.length) return;
        const first = f[0], last = f[f.length-1];
        const cur = document.activeElement;
        if(!f.includes(cur)){
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
        } else if(e.shiftKey && cur === first){
            e.preventDefault(); last.focus();
        } else if(!e.shiftKey && cur === last){
            e.preventDefault(); first.focus();
        }
    });
}

function closeModalShell(){
    const o=document.getElementById('app-modal-overlay');
    if(o){o.style.display='none';o.innerHTML='';}
    document.body.style.overflow='';
    const opener=_modalOpener; _modalOpener=null;
    if(opener && document.body.contains(opener)){
        try{ opener.focus({preventScroll:true}); }catch(_){ try{ opener.focus(); }catch(__){} }
    }
}

// ═══════════════════════════════════════════
// STYLE HELPERS
// ═══════════════════════════════════════════
const B  = bg=>`background:${bg};color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;box-shadow:0 2px 8px rgba(0,0,0,.2);`;
const FLD= w =>`display:block;width:${w};border:none;background:transparent;padding:4px 0;font-size:14px;outline:none;border-bottom:1px dashed var(--border-color,#ccc);font-family:inherit;`;
const TH = ()=>'background:#1A4325;color:#fff;padding:9px 8px;text-align:center;font-size:12px;';
const TD = ()=>'border-bottom:1px solid var(--border-color,#eee);padding:7px 6px;';
function metaRow(id,val,label){ return `<div style="display:flex;gap:12px;margin-bottom:5px;justify-content:flex-end;align-items:center;"><input id="${id}" type="text" value="${val}" style="width:140px;border:1px solid var(--border-color,#ddd);padding:3px 6px;border-radius:4px;text-align:center;font-size:13px;font-family:inherit;"><label style="font-weight:700;color:#1A4325;width:110px;text-align:right;font-size:13px;">${label}</label></div>`; }
function tRow(l,v){ return `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border-color,#eee);font-size:13px;">${v}<span>${l}</span></div>`; }
function tRowCb(cbId,label,val,checked,fn){ fn=fn||'invCalc()'; return `<div class="no-print-in-modal" style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border-color,#eee);font-size:13px;">${val}<label style="display:flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="${cbId}" ${checked?'checked':''} onchange="${fn}"> ${label}</label></div>`; }
const numInput=(id,val,cb)=>`<input type="number" id="${id}" value="${val}" oninput="${cb}" style="width:65px;border:1px solid var(--border-color,#eee);padding:3px;text-align:center;font-size:13px;">`;

const DRAG_HANDLE = () => `<span class="drag-handle" draggable="true" style="cursor:grab;font-size:15px;color:#999;user-select:none;padding:2px 6px;display:inline-block;touch-action:none;">⠿</span>`;
function makeTableDraggable(tableId, onReorder) {
    const tbody = document.querySelector(`#${tableId} tbody`);
    if (!tbody) return;
    let draggedRow = null;
    tbody.addEventListener('dragstart', e => {
        const handle = e.target.closest('.drag-handle');
        if (!handle) { e.preventDefault(); return; }
        draggedRow = handle.closest('tr');
        e.dataTransfer.effectAllowed = 'move';
        draggedRow.style.opacity = '0.4';
    });
    tbody.addEventListener('dragend', () => {
        if (!draggedRow) return;
        draggedRow.style.opacity = '1';
        draggedRow = null;
        document.querySelectorAll(`#${tableId} tbody tr`).forEach(tr => { tr.style.borderTop = ''; tr.style.borderBottom = ''; });
    });
    tbody.addEventListener('dragover', e => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const targetRow = e.target.closest('tr');
        if (!targetRow || targetRow === draggedRow) return;
        const rect = targetRow.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        targetRow.style.borderTop = e.clientY < midY ? '2px solid #2E7D32' : '';
        targetRow.style.borderBottom = e.clientY >= midY ? '2px solid #2E7D32' : '';
    });
    tbody.addEventListener('dragleave', e => {
        const tr = e.target.closest('tr');
        if (tr) { tr.style.borderTop = ''; tr.style.borderBottom = ''; }
    });
    tbody.addEventListener('drop', e => {
        e.preventDefault();
        if (!draggedRow) return;
        const targetRow = e.target.closest('tr');
        if (!targetRow || targetRow === draggedRow) return;
        const rect = targetRow.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (e.clientY < midY) targetRow.parentNode.insertBefore(draggedRow, targetRow);
        else targetRow.parentNode.insertBefore(draggedRow, targetRow.nextSibling);
        document.querySelectorAll(`#${tableId} tbody tr`).forEach(tr => { tr.style.borderTop = ''; tr.style.borderBottom = ''; });
        draggedRow.style.opacity = '1';
        draggedRow = null;
        if (onReorder) onReorder();
    });
}

function makeSortable(containerId, onReorder) {
    const container = document.getElementById(containerId);
    if (!container) return;
    let draggedItem = null;
    container.addEventListener('dragstart', e => {
        const handle = e.target.closest('.drag-handle');
        if (!handle) { e.preventDefault(); return; }
        draggedItem = handle.closest('.term-item');
        if (!draggedItem) { e.preventDefault(); return; }
        e.dataTransfer.effectAllowed = 'move';
        draggedItem.style.opacity = '0.4';
    });
    container.addEventListener('dragend', () => {
        if (!draggedItem) return;
        draggedItem.style.opacity = '1';
        draggedItem = null;
        container.querySelectorAll('.term-item').forEach(el => { el.style.borderTop = ''; el.style.borderBottom = ''; });
    });
    container.addEventListener('dragover', e => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const target = e.target.closest('.term-item');
        if (!target || target === draggedItem) return;
        const rect = target.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        target.style.borderTop = e.clientY < midY ? '2px solid #2E7D32' : '';
        target.style.borderBottom = e.clientY >= midY ? '2px solid #2E7D32' : '';
    });
    container.addEventListener('dragleave', e => {
        const item = e.target.closest('.term-item');
        if (item) { item.style.borderTop = ''; item.style.borderBottom = ''; }
    });
    container.addEventListener('drop', e => {
        e.preventDefault();
        if (!draggedItem) return;
        const target = e.target.closest('.term-item');
        if (!target || target === draggedItem) return;
        const rect = target.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (e.clientY < midY) container.insertBefore(draggedItem, target);
        else container.insertBefore(draggedItem, target.nextSibling);
        container.querySelectorAll('.term-item').forEach(el => { el.style.borderTop = ''; el.style.borderBottom = ''; });
        draggedItem.style.opacity = '1';
        draggedItem = null;
        if (onReorder) onReorder();
    });
}

function showBtnSpinner(btn, label){
    if(!btn) return;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> ${label}`;
}

function hideBtnSpinner(btn, label, bg){
    if(!btn) return;
    btn.disabled = false;
    btn.textContent = label;
    if(bg) btn.style.background = bg;
}

// Two-step in-place confirm for destructive actions: the button arms itself
// ("تأكيد؟" / "Confirm?") for a few seconds, and only a second press runs the
// action. With no button element (programmatic callers) it runs immediately —
// the undo toast from P0-4 is the safety net there.
function armConfirm(btn, run, opts){
    opts = opts || {};
    if(!btn || !document.body.contains(btn)){ run(); return; }
    if(btn.dataset.armed === '1'){
        clearTimeout(btn._armTimer);
        delete btn.dataset.armed;
        if(btn._armLabel != null) btn.innerHTML = btn._armLabel;
        if(btn._armBg != null) btn.style.background = btn._armBg;
        run();
        return;
    }
    btn._armLabel = btn.innerHTML;
    btn._armBg = btn.style.background;
    btn.dataset.armed = '1';
    btn.textContent = opts.label || __('Confirm?');
    btn.style.background = '#b71c1c';
    btn._armTimer = setTimeout(() => {
        delete btn.dataset.armed;
        if(btn._armLabel != null) btn.innerHTML = btn._armLabel;
        if(btn._armBg != null) btn.style.background = btn._armBg;
    }, opts.timeout || 3000);
}

async function deleteRecord(collection,id,btn){
    armConfirm(btn, async () => {
    try {
        const rec = db[collection].find(r=>r.id===id);
        db[collection]=db[collection].filter(r=>r.id!==id);
        await saveDB(collection);
        let act = null;
        if(rec) act = await logActivity('delete', `Deleted ${collection} #${id}`, {action:'delete',collection,data:JSON.stringify(rec)});
        else await logActivity('delete', `Deleted record from ${collection}`);
        addNotification('delete', __('Record Deleted'), `${__('Deleted from ')}${collection}: ${id}`);
        _refreshView();
        if(act && act.undo){
            // P0-4: the undo is offered where the user is looking, not only in
            // the activity log.
            toast(`${__('Deleted from ')}${collection}: ${id}`,
                {type:'info', actionLabel:__('Undo'), onAction:()=>undoActivity(act.id), timeout:8000});
        }
    } catch (error) {
        console.error('Error deleting record:', error);
        alert(__('Error deleting record: ') + error.message);
    }
    }, {label: __('Confirm?')});
}

async function autoRegisterCustomer(client, phone, email){
    if(!client || client === 'Unknown') return;
    if(!db.customers) db.customers = [];
    const exists = db.customers.find(c =>
        c.name.trim().toLowerCase() === client.trim().toLowerCase() ||
        (phone && c.phone && c.phone === phone)
    );
    if(exists){
        if(phone && !exists.phone)  { exists.phone = phone; }
        if(email && !exists.email)  { exists.email = email; }
        await saveDB('customers');
        return;
    }
    db.customers.push({
        name: client,
        phone: phone || '',
        email: email || '',
        company: '',
        city: '',
        notes: '',
        created: _isoToday()
    });
    await saveDB('customers');
}
function exportData(){exportAllData();}

async function logActivity(type, description, snapshot){
    const now = new Date();
    const activity = {
        id: Date.now().toString(),
        type: type,
        category: 'system',
        description: description,
        date: _isoDate(now),
        time: now.toTimeString().slice(0,5),
        user: DbClient.getCurrentUser()?.username || 'unknown',
        undo: snapshot || null
    };

    if(!db.activities) db.activities = [];
    db.activities.unshift(activity);
    if(snapshot) _rememberUndo(activity.id, snapshot);
    _capActivities();

    await saveDB('activities');
    return activity;
}

// The 500-entry cap must never eat an undo snapshot: evict the OLDEST plain
// entries first and only fall back to snapshot-bearing ones when the log is
// nothing but snapshots.
function _capActivities(){
    const MAX = 500;
    if(!db.activities || db.activities.length <= MAX) return;
    let excess = db.activities.length - MAX;
    for(let i = db.activities.length - 1; i >= 0 && excess > 0; i--){
        if(!db.activities[i].undo){ db.activities.splice(i, 1); excess--; }
    }
    // Still over budget (the log is nothing but snapshots): drop the oldest,
    // keeping the newest undo windows intact.
    for(let i = db.activities.length - 1; i >= 0 && excess > 0; i--){
        const dead = db.activities.splice(i, 1)[0];
        if(dead) _forgetUndo(dead.id);
        excess--;
    }
}

// Snapshots are mirrored in localStorage so an undo survives a reload, a
// re-fetch, or an activities document that was capped elsewhere. Bounded to
// the 50 most recent snapshots.
const _UNDO_KEY = 'optech_undo', _UNDO_MAX = 50;
function _readUndoMirror(){ try { return JSON.parse(localStorage.getItem(_UNDO_KEY) || '{}'); } catch(_) { return {}; } }
function _rememberUndo(id, snapshot){
    try {
        const all = _readUndoMirror();
        all[id] = snapshot;
        const ids = Object.keys(all);
        if(ids.length > _UNDO_MAX) ids.slice(0, ids.length - _UNDO_MAX).forEach(k => delete all[k]);
        localStorage.setItem(_UNDO_KEY, JSON.stringify(all));
    } catch(_) {}
}
function _forgetUndo(id){
    try { const all = _readUndoMirror(); delete all[id]; localStorage.setItem(_UNDO_KEY, JSON.stringify(all)); } catch(_) {}
}
function _lookupUndo(act){
    if(act.undo) return act.undo;
    return _readUndoMirror()[act.id] || null;
}

async function undoActivity(id){
    const idx = db.activities.findIndex(a => a.id === id);
    if(idx === -1) return toast(__('Nothing to undo'),'warn');
    const act = db.activities[idx];
    const snap = _lookupUndo(act);
    if(!snap) return toast(__('Nothing to undo'),'warn');
    try{
        const data = JSON.parse(snap.data);
        const collection = snap.collection;
        if(snap.action === 'delete'){
            db[collection].push(data);
        }else if(snap.action === 'update'){
            const i = db[collection].findIndex(x => x.id === data.id);
            if(i >= 0) db[collection][i] = data;
        }else if(snap.action === 'create'){
            const i = db[collection].findIndex(x => x.id === data.id);
            if(i >= 0) db[collection].splice(i, 1);
        }
        await saveDB(collection);
        act.undo = null;
        _forgetUndo(act.id);
        await saveDB('activities');
        toast(__('Undo successful: ') + act.description,'info');
        _refreshView();
    }catch(e){toast(__('Undo failed: ') + e.message,'error');}
}

// ═══════════════════════════════════════════
// TOAST NOTIFICATIONS
// ═══════════════════════════════════════════
// P0-4: optional action slot + ARIA live region. Backwards compatible —
// every existing call site passes a plain string type: toast(msg, 'error').
function toast(msg, opts) {
    const o = (opts && typeof opts === 'object') ? opts : { type: typeof opts === 'string' ? opts : undefined };
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', o.type === 'error' ? 'assertive' : 'polite');
    el.setAttribute('data-toast', '1');
    el.textContent = msg;
    const bg = o.type === 'error' ? '#c62828' : o.type === 'warn' ? '#e65100' : '#1A4325';
    // Stack instead of overlapping so an undo action stays reachable.
    const stacked = document.querySelectorAll('[data-toast]').length;
    Object.assign(el.style, {
        position: 'fixed', bottom: (24 + stacked * 56) + 'px', right: '24px', zIndex: 'var(--z-toast)',
        background: bg, color: 'white', padding: '12px 24px', borderRadius: '8px',
        fontSize: '14px', fontWeight: '600', boxShadow: '0 4px 16px rgba(0,0,0,.25)',
        maxWidth: '360px', transition: 'opacity .3s', opacity: '1',
        display: 'flex', alignItems: 'center', gap: '12px'
    });
    let dismissed = false;
    const dismiss = () => {
        if(dismissed) return;
        dismissed = true;
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 400);
    };
    if(o.actionLabel && typeof o.onAction === 'function'){
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = o.actionLabel;
        Object.assign(btn.style, {
            background: 'transparent', color: 'white', border: '1.5px solid rgba(255,255,255,.7)',
            borderRadius: '6px', padding: '4px 12px', cursor: 'pointer', font: 'inherit',
            fontWeight: '700', fontSize: '13px', flexShrink: '0'
        });
        btn.addEventListener('click', () => {
            try { o.onAction(); } catch(err) { console.error('[toast action]', err); }
            dismiss();
        });
        el.appendChild(btn);
    }
    document.body.appendChild(el);
    setTimeout(dismiss, o.timeout || 3000);
}

// ═══════════════════════════════════════════
// AI ASSISTANT
// ═══════════════════════════════════════════
let _aiOverlay = null;

function showAIAssistant(mode) {
    const labels = { invoice: __('Invoice'), quotation: __('Quotation'), inventory: __('Inventory Item'), receipt: __('Cash Receipt') };
    const placeholders = {
        invoice: __('Describe the invoice, e.g.: "Create invoice for Ahmed Saad, 1x Interactive Display 75" at 79000 EGP, phone +20 101 003 0733"'),
        quotation: __('Describe the quotation, e.g.: "Quotation for Mohamed Ali, 2x Projector Epson at 15000 EGP each, valid 14 days"'),
        inventory: __('Describe the item, e.g.: "New item: Dell Laptop Latitude 5540, SKU LT-001, 10 in stock, cost 15000, sell 18500"'),
        receipt: __('Describe the receipt, e.g.: "Received 5000 EGP in cash from Ahmed Co. for consultation fees"')
    };
    const systemPrompts = {
        invoice: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: client (string), phone (string), items (array of {desc, qty, price}), _terms (array of strings). Do not include markdown code blocks.',
        quotation: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: client (string), phone (string), email (string), items (array of {desc, spec, qty, price}), _terms (array of strings). Do not include markdown code blocks.',
        inventory: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: name (string), sku (string), category (string), unit (string), costPrice (number), salePrice (number), currentStock (number), minStock (number), location (string), supplier (string), description (string). Do not include markdown code blocks.',
        receipt: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: from (string), phone (string), amount (string), method (string), desc (string). Do not include markdown code blocks.'
    };

    if (_aiOverlay) { _aiOverlay.remove(); _aiOverlay = null; }
    const overlay = document.createElement('div');
    overlay.id = 'ai-assistant-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:10003;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = `<div style="background:white;border-radius:14px;padding:24px;max-width:540px;width:100%;box-shadow:0 24px 64px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="color:#1A4325;font-size:16px;display:flex;align-items:center;gap:8px;">${icon('ai')} ${__('AI Assistant')} — ${labels[mode]||__('Form')}</h3>
            <button onclick="closeAIAssistant()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;line-height:1;">×</button>
        </div>
        <p style="font-size:12px;color:#888;margin-bottom:10px;">${__('Describe the data you want to enter in natural language. The AI will fill in the form.')}</p>
        <textarea id="ai-prompt" placeholder="${placeholders[mode]||__('Describe what you want to create...')}" style="width:100%;border:1.5px solid #ddd;padding:10px;border-radius:8px;font-size:13px;font-family:inherit;resize:vertical;min-height:80px;outline:none;box-sizing:border-box;"></textarea>
        <div id="ai-result-area" style="margin-top:10px;display:none;"></div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px;">
            <button onclick="closeAIAssistant()" style="background:white;border:1.5px solid #ddd;padding:9px 18px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button id="ai-apply-btn" onclick="applyAIResult('${mode}')" style="background:#2E7D32;color:white;border:none;padding:9px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;display:none;">${__('Apply to Form')}</button>
            <button onclick="runAIAssistant('${mode}')" style="background:#9c27b0;color:white;border:none;padding:9px 22px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('sparkles')} ${__('Generate')}</button>
        </div>
    </div>`;
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeAIAssistant(); });
    document.body.appendChild(overlay);
    _aiOverlay = overlay;
    setTimeout(() => document.getElementById('ai-prompt')?.focus(), 100);
}

function closeAIAssistant() {
    if (_aiOverlay) { _aiOverlay.remove(); _aiOverlay = null; }
}

async function runAIAssistant(mode) {
    const promptEl = document.getElementById('ai-prompt');
    const prompt = promptEl?.value.trim();
    if (!prompt) { toast(__('Please describe what you want to create'), 'warn'); return; }

    const genBtn = document.querySelector('#ai-assistant-overlay button:last-child');
    if (genBtn) { genBtn.innerHTML = '<span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> ' + __('Generating...'); genBtn.disabled = true; }

    const systemPrompts = {
        invoice: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: client (string), phone (string), items (array of {desc, qty, price}), _terms (array of strings). Do not include markdown code blocks.',
        quotation: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: client (string), phone (string), email (string), items (array of {desc, spec, qty, price}), _terms (array of strings). Do not include markdown code blocks.',
        inventory: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: name (string), sku (string), category (string), unit (string), costPrice (number), salePrice (number), currentStock (number), minStock (number), location (string), supplier (string), description (string). Do not include markdown code blocks.',
        receipt: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: from (string), phone (string), amount (string), method (string), desc (string). Do not include markdown code blocks.'
    };

    try {
        const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
        const resp = await fetch('/api/ai/complete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
            body: JSON.stringify({ prompt, systemMessage: systemPrompts[mode] || '' })
        });
        const data = await resp.json();
        if (data.error) { toast(__('AI Error: ') + data.error, 'error'); if (genBtn) { genBtn.innerHTML = icon('sparkles') + ' ' + __('Generate'); genBtn.disabled = false; } return; }

        window._aiResult = { mode, data: parseAIJSON(data.content) };
        const resultArea = document.getElementById('ai-result-area');
        const applyBtn = document.getElementById('ai-apply-btn');
        if (resultArea) {
            resultArea.style.display = 'block';
            resultArea.innerHTML = `<div style="background:#f3e5f5;padding:10px 12px;border-radius:8px;font-size:12px;color:#4a148c;max-height:160px;overflow-y:auto;"><strong>${__('AI Result:')}</strong><pre style="white-space:pre-wrap;margin:6px 0 0;font-size:11px;">${escapeHtml(JSON.stringify(window._aiResult.data, null, 2))}</pre></div>`;
        }
        if (applyBtn) applyBtn.style.display = 'inline-block';
        toast(__('AI generated data — click "Apply to Form"'));
    } catch (e) {
        toast(__('AI request failed: ') + e.message, 'error');
    }
    if (genBtn) { genBtn.innerHTML = icon('sparkles') + ' ' + __('Generate'); genBtn.disabled = false; }
}

function parseAIJSON(text) {
    try {
        const cleaned = text.replace(/```(?:json)?\s*([\s\S]*?)```/g, '$1').trim();
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start === -1 || end === -1) throw new Error('No JSON object found');
        return JSON.parse(cleaned.slice(start, end + 1));
    } catch (e) {
        toast(__('Failed to parse AI response: ') + e.message, 'error');
        return {};
    }
}

function applyAIResult(mode) {
    const result = window._aiResult;
    if (!result || result.mode !== mode || !result.data) {         toast(__('No AI result to apply'), 'warn'); return; }
    const d = result.data;

    if (mode === 'invoice') {
        if (d.client) { const el = document.getElementById('inv-client'); if (el) el.value = d.client; }
        if (d.phone) { const el = document.getElementById('inv-phone'); if (el) el.value = d.phone; }
        if (d.items && Array.isArray(d.items)) {
            const tbody = document.querySelector('#inv-items tbody');
            if (tbody) {
                tbody.innerHTML = '';
                d.items.forEach(it => {
                    tbody.insertAdjacentHTML('beforeend', invRowHTML(it.desc || '', it.qty || 1, it.price || 0));
                });
            }
        }
        if (d._terms && Array.isArray(d._terms)) {
            const termsEl = document.getElementById('inv-terms');
            if (termsEl) {
                termsEl.innerHTML = d._terms.map(t => invTermLine(t)).join('');
                makeSortable('inv-terms');
            }
        }
        invCalc();
        toast(__('Invoice form populated by AI'));
    } else if (mode === 'quotation') {
        if (d.client) { const el = document.getElementById('q-client'); if (el) el.value = d.client; }
        if (d.phone) { const el = document.getElementById('q-phone'); if (el) el.value = d.phone; }
        if (d.email) { const el = document.getElementById('q-email'); if (el) el.value = d.email; }
        if (d.items && Array.isArray(d.items)) {
            const tbody = document.querySelector('#q-items tbody');
            if (tbody) {
                tbody.innerHTML = '';
                d.items.forEach(it => {
                    tbody.insertAdjacentHTML('beforeend', qRowHTML({
                        desc: it.desc || '', spec: it.spec || '', imgBase64: '', qty: it.qty || 1, price: it.price || 0
                    }));
                });
            }
        }
        if (d._terms && Array.isArray(d._terms)) {
            const termsEl = document.getElementById('q-terms');
            if (termsEl) {
                termsEl.innerHTML = d._terms.map(t => qTermLine(t)).join('');
                makeSortable('q-terms');
            }
        }
        qCalc();
        toast(__('Quotation form populated by AI'));
    } else if (mode === 'inventory') {
        const fieldMap = {
            'it-name': d.name, 'it-sku': d.sku, 'it-category': d.category, 'it-unit': d.unit,
            'it-cost': d.costPrice, 'it-sale': d.salePrice, 'it-current': d.currentStock,
            'it-min': d.minStock, 'it-location': d.location, 'it-supplier': d.supplier, 'it-desc': d.description
        };
        Object.entries(fieldMap).forEach(([id, val]) => {
            if (val !== undefined && val !== null) {
                const el = document.getElementById(id);
                if (el) {
                    if (id==='it-category' && el.tagName==='SELECT' && !Array.from(el.options).some(o=>o.value===val)) {
                        const o=document.createElement('option');o.value=val;o.text=val;el.add(o);
                    }
                    el.value = val;
                }
            }
        });
        toast(__('Inventory form populated by AI'));
    } else if (mode === 'receipt') {
        if (d.from) { const el = document.getElementById('rec-from'); if (el) el.value = d.from; }
        if (d.phone) { const el = document.getElementById('rec-phone'); if (el) el.value = d.phone; }
        if (d.amount) { const el = document.getElementById('rec-amount'); if (el) el.value = d.amount; }
        if (d.method) { const el = document.getElementById('rec-method'); if (el) el.value = d.method; }
        if (d.desc) { const el = document.getElementById('rec-desc'); if (el) el.value = d.desc; }
        toast(__('Receipt form populated by AI'));
    }
    closeAIAssistant();
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ═══════════════════════════════════════════
// SHARED COST CALCULATOR
// ═══════════════════════════════════════════
function calcLandedCost(items, rate, customsEGP, shippingTotal) {
    const grandTotalUSD = items.reduce((s, it) => s + (it.qty || 0) * (it.priceUSD || 0), 0);
    let rows = items.map(it => {
        const totalUSD = (it.qty || 0) * (it.priceUSD || 0);
        const shipUSD = grandTotalUSD > 0 ? (totalUSD / grandTotalUSD) * shippingTotal : 0;
        const subUSD = totalUSD + shipUSD;
        const itemCustomsEGP = grandTotalUSD > 0 ? (totalUSD / grandTotalUSD) * (customsEGP || 0) : 0;
        const totalEGP = subUSD * rate + itemCustomsEGP;
        const unitEGP = it.qty > 0 ? totalEGP / it.qty : 0;
        return { desc: it.desc, qty: it.qty, priceUSD: it.priceUSD, totalUSD, shipUSD, subUSD, customsEGP: itemCustomsEGP, totalEGP, unitEGP };
    });
    const grandQty = rows.reduce((s, r) => s + (r.qty || 0), 0);
    const grandTotals = {
        qty: grandQty,
        totalUSD: rows.reduce((s, r) => s + r.totalUSD, 0),
        shipUSD: rows.reduce((s, r) => s + r.shipUSD, 0),
        subUSD: rows.reduce((s, r) => s + r.subUSD, 0),
        customsEGP: rows.reduce((s, r) => s + r.customsEGP, 0),
        totalEGP: rows.reduce((s, r) => s + r.totalEGP, 0)
    };
    return { rows, grandTotals };
}

// ═══════════════════════════════════════════
// AI AGENT — floating chat window (system-wide)
// ═══════════════════════════════════════════
let _aiFloatingInitialized = false;
let _agentMessages = [];
let _pendingImage = null;
// 'contact' = business-card / note image → contact extraction.
// 'purchase' = invoice image or PDF → purchase-cost draft (review before save).
let _agentUploadKind = 'contact';
let _agentPurchaseDraft = null;
const AGENT_MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const AGENT_PURCHASE_FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
const AGENT_SHEET_FILE_TYPES = [
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'application/csv'
];
const AGENT_PURCHASE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
let _agentXlsxPromise = null;

function _ensureAIFloatingElements() {
    if (_aiFloatingInitialized) return;
    _aiFloatingInitialized = true;

    // Floating trigger icon (bottom-right)
    const floatIcon = document.createElement('div');
    floatIcon.id = 'ai-float-icon';
    floatIcon.innerHTML = icon('ai').replace('width="16"','width="28"').replace('height="16"','height="28"').replace('stroke="currentColor"','stroke="white"');
    floatIcon.setAttribute('title', __('AI Agent'));
    floatIcon.addEventListener('click', toggleAIAgent);
    document.body.appendChild(floatIcon);

    // Floating chat window (hidden by default)
    const win = document.createElement('div');
    win.id = 'ai-float-window';
    win.style.display = 'none';
    win.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid #eee;flex-shrink:0;">
            <h3 style="color:#1A4325;font-size:15px;display:flex;align-items:center;gap:8px;margin:0;">${icon('ai')} ${__('AI Agent')}</h3>
            <div style="display:flex;gap:6px;">
                <button onclick="clearAgentChat()" style="background:#f5f5f5;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;color:#666;">${__('New Chat')}</button>
                <button onclick="closeAIAgent()" style="background:none;border:none;font-size:20px;cursor:pointer;color:#aaa;line-height:1;">×</button>
            </div>
        </div>
        <div id="agent-chat-messages" style="flex:1;overflow-y:auto;padding:16px 20px;min-height:0;display:flex;flex-direction:column;gap:10px;">
            <div style="background:#f3e5f5;padding:12px 14px;border-radius:10px;font-size:12px;color:#4a148c;align-self:flex-start;max-width:85%;line-height:1.5;">
                ${icon('ai')} ${__('I\'m your ERP assistant. I can create invoices, quotations, inventory items, receipts, customers, leads, activities, and look up data. Try a command like:')}
                <div style="margin-top:6px;font-size:11px;color:#7b1fa2;">• ${__('"Create invoice for Ahmed, 1x Display at 79000 EGP"')}</div>
                <div style="font-size:11px;color:#7b1fa2;">• ${__('"Add inventory item: Dell laptop, SKU LT-001, 10 in stock"')}</div>
                <div style="font-size:11px;color:#7b1fa2;">• ${__('"Add lead: Mohamed Ali from ABC Corp, value 50000"')}</div>
                <div style="font-size:11px;color:#7b1fa2;">• ${__('"Log activity: called client about quotation"')}</div>
                <div style="margin-top:6px;font-size:11px;color:#7b1fa2;">${icon('upload')} ${__('You can also upload an image (business card, note, document) and I\'ll extract the contact info!')}</div>
                <div style="margin-top:4px;font-size:11px;color:#1565C0;">${icon('file')} ${__('You can also upload a purchase invoice (PDF or image) and I\'ll prepare it in Purchase Costs for your review!')}</div>
            </div>
        </div>
        <div id="agent-image-preview" style="display:none;padding:8px 20px 0 20px;flex-shrink:0;">
            <div style="display:flex;align-items:center;gap:8px;background:#f9f9f9;border-radius:8px;padding:6px 10px;">
                <img id="agent-preview-thumb" src="" style="width:36px;height:36px;object-fit:cover;border-radius:4px;border:1px solid #ddd;">
                <span id="agent-preview-name" style="font-size:12px;color:#666;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
                <button onclick="clearPendingImage()" style="background:none;border:none;font-size:16px;cursor:pointer;color:#999;line-height:1;">×</button>
            </div>
        </div>
        <div style="border-top:1px solid #eee;padding:12px 20px;display:flex;gap:8px;flex-shrink:0;">
            <textarea id="agent-chat-input" rows="1" placeholder="${__('Type a command... (Ctrl+Enter to send)')}" style="flex:1;border:1.5px solid #ddd;padding:9px 12px;border-radius:8px;font-size:13px;outline:none;font-family:inherit;resize:none;overflow-y:auto;line-height:1.4;max-height:100px;"></textarea>
            <button id="agent-image-btn" onclick="openAgentUpload('contact')" style="background:#7b1fa2;color:white;border:none;padding:9px 12px;border-radius:7px;cursor:pointer;font-size:16px;line-height:1;" title="${__('Upload image to extract contact info')}">${icon('upload')}</button>
            <button id="agent-purchase-btn" onclick="openAgentUpload('purchase')" style="background:#1565C0;color:white;border:none;padding:9px 12px;border-radius:7px;cursor:pointer;font-size:16px;line-height:1;" title="${__('Extract purchase invoice')}">${icon('file')}</button>
            <button id="agent-send-btn" onclick="sendAgentMessage()" style="background:#9c27b0;color:white;border:none;padding:9px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;white-space:nowrap;">${__('Send')}</button>
        </div>`;
    document.body.appendChild(win);

    // Hidden file input for image upload
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.id = 'agent-image-input';
    fileInput.accept = 'image/*';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', handleImageUpload);
    document.body.appendChild(fileInput);

    // Wire up keys: Ctrl+Enter / Shift+Enter = send, Enter = newline
    const chatInput = document.getElementById('agent-chat-input');
    chatInput?.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.shiftKey)) {
            e.preventDefault();
            sendAgentMessage();
        }
    });
    // Auto-resize textarea
    chatInput?.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 100) + 'px';
    });
}

function toggleAIAgent() {
    _ensureAIFloatingElements();
    const win = document.getElementById('ai-float-window');
    const icon = document.getElementById('ai-float-icon');
    if (win.style.display === 'none' || !win.style.display) {
        win.style.display = 'flex';
        icon.classList.add('active');
        setTimeout(() => document.getElementById('agent-chat-input')?.focus(), 100);
    } else {
        win.style.display = 'none';
        icon.classList.remove('active');
    }
}

function showAIAgent() {
    _ensureAIFloatingElements();
    const win = document.getElementById('ai-float-window');
    const icon = document.getElementById('ai-float-icon');
    if (win) win.style.display = 'flex';
    if (icon) icon.classList.add('active');
    setTimeout(() => document.getElementById('agent-chat-input')?.focus(), 100);
}

function closeAIAgent() {
    const win = document.getElementById('ai-float-window');
    if (win) win.style.display = 'none';
    const icon = document.getElementById('ai-float-icon');
    if (icon) icon.classList.remove('active');
}

async function handleImageUpload() {
    const input = document.getElementById('agent-image-input');
    const file = input?.files?.[0];
    if (!file) return;
    input.value = '';

    try {
        const fileKind = _agentFileKind(file);
        const allowed = _agentUploadKind === 'purchase'
            ? (fileKind === 'pdf' || fileKind === 'sheet'
                || (fileKind === 'image' && AGENT_PURCHASE_IMAGE_TYPES.includes((file.type || '').toLowerCase())))
            : (fileKind === 'image');
        if (!allowed) {
            toast(_agentUploadKind === 'purchase' ? __('Unsupported file type') : __('Only image files are allowed'), 'warn');
            return;
        }
        if (file.size > AGENT_MAX_UPLOAD_BYTES) {
            toast(__('File is too large (max 12 MB)'), 'warn');
            return;
        }

        let base64 = '';
        let pages = null;
        let text = '';
        let textKind = '';
        let truncated = false;
        let pageCount = 0;
        let isSheet = false;

        if (fileKind === 'pdf') {
            toast(__('Preparing PDF pages...'), 'info');
            const rendered = await _agentPdfPages(file);
            pages = rendered.pages;
            truncated = rendered.truncated;
            pageCount = rendered.pageCount;
            if (!pages.length) throw new Error(__('Could not read any PDF pages'));
            base64 = pages[0];
            // A PDF with a text layer is read as text (no image service
            // needed); a scan keeps its page images.
            if (rendered.text && rendered.text.trim()) { text = rendered.text; textKind = 'pdf'; }
        } else if (fileKind === 'sheet') {
            isSheet = true;
            toast(__('Reading spreadsheet...'), 'info');
            const parsed = await _agentSheetText(file);
            text = parsed.text;
            textKind = 'sheet';
            truncated = parsed.truncated;
        } else {
            const reader = new FileReader();
            base64 = await new Promise((resolve, reject) => {
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
            pages = [base64];
            pageCount = 1;
        }

        _pendingImage = { base64, name: file.name, kind: _agentUploadKind, pages, text, textKind, truncated, pageCount, isSheet };

        const previewContainer = document.getElementById('agent-image-preview');
        const thumb = document.getElementById('agent-preview-thumb');
        const nameEl = document.getElementById('agent-preview-name');
        if (previewContainer && thumb && nameEl) {
            if (base64) {
                thumb.style.display = '';
                thumb.src = base64;
            } else {
                thumb.style.display = 'none';
            }
            nameEl.textContent = file.name + (_agentUploadKind === 'purchase'
                ? (isSheet ? ' · ' + __('Spreadsheet') : ' · ' + pageCount + ' ' + __('PDF pages'))
                : '');
            previewContainer.style.display = '';
        }

        document.getElementById('agent-chat-input')?.focus();
    } catch (e) {
        addAgentMessage('bot', `<strong style="color:#c62828;">${icon('x')} ${__('Error reading image:')}</strong> ${escapeHtml(e.message)}`);
    }
}

// Which kind of file the user picked: image, PDF or spreadsheet.
function _agentFileKind(file) {
    const name = (file?.name || '').toLowerCase();
    const type = (file?.type || '').toLowerCase();
    if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
    if (AGENT_SHEET_FILE_TYPES.includes(type) || /\.xlsx?$/.test(name) || /\.csv$/.test(name)) return 'sheet';
    if (type.startsWith('image/')) return 'image';
    return 'unknown';
}

// Load the vendored SheetJS build on demand (browser UMD bundle).
function _loadXlsxLib() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (_agentXlsxPromise) return _agentXlsxPromise;
    _agentXlsxPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/js/vendor/xlsx/xlsx.full.min.js';
        s.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error(__('Could not read any rows from the spreadsheet')));
        s.onerror = () => reject(new Error(__('Could not read any rows from the spreadsheet')));
        document.head.appendChild(s);
    });
    return _agentXlsxPromise;
}

// Read a spreadsheet (xls/xlsx/csv) in the browser and turn the first
// non-empty sheet into plain text rows. The file itself never leaves the
// browser — only the extracted rows travel to the AI route.
async function _agentSheetText(file) {
    const XLSX = await _loadXlsxLib();
    const isCsv = /\.csv$/i.test(file.name || '') || /csv/i.test(file.type || '');
    const wb = isCsv
        ? XLSX.read(await file.text(), { type: 'string' })
        : XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const lines = [];
    let sheetName = '';
    for (const name of wb.SheetNames) {
        const ws = wb.Sheets[name];
        if (!ws || !ws['!ref']) continue;
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, blankrows: false, defval: '' });
        const text = rows
            .map(r => (r || []).map(c => String(c == null ? '' : c).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '))
            .filter(Boolean);
        if (!text.length) continue;
        sheetName = name;
        lines.push(`--- Sheet: ${name} ---`);
        lines.push(...text);
        break; // the first populated sheet is the invoice
    }
    if (!lines.length) throw new Error(__('Could not read any rows from the spreadsheet'));
    const full = lines.join('\n');
    return { text: full.slice(0, 60000), sheet: sheetName, truncated: full.length > 60000 };
}

// Which kind of upload the user asked for: contact extraction or a
// purchase invoice (image or PDF). Kept separate so a business card is
// never sent to the invoice extractor.
function openAgentUpload(kind) {
    _agentUploadKind = kind === 'purchase' ? 'purchase' : 'contact';
    const input = document.getElementById('agent-image-input');
    if (!input) return;
    input.accept = _agentUploadKind === 'purchase' ? 'image/*,application/pdf,.xls,.xlsx,.csv' : 'image/*';
    input.value = '';
    input.click();
}

// ── Local OCR fallback ─────────────────────────────────────────────
// When the provider's vision service is down (or the configured model
// cannot read images), the browser reads the picture itself with
// tesseract.js and the request is retried as plain text on the text
// model. The first run downloads the English language data from the CDN
// once; the browser caches it afterwards.
let _agentTesseractPromise = null;
const AGENT_TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

function _loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (_agentTesseractPromise) return _agentTesseractPromise;
    _agentTesseractPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = AGENT_TESSERACT_CDN;
        s.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error(__('Could not read any text in the image')));
        s.onerror = () => { _agentTesseractPromise = null; reject(new Error(__('Could not read any text in the image'))); };
        document.head.appendChild(s);
    });
    return _agentTesseractPromise;
}

// The provider refused the image (safety screening outage / image-blind
// model): these codes mean the picture itself could not be read.
function _agentVisionFailed(data) {
    return !!(data && data.ok === false && (data.code === 'vision_unavailable' || data.code === 'vision_not_supported'));
}

// Which pictures belong to this upload: the PDF pages (or photo) of an
// invoice, or the single contact photo.
function _agentOcrImages(sendingImage) {
    if (!sendingImage) return [];
    if (sendingImage.kind === 'purchase') return Array.isArray(sendingImage.pages) ? sendingImage.pages : [];
    return sendingImage.base64 ? [sendingImage.base64] : [];
}

// Read every image locally and return one text block (60k cap, like the
// other document paths). Throws when OCR finds nothing to send.
async function _agentOcrText(images) {
    const Tesseract = await _loadTesseract();
    // Two browser realities shape this helper:
    //  - Chrome refuses cross-origin workers, so tesseract runs in its
    //    default blob: worker (the app's CSP allows blob: workers);
    //  - fetch() refuses data: URLs, so every image is decoded onto a
    //    canvas first and the canvas is what the OCR actually reads.
    // 'eng+ara': English for invoices and part numbers, Arabic for cards
    // and locally-printed documents (the Arabic model is a ~1.6MB add-on).
    const worker = await Tesseract.createWorker('eng+ara', 1);
    try {
        const parts = [];
        let number = 0;
        for (const src of images) {
            if (!src) continue;
            number++;
            const canvas = await _agentImageCanvas(src);
            const result = await worker.recognize(canvas);
            const pageText = String((result && result.data && result.data.text) || '').replace(/[ \t]+/g, ' ').trim();
            if (pageText) parts.push(images.length > 1 ? `--- Page ${number} ---\n${pageText}` : pageText);
        }
        const full = parts.join('\n').trim();
        if (!full) throw new Error(__('Could not read any text in the image'));
        return full.slice(0, 60000);
    } finally {
        try { await worker.terminate(); } catch (_) { /* the worker may already be gone */ }
    }
}

// Decode an image (data:, blob: or http) onto a canvas the OCR can read.
function _agentImageCanvas(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            canvas.getContext('2d').drawImage(img, 0, 0);
            resolve(canvas);
        };
        img.onerror = () => reject(new Error(__('Could not read any text in the image')));
        img.src = src;
    });
}

// Render a PDF to page images in the browser (PDF.js, vendored locally) so
// the vision model sees the actual page — scanned invoices included.
// At most 4 pages are sent; a longer PDF is truncated with a warning.
// The PDF's TEXT layer is extracted too: a born-digital invoice can then be
// read by the text model (no image service needed, better number accuracy).
async function _agentPdfPages(file) {
    const pdfjs = await import('/js/vendor/pdfjs/pdf.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = '/js/vendor/pdfjs/pdf.worker.min.js';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = [];
    const textParts = [];
    const pageCount = Math.min(doc.numPages, 4);
    for (let number = 1; number <= pageCount; number++) {
        const page = await doc.getPage(number);
        const viewport = page.getViewport({ scale: 1.6 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        pages.push(canvas.toDataURL('image/jpeg', 0.85));
        try {
            const content = await page.getTextContent();
            const pageText = (content.items || [])
                .map(item => String(item.str || ''))
                .join(' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (pageText) textParts.push(`--- Page ${number} ---\n${pageText}`);
        } catch (_) { /* a page without a text layer is fine */ }
    }
    const truncated = doc.numPages > 4;
    const text = textParts.join('\n').slice(0, 60000);
    try { await doc.destroy(); } catch (_) {}
    return { pages, text, truncated, pageCount };
}

function agentAddFromImage(type, data) {
    const input = document.getElementById('agent-chat-input');
    let cmd = type === 'lead' ? `${__('Add lead: ')}${data.name || __('Unknown')}` : `${__('Add customer: ')}${data.name || __('Unknown')}`;
    if (data.phone) cmd += `${__(', phone: ')}${data.phone}`;
    if (data.company) cmd += `${__(', company: ')}${data.company}`;
    if (data.email) cmd += `${__(', email: ')}${data.email}`;
    if (data.notes) cmd += `${__(', notes: ')}${data.notes}`;
    if (data.address) cmd += `${__(', address: ')}${data.address}`;
    if (input) input.value = cmd;
    sendAgentMessage();
}

function clearAgentChat() {
    const msgs = document.getElementById('agent-chat-messages');
    if (msgs) {
        const welcome = msgs.querySelector('div:first-child');
        msgs.innerHTML = '';
        if (welcome) msgs.appendChild(welcome.cloneNode(true));
    }
    _agentMessages = [];
    _pendingImage = null;
    const input = document.getElementById('agent-chat-input');
    if (input) input.value = '';
    input?.focus();
}

function addAgentMessage(role, html) {
    const msgs = document.getElementById('agent-chat-messages');
    if (!msgs) return;
    const bubble = document.createElement('div');
    const isUser = role === 'user';
    bubble.style.cssText = `background:${isUser?'#e8eaf6':'#e8f5e9'};padding:10px 14px;border-radius:10px;font-size:13px;color:${isUser?'#283593':'#1A4325'};align-self:${isUser?'flex-end':'flex-start'};max-width:85%;line-height:1.5;white-space:pre-wrap;word-break:break-word;`;
    bubble.innerHTML = html;
    msgs.appendChild(bubble);
    msgs.scrollTop = msgs.scrollHeight;
}

// Known AI failures get a clear explanation in the user's language instead
// of the provider's raw English message.
const AGENT_ERROR_TEXT = {
    vision_unavailable: 'AI image service is temporarily unavailable. Please try again in a minute.',
    vision_not_supported: 'The configured AI model cannot read images. Set a vision model in Settings.'
};
function agentErrorText(data, fallback) {
    if (data && data.code && AGENT_ERROR_TEXT[data.code]) return __(AGENT_ERROR_TEXT[data.code]);
    return (data && (data.error || data.message)) || fallback || '';
}

async function sendAgentMessage() {
    const input = document.getElementById('agent-chat-input');
    const command = input?.value.trim();
    if (!command && !_pendingImage) { toast(__('Please enter a command'), 'warn'); return; }

    let userContent = '';
    if (_pendingImage) {
        if (_pendingImage.base64) {
            userContent += `<div style="display:flex;align-items:center;gap:8px;margin-bottom:${command ? '6px' : '0'};"><img src="${_pendingImage.base64}" style="width:60px;height:60px;object-fit:cover;border-radius:6px;border:1px solid #ddd;"></div>`;
        } else {
            userContent += `<div style="display:flex;align-items:center;gap:6px;margin-bottom:${command ? '6px' : '0'};font-size:12px;color:#555;">${icon('file')} ${escapeHtml(_pendingImage.name)}</div>`;
        }
    }
    if (command) userContent += escapeHtml(command);
    addAgentMessage('user', userContent);

    const sendingImage = _pendingImage;
    clearPendingImage();
    input.value = '';
    input.style.height = 'auto';
    input.disabled = true;

    const sendBtn = document.getElementById('agent-send-btn');
    if (sendBtn) sendBtn.disabled = true;

    addAgentMessage('bot', '<span style="color:#888;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> ' + __('Processing...') + '</span>');

    try {
        const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
        const isPurchase = !!(sendingImage && sendingImage.kind === 'purchase');
        let resp;
        if (isPurchase) {
            // Purchase invoices go to the dedicated read-only extractor:
            // it returns a draft for review, it never writes to the ERP.
            resp = await fetch('/api/ai/agent/purchase-document', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
                body: JSON.stringify({ pages: sendingImage.pages, text: sendingImage.text, textKind: sendingImage.textKind, prompt: command })
            });
        } else {
            const body = { command };
            if (sendingImage) body.image = sendingImage.base64;
            resp = await fetch('/api/ai/agent', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
                body: JSON.stringify(body)
            });
        }
        let data = await resp.json();

        // The provider could not read the image (vision outage or a model
        // without vision): read it on this device with local OCR and retry
        // as plain text — the text model still works.
        if (_agentVisionFailed(data) && _agentOcrImages(sendingImage).length) {
            try {
                toast(__('Reading the image on your device (OCR)...'), 'info');
                const ocrText = await _agentOcrText(_agentOcrImages(sendingImage));
                if (isPurchase) {
                    resp = await fetch('/api/ai/agent/purchase-document', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
                        body: JSON.stringify({ text: ocrText, textKind: 'ocr', prompt: command })
                    });
                } else {
                    resp = await fetch('/api/ai/agent', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
                        body: JSON.stringify({ command, text: ocrText, textKind: 'ocr' })
                    });
                }
                data = await resp.json();
            } catch (_) {
                // OCR found nothing (or the CDN is unreachable): keep the
                // original vision error so the user still sees why it failed.
            }
        }

        // Remove the "Processing..." bubble
        const msgs = document.getElementById('agent-chat-messages');
        if (msgs) {
            const last = msgs.lastElementChild;
            if (last && last.textContent.includes('Processing...')) last.remove();
        }

        if (isPurchase) {
            if (data.ok && data.invoice) {
                _agentPurchaseDraft = data.invoice;
                const inv = data.invoice;
                const warnings = (Array.isArray(inv.warnings) ? inv.warnings : []).filter(Boolean);
                const itemLines = (inv.items || []).map(it =>
                    `${escapeHtml(it.desc)} — ${Number(it.qty) || 0} × ${(Number(it.price) || 0).toLocaleString()} ${escapeHtml(inv.currency || 'USD')}`
                ).join('<br>');
                const cur = inv.currency || 'USD';
                addAgentMessage('bot', `<div style="background:#fff;border:1.5px solid #1565C0;border-radius:10px;padding:12px;">
                        <div style="color:#1565C0;font-weight:700;font-size:13px;margin-bottom:6px;">${icon('package')} ${__('Extracted purchase invoice')}</div>
                        <div style="font-size:12px;color:#555;line-height:1.6;">${escapeHtml(inv.supplier || '')}${inv.invoiceNo ? ' · ' + escapeHtml(inv.invoiceNo) : ''}${inv.date ? ' · ' + escapeHtml(inv.date) : ''}<br>${itemLines}</div>
                        ${warnings.length ? `<div style="margin-top:8px;color:#e65100;font-size:11px;line-height:1.5;">${__('Warnings:')} ${warnings.map(w => escapeHtml(w)).join(' • ')}</div>` : ''}
                        ${sendingImage.truncated ? `<div style="margin-top:6px;color:#e65100;font-size:11px;">${__('Only the first 4 pages were sent')}</div>` : ''}
                        <div style="margin-top:10px;padding:8px;background:#f5f9ff;border-radius:8px;border:1px solid #bbdefb;">
                            <div style="font-size:11px;color:#1565C0;font-weight:700;margin-bottom:6px;">${__('Freight and rate (edit before review)')}</div>
                            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                                <label style="font-size:11px;color:#555;display:flex;flex-direction:column;gap:2px;">${__('Exchange Rate (USD → EGP')}
                                    <input id="agent-rate-input" type="number" step="0.01" min="0.01" value="${cur === 'USD' ? (Number(inv.exchangeRate) || 50) : 1}" style="width:110px;padding:5px;border:1px solid #90caf9;border-radius:4px;font-size:12px;">
                                </label>
                                <label style="font-size:11px;color:#555;display:flex;flex-direction:column;gap:2px;">${__('Customs (EGP')}
                                    <input id="agent-customs-input" type="number" step="1" min="0" value="${Number(inv.customsEGP) || 0}" style="width:110px;padding:5px;border:1px solid #90caf9;border-radius:4px;font-size:12px;">
                                </label>
                                <label style="font-size:11px;color:#555;display:flex;flex-direction:column;gap:2px;">${__('Shipping')} (${escapeHtml(cur)})
                                    <input id="agent-shipping-input" type="number" step="1" min="0" value="${Number(inv.shipping) || 0}" style="width:110px;padding:5px;border:1px solid #90caf9;border-radius:4px;font-size:12px;">
                                </label>
                            </div>
                        </div>
                        <div style="margin-top:10px;"><button onclick="agentReviewPurchaseInvoice()" style="background:#1565C0;color:#fff;border:none;padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:700;">${icon('package')} ${__('Review in Purchase Costs')}</button></div>
                    </div>`);
            } else {
                addAgentMessage('bot', `<strong style="color:#c62828;">${icon('x')} ${escapeHtml(agentErrorText(data, __('Could not extract invoice data')))}</strong>`);
            }
        } else if (data.pending) {
            const token = data.confirmToken;
            addAgentMessage('bot',
                `<div data-confirm="${token}" style="background:#fff3e0;border:1.5px solid #ff9800;border-radius:10px;padding:12px;margin:0;">
                    <div style="color:#e65100;font-weight:700;font-size:13px;margin-bottom:6px;">${icon('w')} ${__('Confirmation Required')}</div>
                    <div style="color:#555;font-size:12px;line-height:1.5;margin-bottom:10px;">${escapeHtml(data.message)}</div>
                    <div style="display:flex;gap:8px;">
                        <button onclick="agentConfirmDelete('${token}')" style="background:#2E7D32;color:#fff;border:none;padding:6px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('t')} ${__('Confirm Delete')}</button>
                        <button onclick="agentCancelDelete('${token}')" style="background:#bdbdbd;color:#333;border:none;padding:6px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${__('Cancel')}</button>
                    </div>
                </div>`);
        } else if (data.exportData) {
            const blob = new Blob([data.exportData], { type: data.exportMime || 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = data.exportFilename || 'export.csv'; a.click();
            URL.revokeObjectURL(url);
            addAgentMessage('bot', `<strong style="color:#2E7D32;">${icon('inbox')} ${__('Downloaded:')} ${escapeHtml(data.exportFilename)}</strong><br><span style="font-size:12px;color:#555;">${escapeHtml(data.message)}</span>`);
        } else if (data.ok) {
            let detailHtml = '';
            if (data.data) {
                detailHtml = formatDataForDisplay(data.data);
            }
            addAgentMessage('bot', `<strong style="color:#2E7D32;">${icon('t')} ${escapeHtml(data.message)}</strong>${detailHtml}`);
            const msgShort = (data.message || '').slice(0, 80);
            addNotification('ai_agent', __('AI Agent Action'), msgShort);
            await initDB();
            _refreshView();
        } else {
            let errDetail = '';
            if (data.raw) errDetail = `<pre style="white-space:pre-wrap;margin:8px 0 0;font-size:11px;color:#888;background:#f9f9f9;padding:8px;border-radius:6px;">${escapeHtml(data.raw)}</pre>`;
            addAgentMessage('bot', `<strong style="color:#c62828;">${icon('x')} ${escapeHtml(agentErrorText(data, __('Command failed')))}</strong>${errDetail}`);
        }
    } catch (e) {
        const msgs = document.getElementById('agent-chat-messages');
        if (msgs) {
            const last = msgs.lastElementChild;
            if (last && last.textContent.includes('Processing...')) last.remove();
        }
        addAgentMessage('bot', `<strong style="color:#c62828;">${icon('x')} ${__('Error:')}</strong> ${escapeHtml(e.message)}`);
    }
    input.disabled = false;
    input.focus();
    if (sendBtn) sendBtn.disabled = false;
}

function clearPendingImage() {
    _pendingImage = null;
    const preview = document.getElementById('agent-image-preview');
    if (preview) preview.style.display = 'none';
}

// Open the extracted invoice in the existing Purchase Costs form so the
// user can check every line before saving. Nothing is written until they
// press Save Purchase Invoice themselves.
function agentReviewPurchaseInvoice() {
    if (!_agentPurchaseDraft) {
        toast(__('No extracted invoice to review'), 'warn');
        return;
    }
    if (typeof openPurchaseModalFromAI !== 'function') {
        toast(__('Purchase Costs is not available'), 'warn');
        return;
    }
    // Freight / customs / rate can be corrected here before the form opens.
    const draft = Object.assign({}, _agentPurchaseDraft);
    const readNum = (id, fallback) => {
        const v = parseFloat(document.getElementById(id)?.value);
        return Number.isFinite(v) ? v : fallback;
    };
    draft.exchangeRate = readNum('agent-rate-input', draft.exchangeRate);
    draft.customsEGP = readNum('agent-customs-input', draft.customsEGP);
    draft.shipping = readNum('agent-shipping-input', draft.shipping);
    openPurchaseModalFromAI(draft);
}

async function agentConfirmDelete(token) {
    const msgs = document.getElementById('agent-chat-messages');
    if (msgs) {
        // Remove the confirmation card
        const confirmCard = msgs.querySelector(`[data-confirm="${token}"]`);
        if (confirmCard) confirmCard.remove();
    }
    addAgentMessage('bot', '<span style="color:#888;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> ' + __('Deleting...') + '</span>');
    try {
        const t = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
        const resp = await fetch('/api/ai/agent/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-auth-token': t },
            body: JSON.stringify({ confirmToken: token })
        });
        const data = await resp.json();
        if (msgs) {
            const last = msgs.lastElementChild;
            if (last && last.textContent.includes('Deleting...')) last.remove();
        }
        if (data.ok) {
            addAgentMessage('bot', `<strong style="color:#2E7D32;">${icon('t')} ${escapeHtml(data.message)}</strong>`);
            await initDB();
            _refreshView();
        } else {
            addAgentMessage('bot', `<strong style="color:#c62828;">${icon('x')} ${escapeHtml(data.error || __('Delete failed'))}</strong>`);
        }
    } catch (e) {
        if (msgs) {
            const last = msgs.lastElementChild;
            if (last && last.textContent.includes('Deleting...')) last.remove();
        }
        addAgentMessage('bot', `<strong style="color:#c62828;">${icon('x')} ${__('Error:')}</strong> ${escapeHtml(e.message)}`);
    }
}

function agentCancelDelete(token) {
    const msgs = document.getElementById('agent-chat-messages');
    if (msgs) {
        const confirmCard = msgs.querySelector(`[data-confirm="${token}"]`);
        if (confirmCard) confirmCard.remove();
    }
    addAgentMessage('bot', `<span style="color:#888;">${icon('k')} ${__('Deletion cancelled.')}</span>`);
}

function formatDataForDisplay(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return '';
    const sample = arr[0];
    let label = __('Records');
    if (sample.client !== undefined && sample._items !== undefined) label = __('Invoice');
    else if (sample.from !== undefined) label = __('Receipt');
    else if (sample.name !== undefined && sample.sku !== undefined) label = __('Inventory Item');
    else if (sample.name !== undefined && sample.stage !== undefined) label = __('Lead');
    else if (sample.name !== undefined && sample.created !== undefined) label = __('Customer');
    else if (sample.type !== undefined && sample.description !== undefined) label = __('Activity');
    else if (sample.name !== undefined && sample.category !== undefined) label = __('Supplier');
    else if (sample.client !== undefined && sample._tax !== undefined) label = __('Quotation');

    const rows = arr.slice(0, 20).map(r => {
        if (label === 'Invoice') return `  ${icon('f')} #${r.id} — ${r.client}, EGP ${(r.total || 0).toLocaleString()} (${r.date || ''})`;
        if (label === 'Receipt') return `  ${icon('d')} #${r.id} — from ${r.from}, ${r.amount} (${r.date || ''})`;
        if (label === 'Inventory Item') return `  ${icon('p')} ${r.name} (${r.sku || 'N/A'}) — stock: ${r.currentStock || 0}, price: EGP ${(r.salePrice || 0).toLocaleString()}`;
        if (label === 'Lead') return `  ${icon('u')} ${r.name}${r.company ? ' · ' + r.company : ''} — EGP ${(r.value || 0).toLocaleString()} (${r.stage || 'new'})`;
        if (label === 'Customer') return `  ${icon('v')} ${r.name} — ${r.phone || 'N/A'}${r.company ? ' · ' + r.company : ''}`;
        if (label === 'Activity') return `  ${r.type === 'login' ? `${icon('l')}` : `${icon('c')}`} ${r.description || ''} — ${r.date || ''}`;
        if (label === 'Supplier') return `  ${icon('z')} ${r.name} — ${r.phone || 'N/A'}`;
        if (label === 'Quotation') return `  ${icon('document')} #${r.id} — ${r.client}, EGP ${(r.total || 0).toLocaleString()} (${r.date || ''})`;
        return `  • ${r.name || r.id || JSON.stringify(r).slice(0, 60)}`;
    }).join('\n');

    const more = arr.length > 20 ? `\n  ${__('...and ')}${arr.length - 20}${__(' more')}` : '';
    return `<pre style="white-space:pre-wrap;margin:8px 0 0;font-size:12px;color:#333;background:#f9f9f9;padding:10px;border-radius:8px;line-height:1.6;">${escapeHtml(rows + more)}</pre>`;
}

// ═══════════════════════════════════════════
// NOTIFICATION SYSTEM
// ═══════════════════════════════════════════
const NOTIF_TYPES = {
    add:       { icon: `${icon('t')}`, color: '#2E7D32' },
    delete:    { icon: `${icon('k')}`, color: '#c62828' },
    update:    { icon: `${icon('e')}`, color: '#1565C0' },
    payment:   { icon: `${icon('d')}`, color: '#e65100' },
    low_stock: { icon: `${icon('w')}`, color: '#c62828' },
    ai_agent:  { icon: `${icon('ai')}`, color: '#9c27b0' },
    crm:       { icon: `${icon('c')}`, color: '#1565C0' },
    whatsapp:  { icon: `${icon('whatsapp')}`, color: '#25D366' },
    info:      { icon: `${icon('info')}`, color: '#1A4325' }
};
let _notifications = [];

function initNotifications() {
    _notifications = JSON.parse(_ls('optech_notifications','[]'));
    _renderNotifBadge();
}

function addNotification(type, title, message, link, avatar) {
    const n = { id: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6), type, title, message, link: link || '', avatar: avatar || '', read: false, timestamp: new Date().toISOString() };
    _notifications.unshift(n);
    if (_notifications.length > 100) _notifications.length = 100;
    _saveNotifs();
    _renderNotifBadge();
    // A panel left open must show the arrival as it happens — the
    // list used to refresh only on clear/remove, so a live message
    // landing behind an open panel stayed invisible.
    const np = document.getElementById('notif-panel');
    if (np && np.style.display !== 'none') _renderNotifPanel();
    toast(message);
}

function _saveNotifs() {
    _lss('optech_notifications', JSON.stringify(_notifications));
}

function _renderNotifBadge() {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    const unread = _notifications.filter(n => !n.read).length;
    badge.textContent = unread > 99 ? '99+' : unread;
    badge.style.display = unread ? '' : 'none';
}

function toggleNotifPanel() {
    const panel = document.getElementById('notif-panel');
    if (!panel) { _renderNotifPanel(); return; }
    panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
}

function _renderNotifPanel() {
    let panel = document.getElementById('notif-panel');
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'notif-panel';
        panel.className = 'notif-panel';
        document.body.appendChild(panel);
        document.addEventListener('mousedown', e => {
            if (!e.target.closest('#notif-panel') && !e.target.closest('#notif-bell')) {
                panel.style.display = 'none';
            }
        });
    }
    const unread = _notifications.filter(n => !n.read).length;
    const hasItems = _notifications.length > 0;
    panel.innerHTML = `
        <div class="notif-header">
            <span class="notif-header-title"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:6px;"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>${__('Notifications')}</span>
            <div class="notif-header-actions">
                ${unread ? `<button class="notif-btn" onclick="markAllNotifRead()">${icon('t')} ${__('Mark all read')}</button>` : ''}
                ${hasItems ? `<button class="notif-btn" onclick="clearAllNotif()">${icon('x')} ${__('Clear all')}</button>` : ''}
            </div>
        </div>
        <div class="notif-body">
            ${hasItems ? _notifications.map(n => _notifItemHTML(n)).join('') :
                '<div class="notif-empty">' + icon('sparkles') + ' ' + __('No notifications yet') + '</div>'}
        </div>`;
    panel.style.display = 'flex';
}

function _notifItemHTML(n) {
    const t = NOTIF_TYPES[n.type] || NOTIF_TYPES.info;
    const ago = _timeAgo(n.timestamp);
    // A WhatsApp message carries the customer's photo — show it where
    // the type tile sits; every other notification keeps its icon.
    const lead = n.avatar
        ? `<img class="notif-avatar" src="${escapeHtml(n.avatar)}" alt="">`
        : `<div class="notif-icon" style="background:${t.color}15;color:${t.color};">${t.icon}</div>`;
    return `<div class="notif-item ${n.read ? '' : 'notif-unread'}" onclick="markNotifRead('${n.id}');openNotifLink('${n.id}')" style="${n.link ? 'cursor:pointer;' : ''}">
        ${lead}
        <div class="notif-content">
            <div class="notif-title">${escapeHtml(n.title)}</div>
            <div class="notif-msg">${escapeHtml(n.message)}</div>
            <div class="notif-time">${ago}</div>
        </div>
        <button class="notif-dismiss" onclick="event.stopPropagation();_removeNotif('${n.id}')">×</button>
    </div>`;
}

function _timeAgo(ts) {
    const sec = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
    if (sec < 60) return __('just now');
    if (sec < 3600) return Math.floor(sec / 60) + __('m ago');
    if (sec < 86400) return Math.floor(sec / 3600) + __('h ago');
    const d = Math.floor(sec / 86400);
    return d + __('d ago');
}

function markNotifRead(id) {
    const n = _notifications.find(x => x.id === id);
    if (n) { n.read = true; _saveNotifs(); _renderNotifBadge(); }
}

function markAllNotifRead() {
    _notifications.forEach(n => n.read = true);
    _saveNotifs(); _renderNotifBadge();
    const body = document.querySelector('.notif-body');
    if (body) body.querySelectorAll('.notif-unread').forEach(el => el.classList.remove('notif-unread'));
}

function clearAllNotif() {
    _notifications = [];
    _saveNotifs(); _renderNotifBadge(); _renderNotifPanel();
}

function _removeNotif(id) {
    _notifications = _notifications.filter(n => n.id !== id);
    _saveNotifs(); _renderNotifBadge(); _renderNotifPanel();
}

// A notification about something should take you to that something: a
// WhatsApp message opens its chat in the WhatsApp section. The section
// renders on a timer, so the chat is requested through
// waInboxNotifyOpen — which opens it now, or holds it until the inbox
// shell is on screen. Notifications without a whatsapp: link keep the
// old behaviour (they just mark themselves read).
function openNotifLink(id) {
    const n = _notifications.find(x => x.id === id);
    if (!n || !n.link || n.link.indexOf('whatsapp:') !== 0) return;
    // Deep-link to the escalations panel inside the WhatsApp section.
    if (n.link === 'whatsapp:escalations') {
        showSection('whatsapp');
        if (typeof waEscFocus === 'function') waEscFocus();
        return;
    }
    const jid = n.link.slice('whatsapp:'.length);
    if (!jid) return;
    showSection('whatsapp');
    if (typeof waInboxNotifyOpen === 'function') waInboxNotifyOpen(jid);
}

function _checkSystemNotif() {
    if (!db) return;
    const now = new Date();
    const today = _isoDate(now);
    const inv = db.invoices || [];
    const invDue = inv.filter(i => {
        const bal = (i.total || 0) - (i._paid || 0);
        return bal > 0 && i.due && i.due <= today;
    });
    for (const i of invDue) {
        const key = 'notif_inv_' + i.id;
        if (_ls(key)) continue;
        addNotification('payment', __('Invoice Payment Due'), `#${i.id} — ${i.client}, ${__('balance EGP ')}${((i.total||0)-(i._paid||0)).toLocaleString()}`, '');
        _lss(key, '1');
    }
    const stock = db.inventory || [];
    const low = stock.filter(i => (i.currentStock||0) <= (i.minStock||0) && i.minStock > 0);
    for (const i of low) {
        const key = 'notif_stock_' + i.id;
        if (_ls(key)) continue;
        addNotification('low_stock', __('Low Stock Alert'), `${i.name} — ${i.currentStock||0} ${i.unit||__('pcs')} ${__('remaining (min: ')}${i.minStock})`, '');
        _lss(key, '1');
    }
    const acts = db.activities || [];
    const pending = acts.filter(a => a.next && a.next <= today && !a.done);
    for (const a of pending) {
        const key = 'notif_act_' + a.id;
        if (_ls(key)) continue;
        addNotification('crm', __('Pending Activity'), `${a.description || __('Activity')} — ${__('next: ')}${a.next}`, '');
        _lss(key, '1');
    }
    _checkWCOrders();
    _checkOdooOrders();
}

async function _checkWCOrders() {
    try {
        const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
        if (!token) return;
        const r = await fetch('/api/woocommerce/orders/check', { headers: { 'x-auth-token': token } });
        const d = await r.json();
        if (!d.ok || !Array.isArray(d.orders) || d.orders.length === 0) return;
        for (const o of d.orders) {
            const key = 'notif_wc_order_' + o.id;
            if (_ls(key)) continue;
            const customer = ((o.billing?.first_name || '') + ' ' + (o.billing?.last_name || '')).trim() || 'Guest';
            const amount = parseFloat(o.total || 0).toLocaleString();
            addNotification('info', `${icon('m')} ${__('New WooCommerce Order')}`, `${__('Order #')}${o.id} — ${customer}, EGP ${amount}`, '');
            _lss(key, '1');
        }
    } catch (_) {}
}

async function _checkOdooOrders() {
    try {
        const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
        if (!token) return;
        const r = await fetch('/api/odoo/orders/check', { headers: { 'x-auth-token': token } });
        const d = await r.json();
        if (!d.ok || !Array.isArray(d.orders) || d.orders.length === 0) return;
        for (const o of d.orders) {
            const key = 'notif_odoo_order_' + o.id;
            if (_ls(key)) continue;
            const customer = o.partner_id ? (o.partner_id[1] || 'Guest') : 'Guest';
            const amount = parseFloat(o.amount_total || 0).toLocaleString();
            addNotification('info', `${icon('z')} ${__('New Odoo Order')}`, `${o.name || __('Order #') + o.id} — ${customer}, ${amount}`, '');
            _lss(key, '1');
        }
    } catch (_) {}
}

let _notifCheckInterval = null;

// ═══════════════════════════════════════════
// BOOT
// ═══════════════════════════════════════════
    window.onload = async () => {
    try {
        applyDarkMode();
        showLoadingOverlay();
        await initDB();
        ensureImageLibrary();
        syncImageLibrary();
        _setUserBadge();
        _filterNavByPermissions();
        _filterBottomNav();
    } catch (e) { console.error('[Boot]', e); }
    try { showSection('dashboard'); } catch (e) { console.error('[Boot] showSection', e); }
    setTimeout(() => {
        hideLoadingOverlay();
        const _vc=document.getElementById('view-container');
        console.log('[Boot] view-container content length:', _vc ? _vc.innerHTML.length : 'null');
        if (_vc && !_vc.innerHTML.trim()) {
            console.warn('[Boot] view-container empty — forcing fallback');
            _vc.innerHTML = '<div class="skel-stats" style="text-align:center;padding:40px;color:var(--text-muted,#888);"><h2 style="font-size:22px;">' + __('Dashboard') + '</h2><p style="margin-top:12px;font-size:14px;">' + __('Loading failed — ') + '<a href="javascript:location.reload()" style="color:var(--accent-green);">' + __('reload page') + '</a></p></div>';
        }
        _ensureAIFloatingElements();
        initNotifications();
        _checkSystemNotif();
        _notifCheckInterval = setInterval(_checkSystemNotif, 120000);
    }, 320);
};

// Escape closes the TOPMOST visible overlay only. The old handler hunted
// three legacy overlay class names that no element ever had, then blind-clicked
// any close-looking button, so Escape did nothing (or closed the wrong thing).
// Ordered high → low so a nested picker/sheet is closed before the modal shell
// underneath it.
const _ESC_LAYERS = [
    ['#crm-overlay',           () => { if(typeof closeOverlay === 'function') closeOverlay(); }],
    ['#q-done-overlay',        () => { if(typeof qCloseDoneSheet === 'function') qCloseDoneSheet(); }],
    ['#cost-overlay',          () => { if(typeof closeCostCalculator === 'function') closeCostCalculator(); }],
    ['#inv-picker-overlay',    () => { document.getElementById('inv-picker-overlay')?.remove(); }],
    ['#ai-assistant-overlay',  () => { if(typeof closeAIAssistant === 'function') closeAIAssistant(); }]
];
function _closeTopOverlay(){
    for(const [sel, close] of _ESC_LAYERS){
        const el = document.querySelector(sel);
        if(el && getComputedStyle(el).display !== 'none'){ close(); return true; }
    }
    const shell = document.getElementById('app-modal-overlay');
    if(shell && shell.style.display !== 'none' && shell.innerHTML){ closeModalShell(); return true; }
    const drawer = document.querySelector('.sidebar.nav-open');
    if(drawer && typeof toggleMobileNav === 'function'){ toggleMobileNav(); return true; }
    return false;
}

document.addEventListener('keydown', e => {
    if(e.key === 'Escape'){
        // Handled before the input guard: Escape must work while typing too.
        if(_closeTopOverlay()) e.preventDefault();
        return;
    }
    if(e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'||e.target.tagName==='SELECT') return;
    const mod = e.ctrlKey || e.metaKey;
    if(mod && e.key === 'n'){ e.preventDefault(); showSection('invoices'); }
    else if(mod && e.key === 'q'){ e.preventDefault(); showSection('quotations'); }
    else if(mod && e.key === 'r'){ e.preventDefault(); showSection('receipts'); }
    else if(mod && e.key === 'd'){ e.preventDefault(); showSection('dashboard'); }
    else if(mod && e.key === 'f'){ e.preventDefault(); const s=document.querySelector('[oninput*="filter"],[oninput*="search"]'); if(s) s.focus(); }
    else if(mod && e.key === 'b'){ e.preventDefault(); showSection('auth'); }
});

let _currentSection = 'dashboard';
function _refreshView(){
    const c=document.getElementById('view-container');if(!c)return;    try { switch(_currentSection){
        case 'dashboard':  renderDashboard(c);  break;
        case 'invoices':   renderInvoices(c);   break;
        case 'receipts':   renderReceipts(c);   break;
        // Keep this map in sync with showSection() below — anything missing
        // falls through to the dashboard, so e.g. a delete-undo or a language
        // switch would yank the user out of the page they are on.
        case 'customers':  renderCustomers(c);  break;
        case 'quotations': renderQuotations(c); break;
        case 'inventory':  renderInventory(c);  break;
        case 'suppliers':  renderSuppliers(c);  break;
        case 'reports':    renderReports(c);    break;
        case 'auth':       renderAuth(c);       break;
        case 'purchases':  renderPurchases(c); break;
        case 'purchase-orders': renderPurchaseOrders(c); break;
        case 'dispatch-notes': renderDispatchNotes(c); break;
        case 'crm':
        case 'crm-leads':
        case 'crm-activities':
        case 'crm-analytics': renderCRM(c, _currentSection === 'crm' ? 'pipeline' : _currentSection.replace('crm-','')); break;
        case 'images':       renderImageManager(c); break;
        case 'woocommerce':  renderWooCommerce(c); break;
        case 'whatsapp':     renderWhatsApp(c); break;
        case 'odoo':         renderOdoo(c); break;
        default: renderDashboard(c);
    }
    } catch(e) { console.error('[Refresh]', _currentSection, e); }
}



// ═══════════════════════════════════════════
// INVOICES

function _invStatusBadge(inv){
    var p=parseFloat(inv._paid||0),t=parseFloat(inv.total||0);
    if(p>=t) return '<span style="background:#4CAF50;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">' + __('Paid') + '</span> <a href="javascript:void(0)" onclick="toggleInvoicePaid(\''+inv.id+'\')" style="color:#888;font-size:10px;margin-left:4px;text-decoration:none;font-weight:600;">\u21a9</a>';
    if(p>0) return '<span style="background:#ffa000;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">' + __('Partial') + '</span> <a href="javascript:void(0)" onclick="toggleInvoicePaid(\''+inv.id+'\')" style="color:#2E7D32;font-size:10px;margin-left:4px;text-decoration:none;font-weight:600;">' + __('Pay') + '</a>';
    return '<span style="background:#c62828;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">' + __('Unpaid') + '</span> <a href="javascript:void(0)" onclick="toggleInvoicePaid(\''+inv.id+'\')" style="color:#4CAF50;font-size:10px;margin-left:4px;text-decoration:none;font-weight:600;">' + __('Pay') + '</a>';
}
function renderInvoices(container){container.innerHTML=`<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px;">        <h1>${__('Invoice Management')}</h1><div style="display:flex;gap:8px;align-items:center;"><div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input placeholder="${__('Search invoices...')}" oninput="filterInvoices(this.value)" style="padding:8px 8px 8px 32px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:200px;box-sizing:border-box;outline:none;"></div><button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:8px 12px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;" onclick="exportInvoicesCSV()">${icon('download')} ${__('CSV')}</button><button class="btn-primary" onclick="openInvoiceModal()">${__('+ New Invoice')}</button></div></div><table class="data-table" id="inv-table"><thead><tr><th>${__('#')}</th><th>${__('Client')}</th><th>${__('Date')}</th><th>${__('Total')}</th><th>${__('Status')}</th><th>${__('Actions')}</th></tr></thead><tbody>${db.invoices.map(inv=>`<tr><td>${inv.id}</td><td>${esc(inv.client)}</td><td>${esc(inv.date)}</td><td>${parseFloat(inv.total).toLocaleString()} EGP</td><td style="text-align:right;white-space:nowrap;">${_invStatusBadge(inv)}</td><td style="display:flex;gap:6px;justify-content:flex-end;"><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openInvoiceModal(db.invoices.find(x=>x.id===\'${inv.id}\'))">${__('View / Edit')}</button><button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="duplicateInvoice('${inv.id}')">${__('Dup')}</button><button style="background:#4CAF50;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="printInvoiceDirect('${inv.id}')">${__('Print')}</button><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="downloadInvoicePDF('${inv.id}')">${__('PDF')}</button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="docProposeSend('invoice','${inv.id}','text')" title="${__('Send to Customer')}"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg></button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" title="${__('Send PDF via WhatsApp')}" onclick="docProposeSend('invoice','${inv.id}','pdf')">${__('WA PDF')}</button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="setTimeout(() => deleteRecord('invoices',\'${inv.id}\', this), 0)">${__('Delete')}</button></td></tr>`).join('')||'<tr><td colspan="6" style="text-align:center;padding:30px;color:#aaa;">' + __('Click "+ New Invoice" to get started') + '</td></tr>'}</tbody></table>`;}
function filterInvoices(q){LC.search('inv-table',q);}
function exportInvoicesCSV(){const rows=[[__('#'),__('Client'),__('Phone'),__('Date'),__('Due'),__('Total'),__('Paid'),__('Balance')],...db.invoices.map(inv=>[inv.id,inv.client,inv.phone||'',inv.date,inv.due||'',inv.total,inv._paid||0,parseFloat(inv.total)-(inv._paid||0)])];const csv=rows.map(r=>r.map(v=>csvSafe(v)).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_invoices_${_isoToday()}.csv`;a.click();}

async function toggleInvoicePaid(id){const inv=db.invoices.find(x=>x.id===id);if(!inv)return;if((parseFloat(inv._paid)||0)>=(parseFloat(inv.total)||0))inv._paid=0;else inv._paid=parseFloat(inv.total)||0;await saveDB('invoices');renderInvoices(document.getElementById('view-container'));}
function _qValidityBadge(validUntil,date){if(!validUntil)return'';const today=_isoToday();if(validUntil<today)return`<span style="display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#c62828;padding:1px 7px;border-radius:8px;margin-left:5px;vertical-align:middle;">${__('Expired')}</span>`;const d1=new Date(today),d2=new Date(validUntil),diffDays=Math.ceil((d2-d1)/864e5);if(diffDays<=3)return`<span style="display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#e65100;padding:1px 7px;border-radius:8px;margin-left:5px;vertical-align:middle;">${diffDays}${__('d left')}</span>`;if(date){const d3=new Date(date),daysSinceCreated=Math.ceil((d1-d3)/864e5);if(daysSinceCreated<=7)return`<span style="display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#2E7D32;padding:1px 7px;border-radius:8px;margin-left:5px;vertical-align:middle;">${__('New')}</span>`;}return'';}
function renderQuotations(container){container.innerHTML=`<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px;"><h1>${__('Quotations / عروض الأسعار')}</h1><div style="display:flex;gap:8px;align-items:center;">    <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input placeholder="${__('Search quotations...')}" oninput="filterQuotations(this.value)" style="padding:8px 8px 8px 32px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:200px;box-sizing:border-box;outline:none;"></div><button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:8px 12px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;" onclick="exportQuotationsCSV()">${icon('download')} ${__('CSV')}</button><button class="btn-primary" onclick="openQuotationModal()">${__('+ New Quotation')}</button></div></div><table class="data-table" id="q-table"><thead><tr><th>${__('#')}</th><th>${__('Client')}</th><th>${__('Date')}</th><th>${__('Valid Until')}</th><th>${__('Total')}</th><th>${__('Status')}</th><th>${__('Actions')}</th></tr></thead><tbody>${db.quotations.map(q=>`<tr><td>${q.id}</td><td>${esc(q.client)}</td><td>${esc(q.date)}</td><td>${esc(q.validUntil||'—')}${_qValidityBadge(q.validUntil, q.date)}</td><td>${parseFloat(q.total||0).toLocaleString()} EGP</td><td><select onchange="updateQuotationStatus('${q.id}',this.value)" style="border:1px solid #ddd;padding:3px 8px;border-radius:4px;font-size:12px;font-weight:600;color:${STATUS_COLORS[q.status||'pending']};">${Object.keys(STATUS_LABELS).map(k=>`<option value="${k}" ${q.status===k?'selected':''}>${__(STATUS_LABELS[k])}</option>`).join('')}</select></td><td style="display:flex;gap:6px;justify-content:flex-end;"><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openQuotationModal(db.quotations.find(x=>x.id==='${q.id}'))">${__('View / Edit')}</button><button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="duplicateQuotation('${q.id}')">${__('Dup')}</button><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="downloadQuotationPDF('${q.id}')">${__('PDF')}</button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="qProposeSend('${q.id}','text')" title="${__('Send to Customer')}"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg></button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" title="${__('Send PDF via WhatsApp')}" onclick="qProposeSend('${q.id}','pdf')">${__('WA PDF')}</button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="deleteRecord('quotations','${q.id}', this)">${__('Delete')}</button></td></tr>`).join('')||'<tr><td colspan="7" style="text-align:center;padding:30px;color:#aaa;">' + __('No quotations yet') + '</td></tr>'}</tbody></table>`;}
function filterQuotations(q){LC.search('q-table',q);}
function exportQuotationsCSV(){const rows=[[__('#'),__('Client'),__('Phone'),__('Email'),__('Date'),__('Valid Until'),__('Total'),__('Status')],...db.quotations.map(q=>[q.id,q.client,q.phone||'',q.email||'',q.date,q.validUntil||'',q.total||0,q.status||'pending'])];const csv=rows.map(r=>r.map(v=>csvSafe(v)).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_quotations_${_isoToday()}.csv`;a.click();}

async function updateQuotationStatus(id,status){const q=db.quotations.find(x=>x.id===id);if(q){q.status=status;await saveDB('quotations');addNotification('update',__('Quotation Status Changed'),`#${id} — ${q.client}: ${status}`);}}
// Open WhatsApp Web with the document details pre-filled — the conversation
// itself happens in WhatsApp Web (the ERP no longer sends messages itself).
// The text every WhatsApp send carries, per section: a lead or a
// customer is a PERSON on the other end — greet them by name with
// their company, never the internal `Type #id` line. Invoices,
// quotations and POs stay system-shaped (the recipient already knows
// what document this is about).
function _waSendLines(type,id){
  if(type==='Customer'||type==='Lead'){
    const rec=type==='Customer'?(db.customers||[])[Number(id)]:(db.leads||[]).find(x=>String(x.id)===String(id));
    if(!rec)return type+' #'+id;
    const name=String(rec.name||'').trim();
    const lines=[__('Hello')+(name?' '+name:'')+' 👋'];
    const org=String(rec.company||'').trim();
    if(org)lines.push(org);
    return lines.join('\n');
  }
  const list=type==='Quotation'?db.quotations:type==='Invoice'?db.invoices:type==='PO'?db.purchase_orders:null;
  const rec=(list||[]).find(x=>String(x.id)===String(id));
  const lines=[type+' #'+id];
  if(rec){
    const who=rec.client||rec.name||rec.supplier;
    if(who)lines.push(String(who));
    const tot=rec.total!=null&&rec.total!==''?rec.total:rec.totalCostEGP;
    if(tot!=null&&tot!=='')lines.push(__('Total')+': '+parseFloat(tot).toLocaleString()+' EGP');
  }
  return lines.join('\n');
}

function sendWhatsApp(phone,type,id,noWeb){
  let num=(phone||'').replace(/[^0-9]/g,'');
  if(num&&num.startsWith('01'))num='2'+num;
  if(!num&&type!=='Test'){toast(__('No phone number for ')+type+' #'+id,'warn');return false;}
  const text=_waSendLines(type,id);
  const url='https://web.whatsapp.com/send?phone='+encodeURIComponent(num)+'&text='+encodeURIComponent(text);
  // Order: embedded local engine → official Cloud API → WhatsApp Web
  // fallback. The promise resolves true only on a CONFIRMED send (the
  // local engine or the official API) — a merely-opened Web tab is
  // not a send, so callers that log activities can trust it. noWeb
  // skips the last leg: the CRM button opens the conversation inside
  // our own WhatsApp inbox instead, and a browser tab is exactly
  // what must not happen there.
  return (async()=>{
    try{
      const loc=await DbClient.fetch('/api/wa-local/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:num,text})});
      if(loc&&loc.ok){toast(__('Message sent via WhatsApp local engine.'),'success');return true;}
    }catch(e){}
    try{
      const st=await DbClient.fetch('/api/wa-business/status');
      if(st&&st.configured){
        const r=await DbClient.fetch('/api/wa-business/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:num,text})});
        if(r&&r.ok){toast(__('Message sent via WhatsApp Business API.'),'success');return true;}
      }
    }catch(e){}
    if(noWeb)return false;
    window.open(url,'_blank');
    toast(__('WhatsApp Web opened with the document details pre-filled.'),'info');
    return false;
  })();
}

// Blob → base64 for the JSON send body. Chunked so a 12MB PDF never
// blows the argument list (and thus the stack).
function _waBlobBase64(blob){
  return blob.arrayBuffer().then((buf)=>{
    const bytes=new Uint8Array(buf);
    let bin='';
    const CH=0x8000;
    for(let i=0;i<bytes.length;i+=CH){
      bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
    }
    return btoa(bin);
  });
}

// The same local → business → WhatsApp Web chain as sendWhatsApp, but
// the local leg carries the generated PDF itself (the server already
// owns the bytes from /api/pdf). The fallbacks can only carry the
// text: the official API would need a separate media upload and
// WhatsApp Web cannot pre-fill files.
async function sendWhatsAppPDF(phone,type,id){
  let num=(phone||'').replace(/[^0-9]/g,'');
  if(num&&num.startsWith('01'))num='2'+num;
  if(!num){toast(__('No phone number for ')+type+' #'+id,'warn');return false;}
  const kind=type==='Quotation'?'quotation':type==='PO'?'purchase-order':'invoice';
  let data='',fname=kind+'_'+id+'.pdf';
  try{
    const t=DbClient.getToken();
    const r=await fetch('/api/pdf/'+kind+'/'+encodeURIComponent(id),{headers:{'x-auth-token':t}});
    if(!r.ok)throw new Error('pdf '+r.status);
    const cd=r.headers.get('Content-Disposition');
    const m=cd&&cd.match(/filename="?(.+?)"?$/);
    if(m)fname=m[1];
    data=await _waBlobBase64(await r.blob());
  }catch(e){toast(__('Failed to download PDF'),'error');return false;}
  const text=_waSendLines(type,id);
  const url='https://web.whatsapp.com/send?phone='+encodeURIComponent(num)+'&text='+encodeURIComponent(text);
  // Order: embedded local engine (with the PDF) → official Cloud API
  // (text only) → WhatsApp Web fallback (text only). True only on a
  // confirmed send, like sendWhatsApp.
  try{
    const loc=await DbClient.fetch('/api/wa-local/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:num,text,document:{data,name:fname,mime:'application/pdf'}})});
    if(loc&&loc.ok){toast(__('Message sent via WhatsApp local engine.'),'success');return true;}
  }catch(e){}
  try{
    const st=await DbClient.fetch('/api/wa-business/status');
    if(st&&st.configured){
      const r=await DbClient.fetch('/api/wa-business/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:num,text})});
      if(r&&r.ok){toast(__('Message sent via WhatsApp Business API.'),'success');return true;}
    }
  }catch(e){}
  window.open(url,'_blank');
  toast(__('WhatsApp Web opened with the document details pre-filled.'),'info');
  return false;
}

function renderReceipts(container){container.innerHTML=`<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px;"><h1>${__('Cash Receipts')}</h1><div style="display:flex;gap:8px;align-items:center;"><div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input placeholder="${__('Search receipts...')}" oninput="filterReceipts(this.value)" style="padding:8px 8px 8px 32px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:200px;box-sizing:border-box;outline:none;"></div><button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:8px 12px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;" onclick="exportReceiptsCSV()">${icon('download')} ${__('CSV')}</button><button class="btn-primary" onclick="openReceiptModal()">${__('+ New Receipt')}</button></div></div><table class="data-table" id="rec-table"><thead><tr><th>${__('Ref No.')}</th><th>${__('Received From')}</th><th>${__('Amount')}</th><th>${__('Date')}</th><th>${__('Actions')}</th></tr></thead><tbody>${db.receipts.map(rec=>`<tr><td>${rec.id}</td><td>${esc(rec.from)}</td><td>${esc(rec.amount)}</td><td>${esc(rec.date)}</td><td style="display:flex;gap:6px;justify-content:flex-end;"><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openReceiptModal(db.receipts.find(x=>x.id==='${rec.id}'))">${__('View / Edit')}</button><button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="duplicateReceipt('${rec.id}')">${__('Dup')}</button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" title="${__('Send to Customer')}" onclick="docProposeSend('receipt','${rec.id}','text')">${icon('whatsapp')}</button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" title="${__('Send PDF via WhatsApp')}" onclick="docProposeSend('receipt','${rec.id}','pdf')">${__('WA PDF')}</button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="deleteRecord('receipts','${rec.id}', this)">${__('Delete')}</button></td></tr>`).join('')||'<tr><td colspan="5" style="text-align:center;padding:30px;color:#aaa;">' + __('No receipts yet') + '</td></tr>'}</tbody></table>`;}
function filterReceipts(q){LC.search('rec-table',q);}
function exportReceiptsCSV(){const rows=[[__('#'),__('Received From'),__('Phone'),__('Email'),__('Amount'),__('Method'),__('Description'),__('Date')],...db.receipts.map(rec=>[rec.id,rec.from,rec.phone||'',rec.email||'',rec.amount,rec.method||'',rec.desc||'',rec.date])];const csv=rows.map(r=>r.map(v=>csvSafe(v)).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_receipts_${_isoToday()}.csv`;a.click();}

// ═══════════════════════════════════════════
// SHARED PRINT PIPELINE
// ═══════════════════════════════════════════
// Single implementation of the hidden-iframe print flow shared by every
// document module (invoices, quotations, receipts, purchase orders,
// dispatch notes). The caller stores the record under its template's
// localStorage key (printInvoiceData / printQuotationData / ...), then
// calls this with the template path, the record id and an optional
// document.title (the print dialog / PDF filename). Desktop only —
// mobile wizards return before reaching this.
function _printViaFrame(templatePath, recordId, docTitle){
    const origTitle = document.title;
    if (docTitle) document.title = docTitle;
    document.querySelectorAll('iframe.optech-print-frame').forEach(f => { try { f.remove(); } catch(_){} });
    const iframe = document.createElement('iframe');
    iframe.className = 'optech-print-frame';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = templatePath + '?id=' + encodeURIComponent(recordId) + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function() {
        setTimeout(() => {
            try { iframe.contentWindow.print(); }
            catch (e) { console.warn('print failed:', e && e.message); }
            finally {
                setTimeout(() => { try { iframe.remove(); } catch(_){} document.title = origTitle; }, 100);
            }
        }, 0);
    };
}

// Shared document-PDF download (server-generated via /api/pdf/<kind>/<id>).
// Same flow for every document type: fetch with the auth token, derive the
// filename from Content-Disposition, trigger a download. One place to fix
// download quirks for all document PDFs.
async function _downloadDocPDF(kind, id, fallbackName){
    const t = DbClient.getToken();
    const r = await fetch('/api/pdf/' + kind + '/' + encodeURIComponent(id), { headers: { 'x-auth-token': t } });
    if (!r.ok) { alert(__('Failed to download PDF')); return; }
    const b = await r.blob();
    const cd = r.headers.get('Content-Disposition');
    const m = cd && cd.match(/filename="?(.+?)"?$/);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = m ? m[1] : (fallbackName || (kind + '_' + id + '.pdf'));
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ═══ Document send gate (Phase 7): no quotation, invoice, receipt or
// purchase order reaches a customer until the owner approves the send in
// the WhatsApp section card. Every manual entry point queues here.
async function docProposeSend(docType, id, sendType){
    const COLL={quotation:'quotations',invoice:'invoices',receipt:'receipts','purchase-order':'purchase_orders'};
    const kind=COLL[docType]?docType:'quotation';
    const list=(typeof db!=='undefined'&&db[COLL[kind]])?db[COLL[kind]]:null;
    const rec=list?list.find(x=>String(x.id)===String(id)):null;
    const rawPhone=(rec&&(rec.phone||rec.supplierPhone))||'';
    if(!String(rawPhone).replace(/[^0-9]/g,'')){toast(__('No phone number for this client — add it first'),'warn');return;}
    const r=await DbClient.fetch('/api/wa-quotation-sends',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({docType:kind,quotationId:String(id||''),sendType:sendType==='pdf'?'pdf':'text',phone:rawPhone})
    });
    if(r&&r.ok){
        toast(__('Document send queued for owner approval'),'success');
        if(typeof waQsLoad==='function')waQsLoad();
        return;
    }
    if(r&&r.code==='DUPLICATE'){toast(__('This document send is already waiting for approval'),'info');return;}
    toast((r&&r.error)||__('Could not queue the document send'),'error');
}

// Open the print template for a saved record in a NEW TAB with printing
// DISABLED (print=false), so the user can review it and hit Ctrl/Cmd+P
// manually. This is the manual fallback for environments where the hidden
// iframe's print() is blocked by the browser (autoplay/print policies).
// The template reads the record from the same localStorage key the
// hidden-iframe flow uses; nothing here ever calls window.print().
function _openPrintPreview(templatePath, recordId){
    _lss('optech_print_preview_target', templatePath);
    const url = templatePath + '?id=' + encodeURIComponent(recordId) + '&print=false';
    const w = window.open(url, '_blank');
    if (!w) toast(__('Pop-up blocked — allow pop-ups for this site to preview'), 'warn');
}

// ... (rest of the code remains the same)
