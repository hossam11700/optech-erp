let recNum=parseInt(_ls('lastReceiptNum'))||26040;
function openReceiptModal(existing){
    if(!existing){recNum++;_lss('lastReceiptNum',recNum);}
    const rec=existing||{},t=new Date();
    const dp=rec.date?rec.date.split(/[/-]/):null,dd=dp?dp[2]:String(t.getDate()).padStart(2,'0'),mm=dp?dp[1]:String(t.getMonth()+1).padStart(2,'0'),yy=dp?dp[0]:t.getFullYear();
    const refNo=rec.id||String(recNum).padStart(6,'0');
    const DI=w=>`border:1px solid #ccc;background:#fff;width:${w};height:32px;text-align:center;font-size:16px;font-family:inherit;outline:none;padding:0 4px;`;
    openModalShell(`<div style="position:relative;width:100%;max-width:880px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:white;border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;">
        <button onclick="recSaveAndPrint()" style="${B('#1A4325')}">${__('Print & Save')}</button>
        <button onclick="recPrintPreview()" style="${B('#1565C0')}">${__('Print Preview')}</button>
        <button onclick="recSaveOnly(this)" style="${B('#e65100')}">${__('Save Only')}</button>
        <button onclick="recSendWhatsApp(this)" style="${B('#25D366')}">${__('Send WhatsApp')}</button>
        <button onclick="recSendWhatsAppPDF(this)" style="${B('#25D366')}">${__('Send PDF via WhatsApp')}</button>
        <button onclick="showAIAssistant('receipt')" style="${B('#9c27b0')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M12 2Q12 9 16 12Q12 15 12 22Q12 15 8 12Q12 9 12 2Z"/></svg> ${__('AI')}</button>
      </div>
      <div class="inv-wiz-progress no-print-in-modal" style="display:none;">
        <div class="inv-wiz-steps">
          <div class="inv-wiz-dot active" data-s="1" onclick="recShowStep(1)"><span>1</span><label>${__('Details')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="2" onclick="recShowStep(2)"><span>2</span><label>${__('Amount')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="3" onclick="recShowStep(3)"><span>3</span><label>${__('Review')}</label></div>
        </div>
      </div>
      <div id="receipt-modal-card" class="inv-wiz-card" style="background:#fff;border:1px solid #999;box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Roboto,sans-serif;overflow:hidden;">
        <div style="display:flex;align-items:stretch;border-bottom:2px solid #1A4325;"><div style="background:#1A4325;width:150px;padding:18px;display:flex;align-items:center;justify-content:center;"><img src="optech-green-dot copy.png" alt="" style="width:100%;height:auto;" onerror="this.style.display='none'"></div><div style="flex:1;text-align:center;padding:22px;background:#fff;"><div style="font-family:'Times New Roman',serif;color:#1A4325;font-size:44px;text-transform:uppercase;letter-spacing:2px;font-weight:700;line-height:1;">${__('Cash Receipt')}</div><div style="color:#555;font-size:14px;margin-top:8px;letter-spacing:1px;">${__('Ref No.')}: <strong>${refNo}</strong></div><div style="color:#777;font-size:11px;margin-top:6px;">${__('OPTECH IT Solutions • +20 1121450646 • info@optech-eg.com • TAX ID: 623-715-449')}</div></div></div>
        <div class="inv-step inv-step-1" style="padding:36px 50px;display:flex;flex-direction:column;gap:22px;">
          <div style="display:flex;align-items:center;gap:15px;"><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;min-width:160px;">${__('Date of Issue')}:</span><div style="display:flex;align-items:center;gap:8px;font-weight:700;"><input id="rec-d" type="text" value="${dd}" style="${DI('52px')}"> / <input id="rec-m" type="text" value="${mm}" style="${DI('52px')}"> / <input id="rec-y" type="text" value="${yy}" style="${DI('78px')}"></div></div>
          ${recFld(__('Received From')+':','rec-from',rec.from||'','rtl')}
          ${recFld(__('Phone')+':','rec-phone',rec.phone||'','',true)}
          ${recFld(__('Email')+':','rec-email',rec.email||'','',true)}
          ${recFld(__('Description')+':','rec-desc',rec.desc||'','rtl')}
        </div>
        <div class="inv-step inv-step-2 no-print" style="padding:36px 50px;display:flex;flex-direction:column;gap:22px;">
          ${recFld(__('Amount')+':','rec-amount',rec.amount||'','',true)}
          ${recFld(__('Payment Method')+':','rec-method',rec.method||'','',true)}
        </div>
        <div class="inv-step inv-step-3 no-print" style="padding:18px 50px;display:flex;flex-direction:column;gap:6px;">
          <div id="rec-review" style="font-family:'Times New Roman',serif;font-size:16px;color:#1A4325;"></div>
        </div>
        <div class="inv-step inv-step-3 no-print" style="display:flex;justify-content:space-between;margin:5px 50px 45px;"><div><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;display:block;">${__('Authorized Signature')}</span><div style="border-top:1px solid #000;width:200px;margin-top:38px;text-align:center;font-size:13px;padding-top:5px;">${__('Receiver Name')}</div></div><div><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;display:block;text-align:center;">${__('Official Stamp')}</span><div style="border:1px dashed #ccc;width:110px;height:110px;margin:8px auto;border-radius:50%;"></div></div></div>
        <div style="display:flex;height:14px;width:100%;"><div style="background:#0b2414;flex:1;"></div><div style="background:#1A4325;flex:1;"></div><div style="background:#2E7D32;flex:1;"></div><div style="background:#4CAF50;flex:1;"></div></div>
      </div></div>`);
    recInitWizard();
}
// ═══ MOBILE STEPPER WIZARD (≤768px only — same pattern as the invoice/quotation one) ═══
function recInitWizard(){
    const card=document.getElementById('receipt-modal-card');
    if(!card)return;
    const bar=document.createElement('div');
    bar.className='inv-wiz-actions no-print-in-modal';
    bar.style.display='none';
    bar.innerHTML=`
      <div class="inv-wiz-actions-s3">
        <button onclick="recSaveOnly(this)" class="inv-wa">💾 ${__('Save Only')}</button>
      </div>`;
    const outer=card.parentElement;
    outer.insertBefore(bar, card);
    if(!card.querySelector('.inv-wiz-nav')){
        const nav=document.createElement('div');
        nav.className='inv-wiz-nav no-print-in-modal';
        nav.innerHTML=`
          <button class="inv-wiz-back" onclick="recPrevStep()">← ${__('Back')}</button>
          <div class="inv-wiz-nav-err"></div>
          <button class="inv-wiz-next" onclick="recNextStep()">${__('Next')} →</button>
          <button class="inv-wiz-done" onclick="recSaveAndPrint()">✓ ${__('Done')}</button>`;
        card.appendChild(nav);
    }
    if(window.matchMedia('(max-width:768px)').matches) recShowStep(1);
}
function recCurStep(){
    const s=document.querySelector('.inv-wiz-card .inv-step:not([hidden])');
    if(!s)return 1;
    const m=s.className.match(/inv-step-(\d)/);
    return m?+m[1]:1;
}
function recShowStep(n){
    if(!window.matchMedia('(max-width:768px)').matches) return;
    n=Math.max(1,Math.min(3,n));
    const card=document.getElementById('receipt-modal-card');
    if(!card)return;
    card.querySelectorAll('.inv-step').forEach(s=>{ s.hidden=(s.className.indexOf('inv-step-'+n)<0); });
    document.querySelectorAll('.inv-wiz-dot').forEach(d=>{ d.classList.toggle('active',+d.dataset.s===n); d.classList.toggle('done',+d.dataset.s<n); });
    document.querySelectorAll('.inv-wiz-actions [class*=inv-wiz-actions-s]').forEach(g=>{ g.style.display=(g.className.indexOf('s'+n)>=0)?'flex':'none'; });
    if(n===3) recFillReview();
    const nb=card.querySelector('.inv-wiz-back'), nx=card.querySelector('.inv-wiz-next'), dn=card.querySelector('.inv-wiz-done'), err=card.querySelector('.inv-wiz-nav-err');
    if(nb)nb.hidden=(n===1);
    if(nx)nx.hidden=(n===3);
    if(dn)dn.hidden=(n!==3);
    if(err){err.textContent='';}
    const bar=document.querySelector('.inv-wiz-actions');
    if(bar)bar.style.display='flex';
    const prog=document.querySelector('.inv-wiz-progress');
    if(prog)prog.style.display='block';
    const ov=document.getElementById('app-modal-overlay');
    if(ov)ov.scrollTop=0;
}
function recFillReview(){
    const box=document.getElementById('rec-review');
    if(!box)return;
    const rec=recCollect();
    const f=k=>esc(rec[k]||'—');
    box.innerHTML=`
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color,#eee);"><span style="color:var(--text-muted,#888);">${__('Received From')}</span><strong>${f('from')}</strong></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color,#eee);"><span style="color:var(--text-muted,#888);">${__('Amount')}</span><strong>${f('amount')}</strong></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color,#eee);"><span style="color:var(--text-muted,#888);">${__('Payment Method')}</span><strong>${f('method')||'—'}</strong></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color,#eee);"><span style="color:var(--text-muted,#888);">${__('Date of Issue')}</span><strong>${f('date')}</strong></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;"><span style="color:var(--text-muted,#888);">${__('Phone')}</span><strong>${f('phone')}</strong></div>`;
}
function recValidateStep(n){
    const g=id=>document.getElementById(id);
    if(n===1){
        if(!(g('rec-from')?.value||'').trim()){const el=g('rec-from');if(el)el.focus();return __('Enter amount and received-from to continue');}
    }
    if(n===2){
        if(!(g('rec-amount')?.value||'').trim()){const el=g('rec-amount');if(el)el.focus();return __('Enter amount and received-from to continue');}
    }
    return '';
}
function recNextStep(){
    const n=recCurStep();
    const err=recValidateStep(n);
    if(err){
        const el=document.querySelector('.inv-wiz-card .inv-wiz-nav-err');
        if(el){el.textContent=err;el.style.color='#e65100';}
        toast(err);
        return;
    }
    recShowStep(n+1);
}
function recPrevStep(){ recShowStep(recCurStep()-1); }
function recFld(label,id,val,dir,flex){ return `<div style="display:flex;align-items:center;gap:15px;${flex?'flex:1;':''}"><span style="font-family:'Times New Roman',serif;font-size:17px;font-weight:700;color:#1A4325;white-space:nowrap;">${label}</span><input id="${id}" type="text" value="${(val||'').replace(/"/g,'&quot;')}" dir="${dir||''}" style="flex:1;background:transparent;border:none;border-bottom:1.5px solid #ccc;height:34px;padding:0 8px;font-size:17px;outline:none;font-family:inherit;${dir==='rtl'?'text-align:right;':''}"${id==='rec-from'?' oninput="pickCustomerSuggest(this,{phone:\'rec-phone\'})" onblur="setTimeout(pickCustomerHide,150)"':''}></div>`; }
function recCollect(){ const g=id=>document.getElementById(id); return{id:document.getElementById('receipt-modal-card')?.querySelector('strong')?.textContent||String(recNum).padStart(6,'0'),from:g('rec-from')?.value||__('Unknown'),phone:g('rec-phone')?.value||'',email:g('rec-email')?.value||'',amount:g('rec-amount')?.value||'0',method:g('rec-method')?.value||'',desc:g('rec-desc')?.value||'',date:`${g('rec-d')?.value||''}/${g('rec-m')?.value||''}/${g('rec-y')?.value||''}`}; }
async function _pushReceipt(rec){const i=db.receipts.findIndex(x=>x.id===rec.id);if(i>=0)db.receipts[i]=rec;else db.receipts.push(rec);await saveDB('receipts');addNotification(i>=0?'update':'add',(i>=0?__('Receipt Updated'):__('Receipt Created')),`#${rec.id} — from ${rec.from}, ${rec.amount}`);_refreshView();}
async function recSaveOnly(btn){if(recSaveOnly._busy)return;recSaveOnly._busy=true;try{showBtnSpinner(btn,__('Saving...'));await _pushReceipt(recCollect());toast(__('Receipt saved'));if(btn){btn.textContent=__('Saved!');btn.style.background='#2E7D32';btn.disabled=false;setTimeout(()=>{btn.textContent=__('Save Only');btn.style.background='#e65100';},2000);}}finally{recSaveOnly._busy=false;}}
async function recSaveAndPrint(){
    if(recSaveAndPrint._busy) return; // reentrancy guard — a re-fired invocation once duplicated records and overwrote real ones
    recSaveAndPrint._busy=true;
    try{
    const rec=recCollect();
    await _pushReceipt(rec);
    // Mobile wizard: saving ends the flow — close the sheet and confirm.
    if(window.matchMedia('(max-width:768px)').matches){ toast(__('Receipt saved')); closeModalShell(); }
    _lss('printReceiptData', JSON.stringify(rec));
    // Title the print like invoices do — the save-as-PDF dialog reads
    // document.title, so without this the receipt saved as
    // "OPTECH ERP v2.pdf" while an invoice saved as "Ahmed_INV-...pdf".
    const client=(rec.from||__('Unknown')).trim().replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g,'');
    const num=(rec.id||'000').replace(/\//g,'-');
    const date=(rec.date||'').replace(/-/g,'').replace(/\//g,'');
    _printViaFrame('print/Cash-Receipt.html', rec.id, client+'_REC-'+num+'_'+date);
    }finally{ recSaveAndPrint._busy=false; }
}
// Manual print fallback: open the filled template in a new tab (print=false),
// for browsers where the hidden iframe's print() is blocked.
function recPrintPreview(){
    const rec = recCollect();
    _lss('printReceiptData', JSON.stringify(rec));
    _openPrintPreview('print/Cash-Receipt.html', rec.id || 'PREVIEW');
}

function duplicateReceipt(id){const orig=db.receipts.find(x=>x.id===id);if(!orig)return;recNum++;_lss('lastReceiptNum',recNum);const copy=JSON.parse(JSON.stringify(orig));delete copy.id;const _t=new Date();    copy.date=_isoDate(_t);openReceiptModal(copy);}

// ═══ Document send gate (Phase 7): no receipt reaches a customer until the
// owner approves the send in the WhatsApp section card. Saves the receipt
// first (so nothing on screen is lost), then queues the pending send — the
// modal stays open on the saved record, exactly like qSendWhatsApp.
async function _recSaveThenSend(btn, sendType){
    if(_recSaveThenSend._busy)return; _recSaveThenSend._busy=true;
    try{
        const rec=recCollect();
        await _pushReceipt(rec);
        await docProposeSend('receipt', rec.id, sendType);
    }catch(e){ toast(__('Error: ')+e.message,'error'); }
    finally{ _recSaveThenSend._busy=false; }
}
function recSendWhatsApp(btn){ return _recSaveThenSend(btn,'text'); }
function recSendWhatsAppPDF(btn){ return _recSaveThenSend(btn,'pdf'); }

// ═══════════════════════════════════════════
// ██  QUOTATION MODAL
// ═══════════════════════════════════════════