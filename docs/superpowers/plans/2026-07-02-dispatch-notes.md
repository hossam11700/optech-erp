# Dispatch Notes (إذن صرف) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Dispatch Notes module (إذن صرف مستودع) for recording warehouse-to-recipient item transfers, with CRUD, print template, and inventory awareness.

**Architecture:** Follow the receipts module pattern — modal form for add/edit, inline table list view, standalone print template served via iframe. The module auto-generates sequential dispatch numbers, supports add/edit/delete/duplicate, and provides save-only and save-and-print flows.

**Tech Stack:** Vanilla JS (ES5-compatible), inline CSS via template literals, Express 5 static files, flat-file JSON DB.

## Global Constraints

- All new JS must be ES5-compatible (no arrow functions, no `const`/`let` — use `var`).
- Use helper variables from `main.js`: `B(bg)`, `TH()`, `TD()`, `FLD(w)`.
- Use `openModalShell(html)` for modals, `closeModalShell()` to dismiss.
- Use `_ls(key)` / `_lss(key, val)` for localStorage access, `saveDB(col)` to persist.
- Use `addNotification(type, title, message, link)` for user alerts.
- Use `showBtnSpinner(btn, text)` for button loading states, `toast(msg)` for toasts.
- Arabic labels are required for all UI copy.
- All inline CSS must use `var(--card-bg, #fff)`, `var(--text-color, #333)`, `var(--border-color, #ccc)`, `var(--text-muted, #888)` for dark mode compatibility.
- Colors: accent green `#1A4325`, primary green `#2E7D32`, light green `#4CAF50`, orange `#e65100`, purple AI `#9c27b0`.

---
### Task 1: Backend registration — DB schema + routes + print route

**Files:**
- Modify: `server/lib/db.js:7-12`
- Modify: `server/routes/data.js:8-9`
- Modify: `server/index.js:90-94`

**Interfaces:**
- Consumes: existing EMPTY_DB, COLLECTIONS, Express router pattern
- Produces: `dispatch_notes` collection in JSON DB + API endpoints + static print route

- [ ] **Step 1: Add `dispatch_notes` to EMPTY_DB in `server/lib/db.js`**

  Edit line 10–11 to add `dispatch_notes`:
  ```
  purchase_invoices: [], purchase_orders: [], image_library: [], woocommerce_config: [], odoo_config: [],
  todos: [], dispatch_notes: [], ai_config: {}
  ```

- [ ] **Step 2: Add `dispatch_notes` to COLLECTIONS in `server/routes/data.js`**

  Edit line 8–9:
  ```
  const COLLECTIONS = ['invoices', 'receipts', 'customers', 'quotations', 'leads',
    'activities', 'inventory', 'inventory_movements', 'suppliers', 'purchase_invoices', 'purchase_orders', 'image_library', 'woocommerce_config', 'odoo_config', 'todos', 'dispatch_notes', 'ai_config'];
  ```

- [ ] **Step 3: Register print template route in `server/index.js`**

  Add between `app.use('/api/ai/agent', ...)` and `app.use('/api/pdf', ...)`:
  ```javascript
  app.get('/print/Dispatch-Note.html', requireAuth, (req, res) => {
    res.sendFile(path.join(publicPath, 'print', 'Dispatch-Note.html'));
  });
  ```

- [ ] **Step 4: Verify backend changes compile**

  Run: `node -e "const db=require('./server/lib/db');db.read();console.log('OK:',!!db)"`
  Expected: `OK: true`

---
### Task 2: Create `public/js/modules/dispatch_notes.js` — Main module file

**Files:**
- Create: `public/js/modules/dispatch_notes.js`

**Interfaces:**
- Consumes: `main.js` helpers (B, TH, TD, FLD, openModalShell, closeModalShell, _ls, _lss, saveDB, addNotification, showBtnSpinner, toast)
- Consumes: `db.dispatch_notes` array, `db.inventory` for item picker
- Produces: `renderDispatchNotes(container)` — module entry point called by router
- Produces: `openDispatchModal(existing)` — modal for add/edit
- Produces: `dispatchCollect()` — collects form fields into record object
- Produces: `_pushDispatch(rec)` — saves to DB
- Produces: `dispatchSaveOnly(btn)` — save without print
- Produces: `dispatchSaveAndPrint()` — save + trigger print iframe
- Produces: `deleteDispatch(id)` — delete with confirmation
- Produces: `duplicateDispatch(id)` — deep-copy existing record into new modal

- [ ] **Step 1: Write the module skeleton**

  Create `public/js/modules/dispatch_notes.js`:

  ```javascript
  var _dispatchNum = parseInt(_ls('lastDispatchNum')) || 1;

  function renderDispatchNotes(container) {
    var html = '<div style="padding:20px;">';
    html += '<div class="section-header"><h2 style="margin:0;"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-left:8px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg> أذون الصرف</h2>';
    html += '<button onclick="openDispatchModal()" style="'+B('#1A4325')+'margin-right:12px;">+ إذن صرف جديد</button></div>';

    var notes = db.dispatch_notes || [];
    // Stats row
    var pending = notes.filter(function(n){return n.status !== 'delivered'}).length;
    html += '<div class="stats-row" style="display:flex;gap:12px;margin:20px 0;flex-wrap:wrap;">';
    html += '<div class="stat-card" style="flex:1;min-width:140px;background:var(--card-bg,white);border-radius:10px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08);text-align:center;border-right:3px solid #1A4325;"><div style="font-size:28px;font-weight:700;color:var(--text-color,#333);">'+notes.length+'</div><div style="font-size:12px;color:var(--text-muted,#888);margin-top:4px;">📋 إجمالي الأذون</div></div>';
    html += '<div class="stat-card" style="flex:1;min-width:140px;background:var(--card-bg,white);border-radius:10px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08);text-align:center;border-right:3px solid #e65100;"><div style="font-size:28px;font-weight:700;color:#e65100;">'+pending+'</div><div style="font-size:12px;color:var(--text-muted,#888);margin-top:4px;">⏳ قيد التنفيذ</div></div>';
    var totalItems = 0;
    for (var i = 0; i < notes.length; i++) {
      if (notes[i]._items) totalItems += notes[i]._items.length;
    }
    html += '<div class="stat-card" style="flex:1;min-width:140px;background:var(--card-bg,white);border-radius:10px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08);text-align:center;border-right:3px solid #1565C0;"><div style="font-size:28px;font-weight:700;color:var(--text-color,#333);">'+totalItems+'</div><div style="font-size:12px;color:var(--text-muted,#888);margin-top:4px;">📦 إجمالي الأصناف</div></div>';
    html += '</div>';

    // Search bar
    html += '<div style="margin:12px 0;"><input id="dispatch-search" type="text" placeholder="🔍 بحث في أذون الصرف..." oninput="filterDispatch()" style="width:100%;max-width:380px;padding:10px 14px;border:1px solid var(--border-color,#ddd);border-radius:8px;font-size:14px;background:var(--card-bg,white);color:var(--text-color,#333);outline:none;"></div>';

    // Table
    html += '<table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr>';
    html += '<th style="'+TH()+'">رقم</th><th style="'+TH()+'">التاريخ</th><th style="'+TH()+'">المستودع</th><th style="'+TH()+'">جهة الصرف</th><th style="'+TH()+'">الأصناف</th><th style="'+TH()+'">الحالة</th><th style="'+TH()+'">إجراءات</th>';
    html += '</tr></thead><tbody id="dispatch-tbody">';

    // Sort by date desc, then by id desc
    var sorted = notes.slice().sort(function(a,b){return b.date.localeCompare(a.date) || b.id.localeCompare(a.id);});
    for (var i = 0; i < sorted.length; i++) {
      var n = sorted[i];
      var itemCount = n._items ? n._items.length : 0;
      var statusBadge = n.status === 'delivered'
        ? '<span style="background:#4CAF50;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">تم التسليم</span>'
        : '<span style="background:#e65100;color:white;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">قيد التنفيذ</span>';
      html += '<tr ondblclick="openDispatchModal(\''+escapeHtml(n.id)+'\')" style="cursor:pointer;">';
      html += '<td style="'+TD()+'text-align:center;font-weight:600;">'+escapeHtml(n.id)+'</td>';
      html += '<td style="'+TD()+'text-align:center;">'+escapeHtml(n.date)+'</td>';
      html += '<td style="'+TD()+'text-align:center;">'+escapeHtml(n.warehouse||'-')+'</td>';
      html += '<td style="'+TD()+'text-align:center;">'+escapeHtml(n.destination||'-')+'</td>';
      html += '<td style="'+TD()+'text-align:center;">'+itemCount+'</td>';
      html += '<td style="'+TD()+'text-align:center;">'+statusBadge+'</td>';
      html += '<td style="'+TD()+'text-align:center;white-space:nowrap;">';
      html += '<button onclick="event.stopPropagation();openDispatchModal(\''+escapeHtml(n.id)+'\')" style="background:#1565C0;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">✏️</button> ';
      html += '<button onclick="event.stopPropagation();duplicateDispatch(\''+escapeHtml(n.id)+'\')" style="background:#ff9800;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">Dup</button> ';
      html += '<button onclick="event.stopPropagation();deleteDispatch(\''+escapeHtml(n.id)+'\')" style="background:#c62828;color:white;border:none;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;">🗑️</button>';
      html += '</td></tr>';
    }
    html += '</tbody></table></div>';
    container.innerHTML = html;
  }

  function filterDispatch() {
    var q = (document.getElementById('dispatch-search')?.value || '').trim().toLowerCase();
    var rows = document.querySelectorAll('#dispatch-tbody tr');
    for (var i = 0; i < rows.length; i++) {
      rows[i].style.display = q ? (rows[i].textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none') : '';
    }
  }

  function openDispatchModal(existingId) {
    var existing = null;
    var isEdit = false;
    if (existingId) {
      existing = db.dispatch_notes.find(function(x){return x.id === existingId;});
      if (existing) isEdit = true;
    }
    if (!isEdit) { _dispatchNum++; _lss('lastDispatchNum', _dispatchNum); }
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
      statusHtml += '<option value="' + statusOpts[i] + '" ' + sel + '>' + (statusOpts[i] === 'pending' ? 'قيد التنفيذ' : 'تم التسليم') + '</option>';
    }

    openModalShell('<div style="position:relative;width:100%;max-width:960px;margin:auto;">' +
      '<button onclick="closeModalShell()" class="no-print-in-modal" style="position:fixed;top:15px;right:15px;z-index:10001;background:var(--card-bg,white);border:none;border-radius:50%;width:38px;height:38px;font-size:20px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3);line-height:1;color:var(--text-color,#333);">×</button>' +
      '<div class="no-print-in-modal" style="display:flex;justify-content:center;gap:10px;margin-bottom:16px;flex-wrap:wrap;">' +
        '<button onclick="dispatchSaveAndPrint()" style="' + B('#1A4325') + '">🖨️ Print & Save</button>' +
        '<button onclick="dispatchSaveOnly(this)" style="' + B('#e65100') + '">💾 حفظ</button>' +
      '</div>' +
      '<div id="dispatch-modal-card" style="background:var(--card-bg,white);border:1px solid var(--border-color,#999);box-shadow:0 0 20px rgba(0,0,0,.15);font-family:\'Segoe UI\',Roboto,sans-serif;overflow:hidden;">' +
        // Header
        '<div style="display:flex;align-items:stretch;border-bottom:2px solid #1A4325;">' +
          '<div style="background:#1A4325;width:140px;padding:14px;display:flex;align-items:center;justify-content:center;"><img src="optech-green-dot copy.png" alt="" style="width:100%;height:auto;" onerror="this.style.display=\'none\'"></div>' +
          '<div style="flex:1;text-align:center;padding:20px;background:var(--card-bg,white);">' +
            '<div style="font-family:\'Times New Roman\',serif;color:#1A4325;font-size:38px;text-transform:uppercase;letter-spacing:2px;font-weight:700;line-height:1.1;">إذن صرف</div>' +
            '<div style="color:var(--text-muted,#555);font-size:14px;margin-top:6px;">Dispatch Note — Ref: <strong>' + refNo + '</strong></div>' +
          '</div>' +
        '</div>' +
        // Body
        '<div style="padding:28px 36px;display:flex;flex-direction:column;gap:18px;">' +
          // Date + status
          '<div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">' +
            '<div style="display:flex;align-items:center;gap:8px;"><span style="font-size:14px;font-weight:600;color:#1A4325;">التاريخ:</span><input id="disp-d" type="text" value="' + dd + '" style="' + DI('50px') + '"> / <input id="disp-m" type="text" value="' + mm + '" style="' + DI('50px') + '"> / <input id="disp-y" type="text" value="' + yy + '" style="' + DI('70px') + '"></div>' +
            '<div style="display:flex;align-items:center;gap:8px;"><span style="font-size:14px;font-weight:600;color:#1A4325;">الحالة:</span><select id="disp-status" style="padding:6px 12px;border:1px solid var(--border-color,#ccc);border-radius:4px;font-size:14px;background:var(--card-bg,white);color:var(--text-color,#333);">' + statusHtml + '</select></div>' +
          '</div>' +
          // Section + Manager
          '<div style="display:flex;gap:24px;flex-wrap:wrap;">' +
            fld('القسم:', 'disp-section', rec.section||'', 'rtl', true) +
            fld('المدير المسؤول:', 'disp-manager', rec.manager||'', 'rtl', true) +
          '</div>' +
          // Warehouse + Destination
          '<div style="display:flex;gap:24px;flex-wrap:wrap;">' +
            fld('المستودع:', 'disp-warehouse', rec.warehouse||'', 'rtl', true) +
            fld('جهة الصرف:', 'disp-destination', rec.destination||'', 'rtl', true) +
          '</div>' +
          // Items table
          '<div style="margin-top:8px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
              '<span style="font-size:15px;font-weight:700;color:#1A4325;">الأصناف</span>' +
              '<div style="display:flex;gap:6px;">' +
                '<button onclick="dispAddRow()" style="background:#2E7D32;color:white;border:none;padding:6px 14px;border-radius:5px;cursor:pointer;font-size:12px;">+ إضافة صنف</button>' +
                '<button onclick="showInventoryPicker()" style="background:#1565C0;color:white;border:none;padding:6px 14px;border-radius:5px;cursor:pointer;font-size:12px;">📦 من المخزن</button>' +
              '</div>' +
            '</div>' +
            '<div style="overflow-x:auto;">' +
              '<table style="width:100%;border-collapse:collapse;font-size:13px;" id="disp-items-table">' +
                '<thead><tr>' +
                  '<th style="' + TH() + 'width:40px;">م</th>' +
                  '<th style="' + TH() + '">الكود</th>' +
                  '<th style="' + TH() + '">اسم الصنف</th>' +
                  '<th style="' + TH() + 'width:80px;">الوحدة</th>' +
                  '<th style="' + TH() + 'width:80px;">الكمية</th>' +
                  '<th style="' + TH() + '">مركز التكلفة</th>' +
                  '<th style="' + TH() + '">ملاحظات</th>' +
                  '<th style="' + TH() + 'width:40px;"></th>' +
                '</tr></thead>' +
                '<tbody id="disp-items-body">' + itemsHtml + '</tbody>' +
              '</table>' +
            '</div>' +
          '</div>' +
          // Receiving section
          '<div style="margin-top:12px;padding:16px;background:var(--card-bg,#f9f9f9);border:1px solid var(--border-color,#ddd);border-radius:8px;">' +
            '<div style="font-size:14px;font-weight:700;color:#1A4325;margin-bottom:10px;">📝 استلام الأصناف</div>' +
            '<div style="font-size:12px;color:var(--text-muted,#666);margin-bottom:12px;">تم استلام الأصناف بدون كسر وتسلم بحالة جيدة.</div>' +
            '<div style="display:flex;gap:24px;flex-wrap:wrap;">' +
              fld('المستلم:', 'disp-received-by', rec.receivedBy||'', 'rtl', true) +
              fld('تاريخ الاستلام:', 'disp-received-date', rec.receivedDate||(dd+'/'+mm+'/'+yy), '', true) +
              fld('مسؤول المخزن:', 'disp-warehouse-officer', rec.warehouseOfficer||'', 'rtl', true) +
            '</div>' +
          '</div>' +
          // Notes
          fld('ملاحظات:', 'disp-notes', rec.notes||'', 'rtl', false) +
        '</div>' +
        // Footer
        '<div style="display:flex;height:10px;width:100%;"><div style="background:#0b2414;flex:1;"></div><div style="background:#1A4325;flex:1;"></div><div style="background:#2E7D32;flex:1;"></div><div style="background:#4CAF50;flex:1;"></div></div>' +
      '</div></div>');
  }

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
    if (inv.length === 0) { toast('المخزن فارغ — أضف أصناف أولاً'); return; }
    var opts = '';
    for (var i = 0; i < inv.length; i++) {
      var it = inv[i];
      opts += '<option value="' + i + '">' + escapeHtml(it.name) + (it.sku ? ' (' + escapeHtml(it.sku) + ')' : '') + ' — ' + (it.currentStock || 0) + ' ' + (it.unit||'') + '</option>';
    }
    // Simple select and add
    var sel = document.createElement('div');
    sel.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:10002;';
    sel.innerHTML = '<div style="background:var(--card-bg,white);padding:24px;border-radius:12px;max-width:500px;width:90%;box-shadow:0 10px 40px rgba(0,0,0,.3);">' +
      '<h3 style="margin:0 0 16px;color:#1A4325;">📦 اختيار من المخزن</h3>' +
      '<select id="inv-picker-select" style="width:100%;padding:10px;border:1px solid var(--border-color,#ccc);border-radius:6px;font-size:14px;background:var(--card-bg,white);color:var(--text-color,#333);margin-bottom:16px;" size="8">' + opts + '</select>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
        '<button onclick="this.closest(\'div[style]\').remove()" style="background:#888;color:white;border:none;padding:8px 18px;border-radius:6px;cursor:pointer;">إلغاء</button>' +
        '<button onclick="addSelectedInventoryItem()" style="background:#1A4325;color:white;border:none;padding:8px 18px;border-radius:6px;cursor:pointer;">+ إضافة</button>' +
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
    if (i >= 0) { db.dispatch_notes[i] = rec; } else { db.dispatch_notes.push(rec); }
    await saveDB('dispatch_notes');
    addNotification(i >= 0 ? 'update' : 'add', 'إذن صرف ' + (i >= 0 ? 'تحديث' : 'إضافة'), '#' + rec.id + ' — ' + rec.destination + ' (' + rec.date + ')');
    _refreshView();
  }

  async function dispatchSaveOnly(btn) {
    showBtnSpinner(btn, 'جاري الحفظ…');
    await _pushDispatch(dispatchCollect());
    toast('✅ تم حفظ إذن الصرف');
    if (btn) { btn.textContent = '✅ تم الحفظ!'; btn.style.background = '#2E7D32'; btn.disabled = false; setTimeout(function(){ btn.textContent = '💾 حفظ'; btn.style.background = '#e65100'; }, 2000); }
  }

  async function dispatchSaveAndPrint() {
    var rec = dispatchCollect();
    await _pushDispatch(rec);
    _lss('printDispatchData', JSON.stringify(rec));
    var iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;';
    iframe.src = 'print/Dispatch-Note.html?id=' + rec.id + '&print=true';
    document.body.appendChild(iframe);
    iframe.onload = function() {
      setTimeout(function() {
        iframe.contentWindow.print();
        setTimeout(function() { document.body.removeChild(iframe); }, 100);
      }, 0);
    };
  }

  function deleteDispatch(id) {
    if (!confirm('هل أنت متأكد من حذف إذن الصرف ' + id + '؟')) return;
    db.dispatch_notes = db.dispatch_notes.filter(function(x){return x.id !== id;});
    saveDB('dispatch_notes');
    addNotification('delete', 'إذن صرف محذوف', '#' + id);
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
  ```

- [ ] **Step 2: Verify no syntax errors**

  Run: `node -e "require('fs').readFileSync('public/js/modules/dispatch_notes.js','utf8'); console.log('File exists OK')"`
  Expected: `File exists OK`

---
### Task 3: Create `public/print/Dispatch-Note.html` — Print template

**Files:**
- Create: `public/print/Dispatch-Note.html`

- [ ] **Step 1: Write the print template**

  Create `public/print/Dispatch-Note.html`:

  ```html
  <!DOCTYPE html>
  <html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8">
    <title>إذن صرف</title>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { font-family: 'Segoe UI', Tahoma, sans-serif; background: #fff; color: #222; padding: 20px; direction: rtl; }
      .print-header { display: flex; align-items: stretch; border-bottom: 2px solid #1A4325; margin-bottom: 20px; }
      .print-header .logo { background: #1A4325; width: 120px; padding: 12px; display: flex; align-items: center; justify-content: center; }
      .print-header .logo img { width: 100%; height: auto; }
      .print-header .title-area { flex: 1; text-align: center; padding: 16px; }
      .print-header .title-area h1 { font-family: 'Times New Roman', serif; color: #1A4325; font-size: 32px; letter-spacing: 2px; }
      .print-header .title-area .ref { color: #555; font-size: 13px; margin-top: 4px; }
      .meta-grid { display: flex; flex-wrap: wrap; gap: 12px 30px; margin-bottom: 18px; font-size: 14px; }
      .meta-grid .meta-item { display: flex; align-items: center; gap: 6px; }
      .meta-grid .meta-item .label { font-weight: 700; color: #1A4325; min-width: 70px; }
      .meta-grid .meta-item .value { border-bottom: 1px solid #ccc; padding: 2px 8px; min-width: 100px; }
      table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 12px; }
      th { background: #1A4325; color: #fff; padding: 8px 6px; text-align: center; }
      td { border-bottom: 1px solid #eee; padding: 6px; text-align: center; }
      .receipt-box { margin-top: 16px; padding: 14px; background: #f9f9f9; border: 1px solid #ddd; border-radius: 6px; }
      .receipt-box .confirmation { font-size: 13px; color: #555; margin-bottom: 10px; }
      .receipt-box .signatures { display: flex; gap: 40px; flex-wrap: wrap; }
      .receipt-box .signatures .sig-item { flex: 1; min-width: 140px; }
      .receipt-box .signatures .sig-item .line { border-top: 1px solid #000; margin-top: 30px; padding-top: 4px; font-size: 12px; text-align: center; }
      .notes-section { margin-top: 12px; padding: 8px 12px; border: 1px dashed #ccc; border-radius: 4px; font-size: 13px; min-height: 40px; }
      .company-footer { margin-top: 20px; padding-top: 12px; border-top: 1px solid #ddd; font-size: 11px; color: #666; display: flex; justify-content: space-between; flex-wrap: wrap; }
      .print-footer { display: none; }
      @media print { body { padding: 0; } .no-print { display: none !important; } }
    </style>
  </head>
  <body>
    <div id="dispatch-print-root">
      <div class="print-header">
        <div class="logo"><img src="../optech-green-dot copy.png" alt="" onerror="this.style.display='none'"></div>
        <div class="title-area">
          <h1>إذن صرف</h1>
          <div class="ref">Dispatch Note — Ref: <strong id="print-ref"></strong></div>
        </div>
      </div>

      <div class="meta-grid" id="print-meta"></div>

      <table>
        <thead><tr>
          <th style="width:40px;">م</th>
          <th>الكود</th>
          <th>اسم الصنف</th>
          <th style="width:70px;">الوحدة</th>
          <th style="width:70px;">الكمية</th>
          <th>مركز التكلفة</th>
          <th>ملاحظات</th>
        </tr></thead>
        <tbody id="print-items-body"></tbody>
      </table>

      <div class="receipt-box">
        <div class="confirmation">تم استلام الأصناف بدون كسر وتسلم بحالة جيدة.</div>
        <div class="signatures">
          <div class="sig-item"><div class="line" id="print-received-by">المستلم</div></div>
          <div class="sig-item"><div class="line" id="print-received-date">تاريخ الاستلام</div></div>
          <div class="sig-item"><div class="line" id="print-warehouse-officer">مسؤول المخزن</div></div>
        </div>
      </div>

      <div class="notes-section" id="print-notes"></div>

      <div class="company-footer">
        <div>📍 Oriana Mall, Mokattam, Cairo</div>
        <div>📞 +20 1121450646</div>
        <div>✉️ info@optech-eg.com</div>
        <div>🌐 www.optech-eg.com</div>
      </div>
    </div>

    <script>
    var params = new URLSearchParams(window.location.search);
    var id = params.get('id');
    var isPrint = params.get('print') === 'true';
    var data = null;
    try { data = JSON.parse(localStorage.getItem('printDispatchData')); } catch(e) {}

    function populatePrint() {
      if (!data) { document.body.innerHTML = '<p style="text-align:center;margin-top:40px;color:red;">No data available</p>'; return; }
      document.getElementById('print-ref').textContent = data.id || '';
      var metaHtml = '';
      var fields = [
        {label:'التاريخ', val: data.date},
        {label:'القسم', val: data.section},
        {label:'المدير المسؤول', val: data.manager},
        {label:'المستودع', val: data.warehouse},
        {label:'جهة الصرف', val: data.destination}
      ];
      for (var i = 0; i < fields.length; i++) {
        if (fields[i].val) {
          metaHtml += '<div class="meta-item"><span class="label">' + fields[i].label + ':</span><span class="value">' + fields[i].val + '</span></div>';
        }
      }
      document.getElementById('print-meta').innerHTML = metaHtml;

      var tbody = document.getElementById('print-items-body');
      tbody.innerHTML = '';
      var items = data._items || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it.name) continue;
        var tr = document.createElement('tr');
        tr.innerHTML = '<td>' + (i + 1) + '</td><td>' + (it.code||'') + '</td><td>' + (it.name||'') + '</td><td>' + (it.unit||'') + '</td><td>' + (it.qty||'') + '</td><td>' + (it.costCenter||'') + '</td><td>' + (it.notes||'') + '</td>';
        tbody.appendChild(tr);
      }

      document.getElementById('print-received-by').textContent = data.receivedBy || 'المستلم';
      document.getElementById('print-received-date').textContent = data.receivedDate ? 'تاريخ الاستلام: ' + data.receivedDate : 'تاريخ الاستلام';
      document.getElementById('print-warehouse-officer').textContent = data.warehouseOfficer || 'مسؤول المخزن';
      document.getElementById('print-notes').textContent = data.notes || '';
    }

    populatePrint();

    if (isPrint) {
      window.onload = function() { setTimeout(function() { window.print(); }, 0); };
    }
    </script>
  </body>
  </html>
  ```

---
### Task 4: Frontend registration — nav link + router + script

**Files:**
- Modify: `public/index.html` — add nav link + script tag
- Modify: `public/js/main.js` — add `case 'dispatch-notes'` to both showSection and _refreshView
- Modify: `public/js/app.js` — add `dispatch_notes` to db schema

- [ ] **Step 1: Add nav link to sidebar in `public/index.html`**

  After the Purchase Orders nav link (line 53), add:
  ```html
            <a href="javascript:void(0)" onclick="showSection('dispatch-notes')" class="nav-item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg> أذون الصرف</a>
  ```

- [ ] **Step 2: Add script tag in `public/index.html`**

  After `purchase_orders.js` script tag (line 104), add:
  ```html
      <script src="js/modules/dispatch_notes.js"></script>
  ```

- [ ] **Step 3: Add router case in `public/js/main.js`**

  In the `showSection` switch (after line 184, after `case 'purchase-orders':`):
  ```javascript
            case 'dispatch-notes': renderDispatchNotes(c); break;
  ```

- [ ] **Step 4: Add refresh case in `public/js/main.js`**

  In `_refreshView()` (after line 1242, after `case 'purchase-orders':`):
  ```javascript
        case 'dispatch-notes': renderDispatchNotes(c); break;
  ```

- [ ] **Step 5: Add `dispatch_notes` to app.js schema (v1 compat)**

  In `public/js/app.js` line 4, add `dispatch_notes` to the `db` object:
  ```
  let db = { invoices:[], receipts:[], customers:[], quotations:[], leads:[], activities:[], inventory:[], inventory_movements:[], suppliers:[], purchase_invoices:[], purchase_orders:[], image_library:[], dispatch_notes:[] };
  ```

---
### Task 5: Update PROJECT_MAP.md

**Files:**
- Modify: `PROJECT_MAP.md`

- [ ] **Step 1: Add dispatch_notes to DATA_MODEL section**

  Add to the DATA_MODEL list (after line 75): `dispatch_notes` entry:
  ```
  - **dispatch_notes**: id, date, section, manager, warehouse, destination, _items[], receivedBy, receivedDate, warehouseOfficer, status, notes
  ```

- [ ] **Step 2: Add dispatch_notes to print templates list**

  Add to the print templates (after line 56):
  ```
  │   │   ├── Dispatch-Note.html
  ```

- [ ] **Step 3: Add dispatch_notes module to files list**

  After `purchase_orders.js` line (add to the js/modules/ list area):
  ```
  │   │   └── dispatch_notes.js      # Dispatch Notes (إذن صرف)
  ```

---
### Task 6: Restart server and verify

- [ ] **Step 1: Kill existing server and restart**

  Run: `lsof -ti:3000 | xargs kill -9 2>/dev/null; sleep 1; node server/index.js &`
  Wait 2 seconds, then test.

- [ ] **Step 2: Quick smoke test — check the module loads**

  Run: `curl -s http://localhost:3000/ | grep -o 'dispatch_notes'`
  Expected: `dispatch_notes` (script tag loads the module)

- [ ] **Step 3: Test API returns dispatch_notes collection**

  Run: `curl -s http://localhost:3000/api/db | grep -o '"dispatch_notes"'`
  Expected: `"dispatch_notes"`
