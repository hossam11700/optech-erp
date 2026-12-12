// ═══════════════════════════════════════════
// CRM — Pipeline, Leads, Activities, Analytics
// ═══════════════════════════════════════════

const STAGES = [
  { id:'new',         label:__('New Lead'),      icon:'circle', color:'#1565C0' },
  { id:'contact',     label:__('Contacted'),     icon:'phone', color:'#e65100' },
  { id:'proposal',    label:__('Proposal Sent'), icon:'memo', color:'#6a1b9a' },
  { id:'negotiation', label:__('Negotiation'),   icon:'users', color:'#2E7D32' },
  { id:'won',         label:__('Won'),           icon:'checkmark', color:'#4CAF50' },
  { id:'lost',        label:__('Lost'),          icon:'cross', color:'#c62828' }
];

const ACT_TYPES = {
  call:         { label:__('Phone Call'),       icon:'phone', bg:'var(--act-call-bg)' },
  email:        { label:__('Email'),            icon:'mail', bg:'var(--act-email-bg)' },
  meet:         { label:__('Meeting'),          icon:'users', bg:'var(--act-meet-bg)' },
  maintenance:  { label:__('Maintenance'),      icon:'wrench', bg:'var(--act-maint-bg)' },
  installation: { label:__('Installation'),     icon:'gear', bg:'var(--act-install-bg)' },
  supply:       { label:__('Supply / Delivery'),icon:'package', bg:'var(--act-supply-bg)' },
  note:         { label:__('Note'),             icon:'memo', bg:'var(--act-note-bg)' },
  whatsapp:     { label:__('WhatsApp'),         icon:'whatsapp', bg:'var(--act-whatsapp-bg)' }
};

let _crmTab = 'pipeline';

function renderCRM(container, tab) {
  _crmTab = tab || _crmTab;
  container.innerHTML = `
    <div style="margin-bottom:20px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <div>
          <h1 style="font-size:22px;" id="crm-title">${icon('j')} ${__('CRM — Sales Pipeline')}</h1>
          <p style="color:var(--text-muted,#888);font-size:13px;" id="crm-sub">${__('Manage leads, deals and client relationships')}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap" id="crm-actions">
          <button class="btn btn-outline" onclick="openActivityModal()">${icon('c')} ${__('Log Activity')}</button>
          <button class="btn btn-primary" onclick="openDealModal()">＋ ${__('Add Lead / Deal')}</button>
        </div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:16px;border-bottom:1px solid var(--border-color,#eee);padding-bottom:8px;">
        <button class="crm-tab ${_crmTab==='pipeline'?'active':''}" onclick="switchCRMTab('pipeline')">${icon('j')} ${__('Pipeline')}</button>
        <button class="crm-tab ${_crmTab==='leads'?'active':''}" onclick="switchCRMTab('leads')">${icon('u')} ${__('Leads & Deals')} <span class="crm-badge" id="leads-badge">${(db.leads||[]).length}</span></button>
        <button class="crm-tab ${_crmTab==='activities'?'active':''}" onclick="switchCRMTab('activities')">${icon('c')} ${__('Activities')} <span class="crm-badge" id="act-badge" style="background:#e65100;">${(db.activities||[]).filter(a=>!a.done).length}</span></button>
        <button class="crm-tab ${_crmTab==='analytics'?'active':''}" onclick="switchCRMTab('analytics')">${icon('g')} ${__('Analytics')}</button>
      </div>
      <div class="stats-row" id="crm-stats"></div>
    </div>
    <div id="crm-panel"></div>`;
  _refreshCRMPanel();
}

function switchCRMTab(tab) {
  _crmTab = tab;
  document.querySelectorAll('.crm-tab').forEach(el => el.classList.remove('active'));
  const btn = Array.from(document.querySelectorAll('.crm-tab')).find(el => el.textContent.includes(
    tab === 'pipeline' ? 'Pipeline' : tab === 'leads' ? 'Leads' : tab === 'activities' ? 'Activities' : 'Analytics'
  ));
  if (btn) btn.classList.add('active');
  const titles = {
    pipeline:   [__('CRM — Sales Pipeline'),   __('Drag deals between stages')],
    leads:      [__('Leads & Deals'),           __('Full list of all leads and deals')],
    activities: [__('Activity Log'),            __('Calls, meetings, maintenance, installations')],
    analytics:  [__('CRM Analytics'),           __('Performance metrics and conversion stats')]
  };
  document.getElementById('crm-title').textContent = titles[tab][0];
  document.getElementById('crm-sub').textContent = titles[tab][1];
  const actionsMap = {
    pipeline:   `<button class="btn btn-outline" onclick="openActivityModal()">${icon('c')} ${__('Log Activity')}</button><button class="btn btn-primary" onclick="openDealModal()">＋ ${__('Add Lead / Deal')}</button>`,
    leads:      `<button class="btn btn-outline" onclick="exportCRMCSV('leads')">${icon('download')} ${__('Export CSV')}</button><button class="btn btn-primary" onclick="openDealModal()">＋ ${__('Add Lead')}</button>`,
    activities: `<button class="btn btn-outline" onclick="exportCRMCSV('activities')">${icon('download')} ${__('Export CSV')}</button><button class="btn btn-primary" onclick="openActivityModal()">＋ ${__('Log Activity')}</button>`,
    analytics:  ``
  };
  document.getElementById('crm-actions').innerHTML = actionsMap[tab] || '';
  _refreshCRMPanel();
}

function _refreshCRMPanel() {
  renderCRMStats();
  if (_crmTab === 'pipeline')   renderPipeline();
  if (_crmTab === 'leads')      renderLeadsTable();
  if (_crmTab === 'activities') renderActivities();
  if (_crmTab === 'analytics')  renderAnalytics();
}

function renderCRMStats() {
  const leads = db.leads || [];
  const activities = db.activities || [];
  const won   = leads.filter(l => l.stage === 'won');
  const open  = leads.filter(l => !['won','lost'].includes(l.stage));
  const total = leads.reduce((s,l) => s + (parseFloat(l.value)||0), 0);
  const wonV  = won.reduce((s,l)   => s + (parseFloat(l.value)||0), 0);
  const cr    = leads.length ? Math.round(won.length / leads.length * 100) : 0;
  const pendAct = activities.filter(a => !a.done && (a.category === 'work' || !a.category)).length;
  const el = document.getElementById('crm-stats');
  if (!el) return;
  el.innerHTML = `
    <div class="scard">   <h4>${__('Total Leads')}</h4>    <p>${leads.length}</p></div>
    <div class="scard b"> <h4>${__('Open Deals')}</h4>     <p>${open.length}</p></div>
    <div class="scard">   <h4>${__('Pipeline Value')}</h4> <p>EGP ${(total/1000).toFixed(0)}K</p></div>
    <div class="scard a"> <h4>${__('Won Deals')}</h4>      <p>${won.length}</p></div>
    <div class="scard">   <h4>${__('Won Value')}</h4>      <p>EGP ${(wonV/1000).toFixed(0)}K</p></div>
    <div class="scard r"> <h4>${__('Conversion')}</h4>     <p>${cr}%</p></div>
    <div class="scard p"> <h4>${__('Pending Actions')}</h4><p>${pendAct}</p></div>`;
  updateBadges();
}

function updateBadges() {
  const lb = document.getElementById('leads-badge');
  const ab = document.getElementById('act-badge');
  if (lb) lb.textContent = (db.leads||[]).length;
  if (ab) ab.textContent = (db.activities||[]).filter(a=>!a.done && (a.category==='work'||!a.category)).length;
}

// ── PIPELINE ──

function renderPipeline() {
  const leads = db.leads || [];
  document.getElementById('crm-panel').innerHTML = `
    <div style="overflow-x:auto;padding-bottom:8px;">
      <div style="display:flex;gap:12px;min-height:420px;width:max-content;min-width:100%;">
        ${STAGES.map(s => {
          const cards = leads.filter(l => l.stage === s.id);
          const val   = cards.reduce((sum,c) => sum + (parseFloat(c.value)||0), 0);
          return `
          <div style="background:var(--card-bg,#fff);border-radius:10px;width:180px;flex-shrink:0;display:flex;flex-direction:column;box-shadow:0 2px 8px rgba(0,0,0,.05);overflow:hidden;">
            <div style="padding:10px 12px;font-size:12px;font-weight:700;display:flex;justify-content:space-between;align-items:center;background:${s.color}12;border-bottom:2px solid ${s.color}44;">
              <div style="display:flex;align-items:center;gap:6px;">
                <span style="font-size:16px;">${icon(s.icon)}</span>
                <div>
                  <div style="font-size:12px;font-weight:700;color:${s.color}">${s.label}</div>
                  <span style="font-size:9px;color:var(--text-muted,#888);font-weight:400;">EGP ${(val/1000).toFixed(0)}K</span>
                </div>
              </div>
              <span style="border-radius:99px;padding:2px 7px;font-size:10px;font-weight:700;background:${s.color}22;color:${s.color};">${cards.length}</span>
            </div>
            <div style="flex:1;padding:8px;display:flex;flex-direction:column;gap:7px;overflow-y:auto;max-height:460px;"
                ondragover="event.preventDefault()"
                ondrop="dropDeal(event,'${s.id}')">
              ${cards.map(c => dealCardHTML(c)).join('')}
            </div>
            <button style="padding:7px 12px;border:none;background:transparent;color:var(--text-muted,#888);cursor:pointer;font-size:12px;border-top:1px solid var(--border-color,#eee);width:100%;text-align:left;"
              onclick="openDealModalStage('${s.id}')">＋ ${__('Add deal')}</button>
          </div>`;
        }).join('')}
      </div>
    </div>`;
}

function dealCardHTML(c) {
  const pClass = {high:'#c62828',medium:'#e65100',low:'#2E7D32'}[c.priority] || '#2E7D32';
  const daysIn = c.stageDate ? Math.floor((Date.now()-new Date(c.stageDate))/(864e5)) : null;
  return `
    <div style="background:var(--bg-gray,#f0f4f1);border-radius:8px;padding:10px 10px 8px;border:1.5px solid var(--border-color,#e0e8e2);cursor:pointer;position:relative;"
         draggable="true"
         ondragstart="dragDeal(event,'${esc(c.id)}')"
         onclick="openEditModal('${esc(c.id)}')">
      <div style="position:absolute;top:8px;right:8px;width:7px;height:7px;border-radius:50%;background:${pClass};"></div>
      <div style="font-size:12px;font-weight:700;margin-bottom:2px;padding-right:12px;">${esc(c.name)}</div>
      <div style="font-size:10px;color:var(--text-muted,#888);margin-bottom:6px;">${esc(c.company||'')} ${c.source?'· '+esc(c.source):''}</div>
      <div style="font-size:13px;font-weight:700;color:var(--accent-green,#2E7D32);">EGP ${parseFloat(c.value||0).toLocaleString()}</div>
      <button class="btn btn-success btn-xs" style="background:#25D366;color:#fff;padding:2px 7px;font-size:10px;float:right;margin:1px 4px 0 0;" title="${__('Send via WhatsApp')}" onclick="event.stopPropagation();crmWhatsApp('${esc(c.id)}')">${icon('whatsapp')}</button>
      ${daysIn!==null?`<div style="font-size:9px;color:var(--text-muted,#888);margin-top:4px;">${daysIn}${__('d in stage')}</div>`:''}
      <div style="font-size:9px;color:var(--text-muted,#888);float:right;margin-top:2px;">${esc(c.closeDate||'')}</div>
    </div>`;
}

let dragId = null;
function dragDeal(e,id) { dragId = id; }
async function dropDeal(e, stage) {
  if (!dragId) return;
  const l = (db.leads||[]).find(x => x.id === dragId);
  if (l) { l.stage = stage; l.stageDate = new Date().toISOString(); await saveDB('leads'); }
  dragId = null;
  renderPipeline(); renderCRMStats();
}

// ── WHATSAPP ──

// Contact a lead/deal on WhatsApp and leave a trace in Activities —
// but only when the message actually went out (local engine or
// official API). A merely-opened WhatsApp Web tab, a missing number
// or a dead chain logs nothing: an activity that says we contacted
// someone when we did not is worse than no activity.
// The CRM's WhatsApp button puts you IN the conversation: switch to
// this app's WhatsApp section and open that person's chat there —
// never a WhatsApp Web tab. The store may key an existing thread by
// an internal serial (a LID carries no number in its jid), so the
// loaded list is matched by phone first; the plain phone jid is the
// fallback for numbers we have never seen.
function _crmOpenWaChat(phone, name){
  const num=String(phone||'').replace(/[^0-9]/g,'');
  if(!num)return false;
  const norm=(n)=>{const d=String(n||'').replace(/[^0-9]/g,'');return d.startsWith('01')?'2'+d:d;};
  const intl=norm(num);
  const chats=(typeof _waInbox!=='undefined'&&_waInbox&&_waInbox.chats)||[];
  const row=chats.find((c)=>{const p=norm(c.phone)||norm(String(c.jid||'').split('@')[0]);return p&&p===intl;});
  showSection('whatsapp');
  if(typeof waInboxNotifyOpen==='function')waInboxNotifyOpen(row?row.jid:intl+'@s.whatsapp.net', name||'');
  return true;
}

async function crmWhatsApp(id){
  const l=(db.leads||[]).find(x=>String(x.id)===String(id));
  if(!l){toast(__('No phone number for ')+'Lead #'+id,'warn');return;}
  // Open the conversation first so the greeting lands in view. The
  // send must never fall through to a browser tab (noWeb): a bad
  // number leaves the chat open, silent — no tab, no error, no log.
  _crmOpenWaChat(l.phone||'', l.name||'');
  const ok=await sendWhatsApp(l.phone||'','Lead',l.id,!0);
  if(!ok)return;
  const now=new Date();
  const act={
    id:now.getTime().toString(),
    type:'whatsapp',
    category:'work',
    desc:__('WhatsApp sent to')+' '+(l.name||l.phone||''),
    leadId:String(l.id),
    leadName:l.name||'',
    date:now.toISOString().slice(0,10),
    done:true,
    created:now.toISOString()
  };
  if(!db.activities)db.activities=[];
  db.activities.unshift(act);
  if(db.activities.length>100)db.activities.length=100; // same cap as the API route
  await saveDB('activities');
  // Refresh only what is on screen — the buttons live in the CRM, but
  // the send awaited long enough for the user to navigate away.
  if(document.getElementById('crm-stats')){
    renderCRMStats();
    updateBadges();
    if(_crmTab==='activities')renderActivities();
  }
}

// The WhatsApp button on an activity item: resolve its lead (id
// first, the name older rows carry as fallback) and reuse the same
// send + log path.
function crmWhatsAppByActivity(actId){
  const a=(db.activities||[]).find(x=>String(x.id)===String(actId));
  const leads=db.leads||[];
  const l=(a&&(leads.find(x=>String(x.id)===String(a.leadId))||leads.find(x=>a.leadName&&x.name===a.leadName)))||null;
  if(!l){toast(__('No phone number for ')+'Lead','warn');return;}
  crmWhatsApp(l.id);
}

// ── LEADS TABLE ──

function renderLeadsTable() {
  const leads = db.leads || [];
  const pillMap = {new:'pill-new',contact:'pill-contact',proposal:'pill-proposal',negotiation:'pill-nego',won:'pill-won',lost:'pill-lost'};
  const prioHTML = {high:'<span style="color:#c62828;font-weight:700;">▲ ' + __('High') + '</span>',medium:'<span style="color:#e65100;">● ' + __('Medium') + '</span>',low:'<span style="color:#66BB6A;">▼ ' + __('Low') + '</span>'};
  document.getElementById('crm-panel').innerHTML = `
    <div style="background:var(--card-bg,#fff);border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.05);overflow:hidden;">
      <div style="padding:16px 20px;border-bottom:1px solid var(--border-color,#eee);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <h3 style="font-size:15px;font-weight:700;">${__('All Leads & Deals')} (${leads.length})</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <div style="position:relative;"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#999" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:12px;top:50%;transform:translateY(-50%);pointer-events:none;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg><input type="text" placeholder="${__('Search name or company…')}" oninput="filterLeads(this.value)"
            style="border:1.5px solid var(--border-color,#ddd);padding:8px 12px 8px 34px;border-radius:7px;font-size:13px;outline:none;width:220px;background:var(--card-bg,#fff);color:var(--text-main,#333);box-sizing:border-box;"></div>
          <button class="btn btn-outline btn-sm" onclick="exportCRMCSV('leads')">${icon('download')} ${__('Export CSV')}</button>
          <button class="btn btn-primary btn-sm" onclick="openDealModal()">＋ ${__('Add Lead')}</button>
        </div>
      </div>
      <div style="overflow-x:auto">
        <table class="ct" id="leads-tbl">
          <thead><tr>
            <th>${__('#')}</th><th>${__('Contact')}</th><th>${__('Company')}</th><th>${__('Phone')}</th>
            <th>${__('Value')}</th><th>${__('Stage')}</th><th>${__('Priority')}</th><th>${__('Source')}</th><th>${__('Close Date')}</th><th>${__('Actions')}</th>
          </tr></thead>
          <tbody>${leadsRows(leads)}</tbody>
        </table>
      </div>
    </div>`;
}

function leadsRows(arr) {
  if (!arr.length) return `<tr><td colspan="10" style="text-align:center;padding:32px;color:var(--text-muted,#888);">${__('No leads yet — click "＋ Add Lead" to start.')}</td></tr>`;
  const pillMap = {new:'pill-new',contact:'pill-contact',proposal:'pill-proposal',negotiation:'pill-nego',won:'pill-won',lost:'pill-lost'};
  const prioHTML = {high:'<b style="color:#c62828">▲ ' + __('High') + '</b>',medium:'<span style="color:#e65100">● ' + __('Med') + '</span>',low:'<span style="color:#66BB6A">▼ ' + __('Low') + '</span>'};
  return arr.map((c,i) => `
    <tr>
      <td style="color:var(--text-muted,#888)">${i+1}</td>
      <td><strong>${esc(c.name)}</strong><div style="font-size:11px;color:var(--text-muted,#888)">${esc(c.email||'')}</div></td>
      <td>${esc(c.company||'—')}</td>
      <td>${esc(c.phone||'—')}</td>
      <td><strong style="color:var(--accent-green,#2E7D32)">EGP ${parseFloat(c.value||0).toLocaleString()}</strong></td>
      <td><span class="pill ${pillMap[c.stage]||'pill-new'}">${icon(STAGES.find(s=>s.id===c.stage)?.icon||'circle')} ${STAGES.find(s=>s.id===c.stage)?.label||esc(c.stage)}</span></td>
      <td>${prioHTML[c.priority]||'—'}</td>
      <td>${esc(c.source||'—')}</td>
      <td>${esc(c.closeDate||'—')}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-success btn-xs" style="background:#25D366;color:#fff" title="${__('Send via WhatsApp')}" onclick="crmWhatsApp('${esc(c.id)}')">${icon('whatsapp')}</button>
        <button class="btn btn-outline btn-xs" style="margin-left:4px" onclick="openEditModal('${esc(c.id)}')">${__('Edit')}</button>
        <button class="btn btn-danger btn-xs" style="margin-left:4px" onclick="confirmDeleteDeal('${esc(c.id)}')">${__('Del')}</button>
      </td>
    </tr>`).join('');
}
function filterLeads(q) {
  /* Hide rather than re-render: re-rendering reset the row order and
     threw away any active column sort. */
  LC.search('leads-tbl', q);
}

// ── ACTIVITIES ──

function renderActivities() {
  const activities = db.activities || [];
  const pending   = activities.filter(a => !a.done && (a.category === 'work' || !a.category));
  const completed = activities.filter(a =>  a.done && (a.category === 'work' || !a.category));
  document.getElementById('crm-panel').innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">
      <div style="background:var(--card-bg,#fff);border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.05);overflow:hidden;">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border-color,#eee);display:flex;justify-content:space-between;align-items:center;">
          <h3 style="font-size:15px;font-weight:700;"><span style="display:inline-block;width:1em;height:1em;border:2px solid transparent;border-top-color:currentColor;border-radius:50%;animation:spin .6s linear infinite;vertical-align:-.15em"></span> ${__('Pending')} (${pending.length})</h3>
          <button class="btn btn-primary btn-sm" onclick="openActivityModal()">＋ ${__('Log')}</button>
        </div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;">
          ${pending.length ? pending.slice().reverse().map(a => actItemHTML(a)).join('') : '<div style="text-align:center;padding:36px 20px;color:var(--text-muted,#888);"><div style="font-size:36px;margin-bottom:10px;">' + icon('t') + '</div><p>' + __('All caught up!') + '</p></div>'}
        </div>
      </div>
      <div style="background:var(--card-bg,#fff);border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.05);overflow:hidden;">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border-color,#eee);display:flex;justify-content:space-between;align-items:center;">
          <h3 style="font-size:15px;font-weight:700;">${icon('t')} ${__('Completed')} (${completed.length})</h3>
          <button class="btn btn-outline btn-sm" onclick="exportCRMCSV('activities')">${icon('download')} ${__('CSV')}</button>
        </div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:10px;">
          ${completed.length ? completed.slice().reverse().slice(0,20).map(a => actItemHTML(a)).join('') : '<div style="text-align:center;padding:36px 20px;color:var(--text-muted,#888);"><div style="font-size:36px;margin-bottom:10px;">' + icon('c') + '</div><p>' + __('No completed activities yet') + '</p></div>'}
        </div>
      </div>
    </div>`;
}

function actItemHTML(a) {
  const t   = ACT_TYPES[a.type] || ACT_TYPES.note;
  const done = a.done;
  return `
    <div style="display:flex;gap:12px;align-items:flex-start;padding:10px 12px;border-radius:8px;background:var(--bg-gray,#f0f4f1);border:1px solid var(--border-color,#eee);${done?'opacity:.55;':''}"
         id="act-${esc(a.id)}">
      <div style="width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:17px;flex-shrink:0;margin-top:2px;background:${t.bg}">${icon(t.icon)}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:600;margin-bottom:3px;${done?'text-decoration:line-through;color:var(--text-muted,#888);':''}">${esc(a.desc||a.description||'—')}</div>
        <div style="font-size:11px;color:var(--text-muted,#888);display:flex;flex-wrap:wrap;gap:8px;">
          <span>${t.label}</span>
          <span>${icon('calendar')} ${esc(a.date||'')}</span>
          ${a.leadName?`<span>${icon('u')} ${esc(a.leadName)}</span>`:''}
          ${a.next&&!done?`<span style="color:#e65100">→ ${esc(a.next)}</span>`:''}
        </div>
      </div>
      <div style="display:flex;gap:5px;flex-shrink:0;margin-top:2px;">
        ${a.leadName?`<button class="btn btn-success btn-xs" style="background:#25D366;color:#fff" title="${__('Send via WhatsApp')}" onclick="crmWhatsAppByActivity('${esc(a.id)}')">${icon('whatsapp')}</button>`:''}
        ${!done
          ? `<button class="btn btn-success btn-xs" onclick="markActDone('${esc(a.id)}')">${icon('checkmark')} ${__('Done')}</button>`
          : `<button class="btn btn-outline btn-xs" onclick="markActDone('${esc(a.id)}')">↩</button>`}
        <button class="btn btn-outline btn-xs" onclick="openEditActivityModal('${esc(a.id)}')">${icon('e')}</button>
        <button class="btn btn-danger btn-xs" onclick="deleteActivity('${esc(a.id)}')">×</button>
      </div>
    </div>`;
}

async function markActDone(id) {
  const activities = db.activities || [];
  const a = activities.find(x => x.id === id);
  if (!a) return;
  a.done = !a.done;
  await saveDB('activities');
  renderActivities(); renderCRMStats();
}

async function deleteActivity(id) {
  db.activities = (db.activities||[]).filter(a => a.id !== id);
  await saveDB('activities');
  renderActivities(); renderCRMStats();
}

// ── ANALYTICS ──

function renderAnalytics() {
  const leads = db.leads || [];
  const activities = db.activities || [];
  const stageVal = {};
  STAGES.forEach(s => stageVal[s.id] = { count:0, value:0 });
  leads.forEach(l => {
    stageVal[l.stage].count++;
    stageVal[l.stage].value += parseFloat(l.value)||0;
  });
  const srcMap = {};
  leads.forEach(l => { srcMap[l.source||'Other'] = (srcMap[l.source||'Other']||0)+1; });
  const actTypeMap = {};
  activities.forEach(a => { actTypeMap[a.type||'note'] = (actTypeMap[a.type||'note']||0)+1; });

  document.getElementById('crm-panel').innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:20px;">
      ${STAGES.map(s=>`
        <div style="background:var(--card-bg,#fff);border-radius:10px;padding:14px 16px;border-left:4px solid ${s.color};box-shadow:0 2px 8px rgba(0,0,0,.05);">
          <h4 style="font-size:10px;color:var(--text-muted,#888);margin-bottom:5px;text-transform:uppercase;">${icon(s.icon)} ${s.label}</h4>
          <p style="font-size:22px;font-weight:700;color:var(--primary-green,#1A4325);">${stageVal[s.id].count}</p>
          <div style="font-size:11px;color:var(--text-muted,#888);margin-top:4px">EGP ${stageVal[s.id].value.toLocaleString()}</div>
        </div>`).join('')}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;">
      <div style="background:var(--card-bg,#fff);border-radius:10px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="margin-bottom:14px;font-size:14px;">${__('Pipeline by Stage')}</h3>
        <canvas id="stageChart" height="220"></canvas>
      </div>
      <div style="background:var(--card-bg,#fff);border-radius:10px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="margin-bottom:14px;font-size:14px;">${__('Leads by Source')}</h3>
        <canvas id="sourceChart" height="220"></canvas>
      </div>
      <div style="background:var(--card-bg,#fff);border-radius:10px;padding:20px;box-shadow:0 2px 8px rgba(0,0,0,.05);">
        <h3 style="margin-bottom:14px;font-size:14px;">${__('Activity Types')}</h3>
        <canvas id="actChart" height="220"></canvas>
      </div>
    </div>`;

  const drawCharts = () => {
    new Chart(document.getElementById('stageChart'), {
      type:'bar',
      data:{ labels:STAGES.map(s=>icon(s.icon)+' '+s.label), datasets:[{ data:STAGES.map(s=>stageVal[s.id].count), backgroundColor:STAGES.map(s=>s.color), borderRadius:5 }] },
      options:{ plugins:{legend:{display:false}}, scales:{y:{beginAtZero:true,ticks:{stepSize:1}}} }
    });
    new Chart(document.getElementById('sourceChart'), {
      type:'doughnut',
      data:{ labels:Object.keys(srcMap), datasets:[{ data:Object.values(srcMap), backgroundColor:['#1A4325','#2E7D32','#4CAF50','#e65100','#1565C0','#888','#6a1b9a'], borderWidth:0 }] },
      options:{ plugins:{legend:{position:'bottom'}} }
    });
    const actKeys = Object.keys(actTypeMap);
    new Chart(document.getElementById('actChart'), {
      type:'doughnut',
      data:{ labels:actKeys.map(k=>icon(ACT_TYPES[k]?.icon||'memo')+' '+(ACT_TYPES[k]?.label||k)), datasets:[{ data:actKeys.map(k=>actTypeMap[k]), backgroundColor:['#1565C0','#ffa000','#2E7D32','#c62828','#6a1b9a','#e65100','#888'], borderWidth:0 }] },
      options:{ plugins:{legend:{position:'bottom'}} }
    });
  };
  if (typeof Chart === 'undefined') {
    const s = document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/chart.js'; s.onload=drawCharts; document.head.appendChild(s);
  } else drawCharts();
}

// ── MODAL ENGINE ──

let _activeOverlay = null;

function openOverlay(contentHTML) {
  closeOverlay();
  const el = document.createElement('div');
  el.className = 'crm-overlay';
  el.id = 'crm-overlay';
  el.innerHTML = `<div class="crm-modal">${contentHTML}</div>`;
  el.addEventListener('mousedown', e => { if (e.target === el) closeOverlay(); });
  document.body.appendChild(el);
  _activeOverlay = el;
  document.body.style.overflow = 'hidden';
}

function closeOverlay() {
  const el = document.getElementById('crm-overlay');
  if (el) { el.remove(); }
  _activeOverlay = null;
  document.body.style.overflow = '';
}

// ── DEAL MODAL ──

let editingStage = null;
function openDealModal()           { editingStage=null; _renderDealModal(null); }
function openDealModalStage(stage) { editingStage=stage; _renderDealModal(null,stage); }

function _renderDealModal(existing, preStage) {
  const r = existing || {};
  const stageOpts = STAGES.map(s => `<option value="${s.id}" ${(r.stage||preStage||'new')===s.id?'selected':''}>${icon(s.icon)} ${s.label}</option>`).join('');
  openOverlay(`
    <div class="cm-header">
      <h3>${existing ? `${icon('e')} ${__('Edit Deal')}` : `＋ ${__('New Lead / Deal')}`}</h3>
      <button class="cm-close" onclick="closeOverlay()">×</button>
    </div>
    <div class="cm-body">
      <input type="hidden" id="dm-id" value="${esc(r.id||'')}">
      <div class="form-row">
        <div class="fg" style="grid-column:1/-1"><label>${__('Contact Name *')}</label><input id="dm-name" type="text" value="${esc(r.name||'')}" placeholder="Ahmed Mohamed"></div>
        <div class="fg"><label>${__('Company')}</label><input id="dm-company" type="text" value="${esc(r.company||'')}"></div>
        <div class="fg"><label>${__('Phone')}</label><input id="dm-phone" type="text" value="${esc(r.phone||'')}"></div>
        <div class="fg"><label>${__('Email')}</label><input id="dm-email" type="email" value="${esc(r.email||'')}"></div>
        <div class="fg"><label>${__('Deal Value (EGP)')}</label><input id="dm-value" type="number" value="${esc(r.value||'')}"></div>
        <div class="fg"><label>${__('Stage')}</label><select id="dm-stage">${stageOpts}</select></div>
        <div class="fg"><label>${__('Priority')}</label>
          <select id="dm-priority">
            <option value="high"   ${r.priority==='high'  ?'selected':''}>▲ ${__('High')}</option>
            <option value="medium" ${r.priority==='medium'?'selected':''}>● ${__('Medium')}</option>
            <option value="low"    ${r.priority==='low'   ?'selected':''}>▼ ${__('Low')}</option>
          </select>
        </div>
        <div class="fg"><label>${__('Source')}</label>
          <select id="dm-source">
            ${[__('Referral'),__('Website'),__('Social Media'),__('Cold Call'),__('Exhibition'),__('Other')].map(s=>`<option value="${s.toLowerCase().replace(' ','_')}" ${r.source===s.toLowerCase().replace(' ','_')?'selected':''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="fg"><label>${__('Expected Close Date')}</label><input id="dm-close" type="date" value="${esc(r.closeDate||'')}"></div>
        <div class="fg" style="grid-column:1/-1"><label>${__('Notes')}</label><textarea id="dm-notes">${esc(r.notes||'')}</textarea></div>
      </div>
    </div>
    <div class="cm-footer">
      ${existing?`<button class="btn btn-danger btn-sm" onclick="confirmDeleteDeal('${esc(r.id)}');closeOverlay()">${__('Delete')}</button>`:''}
      <button class="btn btn-outline" onclick="closeOverlay()">${__('Cancel')}</button>
      <button class="btn btn-primary" onclick="saveDealForm(${existing?'true':'false'})">${existing?__('Update'):__('Save Lead')}</button>
    </div>`);
}

function openEditModal(id) {
  const l = (db.leads||[]).find(x => x.id === id);
  if (l) _renderDealModal(l);
}

async function saveDealForm(isEdit) {
  const name = document.getElementById('dm-name').value.trim();
  if (!name) { alert(__('Contact name is required')); return; }
  const id = document.getElementById('dm-id').value;
  const rec = {
    id:        id || Date.now().toString(),
    name,
    company:   document.getElementById('dm-company').value,
    phone:     document.getElementById('dm-phone').value,
    email:     document.getElementById('dm-email').value,
    value:     document.getElementById('dm-value').value,
    stage:     document.getElementById('dm-stage').value,
    priority:  document.getElementById('dm-priority').value,
    source:    document.getElementById('dm-source').value,
    closeDate: document.getElementById('dm-close').value,
    notes:     document.getElementById('dm-notes').value,
    stageDate: isEdit ? ((db.leads||[]).find(x=>x.id===id)?.stageDate || new Date().toISOString()) : new Date().toISOString(),
    created:   isEdit ? ((db.leads||[]).find(x=>x.id===id)?.created || _isoToday()) : _isoToday()
  };
  if (!db.leads) db.leads = [];
  if (isEdit) {
    const i = db.leads.findIndex(x => x.id === id); if (i >= 0) db.leads[i] = rec;
  } else {
    db.leads.push(rec);
  }
  await saveDB('leads'); closeOverlay();
  renderCRMStats(); renderPipeline();
  if (_crmTab === 'leads') renderLeadsTable();
}

async function confirmDeleteDeal(id) {
  db.leads = (db.leads||[]).filter(l => l.id !== id);
  await saveDB('leads'); closeOverlay();
  renderCRMStats(); renderPipeline();
  if (_crmTab === 'leads') renderLeadsTable();
}

// ── ACTIVITY MODAL ──

function openActivityModal(existing) {
  const a = existing || {};
  const today = _isoToday();
  const typeOpts = Object.entries(ACT_TYPES).map(([k,v]) =>
    `<option value="${k}" ${(a.type||'call')===k?'selected':''}>${icon(v.icon)} ${v.label}</option>`).join('');
  const leads = db.leads || [];
  const leadOpts = '<option value="">' + __('— General / No Lead —') + '</option>' +
    leads.map(l => `<option value="${esc(l.id)}" ${a.leadId===l.id?'selected':''}>${esc(l.name)}${l.company?' ('+esc(l.company)+')':''}</option>`).join('');

  openOverlay(`
    <div class="cm-header">
      <h3>${existing ? `${icon('e')} ${__('Edit Activity')}` : `${icon('c')} ${__('Log Activity')}`}</h3>
      <button class="cm-close" onclick="closeOverlay()">×</button>
    </div>
    <div class="cm-body">
      <input type="hidden" id="am-id" value="${esc(a.id||'')}">
      <div class="form-row">
        <div class="fg"><label>${__('Activity Type')}</label><select id="am-type">${typeOpts}</select></div>
        <div class="fg"><label>${__('Related Lead')}</label><select id="am-lead">${leadOpts}</select></div>
        <div class="fg" style="grid-column:1/-1"><label>${__('Description *')}</label><textarea id="am-desc" placeholder="${__('What happened or needs to be done?')}">${esc(a.desc||a.description||'')}</textarea></div>
        <div class="fg"><label>${__('Date')}</label><input id="am-date" type="date" value="${esc(a.date||today)}"></div>
        <div class="fg"><label>${__('Next Action / Follow-up')}</label><input id="am-next" type="text" value="${esc(a.next||'')}" placeholder="${__('Follow up in 3 days…')}"></div>
      </div>
    </div>
    <div class="cm-footer">
      ${existing?`<button class="btn btn-danger btn-sm" onclick="deleteActivity('${esc(a.id)}');closeOverlay()">${__('Delete')}</button>`:''}
      <button class="btn btn-outline" onclick="closeOverlay()">${__('Cancel')}</button>
      <button class="btn btn-primary" onclick="saveActivityForm(${existing?'true':'false'})">${__('Save Activity')}</button>
    </div>`);
}

function openEditActivityModal(id) {
  const a = (db.activities||[]).find(x => x.id === id);
  if (a) openActivityModal(a);
}

async function saveActivityForm(isEdit) {
  const desc = document.getElementById('am-desc').value.trim();
  if (!desc) { alert(__('Description is required')); return; }
  const id     = document.getElementById('am-id').value;
  const leadId = document.getElementById('am-lead').value;
  const leads = db.leads || [];
  const rec = {
    id:       id || Date.now().toString(),
    type:     document.getElementById('am-type').value,
    category: 'work',
    desc,
    leadId,
    leadName: leadId ? (leads.find(l=>l.id===leadId)?.name||'') : '',
    date:     document.getElementById('am-date').value,
    next:     document.getElementById('am-next').value,
    done:     isEdit ? ((db.activities||[]).find(x=>x.id===id)?.done || false) : false,
    created:  isEdit ? ((db.activities||[]).find(x=>x.id===id)?.created||new Date().toISOString()) : new Date().toISOString()
  };
  if (!db.activities) db.activities = [];
  if (isEdit) {
    const i = db.activities.findIndex(x => x.id === id); if (i >= 0) db.activities[i] = rec;
  } else {
    db.activities.push(rec);
  }
  await saveDB('activities'); closeOverlay();
  renderActivities(); renderCRMStats();
}

// ── CSV EXPORT ──

function exportCRMCSV(type) {
  const leads = db.leads || [];
  const activities = db.activities || [];
  let rows = [], filename = '';
  const todayStr = _isoToday();
  if (type === 'leads') {
    filename = `optech_leads_${todayStr}.csv`;
    rows = [
      [__('#'),__('Name'),__('Company'),__('Phone'),__('Email'),__('Value (EGP)'),__('Stage'),__('Priority'),__('Source'),__('Close Date'),__('Notes'),__('Created')],
      ...leads.map((l,i) => [
        i+1, l.name, l.company||'', l.phone||'', l.email||'',
        l.value||0, STAGES.find(s=>s.id===l.stage)?.label||l.stage,
        l.priority||'', l.source||'', l.closeDate||'', l.notes||'', l.created||''
      ])
    ];
  } else if (type === 'activities') {
    filename = `optech_activities_${todayStr}.csv`;
    rows = [
      [__('#'),__('Type'),__('Description'),__('Lead'),__('Date'),__('Next Action'),__('Status'),__('Created')],
      ...activities.map((a,i) => [
        i+1, ACT_TYPES[a.type]?.label||a.type, a.desc||a.description||'', a.leadName||'',
        a.date||'', a.next||'', a.done?__('Done'):__('Pending'), a.created?a.created.slice(0,10):''
      ])
    ];
  }
  const csv = rows.map(r => r.map(v => csvSafe(v)).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF'+csv], {type:'text/csv;charset=utf-8'}));
  a.download = filename; a.click();
}