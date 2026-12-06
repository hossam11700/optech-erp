const STATUS_LABELS={pending:__('Pending'),approved:__('Approved'),rejected:__('Rejected'),converted:__('Converted')};
const STATUS_COLORS={pending:'#888',approved:'#2E7D32',rejected:'#c62828',converted:'#1565C0'};
let qNum=parseInt(_ls('lastQuotationNum'))||260001;
let qDoneId=''; // last quotation saved from the mobile wizard (drives the post-save sheet)
function openQuotationModal(existing){
    if(!existing){qNum++;_lss('lastQuotationNum',qNum);}
    const rec=existing||{},t=new Date();
    const who=(DbClient.getCurrentUser()&&DbClient.getCurrentUser().name)||rec.preparedBy||'';
    const firstTerm=(rec._terms||['الأسعار صالحة لمدة 7 أيام من تاريخ العرض.'])[0],dayM=firstTerm.match(/(\d+)/);
    const vDate=new Date(t);vDate.setDate(vDate.getDate()+(dayM?parseInt(dayM[1],10):7));
    const items=rec._items||[{desc:'',spec:'',imgBase64:'',qty:1,price:0}];
    openModalShell(`<div style="position:relative;width:100%;max-width:960px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;"><button onclick="openInventoryPicker('quotation')" style="${B('#6a1b9a')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg> ${__('From Inventory')}</button><button onclick="qAddRow()" style="${B('#4CAF50')}">${__('+ Add Item')}</button><button onclick="qRemoveRow()" style="${B('#f44336')}">${__('− Remove Item')}</button><button onclick="qSaveAndPrint()" style="${B('#1A4325')}">${__('Print & Save')}</button><button onclick="qPrintPreview()" style="${B('#1565C0')}">${__('Print Preview')}</button><button onclick="qSaveOnly(this)" style="${B('#e65100')}">${__('Save Only')}</button><button onclick="qSendWhatsApp(this)" style="${B('#25D366')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-2px;margin-right:4px;"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg> ${__('Send WhatsApp')}</button><button onclick="showAIAssistant('quotation')" style="${B('#9c27b0')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M12 2Q12 9 16 12Q12 15 12 22Q12 15 8 12Q12 9 12 2Z"/></svg> ${__('AI')}</button></div>
      <div class="inv-wiz-progress no-print-in-modal" style="display:none;">
        <div class="inv-wiz-steps">
          <div class="inv-wiz-dot active" data-s="1" onclick="qShowStep(1)"><span>1</span><label>${__('Client')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="2" onclick="qShowStep(2)"><span>2</span><label>${__('Items')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="3" onclick="qShowStep(3)"><span>3</span><label>${__('Review')}</label></div>
        </div>
      </div>
      <div id="quotation-modal-card" class="inv-wiz-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;">
        <div style="height:8px;background:linear-gradient(to right,#0b2414,#4CAF50);"></div>
        <div style="padding:14px 36px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1px solid var(--border-color,#eee);"><div><div style="color:#1A4325;font-size:20px;font-weight:700;margin-bottom:4px;">${__('Optech IT Solutions')}</div><div style="font-size:12px;color:var(--text-muted,#666);line-height:1.6;">${__('21/2 Oriana Mall, El Mokattam<br>Mokattam • 11693 • Cairo<br>+20 1121450646 • info@optech-eg.com')}</div></div><div style="text-align:center;"><div style="color:#1A4325;letter-spacing:3px;font-size:30px;font-weight:700;">${__('QUOTATION')}</div><div style="color:var(--text-muted,#888);font-size:11px;letter-spacing:1px;margin-top:3px;">${__('PRICE OFFER')}</div></div><div style="text-align:right;"><img src="optech-green-dot copy 2.png" alt="" style="width:80px;height:auto;" onerror="this.style.display='none'"></div></div>
        <div style="background:var(--card-bg,#D6F0E0);padding:7px 36px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border-color,#c8e6c9);"><span style="font-size:12px;color:#1A4325;font-weight:600;">${__('Valid Until')}:</span><input id="q-valid" type="text" value="${rec.validUntil||_isoDate(vDate)}" style="border:1px solid #a5d6a7;border-radius:4px;padding:3px 8px;font-size:12px;color:#1A4325;font-weight:600;background:var(--card-bg,white);outline:none;font-family:inherit;"><span style="font-size:11px;color:#2E7D32;">${__('Subject to stock availability')}</span></div>
        <div class="inv-step inv-step-1" style="padding:14px 36px;display:flex;justify-content:space-between;background:var(--bg-gray,#fcfcfc);"><div><div style="color:#1A4325;font-size:14px;font-weight:700;margin-bottom:7px;border-bottom:2px solid #2E7D32;display:inline-block;padding-bottom:2px;">${__('Quote To')}</div><input id="q-client" type="text" value="${esc(rec.client||'')}" placeholder="${__('Client Name')}" oninput="pickCustomerSuggest(this,{phone:'q-phone',email:'q-email'})" onblur="setTimeout(pickCustomerHide,150)" style="${FLD('260px')}font-weight:700;"><input id="q-phone" type="text" value="${esc(rec.phone||'')}" placeholder="${__('Phone')}" style="${FLD('260px')}margin-top:4px;"><input id="q-email" type="email" value="${esc(rec.email||'')}" placeholder="${__('Email')}" style="${FLD('260px')}margin-top:4px;"></div><div style="text-align:right;">${metaRow('q-no',rec.id||'QUO-'+String(qNum).padStart(6,'0'),__('Quotation No'))}${metaRow('q-date',rec.date||_isoDate(t),__('Issue Date'))}${metaRow('q-by',esc(who),__('Prepared By'))}</div></div>
        <div class="inv-step inv-step-2 no-print" style="padding:0;">
        <table id="q-items" style="width:calc(100% - 72px);margin:8px 36px;border-collapse:collapse;"><thead><tr><th style="${TH()}width:28px;"></th><th style="${TH()}width:40px;">${__('Image')}</th><th style="${TH()}width:30%;">${__('Description')}</th><th style="${TH()}width:20%;">${__('Specifications')}</th><th style="${TH()}width:7%;">${__('Qty')}</th><th style="${TH()}width:13%;">${__('Unit Price')}</th><th style="${TH()}width:13%;">${__('Amount')}</th><th class="no-print-in-modal" style="${TH()}width:30px;"></th></tr></thead><tbody>${items.map(it=>qRowHTML(it)).join('')}</tbody></table>
        <div class="q-paste-hint no-print-in-modal" style="display:none;margin:0 36px 8px;font-size:10.5px;color:var(--text-muted,#999);">${__('Tip: paste a screenshot with Ctrl+V to fill the selected item image')}</div>
        <div class="inv-step inv-step-3 no-print" style="padding:10px 36px;display:flex;justify-content:space-between;"><div style="width:54%;"><div style="color:#1A4325;font-weight:700;font-size:13px;margin-bottom:7px;">${__('Terms & Conditions')}</div><div id="q-terms">${(rec._terms||['الأسعار صالحة لمدة 7 أيام من تاريخ العرض.','الأسعار شاملة ضريبة القيمة المضافة 14%.','يُعتبر هذا العرض ملغياً في حالة تغيُّر سعر الصرف بأكثر من 5%.','ضمان الأجهزة وفق الشروط المعتمدة من الموزع الرسمي.']).map(tt=>qTermLine(tt)).join('')}</div><div class="no-print-in-modal" style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap;"><button onclick="qOpenTermsPicker()" style="background:var(--card-bg,#D6F0E0);border:1px solid #2E7D32;color:#1A4325;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:700;min-height:28px;">${__('Ready Terms')}</button><button onclick="qAddTerm()" style="background:var(--card-bg,#D6F0E0);border:1px solid #2E7D32;color:#1A4325;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:700;min-height:28px;">${__('+ Add Term')}</button></div></div>
        <div style="width:36%;">${tRow(__('Subtotal'),'<span id="q-sub">0.00</span>')}${tRowCb('q-disc-cb',__('Discount'),`<input type="number" id="q-disc" value="${rec._discVal||0}" oninput="qCalc()" style="width:60px;border:1px solid var(--border-color,#eee);padding:3px;text-align:right;font-size:12px;">`,rec._disc===true,'qCalc()')}${tRowCb('q-tax-cb',__('VAT (14%)'),'<span id="q-tax">0.00</span>',rec._tax!==false,'qCalc()')}${tRow(__('Shipping'),`<input type="number" id="q-ship" value="${rec._ship||0}" oninput="qCalc()" style="width:60px;border:1px solid var(--border-color,#eee);padding:3px;text-align:right;font-size:12px;">`)}${tRowCb('q-inst-cb',__('Installation'),`<input type="number" id="q-inst" value="${rec._instVal||0}" oninput="qCalc()" style="width:60px;border:1px solid var(--border-color,#eee);padding:3px;text-align:right;font-size:12px;">`,rec._inst!==false,'qCalc()')}<div style="display:flex;justify-content:space-between;align-items:center;background:var(--card-bg,#D6F0E0);padding:8px;margin-top:5px;font-weight:700;font-size:15px;color:#1A4325;"><span id="q-grand">EGP 0.00</span><span>${__('TOTAL')}</span></div></div></div>
        <div class="inv-step inv-step-3 no-print" style="padding:8px 36px 22px;text-align:center;display:flex;flex-direction:column;align-items:center;"><div style="position:relative;width:200px;padding-top:14px;"><img src="Signature.png" alt="" style="width:140px;height:auto;margin-bottom:-10px;position:relative;z-index:1;" onerror="this.style.display='none'"><div style="border-top:2px solid #1A4325;width:100%;padding-top:4px;font-weight:700;font-size:12px;">${__('Authorized Signature')}</div></div></div>
        <div class="inv-step inv-step-3 no-print" style="text-align:center;padding:6px 36px 16px;font-size:11px;color:var(--text-muted,#999);border-top:1px solid var(--border-color,#eee);">${__('Thank you for considering OPTECH IT Solutions — info@optech-eg.com | +20 1121450646')}</div>
      </div></div>`);
    ['q-tax-cb','q-inst-cb','q-disc-cb'].forEach(id=>{const el=document.getElementById(id);if(el)el.onchange=qCalc;});
    qCalc(); makeSortable('q-terms'); makeTableDraggable('q-items', qCalc);
    qInitWizard();
}
function qRowHTML(it){it=it||{};const inS=`width:100%;border:none;padding:5px;font-size:12px;background:var(--card-bg,#f9f9f9);border-radius:3px;font-family:inherit;`;const imgPrev=it.imgBase64?`<img src="${it.imgBase64}" style="width:120px;height:100px;object-fit:cover;border-radius:3px;display:block;margin-bottom:4px;">`:'<div style="width:120px;height:100px;border:2px dashed var(--border-color,#ddd);border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--text-muted,#aaa);text-align:center;margin-bottom:4px;">'+__('No image')+'</div>';return `<tr class="q-item-row"><td style="${TD()}text-align:center;padding:6px 2px;width:28px;">${DRAG_HANDLE()}</td><td style="${TD()}text-align:center;vertical-align:top;padding:6px;"><div class="q-img-preview">${imgPrev}</div><label class="no-print-in-modal" style="cursor:pointer;"><span style="font-size:10px;color:#1A4325;text-decoration:underline;">${__('Upload')}</span><input type="file" accept="image/*" class="q-img-input" onchange="qHandleImage(this)" style="display:none;"></label><input type="hidden" class="q-img-data" value="${it.imgBase64||''}"><input type="hidden" class="q-invid" value="${it.invId||''}"></td><td style="${TD()}vertical-align:top;"><input type="text" class="q-desc" value="${(it.desc||'').replace(/"/g,'&quot;')}" placeholder="${__('Product name...')}" style="${inS}text-align:right;"></td><td style="${TD()}vertical-align:top;"><textarea class="q-spec" placeholder="${__('Specifications...')}" rows="2" style="${inS}resize:vertical;min-height:40px;text-align:right;">${it.spec||''}</textarea></td><td style="${TD()}vertical-align:top;"><input type="number" class="q-qty" value="${it.qty||1}" oninput="qCalc()" style="${inS}text-align:center;"></td><td style="${TD()}vertical-align:top;"><input type="number" class="q-price" value="${it.price||0}" oninput="qCalc()" style="${inS}text-align:center;"></td><td class="q-total-cell" style="${TD()}font-weight:700;text-align:center;font-size:13px;vertical-align:top;padding-top:12px;">0.00</td><td class="no-print-in-modal" style="${TD()}text-align:center;vertical-align:top;"><button onclick="this.closest('tr').remove();qCalc();" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:18px;line-height:1;padding:4px;">×</button></td></tr>`;}
function qHandleImage(input){const row=input.closest('tr.q-item-row');if(!row||!input.files[0])return;const reader=new FileReader();reader.onload=e=>{qSetRowImage(row,e.target.result);};reader.readAsDataURL(input.files[0]);}
// Shared setter: downscale + store data-url + preview (+ delete affordance)
function qSetRowImage(row,dataUrl){
    const img=new Image();
    img.onload=()=>{const canvas=document.createElement('canvas');const maxW=400,maxH=300;let w=img.width,h=img.height;if(w>maxW){h=Math.round(h*maxW/w);w=maxW;}if(h>maxH){w=Math.round(w*maxH/h);h=maxH;}canvas.width=w;canvas.height=h;canvas.getContext('2d').drawImage(img,0,0,w,h);const small=canvas.toDataURL('image/jpeg',0.7);row.querySelector('.q-img-data').value=small;row.querySelector('.q-img-preview').innerHTML=`<img src="${small}" style="width:120px;height:100px;object-fit:cover;border-radius:3px;display:block;margin-bottom:4px;"><button type="button" onclick="qDeleteImage(this)" class="no-print-in-modal" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:10px;padding:0;">${__('Remove')}</button>`;};
    img.src=dataUrl;
}
// Paste-to-image: Ctrl+V (or mobile long-press paste) anywhere inside the
// quotation modal fills the image of the row the user last touched (or the
// first empty row). Reads image/jpeg & image/png from the clipboard.
let qLastImageRow=null;
document.addEventListener('paste',e=>{
    if(!document.getElementById('q-items'))return;
    const items=e.clipboardData&&e.clipboardData.items;
    if(!items)return;
    let file=null;
    for(const it of items){if(it.type&&it.type.startsWith('image/')){file=it.getAsFile();break;}}
    if(!file)return;
    const row=qLastImageRow&&document.body.contains(qLastImageRow)?qLastImageRow:
        [...document.querySelectorAll('#q-items tbody tr')].find(r=>!(r.querySelector('.q-img-data')&&r.querySelector('.q-img-data').value))||document.querySelector('#q-items tbody tr');
    if(!row)return;
    e.preventDefault();
    const reader=new FileReader();
    reader.onload=ev=>qSetRowImage(row,ev.target.result);
    reader.readAsDataURL(file);
    toast(__('Image pasted from clipboard'));
});
function qDeleteImage(btn){const row=btn.closest('tr.q-item-row');if(!row)return;row.querySelector('.q-img-data').value='';row.querySelector('.q-img-preview').innerHTML='<div style="width:120px;height:100px;border:2px dashed var(--border-color,#ddd);border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--text-muted,#aaa);text-align:center;margin-bottom:4px;">'+__('No image')+'</div>';}
function qTermLine(text){return `<div class="term-item" style="display:flex;align-items:center;gap:4px;margin-bottom:2px;"><span class="drag-handle no-print-in-modal" draggable="true" style="cursor:grab;font-size:13px;color:#999;user-select:none;padding:0 4px;touch-action:none;">⠿</span><button class="no-print-in-modal" onclick="this.parentElement.remove()" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:13px;padding:0 2px;">×</button><span style="color:var(--text-muted,#999);">•</span><input type="text" value="${(text||'').replace(/"/g,'&quot;')}" style="border:none;background:transparent;width:100%;font-size:11px;color:var(--text-muted,#555);padding:2px;font-family:inherit;outline:none;"></div>`;}
// ═══ READY-MADE TERMS (built from the default terms + every term ever saved on previous quotations) ═══
function qTermsPool(){
    const seen=new Set(), pool=[];
    const push=t=>{const k=(t||'').trim();if(k&&!seen.has(k)){seen.add(k);pool.push(k);}};
    (db.quotations||[]).forEach(q=>(q._terms||[]).forEach(push));
    // defaults last so the client's own wording comes first
    ['الأسعار صالحة لمدة 7 أيام من تاريخ العرض.','الأسعار شاملة ضريبة القيمة المضافة 14%.','يُعتبر هذا العرض ملغياً في حالة تغيُّر سعر الصرف بأكثر من 5%.','ضمان الأجهزة وفق الشروط المعتمدة من الموزع الرسمي.','الأسعار صالحة لمدة 30 يوماً من تاريخ العرض.','الدفع نقداً عند التسليم.','الضمان لا يشمل الكسر أو سوء التركيب أو الأعطال الكهربائية.'].forEach(push);
    return pool;
}
function qOpenTermsPicker(){
    document.getElementById('q-terms-picker')?.remove();
    const pool=qTermsPool();
    if(!pool.length){toast(__('No saved terms yet'));return;}
    const ov=document.createElement('div');
    ov.id='q-terms-picker';
    // Must sit ABOVE the wizard shell (#app-modal-overlay is z-index 12000),
    // otherwise the picker opens invisibly behind the open quotation modal.
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:13000;display:flex;align-items:center;justify-content:center;padding:16px;';
    const rows=pool.map((t,i)=>`<label style="display:flex;gap:8px;align-items:flex-start;padding:9px 10px;border-radius:8px;cursor:pointer;" onmouseover="this.style.background='var(--bg-gray,#f4f4f4)'" onmouseout="this.style.background=''">
        <input type="checkbox" data-term="${i}" style="margin-top:2px;width:16px;height:16px;flex-shrink:0;">
        <span style="font-size:12.5px;color:var(--text-color,#333);line-height:1.5;">${esc(t)}</span></label>`).join('');
    ov.innerHTML=`<div style="background:var(--card-bg,white);color:var(--text-color,#333);border-radius:14px;padding:20px;max-width:560px;width:100%;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,.35);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3 style="font-size:15px;color:#1A4325;margin:0;">${__('Ready Terms')} <span style="font-weight:400;color:var(--text-muted,#888);font-size:11px;">(${__('from previous quotations')})</span></h3>
            <button onclick="document.getElementById('q-terms-picker').remove()" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted,#aaa);line-height:1;">×</button>
        </div>
        <div id="q-terms-list" style="overflow-y:auto;flex:1;border:1px solid var(--border-color,#eee);border-radius:8px;padding:4px;">${rows}</div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
            <button onclick="document.getElementById('q-terms-picker').remove()" style="padding:9px 16px;border-radius:8px;border:1px solid var(--border-color,#ddd);background:transparent;color:var(--text-color,#555);cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="qApplyPickedTerms()" style="padding:9px 18px;border-radius:8px;border:none;background:#1A4325;color:white;cursor:pointer;font-size:13px;font-weight:700;">${__('Add Selected')}</button>
        </div>
    </div>`;
    ov.addEventListener('mousedown',e=>{if(e.target===ov)ov.remove();});
    document.body.appendChild(ov);
}
function qApplyPickedTerms(){
    const picked=[...document.querySelectorAll('#q-terms-list input[type=checkbox]:checked')].map(cb=>qTermsPool()[+cb.dataset.term]);
    document.getElementById('q-terms-picker')?.remove();
    if(!picked.length){toast(__('Nothing selected'),'warn');return;}
    const box=document.getElementById('q-terms');
    if(box)box.insertAdjacentHTML('beforeend',picked.map(qTermLine).join(''));
    toast(__('Added {n} term(s)').replace('{n}',picked.length));
}
function qAddRow(){document.querySelector('#q-items tbody').insertAdjacentHTML('beforeend',qRowHTML({}));qCalc();}
// Track which image cell the user last interacted with (paste target)
document.addEventListener('focusin',e=>{const row=e.target.closest&&e.target.closest('tr.q-item-row');if(row)qLastImageRow=row;});
function qRemoveRow(){const r=document.querySelectorAll('#q-items tbody tr');if(r.length>1){r[r.length-1].remove();qCalc();}}
function qAddTerm(){document.getElementById('q-terms').insertAdjacentHTML('beforeend',qTermLine(''));}
function qCalc(){let sub=0;document.querySelectorAll('#q-items tbody tr').forEach(r=>{const q=parseFloat(r.querySelector('.q-qty')?.value)||0,p=parseFloat(r.querySelector('.q-price')?.value)||0,v=q*p;const c=r.querySelector('.q-total-cell');if(c)c.textContent=v.toLocaleString(undefined,{minimumFractionDigits:2});sub+=v;});const g=id=>document.getElementById(id),disc=g('q-disc-cb')?.checked?(parseFloat(g('q-disc')?.value)||0):0,tax=g('q-tax-cb')?.checked?Math.max(0,sub-disc)*TAX_RATE:0,inst=g('q-inst-cb')?.checked?(parseFloat(g('q-inst')?.value)||0):0,ship=parseFloat(g('q-ship')?.value)||0,tot=sub-disc+tax+ship+inst,f=n=>n.toLocaleString(undefined,{minimumFractionDigits:2});if(g('q-sub'))g('q-sub').textContent=f(sub);if(g('q-tax'))g('q-tax').textContent=f(tax);if(g('q-grand'))g('q-grand').textContent='EGP '+f(tot);}
function qCollect(){const raw=document.getElementById('q-grand')?.textContent||'0';const items=[];document.querySelectorAll('#q-items tbody tr').forEach(r=>{items.push({desc:r.querySelector('.q-desc')?.value||'',spec:r.querySelector('.q-spec')?.value||'',imgBase64:r.querySelector('.q-img-data')?.value||'',qty:parseFloat(r.querySelector('.q-qty')?.value)||0,price:parseFloat(r.querySelector('.q-price')?.value)||0,invId:r.querySelector('.q-invid')?.value||''});});const terms=[];document.querySelectorAll('#q-terms input[type=text]').forEach(i=>{if(i.value.trim())terms.push(i.value.trim());});const g=id=>document.getElementById(id);return{id:g('q-no')?.value||'QUO-'+String(qNum).padStart(6,'0'),client:g('q-client')?.value||__('Unknown'),phone:g('q-phone')?.value||'',email:g('q-email')?.value||'',date:g('q-date')?.value||'',validUntil:g('q-valid')?.value||'',preparedBy:g('q-by')?.value||'',total:parseFloat(raw.replace('EGP ','').replace(/,/g,''))||0,status:'pending',_items:items,_tax:g('q-tax-cb')?.checked!==false,_ship:parseFloat(g('q-ship')?.value)||0,_inst:g('q-inst-cb')?.checked!==false,_instVal:parseFloat(g('q-inst')?.value)||0,_disc:g('q-disc-cb')?.checked===true,_discVal:parseFloat(g('q-disc')?.value)||0,_terms:terms};}
function _qNormName(s){return String(s||'').trim().toLowerCase();}
function _qStripGenLines(s){
    return String(s||'').split('\n').filter(l=>{
        const t=l.trim();
        return t && !(t.startsWith('Category:')||t.startsWith('Unit:')||t.startsWith('التصنيف:')||t.startsWith('الوحدة:'));
    }).join('\n').trim();
}
/* Spec §3.3: each line writes back to the inventory record it came from
   (invId → normalized name → create). Only real changes are written, and
   each changed field is stamped in _local so a later website sync (§3.5)
   keeps the local value. */
async function qWriteBackInventory(qrec){
    if(!qrec||!qrec._items||!qrec._items.length)return;
    if(!db.inventory)db.inventory=[];
    let changed=false;
    for(const it of qrec._items){
        if(!it.desc||!it.desc.trim())continue;
        let idx=-1;
        if(it.invId)idx=db.inventory.findIndex(x=>x.id===it.invId);
        if(idx<0)idx=db.inventory.findIndex(x=>_qNormName(x.name)===_qNormName(it.desc));
        if(idx<0){
            db.inventory.push({id:Date.now().toString()+'_'+Math.random().toString(36).slice(2,6),name:it.desc,sku:'',category:'',unit:'pcs',costPrice:0,salePrice:it.price||0,currentStock:it.qty||0,minStock:0,location:'',supplier:'',description:it.spec||'',imgBase64:it.imgBase64||'',created:_isoToday()});
            changed=true;
            continue;
        }
        const inv=db.inventory[idx];
        const now=Date.now();
        const set=(f,v)=>{if(inv[f]===v)return;if(!inv._local)inv._local={};inv[f]=v;inv._local[f]=now;changed=true;};
        set('name',it.desc);
        const spec=_qStripGenLines(it.spec);
        if(spec)set('description',spec);
        if(Number.isFinite(it.price))set('salePrice',it.price);
        if(it.imgBase64)set('imgBase64',it.imgBase64);
    }
    if(changed){await saveDB('inventory');logActivity('update',`${qrec.id} → inventory updated`);}
}
async function _pushQuotation(rec){
    const i=db.quotations.findIndex(x=>x.id===rec.id);if(i>=0)db.quotations[i]=rec;else db.quotations.push(rec);await saveDB('quotations');
    await qWriteBackInventory(rec);
    addNotification(i>=0?'update':'add',(i>=0?__('Quotation Updated'):__('Quotation Created')),`#${rec.id} — ${rec.client}, EGP ${(rec.total||0).toLocaleString()}`);autoRegisterCustomer(rec.client, rec.phone, rec.email||'');_refreshView();
}
async function qSaveOnly(btn){if(qSaveOnly._busy)return;qSaveOnly._busy=true;try{showBtnSpinner(btn,__('Saving...'));const rec=qCollect();await _pushQuotation(rec);toast(__('Quotation saved'));downloadQuotationPDF(rec.id);if(btn){btn.textContent=__('Saved!');btn.style.background='#2E7D32';btn.disabled=false;setTimeout(()=>{btn.textContent=__('Save Only');btn.style.background='#e65100';},2000);}}finally{qSaveOnly._busy=false;}}
// MOBILE (≤768px): after Done saves, offer the two actions people actually
// need on a phone — send the quotation to the client on WhatsApp or grab the
// PDF — instead of the desktop print dialog. Own overlay (z 13500, above the
// wizard 12000) so closing it never touches app-modal-shell state.
function qOpenDoneSheet(rec){
    document.getElementById('q-done-overlay')?.remove();
    const ov=document.createElement('div');
    ov.id='q-done-overlay';
    const num=esc(rec.id||'');
    const client=esc(rec.client||'');
    const phoneHint=rec.phone?esc(rec.phone):__('No phone number saved for this client');
    ov.innerHTML=`<div id="q-done-sheet">
      <div id="q-done-grip"></div>
      <div id="q-done-title">✓ ${__('Quotation saved')}</div>
      <div id="q-done-sub">${__('Quotation')} #${num} — ${client} · ${phoneHint}</div>
      <button id="q-done-wa" onclick="qDoneWhatsApp()">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg>
        <span>${__('Send via WhatsApp')}</span>
      </button>
      <button id="q-done-pdf" onclick="qDonePDF()">⬇ <span>${__('Download PDF')}</span></button>
      <button id="q-done-later" onclick="qCloseDoneSheet()">${__('Close')}</button>
    </div>`;
    ov.addEventListener('mousedown',e=>{ if(e.target===ov) qCloseDoneSheet(); });
    document.body.appendChild(ov);
}
function qCloseDoneSheet(){
    document.getElementById('q-done-overlay')?.remove();
    document.body.style.overflow=''; // the modal shell is already closed here
}
function qDoneWhatsApp(){
    const rec=db.quotations.find(x=>x.id===qDoneId)||{phone:''};
    qCloseDoneSheet();
    sendWhatsApp(rec.phone,'Quotation',qDoneId);
}
function qDonePDF(){
    qCloseDoneSheet();
    downloadQuotationPDF(qDoneId);
}
async function qSaveAndPrint(){
    if(qSaveAndPrint._busy) return; // reentrancy guard — a re-fired invocation once duplicated records and overwrote real ones
    qSaveAndPrint._busy=true;
    try{
    const rec=qCollect();
    await _pushQuotation(rec);
    // Mobile wizard: saving ends the flow — close the sheet, then offer
    // WhatsApp / PDF instead of the desktop print dialog.
    if(window.matchMedia('(max-width:768px)').matches){
        toast(__('Quotation saved')); closeModalShell();
        qDoneId=rec.id;
        setTimeout(()=>qOpenDoneSheet(rec),60); // let the shell teardown paint first
        return;
    }
    _lss('printQuotationData', JSON.stringify(rec));
    const client=(rec.client||__('Client')).trim().replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g,'');
    const num=(rec.id||'000').replace(/\//g,'-');
    const date=(rec.date||'').replace(/-/g,'').replace(/\//g,'');
    _printViaFrame('print/Quotation.html', rec.id, client+'_QUO-'+num+'_'+date);
    }finally{ qSaveAndPrint._busy=false; }
}
// Manual print fallback: open the filled template in a new tab (print=false),
// for browsers where the hidden iframe's print() is blocked.
function qPrintPreview(){
    const rec = qCollect();
    _lss('printQuotationData', JSON.stringify(rec));
    _openPrintPreview('print/Quotation.html', rec.id || 'PREVIEW');
}

function duplicateQuotation(id){const orig=db.quotations.find(x=>x.id===id);if(!orig)return;qNum++;_lss('lastQuotationNum',qNum);const copy=JSON.parse(JSON.stringify(orig));delete copy.id;const _t=new Date();    copy.date=_isoDate(_t);delete copy.validUntil;openQuotationModal(copy);}

async function downloadQuotationPDF(id){await _downloadDocPDF('quotation', id, 'quotation.pdf');}

// ═══ Send the quotation to the client through the system WhatsApp module ═══
// Saves (so the PDF matches what's on screen), then POSTs the PDF as a real
// WhatsApp document to the client's number via the linked device, and opens
// the synced conversation in the WhatsApp inbox. Falls back to the download+
// navigator.share path when the worker isn't connected.
async function qSendWhatsApp(btn){
    if(qSendWhatsApp._busy)return; qSendWhatsApp._busy=true;
    const old=btn?btn.innerHTML:null;
    if(btn){showBtnSpinner(btn,__('Sending...'));}
    try{
        const rec=qCollect();
        await _pushQuotation(rec);
        const phone=(rec.phone||'').replace(/[^0-9]/g,'');
        if(!phone){toast(__('No phone number for this client — add it first'),'warn');return;}
        const num=phone.startsWith('01')?'2'+phone:phone;
        // 1. fetch the freshly built server-side PDF
        const t=DbClient.getToken();
        const r=await fetch('/api/pdf/quotation/'+encodeURIComponent(rec.id),{headers:{'x-auth-token':t}});
        if(!r.ok){toast(__('Failed to generate PDF'),'error');return;}
        const b=await r.blob();
        const buf=await b.arrayBuffer();
        let b64='';const bytes=new Uint8Array(buf);const chunk=0x8000;
        for(let i=0;i<bytes.length;i+=chunk){b64+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));}
        b64=btoa(b64);
        // 2. send as a document through the linked device
        let sent=false;
        try{
            const sr=await DbClient.fetch('/api/whatsapp/linked-device/send-media',{method:'POST',body:JSON.stringify({
                to:num,
                media:b64,
                mimetype:'application/pdf',
                filename:`Quotation-${rec.id}.pdf`
            })});
            sent=!!(sr&&sr.ok);
            if(!sent&&sr&&sr.error)console.warn('[QUO] wa send-media:',sr.error);
        }catch(e){console.warn('[QUO] wa send-media failed',e);}
        if(sent){
            toast(__('Quotation PDF sent via WhatsApp'));
            // 3. open the conversation in the WhatsApp module
            if(typeof showSection==='function'){showSection('whatsapp');
                setTimeout(()=>{try{if(typeof _waSelectConv==='function')_waSelectConv(num);}catch(_){}}
                ,1200);}
        }else{
            // Worker down or not connected: still deliver something useful.
            const f=new File([b],`Quotation-${rec.id}.pdf`,{type:'application/pdf'});
            if(navigator.share&&navigator.canShare&&navigator.canShare({files:[f]})){
                try{await navigator.share({files:[f],title:`Quotation ${rec.id}`});}catch(_){}
            }else{
                const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=`Quotation-${rec.id}.pdf`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(a.href);
                toast(__('WhatsApp not connected — PDF downloaded instead'),'warn');
            }
        }
    }catch(e){toast(__('Error: ')+e.message,'error');}
    finally{qSendWhatsApp._busy=false;if(btn&&old){btn.innerHTML=old;}}
}

// ═══ MOBILE STEPPER WIZARD (≤768px only — same pattern as the invoice one; desktop keeps the full sheet) ═══
// Reuses the exact same DOM as desktop: CSS shows one .inv-step at a time,
// so every existing function (qCalc, pickInventoryItem, AI fill…) works.
function qInitWizard(){
    const card=document.getElementById('quotation-modal-card');
    if(!card)return;
    const bar=document.createElement('div');
    bar.className='inv-wiz-actions no-print-in-modal';
    bar.style.display='none';
    bar.innerHTML=`
      <div class="inv-wiz-actions-s1">
        <button onclick="showAIAssistant('quotation')">✨ ${__('AI Fill')}</button>
      </div>
      <div class="inv-wiz-actions-s2">
        <button onclick="openInventoryPicker('quotation')">📦 ${__('Inventory')}</button>
        <button onclick="qAddRow()">＋ ${__('Add Item')}</button>
        <button onclick="qRemoveRow()">− ${__('Remove')}</button>
      </div>
      <div class="inv-wiz-actions-s3">
        <button onclick="showAIAssistant('quotation')">✨ ${__('AI Fill')}</button>
        <button onclick="qSaveOnly(this)" class="inv-wa">💾 ${__('Save Only')}</button>
      </div>`;
    const outer=card.parentElement;
    outer.insertBefore(bar, card);
    if(!card.querySelector('.inv-wiz-nav')){
        const nav=document.createElement('div');
        nav.className='inv-wiz-nav no-print-in-modal';
        nav.innerHTML=`
          <button class="inv-wiz-back" onclick="qPrevStep()">← ${__('Back')}</button>
          <div class="inv-wiz-nav-err"></div>
          <button class="inv-wiz-next" onclick="qNextStep()">${__('Next')} →</button>
          <button class="inv-wiz-done" onclick="qSaveAndPrint()">✓ ${__('Done')}</button>`;
        card.appendChild(nav);
    }
    if(window.matchMedia('(max-width:768px)').matches) qShowStep(1);
}
function qCurStep(){
    const s=document.querySelector('.inv-wiz-card .inv-step:not([hidden])');
    if(!s)return 1;
    const m=s.className.match(/inv-step-(\d)/);
    return m?+m[1]:1;
}
function qShowStep(n){
    if(!window.matchMedia('(max-width:768px)').matches) return;
    n=Math.max(1,Math.min(3,n));
    const card=document.getElementById('quotation-modal-card');
    if(!card)return;
    card.querySelectorAll('.inv-step').forEach(s=>{ s.hidden=(s.className.indexOf('inv-step-'+n)<0); });
    document.querySelectorAll('.inv-wiz-dot').forEach(d=>{ d.classList.toggle('active',+d.dataset.s===n); d.classList.toggle('done',+d.dataset.s<n); });
    document.querySelectorAll('.inv-wiz-actions [class*=inv-wiz-actions-s]').forEach(g=>{ g.style.display=(g.className.indexOf('s'+n)>=0)?'flex':'none'; });
    const nb=card.querySelector('.inv-wiz-back'), nx=card.querySelector('.inv-wiz-next'), dn=card.querySelector('.inv-wiz-done'), err=card.querySelector('.inv-wiz-nav-err');
    if(nb)nb.hidden=(n===1);
    if(nx)nx.hidden=(n===3);
    if(dn)dn.hidden=(n!==3);
    if(err){err.textContent='';}
    const bar=document.querySelector('.inv-wiz-actions');
    if(bar)bar.style.display='flex';
    const prog=document.querySelector('.inv-wiz-progress');
    if(prog)prog.style.display='block';
    const sc=document.querySelector('.app-modal-overlay-scroll');
    if(sc)sc.scrollTop=0;
    const ov=document.getElementById('app-modal-overlay');
    if(ov)ov.scrollTop=0;
}
function qValidateStep(n){
    const g=id=>document.getElementById(id);
    if(n===1){
        const c=(g('q-client')?.value||'').trim();
        if(!c){const el=g('q-client');if(el)el.focus();return __('Client name is required');}
    }
    if(n===2){
        const rows=[...document.querySelectorAll('#q-items tbody tr')];
        const has=rows.some(r=>(r.querySelector('.q-desc')?.value||'').trim()&&(parseFloat(r.querySelector('.q-qty')?.value)||0)>0);
        if(!has)return __('Add at least one item with quantity');
    }
    return '';
}
function qNextStep(){
    const n=qCurStep();
    const err=qValidateStep(n);
    if(err){
        const el=document.querySelector('.inv-wiz-card .inv-wiz-nav-err');
        if(el){el.textContent=err;el.style.color='#e65100';}
        toast(err);
        return;
    }
    qShowStep(n+1);
}
function qPrevStep(){ qShowStep(qCurStep()-1); }

// ═══════════════════════════════════════════
// LIVE VIEW REFRESH
// ═══════════════════════════════════════════