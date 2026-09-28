// ██  PURCHASE ORDERS
// ═══════════════════════════════════════════
let poNum = parseInt(_ls('lastPONum')) || 1001;

function statusBadge(st) {
    const m = { pending: ['#ffa000',__('Pending')], ordered: ['#1565C0',__('Ordered')], received: ['#2E7D32',__('Received')], cancelled: ['#c62828',__('Cancelled')] };
    const c = m[st] || m.pending;
    return `<span style="background:${c[0]}20;color:${c[0]};padding:3px 10px;border-radius:12px;font-size:11px;font-weight:700;white-space:nowrap;">${c[1]}</span>`;
}

function renderPurchaseOrders(container) {
    const pos = db.purchase_orders || [];
    const totalEGP = pos.reduce((s, p) => s + (p.totalCostEGP || 0), 0);
    const totalItems = pos.reduce((s, p) => s + (p._items || []).reduce((a, it) => a + (it.qty || 0), 0), 0);
    const pendingCount = pos.filter(p => p.status === 'pending' || !p.status).length;

    container.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px;">
      <h1>📦 ${__('Purchase Orders')}</h1>
      <div style="display:flex;gap:8px;align-items:center;">
        <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input placeholder="${__('Search...')}" oninput="filterPO(this.value)" style="padding:8px 8px 8px 32px;border:1px solid var(--border-color,#ddd);border-radius:7px;font-size:13px;width:200px;box-sizing:border-box;outline:none;"></div>
        <button class="btn-primary" onclick="openPOModal()">${__('+ New Purchase Order')}</button>
      </div>
    </div>
    <div class="stats-row" style="margin-bottom:16px;">
      <div class="stat-card"><h3>📋 ${__('Orders')}</h3><p>${pos.length}</p></div>
      <div class="stat-card" style="border-right-color:#ffa000;"><h3><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> ${__('Pending')}</h3><p style="color:#e65100;">${pendingCount}</p></div>
      <div class="stat-card" style="border-right-color:#1565C0;"><h3>📦 ${__('Items')}</h3><p>${totalItems}</p></div>
      <div class="stat-card" style="border-right-color:#c62828;"><h3>💵 ${__('Total Cost')}</h3><p style="color:#1565C0;font-weight:700;">EGP ${totalEGP.toLocaleString(undefined,{minimumFractionDigits:2})}</p></div>
    </div>
    <table class="data-table" id="po-table">
      <thead><tr>
        <th>${__('PO#')}</th><th>${__('Date')}</th><th>${__('Supplier')}</th><th>${__('Items')}</th><th>${__('Total (EGP)')}</th><th>${__('Status')}</th><th>${__('Actions')}</th>
      </tr></thead>
      <tbody>${pos.map(p => `
        <tr>
          <td>${escapeHtml(p.id)}</td>
          <td>${escapeHtml(p.date || '—')}</td>
          <td>${escapeHtml(p.supplier || '—')}</td>
          <td style="text-align:center;">${(p._items || []).length}</td>
          <td style="text-align:right;font-weight:700;color:#1565C0;">${(p.totalCostEGP || 0).toLocaleString(undefined,{minimumFractionDigits:2})}</td>
          <td>${statusBadge(p.status || 'pending')}</td>
          <td style="display:flex;gap:6px;">
            <button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openPOModal(db.purchase_orders.find(x=>x.id==='${p.id}'))">${__('Edit')}</button>
            <button style="background:#4CAF50;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="printPO('${p.id}')">${__('Print')}</button>
            <button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="duplicatePO('${p.id}')">${__('Dup')}</button>
            <button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="deletePO('${p.id}')">×</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;padding:30px;color:var(--text-muted,#aaa);">' + __('No purchase orders yet. Click "+ New Purchase Order" to create one.') + '</td></tr>'}
      </tbody>
    </table>`;
}

function filterPO(q) {
    const tbl = document.querySelector('#po-table tbody');
    if (!tbl) return;
    const rows = tbl.querySelectorAll('tr'), lq = q.toLowerCase();
    rows.forEach(r => { r.style.display = !lq || r.textContent.toLowerCase().includes(lq) ? '' : 'none'; });
}

function openPOModal(existing) {
    if (!existing) { poNum++; _lss('lastPONum', poNum); }
    const rec = existing || {};
    const t = new Date();

    const items = (rec._items || [{ desc: '', qty: 1, priceEGP: 0 }]).map(it => ({ desc: it.desc, qty: it.qty, priceEGP: it.priceEGP || it.priceUSD || 0 }));
    const supplierOpts = (db.suppliers || []).map(s =>
        `<option value="${escapeHtml(s.name)}" ${rec.supplier === s.name ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
    ).join('');

    openModalShell(`<div style="position:relative;width:100%;max-width:960px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">${__('×')}</button>
      <div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;">
        <button onclick="poAddRow()" class="po-wiz-step2only" style="${B('#4CAF50')}">${__('+ Add Item')}</button>
        <button onclick="poRemoveRow()" class="po-wiz-step2only" style="${B('#f44336')}">${__('− Remove')}</button>
        <button onclick="poSaveAndPrint()" class="po-wiz-saveonly" style="${B('#1A4325')}">${__('Print & Save')}</button>
        <button onclick="poSaveOnly(this)" class="po-wiz-saveonly" style="${B('#e65100')}">${__('Save Only')}</button>
      </div>
      <div class="inv-wiz-progress no-print-in-modal" style="display:none;">
        <div class="inv-wiz-steps">
          <div class="inv-wiz-dot active" data-s="1" onclick="poShowStep(1)"><span>1</span><label>${__('Vendor')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="2" onclick="poShowStep(2)"><span>2</span><label>${__('Items')}</label></div>
          <div class="inv-wiz-line"></div>
          <div class="inv-wiz-dot" data-s="3" onclick="poShowStep(3)"><span>3</span><label>${__('Review')}</label></div>
        </div>
      </div>
      <div id="po-modal-card" class="inv-wiz-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;">
        <div style="height:8px;background:linear-gradient(to right,#0b2414,#2E7D32);"></div>
        <div style="padding:14px 36px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1px solid var(--border-color,#eee);">
          <div><div style="color:#1A4325;font-size:20px;font-weight:700;margin-bottom:3px;">${__('Optech IT Solutions')}</div><div style="font-size:11px;color:var(--text-muted,#666);">+20 1121450646 • info@optech-eg.com</div></div>
          <div style="text-align:center;"><div style="color:#1A4325;letter-spacing:5px;font-size:30px;font-weight:700;">${__('PURCHASE ORDER')}</div></div>
          <div style="text-align:right;"><img src="optech-green-dot copy 2.png" alt="" style="width:80px;height:auto;" onerror="this.style.display='none'"></div>
        </div>
        <div style="padding:8px 36px;font-size:12px;color:var(--text-muted,#666);display:flex;justify-content:space-between;border-bottom:1px solid var(--border-color,#eee);background:var(--card-bg,#fafafa);">
          <span>${__('21/2 Oriana Mall, Al-Mokattam, Cairo, Egypt')}</span>
          <span>www.optech-eg.com</span>
        </div>

        <div class="inv-step inv-step-1" style="padding:14px 36px;display:grid;grid-template-columns:1fr 1fr;gap:24px;border-bottom:1px solid var(--border-color,#eee);">
          <div>
            <div style="color:#1A4325;font-size:14px;font-weight:700;margin-bottom:8px;border-bottom:2px solid #2E7D32;display:inline-block;padding-bottom:2px;">${__('VENDOR')}</div>
            <select id="po-supplier" onchange="poSyncSupplier()" style="display:block;width:100%;border:1px solid #a5d6a7;padding:6px;border-radius:4px;font-size:13px;font-family:inherit;background:var(--card-bg,white);margin-bottom:4px;">
              <option value="">${__('— Select Supplier —')}</option>
              ${supplierOpts}
            </select>
            <input id="po-supplier-custom" type="text" value="${escapeHtml(rec.supplier || '')}" placeholder="${__('Or type supplier name')}" style="display:block;width:100%;border:none;background:transparent;padding:4px 0;font-size:14px;outline:none;border-bottom:1px dashed var(--border-color,#ccc);font-family:inherit;margin-top:4px;">
            <input id="po-phone" type="text" value="${escapeHtml(rec.supplierPhone || '')}" placeholder="${__('Phone')}" style="display:block;width:100%;border:none;background:transparent;padding:4px 0;font-size:14px;outline:none;border-bottom:1px dashed var(--border-color,#ccc);font-family:inherit;margin-top:4px;">
            <input id="po-email" type="text" value="${escapeHtml(rec.supplierEmail || '')}" placeholder="${__('Email')}" style="display:block;width:100%;border:none;background:transparent;padding:4px 0;font-size:14px;outline:none;border-bottom:1px dashed var(--border-color,#ccc);font-family:inherit;margin-top:4px;">
          </div>
          <div>
            <div style="color:#1A4325;font-size:14px;font-weight:700;margin-bottom:8px;border-bottom:2px solid #2E7D32;display:inline-block;padding-bottom:2px;">${__('SHIP TO')}</div>
            <input id="po-ship-to" type="text" value="${escapeHtml(rec.shipTo || '')}" placeholder="${__('Shipping address')}" style="display:block;width:100%;border:none;background:transparent;padding:4px 0;font-size:14px;outline:none;border-bottom:1px dashed var(--border-color,#ccc);font-family:inherit;margin-bottom:4px;">
            <div style="display:flex;gap:36px;margin-top:6px;">
              <div>${metaRow('po-no', rec.id || 'PO-' + String(poNum).padStart(4, '0'), __('PO Number'))}</div>
              <div>${metaRow('po-date', rec.date || _isoDate(t), __('Order Date'))}</div>
            </div>
            <div style="display:flex;gap:36px;margin-top:2px;">
              <div>${metaRow('po-delivery', rec.deliveryDate || '', __('Delivery Date'))}</div>
              <div style="display:flex;gap:6px;margin-bottom:5px;justify-content:flex-end;align-items:center;">
                <select id="po-status" style="width:120px;border:1px solid var(--border-color,#ddd);padding:3px 6px;border-radius:4px;text-align:center;font-size:12px;font-family:inherit;">
                  <option value="pending" ${(rec.status||'pending')==='pending'?'selected':''}>${__('Pending')}</option>
                  <option value="ordered" ${rec.status==='ordered'?'selected':''}>${__('Ordered')}</option>
                  <option value="received" ${rec.status==='received'?'selected':''}>${__('Received')}</option>
                  <option value="cancelled" ${rec.status==='cancelled'?'selected':''}>${__('Cancelled')}</option>
                </select>
                <label style="font-weight:700;color:#1A4325;font-size:12px;">${__('Status')}</label>
              </div>
            </div>
          </div>
        </div>

        <div style="padding:8px 36px;display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;background:var(--light-green,#D6F0E0);border-bottom:1px solid #c8e6c9;">
          <label style="display:flex;flex-direction:column;gap:2px;font-size:11px;font-weight:600;color:#1A4325;">
            ${__('Requisitioner')}
            <input id="po-req" type="text" value="${escapeHtml(rec.requisitioner || '')}" placeholder="${__('Who requested')}" style="width:100%;border:1px solid #a5d6a7;padding:4px 6px;border-radius:4px;font-size:12px;font-family:inherit;background:var(--card-bg,white);">
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;font-size:11px;font-weight:600;color:#1A4325;">
            ${__('Ship Via')}
            <input id="po-shipvia" type="text" value="${escapeHtml(rec.shipVia || '')}" placeholder="${__('Shipping method')}" style="width:100%;border:1px solid #a5d6a7;padding:4px 6px;border-radius:4px;font-size:12px;font-family:inherit;background:var(--card-bg,white);">
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;font-size:11px;font-weight:600;color:#1A4325;">
            ${__('F.O.B.')}
            <input id="po-fob" type="text" value="${escapeHtml(rec.fob || '')}" placeholder="${__('FOB terms')}" style="width:100%;border:1px solid #a5d6a7;padding:4px 6px;border-radius:4px;font-size:12px;font-family:inherit;background:var(--card-bg,white);">
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;font-size:11px;font-weight:600;color:#1A4325;">
            ${__('Shipping Terms')}
            <input id="po-terms" type="text" value="${escapeHtml(rec.paymentTerms || '')}" placeholder="${__('e.g. Net 30')}" style="width:100%;border:1px solid #a5d6a7;padding:4px 6px;border-radius:4px;font-size:12px;font-family:inherit;background:var(--card-bg,white);">
          </label>
        </div>

        <div style="padding:8px 36px;display:flex;gap:14px;flex-wrap:wrap;background:var(--card-bg,#e3f2fd);border-bottom:1px solid var(--border-color,#bbdefb);">
          <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;font-weight:600;color:#1A4325;">
            ${__('S & H (EGP)')}
            <input type="number" id="po-shipping" value="${rec.shippingEGP || rec.shippingUSD || '0'}" step="1" min="0" oninput="poCalc()" style="width:120px;border:1px solid #a5d6a7;padding:4px 8px;border-radius:4px;font-size:13px;font-weight:700;background:var(--card-bg,white);">
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;font-weight:600;color:#1A4325;">
            ${__('Customs / Other (EGP)')}
            <input type="number" id="po-customs" value="${rec.customsEGP || '0'}" step="1" min="0" oninput="poCalc()" style="width:120px;border:1px solid #a5d6a7;padding:4px 8px;border-radius:4px;font-size:13px;font-weight:700;background:var(--card-bg,white);">
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;font-weight:600;color:#1A4325;">
            ${__('VAT Rate (%)')}
            <input type="number" id="po-taxrate" value="${rec.taxRate || '0'}" step="0.1" min="0" max="100" oninput="poCalc()" style="width:80px;border:1px solid #a5d6a7;padding:4px 8px;border-radius:4px;font-size:13px;font-weight:700;background:var(--card-bg,white);">
          </label>
        </div>

        <table id="po-items" class="inv-step inv-step-2 no-print" style="width:calc(100% - 72px);margin:10px 36px;border-collapse:collapse;">
          <thead><tr>
            <th style="${TH()}width:6%;">${__('#')}</th>
            <th style="${TH()}width:52%;">${__('Description')}</th>
            <th style="${TH()}width:10%;">${__('Qty')}</th>
            <th style="${TH()}width:16%;">${__('Unit Price (EGP)')}</th>
            <th style="${TH()}width:16%;">${__('Total (EGP)')}</th>
          </tr></thead>
          <tbody>${items.map((it, i) => poRowHTML(it.desc, it.qty, it.priceEGP, i + 1)).join('')}</tbody>
        </table>

        <div class="inv-step inv-step-3 no-print" style="padding:10px 36px;display:flex;flex-wrap:wrap;gap:20px;">
          <div style="width:50%;min-width:280px;flex:1;">
            <div style="color:#1A4325;font-weight:700;font-size:13px;margin-bottom:6px;">${__('Comments / Special Instructions')}</div>
            <textarea id="po-notes" style="width:100%;border:1px solid var(--border-color,#ddd);padding:6px;border-radius:4px;font-size:12px;font-family:inherit;resize:vertical;min-height:60px;background:var(--card-bg,white);color:var(--text-color,#333);">${escapeHtml(rec.notes || '')}</textarea>
            <div style="margin-top:10px;border-top:1px solid var(--border-color,#eee);padding-top:8px;">
              <div style="color:#1A4325;font-weight:700;font-size:13px;margin-bottom:6px;">${__('Terms & Conditions / شروط وأحكام')}</div>
              <div id="po-term-items">${(rec._terms||[__('الأسعار صالحة لمدة 7 أيام من تاريخ الطلب.'),__('الضمان وفق الشروط المعتمدة.'),__('الأسعار شاملة ضريبة القيمة المضافة 14%.')]).map(t=>poTermLine(t)).join('')}</div>
              <div class="no-print-in-modal" style="margin-top:4px;"><button onclick="poAddTerm()" style="background:var(--card-bg,#D6F0E0);border:1px solid #2E7D32;color:#1A4325;padding:2px 8px;border-radius:7px;cursor:pointer;font-size:10px;font-weight:700;">${__('+ Add Term')}</button></div>
            </div>
          </div>
          <div style="width:35%;min-width:220px;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid var(--border-color,#eee);font-size:12px;">
              <span id="po-sub">0.00</span>
              <span>${__('Subtotal (EGP)')}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid var(--border-color,#eee);font-size:12px;">
              <span id="po-tax-val">0.00</span>
              <span>${__('VAT')}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid var(--border-color,#eee);font-size:12px;">
              <span id="po-ship">0.00</span>
              <span>${__('S & H')}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid var(--border-color,#eee);font-size:12px;">
              <span id="po-customs-display">0.00</span>
              <span>${__('Customs / Other')}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;background:var(--light-green,#D6F0E0);padding:8px;margin-top:5px;font-weight:700;font-size:15px;color:#1A4325;">
              <span id="po-grand">EGP 0.00</span>
              <span>${__('TOTAL')}</span>
            </div>
          </div>
        </div>

        <div class="inv-step inv-step-3 no-print" style="padding:14px 36px 10px;display:flex;justify-content:space-between;align-items:flex-end;border-top:1px solid var(--border-color,#eee);">
          <div style="width:55%;font-size:11px;color:var(--text-muted,#666);">
            <p>${__('If you have any questions about this purchase order, please contact')}</p>
            <p style="margin-top:2px;"><strong style="color:#1A4325;">${__('Optech IT Solutions')}</strong> — +20 1121450646 — info@optech-eg.com</p>
          </div>
          <div style="text-align:center;">
            <img src="optech_stamp.png" alt="${__('Stamp')}" style="width:80px;height:80px;object-fit:contain;display:block;margin:0 auto 4px;" onerror="this.style.display='none'">
            <span style="font-size:10px;color:var(--text-muted,#888);">${__('Official Stamp')}</span>
          </div>
          <div style="text-align:center;min-width:160px;">
            <img src="Signature.png" alt="${__('Signature')}" style="width:120px;height:auto;margin-bottom:-8px;position:relative;z-index:1;" onerror="this.style.display='none'">
            <div style="border-top:2px solid #1A4325;width:100%;padding-top:5px;font-weight:700;font-size:12px;color:#1A4325;">${__('Authorized Signature')}</div>
          </div>
        </div>
        <div style="text-align:center;padding:6px 36px 12px;font-size:10px;color:var(--text-muted,#999);border-top:1px solid var(--border-color,#eee);">
          ${__('OPTECH IT Solutions — 21/2 Oriana Mall, Al-Mokattam, Cairo — +20 1121450646 — info@optech-eg.com')}
        </div>
      </div>
    </div>`);

    window.poSyncSupplier = function() {
        const sel = document.getElementById('po-supplier');
        const custom = document.getElementById('po-supplier-custom');
        if (sel && sel.value) {
            custom.value = sel.value;
            const sup = (db.suppliers || []).find(s => s.name === sel.value);
            if (sup) {
                const phone = document.getElementById('po-phone');
                const email = document.getElementById('po-email');
                if (phone) phone.value = sup.phone || '';
                if (email) email.value = sup.email || '';
            }
        }
    };

    poCalc(); makeSortable('po-term-items');
    poInitWizard();
}
// ═══ MOBILE STEPPER WIZARD (≤768px only — same shared pattern as invoices/quotations/receipts) ═══
// Reuses the exact same DOM: CSS shows one .inv-step at a time, so poCalc,
// poSyncSupplier and every existing function keep working.
function poInitWizard(){
    const card=document.getElementById('po-modal-card');
    if(!card)return;
    const bar=document.createElement('div');
    bar.className='inv-wiz-actions no-print-in-modal';
    bar.style.display='none';
    bar.innerHTML=`
      <div class="inv-wiz-actions-s1">
        <button onclick="document.getElementById('po-supplier').focus()">🏢 ${__('Vendor')}</button>
      </div>
      <div class="inv-wiz-actions-s2">
        <button onclick="poAddRow()">＋ ${__('Add Item')}</button>
        <button onclick="poRemoveRow()">− ${__('Remove')}</button>
      </div>
      <div class="inv-wiz-actions-s3">
        <button onclick="poSaveOnly(this)" class="inv-wa">💾 ${__('Save Only')}</button>
      </div>`;
    const outer=card.parentElement;
    outer.insertBefore(bar, card);
    if(!card.querySelector('.inv-wiz-nav')){
        const nav=document.createElement('div');
        nav.className='inv-wiz-nav no-print-in-modal';
        nav.innerHTML=`
          <button class="inv-wiz-back" onclick="poPrevStep()">← ${__('Back')}</button>
          <div class="inv-wiz-nav-err"></div>
          <button class="inv-wiz-next" onclick="poNextStep()">${__('Next')} →</button>
          <button class="inv-wiz-done" onclick="poSaveAndPrint()">✓ ${__('Done')}</button>`;
        card.appendChild(nav);
    }
    if(!window._wizShellPatched){
        window._wizShellPatched=true;
        const shellClose=closeModalShell;
        window._wizOnModalReopen=function(){
            const c=document.querySelector('.inv-wiz-card'); if(!c) return;
            const fn={ 'invoice-modal-card':function(){ invShowStep(invCurStep()); },
                       'quotation-modal-card':function(){ if(typeof qShowStep==='function') qShowStep(qCurStep()); },
                       'receipt-modal-card':function(){ if(typeof recShowStep==='function') recShowStep(recCurStep()); },
                       'po-modal-card':function(){ if(typeof poShowStep==='function') poShowStep(poCurStep()); },
                       'dispatch-modal-card':function(){ if(typeof dispShowStep==='function') dispShowStep(dispCurStep()); } }[c.id];
            if(fn) fn();
        };
        window.closeModalShell=function(){ shellClose(); window._wizOnModalReopen(); };
        const _pick=pickInventoryItem;
        window.pickInventoryItem=function(id,mode){ _pick(id,mode); if(mode==='invoice') invShowStep(2); else if(mode==='quotation') qShowStep(2); };
    }
    if(window.matchMedia('(max-width:768px)').matches) poShowStep(1);
}
function poCurStep(){
    const s=document.querySelector('.inv-wiz-card .inv-step:not([hidden])');
    if(!s)return 1;
    const m=s.className.match(/inv-step-(\d)/);
    return m?+m[1]:1;
}
function poShowStep(n){
    if(!window.matchMedia('(max-width:768px)').matches) return;
    n=Math.max(1,Math.min(3,n));
    const card=document.getElementById('po-modal-card');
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
function poValidateStep(n){
    if(n===1){
        const sup=(document.getElementById('po-supplier-custom')?.value||document.getElementById('po-supplier')?.value||'').trim();
        if(!sup)return __('Supplier name is required');
    }
    if(n===2){
        const rows=[...document.querySelectorAll('#po-items tbody tr')];
        const has=rows.some(r=>(r.querySelector('.po-desc')?.value||'').trim()&&(parseFloat(r.querySelector('.po-qty')?.value)||0)>0);
        if(!has)return __('Add at least one item');
    }
    return '';
}
function poNextStep(){
    const n=poCurStep();
    const err=poValidateStep(n);
    if(err){
        const el=document.querySelector('.inv-wiz-card .inv-wiz-nav-err');
        if(el){el.textContent=err;el.style.color='#e65100';}
        toast(err);
        return;
    }
    poShowStep(n+1);
}
function poPrevStep(){ poShowStep(poCurStep()-1); }
function poTermLine(text){return `<div class="term-item" style="display:flex;align-items:center;gap:4px;margin-bottom:2px;"><span class="drag-handle no-print-in-modal" draggable="true" style="cursor:grab;font-size:13px;color:#999;user-select:none;padding:0 4px;touch-action:none;">⠿</span><button class="no-print-in-modal" onclick="this.parentElement.remove()" style="background:none;border:none;color:#f44336;cursor:pointer;font-size:13px;padding:0 2px;">×</button><span style="color:var(--text-muted,#999);">•</span><input type="text" value="${(text||'').replace(/"/g,'&quot;')}" style="border:none;background:transparent;width:100%;font-size:11px;color:var(--text-muted,#555);padding:2px;font-family:inherit;outline:none;"></div>`;}
function poAddTerm(){document.getElementById('po-term-items').insertAdjacentHTML('beforeend',poTermLine(''));}

function poRowHTML(desc, qty, priceEGP, idx) {
    const inS = 'width:100%;border:none;padding:5px;font-size:12px;background:var(--card-bg,#f9f9f9);border-radius:3px;font-family:inherit;';
    return `<tr>
      <td style="${TD()}text-align:center;font-weight:600;font-size:13px;color:#1A4325;">${idx || ''}</td>
      <td style="${TD()}"><input type="text" class="po-desc" value="${(desc||'').replace(/"/g, '&quot;')}" placeholder="${__('Product description...')}" style="${inS}text-align:right;"></td>
      <td style="${TD()}"><input type="number" class="po-qty" value="${qty||1}" oninput="poCalc()" style="${inS}text-align:center;font-weight:700;"></td>
      <td style="${TD()}"><input type="number" class="po-price" value="${priceEGP||0}" step="0.01" min="0" oninput="poCalc()" style="${inS}text-align:center;font-weight:700;"></td>
      <td style="${TD()}font-weight:700;text-align:center;font-size:14px;color:#2E7D32;" class="po-total">0.00</td>
    </tr>`;
}

function poAddRow() {
    const tbody = document.querySelector('#po-items tbody');
    tbody.insertAdjacentHTML('beforeend', poRowHTML('', 1, 0, (tbody.children.length || 0) + 1));
    poCalc();
}

function poRemoveRow() {
    const r = document.querySelectorAll('#po-items tbody tr');
    if (r.length > 1) { r[r.length - 1].remove();
        document.querySelectorAll('#po-items tbody tr').forEach((tr, i) => {
            const cell = tr.querySelector('td:first-child');
            if (cell) cell.textContent = i + 1;
        });
        poCalc(); }
}

function poCalc() {
    let sub = 0;
    document.querySelectorAll('#po-items tbody tr').forEach(r => {
        const q = parseFloat(r.querySelector('.po-qty')?.value) || 0;
        const p = parseFloat(r.querySelector('.po-price')?.value) || 0;
        const total = q * p;
        const cell = r.querySelector('.po-total');
        if (cell) cell.textContent = total.toFixed(2);
        sub += total;
    });

    const shippingEGP = parseFloat(document.getElementById('po-shipping')?.value) || 0;
    const customsEGP = parseFloat(document.getElementById('po-customs')?.value) || 0;
    const taxRate = parseFloat(document.getElementById('po-taxrate')?.value) || 0;
    const taxEGP = sub * (taxRate / 100);
    const totalEGP = sub + shippingEGP + customsEGP + taxEGP;

    const g = id => document.getElementById(id);
    if (g('po-sub')) g('po-sub').textContent = sub.toFixed(2) + ' EGP';
    if (g('po-tax-val')) g('po-tax-val').textContent = taxEGP.toFixed(2) + ' EGP';
    if (g('po-ship')) g('po-ship').textContent = shippingEGP.toFixed(2) + ' EGP';
    if (g('po-customs-display')) g('po-customs-display').textContent = customsEGP.toFixed(2) + ' EGP';
    if (g('po-grand')) g('po-grand').textContent = 'EGP ' + totalEGP.toFixed(2);
}

function poCollect() {
    const items = [];
    document.querySelectorAll('#po-items tbody tr').forEach(r => {
        const desc = r.querySelector('.po-desc')?.value || '';
        const qty = parseFloat(r.querySelector('.po-qty')?.value) || 0;
        const priceEGP = parseFloat(r.querySelector('.po-price')?.value) || 0;
        if (desc) items.push({ desc, qty, priceEGP });
    });

    const shippingEGP = parseFloat(document.getElementById('po-shipping')?.value) || 0;
    const customsEGP = parseFloat(document.getElementById('po-customs')?.value) || 0;
    const taxRate = parseFloat(document.getElementById('po-taxrate')?.value) || 0;

    let sub = items.reduce((s, it) => s + (it.qty * it.priceEGP), 0);
    const taxEGP = sub * (taxRate / 100);
    const totalEGP = sub + shippingEGP + customsEGP + taxEGP;

    const terms = [];
    document.querySelectorAll('#po-term-items input[type=text]').forEach(i => { if (i.value.trim()) terms.push(i.value.trim()); });

    return {
        id: document.getElementById('po-no')?.value || 'PO-' + String(poNum).padStart(4, '0'),
        date: document.getElementById('po-date')?.value || '',
        supplier: document.getElementById('po-supplier-custom')?.value || document.getElementById('po-supplier')?.value || '',
        supplierPhone: document.getElementById('po-phone')?.value || '',
        supplierEmail: document.getElementById('po-email')?.value || '',
        shipTo: document.getElementById('po-ship-to')?.value || '',
        deliveryDate: document.getElementById('po-delivery')?.value || '',
        requisitioner: document.getElementById('po-req')?.value || '',
        shipVia: document.getElementById('po-shipvia')?.value || '',
        fob: document.getElementById('po-fob')?.value || '',
        paymentTerms: document.getElementById('po-terms')?.value || '',
        status: document.getElementById('po-status')?.value || 'pending',
        notes: document.getElementById('po-notes')?.value || '',
        shippingEGP: shippingEGP,
        customsEGP: customsEGP,
        taxRate: taxRate,
        _items: items,
        _terms: terms,
        totalCostEGP: totalEGP
    };
}

async function _pushPO(rec) {
    const i = db.purchase_orders.findIndex(x => x.id === rec.id);
    if (i >= 0) db.purchase_orders[i] = rec;
    else db.purchase_orders.push(rec);
    await saveDB('purchase_orders');
    addNotification(i >= 0 ? 'update' : 'add', (i >= 0 ? __('Purchase Order Updated') : __('Purchase Order Created')),
        '#' + rec.id + ' — ' + (rec.supplier || __('Unknown')) + ', ' + __('EGP') + ' ' + (rec.totalCostEGP || 0).toLocaleString());
    _refreshView();
}

async function poSaveOnly(btn) {
    if(poSaveOnly._busy)return;poSaveOnly._busy=true;
    try{
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + __('Saving…'); }
    const rec = poCollect();
    if (rec._items.length === 0) { toast(__('Add at least one item')); if (btn) { btn.disabled = false; btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> ' + __('Save'); } return; }
    await _pushPO(rec);
    toast(__('Purchase order saved'));
    if(window.matchMedia('(max-width:768px)').matches){ closeModalShell(); return; }
    logActivity('add', (db.purchase_orders.find(x => x.id === rec.id) ? __('Updated') : __('Created')) + ' ' + __('purchase order #') + rec.id);
    renderPurchaseOrders(document.getElementById('view-container'));
    if (btn) { btn.textContent = __('Saved!'); btn.style.background = '#2E7D32'; btn.disabled = false; setTimeout(() => { btn.textContent = __('Save Only'); btn.style.background = '#e65100'; }, 2000); }
    }finally{ poSaveOnly._busy=false; }
}

async function poSaveAndPrint() {
    if(poSaveAndPrint._busy) return; // reentrancy guard — re-fired evaluations once duplicated records
    poSaveAndPrint._busy=true;
    try{
    const rec = poCollect();
    if (rec._items.length === 0) { toast(__('Add at least one item')); return; }
    // Mobile wizard: saving ends the flow — close and confirm (no print dialog).
    if(window.matchMedia('(max-width:768px)').matches){
        await _pushPO(rec);
        toast(__('Purchase order saved'));
        closeModalShell();
        return;
    }
    _lss('printPOData', JSON.stringify(rec));
    const supplier = (rec.supplier || 'Supplier').trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g, '');
    const num = (rec.id || '000').replace(/\//g, '-');
    const date = (rec.date || '').replace(/-/g, '').replace(/\//g, '');
    const origTitle = document.title;
    document.title = supplier + '_PO-' + num + '_' + date;
    document.querySelectorAll('iframe.optech-print-frame').forEach(f => { try { f.remove(); } catch(_){} });
    const iframe = document.createElement('iframe');
    iframe.className = 'optech-print-frame';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/PURCHASE_ORDER.html?id=' + encodeURIComponent(rec.id) + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function () {
        setTimeout(() => {
            try { iframe.contentWindow.print(); }
            catch (e) { console.warn('print failed:', e && e.message); }
            finally {
                setTimeout(() => { try { iframe.remove(); } catch(_){} document.title = origTitle; }, 100);
            }
        }, 0);
    };
    setTimeout(async () => await _pushPO(rec), 50);
    }finally{ poSaveAndPrint._busy=false; }
}

function printPO(id) {
    const rec = db.purchase_orders.find(x => x.id === id);
    if (!rec) { toast(__('Purchase order not found')); return; }
    _lss('printPOData', JSON.stringify(rec));
    const supplier = (rec.supplier || 'Supplier').trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g, '');
    const num = (rec.id || '000').replace(/\//g, '-');
    const date = (rec.date || '').replace(/-/g, '').replace(/\//g, '');
    const origTitle = document.title;
    document.title = supplier + '_PO-' + num + '_' + date;
    document.querySelectorAll('iframe.optech-print-frame').forEach(f => { try { f.remove(); } catch(_){} });
    const iframe = document.createElement('iframe');
    iframe.className = 'optech-print-frame';
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/PURCHASE_ORDER.html?id=' + encodeURIComponent(id) + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function () {
        setTimeout(() => {
            try { iframe.contentWindow.print(); }
            catch (e) { console.warn('print failed:', e && e.message); }
            finally {
                setTimeout(() => { try { iframe.remove(); } catch(_){} document.title = origTitle; }, 100);
            }
        }, 0);
    };
}

function duplicatePO(id) {
    const orig = db.purchase_orders.find(x => x.id === id);
    if (!orig) return;
    poNum++;
    _lss('lastPONum', poNum);
    const copy = JSON.parse(JSON.stringify(orig));
    delete copy.id;
    openPOModal(copy);
}

async function deletePO(id) {
    const rec = db.purchase_orders.find(p => p.id === id);
    db.purchase_orders = db.purchase_orders.filter(p => p.id !== id);
    await saveDB('purchase_orders');
    logActivity('delete', __('Deleted purchase order #') + id, rec ? {action:'delete',collection:'purchase_orders',data:JSON.stringify(rec)} : null);
    renderPurchaseOrders(document.getElementById('view-container'));
}