function loadTodayActivities(){
    const el=document.getElementById('today-activities');if(!el)return;
    
    const today = _isoToday();
    const activities = db.activities || [];
    const todayActivities = activities.filter(a => a.date && a.date.startsWith(today));
    
    if(todayActivities.length === 0){
        el.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:13px;">' + __('No activities recorded for today.') + '</div>';
        return;
    }
    
    const activityIcons = {
        invoice: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
        receipt: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>', 
        quotation: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M9 11h2"/><path d="M9 19h2"/></svg>',
        customer: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
        supplier: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"/><path d="M9 7h6"/><path d="M9 11h6"/><path d="M9 15h3"/></svg>',
        inventory: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
        user: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
        login: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>'
    };
    
    el.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px;">
            ${todayActivities.map(activity => `
                <div style="display:flex;align-items:center;gap:10px;padding:10px;background:var(--bg-gray);border-radius:6px;border-left:3px solid var(--primary-green);">
                    <div style="width:18px;height:18px;flex-shrink:0;display:flex;align-items:center;justify-content:center;">${activityIcons[activity.type] || '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'}</div>
                    <div style="flex:1;">
                        <div style="font-weight:600;font-size:13px;color:var(--text-main);">${esc(activity.desc || activity.description || __('No description'))}</div>
                        <div style="font-size:11px;color:var(--text-muted);">${activity.time || activity.date || ''}</div>
                    </div>
                    <div style="font-size:11px;color:var(--text-muted);background:var(--border-color);padding:2px 6px;border-radius:3px;text-transform:uppercase;">${activity.type || __('general')}</div>
                    ${activity.undo ? `<button onclick="undoActivity('${activity.id}')" style="background:#e65100;color:white;border:none;padding:4px 10px;border-radius:5px;cursor:pointer;font-size:11px;font-weight:600;">${__('Undo')}</button>` : ''}
                </div>
            `).join('')}
        </div>
    `;
}

async function loadUsersTable(){
    const el=document.getElementById('users-list-area');if(!el)return;
    if(!DbClient.IS_SERVER){el.innerHTML='<p style="color:#aaa;font-size:13px;text-align:center;padding:20px;">' + __('User management requires server mode (node server.js)') + '</p>';return;}
    const users=await DbClient.getUsers();
    if(!users.length){el.innerHTML='<p style="color:#aaa;font-size:13px;text-align:center;padding:20px;">' + __('No users found.') + '</p>';return;}
    const roleColor={admin:'#1A4325',manager:'#1565C0',user:'#888'};
    el.innerHTML=`<table class="data-table"><thead><tr><th>${__('#')}</th><th>${__('Name')}</th><th>${__('Username')}</th><th>${__('Role')}</th><th>${__('Status')}</th><th>${__('Last Login')}</th><th>${__('Created')}</th>${authUnlocked?'<th>'+__('Actions')+'</th>':''}</tr></thead><tbody>
        ${users.map((u,i)=>`<tr>
            <td>${i+1}</td>
            <td><strong>${u.name||u.username}</strong></td>
            <td style="font-family:monospace;font-size:12px;">${u.username}</td>
            <td><span style="background:${roleColor[u.role]||'#888'}22;color:${roleColor[u.role]||'#888'};padding:2px 10px;border-radius:10px;font-size:11px;font-weight:700;text-transform:uppercase;">${u.role||__('user')}</span></td>
            <td><span style="color:${u.active!==false?'#2E7D32':'#c62828'};font-weight:600;">${u.active!==false?__('Active'):__('Disabled')}</span></td>
            <td style="font-size:12px;color:#888;">${u.lastLogin||__('Never')}</td>
            <td style="font-size:12px;color:#888;">${u.created||'—'}</td>
            ${authUnlocked?`<td style="white-space:nowrap;display:flex;gap:5px;"><button style="background:#1565C0;color:white;border:none;padding:4px 10px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="openUserModal('${u.id}','${u.username}','${u.name||''}','${u.role||'user'}','${u.active!==false}')">${__('Edit')}</button>${u.id!=='1'?`<button style="background:#c62828;color:white;border:none;padding:4px 8px;border-radius:7px;cursor:pointer;font-size:11px;" onclick="doDeleteUser('${u.id}')">${__('Del')}</button>`:''}</td>`:''}</tr>`).join('')}
    </tbody></table>`;
}

function openUserModal(id,username,name,role,active){
    openModalShell(`<div style="background:white;border-radius:12px;padding:28px;max-width:460px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;"><h3 style="font-size:17px;color:#1A4325;">${id?__('Edit User'):__('New User')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:flex;flex-direction:column;gap:14px;">
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Full Name')}</label><input id="u-name" type="text" value="${name||''}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Username *')}</label><input id="u-username" type="text" value="${username||''}" ${id==='1'?'readonly style="background:#f5f5f5;"':''} style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${id?__('New Password (leave blank to keep)'):__('Password *')}</label><div style="position:relative;"><input id="u-password" type="password" placeholder="${id?__('••••••• (unchanged)'):__('Enter password')}" style="width:100%;border:1.5px solid #ddd;padding:9px 38px 9px 10px;border-radius:7px;font-size:14px;outline:none;"><button type="button" onclick="const el=document.getElementById('u-password');el.type=el.type==='password'?'text':'password'" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:#aaa;font-size:15px;">👁</button></div></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Role')}</label><select id="u-role" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="admin" ${role==='admin'?'selected':''}>${__('Admin (full access)')}</option><option value="manager" ${role==='manager'?'selected':''}>${__('Manager')}</option><option value="user" ${(!role||role==='user')?'selected':''}>${__('User (read/create)')}</option></select></div>
            ${id?`<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">${__('Status')}</label><select id="u-active" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;"><option value="true" ${active!=='false'?'selected':''}>${__('Active')}</option><option value="false" ${active==='false'?'selected':''}>${__('Disabled')}</option></select></div>`:''}
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="saveUser('${id||''}')" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${id?__('Update'):__('Create User')}</button>
        </div>
    </div>`);
}
async function saveUser(id){
    const uname=document.getElementById('u-username').value.trim();
    if(!uname){alert(__('Username required'));return;}
    const pwd=document.getElementById('u-password').value;
    if(!id&&!pwd){alert(__('Password required for new user'));return;}
    const payload={username:uname,name:document.getElementById('u-name').value,role:document.getElementById('u-role').value};
    if(pwd) payload.password=pwd;
    if(id&&document.getElementById('u-active')) payload.active=document.getElementById('u-active').value==='true';
    const result=id?await DbClient.updateUser(id,payload):await DbClient.createUser(payload);
    if(result.ok){
        logActivity('user', id ? __('Updated user: ') + uname : __('Created new user: ') + uname);
        closeModalShell();loadUsersTable();
    }else{alert(__('Error: ')+(result.error||__('Unknown')));}
}
async function doDeleteUser(id){
    const r=await DbClient.deleteUser(id);
    if(r.ok){
        logActivity('user', __('Deleted user with ID: ') + id);
        loadUsersTable();
    }else alert(__('Error: ')+(r.error||__('Unknown')));
}

function pinField(id,lbl){return `<div style="margin-bottom:10px;"><label style="font-size:12px;color:#888;display:block;margin-bottom:4px;">${lbl}</label><div style="position:relative;"><input id="${id}" type="password" maxlength="4" inputmode="numeric" style="width:100%;border:1.5px solid #ddd;border-radius:6px;padding:9px 38px 9px 12px;font-size:18px;letter-spacing:8px;outline:none;font-family:inherit;"><button type="button" onmousedown="togglePinVis('${id}')" onmouseup="togglePinVis('${id}')" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;font-size:16px;color:#aaa;">👁</button></div></div>`;}
function togglePinVis(id){const el=document.getElementById(id);if(el)el.type=el.type==='password'?'text':'password';}
function pinPress(d){if(d==='⌫')pinBuffer=pinBuffer.slice(0,-1);else if(d!==''&&pinBuffer.length<4)pinBuffer+=String(d);updatePinDots();}
function updatePinDots(){for(let i=0;i<4;i++){const dot=document.getElementById('pin-dot-'+i);if(dot){dot.style.background=i<pinBuffer.length?'#1A4325':'white';dot.style.borderColor=i<pinBuffer.length?'#1A4325':'#ccc';}}if(pinBuffer.length===4)setTimeout(pinSubmit,120);}
function pinSubmit(){const msg=document.getElementById('pin-msg');if(pinBuffer===getPin()){authUnlocked=true;if(msg){msg.style.color='#2E7D32';msg.textContent=__('Access granted.');}pinBuffer='';setTimeout(()=>renderAuth(document.getElementById('view-container')),600);}else{if(msg){msg.style.color='#c62828';msg.textContent=__('Incorrect PIN. Try again.');}pinBuffer='';updatePinDots();const dots=document.querySelectorAll('[id^=pin-dot-]');dots.forEach(d=>{d.style.background='#c62828';d.style.borderColor='#c62828';});setTimeout(()=>{dots.forEach(d=>{d.style.background='white';d.style.borderColor='#ccc';});},600);}}
function pinLock(){authUnlocked=false;pinBuffer='';renderAuth(document.getElementById('view-container'));}
function changePin(){const cur=document.getElementById('cp-current').value,nw=document.getElementById('cp-new').value,conf=document.getElementById('cp-confirm').value,msg=document.getElementById('cp-msg');if(cur!==getPin()){msg.style.color='#c62828';msg.textContent=__('Current PIN is incorrect.');return;}if(!/^\d{4}$/.test(nw)){msg.style.color='#c62828';msg.textContent=__('New PIN must be exactly 4 digits.');return;}if(nw!==conf){msg.style.color='#c62828';msg.textContent=__('PIN confirmation does not match.');return;}setPin(nw);msg.style.color='#2E7D32';msg.textContent=__('PIN changed successfully.');document.getElementById('cp-current').value='';document.getElementById('cp-new').value='';document.getElementById('cp-confirm').value='';}
function exportAllData(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:'application/json'}));a.download=`optech_backup_${_isoToday()}.json`;a.click();}
function importData(e){const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=async ev=>{try{const d=JSON.parse(ev.target.result);const saves=['invoices','receipts','quotations','customers','leads','inventory','inventory_movements','suppliers','todos'].filter(k=>d[k]).map(async k=>{db[k]=d[k];await saveDB(k);});await Promise.all(saves);alert(__('Imported successfully!'));showSection('auth');}catch{alert(__('Invalid JSON file.'));}};r.readAsText(f);}
function clearAllData(){['invoices','receipts','quotations','customers','leads','inventory','inventory_movements','suppliers','todos'].forEach(k=>{db[k]=[];_lsr('optech_'+k);DbClient.saveCollection(k,[]);});showSection('dashboard');}

async function serverBackup(btn){if(btn){btn.disabled=true;btn.innerHTML='<span class=\"spinner\"></span> ' + __('Backing up...');}if(!DbClient.IS_SERVER){toast(__('Server backup requires server mode'),'warn');if(btn){btn.disabled=false;btn.textContent=__('Server Backup');}return;}try{const r=await fetch('/api/db/backup',{method:'POST',headers:{'x-auth-token':DbClient.getToken()}});const d=await r.json();if(d.ok){toast(__('Backup created: ')+d.file,'info');}else toast(__('Backup failed: ')+d.error,'error');}catch(e){toast(__('Backup error: ')+e.message,'error');}if(btn){btn.disabled=false;btn.textContent=__('Server Backup');}}

async function serverRestore(file){if(!DbClient.IS_SERVER){toast(__('Restore requires server mode'),'warn');return;}if(!confirm(__('Restore database from ')+file+__('? Current data will be lost.')))return;try{const r=await fetch('/api/db/restore/'+encodeURIComponent(file),{method:'POST',headers:{'x-auth-token':DbClient.getToken()}});const d=await r.json();if(d.ok){toast(__('Restored from ')+file,'info');window.location.reload();}else toast(__('Restore failed: ')+d.error,'error');}catch(e){toast(__('Restore error: ')+e.message,'error');}}

async function showBackups(){if(!DbClient.IS_SERVER){toast(__('Backups require server mode'),'warn');return;}try{const r=await fetch('/api/db/backups/list',{headers:{'x-auth-token':DbClient.getToken()}});const d=await r.json();if(!d.ok||!d.backups.length){toast(__('No backups found'),'warn');return;}const items=d.backups.map(b=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #eee;"><span style="font-size:13px;">${esc(b.file)}</span><span style="font-size:11px;color:#888;">${(b.size/1024).toFixed(1)}${__(' KB — ')}${new Date(b.mtime).toLocaleString()}</span><button data-file="${esc(b.file)}" onclick="serverRestore(this.dataset.file)" style="background:#e65100;color:white;border:none;padding:4px 10px;border-radius:5px;cursor:pointer;font-size:11px;">${__('Restore')}</button></div>`).join('');openModalShell(`<div style="background:white;border-radius:12px;padding:24px;max-width:600px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;"><h3 style="font-size:16px;color:#1A4325;">${__('Server Backups')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>${items}</div>`);}catch(e){toast(__('Error loading backups: ')+e.message,'error');}}

// ═══════════════════════════════════════════