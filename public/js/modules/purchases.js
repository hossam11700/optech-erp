// ██  PURCHASE INVOICES (Cost Calculator)
// ═══════════════════════════════════════════
let purchNum = parseInt(_ls('lastPurchNum')) || 1001;

function renderPurchases(container) {
    container.innerHTML = `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px;">
      <h1>${icon('package')} ${__('Purchase Costs')}</h1>
      <div style="display:flex;gap:8px;align-items:center;">
        <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input placeholder="${__('Search by product name...')}" oninput="filterPurchases(this.value)" style="padding:8px 8px 8px 32px;border:1px solid var(--border-color,#ddd);border-radius:7px;font-size:13px;width:200px;box-sizing:border-box;outline:none;"></div>
        <button class="btn-primary" onclick="openPurchaseModal()">${__('+ New Purchase Invoice')}</button>
      </div>
    </div>
    <div class="stats-row" style="margin-bottom:16px;">${
      (() => {
        const invs = db.purchase_invoices || [];
        const totalItems = invs.reduce((s, p) => s + (p._items||[]).reduce((a, it) => a + (it.qty||0), 0), 0);
        const totalShippingUSD = invs.reduce((s, p) => s + (p.currency==='EGP'?0:(p.shippingUSD||0)), 0);
        const totalShippingEGP = invs.reduce((s, p) => s + (p.currency==='EGP'?(p.shippingEGP||p.shippingUSD||0):0), 0);
        const totalCustoms = invs.reduce((s, p) => s + (p.customsEGP||0), 0);
        const totalCost = invs.reduce((s, p) => s + (p.totalCostEGP||0), 0);
        const shipParts = [];
        if (totalShippingUSD > 0) shipParts.push('$' + totalShippingUSD.toFixed(2));
        if (totalShippingEGP > 0) shipParts.push('EGP ' + totalShippingEGP.toFixed(2));
        const shipDisplay = shipParts.length ? shipParts.join(' + ') : '0.00';
        return `
          <div class="stat-card"><h3>${icon('clipboard')} ${__('Invoices')}</h3><p>${invs.length}</p></div>
          <div class="stat-card" style="border-right-color:#1565C0;"><h3>${icon('package')} ${__('Items')}</h3><p>${totalItems}</p></div>
          <div class="stat-card" style="border-right-color:#ffa000;"><h3>${icon('ship')} ${__('Shipping')}</h3><p>${shipDisplay}</p></div>
          <div class="stat-card" style="border-right-color:#6a1b9a;"><h3>${icon('building')} ${__('Customs')}</h3><p>EGP ${totalCustoms.toLocaleString(undefined,{minimumFractionDigits:2})}</p></div>
          <div class="stat-card" style="border-right-color:#c62828;"><h3>${icon('dollar')} ${__('Company Expenses')}</h3><p style="color:#1565C0;font-weight:700;">EGP ${totalCost.toLocaleString(undefined,{minimumFractionDigits:2})}</p></div>`;
      })()
    }</div>
    <table class="data-table" id="purch-table">
      <thead><tr>
        <th>${__('#')}</th><th>${__('Date')}</th><th>${__('Supplier')}</th><th>${__('Items')}</th><th>${__('Shipping')}</th><th>${__('Rate')}</th><th>${__('Customs')}</th><th>${__('Total (EGP)')}</th><th>${__('Curr.')}</th><th>${__('Actions')}</th>
      </tr></thead>
      <tbody>${(db.purchase_invoices||[]).map(p => `
        <tr>
          <td>${p.id}</td>
          <td>${p.date || '—'}</td>
          <td>${escapeHtml(p.supplier || '—')}</td>
          <td style="text-align:center;" data-search="${escapeHtml((p._items||[]).map(it => it.desc || '').join(' · ')).replace(/"/g,'&quot;')}">${(p._items||[]).length}</td>
          <td style="text-align:right;">${((p.currency||'USD')==='EGP'?(p.shippingEGP||p.shippingUSD||0):(p.shippingUSD||0)).toFixed(2)}</td>
          <td style="text-align:right;">${(p.currency||'USD')==='EGP'?'—':(p.exchangeRate||0).toFixed(2)}</td>
          <td style="text-align:right;">${(p.customsEGP||0).toFixed(2)}</td>
          <td style="text-align:right;font-weight:700;color:#1565C0;">${(p.totalCostEGP||0).toLocaleString(undefined,{minimumFractionDigits:2})}</td>
          <td style="text-align:center;"><span style="background:${(p.currency||'USD')==='EGP'?'#ffa000':'#1565C0'}20;color:${(p.currency||'USD')==='EGP'?'#ffa000':'#1565C0'};padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;">${p.currency||'USD'}</span></td>
          <td style="display:flex;gap:6px;">
            <button style="background:#1565C0;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="openPurchaseModal(db.purchase_invoices.find(x=>x.id==='${p.id}'))">${__('View / Edit')}</button>
            <button style="background:#ff9800;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="viewPurchaseCost('${p.id}')">${icon('chart')} ${__('Cost Calc')}</button>
            <button style="background:#c62828;color:white;border:none;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:12px;" onclick="setTimeout(() => deletePurchase('${p.id}'), 0)">${__('Delete')}</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--text-muted,#aaa);">' + __('No purchase invoices yet. Click "+ New Purchase Invoice" to add one.') + '</td></tr>'}
      </tbody>
    </table>`;
}

function filterPurchases(q) {
    LC.search('purch-table', q);
}

function openPurchaseModal(existing) {
    if (!existing) { purchNum++; _lss('lastPurchNum', purchNum); }
    const rec = existing || {};
    const t = new Date();
    const pCurr = rec.currency || 'USD';

    const items = rec._items || [{ desc: '', qty: 1, priceUSD: 0 }];

    openModalShell(`<div style="position:relative;width:100%;max-width:960px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div style="background:var(--card-bg,white);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;padding:20px 28px;">
        <h2 style="color:#1565C0;margin:0 0 16px;font-size:20px;">${icon('package')} ${existing ? __('Edit') : __('New')} ${__('Purchase Invoice')}</h2>

        <div style="display:flex;gap:14px;margin-bottom:16px;flex-wrap:wrap;">
          <label style="font-size:12px;font-weight:600;color:#1565C0;">${__('Invoice No')}
            <input id="p-no" type="text" value="${rec.id || 'PURCH-' + String(purchNum).padStart(4, '0')}" style="width:120px;border:1px solid #90caf9;padding:6px;border-radius:4px;font-size:13px;display:block;">
          </label>
          <label style="font-size:12px;font-weight:600;color:#1565C0;">${__('Date')}
            <input id="p-date" type="text" value="${rec.date || _isoDate(t)}" style="width:120px;border:1px solid #90caf9;padding:6px;border-radius:4px;font-size:13px;display:block;">
          </label>
          <label style="font-size:12px;font-weight:600;color:#1565C0;">${__('Supplier')}
            <input id="p-supplier" type="text" value="${escapeHtml(rec.supplier || '')}" placeholder="${__('Supplier name')}" style="width:200px;border:1px solid #90caf9;padding:6px;border-radius:4px;font-size:13px;display:block;">
          </label>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <span style="font-size:12px;font-weight:600;color:#1565C0;">${__('Currency')}</span>
            <input type="hidden" id="p-currency" value="${pCurr}">
            <div style="display:flex;gap:2px;">
              <button class="p-curr-btn" data-curr="USD" onclick="setPCurrency('USD')" style="padding:5px 16px;border:2px solid #90caf9;border-radius:6px;cursor:pointer;font-size:13px;font-weight:700;background:${pCurr==='USD'?'#1565C0':'var(--card-bg,white)'};color:${pCurr==='USD'?'white':'#1565C0'};">USD</button>
              <button class="p-curr-btn" data-curr="EGP" onclick="setPCurrency('EGP')" style="padding:5px 16px;border:2px solid #90caf9;border-radius:6px;cursor:pointer;font-size:13px;font-weight:700;background:${pCurr==='EGP'?'#1565C0':'var(--card-bg,white)'};color:${pCurr==='EGP'?'white':'#1565C0'};">EGP</button>
            </div>
          </div>
        </div>

        <div id="p-rate-section" style="display:${pCurr==='EGP'?'none':''};flex-wrap:wrap;gap:14px;margin-bottom:16px;background:var(--card-bg,#e3f2fd);padding:14px;border-radius:8px;border:1px solid var(--border-color,#bbdefb);">
          <label style="display:inline-flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:#1565C0;">
            ${__('Exchange Rate (USD → EGP)')}
            <input type="number" id="p-rate" value="${rec.exchangeRate || '50'}" step="0.01" min="0.01" oninput="pCalc()" style="width:130px;padding:6px;border:1px solid #90caf9;border-radius:4px;font-size:13px;font-weight:700;">
          </label>
        </div>

        <div style="display:flex;gap:14px;margin-bottom:16px;flex-wrap:wrap;background:var(--card-bg,#e3f2fd);padding:14px;border-radius:8px;border:1px solid var(--border-color,#bbdefb);">
          <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:#1565C0;">
            ${__('Customs (EGP)')}
            <input type="number" id="p-customs" value="${rec.customsEGP || '0'}" step="1" min="0" oninput="pCalc()" style="width:130px;padding:6px;border:1px solid #90caf9;border-radius:4px;font-size:13px;font-weight:700;">
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:#1565C0;">
            <span id="p-ship-label">${__('Shipping Cost')} (${pCurr})</span>
            <input type="number" id="p-shipping" value="${pCurr==='EGP'?(rec.shippingEGP||'0'):(rec.shippingUSD||'0')}" step="1" min="0" oninput="pCalc()" style="width:130px;padding:6px;border:1px solid #90caf9;border-radius:4px;font-size:13px;font-weight:700;">
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;font-size:12px;font-weight:600;color:#1565C0;">
            ${__('Notes')}
            <input id="p-notes" type="text" value="${escapeHtml(rec.notes || '')}" placeholder="${__('Optional notes')}" style="width:200px;border:1px solid #90caf9;padding:6px;border-radius:4px;font-size:13px;">
          </label>
        </div>

        <div class="no-print-in-modal" style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <button onclick="pAddRow()" style="${B('#4CAF50')}">${__('+ Add Item')}</button>
          <button onclick="pRemoveRow()" style="${B('#f44336')}">${__('− Remove')}</button>
          <button onclick="pSave(this)" style="${B('#1565C0')}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> ${__('Save Purchase Invoice')}</button>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:13px;" id="p-items">
          <thead><tr style="background:#1565C0;color:white;">
            <th style="${TH()}width:48%;">${__('Product Description')}</th>
            <th style="${TH()}width:12%;">${__('Qty')}</th>
            <th style="${TH()}width:20%;"><span id="p-unit-header">${__('Unit Cost')}${pCurr==='EGP'?'':' (' + __('USD') + ')'}</span></th>
            <th style="${TH()}width:20%;">${__('Total')}</th>
          </tr></thead>
          <tbody>${items.map(it => pRowHTML(it.desc, it.qty, it.priceUSD)).join('')}</tbody>
        </table>

        <div id="p-cost-results" style="margin-top:12px;background:var(--card-bg,#e3f2fd);border-radius:8px;padding:14px;border:1px solid var(--border-color,#bbdefb);"></div>

        <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end;">
          <button onclick="closeModalShell()" style="background:var(--card-bg,white);border:1px solid var(--border-color,#ccc);padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;color:var(--text-color,#333);">${__('Close')}</button>
        </div>
      </div>
    </div>`);
    window.setPCurrency = function(curr) {
        document.getElementById('p-currency').value = curr;
        const isEGP = curr === 'EGP';
        const rateSection = document.getElementById('p-rate-section');
        if (rateSection) rateSection.style.display = isEGP ? 'none' : 'flex';
        const shipLabel = document.getElementById('p-ship-label');
        if (shipLabel) shipLabel.textContent = __('Shipping Cost') + ' (' + curr + ')';
        const unitHeader = document.getElementById('p-unit-header');
        if (unitHeader) unitHeader.textContent = __('Unit Cost') + (isEGP ? '' : ' (' + __('USD') + ')');
        document.querySelectorAll('.p-curr-btn').forEach(function(b) {
            var active = b.dataset.curr === curr;
            b.style.background = active ? '#1565C0' : 'var(--card-bg,white)';
            b.style.color = active ? 'white' : '#1565C0';
            b.style.borderColor = active ? '#1565C0' : '#90caf9';
        });
        pCalc();
    };
    pCalc();
}

// Fill the existing NEW purchase-invoice form with an AI-extracted draft.
// Opens a blank invoice (never an existing record) and never saves: the
// user reviews every line and presses Save Purchase Invoice themselves.
function openPurchaseModalFromAI(invoice) {
    if (!invoice || !Array.isArray(invoice.items) || !invoice.items.length) {
        toast(__('No valid invoice items could be extracted'), 'warn');
        return;
    }
    const currency = invoice.currency === 'EGP' ? 'EGP' : 'USD';
    openPurchaseModal();
    if (typeof window.setPCurrency === 'function') window.setPCurrency(currency);
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.value = value == null ? '' : String(value);
    };
    if (invoice.invoiceNo) set('p-no', invoice.invoiceNo);
    set('p-date', invoice.date || '');
    set('p-supplier', invoice.supplier || '');
    set('p-rate', currency === 'USD' ? (invoice.exchangeRate || 50) : 1);
    set('p-customs', invoice.customsEGP || 0);
    set('p-shipping', invoice.shipping || 0);
    set('p-notes', invoice.notes || '');
    const tbody = document.querySelector('#p-items tbody');
    if (tbody) tbody.innerHTML = invoice.items.map((it) => pRowHTML(it.desc, it.qty, it.price)).join('');
    pCalc();
    // Same invoice number as a saved record? Saving would replace it —
    // say so before the user presses Save.
    const existing = (db && db.purchase_invoices ? db.purchase_invoices : []).find(x => x.id === invoice.invoiceNo);
    if (existing) toast(__('An invoice with this number already exists. Saving will update it'), 'warn');
}

function pRowHTML(desc, qty, priceUSD) {
    const inS = 'width:100%;border:none;padding:6px;font-size:13px;background:var(--card-bg,#f9f9f9);border-radius:3px;font-family:inherit;';
    return `<tr>
      <td style="${TD()}"><input type="text" class="p-desc" value="${(desc||'').replace(/"/g, '&quot;')}" placeholder="${__('Product name...')}" style="${inS}text-align:right;"></td>
      <td style="${TD()}"><input type="number" class="p-qty" value="${qty||1}" oninput="pCalc()" style="${inS}text-align:center;font-weight:700;"></td>
      <td style="${TD()}"><input type="number" class="p-price" value="${priceUSD||0}" step="0.01" min="0" oninput="pCalc()" style="${inS}text-align:center;font-weight:700;"></td>
      <td style="${TD()}font-weight:700;text-align:center;font-size:14px;color:#1565C0;" class="p-total">0.00</td>
    </tr>`;
}

function pAddRow() {
    document.querySelector('#p-items tbody').insertAdjacentHTML('beforeend', pRowHTML('', 1, 0));
    pCalc();
}
function pRemoveRow() {
    const r = document.querySelectorAll('#p-items tbody tr');
    if (r.length > 1) { r[r.length - 1].remove(); pCalc(); }
}

function pCalc() {
    // Update item totals
    document.querySelectorAll('#p-items tbody tr').forEach(r => {
        const q = parseFloat(r.querySelector('.p-qty')?.value) || 0;
        const p = parseFloat(r.querySelector('.p-price')?.value) || 0;
        const total = r.querySelector('.p-total');
        if (total) total.textContent = (q * p).toFixed(2);
    });

    // Collect items
    const items = [];
    document.querySelectorAll('#p-items tbody tr').forEach(r => {
        const desc = r.querySelector('.p-desc')?.value || '';
        const qty = parseFloat(r.querySelector('.p-qty')?.value) || 0;
        const priceUSD = parseFloat(r.querySelector('.p-price')?.value) || 0;
        if (desc) items.push({ desc, qty, priceUSD });
    });

    const pCurrency = document.getElementById('p-currency')?.value || 'USD';
    const rate = pCurrency === 'EGP' ? 1 : (parseFloat(document.getElementById('p-rate')?.value) || 1);
    const customsEGP = parseFloat(document.getElementById('p-customs')?.value) || 0;
    const shippingTotal = parseFloat(document.getElementById('p-shipping')?.value) || 0;

    // Calculate using shared helper (rate=1 for EGP — math works identically)
    let grandTotalEGP = 0;
    const resultsDiv = document.getElementById('p-cost-results');
    if (items.length === 0) {
        if (resultsDiv) resultsDiv.innerHTML = '<div style="color:var(--text-muted,#888);text-align:center;padding:10px;">' + __('Add items to see cost breakdown') + '</div>';
        return;
    }

    const { rows, grandTotals } = calcLandedCost(items, rate, customsEGP, shippingTotal);
    grandTotalEGP = grandTotals.totalEGP;

    const isEGP = pCurrency === 'EGP';
    const C = c => isEGP ? 'EGP' : c; // label helper

    let html = `<table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead><tr style="background:#1565C0;color:white;">
        <th style="padding:6px;text-align:left;">${__('Product')}</th>
        <th style="padding:6px;text-align:center;">${__('Qty')}</th>
        <th style="padding:6px;text-align:right;">${__('Cost')} (${C('USD')})</th>
        <th style="padding:6px;text-align:right;">${__('Total')} (${C('USD')})</th>
        <th style="padding:6px;text-align:right;">${__('Shipping')} (${C('USD')})</th>
        <th style="padding:6px;text-align:right;">${__('Subtotal')} (${C('USD')})</th>
        <th style="padding:6px;text-align:right;">${__('Customs (EGP)')}</th>
        <th style="padding:6px;text-align:right;">${__('Total (EGP)')}</th>
        <th style="padding:6px;text-align:right;color:#ffd54f;">${__('Cost/Unit (EGP)')}</th>
      </tr></thead>
      <tbody>${rows.map(r => `
        <tr>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);font-weight:600;">${escapeHtml(r.desc)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:center;">${r.qty}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.priceUSD.toFixed(2)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.totalUSD.toFixed(2)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.shipUSD.toFixed(2)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.subUSD.toFixed(2)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.customsEGP.toFixed(2)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;font-weight:700;">${r.totalEGP.toFixed(2)}</td>
          <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;font-weight:700;color:#1565C0;">${r.unitEGP.toFixed(2)}</td>
        </tr>`).join('')}
      </tbody>
      <tfoot>
        <tr style="background:var(--card-bg,#e3f2fd);font-weight:700;font-size:13px;">
          <td style="padding:6px;">${__('TOTAL')}</td>
          <td style="padding:6px;text-align:center;">${grandTotals.qty}</td>
          <td></td>
          <td style="padding:6px;text-align:right;">${grandTotals.totalUSD.toFixed(2)}</td>
          <td style="padding:6px;text-align:right;">${grandTotals.shipUSD.toFixed(2)}</td>
          <td style="padding:6px;text-align:right;">${grandTotals.subUSD.toFixed(2)}</td>
          <td style="padding:6px;text-align:right;">${grandTotals.customsEGP.toFixed(2)}</td>
          <td style="padding:6px;text-align:right;color:#1565C0;">${grandTotals.totalEGP.toFixed(2)}</td>
          <td></td>
        </tr>
      </tfoot>
    </table>`;

    if (resultsDiv) resultsDiv.innerHTML = html;
}

function pCollect() {
    const items = [];
    document.querySelectorAll('#p-items tbody tr').forEach(r => {
        items.push({
            desc: r.querySelector('.p-desc')?.value || '',
            qty: parseFloat(r.querySelector('.p-qty')?.value) || 0,
            priceUSD: parseFloat(r.querySelector('.p-price')?.value) || 0
        });
    });
    const pCurrency = document.getElementById('p-currency')?.value || 'USD';
    const rate = pCurrency === 'EGP' ? 1 : (parseFloat(document.getElementById('p-rate')?.value) || 1);
    const customsEGP = parseFloat(document.getElementById('p-customs')?.value) || 0;
    const shippingVal = parseFloat(document.getElementById('p-shipping')?.value) || 0;
    const validItems = items.filter(it => it.desc && it.qty > 0);
    const { grandTotals } = validItems.length ? calcLandedCost(validItems, rate, customsEGP, shippingVal) : { grandTotals: { totalEGP: 0 } };

    return {
        id: document.getElementById('p-no')?.value || 'PURCH-' + String(purchNum).padStart(4, '0'),
        date: document.getElementById('p-date')?.value || '',
        supplier: document.getElementById('p-supplier')?.value || '',
        notes: document.getElementById('p-notes')?.value || '',
        currency: pCurrency,
        exchangeRate: rate,
        customsEGP: customsEGP,
        shippingUSD: pCurrency === 'EGP' ? 0 : shippingVal,
        shippingEGP: pCurrency === 'EGP' ? shippingVal : 0,
        _items: validItems,
        totalCostEGP: grandTotals.totalEGP
    };
}

async function pSave(btn) {
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + __('Saving…'); }
    const rec = pCollect();
    if (rec._items.length === 0) { toast(__('Add at least one item')); if (btn) { btn.disabled = false; btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> ' + __('Save Purchase Invoice'); } return; }
    const i = db.purchase_invoices.findIndex(x => x.id === rec.id);
    if (i >= 0) db.purchase_invoices[i] = rec;
    else db.purchase_invoices.push(rec);
    await saveDB('purchase_invoices');
    const _rate = rec.currency === 'EGP' ? 1 : (rec.exchangeRate || 1);
    const _ship = rec.currency === 'EGP' ? (rec.shippingEGP || 0) : (rec.shippingUSD || 0);
    const _cr = calcLandedCost(rec._items, _rate, rec.customsEGP, _ship).rows;
    let _cu = 0;
    _cr.forEach(r => {
        const inv = db.inventory?.find(x => x.name?.toLowerCase() === r.desc.toLowerCase());
        if (inv) { inv.costPrice = r.unitEGP; _cu++; }
    });
    if (_cu > 0) {
        await saveDB('inventory');
        logActivity('update', `${__('Updated cost price for')} ${_cu} ${__('inventory item')}${_cu>1?'s':''} ${__('from purchase invoice #')}${rec.id}`);
    }
    toast(__('Purchase invoice saved'));
    closeModalShell();
    renderPurchases(document.getElementById('view-container'));
    logActivity(i >= 0 ? 'update' : 'add', (i >= 0 ? __('Updated') : __('Created')) + ' ' + __('purchase invoice #') + rec.id);
}

async function deletePurchase(id) {
    const rec = db.purchase_invoices.find(p => p.id === id);
    db.purchase_invoices = db.purchase_invoices.filter(p => p.id !== id);
    await saveDB('purchase_invoices');
    renderPurchases(document.getElementById('view-container'));
    logActivity('delete', __('Deleted purchase invoice #') + id, rec ? {action:'delete',collection:'purchase_invoices',data:JSON.stringify(rec)} : null);
}

function viewPurchaseCost(id) {
    const rec = db.purchase_invoices.find(x => x.id === id);
    if (!rec) { toast(__('Purchase invoice not found')); return; }
    if (!rec._items || rec._items.length === 0) { toast(__('No items in this invoice')); return; }

    const pCurr = rec.currency || 'USD';
    const isEGP = pCurr === 'EGP';
    const _rate = isEGP ? 1 : (rec.exchangeRate || 1);
    const _ship = isEGP ? (rec.shippingEGP || 0) : (rec.shippingUSD || 0);

    const { rows, grandTotals } = calcLandedCost(
        rec._items.map(it => ({ desc: it.desc, qty: it.qty, priceUSD: it.priceUSD })),
        _rate,
        rec.customsEGP || 0,
        _ship
    );

    openModalShell(`<div style="position:relative;width:100%;max-width:960px;margin:auto;">
      <button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;">×</button>
      <div style="background:var(--card-bg,white);border:1px solid var(--border-color,#ccc);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:'Segoe UI',Tahoma,sans-serif;color:var(--text-color,#333);overflow:hidden;padding:20px 28px;">
        <h2 style="color:#1565C0;margin:0 0 6px;font-size:20px;">${icon('chart')} ${__('Cost Analysis')}: #${escapeHtml(rec.id)}</h2>
        <div style="color:var(--text-muted,#666);font-size:13px;margin-bottom:16px;">
          ${rec.supplier ? __('Supplier:') + ' ' + escapeHtml(rec.supplier) + ' · ' : ''}
          ${rec.date ? __('Date:') + ' ' + escapeHtml(rec.date) + ' · ' : ''}
          ${__('Currency:')} ${pCurr} ·
          ${isEGP ? '' : __('Rate:') + ' ' + (_rate).toFixed(2) + ' ' + __('EGP/USD') + ' ·'}
          ${__('Customs:')} ${(rec.customsEGP||0).toFixed(2)} EGP ·
          ${__('Shipping:')} ${isEGP ? 'EGP ' + _ship.toFixed(2) : '$' + _ship.toFixed(2)}
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr style="background:#1565C0;color:white;">
            <th style="padding:6px;text-align:left;">${__('Product')}</th>
            <th style="padding:6px;text-align:center;">${__('Qty')}</th>
            <th style="padding:6px;text-align:right;">${__('Unit Cost')} (${isEGP?'EGP':'USD'})</th>
            <th style="padding:6px;text-align:right;">${__('Total')} (${isEGP?'EGP':'USD'})</th>
            <th style="padding:6px;text-align:right;">${__('Shipping')} (${isEGP?'EGP':'USD'})</th>
            <th style="padding:6px;text-align:right;">${__('Subtotal')} (${isEGP?'EGP':'USD'})</th>
            <th style="padding:6px;text-align:right;">${__('Customs (EGP)')}</th>
            <th style="padding:6px;text-align:right;">${__('Total (EGP)')}</th>
            <th style="padding:6px;text-align:right;color:#ffd54f;">${__('Cost/Unit (EGP)')}</th>
          </tr></thead>
          <tbody>${rows.map(r => `
            <tr>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);font-weight:600;">${escapeHtml(r.desc)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:center;">${r.qty}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.priceUSD.toFixed(2)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.totalUSD.toFixed(2)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.shipUSD.toFixed(2)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.subUSD.toFixed(2)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;">${r.customsEGP.toFixed(2)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;font-weight:700;">${r.totalEGP.toFixed(2)}</td>
              <td style="padding:5px 6px;border-bottom:1px solid var(--border-color,#eee);text-align:right;font-weight:700;color:#1565C0;">${r.unitEGP.toFixed(2)}</td>
            </tr>`).join('')}
          </tbody>
          <tfoot>
            <tr style="background:var(--card-bg,#e3f2fd);font-weight:700;font-size:13px;">
              <td style="padding:6px;">${__('TOTAL')}</td>
              <td style="padding:6px;text-align:center;">${grandTotals.qty}</td>
              <td></td>
              <td style="padding:6px;text-align:right;">${grandTotals.totalUSD.toFixed(2)}</td>
              <td style="padding:6px;text-align:right;">${grandTotals.shipUSD.toFixed(2)}</td>
              <td style="padding:6px;text-align:right;">${grandTotals.subUSD.toFixed(2)}</td>
              <td style="padding:6px;text-align:right;">${grandTotals.customsEGP.toFixed(2)}</td>
              <td style="padding:6px;text-align:right;color:#1565C0;">${grandTotals.totalEGP.toFixed(2)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>

        <div style="margin-top:14px;display:flex;gap:8px;justify-content:flex-end;">
          <button onclick="closeModalShell()" style="background:var(--card-bg,white);border:1px solid var(--border-color,#ccc);padding:8px 20px;border-radius:7px;cursor:pointer;font-size:13px;color:var(--text-color,#333);">${__('Close')}</button>
        </div>
      </div>
    </div>`);
}

// ═══════════════════════════════════════════