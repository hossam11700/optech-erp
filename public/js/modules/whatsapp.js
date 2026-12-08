// ██  WHATSAPP MODULE — Business API + Web launcher
// ═══════════════════════════════════════════
// Two paths, one module:
//  1. WhatsApp Business Cloud API (official Meta API): send messages from
//     the ERP itself and receive replies through Meta's signed webhook.
//     An admin connects the account from this panel — credentials live in
//     the DB (whatsapp_config), never in code.
//  2. WhatsApp Web launcher — the free fallback: opens web.whatsapp.com
//     in a prepared window, optionally with a prefilled chat.
// There is no local inbox/sync engine here — that machinery was removed.
const WA_WEB_URL = 'https://web.whatsapp.com/';

// Build a WhatsApp Web chat link. Phone digits only; an Egyptian local
// number (01…) is promoted to its international form (201…).
function _waChatUrl(phone, message) {
  const num = String(phone || '').replace(/[^0-9]/g, '');
  const params = [];
  if (num) params.push('phone=' + encodeURIComponent(num.startsWith('01') ? '2' + num : num));
  if (message) params.push('text=' + encodeURIComponent(String(message)));
  return params.length ? WA_WEB_URL + 'send?' + params.join('&') : WA_WEB_URL;
}

// Open WhatsApp Web in a named window so repeated clicks reuse it instead
// of spawning a new tab each time; fall back to a plain tab when the
// popup blocker refuses the named window.
function _waOpen(url) {
  const w = window.open(url, 'optech_whatsapp_web', 'width=1280,height=860');
  if (!w) window.open(url, '_blank');
}

// Home button → plain WhatsApp Web (the user picks the chat there).
function waOpenHome() {
  _waOpen(WA_WEB_URL);
}

// Launcher form → open a chat with the prefilled message.
function waOpenChat() {
  const phoneEl = document.getElementById('wa-launch-phone');
  const msgEl = document.getElementById('wa-launch-msg');
  const phone = phoneEl ? phoneEl.value : '';
  const message = msgEl ? msgEl.value : '';
  if (!String(phone).replace(/[^0-9]/g, '')) {
    // No number: just open WhatsApp Web — the user picks the chat there.
    _waOpen(WA_WEB_URL);
    return;
  }
  _waOpen(_waChatUrl(phone, message));
}

// ── Local engine (embedded Baileys — "Evolution inside the system") ──
const _waLocalState = { state: 'stopped', message: '', qr: '', since: 0, reconnects: 0 };
let _waLocalStreamOpen = false;

function _waLocal(path, opts) {
  return DbClient.fetch('/api/wa-local' + path, opts);
}

function _waLocalPost(path, body) {
  return _waLocal(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
}

const _WA_LOCAL_STATES = {
  stopped: 'Stopped',
  connecting: 'Connecting…',
  qr: 'QR ready — scan it with your phone',
  connected: 'WhatsApp connected locally.',
  error: 'Local engine disconnected.'
};

function _waLocalPill() {
  const s = _waLocalState.state;
  const bg = s === 'connected' ? '#e8f7ee' : s === 'qr' ? '#e8f0fe' : s === 'error' ? '#fdecea' : '#f1f3f2';
  const fg = s === 'connected' ? '#1b7a3d' : s === 'qr' ? '#1a4fa0' : s === 'error' ? '#b3261e' : '#6b7c71';
  const label = _WA_LOCAL_STATES[s] || s;
  return `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;background:${bg};color:${fg};">${esc(__(label))}</span>`;
}

function _waLocalBody() {
  const s = _waLocalState.state;
  const qrBlock = s === 'qr' && _waLocalState.qr
    ? `<div style="margin:12px 0;text-align:center;\">
        <img src=\"${_waLocalState.qr}\" alt=\"WhatsApp QR\" style=\"width:220px;height:220px;border:1px solid var(--border-color,#e2e8e4);border-radius:10px;background:#fff;padding:8px;\">
        <div style=\"margin-top:8px;font-size:12.5px;color:var(--text-muted,#6b7c71);\">${__('Scan the QR with your phone')}</div>
      </div>`
    : '';
  const busy = s === 'connecting' || s === 'qr';
  const controls = s === 'connected'
    ? `<button style=\"padding:9px 16px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:#b3261e;font-size:13px;font-weight:700;cursor:pointer;\" onclick=\"waLocalStop()\">${__('Stop connection')}</button>`
    : `<button class=\"btn-primary\" style=\"padding:9px 18px;border-radius:8px;font-size:13.5px;cursor:pointer;${busy ? 'opacity:.6;pointer-events:none;' : ''}\" onclick=\"waLocalStart()\">${__('Start connection')}</button>`;
  const sendBox = s === 'connected'
    ? `<div style=\"display:flex;gap:8px;margin-top:12px;\">
        <input id=\"wa-local-to\" type=\"tel\" dir=\"auto\" placeholder=\"${__('Phone number')}\"
          style=\"flex:0 0 170px;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;\">
        <input id=\"wa-local-text\" type=\"text\" dir=\"auto\" placeholder=\"${__('Message')}\"
          style=\"flex:1;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;\">
        <button class=\"btn-primary\" style=\"padding:9px 18px;border-radius:8px;font-size:13.5px;cursor:pointer;\" onclick=\"waLocalSend()\">${__('Send')}</button>
      </div>`
    : '';
  return `<div style=\"display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px;\">
      <div style=\"width:44px;height:44px;border-radius:50%;background:#075E54;display:flex;align-items:center;justify-content:center;flex:0 0 44px;\">
        <svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"#fff\"><path d=\"M16.6 14c-.2-.1-1.2-.6-1.4-.7-.2-.1-.3-.1-.5.1-.1.2-.5.7-.6.8-.1.1-.2.1-.4 0-.2-.1-.8-.3-1.5-.9-.6-.5-1-1.2-1.1-1.4-.1-.2 0-.3.1-.4l.3-.4c.1-.1.1-.2.2-.3.1-.1 0-.2 0-.3 0-.1-.5-1.2-.7-1.6-.2-.4-.3-.3-.5-.3h-.4c-.1 0-.3.1-.5.3-.2.2-.6.6-.6 1.5s.7 1.7.8 1.8c.1.1 1.3 2 3.1 2.8.4.2.8.3 1.1.4.4.1.8.1 1.1.1.3-.1 1.2-.5 1.4-1 .2-.5.2-.9.1-1-.1-.1-.2-.1-.4-.2zM12 2C6.5 2 2 6.5 2 12c0 1.8.5 3.5 1.3 4.9L2 22l5.3-1.4C8.7 21.5 10.3 22 12 22c5.5 0 10-4.5 10-10S17.5 2 12 2z\"/></svg>
      </div>
      <div style=\"flex:1;min-width:200px;text-align:start;\">
        <div style=\"font-size:13.5px;font-weight:700;color:var(--text-main,#1a241d);\">${__('Local (QR)')}</div>
        <div style=\"margin-top:5px;\">${_waLocalPill()}</div>
      </div>
      ${controls}
    </div>
    ${qrBlock}
    ${sendBox}`;
}

async function waLocalLoad() {
  const st = await _waLocal('/status');
  if (st && st.ok) {
    Object.assign(_waLocalState, { state: st.state, message: st.message || '', qr: st.qr || '', since: st.since, reconnects: st.reconnects });
  }
}

function _waLocalPaint() {
  const el = document.getElementById('wa-local-body');
  if (el) el.innerHTML = _waLocalBody();
}

function _waLocalEvent(ev, data) {
  if (ev === 'state') {
    Object.assign(_waLocalState, { state: data.state, message: data.message || '', qr: data.qr || '' });
    if (data.state === 'connected' && !_waLocalState.wasConnected) _waLocalState.wasConnected = true;
    _waLocalPaint();
    if (data.state === 'connected') toast(__('WhatsApp connected locally.'), 'success');
    if (data.state === 'stopped' && _waLocalState.wasConnected) { _waLocalState.wasConnected = false; toast(__('Local engine disconnected.'), 'info'); }
  } else if (ev === 'message' || ev === 'status') {
    waBizReload();
  }
}

// One SSE connection (auth header → fetch + reader, not EventSource).
// The server pushes state/message/status events — the UI never polls.
async function waLocalStream() {
  if (_waLocalStreamOpen) return;
  _waLocalStreamOpen = true;
  try {
    const r = await fetch('/api/wa-local' + '/stream', { headers: { 'x-auth-token': DbClient.getToken() } });
    if (!r.ok || !r.body) { _waLocalStreamOpen = false; return; }
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('text/event-stream')) { _waLocalStreamOpen = false; return; }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const evLine = chunk.split('\n').find(l => l.startsWith('event: '));
        const dataLine = chunk.split('\n').find(l => l.startsWith('data: '));
        if (!evLine || !dataLine) continue;
        try { _waLocalEvent(evLine.slice(7).trim(), JSON.parse(dataLine.slice(6))); } catch (_) {}
      }
    }
  } catch (_) { /* stream dropped — next render reconnects */ }
  _waLocalStreamOpen = false;
}

async function waLocalStart() {
  const r = await _waLocalPost('/start');
  if (r && r.ok) { Object.assign(_waLocalState, { state: r.state, qr: r.qr || '' }); _waLocalPaint(); }
  else toast((r && r.error) || __('Local engine disconnected.'), 'error');
}

async function waLocalStop() {
  const r = await _waLocalPost('/stop');
  if (r && r.ok) { Object.assign(_waLocalState, { state: r.state, qr: '' }); _waLocalPaint(); }
}

async function waLocalSend() {
  const to = ((document.getElementById('wa-local-to') || {}).value || '').trim();
  const text = ((document.getElementById('wa-local-text') || {}).value || '').trim();
  if (!to) { toast(__('Enter the phone number'), 'warn'); return; }
  if (!text) { toast(__('Enter the message'), 'warn'); return; }
  const r = await _waLocalPost('/send', { to, text });
  if (r && r.ok) {
    toast(__('Message sent via WhatsApp local engine.'), 'success');
    const t = document.getElementById('wa-local-text'); if (t) t.value = '';
    waBizReload();
  } else toast((r && r.error) || __('Error sending message'), 'error');
}

// ── Business API panel ──────────────────────────────────────────
const _waBizState = { status: null, messages: [], templates: [] };

async function _waBiz(path, opts) {
  try {
    return await DbClient.fetch('/api/wa-business' + path, opts);
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function _waBizPost(path, body) {
  return _waBiz(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
}

// Reload status + recent log (+ templates when connected). Called on
// render and after each explicit action — never on a timer.
async function waBizReload() {
  const st = await _waBiz('/status');
  if (st && st.ok) _waBizState.status = st;
  const msgs = await _waBiz('/messages?limit=30');
  if (msgs && msgs.ok) _waBizState.messages = msgs.messages || [];
  if (_waBizState.status && _waBizState.status.configured) {
    const tpl = await _waBiz('/templates');
    if (tpl && tpl.ok) _waBizState.templates = tpl.templates || [];
  }
  _waBizPaint();
}

function _waBizPaint() {
  const card = document.getElementById('wa-biz-body');
  if (card) card.innerHTML = _waBizBody();
}

function _waBizStatusPill() {
  const st = _waBizState.status;
  if (st && st.configured) {
    return `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;background:#e8f7ee;color:#1b7a3d;">${__('Connected')} — ${esc(st.phoneNumberId || '')}</span>`;
  }
  return `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;background:#fff4e0;color:#a05a00;">${__('Not connected — WhatsApp Web fallback is active')}</span>`;
}

function _waBizField(id, label, placeholder, type) {
  return `<label style="display:block;text-align:start;font-size:12.5px;font-weight:700;color:var(--text-main,#1a241d);margin-bottom:5px;">${label}</label>
    <input id="${id}" type="${type || 'text'}" dir="ltr" autocomplete="off" placeholder="${placeholder}"
      style="width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;font-family:inherit;">`;
}

function _waBizSetup() {
  return `<div style="text-align:start;">
    <p style="margin:0 0 14px;font-size:13.5px;line-height:1.7;color:var(--text-muted,#6b7c71);">${__('Connect your WhatsApp Business account')}</p>
    ${_waBizField('wa-biz-pnid', __('Phone Number ID'), '123456789012345')}
    ${_waBizField('wa-biz-token', __('Access Token'), 'EAAG...', 'password')}
    ${_waBizField('wa-biz-verify', __('Webhook Verify Token'), 'my-secret-token')}
    ${_waBizField('wa-biz-secret', __('App Secret'), '••••••••', 'password')}
    ${_waBizField('wa-biz-waba', __('Business Account ID (WABA)'), '1234567890')}
    <button class="btn-primary" style="width:100%;padding:11px;border-radius:8px;font-size:14px;cursor:pointer;" onclick="waBizSave()">${__('Save & Connect')}</button>
    <p style="margin:12px 0 0;font-size:12px;color:var(--text-muted,#6b7c71);">${__('Setup steps are in docs/WHATSAPP_BUSINESS_SETUP.md')}</p>
  </div>`;
}

function _waBizConnected(st) {
  const tplOptions = _waBizState.templates.map(t => `<option value="${esc(t.name)}">${esc(t.name)} (${esc((t.languages || []).join(', '))})</option>`).join('');
  return `<div style="text-align:start;">
    <div style="display:flex;gap:8px;margin-bottom:11px;">
      <input id="wa-biz-to" type="tel" dir="auto" placeholder="${__('Phone number')}"
        style="flex:0 0 190px;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;">
      <select id="wa-biz-template" onchange="document.getElementById('wa-biz-params').style.display=this.value?'block':'none';"
        style="flex:1;padding:9px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;">
        <option value="">${__('Free-form text (24h window)')}</option>
        ${tplOptions}
      </select>
    </div>
    <input id="wa-biz-params" type="text" dir="auto" placeholder="${__('Template parameters, comma-separated')}"
      style="display:none;width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:8px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;">
    <textarea id="wa-biz-text" dir="auto" rows="3" placeholder="${__('Message')}"
      style="width:100%;box-sizing:border-box;padding:9px 11px;margin-bottom:10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;resize:vertical;font-family:inherit;"></textarea>
    <div style="display:flex;gap:8px;">
      <button class="btn-primary" style="flex:1;padding:10px;border-radius:8px;font-size:13.5px;cursor:pointer;" onclick="waBizSend()">${__('Send')}</button>
      <button style="flex:0 0 auto;padding:10px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13px;cursor:pointer;" onclick="waBizSync()">${__('Sync templates')}</button>
      <button style="flex:0 0 auto;padding:10px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13px;cursor:pointer;" onclick="waBizReload()">${__('Refresh')}</button>
    </div>
  </div>`;
}

function _waBizLog() {
  const rows = _waBizState.messages;
  const body = rows.length ? rows.map(m => {
    const who = String(m.from || m.to || '');
    const when = String(m.timestamp || '').slice(0, 16).replace('T', ' ');
    const dir = m.direction === 'in' ? '◀' : '▶';
    const tint = m.direction === 'in' ? '#1565C0' : '#1b7a3d';
    return `<div style="display:flex;gap:8px;align-items:baseline;padding:7px 0;border-bottom:1px solid var(--border-color,#e2e8e4);font-size:13px;text-align:start;">
      <span style="color:${tint};font-weight:700;">${dir}</span>
      <span style="color:var(--text-main,#1a241d);font-weight:600;">${esc(who)}</span>
      <span style="flex:1;color:var(--text-muted,#6b7c71);">${esc(String(m.text || m.type || ''))}</span>
      <span style="color:var(--text-muted,#6b7c71);font-size:11.5px;">${esc(when)}${m.status && m.status !== 'received' ? ' · ' + esc(m.status) : ''}</span>
    </div>`;
  }).join('') : `<p style="margin:6px 0;font-size:13px;color:var(--text-muted,#6b7c71);">${__('No messages yet')}</p>`;
  return `<div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border-color,#e2e8e4);">
    <div style="font-size:13px;font-weight:700;color:var(--text-main,#1a241d);margin-bottom:6px;">${__('Recent messages')}</div>
    ${body}
  </div>`;
}

function _waBizBody() {
  const st = _waBizState.status;
  const configured = !!(st && st.configured);
  return `<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap;">
      <div style="width:44px;height:44px;border-radius:50%;background:#25D366;display:flex;align-items:center;justify-content:center;flex:0 0 44px;">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M12.032 0C5.416 0 .032 5.384.032 12c0 2.112.552 4.168 1.584 5.976L0 24l6.288-1.584A11.936 11.936 0 0012.032 24c6.616 0 12-5.384 12-12s-5.384-12-12-12zm5.192 14.952c-.104.288-.6.552-1.016.648-.344.08-.744.08-1.216-.072-.376-.12-.856-.28-1.472-.536-2.016-.832-3.376-2.784-3.48-2.912-.112-.128-1-1.328-1-2.536s.624-1.8.872-2.048c.2-.2.448-.264.6-.264.152 0 .304 0 .432.016.192.024.36.152.432.344.232.664.776 1.976.848 2.12.04.088.072.2.04.424-.072.264-.312.48-.432.648-.08.088-.128.16-.032.312.472.768 1.024 1.456 1.656 1.992.208.176.416.352.64.504.128.08.264.12.392.184.096.04.2.024.272-.064.24-.32.624-.832.808-1.072.136-.176.296-.144.496-.08.48.176 1.888.888 2.208 1.056.168.08.28.128.32.208.048.136.048.424-.056.712z"/></svg>
      </div>
      <div style="flex:1;min-width:200px;text-align:start;">
        <h2 style="margin:0;font-size:17px;color:var(--text-main,#1a241d);">${__('WhatsApp Business (Official)')}</h2>
        <div style="margin-top:5px;">${_waBizStatusPill()}</div>
      </div>
    </div>
    ${configured ? _waBizConnected(st) : _waBizSetup()}
    ${_waBizLog()}`;
}

// ── Panel actions ───────────────────────────────────────────────
async function waBizSave() {
  const val = id => (document.getElementById(id) || {}).value || '';
  const body = {};
  const fields = {
    phoneNumberId: val('wa-biz-pnid'),
    accessToken: val('wa-biz-token'),
    webhookVerifyToken: val('wa-biz-verify'),
    appSecret: val('wa-biz-secret'),
    businessAccountId: val('wa-biz-waba')
  };
  // Empty fields are simply not sent — leaving a saved secret untouched.
  for (const [k, v] of Object.entries(fields)) if (String(v).trim()) body[k] = String(v).trim();
  if (!Object.keys(body).length) { toast(__('Fill at least one field to save'), 'warn'); return; }
  const r = await _waBizPost('/config', body);
  if (r && r.ok) { toast(__('WhatsApp Business account saved.'), 'success'); await waBizReload(); }
  else toast((r && r.error) || __('Error saving settings'), 'error');
}

async function waBizSend() {
  const to = ((document.getElementById('wa-biz-to') || {}).value || '').trim();
  const text = ((document.getElementById('wa-biz-text') || {}).value || '').trim();
  const tplName = ((document.getElementById('wa-biz-template') || {}).value || '').trim();
  const paramsRaw = ((document.getElementById('wa-biz-params') || {}).value || '').trim();
  if (!to) { toast(__('Enter the phone number'), 'warn'); return; }
  const body = { to };
  if (tplName) {
    body.template = { name: tplName, language: (_waBizState.status && _waBizState.status.defaultTemplateLang) || 'ar', params: paramsRaw ? paramsRaw.split(',').map(s => s.trim()).filter(Boolean) : [] };
  } else if (text) {
    body.text = text;
  } else {
    toast(__('Enter the message'), 'warn');
    return;
  }
  const r = await _waBizPost('/send', body);
  if (r && r.ok) {
    toast(__('Message sent via WhatsApp Business API.'), 'success');
    const t = document.getElementById('wa-biz-text'); if (t) t.value = '';
    const p = document.getElementById('wa-biz-params'); if (p) p.value = '';
    await waBizReload();
  } else {
    toast((r && r.error) || __('Error sending message'), 'error');
  }
}

async function waBizSync() {
  const r = await _waBiz('/templates');
  if (r && r.ok) {
    _waBizState.templates = r.templates || [];
    toast(__('Templates synced') + ': ' + _waBizState.templates.length, 'success');
    _waBizPaint();
  } else {
    toast((r && r.error) || __('Error syncing templates'), 'error');
  }
}

function renderWhatsApp(container) {
  container.innerHTML = `
    <div style="max-width:720px;margin:30px auto;padding:0 16px;">
      <div id="wa-local-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#e2e8e4);border-radius:14px;padding:26px 28px;box-shadow:0 6px 24px rgba(0,0,0,.08);margin-bottom:20px;">
        <div id="wa-local-body">${_waLocalBody()}</div>
      </div>
      <div id="wa-biz-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#e2e8e4);border-radius:14px;padding:26px 28px;box-shadow:0 6px 24px rgba(0,0,0,.08);margin-bottom:20px;">
        <div id="wa-biz-body">${_waBizBody()}</div>
      </div>
      <div style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#e2e8e4);border-radius:14px;padding:30px 28px;box-shadow:0 6px 24px rgba(0,0,0,.08);text-align:center;">
        <h2 style="margin:0 0 8px;font-size:17px;color:var(--text-main,#1a241d);">${__('WhatsApp Web')}</h2>
        <p style="margin:0 0 20px;font-size:13.5px;line-height:1.7;color:var(--text-muted,#6b7c71);">${__('Everything — chats, files and replies — happens in WhatsApp Web itself. This screen only opens it.')}</p>
        <button class="btn-primary" style="font-size:15px;padding:12px 26px;border-radius:9px;" onclick="waOpenHome()">${__('Open WhatsApp Web')}</button>

        <div style="margin-top:28px;padding-top:22px;border-top:1px solid var(--border-color,#e2e8e4);text-align:start;">
          <div style="font-size:13px;font-weight:700;color:var(--text-main,#1a241d);margin-bottom:10px;">${__('Open a specific chat')}</div>
          <input id="wa-launch-phone" type="tel" dir="auto" placeholder="${__('Client phone number')}"
            style="width:100%;box-sizing:border-box;padding:10px 12px;margin-bottom:10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:14px;outline:none;">
          <textarea id="wa-launch-msg" dir="auto" rows="3" placeholder="${__('Prefilled message (optional)')}"
            style="width:100%;box-sizing:border-box;padding:10px 12px;margin-bottom:12px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:14px;outline:none;resize:vertical;font-family:inherit;"></textarea>
          <button onclick="waOpenChat()" style="width:100%;padding:11px;border:none;border-radius:8px;background:#25D366;color:#fff;font-size:14px;font-weight:700;cursor:pointer;">${__('Open chat')}</button>
        </div>
      </div>
    </div>`;
  waBizReload();
  waLocalLoad().then(_waLocalPaint);
  waLocalStream();
}
