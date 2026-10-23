function renderSuppliers(container){
    container.innerHTML=`
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px;">
        <h1>${icon('factory')} ${__('Suppliers / الموردون')}</h1>
        <div style="display:flex;gap:8px;align-items:center;">
            <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input placeholder="${__('Search suppliers...')}" oninput="filterSuppliers(this.value)" style="padding:8px 8px 8px 32px;border:1px solid #ddd;border-radius:7px;font-size:13px;width:200px;box-sizing:border-box;outline:none;"></div>
            <button style="background:white;color:var(--primary-green);border:1.5px solid var(--primary-green);padding:10px 16px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="exportSuppliersCSV()">${icon('download')} ${__('Export CSV')}</button>
            <button class="btn-primary" onclick="openSupplierModal()">${__('+ Add Supplier')}</button>
        </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;" id="suppliers-grid">
        ${renderSupplierCards()}
    </div>`;
}
function renderSupplierCards(){
    if(!db.suppliers||!db.suppliers.length) return `<div style="grid-column:1/-1;text-align:center;padding:40px;color:#aaa;background:var(--card-bg,white);border-radius:8px;">${__('No suppliers yet — click "+ Add Supplier" to start')}</div>`;
    return db.suppliers.map(s=>`
        <div style="background:var(--card-bg,white);border-radius:10px;padding:20px;box-shadow:0 2px 10px rgba(0,0,0,.06);border-left:4px solid #1A4325;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;">
                <div>
                    <div style="font-size:16px;font-weight:700;color:var(--primary-green);">${esc(s.name)}</div>
                    <div style="font-size:12px;color:#888;margin-top:2px;">${esc(s.category)||__('General Supplier')}</div>
                </div>
                <div style="display:flex;gap:5px;">
                    <button style="background:#1565C0;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openSupplierModal('${s.id}')">${__('Edit')}</button>
                    <button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="deleteSupplier('${s.id}')">×</button>
                </div>
            </div>
            ${s.contactPerson?`<div style="font-size:13px;margin-bottom:4px;">${icon('user')} ${esc(s.contactPerson)}</div>`:''}
            ${s.phone?`<div style="font-size:13px;margin-bottom:4px;">${icon('phone')} ${esc(s.phone)}</div>`:''}
            ${s.email?`<div style="font-size:13px;margin-bottom:4px;">${icon('mail')} ${esc(s.email)}</div>`:''}
            ${s.paymentTerms?`<div style="font-size:12px;color:#888;margin-top:6px;background:#f5f5f5;padding:4px 8px;border-radius:4px;">${icon('credit-card')} ${esc(s.paymentTerms)}</div>`:''}
            ${s.products?`<div style="font-size:11px;color:#666;margin-top:6px;">${__('Products:')} ${esc(s.products)}</div>`:''}
            ${s.rating?`<div style="margin-top:8px;font-size:13px;">${icon('star').repeat(s.rating)+icon('star-outline').repeat(5-s.rating)}</div>`:''}
        </div>`).join('');
}
function openSupplierModal(id){
    const s=id?db.suppliers.find(x=>x.id===id):{};
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:560px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">${id?__('Edit Supplier'):__('New Supplier')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
            ${[['s-name',__('Supplier Name *'),'text',s.name||''],['s-category',__('Category'),'text',s.category||''],['s-contact',__('Contact Person'),'text',s.contactPerson||''],['s-phone',__('Phone'),'text',s.phone||''],['s-email',__('Email'),'email',s.email||''],['s-address',__('Address'),'text',s.address||''],['s-terms',__('Payment Terms'),'text',s.paymentTerms||''],['s-products',__('Products Supplied'),'text',s.products||'']].map(([fid,lbl,type,val])=>`<div style="${fid==='s-products'||fid==='s-address'?'grid-column:1/-1':''}"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${lbl}</label><input id="${fid}" type="${type}" value="${esc(val||'')}" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;font-family:inherit;"></div>`).join('')}
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Rating')}</label><select id="s-rating" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="">—</option>${[1,2,3,4,5].map(n=>`<option value="${n}" ${s.rating==n?'selected':''}>${icon('star').repeat(n)}</option>`).join('')}</select></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Notes')}</label><input id="s-notes" type="text" value="${esc(s.notes||'')}" style="width:100%;border:1.5px solid #ddd;padding:8px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="saveSupplier('${id||''}')" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${__('Save Supplier')}</button>
        </div>
    </div>`);
}
async function saveSupplier(id){
    const name=document.getElementById('s-name').value.trim();if(!name){alert(__('Supplier name required'));return;}
    const rec={id:id||Date.now().toString(),name,category:document.getElementById('s-category').value,contactPerson:document.getElementById('s-contact').value,phone:document.getElementById('s-phone').value,email:document.getElementById('s-email').value,address:document.getElementById('s-address').value,paymentTerms:document.getElementById('s-terms').value,products:document.getElementById('s-products').value,rating:parseInt(document.getElementById('s-rating').value)||0,notes:document.getElementById('s-notes').value,created:id?(db.suppliers.find(x=>x.id===id)?.created||_isoToday()):_isoToday()};
    if(!db.suppliers) db.suppliers=[];
    if(id){const i=db.suppliers.findIndex(x=>x.id===id);if(i>=0)db.suppliers[i]=rec;}else db.suppliers.push(rec);
    await saveDB('suppliers');closeModalShell();
    document.getElementById('suppliers-grid').innerHTML=renderSupplierCards();
}
async function deleteSupplier(id){const rec=db.suppliers.find(s=>s.id===id);db.suppliers=db.suppliers.filter(s=>s.id!==id);await saveDB('suppliers');document.getElementById('suppliers-grid').innerHTML=renderSupplierCards();if(rec)logActivity('delete',__('Deleted supplier: ')+rec.name,{action:'delete',collection:'suppliers',data:JSON.stringify(rec)});}
function filterSuppliers(q){const grid=document.getElementById('suppliers-grid');if(!grid)return;const cards=grid.children,lq=q.toLowerCase();Array.from(cards).forEach(c=>{c.style.display=!lq||c.textContent.toLowerCase().includes(lq)?'':'none';});}
function exportSuppliersCSV(){const rows=[[__('#'),__('Name'),__('Category'),__('Contact'),__('Phone'),__('Email'),__('Payment Terms'),__('Products'),__('Rating'),__('Notes')],...(db.suppliers||[]).map((s,i)=>[i+1,s.name,s.category||'',s.contactPerson||'',s.phone||'',s.email||'',s.paymentTerms||'',s.products||'',s.rating||'',s.notes||''])];const csv=rows.map(r=>r.map(v=>csvSafe(v)).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));a.download=`optech_suppliers_${_isoToday()}.csv`;a.click();}

// ═══════════════════════════════════════════
// ██  INVENTORY
// ═══════════════════════════════════════════
let invTab='items';