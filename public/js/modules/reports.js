function renderReports(container){
    const months=[__('Jan'),__('Feb'),__('Mar'),__('Apr'),__('May'),__('Jun'),__('Jul'),__('Aug'),__('Sep'),__('Oct'),__('Nov'),__('Dec')];
    const byMonth=new Array(12).fill(0);
    db.invoices.forEach(inv=>{const p=(inv.date||'').split('-');if(p.length===3)byMonth[parseInt(p[1])-1]+=parseFloat(inv.total)||0;});
    const ts=db.invoices.reduce((s,i)=>s+(parseFloat(i.total)||0),0),tr=db.receipts.reduce((s,r)=>s+(parseFloat(r.amount)||0),0)+db.invoices.reduce((s,i)=>s+(parseFloat(i._paid)||0),0);
    const totalExpenses = (db.purchase_invoices||[]).reduce((s,p)=>s+(p.totalCostEGP||0),0)+(db.purchase_orders||[]).reduce((s,o)=>s+(o.totalCostEGP||0),0);
    const netProfit = ts - totalExpenses;
    const expenseByMonth = new Array(12).fill(0), incomeByMonth = new Array(12).fill(0);
    (db.purchase_invoices||[]).forEach(p=>{const d=(p.date||'').split('-');if(d.length===3)expenseByMonth[parseInt(d[1])-1]+=parseFloat(p.totalCostEGP)||0;});
    (db.purchase_orders||[]).forEach(o=>{const d=(o.date||'').split('-');if(d.length===3)expenseByMonth[parseInt(d[1])-1]+=parseFloat(o.totalCostEGP)||0;});
    incomeByMonth.forEach((_,i)=>incomeByMonth[i]=byMonth[i]);
    container.innerHTML=`<h1 style="margin-bottom:20px;">${__('Reports & Analytics')}</h1>
        <div class="stats-grid" style="margin-bottom:22px;">
            <div class="stat-card"><h3>${icon('dollar')} ${__('Total Revenue')}</h3><p>EGP ${ts.toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#1565C0;"><h3>${icon('credit-card')} ${__('Collected')}</h3><p>EGP ${tr.toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#c62828;"><h3>${icon('clock')} ${__('Outstanding')}</h3><p>EGP ${(ts-tr).toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#ffa000;"><h3>${icon('calculator')} ${__('Avg Invoice')}</h3><p>EGP ${db.invoices.length?Math.round(ts/db.invoices.length).toLocaleString():0}</p></div>
        </div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;">
            <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);"><h3 style="margin-bottom:14px;">${__('Monthly Sales (EGP)')}</h3><canvas id="salesChart" height="100"></canvas></div>
            <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);"><h3 style="margin-bottom:14px;">${__('Document Types')}</h3><canvas id="typeChart" height="200"></canvas></div>
        </div>
        <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;margin-top:20px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
            <h3 style="margin-bottom:14px;">${__('Top Customers by Revenue')}</h3>
            <table class="data-table"><thead><tr><th>${__('Customer')}</th><th>${__('Invoices')}</th><th>${__('Total Revenue')}</th></tr></thead>
            <tbody>${getTopCustomers().map(c=>`<tr><td>${esc(c.name)}</td><td>${c.count}</td><td>${c.total.toLocaleString()} EGP</td></tr>`).join('')||'<tr><td colspan="3" style="text-align:center;padding:20px;color:#aaa;">' + __('No data') + '</td></tr>'}</tbody></table>
        </div>
        <!-- FINANCIAL REPORTS -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:20px;">
            <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;">${__('Profit & Loss Overview')}</h3>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                    <div style="background:#e8f5e9;padding:14px;border-radius:8px;text-align:center;"><div style="font-size:11px;color:#2E7D32;text-transform:uppercase;letter-spacing:.5px;">${__('Income')}</div><div style="font-size:20px;font-weight:700;color:#1A4325;margin-top:4px;">EGP ${ts.toLocaleString()}</div></div>
                    <div style="background:#ffebee;padding:14px;border-radius:8px;text-align:center;"><div style="font-size:11px;color:#c62828;text-transform:uppercase;letter-spacing:.5px;">${__('Expenses')}</div><div style="font-size:20px;font-weight:700;color:#c62828;margin-top:4px;">EGP ${totalExpenses.toLocaleString()}</div></div>
                </div>
                <div style="background:${netProfit>=0?'#e8f5e9':'#ffebee'};padding:16px;border-radius:8px;margin-top:12px;text-align:center;"><div style="font-size:11px;color:${netProfit>=0?'#2E7D32':'#c62828'};text-transform:uppercase;letter-spacing:.5px;">${__('Net ')}${netProfit>=0?__('Profit'):__('Loss')}</div><div style="font-size:26px;font-weight:700;color:${netProfit>=0?'#1A4325':'#c62828'};margin-top:4px;">EGP ${Math.abs(netProfit).toLocaleString()}</div></div>
            </div>
            <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;">${__('Expense Breakdown')}</h3>
                <canvas id="expenseChart" height="200"></canvas>
            </div>
        </div>
        <div style="background:var(--card-bg,white);padding:22px;border-radius:8px;margin-top:20px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
            <h3 style="margin-bottom:14px;">${__('Monthly Income vs Expenses (EGP)')}</h3>
            <canvas id="incomeExpenseChart" height="100"></canvas>
        </div>`;
    new Chart(document.getElementById('salesChart'),{type:'bar',data:{labels:months,datasets:[{label:__('Sales EGP'),data:byMonth,backgroundColor:'#2E7D32',borderRadius:4}]},options:{plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}});
    new Chart(document.getElementById('typeChart'),{type:'pie',data:{labels:[__('Invoices'),__('Receipts'),__('Quotations'),__('Leads')],datasets:[{data:[db.invoices.length||0,db.receipts.length||0,db.quotations.length||0,(db.leads||[]).length||0],backgroundColor:['#1A4325','#4CAF50','#ffa000','#1565C0'],borderWidth:0}]},options:{plugins:{legend:{position:'bottom'}}}});
    new Chart(document.getElementById('expenseChart'),{type:'pie',data:{labels:[__('Purchase Invoices'),__('Purchase Orders')],datasets:[{data:[(db.purchase_invoices||[]).reduce((s,p)=>s+(p.totalCostEGP||0),0),(db.purchase_orders||[]).reduce((s,o)=>s+(o.totalCostEGP||0),0)],backgroundColor:['#1565C0','#6a1b9a'],borderWidth:0}]},options:{plugins:{legend:{position:'bottom'}}}});
    new Chart(document.getElementById('incomeExpenseChart'),{type:'bar',data:{labels:months,datasets:[{label:__('Income'),data:incomeByMonth,backgroundColor:'#2E7D32',borderRadius:4},{label:__('Expenses'),data:expenseByMonth,backgroundColor:'#c62828',borderRadius:4}]},options:{plugins:{legend:{position:'top'}},scales:{y:{beginAtZero:true}}}});
}
function getTopCustomers(){const m={};db.invoices.forEach(inv=>{if(!inv.client)return;if(!m[inv.client])m[inv.client]={name:inv.client,count:0,total:0};m[inv.client].count++;m[inv.client].total+=parseFloat(inv.total)||0;});return Object.values(m).sort((a,b)=>b.total-a.total).slice(0,10);}

// ═══════════════════════════════════════════
// AUTHORIZATION & USER MANAGEMENT
// ═══════════════════════════════════════════
let pinBuffer='';
async function renderAuth(container){
    container.innerHTML=`<div style="display:flex;align-items:center;gap:10px;margin-bottom:22px;"><h1 style="display:flex;align-items:center;gap:8px;"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--text-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> ${__('Admin Panel')}</h1><div id="auth-server-badge"></div></div>
    <div id="security-banner-area" style="margin-bottom:16px;"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;">
      <!-- PIN Panel -->
      <div style="background:var(--card-bg,white);border-radius:10px;padding:28px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
        <div style="text-align:center;margin-bottom:18px;"><div style="font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">${__('System Access')}</div>
        <div style="display:inline-flex;align-items:center;gap:6px;background:${authUnlocked?'#e8f5e9':'#ffebee'};color:${authUnlocked?'#2E7D32':'#c62828'};padding:6px 16px;border-radius:20px;font-weight:700;font-size:13px;"><span style="width:8px;height:8px;border-radius:50%;background:${authUnlocked?'#2E7D32':'#c62828'};display:inline-block;"></span>${authUnlocked?__('UNLOCKED'):__('LOCKED')}</div></div>
        <div style="text-align:center;margin-bottom:12px;"><span style="font-size:11px;color:#666;background:#f5f5f5;padding:3px 8px;border-radius:4px;">${__('Default PIN: 1234')}</span></div>
        <div id="pin-dots" style="display:flex;justify-content:center;gap:14px;margin:18px 0;">${[0,1,2,3].map(i=>`<div id="pin-dot-${i}" style="width:16px;height:16px;border-radius:50%;border:2px solid #ccc;background:white;transition:.15s;"></div>`).join('')}</div>
        <div id="pin-msg" style="text-align:center;font-size:13px;min-height:18px;margin-bottom:12px;"></div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:210px;margin:0 auto;">${[1,2,3,4,5,6,7,8,9,'','0','⌫'].map(d=>`<button onclick="pinPress('${d}')" style="background:${d===''?'transparent':'#f5f5f5'};border:${d===''?'none':'1px solid #e0e0e0'};border-radius:8px;padding:14px;font-size:18px;font-weight:600;cursor:${d===''?'default':'pointer'};color:#333;transition:.15s;" ${d===''?'disabled':''}>${d}</button>`).join('')}</div>
        <div style="display:flex;gap:10px;margin-top:18px;justify-content:center;">
          <button onclick="pinSubmit()" style="background:#1A4325;color:white;border:none;padding:10px 28px;border-radius:7px;cursor:pointer;font-weight:700;font-size:14px;">${__('Unlock')}</button>
          ${authUnlocked?`<button onclick="pinLock()" style="background:#c62828;color:white;border:none;padding:10px 20px;border-radius:7px;cursor:pointer;font-weight:600;font-size:14px;">${__('Lock')}</button>`:''}
        </div>
      </div>
      <!-- Data + PIN change -->
      <div style="display:flex;flex-direction:column;gap:16px;">
        <div style="background:var(--card-bg,white);border-radius:10px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
          <h3 style="margin-bottom:14px;font-size:15px;">${__('Data Management')}</h3>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button onclick="exportAllData()" style="background:#1A4325;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">${__('Export All Data (JSON)')}</button>
            <label><div style="background:#1A4325;color:white;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">${__('Import Data (JSON)')}<input type="file" accept=".json" onchange="importData(event)" style="display:none;"></div></label>
            <button onclick="clearAllData()" style="background:#c62828;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">${__('Clear All Data')}</button>
            <button onclick="serverBackup(this)" style="background:#1565C0;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">${__('Server Backup')}</button>
            <button onclick="showBackups()" style="background:#6d4c41;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">${__('View & Restore Backups')}</button>
            <button onclick="migrateImagesToServer(this)" id="migrate-img-btn" style="background:#6a1b9a;color:white;border:none;padding:12px 16px;border-radius:7px;cursor:pointer;text-align:left;font-size:13px;font-weight:600;">${__('Migrate Images to Server')}</button>
          </div>
        </div>
        ${authUnlocked?`
        <div style="background:var(--card-bg,white);border-radius:10px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
          <h3 style="margin-bottom:14px;font-size:15px;">${__('Change PIN')}</h3>
          ${pinField('cp-current',__('Current PIN'))}${pinField('cp-new',__('New PIN (4 digits)'))}${pinField('cp-confirm',__('Confirm New PIN'))}
          <button onclick="changePin()" style="background:#1A4325;color:white;border:none;padding:10px 22px;border-radius:7px;cursor:pointer;font-weight:700;font-size:13px;margin-top:8px;">${__('Update PIN')}</button>
          <div id="cp-msg" style="font-size:12px;margin-top:8px;min-height:16px;"></div>
        </div>`:`<div style="background:var(--card-bg,white);border-radius:10px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.07);opacity:.5;"><h3 style="font-size:15px;">${__('Change PIN')}</h3><p style="font-size:13px;color:#aaa;margin-top:8px;">${__('Unlock to change PIN.')}</p></div>`}
      </div>
    </div>

    <!-- AI SETTINGS -->
    <div style="background:var(--card-bg,white);padding:24px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <h3 style="font-size:15px;display:flex;align-items:center;gap:6px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4c0 2-2 4-4 6-2-2-4-4-4-6a4 4 0 0 1 4-4z"/><path d="M12 12v10"/><path d="M9 22h6"/></svg> ${__('AI Settings')}</h3>
            <span id="ai-status-badge" style="font-size:11px;padding:3px 10px;border-radius:10px;font-weight:600;">${__('Checking...')}</span>
        </div>
        <p style="font-size:12px;color:#888;margin-bottom:14px;">${__('Configure AI Assistant and AI Agent to use OpenRouter or any OpenAI-compatible API.')}</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('API Endpoint')}</label><input id="ai-endpoint" type="text" placeholder="https://openrouter.ai/api/v1" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:13px;outline:none;box-sizing:border-box;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('API Key')}</label><div style="position:relative;"><input id="ai-apikey" type="password" placeholder="sk-..." style="width:100%;border:1.5px solid #ddd;padding:9px 38px 9px 10px;border-radius:7px;font-size:13px;outline:none;box-sizing:border-box;"><button type="button" onclick="const el=document.getElementById('ai-apikey');el.type=el.type==='password'?'text':'password'" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:#aaa;font-size:15px;">${icon('eye')}</button></div></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Model')}</label><input id="ai-model" type="text" placeholder="openai/gpt-4o-mini" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:13px;outline:none;box-sizing:border-box;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Vision Model')}</label><input id="ai-vision-model" type="text" placeholder="nvidia/nemotron-3.5-super-vl-120b-a12b" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:13px;outline:none;box-sizing:border-box;"><div style="font-size:10px;color:#999;margin-top:4px;line-height:1.5;">${__('Vision model for images and PDF invoices. Leave empty to use the main model.')}</div></div>
            <div style="display:flex;align-items:flex-end;gap:8px;">
                <button onclick="saveAiConfig()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-weight:700;font-size:13px;">${__('Save')}</button>
                <button onclick="testAiConfig()" style="background:white;color:#1A4325;border:1.5px solid #1A4325;padding:10px 24px;border-radius:7px;cursor:pointer;font-weight:600;font-size:13px;">${__('Test Connection')}</button>
                <span id="ai-save-msg" style="font-size:12px;min-height:16px;"></span>
            </div>
        </div>
    </div>

    <!-- USER MANAGEMENT -->
    <div style="background:var(--card-bg,white);padding:24px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="font-size:15px;">${__('User Management')}</h3>
            ${authUnlocked?`<button class="btn-primary" onclick="openUserModal()" style="font-size:13px;padding:8px 16px;">${__('+ Add User')}</button>`:'<span style="font-size:12px;color:#aaa;">' + __('Unlock to manage users') + '</span>'}
        </div>
        <div id="users-list-area"><div style="text-align:center;padding:20px;color:#aaa;">${__('Loading users…')}</div></div>
    </div>

    <!-- DB SUMMARY -->
    <div style="background:var(--card-bg,white);padding:22px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
      <h3 style="margin-bottom:14px;font-size:15px;">${__('Database Summary')} <span style="font-size:11px;background:${DbClient.IS_SERVER?'#e8f5e9':'#fff8e1'};color:${DbClient.IS_SERVER?'#2E7D32':'#e65100'};padding:2px 8px;border-radius:10px;margin-left:8px;">${DbClient.IS_SERVER?__('Server Mode — db.json (shared)'):__('Local Mode — localStorage only')}</span></h3>
      <table class="data-table"><thead><tr><th>${__('Collection')}</th><th>${__('Records')}</th><th>${__('Storage')}</th></tr></thead>
      <tbody>${['invoices','receipts','quotations','customers','leads','inventory','inventory_movements','suppliers'].map(k=>`<tr><td>${__(k.charAt(0).toUpperCase()+k.slice(1).replace('_',' '))}</td><td>${(db[k]||[]).length}</td><td>${(JSON.stringify(db[k]||[]).length/1024).toFixed(2)} KB</td></tr>`).join('')}</tbody></table>
    </div>

    <!-- TODAY'S ACTIVITIES -->
    <div style="background:var(--card-bg,white);padding:22px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
      <h3 style="margin-bottom:14px;font-size:15px;display:flex;align-items:center;gap:6px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${__("Today's Activities")}</h3>
      <div id="today-activities" style="max-height:300px;overflow-y:auto;">
        <div style="text-align:center;padding:20px;color:#aaa;font-size:13px;">${__("Loading today's activities...")}</div>
      </div>
    </div>

    <!-- SYSTEM LOG -->
    <div style="background:var(--card-bg,white);padding:22px;border-radius:10px;margin-top:20px;box-shadow:0 2px 12px rgba(0,0,0,.07);">
      <h3 style="margin-bottom:14px;font-size:15px;">${__('System Log')}</h3>
      <div id="system-log-section" style="max-height:400px;overflow-y:auto;"></div>
    </div>`;

    // Show server badge
    const badge = document.getElementById('auth-server-badge');
    if(badge) badge.innerHTML = DbClient.IS_SERVER ? '<span style="background:#e8f5e9;color:#2E7D32;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:50%;background:#2E7D32;display:inline-block;"></span> ' + __('Server Connected') + '</span>' : '<span style="background:#fff8e1;color:#e65100;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:50%;background:#e65100;display:inline-block;"></span> ' + __('Local Mode') + '</span>';

    // Load users
    loadUsersTable();
    // Load today's activities
    loadTodayActivities();
    if (typeof loadSecurityStatus === 'function') loadSecurityStatus();
    // Load system logs
    loadSystemLogs();
    // Load AI config
    loadAiConfig();
}
async function loadAiConfig(){
    const badge=document.getElementById('ai-status-badge');if(!badge)return;
    const ep=document.getElementById('ai-endpoint');
    const ak=document.getElementById('ai-apikey');
    const md=document.getElementById('ai-model');
    const vm=document.getElementById('ai-vision-model');
    if(!DbClient.IS_SERVER){badge.innerHTML='<span style="background:#fff8e1;color:#e65100;">' + __('Requires Server') + '</span>';return;}
    try{
        const r=await fetch('/api/ai/config',{headers:{'x-auth-token':DbClient.getToken()}});
        const d=await r.json();
        if(d.configured){
            badge.innerHTML='<span style="background:#e8f5e9;color:#2E7D32;">' + __('Connected') + '</span>';
            if(ep)ep.value=d.endpoint||'https://openrouter.ai/api/v1';
            if(md)md.value=d.model||'openai/gpt-4o-mini';
            if(vm)vm.value=d.visionModel||'';
        }else{
            badge.innerHTML='<span style="background:#ffebee;color:#c62828;">' + __('Not Configured') + '</span>';
            if(ep&&!ep.value)ep.value='https://openrouter.ai/api/v1';
            if(md&&!md.value)md.value='openai/gpt-4o-mini';
        }
    }catch{
        badge.innerHTML='<span style="background:#ffebee;color:#c62828;">' + __('Error Loading') + '</span>';
    }
}

async function saveAiConfig(){
    const msg=document.getElementById('ai-save-msg');if(!msg)return;
    if(!DbClient.IS_SERVER){msg.style.color='#c62828';msg.textContent=__('Requires server mode.');return;}
    const endpoint=document.getElementById('ai-endpoint').value.trim()||'https://openrouter.ai/api/v1';
    const apiKey=document.getElementById('ai-apikey').value.trim();
    const model=document.getElementById('ai-model').value.trim()||'openai/gpt-4o-mini';
    const visionModel=(document.getElementById('ai-vision-model')||{}).value||'';
    if(!apiKey){msg.style.color='#c62828';msg.textContent=__('API Key is required.');return;}
    try{
        const r=await fetch('/api/ai/config',{method:'POST',headers:{'Content-Type':'application/json','x-auth-token':DbClient.getToken()},body:JSON.stringify({endpoint,apiKey,model,visionModel:visionModel.trim()})});
        const d=await r.json();
        if(d.ok){
            msg.style.color='#2E7D32';msg.textContent=__('Saved. Ready to use.');
            loadAiConfig();
        }else{msg.style.color='#c62828';msg.textContent=d.error||__('Save failed.');}
    }catch(e){msg.style.color='#c62828';msg.textContent=__('Error: ')+e.message;}
    setTimeout(()=>msg.textContent='',4000);
}

async function testAiConfig(){
    const msg=document.getElementById('ai-save-msg');if(!msg)return;
    if(!DbClient.IS_SERVER){msg.style.color='#c62828';msg.textContent=__('Requires server mode.');return;}
    msg.style.color='#888';msg.textContent=__('Testing...');
    const endpoint=document.getElementById('ai-endpoint').value.trim()||'https://openrouter.ai/api/v1';
    const apiKey=document.getElementById('ai-apikey').value.trim();
    const model=document.getElementById('ai-model').value.trim()||'openai/gpt-4o-mini';
    if(!apiKey){msg.style.color='#c62828';msg.textContent=__('Enter API Key first.');return;}
    try{
        const r=await fetch('/api/ai/complete',{method:'POST',headers:{'Content-Type':'application/json','x-auth-token':DbClient.getToken()},body:JSON.stringify({prompt:'Say "AI is working" and nothing else.',systemMessage:'Reply with exactly one short sentence.'})});
        const d=await r.json();
        if(d.content){msg.style.color='#2E7D32';msg.textContent=__('Connected! Response: ')+d.content.slice(0,60);}
        else{msg.style.color='#c62828';msg.textContent=d.error||__('Test failed.');}
    }catch(e){msg.style.color='#c62828';msg.textContent=__('Error: ')+e.message;}
    setTimeout(()=>msg.textContent='',6000);
}

function loadSystemLogs(){
    const el=document.getElementById('system-log-section');if(!el)return;
    const sys=(db.activities||[]).filter(a=>a.category==='system');
    el.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;"><span style="font-size:13px;color:var(--text-muted,#888);padding:4px 12px;border-radius:5px;background:var(--card-bg,white);box-shadow:0 1px 4px rgba(0,0,0,.05);">${sys.length} ${__('entries')}</span></div>
        <table class="data-table" style="font-size:13px;">
            <thead><tr><th>${__('Date')}</th><th>${__('Time')}</th><th>${__('Type')}</th><th>${__('Description')}</th><th>${__('User')}</th><th>${__('Action')}</th></tr></thead>
            <tbody>${sys.map(a=>'<tr><td style="white-space:nowrap;">'+esc(a.date||'—')+'</td><td style="white-space:nowrap;">'+esc(a.time||'—')+'</td><td><span style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;text-transform:capitalize;background:var(--light-green,#e8f5e9);color:var(--primary-green,#1A4325);">'+esc(a.type||'—')+'</span></td><td>'+esc(a.description||'—')+'</td><td style="color:var(--text-muted,#888);font-size:13px;">'+esc(a.user||'—')+'</td><td>'+(a.undo?`<button onclick="undoActivity('${esc(a.id)}')" style="background:#e65100;color:white;border:none;padding:3px 8px;border-radius:4px;cursor:pointer;font-size:10px;font-weight:600;">${__('Undo')}</button>`:'—')+'</td></tr>').join('')||'<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--text-muted,#888);">' + __('No system activities recorded yet.') + '</td></tr>'}</tbody>
        </table>`;
}