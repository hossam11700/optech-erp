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
let _waStreamTimer = null;
let _waStreamRetry = 0;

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
  const inbox = s === 'connected'
    ? _waInboxHtml()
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
    ${inbox}`;
}

async function waLocalLoad() {
  const st = await _waLocal('/status');
  if (st && st.ok) {
    Object.assign(_waLocalState, { state: st.state, message: st.message || '', qr: st.qr || '', since: st.since, reconnects: st.reconnects });
    // Already connected (session persisted) → the inbox has data to show.
    if (st.state === 'connected') await waInboxLoad();
  }
}

function _waLocalPaint() {
  const el = document.getElementById('wa-local-body');
  if (el) el.innerHTML = _waLocalBody();
  // A fresh inbox has fresh DOM: restore its saved pane width and wire
  // the grip immediately, not only after the first chat is opened.
  if (document.getElementById('wa-inbox-shell')) {
    _waInboxResizeInit();
    _waInboxVerticalInit();
    _waInboxWireMsgs();
    _waComposerMenusWire();
    _waMediaViewerWire();
    waComposerInput();
  }
}

function _waLocalEvent(ev, data) {
  if (ev === 'state') {
    Object.assign(_waLocalState, { state: data.state, message: data.message || '', qr: data.qr || '' });
    if (data.state === 'connected' && !_waLocalState.wasConnected) _waLocalState.wasConnected = true;
    _waLocalPaint();
    if (data.state === 'connected') {
      toast(__('WhatsApp connected locally.'), 'success');
      waInboxLoad();
    }
    if (data.state === 'stopped' && _waLocalState.wasConnected) { _waLocalState.wasConnected = false; toast(__('Local engine disconnected.'), 'info'); }
  } else if (ev === 'chat') {
    _waInboxEvent(data);
  } else if (ev === 'message' || ev === 'status') {
    waBizReload();
  }
}

// One SSE connection (auth header → fetch + reader, not EventSource).
// The server pushes state/message/status events — the UI never polls.
// When the stream dies (server restart, network blip) it re-opens itself
// with a capped backoff: an inbox that silently stops updating looks
// exactly like a broken one.
async function waLocalStream() {
  if (_waLocalStreamOpen) return;
  if (_waStreamTimer) { clearTimeout(_waStreamTimer); _waStreamTimer = null; }
  const token = DbClient.getToken();
  if (!token) return; // signed out — nothing to stream
  _waLocalStreamOpen = true;
  const openedAt = Date.now();
  let retryable = true;
  try {
    const r = await fetch('/api/wa-local' + '/stream', { headers: { 'x-auth-token': token } });
    // A rejected token would fail forever — never spin on it.
    if (r.status === 401 || r.status === 403) { retryable = false; throw new Error('stream ' + r.status); }
    if (!r.ok || !r.body) throw new Error('stream ' + r.status);
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('text/event-stream')) throw new Error('not an event stream');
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
  } catch (_) { /* stream dropped — reconnect below */ }
  _waLocalStreamOpen = false;
  if (!retryable) return;
  // A long-lived stream that drops starts over at the short delay; a
  // server that keeps refusing backs off up to 30s.
  if (Date.now() - openedAt > 5000) _waStreamRetry = 0;
  const delay = Math.min(1000 * Math.pow(2, _waStreamRetry), 30000);
  _waStreamRetry += 1;
  _waStreamTimer = setTimeout(() => { _waStreamTimer = null; waLocalStream(); }, delay);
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

// ── Inbox: every chat with name + picture, open and talk ─────────
// State only; all painting goes through the small _waInboxPaint* helpers
// so a new message never rebuilds the composer under the user's fingers.
const _waInbox = { chats: [], jid: '', name: '', phone: '', avatar: '', msgs: [], reply: null, filter: 'all', labelFilter: '' };

function _waInboxFind(jid) {
  return _waInbox.chats.find((c) => c.jid === jid);
}

function _waInboxTime(ts) {
  const n = Number(ts) || 0;
  if (!n) return '';
  const d = new Date(n > 1e12 ? n : n * 1000);
  if (isNaN(d.getTime())) return '';
  const pad = (x) => String(x).padStart(2, '0');
  const hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
  const now = new Date();
  // Today shows the time; older messages show the date AND the time —
  // the user asked to always see when a message was actually sent.
  return d.toDateString() === now.toDateString() ? hm : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + hm;
}

// Avatar as an <img> when we have the data URL, else an initials circle.
function _waInboxAvatar(name, avatar, size) {
  const s = size || 36;
  if (avatar) {
    return `<img src="${esc(avatar)}" alt="" style="width:${s}px;height:${s}px;border-radius:50%;object-fit:cover;flex:0 0 ${s}px;background:var(--bg-gray,#eef2ef);">`;
  }
  const initial = esc(String(name || '?').trim().charAt(0) || '?');
  return `<div style="width:${s}px;height:${s}px;border-radius:50%;background:#075E54;color:#fff;display:flex;align-items:center;justify-content:center;font-size:${Math.round(s * 0.42)}px;font-weight:700;flex:0 0 ${s}px;">${initial}</div>`;
}

function _waInboxRow(c) {
  const active = c.jid === _waInbox.jid;
  // A chat WhatsApp still keys by an internal serial shows its real
  // number instead — a serial is not something to read.
  const label = c.name || (c.phone ? '+' + c.phone : __('Unknown contact'));
  const sub = c.preview || (c.phone ? '+' + c.phone : (c.source === 'contacts' ? '+' + String(c.jid || '').split('@')[0] : ''));
  // One filing system, not two: chips filed on the chat plus labels on
  // the matching CRM customer. The union means a label added in
  // Customers is visible here without opening Contact info first.
  const chatLabels = Array.isArray(c.labels) ? c.labels : [];
  const labels = [...new Set([...chatLabels, ..._waCustomerLabels(c.phone)])];
  // Row colours live in style.css (.wa-row): the selected row's light
  // background made the name invisible in dark mode, same bug as the
  // sent bubble (seen in the live screenshot, 2026-12-12).
  return `<div data-jid="${esc(c.jid)}" onclick="waInboxOpen(this.dataset.jid)" class="wa-row${active ? ' sel' : ''}">
    ${_waInboxAvatar(label, c.avatar, 48)}
    <div style="flex:1;min-width:0;text-align:start;">
      <div class="wa-row-top">
        <span class="wa-row-name">${esc(label)}</span>
        <span class="wa-row-meta">
          <button class="wa-pin-btn${c.pinned ? ' on' : ''}" onclick="waTogglePin('${esc(c.jid)}', event)" title="${c.pinned ? __('Unpin chat') : __('Pin chat')}" aria-label="${c.pinned ? __('Unpin chat') : __('Pin chat')}">${icon('pin')}</button>
          <span class="wa-row-time">${esc(_waInboxTime(c.ts))}</span>
        </span>
      </div>
      <div class="wa-row-sub">${esc(sub)}</div>
      ${labels.length ? `<div class="wa-row-labels">${labels.slice(0, 3).map(_waLabelChip).join('')}${labels.length > 3 ? `<span class="cust-label">+${labels.length - 3}</span>` : ''}</div>` : ''}
    </div>
    ${c.unread ? `<span title="${__('Unread messages')}" style="min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:#25D366;color:#fff;font-size:10.5px;font-weight:700;display:flex;align-items:center;justify-content:center;flex:0 0 auto;">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
    ${c.isGroup ? `<span style="font-size:10px;font-weight:700;background:#e8f0fe;color:#1a4fa0;padding:2px 6px;border-radius:999px;flex:0 0 auto;">${__('Group')}</span>` : ''}
  </div>`;
}

function _waInboxMatchesFilter(c) {
  const filter = _waInbox.filter || 'all';
  if (filter === 'unread') return Number(c.unread) > 0;
  if (filter === 'favorites') return !!c.pinned;
  if (filter === 'groups') return !!c.isGroup;
  if (filter === 'labels') {
    const labels = [...new Set([...(Array.isArray(c.labels) ? c.labels : []), ..._waCustomerLabels(c.phone)])];
    return labels.length > 0 && (!_waInbox.labelFilter || labels.includes(_waInbox.labelFilter));
  }
  return true;
}

function _waInboxLabelVocab() {
  const all = _waInbox.chats.flatMap((c) => [
    ...(Array.isArray(c.labels) ? c.labels : []),
    ..._waCustomerLabels(c.phone)
  ]);
  return [...new Set(all.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}

function waInboxFilter(filter, label) {
  _waInbox.filter = ['all', 'unread', 'favorites', 'groups', 'labels'].includes(filter) ? filter : 'all';
  _waInbox.labelFilter = _waInbox.filter === 'labels' ? String(label || '') : '';
  _waInboxPaintList();
}

function waInboxNewFocus() {
  const row = document.getElementById('wa-inbox-new-row');
  const input = document.getElementById('wa-inbox-new');
  if (!row) return;
  const show = row.style.display === 'none';
  row.style.display = show ? 'flex' : 'none';
  if (show && input) input.focus();
}

function _waInboxFilterBar() {
  const filters = [['all', 'All'], ['unread', 'Unread'], ['favorites', 'Favorites'], ['groups', 'Groups'], ['labels', 'Labels']];
  const buttons = filters.map(([id, text]) => `<button class="wa-filter-chip${_waInbox.filter === id ? ' on' : ''}" data-filter="${id}" aria-pressed="${_waInbox.filter === id}" onclick="waInboxFilter('${id}')">${__(text)}</button>`).join('');
  const labels = _waInbox.filter === 'labels'
    ? `<div class="wa-label-filters">${_waInboxLabelVocab().map((l) => `<button class="wa-filter-chip wa-label-chip${_waInbox.labelFilter === l ? ' on' : ''}" data-label="${esc(l)}" onclick="waInboxFilter('labels', this.dataset.label)">${esc(l)}</button>`).join('')}</div>`
    : '';
  return buttons + labels;
}

function _waInboxPaintFilters() {
  const el = document.getElementById('wa-inbox-filters');
  if (el) el.innerHTML = _waInboxFilterBar();
}

function _waInboxListRows() {
  const rows = _waInbox.chats.filter(_waInboxMatchesFilter);
  if (!rows.length) {
    const empty = _waInbox.chats.length ? __('No chats match this filter') : __('No chats yet');
    return `<p class="wa-list-empty">${esc(empty)}</p>`;
  }
  return rows.map(_waInboxRow).join('');
}

function _waInboxMsgHtml(m) {
  const mine = !!m.fromMe;
  const media = m.media;
  const when = esc(_waInboxTime(m.ts));
  const read = m.status === 'read';
  const tick = mine ? (m.status === 'delivered' || read ? '✓✓' : '✓') : '';
  // A tile whose bytes have not arrived yet carries the message id so
  // the paint can pull it and patch this exact element in place.
  const pend = media && !media.url ? ' data-wa-media="' + esc(m.id) + '"' : '';
  const isPdf = media && media.kind === 'document'
    && (media.mime === 'application/pdf' || /\.pdf$/i.test(String(media.name || '')));
  let inner;
  if (media && (media.kind === 'image' || media.kind === 'sticker')) {
    inner = `<img class="wa-media-img${media.url ? ' wa-media-clickable' : ' wa-media-pending'}"${media.url ? ` src="${esc(media.url)}" data-act="view-media" data-kind="image" data-url="${esc(media.url)}" data-name="${esc(media.name || '')}"` : ''}${pend} alt="">`;
  } else if (media && media.kind === 'video') {
    inner = `<video class="wa-media-video" controls${media.url ? ` src="${esc(media.url)}"` : ''}${pend}></video>`;
  } else if (media && media.kind === 'audio') {
    inner = `<audio class="wa-media-audio" controls${media.url ? ` src="${esc(media.url)}"` : ''}${pend}></audio>`;
  } else if (media && media.kind === 'document') {
    inner = `<a class="wa-media-doc" target="_blank" rel="noopener"${media.url ? ` href="${esc(media.url)}"` : ''}${isPdf && media.url ? ` data-act="view-media" data-kind="pdf" data-url="${esc(media.url)}" data-name="${esc(media.name || __('Document'))}"` : ''}${pend}>📄 ${esc(media.name || __('Document'))}</a>`;
  } else {
    inner = esc(String(m.text || m.label || ''));
  }
  // A caption rides under its media the way WhatsApp shows it (a
  // document already shows its file name — no repeat of the text).
  const caption = media && m.text && media.kind !== 'document'
    ? `<div class="wa-media-caption">${esc(m.text)}</div>` : '';
  // A reply quotes the original above the content — one truncated
  // line with the green bar, click to jump to it.
  const quote = m.replyTo && m.replyTo.id
    ? `<div class="wa-quote" data-act="jump" data-jump="${esc(m.replyTo.id)}" title="${__('Jump to quoted message')}"><div class="wa-quote-bar"></div><div class="wa-quote-text">${esc(m.replyTo.text || __('Message'))}</div></div>` : '';
  // Reaction chips hang under the bubble: other people's first, ours
  // highlighted (the echo tells us the sender is us — nothing else
  // marks it).
  const myR = m.myReaction || '';
  const rmap = m.reactions || {};
  const otherChips = Object.keys(rmap).filter((e) => e !== myR).map((e) =>
    `<button data-act="react" title="${__('React')}">${esc(e)}${rmap[e] > 1 ? rmap[e] : ''}</button>`).join('');
  const reactions = (myR || otherChips)
    ? `<div class="wa-reactions">${myR ? `<button class="wa-mine" data-act="react" title="${__('React')}">${esc(myR)}</button>` : ''}${otherChips}</div>` : '';
  // Colours live in style.css (.wa-bubble / .wa-msg.mine): inline
  // theme colours turned near-white in dark mode and sat on the
  // always-light sent bubble — unreadable (user report, 2026-12-12).
  // ONE line, no whitespace inside the bubble: .wa-bubble keeps
  // white-space: pre-wrap (real newlines in a message must render),
  // so the template's own indentation would become visible line
  // boxes — a voice note rendered 215px tall instead of 81, and text
  // bubbles sat with a phantom gap above the timestamp (found live).
  // Reply/Forward/React live in one hover menu (WhatsApp Web's model).
  return `<div class="wa-msg${mine ? ' mine' : ' other'}" data-mid="${esc(m.id || '')}"><div class="wa-bubble">${quote}${inner}${caption}<div class="wa-bubble-meta">${when}${tick ? `<span class="wa-tick${read ? ' wa-tick-read' : ''}">${tick}</span>` : ''}</div></div><button class="wa-msg-more" data-act="menu" aria-label="${__('Message actions')}" aria-haspopup="menu">${icon('dots')}</button><div class="wa-msg-menu" data-menu><button data-act="reply">${icon('reply')}<span>${__('Reply')}</span></button><button data-act="forward">${icon('forward')}<span>${__('Forward')}</span></button><button data-act="react">${icon('smile')}<span>${__('React')}</span></button></div>${reactions}</div>`;
}

function _waInboxMsgs() {
  if (!_waInbox.msgs.length) {
    return `<p style="margin:24px 0;font-size:13px;color:var(--text-muted,#6b7c71);text-align:center;">${__('No messages in this chat yet')}</p>`;
  }
  return _waInbox.msgs.map(_waInboxMsgHtml).join('');
}

function _waInboxHead() {
  const row = _waInboxFind(_waInbox.jid) || {};
  // A LID serial is never shown — fall back to the number, else a label.
  const isPn = /@s\.whatsapp\.net$/.test(_waInbox.jid);
  const sub = _waInbox.phone || row.phone || (isPn ? _waInbox.jid.split('@')[0] : '');
  const name = _waInbox.name || row.name || (sub ? '+' + sub : __('Unknown contact'));
  const avatar = _waInbox.avatar || row.avatar || '';
  return `${_waInboxAvatar(name, avatar, 36)}
    <div onclick="waProfileOpen()" title="${__('Contact info')}" style="flex:1;min-width:0;text-align:start;cursor:pointer;">
      <div style="font-size:14px;font-weight:700;color:var(--text-main,#1a241d);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(name)}</div>
      <div style="font-size:11.5px;color:var(--text-muted,#6b7c71);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(sub)}</div>
    </div>
    <button onclick="waProfileOpen()" title="${__('Contact info')}" aria-label="${__('Contact info')}"
      style="padding:6px 8px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);cursor:pointer;flex:0 0 auto;">${icon('info')}</button>`;
}

function _waInboxThread() {
  if (!_waInbox.jid) {
    return `<div style="min-height:120px;display:flex;align-items:center;justify-content:center;font-size:13.5px;color:var(--text-muted,#6b7c71);text-align:center;padding:12px;">${__('Open a chat with any number')}</div>`;
  }
  return `<div id="wa-inbox-head" style="display:flex;gap:9px;align-items:center;">${_waInboxHead()}</div>
    <div id="wa-inbox-msgs">${_waInboxMsgs()}</div>
    <div id="wa-voice-rec" style="display:none;align-items:center;gap:10px;padding:8px 10px;margin-top:6px;border:1px solid #e5b4b4;background:rgba(220,60,60,.08);border-radius:9px;">
      <span class="wa-rec-dot"></span>
      <span style="font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);">${__('Recording')}</span>
      <span id="wa-voice-time" dir="ltr" style="font-size:12.5px;color:var(--text-muted,#6b7c71);">0:00</span>
      <span style="flex:1;"></span>
      <button id="wa-voice-stop" onclick="waVoiceStop()" title="${__('Send voice note')}"
        style="padding:6px 14px;border:none;border-radius:7px;background:#25D366;color:#fff;font-size:12.5px;font-weight:600;cursor:pointer;">${__('Send voice note')}</button>
      <button onclick="waVoiceCancel()" title="${__('Cancel')}"
        style="padding:6px 12px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:transparent;color:var(--text-main,#1a241d);font-size:12.5px;cursor:pointer;">${__('Cancel')}</button>
    </div>
    <div id="wa-ai-action" style="display:none;align-items:center;gap:10px;padding:8px 10px;margin-top:6px;border:1px solid #d9c8f5;background:rgba(124,58,237,.07);border-radius:9px;">
      <span style="font-size:12px;color:var(--text-main,#1a241d);flex:1;" id="wa-ai-action-text"></span>
      <button id="wa-ai-apply" onclick="waAiApply()" style="padding:6px 12px;border:none;border-radius:7px;background:#7c3aed;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">${__('Apply action')}</button>
      <button onclick="_waAiDismissAction()" style="padding:6px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:transparent;color:var(--text-main,#1a241d);font-size:12px;cursor:pointer;">${__('Dismiss')}</button>
    </div>
    <div id="wa-reply-bar">
      <div class="wa-quote" style="flex:1;min-width:0;cursor:default;">
        <div class="wa-quote-bar"></div>
        <div class="wa-quote-text" id="wa-reply-bar-text"></div>
      </div>
      <button onclick="waReplyCancel()" title="${__('Cancel')}" aria-label="${__('Cancel')}"
        style="border:none;background:transparent;color:var(--text-muted,#6b7c71);font-size:16px;cursor:pointer;padding:4px 6px;">✕</button>
    </div>
    <div id="wa-inbox-form">
      <div id="wa-qr-popup" class="wa-qr-popup" role="listbox" aria-label="${__('Quick replies')}"></div>
      <button id="wa-attach-menu-btn" class="wa-composer-icon" onclick="waAttachMenuToggle()" title="${__('Attach files')}" aria-label="${__('Attach files')}">${icon('plus')}</button>
      <div id="wa-attach-menu" class="wa-attach-menu">
        <button onclick="waAttachPick('media')">${icon('image')}<span>${__('Photos and videos')}</span></button>
        <button onclick="waAttachPick('file')">${icon('file')}<span>${__('File')}</span></button>
        <button onclick="waAttachPick('product')">${icon('package')}<span>${__('Product')}</span></button>
      </div>
      <input id="wa-attach-input" type="file" multiple style="display:none" onchange="waAttachSend(this)">
      <input id="wa-inbox-text" type="text" dir="auto" autocomplete="off" placeholder="${__('Type a message')}"
        onkeydown="waComposerKey(event)" oninput="waComposerInput()">
      <button id="wa-emoji-btn" class="wa-composer-icon" onclick="waComposerEmojiToggle()" title="${__('Choose emoji')}" aria-label="${__('Choose emoji')}">${icon('smile')}</button>
      <div id="wa-emoji-panel" class="wa-emoji-panel"></div>
      <button id="wa-voice-btn" class="wa-composer-icon" onclick="waVoiceToggle()" title="${__('Record voice note')}" aria-label="${__('Record voice note')}">${icon('mic')}</button>
      <button id="wa-ai-suggest-btn" class="wa-composer-icon wa-ai-btn" onclick="waAiSuggest()" title="${__('Suggest reply')}" aria-label="${__('Suggest reply')}">${icon('sparkles')}</button>
      <button id="wa-send-btn" onclick="waInboxSend()" title="${__('Send')}" aria-label="${__('Send')}"
        style="display:none;width:42px;height:42px;border:none;border-radius:50%;background:#25D366;color:#fff;cursor:pointer;align-items:center;justify-content:center;flex:0 0 auto;box-shadow:0 1px 3px rgba(0,0,0,.2);">${icon('send')}</button>
    </div>`;
}

function _waInboxHtml() {
  // ids only — every dimension lives in style.css (#wa-inbox-*): the
  // old fixed 250px/370px/330px caps and the 720px page column made
  // the module tiny on large screens (user report, 2026-12-12).
  return `<div id="wa-inbox-shell"${_waInbox.jid ? '' : ' class="wa-shell-empty"'}>
    <div id="wa-inbox-pane">
      <div class="wa-chats-head">
        <div class="wa-chats-title">${__('Chats')}</div>
        <button id="wa-inbox-new-toggle" class="wa-circle-action" onclick="waInboxNewFocus()" title="${__('New chat')}" aria-label="${__('New chat')}">${icon('plus')}</button>
      </div>
      <div class="wa-inbox-search-wrap">
        <input id="wa-inbox-search" type="search" dir="auto" autocomplete="off" placeholder="${__('Search chats and messages')}" oninput="waSearchInput(this.value)">
        <div id="wa-search-results" class="wa-search-results" style="display:none;"></div>
      </div>
      <div id="wa-inbox-filters" class="wa-inbox-filters">${_waInboxFilterBar()}</div>
      <div id="wa-inbox-new-row" style="display:none;gap:7px;margin:0 12px 10px;">
        <input id="wa-inbox-new" type="tel" dir="ltr" autocomplete="off" placeholder="${__('Phone number')}"
          onkeydown="if(event.key==='Enter'){waInboxNew();}">
        <button class="btn-primary" onclick="waInboxNew()" title="${__('New chat')}"
          style="padding:8px 12px;border-radius:8px;font-size:13px;cursor:pointer;white-space:nowrap;">${__('New chat')}</button>
      </div>
      <div id="wa-inbox-list">${_waInboxListRows()}</div>
    </div>
    <div id="wa-inbox-resizer" title="${__('Drag to resize')}" role="separator" aria-orientation="vertical"></div>
    <div id="wa-inbox-thread">
      ${_waInboxThread()}
    </div>
  </div>
  <div id="wa-profile-backdrop" class="wa-profile-backdrop" style="display:none;" onclick="waProfileClose()"></div>
  <aside id="wa-profile" class="wa-profile" style="display:none;" aria-label="${__('Contact info')}"></aside>`;
}

function _waInboxPaintList() {
  const el = document.getElementById('wa-inbox-list');
  if (el) el.innerHTML = _waInboxListRows();
  _waInboxPaintFilters();
}

function _waInboxPaintMsgs() {
  const el = document.getElementById('wa-inbox-msgs');
  if (!el) return;
  el.innerHTML = _waInboxMsgs();
  el.scrollTop = el.scrollHeight;
  // Every tile still waiting for its bytes gets pulled — once each:
  // the Set keeps a repaint (or a failed attempt) from asking again.
  el.querySelectorAll('[data-wa-media]').forEach((x) => {
    const id = x.getAttribute('data-wa-media');
    if (id && !_waMediaAsked.has(id)) { _waMediaAsked.add(id); _waMediaFetch(_waInbox.jid, id); }
  });
}

function _waInboxPaintHead() {
  const el = document.getElementById('wa-inbox-head');
  if (el) el.innerHTML = _waInboxHead();
}

// Rebuild head + messages + composer — only used when the open chat
// changes, so the composer is recreated on purpose there.
function _waInboxPaintThread() {
  const el = document.getElementById('wa-inbox-thread');
  if (el) el.innerHTML = _waInboxThread();
  const msgs = document.getElementById('wa-inbox-msgs');
  if (msgs) msgs.scrollTop = msgs.scrollHeight;
  _waInboxWireMsgs();
  _waInboxResizeInit();
  _waInboxVerticalInit();
  _waComposerMenusWire();
  _waMediaViewerWire();
  waComposerInput();
}

// ── Mouse resize between the list and the thread ────────────────────
// The grip sets the pane's flex-basis in px while dragged and the
// width persists per browser (user: "اعمل ريزايز بالماوس اوسعها او
// اضيقها"). Saved widths come back on every open.
function _waInboxResizeInit() {
  const pane = document.getElementById('wa-inbox-pane');
  const grip = document.getElementById('wa-inbox-resizer');
  if (pane && !pane.dataset.restored) {
    pane.dataset.restored = '1';
    let saved = 0;
    try { saved = parseInt(localStorage.getItem('waPaneW') || '0', 10); } catch (_) { saved = 0; }
    if (saved >= 200) pane.style.flex = '0 0 ' + saved + 'px';
  }
  if (!grip || grip.dataset.wired) return;
  grip.dataset.wired = '1';
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const shell = document.getElementById('wa-inbox-shell');
    const paneEl = document.getElementById('wa-inbox-pane');
    if (!shell || !paneEl) return;
    const rect = shell.getBoundingClientRect();
    grip.classList.add('wa-dragging');
    document.body.classList.add('wa-resizing');
    const move = (ev) => {
      // Min 200 keeps the list usable; max keeps the thread's 320px
      // floor (200 + 7 grip + 320 thread = 527; there is no shell gap).
      const min = 200;
      const max = Math.max(min, Math.round(rect.width) - 327);
      const w = Math.min(Math.max(Math.round(ev.clientX - rect.left), min), max);
      paneEl.style.flex = '0 0 ' + w + 'px';
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      grip.classList.remove('wa-dragging');
      document.body.classList.remove('wa-resizing');
      try { localStorage.setItem('waPaneW', String(Math.round(paneEl.getBoundingClientRect().width))); } catch (_) { /* private mode */ }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
}

// ── Vertical resize for the whole conversation workspace ────────────
// The bottom grip changes height only; the inner horizontal resizer and
// the empty-shell collapse keep their independent behavior.
function _waInboxVerticalInit() {
  const grip = document.getElementById('wa-inbox-vertical-resizer');
  const shell = document.getElementById('wa-inbox-shell');
  if (!grip || !shell) return;
  let saved = 0;
  try { saved = parseInt(localStorage.getItem('waInboxH') || '0', 10); } catch (_) { saved = 0; }
  if (saved >= 340 && !shell.classList.contains('wa-shell-empty')) shell.style.height = saved + 'px';
  if (grip.dataset.wired) return;
  grip.dataset.wired = '1';
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    // _waLocalPaint replaces the shell: never drag a stale element from
    // the initial render (its rect becomes 0×0 and the height collapses).
    const shell = document.getElementById('wa-inbox-shell');
    if (!shell) return;
    const startY = e.clientY;
    const startH = shell.getBoundingClientRect().height;
    const top = shell.getBoundingClientRect().top;
    grip.classList.add('wa-dragging');
    const move = (ev) => {
      const max = Math.max(340, window.innerHeight - top - 24);
      const h = Math.min(Math.max(startH + ev.clientY - startY, 340), max);
      shell.style.height = h + 'px';
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      grip.classList.remove('wa-dragging');
      try { localStorage.setItem('waInboxH', String(Math.round(shell.getBoundingClientRect().height))); } catch (_) { /* private mode */ }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
}

async function waInboxLoad() {
  const r = await _waLocal('/chats');
  if (r && r.ok) {
    _waInbox.chats = r.chats || [];
    _waInboxPaintList();
    _waPaintUnreadBadge();
    // If the list arrived after the section opened, the conversation
    // that is already on screen still counts as read — clear it now.
    _waInboxResyncOpen();
  }
}

async function waInboxOpen(jid, name) {
  if (!jid) return;
  const row = _waInboxFind(jid);
  _waInbox.jid = jid;
  // The shell was first rendered empty and collapsed. Opening a real
  // conversation expands it to the desktop viewport height.
  const shell = document.getElementById('wa-inbox-shell');
  if (shell) shell.classList.remove('wa-shell-empty');
  const verticalGrip = document.getElementById('wa-inbox-vertical-resizer');
  if (verticalGrip) verticalGrip.style.display = 'flex';
  // A phone string is not a name: a contact WhatsApp never resolved
  // comes back as its own number (as a list row, or pushed by the
  // stream after our own send). A real contact name still wins, but
  // the caller's name — the CRM's for the person it opened this chat
  // for — beats the number.
  const rowName = row && row.name && !/^\+?\d[\d\s().-]*$/.test(String(row.name).trim()) ? row.name : '';
  _waInbox.name = rowName || name || '';
  _waInbox.phone = (row && row.phone) || '';
  _waInbox.avatar = (row && row.avatar) || '';
  _waInbox.msgs = [];
  // A reply never survives a chat switch — its id belongs to the
  // previous thread (the bar is rebuilt hidden with the composer).
  _waInbox.reply = null;
  _waInboxPaintThread();
  // Opening a conversation is reading it.
  if (row && row.unread) { row.unread = 0; _waPaintUnreadBadge(); _waInboxMarkRead(jid); }
  _waInboxPaintList();
  const r = await _waLocal('/thread' + '?' + 'jid=' + encodeURIComponent(jid));
  // The user may have switched chats while the thread was loading.
  if (r && r.ok && _waInbox.jid === jid) {
    _waInbox.msgs = r.messages || [];
    if (r.chat) {
      // The name already on screen — a real contact, or the CRM's for
      // someone we have never seen — beats the server's fallback: for
      // an unknown number resolveName hands back the phone string.
      _waInbox.name = _waInbox.name || r.chat.name || '';
      _waInbox.phone = r.chat.phone || _waInbox.phone;
      _waInbox.avatar = r.chat.avatar || _waInbox.avatar;
    }
    _waInboxPaintThread();
  }
  const input = document.getElementById('wa-inbox-text');
  if (input) input.focus();
}

// Start a chat with any number: 01… → 201… (same rule as the launcher).
function waInboxNew() {
  const el = document.getElementById('wa-inbox-new');
  const num = String((el && el.value) || '').replace(/[^0-9]/g, '');
  if (!num) { toast(__('Enter a phone number first'), 'warn'); return; }
  if (el) el.value = '';
  const intl = num.startsWith('01') ? '2' + num : num;
  waInboxOpen(intl + '@s.whatsapp.net');
}

async function waInboxSend() {
  const input = document.getElementById('wa-inbox-text');
  const text = String((input && input.value) || '').trim();
  if (!_waInbox.jid) { toast(__('Open a chat with any number'), 'warn'); return; }
  if (!text) { toast(__('Type a message'), 'warn'); return; }
  const body = { jid: _waInbox.jid, text };
  // A pending reply rides along as the quoted message id — the server
  // resolves the record itself, so only the id travels.
  if (_waInbox.reply && _waInbox.reply.id) body.replyTo = _waInbox.reply.id;
  const r = await _waLocalPost('/send', body);
  if (!r || !r.ok) { toast((r && r.error) || __('Error sending message'), 'error'); return; }
  if (input) input.value = '';
  waReplyCancel();
  waComposerInput();
  if (r.waMessageId) {
    // Optimistic bubble keyed by the server's message id — the SSE `chat`
    // event carries the same id, so it de-dupes instead of doubling.
    if (!_waInbox.msgs.some((m) => m.id === r.waMessageId)) {
      const opt = { id: r.waMessageId, fromMe: true, text, ts: Math.floor(Date.now() / 1000), status: 'sent' };
      if (body.replyTo) {
        const q = _waInbox.msgs.find((m) => m.id === body.replyTo);
        opt.replyTo = { id: body.replyTo, text: (q && (q.text || q.label)) || '' };
      }
      _waInbox.msgs.push(opt);
      _waInboxPaintMsgs();
    }
  } else {
    const t = await _waLocal('/thread' + '?' + 'jid=' + encodeURIComponent(_waInbox.jid));
    if (t && t.ok && _waInbox.jid) { _waInbox.msgs = t.messages || []; _waInboxPaintMsgs(); }
  }
  waInboxLoad();
  waBizReload();
}

// ── Composer: the mic/send swap WhatsApp itself does ────────────────
// Empty composer → mic (record a voice note); anything typed → the
// round green send button. The word "Send" is gone (user request).
function waComposerInput() {
  const input = document.getElementById('wa-inbox-text');
  const has = !!(input && String(input.value || '').trim());
  const send = document.getElementById('wa-send-btn');
  const mic = document.getElementById('wa-voice-btn');
  if (send) send.style.display = has ? 'flex' : 'none';
  if (mic) mic.style.display = has ? 'none' : 'flex';
  _waQrDetect();
}

// ── Composer menus: attachments and emoji, never an automatic send ───
const _WA_COMPOSER_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '✅', '🎉', '😍', '💪', '👌', '🤝', '📦', '⏰'];

function _waComposerMenusClose() {
  const attach = document.getElementById('wa-attach-menu');
  const emoji = document.getElementById('wa-emoji-panel');
  if (attach) attach.classList.remove('wa-on');
  if (emoji) emoji.classList.remove('wa-on');
}

function waAttachMenuToggle() {
  const menu = document.getElementById('wa-attach-menu');
  const emoji = document.getElementById('wa-emoji-panel');
  if (emoji) emoji.classList.remove('wa-on');
  if (menu) menu.classList.toggle('wa-on');
}

function waAttachPick(kind) {
  _waComposerMenusClose();
  if (kind === 'product') { waShareOpen(); return; }
  const input = document.getElementById('wa-attach-input');
  if (!input) return;
  input.accept = kind === 'media' ? 'image/*,video/*' : '';
  input.click();
}

function waComposerEmojiToggle() {
  const panel = document.getElementById('wa-emoji-panel');
  const attach = document.getElementById('wa-attach-menu');
  if (attach) attach.classList.remove('wa-on');
  if (!panel) return;
  panel.innerHTML = _WA_COMPOSER_EMOJI.map((e) => `<button type="button" onclick="waComposerEmojiPick('${e}')">${e}</button>`).join('');
  panel.classList.toggle('wa-on');
}

function waComposerEmojiPick(emoji) {
  const input = document.getElementById('wa-inbox-text');
  if (!input) return;
  const start = Number.isInteger(input.selectionStart) ? input.selectionStart : input.value.length;
  const end = Number.isInteger(input.selectionEnd) ? input.selectionEnd : input.value.length;
  input.setRangeText(emoji, start, end, 'end');
  _waComposerMenusClose();
  input.focus();
  waComposerInput();
}

function _waComposerMenusWire() {
  if (document.body.dataset.waComposerMenusWired) return;
  document.body.dataset.waComposerMenusWired = '1';
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#wa-attach-menu, #wa-attach-menu-btn, #wa-emoji-panel, #wa-emoji-btn')) _waComposerMenusClose();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') _waComposerMenusClose(); });
}

// ── Quick replies: typing "/" opens a picker above the composer ─────
async function waQrLoad() {
  const r = await DbClient.fetch('/api/wa-quick-replies');
  if (!r || !r.ok) { _waQr.list = []; }
  else _waQr.list = Array.isArray(r.replies) ? r.replies : [];
  if (_waQr.open) waQrRender();
  if (typeof waQrRenderPanel === 'function') waQrRenderPanel();
}

function _waQrMatches() {
  const q = String(_waQr.q || '').toLowerCase();
  const rows = _waQr.list.filter((r) => r && r.shortcut &&
    (!q || String(r.shortcut).toLowerCase().includes(q) || String(r.text || '').toLowerCase().includes(q)));
  return rows.slice(0, 50);
}

function waQrRender() {
  const pop = document.getElementById('wa-qr-popup');
  if (!pop) return;
  if (!_waQr.open) {
    pop.classList.remove('wa-on');
    pop.innerHTML = '';
    pop.removeAttribute('aria-activedescendant');
    return;
  }
  const rows = _waQrMatches();
  if (_waQr.idx >= rows.length) _waQr.idx = 0;
  pop.innerHTML = rows.length
    ? rows.map((r, i) => `<button type="button" role="option" id="wa-qr-opt-${i}" aria-selected="${i === _waQr.idx ? 'true' : 'false'}" class="wa-qr-row${i === _waQr.idx ? ' wa-sel' : ''}" onmousedown="event.preventDefault();waQrPick(${i})">
        <span class="wa-qr-chip">${esc(r.shortcut)}</span>
        <span class="wa-qr-text">${esc(String(r.text || '').split('\n')[0])}</span>
      </button>`).join('')
    : `<div class="wa-qr-empty">${__('No matching replies')}</div>`;
  pop.classList.add('wa-on');
  pop.setAttribute('aria-activedescendant', rows.length ? ('wa-qr-opt-' + _waQr.idx) : '');
}

function _waQrClose() {
  if (!_waQr.open) return;
  _waQr.open = false;
  _waQr.q = '';
  waQrRender();
}

function _waQrOpen(q, start, end) {
  _waQr.open = true;
  _waQr.q = q || '';
  _waQr.start = start;
  _waQr.end = end;
  _waQr.idx = 0;
  waQrRender();
}

// Detect a "/token" being typed at the caret; opens/closes the picker.
function _waQrDetect() {
  const input = document.getElementById('wa-inbox-text');
  if (!input) return false;
  const pos = Number.isInteger(input.selectionStart) ? input.selectionStart : String(input.value || '').length;
  const before = String(input.value || '').slice(0, pos);
  const m = before.match(/(^|\s)\/([^\s/]*)$/);
  if (!m) { _waQrClose(); return false; }
  _waQrOpen(m[2], pos - m[2].length - 1, pos);
  return true;
}

function waQrPick(i) {
  const rows = _waQrMatches();
  const r = rows[i];
  const input = document.getElementById('wa-inbox-text');
  if (!r || !input) return;
  const start = _waQr.start;
  const end = Number.isInteger(_waQr.end) ? _waQr.end : input.value.length;
  input.setRangeText(String(r.text || ''), start, end, 'end');
  _waQrClose();
  input.focus();
  waComposerInput();
}

function _waQrKey(e) {
  if (!_waQr.open) return false;
  const rows = _waQrMatches();
  if (e.key === 'ArrowDown') { if (rows.length) _waQr.idx = (_waQr.idx + 1) % rows.length; waQrRender(); e.preventDefault(); return true; }
  if (e.key === 'ArrowUp') { if (rows.length) _waQr.idx = (_waQr.idx - 1 + rows.length) % rows.length; waQrRender(); e.preventDefault(); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { if (rows.length) { waQrPick(_waQr.idx); e.preventDefault(); return true; } return false; }
  if (e.key === 'Escape') { _waQrClose(); e.preventDefault(); return true; }
  return false;
}

function waComposerKey(e) {
  if (_waQrKey(e)) return;
  if (e.key === 'Enter') { e.preventDefault(); waInboxSend(); }
}

function _waQrWire() {
  if (document.body.dataset.waQrWired) return;
  document.body.dataset.waQrWired = '1';
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#wa-qr-popup, #wa-inbox-text')) _waQrClose();
  });
}

// ── Quick replies management panel (inside the WhatsApp section) ─────
let _waQrPanelQ = '';
let _waQrEditing = null;

function _waQrPanelRows() {
  const q = String(_waQrPanelQ || '').toLowerCase();
  return _waQr.list.filter((r) => r && (!q ||
    String(r.shortcut || '').toLowerCase().includes(q) ||
    String(r.text || '').toLowerCase().includes(q) ||
    String(r.category || '').toLowerCase().includes(q)));
}

function waQrRenderPanel() {
  const search = document.getElementById('wa-qr-search');
  if (search) _waQrPanelQ = String(search.value || '');
  const count = document.getElementById('wa-qr-count');
  if (count) count.textContent = _waQr.list.length ? '(' + _waQr.list.length + ')' : '';
  const list = document.getElementById('wa-qr-list');
  if (!list) return;
  if (!_waQr.list.length) {
    list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:6px 0;">${__('No quick replies yet')}</div>`;
    return;
  }
  const rows = _waQrPanelRows();
  if (!rows.length) {
    list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:6px 0;">${__('No matching replies')}</div>`;
    return;
  }
  list.innerHTML = rows.map((r) => `<div class="wa-qr-list-row">
    <span class="wa-qr-chip">${esc(r.shortcut)}</span>
    <span class="wa-qr-text">${esc(String(r.text || '').slice(0, 160))}</span>
    ${r.category ? `<span style="font-size:11px;color:var(--text-muted,#6b7c71);flex:0 0 auto;">${esc(r.category)}</span>` : ''}
    <button class="wa-qr-icon-btn" onclick="waQrOpenEditor('${esc(r.id)}')" title="${__('Edit')}" aria-label="${__('Edit')}">${icon('pencil')}</button>
    <button class="wa-qr-icon-btn" onclick="waQrDelete('${esc(r.id)}')" title="${__('Delete')}" aria-label="${__('Delete')}">${icon('trash')}</button>
  </div>`).join('');
}

function waQrOpenEditor(id) {
  const row = id ? _waQr.list.find((r) => String(r.id) === String(id)) : null;
  _waQrEditing = row ? String(row.id) : null;
  if (typeof openModalShell !== 'function') return;
  openModalShell(`<div style="width:min(560px,96vw);background:var(--card-bg,#fff);border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);">
    <div style="display:flex;justify-content:space-between;align-items:center;padding:15px 18px;border-bottom:1px solid var(--border-color,#e2e8e4);">
      <h3 style="margin:0;font-size:15.5px;color:var(--text-main,#1a241d);">${row ? __('Edit reply') : __('Add reply')}</h3>
      <button onclick="closeModalShell()" aria-label="${__('Close')}" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text-muted,#6b7c71);">✕</button>
    </div>
    <div style="padding:16px 18px;">
      <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);margin-bottom:6px;">${__('Shortcut')}</label>
      <input id="wa-qr-f-shortcut" type="text" dir="ltr" autocomplete="off" placeholder="/order" value="${esc(row ? row.shortcut : '/')}"
        style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
      <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);margin:14px 0 6px;">${__('Reply text')}</label>
      <textarea id="wa-qr-f-text" rows="5" dir="auto" style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;resize:vertical;font-family:inherit;">${esc(row ? row.text : '')}</textarea>
      <label style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);margin:14px 0 6px;">${__('Category (optional)')}</label>
      <input id="wa-qr-f-cat" type="text" dir="auto" autocomplete="off" value="${esc(row ? (row.category || '') : '')}"
        style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;">
      <div id="wa-qr-f-err" style="font-size:12px;color:#c62828;margin-top:8px;min-height:16px;"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;padding:13px 18px;border-top:1px solid var(--border-color,#e2e8e4);">
      <button onclick="closeModalShell()" style="padding:9px 16px;border-radius:8px;border:1px solid var(--border-color,#e2e8e4);background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;cursor:pointer;">${__('Cancel')}</button>
      <button id="wa-qr-f-save" onclick="waQrSave()" style="padding:9px 18px;border-radius:8px;border:none;background:#25D366;color:#fff;font-size:13.5px;font-weight:600;cursor:pointer;">${__('Save')}</button>
    </div>
  </div>`);
}

async function waQrSave() {
  const sc = document.getElementById('wa-qr-f-shortcut');
  const tx = document.getElementById('wa-qr-f-text');
  const ct = document.getElementById('wa-qr-f-cat');
  const err = document.getElementById('wa-qr-f-err');
  const shortcut = sc ? String(sc.value || '').trim() : '';
  const text = tx ? String(tx.value || '').trim() : '';
  const category = ct ? String(ct.value || '').trim() : '';
  const showErr = (m) => { if (err) err.textContent = m; else toast(m, 'error'); };
  if (shortcut[0] !== '/') { showErr(__('Shortcut must start with /')); return; }
  if (!text) { showErr(__('Reply text is required')); return; }
  const dupe = _waQr.list.some((r) => String(r.id) !== String(_waQrEditing) &&
    String(r.shortcut || '').toLowerCase() === shortcut.toLowerCase());
  if (dupe) { showErr(__('Shortcut already exists')); return; }
  const path = _waQrEditing ? '/api/wa-quick-replies/' + encodeURIComponent(_waQrEditing) : '/api/wa-quick-replies';
  const r = await DbClient.fetch(path, {
    method: _waQrEditing ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shortcut, text, category })
  });
  if (!r || !r.ok) { showErr((r && r.error) || __('Could not save the reply')); return; }
  closeModalShell();
  toast(__('Reply saved'), 'success');
  waQrLoad();
}

async function waQrDelete(id) {
  if (!confirm(__('Delete this reply?'))) return;
  const r = await DbClient.fetch('/api/wa-quick-replies/' + encodeURIComponent(id), { method: 'DELETE' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not delete the reply'), 'error'); return; }
  toast(__('Reply deleted'), 'success');
  waQrLoad();
}

// ── Reply ───────────────────────────────────────────────────────────
// The chosen message parks in _waInbox.reply; the preview bar sits
// above the composer and waInboxSend() carries its id.
function waReplyTo(mid) {
  const m = _waInbox.msgs.find((x) => x.id === mid);
  if (!m) return;
  _waInbox.reply = { id: mid, text: m.text || m.label || __('Message') };
  _waMsgMenuClose();
  const bar = document.getElementById('wa-reply-bar');
  const txt = document.getElementById('wa-reply-bar-text');
  if (txt) txt.textContent = String(_waInbox.reply.text).slice(0, 160);
  if (bar) bar.classList.add('wa-on');
  const input = document.getElementById('wa-inbox-text');
  if (input) input.focus();
}

function waReplyCancel() {
  _waInbox.reply = null;
  const bar = document.getElementById('wa-reply-bar');
  if (bar) bar.classList.remove('wa-on');
}

// Jump to the quoted message (click the quote) and flash it.
function waJumpToQuote(mid) {
  const el = document.querySelector('#wa-inbox-msgs .wa-msg[data-mid="' + CSS.escape(String(mid || '')) + '"]');
  if (!el) { toast(__('Message not in this conversation'), 'warn'); return; }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('wa-msg-flash');
  setTimeout(() => el.classList.remove('wa-msg-flash'), 1200);
}

// ── The hover menu on every bubble: Reply / Forward / React ─────────
// One delegated listener on the message area — the markup is rebuilt
// on every repaint, so per-button handlers would not survive it.
function _waInboxWireMsgs() {
  const box = document.getElementById('wa-inbox-msgs');
  if (!box || box.dataset.wired) return;
  box.dataset.wired = '1';
  box.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const row = act.closest('.wa-msg');
    const mid = row && row.getAttribute('data-mid');
    const kind = act.getAttribute('data-act');
    if (kind === 'jump') { waJumpToQuote(act.getAttribute('data-jump')); return; }
    if (kind === 'view-media') {
      e.preventDefault();
      waMediaView(act.getAttribute('data-kind'), act.getAttribute('data-url'), act.getAttribute('data-name'));
      return;
    }
    if (!mid) return;
    if (kind === 'menu') { _waMsgMenuToggle(row); return; }
    _waMsgMenuClose();
    if (kind === 'reply') waReplyTo(mid);
    else if (kind === 'forward') waForwardOpen(mid);
    else if (kind === 'react') waReactToggle(mid, act);
  });
}

// ── Image / PDF preview inside the ERP ──────────────────────────────
// One modal for both types. URLs are the same signed media URLs used by
// the bubble; closing clears the frame so a PDF does not keep running.
function waMediaView(kind, url, name) {
  if (!url) return;
  let modal = document.getElementById('wa-media-viewer');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'wa-media-viewer';
    modal.className = 'wa-media-viewer';
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) waMediaViewClose(); });
  }
  const body = kind === 'pdf'
    ? `<iframe class="wa-media-pdf" src="${esc(url)}" title="${esc(name || __('Media preview'))}"></iframe>`
    : `<img class="wa-media-full" src="${esc(url)}" alt="${esc(name || __('Media preview'))}">`;
  modal.innerHTML = `<div class="wa-media-viewer-frame" role="dialog" aria-modal="true" aria-label="${__('Media preview')}">
    <button class="wa-media-viewer-close" onclick="waMediaViewClose()" aria-label="${__('Close preview')}">✕</button>${body}</div>`;
  modal.classList.add('wa-on');
}

function waMediaViewClose() {
  const modal = document.getElementById('wa-media-viewer');
  if (modal) { modal.classList.remove('wa-on'); modal.innerHTML = ''; }
}

function _waMediaViewerWire() {
  if (document.body.dataset.waMediaViewerWired) return;
  document.body.dataset.waMediaViewerWired = '1';
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') waMediaViewClose(); });
}

function _waMsgMenuToggle(row) {
  const open = row.querySelector('[data-menu].wa-on');
  _waMsgMenuClose();
  if (!open) { const menu = row.querySelector('[data-menu]'); if (menu) menu.classList.add('wa-on'); }
}
function _waMsgMenuClose() {
  document.querySelectorAll('#wa-inbox-msgs [data-menu].wa-on').forEach((m) => m.classList.remove('wa-on'));
}

// ── Forward: pick a destination chat, the server re-sends ───────────
const _waFwd = { mid: '' };

function waForwardOpen(mid) {
  if (!mid) return;
  _waFwd.mid = mid;
  _waMsgMenuClose();
  let modal = document.getElementById('wa-fwd-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'wa-fwd-modal';
    modal.className = 'wa-fwd-modal';
    modal.addEventListener('click', (e) => { if (e.target === modal) waForwardClose(); });
    document.body.appendChild(modal);
  }
  const rows = _waInbox.chats.filter((c) => c.jid !== _waInbox.jid);
  modal.innerHTML = `<div class="wa-fwd-card" role="dialog" aria-label="${__('Forward message')}">
    <div style="display:flex;align-items:center;justify-content:space-between;">
      <div style="font-size:14.5px;font-weight:700;color:var(--text-main,#1a241d);">${__('Forward message')}</div>
      <button onclick="waForwardClose()" aria-label="${__('Close')}" style="border:none;background:transparent;color:var(--text-main,#1a241d);font-size:17px;cursor:pointer;">✕</button>
    </div>
    <input id="wa-fwd-search" type="search" dir="auto" autocomplete="off" placeholder="${__('Search chats')}" oninput="waForwardFilter()"
      style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13px;outline:none;">
    <div class="wa-fwd-list" id="wa-fwd-list">${rows.map((c) => {
      const label = c.name || (c.phone ? '+' + c.phone : c.jid);
      return `<button class="wa-fwd-item" data-jid="${esc(c.jid)}" data-name="${esc(String(label).toLowerCase())}" onclick="waForwardPick('${esc(c.jid)}')">
        ${_waInboxAvatar(label, c.avatar, 34)}
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(label)}</span>
      </button>`;
    }).join('')}</div>
  </div>`;
  modal.classList.add('wa-on');
}

function waForwardFilter() {
  const q = String((document.getElementById('wa-fwd-search') || {}).value || '').trim().toLowerCase();
  document.querySelectorAll('#wa-fwd-list .wa-fwd-item').forEach((it) => {
    it.style.display = !q || String(it.getAttribute('data-name') || '').includes(q) ? '' : 'none';
  });
}

function waForwardClose() {
  const modal = document.getElementById('wa-fwd-modal');
  if (modal) modal.classList.remove('wa-on');
  _waFwd.mid = '';
}

async function waForwardPick(jid) {
  const mid = _waFwd.mid;
  const from = _waInbox.jid;
  if (!mid || !from) { waForwardClose(); return; }
  waForwardClose();
  const r = await _waLocalPost('/forward', { jid, from, mid });
  if (!r || !r.ok) { toast((r && r.error) || __('Error forwarding message'), 'error'); return; }
  toast(__('Forwarded'), 'success');
}

// ── Reactions: an emoji strip on any message ────────────────────────
const _waReact = { mid: '' };
const _WA_REACT_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏', '✅', '🎉', '😍', '💪', '👌', '🤝', '📦', '⏰', '❓', '👍🏽'];

function waReactToggle(mid, anchor) {
  if (!mid) return;
  let picker = document.getElementById('wa-react-picker');
  if (!picker) {
    picker = document.createElement('div');
    picker.id = 'wa-react-picker';
    picker.className = 'wa-react-picker';
    document.body.appendChild(picker);
    picker.innerHTML = _WA_REACT_EMOJI.map((e) => `<button onclick="waReactPick(this.textContent)" title="${__('React')}">${e}</button>`).join('')
      + `<button onclick="waReactPick('')" title="${__('Remove reaction')}" style="font-size:15px;">✕</button>`;
    document.addEventListener('click', (e) => {
      if (picker.classList.contains('wa-on') && !picker.contains(e.target) && !e.target.closest('[data-act="react"]')) {
        picker.classList.remove('wa-on');
      }
    });
  }
  if (_waReact.mid === mid && picker.classList.contains('wa-on')) { picker.classList.remove('wa-on'); _waReact.mid = ''; return; }
  _waReact.mid = mid;
  const box = (anchor && anchor.closest('.wa-msg')) || document.querySelector('.wa-msg[data-mid="' + CSS.escape(mid) + '"]');
  const r = box ? box.getBoundingClientRect() : null;
  picker.classList.add('wa-on');
  const pw = picker.offsetWidth || 300;
  let x = r ? Math.min(Math.max(8, r.left), window.innerWidth - pw - 8) : 100;
  let y = r && r.top > 140 ? r.top - 56 : (r ? r.bottom + 8 : 100);
  picker.style.left = x + 'px';
  picker.style.top = Math.min(y, window.innerHeight - 70) + 'px';
}

async function waReactPick(emoji) {
  const mid = _waReact.mid;
  const picker = document.getElementById('wa-react-picker');
  if (picker) picker.classList.remove('wa-on');
  _waReact.mid = '';
  if (!mid || !_waInbox.jid) return;
  const r = await _waLocalPost('/react', { jid: _waInbox.jid, id: mid, emoji: String(emoji || '') });
  if (!r || !r.ok) { toast((r && r.error) || __('Error reacting'), 'error'); return; }
  // The stream carries the same payload — patch locally so the chip
  // lands even before it arrives.
  const m = _waInbox.msgs.find((x) => x.id === mid);
  if (m) { m.reactions = r.reactions || {}; m.myReaction = r.myReaction || ''; _waInboxPaintMsgs(); }
}

// ── Voice notes: record in the composer, send as ogg/opus ──────────
// MediaRecorder gives webm/opus (Chrome) or mp4 (Safari); the server
// transcodes to ogg/opus (ffmpeg) and sends ptt:true, so the phone
// shows a real voice-note bubble. Cancel never uploads anything.
const _waVoice = { rec: null, chunks: [], stream: null, mime: 'audio/webm', startedAt: 0, timer: null, discard: false };

function _waVoiceUi(state) {
  const bar = document.getElementById('wa-voice-rec');
  if (bar) bar.style.display = state === 'recording' ? 'flex' : 'none';
  const btn = document.getElementById('wa-voice-btn');
  if (btn) {
    btn.style.background = state === 'recording' ? '#c62828' : '';
    btn.style.color = state === 'recording' ? '#fff' : '';
    btn.title = state === 'recording' ? __('Send voice note') : __('Record voice note');
  }
}

function _waVoiceTick() {
  const el = document.getElementById('wa-voice-time');
  if (el) {
    const s = Math.max(0, Math.floor((Date.now() - _waVoice.startedAt) / 1000));
    el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  // A self-scheduling UI clock, NOT polling: the module's invariant is
  // "no setInterval" (data arrives over SSE), and a recording timer has
  // no business being an interval anyway — it stops when recording does.
  if (_waVoice.rec && _waVoice.rec.state === 'recording') {
    _waVoice.timer = setTimeout(_waVoiceTick, 1000);
  }
}

function _waVoiceCleanup() {
  if (_waVoice.timer) { clearTimeout(_waVoice.timer); _waVoice.timer = null; }
  if (_waVoice.stream) { try { _waVoice.stream.getTracks().forEach((t) => t.stop()); } catch (_) {} _waVoice.stream = null; }
  _waVoice.rec = null;
  _waVoice.chunks = [];
}

async function waVoiceToggle() {
  if (_waVoice.rec && _waVoice.rec.state === 'recording') { waVoiceStop(); return; }
  if (!_waInbox.jid) { toast(__('Open a chat with any number'), 'warn'); return; }
  if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
    toast(__('Voice recording is not supported in this browser'), 'error'); return;
  }
  try {
    // Some embedded browsers never settle getUserMedia (they hang with
    // no prompt instead of denying) — race it with a timeout so the
    // user always gets a clear answer instead of a silent dead button.
    const stream = await Promise.race([
      navigator.mediaDevices.getUserMedia({ audio: true }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('mic-timeout')), 8000))
    ]);
    _waVoice.stream = stream;
    const mime = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
      .find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    _waVoice.rec = rec;
    _waVoice.chunks = [];
    _waVoice.mime = rec.mimeType || mime || 'audio/webm';
    _waVoice.discard = false;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) _waVoice.chunks.push(e.data); };
    rec.onstop = _waVoiceFinish;
    rec.start(250);
    _waVoice.startedAt = Date.now();
    _waVoiceUi('recording');
    _waVoiceTick();
  } catch (e) {
    toast(__('Microphone permission denied'), 'error');
    _waVoiceCleanup();
    _waVoiceUi('idle');
  }
}

function waVoiceStop() {
  _waVoice.discard = false;
  if (_waVoice.rec && _waVoice.rec.state !== 'inactive') _waVoice.rec.stop();
}

function waVoiceCancel() {
  _waVoice.discard = true;
  if (_waVoice.rec && _waVoice.rec.state !== 'inactive') _waVoice.rec.stop();
  else { _waVoiceCleanup(); _waVoiceUi('idle'); }
}

async function _waVoiceFinish() {
  const discard = _waVoice.discard;
  const seconds = Math.max(1, Math.round((Date.now() - _waVoice.startedAt) / 1000));
  const mime = _waVoice.mime;
  const blob = new Blob(_waVoice.chunks, { type: mime });
  _waVoiceCleanup();
  _waVoiceUi('idle');
  if (discard) return;
  if (!blob.size) { toast(__('Could not send voice note'), 'error'); return; }
  const data = await new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '');
    fr.onerror = () => resolve('');
    fr.readAsDataURL(blob);
  });
  if (!data) { toast(__('Could not send voice note'), 'error'); return; }
  const r = await _waLocalPost('/send-voice', { jid: _waInbox.jid, seconds, audio: { data, mime } });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not send voice note'), 'error'); return; }
  toast(__('Voice note sent'), 'success');
  // Optimistic bubble keyed by the server id — the SSE event carries
  // the same id with the cached url and upgrades it in place.
  if (r.waMessageId && !_waInbox.msgs.some((m) => m.id === r.waMessageId)) {
    _waInbox.msgs.push({ id: r.waMessageId, fromMe: true, label: '🎤', ts: Math.floor(Date.now() / 1000), status: 'sent', media: { kind: 'audio', mime: 'audio/ogg; codecs=opus' } });
    _waInboxPaintMsgs();
  }
  waInboxLoad();
}

// ── Product share: photo + caption into the open chat ───────────
// Selection survives re-renders and search: the Set is the truth.
const _waShare = { sel: new Set(), q: '' };
// Quick replies (Phase 2): the "/" picker above the composer.
const _waQr = { list: [], open: false, q: '', idx: 0, start: 0, end: 0 };

// The caption a customer receives: name, specs, then both prices —
// the sale price without tax and with the invoice's own 14% VAT on
// top, so nobody has to ask which is which.
function waShareCaption(p) {
  const excl = Math.round((Number(p.salePrice) || 0) * 100) / 100;
  const incl = Math.round(excl * 1.14 * 100) / 100;
  const lines = [String(p.name || '').trim()];
  const specs = String(p.description || '').trim();
  if (specs) lines.push(specs);
  lines.push(__('Price (excl. VAT)') + ': ' + excl.toLocaleString() + ' EGP');
  lines.push(__('Price (incl. 14% VAT)') + ': ' + incl.toLocaleString() + ' EGP');
  return lines.filter((l) => l !== '').join('\n');
}

function _waShareRow(p) {
  const on = _waShare.sel.has(String(p.id));
  const excl = Math.round((Number(p.salePrice) || 0) * 100) / 100;
  const incl = Math.round(excl * 1.14 * 100) / 100;
  const specs = String(p.description || '').trim();
  const thumb = imgOrPlaceholder(p.imgBase64, 'width:46px;height:46px;object-fit:cover;border-radius:6px;display:block;font-size:20px;flex-shrink:0;', icon('package'));
  return `<label style="display:flex;gap:10px;align-items:center;padding:9px 6px;border-bottom:1px solid var(--border-color,#f2f4f3);cursor:pointer;">
    <input type="checkbox" ${on ? 'checked' : ''} onchange="waShareToggle('${esc(String(p.id))}')" style="flex-shrink:0;accent-color:#25D366;">
    ${thumb}
    <div style="flex:1;min-width:0;">
      <div style="font-size:13.5px;font-weight:600;color:var(--text-main,#1a241d);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(String(p.name || ''))}</div>
      ${specs ? `<div style="font-size:12px;color:var(--text-muted,#6b7c71);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(specs)}</div>` : ''}
      <div style="font-size:12px;color:var(--text-muted,#6b7c71);">${excl.toLocaleString()} EGP · <b style="color:#2E7D32;">${incl.toLocaleString()} EGP</b></div>
    </div>
  </label>`;
}

function _waShareList() {
  const q = _waShare.q.trim().toLowerCase();
  const all = (typeof db !== 'undefined' && db && db.inventory) || [];
  const rows = all.filter((p) => {
    if (!q) return true;
    return [p.name, p.category, p.description, p.sku].some((v) => String(v || '').toLowerCase().includes(q));
  });
  if (!rows.length) return `<p style="margin:26px 0;text-align:center;font-size:13px;color:var(--text-muted,#6b7c71);">${__('No products found')}</p>`;
  // A 600-product catalogue renders once, capped — search narrows it.
  return rows.slice(0, 300).map(_waShareRow).join('');
}

function waShareOpen() {
  if (!_waInbox.jid) { toast(__('Open a chat with any number'), 'warn'); return; }
  _waShare.q = '';
  openModalShell(`<div style="width:min(680px,96vw);background:var(--card-bg,#fff);border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);display:flex;flex-direction:column;max-height:86vh;">
    <div style="display:flex;justify-content:space-between;align-items:center;padding:15px 18px;border-bottom:1px solid var(--border-color,#e2e8e4);">
      <h3 style="margin:0;font-size:15.5px;color:var(--text-main,#1a241d);">${__('Share products')}</h3>
      <button onclick="closeModalShell()" aria-label="${__('Close')}" style="border:none;background:none;font-size:18px;cursor:pointer;color:var(--text-muted,#6b7c71);">✕</button>
    </div>
    <div style="padding:12px 18px 4px;">
      <input id="wa-share-q" type="text" dir="auto" autocomplete="off" placeholder="${__('Search products...')}" oninput="waShareFilter(this.value)"
        style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;outline:none;">
    </div>
    <div id="wa-share-list" style="flex:1;min-height:120px;overflow-y:auto;padding:6px 12px;">${_waShareList()}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:13px 18px;border-top:1px solid var(--border-color,#e2e8e4);">
      <span id="wa-share-count" style="font-size:13px;color:var(--text-muted,#6b7c71);">${_waShare.sel.size}</span>
      <div style="display:flex;gap:8px;">
        <button onclick="closeModalShell()" style="padding:9px 16px;border-radius:8px;border:1px solid var(--border-color,#e2e8e4);background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13.5px;cursor:pointer;">${__('Cancel')}</button>
        <button id="wa-share-send" onclick="waShareSend()" style="padding:9px 18px;border-radius:8px;border:none;background:#25D366;color:#fff;font-size:13.5px;font-weight:600;cursor:pointer;">${__('Send')}</button>
      </div>
    </div>
  </div>`);
}

function waShareFilter(q) {
  _waShare.q = String(q || '');
  const el = document.getElementById('wa-share-list');
  if (el) el.innerHTML = _waShareList();
}

function waShareToggle(id) {
  const key = String(id);
  if (_waShare.sel.has(key)) _waShare.sel.delete(key); else _waShare.sel.add(key);
  const c = document.getElementById('wa-share-count');
  if (c) c.textContent = String(_waShare.sel.size);
}

async function waShareSend() {
  const ids = [..._waShare.sel];
  if (!ids.length) { toast(__('Select at least one product'), 'warn'); return; }
  if (!_waInbox.jid) { toast(__('Open a chat with any number'), 'warn'); return; }
  const items = ids.map((id) => ((typeof db !== 'undefined' && db && db.inventory) || []).find((p) => String(p.id) === id)).filter(Boolean);
  closeModalShell();
  let sent = 0;
  for (const p of items) {
    if (await _waShareOne(p, waShareCaption(p))) sent++;
  }
  _waShare.sel.clear();
  if (sent === items.length) toast(__('Products shared') + ': ' + sent, 'success');
  else if (sent) toast(__('Products shared') + ': ' + sent + '/' + items.length, 'warn');
}

// The photo goes out through the local engine first; if it is down
// the caption still travels through the official API, and last
// through a pre-filled WhatsApp Web tab — the same local → business →
// web order every other send respects (the image itself only exists
// on the local engine; the fallbacks carry the caption alone).
async function _waShareOne(p, caption) {
  const img = String((p && p.imgBase64) || '');
  try {
    const r = await DbClient.fetch('/api/wa-local/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jid: _waInbox.jid, text: caption, image: img })
    });
    if (r && r.ok) {
      // Optimistic bubble keyed by the server id — the stream carries
      // the same id with the cached url and upgrades it in place.
      if (r.waMessageId && !_waInbox.msgs.some((m) => m.id === r.waMessageId)) {
        _waInbox.msgs.push({ id: r.waMessageId, fromMe: true, text: caption, ts: Math.floor(Date.now() / 1000), status: 'sent' });
        _waInboxPaintMsgs();
      }
      return true;
    }
  } catch (e) { /* fall through the chain */ }
  const row = (typeof _waInboxFind === 'function' && _waInboxFind(_waInbox.jid)) || {};
  const num = String(_waInbox.phone || row.phone || _waInbox.jid.split('@')[0] || '').replace(/[^0-9]/g, '');
  if (num) {
    try {
      const st = await DbClient.fetch('/api/wa-business/status');
      if (st && st.configured) {
        const r = await DbClient.fetch('/api/wa-business/send', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: num, text: caption })
        });
        if (r && r.ok) { toast(__('Message sent via WhatsApp Business API.'), 'success'); return true; }
      }
    } catch (e) { /* last resort below */ }
    window.open('https://web.whatsapp.com/send?phone=' + encodeURIComponent(num) + '&text=' + encodeURIComponent(caption), '_blank');
    toast(__('WhatsApp Web opened with the document details pre-filled.'), 'info');
    return true;
  }
  toast(__('Error sending message'), 'error');
  return false;
}

// Sidebar badge: every unread chat counts, capped the way WhatsApp
// caps it — the number is the point, not a log of it.
function _waPaintUnreadBadge() {
  const badge = document.getElementById('wa-unread-badge');
  if (!badge) return;
  let n = 0;
  for (const c of _waInbox.chats) n += Number(c.unread) || 0;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.style.display = n ? '' : 'none';
}

// Tell the server this conversation is on screen — it clears the count
// and pushes the fresh one back over the stream.
async function _waInboxMarkRead(jid) {
  if (!jid) return;
  const r = await _waLocalPost('/read', { jid });
  if (!r || !r.ok) return;
  const row = _waInboxFind(jid);
  if (row && row.unread) { row.unread = 0; _waInboxPaintList(); _waPaintUnreadBadge(); }
}

// ✓✓ over the whole list — clears every badge in one call.
async function waInboxReadAll() {
  const r = await _waLocalPost('/read', { all: true });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not mark chats as read'), 'error'); return; }
  for (const c of _waInbox.chats) c.unread = 0;
  _waInboxPaintList();
  _waPaintUnreadBadge();
}

// Back on the WhatsApp section with a chat still open: whatever arrived
// while we were away is on screen now — clear its badge.
function _waInboxResyncOpen() {
  if (!_waInbox.jid || !document.getElementById('wa-inbox-list')) return;
  const row = _waInboxFind(_waInbox.jid);
  if (row && row.unread) { row.unread = 0; _waPaintUnreadBadge(); _waInboxPaintList(); _waInboxMarkRead(_waInbox.jid); }
}

// A bell click (or the CRM's WhatsApp button) can land while the
// section is still rendering (the switch runs on a timer): open the
// chat now when the inbox is on screen, otherwise hold it — name
// included — until the shell arrives.
function waInboxNotifyOpen(jid, name) {
  if (!jid) return;
  if (document.getElementById('wa-inbox-list')) { waInboxOpen(jid, name); return; }
  _waInbox.pendingJid = jid;
  _waInbox.pendingName = name || '';
}

// Everything the `chat` stream pushes: history refresh, a new message in
// some thread, a delivery tick, or hydrated avatars.
// The customer's labels ride in the bell next to their name (phase 1a).
// Phones match in either direction: a local 01… record and an
// international 201… thread are the same person, so compare digit
// suffixes and never trust formatting. Short numbers are not matched.
function _waCustomerLabels(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 8 || typeof db === 'undefined' || !db || !Array.isArray(db.customers)) return [];
  const hit = db.customers.find((c) => {
    const p = String((c && c.phone) || '').replace(/\D/g, '');
    return p.length >= 8 && (p === digits || p.endsWith(digits) || digits.endsWith(p));
  });
  return hit && Array.isArray(hit.labels) ? hit.labels.filter(Boolean) : [];
}

function _waInboxEvent(d) {
  // Campaign progress rides the same SSE stream as chat events.
  if (d && d.campaign) { _waCampEvent(d.campaign); return; }
  // Uncertainty-gate escalations ride the same stream too.
  if (d && d.escalation) { _waEscEvent(d.escalation); return; }
  // Owner decisions on proposed appointments ride it as well.
  if (d && d.appointment) { _waApptEvent(d.appointment); return; }
  // Owner decisions on quotation sends ride it too (Phase 6 gate).
  if (d && d.quotationSend) { _waQsEvent(d.quotationSend); return; }
  if (!d) return;
  if (Array.isArray(d.avatars)) {
    for (const p of d.avatars) {
      const row = _waInboxFind(p.jid);
      if (row) row.avatar = p.avatar;
      if (p.jid === _waInbox.jid) { _waInbox.avatar = p.avatar || ''; _waInboxPaintHead(); }
    }
    _waInboxPaintList();
    return;
  }
  if (d.refresh) { waInboxLoad(); return; }
  if (!d.jid) return;
  // The same person may be keyed by a LID in the list and arrive as a
  // phone jid in the event (or the other way round) — never two rows.
  const alt = d.alt || '';
  let row = _waInboxFind(d.jid) || (alt && _waInboxFind(alt)) || null;
  if (!row && d.phone) row = _waInbox.chats.find((c) => c.phone === d.phone) || null;
  if (!row) {
    row = { jid: d.jid, name: '', phone: d.phone || '', preview: '', ts: 0, avatar: null, isGroup: /@(g\.us|broadcast|newsletter)$/.test(d.jid) };
    _waInbox.chats.push(row);
  }
  if (d.name) row.name = d.name;
  if (d.phone) row.phone = d.phone;
  if (d.preview) row.preview = d.preview;
  if (d.ts) row.ts = Math.max(Number(row.ts) || 0, Number(d.ts) || 0);
  // The count travels with every chat event — the badges follow the
  // stream instead of waiting for a reload.
  if (typeof d.unread === 'number') row.unread = d.unread;
  // …and the labels, BEFORE the repaint below, so a tagging done
  // elsewhere lands in the row's chips on this very event. This rides
  // along on every chat event — it must never return early.
  if (Array.isArray(d.labels)) row.labels = d.labels;
  _waInbox.chats.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
  _waInboxPaintList();
  _waPaintUnreadBadge();
  const open = d.jid === _waInbox.jid || (!!alt && alt === _waInbox.jid);
  const onScreen = open && !!document.getElementById('wa-inbox-list');
  // The system bell: a message that just arrived — the customer's
  // photo, their name and a one-line preview. Never your own sends,
  // and never the chat that is on screen: it is being read as it
  // lands, so ringing again would only be noise.
  if (d.msg && !d.msg.fromMe && !onScreen && typeof addNotification === 'function') {
    // Name + labels (when the customer has them) + the message itself:
    // "Ahmed Ramadan · VIP, جملة" — the name stays first, always.
    const labels = _waCustomerLabels(d.phone || row.phone);
    const who = (d.name || row.name || d.phone || __('Unknown contact')) + (labels.length ? ' · ' + labels.join(', ') : '');
    const raw = String(d.preview || d.msg.text || d.msg.label || '').replace(/\s+/g, ' ').trim();
    addNotification('whatsapp', who, raw.length > 80 ? raw.slice(0, 79) + '…' : raw,
      'whatsapp:' + d.jid, row.avatar || '');
  }
  // A message that lands while its chat is on screen is read by
  // definition — clear it immediately, no click needed.
  if (onScreen && typeof d.unread === 'number' && d.unread > 0) {
    _waInboxMarkRead(d.jid);
  }
  // WhatsApp removed or re-wrote a message while this chat is on screen.
  if (d.removed) {
    if (open) { _waInbox.msgs = _waInbox.msgs.filter((x) => x.id !== d.removed); _waInboxPaintMsgs(); }
    return;
  }
  if (d.edit && d.edit.id) {
    const edited = _waInbox.msgs.find((x) => x.id === d.edit.id);
    if (edited && open) { edited.text = d.edit.text || ''; _waInboxPaintMsgs(); }
    return;
  }
  // A reaction landed on a message (ours echoed, or someone else's).
  if (d.react && d.react.id) {
    if (open) {
      const m = _waInbox.msgs.find((x) => x.id === d.react.id);
      if (m) {
        m.reactions = d.react.reactions || {};
        m.myReaction = d.react.myReaction || '';
        _waInboxPaintMsgs();
      }
    }
    return;
  }
  if (!open) return;
  if (d.status && d.status.id) {
    const m = _waInbox.msgs.find((x) => x.id === d.status.id);
    if (m) { m.status = d.status.status; _waInboxPaintMsgs(); }
    return;
  }
  if (d.msg && d.msg.id) {
    const ix = _waInbox.msgs.findIndex((x) => x.id === d.msg.id);
    if (ix === -1) {
      _waInbox.msgs.push(d.msg);
      _waInboxPaintMsgs();
      if (d.name) { _waInbox.name = d.name; _waInboxPaintHead(); }
      if (d.phone) { _waInbox.phone = d.phone; _waInboxPaintHead(); }
    } else if (d.msg.media && !_waInbox.msgs[ix].media) {
      // The optimistic bubble for a sent photo knows the caption only —
      // the stream carries the cached url, so upgrade it in place
      // instead of duplicating the message.
      _waInbox.msgs[ix] = d.msg;
      _waInboxPaintMsgs();
    }
  }
}

// Swap a pending tile for the real bytes without touching the rest of
// the thread: a full repaint would scroll the reader back to the
// bottom. The message id tags the element, so the patch is surgical.
function _waMediaPatch(id, url) {
  const el = document.querySelector('[data-wa-media="' + id + '"]');
  if (!el) return false;
  if (el.tagName === 'A') el.href = url; else el.src = url;
  el.removeAttribute('data-wa-media');
  el.classList.remove('wa-media-pending');
  return true;
}

// One message's bytes, pulled the first time the thread shows them.
// A dead pull (engine offline, message gone) toasts once per few
// seconds — five missing images must not bury the screen in toasts.
async function _waMediaFetch(jid, id) {
  const r = await _waLocal('/media?jid=' + encodeURIComponent(jid) + '&id=' + encodeURIComponent(id));
  if (r && r.ok && r.url) { _waMediaPatch(id, r.url); return; }
  if (Date.now() - _waMediaToastAt > 5000) {
    _waMediaToastAt = Date.now();
    toast(__('Could not load media'), 'error');
  }
  // DbClient aborts at 30s while the server keeps downloading three
  // photos in parallel; the id stays claimed in _waInboxPaintMsgs, so
  // a timeout used to leave the tile blank until a reload (found live
  // 2026-12-12). Release it and try again once the server has had
  // time to finish — but only while the tile is still on screen.
  _waMediaAsked.delete(id);
  setTimeout(() => {
    if (!document.querySelector('[data-wa-media="' + id + '"]')) return;
    _waMediaAsked.add(id);
    _waMediaFetch(jid, id);
  }, 5000);
}

// Pending tiles are pulled once each per session — including after a
// failure, so a dead engine never enters a request loop.
const _waMediaAsked = new Set();
let _waMediaToastAt = 0;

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

// ── Campaigns: one promotion to a group of customers ────────────────
// The server does the throttled sending; the UI just composes, then
// follows progress over the SSE stream ({ campaign }) — no polling.
const _waCamp = { sel: new Set(), current: null, open: false };

function _waCampAllCustomers() {
  return (typeof db !== 'undefined' && Array.isArray(db.customers) ? db.customers : [])
    .filter((c) => String(c.phone || '').replace(/\D/g, '').length >= 8);
}

function _waCampPhones(rows) {
  const seen = new Set();
  const phones = [];
  for (const c of rows || []) {
    const phone = String((c && c.phone) || '').replace(/\D/g, '');
    if (phone.length < 8 || seen.has(phone)) continue;
    seen.add(phone);
    phones.push(phone);
  }
  return phones;
}

// Labels are shared between CRM and chats. Campaign targeting includes
// both, using the same suffix-safe phone matching as the profile drawer.
function _waCampContactLabels(customer) {
  const crm = Array.isArray(customer && customer.labels) ? customer.labels : [];
  const digits = String((customer && customer.phone) || '').replace(/\D/g, '');
  if (digits.length < 8) return [...crm];
  const chat = _waInbox.chats.filter((row) => {
    const p = String((row && row.phone) || '').replace(/\D/g, '');
    return p.length >= 8 && (p === digits || p.endsWith(digits) || digits.endsWith(p));
  }).flatMap((row) => Array.isArray(row.labels) ? row.labels : []);
  return [...new Set([...crm, ...chat])];
}

function waCampLabelChanged() {
  const label = String((document.getElementById('wa-camp-label-filter') || {}).value || '');
  const rows = _waCampCustomers();
  // A label is an explicit audience: replace the previous label's
  // selection instead of silently mixing two campaigns. All labels is
  // never an automatic bulk selection.
  _waCamp.sel.clear();
  if (label) _waCampPhones(rows).slice(0, 50).forEach((phone) => _waCamp.sel.add(phone));
  waCampFilter();
}

function _waCampCustomers() {
  const q = String((document.getElementById('wa-camp-search') || {}).value || '').trim().toLowerCase();
  const label = String((document.getElementById('wa-camp-label-filter') || {}).value || '');
  return _waCampAllCustomers().filter((c) => {
    if (label && !_waCampContactLabels(c).includes(label)) return false;
    if (!q) return true;
    return [c.name, c.phone, c.company, (c.labels || []).join(' ')].join(' ').toLowerCase().includes(q);
  });
}

function waCampaignOpen() {
  _waCamp.open = !_waCamp.open;
  const el = document.getElementById('wa-camp-compose');
  if (el) el.style.display = _waCamp.open ? 'block' : 'none';
  if (!_waCamp.open) return;
  // Label filter: every distinct CRM or chat label, plus "all".
  const labels = _waInboxLabelVocab();
  const lf = document.getElementById('wa-camp-label-filter');
  if (lf) lf.innerHTML = `<option value="">${__('All labels')}</option>` + labels.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  // Optional product photo: only products that actually have one.
  const prod = document.getElementById('wa-camp-product');
  if (prod) {
    const items = ((typeof db !== 'undefined' && db.inventory) || []).filter((p) => p.imgBase64);
    prod.innerHTML = `<option value="">${__('No product photo')}</option>` + items.map((p) => `<option value="${esc(String(p.id))}">${esc(p.name)}</option>`).join('');
  }
  waCampFilter();
}

function waCampFilter() {
  const rows = _waCampCustomers();
  const el = document.getElementById('wa-camp-list');
  if (el) {
    el.innerHTML = rows.slice(0, 60).map((c) => {
      const phone = String(c.phone).replace(/\D/g, '');
      const on = _waCamp.sel.has(phone);
      const chips = _waCampContactLabels(c).map(_waLabelChip).join('');
      return `<label class="wa-camp-row${on ? ' on' : ''}">
        <input type="checkbox" ${on ? 'checked' : ''} onchange="waCampToggle('${esc(phone)}')" style="accent-color:#25D366;">
        <span style="flex:1;min-width:0;">
          <span style="display:block;font-size:12.5px;font-weight:600;color:var(--text-main,#1a241d);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.name)}</span>
          <span dir="ltr" style="display:block;font-size:11px;color:var(--text-muted,#6b7c71);">${esc(c.phone)}</span>
        </span>${chips}</label>`;
    }).join('') || `<p style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:8px 2px;">${__('No customers match')}</p>`;
  }
  const matched = _waCampPhones(rows).length;
  const count = document.getElementById('wa-camp-count');
  if (count) count.textContent = matched + ' ' + __('matching customers') + ' · ' + _waCamp.sel.size + ' ' + __('selected');
  const cap = document.getElementById('wa-camp-cap');
  const label = String((document.getElementById('wa-camp-label-filter') || {}).value || '');
  if (cap) cap.textContent = label && matched > 50 ? __('First 50 only') : '';
  const toggle = document.getElementById('wa-camp-toggle-all');
  const visible = _waCampPhones(rows);
  const allSelected = visible.length > 0 && visible.every((p) => _waCamp.sel.has(p));
  if (toggle) toggle.textContent = allSelected ? __('Clear') : __('Select all');
}

function waCampToggle(phone) {
  if (_waCamp.sel.has(phone)) _waCamp.sel.delete(phone); else _waCamp.sel.add(phone);
  waCampFilter();
}

function waCampToggleAll() {
  const rows = _waCampCustomers();
  const phones = _waCampPhones(rows);
  const allSelected = phones.length && phones.every((p) => _waCamp.sel.has(p));
  if (allSelected) phones.forEach((p) => _waCamp.sel.delete(p));
  else phones.forEach((p) => { if (_waCamp.sel.size < 50) _waCamp.sel.add(p); });
  waCampFilter();
}

async function waCampaignSend() {
  const text = String((document.getElementById('wa-camp-text') || {}).value || '').trim();
  if (!text) { toast(__('Type a message'), 'warn'); return; }
  if (!_waCamp.sel.size) { toast(__('Select at least one recipient'), 'warn'); return; }
  if (_waCamp.sel.size > 50) { toast(__('Max 50 recipients per batch'), 'warn'); return; }
  const delaySec = Math.min(30, Math.max(2, Number((document.getElementById('wa-camp-delay') || {}).value) || 5));
  const productId = String((document.getElementById('wa-camp-product') || {}).value || '');
  const product = ((typeof db !== 'undefined' && db.inventory) || []).find((p) => String(p.id) === productId);
  const recipients = [];
  const seenPhones = new Set();
  // Selection is the audience, not the current search/filter: searching
  // only helps review people and must never change who gets the campaign.
  for (const c of _waCampAllCustomers()) {
    const phone = String(c.phone).replace(/\D/g, '');
    // Dedupe by phone: two customers sharing a number get it once.
    if (!_waCamp.sel.has(phone) || seenPhones.has(phone)) continue;
    seenPhones.add(phone);
    recipients.push({ phone, name: c.name || '' });
  }
  const body = { recipients, text, delayMs: delaySec * 1000 };
  if (product) body.image = String(product.imgBase64 || '');
  const r = await DbClient.fetch('/api/wa-local/campaigns', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!r || !r.ok || !r.campaign) { toast((r && r.error) || __('Could not start the campaign'), 'error'); return; }
  _waCamp.current = r.campaign;
  _waCamp.open = false;
  const compose = document.getElementById('wa-camp-compose');
  if (compose) compose.style.display = 'none';
  _waCampPaint();
  toast(__('Campaign created'), 'success');
}

async function waCampaignStop() {
  if (!_waCamp.current) return;
  await DbClient.fetch('/api/wa-local/campaigns/' + encodeURIComponent(_waCamp.current.id) + '/stop', { method: 'POST' });
}

function _waCampPaint() {
  const c = _waCamp.current;
  const box = document.getElementById('wa-camp-progress');
  if (!box) return;
  if (!c) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  const total = c.total || c.recipients.length || 1;
  const done = (c.sent || 0) + (c.failed || 0);
  const status = document.getElementById('wa-camp-status');
  if (status) {
    status.textContent = (c.status === 'running' ? __('Sending…') : c.status === 'done' ? __('Completed') : c.status === 'stopped' ? __('Stopped') : c.status)
      + ' — ' + (c.sent || 0) + ' ' + __('sent') + ' / ' + (c.failed || 0) + ' ' + __('failed') + ' / ' + total;
  }
  const bar = document.getElementById('wa-camp-bar');
  if (bar) bar.style.width = Math.round((done / total) * 100) + '%';
  const stopBtn = document.getElementById('wa-camp-stop-btn');
  if (stopBtn) stopBtn.style.display = c.status === 'running' ? '' : 'none';
  const list = document.getElementById('wa-camp-recipients');
  if (list) {
    list.innerHTML = (c.recipients || []).map((r) => `<div class="wa-camp-result ${esc(r.status)}">
      <span style="flex:1;min-width:0;">${esc(r.name || r.phone)} <span dir="ltr" style="color:var(--text-muted,#6b7c71);font-size:11px;">${esc(r.phone)}</span></span>
      <span class="wa-camp-badge ${esc(r.status)}">${esc(__(r.status))}</span>
      ${r.error ? `<span style="font-size:11px;color:#c62828;">${esc(r.error).slice(0, 60)}</span>` : ''}
    </div>`).join('');
  }
}

function _waCampEvent(c) {
  if (_waCamp.current && c && c.id === _waCamp.current.id) {
    _waCamp.current = c;
    _waCampPaint();
  }
  if (c && c.status && c.status !== 'running') waCampaignsLoad();
}

async function waCampaignsLoad() {
  const el = document.getElementById('wa-camp-history');
  if (!el) return;
  const r = await DbClient.fetch('/api/wa-local/campaigns');
  const list = (r && r.campaigns) || [];
  el.innerHTML = list.length ? `<div style="font-size:12.5px;font-weight:700;color:var(--text-main,#1a241d);margin:12px 0 6px;">${__('Previous campaigns')}</div>` + list.slice(0, 8).map((c) => `
    <div class="wa-camp-history-row" onclick="waCampaignShow('${esc(c.id)}')">
      <span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.text || '').slice(0, 60)}</span>
      <span style="font-size:11.5px;color:var(--text-muted,#6b7c71);">${(c.created || '').slice(0, 10)}</span>
      <span class="wa-camp-badge ${esc(c.status)}">${esc(__(c.status))}</span>
      <span style="font-size:11.5px;color:var(--text-main,#1a241d);">${c.sent || 0}/${c.total || 0} ✓ · ${c.failed || 0} ✗</span>
    </div>`).join('') : '';
}

function waCampaignShow(id) {
  DbClient.fetch('/api/wa-local/campaigns').then((r) => {
    const c = ((r && r.campaigns) || []).find((x) => x.id === id);
    if (c) { _waCamp.current = c; _waCampPaint(); }
  });
}

// ── Attachments: any file becomes an image or a document ────────────
function _waFileToBase64(file) {
  return new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '');
    fr.onerror = () => resolve('');
    fr.readAsDataURL(file);
  });
}

async function waAttachSend(input) {
  const files = [...(input.files || [])];
  input.value = '';
  if (!files.length) return;
  if (!_waInbox.jid) { toast(__('Open a chat with any number'), 'warn'); return; }
  for (const f of files) {
    if (f.size > 12 * 1024 * 1024) { toast(__('File too large') + ': ' + f.name, 'error'); continue; }
    const data = await _waFileToBase64(f);
    if (!data) { toast(__('Could not read file') + ': ' + f.name, 'error'); continue; }
    const caption = String((document.getElementById('wa-inbox-text') || {}).value || '');
    const body = { jid: _waInbox.jid, text: caption };
    if (/^image\//.test(f.type)) body.image = 'data:' + (f.type || 'image/jpeg') + ';base64,' + data;
    else body.document = { data, name: f.name || 'file', mime: f.type || 'application/octet-stream' };
    const r = await _waLocalPost('/send', body);
    if (!r || !r.ok) { toast((r && r.error) || __('Could not send file') + ': ' + f.name, 'error'); continue; }
    if (r.waMessageId && !_waInbox.msgs.some((m) => m.id === r.waMessageId)) {
      _waInbox.msgs.push({ id: r.waMessageId, fromMe: true, text: caption, ts: Math.floor(Date.now() / 1000), status: 'sent' });
      _waInboxPaintMsgs();
    }
  }
  const text = document.getElementById('wa-inbox-text');
  if (text) text.value = '';
  waInboxLoad();
}

// ── Search across chats and message text (server-side, debounced) ────
let _waSearchTimer = null;
function waSearchInput(q) {
  if (_waSearchTimer) clearTimeout(_waSearchTimer);
  const query = String(q || '').trim();
  const box = document.getElementById('wa-search-results');
  if (!query) { if (box) { box.style.display = 'none'; box.innerHTML = ''; } return; }
  _waSearchTimer = setTimeout(async () => {
    const r = await DbClient.fetch('/api/wa-local/search?q=' + encodeURIComponent(query));
    _waSearchRender(r || { chats: [], messages: [] }, query);
  }, 300);
}

function _waSearchRender(r, query) {
  const box = document.getElementById('wa-search-results');
  if (!box) return;
  const chats = r.chats || [];
  const msgs = r.messages || [];
  if (!chats.length && !msgs.length) {
    box.innerHTML = `<div class="wa-search-empty">${__('No results for') + ' "' + esc(query) + '"'}</div>`;
    box.style.display = 'block';
    return;
  }
  let html = '';
  if (chats.length) {
    html += `<div class="wa-search-section">${__('Chats')}</div>` + chats.map((c) => `
      <div class="wa-search-hit" onclick="waSearchOpen('${esc(c.jid)}')">
        <div style="font-size:13px;font-weight:600;color:var(--text-main,#1a241d);">${esc(c.name)}</div>
        <div dir="ltr" style="font-size:11.5px;color:var(--text-muted,#6b7c71);">${esc(c.phone || '')}</div>
      </div>`).join('');
  }
  if (msgs.length) {
    html += `<div class="wa-search-section">${__('Messages')}</div>` + msgs.map((m) => `
      <div class="wa-search-hit" onclick="waSearchOpenMessage('${esc(m.jid)}','${esc(m.id)}')">
        <div style="font-size:12px;font-weight:600;color:var(--text-main,#1a241d);">${esc(m.name)}</div>
        <div style="font-size:12px;color:var(--text-muted,#6b7c71);">${esc(m.snippet)}</div>
        <div style="font-size:10.5px;color:var(--text-muted,#6b7c71);">${esc(_waInboxTime(m.ts))}</div>
      </div>`).join('');
  }
  box.innerHTML = html;
  box.style.display = 'block';
}

function _waSearchClear() {
  const input = document.getElementById('wa-inbox-search');
  if (input) input.value = '';
  const box = document.getElementById('wa-search-results');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
}

function waSearchOpen(jid) {
  _waSearchClear();
  waInboxOpen(jid);
}

function waSearchOpenMessage(jid, id) {
  _waSearchClear();
  waInboxOpen(jid);
  // The thread loads async; jump to the exact bubble and flash it.
  setTimeout(() => {
    const el = document.querySelector('[data-mid="' + id + '"]');
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('wa-msg-flash');
      setTimeout(() => el.classList.remove('wa-msg-flash'), 1600);
    }
  }, 900);
}

// ── Pin / unpin a conversation ───────────────────────────────────────
async function waTogglePin(jid, ev) {
  if (ev) { ev.stopPropagation(); ev.preventDefault(); }
  const row = _waInbox.chats.find((c) => c.jid === jid);
  const next = !(row && row.pinned);
  const r = await _waLocalPost('/pin', { jid, pinned: next });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not pin chat'), 'error'); return; }
  if (row) row.pinned = next;
  _waInbox.chats.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || ((b.ts || 0) - (a.ts || 0)));
  _waInboxPaintList();
  waInboxLoad();
}

// ── Labels: the chips you file a chat under ─────────────────────────
// A stable hash gives the same label the same hue everywhere without
// storing presentation data in CRM. Only the numeric hue enters CSS.
function waLabelHue(label) {
  let h = 0;
  for (const ch of String(label || '')) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
  return h % 360;
}
function waLabelStyle(label) { return '--wa-label-h:' + waLabelHue(label); }
function _waLabelChip(label) {
  return `<span class="cust-label wa-label-colored" style="${waLabelStyle(label)}">${esc(label)}</span>`;
}

// One POST writes wa_labels (a preference collection like pins — the
// engine's own data is never touched), then the SAME list is mirrored
// onto the matching CRM customer record, so a label set here shows up
// in Customers and a label set there shows up here (user: "ليبلز ...
// وتكون متوافقة مع CRM").
async function waLabelAdd() {
  const input = document.getElementById('wa-prof-label-in');
  const val = String((input && input.value) || '').trim();
  if (!val || !_waInbox.jid) return;
  const row = _waInboxFind(_waInbox.jid) || {};
  const person = _waProfileCustomer(_waInbox.phone || row.phone || '');
  const crm = person && Array.isArray(person.labels) ? person.labels : [];
  const chat = Array.isArray(row.labels) ? row.labels : [];
  const next = [...new Set([...chat, ...crm, val])];
  if (input) input.value = '';
  await _waLabelsSave(next, person);
}

function waLabelRemove(btn) {
  const val = String((btn && btn.getAttribute('data-l')) || '').trim();
  if (!val || !_waInbox.jid) return;
  const row = _waInboxFind(_waInbox.jid) || {};
  const person = _waProfileCustomer(_waInbox.phone || row.phone || '');
  const crm = person && Array.isArray(person.labels) ? person.labels : [];
  const chat = Array.isArray(row.labels) ? row.labels : [];
  const next = [...new Set([...chat, ...crm])].filter((l) => l !== val);
  _waLabelsSave(next, person);
}

// Every known label is a toggle in Contact info: one click selects or
// deselects it, while the same CRM-compatible save path does the rest.
function waLabelToggle(btn) {
  const val = String((btn && btn.getAttribute('data-l')) || '').trim();
  if (!val || !_waInbox.jid) return;
  const row = _waInboxFind(_waInbox.jid) || {};
  const person = _waProfileCustomer(_waInbox.phone || row.phone || '');
  const current = [...new Set([
    ...(Array.isArray(row.labels) ? row.labels : []),
    ...(person && Array.isArray(person.labels) ? person.labels : [])
  ])];
  const next = current.includes(val) ? current.filter((l) => l !== val) : [...current, val];
  _waLabelsSave(next, person);
}

async function _waLabelsSave(list, person) {
  const r = await _waLocalPost('/labels', { jid: _waInbox.jid, labels: list });
  if (!r || !r.ok) { toast((r && r.error) || __('Error'), 'error'); return; }
  const row = _waInboxFind(_waInbox.jid);
  if (row) { row.labels = r.labels || []; _waInboxPaintList(); }
  // CRM mirror: the customer record for this number carries the same
  // list (best-effort — the chat stays filed even if no record exists).
  if (person) {
    person.labels = [...(r.labels || [])];
    try { if (typeof saveDB === 'function') saveDB('customers'); } catch (_) { /* noop */ }
  }
  waProfileOpen();
  toast(__('Labels saved'), 'success');
}

// ── Contact profile drawer ───────────────────────────────────────────
function _waProfileCustomer(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 8 || typeof db === 'undefined') return null;
  const match = (r) => {
    const p = String((r && r.phone) || '').replace(/\D/g, '');
    return p.length >= 8 && (p === digits || p.endsWith(digits) || digits.endsWith(p));
  };
  return (db.customers || []).find(match) || (db.leads || []).find(match) || null;
}

async function waProfileOpen() {
  if (!_waInbox.jid) return;
  const aside = document.getElementById('wa-profile');
  const backdrop = document.getElementById('wa-profile-backdrop');
  if (aside) aside.style.display = 'block';
  if (backdrop) backdrop.style.display = 'block';
  const info = await DbClient.fetch('/api/wa-local/chat-info?jid=' + encodeURIComponent(_waInbox.jid));
  const phone = (info && info.phone) || _waInbox.phone || '';
  const person = _waProfileCustomer(phone);
  const name = (info && info.name) || _waInbox.name || __('Unknown contact');
  const avatar = (info && info.avatar) || _waInbox.avatar || '';
  // Labels are ONE set with the CRM record for this number: what you
  // see is the union of the chat's own labels and the customer's, and
  // an add/remove lands on both sides (user: "صنف المحادثات بليبلز ...
  // وتكون متوافقة مع CRM"). The vocabulary includes every label used
  // on any chat or CRM customer, so nothing is hidden from the picker.
  const chatRow = _waInboxFind(_waInbox.jid) || {};
  const chatLabels = Array.isArray(chatRow.labels) ? chatRow.labels : [];
  const crmLabels = person && Array.isArray(person.labels) ? person.labels : [];
  const labels = [...new Set([...chatLabels, ...crmLabels])];
  const vocab = [...new Set([..._waInboxLabelVocab(), ...labels])].sort();
  const options = vocab.map((l) => `<button class="wa-label-option wa-label-colored${labels.includes(l) ? ' on' : ''}" style="${waLabelStyle(l)}" data-l="${esc(l)}" aria-pressed="${labels.includes(l)}" onclick="waLabelToggle(this)">${esc(l)}</button>`).join('');
  if (aside) {
    aside.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
        <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Contact info')}</div>
        <button onclick="waProfileClose()" aria-label="${__('Close')}" style="border:none;background:transparent;color:var(--text-main,#1a241d);font-size:18px;cursor:pointer;">✕</button>
      </div>
      <div style="text-align:center;margin-bottom:16px;">${_waInboxAvatar(name, avatar, 96)}
        <div style="font-size:17px;font-weight:700;color:var(--text-main,#1a241d);margin-top:10px;">${esc(name)}</div>
        <div dir="ltr" style="font-size:13px;color:var(--text-muted,#6b7c71);margin-top:4px;">${esc(phone ? '+' + phone : '')}</div>
      </div>
      ${info && info.about ? `<div class="wa-profile-section"><div class="wa-profile-label">${__('About')}</div><div style="font-size:13px;color:var(--text-main,#1a241d);">${esc(info.about)}</div></div>` : ''}
      <div class="wa-profile-section"><div class="wa-profile-label">${__('Labels')}</div>
        <div class="cust-labels" id="wa-prof-labels">${labels.length
          ? labels.map((l) => `<span class="cust-label wa-label-colored" style="${waLabelStyle(l)}">${esc(l)}<button data-l="${esc(l)}" onclick="waLabelRemove(this)" title="${__('Remove label')}" aria-label="${__('Remove label')}" style="border:none;background:transparent;cursor:pointer;font-size:11px;padding:0 2px 0 4px;color:inherit;line-height:1;">✕</button></span>`).join('')
          : `<span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">${__('No labels yet')}</span>`}</div>
        <div class="wa-profile-label" style="margin-top:10px;">${__('Available labels')}</div>
        <div id="wa-prof-label-options" class="wa-label-options">${options}</div>
        <div style="display:flex;gap:6px;margin-top:7px;">
          <input id="wa-prof-label-in" list="wa-label-vocab" dir="auto" autocomplete="off" placeholder="${__('Add label')}"
            onkeydown="if(event.key==='Enter'){waLabelAdd();}"
            style="flex:1;min-width:0;padding:6px 8px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:12.5px;outline:none;">
          <button class="btn-primary" onclick="waLabelAdd()" style="padding:6px 11px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Add')}</button>
        </div>
        <datalist id="wa-label-vocab">${vocab.map((l) => `<option value="${esc(l)}"></option>`).join('')}</datalist>
      </div>
      ${person && person.company ? `<div class="wa-profile-section"><div class="wa-profile-label">${__('Company')}</div><div style="font-size:13px;color:var(--text-main,#1a241d);">${esc(person.company)}</div></div>` : ''}
      ${person && person.email ? `<div class="wa-profile-section"><div class="wa-profile-label">${__('Email')}</div><div dir="ltr" style="font-size:13px;color:var(--text-main,#1a241d);">${esc(person.email)}</div></div>` : ''}
      ${person && person.city ? `<div class="wa-profile-section"><div class="wa-profile-label">${__('City')}</div><div style="font-size:13px;color:var(--text-main,#1a241d);">${esc(person.city)}</div></div>` : ''}
      ${person && person.notes ? `<div class="wa-profile-section"><div class="wa-profile-label">${__('Notes')}</div><div style="font-size:12.5px;color:var(--text-muted,#6b7c71);white-space:pre-wrap;">${esc(person.notes)}</div></div>` : ''}
      ${person ? `<div class="wa-profile-section"><div class="wa-profile-label">${__('CRM')}</div><div style="font-size:12.5px;color:var(--text-main,#1a241d);">${__('This contact has a CRM record')}</div></div>` : `<div class="wa-profile-section"><div style="font-size:12.5px;color:var(--text-muted,#6b7c71);">${__('No CRM record for this number')}</div></div>`}
    `;
  }
}

function waProfileClose() {
  const aside = document.getElementById('wa-profile');
  const backdrop = document.getElementById('wa-profile-backdrop');
  if (aside) aside.style.display = 'none';
  if (backdrop) backdrop.style.display = 'none';
}

// ── AI assistant: draft replies and proposed CRM actions ────────────
// The model only DRAFTS here: the reply lands in the composer for the
// user to review and send with the normal Send button, and a CRM action
// (quotation/lead/customer) is executed only after Apply is clicked.
const _waAi = { action: null, busy: false };

async function waAiLoadConfig() {
  const r = await DbClient.fetch('/api/wa-ai/config');
  if (!r || !r.ok) return;
  const mode = document.getElementById('wa-ai-mode');
  if (mode) mode.value = r.mode || 'off';
  const prompt = document.getElementById('wa-ai-prompt');
  if (prompt && !prompt.value) prompt.value = r.systemPrompt || '';
  const st = document.getElementById('wa-ai-status');
  if (st) st.textContent = r.mode === 'auto' ? __('Auto-reply is ON: the assistant answers incoming 1:1 messages') : __('Drafts appear in your composer for review before anything is sent.');
}

async function waAiSaveConfig() {
  const mode = (document.getElementById('wa-ai-mode') || {}).value || 'off';
  const systemPrompt = String((document.getElementById('wa-ai-prompt') || {}).value || '');
  const r = await DbClient.fetch('/api/wa-ai/config', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, systemPrompt })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not save settings'), 'error'); return; }
  toast(__('AI mode saved'), 'success');
  waAiLoadConfig();
}

async function waAiSuggest() {
  if (!_waInbox.jid) { toast(__('Open a chat with any number'), 'warn'); return; }
  if (_waAi.busy) return;
  _waAi.busy = true;
  const btn = document.getElementById('wa-ai-suggest-btn');
  if (btn) btn.style.opacity = '.45';
  try {
    const r = await DbClient.fetch('/api/wa-ai/suggest', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jid: _waInbox.jid })
    });
    if (!r || !r.ok) { toast((r && r.error) || __('Could not generate a reply'), 'error'); return; }
    const input = document.getElementById('wa-inbox-text');
    if (input) {
      input.value = r.reply || '';
      input.focus();
    }
    _waAi.action = r.action || null;
    _waAiPaintAction();
    if (!r.action) toast(__('Draft ready — review and send'), 'success');
  } finally {
    _waAi.busy = false;
    if (btn) btn.style.opacity = '';
  }
}

function _waAiPaintAction() {
  const bar = document.getElementById('wa-ai-action');
  if (!bar) return;
  if (!_waAi.action) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  const txt = document.getElementById('wa-ai-action-text');
  if (txt) txt.textContent = __('The AI wants to create') + ': ' + _waAi.action.tool + ' — ' + __('review the draft, then apply if you agree');
}

function _waAiDismissAction() {
  _waAi.action = null;
  _waAiPaintAction();
}

async function waAiApply() {
  if (!_waAi.action) return;
  const action = _waAi.action;
  const r = await DbClient.fetch('/api/wa-ai/apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: action.tool, params: action.params || {}, jid: _waInbox.jid || '' })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Action failed'), 'error'); return; }
  toast(r.quotationSend ? __('Document send queued for owner approval') : (r.message || __('Action applied')), 'success');
  _waAiDismissAction();
  if (typeof loadCollection === 'function') loadCollection('leads');
  if (typeof loadCollection === 'function') loadCollection('quotations');
  waQsLoad();
}

// ── Agent escalations (uncertainty gate) ────────────────────────
// Unsure auto-replies park here as open escalations; the owner types
// the answer, it goes to the customer and becomes approved knowledge.
let _waEsc = { list: [], loaded: false };

async function waEscLoad() {
  const r = await DbClient.fetch('/api/wa-ai/escalations');
  if (!r || !r.ok) return;
  _waEsc.list = Array.isArray(r.escalations) ? r.escalations : [];
  _waEsc.loaded = true;
  waEscRender();
}

function waEscRender() {
  const badge = document.getElementById('wa-esc-badge');
  const open = _waEsc.list.filter((e) => e.status === 'open').length;
  if (badge) {
    badge.textContent = open ? String(open) : '';
    badge.style.display = open ? 'inline-flex' : 'none';
  }
  const list = document.getElementById('wa-esc-list');
  if (!list) return;
  if (!_waEsc.list.length) {
    list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No pending questions')}</div>`;
    return;
  }
  list.innerHTML = _waEsc.list.map((e) => {
    const ctx = (e.context || []).map((t) => `<div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:3px;">${esc(String(t))}</div>`).join('');
    const statusColor = e.status === 'open' ? '#c62828' : '#6b7c71';
    const statusText = e.status === 'open' ? __('Open') : (e.status === 'answered' ? __('Answered') : __('Dismissed'));
    const canAnswer = e.status === 'open' || (e.status === 'answered' && e.sent === false);
    return `<div style="border:1px solid var(--border-color,#e2e8e4);border-radius:10px;padding:12px 14px;margin-top:10px;background:var(--bg-gray,#f8faf9);">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <strong style="font-size:13.5px;color:var(--text-main,#1a241d);">${esc(e.customerName || e.phone || '')}</strong>
        <span style="font-size:11.5px;color:var(--text-muted,#6b7c71);">${esc(e.phone || '')}</span>
        <span style="flex:1;"></span>
        <span style="font-size:11px;font-weight:700;color:${statusColor};">${statusText}</span>
      </div>
      <div style="font-size:12.5px;margin-top:8px;color:var(--text-main,#1a241d);"><b>${__('Original question')}:</b> ${esc(e.question || '')}</div>
      ${e.ownerQuestion ? `<div style="font-size:12.5px;margin-top:4px;color:#c62828;"><b>${__('What the agent needs from you')}:</b> ${esc(e.ownerQuestion)}</div>` : ''}
      ${e.draft ? `<div style="font-size:12.5px;margin-top:4px;color:var(--text-muted,#6b7c71);"><b>${__('Agent draft')}:</b> ${esc(e.draft)}</div>` : ''}
      ${ctx}
      ${canAnswer ? `
        <textarea id="wa-esc-answer-${e.id}" rows="2" dir="auto" placeholder="${__('Answer the customer')}"
          style="width:100%;box-sizing:border-box;margin-top:8px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;">${esc(e.answer || '')}</textarea>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
          <button class="btn-primary" onclick="waEscAnswer('${e.id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${e.status === 'answered' && e.sent === false ? __('Retry sending') : __('Send answer')}</button>
          ${e.status === 'open' ? `<button onclick="waEscDismiss('${e.id}')" style="padding:7px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:transparent;color:var(--text-main,#1a241d);font-size:12.5px;cursor:pointer;">${__('Dismiss')}</button>` : ''}
          <button onclick="waEscOpenChat('${e.jid}')" style="padding:7px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:transparent;color:var(--text-main,#1a241d);font-size:12.5px;cursor:pointer;">${__('Open chat')}</button>
        </div>` : ''}
    </div>`;
  }).join('');
}

async function waEscAnswer(id) {
  const ta = document.getElementById('wa-esc-answer-' + id);
  const answer = ta ? String(ta.value || '').trim() : '';
  if (!answer) { toast(__('Answer the customer'), 'warn'); return; }
  const r = await DbClient.fetch('/api/wa-ai/escalations/' + encodeURIComponent(id) + '/answer', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answer })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not send the answer'), 'error'); return; }
  if (r.sent === false) toast(__('Could not send the answer'), 'error');
  else toast(__('Answer sent to the customer'), 'success');
  waEscLoad();
}

async function waEscDismiss(id) {
  const r = await DbClient.fetch('/api/wa-ai/escalations/' + encodeURIComponent(id) + '/dismiss', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not send the answer'), 'error'); return; }
  waEscLoad();
}

function waEscOpenChat(jid) {
  if (typeof waInboxNotifyOpen === 'function') waInboxNotifyOpen(jid);
}

// The bell deep-link target: jump to the panel in the WhatsApp section.
function waEscFocus() {
  const el = document.getElementById('wa-esc-card');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// SSE: a new escalation rides the chat stream as { escalation }.
function _waEscEvent(d) {
  waEscLoad();
  if (d && d.status === 'open' && typeof addNotification === 'function') {
    const who = d.customerName || d.phone || '';
    addNotification('whatsapp', __('Agent escalation'),
      who + ' — ' + String(d.question || '').slice(0, 70), 'whatsapp:escalations', '');
  }
}

// ── Appointments (Phase 3) ──────────────────────────────────────
// The agent proposes demo/visit/pickup slots; they park as pending
// until the owner approves, edits or rejects them here. Approved
// rows mirror into the CRM activities log.
let _waAppt = { pending: [], upcoming: [], editing: '', rejecting: '' };

async function waApptLoad() {
  const r = await DbClient.fetch('/api/wa-appointments');
  if (!r || !r.ok) return;
  _waAppt.pending = Array.isArray(r.pending) ? r.pending : [];
  _waAppt.upcoming = Array.isArray(r.upcoming) ? r.upcoming : [];
  waApptRender();
}

function _waApptChip(kind) {
  const label = kind === 'demo' ? __('Demo') : kind === 'visit' ? __('Visit') : __('Pickup');
  const color = kind === 'demo' ? '#6a1b9a' : kind === 'visit' ? '#00695c' : '#ef6c00';
  return `<span class="wa-appt-chip" style="background:${color};">${esc(label)}</span>`;
}

function _waApptWhen(a) {
  return esc(String(a.date || '') + ' ' + String(a.time || ''));
}

function _waApptPendingRow(a) {
  const id = String(a.id);
  const editing = _waAppt.editing === id;
  const rejecting = _waAppt.rejecting === id;
  const detail = [a.address, a.workType, a.orderRef, a.items, a.branch, a.product, a.qty, a.notes].filter(Boolean).join(' — ');
  return `<div class="wa-appt-row">
    ${_waApptChip(a.kind)}
    <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(a.customerName || a.phone || '')}</strong>
    <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">${_waApptWhen(a)}</span>
    <span style="flex:1;"></span>
    <button class="btn-primary" onclick="waApptApprove('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Approve')}</button>
    <button onclick="waApptEditToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Edit')}</button>
    <button onclick="waApptRejectToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Reject')}</button>
    ${detail ? `<div style="flex-basis:100%;font-size:12px;color:var(--text-muted,#6b7c71);">${esc(detail)}</div>` : ''}
    ${editing ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap;">
        <input type="date" id="wa-appt-date-${id}" value="${esc(a.date || '')}" dir="ltr"
          style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
        <input type="time" id="wa-appt-time-${id}" value="${esc(a.time || '')}" dir="ltr"
          style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
        <button class="btn-primary" onclick="waApptEditSave('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Save')}</button>
        <button onclick="waApptEditCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
      </div>` : ''}
    ${rejecting ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:flex-start;">
        <textarea id="wa-appt-note-${id}" rows="2" dir="auto" placeholder="${__('Reject reason (optional)')}"
          style="flex:1;min-width:180px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;"></textarea>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <button class="btn-primary" onclick="waApptReject('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Confirm reject')}</button>
          <button onclick="waApptRejectCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
        </div>
      </div>` : ''}
  </div>`;
}

function waApptRender() {
  const badge = document.getElementById('wa-appt-badge');
  const n = _waAppt.pending.length;
  if (badge) {
    badge.textContent = n ? String(n) : '';
    badge.style.display = n ? 'inline-flex' : 'none';
  }
  const pend = document.getElementById('wa-appt-pending');
  if (pend) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Pending')}</div>`;
    pend.innerHTML = head + (_waAppt.pending.length
      ? _waAppt.pending.map(_waApptPendingRow).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No pending appointments')}</div>`);
  }
  const up = document.getElementById('wa-appt-upcoming');
  if (up) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Upcoming')}</div>`;
    up.innerHTML = head + (_waAppt.upcoming.length
      ? _waAppt.upcoming.map((a) => `<div class="wa-appt-row">
          ${_waApptChip(a.kind)}
          <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(a.customerName || a.phone || '')}</strong>
          <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">${_waApptWhen(a)}</span>
          <span style="flex:1;"></span>
          <button onclick="waEscOpenChat('${String(a.jid || '')}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Open chat')}</button>
        </div>`).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No upcoming appointments')}</div>`);
  }
}

function waApptEditToggle(id) { _waAppt.editing = String(id); _waAppt.rejecting = ''; waApptRender(); }
function waApptEditCancel() { _waAppt.editing = ''; waApptRender(); }
function waApptRejectToggle(id) { _waAppt.rejecting = String(id); _waAppt.editing = ''; waApptRender(); }
function waApptRejectCancel() { _waAppt.rejecting = ''; waApptRender(); }

async function waApptApprove(id) {
  const r = await DbClient.fetch('/api/wa-appointments/' + encodeURIComponent(id) + '/approve', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the appointment'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Appointment approved'), r.sent === false ? 'warn' : 'success');
  waApptLoad();
}

async function waApptReject(id) {
  const ta = document.getElementById('wa-appt-note-' + id);
  const note = ta ? String(ta.value || '').trim() : '';
  const r = await DbClient.fetch('/api/wa-appointments/' + encodeURIComponent(id) + '/reject', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the appointment'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Appointment rejected'), r.sent === false ? 'warn' : 'success');
  _waAppt.rejecting = '';
  waApptLoad();
}

async function waApptEditSave(id) {
  const d = document.getElementById('wa-appt-date-' + id);
  const t = document.getElementById('wa-appt-time-' + id);
  const r = await DbClient.fetch('/api/wa-appointments/' + encodeURIComponent(id), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: d ? d.value : '', time: t ? t.value : '' })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the appointment'), 'error'); return; }
  _waAppt.editing = '';
  toast(__('Appointment updated'), 'success');
  waApptLoad();
}

// SSE: an appointment change rides the chat stream as { appointment }.
function _waApptEvent() { waApptLoad(); }

// ── Quotation sends (Phase 6) ──────────────────────────────────
// No quotation reaches a customer until the owner approves the send
// here. Approve sends immediately (Arabic summary or PDF); Edit works
// before the decision; Reject sends nothing; a failed send stays
// approved with Retry. SSE only — no polling.
let _waQs = { pending: [], decided: [], editing: '', rejecting: '', showing: '' };

async function waQsLoad() {
  const r = await DbClient.fetch('/api/wa-quotation-sends');
  if (!r || !r.ok) return;
  _waQs.pending = Array.isArray(r.pending) ? r.pending : [];
  _waQs.decided = Array.isArray(r.decided) ? r.decided : [];
  waQsRender();
}

function _waQsDocChip(docType) {
  const label = docType === 'invoice' ? __('Invoice')
    : docType === 'receipt' ? __('Receipt')
    : docType === 'purchase-order' ? __('Purchase order')
    : __('Quotation');
  return `<span class="wa-appt-chip" style="background:#1565c0;">${esc(label)}</span>`;
}

function _waQsTypeChip(type) {
  const pdf = type === 'pdf';
  return `<span class="wa-appt-chip" style="background:${pdf ? '#c62828' : '#128c4b'};">${esc(pdf ? __('PDF') : __('Text'))}</span>`;
}

function _waQsStatusChip(s) {
  if (s.status === 'rejected') return `<span class="wa-appt-chip" style="background:#6b7c71;">${esc(__('Rejected'))}</span>`;
  if (s.sent === false) return `<span class="wa-appt-chip" style="background:#c62828;">${esc(__('Not sent'))}</span>`;
  return `<span class="wa-appt-chip" style="background:#2e7d32;">${esc(__('Sent'))}</span>`;
}

function _waQsPendingRow(s) {
  const id = String(s.id);
  const editing = _waQs.editing === id;
  const rejecting = _waQs.rejecting === id;
  const showing = _waQs.showing === id;
  return `<div class="wa-appt-row">
    ${_waQsDocChip(s.docType)}${_waQsTypeChip(s.sendType)}
    <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(s.customerName || s.phone || '')}</strong>
    <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">#${esc(String(s.quotationId || ''))} · ${esc(String(s.phone || ''))}</span>
    <span style="flex:1;"></span>
    ${s.sendType === 'pdf' ? `<button onclick="waQsReviewPDF('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Review PDF')}</button>` : ''}
    <button class="btn-primary" onclick="waQsApprove('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Approve')}</button>
    <button onclick="waQsEditToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Edit')}</button>
    <button onclick="waQsRejectToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Reject')}</button>
    <button onclick="waQsPreviewToggle('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${esc(showing ? __('Hide message') : __('Message preview'))}</button>
    ${showing ? `<div style="flex-basis:100%;font-size:12px;color:var(--text-main,#1a241d);white-space:pre-wrap;background:var(--bg-gray,#f8faf9);border:1px solid var(--border-color,#e2e8e4);border-radius:8px;padding:9px 11px;margin-top:6px;">${esc(String(s.messageText || ''))}</div>` : ''}
    ${editing ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:flex-start;flex-wrap:wrap;">
        <select id="wa-qs-type-${id}" style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
          <option value="text"${s.sendType !== 'pdf' ? ' selected' : ''}>${esc(__('Text'))}</option>
          <option value="pdf"${s.sendType === 'pdf' ? ' selected' : ''}>${esc(__('PDF'))}</option>
        </select>
        <input id="wa-qs-phone-${id}" type="tel" dir="ltr" value="${esc(String(s.phone || ''))}" placeholder="${esc(__('Client phone number'))}"
          style="padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
        <textarea id="wa-qs-msg-${id}" rows="4" dir="auto"
          style="flex:1;min-width:200px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;">${esc(String(s.messageText || ''))}</textarea>
        <div style="display:flex;gap:6px;">
          <button class="btn-primary" onclick="waQsEditSave('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Save')}</button>
          <button onclick="waQsEditCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
        </div>
      </div>` : ''}
    ${rejecting ? `
      <div style="flex-basis:100%;display:flex;gap:8px;margin-top:8px;align-items:flex-start;">
        <textarea id="wa-qs-note-${id}" rows="2" dir="auto" placeholder="${esc(__('Reject reason (optional)'))}"
          style="flex:1;min-width:180px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;resize:vertical;font-family:inherit;"></textarea>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <button class="btn-primary" onclick="waQsReject('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Confirm reject')}</button>
          <button onclick="waQsRejectCancel()" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Cancel')}</button>
        </div>
      </div>` : ''}
  </div>`;
}

function _waQsDecidedRow(s) {
  const id = String(s.id);
  const retry = s.status === 'approved' && s.sent === false;
  return `<div class="wa-appt-row">
    ${_waQsDocChip(s.docType)}${_waQsTypeChip(s.sendType)}
    ${_waQsStatusChip(s)}
    <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(s.customerName || s.phone || '')}</strong>
    <span style="font-size:12.5px;color:var(--text-muted,#6b7c71);">#${esc(String(s.quotationId || ''))}</span>
    <span style="flex:1;"></span>
    ${retry ? `<button class="btn-primary" onclick="waQsRetry('${id}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;">${__('Retry sending')}</button>` : ''}
    <button onclick="waEscOpenChat('${esc(String(s.jid || ''))}')" style="padding:7px 14px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${__('Open chat')}</button>
  </div>`;
}

function waQsRender() {
  const badge = document.getElementById('wa-qs-badge');
  const n = _waQs.pending.length;
  if (badge) {
    badge.textContent = n ? String(n) : '';
    badge.style.display = n ? 'inline-flex' : 'none';
  }
  const pend = document.getElementById('wa-qs-pending');
  if (pend) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Pending')}</div>`;
    pend.innerHTML = head + (_waQs.pending.length
      ? _waQs.pending.map(_waQsPendingRow).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No pending document sends')}</div>`);
  }
  const rec = document.getElementById('wa-qs-recent');
  if (rec) {
    const head = `<div style="font-size:12px;font-weight:700;color:var(--text-muted,#6b7c71);">${__('Recent')}</div>`;
    rec.innerHTML = head + (_waQs.decided.length
      ? _waQs.decided.map(_waQsDecidedRow).join('')
      : `<div style="font-size:12.5px;color:var(--text-muted,#6b7c71);padding:4px 0;">${__('No recent document sends')}</div>`);
  }
}

function waQsPreviewToggle(id) { _waQs.showing = _waQs.showing === String(id) ? '' : String(id); waQsRender(); }
function waQsEditToggle(id) { _waQs.editing = String(id); _waQs.rejecting = ''; waQsRender(); }
function waQsEditCancel() { _waQs.editing = ''; waQsRender(); }
function waQsRejectToggle(id) { _waQs.rejecting = String(id); _waQs.editing = ''; waQsRender(); }
function waQsRejectCancel() { _waQs.rejecting = ''; waQsRender(); }

async function waQsApprove(id) {
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id) + '/approve', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the document send'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Document send approved'), r.sent === false ? 'warn' : 'success');
  waQsLoad();
}

async function waQsReject(id) {
  const ta = document.getElementById('wa-qs-note-' + id);
  const note = ta ? String(ta.value || '').trim() : '';
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id) + '/reject', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the document send'), 'error'); return; }
  toast(__('Document send rejected'), 'success');
  _waQs.rejecting = '';
  waQsLoad();
}

async function waQsEditSave(id) {
  const t = document.getElementById('wa-qs-type-' + id);
  const p = document.getElementById('wa-qs-phone-' + id);
  const m = document.getElementById('wa-qs-msg-' + id);
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id), {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sendType: t ? t.value : 'text', phone: p ? p.value : '', messageText: m ? m.value : '' })
  });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the document send'), 'error'); return; }
  _waQs.editing = '';
  toast(__('Document send updated'), 'success');
  waQsLoad();
}

async function waQsRetry(id) {
  const r = await DbClient.fetch('/api/wa-quotation-sends/' + encodeURIComponent(id) + '/retry', { method: 'POST' });
  if (!r || !r.ok) { toast((r && r.error) || __('Could not update the document send'), 'error'); return; }
  toast(r.sent === false ? __('Failed to send to the customer') : __('Sent'), r.sent === false ? 'warn' : 'success');
  waQsLoad();
}

// Review the exact PDF bytes that Approve will send: the shared
// /api/pdf/<kind>/:id route uses the same builder + filename as the send
// gate, so what the owner sees here is byte-for-byte what the customer
// receives. The token travels in the header (never in the URL).
async function waQsReviewPDF(id) {
  const s = (_waQs.pending || []).find(x => String(x.id) === String(id));
  if (!s) return;
  const kind = s.docType || 'quotation';
  const docId = s.quotationId;
  let r;
  try {
    r = await fetch('/api/pdf/' + kind + '/' + encodeURIComponent(docId), {
      headers: { 'x-auth-token': (typeof DbClient !== 'undefined' && DbClient.getToken) ? DbClient.getToken() : '' }
    });
  } catch (_) { toast(__('Failed to load the PDF'), 'error'); return; }
  if (!r || !r.ok) {
    toast(r && r.status === 404 ? __('Document not found — it may have been deleted') : __('Failed to load the PDF'), 'error');
    return;
  }
  const blob = await r.blob();
  const cd = r.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename="?(.+?)"?$/);
  const fname = m ? m[1] : (kind + '_' + docId + '.pdf');
  const url = URL.createObjectURL(blob);
  waQsPdfClose(); // never stack two overlays
  const ov = document.createElement('div');
  ov.id = 'wa-qs-pdf-overlay';
  ov.style.cssText = 'position:fixed;inset:0;z-index:var(--z-float,13500);background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;';
  ov.innerHTML = `<div style="background:var(--card-bg,#fff);border-radius:14px;width:min(1000px,100%);height:min(88vh,900px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.35);">
      <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--border-color,#e2e8e4);flex-wrap:wrap;">
        <strong style="font-size:13px;color:var(--text-main,#1a241d);">${esc(__('PDF preview'))}</strong>
        <span style="font-size:12px;color:var(--text-muted,#6b7c71);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:40vw;">${esc(fname)}</span>
        <span style="flex:1;"></span>
        <a href="${url}" download="${esc(fname)}" target="_blank" rel="noopener" style="padding:7px 12px;border-radius:7px;font-size:12.5px;border:1px solid var(--border-color,#e2e8e4);color:var(--text-main,#1a241d);text-decoration:none;">${esc(__('Open in new tab'))}</a>
        <button onclick="waQsPdfClose()" style="padding:7px 12px;border-radius:7px;font-size:12.5px;cursor:pointer;border:1px solid var(--border-color,#e2e8e4);background:transparent;color:var(--text-main,#1a241d);">${esc(__('Close'))}</button>
      </div>
      <iframe src="${url}" style="flex:1;border:none;width:100%;background:#fff;" title="${esc(__('PDF preview'))}"></iframe>
    </div>`;
  ov.addEventListener('mousedown', e => { if (e.target === ov) waQsPdfClose(); });
  window._waQsPdfUrl = url;
  document.body.appendChild(ov);
}

function waQsPdfClose() {
  const ov = document.getElementById('wa-qs-pdf-overlay');
  if (ov) ov.remove();
  if (window._waQsPdfUrl) {
    try { URL.revokeObjectURL(window._waQsPdfUrl); } catch (_) {}
    window._waQsPdfUrl = '';
  }
}

// SSE: a document-send change rides the chat stream as { quotationSend }.
function _waQsEvent(d) { waQsLoad(); }

function renderWhatsApp(container) {
  container.innerHTML = `
    <div id="wa-inbox-wrap">
      <div id="wa-local-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#e2e8e4);border-radius:14px;padding:18px 22px;box-shadow:0 6px 24px rgba(0,0,0,.08);margin-bottom:20px;">
        <div id="wa-local-body">${_waLocalBody()}</div>
        <div id="wa-inbox-vertical-resizer" title="${__('Drag to resize height')}" role="separator" aria-orientation="horizontal" aria-label="${__('Drag to resize height')}"></div>
      </div>
      <div id="wa-campaign-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#25D366;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('megaphone')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Campaigns')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Promotions and notifications to a group of customers')}</div>
          </div>
          <button class="btn-primary" onclick="waCampaignOpen()" style="padding:9px 16px;border-radius:8px;font-size:13px;cursor:pointer;">${__('New campaign')}</button>
        </div>

        <div id="wa-camp-compose" style="display:none;margin-top:16px;padding-top:16px;border-top:1px solid var(--border-color,#e2e8e4);">
          <div class="wa-camp-grid">
            <div>
              <div style="font-size:13px;font-weight:700;color:var(--text-main,#1a241d);margin-bottom:8px;">${__('Recipients')}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <input id="wa-camp-search" type="text" placeholder="${__('Search customers...')}" oninput="waCampFilter()"
                  style="flex:1;min-width:140px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;outline:none;">
                <select id="wa-camp-label-filter" onchange="waCampLabelChanged()"
                  style="padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;"></select>
              </div>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
                <button id="wa-camp-toggle-all" onclick="waCampToggleAll()" style="padding:5px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:7px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:12px;cursor:pointer;">${__('Select all')}</button>
                <span id="wa-camp-count" style="font-size:12px;color:var(--text-muted,#6b7c71);"></span>
                <span id="wa-camp-cap" class="wa-camp-cap"></span>
              </div>
              <div id="wa-camp-list" class="wa-camp-list"></div>
            </div>
            <div>
              <div style="font-size:13px;font-weight:700;color:var(--text-main,#1a241d);margin-bottom:8px;">${__('Message')}</div>
              <textarea id="wa-camp-text" rows="5" dir="auto" placeholder="${__('Write your promotion...')}"
                style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13px;outline:none;resize:vertical;font-family:inherit;"></textarea>
              <select id="wa-camp-product" style="width:100%;margin-top:8px;padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;"></select>
              <div style="display:flex;align-items:center;gap:8px;margin-top:10px;">
                <label for="wa-camp-delay" style="font-size:12.5px;color:var(--text-main,#1a241d);">${__('Delay (seconds)')}</label>
                <input id="wa-camp-delay" type="number" value="5" min="2" max="30" step="1"
                  style="width:70px;padding:7px 9px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:13px;outline:none;">
              </div>
              <div class="wa-camp-warn">${__('This engine is unofficial: bulk sends may trigger WhatsApp restrictions. Batches are capped at 50 with a delay between messages.')}</div>
              <div style="display:flex;gap:8px;margin-top:12px;">
                <button class="btn-primary" onclick="waCampaignSend()" style="padding:10px 18px;border-radius:8px;font-size:13.5px;cursor:pointer;">${__('Send campaign')}</button>
                <button onclick="waCampaignOpen()" style="padding:10px 14px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:transparent;color:var(--text-main,#1a241d);font-size:13px;cursor:pointer;">${__('Cancel')}</button>
              </div>
            </div>
          </div>
        </div>

        <div id="wa-camp-progress" style="display:none;margin-top:16px;padding-top:16px;border-top:1px solid var(--border-color,#e2e8e4);">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span id="wa-camp-status" style="font-size:13px;font-weight:700;color:var(--text-main,#1a241d);"></span>
            <span style="flex:1;"></span>
            <button id="wa-camp-stop-btn" onclick="waCampaignStop()" style="padding:6px 14px;border:1px solid #e5b4b4;border-radius:7px;background:rgba(220,60,60,.08);color:#c62828;font-size:12.5px;cursor:pointer;">${__('Stop')}</button>
          </div>
          <div class="wa-camp-track"><div id="wa-camp-bar" class="wa-camp-bar"></div></div>
          <div id="wa-camp-recipients" class="wa-camp-recipients"></div>
        </div>

        <div id="wa-camp-history" style="margin-top:14px;"></div>
      </div>
      <div id="wa-ai-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#7c3aed,#25D366);display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;"><span style="display:flex;transform:scale(1.35);">${icon('sparkles')}</span></div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('AI assistant')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Draft replies, follow-ups and order confirmations in your CRM')}</div>
          </div>
          <select id="wa-ai-mode" onchange="waAiSaveConfig()"
            style="padding:8px 10px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--card-bg,#fff);color:var(--text-main,#1a241d);font-size:12.5px;">
            <option value="off">${__('Off')}</option>
            <option value="suggest">${__('Suggest replies')}</option>
            <option value="auto">${__('Auto-reply')}</option>
          </select>
          <button class="btn-primary" onclick="waAiSaveConfig()" style="padding:8px 14px;border-radius:8px;font-size:12.5px;cursor:pointer;">${__('Save settings')}</button>
        </div>
        <textarea id="wa-ai-prompt" rows="2" dir="auto" placeholder="${__('AI instructions for your business')}"
          style="width:100%;box-sizing:border-box;margin-top:12px;padding:10px 12px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:12.5px;outline:none;resize:vertical;font-family:inherit;"></textarea>
        <div id="wa-ai-status" style="font-size:11.5px;color:var(--text-muted,#6b7c71);margin-top:6px;"></div>
      </div>
      <div id="wa-esc-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#c62828;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('sparkles')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Agent escalations')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Questions the AI is not sure about come here for your answer')}</div>
          </div>
          <span id="wa-esc-badge" style="display:none;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#c62828;color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center;"></span>
        </div>
        <div id="wa-esc-list" style="margin-top:6px;"></div>
      </div>
      <div id="wa-qr-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#128c4b;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('message-circle')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Quick replies')} <span id="wa-qr-count" style="font-size:12px;font-weight:600;color:var(--text-muted,#6b7c71);"></span></div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Saved replies you can drop into any chat by typing /')}</div>
          </div>
          <button class="btn-primary" onclick="waQrOpenEditor()" style="padding:9px 16px;border-radius:8px;font-size:13px;cursor:pointer;">${__('Add reply')}</button>
        </div>
        <div style="margin-top:12px;">
          <input id="wa-qr-search" type="text" dir="auto" autocomplete="off" placeholder="${__('Search replies...')}" oninput="waQrRenderPanel()"
            style="width:100%;box-sizing:border-box;padding:9px 11px;border:1px solid var(--border-color,#e2e8e4);border-radius:8px;background:var(--bg-gray,#f8faf9);color:var(--text-main,#1a241d);font-size:13px;outline:none;">
        </div>
        <div id="wa-qr-list" style="margin-top:6px;"></div>
      </div>
      <div id="wa-appt-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#6a1b9a;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('calendar')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Appointments')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Demos, visits and pickups the AI proposed — approve them to confirm')}</div>
          </div>
          <span id="wa-appt-badge" style="display:none;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#6a1b9a;color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center;"></span>
        </div>
        <div id="wa-appt-pending" style="margin-top:6px;"></div>
        <div id="wa-appt-upcoming" style="margin-top:12px;border-top:1px solid var(--border-color,#e2e8e4);padding-top:10px;"></div>
      </div>
      <div id="wa-qs-card" class="wa-camp-card">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="width:44px;height:44px;border-radius:50%;background:#128c4b;display:flex;align-items:center;justify-content:center;color:#fff;flex:0 0 44px;">${icon('document')}</div>
          <div style="flex:1;min-width:200px;text-align:start;">
            <div style="font-size:15px;font-weight:700;color:var(--text-main,#1a241d);">${__('Document sends')}</div>
            <div style="font-size:12px;color:var(--text-muted,#6b7c71);margin-top:2px;">${__('Quotations, invoices, receipts and purchase orders waiting for your approval before they reach the customer')}</div>
          </div>
          <span id="wa-qs-badge" style="display:none;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#128c4b;color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center;"></span>
        </div>
        <div id="wa-qs-pending" style="margin-top:6px;"></div>
        <div id="wa-qs-recent" style="margin-top:12px;border-top:1px solid var(--border-color,#e2e8e4);padding-top:10px;"></div>
      </div>
      <div id="wa-biz-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#e2e8e4);border-radius:14px;padding:18px 22px;box-shadow:0 6px 24px rgba(0,0,0,.08);margin-bottom:20px;">
        <div id="wa-biz-body">${_waBizBody()}</div>
      </div>
      <div id="wa-launch-card" style="background:var(--card-bg,#fff);border:1px solid var(--border-color,#e2e8e4);border-radius:14px;padding:18px 22px;box-shadow:0 6px 24px rgba(0,0,0,.08);text-align:center;">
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
  waCampaignsLoad();
  waAiLoadConfig();
  waEscLoad();
  _waQrWire();
  waQrLoad();
  waApptLoad();
  waQsLoad();
  waLocalLoad().then(_waLocalPaint).then(() => {
    _waInboxResyncOpen();
    // A chat requested from a bell click or the CRM while we were
    // rendering — the person's name travels with it.
    const pending = _waInbox.pendingJid;
    if (pending) { _waInbox.pendingJid = ''; waInboxOpen(pending, _waInbox.pendingName||''); _waInbox.pendingName = ''; }
  });
  waLocalStream();
}

// The badge must be right before anyone opens the section: load the
// list once on sign-in and let the stream keep it fresh — no polling.
function waInboxInit() {
  waInboxLoad().catch(() => {});
  waLocalStream().catch(() => {});
}
if (window.DbClient && typeof DbClient.getToken === 'function' && DbClient.getToken()) {
  waInboxInit();
}
