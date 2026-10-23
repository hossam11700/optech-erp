// ═══════════════════════════════════════════
// IMAGE LIBRARY — shared image store for all inventory items
// ═══════════════════════════════════════════

function ensureImageLibrary() {
    db.image_library = db.image_library || [];
}

async function syncImageLibrary() {
    ensureImageLibrary();
    const libIds = new Set(db.image_library.map(x => x.data));
    let changed = false;
    (db.inventory || []).forEach(it => {
        if (it.imgBase64 && !libIds.has(it.imgBase64)) {
            db.image_library.push({
                id: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6),
                name: it.name || 'Unknown',
                data: it.imgBase64,
                usedBy: [it.id],
                created: _isoToday()
            });
            libIds.add(it.imgBase64);
            changed = true;
        } else if (it.imgBase64) {
            const found = db.image_library.find(x => x.data === it.imgBase64);
            if (found && !found.usedBy.includes(it.id)) { found.usedBy.push(it.id); changed = true; }
        }
    });
    if (changed) await saveDB('image_library');
}

async function addToImageLibrary(dataUrl, sourceItemId, sourceItemName) {
    ensureImageLibrary();
    const existing = db.image_library.find(x => x.data === dataUrl);
    if (existing) {
        if (sourceItemId && !existing.usedBy.includes(sourceItemId)) {
            existing.usedBy.push(sourceItemId);
            await saveDB('image_library');
        }
        return existing.id;
    }
    const rec = {
        id: Date.now().toString() + '_' + Math.random().toString(36).slice(2, 6),
        name: sourceItemName || 'Image ' + (db.image_library.length + 1),
        data: dataUrl,
        usedBy: sourceItemId ? [sourceItemId] : [],
        created: _isoToday()
    };
    db.image_library.push(rec);
    await saveDB('image_library');
    return rec.id;
}

async function removeFromImageLibrary(id) {
    const rec = db.image_library.find(x => x.id === id);
    ensureImageLibrary();
    db.image_library = db.image_library.filter(x => x.id !== id);
    await saveDB('image_library');
    logActivity('delete', 'Deleted image from library: ' + id, rec ? {action:'delete',collection:'image_library',data:JSON.stringify(rec)} : null);
}

function renderImageManager(container) {
    ensureImageLibrary();
    const total = db.image_library.length;
    container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h1 style="display:flex;align-items:center;gap:8px;"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg> Image Library</h1>
        <div style="display:flex;gap:8px;">
            <button class="btn-primary" onclick="openImageUploader()">+ Add Image</button>
        </div>
    </div>
    <div class="stats-grid" style="margin-bottom:20px;">
        <div class="stat-card"><h3>${icon('image')} Total Images</h3><p>${total}</p></div>
        <div class="stat-card" style="border-right-color:#1565C0;"><h3>${icon('eye')} Used in Items</h3><p>${db.image_library.filter(x => x.usedBy.length > 0).length}</p></div>
        <div class="stat-card" style="border-right-color:#ffa000;"><h3>${icon('inbox')} Unused</h3><p>${db.image_library.filter(x => x.usedBy.length === 0).length}</p></div>
    </div>
    <div id="img-lib-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;">
        ${total ? db.image_library.map(img => _imgLibCard(img)).join('') : '<div style="grid-column:1/-1;text-align:center;padding:60px 20px;color:var(--text-muted,#aaa);font-size:15px;"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#aaa" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;margin:0 auto 12px;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>No images yet — upload from the Inventory item editor or click "+ Add Image"</div>'}
    </div>`;
}

function _imgLibCard(img) {
    const usage = img.usedBy && img.usedBy.length
        ? img.usedBy.slice(0, 3).map(id => {
            const it = (db.inventory || []).find(x => x.id === id);
            return escapeHtml(it ? it.name : id);
          }).join(', ') + (img.usedBy.length > 3 ? ` +${img.usedBy.length - 3} more` : '')
        : 'Not used';
    const usedIds = (img.usedBy || []).join(',');
    return `<div style="border:1.5px solid var(--border-color,#e0e0e0);border-radius:10px;overflow:hidden;background:var(--card-bg,white);transition:.15s;position:relative;min-height:120px;" onmouseover="this.style.borderColor='#2E7D32';this.style.boxShadow='0 2px 8px rgba(0,0,0,.08)'" onmouseout="this.style.borderColor='var(--border-color)';this.style.boxShadow='none'">
        <div class="img-loader" style="position:relative;width:100%;padding-bottom:100%;height:0;overflow:hidden;">
            <img src="${img.data}" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;">
        </div>
        <div style="padding:10px;">
            <div style="font-size:12px;font-weight:700;color:var(--text-color,#1A4325);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(img.name)}</div>
            <div style="font-size:10px;color:var(--text-muted,#888);margin-top:3px;display:flex;align-items:center;gap:3px;"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3 3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z"/><path d="M15 8h5"/><path d="M15 12h2"/><path d="M9 12h4"/></svg> ${usage}</div>
            <div style="font-size:10px;color:var(--text-muted,#888);display:flex;align-items:center;gap:3px;"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${img.created || '—'}</div>
            <div style="display:flex;gap:4px;margin-top:8px;">
                <button onclick="copyImgToClipboard('${img.id}')" style="flex:1;background:#1565C0;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">Copy</button>
                <button onclick="deleteLibImg('${img.id}')" style="flex:1;background:#c62828;color:white;border:none;padding:4px 6px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:600;">Delete</button>
            </div>
        </div>
    </div>`;
}

function openImagePicker(callback) {
    ensureImageLibrary();
    const overlay = document.createElement('div');
    overlay.id = 'img-picker-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;';
    const items = db.image_library;
    overlay.innerHTML = `<div style="background:var(--card-bg,white);border-radius:14px;padding:24px;max-width:720px;width:100%;max-height:85vh;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-shrink:0;">
            <h3 style="color:var(--text-color,#1A4325);font-size:16px;display:flex;align-items:center;gap:8px;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg> Select Image from Library</h3>
            <button onclick="closeImagePicker()" style="background:none;border:none;font-size:24px;cursor:pointer;color:var(--text-muted,#aaa);line-height:1;">×</button>
        </div>
        ${!items.length ? '<div style="text-align:center;padding:40px;color:var(--text-muted,#aaa);"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#aaa" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;margin:0 auto 12px;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>No images in library yet</div>' : ''}
        <div id="img-picker-grid" style="flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:4px;">
            ${items.map(img => _pickerCard(img)).join('')}
        </div>
        <div id="img-pick-footer" style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-shrink:0;border-top:1px solid var(--border-color,#eee);padding-top:14px;">
            <button onclick="closeImagePicker()" style="background:var(--card-bg,white);border:1.5px solid var(--border-color,#ddd);padding:8px 18px;border-radius:7px;cursor:pointer;font-size:13px;color:var(--text-color,#333);">Cancel</button>
            <button id="img-pick-use-btn" onclick="_confirmImagePick()" style="background:#1A4325;color:white;border:none;padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;display:none;">Use Selected</button>
        </div>
    </div>`;
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) closeImagePicker(); });
    document.body.appendChild(overlay);
    window._imgPickerCallback = callback;
    window._imgPickerSelected = [];
}

function _pickerCard(img) {
    return `<div onclick="selectPickerImg('${img.id}')" class="img-pick-card" data-id="${img.id}" data-sel="0" style="cursor:pointer;border:2px solid var(--border-color,#e0e0e0);border-radius:10px;overflow:hidden;background:var(--card-bg,white);transition:.15s;position:relative;min-height:120px;">
        <div class="img-loader" style="position:relative;width:100%;padding-bottom:100%;height:0;overflow:hidden;">
            <img src="${img.data}" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;" onerror="this.alt='Image load failed'">
        </div>
        <div style="padding:8px;">
            <div style="font-size:11px;font-weight:600;color:var(--text-color,#1A4325);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(img.name)}</div>
        </div>
        <div id="pick-ck-${img.id}" style="display:none;position:absolute;top:6px;right:6px;width:24px;height:24px;background:#2E7D32;border-radius:50%;color:white;font-size:14px;line-height:24px;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.3);">${icon('checkmark')}</div>
    </div>`;
}

function selectPickerImg(id) {
    const sel = window._imgPickerSelected || [];
    const idx = sel.indexOf(id);
    if (idx > -1) {
        sel.splice(idx, 1);
    } else {
        sel.push(id);
    }
    window._imgPickerSelected = sel;
    document.querySelectorAll('.img-pick-card').forEach(c => {
        const cid = c.dataset.id;
        const isSel = sel.indexOf(cid) > -1;
        c.dataset.sel = isSel ? '1' : '0';
        c.style.borderColor = isSel ? '#2E7D32' : 'var(--border-color,#e0e0e0)';
        c.style.boxShadow = isSel ? '0 0 0 3px rgba(46,125,50,.3)' : 'none';
        const ck = c.querySelector('[id^="pick-ck-"]');
        if (ck) ck.style.display = isSel ? 'block' : 'none';
    });
    const btn = document.getElementById('img-pick-use-btn');
    if (btn) {
        btn.style.display = sel.length ? 'inline-block' : 'none';
        btn.textContent = 'Use Selected (' + sel.length + ')';
    }
}

document.addEventListener('mouseover', function(e) {
    var card = e.target.closest('.img-pick-card');
    if (card && card.dataset.sel !== '1') {
        card.style.borderColor = '#2E7D32';
    }
});
document.addEventListener('mouseout', function(e) {
    var card = e.target.closest('.img-pick-card');
    if (card && card.dataset.sel !== '1') {
        card.style.borderColor = 'var(--border-color,#e0e0e0)';
    }
});

function _confirmImagePick() {
    const ids = window._imgPickerSelected || [];
    if (!ids.length) return;
    const imgs = ids.map(id => db.image_library.find(x => x.id === id)).filter(Boolean);
    if (!imgs.length) return;
    if (typeof window._imgPickerCallback === 'function') {
        window._imgPickerCallback(imgs.map(i => ({ data: i.data, name: i.name })));
    }
    closeImagePicker();
}

function closeImagePicker() {
    const o = document.getElementById('img-picker-overlay');
    if (o) o.remove();
    window._imgPickerCallback = null;
    window._imgPickerSelected = null;
}

function copyImgToClipboard(id) {
    const img = db.image_library.find(x => x.id === id);
    if (!img) return;
    const el = document.createElement('textarea');
    el.value = img.data;
    document.body.appendChild(el);
    el.select();
    try { document.execCommand('copy'); toast('Image copied to clipboard'); } catch { toast('Copy failed', 'error'); }
    document.body.removeChild(el);
}

function deleteLibImg(id) {
    removeFromImageLibrary(id);
    const c = document.getElementById('view-container');
    if (c && _currentSection && _currentSection.startsWith('img')) renderImageManager(c);
}

function openImageUploader() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = function() {
        if (!this.files[0]) return;
        const reader = new FileReader();
        reader.onload = e => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const size = 400, scale = Math.min(size / img.width, size / img.height);
                const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
                const dx = (size - w) / 2, dy = (size - h) / 2;
                canvas.width = size; canvas.height = size;
                canvas.getContext('2d').drawImage(img, 0, 0, img.width, img.height, dx, dy, w, h);
                const small = canvas.toDataURL('image/png');
                addToImageLibrary(small, null, this.files[0].name);
                toast('Image added to library');
                const c = document.getElementById('view-container');
                if (c && _currentSection && _currentSection.startsWith('img')) renderImageManager(c);
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(this.files[0]);
    };
    input.click();
}

async function migrateImagesToServer(btn){
    if(btn){btn.disabled=true;btn.innerHTML='<span class=\"spinner\"></span> Migrating...';}
    if(!DbClient.IS_SERVER){toast('Image migration requires server mode','warn');if(btn){btn.disabled=false;btn.innerHTML='Migrate Images to Server';}return;}
    try{
        const r=await fetch('/api/images/migrate',{method:'POST',headers:{'x-auth-token':DbClient.getToken()}});
        const d=await r.json();
        if(d.ok){
            toast('Images migrated: '+d.migrated+' converted to file references','info');
            window.location.reload();
        }else toast('Migration failed: '+d.error,'error');
    }catch(e){toast('Migration error: '+e.message,'error');}
    if(btn){btn.disabled=false;btn.innerHTML='Migrate Images to Server';}
}

async function checkImageMigrationStatus(){
    if(!DbClient.IS_SERVER) return;
    try{
        const r=await fetch('/api/images/status',{headers:{'x-auth-token':DbClient.getToken()}});
        const d=await r.json();
        return d.ok ? d : null;
    }catch{return null;}
}

async function getImageUrl(imgData){
    if(!imgData||imgData.startsWith('/api/images/file/')) return imgData || '';
    if(DbClient.IS_SERVER && imgData.startsWith('data:')){
        try{
            const r=await fetch('/api/images/upload',{method:'POST',headers:{'Content-Type':'application/json','x-auth-token':DbClient.getToken()},body:JSON.stringify({data:imgData,name:'auto-upload'})});
            const d=await r.json();
            if(d.ok) return d.url;
        }catch{}
    }
    return imgData;
}
