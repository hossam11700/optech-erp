// ═══════════════════════════════════════════
// DATABASE
// ═══════════════════════════════════════════
let db = { invoices:[], receipts:[], customers:[], quotations:[], leads:[], activities:[], inventory:[], inventory_movements:[], suppliers:[], purchase_invoices:[], purchase_orders:[], dispatch_notes:[], image_library:[] };

async function initDB() {
    const serverData = await DbClient.loadAll();
    if (serverData) {
        db = { ...db, ...serverData };
        Object.keys(db).forEach(k => { try { _lss('optech_' + k, JSON.stringify(db[k]||[])); } catch {} });
    } else {
        db = {
            invoices:            JSON.parse(_ls('optech_invoices'))            || [],
            receipts:            JSON.parse(_ls('optech_receipts'))            || [],
            customers:           JSON.parse(_ls('optech_customers'))           || [],
            quotations:          JSON.parse(_ls('optech_quotations'))          || [],
            leads:               JSON.parse(_ls('optech_leads'))               || [],
            activities:          JSON.parse(_ls('optech_activities'))          || [],
            inventory:           JSON.parse(_ls('optech_inventory'))           || [],
            inventory_movements: JSON.parse(_ls('optech_inventory_movements')) || [],
            suppliers:           JSON.parse(_ls('optech_suppliers')) || [],
purchase_invoices:   JSON.parse(_ls('optech_purchase_invoices'))   || [],
purchase_orders:     JSON.parse(_ls('optech_purchase_orders'))     || [],
image_library:       JSON.parse(_ls('optech_image_library'))       || []
        };
    }
}
function saveDB(k){ db[k]=db[k]||[]; DbClient.saveCollection(k, db[k]); }

function getPin(){ return _ls('optech_pin')||'1234'; }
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
function applyDarkMode(){ if(_ls('optech_dark')==='1') document.body.classList.add('dark-mode'); }

// ═══════════════════════════════════════════
// SVG ICONS (shared)
// ═══════════════════════════════════════════
const _S={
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
function icon(n){return _S[n]||'';}

// ═══════════════════════════════════════════
// NAVIGATION
// ═══════════════════════════════════════════
function showSection(section){
    const c=document.getElementById('view-container');
    document.querySelectorAll('.nav-item').forEach(el=>el.classList.remove('active'));
    event?.currentTarget?.classList?.add('active');
    _currentSection = section;
    switch(section){
        case 'dashboard':  renderDashboard(c);  break;
        case 'invoices':   renderInvoices(c);   break;
        case 'receipts':   renderReceipts(c);   break;
        case 'customers':  renderCustomers(c);  break;
        case 'quotations': renderQuotations(c); break;
        case 'inventory':  renderInventory(c);  break;
        case 'suppliers':  renderSuppliers(c);  break;
        case 'purchases':  renderPurchases(c);  break;
        case 'purchase-orders': renderPurchaseOrders(c); break;
        case 'reports':    renderReports(c);    break;
        case 'auth':       renderAuth(c);       break;
        case 'crm':        window.location.href='CRM.html'; break;
        default:           renderDashboard(c);
    }
}

// ═══════════════════════════════════════════
// MODAL SHELL
// ═══════════════════════════════════════════
function openModalShell(html){
    let o=document.getElementById('app-modal-overlay');
    if(!o){
        o=document.createElement('div'); o.id='app-modal-overlay';
        o.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;z-index:9999;overflow-y:auto;padding:30px 20px;';
        o.addEventListener('mousedown',e=>{if(e.target===o)closeModalShell();});
        document.body.appendChild(o);
    }
    o.innerHTML=html; o.style.display='flex'; document.body.style.overflow='hidden';
}
function closeModalShell(){ const o=document.getElementById('app-modal-overlay'); if(o){o.style.display='none';o.innerHTML='';} document.body.style.overflow=''; }

// ═══════════════════════════════════════════
// STYLE HELPERS
// ═══════════════════════════════════════════
const B  = bg=>`background:${bg};color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;box-shadow:0 2px 8px rgba(0,0,0,.2);`;
const FLD= w =>`display:block;width:${w};border:none;background:transparent;padding:4px 0;font-size:14px;outline:none;border-bottom:1px dashed #ccc;font-family:inherit;`;
const TH = ()=>'background:#1A4325;color:#fff;padding:9px 8px;text-align:center;font-size:12px;';
const TD = ()=>'border-bottom:1px solid var(--border-color,#eee);padding:7px 6px;';
function metaRow(id,val,label){ return `<div style="display:flex;gap:12px;margin-bottom:5px;justify-content:flex-end;align-items:center;"><input id="${id}" type="text" value="${val}" style="width:140px;border:1px solid #ddd;padding:3px 6px;border-radius:4px;text-align:center;font-size:13px;font-family:inherit;"><label style="font-weight:700;color:#1A4325;width:110px;text-align:right;font-size:13px;">${label}</label></div>`; }
function tRow(l,v){ return `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid #eee;font-size:13px;">${v}<span>${l}</span></div>`; }
function tRowCb(cbId,label,val,checked,fn){ fn=fn||'invCalc()'; return `<div class="no-print-in-modal" style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid #eee;font-size:13px;">${val}<label style="display:flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="${cbId}" ${checked?'checked':''} onchange="${fn}"> ${label}</label></div>`; }
const numInput=(id,val,cb)=>`<input type="number" id="${id}" value="${val}" oninput="${cb}" style="width:65px;border:1px solid #eee;padding:3px;text-align:center;font-size:13px;">`;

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

// ═══════════════════════════════════════════
// ██  INVOICE MODAL
// ═══════════════════════════════════════════
let invNum=parseInt(_ls('lastInvoiceNum'))||1502268;
function openInvoiceModal(existing){
    if(!existing){invNum++;_lss('lastInvoiceNum',invNum);}
    const rec=existing||{}, t=new Date();
    const items=rec._items||[{desc:'',qty:1,price:0}];
    openModalShell(`<div style="position:relative;width:100%;max-width:900px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:white;border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;">
        <button onclick="openInventoryPicker('invoice')" style="${B('#6a1b9a')}">${icon('p')} ${__('From Inventory')}</button>
        <button onclick="invAddRow()" style="${B('#4CAF50')}">${__('+ Add Item')}</button>
        <button onclick="invRemoveRow()" style="${B('#f44336')}">${__('− Remove')}</button>
        <button onclick="invSaveAndPrint()" style="${B('#1A4325')}">${__('Print & Save')}</button>
        <button onclick="invSaveOnly(this)" style="${B('#e65100')}">${__('Save Only')}</button>
        <button onclick="showAIAssistant('invoice')" style="${B('#9c27b0')}">${icon('a')} ${__('AI')}</button>
      </div>
      <div id="invoice-modal-card" style="background:#fff;border:1px solid #ccc;box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:#333;overflow:hidden;">
        <div style="height:8px;background:linear-gradient(to right,#0b2414,#4CAF50);"></div>
        <div style="padding:15px 40px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1px solid #eee;">
          <div><div style="color:#1A4325;font-size:21px;font-weight:700;margin-bottom:4px;">${__('Optech IT Solutions')}</div><div style="font-size:12px;color:#666;line-height:1.6;">${__('21/2 Oriana Mall, El Mokattam<br>Mokattam • 11693 • Cairo<br>+20 1121450646 • info@optech-eg.com')}</div></div>
          <div style="text-align:center;"><div style="color:#1A4325;letter-spacing:4px;font-size:32px;font-weight:700;">${__('INVOICE')}</div></div>
          <div style="text-align:right;"><img src="optech-green-dot copy 2.png" alt="" style="width:80px;height:auto;" onerror="this.style.display='none'"></div>
        </div>
        <div style="padding:15px 40px;display:flex;justify-content:space-between;background:#fcfcfc;">
          <div><div style="color:#1A4325;font-size:14px;font-weight:700;margin-bottom:8px;border-bottom:2px solid #2E7D32;display:inline-block;padding-bottom:2px;">${__('Bill To')}</div>
            <input id="inv-client" type="text" value="${rec.client||''}" placeholder="${__('Client Name')}" style="${FLD('280px')}font-weight:700;">
            <input id="inv-phone"  type="text" value="${rec.phone||''}"  placeholder="${__('Phone')}" style="${FLD('280px')}margin-top:4px;"></div>
          <div style="text-align:right;">${metaRow('inv-no',rec.id||String(invNum).padStart(9,'0'),'Invoice No')}${metaRow('inv-date',rec.date||_isoDate(t),'Invoice Date')}${metaRow('inv-due',rec.due||'','Due Date')}</div>
        </div>
        <table id="inv-items" style="width:calc(100% - 80px);margin:10px 40px;border-collapse:collapse;"><thead><tr><th style="${TH()}width:50%">${__('Description')}</th><th style="${TH()}width:10%">${__('Qty')}</th><th style="${TH()}width:20%">${__('Unit Price')}</th><th style="${TH()}width:20%">${__('Amount')}</th></tr></thead><tbody>${items.map(it=>invRowHTML(it.desc,it.qty,it.price)).join('')}</tbody></table>
        <div style="padding:10px 40px;display:flex;justify-content:space-between;">
          <div style="width:55%;"><div style="color:#1A4325;font-weight:700;font-size:13px;margin-bottom:8px;">${__('Terms & Conditions')}</div><div id="inv-terms">${(rec._terms||['ضمان 3 سنوات من تاريخ التسليم/التركيب.','في حالة الاستبدال أو الاسترجاع يرجى الاحتفاظ بهذه الوثيقة.','الضمان لا يشمل الكسر أو مشاكل التركيب الخاطئ بمعرفة العميل.','الضمان لا يشمل العطب نتيجة مشكلة فنية كهربائية أخرى بالجهاز.']).map(t=>invTermLine(t)).join('')}</div><div class="no-print-in-modal" style="margin-top:5px;"><button onclick="invAddTerm()" style="background:#D6F0E0;border:1px solid #2E7D32;color:#1A4325;padding:2px 8px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:700;">${__('+ Add Term')}</button></div></div>
          <div style="width:35%;">${tRow(__('Subtotal'),'<span id="inv-sub">0.00</span>')}<div id="inv-tax-row" class="no-print-in-modal" style="display:${rec._tax!==false?'flex':'none'};justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid #eee;font-size:13px;"><span id="inv-tax">0.00</span><label style="display:flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="inv-tax-cb" ${rec._tax!==false?'checked':''} onchange="invCalc()"> ${__('VAT (14%)')}</label></div>${tRow(__('Shipping'),numInput('inv-ship',rec._ship||0,'invCalc()'))}${tRowCb('inv-inst-cb',__('Installation'),numInput('inv-inst',rec._instVal||0,'invCalc()'),rec._inst!==false)}${tRowCb('inv-disc-cb',__('Discount'),numInput('inv-disc',rec._discVal||0,'invCalc()'),rec._disc===true)}<div style="display:flex;justify-content:space-between;align-items:center;background:#D6F0E0;padding:8px;margin-top:5px;font-weight:700;font-size:15px;color:#1A4325;"><span id="inv-grand">EGP 0.00</span><span>${__('TOTAL')}</span></div><div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:2px solid #ccc;margin-top:8px;font-size:13px;">${numInput('inv-paid',rec._paid||0,'invCalc()')}<span style="font-weight:600;color:#2E7D32;">${__('Paid')}</span></div><div style="display:flex;justify-content:space-between;align-items:center;background:#fff8e1;padding:8px;margin-top:2px;font-weight:700;font-size:14px;"><span id="inv-balance" style="color:#e65100;">EGP 0.00</span><span style="color:#e65100;">${__('Balance Due')}</span></div><div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:1px dashed #ddd;margin-top:4px;font-size:12px;"><input type="text" id="inv-next-pay" value="${rec._nextPayment||''}" placeholder="${__('Date / Amount')}" style="width:130px;border:1px solid #ddd;padding:3px 6px;border-radius:4px;text-align:center;font-size:12px;font-family:inherit;"><span style="color:#888;">${__('Next Payment')}</span></div></div>
        </div>
        <div style="padding:10px 40px 28px;text-align:center;display:flex;flex-direction:column;align-items:center;"><div style="position:relative;width:220px;padding-top:16px;"><img src="Signature.png" alt="" style="width:150px;height:auto;margin-bottom:-10px;position:relative;z-index:1;" onerror="this.style.display='none'"><div style="border-top:2px solid #1A4325;width:100%;padding-top:5px;font-weight:700;font-size:13px;">${__('Authorized Signature')}</div></div></div>
      </div></div>`);
    ['inv-inst-cb','inv-disc-cb'].forEach(id=>{const el=document.getElementById(id);if(el)el.onchange=invCalc;});
    invCalc(); makeSortable('inv-terms');
}
function invRowHTML(desc,qty,price){ const inS=`width:100%;border:none;padding:5px;font-size:13px;background:#f9f9f9;border-radius:3px;font-family:inherit;`; return `<tr><td style="${TD()}"><input type="text" class="inv-desc" value="${(desc||'').replace(/"/g,'&quot;')}" placeholder="${__('Product description...')}" style="${inS}text-align:right;"></td><td style="${TD()}"><input type="number" class="inv-qty" value="${qty||1}" oninput="invCalc()" style="${inS}text-align:center;"></td><td style="${TD()}"><input type="number" class="inv-price" value="${price||0}" oninput="invCalc()" style="${inS}text-align:center;"></td><td class="inv-total-cell" style="${TD()}font-weight:700;text-align:center;font-size:14px;">0.00</td></tr>`; }
function invTermLine(text){ return `<div class="term-item" style="display:flex;align-items:center;gap:4px;margin-bottom:2px;"><span class="drag-handle no-print-in-modal" draggable="true" style="cursor:grab;font-size:13px;color:#999;user-select:none;padding:0 4px;touch-action:none;">⠿</span><button class="no-print-in-modal" onclick="this.parentElement.remove()" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:13px;padding:0 2px;">×</button><span style="color:#999;">•</span><input type="text" value="${(text||'').replace(/"/g,'&quot;')}" style="border:none;background:transparent;width:100%;font-size:11px;color:#555;padding:2px;font-family:inherit;outline:none;"></div>`; }
function invAddRow(){document.querySelector('#inv-items tbody').insertAdjacentHTML('beforeend',invRowHTML('',1,0));}
function invRemoveRow(){const r=document.querySelectorAll('#inv-items tbody tr');if(r.length>1){r[r.length-1].remove();invCalc();}}
function invAddTerm(){document.getElementById('inv-terms').insertAdjacentHTML('beforeend',invTermLine(''));}
function invCalc(){let sub=0;document.querySelectorAll('#inv-items tbody tr').forEach(r=>{const q=parseFloat(r.querySelector('.inv-qty')?.value)||0,p=parseFloat(r.querySelector('.inv-price')?.value)||0,v=q*p;const c=r.querySelector('.inv-total-cell');if(c)c.textContent=v.toLocaleString(undefined,{minimumFractionDigits:2});sub+=v;});const g=id=>document.getElementById(id);const taxCb=g('inv-tax-cb');const taxChecked=taxCb?.checked||false;const tax=taxChecked?sub*0.14:0,inst=g('inv-inst-cb')?.checked?(parseFloat(g('inv-inst')?.value)||0):0,disc=g('inv-disc-cb')?.checked?(parseFloat(g('inv-disc')?.value)||0):0,ship=parseFloat(g('inv-ship')?.value)||0,tot=sub+tax+ship+inst-disc,paid=parseFloat(g('inv-paid')?.value)||0,balance=tot-paid,f=n=>n.toLocaleString(undefined,{minimumFractionDigits:2});if(g('inv-sub'))g('inv-sub').textContent=f(sub);if(g('inv-tax'))g('inv-tax').textContent=f(tax);if(g('inv-grand'))g('inv-grand').textContent='EGP '+f(tot);const taxRow=g('inv-tax-row');if(taxRow)taxRow.style.display=taxChecked?'flex':'none';if(g('inv-balance')){g('inv-balance').textContent='EGP '+f(balance);g('inv-balance').style.color=balance<=0?'#2E7D32':'#e65100';}}
function invCollect(){const raw=document.getElementById('inv-grand')?.textContent||'0';const items=[];document.querySelectorAll('#inv-items tbody tr').forEach(r=>{items.push({desc:r.querySelector('.inv-desc')?.value||'',qty:parseFloat(r.querySelector('.inv-qty')?.value)||0,price:parseFloat(r.querySelector('.inv-price')?.value)||0});});const terms=[];document.querySelectorAll('#inv-terms input[type=text]').forEach(i=>{if(i.value.trim())terms.push(i.value.trim());});const g=id=>document.getElementById(id);return{id:g('inv-no')?.value||String(invNum).padStart(9,'0'),client:g('inv-client')?.value||'Unknown',phone:g('inv-phone')?.value||'',date:g('inv-date')?.value||'',due:g('inv-due')?.value||'',total:parseFloat(raw.replace('EGP ','').replace(/,/g,''))||0,_items:items,_tax:g('inv-tax-cb')?.checked!==false,_ship:parseFloat(g('inv-ship')?.value)||0,_inst:g('inv-inst-cb')?.checked!==false,_instVal:parseFloat(g('inv-inst')?.value)||0,_disc:g('inv-disc-cb')?.checked===true,_discVal:parseFloat(g('inv-disc')?.value)||0,_paid:parseFloat(g('inv-paid')?.value)||0,_nextPayment:g('inv-next-pay')?.value||'',_terms:terms};}
function _pushInvoice(rec){const i=db.invoices.findIndex(x=>x.id===rec.id);if(i>=0)db.invoices[i]=rec;else db.invoices.push(rec);saveDB('invoices');autoRegisterCustomer(rec.client, rec.phone, '');_refreshView();}
function invSaveOnly(btn){_pushInvoice(invCollect());toast(__('Invoice saved'));if(btn){btn.textContent=__('Saved!');btn.style.background='#2E7D32';setTimeout(()=>{btn.textContent=__('Save Only');btn.style.background='#e65100';},2000);}}
function invSaveAndPrint(){
    const rec=invCollect();
    _lss('currentInvoiceId', rec.id);
    _lss('printInvoiceData', JSON.stringify(rec));
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/INVOICE.html?id=' + rec.id + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function() {
        setTimeout(() => {
            iframe.contentWindow.print();
            setTimeout(() => { document.body.removeChild(iframe); }, 100);
        }, 0);
    };
    setTimeout(() => _pushInvoice(rec), 50);
}

function printInvoiceDirect(invoiceId) {
    const invoice = db.invoices.find(inv => inv.id === invoiceId);
    if (!invoice) {
        alert(__('Invoice not found!'));
        return;
    }
    
    _lss('printInvoiceData', JSON.stringify(invoice));
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/INVOICE.html?id=' + invoiceId + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function() {
        setTimeout(() => {
            iframe.contentWindow.print();
            setTimeout(() => { document.body.removeChild(iframe); }, 100);
        }, 0);
    };
}

function duplicateInvoice(id){const orig=db.invoices.find(x=>x.id===id);if(!orig)return;invNum++;_lss('lastInvoiceNum',invNum);const copy=JSON.parse(JSON.stringify(orig));delete copy.id;const _t=new Date();    copy.date=_isoDate(_t);openInvoiceModal(copy);}

function printInvoiceInline(invoiceId) {
    console.log('printInvoiceInline called with ID:', invoiceId);
    const invoice = db.invoices.find(inv => inv.id === invoiceId);
    console.log('Found invoice:', invoice);
    if (!invoice) {
        alert(__('Invoice not found!'));
        return;
    }
    
    // Generate invoice HTML directly
    const itemsHTML = invoice._items.map(item => `
        <tr>
            <td><input type="text" value="${item.desc || ''}" readonly style="width:100%;border:none;background:transparent;padding:5px;font-size:13px;"></td>
            <td><input type="number" value="${item.qty || 1}" readonly style="width:100%;border:none;background:transparent;padding:5px;font-size:13px;text-align:center;"></td>
            <td><input type="number" value="${item.price || 0}" readonly style="width:100%;border:none;background:transparent;padding:5px;font-size:13px;text-align:center;"></td>
            <td style="padding:5px;text-align:center;font-weight:700;">${((item.qty || 1) * (item.price || 0)).toFixed(2)}</td>
        </tr>
    `).join('');
    
    const invoiceHTML = `
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
        <head>
            <meta charset="UTF-8">
            <title>${invoice.client}_Invoice_${invoice.id}_${invoice.date}</title>
            <style>
                body { font-family: 'Segoe UI', Tahoma, sans-serif; margin: 0; padding: 20px; background: #e0e0e0; }
                .invoice-card { 
                    background: #fff; 
                    width: 850px; 
                    margin: 0 auto; 
                    border: 1px solid #ccc;
                    box-shadow: 0 0 15px rgba(0,0,0,0.1);
                    padding: 20px;
                }
                .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
                .company-info h2 { color: #1A4325; margin: 0; }
                .invoice-title { text-align: center; font-size: 24px; font-weight: bold; color: #1A4325; }
                .invoice-details { display: flex; justify-content: space-between; margin-bottom: 20px; }
                .bill-to h3 { color: #1A4325; margin-bottom: 10px; }
                .meta-data { text-align: right; }
                .meta-row { margin-bottom: 10px; }
                .meta-row input { border: none; background: transparent; font-size: 14px; font-weight: bold; }
                .items-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
                .items-table th { background: #1A4325; color: white; padding: 10px; text-align: center; border: 1px solid #ccc; }
                .items-table td { padding: 10px; border: 1px solid #ccc; }
                .totals { text-align: right; margin-top: 20px; }
                .total-row { display: flex; justify-content: space-between; margin-bottom: 5px; }
                .grand-total { font-weight: bold; font-size: 18px; color: #1A4325; }
                @media print {
                    body { margin: 0; padding: 0; background: #fff; }
                    .invoice-card { box-shadow: none; border: none; }
                }
            </style>
        </head>
        <body>
            <div class="invoice-card">
                <div class="header">
                    <div class="company-info">
                        <h2>${__('Optech IT Solutions')}</h2>
                        <p>${__('21/2 Oriana Mall, El Mokattam<br>Mokattam • 11693 • Cairo<br>+20 1121450646 • info@optech-eg.com')}</p>
                    </div>
                    <div class="invoice-title">${__('INVOICE')}</div>
                </div>
                
                <div class="invoice-details">
                    <div class="bill-to">
                        <h3>${__('Bill To')}</h3>
                        <div>${invoice.client}</div>
                        <div>${invoice.phone || ''}</div>
                    </div>
                    <div class="meta-data">
                        <div class="meta-row">
                            <input type="text" value="${invoice.id}" readonly>
                            <label>${__('Invoice No')}</label>
                        </div>
                        <div class="meta-row">
                            <input type="text" value="${invoice.date}" readonly>
                            <label>${__('Invoice Date')}</label>
                        </div>
                        <div class="meta-row">
                            <input type="text" value="${invoice.due || ''}" readonly>
                            <label>${__('Due Date')}</label>
                        </div>
                    </div>
                </div>
                
                <table class="items-table">
                    <thead>
                        <tr>
                            <th>${__('Description')}</th>
                            <th>${__('Qty')}</th>
                            <th>${__('Unit Price')}</th>
                            <th>${__('Amount')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsHTML}
                    </tbody>
                </table>
                
                <div class="totals">
                    <div class="total-row">
                        <span>${__('Subtotal')}</span>
                        <span>${invoice.total ? invoice.total.toLocaleString() : '0.00'}</span>
                    </div>
                    <div class="total-row grand-total">
                        <span>${__('TOTAL')}</span>
                        <span>EGP ${invoice.total ? invoice.total.toLocaleString() : '0.00'}</span>
                    </div>
                </div>
            </div>
        </body>
        </html>
    `;
    
    // Create print modal
    const modalContent = `
        <div id="invoice-print-modal" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);z-index:9999;display:flex;align-items:center;justify-content:center;">
            <div style="background:white;width:95%;max-width:1000px;height:95%;overflow:auto;border-radius:8px;box-shadow:0 0 20px rgba(0,0,0,0.3);position:relative;">
                <div style="position:absolute;top:10px;right:10px;z-index:10000;">
                    <button onclick="document.getElementById('invoice-print-modal').remove()" style="background:#c62828;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:14px;">${icon('x')} ${__('Close')}</button>
                    <button onclick="printInvoiceContent()" style="background:#1A4325;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:14px;margin-left:10px;">${icon('b')} ${__('Print')}</button>
                </div>
                <div id="invoice-content" style="padding:20px;">
                    ${invoiceHTML}
                </div>
            </div>
        </div>
    `;
    
    // Add print function
    window.printInvoiceContent = function() {
        const content = document.getElementById('invoice-content').innerHTML;
        const printWindow = window.open('', '_blank');
        printWindow.document.write(content);
        printWindow.document.close();
        printWindow.print();
    };
    
    // Add to page
    document.body.insertAdjacentHTML('beforeend', modalContent);
}

// ═══════════════════════════════════════════
// ██  RECEIPT MODAL
// ═══════════════════════════════════════════
let recNum=parseInt(_ls('lastReceiptNum'))||26040;
function openReceiptModal(existing){
    if(!existing){recNum++;_lss('lastReceiptNum',recNum);}
    const rec=existing||{},t=new Date();
    const dp=rec.date?rec.date.split(/[/-]/):null,dd=dp?dp[2]:String(t.getDate()).padStart(2,'0'),mm=dp?dp[1]:String(t.getMonth()+1).padStart(2,'0'),yy=dp?dp[0]:t.getFullYear();
    const refNo=rec.id||String(recNum).padStart(6,'0');
    const DI=w=>`border:1px solid #ccc;background:#fff;width:${w};height:32px;text-align:center;font-size:16px;font-family:inherit;outline:none;padding:0 4px;`;
    openModalShell(`<div style="position:relative;width:100%;max-width:880px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:white;border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;">
        <button onclick="recSaveAndPrint()" style="${B('#1A4325')}">${__('Print & Save')}</button>
        <button onclick="recSaveOnly(this)" style="${B('#e65100')}">${__('Save Only')}</button>
      </div>
      <div id="receipt-modal-card" style="background:#fff;border:1px solid #999;box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Roboto,sans-serif;overflow:hidden;">
        <div style="display:flex;align-items:stretch;border-bottom:2px solid #1A4325;"><div style="background:#1A4325;width:150px;padding:18px;display:flex;align-items:center;justify-content:center;"><img src="optech-green-dot copy.png" alt="" style="width:100%;height:auto;" onerror="this.style.display='none'"></div><div style="flex:1;text-align:center;padding:22px;background:#fff;"><div style="font-family:'Times New Roman',serif;color:#1A4325;font-size:44px;text-transform:uppercase;letter-spacing:2px;font-weight:700;line-height:1;">${__('Cash Receipt')}</div><div style="color:#555;font-size:14px;margin-top:8px;letter-spacing:1px;">${__('Ref No:')} <strong>${refNo}</strong></div></div></div>
        <div style="padding:36px 50px;display:flex;flex-direction:column;gap:22px;">
          <div style="display:flex;align-items:center;gap:15px;"><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;min-width:160px;">${__('Date of Issue:')}</span><div style="display:flex;align-items:center;gap:8px;font-weight:700;"><input id="rec-d" type="text" value="${dd}" style="${DI('52px')}"> / <input id="rec-m" type="text" value="${mm}" style="${DI('52px')}"> / <input id="rec-y" type="text" value="${yy}" style="${DI('78px')}"></div></div>
          ${recFld(__('Received From:'),'rec-from',rec.from||'','rtl')}
          <div style="display:flex;gap:36px;">${recFld(__('Phone:'),'rec-phone',rec.phone||'','',true)}${recFld(__('Email:'),'rec-email',rec.email||'','',true)}</div>
          <div style="display:flex;gap:36px;">${recFld(__('Amount:'),'rec-amount',rec.amount||'','',true)}${recFld(__('Payment Method:'),'rec-method',rec.method||'','',true)}</div>
          ${recFld(__('Description:'),'rec-desc',rec.desc||'','rtl')}
        </div>
        <div style="display:flex;justify-content:space-between;margin:5px 50px 45px;"><div><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;display:block;">${__('Authorized Signature')}</span><div style="border-top:1px solid #000;width:200px;margin-top:38px;text-align:center;font-size:13px;padding-top:5px;">${__('Receiver Name')}</div></div><div><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;display:block;text-align:center;">${__('Official Stamp')}</span><div style="border:1px dashed #ccc;width:110px;height:110px;margin:8px auto;border-radius:50%;"></div></div></div>
        <div style="display:flex;height:14px;width:100%;"><div style="background:#0b2414;flex:1;"></div><div style="background:#1A4325;flex:1;"></div><div style="background:#2E7D32;flex:1;"></div><div style="background:#4CAF50;flex:1;"></div></div>
      </div></div>`);
}
function recFld(label,id,val,dir,flex){ return `<div style="display:flex;align-items:center;gap:15px;${flex?'flex:1;':''}"><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;white-space:nowrap;">${label}</span><input id="${id}" type="text" value="${(val||'').replace(/"/g,'&quot;')}" dir="${dir||''}" style="flex:1;background:transparent;border:none;border-bottom:1.5px solid #ccc;height:34px;padding:0 8px;font-size:17px;outline:none;font-family:inherit;${dir==='rtl'?'text-align:right;':''}"></div>`; }
function recCollect(){ const g=id=>document.getElementById(id); return{id:document.getElementById('receipt-modal-card')?.querySelector('strong')?.textContent||String(recNum).padStart(6,'0'),from:g('rec-from')?.value||'Unknown',phone:g('rec-phone')?.value||'',email:g('rec-email')?.value||'',amount:g('rec-amount')?.value||'0',method:g('rec-method')?.value||'',desc:g('rec-desc')?.value||'',date:`${g('rec-d')?.value||''}/${g('rec-m')?.value||''}/${g('rec-y')?.value||''}`}; }
function _pushReceipt(rec){const i=db.receipts.findIndex(x=>x.id===rec.id);if(i>=0)db.receipts[i]=rec;else db.receipts.push(rec);saveDB('receipts');_refreshView();}
function recSaveOnly(btn){_pushReceipt(recCollect());toast(__('Receipt saved'));if(btn){btn.textContent=__('Saved!');btn.style.background='#2E7D32';setTimeout(()=>{btn.textContent=__('Save Only');btn.style.background='#e65100';},2000);}}
function recSaveAndPrint(){
    const rec=recCollect();
    _lss('printReceiptData', JSON.stringify(rec));
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/Cash-Receipt.html?id=' + rec.id + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function() {
        setTimeout(() => {
            iframe.contentWindow.print();
            setTimeout(() => { document.body.removeChild(iframe); }, 100);
        }, 0);
    };
    setTimeout(() => _pushReceipt(rec), 50);
}

// ═══════════════════════════════════════════
// ██  QUOTATION MODAL
// ═══════════════════════════════════════════
let qNum=parseInt(_ls('lastQuotationNum'))||260001;
function openQuotationModal(existing){
    if(!existing){qNum++;_lss('lastQuotationNum',qNum);}
    const rec=existing||{},t=new Date();
    const vDate=new Date(t);vDate.setDate(vDate.getDate()+7);
    const items=rec._items||[{desc:'',spec:'',imgBase64:'',qty:1,price:0}];
    openModalShell(`<div style="position:relative;width:100%;max-width:960px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:white;border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;"><button onclick="openInventoryPicker('quotation')" style="${B('#6a1b9a')}">${icon('p')} ${__('From Inventory')}</button><button onclick="qAddRow()" style="${B('#4CAF50')}">${__('+ Add Item')}</button><button onclick="qRemoveRow()" style="${B('#f44336')}">${__('− Remove Item')}</button><button onclick="qSaveAndPrint()" style="${B('#1A4325')}">${__('Print & Save')}</button><button onclick="qSaveOnly(this)" style="${B('#e65100')}">${__('Save Only')}</button><button onclick="showAIAssistant('quotation')" style="${B('#9c27b0')}">${icon('a')} ${__('AI')}</button></div>
      <div id="quotation-modal-card" style="background:#fff;border:1px solid #ccc;box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:#333;overflow:hidden;">
        <div style="height:8px;background:linear-gradient(to right,#0b2414,#4CAF50);"></div>
        <div style="padding:14px 36px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1px solid #eee;"><div><div style="color:#1A4325;font-size:20px;font-weight:700;margin-bottom:4px;">${__('Optech IT Solutions')}</div><div style="font-size:12px;color:#666;line-height:1.6;">${__('21/2 Oriana Mall, El Mokattam<br>Mokattam • 11693 • Cairo<br>+20 1121450646 • info@optech-eg.com')}</div></div><div style="text-align:center;"><div style="color:#1A4325;letter-spacing:3px;font-size:30px;font-weight:700;">${__('QUOTATION')}</div><div style="color:#888;font-size:11px;letter-spacing:1px;margin-top:3px;">${__('PRICE OFFER')}</div></div><div style="text-align:right;"><img src="optech-green-dot copy 2.png" alt="" style="width:80px;height:auto;" onerror="this.style.display='none'"></div></div>
        <div style="background:#D6F0E0;padding:7px 36px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #c8e6c9;"><span style="font-size:12px;color:#1A4325;font-weight:600;">${__('Valid Until:')}</span><input id="q-valid" type="text" value="${rec.validUntil||_isoDate(vDate)}" style="border:1px solid #a5d6a7;border-radius:4px;padding:3px 8px;font-size:12px;color:#1A4325;font-weight:600;background:white;outline:none;font-family:inherit;"><span style="font-size:11px;color:#2E7D32;">${__('Subject to stock availability')}</span></div>
        <div style="padding:14px 36px;display:flex;justify-content:space-between;background:#fcfcfc;"><div><div style="color:#1A4325;font-size:14px;font-weight:700;margin-bottom:7px;border-bottom:2px solid #2E7D32;display:inline-block;padding-bottom:2px;">${__('Quote To')}</div><input id="q-client" type="text" value="${rec.client||''}" placeholder="${__('Client Name')}" style="${FLD('260px')}font-weight:700;"><input id="q-phone" type="text" value="${rec.phone||''}" placeholder="${__('Phone')}" style="${FLD('260px')}margin-top:4px;"><input id="q-email" type="email" value="${rec.email||''}" placeholder="${__('Email')}" style="${FLD('260px')}margin-top:4px;"></div><div style="text-align:right;">${metaRow('q-no',rec.id||'QUO-'+String(qNum).padStart(6,'0'),__('Quotation No'))}${metaRow('q-date',rec.date||_isoDate(t),__('Issue Date'))}${metaRow('q-by',rec.preparedBy||'',__('Prepared By'))}</div></div>
        <table id="q-items" style="width:calc(100% - 72px);margin:8px 36px;border-collapse:collapse;"><thead><tr><th style="${TH()}width:28px;"></th><th style="${TH()}width:40px;">${__('Image')}</th><th style="${TH()}width:30%;">${__('Description')}</th><th style="${TH()}width:20%;">${__('Specifications')}</th><th style="${TH()}width:7%;">${__('Qty')}</th><th style="${TH()}width:13%;">${__('Unit Price')}</th><th style="${TH()}width:13%;">${__('Amount')}</th><th class="no-print-in-modal" style="${TH()}width:30px;"></th></tr></thead><tbody>${items.map(it=>qRowHTML(it)).join('')}</tbody></table>
        <div style="padding:10px 36px;display:flex;justify-content:space-between;"><div style="width:54%;"><div style="color:#1A4325;font-weight:700;font-size:13px;margin-bottom:7px;">${__('Terms & Conditions')}</div><div id="q-terms">${(rec._terms||['الأسعار صالحة لمدة 7 أيام من تاريخ العرض.','الأسعار شاملة ضريبة القيمة المضافة 14%.','يُعتبر هذا العرض ملغياً في حالة تغيُّر سعر الصرف بأكثر من 5%.','ضمان الأجهزة وفق الشروط المعتمدة من الموزع الرسمي.']).map(tt=>qTermLine(tt)).join('')}</div><div class="no-print-in-modal" style="margin-top:5px;"><button onclick="qAddTerm()" style="background:#D6F0E0;border:1px solid #2E7D32;color:#1A4325;padding:2px 8px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:700;">${__('+ Add Term')}</button></div></div>
        <div style="width:36%;">${tRow(__('Subtotal'),'<span id="q-sub">0.00</span>')}${tRowCb('q-tax-cb',__('VAT (14%)'),'<span id="q-tax">0.00</span>',rec._tax!==false,'qCalc()')}${tRow(__('Shipping'),`<input type="number" id="q-ship" value="${rec._ship||0}" oninput="qCalc()" style="width:60px;border:1px solid #eee;padding:3px;text-align:center;font-size:12px;">`)}${tRowCb('q-inst-cb',__('Installation'),`<input type="number" id="q-inst" value="${rec._instVal||0}" oninput="qCalc()" style="width:60px;border:1px solid #eee;padding:3px;text-align:center;font-size:12px;">`,rec._inst!==false,'qCalc()')}${tRowCb('q-disc-cb',__('Discount'),`<input type="number" id="q-disc" value="${rec._discVal||0}" oninput="qCalc()" style="width:60px;border:1px solid #eee;padding:3px;text-align:center;font-size:12px;">`,rec._disc===true,'qCalc()')}<div style="display:flex;justify-content:space-between;align-items:center;background:#D6F0E0;padding:8px;margin-top:5px;font-weight:700;font-size:15px;color:#1A4325;"><span id="q-grand">EGP 0.00</span><span>${__('TOTAL')}</span></div></div></div>
        <div style="padding:8px 36px 22px;text-align:center;display:flex;flex-direction:column;align-items:center;"><div style="position:relative;width:200px;padding-top:14px;"><img src="Signature.png" alt="" style="width:140px;height:auto;margin-bottom:-10px;position:relative;z-index:1;" onerror="this.style.display='none'"><div style="border-top:2px solid #1A4325;width:100%;padding-top:4px;font-weight:700;font-size:12px;">${__('Authorized Signature')}</div></div></div>
        <div style="text-align:center;padding:6px 36px 16px;font-size:11px;color:#999;border-top:1px solid #eee;">${__('Thank you for considering OPTECH IT Solutions — info@optech-eg.com | +20 1121450646')}</div>
      </div></div>`);
    ['q-tax-cb','q-inst-cb','q-disc-cb'].forEach(id=>{const el=document.getElementById(id);if(el)el.onchange=qCalc;});
    qCalc(); makeSortable('q-terms');
}
function qRowHTML(it){it=it||{};const inS=`width:100%;border:none;padding:5px;font-size:12px;background:#f9f9f9;border-radius:3px;font-family:inherit;`;const imgPrev=it.imgBase64?`<img src="${it.imgBase64}" style="width:120px;height:100px;object-fit:cover;border-radius:3px;display:block;margin-bottom:4px;">`:'<div style="width:120px;height:100px;border:2px dashed #ddd;border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;color:#aaa;text-align:center;margin-bottom:4px;">'+__('No image')+'</div>';return `<tr class="q-item-row"><td style="${TD()}text-align:center;padding:6px 2px;width:28px;">${DRAG_HANDLE()}</td><td style="${TD()}text-align:center;vertical-align:top;padding:6px;"><div class="q-img-preview">${imgPrev}</div><label class="no-print-in-modal" style="cursor:pointer;"><span style="font-size:10px;color:#1A4325;text-decoration:underline;">${__('Upload')}</span><input type="file" accept="image/*" class="q-img-input" onchange="qHandleImage(this)" style="display:none;"></label><input type="hidden" class="q-img-data" value="${it.imgBase64||''}"></td><td style="${TD()}vertical-align:top;"><input type="text" class="q-desc" value="${(it.desc||'').replace(/"/g,'&quot;')}" placeholder="${__('Product name...')}" style="${inS}text-align:right;"></td><td style="${TD()}vertical-align:top;"><textarea class="q-spec" placeholder="${__('Specifications...')}" rows="2" style="${inS}resize:vertical;min-height:40px;text-align:right;">${it.spec||''}</textarea></td><td style="${TD()}vertical-align:top;"><input type="number" class="q-qty" value="${it.qty||1}" oninput="qCalc()" style="${inS}text-align:center;"></td><td style="${TD()}vertical-align:top;"><input type="number" class="q-price" value="${it.price||0}" oninput="qCalc()" style="${inS}text-align:center;"></td><td class="q-total-cell" style="${TD()}font-weight:700;text-align:center;font-size:13px;vertical-align:top;padding-top:12px;">0.00</td><td class="no-print-in-modal" style="${TD()}text-align:center;vertical-align:top;"><button onclick="this.closest('tr').remove();qCalc();" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:18px;line-height:1;padding:4px;">×</button></td></tr>`;}
function qHandleImage(input){const row=input.closest('tr.q-item-row');if(!row||!input.files[0])return;const reader=new FileReader();reader.onload=e=>{const img=new Image();img.onload=()=>{const canvas=document.createElement('canvas');const maxW=400,maxH=300;let w=img.width,h=img.height;if(w>maxW){h=Math.round(h*maxW/w);w=maxW;}if(h>maxH){w=Math.round(w*maxH/h);h=maxH;}canvas.width=w;canvas.height=h;canvas.getContext('2d').drawImage(img,0,0,w,h);const small=canvas.toDataURL('image/jpeg',0.7);row.querySelector('.q-img-data').value=small;row.querySelector('.q-img-preview').innerHTML=`<img src="${small}" style="width:120px;height:100px;object-fit:cover;border-radius:3px;display:block;margin-bottom:4px;">`;};img.src=e.target.result;};reader.readAsDataURL(input.files[0]);}
function qDeleteImage(btn){const row=btn.closest('tr.q-item-row');if(!row)return;row.querySelector('.q-img-data').value='';row.querySelector('.q-img-preview').innerHTML='<div style="width:120px;height:100px;border:2px dashed #ddd;border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;color:#aaa;text-align:center;margin-bottom:4px;">'+__('No image')+'</div>';}
function qTermLine(text){return `<div class="term-item" style="display:flex;align-items:center;gap:4px;margin-bottom:2px;"><span class="drag-handle no-print-in-modal" draggable="true" style="cursor:grab;font-size:13px;color:#999;user-select:none;padding:0 4px;touch-action:none;">⠿</span><button class="no-print-in-modal" onclick="this.parentElement.remove()" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:13px;padding:0 2px;">×</button><span style="color:#999;">•</span><input type="text" value="${(text||'').replace(/"/g,'&quot;')}" style="border:none;background:transparent;width:100%;font-size:11px;color:#555;padding:2px;font-family:inherit;outline:none;"></div>`;}
function qAddRow(){document.querySelector('#q-items tbody').insertAdjacentHTML('beforeend',qRowHTML({}));qCalc();}
function qRemoveRow(){const r=document.querySelectorAll('#q-items tbody tr');if(r.length>1){r[r.length-1].remove();qCalc();}}
function qAddTerm(){document.getElementById('q-terms').insertAdjacentHTML('beforeend',qTermLine(''));}
function qCalc(){let sub=0;document.querySelectorAll('#q-items tbody tr').forEach(r=>{const q=parseFloat(r.querySelector('.q-qty')?.value)||0,p=parseFloat(r.querySelector('.q-price')?.value)||0,v=q*p;const c=r.querySelector('.q-total-cell');if(c)c.textContent=v.toLocaleString(undefined,{minimumFractionDigits:2});sub+=v;});const g=id=>document.getElementById(id),tax=g('q-tax-cb')?.checked?sub*0.14:0,inst=g('q-inst-cb')?.checked?(parseFloat(g('q-inst')?.value)||0):0,disc=g('q-disc-cb')?.checked?(parseFloat(g('q-disc')?.value)||0):0,ship=parseFloat(g('q-ship')?.value)||0,tot=sub+tax+ship+inst-disc,f=n=>n.toLocaleString(undefined,{minimumFractionDigits:2});if(g('q-sub'))g('q-sub').textContent=f(sub);if(g('q-tax'))g('q-tax').textContent=f(tax);if(g('q-grand'))g('q-grand').textContent='EGP '+f(tot);}
function qCollect(){const raw=document.getElementById('q-grand')?.textContent||'0';const items=[];document.querySelectorAll('#q-items tbody tr').forEach(r=>{items.push({desc:r.querySelector('.q-desc')?.value||'',spec:r.querySelector('.q-spec')?.value||'',imgBase64:r.querySelector('.q-img-data')?.value||'',qty:parseFloat(r.querySelector('.q-qty')?.value)||0,price:parseFloat(r.querySelector('.q-price')?.value)||0});});const terms=[];document.querySelectorAll('#q-terms input[type=text]').forEach(i=>{if(i.value.trim())terms.push(i.value.trim());});const g=id=>document.getElementById(id);return{id:g('q-no')?.value||'QUO-'+String(qNum).padStart(6,'0'),client:g('q-client')?.value||'Unknown',phone:g('q-phone')?.value||'',email:g('q-email')?.value||'',date:g('q-date')?.value||'',validUntil:g('q-valid')?.value||'',preparedBy:g('q-by')?.value||'',total:parseFloat(raw.replace('EGP ','').replace(/,/g,''))||0,status:'pending',_items:items,_tax:g('q-tax-cb')?.checked!==false,_ship:parseFloat(g('q-ship')?.value)||0,_inst:g('q-inst-cb')?.checked!==false,_instVal:parseFloat(g('q-inst')?.value)||0,_disc:g('q-disc-cb')?.checked===true,_discVal:parseFloat(g('q-disc')?.value)||0,_terms:terms};}
function _pushQuotation(rec){const i=db.quotations.findIndex(x=>x.id===rec.id);if(i>=0)db.quotations[i]=rec;else db.quotations.push(rec);saveDB('quotations');autoRegisterCustomer(rec.client, rec.phone, rec.email||'');_refreshView();}
function qSaveOnly(btn){_pushQuotation(qCollect());toast(__('Quotation saved'));if(btn){btn.textContent=__('Saved!');btn.style.background='#2E7D32';setTimeout(()=>{btn.textContent=__('Save Only');btn.style.background='#e65100';},2000);}}
function qSaveAndPrint(){
    const rec=qCollect();
    _lss('printQuotationData', JSON.stringify(rec));
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/QUOTATION.html?id=' + rec.id + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function() {
        setTimeout(() => {
            iframe.contentWindow.print();
            setTimeout(() => { document.body.removeChild(iframe); }, 100);
        }, 0);
    };
    setTimeout(() => _pushQuotation(rec), 50);
}

function duplicateQuotation(id){const orig=db.quotations.find(x=>x.id===id);if(!orig)return;qNum++;_lss('lastQuotationNum',qNum);const copy=JSON.parse(JSON.stringify(orig));delete copy.id;const _t=new Date();    copy.date=_isoDate(_t);openQuotationModal(copy);}

// ═══════════════════════════════════════════
// LIVE VIEW REFRESH
// ═══════════════════════════════════════════
let _currentSection = 'dashboard';
function _refreshView(){
    const c=document.getElementById('view-container');if(!c)return;
    switch(_currentSection){
        case 'dashboard':  renderDashboard(c);  break;
        case 'invoices':   renderInvoices(c);   break;
        case 'receipts':   renderReceipts(c);   break;
        case 'quotations': renderQuotations(c); break;
        case 'inventory':  renderInventory(c);  break;
        case 'purchases':  renderPurchases(c);  break;
        case 'purchase-orders': renderPurchaseOrders(c); break;
        default: renderDashboard(c);
    }
}

// ═══════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════
function renderDashboard(container){
    const ts=db.invoices.reduce((s,i)=>s+(parseFloat(i.total)||0),0);
    const tr=db.receipts.reduce((s,r)=>s+(parseFloat(r.amount)||0),0)+db.invoices.reduce((s,i)=>s+(parseFloat(i._paid)||0),0);
    const lowStock=(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0).length;
    container.innerHTML=`
        <div style="margin-bottom:24px;display:flex;justify-content:space-between;align-items:center;">
            <div><h1 style="color:var(--primary-green);font-size:26px;">${__('Dashboard')}</h1><p style="color:var(--text-muted,#888);font-size:14px;">${__('OPTECH IT Solutions — Activity Summary')}</p></div>
            <div style="font-size:12px;color:#888;background:var(--card-bg,white);padding:6px 12px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.06);">${DbClient.IS_SERVER?__('🟢 Server Mode'):__('🟡 Local Mode')}</div>
        </div>
        <div class="stats-grid">
            <div class="stat-card"><h3>${__('Total Sales')}</h3><p>EGP ${ts.toLocaleString()}</p></div>
            <div class="stat-card"><h3>${__('Cash Collected')}</h3><p>EGP ${tr.toLocaleString()}</p></div>
            <div class="stat-card"><h3>${__('Invoices')}</h3><p>${db.invoices.length}</p></div>
            <div class="stat-card"><h3>${__('Quotations')}</h3><p>${db.quotations.length}</p></div>
            <div class="stat-card" style="border-right-color:#ffa000;"><h3>${__('Customers')}</h3><p>${db.customers.length}</p></div>
            <div class="stat-card" style="border-right-color:#1565C0;"><h3>${__('CRM Leads')}</h3><p>${(db.leads||[]).length}</p></div>
            <div class="stat-card" style="border-right-color:#6a1b9a;"><h3>${__('Inventory Items')}</h3><p>${(db.inventory||[]).length}</p></div>
            ${lowStock>0?`<div class="stat-card" style="border-right-color:#c62828;"><h3>${icon('w')} ${__('Low Stock')}</h3><p style="color:#c62828;">${lowStock}</p></div>`:''}
        </div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;">
            <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;">${__('Recent Invoices')}</h3>
                <table class="data-table"><thead><tr><th>${__('No.')}</th><th>${__('Client')}</th><th>${__('Date')}</th><th>${__('Total')}</th></tr></thead>
                <tbody>${db.invoices.slice(-5).reverse().map(inv=>`<tr><td>${inv.id}</td><td>${inv.client}</td><td>${inv.date}</td><td>${parseFloat(inv.total).toLocaleString()} EGP</td></tr>`).join('')||`<tr><td colspan="4" style="text-align:center;color:#aaa;padding:20px;">${__('No invoices yet')}</td></tr>`}</tbody></table>
            </div>
            <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;">${__('Operations Split')}</h3>
                <canvas id="mainChart" height="200"></canvas>
            </div>
        </div>`;
    initChart();
}

// ═══════════════════════════════════════════
// QUOTATIONS PAGE
// ═══════════════════════════════════════════
const STATUS_LABELS={pending:__('Pending'),approved:__('Approved'),rejected:__('Rejected'),converted:__('Converted')};
const STATUS_COLORS={pending:'#888',approved:'#2E7D32',rejected:'#c62828',converted:'#1565C0'};

function _invStatusBadge(inv){
    var p=parseFloat(inv._paid||0),t=parseFloat(inv.total||0);
    if(p>=t) return `<span style="background:#4CAF50;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">${__('Paid')}</span> <a href="javascript:void(0)" onclick="toggleInvoicePaid('${inv.id}')" style="color:#888;font-size:10px;margin-left:4px;text-decoration:none;font-weight:600;">\u21a9</a>`;
    if(p>0) return `<span style="background:#ffa000;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">${__('Partial')}</span> <a href="javascript:void(0)" onclick="toggleInvoicePaid('${inv.id}')" style="color:#2E7D32;font-size:10px;margin-left:4px;text-decoration:none;font-weight:600;">${__('Pay')}</a>`;
    return `<span style="background:#c62828;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">${__('Unpaid')}</span> <a href="javascript:void(0)" onclick="toggleInvoicePaid('${inv.id}')" style="color:#4CAF50;font-size:10px;margin-left:4px;text-decoration:none;font-weight:600;">${__('Pay')}</a>`;
}
function renderInvoices(container){container.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h1>${__('Invoice Management')}</h1><button class="btn-primary" onclick="openInvoiceModal()">${__('+ New Invoice')}</button></div><table class="data-table"><thead><tr><th>${__('#')}</th><th>${__('Client')}</th><th>${__('Date')}</th><th>${__('Total')}</th><th>${__('Status')}</th><th>${__('Actions')}</th></tr></thead><tbody>${db.invoices.map(inv=>`<tr><td>${inv.id}</td><td>${inv.client}</td><td>${inv.date}</td><td>${parseFloat(inv.total).toLocaleString()} EGP</td><td style="text-align:right;white-space:nowrap;">${_invStatusBadge(inv)}</td><td style="display:flex;gap:6px;justify-content:flex-end;"><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openInvoiceModal(db.invoices.find(x=>x.id===\'${inv.id}\'))">${__('View / Edit')}</button><button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="duplicateInvoice('${inv.id}')">${__('Dup')}</button><button style="background:#4CAF50;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="printInvoiceDirect('${inv.id}')">${__('Print')}</button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="sendWhatsApp('${inv.phone||''}','Invoice','${inv.id}')"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg></button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="setTimeout(() => deleteRecord('invoices',\'${inv.id}\'), 0)">Delete</button></td></tr>`).join('')||'<tr><td colspan="6" style="text-align:center;padding:30px;color:#aaa;">Click "+ New Invoice" to get started</td></tr>'}</tbody></table>`;}


function toggleInvoicePaid(id){const inv=db.invoices.find(x=>x.id===id);if(!inv)return;if((parseFloat(inv._paid)||0)>=(parseFloat(inv.total)||0))inv._paid=0;else inv._paid=parseFloat(inv.total)||0;saveDB('invoices');renderInvoices(document.getElementById('view-container'));}
function toggleInvoicePaid(id){const inv=db.invoices.find(x=>x.id===id);if(!inv)return;if((parseFloat(inv._paid)||0)>=(parseFloat(inv.total)||0))inv._paid=0;else inv._paid=parseFloat(inv.total)||0;saveDB('invoices');renderInvoices(document.getElementById('view-container'));}
function _qValidityBadge(validUntil,date){if(!validUntil)return'';const today=_isoToday();if(validUntil<today)return`<span style="display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#c62828;padding:1px 7px;border-radius:8px;margin-left:5px;vertical-align:middle;">${__('Expired')}</span>`;const d1=new Date(today),d2=new Date(validUntil),diffDays=Math.ceil((d2-d1)/864e5);if(diffDays<=3)return`<span style="display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#e65100;padding:1px 7px;border-radius:8px;margin-left:5px;vertical-align:middle;">${diffDays}${__('d left')}</span>`;if(date){const d3=new Date(date),daysSinceCreated=Math.ceil((d1-d3)/864e5);if(daysSinceCreated<=7)return`<span style="display:inline-block;font-size:10px;font-weight:700;color:#fff;background:#2E7D32;padding:1px 7px;border-radius:8px;margin-left:5px;vertical-align:middle;">${__('New')}</span>`;}return'';}
function renderQuotations(container){container.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h1>${__('Quotations')}</h1><button class="btn-primary" onclick="openQuotationModal()">${__('+ New Quotation')}</button></div><table class="data-table"><thead><tr><th>${__('#')}</th><th>${__('Client')}</th><th>${__('Date')}</th><th>${__('Valid Until')}</th><th>${__('Total')}</th><th>${__('Status')}</th><th>${__('Actions')}</th></tr></thead><tbody>${db.quotations.map(q=>`<tr><td>${q.id}</td><td>${q.client}</td><td>${q.date}</td><td>${q.validUntil||'—'}${_qValidityBadge(q.validUntil, q.date)}</td><td>${parseFloat(q.total||0).toLocaleString()} EGP</td><td><select onchange="updateQuotationStatus('${q.id}',this.value)" style="border:1px solid #ddd;padding:3px 8px;border-radius:4px;font-size:12px;font-weight:600;color:${STATUS_COLORS[q.status||'pending']};">${Object.keys(STATUS_LABELS).map(k=>`<option value="${k}" ${q.status===k?'selected':''}>${STATUS_LABELS[k]}</option>`).join('')}</select></td><td style="display:flex;gap:6px;justify-content:flex-end;"><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openQuotationModal(db.quotations.find(x=>x.id==='${q.id}'))">${__('View / Edit')}</button><button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="duplicateQuotation('${q.id}')">${__('Dup')}</button><button style="background:#25D366;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="sendWhatsApp('${q.phone||''}','Quotation','${q.id}')"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg></button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="deleteRecord('quotations','${q.id}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="7" style="text-align:center;padding:30px;color:#aaa;">No quotations yet</td></tr>'}</tbody></table>`;}
function updateQuotationStatus(id,status){const q=db.quotations.find(x=>x.id===id);if(q){q.status=status;saveDB('quotations');}}
async function sendWhatsApp(phone,type,id){let num=(phone||'').replace(/[^0-9]/g,'');if(num&&num.startsWith('01'))num='2'+num;if(!num){alert('No phone number for '+type+' #'+id);return;}try{const t=sessionStorage.getItem('optech_token')||'';const ep=type==='Quotation'?'quotation':'invoice';const r=await fetch('/api/pdf/'+ep+'/'+id,{headers:{'x-auth-token':t}});if(!r.ok){alert('Failed to generate PDF');return;}const b=await r.blob();const cd=r.headers.get('Content-Disposition');const m=cd&&cd.match(/filename="?(.+?)"?$/);const fn=m?m[1]:ep+'_'+id+'.pdf';const f=new File([b],fn,{type:'application/pdf'});if(navigator.share&&navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f],title:fn});return;}catch(e){}}const a=document.createElement('a');a.href='/api/pdf/'+ep+'/'+id+'?token='+encodeURIComponent(t);a.download=fn;document.body.appendChild(a);a.click();a.remove();alert('PDF downloaded. Send it to the client via WhatsApp.');}catch(e){alert('Error: '+e.message);}}

function renderReceipts(container){container.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h1>${__('Cash Receipts')}</h1><button class="btn-primary" onclick="openReceiptModal()">${__('+ New Receipt')}</button></div><table class="data-table"><thead><tr><th>${__('Ref No.')}</th><th>${__('Received From')}</th><th>${__('Amount')}</th><th>${__('Date')}</th><th>${__('Actions')}</th></tr></thead><tbody>${db.receipts.map(rec=>`<tr><td>${rec.id}</td><td>${rec.from}</td><td>${rec.amount}</td><td>${rec.date}</td><td style="display:flex;gap:6px;justify-content:flex-end;"><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openReceiptModal(db.receipts.find(x=>x.id==='${rec.id}'))">${__('View / Edit')}</button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="deleteRecord('receipts','${rec.id}')">${__('Delete')}</button></td></tr>`).join('')||`<tr><td colspan="5" style="text-align:center;padding:30px;color:#aaa;">${__('No receipts yet')}</td></tr>`}</tbody></table>`;}

// ... (rest of the code remains the same)
function renderCustomers(container){container.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h1>${__('Customer Database')}</h1><div style="display:flex;gap:8px;"><button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:10px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="exportCustomersCSV()">${__('⬇ Export CSV')}</button><button class="btn-primary" onclick="showAddCustomerForm()">${__('+ Add Customer')}</button></div></div><div id="customer-form-area"></div><table class="data-table" id="customers-table"><thead><tr><th>${__('#')}</th><th>${__('Name')}</th><th>${__('Phone')}</th><th>${__('Email')}</th><th>${__('Company')}</th><th>${__('City')}</th><th>${__('Actions')}</th></tr></thead><tbody>${renderCustomerRows()}</tbody></table>`;}
function renderCustomerRows(){if(!db.customers.length)return`<tr><td colspan="7" style="text-align:center;padding:30px;color:#aaa;">${__('No customers yet')}</td></tr>`;return db.customers.map((c,i)=>`<tr><td>${i+1}</td><td>${c.name}</td><td>${c.phone||'—'}</td><td>${c.email||'—'}</td><td>${c.company||'—'}</td><td>${c.city||'—'}</td><td><button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;margin-right:4px;" onclick="openCustomerModal(${i})">${__('Edit')}</button><button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="deleteCustomer(${i})">${__('Delete')}</button></td></tr>`).join('');}
function showAddCustomerForm(){document.getElementById('customer-form-area').innerHTML=`<div style="background:var(--card-bg,white);padding:22px;border-radius:8px;margin-bottom:18px;box-shadow:0 2px 10px rgba(0,0,0,.07);"><h3 style="margin-bottom:14px;color:var(--primary-green);">${__('New Customer')}</h3><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;">${[['c-name',__('Full Name *')],['c-phone',__('Phone')],['c-email',__('Email')],['c-company',__('Company')],['c-city',__('City')],['c-notes',__('Notes')]].map(([id,lbl])=>`<div><label style="font-size:12px;color:#666;">${lbl}</label><input id="${id}" type="text" style="width:100%;border:1px solid #ddd;padding:8px;border-radius:4px;margin-top:3px;"></div>`).join('')}</div><div style="margin-top:14px;display:flex;gap:10px;"><button class="btn-primary" onclick="saveCustomer()">${__('Save Customer')}</button><button style="background:white;border:1px solid #ccc;padding:10px 18px;border-radius:7px;cursor:pointer;" onclick="document.getElementById('customer-form-area').innerHTML=''">${__('Cancel')}</button></div></div>`;}
function saveCustomer(){const name=document.getElementById('c-name').value.trim();if(!name){alert(__('Name is required'));return;}db.customers.push({name,phone:document.getElementById('c-phone').value,email:document.getElementById('c-email').value,company:document.getElementById('c-company').value,city:document.getElementById('c-city').value,notes:document.getElementById('c-notes').value,created:_isoToday()});saveDB('customers');document.querySelector('#customers-table tbody').innerHTML=renderCustomerRows();document.getElementById('customer-form-area').innerHTML='';}
function deleteCustomer(i){db.customers.splice(i,1);saveDB('customers');document.querySelector('#customers-table tbody').innerHTML=renderCustomerRows();}
function openCustomerModal(index){const c=db.customers[index];openModalShell(`<div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:560px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);"><h3 style="margin-bottom:16px;color:var(--primary-green);">${icon('e')} ${__('Edit Customer')}</h3><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;">${[['ec-name',__('Full Name *'),escapeHtml(c.name)],['ec-phone',__('Phone'),escapeHtml(c.phone||'')],['ec-email',__('Email'),escapeHtml(c.email||'')],['ec-company',__('Company'),escapeHtml(c.company||'')],['ec-city',__('City'),escapeHtml(c.city||'')],['ec-notes',__('Notes'),escapeHtml(c.notes||'')]].map(([id,lbl,val])=>`<div><label style="font-size:12px;color:#666;">${lbl}</label><input id="${id}" type="text" value="${val}" style="width:100%;border:1px solid #ddd;padding:8px;border-radius:4px;margin-top:3px;"></div>`).join('')}</div><div style="margin-top:16px;display:flex;gap:10px;justify-content:flex-end;"><button class="btn-primary" onclick="saveCustomerEdit(${index})">${__('Save Changes')}</button><button style="background:white;border:1px solid #ccc;padding:10px 18px;border-radius:7px;cursor:pointer;" onclick="closeModalShell()">${__('Cancel')}</button></div></div>`);}
function saveCustomerEdit(index){const name=document.getElementById('ec-name').value.trim();if(!name){alert(__('Name is required'));return;}db.customers[index]={name,phone:document.getElementById('ec-phone').value,email:document.getElementById('ec-email').value,company:document.getElementById('ec-company').value,city:document.getElementById('ec-city').value,notes:document.getElementById('ec-notes').value,created:db.customers[index].created||_isoToday()};document.querySelector('#customers-table tbody').innerHTML=renderCustomerRows();closeModalShell();saveDB('customers');}
function exportCustomersCSV(){const rows=[[__('#'),__('Full Name'),__('Phone'),__('Email'),__('Company'),__('City'),__('Notes'),__('Created')],...db.customers.map((c,i)=>[i+1,c.name,c.phone||'',c.email||'',c.company||'',c.city||'',c.notes||'',c.created||''])];const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_customers_${_isoToday()}.csv`;a.click();}

// ═══════════════════════════════════════════
// ██  SUPPLIERS
// ═══════════════════════════════════════════
function renderSuppliers(container){
    container.innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h1>${icon('z')} ${__('Suppliers')}</h1>
        <div style="display:flex;gap:8px;">
            <button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:10px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="exportSuppliersCSV()">${__('⬇ Export CSV')}</button>
            <button class="btn-primary" onclick="openSupplierModal()">${__('+ Add Supplier')}</button>
        </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;" id="suppliers-grid">
        ${renderSupplierCards()}
    </div>`;
}
function renderSupplierCards(){
    if(!db.suppliers||!db.suppliers.length) return `<div style="grid-column:1/-1;text-align:center;padding:40px;color:#aaa;background:var(--card-bg,white);border-radius:8px;">${__('No suppliers yet')} — ${__('click "+ Add Supplier" to start')}</div>`;
    return db.suppliers.map(s=>`
        <div style="background:var(--card-bg,white);border-radius:10px;padding:20px;box-shadow:0 2px 10px rgba(0,0,0,.06);border-left:4px solid #1A4325;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;">
                <div>
                    <div style="font-size:16px;font-weight:700;color:var(--primary-green);">${s.name}</div>
                    <div style="font-size:12px;color:#888;margin-top:2px;">${s.category||__('General Supplier')}</div>
                </div>
                <div style="display:flex;gap:5px;">
                    <button style="background:#1565C0;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openSupplierModal('${s.id}')">${__('Edit')}</button>
                    <button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="deleteSupplier('${s.id}')">×</button>
                </div>
            </div>
            ${s.contactPerson?`<div style="font-size:13px;margin-bottom:4px;">${icon('u')} ${s.contactPerson}</div>`:''}
            ${s.phone?`<div style="font-size:13px;margin-bottom:4px;">📞 ${s.phone}</div>`:''}
            ${s.email?`<div style="font-size:13px;margin-bottom:4px;">📧 ${s.email}</div>`:''}
            ${s.paymentTerms?`<div style="font-size:12px;color:#888;margin-top:6px;background:#f5f5f5;padding:4px 8px;border-radius:4px;">💳 ${s.paymentTerms}</div>`:''}
            ${s.products?`<div style="font-size:11px;color:#666;margin-top:6px;">${__('Products:')} ${s.products}</div>`:''}
            ${s.rating?`<div style="margin-top:8px;font-size:13px;">${'★'.repeat(s.rating)+'☆'.repeat(5-s.rating)}</div>`:''}
        </div>`).join('');
}
function openSupplierModal(id){
    const s=id?db.suppliers.find(x=>x.id===id):{};
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:560px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">${id?__('Edit Supplier'):__('New Supplier')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
            ${[['s-name',__('Supplier Name *'),'text',s.name||''],['s-category',__('Category'),'text',s.category||''],['s-contact',__('Contact Person'),'text',s.contactPerson||''],['s-phone',__('Phone'),'text',s.phone||''],['s-email',__('Email'),'email',s.email||''],['s-address',__('Address'),'text',s.address||''],['s-terms',__('Payment Terms'),'text',s.paymentTerms||''],['s-products',__('Products Supplied'),'text',s.products||'']].map(([fid,lbl,type,val])=>`<div style="${fid==='s-products'||fid==='s-address'?'grid-column:1/-1':''}"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${lbl}</label><input id="${fid}" type="${type}" value="${(val||'').replace(/"/g,'&quot;')}" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;"></div>`).join('')}
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Rating')}</label><select id="s-rating" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="">—</option>${[1,2,3,4,5].map(n=>`<option value="${n}" ${s.rating==n?'selected':''}>${'★'.repeat(n)}</option>`).join('')}</select></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Notes')}</label><input id="s-notes" type="text" value="${(s.notes||'').replace(/"/g,'&quot;')}" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="saveSupplier('${id||''}')" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${__('Save Supplier')}</button>
        </div>
    </div>`);
}
function saveSupplier(id){
    const name=document.getElementById('s-name').value.trim();if(!name){alert(__('Supplier name required'));return;}
    const rec={id:id||Date.now().toString(),name,category:document.getElementById('s-category').value,contactPerson:document.getElementById('s-contact').value,phone:document.getElementById('s-phone').value,email:document.getElementById('s-email').value,address:document.getElementById('s-address').value,paymentTerms:document.getElementById('s-terms').value,products:document.getElementById('s-products').value,rating:parseInt(document.getElementById('s-rating').value)||0,notes:document.getElementById('s-notes').value,created:id?(db.suppliers.find(x=>x.id===id)?.created||_isoToday()):_isoToday()};
    if(!db.suppliers) db.suppliers=[];
    if(id){const i=db.suppliers.findIndex(x=>x.id===id);if(i>=0)db.suppliers[i]=rec;}else db.suppliers.push(rec);
    saveDB('suppliers');closeModalShell();
    document.getElementById('suppliers-grid').innerHTML=renderSupplierCards();
}
function deleteSupplier(id){db.suppliers=db.suppliers.filter(s=>s.id!==id);saveDB('suppliers');document.getElementById('suppliers-grid').innerHTML=renderSupplierCards();}
function exportSuppliersCSV(){const rows=[['#','Name','Category','Contact','Phone','Email','Payment Terms','Products','Rating','Notes'],...(db.suppliers||[]).map((s,i)=>[i+1,s.name,s.category||'',s.contactPerson||'',s.phone||'',s.email||'',s.paymentTerms||'',s.products||'',s.rating||'',s.notes||''])];const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_suppliers_${_isoToday()}.csv`;a.click();}

// ═══════════════════════════════════════════
// ██  INVENTORY
// ═══════════════════════════════════════════
let invTab='items';
function renderInventory(container){
    db.inventory=db.inventory||[];
    db.inventory_movements=db.inventory_movements||[];
    const lowStockItems=(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0);
    const totalValue=(db.inventory||[]).reduce((s,i)=>s+((i.currentStock||0)*(i.costPrice||0)),0);
    container.innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h1>${icon('p')} ${__('Inventory')}</h1>
        <div style="display:flex;gap:8px;" id="inv-top-actions"></div>
    </div>
    <div class="stats-grid" style="margin-bottom:20px;">
        <div class="stat-card"><h3>${__('Total Items')}</h3><p>${db.inventory.length}</p></div>
        <div class="stat-card" style="border-right-color:#1565C0;"><h3>${__('Stock Value')}</h3><p>EGP ${Math.round(totalValue).toLocaleString()}</p></div>
        <div class="stat-card" style="border-right-color:#c62828;"><h3>${__('Low Stock')}</h3><p style="color:${lowStockItems.length?'#c62828':'inherit'}">${lowStockItems.length}</p></div>
        <div class="stat-card" style="border-right-color:#ffa000;"><h3>${__('Movements')}</h3><p>${db.inventory_movements.length}</p></div>
    </div>
    <!-- Tabs -->
    <div style="display:flex;gap:4px;background:var(--card-bg,white);border-radius:8px;padding:5px;width:fit-content;margin-bottom:18px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <button id="itab-items"    onclick="switchInvTab('items')"     style="${invTabStyle('items'   )}">${__('Items')}</button>
        <button id="itab-movements" onclick="switchInvTab('movements')" style="${invTabStyle('movements')}">${__('Stock Movements')}</button>
        <button id="itab-lowstock"  onclick="switchInvTab('lowstock')"  style="${invTabStyle('lowstock' )}">${icon('w')} ${__('Low Stock')} (${lowStockItems.length})</button>
    </div>
    <div id="inv-content"></div>`;
    renderInvTab();
    updateInvTopActions();
}
function invTabStyle(t){return invTab===t?`background:#1A4325;color:white;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:600;`:`background:transparent;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:500;color:#6b8073;`;}
function switchInvTab(t){invTab=t;document.querySelectorAll('[id^=itab-]').forEach(b=>{const isActive=b.id==='itab-'+t;b.style.background=isActive?'#1A4325':'transparent';b.style.color=isActive?'white':'#6b8073';b.style.fontWeight=isActive?'600':'500';});renderInvTab();updateInvTopActions();}
function updateInvTopActions(){const el=document.getElementById('inv-top-actions');if(!el)return;if(invTab==='items'){el.innerHTML=`<button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:10px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="exportInvCSV()">${__('⬇ Export CSV')}</button><button class="btn-primary" onclick="openItemModal()">${__('+ Add Item')}</button>`;}else if(invTab==='movements'){el.innerHTML=`<button class="btn-primary" onclick="openMovementModal()">${__('+ Record Movement')}</button>`;}else{el.innerHTML='';}}
function renderInvTab(){
    const el=document.getElementById('inv-content'); if(!el)return;
    if(invTab==='items')     el.innerHTML=renderItemsTable();
    if(invTab==='movements') el.innerHTML=renderMovementsTable();
    if(invTab==='lowstock')  el.innerHTML=renderLowStockTable();
}
function renderItemsTable(){
    if(!db.inventory.length) return `<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:#aaa;">${__('No items yet — click "+ Add Item" to build your inventory')}</div>`;
    const rows=db.inventory.map(it=>{
        const stockColor=(it.currentStock||0)<=(it.minStock||0)&&it.minStock>0?'#c62828':(it.currentStock||0)<=it.minStock*1.5?'#e65100':'#2E7D32';
        const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:44px;height:36px;object-fit:cover;border-radius:4px;display:block;">`:
            `<div style="width:44px;height:36px;border:1px dashed #ddd;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:16px;">${icon('p')}</div>`;
        return `<tr>
            <td>${thumb}</td>
            <td><strong>${it.sku||'—'}</strong></td>
            <td>${it.name}<div style="font-size:11px;color:#888;">${it.category||''}</div></td>
            <td>${it.unit||'pcs'}</td>
            <td style="font-weight:700;color:${stockColor};">${it.currentStock||0}</td>
            <td>${it.minStock||0}</td>
            <td>EGP ${(it.costPrice||0).toLocaleString()}</td>
            <td>EGP ${(it.salePrice||0).toLocaleString()}</td>
            <td>${it.location||'—'}</td>
            <td style="white-space:nowrap;display:flex;gap:4px;">
                <button style="background:#2E7D32;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','in')">${__('+ In')}</button>
                <button style="background:#e65100;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','out')">${__('− Out')}</button>
                    <button style="background:#1565C0;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openItemModal('${it.id}')">${__('Edit')}</button>
                    <button style="background:#ff9800;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="duplicateItem('${it.id}')">${__('Dup')}</button>
                <button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="deleteItem('${it.id}')">×</button>
            </td>
        </tr>`;
    }).join('');
    return `<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>${__('IMG')}</th><th>${__('SKU')}</th><th>${__('Item Name')}</th><th>${__('Unit')}</th><th>${__('In Stock')}</th><th>${__('Min Stock')}</th><th>${__('Cost Price')}</th><th>${__('Sale Price')}</th><th>${__('Location')}</th><th>${__('Actions')}</th></tr></thead><tbody>${rows}</tbody></table></div><div style="position:relative;margin-top:10px;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input id="inv-search" type="text" placeholder="${__('Search items…')}" oninput="filterInv(this.value)" style="border:1.5px solid #ddd;padding:8px 12px 8px 34px;border-radius:7px;font-size:13px;outline:none;width:260px;box-sizing:border-box;"></div>`;
}
function filterInv(q){const t=document.querySelector('#inv-content table tbody');if(!t)return;const rows=db.inventory.filter(it=>(it.name+it.sku+it.category).toLowerCase().includes(q.toLowerCase()));t.innerHTML=rows.map(it=>{const stockColor=(it.currentStock||0)<=(it.minStock||0)&&it.minStock>0?'#c62828':'#2E7D32';return`<tr><td><strong>${it.sku||'—'}</strong></td><td>${it.name}<div style="font-size:11px;color:#888;">${it.category||''}</div></td><td>${it.unit||'pcs'}</td><td style="font-weight:700;color:${stockColor};">${it.currentStock||0}</td><td>${it.minStock||0}</td><td>EGP ${(it.costPrice||0).toLocaleString()}</td><td>EGP ${(it.salePrice||0).toLocaleString()}</td><td>${it.location||'—'}</td><td style="white-space:nowrap;display:flex;gap:4px;"><button style="background:#2E7D32;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','in')">+ In</button><button style="background:#e65100;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','out')">− Out</button><button style="background:#1565C0;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openItemModal('${it.id}')">Edit</button><button style="background:#ff9800;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="duplicateItem('${it.id}')">Dup</button><button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="deleteItem('${it.id}')">×</button></td></tr>`;}).join('');}
function renderMovementsTable(){
    const mov=db.inventory_movements.slice().reverse();
    if(!mov.length)return`<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:#aaa;">${__('No movements recorded yet')}</div>`;
    return`<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>${__('Date')}</th><th>${__('Item')}</th><th>${__('Type')}</th><th>${__('Qty')}</th><th>${__('Reference')}</th><th>${__('Reason')}</th><th>${__('Notes')}</th><th>${__('User')}</th></tr></thead><tbody>${mov.map(m=>{const typeStyle=m.type==='in'?'background:#e8f5e9;color:#2E7D32;':m.type==='out'?'background:#ffebee;color:#c62828;':'background:#fff8e1;color:#e65100;';return`<tr><td>${m.date||''}</td><td><strong>${m.itemName||'—'}</strong></td><td><span style="${typeStyle}padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">${m.type==='in'?__('STOCK IN'):m.type==='out'?__('STOCK OUT'):__('ADJUSTMENT')}</span></td><td style="font-weight:700;">${m.type==='out'?'-':'+'} ${m.quantity||0}</td><td>${m.reference||'—'}</td><td>${m.reason||'—'}</td><td>${m.notes||'—'}</td><td>${m.user||'—'}</td></tr>`;}).join('')}</tbody></table></div>`;
}
function renderLowStockTable(){
    const items=(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0).sort((a,b)=>(a.currentStock||0)-(b.currentStock||0));
    if(!items.length)return`<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:#2E7D32;font-size:16px;">${icon('t')} ${__('All items are well stocked!')}</div>`;
    return`<div style="background:var(--card-bg,white);border-radius:8px;overflow:hidden;"><div style="padding:14px 18px;background:#ffebee;border-bottom:1px solid #ffcdd2;font-weight:700;color:#c62828;">${icon('w')} ${items.length} ${__('item(s) below minimum stock level')}</div><table class="data-table"><thead><tr><th>${__('SKU')}</th><th>${__('Item')}</th><th>${__('Current Stock')}</th><th>${__('Minimum Stock')}</th><th>${__('Shortage')}</th><th>${__('Actions')}</th></tr></thead><tbody>${items.map(it=>`<tr><td>${it.sku||'—'}</td><td><strong>${it.name}</strong><div style="font-size:11px;color:#888;">${it.category||''}</div></td><td style="font-weight:700;color:#c62828;">${it.currentStock||0} ${it.unit||'pcs'}</td><td>${it.minStock} ${it.unit||'pcs'}</td><td style="color:#c62828;font-weight:700;">-${(it.minStock-(it.currentStock||0))}</td><td><button style="background:#2E7D32;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openMovementModal('${it.id}','in')">${__('+ Restock')}</button></td></tr>`).join('')}</tbody></table></div>`;
}

function openItemModal(id, prefill){
    const it=prefill||(id?db.inventory.find(x=>x.id===id):{});
    const imgPreview = it.imgBase64
        ? `<img src="${it.imgBase64}" style="width:120px;height:100px;object-fit:cover;border-radius:6px;display:block;margin-bottom:6px;">`
        : `<div style="width:120px;height:100px;border:2px dashed #ddd;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:600px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">${id?'Edit Item':'New Inventory Item'}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
            ${[['it-sku','SKU / Item Code','text',it.sku||''],['it-name','Item Name *','text',it.name||''],(()=>{const _c=[...new Set((db.inventory||[]).map(i=>i.category).filter(Boolean))];const _sv=c=>c===it.category?'selected':'';return `<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Category</label><select id="it-category" onchange="if(this.value==='__add__'){this.style.display='none';document.getElementById('it-cat-new').style.display='block';document.getElementById('it-cat-new').focus();}" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:white;cursor:pointer;">${_c.map(c=>`<option value="${c.replace(/"/g,'&quot;')}" ${_sv(c)}>${c}</option>`).join('')}<option value="__add__" style="color:#2E7D32;font-weight:700;">${icon('h')} Add new...</option></select><input id="it-cat-new" type="text" placeholder="New category name..." onkeydown="if(event.key==='Enter'&&this.value.trim()){var s=document.getElementById('it-category'),v=this.value.trim(),o=document.createElement('option');o.value=v;o.text=v;s.add(o);s.value=v;this.value='';this.style.display='none';s.style.display='block';}else if(event.key==='Escape'){this.value='';this.style.display='none';document.getElementById('it-category').style.display='block';}" onblur="var _t=this;setTimeout(function(){var v=_t.value.trim();if(v){var s=document.getElementById('it-category'),o=document.createElement('option');o.value=v;o.text=v;s.add(o);s.value=v;_t.value='';_t.style.display='none';s.style.display='block';}else{_t.style.display='none';document.getElementById('it-category').style.display='block';}},150);" style="display:none;width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;"></div>`;})(),['it-unit','Unit (pcs/kg/m...)','text',it.unit||'pcs'],['it-cost','Cost Price (EGP)','number',it.costPrice||0],['it-sale','Sale Price (EGP)','number',it.salePrice||0],['it-current','Current Stock','number',it.currentStock||0],['it-min','Minimum Stock Level','number',it.minStock||0],['it-location','Storage Location','text',it.location||''],['it-supplier','Supplier','text',it.supplier||'']].map(e=>Array.isArray(e)?(([fid,lbl,type,val])=>`<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${lbl}</label><input id="${fid}" type="${type}" value="${String(val).replace(/"/g,'&quot;')}" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;"></div>`)(e):e).join('')}
            <div style="grid-column:1/-1"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Description / Specifications</label><textarea id="it-desc" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;resize:vertical;min-height:60px;">${it.description||''}</textarea></div>
            <div style="grid-column:1/-1"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:6px;">Product Image</label>
                <div style="display:flex;align-items:center;gap:14px;">
                    <div id="it-img-preview">${imgPreview}</div>
                    <div>
                        <label style="cursor:pointer;background:#D6F0E0;border:1px solid #2E7D32;color:#1A4325;padding:8px 14px;border-radius:7px;font-size:13px;font-weight:700;display:inline-block;">
                            ${icon('n')} Upload Image
                            <input type="file" accept="image/*" onchange="handleItemImage(this)" style="display:none;">
                        </label>
                        <input type="hidden" id="it-img" value="${it.imgBase64||''}">
                        ${it.imgBase64?`<button onclick="document.getElementById('it-img').value='';document.getElementById('it-img-preview').innerHTML='<div style=\\'width:120px;height:100px;border:2px dashed #ddd;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;\\'>${icon('p')}</div>';" style="margin-top:8px;display:block;background:none;border:1px solid #f44336;color:#f44336;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:12px;">${icon('x')} Remove</button>`:''}
                    </div>
                </div>
            </div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">Cancel</button>
            <button onclick="saveItem('${id||''}')" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">Save Item</button>
            <button onclick="showAIAssistant('inventory')" style="background:#9c27b0;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('a')} AI</button>
        </div>
    </div>`);
}

function handleItemImage(input){
    if(!input.files[0])return;
    const reader=new FileReader();
    reader.onload=e=>{
        const img=new Image();
        img.onload=()=>{
            const canvas=document.createElement('canvas');
            const size=400,scale=Math.min(size/img.width,size/img.height);
            const w=Math.round(img.width*scale),h=Math.round(img.height*scale);
            const dx=(size-w)/2,dy=(size-h)/2;
            canvas.width=size;canvas.height=size;
            canvas.getContext('2d').drawImage(img,0,0,img.width,img.height,dx,dy,w,h);
            const small=canvas.toDataURL('image/png');
            document.getElementById('it-img').value=small;
            document.getElementById('it-img-preview').innerHTML=`<img src="${small}" style="width:120px;height:100px;object-fit:cover;border-radius:6px;display:block;margin-bottom:6px;">`;
        };
        img.src=e.target.result;
    };
    reader.readAsDataURL(input.files[0]);
}

function saveItem(id){
    const name=document.getElementById('it-name').value.trim();if(!name){alert(__('Item name required'));return;}
    const g=x=>document.getElementById(x)?.value;
    const _cn=document.getElementById('it-cat-new')?.value?.trim();const rec={id:id||Date.now().toString(),sku:g('it-sku'),name,category:_cn||(g('it-category')==='__add__'?'':g('it-category')),unit:g('it-unit')||'pcs',costPrice:parseFloat(g('it-cost'))||0,salePrice:parseFloat(g('it-sale'))||0,currentStock:parseFloat(g('it-current'))||0,minStock:parseFloat(g('it-min'))||0,location:g('it-location'),supplier:g('it-supplier'),description:g('it-desc'),imgBase64:g('it-img')||'',created:id?(db.inventory.find(x=>x.id===id)?.created||_isoToday()):_isoToday()};
    if(!db.inventory)db.inventory=[];
    if(id){const i=db.inventory.findIndex(x=>x.id===id);if(i>=0)db.inventory[i]=rec;}else db.inventory.push(rec);
    saveDB('inventory');closeModalShell();renderInvTab();updateInvTopActions();_refreshView();
}

// ── Inventory Picker (used in Invoice & Quotation modals) ──────────────
function openInventoryPicker(mode){
    const items=db.inventory||[];
    if(!items.length){alert(__('No inventory items found. Please add items in Inventory first.'));return;}
    const cards=items.map(it=>{
        const thumb=it.imgBase64
            ?`<img src="${it.imgBase64}" style="width:100%;height:80px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;">`
            :`<div style="width:100%;height:80px;border:1.5px dashed #ddd;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
        return `<div onclick="pickInventoryItem('${it.id}','${mode}')" style="cursor:pointer;border:1.5px solid #e0e0e0;border-radius:10px;padding:12px;background:white;transition:.15s;" onmouseover="this.style.borderColor='#2E7D32';this.style.background='#f0faf4'" onmouseout="this.style.borderColor='#e0e0e0';this.style.background='white'">
            ${thumb}
            <div style="font-size:12px;font-weight:700;color:#1A4325;margin-bottom:2px;">${it.name}</div>
            ${it.sku?`<div style="font-size:10px;color:#888;margin-bottom:3px;">SKU: ${it.sku}</div>`:''}
            <div style="font-size:13px;font-weight:700;color:#2E7D32;">EGP ${(it.salePrice||0).toLocaleString()}</div>
            <div style="font-size:10px;color:#888;margin-top:2px;">Stock: ${it.currentStock||0} ${it.unit||'pcs'}</div>
        </div>`;
    }).join('');
    const overlay=document.createElement('div');
    overlay.id='inv-picker-overlay';
    overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;';
    overlay.innerHTML=`<div style="background:white;border-radius:14px;padding:24px;max-width:780px;width:100%;max-height:85vh;overflow-y:auto;box-shadow:0 24px 64px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="color:#1A4325;font-size:16px;">${icon('p')} Select Product from Inventory</h3>
            <button onclick="document.getElementById('inv-picker-overlay').remove()" style="background:none;border:none;font-size:24px;cursor:pointer;color:#aaa;line-height:1;">×</button>
        </div>
        <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input type="text" placeholder="Search products…" oninput="filterPickerItems(this.value,'${mode}')" style="width:100%;border:1.5px solid #ddd;padding:9px 12px 9px 34px;border-radius:7px;font-size:14px;outline:none;margin-bottom:16px;box-sizing:border-box;"></div>
        <div id="picker-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:12px;">${cards}</div>
    </div>`;
    overlay.addEventListener('mousedown',e=>{if(e.target===overlay)overlay.remove();});
    document.body.appendChild(overlay);
}

function filterPickerItems(q,mode){
    const items=(db.inventory||[]).filter(it=>(it.name+(it.sku||'')+(it.category||'')).toLowerCase().includes(q.toLowerCase()));
    document.getElementById('picker-grid').innerHTML=items.map(it=>{
        const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:100%;height:80px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;">`:
            `<div style="width:100%;height:80px;border:1.5px dashed #ddd;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
        return `<div onclick="pickInventoryItem('${it.id}','${mode}')" style="cursor:pointer;border:1.5px solid #e0e0e0;border-radius:10px;padding:12px;background:white;transition:.15s;" onmouseover="this.style.borderColor='#2E7D32';this.style.background='#f0faf4'" onmouseout="this.style.borderColor='#e0e0e0';this.style.background='white'">
            ${thumb}
            <div style="font-size:12px;font-weight:700;color:#1A4325;margin-bottom:2px;">${it.name}</div>
            ${it.sku?`<div style="font-size:10px;color:#888;margin-bottom:3px;">SKU: ${it.sku}</div>`:''}
            <div style="font-size:13px;font-weight:700;color:#2E7D32;">EGP ${(it.salePrice||0).toLocaleString()}</div>
            <div style="font-size:10px;color:#888;margin-top:2px;">Stock: ${it.currentStock||0} ${it.unit||'pcs'}</div>
        </div>`;
    }).join('')||'<p style="color:#aaa;text-align:center;padding:20px;">No items found</p>';
}

function pickInventoryItem(id,mode){
    const it=db.inventory.find(x=>x.id===id);
    if(!it)return;
    document.getElementById('inv-picker-overlay')?.remove();
    if(mode==='invoice'){
        document.querySelector('#inv-items tbody').insertAdjacentHTML('beforeend',invRowHTML(it.name||'',1,it.salePrice||0));
        invCalc();
    }else if(mode==='quotation'){
        const specText=[
            it.description||'',
            it.category?`Category: ${it.category}`:'',
            it.unit?`Unit: ${it.unit}`:''
        ].filter(Boolean).join('\n');
        document.querySelector('#q-items tbody').insertAdjacentHTML('beforeend',qRowHTML({
            desc:it.name||'',
            spec:specText,
            imgBase64:it.imgBase64||'',
            qty:1,
            price:it.salePrice||0
        }));
        qCalc();
    }
}
function deleteItem(id){db.inventory=db.inventory.filter(x=>x.id!==id);saveDB('inventory');renderInvTab();_refreshView();}
function duplicateItem(id){const orig=db.inventory.find(x=>x.id===id);if(!orig)return;const copy=JSON.parse(JSON.stringify(orig));copy.id=Date.now().toString();openItemModal(null,copy);}

function openMovementModal(itemId,preType){
    const items=(db.inventory||[]).map(i=>`<option value="${i.id}" ${i.id===itemId?'selected':''}>${i.sku?i.sku+' — ':''} ${i.name} (Stock: ${i.currentStock||0})</option>`).join('');
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:500px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">Record Stock Movement</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:flex;flex-direction:column;gap:14px;">
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Item *</label><select id="mov-item" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;">${items||'<option>No items — add items first</option>'}</select></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Type *</label><select id="mov-type" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="in" ${preType==='in'?'selected':''}>Stock In (Receive)</option><option value="out" ${preType==='out'?'selected':''}>Stock Out (Issue)</option><option value="adjustment">Adjustment</option></select></div>
                <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Quantity *</label><input id="mov-qty" type="number" min="1" value="1" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Date</label><input id="mov-date" type="date" value="${_isoToday()}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
                <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Reference No.</label><input id="mov-ref" type="text" placeholder="PO/Invoice no." style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            </div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Reason</label><input id="mov-reason" type="text" placeholder="Purchase / Sale / Damage / Return…" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Notes</label><input id="mov-notes" type="text" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:22px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">Cancel</button>
            <button onclick="saveMovement()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">Record Movement</button>
        </div>
    </div>`);
}
function saveMovement(){
    const itemId=document.getElementById('mov-item').value;
    const type=document.getElementById('mov-type').value;
    const qty=parseFloat(document.getElementById('mov-qty').value)||0;
    if(!itemId||!qty){alert(__('Please select an item and enter quantity'));return;}
    const item=db.inventory.find(x=>x.id===itemId);
    if(!item){alert(__('Item not found'));return;}
    // Update stock
    if(type==='in')         item.currentStock=(item.currentStock||0)+qty;
    else if(type==='out')   item.currentStock=Math.max(0,(item.currentStock||0)-qty);
    else item.currentStock=qty; // adjustment = set to
    const mov={id:Date.now().toString(),itemId,itemName:item.name,itemSku:item.sku,type,quantity:qty,date:document.getElementById('mov-date').value,reference:document.getElementById('mov-ref').value,reason:document.getElementById('mov-reason').value,notes:document.getElementById('mov-notes').value,user:DbClient.getCurrentUser()?.name||'System',stockAfter:item.currentStock,created:new Date().toISOString()};
    if(!db.inventory_movements)db.inventory_movements=[];
    db.inventory_movements.push(mov);
    saveDB('inventory'); saveDB('inventory_movements');
    closeModalShell(); renderInvTab(); updateInvTopActions(); _refreshView();
}
function exportInvCSV(){const rows=[['SKU','Name','Category','Unit','Current Stock','Min Stock','Cost Price','Sale Price','Location','Supplier'],...(db.inventory||[]).map(i=>[i.sku||'',i.name,i.category||'',i.unit||'pcs',i.currentStock||0,i.minStock||0,i.costPrice||0,i.salePrice||0,i.location||'',i.supplier||''])];const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_inventory_${_isoToday()}.csv`;a.click();}

// ═══════════════════════════════════════════
// REPORTS
// ═══════════════════════════════════════════
function renderReports(container){
    const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const byMonth=new Array(12).fill(0);
    db.invoices.forEach(inv=>{const p=(inv.date||'').split('-');if(p.length===3)byMonth[parseInt(p[1])-1]+=parseFloat(inv.total)||0;});
    const ts=db.invoices.reduce((s,i)=>s+(parseFloat(i.total)||0),0),tr=db.receipts.reduce((s,r)=>s+(parseFloat(r.amount)||0),0)+db.invoices.reduce((s,i)=>s+(parseFloat(i._paid)||0),0);
    container.innerHTML=`<h1 style="margin-bottom:20px;">Reports & Analytics</h1>
        <div class="stats-grid" style="margin-bottom:22px;">
            <div class="stat-card"><h3>Total Revenue</h3><p>EGP ${ts.toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#1565C0;"><h3>Collected</h3><p>EGP ${tr.toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#c62828;"><h3>Outstanding</h3><p>EGP ${(ts-tr).toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#ffa000;"><h3>Avg Invoice</h3><p>EGP ${db.invoices.length?Math.round(ts/db.invoices.length).toLocaleString():0}</p></div>
        </div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;">
            <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);"><h3 style="margin-bottom:14px;">Monthly Sales (EGP)</h3><canvas id="salesChart" height="100"></canvas></div>
            <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);"><h3 style="margin-bottom:14px;">Document Types</h3><canvas id="typeChart" height="200"></canvas></div>
        </div>
        <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;margin-top:20px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
            <h3 style="margin-bottom:14px;">Top Customers by Revenue</h3>
            <table class="data-table"><thead><tr><th>Customer</th><th>Invoices</th><th>Total Revenue</th></tr></thead>
            <tbody>${getTopCustomers().map(c=>`<tr><td>${c.name}</td><td>${c.count}</td><td>${c.total.toLocaleString()} EGP</td></tr>`).join('')||'<tr><td colspan="3" style="text-align:center;padding:20px;color:#aaa;">No data</td></tr>'}</tbody></table>
        </div>`;
    new Chart(document.getElementById('salesChart'),{type:'bar',data:{labels:months,datasets:[{label:'Sales EGP',data:byMonth,backgroundColor:'#2E7D32',borderRadius:4}]},options:{plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
    new Chart(document.getElementById('typeChart'),{type:'pie',data:{labels:['Invoices','Receipts','Quotations','Leads'],datasets:[{data:[db.invoices.length||0,db.receipts.length||0,db.quotations.length||0,(db.leads||[]).length||0],backgroundColor:['#1A4325','#4CAF50','#ffa000','#1565C0'],borderWidth:0}]},options:{plugins:{legend:{position:'bottom'}}}});
}
function getTopCustomers(){const m={};db.invoices.forEach(inv=>{if(!inv.client)return;if(!m[inv.client])m[inv.client]={name:inv.client,count:0,total:0};m[inv.client].count++;m[inv.client].total+=parseFloat(inv.total)||0;});return Object.values(m).sort((a,b)=>b.total-a.total).slice(0,10);}

// ═══════════════════════════════════════════
// AUTHORIZATION & USER MANAGEMENT
// ═══════════════════════════════════════════
let pinBuffer='';
async function renderAuth(container){
    container.innerHTML=`<div style="display:flex;align-items:center;gap:10px;margin-bottom:22px;"><h1>${icon('l')} Admin Panel</h1><div id="auth-server-badge"></div></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;">
      <!-- PIN Panel -->
      <div style="background:var(--card-bg,white);border-radius:10px;padding:28px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
        <div style="text-align:center;margin-bottom:18px;"><div style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">System Access</div>
        <div style="display:inline-flex;align-items:center;gap:6px;background:${authUnlocked?'#e8f5e9':'#ffebee'};color:${authUnlocked?'#2E7D32':'#c62828'};padding:6px 16px;border-radius:20px;font-weight:700;font-size:13px;"><span style="width:8px;height:8px;border-radius:50%;background:${authUnlocked?'#2E7D32':'#c62828'};display:inline-block;"></span>${authUnlocked?'UNLOCKED':'LOCKED'}</div></div>
        <div style="text-align:center;margin-bottom:12px;"><span style="font-size:11px;color:#666;background:#f5f5f5;padding:3px 8px;border-radius:4px;">Default PIN: 1234</span></div>
        <div id="pin-dots" style="display:flex;justify-content:center;gap:14px;margin:18px 0;">${[0,1,2,3].map(i=>`<div id="pin-dot-${i}" style="width:16px;height:16px;border-radius:50%;border:2px solid #ccc;background:white;transition:.15s;"></div>`).join('')}</div>
        <div id="pin-msg" style="text-align:center;font-size:13px;min-height:18px;margin-bottom:12px;"></div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:210px;margin:0 auto;">${[1,2,3,4,5,6,7,8,9,'','0','⌫'].map(d=>`<button onclick="pinPress('${d}')" style="background:${d===''?'transparent':'#f5f5f5'};border:${d===''?'none':'1px solid #e0e0e0'};border-radius:8px;padding:14px;font-size:18px;font-weight:600;cursor:${d===''?'default':'pointer'};color:#333;transition:.15s;" ${d===''?'disabled':''}>${d}</button>`).join('')}</div>
        <div style="display:flex;gap:10px;margin-top:18px;justify-content:center;">
          <button onclick="pinSubmit()" style="background:#1A4325;color:white;border:none;padding:10px 28px;border-radius:7px;cursor:pointer;font-weight:700;font-size:14px;">Unlock</button>
          ${authUnlocked?`<button onclick="pinLock()" style="background:#c62828;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-weight:600;font-size:14px;">Lock</button>`:''}
        </div>
      </div>
      <!-- Data + PIN change -->
      <div style="display:flex;flex-direction:column;gap:16px;">
        <div style="background:var(--card-bg,white);border-radius:10px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
          <h3 style="margin-bottom:14px;font-size:15px;">Data Management</h3>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button onclick="exportAllData()" style="background:#1A4325;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">Export All Data (JSON)</button>
            <label><div style="background:#1A4325;color:white;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">Import Data (JSON)<input type="file" accept=".json" onchange="importData(event)" style="display:none;"></div></label>
            <button onclick="clearAllData()" style="background:#c62828;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">Clear All Data</button>
          </div>
        </div>
        ${authUnlocked?`
        <div style="background:var(--card-bg,white);border-radius:10px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
          <h3 style="margin-bottom:14px;font-size:15px;">Change PIN</h3>
          ${pinField('cp-current','Current PIN')}${pinField('cp-new','New PIN (4 digits)')}${pinField('cp-confirm','Confirm New PIN')}
          <button onclick="changePin()" style="background:#1A4325;color:white;border:none;padding:10px 22px;border-radius:7px;cursor:pointer;font-weight:700;font-size:13px;margin-top:8px;">Update PIN</button>
          <div id="cp-msg" style="font-size:12px;margin-top:8px;min-height:16px;"></div>
        </div>`:`<div style="background:var(--card-bg,white);border-radius:10px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.07);opacity:.5;"><h3 style="font-size:15px;">Change PIN</h3><p style="font-size:13px;color:#aaa;margin-top:8px;">Unlock to change PIN.</p></div>`}
      </div>
    </div>

    <!-- USER MANAGEMENT -->
    <div style="background:var(--card-bg,white);padding:24px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="font-size:15px;">User Management</h3>
            ${authUnlocked?`<button class="btn-primary" onclick="openUserModal()" style="font-size:13px;padding:8px 16px;">+ Add User</button>`:'<span style="font-size:12px;color:#aaa;">Unlock to manage users</span>'}
        </div>
        <div id="users-list-area"><div style="text-align:center;padding:20px;color:#aaa;">Loading users…</div></div>
    </div>

    <!-- DB SUMMARY -->
    <div style="background:var(--card-bg,white);padding:22px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
      <h3 style="margin-bottom:14px;font-size:15px;">Database Summary <span style="font-size:11px;background:${DbClient.IS_SERVER?'#e8f5e9':'#fff8e1'};color:${DbClient.IS_SERVER?'#2E7D32':'#e65100'};padding:2px 8px;border-radius:10px;margin-left:8px;">${DbClient.IS_SERVER?'Server Mode — db.json (shared)':'Local Mode — localStorage only'}</span></h3>
      <table class="data-table"><thead><tr><th>Collection</th><th>Records</th><th>Storage</th></tr></thead>
      <tbody>${['invoices','receipts','quotations','customers','leads','inventory','inventory_movements','suppliers','purchase_invoices','purchase_orders'].map(k=>`<tr><td>${k.charAt(0).toUpperCase()+k.slice(1).replace('_',' ')}</td><td>${(db[k]||[]).length}</td><td>${(JSON.stringify(db[k]||[]).length/1024).toFixed(2)} KB</td></tr>`).join('')}</tbody></table>
    </div>

    <!-- TODAY'S ACTIVITIES -->
    <div style="background:var(--card-bg,white);padding:22px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
      <h3 style="margin-bottom:14px;font-size:15px;">${icon('y')} Today's Activities</h3>
      <div id="today-activities" style="max-height:300px;overflow-y:auto;">
        <div style="text-align:center;padding:20px;color:#aaa;font-size:13px;">Loading today's activities...</div>
      </div>
    </div>`;

    // Show server badge
    const badge = document.getElementById('auth-server-badge');
    if(badge) badge.innerHTML = DbClient.IS_SERVER ? '<span style="background:#e8f5e9;color:#2E7D32;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:600;">🟢 Server Connected</span>' : '<span style="background:#fff8e1;color:#e65100;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:600;">🟡 Local Mode</span>';

    // Load users
    loadUsersTable();
    // Load today's activities
    loadTodayActivities();
}

function loadTodayActivities(){
    const el=document.getElementById('today-activities');if(!el)return;
    
    const today = _isoToday();
    const activities = db.activities || [];
    const todayActivities = activities.filter(a => a.date && a.date.startsWith(today));
    
    if(todayActivities.length === 0){
        el.innerHTML = '<div style="text-align:center;padding:20px;color:#aaa;font-size:13px;">No activities recorded for today.</div>';
        return;
    }
    
    const activityIcons = {
        invoice: `${icon('f')}`,
        receipt: `${icon('d')}`, 
        quotation: '📜',
        customer: `${icon('v')}`,
        supplier: `${icon('z')}`,
        inventory: `${icon('p')}`,
        user: `${icon('u')}`,
        login: `${icon('l')}`
    };
    
    el.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px;">
            ${todayActivities.map(activity => `
                <div style="display:flex;align-items:center;gap:10px;padding:10px;background:#f8f9fa;border-radius:6px;border-left:3px solid #1A4325;">
                    <div style="font-size:18px;flex-shrink:0;">${activityIcons[activity.type] || `${icon('c')}`}</div>
                    <div style="flex:1;">
                        <div style="font-weight:600;font-size:13px;color:#333;">${activity.description || 'No description'}</div>
                        <div style="font-size:11px;color:#666;">${activity.time || activity.date || ''}</div>
                    </div>
                    <div style="font-size:11px;color:#888;background:#e9ecef;padding:2px 6px;border-radius:3px;text-transform:uppercase;">${activity.type || 'general'}</div>
                </div>
            `).join('')}
        </div>
    `;
}

async function loadUsersTable(){
    const el=document.getElementById('users-list-area');if(!el)return;
    if(!DbClient.IS_SERVER){el.innerHTML='<p style="color:#aaa;font-size:13px;text-align:center;padding:20px;">User management requires server mode (node server.js)</p>';return;}
    const users=await DbClient.getUsers();
    if(!users.length){el.innerHTML='<p style="color:#aaa;font-size:13px;text-align:center;padding:20px;">No users found.</p>';return;}
    const roleColor={admin:'#1A4325',manager:'#1565C0',user:'#888'};
    el.innerHTML=`<table class="data-table"><thead><tr><th>#</th><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Last Login</th><th>Created</th>${authUnlocked?'<th>Actions</th>':''}</tr></thead><tbody>
        ${users.map((u,i)=>`<tr>
            <td>${i+1}</td>
            <td><strong>${u.name||u.username}</strong></td>
            <td style="font-family:monospace;font-size:12px;">${u.username}</td>
            <td><span style="background:${roleColor[u.role]||'#888'}22;color:${roleColor[u.role]||'#888'};padding:2px 10px;border-radius:10px;font-size:11px;font-weight:700;text-transform:uppercase;">${u.role||'user'}</span></td>
            <td><span style="color:${u.active!==false?'#2E7D32':'#c62828'};font-weight:600;">${u.active!==false?'Active':'Disabled'}</span></td>
            <td style="font-size:12px;color:#888;">${u.lastLogin||'Never'}</td>
            <td style="font-size:12px;color:#888;">${u.created||'—'}</td>
            ${authUnlocked?`<td style="white-space:nowrap;display:flex;gap:5px;"><button style="background:#1565C0;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openUserModal('${u.id}','${u.username}','${u.name||''}','${u.role||'user'}','${u.active!==false}')">Edit</button>${u.id!=='1'?`<button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="doDeleteUser('${u.id}')">Del</button>`:''}</td>`:''}</tr>`).join('')}
    </tbody></table>`;
}

function openUserModal(id,username,name,role,active){
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:460px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">${id?'Edit User':'New User'}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:flex;flex-direction:column;gap:14px;">
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Full Name</label><input id="u-name" type="text" value="${name||''}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Username *</label><input id="u-username" type="text" value="${username||''}" ${id==='1'?'readonly style="background:#f5f5f5;"':''} style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${id?'New Password (leave blank to keep)':'Password *'}</label><div style="position:relative;"><input id="u-password" type="password" placeholder="${id?'••••••• (unchanged)':'Enter password'}" style="width:100%;border:1.5px solid #ddd;padding:9px 38px 9px 10px;border-radius:7px;font-size:14px;outline:none;"><button type="button" onclick="const el=document.getElementById('u-password');el.type=el.type==='password'?'text':'password'" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:#aaa;font-size:15px;">👁</button></div></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Role</label><select id="u-role" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="admin" ${role==='admin'?'selected':''}>Admin (full access)</option><option value="manager" ${role==='manager'?'selected':''}>Manager</option><option value="user" ${(!role||role==='user')?'selected':''}>User (read/create)</option></select></div>
            ${id?`<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Status</label><select id="u-active" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="true" ${active!=='false'?'selected':''}>Active</option><option value="false" ${active==='false'?'selected':''}>Disabled</option></select></div>`:''}
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">Cancel</button>
            <button onclick="saveUser('${id||''}')" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${id?'Update':'Create User'}</button>
        </div>
    </div>`);
}
async function saveUser(id){
    const uname=document.getElementById('u-username').value.trim();
    if(!uname){alert(__('Username required'));return;}
    const pwd=document.getElementById('u-password').value;
    if(!id&&!pwd){alert(__('Password required for new user'));return;}
    const payload={username:uname,name:document.getElementById('u-name').value,role:document.getElementById('u-role').value};
    if(pwd) payload.password=pwd;
    if(id&&document.getElementById('u-active')) payload.active=document.getElementById('u-active').value==='true';
    const result=id?await DbClient.updateUser(id,payload):await DbClient.createUser(payload);
    if(result.ok){
        logActivity('user', id ? `${__('Updated user: ')}${uname}` : `${__('Created new user: ')}${uname}`);
        closeModalShell();loadUsersTable();
    }else{alert(__('Error: ')+(result.error||__('Unknown')));}
}
async function doDeleteUser(id){
    const r=await DbClient.deleteUser(id);
    if(r.ok){
        logActivity('user', `${__('Deleted user with ID: ')}${id}`);
        loadUsersTable();
    }else alert(__('Error: ')+(r.error||__('Unknown')));
}

function pinField(id,lbl){return `<div style="margin-bottom:10px;"><label style="font-size:12px;color:#888;display:block;margin-bottom:4px;">${lbl}</label><div style="position:relative;"><input id="${id}" type="password" maxlength="4" inputmode="numeric" style="width:100%;border:1.5px solid #ddd;border-radius:6px;padding:9px 38px 9px 12px;font-size:18px;letter-spacing:8px;outline:none;font-family:inherit;"><button type="button" onmousedown="togglePinVis('${id}')" onmouseup="togglePinVis('${id}')" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;font-size:16px;color:#aaa;">👁</button></div></div>`;}
function togglePinVis(id){const el=document.getElementById(id);if(el)el.type=el.type==='password'?'text':'password';}
function pinPress(d){if(d==='⌫')pinBuffer=pinBuffer.slice(0,-1);else if(d!==''&&pinBuffer.length<4)pinBuffer+=String(d);updatePinDots();}
function updatePinDots(){for(let i=0;i<4;i++){const dot=document.getElementById('pin-dot-'+i);if(dot){dot.style.background=i<pinBuffer.length?'#1A4325':'white';dot.style.borderColor=i<pinBuffer.length?'#1A4325':'#ccc';}}if(pinBuffer.length===4)setTimeout(pinSubmit,120);}
function pinSubmit(){const msg=document.getElementById('pin-msg');if(pinBuffer===getPin()){authUnlocked=true;if(msg){msg.style.color='#2E7D32';msg.textContent=__('Access granted.');}pinBuffer='';setTimeout(()=>renderAuth(document.getElementById('view-container')),600);}else{if(msg){msg.style.color='#c62828';msg.textContent=__('Incorrect PIN. Try again.');}pinBuffer='';updatePinDots();const dots=document.querySelectorAll('[id^=pin-dot-]');dots.forEach(d=>{d.style.background='#c62828';d.style.borderColor='#c62828';});setTimeout(()=>{dots.forEach(d=>{d.style.background='white';d.style.borderColor='#ccc';});},600);}}
function pinLock(){authUnlocked=false;pinBuffer='';renderAuth(document.getElementById('view-container'));}
function changePin(){const cur=document.getElementById('cp-current').value,nw=document.getElementById('cp-new').value,conf=document.getElementById('cp-confirm').value,msg=document.getElementById('cp-msg');if(cur!==getPin()){msg.style.color='#c62828';msg.textContent=__('Current PIN is incorrect.');return;}if(!/^\d{4}$/.test(nw)){msg.style.color='#c62828';msg.textContent=__('New PIN must be exactly 4 digits.');return;}if(nw!==conf){msg.style.color='#c62828';msg.textContent=__('PIN confirmation does not match.');return;}setPin(nw);msg.style.color='#2E7D32';msg.textContent=__('PIN changed successfully.');document.getElementById('cp-current').value='';document.getElementById('cp-new').value='';document.getElementById('cp-confirm').value='';}
function exportAllData(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:'application/json'}));a.download=`optech_backup_${_isoToday()}.json`;a.click();}
function importData(e){const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=ev=>{try{const d=JSON.parse(ev.target.result);['invoices','receipts','quotations','customers','leads','inventory','inventory_movements','suppliers','purchase_invoices','purchase_orders'].forEach(k=>{if(d[k]){db[k]=d[k];saveDB(k);}});alert(__('Imported successfully!'));showSection('auth');}catch{alert(__('Invalid JSON file.'));}};r.readAsText(f);}
function clearAllData(){['invoices','receipts','quotations','customers','leads','inventory','inventory_movements','suppliers','purchase_invoices','purchase_orders'].forEach(k=>{db[k]=[];_lsr('optech_'+k);DbClient.saveCollection(k,[]);});showSection('dashboard');}

// ═══════════════════════════════════════════
// SHARED UTILS
// ═══════════════════════════════════════════
function deleteRecord(collection,id){
    console.log('deleteRecord called with collection:', collection, 'id:', id);
    try {
        db[collection]=db[collection].filter(r=>r.id!==id);
        saveDB(collection);
        logActivity('delete', `Deleted record from ${collection}`);
        _refreshView();
        console.log('Record deleted successfully');
    } catch (error) {
        console.error('Error deleting record:', error);
        alert(__('Error deleting record: ') + error.message);
    }
}

function autoRegisterCustomer(client, phone, email){
    if(!client || client === 'Unknown') return;
    if(!db.customers) db.customers = [];
    const exists = db.customers.find(c =>
        c.name.trim().toLowerCase() === client.trim().toLowerCase() ||
        (phone && c.phone && c.phone === phone)
    );
    if(exists){
        // Update existing if we have new data
        if(phone && !exists.phone)  { exists.phone = phone; }
        if(email && !exists.email)  { exists.email = email; }
        saveDB('customers');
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
    saveDB('customers');
}
function exportData(){exportAllData();}

function logActivity(type, description){
    const now = new Date();
    const activity = {
        id: Date.now().toString(),
        type: type,
        description: description,
        date: _isoDate(now),
        time: now.toTimeString().slice(0,5),
        user: DbClient.getCurrentUser()?.username || 'unknown'
    };
    
    if(!db.activities) db.activities = [];
    db.activities.unshift(activity); // Add to beginning
    
    // Keep only last 100 activities to prevent bloat
    if(db.activities.length > 100) {
        db.activities = db.activities.slice(0, 100);
    }
    
    saveDB('activities');
}

// ═══════════════════════════════════════════
// TOAST NOTIFICATIONS
// ═══════════════════════════════════════════
function toast(msg, type) {
    const el = document.createElement('div');
    el.textContent = msg;
    const bg = type === 'error' ? '#c62828' : type === 'warn' ? '#e65100' : '#1A4325';
    Object.assign(el.style, {
        position: 'fixed', bottom: '24px', right: '24px', zIndex: '99999',
        background: bg, color: 'white', padding: '12px 24px', borderRadius: '8px',
        fontSize: '14px', fontWeight: '600', boxShadow: '0 4px 16px rgba(0,0,0,.25)',
        maxWidth: '360px', transition: 'opacity .3s', opacity: '1'
    });
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, 3000);
}

// ═══════════════════════════════════════════
// ██  AI ASSISTANT
// ═══════════════════════════════════════════
let _aiOverlay = null;

function showAIAssistant(mode) {
    const labels = { invoice: 'Invoice', quotation: 'Quotation', inventory: 'Inventory Item' };
    const placeholders = {
        invoice: 'Describe the invoice, e.g.: "Create invoice for Ahmed Saad, 1x Interactive Display 75" at 79000 EGP, phone +20 101 003 0733"',
        quotation: 'Describe the quotation, e.g.: "Quotation for Mohamed Ali, 2x Projector Epson at 15000 EGP each, valid 14 days"',
        inventory: 'Describe the item, e.g.: "New item: Dell Laptop Latitude 5540, SKU LT-001, 10 in stock, cost 15000, sell 18500"'
    };
    const systemPrompts = {
        invoice: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: client (string), phone (string), items (array of {desc, qty, price}), _terms (array of strings). Do not include markdown code blocks.',
        quotation: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: client (string), phone (string), email (string), items (array of {desc, spec, qty, price}), _terms (array of strings). Do not include markdown code blocks.',
        inventory: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: name (string), sku (string), category (string), unit (string), costPrice (number), salePrice (number), currentStock (number), minStock (number), location (string), supplier (string), description (string). Do not include markdown code blocks.'
    };

    if (_aiOverlay) { _aiOverlay.remove(); _aiOverlay = null; }
    const overlay = document.createElement('div');
    overlay.id = 'ai-assistant-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:10003;display:flex;align-items:center;justify-content:center;padding:20px;';
    overlay.innerHTML = `<div style="background:white;border-radius:14px;padding:24px;max-width:540px;width:100%;box-shadow:0 24px 64px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="color:#1A4325;font-size:16px;display:flex;align-items:center;gap:8px;">${icon('a')} AI Assistant — ${labels[mode]||'Form'}</h3>
            <button onclick="closeAIAssistant()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;line-height:1;">×</button>
        </div>
        <p style="font-size:12px;color:#888;margin-bottom:10px;">Describe the data you want to enter in natural language. The AI will fill in the form.</p>
        <textarea id="ai-prompt" placeholder="${placeholders[mode]||'Describe what you want to create...'}" style="width:100%;border:1.5px solid #ddd;padding:10px;border-radius:8px;font-size:13px;font-family:inherit;resize:vertical;min-height:80px;outline:none;box-sizing:border-box;"></textarea>
        <div id="ai-result-area" style="margin-top:10px;display:none;"></div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px;">
            <button onclick="closeAIAssistant()" style="background:white;border:1.5px solid #ddd;padding:9px 18px;border-radius:7px;cursor:pointer;font-size:13px;">Cancel</button>
            <button id="ai-apply-btn" onclick="applyAIResult('${mode}')" style="background:#2E7D32;color:white;border:none;padding:9px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;display:none;">Apply to Form</button>
            <button onclick="runAIAssistant('${mode}')" style="background:#9c27b0;color:white;border:none;padding:9px 22px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">✨ Generate</button>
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
        inventory: 'You are an ERP assistant. Given a natural language description, return ONLY a valid JSON object with fields: name (string), sku (string), category (string), unit (string), costPrice (number), salePrice (number), currentStock (number), minStock (number), location (string), supplier (string), description (string). Do not include markdown code blocks.'
    };

    try {
        const token = typeof DbClient.getToken === 'function' ? DbClient.getToken() : '';
        const resp = await fetch('/api/ai/complete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
            body: JSON.stringify({ prompt, systemMessage: systemPrompts[mode] || '' })
        });
        const data = await resp.json();
        if (data.error) { toast(__('AI Error: ') + data.error, 'error'); if (genBtn) { genBtn.textContent = __('✨ Generate'); genBtn.disabled = false; } return; }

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
    if (genBtn) { genBtn.textContent = __('✨ Generate'); genBtn.disabled = false; }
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
    if (!result || result.mode !== mode || !result.data) { toast(__('No AI result to apply'), 'warn'); return; }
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
    }
    closeAIAssistant();
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ═══════════════════════════════════════════
// BOOT
// ═══════════════════════════════════════════
window.onload = async () => {
    applyDarkMode();
    await initDB();
    showSection('dashboard');
};
