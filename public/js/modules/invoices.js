// ██  INVOICE MODAL
// ═══════════════════════════════════════════
let invNum=parseInt(_ls('lastInvoiceNum'))||1502268;
function openInvoiceModal(existing){
    if(!existing){invNum++;_lss('lastInvoiceNum',invNum);}
    const waRef=!existing?_popWaCustomerRef():null;
    const rec=existing||(waRef?{client:waRef.name||'',phone:waRef.phone||''}:{}), t=new Date();
    const items=rec._items||[{desc:'',qty:1,price:0}];
    openModalShell(`<div style="position:relative;width:100%;max-width:900px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;">
        <button onclick="openInventoryPicker('invoice')" class="inv-wiz-step2only" style="${B('#6a1b9a')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg> ${__('From Inventory')}</button>
        <button onclick="invAddRow()" style="${B('#4CAF50')}">${__('+ Add Item')}</button>
        <button onclick="invRemoveRow()" class="inv-wiz-step2only" style="${B('#f44336')}">${__('− Remove')}</button>
        <button onclick="invSaveAndPrint()" class="inv-wiz-saveonly" style="${B('#1A4325')}">${__('Print & Save')}</button>
        <button onclick="invSaveOnly(this)" class="inv-wiz-saveonly" style="${B('#e65100')}">${__('Save Only')}</button>
        <button onclick="showAIAssistant('invoice')" style="${B('#9c27b0')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M12 2Q12 9 16 12Q12 15 12 22Q12 15 8 12Q12 9 12 2Z"/></svg> ${__('AI')}</button>
        <button onclick="openCostCalculator()" style="${B('#1565C0')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/><line x1="17" y1="17" x2="22" y2="17"/></svg> ${__('Cost Calc')}</button>
      </div>
      <div class="inv-wiz-progress no-print-in-modal" style="display:none;">
        <div class="inv-wiz-steps">
          <div class="inv-wiz-dot active" data-s="1" onclick="invShowStep(1)"><span>1</span><label>${__('Client')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="2" onclick="invShowStep(2)"><span>2</span><label>${__('Items')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="3" onclick="invShowStep(3)"><span>3</span><label>${__('Review')}</label></div>
        </div>
      </div>
      <div id="invoice-modal-card" class="inv-wiz-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;">
        <div style="height:8px;background:linear-gradient(to right,#0b2414,#4CAF50);"></div>
        <div style="padding:15px 40px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1px solid var(--border-color,#eee);">
          <div><div style="color:#1A4325;font-size:21px;font-weight:700;margin-bottom:4px;">${__('Optech IT Solutions')}</div><div style="font-size:12px;color:var(--text-muted,#666);line-height:1.6;">${__('21/2 Oriana Mall, El Mokattam<br>Mokattam • 11693 • Cairo<br>+20 1121450646 • info@optech-eg.com')}</div></div>
          <div style="text-align:center;"><div style="color:#1A4325;letter-spacing:4px;font-size:32px;font-weight:700;">${__('INVOICE')}</div></div>
          <div style="text-align:right;"><img src="optech-green-dot copy 2.png" alt="" style="width:80px;height:auto;" onerror="this.style.display='none'"></div>
        </div>
        <div class="inv-step inv-step-1" style="padding:15px 40px;display:flex;justify-content:space-between;background:var(--bg-gray,#fcfcfc);">
          <div><div style="color:#1A4325;font-size:14px;font-weight:700;margin-bottom:8px;border-bottom:2px solid #2E7D32;display:inline-block;padding-bottom:2px;">${__('Bill To')}</div>
            <input id="inv-client" type="text" value="${esc(rec.client||'')}" placeholder="${__('Client Name')}" oninput="pickCustomerSuggest(this,{phone:'inv-phone'})" onblur="setTimeout(pickCustomerHide,150)" style="${FLD('280px')}font-weight:700;">
            <input id="inv-phone"  type="text" value="${rec.phone||''}"  placeholder="${__('Phone')}" style="${FLD('280px')}margin-top:4px;"></div>
          <div style="text-align:right;">${metaRow('inv-no',rec.id||String(invNum).padStart(9,'0'),__('Invoice No'))}${metaRow('inv-date',rec.date||_isoDate(t),__('Invoice Date'))}${metaRow('inv-due',rec.due||'',__('Due Date'))}</div>
        </div>
        <div class="inv-step inv-step-2 no-print" style="padding:0;">
        <table id="inv-items" style="width:calc(100% - 80px);margin:10px 40px;border-collapse:collapse;"><thead><tr><th style="${TH()}width:28px;"></th><th style="${TH()}width:46%">${__('Description')}</th><th style="${TH()}width:10%">${__('Qty')}</th><th style="${TH()}width:18%">${__('Unit Price')}</th><th style="${TH()}width:18%">${__('Amount')}</th></tr></thead><tbody>${items.map(it=>invRowHTML(it.desc,it.qty,it.price)).join('')}</tbody></table>
        </div>
        <div class="inv-step inv-step-3 no-print" style="padding:10px 40px;display:flex;justify-content:space-between;">
          <div style="width:55%;"><div style="color:#1A4325;font-weight:700;font-size:13px;margin-bottom:8px;">${__('Terms & Conditions')}</div><div id="inv-terms">${(rec._terms||['ضمان الشاشات التفاعلية 3 سنوات من تاريخ التسليم/التركيب.','ضمان قطع الغيار 6 اشهر من تاريخ التسليم/التركيب.','ضمان البروجيكتور وشاشات العرض 1 سنة من تاريخ التسليم/التركيب.','ضمان الاجهزة المجددة 6 أشهر من تاريخ التسليم/التركيب.','ضمان اعمال الصيانة 6 أشهر من تاريخ التسليم/التركيب.','الضمان لا يشمل العطب نتيجة مشكلة فنية كهربائية أخرى بالجهاز.','الضمان لا يشمل الكسر أو مشاكل التركيب الخاطئ بمعرفة العميل.','في حالة الاستبدال أو الاسترجاع يرجى الاحتفاظ بهذه الوثيقة.']).map(t=>invTermLine(t)).join('')}</div><div class="no-print-in-modal" style="margin-top:5px;"><button onclick="invAddTerm()" style="background:#D6F0E0;border:1px solid #2E7D32;color:#1A4325;padding:2px 8px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:700;">${__('+ Add Term')}</button></div></div>
          <div style="width:35%;">${tRow(__('Subtotal'),'<span id="inv-sub">0.00</span>')}${tRowCb('inv-disc-cb',__('Discount'),numInput('inv-disc',rec._discVal||0,'invCalc()'),rec._disc===true)}<div id="inv-tax-row" style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border-color,#eee);font-size:13px;"><span id="inv-tax">0.00</span><label style="display:flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" id="inv-tax-cb" ${rec._tax!==false?'checked':''} onchange="invCalc()"> ${__('VAT (14%)')}</label></div>${tRow(__('Shipping'),numInput('inv-ship',rec._ship||0,'invCalc()'))}${tRowCb('inv-inst-cb',__('Installation'),numInput('inv-inst',rec._instVal||0,'invCalc()'),rec._inst!==false)}<div style="display:flex;justify-content:space-between;align-items:center;background:var(--card-bg,#D6F0E0);padding:8px;margin-top:5px;font-weight:700;font-size:15px;color:#1A4325;"><span id="inv-grand">EGP 0.00</span><span>${__('TOTAL')}</span></div><div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:2px solid var(--border-color,#ccc);margin-top:8px;font-size:13px;">${numInput('inv-paid',rec._paid||0,'invCalc()')}<span style="font-weight:600;color:#2E7D32;">${__('Paid')}</span></div><div style="display:flex;justify-content:space-between;align-items:center;background:var(--bg-gray,#fff8e1);padding:8px;margin-top:2px;font-weight:700;font-size:14px;"><span id="inv-balance" style="color:#e65100;">EGP 0.00</span><span style="color:#e65100;">${__('Balance Due')}</span></div><div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-top:1px dashed var(--border-color,#ddd);margin-top:4px;font-size:12px;"><input type="text" id="inv-next-pay" value="${rec._nextPayment||''}" placeholder="${__('Date / Amount')}" style="width:130px;border:1px solid var(--border-color,#ddd);padding:3px 6px;border-radius:4px;text-align:center;font-size:12px;font-family:inherit;"><span style="color:var(--text-muted,#888);">${__('Next Payment')}</span></div></div>
        </div>
        <div class="inv-step inv-step-3 no-print" style="padding:10px 40px 28px;text-align:center;display:flex;flex-direction:column;align-items:center;"><div style="position:relative;width:220px;padding-top:16px;"><img src="Signature.png" alt="" style="width:150px;height:auto;margin-bottom:-10px;position:relative;z-index:1;" onerror="this.style.display='none'"><div style="border-top:2px solid #1A4325;width:100%;padding-top:5px;font-weight:700;font-size:13px;">${__('Authorized Signature')}</div></div></div>
      </div></div>`);
    ['inv-inst-cb','inv-disc-cb'].forEach(id=>{const el=document.getElementById(id);if(el)el.onchange=invCalc;});
    invCalc(); makeTableDraggable('inv-items', invCalc); makeSortable('inv-terms');
    invInitWizard();
}
// ═══ MOBILE STEPPER WIZARD (≤768px only — desktop keeps the full sheet) ═══
// Reuses the exact same DOM as desktop: CSS shows one .inv-step at a time,
// so every existing function (invCalc, pickInventoryItem, AI fill…) works.
function invInitWizard(){
    const card=document.getElementById('invoice-modal-card');
    if(!card)return;
    // Mobile helper bar: same actions, grouped by step. Cost Calc opens as
    // its own overlay above the wizard, so it is available on every step.
    const bar=document.createElement('div');
    bar.className='inv-wiz-actions no-print-in-modal';
    bar.style.display='none';
    bar.innerHTML=`
      <div class="inv-wiz-actions-s1">
        <button onclick="showAIAssistant('invoice')">✨ ${__('AI Fill')}</button>
      </div>
      <div class="inv-wiz-actions-s2">
        <button onclick="openInventoryPicker('invoice')">📦 ${__('Inventory')}</button>
        <button onclick="invAddRow()">＋ ${__('Add Item')}</button>
        <button onclick="invRemoveRow()">− ${__('Remove')}</button>
        <button onclick="openCostCalculator()">🧮 ${__('Cost Calc')}</button>
      </div>
      <div class="inv-wiz-actions-s3">
        <button onclick="showAIAssistant('invoice')">✨ ${__('AI Fill')}</button>
        <button onclick="invSaveOnly(this)" class="inv-wa">💾 ${__('Save Only')}</button>
      </div>`;
    const outer=card.parentElement;
    outer.insertBefore(bar, card);
    // Desktop keeps the full inline toolbar; mobile hides it via CSS.
    if(!card.querySelector('.inv-wiz-nav')){
        const nav=document.createElement('div');
        nav.className='inv-wiz-nav no-print-in-modal';
        nav.innerHTML=`
          <button class="inv-wiz-back" onclick="invPrevStep()">← ${__('Back')}</button>
          <div class="inv-wiz-nav-err"></div>
          <button class="inv-wiz-next" onclick="invNextStep()">${__('Next')} →</button>
          <button class="inv-wiz-done" onclick="invSaveAndPrint()">✓ ${__('Done')}</button>`;
        card.appendChild(nav);
    }
    // Returning to the wizard after inventory/AI pickers rebuilds the modal —
    // re-apply step visibility so the mobile helper bar targets the right step.
    // Shared by every wizard modal (invoices installed it first — script order).
    if(!window._wizShellPatched){
        window._wizShellPatched=true;
        const shellClose=closeModalShell;
        window._wizOnModalReopen=function(){
            const c=document.querySelector('.inv-wiz-card'); if(!c) return;
            const fn={ 'invoice-modal-card':function(){ invShowStep(invCurStep()); },
                       'quotation-modal-card':function(){ if(typeof qShowStep==='function') qShowStep(qCurStep()); },
                       'receipt-modal-card':function(){ if(typeof recShowStep==='function') recShowStep(recCurStep()); } }[c.id];
            if(fn) fn();
        };
        window.closeModalShell=function(){ shellClose(); window._wizOnModalReopen(); };
        const _pick=pickInventoryItem;
        window.pickInventoryItem=function(id,mode){ _pick(id,mode); if(mode==='invoice') invShowStep(2); else if(mode==='quotation') qShowStep(2); };
    }
    if(window.matchMedia('(max-width:768px)').matches) invShowStep(1);
}
function invCurStep(){
    const s=document.querySelector('.inv-wiz-card .inv-step:not([hidden])');
    if(!s)return 1;
    const m=s.className.match(/inv-step-(\d)/);
    return m?+m[1]:1;
}
function invShowStep(n){
    // Desktop uses the full sheet — wizard chrome is mobile-only (≤768px).
    if(!window.matchMedia('(max-width:768px)').matches) return;
    n=Math.max(1,Math.min(3,n));
    const card=document.getElementById('invoice-modal-card');
    if(!card)return;
    card.querySelectorAll('.inv-step').forEach(s=>{ s.hidden=(s.className.indexOf('inv-step-'+n)<0); });
    document.querySelectorAll('.inv-wiz-dot').forEach(d=>{ d.classList.toggle('active',+d.dataset.s===n); d.classList.toggle('done',+d.dataset.s<n); });
    document.querySelectorAll('.inv-wiz-actions [class*=inv-wiz-actions-s]').forEach(g=>{ g.style.display=(g.className.indexOf('s'+n)>=0)?'flex':'none'; });
    const nb=card.querySelector('.inv-wiz-back'), nx=card.querySelector('.inv-wiz-next'), dn=card.querySelector('.inv-wiz-done'), err=card.querySelector('.inv-wiz-nav-err');
    if(nb)nb.hidden=(n===1);
    if(nx)nx.hidden=(n===3);
    if(dn)dn.hidden=(n!==3);
    if(err){err.textContent='';}
    const isMobile=window.matchMedia('(max-width:768px)').matches;
    const bar=document.querySelector('.inv-wiz-actions');
    if(bar)bar.style.display=isMobile?'flex':'none';
    const prog=document.querySelector('.inv-wiz-progress');
    if(prog)prog.style.display=isMobile?'block':'none';
    const sc=document.querySelector('.app-modal-overlay-scroll');
    if(sc)sc.scrollTop=0;
    const ov=document.getElementById('app-modal-overlay');
    if(ov)ov.scrollTop=0;
}
function invValidateStep(n){
    const g=id=>document.getElementById(id);
    if(n===1){
        const c=(g('inv-client')?.value||'').trim();
        if(!c){const el=g('inv-client');if(el)el.focus();return __('Client name is required');}
    }
    if(n===2){
        const rows=[...document.querySelectorAll('#inv-items tbody tr')];
        const has=rows.some(r=>(r.querySelector('.inv-desc')?.value||'').trim()&&(parseFloat(r.querySelector('.inv-qty')?.value)||0)>0);
        if(!has)return __('Add at least one item with quantity');
    }
    return '';
}
function invNextStep(){
    const n=invCurStep();
    const err=invValidateStep(n);
    if(err){
        const el=document.querySelector('.inv-wiz-card .inv-wiz-nav-err');
        if(el){el.textContent=err;el.style.color='#e65100';}
        toast(err);
        return;
    }
    invShowStep(n+1);
}
function invPrevStep(){ invShowStep(invCurStep()-1); }
// ═══ CUSTOMER AUTOCOMPLETE (shared by the invoice/quotation/receipt wizards) ═══
// Typing in a client field suggests registered customers (db.customers);
// picking one fills the paired phone/email fields. Free typing still wins —
// the list never blocks manual entry (autoRegisterCustomer handles new names).
function pickCustomerSuggest(input, fields){
    fields=fields||{};
    document.getElementById('cust-suggest-list')?.remove();
    const q=(input.value||'').trim().toLowerCase();
    if(!q)return;
    const list=(db.customers||[]).filter(c=>{
        const hay=((c.name||'')+' '+(c.phone||'')+' '+(c.company||'')).toLowerCase();
        return hay.includes(q);
    }).slice(0,6);
    if(!list.length)return;
    const rect=input.getBoundingClientRect();
    const box=document.createElement('div');
    box.id='cust-suggest-list';
    box.style.cssText='position:fixed;z-index:13000;background:var(--card-bg,#fff);border:1px solid var(--border-color,#ddd);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.18);max-height:240px;overflow-y:auto;';
    box.style.left=rect.left+'px';
    box.style.width=Math.max(rect.width,220)+'px';
    box.style.top=(rect.bottom+4)+'px';
    box.innerHTML=`<div style="padding:5px 12px;font-size:10px;font-weight:700;color:var(--text-muted,#999);border-bottom:1px solid var(--border-color,#eee);">${__('Registered customers')}</div>`+
      list.map((c,i)=>`
      <div data-ci="${i}" style="padding:9px 12px;cursor:pointer;border-bottom:1px solid var(--border-color,#eee);display:flex;justify-content:space-between;align-items:center;gap:8px;" onmouseover="this.style.background='#f0faf4'" onmouseout="this.style.background='var(--card-bg,#fff)'"><div><div style="font-size:13px;font-weight:700;color:var(--text-color,#333);">${esc(c.name||'')}</div>${c.company?`<div style="font-size:11px;color:var(--text-muted,#999);">${esc(c.company)}</div>`:''}</div><div style="font-size:12px;color:#2E7D32;direction:ltr;white-space:nowrap;">${esc(c.phone||'')}</div></div>`).join('');
    // mousedown (not click) so selection happens before the input's blur.
    box.addEventListener('mousedown',e=>{
        const row=e.target.closest('[data-ci]');if(!row)return;
        e.preventDefault();
        const c=list[+row.dataset.ci];
        input.value=c.name||'';
        if(fields.phone){const p=document.getElementById(fields.phone);if(p)p.value=c.phone||'';}
        if(fields.email){const em=document.getElementById(fields.email);if(em)em.value=c.email||'';}
        box.remove();
    });
    document.body.appendChild(box);
}
function pickCustomerHide(){ document.getElementById('cust-suggest-list')?.remove(); }
// One global disposer: any scroll outside the list, resize or Escape closes it.
if(!window._custSuggestInit){
    window._custSuggestInit=true;
    document.addEventListener('scroll',e=>{ if(e.target&&e.target.id!=='cust-suggest-list') pickCustomerHide(); },true);
    window.addEventListener('resize',pickCustomerHide);
    document.addEventListener('keydown',e=>{ if(e.key==='Escape') pickCustomerHide(); });
}
function invRowHTML(desc,qty,price){ const inS=`width:100%;border:none;padding:5px;font-size:13px;background:var(--card-bg,#f9f9f9);border-radius:3px;font-family:inherit;`; return `<tr class="inv-item-row"><td style="${TD()}text-align:center;padding:7px 2px;width:28px;">${DRAG_HANDLE()}</td><td style="${TD()}"><input type="text" class="inv-desc" value="${(desc||'').replace(/"/g,'&quot;')}" placeholder="${__('Product description...')}" style="${inS}text-align:right;"></td><td style="${TD()}"><input type="number" class="inv-qty" value="${qty||1}" oninput="invCalc()" style="${inS}text-align:center;"></td><td style="${TD()}"><input type="number" class="inv-price" value="${price||0}" oninput="invCalc()" style="${inS}text-align:center;"></td><td class="inv-total-cell" style="${TD()}font-weight:700;text-align:center;font-size:14px;">0.00</td></tr>`; }
function invTermLine(text){ return `<div class="term-item" style="display:flex;align-items:center;gap:4px;margin-bottom:2px;"><span class="drag-handle no-print-in-modal" draggable="true" style="cursor:grab;font-size:13px;color:#999;user-select:none;padding:0 4px;touch-action:none;">⠿</span><button class="no-print-in-modal" onclick="this.parentElement.remove()" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:13px;padding:0 2px;">×</button><span style="color:var(--text-muted,#999);">•</span><input type="text" value="${(text||'').replace(/"/g,'&quot;')}" style="border:none;background:transparent;width:100%;font-size:11px;color:var(--text-muted,#555);padding:2px;font-family:inherit;outline:none;"></div>`; }
function invAddRow(){document.querySelector('#inv-items tbody').insertAdjacentHTML('beforeend',invRowHTML('',1,0));}
function invRemoveRow(){const r=document.querySelectorAll('#inv-items tbody tr');if(r.length>1){r[r.length-1].remove();invCalc();}}
function invAddTerm(){document.getElementById('inv-terms').insertAdjacentHTML('beforeend',invTermLine(''));}
function invCalc(){let sub=0;document.querySelectorAll('#inv-items tbody tr').forEach(r=>{const q=parseFloat(r.querySelector('.inv-qty')?.value)||0,p=parseFloat(r.querySelector('.inv-price')?.value)||0,v=q*p;const c=r.querySelector('.inv-total-cell');if(c)c.textContent=v.toLocaleString(undefined,{minimumFractionDigits:2});sub+=v;});const g=id=>document.getElementById(id);const taxCb=g('inv-tax-cb');const taxChecked=taxCb?.checked||false;const disc=g('inv-disc-cb')?.checked?(parseFloat(g('inv-disc')?.value)||0):0,tax=taxChecked?Math.max(0,sub-disc)*TAX_RATE:0,inst=g('inv-inst-cb')?.checked?(parseFloat(g('inv-inst')?.value)||0):0,ship=parseFloat(g('inv-ship')?.value)||0,tot=sub-disc+tax+ship+inst,paid=parseFloat(g('inv-paid')?.value)||0,balance=tot-paid,f=n=>n.toLocaleString(undefined,{minimumFractionDigits:2});if(g('inv-sub'))g('inv-sub').textContent=f(sub);if(g('inv-tax'))g('inv-tax').textContent=f(tax);if(g('inv-grand'))g('inv-grand').textContent='EGP '+f(tot);if(g('inv-balance')){g('inv-balance').textContent='EGP '+f(balance);g('inv-balance').style.color=balance<=0?'#2E7D32':'#e65100';}}
function invCollect(){const raw=document.getElementById('inv-grand')?.textContent||'0';const items=[];document.querySelectorAll('#inv-items tbody tr').forEach(r=>{items.push({desc:r.querySelector('.inv-desc')?.value||'',qty:parseFloat(r.querySelector('.inv-qty')?.value)||0,price:parseFloat(r.querySelector('.inv-price')?.value)||0});});const terms=[];document.querySelectorAll('#inv-terms input[type=text]').forEach(i=>{if(i.value.trim())terms.push(i.value.trim());});const g=id=>document.getElementById(id);return{id:g('inv-no')?.value||String(invNum).padStart(9,'0'),client:g('inv-client')?.value||__('Unknown'),phone:g('inv-phone')?.value||'',date:g('inv-date')?.value||'',due:g('inv-due')?.value||'',total:parseFloat(raw.replace('EGP ','').replace(/,/g,''))||0,_items:items,_tax:g('inv-tax-cb')?.checked!==false,_ship:parseFloat(g('inv-ship')?.value)||0,_inst:g('inv-inst-cb')?.checked!==false,_instVal:parseFloat(g('inv-inst')?.value)||0,_disc:g('inv-disc-cb')?.checked===true,_discVal:parseFloat(g('inv-disc')?.value)||0,_paid:parseFloat(g('inv-paid')?.value)||0,_nextPayment:g('inv-next-pay')?.value||'',_terms:terms};}
async function _pushInvoice(rec){const i=db.invoices.findIndex(x=>x.id===rec.id);if(i>=0)db.invoices[i]=rec;else db.invoices.push(rec);await saveDB('invoices');if(rec._items&&rec._items.length){let added=0;for(const it of rec._items){if(!it.desc)continue;const exists=db.inventory.find(inv=>inv.name.toLowerCase()===it.desc.toLowerCase());if(!exists){db.inventory.push({id:Date.now().toString()+'_'+Math.random().toString(36).slice(2,6),name:it.desc,sku:'',category:'',unit:'pcs',costPrice:0,salePrice:it.price||0,currentStock:it.qty||0,minStock:0,location:'',supplier:'',description:'',imgBase64:'',created:_isoToday()});added++;}}if(added){await saveDB('inventory');logActivity('add',`${added} item(s) auto-added to inventory from invoice ${rec.id}`);}}addNotification(i>=0?'update':'add',(i>=0?__('Invoice Updated'):__('Invoice Created')),`#${rec.id} — ${rec.client}, EGP ${(rec.total||0).toLocaleString()}`);autoRegisterCustomer(rec.client, rec.phone, '');_refreshView();}
async function invSaveOnly(btn){showBtnSpinner(btn,__('Saving...'));const rec=invCollect();await _pushInvoice(rec);toast(__('Invoice saved'));downloadInvoicePDF(rec.id);if(window.matchMedia('(max-width:768px)').matches){closeModalShell();return;}if(btn){btn.textContent=__('Saved!');btn.style.background='#2E7D32';btn.disabled=false;setTimeout(()=>{btn.textContent=__('Save Only');btn.style.background='#e65100';},2000);}}
async function invSaveAndPrint(){
    const rec=invCollect();
    await _pushInvoice(rec);
    // Mobile wizard: saving ends the flow — close the sheet and confirm.
    if(window.matchMedia('(max-width:768px)').matches){ toast(__('Invoice saved')); closeModalShell(); }
    _lss('printInvoiceData', JSON.stringify(rec));
    const client=(rec.client||__('Client')).trim().replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g,'');
    const num=(rec.id||'000').replace(/\//g,'-');
    const date=(rec.date||'').replace(/-/g,'').replace(/\//g,'');
    const origTitle=document.title;
    document.title=client+'_INV-'+num+'_'+date;
    document.querySelectorAll('iframe.optech-print-frame').forEach(f => { try { f.remove(); } catch(_){} });
    const iframe = document.createElement('iframe');
    iframe.className = 'optech-print-frame';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/INVOICE.html?id=' + rec.id + '&print=true';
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

function duplicateInvoice(id){const orig=db.invoices.find(x=>x.id===id);if(!orig)return;invNum++;_lss('lastInvoiceNum',invNum);const copy=JSON.parse(JSON.stringify(orig));delete copy.id;const _t=new Date();    copy.date=_isoDate(_t);openInvoiceModal(copy);}

async function downloadInvoicePDF(id){const t=DbClient.getToken();const r=await fetch('/api/pdf/invoice/'+id,{headers:{'x-auth-token':t}});if(!r.ok){alert(__('Failed to download PDF'));return;}const b=await r.blob();const cd=r.headers.get('Content-Disposition');const m=cd&&cd.match(/filename="?(.+?)"?$/);const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=m?m[1]:'invoice.pdf';document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(()=>URL.revokeObjectURL(a.href),2000);}

function printInvoiceDirect(invoiceId) {
    const invoice = db.invoices.find(inv => inv.id === invoiceId);
    if (!invoice) {
        alert(__('Invoice not found!'));
        return;
    }
    _lss('printInvoiceData', JSON.stringify(invoice));
    const client=(invoice.client||__('Client')).trim().replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g,'');
    const num=(invoice.id||'000').replace(/\//g,'-');
    const date=(invoice.date||'').replace(/-/g,'').replace(/\//g,'');
    const origTitle=document.title;
    document.title=client+'_INV-'+num+'_'+date;
    document.querySelectorAll('iframe.optech-print-frame').forEach(f => { try { f.remove(); } catch(_){} });
    const iframe = document.createElement('iframe');
    iframe.className = 'optech-print-frame';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/INVOICE.html?id=' + invoiceId + '&print=true';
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

// ═══════════════════════════════════════════
// ██  COST CALCULATOR
// ═══════════════════════════════════════════
function openCostCalculator() {
    // Snapshot the items up front: the calculator opens as its own overlay on
    // top of the invoice modal, so #inv-items stays alive underneath — but the
    // table is rendered from this copy, and editing the invoice afterwards
    // simply requires reopening the calculator.
    const items = [];
    document.querySelectorAll('#inv-items tbody tr').forEach(r => {
        const desc = r.querySelector('.inv-desc')?.value || '';
        const qty = parseFloat(r.querySelector('.inv-qty')?.value) || 0;
        const price = parseFloat(r.querySelector('.inv-price')?.value) || 0;
        if (desc) items.push({ desc, qty, price });
    });
    if (items.length === 0) { toast(__('No items to calculate')); return; }

    const lastRate = _ls('optech_cost_exrate') || '50';
    const lastCustoms = _ls('optech_cost_customs') || '0';
    const lastShipping = _ls('optech_cost_shipping') || '0';

    // Standalone overlay (z-index 13500 — above the invoice modal 12000 and
    // the pickers 13000) so the invoice stays open underneath. Closing it
    // must never touch app-modal-overlay, which is why the buttons call
    // closeCostCalculator and the shell patch ignores this overlay.
    document.getElementById('cost-overlay')?.remove();
    const ov=document.createElement('div');
    ov.id='cost-overlay';
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:13500;display:flex;align-items:center;justify-content:center;padding:20px;overflow-y:auto;';
    ov.innerHTML=`<div style="position:relative;background:var(--card-bg,#fff);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;padding:24px;max-width:960px;width:100%;">
      <button onclick="closeCostCalculator()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;padding:24px;">
        <h2 style="color:var(--primary-green,#1A4325);margin:0 0 16px;font-size:22px;">${icon('calculator')} ${__('Cost Calculator')}</h2>
        <p style="color:var(--text-muted,#666);font-size:13px;margin-bottom:16px;">${__('Analyze landed cost of imported products — allocate shipping, apply customs, convert USD → EGP.')}</p>

        <div style="display:flex;gap:16px;margin-bottom:20px;flex-wrap:wrap;background:var(--card-bg,#e3f2fd);padding:16px;border-radius:8px;border:1px solid var(--border-color,#bbdefb);">
          <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--accent-green,#1565C0);">
            ${__('Exchange Rate (USD → EGP)')}
            <input type="number" id="cost-rate" value="${lastRate}" step="0.01" min="0.01" oninput="calcCost()" style="width:140px;padding:8px;border:1px solid var(--border-color,#90caf9);border-radius:4px;font-size:14px;font-weight:700;">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--accent-green,#1565C0);">
            ${__('Customs (EGP)')}
            <input type="number" id="cost-customs" value="${lastCustoms}" step="1" min="0" oninput="calcCost()" style="width:100px;padding:8px;border:1px solid var(--border-color,#90caf9);border-radius:4px;font-size:14px;font-weight:700;">
          </label>
          <label style="display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--accent-green,#1565C0);">
            ${__('Shipping Cost (USD)')}
            <input type="number" id="cost-shipping" value="${lastShipping}" step="1" min="0" oninput="calcCost()" style="width:140px;padding:8px;border:1px solid var(--border-color,#90caf9);border-radius:4px;font-size:14px;font-weight:700;">
          </label>
        </div>

        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:12px;" id="cost-table">
            <thead>
              <tr style="background:var(--accent-green,#1565C0);color:white;">
                <th style="padding:8px;text-align:left;">${__('Product')}</th>
                <th style="padding:8px;text-align:center;">${__('Qty')}</th>
                <th style="padding:8px;text-align:right;">${__('Unit Cost (USD)')}</th>
                <th style="padding:8px;text-align:right;">${__('Total (USD)')}</th>
                <th style="padding:8px;text-align:right;">${__('Shipping (USD)')}</th>
                <th style="padding:8px;text-align:right;">${__('Subtotal (USD)')}</th>
                <th style="padding:8px;text-align:right;">${__('Customs (EGP)')}</th>
                <th style="padding:8px;text-align:right;">${__('Total (EGP)')}</th>
                <th style="padding:8px;text-align:right;color:#ffd54f;">${__('Cost/Unit (EGP)')}</th>
              </tr>
            </thead>
            <tbody id="cost-body">
              ${items.map(it => `<tr>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);font-weight:600;color:var(--text-color,#333);">${escapeHtml(it.desc)}</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:center;color:var(--text-color,#333);">${it.qty}</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;color:var(--text-color,#333);">${it.price.toFixed(2)}</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;color:var(--text-color,#333);" class="cost-total-usd">${(it.qty * it.price).toFixed(2)}</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;color:var(--text-color,#333);" class="cost-ship">-</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;color:var(--text-color,#333);" class="cost-sub-usd">-</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;color:var(--text-color,#333);" class="cost-customs-egp">-</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;font-weight:700;color:var(--text-color,#333);" class="cost-total-egp">-</td>
                <td style="padding:6px 8px;border-bottom:1px solid var(--border-color,#eee);text-align:right;font-weight:700;color:var(--accent-green,#1565C0);" class="cost-unit">-</td>
              </tr>`).join('')}
            </tbody>
            <tfoot>
              <tr style="background:var(--card-bg,#e3f2fd);font-weight:700;color:var(--text-color,#333);">
                <td style="padding:8px;text-align:left;font-size:13px;">${__('GRAND TOTAL')}</td>
                <td style="padding:8px;text-align:center;" id="cost-total-qty"></td>
                <td></td>
                <td style="padding:8px;text-align:right;" id="cost-grand-usd"></td>
                <td style="padding:8px;text-align:right;" id="cost-grand-ship"></td>
                <td style="padding:8px;text-align:right;" id="cost-grand-sub-usd"></td>
                <td style="padding:8px;text-align:right;" id="cost-grand-customs"></td>
                <td style="padding:8px;text-align:right;" id="cost-grand-egp"></td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end;">          <button onclick="closeCostCalculator()" style="background:var(--card-bg,white);border:1px solid var(--border-color,#ccc);padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;color:var(--text-color,#333);">${__('Close')}</button>
          <button onclick="calcCost()" style="${B('#1565C0')}">${icon('refresh')} ${__('Recalculate')}</button>
        </div>
      </div>`;
    ov.addEventListener('mousedown',e=>{ if(e.target===ov) closeCostCalculator(); });
    document.body.appendChild(ov);
    calcCost();
}

function closeCostCalculator(){
    document.getElementById('cost-overlay')?.remove();
    document.body.style.overflow='hidden'; // the invoice modal underneath still owns the scroll lock
}

function calcCost() {
    const rate = parseFloat(document.getElementById('cost-rate')?.value) || 1;
    const customsEGP = parseFloat(document.getElementById('cost-customs')?.value) || 0;
    const shippingTotal = parseFloat(document.getElementById('cost-shipping')?.value) || 0;
    const rows = document.querySelectorAll('#cost-body tr');
    if (!rows.length) return;

    _lss('optech_cost_exrate', String(rate));
    _lss('optech_cost_customs', String(customsEGP));
    _lss('optech_cost_shipping', String(shippingTotal));

    let grandTotalUSD = 0;
    const totals = [];

    rows.forEach(r => {
        const totalUsd = parseFloat(r.querySelector('.cost-total-usd')?.textContent) || 0;
        grandTotalUSD += totalUsd;
        totals.push(totalUsd);
    });

    let grandQty = 0, grandShip = 0, grandSubUSD = 0, grandCustoms = 0, grandEGP = 0;

    rows.forEach((r, i) => {
        const cells = r.querySelectorAll('td');
        const qty = parseInt(cells[1]?.textContent) || 0;
        const totalUsd = totals[i];
        grandQty += qty;

        const ship = grandTotalUSD > 0 ? (totalUsd / grandTotalUSD) * shippingTotal : 0;
        const subUSD = totalUsd + ship;
        const allocCustoms = grandTotalUSD > 0 ? (totalUsd / grandTotalUSD) * customsEGP : 0;
        const totalEGP = subUSD * rate + allocCustoms;
        const unitEGP = qty > 0 ? totalEGP / qty : 0;

        r.querySelector('.cost-ship').textContent = ship.toFixed(2);
        r.querySelector('.cost-sub-usd').textContent = subUSD.toFixed(2);
        r.querySelector('.cost-customs-egp').textContent = allocCustoms.toFixed(2);
        r.querySelector('.cost-total-egp').textContent = totalEGP.toFixed(2);
        r.querySelector('.cost-unit').textContent = unitEGP.toFixed(2);

        grandShip += ship;
        grandSubUSD += subUSD;
        grandCustoms += allocCustoms;
        grandEGP += totalEGP;
    });

    document.getElementById('cost-total-qty').textContent = grandQty;
    document.getElementById('cost-grand-usd').textContent = grandTotalUSD.toFixed(2);
    document.getElementById('cost-grand-ship').textContent = grandShip.toFixed(2);
    document.getElementById('cost-grand-sub-usd').textContent = grandSubUSD.toFixed(2);
    document.getElementById('cost-grand-customs').textContent = grandCustoms.toFixed(2);
    document.getElementById('cost-grand-egp').textContent = grandEGP.toFixed(2);
}

// ═══════════════════════════════════════════
// ██  RECEIPT MODAL
// ═══════════════════════════════════════════