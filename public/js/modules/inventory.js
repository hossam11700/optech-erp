function renderInventory(container){
    db.inventory=db.inventory||[];
    db.inventory_movements=db.inventory_movements||[];
    const lowStockItems=(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0);
    const totalValue=(db.inventory||[]).reduce((s,i)=>s+((i.currentStock||0)*(i.costPrice||0)),0);
    container.innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h1>${icon('p')} ${__('Inventory / المخزون')}</h1>
        <div style="display:flex;gap:8px;" id="inv-top-actions"></div>
    </div>
    <div class="stats-grid" style="margin-bottom:20px;">
        <div class="stat-card"><h3>${icon('package')} ${__('Total Items')}</h3><p>${db.inventory.length}</p></div>
        <div class="stat-card" style="border-right-color:#1565C0;"><h3>${icon('dollar')} ${__('Stock Value')}</h3><p>EGP ${Math.round(totalValue).toLocaleString()}</p></div>
        <div class="stat-card" style="border-right-color:#c62828;"><h3>${icon('warning')} ${__('Low Stock')}</h3><p style="color:${lowStockItems.length?'#c62828':'inherit'}">${lowStockItems.length}</p></div>
        <div class="stat-card" style="border-right-color:#ffa000;"><h3>${icon('refresh')} ${__('Movements')}</h3><p>${db.inventory_movements.length}</p></div>
    </div>
    <!-- Tabs -->
    <div style="display:flex;gap:4px;background:var(--card-bg,white);border-radius:8px;padding:5px;width:fit-content;margin-bottom:18px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <button id="itab-items"    onclick="switchInvTab('items')"     style="${invTabStyle('items'   )}">${__('Items')}</button>
        <button id="itab-movements" onclick="switchInvTab('movements')" style="${invTabStyle('movements')}">${__('Stock Movements')}</button>
        <button id="itab-lowstock"  onclick="switchInvTab('lowstock')"  style="${invTabStyle('lowstock' )}">${icon('w')} ${__('Low Stock ({count})').replace('{count}', lowStockItems.length)}</button>
    </div>
    <div style="margin-bottom:10px;position:relative;">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        <input id="inv-search-top" type="text" placeholder="${__('Search items…')}" oninput="filterInv(this.value)" style="border:1.5px solid #ddd;padding:8px 12px 8px 34px;border-radius:7px;font-size:13px;outline:none;width:260px;box-sizing:border-box;">
    </div>
    <div id="inv-content"></div>`;
    renderInvTab();
    updateInvTopActions();
}
function invTabStyle(t){return invTab===t?`background:#1A4325;color:white;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:600;`:`background:transparent;border:none;padding:9px 20px;border-radius:7px;cursor:pointer;font-size:14px;font-weight:500;color:#6b8073;`;}
function switchInvTab(t){invTab=t;document.querySelectorAll('[id^=itab-]').forEach(b=>{const isActive=b.id==='itab-'+t;b.style.background=isActive?'#1A4325':'transparent';b.style.color=isActive?'white':'#6b8073';b.style.fontWeight=isActive?'600':'500';});renderInvTab();updateInvTopActions();}
function updateInvTopActions(){const el=document.getElementById('inv-top-actions');if(!el)return;if(invTab==='items'){el.innerHTML=`<div style="display:flex;gap:4px;background:var(--card-bg,#f0f4f3);border-radius:6px;padding:3px;"><button onclick="switchInvView('table')" style="${_invViewMode==='table'?'background:#1A4325;color:white;':'background:transparent;color:var(--text-muted,#6b8073);'}border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('c')} ${__('List')}</button><button onclick="switchInvView('cards')" style="${_invViewMode==='cards'?'background:#1A4325;color:white;':'background:transparent;color:var(--text-muted,#6b8073);'}border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:600;">${icon('cards')} ${__('Cards')}</button></div><button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:10px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="exportInvCSV()">${icon('download')} ${__('Export CSV')}</button><button class="btn-primary" onclick="openItemModal()">${__('+ Add Item')}</button>`;}else if(invTab==='movements'){el.innerHTML=`<button class="btn-primary" onclick="openMovementModal()">${__('+ Record Movement')}</button>`;}else{el.innerHTML='';}}
function renderInvTab(){
    const el=document.getElementById('inv-content'); if(!el)return;
    if(invTab==='items')     el.innerHTML=_invViewMode==='cards'?renderItemsCards():renderItemsTable();
    if(invTab==='movements') el.innerHTML=renderMovementsTable();
    if(invTab==='lowstock')  el.innerHTML=renderLowStockTable();
}
let _invCatFilter = '';
let _invViewMode = 'table';
let _invSearchQuery = '';
function filterInvByCategory(cat){ _invCatFilter=cat; renderInvTab(); }
function switchInvView(mode){ _invViewMode=mode; renderInvTab(); updateInvTopActions(); }
function showCategoryAddPicker(cat){
    const candidates=db.inventory.filter(i=>i.category!==cat);
    if(!candidates.length){alert(__('All items already belong to "{cat}"').replace('{cat}', cat));return;}
    const cards=candidates.map(it=>{
        const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:100%;height:70px;object-fit:cover;border-radius:6px;display:block;">`:`<div style="width:100%;height:70px;border:1.5px dashed var(--border-color,#ddd);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:24px;">${icon('p')}</div>`;
        return `<label style="cursor:pointer;border:1.5px solid var(--border-color,#e0e0e0);border-radius:10px;padding:12px;background:var(--card-bg,white);transition:.15s;display:block;" onmouseover="this.style.borderColor='#2E7D32';this.style.background='#f0faf4'" onmouseout="this.style.borderColor='var(--border-color)';this.style.background='var(--card-bg)'">
            <div style="display:flex;align-items:center;gap:10px;">
                <input type="checkbox" class="cat-pick-cb" value="${it.id}" style="width:18px;height:18px;accent-color:#2E7D32;">
                <div style="flex:1;">${thumb}<div style="font-size:12px;font-weight:700;color:#1A4325;margin-top:4px;">${escapeHtml(it.name)}</div>${it.sku?`<div style="font-size:10px;color:#888;">SKU: ${escapeHtml(it.sku)}</div>`:''}<div style="font-size:11px;color:#2E7D32;">EGP ${(it.salePrice||0).toLocaleString()}</div></div>
            </div>
        </label>`;
    }).join('');
    const overlay=document.createElement('div');
    overlay.id='cat-picker-overlay';
    overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;';
    overlay.innerHTML=`<div style="background:var(--card-bg,white);border-radius:14px;padding:24px;max-width:640px;width:100%;max-height:85vh;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-shrink:0;">
            <h3 style="color:#1A4325;font-size:16px;">${__('Add Items to {category}').replace('{category}', escapeHtml(cat))}</h3>
            <button onclick="document.getElementById('cat-picker-overlay').remove()" style="background:none;border:none;font-size:24px;cursor:pointer;color:var(--text-muted,#aaa);line-height:1;">×</button>
        </div>
        <div style="flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;padding:4px;">${cards}</div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-shrink:0;border-top:1px solid #eee;padding-top:14px;">
            <button onclick="document.getElementById('cat-picker-overlay').querySelectorAll('.cat-pick-cb').forEach(c=>c.checked=true)" style="background:transparent;border:1px solid #ddd;padding:8px 16px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Select All')}</button>
            <button onclick="addItemsToCategory('${cat.replace(/'/g,"\\'")}')" style="background:#1A4325;color:white;border:none;padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${__('+ Add Selected')}</button>
        </div>
    </div>`;
    overlay.addEventListener('mousedown',e=>{if(e.target===overlay)overlay.remove();});
    document.body.appendChild(overlay);
}
function addItemsToCategory(cat){
    const ids=[...document.querySelectorAll('#cat-picker-overlay .cat-pick-cb:checked')].map(cb=>cb.value);
    if(!ids.length){alert(__('Select at least one item'));return;}
    ids.forEach(id=>{const it=db.inventory.find(x=>x.id===id);if(it)it.category=cat;});
    saveDB('inventory').then(()=>{
        document.getElementById('cat-picker-overlay')?.remove();
        filterInvByCategory(cat);
        toast(__('Added {n} item(s) to "{cat}"').replace('{n}', ids.length).replace('{cat}', cat));
        logActivity('update', __('{n} item(s) added to category "{cat}"').replace('{n}', ids.length).replace('{cat}', cat));
    }).catch(()=>{alert(__('Error saving'));});
}
function renderItemsTable(){
    if(!db.inventory.length) return `<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:#aaa;">${__('No items yet — click "+ Add Item" to build your inventory')}</div>`;
    const categories=[...new Set((db.inventory||[]).map(i=>i.category).filter(Boolean))];const catStyle=c=>`background:${_invCatFilter===c?'#1A4325':'transparent'};color:${_invCatFilter===c?'white':'#6b8073'};border:1px solid ${_invCatFilter===c?'#1A4325':'#ddd'};padding:5px 14px;border-radius:14px;cursor:pointer;font-size:12px;font-weight:600;transition:.15s;`;
    const catBar=categories.length?`<div style="display:flex;gap:5px;margin-bottom:10px;flex-wrap:wrap;align-items:center;"><button onclick="filterInvByCategory('')" style="${catStyle('')}">${__('All')}</button>${categories.map(c=>`<div style="display:flex;align-items:center;gap:2px;"><button onclick="filterInvByCategory('${c.replace(/'/g,"\\'")}')" style="${catStyle(c)}">${c}</button><button onclick="showCategoryAddPicker('${c.replace(/'/g,"\\'")}')" title="${__('Add items to')} ${c}" style="background:#2E7D32;color:white;border:none;width:20px;height:20px;border-radius:50%;font-size:13px;line-height:1;cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;font-weight:700;">+</button></div>`).join('')}</div>`:'';
    const items=_invCatFilter?db.inventory.filter(i=>i.category===_invCatFilter):db.inventory;
    if(!items.length)return catBar+`<div style="text-align:center;padding:30px;background:var(--card-bg,white);border-radius:8px;color:#aaa;">${__('No items in this category')}</div>`;
    const rows=items.map(it=>{
        const stockColor=(it.currentStock||0)<=(it.minStock||0)&&it.minStock>0?'#c62828':(it.currentStock||0)<=it.minStock*1.5?'#e65100':'#2E7D32';
        const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:44px;height:36px;object-fit:cover;border-radius:4px;display:block;">`:
            `<div style="width:44px;height:36px;border:1px dashed #ddd;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:16px;">${icon('p')}</div>`;
        return `<tr ondblclick="openItemModal('${it.id}')">
            <td>${thumb}</td>
            <td><strong>${esc(it.sku)||'—'}</strong></td>
            <td>${esc(it.name)}<div style="font-size:11px;color:#888;">${esc(it.category||'')}</div></td>
            <td>${it.unit||'pcs'}</td>
            <td style="font-weight:700;color:${stockColor};">${it.currentStock||0}</td>
            <td>${it.minStock||0}</td>
            <td>EGP ${(it.costPrice||0).toLocaleString()}</td>
            <td>EGP ${(it.salePrice||0).toLocaleString()}</td>
            <td>${esc(it.location||'—')}</td>
            <td style="white-space:nowrap;">
                <div style="display:flex;gap:4px;align-items:center;">
                <button style="background:#2E7D32;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','in')">${__('+ In')}</button>
                <button style="background:#e65100;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','out')">${__('− Out')}</button>
                <button style="background:#1565C0;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openItemModal('${it.id}')">${__('Edit')}</button>
                <button style="background:#ff9800;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="duplicateItem('${it.id}')">${__('Dup')}</button>
                <button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="deleteItem('${it.id}')">×</button>
                </div>
            </td>
        </tr>`;
    }).join('');
    return `${catBar}<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>${__('IMG')}</th><th>${__('SKU')}</th><th>${__('Item Name')}</th><th>${__('Unit')}</th><th>${__('In Stock')}</th><th>${__('Min Stock')}</th><th>${__('Cost Price')}</th><th>${__('Sale Price')}</th><th>${__('Location')}</th><th>${__('Actions')}</th></tr></thead><tbody>${rows}</tbody></table></div><div style="position:relative;margin-top:10px;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input id="inv-search" type="text" placeholder="${__('Search items…')}" oninput="filterInv(this.value)" style="border:1.5px solid #ddd;padding:8px 12px 8px 34px;border-radius:7px;font-size:13px;outline:none;width:260px;box-sizing:border-box;" value="${document.getElementById('inv-search-top')?.value||''}"></div>`;
}
function renderItemsCards(){
    if(!db.inventory.length) return `<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:var(--text-muted,#aaa);">${__('No items yet — click "+ Add Item" to build your inventory')}</div>`;
    const categories=[...new Set((db.inventory||[]).map(i=>i.category).filter(Boolean))];const catStyle=c=>`background:${_invCatFilter===c?'#1A4325':'transparent'};color:${_invCatFilter===c?'white':'#6b8073'};border:1px solid ${_invCatFilter===c?'#1A4325':'#ddd'};padding:5px 14px;border-radius:14px;cursor:pointer;font-size:12px;font-weight:600;transition:.15s;`;
    const catBar=categories.length?`<div style="display:flex;gap:5px;margin-bottom:10px;flex-wrap:wrap;align-items:center;"><button onclick="filterInvByCategory('')" style="${catStyle('')}">${__('All')}</button>${categories.map(c=>`<div style="display:flex;align-items:center;gap:2px;"><button onclick="filterInvByCategory('${c.replace(/'/g,"\\'")}')" style="${catStyle(c)}">${c}</button><button onclick="showCategoryAddPicker('${c.replace(/'/g,"\\'")}')" title="${__('Add items to')} ${c}" style="background:#2E7D32;color:white;border:none;width:20px;height:20px;border-radius:50%;font-size:13px;line-height:1;cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;font-weight:700;">+</button></div>`).join('')}</div>`:'';
    const base=_invCatFilter?db.inventory.filter(i=>i.category===_invCatFilter):db.inventory;
    const items=base.filter(it=>_invSearchQuery?(it.name+it.sku+it.category).toLowerCase().includes(_invSearchQuery.toLowerCase()):true);
    if(!items.length)return catBar+`<div style="text-align:center;padding:30px;background:var(--card-bg,white);border-radius:8px;color:var(--text-muted,#aaa);">${__('No items in this category')}</div>`;
    const cards=items.map(it=>{
        const stockColor=(it.currentStock||0)<=(it.minStock||0)&&it.minStock>0?'#c62828':(it.currentStock||0)<=it.minStock*1.5?'#e65100':'#2E7D32';
        const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:100%;height:100px;object-fit:cover;border-radius:8px;display:block;">`:`<div style="width:100%;height:100px;border:1.5px dashed var(--border-color,#ddd);border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:32px;">${icon('p')}</div>`;
        return `<div ondblclick="openItemModal('${it.id}')" style="cursor:pointer;border:1.5px solid var(--border-color,#e0e0e0);border-radius:10px;background:var(--card-bg,white);overflow:hidden;transition:.15s;display:flex;flex-direction:column;" onmouseover="this.style.borderColor='#2E7D32';this.style.boxShadow='0 2px 8px rgba(0,0,0,.08)'" onmouseout="this.style.borderColor='var(--border-color)';this.style.boxShadow='none'">
            <div style="padding:10px;">${thumb}</div>
            <div style="padding:0 10px 8px;">
                <div style="font-size:13px;font-weight:700;color:var(--text-color,#1A4325);margin-bottom:2px;">${escapeHtml(it.name)}</div>
                ${it.sku?`<div style="font-size:11px;color:var(--text-muted,#888);margin-bottom:4px;">${__('SKU:')} ${escapeHtml(it.sku)}</div>`:''}
                <div style="font-size:11px;color:var(--text-muted,#888);margin-bottom:4px;">${esc(it.category||'')} ${it.unit?'· '+esc(it.unit):''}</div>
                <div style="font-size:13px;font-weight:700;color:${stockColor};margin-bottom:4px;">${__('Stock:')} ${it.currentStock||0}</div>
                <div style="font-size:11px;color:var(--text-muted,#555);margin-bottom:2px;">${__('Cost:')} EGP ${(it.costPrice||0).toLocaleString()}</div>
                <div style="font-size:12px;font-weight:600;color:#2E7D32;margin-bottom:4px;">${__('Sale:')} EGP ${(it.salePrice||0).toLocaleString()}</div>
                ${it.location?`<div style="font-size:10px;color:var(--text-muted,#888);">${icon('j')} ${escapeHtml(it.location)}</div>`:''}
            </div>
            <div style="padding:6px 10px 10px;display:flex;gap:4px;flex-wrap:wrap;border-top:1px solid var(--border-color,#f0f0f0);">
                <button style="background:#2E7D32;color:white;border:none;padding:3px 8px;border-radius:7px;cursor:pointer;font-size:10px;" onclick="event.stopPropagation();openMovementModal('${it.id}','in')">${__('+ In')}</button>
                <button style="background:#e65100;color:white;border:none;padding:3px 8px;border-radius:7px;cursor:pointer;font-size:10px;" onclick="event.stopPropagation();openMovementModal('${it.id}','out')">${__('− Out')}</button>
                <button style="background:#1565C0;color:white;border:none;padding:3px 8px;border-radius:7px;cursor:pointer;font-size:10px;" onclick="event.stopPropagation();openItemModal('${it.id}')">${__('Edit')}</button>
                <button style="background:#ff9800;color:white;border:none;padding:3px 8px;border-radius:7px;cursor:pointer;font-size:10px;" onclick="event.stopPropagation();duplicateItem('${it.id}')">${__('Dup')}</button>
                <button style="background:#c62828;color:white;border:none;padding:3px 8px;border-radius:7px;cursor:pointer;font-size:10px;" onclick="event.stopPropagation();deleteItem('${it.id}')">×</button>
            </div>
        </div>`;
    }).join('');
    return catBar+`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;">${cards}</div>`;
}
function filterInv(q){_invSearchQuery=q;const se=document.getElementById('inv-search-top'),se2=document.getElementById('inv-search');if(se)se.value=q;if(se2)se2.value=q;if(_invViewMode==='cards'){renderInvTab();return;}const t=document.querySelector('#inv-content table tbody');if(!t)return;const base=_invCatFilter?db.inventory.filter(i=>i.category===_invCatFilter):db.inventory;const rows=base.filter(it=>(it.name+it.sku+it.category).toLowerCase().includes(q.toLowerCase()));t.innerHTML=rows.map(it=>{const stockColor=(it.currentStock||0)<=(it.minStock||0)&&it.minStock>0?'#c62828':'#2E7D32';return`<tr ondblclick="openItemModal('${it.id}')"><td><strong>${esc(it.sku)||'—'}</strong></td><td>${esc(it.name)}<div style="font-size:11px;color:#888;">${esc(it.category||'')}</div></td><td>${it.unit||'pcs'}</td><td style="font-weight:700;color:${stockColor};">${it.currentStock||0}</td><td>${it.minStock||0}</td><td>EGP ${(it.costPrice||0).toLocaleString()}</td><td>EGP ${(it.salePrice||0).toLocaleString()}</td><td>${esc(it.location||'—')}</td><td style="white-space:nowrap;"><div style="display:flex;gap:4px;align-items:center;"><button style="background:#2E7D32;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','in')">${__('+ In')}</button><button style="background:#e65100;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openMovementModal('${it.id}','out')">${__('− Out')}</button><button style="background:#1565C0;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openItemModal('${it.id}')">${__('Edit')}</button><button style="background:#ff9800;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="duplicateItem('${it.id}')">${__('Dup')}</button><button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="deleteItem('${it.id}')">×</button></div></td></tr>`;}).join('');}
function renderMovementsTable(){
    const mov=db.inventory_movements.slice().reverse();
    if(!mov.length)return`<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:#aaa;">${__('No movements recorded yet')}</div>`;
    return`<div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>${__('Date')}</th><th>${__('Item')}</th><th>${__('Type')}</th><th>${__('Qty')}</th><th>${__('Reference')}</th><th>${__('Reason')}</th><th>${__('Notes')}</th><th>${__('User')}</th></tr></thead><tbody>${mov.map(m=>{const typeStyle=m.type==='in'?'background:#e8f5e9;color:#2E7D32;':m.type==='out'?'background:#ffebee;color:#c62828;':'background:#fff8e1;color:#e65100;';return`<tr><td>${m.date||''}</td><td><strong>${m.itemName||'—'}</strong></td><td><span style="${typeStyle}padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">${m.type==='in'?__('STOCK IN'):m.type==='out'?__('STOCK OUT'):__('ADJUSTMENT')}</span></td><td style="font-weight:700;">${m.type==='out'?'-':'+'} ${m.quantity||0}</td><td>${m.reference||'—'}</td><td>${m.reason||'—'}</td><td>${m.notes||'—'}</td><td>${m.user||'—'}</td></tr>`;}).join('')}</tbody></table></div>`;
}
function renderLowStockTable(){
    const items=(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0).sort((a,b)=>(a.currentStock||0)-(b.currentStock||0));
    if(!items.length)return`<div style="text-align:center;padding:40px;background:var(--card-bg,white);border-radius:8px;color:#2E7D32;font-size:16px;">${icon('t')} ${__('All items are well stocked!')}</div>`;
    return`<div style="background:var(--card-bg,white);border-radius:8px;overflow:hidden;"><div style="padding:14px 18px;background:#ffebee;border-bottom:1px solid #ffcdd2;font-weight:700;color:#c62828;">${icon('w')} ${__('{n} item(s) below minimum stock level').replace('{n}', items.length)}</div><table class="data-table"><thead><tr><th>${__('SKU')}</th><th>${__('Item')}</th><th>${__('Current Stock')}</th><th>${__('Minimum Stock')}</th><th>${__('Shortage')}</th><th>${__('Actions')}</th></tr></thead><tbody>${items.map(it=>`<tr><td>${esc(it.sku)||'—'}</td><td><strong>${esc(it.name)}</strong><div style="font-size:11px;color:#888;">${esc(it.category||'')}</div></td><td style="font-weight:700;color:#c62828;">${it.currentStock||0} ${it.unit||'pcs'}</td><td>${it.minStock} ${it.unit||'pcs'}</td><td style="color:#c62828;font-weight:700;">-${(it.minStock-(it.currentStock||0))}</td><td><button style="background:#2E7D32;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openMovementModal('${it.id}','in')">${__('+ Restock')}</button></td></tr>`).join('')}</tbody></table></div>`;
}

function openItemModal(id, prefill){
    const it=prefill||(id?db.inventory.find(x=>x.id===id):{});
    const imgPreview = it.imgBase64
        ? `<img src="${it.imgBase64}" style="width:120px;height:100px;object-fit:cover;border-radius:6px;display:block;margin-bottom:6px;">`
        : `<div style="width:120px;height:100px;border:2px dashed #ddd;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
    openModalShell(`<div style="background:var(--card-bg,white);border-radius:12px;padding:28px;max-width:600px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:var(--text-color,#1A4325);">${id?__('Edit Item'):__('New Inventory Item')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#aaa);">×</button></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
            ${[['it-sku',__('SKU / Item Code'),'text',it.sku||''],['it-name',__('Item Name *'),'text',it.name||''],(()=>{const _c=[...new Set((db.inventory||[]).map(i=>i.category).filter(Boolean))];const _sv=c=>c===it.category?'selected':'';return `<div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Category')}</label><select id="it-category" onchange="if(this.value==='__add__'){this.style.display='none';document.getElementById('it-cat-new').style.display='block';document.getElementById('it-cat-new').focus();}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;background:var(--card-bg,white);cursor:pointer;">${_c.map(c=>`<option value="${c.replace(/"/g,'&quot;')}" ${_sv(c)}>${c}</option>`).join('')}<option value="__add__" style="color:#2E7D32;font-weight:700;">${icon('plus')} ${__('Add new...')}</option></select><input id="it-cat-new" type="text" placeholder="${__('New category name...')}" onkeydown="if(event.key==='Enter'&&this.value.trim()){var s=document.getElementById('it-category'),v=this.value.trim(),o=document.createElement('option');o.value=v;o.text=v;s.add(o);s.value=v;this.value='';this.style.display='none';s.style.display='block';}else if(event.key==='Escape'){this.value='';this.style.display='none';document.getElementById('it-category').style.display='block';}" onblur="var _t=this;setTimeout(function(){var v=_t.value.trim();if(v){var s=document.getElementById('it-category'),o=document.createElement('option');o.value=v;o.text=v;s.add(o);s.value=v;_t.value='';_t.style.display='none';s.style.display='block';}else{_t.style.display='none';document.getElementById('it-category').style.display='block';}},150);" style="display:none;width:100%;border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;"></div>`;})(),['it-unit',__('Unit (pcs/kg/m...)'),'text',it.unit||'pcs'],['it-cost',__('Cost Price (EGP)'),'number',it.costPrice||0],['it-sale',__('Sale Price (EGP)'),'number',it.salePrice||0],['it-current',__('Current Stock'),'number',it.currentStock||0],['it-min',__('Minimum Stock Level'),'number',it.minStock||0],['it-location',__('Storage Location'),'text',it.location||''],['it-supplier',__('Supplier'),'text',it.supplier||'']].map(e=>Array.isArray(e)?(([fid,lbl,type,val])=>`<div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${lbl}</label><input id="${fid}" type="${type}" value="${String(val).replace(/"/g,'&quot;')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;"></div>`)(e):e).join('')}
            <div style="grid-column:1/-1"><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Description / Specifications')}</label><textarea id="it-desc" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;resize:vertical;min-height:60px;">${esc(it.description)||''}</textarea></div>
            <div style="grid-column:1/-1"><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:6px;">${__('Product Image')}</label>
                <div style="display:flex;align-items:center;gap:14px;">
                    <div id="it-img-preview">${imgPreview}</div>
                    <div>
                        <label style="cursor:pointer;background:#D6F0E0;border:1px solid #2E7D32;color:#1A4325;padding:8px 14px;border-radius:7px;font-size:13px;font-weight:700;display:inline-block;">
                            ${icon('upload')} ${__('Upload')}
                            <input type="file" accept="image/*" onchange="handleItemImage(this)" style="display:none;">
                        </label>
                        <button onclick="openImagePicker(pickLibImg)" style="background:#e8eaf6;border:1px solid #5c6bc0;color:#283593;padding:8px 14px;border-radius:7px;font-size:13px;font-weight:700;cursor:pointer;">${icon('?')} ${__('From Library')}</button>
                        <input type="hidden" id="it-img" value="${it.imgBase64||''}">
                        <button id="it-remove-img-btn" onclick="removeItemImg()" style="margin-top:8px;display:${it.imgBase64?'block':'none'};background:none;border:1px solid #f44336;color:#f44336;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:12px;">${icon('x')} ${__('Remove')}</button>
                    </div>
                </div>
            </div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="saveItem('${id||''}')" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${__('Save Item')}</button>
            <button onclick="showAIAssistant('inventory')" style="background:#9c27b0;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('ai')} ${__('AI')}</button>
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
            _setItemImg(small);
            addToImageLibrary(small, null, input.files[0].name);
        };
        img.src=e.target.result;
    };
    reader.readAsDataURL(input.files[0]);
}
function pickLibImg(images){
    if (images && images.length) _setItemImg(images[0].data);
}
function _setItemImg(data){
    document.getElementById('it-img').value=data;
    document.getElementById('it-img-preview').innerHTML=`<img src="${data}" style="width:120px;height:100px;object-fit:cover;border-radius:6px;display:block;margin-bottom:6px;">`;
    const rb=document.getElementById('it-remove-img-btn');
    if(rb)rb.style.display='block';
}
function removeItemImg(){
    document.getElementById('it-img').value='';
    document.getElementById('it-img-preview').innerHTML=`<div style="width:120px;height:100px;border:2px dashed #ddd;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
    const rb=document.getElementById('it-remove-img-btn');
    if(rb)rb.style.display='none';
}

async function saveItem(id){
    const name=document.getElementById('it-name').value.trim();if(!name){alert(__('Item name required'));return;}
    const g=x=>document.getElementById(x)?.value;
    const _cn=document.getElementById('it-cat-new')?.value?.trim();const rec={id:id||Date.now().toString(),sku:g('it-sku'),name,category:_cn||(g('it-category')==='__add__'?'':g('it-category')),unit:g('it-unit')||'pcs',costPrice:parseFloat(g('it-cost'))||0,salePrice:parseFloat(g('it-sale'))||0,currentStock:parseFloat(g('it-current'))||0,minStock:parseFloat(g('it-min'))||0,location:g('it-location'),supplier:g('it-supplier'),description:g('it-desc'),imgBase64:g('it-img')||'',created:id?(db.inventory.find(x=>x.id===id)?.created||_isoToday()):_isoToday()};
    if(!db.inventory)db.inventory=[];
    if(id){const i=db.inventory.findIndex(x=>x.id===id);if(i>=0)db.inventory[i]=rec;}else db.inventory.push(rec);
    await saveDB('inventory');closeModalShell();renderInvTab();updateInvTopActions();_refreshView();
}

// ── Inventory Picker (used in Invoice & Quotation modals) ──────────────
function openInventoryPicker(mode){
    const items=db.inventory||[];
    if(!items.length){alert(__('No inventory items found. Please add items in Inventory first.'));return;}
    const cards=items.map(it=>{
        const thumb=it.imgBase64
            ?`<img src="${it.imgBase64}" style="width:100%;height:80px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;">`
            :`<div style="width:100%;height:80px;border:1.5px dashed var(--border-color,#ddd);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
        return `<div onclick="pickInventoryItem('${it.id}','${mode}')" style="cursor:pointer;border:1.5px solid var(--border-color,#e0e0e0);border-radius:10px;padding:12px;background:var(--card-bg,white);transition:.15s;" onmouseover="this.style.borderColor='#2E7D32';this.style.background='#f0faf4'" onmouseout="this.style.borderColor='var(--border-color)';this.style.background='var(--card-bg)'">
            ${thumb}
            <div style="font-size:12px;font-weight:700;color:var(--text-color,#1A4325);margin-bottom:2px;">${esc(it.name)}</div>
            ${it.sku?`<div style="font-size:10px;color:var(--text-muted,#888);margin-bottom:3px;">${__('SKU:')} ${esc(it.sku)}</div>`:''}
            <div style="font-size:13px;font-weight:700;color:#2E7D32;">EGP ${(it.salePrice||0).toLocaleString()}</div>
            <div style="font-size:10px;color:var(--text-muted,#888);margin-top:2px;">${__('Stock:')} ${it.currentStock||0} ${it.unit||'pcs'}</div>
        </div>`;
    }).join('');
    const overlay=document.createElement('div');
    overlay.id='inv-picker-overlay';
    overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;';
    overlay.innerHTML=`<div style="background:var(--card-bg,white);border-radius:14px;padding:24px;max-width:780px;width:100%;max-height:85vh;overflow-y:auto;box-shadow:0 24px 64px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="color:#1A4325;font-size:16px;">${icon('p')} ${__('Select Product from Inventory')}</h3>
            <button onclick="document.getElementById('inv-picker-overlay').remove()" style="background:none;border:none;font-size:24px;cursor:pointer;color:var(--text-muted,#aaa);line-height:1;">×</button>
        </div>
        <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input type="text" placeholder="${__('Search products…')}" oninput="filterPickerItems(this.value,'${mode}')" style="width:100%;border:1.5px solid #ddd;padding:9px 12px 9px 34px;border-radius:7px;font-size:14px;outline:none;margin-bottom:16px;box-sizing:border-box;"></div>
        <div id="picker-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:12px;">${cards}</div>
    </div>`;
    overlay.addEventListener('mousedown',e=>{if(e.target===overlay)overlay.remove();});
    document.body.appendChild(overlay);
}

function filterPickerItems(q,mode){
    const items=(db.inventory||[]).filter(it=>(it.name+(it.sku||'')+(it.category||'')).toLowerCase().includes(q.toLowerCase()));
    document.getElementById('picker-grid').innerHTML=items.map(it=>{
        const thumb=it.imgBase64?`<img src="${it.imgBase64}" style="width:100%;height:80px;object-fit:cover;border-radius:6px;margin-bottom:6px;display:block;">`:
            `<div style="width:100%;height:80px;border:1.5px dashed var(--border-color,#ddd);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:6px;">${icon('p')}</div>`;
        return `<div onclick="pickInventoryItem('${it.id}','${mode}')" style="cursor:pointer;border:1.5px solid var(--border-color,#e0e0e0);border-radius:10px;padding:12px;background:var(--card-bg,white);transition:.15s;" onmouseover="this.style.borderColor='#2E7D32';this.style.background='#f0faf4'" onmouseout="this.style.borderColor='var(--border-color)';this.style.background='var(--card-bg)'">
            ${thumb}
            <div style="font-size:12px;font-weight:700;color:var(--text-color,#1A4325);margin-bottom:2px;">${esc(it.name)}</div>
            ${it.sku?`<div style="font-size:10px;color:var(--text-muted,#888);margin-bottom:3px;">${__('SKU:')} ${esc(it.sku)}</div>`:''}
            <div style="font-size:13px;font-weight:700;color:#2E7D32;">EGP ${(it.salePrice||0).toLocaleString()}</div>
            <div style="font-size:10px;color:var(--text-muted,#888);margin-top:2px;">${__('Stock:')} ${it.currentStock||0} ${it.unit||'pcs'}</div>
        </div>`;
    }).join('')||`<p style="color:#aaa;text-align:center;padding:20px;">${__('No items found')}</p>`;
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
            it.category?__('Category: {cat}').replace('{cat}', it.category):'',
            it.unit?__('Unit: {unit}').replace('{unit}', it.unit):''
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
async function deleteItem(id){const rec=db.inventory.find(x=>x.id===id);db.inventory=db.inventory.filter(x=>x.id!==id);await saveDB('inventory');renderInvTab();_refreshView();if(rec)logActivity('delete',__('Deleted inventory item: ')+rec.name,{action:'delete',collection:'inventory',data:JSON.stringify(rec)});}
function duplicateItem(id){const orig=db.inventory.find(x=>x.id===id);if(!orig)return;const copy=JSON.parse(JSON.stringify(orig));copy.id=Date.now().toString();openItemModal(null,copy);}

function openMovementModal(itemId,preType){
    const items=(db.inventory||[]).map(i=>`<option value="${i.id}" ${i.id===itemId?'selected':''}>${i.sku?i.sku+' — ':''} ${i.name} (Stock: ${i.currentStock||0})</option>`).join('');
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:500px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">${__('Record Stock Movement')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#aaa);">×</button></div>
        <div style="display:flex;flex-direction:column;gap:14px;">
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Item *')}</label><select id="mov-item" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;">${items||`<option>${__('No items — add items first')}</option>`}</select></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Type *')}</label><select id="mov-type" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="in" ${preType==='in'?'selected':''}>${__('Stock In (Receive)')}</option><option value="out" ${preType==='out'?'selected':''}>${__('Stock Out (Issue)')}</option><option value="adjustment">${__('Adjustment')}</option></select></div>
                <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Quantity *')}</label><input id="mov-qty" type="number" min="1" value="1" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
                <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Date')}</label><input id="mov-date" type="date" value="${_isoToday()}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
                <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Reference No.')}</label><input id="mov-ref" type="text" placeholder="${__('PO/Invoice no.')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            </div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Reason')}</label><input id="mov-reason" type="text" placeholder="${__('Purchase / Sale / Damage / Return…')}" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            <div><label style="font-size:11px;color:var(--text-muted,#666);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Notes')}</label><input id="mov-notes" type="text" style="width:100%;border:1.5px solid var(--border-color,#ddd);padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:22px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="saveMovement()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${__('Record Movement')}</button>
        </div>
    </div>`);
}
async function saveMovement(){
    const itemId=document.getElementById('mov-item').value;
    const type=document.getElementById('mov-type').value;
    const qty=parseFloat(document.getElementById('mov-qty').value)||0;
    if(!itemId||!qty){alert(__('Please select an item and enter quantity'));return;}
    const item=db.inventory.find(x=>x.id===itemId);
    if(!item){alert(__('Item not found'));return;}
    if(type==='in')         item.currentStock=(item.currentStock||0)+qty;
    else if(type==='out')   item.currentStock=Math.max(0,(item.currentStock||0)-qty);
    else item.currentStock=qty;
    const mov={id:Date.now().toString(),itemId,itemName:item.name,itemSku:item.sku,type,quantity:qty,date:document.getElementById('mov-date').value,reference:document.getElementById('mov-ref').value,reason:document.getElementById('mov-reason').value,notes:document.getElementById('mov-notes').value,user:DbClient.getCurrentUser()?.name||'System',stockAfter:item.currentStock,created:new Date().toISOString()};
    if(!db.inventory_movements)db.inventory_movements=[];
    db.inventory_movements.push(mov);
    await saveDB('inventory'); await saveDB('inventory_movements');
    closeModalShell(); renderInvTab(); updateInvTopActions(); _refreshView();
}
function exportInvCSV(){const rows=[[__('SKU'),__('Name'),__('Category'),__('Unit'),__('Current Stock'),__('Min Stock'),__('Cost Price'),__('Sale Price'),__('Location'),__('Supplier')],...(db.inventory||[]).map(i=>[i.sku||'',i.name,i.category||'',i.unit||'pcs',i.currentStock||0,i.minStock||0,i.costPrice||0,i.salePrice||0,i.location||'',i.supplier||''])];const csv=rows.map(r=>r.map(v=>csvSafe(v)).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_inventory_${_isoToday()}.csv`;a.click();}

// ═══════════════════════════════════════════
// REPORTS
// ═══════════════════════════════════════════