// ═══════════════════════════════════════════
// WHATSAPP MODULE
// ═══════════════════════════════════════════
const _WA_TABS = ['inbox', 'campaigns', 'settings'];
let _waCurrentTab = 'inbox';

function renderWhatsApp(container) {
    container.innerHTML = `
        <div class="wa-container">
            <div class="wa-header">
                <h1>${icon('whatsapp')} ${__('WhatsApp')}</h1>
                <div class="wa-tabs">
                    <button class="wa-tab ${_waCurrentTab === 'inbox' ? 'active' : ''}" onclick="_waSwitchTab('inbox')">${icon('inbox')} ${__('Conversations')}</button>
                    <button class="wa-tab ${_waCurrentTab === 'campaigns' ? 'active' : ''}" onclick="_waSwitchTab('campaigns')">${icon('send')} ${__('Campaigns')}</button>
                    <button class="wa-tab ${_waCurrentTab === 'settings' ? 'active' : ''}" onclick="_waSwitchTab('settings')">${icon('gear')} ${__('Settings')}</button>
                </div>
            </div>
            <div id="wa-content" class="wa-content"></div>
        </div>
    `;
    _waRenderTab();
}
function _waSwitchTab(tab) {
    _waCurrentTab = tab;
    document.querySelectorAll('.wa-tab').forEach(t => t.classList.remove('active'));
    const btn = document.querySelector(`.wa-tab[onclick*="'${tab}'"]`);
    if (btn) btn.classList.add('active');
    _waRenderTab();
}
async function _waRenderTab() {
    const el = document.getElementById('wa-content');
    if (!el) return;
    if (_waCurrentTab === 'inbox') await _waRenderInbox(el);
    else if (_waCurrentTab === 'campaigns') await _waRenderCampaigns(el);
    else if (_waCurrentTab === 'settings') await _waRenderSettings(el);
}

async function _waRenderInbox(el) {
    el.innerHTML = '<div style="text-align:center;padding:40px;color:#888;"><span class="spinner"></span> '+__('Loading conversations...')+'</div>';
    let conversations = [], configOk = false;
    try {
        const [rConv, rCfg] = await Promise.all([
            fetch('/api/whatsapp/conversations', { headers: {'x-auth-token':DbClient.getToken()} }),
            fetch('/api/whatsapp/config', { headers: {'x-auth-token':DbClient.getToken()} })
        ]);
        const dConv = await rConv.json();
        const dCfg = await rCfg.json();
        conversations = dConv.ok ? dConv.conversations : [];
        configOk = dCfg.ok && dCfg.config && dCfg.config.phoneNumberId !== '••••••••' && dCfg.config.phoneNumberId !== '';
    } catch(e) {}
    if (!configOk) {
        el.innerHTML = '<div style="text-align:center;padding:40px;color:#888;"><div style="font-size:48px;margin-bottom:16px;">'+icon('message-circle')+'</div><p>'+__('WhatsApp not configured. Go to Settings tab.')+'</p></div>';
        return;
    }
    if (!conversations.length) {
        el.innerHTML = '<div style="text-align:center;padding:40px;color:#888;"><div style="font-size:48px;margin-bottom:16px;">'+icon('message-circle')+'</div><p>'+__('No conversations yet. Messages will appear here.')+'</p></div>';
        return;
    }
    el.innerHTML = `<div class="wa-inbox"><div class="wa-conv-list">${conversations.map(c => `
        <div class="wa-conv-item" onclick="_waOpenChat('${c.phone}')">
            <div class="wa-avatar">${(c.contactName || c.phone.slice(-4))[0].toUpperCase()}</div>
            <div class="wa-conv-info">
                <div class="wa-conv-name">${esc(c.contactName || c.phone)}</div>
                <div class="wa-conv-preview">${esc(c.lastMessage || '')}</div>
            </div>
            <div class="wa-conv-meta">
                <div class="wa-conv-time">${_waFmtTime(c.lastTimestamp)}</div>
                ${c.unread > 0 ? `<div class="wa-unread-badge">${c.unread > 99 ? '99+' : c.unread}</div>` : ''}
            </div>
        </div>
    `).join('')}</div><div class="wa-chat-placeholder"><div style="color:#aaa;font-size:14px;">${__('Select a conversation')}</div></div></div>`;
}
function _waFmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) return d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
    const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return __('Yesterday');
    return d.toLocaleDateString([], {day:'numeric',month:'short'});
}

async function _waOpenChat(phone) {
    try {
        const r = await fetch('/api/whatsapp/conversation/'+encodeURIComponent(phone), { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        if (!d.ok) { toast(__('Failed to load conversation'), 'error'); return; }
        const msgs = d.messages || [];
        const contactName = msgs.length > 0 ? (msgs[0].contactName || phone) : phone;
        openModalShell(`<div class="wa-chat-modal">
            <div class="wa-chat-header">
                <div class="wa-chat-avatar">${contactName[0].toUpperCase()}</div>
                <div class="wa-chat-user">
                    <div class="wa-chat-name">${esc(contactName)}</div>
                    <div class="wa-chat-phone">${phone}</div>
                </div>
                <button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;margin-left:auto;">×</button>
            </div>
            <div class="wa-chat-msgs" id="wa-chat-msgs">
                ${msgs.map(m => `
                    <div class="wa-msg ${m.direction === 'out' ? 'wa-msg-out' : 'wa-msg-in'}">
                        ${m.type === 'image' || m.type === 'document' || m.type === 'audio' || m.type === 'video'
                          ? _waMediaBubbleHTML(m.type, m.content)
                          : `<div class="wa-bubble"><div class="wa-bubble-text">${esc(m.content?.text || m.content?.caption || '')}</div><div class="wa-bubble-time">${_waFmtTime(m.timestamp)}</div></div>`
                        }
                    </div>
                `).join('')}
            </div>
            <div class="wa-chat-input-area">
              <div class="wa-attachment-bar">
                <button class="wa-attach-btn" title="Image" onclick="document.getElementById('wa-file-image').click()">${icon('image')}</button>
                <button class="wa-attach-btn" title="Document" onclick="document.getElementById('wa-file-document').click()">${icon('file')}</button>
                <button class="wa-attach-btn" title="Voice" onclick="document.getElementById('wa-file-audio').click()">${icon('mic')}</button>
              </div>
              <div class="wa-input-row">
                <input id="wa-chat-input" type="text" placeholder="${__('Type a message...')}" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();_waSendChatMsg('${phone}')}" style="flex:1;border:1px solid #ddd;border-radius:20px;padding:10px 16px;font-size:14px;outline:none;">
                <button class="btn-primary" style="border-radius:50%;width:42px;height:42px;padding:0;" onclick="_waSendChatMsg('${phone}')">${icon('send')}</button>
              </div>
              <input type="file" id="wa-file-image" accept="image/*" style="display:none" onchange="_waSendMediaFile(event,'${phone}','image')">
              <input type="file" id="wa-file-document" accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv" style="display:none" onchange="_waSendMediaFile(event,'${phone}','document')">
              <input type="file" id="wa-file-audio" accept="audio/*" style="display:none" onchange="_waSendMediaFile(event,'${phone}','audio')">
              <div id="wa-media-preview" class="wa-media-preview" style="display:none"></div>
            </div>
        </div>`);
        const msgsDiv = document.getElementById('wa-chat-msgs');
        if (msgsDiv) msgsDiv.scrollTop = msgsDiv.scrollHeight;
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
async function _waSendChatMsg(phone) {
    const input = document.getElementById('wa-chat-input');
    if (!input || !input.value.trim()) return;
    const text = input.value.trim();
    input.value = '';
    try {
        const r = await fetch('/api/whatsapp/send', {
            method: 'POST',
            headers: {'Content-Type':'application/json','x-auth-token':DbClient.getToken()},
            body: JSON.stringify({ to: phone, text })
        });
        const d = await r.json();
        if (d.ok) {
            const msgsDiv = document.getElementById('wa-chat-msgs');
            if (msgsDiv) {
                const bubble = document.createElement('div');
                bubble.className = 'wa-msg wa-msg-out';
                bubble.innerHTML = `<div class="wa-bubble"><div class="wa-bubble-text">${esc(text)}</div><div class="wa-bubble-time">${__('now')}</div></div>`;
                msgsDiv.appendChild(bubble);
                msgsDiv.scrollTop = msgsDiv.scrollHeight;
            }
        } else {
            toast(__('Failed: ')+(d.error||'Error'), 'error');
        }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}

async function _waSendMediaFile(event, phone, type) {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = '';
  const maxSize = 16 * 1024 * 1024;
  if (file.size > maxSize) { toast(__('File too large (max 16MB)'), 'error'); return; }
  const preview = document.getElementById('wa-media-preview');
  if (preview) {
    preview.style.display = 'flex';
    preview.innerHTML = `<span class="spinner"></span> <span style="font-size:13px;color:#555;">${esc(file.name)}</span>`;
  }
  try {
    const reader = new FileReader();
    reader.onload = async function(e) {
      const base64 = e.target.result;
      if (preview) preview.innerHTML = `<span class="spinner"></span> ${__('Uploading...')}`;
      const upRes = await fetch('/api/whatsapp/upload-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': DbClient.getToken() },
        body: JSON.stringify({ data: base64, name: file.name, mimeType: file.type })
      });
      const upData = await upRes.json();
      if (!upData.ok) { toast(__('Upload failed: ')+(upData.error||'Error'), 'error'); if(preview)preview.style.display='none'; return; }
      if (preview) preview.innerHTML = `<span class="spinner"></span> ${__('Sending...')}`;
      const sendPayload = { to: phone, type, mediaId: upData.mediaId, filename: file.name, mimeType: file.type, localFile: upData.localFile };
      if (type === 'image') sendPayload.caption = prompt(__('Caption (optional):')) || '';
      const sendRes = await fetch('/api/whatsapp/send-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': DbClient.getToken() },
        body: JSON.stringify(sendPayload)
      });
      const sendData = await sendRes.json();
      if (preview) preview.style.display = 'none';
      if (sendData.ok) {
        const msgsDiv = document.getElementById('wa-chat-msgs');
        if (msgsDiv) {
          const bubble = document.createElement('div');
          bubble.className = 'wa-msg wa-msg-out';
          bubble.innerHTML = _waMediaBubbleHTML(type, { mediaId: upData.mediaId, filename: file.name, mimeType: file.type, caption: sendPayload.caption || '' });
          msgsDiv.appendChild(bubble);
          msgsDiv.scrollTop = msgsDiv.scrollHeight;
        }
        toast(__('Sent'), 'info');
      } else { toast(__('Send failed: ')+(sendData.error||'Error'), 'error'); }
    };
    reader.readAsDataURL(file);
  } catch(e) { toast(__('Error: ')+e.message, 'error'); if(preview)preview.style.display='none'; }
}

function _waMediaBubbleHTML(type, content) {
  const ts = '<div class="wa-bubble-time">'+__('now')+'</div>';
  const fileUrl = content.localFile ? '/api/whatsapp/media/'+content.localFile : '';
  if (type === 'image') {
    return `<div class="wa-bubble wa-bubble-media">${fileUrl ? '<img class="wa-media-img" src="'+fileUrl+'" alt="" loading="lazy">' : ''}<div class="wa-bubble-text">${esc(content.caption||'')}</div>${ts}</div>`;
  }
  if (type === 'document') {
    return `<div class="wa-bubble wa-bubble-media"><div class="wa-doc-card"><div class="wa-doc-icon">${icon('file')}</div><div class="wa-doc-info"><div class="wa-doc-name">${esc(content.filename||'')}</div><div class="wa-doc-meta">${esc(content.mimeType||'')}</div></div></div>${ts}</div>`;
  }
  if (type === 'audio') {
    return `<div class="wa-bubble wa-bubble-media"><div class="wa-audio-row"><button class="wa-audio-play" onclick="this.nextElementSibling.play()">${icon('play')}</button>${fileUrl ? '<audio controls style="height:36px;border-radius:6px;flex:1;"><source src="'+fileUrl+'" type="'+esc(content.mimeType||'audio/ogg')+'"></audio>' : ''}</div>${ts}</div>`;
  }
  return `<div class="wa-bubble">${type}${ts}</div>`;
}

async function _waRenderCampaigns(el) {
    let campaigns = [];
    try {
        const r = await fetch('/api/whatsapp/campaigns', { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        campaigns = d.ok ? d.campaigns : [];
    } catch(e) {}
    el.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 style="font-size:16px;color:var(--text-main);">${__('Campaigns')}</h2>
            <button class="btn-primary" onclick="_waOpenCampaignModal()">${__('+ New Campaign')}</button>
        </div>
        ${campaigns.length === 0 ? '<div style="text-align:center;padding:40px;color:#888;">'+__('No campaigns yet')+'</div>' : `
        <table class="data-table"><thead><tr><th>${__('Name')}</th><th>${__('Type')}</th><th>${__('Targets')}</th><th>${__('Sent')}</th><th>${__('Failed')}</th><th>${__('Status')}</th><th>${__('Date')}</th></tr></thead><tbody>
            ${campaigns.map(c => `<tr>
                <td><strong>${esc(c.name)}</strong></td>
                <td>${c.type === 'template' ? __('Template') : __('Text')}</td>
                <td>${c.targetCount}</td>
                <td style="color:#2E7D32;">${c.sentCount}</td>
                <td style="color:${c.failCount > 0 ? '#c62828' : '#888'};">${c.failCount}</td>
                <td><span class="status-pill status-${c.status}">${__(c.status)}</span></td>
                <td style="font-size:12px;color:#888;">${_waFmtDate(c.createdAt)}</td>
            </tr>`).join('')}
        </tbody></table>`}
    `;
}
function _waFmtDate(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleDateString([], {day:'numeric',month:'short',year:'numeric'});
}

function _waOpenCampaignModal() {
    const customers = db.customers || [];
    const leads = db.leads || [];
    const cities = [...new Set([...customers, ...leads].filter(x => x.city).map(x => x.city))];
    const companies = [...new Set([...customers, ...leads].filter(x => x.company).map(x => x.company))];
    openModalShell(`<div style="background:var(--card-bg,white);border-radius:12px;padding:24px;max-width:580px;width:100%;margin:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;"><h3 style="font-size:17px;color:var(--primary-green);">${icon('send')} ${__('New Campaign')}</h3><button onclick="closeModalShell()" style="background:none;border:none;font-size:22px;cursor:pointer;color:#aaa;">×</button></div>
        <div style="display:flex;flex-direction:column;gap:12px;">
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Campaign Name')}</label><input id="wa-camp-name" type="text" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"></div>
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Target')}</label>
                <div style="display:flex;gap:10px;margin-top:4px;">
                    <label style="display:flex;align-items:center;gap:5px;font-size:13px;"><input type="checkbox" id="wa-camp-target-cust" checked> ${__('Customers')}</label>
                    <label style="display:flex;align-items:center;gap:5px;font-size:13px;"><input type="checkbox" id="wa-camp-target-lead" checked> ${__('Leads')}</label>
                </div>
            </div>
            ${cities.length ? `<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('City Filter')}</label><select id="wa-camp-city" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"><option value="">${__('All Cities')}</option>${cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>` : ''}
            ${companies.length ? `<div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Company Filter')}</label><select id="wa-camp-company" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"><option value="">${__('All Companies')}</option>${companies.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>` : ''}
            <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Message Type')}</label>
                <select id="wa-camp-type" onchange="document.getElementById('wa-camp-text-area').style.display=this.value==='text'?'':'none';document.getElementById('wa-camp-template-area').style.display=this.value==='template'?'':'none';" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;">
                    <option value="text">${__('Text Message')}</option>
                    <option value="template">${__('Template')}</option>
                </select>
            </div>
            <div id="wa-camp-text-area"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Message Text')}</label><textarea id="wa-camp-text" rows="4" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;resize:vertical;"></textarea></div>
            <div id="wa-camp-template-area" style="display:none;"><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Template')}</label><select id="wa-camp-template" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"><option value="">${__('Select template')}</option></select></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;">
            <button onclick="closeModalShell()" style="background:white;border:1.5px solid #ddd;padding:10px 20px;border-radius:7px;cursor:pointer;font-size:13px;">${__('Cancel')}</button>
            <button onclick="_waExecuteCampaign()" style="background:#1A4325;color:white;border:none;padding:10px 24px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:700;">${icon('send')} ${__('Send Campaign')}</button>
        </div>
    </div>`);
    _waLoadTemplateOptions();
}
async function _waLoadTemplateOptions() {
    try {
        const r = await fetch('/api/whatsapp/templates', { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        if (d.ok && d.templates) {
            const sel = document.getElementById('wa-camp-template');
            if (sel) sel.innerHTML = '<option value="">'+__('Select template')+'</option>'+d.templates.map(t => `<option value="${esc(t.name)}">${esc(t.name)} (${t.language})</option>`).join('');
        }
    } catch(e) {}
}
async function _waExecuteCampaign() {
    const name = document.getElementById('wa-camp-name')?.value?.trim();
    if (!name) { alert(__('Campaign name required')); return; }
    const type = document.getElementById('wa-camp-type')?.value || 'text';
    const targetCust = document.getElementById('wa-camp-target-cust')?.checked;
    const targetLead = document.getElementById('wa-camp-target-lead')?.checked;
    const city = document.getElementById('wa-camp-city')?.value || '';
    const company = document.getElementById('wa-camp-company')?.value || '';
    const textMsg = document.getElementById('wa-camp-text')?.value?.trim();
    const templateName = document.getElementById('wa-camp-template')?.value;
    if (type === 'text' && !textMsg) { alert(__('Message text required')); return; }
    if (type === 'template' && !templateName) { alert(__('Template required')); return; }
    closeModalShell();
    toast(__('Campaign started...'), 'info');
    const payload = { name, type: type === 'template' ? 'template' : 'text', messageContent: type === 'template' ? { templateName, language: 'ar' } : { text: textMsg }, filters: { customerOnly: targetCust && !targetLead, leadOnly: targetLead && !targetCust, cities: city ? [city] : [], companies: company ? [company] : [] } };
    try {
        const r = await fetch('/api/whatsapp/campaign', { method: 'POST', headers: {'Content-Type':'application/json','x-auth-token':DbClient.getToken()}, body: JSON.stringify(payload) });
        const d = await r.json();
        if (d.ok) {
            toast(__('Campaign completed: ') + d.sent + '/' + d.total + ' ' + __('sent') + (d.failed > 0 ? ', ' + d.failed + ' ' + __('failed') : ''), d.failed > 0 ? 'warn' : 'info');
            _waRenderTab();
        } else { toast(__('Campaign failed: ')+(d.error||'Error'), 'error'); }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}

async function _waRenderSettings(el) {
    let cfg = { phoneNumberId: '', accessToken: '', webhookVerifyToken: '', businessAccountId: '' };
    let templates = [];
    try {
        const [rCfg, rTpl] = await Promise.all([
            fetch('/api/whatsapp/config', { headers: {'x-auth-token':DbClient.getToken()} }),
            fetch('/api/whatsapp/templates', { headers: {'x-auth-token':DbClient.getToken()} })
        ]);
        const dCfg = await rCfg.json();
        const dTpl = await rTpl.json();
        if (dCfg.ok && dCfg.config) cfg = dCfg.config;
        if (dTpl.ok && dTpl.templates) templates = dTpl.templates;
    } catch(e) {}
    el.innerHTML = `
        <div style="max-width:700px;margin:0 auto;">
            <div class="wa-settings-card">
                <h3>${icon('gear')} ${__('WhatsApp API Configuration')}</h3>
                <p style="font-size:13px;color:#888;margin-bottom:16px;">${__('Enter your Meta WhatsApp Cloud API credentials.')}</p>
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Phone Number ID')}</label><input id="wa-phone-id" type="text" value="${esc(cfg.phoneNumberId||'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;font-family:monospace;"></div>
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Access Token')}</label><div style="position:relative;margin-top:4px;"><input id="wa-token" type="password" value="${esc(cfg.accessToken&&cfg.accessToken!=='••••••••'?cfg.accessToken:'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 38px 9px 10px;border-radius:7px;font-size:14px;outline:none;font-family:monospace;"><button type="button" onclick="const el=document.getElementById('wa-token');el.type=el.type==='password'?'text':'password'" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:#aaa;font-size:15px;">${icon('eye')}</button></div></div>
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Webhook Verify Token')}</label><input id="wa-webhook-token" type="text" value="${esc(cfg.webhookVerifyToken||'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"></div>
                    <div><label style="font-size:11px;color:#666;font-weight:700;text-transform:uppercase;">${__('Business Account ID')}</label><input id="wa-ba-id" type="text" value="${esc(cfg.businessAccountId||'')}" style="width:100%;border:1.5px solid #ddd;padding:9px 10px;border-radius:7px;font-size:14px;outline:none;margin-top:4px;"></div>
                </div>
                <div style="display:flex;gap:10px;margin-top:18px;">
                    <button class="btn-primary" onclick="_waSaveConfig()">${icon('check')} ${__('Save')}</button>
                    <button style="background:white;border:1.5px solid var(--primary-green);color:var(--primary-green);padding:10px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="_waTestConnection()">${icon('send')} ${__('Test Connection')}</button>
                    <button style="background:white;border:1.5px solid #1565C0;color:#1565C0;padding:10px 18px;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;" onclick="_waSyncTemplates()">${icon('refresh')} ${__('Sync Templates')}</button>
                </div>
                <div id="wa-msg" style="margin-top:12px;"></div>
            </div>
            ${templates.length > 0 ? `
            <div class="wa-settings-card" style="margin-top:16px;">
                <h3>${icon('document')} ${__('Approved Templates')} (${templates.length})</h3>
                <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
                    ${templates.map(t => `<span style="background:#e8f5e9;color:#2E7D32;padding:4px 12px;border-radius:12px;font-size:12px;font-weight:600;">${esc(t.name)} (${t.language})</span>`).join('')}
                </div>
            </div>` : ''}
        </div>
    `;
}
async function _waSaveConfig() {
    const payload = {
        phoneNumberId: document.getElementById('wa-phone-id')?.value?.trim() || '',
        accessToken: document.getElementById('wa-token')?.value || '',
        webhookVerifyToken: document.getElementById('wa-webhook-token')?.value?.trim() || '',
        businessAccountId: document.getElementById('wa-ba-id')?.value?.trim() || ''
    };
    if (!payload.phoneNumberId || !payload.accessToken) { toast(__('Phone Number ID and Access Token required'), 'error'); return; }
    try {
        const r = await fetch('/api/whatsapp/config', { method: 'POST', headers: {'Content-Type':'application/json','x-auth-token':DbClient.getToken()}, body: JSON.stringify(payload) });
        const d = await r.json();
        if (d.ok) { toast(__('Configuration saved'), 'info'); _waRenderTab(); }
        else { toast(__('Error: ')+(d.error||'Error'), 'error'); }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
async function _waTestConnection() {
    const msg = document.getElementById('wa-msg');
    if (msg) msg.innerHTML = '<span class="spinner"></span> '+__('Testing...');
    await _waSaveConfig();
    try {
        const cfg = await (await fetch('/api/whatsapp/config', { headers: {'x-auth-token':DbClient.getToken()} })).json();
        if (msg) msg.innerHTML = '<span style="color:#2E7D32;">'+icon('check')+' '+__('Configuration saved successfully!')+'<br>'+__('Configure your webhook URL in Meta Business Suite:')+'<br><code style="background:#f5f5f5;padding:4px 8px;border-radius:4px;font-size:12px;">'+window.location.origin+'/api/whatsapp/webhook</code><br>'+__('Verify token: ')+'<code style="background:#f5f5f5;padding:4px 8px;border-radius:4px;font-size:12px;">'+(cfg.config?.webhookVerifyToken||'')+'</code></span>';
    } catch(e) { if (msg) msg.innerHTML = '<span style="color:#c62828;">'+__('Error: ')+e.message+'</span>'; }
}
async function _waSyncTemplates() {
    try {
        const r = await fetch('/api/whatsapp/templates', { headers: {'x-auth-token':DbClient.getToken()} });
        const d = await r.json();
        if (d.ok) { toast(__('Synced ')+d.templates.length+' '+__('templates'), 'info'); _waRenderTab(); }
        else { toast(__('Error: ')+(d.error||'Error'), 'error'); }
    } catch(e) { toast(__('Error: ')+e.message, 'error'); }
}
