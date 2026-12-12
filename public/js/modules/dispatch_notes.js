var _dispatchNum = parseInt(_ls('lastDispatchNum')) || 1;

function renderDispatchNotes(container) {
  var html = '<div style="padding:20px;">';
  html += '<div class="section-header"><h2 style="margin:0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-left:8px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg> ' + __('أذون الصرف') + '</h2>';
  html += '<button onclick="openDispatchModal()" style="'+B('#1A4325')+'margin-right:12px;">' + __('+ إذن صرف جديد') + '</button></div>';

  var notes = db.dispatch_notes || [];
  // Stats row
  var pending = notes.filter(function(n){return n.status !== 'delivered'}).length;
  html += '<div class="stats-row" style="display:flex;gap:12px;margin:20px 0;flex-wrap:wrap;">';
  html += '<div class="stat-card" style="flex:1;min-width:140px;background:var(--card-bg,white);border-radius:10px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08);text-align:center;border-right:3px solid #1A4325;"><div style="font-size:28px;font-weight:700;color:var(--text-color,#333);">'+notes.length+'</div><div style="font-size:12px;color:var(--text-muted,#888);margin-top:4px;">' + __('📋 إجمالي الأذون') + '</div></div>';
  html += '<div class="stat-card" style="flex:1;min-width:140px;background:var(--card-bg,white);border-radius:10px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08);text-align:center;border-right:3px solid #e65100;"><div style="font-size:28px;font-weight:700;color:#e65100;">'+pending+'</div><div style="font-size:12px;color:var(--text-muted,#888);margin-top:4px;">' + __('⏳ قيد التنفيذ') + '</div></div>';
  var totalItems = 0;
  for (var i = 0; i < notes.length; i++) {
    if (notes[i]._items) totalItems += notes[i]._items.length;
  }
  html += '<div class="stat-card" style="flex:1;min-width:140px;background:var(--card-bg,white);border-radius:10px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08);text-align:center;border-right:3px solid #1565C0;"><div style="font-size:28px;font-weight:700;color:var(--text-color,#333);">'+totalItems+'</div><div style="font-size:12px;color:var(--text-muted,#888);margin-top:4px;">' + __('📦 إجمالي الأصناف') + '</div></div>';
  html += '</div>';

  // Search bar
  html += '<div style="margin:12px 0;"><input id="dispatch-search" type="text" placeholder="' + __('🔍 بحث في أذون الصرف...') + '" oninput="filterDispatch()" style="width:100%;max-width:380px;padding:10px 14px;border:1px solid var(--border-color,#ddd);border-radius:8px;font-size:14px;background:var(--card-bg,white);color:var(--text-color,#333);outline:none;"></div>';

  // Table
  html += '<table id="dispatch-list-table" style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr>';
  html += '<th style="'+TH()+'">' + __('رقم') + '</th><th style="'+TH()+'">' + __('التاريخ') + '</th><th style="'+TH()+'">' + __('المستودع') + '</th><th style="'+TH()+'">' + __('جهة الصرف') + '</th><th style="'+TH()+'">' + __('الأصناف') + '</th><th style="'+TH()+'">' + __('الحالة') + '</th><th style="'+TH()+'">' + __('إجراءات') + '</th>';
  html += '</tr></thead><tbody id="dispatch-tbody">';

  // Sort by date desc, then by id desc
  var sorted = notes.slice().sort(function(a,b){return b.date.localeCompare(a.date) || b.id.localeCompare(a.id);});
  for (var i = 0; i < sorted.length; i++) {
    var n = sorted[i];
    var itemCount = n._items ? n._items.length : 0;
    var statusBadge = n.status === 'delivered'
      ? '<span style="background:#4CAF50;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">' + __('تم التسليم') + '</span>'
      : '<span style="background:#e65100;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">' + __('قيد التنفيذ') + '</span>';
    html += '<tr ondblclick="openDispatchModal(\''+escapeHtml(n.id)+'\')" style="cursor:pointer;">';
    html += '<td style="'+TD()+'text-align:center;font-weight:600;">'+escapeHtml(n.id)+'</td>';
    html += '<td style="'+TD()+'text-align:center;">'+escapeHtml(n.date)+'</td>';
    html += '<td style="'+TD()+'text-align:center;">'+escapeHtml(n.warehouse||'-')+'</td>';
    html += '<td style="'+TD()+'text-align:center;">'+escapeHtml(n.destination||'-')+'</td>';
    html += '<td style="'+TD()+'text-align:center;">'+itemCount+'</td>';
    html += '<td style="'+TD()+'text-align:center;">'+statusBadge+'</td>';
    html += '<td style="'+TD()+'text-align:center;white-space:nowrap;">';
    html += '<button onclick="event.stopPropagation();openDispatchModal(\''+escapeHtml(n.id)+'\')" style="background:#1565C0;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">✏️</button> ';
    html += '<button onclick="event.stopPropagation();duplicateDispatch(\''+escapeHtml(n.id)+'\')" style="background:#ff9800;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">' + __('Dup') + '</button> ';
    html += '<button onclick="event.stopPropagation();downloadDispatchPDF(\''+escapeHtml(n.id)+'\')" style="background:#25D366;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">' + __('PDF') + '</button> ';
    html += '<button onclick="event.stopPropagation();deleteDispatch(\''+escapeHtml(n.id)+'\')" style="background:#c62828;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">🗑️</button>';
    html += '</td></tr>';
  }
  html += '</tbody></table></div>';
  container.innerHTML = html;
}

function filterDispatch() {
  var q = (document.getElementById('dispatch-search')?.value || '').trim();
  LC.search('dispatch-list-table', q);
}

function openDispatchModal(existingId) {
  var existing = null;
  var isEdit = false;
  if (existingId) {
    existing = db.dispatch_notes.find(function(x){return x.id === existingId;});
    if (existing) isEdit = true;
  }
    var rec = existing || {};
  var t = new Date();
  var dp = rec.date ? rec.date.split(/[/-]/) : null;
  var dd = dp ? dp[2] : String(t.getDate()).padStart(2, '0');
  var mm = dp ? dp[1] : String(t.getMonth() + 1).padStart(2, '0');
  var yy = dp ? dp[0] : t.getFullYear();
  var refNo = rec.id || 'DISP-' + String(_dispatchNum).padStart(6, '0');

  var DI = function(w) { return 'border:1px solid var(--border-color,#ccc);background:var(--card-bg,white);width:' + w + ';height:32px;text-align:center;font-size:16px;font-family:inherit;outline:none;padding:0 4px;color:var(--text-color,#333);'; };
  var fld = function(label, id, val, dir, flex, ph) {
    return '<div style="display:flex;align-items:center;gap:10px;' + (flex ? 'flex:1;' : '') + '"><span style="font-size:14px;font-weight:600;color:#1A4325;white-space:nowrap;min-width:80px;">' + label + '</span><input id="' + id + '" type="text" value="' + (val||'').replace(/"/g,'&quot;') + '" placeholder="' + (ph||'') + '" dir="' + (dir||'') + '" style="flex:1;background:transparent;border:none;border-bottom:1.5px solid var(--border-color,#ccc);height:34px;padding:0 8px;font-size:15px;outline:none;font-family:inherit;color:var(--text-color,#333);' + (dir==='rtl'?'text-align:right;':'') + '"></div>';
  };

  var itemsHtml = '';
  var items = rec._items || [{ code:'', name:'', unit:'Piece', qty:'1', costCenter:'', notes:'' }];
  for (var i = 0; i < items.length; i++) {
    itemsHtml += dispatchItemRowHtml(i, items[i]);
  }

  var statusOpts = ['pending', 'delivered'];
  var statusHtml = '';
  for (var i = 0; i < statusOpts.length; i++) {
    var sel = (rec.status || 'pending') === statusOpts[i] ? 'selected' : '';
    statusHtml += '<option value="' + statusOpts[i] + '" ' + sel + '>' + (statusOpts[i] === 'pending' ? __('قيد التنفيذ') : __('تم التسليم')) + '</option>';
  }

  openModalShell('<div style="position:relative;width:100%;max-width:960px;margin:auto;">' +
    '<button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;color:var(--text-color,#333);">×</button>' +
    '<div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;">' +
      '<button onclick="dispAddRow()" class="disp-wiz-step2only" style="' + B('#2E7D32') + '">' + __('+ إضافة صنف') + '</button>' +
      '<button onclick="showInventoryPicker()" class="disp-wiz-step2only" style="' + B('#1565C0') + '">' + __('📦 من المخزن') + '</button>' +
      '<button onclick="dispatchSaveAndPrint()" class="disp-wiz-saveonly" style="' + B('#1A4325') + '">' + __('🖨️ Print & Save') + '</button>' +
      '<button onclick="dispPrintPreview()" class="disp-wiz-saveonly" style="' + B('#1565C0') + '">' + __('Print Preview') + '</button>' +
      '<button onclick="dispatchSaveOnly(this)" class="disp-wiz-saveonly" style="' + B('#e65100') + '">' + __('💾 حفظ') + '</button>' +
    '</div>' +
    '<div class="inv-wiz-progress no-print-in-modal" style="display:none;">' +
      '<div class="inv-wiz-steps">' +
        '<div class="inv-wiz-dot active" data-s="1" onclick="dispShowStep(1)"><span>1</span><label>' + __('البيانات') + '</label></div>' +
        '<div class="inv-wiz-line"></div>' +
        '<div class="inv-wiz-dot" data-s="2" onclick="dispShowStep(2)"><span>2</span><label>' + __('الأصناف') + '</label></div>' +
        '<div class="inv-wiz-line"></div>' +
        '<div class="inv-wiz-dot" data-s="3" onclick="dispShowStep(3)"><span>3</span><label>' + __('الاستلام') + '</label></div>' +
      '</div>' +
    '</div>' +
    '<div id="dispatch-modal-card" class="inv-wiz-card" style="background:var(--card-bg,white);border:1px solid var(--border-color,#999);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:\'Segoe UI\',Roboto,sans-serif;overflow:hidden;">' +
      // Header
      '<div style="display:flex;align-items:stretch;border-bottom:2px solid #1A4325;">' +
        '<div style="background:#1A4325;width:140px;padding:14px;display:flex;align-items:center;justify-content:center;"><img src="optech-green-dot copy.png" alt="" style="width:100%;height:auto;" onerror="this.style.display=\'none\'"></div>' +
        '<div style="flex:1;text-align:center;padding:20px;background:var(--card-bg,white);">' +
          '<div style="font-family:\'Times New Roman\',serif;color:#1A4325;font-size:38px;text-transform:uppercase;letter-spacing:2px;font-weight:700;line-height:1.1;">' + __('إذن صرف') + '</div>' +
          '<div style="color:var(--text-muted,#555);font-size:14px;margin-top:6px;">' + __('Dispatch Note — Ref:') + ' <strong>' + refNo + '</strong></div>' +
        '</div>' +
      '</div>' +
      // Body
      '<div class="inv-step inv-step-1" style="padding:28px 36px;display:flex;flex-direction:column;gap:18px;">' +
        // Date + status
        '<div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">' +
          '<div style="display:flex;align-items:center;gap:8px;"><span style="font-size:14px;font-weight:600;color:#1A4325;">' + __('التاريخ:') + '</span><input id="disp-d" type="text" value="' + dd + '" style="' + DI('50px') + '"> / <input id="disp-m" type="text" value="' + mm + '" style="' + DI('50px') + '"> / <input id="disp-y" type="text" value="' + yy + '" style="' + DI('70px') + '"></div>' +
          '<div style="display:flex;align-items:center;gap:8px;"><span style="font-size:14px;font-weight:600;color:#1A4325;">' + __('الحالة:') + '</span><select id="disp-status" style="padding:6px 12px;border:1px solid var(--border-color,#ccc);border-radius:4px;font-size:14px;background:var(--card-bg,white);color:var(--text-color,#333);">' + statusHtml + '</select></div>' +
        '</div>' +
        // Section + Manager
        '<div style="display:flex;gap:24px;flex-wrap:wrap;">' +
          fld(__('القسم:'), 'disp-section', rec.section||'', 'rtl', true) +
          fld(__('المدير المسؤول:'), 'disp-manager', rec.manager||'', 'rtl', true) +
        '</div>' +
        // Warehouse + Destination
        '<div style="display:flex;gap:24px;flex-wrap:wrap;">' +
          fld(__('المستودع:'), 'disp-warehouse', rec.warehouse||'', 'rtl', true) +
          fld(__('جهة الصرف:'), 'disp-destination', rec.destination||'', 'rtl', true) +
        '</div>' +
        // Items table
        '<div class="inv-step inv-step-2 no-print" style="margin-top:8px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
            '<span style="font-size:15px;font-weight:700;color:#1A4325;">' + __('الأصناف') + '</span>' +
            '<div style="display:flex;gap:6px;">' +
              '<button onclick="dispAddRow()" style="background:#2E7D32;color:white;border:none;padding:6px 14px;border-radius:5px;cursor:pointer;font-size:12px;">' + __('+ إضافة صنف') + '</button>' +
              '<button onclick="showInventoryPicker()" style="background:#1565C0;color:white;border:none;padding:6px 14px;border-radius:5px;cursor:pointer;font-size:12px;">' + __('📦 من المخزن') + '</button>' +
            '</div>' +
          '</div>' +
          '<div style="overflow-x:auto;">' +
            '<table style="width:100%;border-collapse:collapse;font-size:13px;" id="disp-items-table">' +
              '<thead><tr>' +
                '<th style="' + TH() + 'width:40px;">' + __('م') + '</th>' +
                '<th style="' + TH() + '">' + __('الكود') + '</th>' +
                '<th style="' + TH() + '">' + __('اسم الصنف') + '</th>' +
                '<th style="' + TH() + 'width:80px;">' + __('الوحدة') + '</th>' +
                '<th style="' + TH() + 'width:80px;">' + __('الكمية') + '</th>' +
                '<th style="' + TH() + '">' + __('مركز التكلفة') + '</th>' +
                '<th style="' + TH() + '">' + __('ملاحظات') + '</th>' +
                '<th style="' + TH() + 'width:40px;"></th>' +
              '</tr></thead>' +
              '<tbody id="disp-items-body">' + itemsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>' +
        // Receiving section
        '<div class="inv-step inv-step-3 no-print" style="margin-top:12px;padding:16px;background:var(--card-bg,#f9f9f9);border:1px solid var(--border-color,#ddd);border-radius:8px;">' +
          '<div style="font-size:14px;font-weight:700;color:#1A4325;margin-bottom:10px;">' + __('📝 استلام الأصناف') + '</div>' +
          '<div style="font-size:12px;color:var(--text-muted,#666);margin-bottom:12px;">' + __('تم استلام الأصناف بدون كسر وتسلم بحالة جيدة.') + '</div>' +
          '<div style="display:flex;gap:24px;flex-wrap:wrap;">' +
            fld(__('المستلم:'), 'disp-received-by', rec.receivedBy||'', 'rtl', true) +
            fld(__('تاريخ الاستلام:'), 'disp-received-date', rec.receivedDate||(dd+'/'+mm+'/'+yy), '', true) +
            fld(__('مسؤول المخزن:'), 'disp-warehouse-officer', rec.warehouseOfficer||'', 'rtl', true) +
          '</div>' +
        '</div>' +
        // Notes
        fld(__('ملاحظات:'), 'disp-notes', rec.notes||'', 'rtl', false) +
      '</div>' +
      // Footer
      '<div style="display:flex;height:10px;width:100%;"><div style="background:#0b2414;flex:1;"></div><div style="background:#1A4325;flex:1;"></div><div style="background:#2E7D32;flex:1;"></div><div style="background:#4CAF50;flex:1;"></div></div>' +
    '</div></div>');

  dispInitWizard();
}
// ═══ MOBILE STEPPER WIZARD (≤768px — same shared pattern as the other wizards) ═══
// Steps: البيانات → الأصناف → الاستلام. Reuses the same DOM; CSS shows one
// .inv-step at a time so every existing function keeps working.
function dispInitWizard(){
  var card=document.getElementById('dispatch-modal-card');
  if(!card)return;
  var bar=document.createElement('div');
  bar.className='inv-wiz-actions no-print-in-modal';
  bar.style.display='none';
  bar.innerHTML=
    '<div class="inv-wiz-actions-s1">' +
      '<button onclick="document.getElementById(\'disp-warehouse\').focus()">🏭 ' + __('المستودع') + '</button>' +
    '</div>' +
    '<div class="inv-wiz-actions-s2">' +
      '<button onclick="dispAddRow()">＋ ' + __('+ إضافة صنف') + '</button>' +
      '<button onclick="showInventoryPicker()">📦 ' + __('من المخزن') + '</button>' +
    '</div>' +
    '<div class="inv-wiz-actions-s3">' +
      '<button onclick="dispatchSaveOnly(this)" class="inv-wa">💾 ' + __('💾 حفظ') + '</button>' +
    '</div>';
  card.parentElement.insertBefore(bar, card);
  if(!card.querySelector('.inv-wiz-nav')){
    var nav=document.createElement('div');
    nav.className='inv-wiz-nav no-print-in-modal';
    nav.innerHTML=
      '<button class="inv-wiz-back" onclick="dispPrevStep()">← ' + __('Back') + '</button>' +
      '<div class="inv-wiz-nav-err"></div>' +
      '<button class="inv-wiz-next" onclick="dispNextStep()">' + __('Next') + ' →</button>' +
      '<button class="inv-wiz-done" onclick="dispatchSaveAndPrint()">✓ ' + __('Done') + '</button>';
    card.appendChild(nav);
  }
  if(!window._wizShellPatched){
    window._wizShellPatched=true;
    var shellClose=closeModalShell;
    window._wizOnModalReopen=function(){
      var c=document.querySelector('.inv-wiz-card'); if(!c) return;
      var fn={ 'invoice-modal-card':function(){ invShowStep(invCurStep()); },
               'quotation-modal-card':function(){ if(typeof qShowStep==='function') qShowStep(qCurStep()); },
               'receipt-modal-card':function(){ if(typeof recShowStep==='function') recShowStep(recCurStep()); },
               'po-modal-card':function(){ if(typeof poShowStep==='function') poShowStep(poCurStep()); },
               'dispatch-modal-card':function(){ if(typeof dispShowStep==='function') dispShowStep(dispCurStep()); } }[c.id];
      if(fn) fn();
    };
    window.closeModalShell=function(){ shellClose(); window._wizOnModalReopen(); };
    var _pick=pickInventoryItem;
    window.pickInventoryItem=function(id,mode){ _pick(id,mode); if(mode==='invoice') invShowStep(2); else if(mode==='quotation') qShowStep(2); };
  }
  if(window.matchMedia('(max-width:768px)').matches) dispShowStep(1);
}
function dispCurStep(){
  var s=document.querySelector('.inv-wiz-card .inv-step:not([hidden])');
  if(!s)return 1;
  var m=s.className.match(/inv-step-(\d)/);
  return m?+m[1]:1;
}
function dispShowStep(n){
  if(!window.matchMedia('(max-width:768px)').matches) return;
  n=Math.max(1,Math.min(3,n));
  var card=document.getElementById('dispatch-modal-card');
  if(!card)return;
  card.querySelectorAll('.inv-step').forEach(function(s){ s.hidden=(s.className.indexOf('inv-step-'+n)<0); });
  document.querySelectorAll('.inv-wiz-dot').forEach(function(d){ d.classList.toggle('active',+d.dataset.s===n); d.classList.toggle('done',+d.dataset.s<n); });
  document.querySelectorAll('.inv-wiz-actions [class*=inv-wiz-actions-s]').forEach(function(g){ g.style.display=(g.className.indexOf('s'+n)>=0)?'flex':'none'; });
  var nb=card.querySelector('.inv-wiz-back'), nx=card.querySelector('.inv-wiz-next'), dn=card.querySelector('.inv-wiz-done'), err=card.querySelector('.inv-wiz-nav-err');
  if(nb)nb.hidden=(n===1);
  if(nx)nx.hidden=(n===3);
  if(dn)dn.hidden=(n!==3);
  if(err){err.textContent='';}
  var isMobile=window.matchMedia('(max-width:768px)').matches;
  var bar=document.querySelector('.inv-wiz-actions');
  if(bar)bar.style.display=isMobile?'flex':'none';
  var prog=document.querySelector('.inv-wiz-progress');
  if(prog)prog.style.display=isMobile?'block':'none';
  var sc=document.querySelector('.app-modal-overlay-scroll');
  if(sc)sc.scrollTop=0;
  var ov=document.getElementById('app-modal-overlay');
  if(ov)ov.scrollTop=0;
}
function dispValidateStep(n){
  var g=function(id){ return document.getElementById(id); };
  if(n===1){
    if(!(g('disp-warehouse')?.value||'').trim())return __('Warehouse is required');
    if(!(g('disp-destination')?.value||'').trim())return __('Destination is required');
  }
  if(n===2){
    var rows=document.querySelectorAll('#disp-items-body tr');
    var has=false;
    for(var i=0;i<rows.length;i++){ var nm=rows[i].querySelector('[data-disp-field=name]'); if(nm&&(nm.value||'').trim()){has=true;break;} }
    if(!has)return __('Add at least one item');
  }
  return '';
}
function dispNextStep(){
  var n=dispCurStep();
  var err=dispValidateStep(n);
  if(err){
    var el=document.querySelector('.inv-wiz-card .inv-wiz-nav-err');
    if(el){el.textContent=err;el.style.color='#e65100';}
    toast(err);
    return;
  }
  dispShowStep(n+1);
}
function dispPrevStep(){ dispShowStep(dispCurStep()-1); }

function dispatchItemRowHtml(idx, item) {
  var IT = function(w) { return 'width:' + w + ';padding:6px 4px;border:1px solid var(--border-color,#ddd);background:var(--card-bg,white);color:var(--text-color,#333);font-size:13px;text-align:center;outline:none;font-family:inherit;'; };
  var code = item && item.code ? item.code.replace(/"/g,'&quot;') : '';
  var name = item && item.name ? item.name.replace(/"/g,'&quot;') : '';
  var unit = item && item.unit ? item.unit.replace(/"/g,'&quot;') : 'Piece';
  var qty = item && item.qty ? item.qty : '1';
  var costCenter = item && item.costCenter ? item.costCenter.replace(/"/g,'&quot;') : '';
  var notes = item && item.notes ? item.notes.replace(/"/g,'&quot;') : '';
  return '<tr>' +
    '<td style="' + TD() + 'text-align:center;font-weight:600;">' + (idx + 1) + '</td>' +
    '<td style="' + TD() + 'padding:0;"><input type="text" value="' + code + '" style="' + IT('100%') + '" data-disp-field="code"></td>' +
    '<td style="' + TD() + 'padding:0;"><input type="text" value="' + name + '" style="' + IT('100%') + ';min-width:180px;" data-disp-field="name"></td>' +
    '<td style="' + TD() + 'padding:0;"><input type="text" value="' + unit + '" style="' + IT('100%') + '" data-disp-field="unit"></td>' +
    '<td style="' + TD() + 'padding:0;"><input type="number" value="' + qty + '" style="' + IT('100%') + '" data-disp-field="qty"></td>' +
    '<td style="' + TD() + 'padding:0;"><input type="text" value="' + costCenter + '" style="' + IT('100%') + ';min-width:100px;" data-disp-field="costCenter"></td>' +
    '<td style="' + TD() + 'padding:0;"><input type="text" value="' + notes + '" style="' + IT('100%') + ';min-width:100px;" data-disp-field="notes"></td>' +
    '<td style="' + TD() + 'text-align:center;"><button onclick="dispRemoveRow(this)" style="background:#c62828;color:white;border:none;border-radius:3px;cursor:pointer;font-size:12px;width:24px;height:24px;line-height:1;">×</button></td>' +
  '</tr>';
}

function dispAddRow() {
  var tbody = document.getElementById('disp-items-body');
  if (!tbody) return;
  var rowHtml = dispatchItemRowHtml(tbody.children.length, {});
  var tr = document.createElement('tr');
  tr.innerHTML = rowHtml;
  tbody.appendChild(tr);
}

function dispRemoveRow(btn) {
  var tr = btn.closest('tr');
  if (tr && tr.parentElement) {
    tr.parentElement.removeChild(tr);
    // Re-number
    var rows = document.getElementById('disp-items-body')?.querySelectorAll('tr');
    if (rows) {
      for (var i = 0; i < rows.length; i++) {
        var firstTd = rows[i].querySelector('td');
        if (firstTd) firstTd.textContent = i + 1;
      }
    }
  }
}

function showInventoryPicker() {
  var inv = db.inventory || [];
  if (inv.length === 0) { toast(__('المخزن فارغ — أضف أصناف أولاً')); return; }
  var opts = '';
  for (var i = 0; i < inv.length; i++) {
    var it = inv[i];
    opts += '<option value="' + i + '">' + escapeHtml(it.name) + (it.sku ? ' (' + escapeHtml(it.sku) + ')' : '') + ' — ' + (it.currentStock || 0) + ' ' + (it.unit||'') + '</option>';
  }
  // Simple select and add
  var sel = document.createElement('div');
  sel.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:10002;';
  sel.innerHTML = '<div style="background:var(--card-bg,white);padding:24px;border-radius:12px;max-width:500px;width:90%;box-shadow:0 10px 40px rgba(0,0,0,.3);">' +
    '<h3 style="margin:0 0 16px;color:#1A4325;">' + __('📦 اختيار من المخزن') + '</h3>' +
    '<select id="inv-picker-select" style="width:100%;padding:10px;border:1px solid var(--border-color,#ccc);border-radius:6px;font-size:14px;background:var(--card-bg,white);color:var(--text-color,#333);margin-bottom:16px;" size="8">' + opts + '</select>' +
    '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
      '<button onclick="this.closest(\'div[style]\').remove()" style="background:#888;color:white;border:none;padding:8px 18px;border-radius:6px;cursor:pointer;">' + __('إلغاء') + '</button>' +
      '<button onclick="addSelectedInventoryItem()" style="background:#1A4325;color:white;border:none;padding:8px 18px;border-radius:6px;cursor:pointer;">' + __('+ إضافة') + '</button>' +
    '</div></div>';
  document.body.appendChild(sel);
  window._invPickerEl = sel;
}

function addSelectedInventoryItem() {
  var sel = document.getElementById('inv-picker-select');
  if (!sel || sel.selectedIndex < 0) return;
  var inv = db.inventory || [];
  var item = inv[parseInt(sel.value)];
  if (!item) return;
  var tbody = document.getElementById('disp-items-body');
  if (!tbody) return;
  var rowHtml = dispatchItemRowHtml(tbody.children.length, {
    code: item.sku || '',
    name: item.name || '',
    unit: item.unit || 'Piece',
    qty: '1',
    costCenter: '',
    notes: ''
  });
  var tr = document.createElement('tr');
  tr.innerHTML = rowHtml;
  tbody.appendChild(tr);
  // Close picker
  if (window._invPickerEl) {
    window._invPickerEl.remove();
    window._invPickerEl = null;
  }
}

function dispatchCollect() {
  var g = function(id) { return document.getElementById(id); };
  var tbody = document.getElementById('disp-items-body');
  var items = [];
  if (tbody) {
    var rows = tbody.querySelectorAll('tr');
    for (var i = 0; i < rows.length; i++) {
      var inputs = rows[i].querySelectorAll('input[data-disp-field]');
      var rowData = {};
      for (var j = 0; j < inputs.length; j++) {
        rowData[inputs[j].getAttribute('data-disp-field')] = inputs[j].value || '';
      }
      var name = (rowData.name || '').trim();
      if (name) items.push({ code: rowData.code || '', name: name, unit: rowData.unit || 'Piece', qty: rowData.qty || '1', costCenter: rowData.costCenter || '', notes: rowData.notes || '' });
    }
  }
  if (items.length === 0) items.push({ code:'', name:'', unit:'Piece', qty:'1', costCenter:'', notes:'' });
  var refNoEl = document.querySelector('#dispatch-modal-card strong');
  var refNo = refNoEl ? refNoEl.textContent : 'DISP-' + String(_dispatchNum).padStart(6, '0');
  return {
    id: refNo,
    date: (g('disp-d')?.value || '') + '/' + (g('disp-m')?.value || '') + '/' + (g('disp-y')?.value || ''),
    section: g('disp-section')?.value || '',
    manager: g('disp-manager')?.value || '',
    warehouse: g('disp-warehouse')?.value || '',
    destination: g('disp-destination')?.value || '',
    _items: items,
    receivedBy: g('disp-received-by')?.value || '',
    receivedDate: g('disp-received-date')?.value || '',
    warehouseOfficer: g('disp-warehouse-officer')?.value || '',
    status: g('disp-status')?.value || 'pending',
    notes: g('disp-notes')?.value || ''
  };
}

async function _pushDispatch(rec) {
  var i = db.dispatch_notes.findIndex(function(x){return x.id === rec.id;});
  if (i >= 0) { db.dispatch_notes[i] = rec; } else {
    db.dispatch_notes.push(rec);
    _dispatchNum++;
    _lss('lastDispatchNum', _dispatchNum);
  }
  await saveDB('dispatch_notes');
  addNotification(i >= 0 ? 'update' : 'add', (i >= 0 ? __('إذن صرف تم التحديث') : __('إذن صرف تم الإضافة')), '#' + rec.id + ' — ' + rec.destination + ' (' + rec.date + ')');
  _refreshView();
}

async function dispatchSaveOnly(btn) {
  if(dispatchSaveOnly._busy)return;dispatchSaveOnly._busy=true;
  try{
  showBtnSpinner(btn, __('جاري الحفظ…'));
  await _pushDispatch(dispatchCollect());
  toast(__('✅ تم حفظ إذن الصرف'));
  if(window.matchMedia('(max-width:768px)').matches){ closeModalShell(); return; }
  if (btn) { btn.textContent = __('✅ تم الحفظ!'); btn.style.background = '#2E7D32'; btn.disabled = false; setTimeout(function(){ btn.textContent = __('💾 حفظ'); btn.style.background = '#e65100'; }, 2000); }
  }finally{ dispatchSaveOnly._busy=false; }
}

async function dispatchSaveAndPrint() {
  if(dispatchSaveAndPrint._busy) return; // reentrancy guard — re-fired evaluations once duplicated records
  dispatchSaveAndPrint._busy=true;
  try{
  var rec = dispatchCollect();
  // Mobile wizard: saving ends the flow — close and confirm (no print dialog).
  if(window.matchMedia('(max-width:768px)').matches){
    await _pushDispatch(rec);
    toast(__('✅ تم حفظ إذن الصرف'));
    closeModalShell();
    return;
  }
  await _pushDispatch(rec);
  _lss('printDispatchData', JSON.stringify(rec));
  // Same title treatment as invoices/receipts (see recSaveAndPrint):
  // the saved PDF is named after document.title at print time.
  var dest=(rec.destination||rec.warehouse||'DN').trim().replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g,'');
  var num=(rec.id||'DISP').replace(/\//g,'-');
  var date=(rec.date||'').replace(/-/g,'').replace(/\//g,'');
  _printViaFrame('print/Dispatch-Note.html', rec.id, dest+'_'+num+'_'+date);
  }finally{ dispatchSaveAndPrint._busy=false; }
}

// Manual print fallback: open the filled template in a new tab (print=false),
// for browsers where the hidden iframe's print() is blocked.
function dispPrintPreview(){
  var rec = dispatchCollect();
  _lss('printDispatchData', JSON.stringify(rec));
  _openPrintPreview('print/Dispatch-Note.html', rec.id || 'PREVIEW');
}
async function downloadDispatchPDF(id){ await _downloadDocPDF('dispatch-note', id, 'dispatch_note.pdf'); }

async function deleteDispatch(id) {
  if (!confirm(__('هل أنت متأكد من حذف إذن الصرف ') + id + __('؟'))) return;
  db.dispatch_notes = db.dispatch_notes.filter(function(x){return x.id !== id;});
  try {
    await saveDB('dispatch_notes');
    addNotification('delete', __('إذن صرف محذوف'), '#' + id);
  } catch(e) {
    toast(__('❌ فشل الحذف'));
  }
  _refreshView();
}

function duplicateDispatch(id) {
  var orig = db.dispatch_notes.find(function(x){return x.id === id;});
  if (!orig) return;
  _dispatchNum++;
  _lss('lastDispatchNum', _dispatchNum);
  var copy = JSON.parse(JSON.stringify(orig));
  delete copy.id;
  var t = new Date();
  var dd = String(t.getDate()).padStart(2, '0');
  var mm = String(t.getMonth() + 1).padStart(2, '0');
  var yy = t.getFullYear();
  copy.date = dd + '/' + mm + '/' + yy;
  openDispatchModal(null);
  // Pre-fill from copy
  setTimeout(function() {
    var setVal = function(id, val) { var el = document.getElementById(id); if (el) el.value = val || ''; };
    setVal('disp-section', copy.section);
    setVal('disp-manager', copy.manager);
    setVal('disp-warehouse', copy.warehouse);
    setVal('disp-destination', copy.destination);
    setVal('disp-received-by', copy.receivedBy);
    setVal('disp-received-date', copy.receivedDate);
    setVal('disp-warehouse-officer', copy.warehouseOfficer);
    setVal('disp-notes', copy.notes);
    var tbody = document.getElementById('disp-items-body');
    if (tbody && copy._items) {
      // Clear default row
      tbody.innerHTML = '';
      for (var i = 0; i < copy._items.length; i++) {
        var tr = document.createElement('tr');
        tr.innerHTML = dispatchItemRowHtml(i, copy._items[i]);
        tbody.appendChild(tr);
      }
    }
  }, 50);
}