// ═══════════════════════════════════════════
function renderDashboard(container){
    const ts=db.invoices.reduce((s,i)=>s+(parseFloat(i.total)||0),0);
    const tr=db.receipts.reduce((s,r)=>s+(parseFloat(r.amount)||0),0)+db.invoices.reduce((s,i)=>s+(parseFloat(i._paid)||0),0);
    const due=db.invoices.reduce((s,i)=>s+(parseFloat(i.total)||0)-(parseFloat(i._paid)||0),0);
    const lowStock=(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0).length;
    const pendingActs=(db.activities||[]).filter(a=>!a.done && (a.category==='work'||!a.category)).length;
    const leadCount=(db.leads||[]).length;
    const activeLeads=(db.leads||[]).filter(l=>l.stage!=='won'&&l.stage!=='lost').length;
    const today=getTodayStr();
    const acts=db.activities||[];
    const workActs=acts.filter(a=>a.category==='work'||!a.category);
    const upcoming4=workActs.filter(a=>!a.done&&a.date>=today).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')).slice(0,4);
    const recent4=workActs.filter(a=>a.done||a.date<today).sort((a,b)=>b.date.localeCompare(a.date)||(b.time||'').localeCompare(a.time||'')).slice(0,4);
    const actList=upcoming4.length<4?[...upcoming4,...recent4.slice(0,4-upcoming4.length)]:upcoming4;
    const nextAct=workActs.filter(a=>!a.done).sort((a,b)=>(parseDate(a.date)-parseDate(b.date))||(a.time||'').localeCompare(b.time||''))[0];
    container.innerHTML=`
        <div style="margin-bottom:24px;display:flex;justify-content:space-between;align-items:center;">
            <div><h1 style="font-size:26px;">${__('Dashboard')}</h1><p style="color:var(--text-muted,#888);font-size:14px;">${__('OPTECH IT Solutions — Activity Summary')}</p></div>
            <div style="font-size:12px;color:#888;background:var(--card-bg,white);padding:6px 12px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.06);display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:50%;background:${DbClient.IS_SERVER?'#2E7D32':'#e65100'};display:inline-block;"></span> ${DbClient.IS_SERVER?__('Server Mode'):__('Local Mode')}</div>
        </div>
        <div class="stats-grid">
            <div class="stat-card"><h3>${__('Total Sales')}</h3><p>${__('EGP ')}${ts.toLocaleString()}</p></div>
            <div class="stat-card"><h3>${__('Cash Collected')}</h3><p>${__('EGP ')}${tr.toLocaleString()}</p></div>
            <div class="stat-card" style="border-right-color:#ff6f00;"><h3>${__('Outstanding')}</h3><p>${__('EGP ')}${due.toLocaleString()}</p></div>
            <div class="stat-card"><h3>${__('Invoices')}</h3><p>${db.invoices.length}</p></div>
            <div class="stat-card"><h3>${__('Quotations')}</h3><p>${db.quotations.length}</p></div>
            <div class="stat-card"><h3>${__('Customers')}</h3><p>${db.customers.length}</p></div>
            <div class="stat-card" style="border-right-color:#1565C0;"><h3>${__('CRM Leads')}</h3><p>${leadCount}${activeLeads!==leadCount?` <span style="font-size:10px;color:#888;">(${activeLeads}${__(' open)')}</span>`:''}</p></div>
            <div class="stat-card" style="border-right-color:#37474f;"><h3>${__('Suppliers')}</h3><p>${(db.suppliers||[]).length}</p></div>
            <div class="stat-card" style="border-right-color:#6a1b9a;"><h3>${__('Inventory Items')}</h3><p>${(db.inventory||[]).length}</p></div>
            <div class="stat-card" style="border-right-color:#2e7d32;"><h3><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg> ${__('Company Expenses')}</h3><p>${__('EGP ')}${(db.purchase_invoices||[]).reduce((s,p)=>s+(p.totalCostEGP||0),0).toLocaleString(undefined,{minimumFractionDigits:2})}</p></div>
            ${lowStock>0?`<div class="stat-card" style="border-right-color:#c62828;"><h3><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#c62828" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> ${__('Low Stock')}</h3><p style="color:#c62828;">${lowStock}</p></div>`:''}
            ${pendingActs>0?`<div class="stat-card" style="border-right-color:#9c27b0;"><h3><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:4px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${__('Pending Actions')}</h3><p>${pendingActs}</p></div>`:''}
        </div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;">
            <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;">${__('Recent Invoices')}</h3>
                <table class="data-table"><thead><tr><th>${__('No.')}</th><th>${__('Client')}</th><th>${__('Date')}</th><th>${__('Total')}</th></tr></thead>
                <tbody>${db.invoices.slice(-5).reverse().map(inv=>`<tr><td>${esc(inv.id)}</td><td>${esc(inv.client)}</td><td>${esc(inv.date)}</td><td>${parseFloat(inv.total).toLocaleString()} ${__('EGP ')}</td></tr>`).join('')||'<tr><td colspan="4" style="text-align:center;color:#aaa;padding:20px;">' + __('No invoices yet') + '</td></tr>'}</tbody></table>
            </div>
            <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;">${__('Operations Split')}</h3>
                <canvas id="mainChart" height="200"></canvas>
            </div>
        </div>
        <div id="todo-dashboard-section"></div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;margin-top:20px;">
            <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                    <h3 style="margin:0;display:flex;align-items:center;gap:6px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> ${__('Next / Recent')}</h3>
                    <span style="font-size:11px;color:var(--text-muted);background:var(--border-color);padding:3px 10px;border-radius:12px;font-weight:600;">${actList.length}${__(' activities')}</span>
                </div>
                ${actList.length?actList.map(a=>`
                <div style="margin-bottom:4px;">
                    <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;padding-left:28px;">
                        <span style="font-size:10px;font-weight:600;color:${a.date>=today&&!a.done?'var(--accent-green)':'var(--text-muted)'};background:${a.date>=today&&!a.done?'var(--act-meet-bg)':'var(--border-color)'};padding:1px 8px;border-radius:8px;">${a.date>=today&&!a.done?__('⬆ Upcoming'):__('⬇ Recent')}</span>
                        <span style="font-size:10px;color:var(--text-muted);">${formatDateHeader(a.date,today)} ${a.date}</span>
                    </div>
                    <div style="position:relative;padding-left:28px;">${timelineItemHTML(a)}</div>
                </div>`).join(''):
                (acts.length?`<div style="text-align:center;padding:28px 20px;color:var(--text-muted,#888);"><div style="font-size:36px;margin-bottom:10px;"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div><p>${__('No upcoming or recent activities')}</p></div>`:
                `<div style="text-align:center;padding:28px 20px;color:var(--text-muted,#888);"><div style="font-size:36px;margin-bottom:10px;"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div><p>${__('No activities yet')}</p></div>`)}
            </div>
            <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
                <h3 style="margin-bottom:14px;display:flex;align-items:center;gap:6px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg> ${__('Next Activity')}</h3>
                ${nextAct?nextActivityHTML(nextAct):`<div style="text-align:center;padding:36px 20px;color:var(--text-muted,#888);"><div style="font-size:36px;margin-bottom:10px;"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></div><p>${__('All caught up!')}</p></div>`}
            </div>
        </div>
        ${lowStock>0?`<div style="background:var(--card-bg,white);padding:20px;border-radius:8px;margin-top:20px;box-shadow:0 2px 10px rgba(0,0,0,.05);border-left:4px solid #c62828;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                <h3 style="margin:0;color:#c62828;display:flex;align-items:center;gap:6px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#c62828" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> ${__('Low Stock Items')}</h3>
                <span style="font-size:12px;cursor:pointer;color:#1565C0;text-decoration:underline;" onclick="showSection('inventory')">${__('View All →')}</span>
            </div>
            <table class="data-table" style="font-size:13px;">
                <thead><tr><th>${__('Item')}</th><th>${__('SKU')}</th><th>${__('Stock')}</th><th>${__('Min')}</th><th>${__('Action')}</th></tr></thead>
                <tbody>${(db.inventory||[]).filter(i=>(i.currentStock||0)<=(i.minStock||0)&&i.minStock>0).sort((a,b)=>(a.currentStock||0)-(b.currentStock||0)).slice(0,10).map(i=>'<tr><td>'+escapeHtml(i.name)+'</td><td style="color:#888;">'+esc(i.sku||'—')+'</td><td style="color:#c62828;font-weight:700;">'+(i.currentStock||0)+'</td><td>'+(i.minStock||0)+'</td><td><button onclick="showSection(\'inventory\')" style="background:#2E7D32;color:white;border:none;padding:4px 10px;border-radius:5px;cursor:pointer;font-size:11px;font-weight:600;">'+__('Restock')+'</button></td></tr>').join('')}</tbody>
            </table>
        </div>`:''}`;
    initChart();
    const todoSection = document.getElementById('todo-dashboard-section');
    if (todoSection && typeof renderTodoSection === 'function') renderTodoSection(todoSection);
}
function initChart(){
    const el=document.getElementById('mainChart');
    if(!el||typeof Chart==='undefined')return;
    const inv=db.invoices.length||0,rec=db.receipts.length||0,quo=db.quotations.length||0,cus=db.customers.length||0;
    if(!inv&&!rec&&!quo&&!cus)return;
    new Chart(el,{type:'doughnut',data:{labels:[__('Invoices'),__('Receipts'),__('Quotations'),__('Customers')],datasets:[{data:[inv,rec,quo,cus],backgroundColor:['#1A4325','#4CAF50','#ffa000','#1565C0'],borderWidth:0}]},options:{plugins:{legend:{position:'bottom',labels:{boxWidth:12,font:{size:11}}}}}});
}
function getTodayStr(){
    const d=new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function parseDate(str){
    if(!str)return new Date(0);
    let y,m,d;
    const m1=str.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
    if(m1){y=+m1[1];m=+m1[2]-1;d=+m1[3];}
    else{const m2=str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);if(!m2)return new Date(0);d=+m2[1];m=+m2[2]-1;y=+m2[3];}
    return new Date(y,m,d);
}
const _actIcons={call:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',email:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',meet:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',maintenance:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',installation:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',supply:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',note:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z"/></svg>',clock:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:2px;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',person:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:2px;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',tools:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:2px;"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>'};

function _actType(a){
    return (typeof ACT_TYPES!=='undefined'?ACT_TYPES:{call:{svg:'call',bg:'var(--act-call-bg)',label:__('Phone Call')},email:{svg:'email',bg:'var(--act-email-bg)',label:__('Email')},meet:{svg:'meet',bg:'var(--act-meet-bg)',label:__('Meeting')},maintenance:{svg:'maintenance',bg:'var(--act-maint-bg)',label:__('Maintenance')},installation:{svg:'installation',bg:'var(--act-install-bg)',label:__('Installation')},supply:{svg:'supply',bg:'var(--act-supply-bg)',label:__('Supply / Delivery')},note:{svg:'note',bg:'var(--act-note-bg)',label:__('Note')}})[(a||'note')]||{svg:'note',bg:'var(--act-note-bg)',label:__('Note')};
}

function timelineItemHTML(a){
    const t=_actType(a.type);
    return `<div style="position:relative;padding:8px 0 8px 16px;${a.done?'opacity:.5;':''}">
        <div style="position:absolute;left:-22px;top:14px;width:10px;height:10px;border-radius:50%;background:${a.done?'#4CAF50':'#ffa000'};border:2px solid var(--card-bg,white);box-shadow:0 0 0 2px ${a.done?'#4CAF50':'#ffa000'};"></div>
        <div style="display:flex;align-items:flex-start;gap:10px;">
            <span style="width:20px;height:20px;flex-shrink:0;display:flex;align-items:center;justify-content:center;">${_actIcons[t.svg]||_actIcons.note}</span>
            <div style="flex:1;min-width:0;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong style="font-size:13px;">${esc(a.desc||a.description||'—')}</strong>
                    <span style="font-size:11px;color:var(--text-muted);white-space:nowrap;flex-shrink:0;">${esc(a.time||__('All day'))}</span>
                </div>
                <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
                    ${a.leadName?`<span style="background:var(--act-meet-bg);padding:1px 6px;border-radius:3px;margin-right:4px;">${esc(a.leadName)}</span>`:''}
                    <span style="background:${t.bg};padding:1px 6px;border-radius:3px;font-size:10px;color:var(--text-color);">${t.label}</span>
                    ${a.done?`<span style="color:#4CAF50;font-size:10px;margin-left:4px;">${__('✓ Done')}</span>`:''}
                </div>
            </div>
        </div>
    </div>`;
}
function nextActivityHTML(a){
    const t=_actType(a.type);
    const d=a.date?parseDate(a.date):null;
    const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const dayName=d?dayNames[d.getDay()]:'';
    const monthName=d?monthNames[d.getMonth()]:'';
    const dayNum=d?d.getDate():'';
    return `<div style="background:var(--card-bg,white);border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08);">
        <div style="background:linear-gradient(135deg,#1A4325,#2e7d32);color:white;padding:16px;text-align:center;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;opacity:.8;">${dayName}</div>
            <div style="font-size:36px;font-weight:700;line-height:1.1;">${dayNum}</div>
            <div style="font-size:12px;opacity:.7;">${monthName} ${d?d.getFullYear():''}</div>
        </div>
        <div style="padding:16px;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
                <span style="width:24px;height:24px;flex-shrink:0;display:flex;align-items:center;justify-content:center;">${_actIcons[t.svg]||_actIcons.note}</span>
                <span style="font-size:11px;background:${t.bg};padding:2px 8px;border-radius:4px;font-weight:600;color:var(--text-color);">${t.label}</span>
            </div>
            <div style="font-weight:600;font-size:14px;color:var(--text-color,#222);margin-bottom:4px;">${esc(a.desc||a.description||'—')}</div>
            ${a.time?`<div style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">${_actIcons.clock} ${esc(a.time)}</div>`:''}
            ${a.leadName?`<div style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">${_actIcons.person} ${esc(a.leadName)}</div>`:''}
            ${a.user?`<div style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">${_actIcons.tools} ${esc(a.user)}</div>`:''}
            ${a.next?`<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-color);font-size:12px;color:#e65100;">→ ${esc(a.next)}</div>`:''}
        </div>
    </div>`;
}
function getDateStr(offset){
    const d=new Date();
    d.setDate(d.getDate()+offset);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function formatDateHeader(dateStr,todayStr){
    const d=parseDate(dateStr);
    if(!d||isNaN(d))return dateStr;
    if(dateStr===todayStr)return __('Today');
    if(dateStr===getDateStr(1))return __('Tomorrow');
    const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    return `${dayNames[d.getDay()]} ${d.getDate()} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]}`;
}

