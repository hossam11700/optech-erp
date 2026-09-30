let waState = { conversations: [], messages: [], selectedPhone: null, customer: null, replyingTo: null, typing: {}, quickReplies: [], stats: null, filter: 'all', searchQuery: '', searchResults: [], chatSearchQuery: '' };
let waPollTimer = null;
let waSyncTimer = null;
let waStatusTimer = null;
let waQrPollTimer = null;
let waRecorder = null;
let waRecordingChunks = [];
let waContactsFetched = false;
// Delta-poll watermark = server clock at the previous poll (echoed by /sync as
// serverNow). Must NOT be derived from stored message timestamps: WhatsApp
// stamps come from each sender's device clock, so a backdated/late message
// with a stamp >= watermark was silently invisible to the poll until a full
// refresh (the "رسايل مش بتوصل" drift bug).
let waLastSyncTs = 0;
let waLastSyncTotal = 0;

function _waNormalizePhone(p) {
  if (!p) return '';
  return String(p).replace(/@c\.us$|@lid$/i, '').replace(/[^0-9]/g, '').replace(/^0+/, '');
}

function _waMsgText(m) {
  if (!m) return '';
  if (m.text || m.body) return m.text || m.body;
  if (m.content && typeof m.content === 'object') {
    if (m.content.text) return m.content.text;
    if (m.content.caption) return m.content.caption;
    if (m.content.type === 'image') return m.content.filename || 'Photo';
    if (m.content.type === 'video') return m.content.filename || 'Video';
    if (m.content.type === 'audio') return 'Voice message';
    if (m.content.type === 'document') return m.content.filename || 'Document';
    if (m.content.type === 'sticker') return 'Sticker';
    if (m.content.type === 'location') return 'Location';
    if (m.content.type === 'contact') return 'Contact';
  }
  return '';
}

function _waNormalizeTs(ts) {
  if (!ts) return 0;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  return ts > 9999999999 ? ts : ts * 1000;
}

function _waSortConversations() {
  waState.conversations.sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
  });
}

function _waNotifySound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(800, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(600, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.3);
  } catch (_) {}
}

function _waAvatar(name, size) {
  size = size || 48;
  const initial = (name || '?').charAt(0).toUpperCase();
  const colors = ['#25d366','#128c7e','#075e54','#34b7f1','#7ac70c','#cb4b4b','#df6b0c','#d33939','#4463b0','#4a9c49'];
  const idx = (name || '').split('').reduce((a,c)=>a+c.charCodeAt(0),0) % colors.length;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size/2}" cy="${size/2}" r="${size/2}" fill="${colors[idx]}"/><text x="${size/2}" y="${size/2+size*0.02}" text-anchor="middle" dominant-baseline="central" font-family="system-ui" font-size="${size*0.45}" font-weight="700" fill="#fff">${initial}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function _waConvAvatar(c, size) {
  size = size || 48;
  if (c.contactProfilePic) return c.contactProfilePic;
  return _waAvatar(c.name || c.phone, size);
}

function _waTime(ts) {
  if (!ts) return '';
  let d;
  if (typeof ts === 'string') { d = new Date(ts); }
  else if (ts > 9999999999) { d = new Date(ts); }
  else { d = new Date(ts * 1000); }
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit' });
}

function _waFormatPhone(p) {
  if (!p) return '';
  const digits = p.replace(/@c\.us$|@lid$/i, '').replace(/[^0-9]/g, '');
  if (digits.length === 12) return '+' + digits.slice(0,2) + ' ' + digits.slice(2,5) + ' ' + digits.slice(5,8) + ' ' + digits.slice(8);
  if (digits.length === 11) return '+' + digits.slice(0,1) + ' ' + digits.slice(1,4) + ' ' + digits.slice(4,7) + ' ' + digits.slice(7);
  if (digits.length === 10) return digits.slice(0,3) + ' ' + digits.slice(3,6) + ' ' + digits.slice(6);
  return p;
}

function _waIsLid(c) {
  if (!c) return false;
  return c.isLid === true || String(c.phone || '').includes('@lid');
}

function _waDisplayName(c) {
  if (!c) return '';
  const rawName = (c.customer && c.customer.name) || c.contactName || c.name || '';
  const lidDigits = _waIsLid(c) ? String(c.phone || '').replace(/@lid$/i, '').replace(/[^0-9]/g, '') : '';
  // Reject rawName if it is empty, equals the raw phone, or is just the LID digits.
  if (rawName && rawName !== c.phone && rawName !== lidDigits) return rawName;
  if (_waIsLid(c)) return 'WhatsApp contact';
  return _waFormatPhone(c.phone) || 'Unknown contact';
}

function _waDisplayPhone(c) {
  if (!c) return '';
  if (c.customer && c.customer.phone) return _waFormatPhone(c.customer.phone);
  if (_waIsLid(c)) return '';
  return _waFormatPhone(c.phone);
}

function _waAvatarColor(name) {
  const colors = ['#25d366','#128c7e','#075e54','#34b7f1','#7ac70c','#cb4b4b','#df6b0c','#d33939','#4463b0','#4a9c49'];
  const idx = (name || '').split('').reduce((a,c)=>a+c.charCodeAt(0),0) % colors.length;
  return colors[idx];
}

function _waToggleEmoji() {
  const panel = document.getElementById('wa-emoji-panel');
  if (!panel) return;
  if (panel.style.display === 'flex') {
    panel.style.display = 'none';
    return;
  }
  const emojis = ['😀','😂','🥲','😍','🤩','😘','😎','🤔','😅','😢','😭','😡','🥺','🙏','👍','👎','❤️','🔥','💯','✅','🎉','👏','💪','🤝','🫶','😘','😮','🤫','🤡','💀','👻','🥳','😇','🫡','🤦','🤷','💪','🎯','⭐','🌟','💎','🔔','📌','📎','💡','📌','🔥','💰','🛒','📝','📞','📱','💻','🏥','🔧','🏠','✈️','🚗','📅','⏰','🎵','🎶','☕','🍕','🎂','🌺','🌈','☀️','🌙','⛈️','❄️','🌍','🗺️','🏳️','🏁'];
  panel.innerHTML = `<div class="wa-emoji-grid">${emojis.map(e => `<span class="wa-emoji-item" onclick="_waInsertEmoji('${e}')">${e}</span>`).join('')}</div>`;
  panel.style.display = 'flex';
}

function _waShowContextMenu(e, msgId) {
  e.preventDefault();
  e.stopPropagation();
  const msg = waState.messages.find(m => m.id === msgId);
  if (!msg) return;
  const menu = document.getElementById('wa-context-menu');
  if (!menu) return;
  const isOut = _waIsOutgoing(msg);
  menu.innerHTML = `
    <div class="wa-ctx-item" onclick="_waReplyTo('${esc(msgId)}');_waHideContextMenu();"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg> Reply</div>
    <div class="wa-ctx-item" onclick="_waCopyMsg('${esc(msgId)}');_waHideContextMenu();"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy</div>
    <div class="wa-ctx-item" onclick="_waToggleStar('${esc(msgId)}');_waHideContextMenu();"><svg viewBox="0 0 24 24" fill="${msg.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> ${msg.starred ? 'Unstar' : 'Star'}</div>
    <div class="wa-ctx-item" onclick="_waShowStarredMessages();_waHideContextMenu();"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14l-5-4.87 6.91-1.01L12 2z"/></svg> Starred Messages</div>
    ${isOut ? `<div class="wa-ctx-item wa-ctx-danger" onclick="_waDeleteMsg('${esc(msgId)}');_waHideContextMenu();"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg> Delete</div>` : ''}
  `;
  menu.style.display = 'block';
  menu.style.left = Math.min(e.clientX, window.innerWidth - 160) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - 120) + 'px';
}

function _waHideContextMenu() {
  const menu = document.getElementById('wa-context-menu');
  if (menu) menu.style.display = 'none';
}

function _waCopyMsg(id) {
  const msg = waState.messages.find(m => m.id === id);
  if (!msg) return;
  navigator.clipboard.writeText(_waMsgText(msg)).catch(() => {});
}

async function _waToggleStar(msgId) {
  try {
    const res = await DbClient.fetch(`/api/whatsapp/messages/${encodeURIComponent(msgId)}/star`, { method: 'POST' });
    if (res.ok) {
      const msg = waState.messages.find(m => m.id === msgId);
      if (msg) msg.starred = res.starred;
      _waRenderMessages();
    }
  } catch (e) { console.warn('[WA] star error', e); }
}

async function _waShowStarredMessages() {
  const panel = document.getElementById('wa-customer-panel');
  if (!panel) return;
  panel.innerHTML = '<div class="wa-empty" style="padding:40px 0;"><div class="wa-qr-spinner"></div>Loading starred messages...</div>';
  try {
    const res = await DbClient.fetch('/api/whatsapp/starred');
    if (!res.ok || !res.messages.length) {
      panel.innerHTML = '<div class="wa-empty" style="padding:40px 0;">No starred messages</div>';
      return;
    }
    const msgsHtml = res.messages.map(m => {
      const phone = m.from !== 'linked_device' ? m.from : m.to;
      const phoneDisplay = _waFormatPhone(phone);
      const text = _waMsgText(m) || m.type || 'message';
      const time = _waTime(m.timestamp);
      return `<div class="wa-starred-item" onclick="_waGoToStarredMessage('${esc(m.id)}','${esc(phone)}')">
        <div class="wa-starred-phone">${esc(phoneDisplay)}</div>
        <div class="wa-starred-text">${esc(text).slice(0, 100)}</div>
        <div class="wa-starred-time">${time}</div>
      </div>`;
    }).join('');
    panel.innerHTML = `
      <div class="wa-customer-header">
        <div class="wa-customer-name">⭐ Starred Messages</div>
      </div>
      <div class="wa-starred-list">${msgsHtml}</div>
    `;
  } catch (e) {
    panel.innerHTML = '<div class="wa-empty" style="padding:40px 0;">Error loading starred messages</div>';
  }
}

function _waGoToStarredMessage(msgId, phone) {
  _waSelectConv(phone);
  setTimeout(() => {
    const el = document.querySelector(`.wa-message[data-id="${CSS.escape(msgId)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('wa-msg-highlight');
      setTimeout(() => el.classList.remove('wa-msg-highlight'), 2000);
    }
  }, 500);
}

function _waDeleteMsg(id) {
  if (!confirm('Delete this message?')) return;
  waState.messages = waState.messages.filter(m => m.id !== id);
  _waRenderMessages();
}

function _waInsertEmoji(emoji) {
  const input = document.getElementById('wa-send-input');
  if (!input) return;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
  input.selectionStart = input.selectionEnd = start + emoji.length;
  input.focus();
  const panel = document.getElementById('wa-emoji-panel');
  if (panel) panel.style.display = 'none';
}

function _waToggleChatSearch() {
  const bar = document.getElementById('wa-chat-search');
  if (!bar) return;
  if (bar.style.display === 'flex') {
    bar.style.display = 'none';
    waState.chatSearchQuery = '';
    _waRenderMessages();
    return;
  }
  bar.style.display = 'flex';
  const input = document.getElementById('wa-chat-search-input');
  if (input) input.focus();
}

function _waChatSearch(query) {
  waState.chatSearchQuery = query || '';
  _waRenderMessages();
}

function _waDateLabel(ts) {
  if (!ts) return '';
  let d;
  if (typeof ts === 'string') { d = new Date(ts); }
  else if (ts > 9999999999) { d = new Date(ts); }
  else { d = new Date(ts * 1000); }
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = today - msgDay;
  if (diff < 86400000 && diff >= 0) return 'TODAY';
  if (diff >= 86400000 && diff < 172800000) return 'YESTERDAY';
  return d.toLocaleDateString([], { day: '2-digit', month: 'long', year: 'numeric' }).toUpperCase();
}

function _waSafeMediaUrl(u) {
  if (!u) return '';
  const s = String(u);
  if (s.startsWith('/') || s.startsWith('./') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('data:image/')) return s;
  return '#';
}

function _waMediaPreview(m) {
  if (!m.mediaPath) return '';
  const mime = m.mediaMime || '';
  const path = _waSafeMediaUrl(m.mediaPath);
  const ext = path.split('.').pop().toLowerCase();

  const isImg = mime.startsWith('image/') || ['jpg','jpeg','png','gif','webp'].includes(ext);
  const isAudio = mime.startsWith('audio/') || ['mp3','wav','ogg','m4a','webm'].includes(ext) || m.type === 'ptt' || m.type === 'audio';
  const isVideo = mime.startsWith('video/') || ['mp4','webm','ogg'].includes(ext);

  if (isImg) return `<img src="${esc(path)}" class="wa-media-img" alt="" onclick="window.open('${esc(path)}','_blank')">`;
  if (isAudio) return `<audio src="${esc(path)}" class="wa-media-audio" controls preload="none"></audio>`;
  if (isVideo) return `<video src="${esc(path)}" class="wa-media-video" controls preload="none"></video>`;
  const iconSvg = (mime.includes('pdf') || ext === 'pdf')
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
  return `<a href="${esc(path)}" target="_blank" class="wa-media-file">${iconSvg} ${esc(m.filename || 'File')}</a>`;
}

async function _waFetchConversations() {
  try {
    const filter = waState.filter || 'all';
    const res = await DbClient.fetch(`/api/whatsapp/conversations?filter=${filter}`);
    if (res.ok) {
      waState.conversations = (res.conversations || []).map(c => ({
        ...c,
        lastMessageAt: _waNormalizeTs(c.lastMessageAt)
      }));
      _waSortConversations();
    }
    if (!waContactsFetched) {
      const missingNames = waState.conversations.filter(c => !c.contactName && !c.customer);
      if (missingNames.length > 0) {
        try {
          const bulkRes = await DbClient.fetch('/api/whatsapp/linked-device/contacts-bulk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phones: missingNames.map(c => c.phone) })
          });
          if (bulkRes.ok && bulkRes.contacts) {
            for (const c of waState.conversations) {
              const ci = bulkRes.contacts[c.phone];
              if (ci) {
                if (ci.pushname) { c.contactName = ci.pushname; c.name = ci.pushname; }
                if (ci.profilePic) c.contactProfilePic = ci.profilePic;
              }
            }
          }
  } catch (_) {}
        waContactsFetched = true;
      } else {
        waContactsFetched = true;
      }
    }
  } catch (e) { console.warn('[WA] fetch convs error', e); }
}

async function _waFetchMessages(phone) {
  try {
    const res = await DbClient.fetch(`/api/whatsapp/conversation/${encodeURIComponent(phone)}`);
    if (res.ok) {
      waState.messages = res.messages || [];
      waState.customer = res.customer || null;
      const c = waState.conversations.find(c => c.phone === phone);
      if (c) {
        if (res.contactName && !c.contactName) c.contactName = res.contactName;
        if (res.contactProfilePic && !c.contactProfilePic) c.contactProfilePic = res.contactProfilePic;
      }
    }
  } catch (e) { console.warn('[WA] fetch msgs error', e); }
}

async function _waFetchTyping() {
  try {
    const res = await DbClient.fetch('/api/whatsapp/typing/status');
    if (res.ok) waState.typing = res.typing || {};
  } catch (_) {}
}

async function _waFastSync() {
  try {
    const res = await DbClient.fetch(`/api/whatsapp/sync?lastTs=${waLastSyncTs}`);
    if (!res.ok) return;
    const { totalCount, newCount, newMsgs, convSummaries, serverNow } = res;
    let hasUpdates = false;
    if (waLastSyncTotal > 0 && totalCount > waLastSyncTotal && newCount > 0) {
      if (waState.selectedPhone && newMsgs && newMsgs.length) {
        const selNorm = _waNormalizePhone(waState.selectedPhone);
        const myNew = newMsgs.filter(m => {
          const p = m.direction === 'incoming' || m.direction === 'in' ? m.from : m.to;
          return p && _waNormalizePhone(p) === selNorm;
        });
        if (myNew.length) {
          for (const m of myNew) {
            if (!waState.messages.find(x => x.id === m.id)) waState.messages.push(m);
          }
          _waRenderMessages();
          _waScrollBottom();
          hasUpdates = true;
        }
      }
      _waNotifySound();
    }
    if (convSummaries) {
      let matched = 0, added = 0, updated = 0;
      for (const [phone, info] of Object.entries(convSummaries)) {
        const normPhone = _waNormalizePhone(phone);
        const c = waState.conversations.find(x => _waNormalizePhone(x.phone) === normPhone);
        if (c) {
          matched++;
          const normTs = _waNormalizeTs(info.lastMessageAt);
          if (normTs > (c.lastMessageAt || 0)) {
            c.lastMessageAt = normTs;
            updated++;
            hasUpdates = true;
          }
          if (info.lastMessage) c.lastMessage = info.lastMessage;
          if (info.unread != null) c.unread = info.unread;
          if (info.name && !c.contactName) c.contactName = info.name;
          if (info.contactProfilePic && !c.contactProfilePic) c.contactProfilePic = info.contactProfilePic;
        } else {
          const normTs = _waNormalizeTs(info.lastMessageAt);
          waState.conversations.push({ phone, name: info.name || phone, customer: null, contactName: info.name, contactProfilePic: info.contactProfilePic, ...info, lastMessageAt: normTs, status: 'open', tags: [], pinned: false, archived: false, muted: false });
          added++;
          hasUpdates = true;
        }
      }
      _waSortConversations();
      _waRenderConvList();
      if (waState.selectedPhone) _waRenderChatHeader();
    }
    waLastSyncTs = (typeof serverNow === 'number' && serverNow > 0) ? serverNow : Date.now();
    waLastSyncTotal = totalCount;
  } catch (e) { console.warn('[WA] sync error', e); }
}

async function _waFullPoll(silent) {
  const prevTotal = waState.conversations.reduce((s, c) => s + (c.unread || 0), 0);
  await _waFetchConversations();
  const newTotal = waState.conversations.reduce((s, c) => s + (c.unread || 0), 0);
  if (newTotal > prevTotal && !silent) _waNotifySound();
  if (waState.selectedPhone) {
    await _waFetchMessages(waState.selectedPhone);
  }
  await _waFetchTyping();
  _waRenderConvList();
  if (waState.selectedPhone) _waRenderMessages();
  if (waState.selectedPhone) _waRenderCustomerPanel();
  if (waState.selectedPhone) _waRenderChatHeader();
  waLastSyncTs = Date.now();
  waLastSyncTotal = waState.conversations.length;
}

// Belt-and-braces for the delta poll: every ~30s pull the full conversation
// list from the authoritative endpoint and reconcile. If the fast path ever
// misses a message (clock skew, worker restart, missed webhook), the full
// poll heals the UI within half a minute without a manual refresh.
let _waHealCount = 0;
async function _waPoll() {
  await _waFastSync();
  if ((++_waHealCount % 6) === 0) {
    try { await _waFullPoll(true); } catch (_) {}
  }
  await _waFetchTyping();
}

function _waRenderConvList() {
  const list = document.getElementById('wa-conv-list');
  if (!list) return;
  list.innerHTML = waState.conversations.map(c => {
    const active = c.phone === waState.selectedPhone ? 'active' : '';
    const unread = c.unread > 0 ? `<span class="wa-conv-unread">${c.unread > 99 ? '99+' : c.unread}</span>` : '';
    const name = _waDisplayName(c);
    const pinIcon = c.pinned ? '<span class="wa-conv-pin"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M16 2v2l-2 2v5l4 4v2H6v-2l4-4V6L8 4V2z"/></svg></span>' : '';
    const mutedIcon = c.muted ? '<span class="wa-conv-muted"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg></span>' : '';
    const statusClass = c.status === 'closed' ? 'wa-conv-closed' : c.status === 'pending' ? 'wa-conv-pending' : '';
    const tagsHtml = (c.tags || []).slice(0, 2).map(t => `<span class="wa-conv-tag">${esc(t)}</span>`).join('');
    return `
      <div class="wa-conv-item ${active} ${statusClass}" onclick="_waSelectConv('${esc(c.phone)}')">
        <img class="wa-conv-avatar" src="${_waConvAvatar(c, 48)}" alt="">
        <div class="wa-conv-info">
          <div class="wa-conv-name">${pinIcon}${esc(name)}${mutedIcon}</div>
          <div class="wa-conv-preview">${esc(c.lastMessage || '')}</div>
          ${tagsHtml ? `<div class="wa-conv-tags">${tagsHtml}</div>` : ''}
        </div>
        <div class="wa-conv-meta">
          <div class="wa-conv-time">${_waTime(c.lastMessageAt)}</div>
          ${unread}
        </div>
      </div>
    `;
  }).join('');
  if (!waState.conversations.length) {
    list.innerHTML = '<div class="wa-empty" style="padding:40px 0;">No conversations</div>';
  }
}

function _waIsIncoming(m) { return m.direction === 'incoming' || m.direction === 'in'; }
function _waIsOutgoing(m) { return m.direction === 'outgoing' || m.direction === 'out'; }

function _waTemplateCard(m) {
  const d = (m && m.content && typeof m.content === 'object') ? m.content : (m && m._data) || {};
  const head = d.header || (m.selectedTemplateId ? m.selectedTemplateId : null);
  const body = d.body || m.body || m.text || '';
  const footer = d.footer || '';
  const buttons = Array.isArray(d.buttons) ? d.buttons
    : (Array.isArray(d.templateButtons) ? d.templateButtons : []);
  const btnLabels = buttons.map(b => (typeof b === 'string' ? b : (b && (b.displayText || b.text || b.label)) || null)).filter(Boolean);
  // For template/ad messages, always render at least the header label so the
  // user sees an ad preview instead of the bare "Template message" bubble.
  return `<div class="wa-template-card">
    <div class="wa-tpl-head"><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M21.5 4.5L2.5 13.5l6 1.5 1.5 6 4-3.5 4 3.5z"/></svg> ${esc(head || 'Ad / Template')}</div>
    ${body ? `<div class="wa-tpl-body">${esc(body)}</div>` : ''}
    ${footer ? `<div class="wa-tpl-footer">${esc(footer)}</div>` : ''}
    ${btnLabels.length ? `<div class="wa-tpl-btns">${btnLabels.map(b => `<span class="wa-tpl-btn">${esc(b)}</span>`).join('')}</div>` : ''}
  </div>`;
}

function _waRenderMessages() {
  const area = document.getElementById('wa-messages');
  if (!area) return;
  if (!waState.messages.length) {
    area.innerHTML = '<div class="wa-empty">No messages yet</div>';
    return;
  }
  let html = '';
  let lastDate = '';
  for (const m of waState.messages) {
    const dir = _waIsOutgoing(m) ? 'outgoing' : 'incoming';
    const isTemplate = m.type === 'notification_template';
    const rawText = _waMsgText(m);
    const chatQ = waState.chatSearchQuery || '';
    const text = chatQ ? esc(rawText).replace(new RegExp(`(${esc(chatQ).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>') : esc(rawText);
    const time = _waTime(m.timestamp);
    const dateLabel = _waDateLabel(m.timestamp);
    if (dateLabel && dateLabel !== lastDate) {
      html += `<div class="wa-date-sep"><span>${dateLabel}</span></div>`;
      lastDate = dateLabel;
    }
    const mediaHtml = _waMediaPreview(m);
    const quotedHtml = m.quotedBody ? `<div class="wa-quoted-preview"><div class="wa-quoted-author">${esc(m.quotedFrom || '')}</div><div class="wa-quoted-text">${esc(m.quotedBody)}</div></div>` : '';
    const statusIcon = _waIsOutgoing(m)
      ? (m.status === 'read' ? '<span class="wa-status-icon read">✓✓</span>' : m.status === 'delivered' ? '<span class="wa-status-icon delivered">✓✓</span>' : '<span class="wa-status-icon">✓</span>')
      : '';
    const hasMedia = !!m.mediaPath;
    const typeLabels = { image: 'Photo', video: 'Video', audio: 'Audio', ptt: 'Voice message', document: 'Document', sticker: 'Sticker', location: 'Location', contact: 'Contact' };
    const templateCardHtml = isTemplate ? _waTemplateCard(m) : '';
    // For template/ad messages, the card already shows the body — don't duplicate it as text.
    const textForBubble = isTemplate ? '' : text;
    const fallbackType = (!textForBubble && !hasMedia && !m.quotedBody && !templateCardHtml)
      ? `<div class="wa-empty-text">${typeLabels[m.type] || esc(m.type || 'message')}</div>`
      : '';
    const starIcon = m.starred ? '<span class="wa-msg-star" title="Starred">⭐</span>' : '';
    if (m.deleted) {
      html += `<div class="wa-message ${dir}" data-id="${esc(m.id)}"><div class="wa-empty-text" style="opacity:.5;">🚫 This message was deleted</div><div class="wa-message-time"><span class="wa-time-text">${time}</span>${statusIcon}</div></div>`;
      continue;
    }
    html += `<div class="wa-message ${dir}" data-id="${esc(m.id)}" oncontextmenu="_waShowContextMenu(event,'${esc(m.id)}')">
      ${quotedHtml}
      ${mediaHtml}
      ${templateCardHtml}
      ${textForBubble ? `<div class="wa-msg-text">${textForBubble}</div>` : fallbackType}
      <div class="wa-message-time">
        <span class="wa-reply-btn" onclick="_waReplyTo('${esc(m.id)}')" title="Reply">↩</span>
        ${starIcon}
        <span class="wa-time-text">${time}</span>${statusIcon}
      </div>
    </div>`;
  }
  area.innerHTML = html;
  area.scrollTop = area.scrollHeight;
}

function _waRenderChatHeader() {
  const header = document.getElementById('wa-chat-header');
  if (!header) return;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  if (!c) { header.innerHTML = ''; return; }
  const name = _waDisplayName(c);
  const isTyping = waState.typing[waState.selectedPhone] === 'typing' || waState.typing[waState.selectedPhone] === 'composing';
  const statusText = isTyping ? 'typing...' : 'WhatsApp';
  const statusClass = isTyping ? 'wa-chat-status typing' : 'wa-chat-status';
  header.innerHTML = `
    <button class="wa-chat-back" onclick="_waCloseChat()" title="Back" aria-label="Back to conversations"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
    <img class="wa-conv-avatar" src="${_waConvAvatar(c, 40)}" alt="" style="width:40px;height:40px;">
    <div style="flex:1;">
      <div class="wa-chat-name">${esc(name)}</div>
      <div class="${statusClass}">${statusText}</div>
    </div>
    <button class="wa-toolbar-btn" onclick="_waShowStarredMessages()" title="Starred messages"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></button>
    <button class="wa-toolbar-btn" onclick="_waToggleChatSearch()" title="Search in chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></button>
  `;
}

// Phone layout: return from the chat pane to the conversation list
// (no-op visually on desktop where .wa-chat-back is display:none via CSS
// and the panes sit side by side).
function _waCloseChat(){
  waState.selectedPhone = null;
  document.querySelector('.wa-layout')?.classList.remove('chat-open');
}

function _waRenderCustomerPanel() {
  const panel = document.getElementById('wa-customer-panel');
  if (!panel) return;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  if (!c) { panel.innerHTML = ''; return; }
  const cust = waState.customer || c.customer;
  const rawName = _waDisplayName(c);
  const name = rawName;
  const dispPhone = _waDisplayPhone(c);
  const meta = c;
  const statusOpts = ['open', 'pending', 'closed'].map(s => `<option value="${s}" ${meta.status === s ? 'selected' : ''}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`).join('');
  const tagColors = { 'new': '#25d366', 'vip': '#ff9800', 'complaint': '#f44336', 'maintenance': '#2196f3', 'follow-up': '#9c27b0', 'sales': '#ff5722', 'suppliers': '#795548' };
  const tagsHtml = (meta.tags || []).map(t => {
    const color = tagColors[t.toLowerCase()] || '#607d8b';
    return `<span class="wa-tag-pill" style="background:${color};">${esc(t)} <span class="wa-tag-remove" onclick="_waRemoveTag('${esc(t)}')">×</span></span>`;
  }).join('');

  const mediaMsgs = waState.messages.filter(m => m.mediaPath);
  const mediaHtml = mediaMsgs.length ? `<div class="wa-media-grid">${mediaMsgs.map(m => {
    const mp = _waSafeMediaUrl(m.mediaPath);
    if (m.mediaMime && m.mediaMime.startsWith('image/')) return `<img src="${esc(mp)}" class="wa-media-thumb" onclick="window.open('${esc(mp)}','_blank')">`;
    if (m.mediaMime && m.mediaMime.startsWith('video/')) return `<video src="${esc(mp)}" class="wa-media-thumb" preload="none"></video>`;
    return `<a href="${esc(mp)}" target="_blank" class="wa-media-doc"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg> ${esc(m.filename || 'File')}</a>`;
  }).join('')}</div>` : '<div style="color:var(--wa-text-secondary);font-size:12px;">No media shared yet</div>';

  const phoneLine = dispPhone ? `<div class="wa-customer-phone">${esc(dispPhone)}</div>` : '';
  if (cust) {
    const custAvatar = c.contactProfilePic
      ? `<img src="${esc(_waSafeMediaUrl(c.contactProfilePic))}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;margin:0 auto 8px;display:block;" alt="">`
      : `<div class="wa-customer-avatar" style="background:${_waAvatarColor(name)}">${name.charAt(0).toUpperCase()}</div>`;
    panel.innerHTML = `
      <div class="wa-customer-header">
        ${custAvatar}
        <div class="wa-customer-name">${esc(cust.name || name)}</div>
        ${phoneLine}
      </div>
      <div class="wa-customer-section">
        <h4>Status</h4>
        <select class="wa-status-select" onchange="_waSetStatus(this.value)">
          ${statusOpts}
        </select>
        <div class="wa-conv-actions-row">
          <button class="wa-action-btn ${meta.pinned ? 'active' : ''}" onclick="_waTogglePin()" title="${meta.pinned ? 'Unpin' : 'Pin'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16 2v2l-2 2v5l4 4v2H6v-2l4-4V6L8 4V2z"/></svg></button>
          <button class="wa-action-btn ${meta.archived ? 'active' : ''}" onclick="_waToggleArchive()" title="${meta.archived ? 'Unarchive' : 'Archive'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/></svg></button>
          <button class="wa-action-btn ${meta.muted ? 'active' : ''}" onclick="_waToggleMute()" title="${meta.muted ? 'Unmute' : 'Mute'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg></button>
        </div>
      </div>
      <div class="wa-customer-section">
        <h4>Tags</h4>
        <div class="wa-tags-container">${tagsHtml || '<span style="color:#999;font-size:12px;">No tags</span>'}</div>
        <div class="wa-tag-add-row">
          <select class="wa-tag-select" id="wa-tag-select">
            <option value="">+ Add tag...</option>
            <option value="new">New</option>
            <option value="vip">VIP</option>
            <option value="complaint">Complaint</option>
            <option value="maintenance">Maintenance</option>
            <option value="follow-up">Follow-up</option>
            <option value="sales">Sales</option>
            <option value="suppliers">Suppliers</option>
          </select>
          <button class="wa-tag-add-btn" onclick="_waAddTag()">+</button>
        </div>
      </div>
      <div class="wa-customer-section">
        <h4>Contact</h4>
        ${cust.email ? `<div class="wa-customer-field"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg> ${esc(cust.email)}</div>` : ''}
        ${cust.company ? `<div class="wa-customer-field"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg> ${esc(cust.company)}</div>` : ''}
        ${cust.city ? `<div class="wa-customer-field"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${esc(cust.city)}</div>` : ''}
      </div>
      <div class="wa-customer-section">
        <h4>Shared Media (${mediaMsgs.length})</h4>
        ${mediaHtml}
      </div>
      <div class="wa-customer-actions">
        <button onclick="_waCreateInvoice()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg> New Invoice</button>
        <button onclick="_waCreateQuotation()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M9 11h2"/><path d="M9 19h2"/></svg> New Quotation</button>
        <button onclick="_waCreateCashReceipt()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M12 10v6"/><path d="M9 13l3 3 3-3"/></svg> Cash Receipt</button>
      </div>
    `;
  } else {
    const noCustAvatar = c.contactProfilePic
      ? `<img src="${c.contactProfilePic}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;margin:0 auto 8px;display:block;" alt="">`
      : `<div class="wa-customer-avatar" style="background:#999;">?</div>`;
    panel.innerHTML = `
      <div class="wa-customer-header">
        ${noCustAvatar}
        <div class="wa-customer-name">${esc(name)}</div>
        ${phoneLine}
      </div>
      <div class="wa-customer-section">
        <h4>Status</h4>
        <select class="wa-status-select" onchange="_waSetStatus(this.value)">
          ${statusOpts}
        </select>
        <div class="wa-conv-actions-row">
          <button class="wa-action-btn ${meta.pinned ? 'active' : ''}" onclick="_waTogglePin()" title="${meta.pinned ? 'Unpin' : 'Pin'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16 2v2l-2 2v5l4 4v2H6v-2l4-4V6L8 4V2z"/></svg></button>
          <button class="wa-action-btn ${meta.archived ? 'active' : ''}" onclick="_waToggleArchive()" title="${meta.archived ? 'Unarchive' : 'Archive'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/></svg></button>
          <button class="wa-action-btn ${meta.muted ? 'active' : ''}" onclick="_waToggleMute()" title="${meta.muted ? 'Unmute' : 'Mute'}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg></button>
        </div>
      </div>
      <div class="wa-customer-section">
        <h4>Tags</h4>
        <div class="wa-tags-container">${tagsHtml || '<span style="color:#999;font-size:12px;">No tags</span>'}</div>
        <div class="wa-tag-add-row">
          <select class="wa-tag-select" id="wa-tag-select">
            <option value="">+ Add tag...</option>
            <option value="new">New</option>
            <option value="vip">VIP</option>
            <option value="complaint">Complaint</option>
            <option value="maintenance">Maintenance</option>
            <option value="follow-up">Follow-up</option>
            <option value="sales">Sales</option>
            <option value="suppliers">Suppliers</option>
          </select>
          <button class="wa-tag-add-btn" onclick="_waAddTag()">+</button>
        </div>
      </div>
      <div class="wa-customer-section">
        <h4>Shared Media (${mediaMsgs.length})</h4>
        ${mediaHtml}
      </div>
      <div class="wa-customer-actions">
        <button onclick="_waCreateInvoice()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg> New Invoice</button>
        <button onclick="_waCreateQuotation()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M9 11h2"/><path d="M9 19h2"/></svg> New Quotation</button>
        <button onclick="_waCreateCashReceipt()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M12 10v6"/><path d="M9 13l3 3 3-3"/></svg> Cash Receipt</button>
      </div>
      <div class="wa-customer-new">
        No customer matched to this number.
        <button onclick="_waCreateCustomer()">+ Create Customer</button>
      </div>
    `;
  }
}

async function _waSetStatus(status) {
  if (!waState.selectedPhone) return;
  try {
    await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(waState.selectedPhone)}/status`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status })
    });
    const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
    if (c) c.status = status;
    _waRenderConvList();
    _waFetchStats().then(() => _waRenderDashboard());
  } catch (e) { console.warn('[WA] set status error', e); }
}

async function _waTogglePin() {
  if (!waState.selectedPhone) return;
  try {
    const res = await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(waState.selectedPhone)}/pin`, { method: 'PUT' });
    if (res.ok) {
      const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
      if (c) c.pinned = res.pinned;
      _waFetchConversations().then(() => _waRenderConvList());
    }
  } catch (e) { console.warn('[WA] toggle pin error', e); }
}

async function _waToggleArchive() {
  if (!waState.selectedPhone) return;
  try {
    const res = await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(waState.selectedPhone)}/archive`, { method: 'PUT' });
    if (res.ok) {
      if (res.archived) { waState.selectedPhone = null; waState.messages = []; }
      _waFetchConversations().then(() => { _waRenderConvList(); _waRenderCustomerPanel(); _waRenderMessages(); _waRenderChatHeader(); });
    }
  } catch (e) { console.warn('[WA] toggle archive error', e); }
}

async function _waToggleMute() {
  if (!waState.selectedPhone) return;
  try {
    const res = await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(waState.selectedPhone)}/mute`, { method: 'PUT' });
    if (res.ok) {
      const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
      if (c) c.muted = res.muted;
      _waRenderCustomerPanel();
      _waRenderConvList();
    }
  } catch (e) { console.warn('[WA] toggle mute error', e); }
}

async function _waAddTag() {
  const sel = document.getElementById('wa-tag-select');
  if (!sel || !sel.value || !waState.selectedPhone) return;
  const tag = sel.value;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  if (!c) return;
  const tags = [...(c.tags || [])];
  if (!tags.includes(tag)) tags.push(tag);
  try {
    await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(waState.selectedPhone)}/tags`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags })
    });
    c.tags = tags;
    _waRenderCustomerPanel();
    _waRenderConvList();
  } catch (e) { console.warn('[WA] add tag error', e); }
  sel.value = '';
}

async function _waRemoveTag(tag) {
  if (!waState.selectedPhone) return;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  if (!c) return;
  const tags = (c.tags || []).filter(t => t !== tag);
  try {
    await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(waState.selectedPhone)}/tags`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags })
    });
    c.tags = tags;
    _waRenderCustomerPanel();
    _waRenderConvList();
  } catch (e) { console.warn('[WA] remove tag error', e); }
}

function _waReplyTo(id) {
  const msg = waState.messages.find(m => m.id === id);
  if (!msg) return;
  waState.replyingTo = msg;
  _waShowReplyBar(msg);
}

function _waShowReplyBar(msg) {
  const bar = document.getElementById('wa-reply-bar');
  if (!bar) return;
  const name = _waIsOutgoing(msg) ? 'You' : (waState.customer?.name || _waFormatPhone(msg.from));
  bar.innerHTML = `
    <div class="wa-reply-close" onclick="_waCancelReply()">✕</div>
    <div class="wa-reply-content">
      <div class="wa-reply-author">${esc(name)}</div>
      <div class="wa-reply-text">${esc(_waMsgText(msg) || (msg.mediaPath ? 'Media' : ''))}</div>
    </div>
  `;
  bar.style.display = 'flex';
}

function _waCancelReply() {
  waState.replyingTo = null;
  const bar = document.getElementById('wa-reply-bar');
  if (bar) bar.style.display = 'none';
}

function _waCreateInvoice() {
  const cust = waState.customer;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  const ref = cust
    ? { name: cust.name, phone: _waNormalizePhone(cust.phone || waState.selectedPhone) }
    : { name: _waDisplayName(c) || '', phone: _waNormalizePhone(waState.selectedPhone) };
  localStorage.setItem('wa_customer_ref', JSON.stringify(ref));
  showSection('invoices');
  setTimeout(() => { if (typeof openInvoiceModal === 'function') openInvoiceModal(); }, 320);
}

function _waCreateQuotation() {
  const cust = waState.customer;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  const ref = cust
    ? { name: cust.name, phone: _waNormalizePhone(cust.phone || waState.selectedPhone) }
    : { name: _waDisplayName(c) || '', phone: _waNormalizePhone(waState.selectedPhone) };
  localStorage.setItem('wa_customer_ref', JSON.stringify(ref));
  showSection('quotations');
  setTimeout(() => { if (typeof openQuotationModal === 'function') openQuotationModal(); }, 320);
}

function _waCreateCashReceipt() {
  const cust = waState.customer;
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  const ref = cust
    ? { name: cust.name, phone: _waNormalizePhone(cust.phone || waState.selectedPhone) }
    : { name: _waDisplayName(c) || '', phone: _waNormalizePhone(waState.selectedPhone) };
  localStorage.setItem('wa_customer_ref', JSON.stringify(ref));
  showSection('receipts');
  setTimeout(() => { if (typeof openReceiptModal === 'function') openReceiptModal(); }, 320);
}

async function _waCreateCustomer() {
  const c = waState.conversations.find(c => c.phone === waState.selectedPhone);
  if (!c) return;
  const name = prompt('Customer name:', c.phone);
  if (!name) return;
  const customers = db.customers || [];
  customers.push({ name, phone: c.phone, email: '', company: '', city: '', notes: '', created: new Date().toISOString().slice(0,10) });
  await saveDB('customers');
  waState.customer = { name, phone: c.phone, email: '', company: '', city: '' };
  _waRenderCustomerPanel();
}

async function _waSendMessage() {
  const input = document.getElementById('wa-send-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text || !waState.selectedPhone) return;
  input.value = '';
  const reply = waState.replyingTo;
  const quotedMsgId = reply ? reply.id : null;
  const quotedBody = reply ? _waMsgText(reply) : null;
  const quotedFrom = reply ? (reply.direction === 'outgoing' ? 'me' : reply.from) : null;
  _waCancelReply();
  try {
    const res = await DbClient.fetch('/api/whatsapp/linked-device/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: waState.selectedPhone, text, quotedMsgId })
    });
    if (res.ok && res.message) {
      const msg = res.message;
      const existing = waState.messages.find(m => m.id === msg.id);
      if (!existing) waState.messages.push(msg);
      const c = waState.conversations.find(x => x.phone === waState.selectedPhone);
      if (c) {
        c.lastMessageAt = _waNormalizeTs(msg.timestamp);
        c.lastMessage = _waMsgText(msg) || (msg.mediaPath ? 'Media' : '');
      }
      _waSortConversations();
      _waRenderMessages();
      _waRenderConvList();
    } else {
      input.value = text;
      console.warn('[WA] send failed:', res.error || res);
      alert('Failed to send: ' + (res.error || 'Unknown error'));
    }
  } catch (e) {
    input.value = text;
    console.warn('[WA] send error', e);
    alert('Send error: ' + e.message);
  }
}

function _waHandleKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    _waSendMessage();
  }
}

async function _waFetchContactInfo(phone) {
  const c = waState.conversations.find(c => c.phone === phone);
  if (c && c.contactName) return;
  try {
    const res = await DbClient.fetch(`/api/whatsapp/linked-device/contacts/${encodeURIComponent(phone)}`);
    if (res.ok && res.contact) {
      if (c) {
        if (res.contact.pushname) c.contactName = res.contact.pushname;
        if (res.contact.profilePic) c.contactProfilePic = res.contact.profilePic;
        _waRenderConvList();
        _waRenderChatHeader();
        _waRenderCustomerPanel();
      }
    }
  } catch (_) {}
}

async function _waRefreshActiveChat() {
  const phone = waState.selectedPhone;
  if (!phone) return;
  // Re-fetch the live WhatsApp history and use it as the message source of
  // truth. Previously this called /linked-device/history but discarded the
  // result and re-rendered /conversation/:phone (the raw DB), so the open chat
  // displayed stale system messages that are not on the phone. Only fall back
  // to the DB conversation when the live fetch returns nothing.
  let histRes = null;
  try {
    histRes = await DbClient.fetch(`/api/whatsapp/linked-device/history/${encodeURIComponent(phone)}`);
  } catch (_) {}
  const hasLive = histRes && histRes.ok && histRes.messages && histRes.messages.length;
  if (hasLive) {
    waState.messages = histRes.messages;
    _waRenderMessages();
    _waScrollBottom();
    return;
  }
  try {
    const res = await DbClient.fetch(`/api/whatsapp/conversation/${encodeURIComponent(phone)}`);
    if (res.ok) {
      waState.messages = res.messages || [];
      waState.customer = res.customer || waState.customer;
      _waRenderMessages();
      _waScrollBottom();
    }
  } catch (_) {}
}

async function _waRefreshChatList() {
  try {
    const res = await DbClient.fetch('/api/whatsapp/linked-device/chats');
    if (!res.ok || !res.chats) return;
    let changed = false;
    for (const c of res.chats) {
      if (!c.phone) continue;
      const rawPhone = c.phone;
      const normPhone = _waNormalizePhone(rawPhone);
      // Match by normalized phone, allowing migration from LID digits to real phone
      let existing = waState.conversations.find(x => _waNormalizePhone(x.phone) === normPhone);
      if (!existing && !rawPhone.includes('@lid')) {
        // Look for an old LID entry that the worker has now resolved to this real phone
        existing = waState.conversations.find(x => x.isLid && x.phone !== rawPhone);
      }
      if (existing) {
        if (existing.phone !== rawPhone) { existing.phone = rawPhone; changed = true; }
        if (existing.isLid && !rawPhone.includes('@lid')) { existing.isLid = false; changed = true; }
        if (c.unreadCount != null && c.unreadCount !== existing.unread) { existing.unread = c.unreadCount; changed = true; }
        const normTs = _waNormalizeTs(c.lastMsgTimestamp);
        if (normTs && normTs > (existing.lastMessageAt || 0)) {
          existing.lastMessageAt = normTs;
          existing.lastMessage = c.lastMsgBody || existing.lastMessage;
          changed = true;
        }
        if (c.contactName && !existing.contactName) { existing.contactName = c.contactName; changed = true; }
        if (c.contactProfilePic && !existing.contactProfilePic) { existing.contactProfilePic = c.contactProfilePic; changed = true; }
      } else {
        waState.conversations.push({
          phone: rawPhone,
          name: c.name || rawPhone,
          customer: null,
          contactName: c.contactName,
          contactProfilePic: c.contactProfilePic,
          lastMessage: c.lastMsgBody || '',
          lastMessageAt: _waNormalizeTs(c.lastMsgTimestamp),
          unread: c.unreadCount || 0,
          source: 'linked_device',
          status: 'open',
          tags: [],
          pinned: false,
          archived: false,
          muted: false,
          isLid: rawPhone.includes('@lid')
        });
        changed = true;
      }
    }
    _waSortConversations();
    if (changed) _waRenderConvList();
  } catch (_) {}
}

async function _waSelectConv(phone) {
  waState.selectedPhone = phone;
  waState.messages = [];
  waState.customer = null;
  waState.replyingTo = null;
  _waCancelReply();

  try {
    await DbClient.fetch(`/api/whatsapp/conversations/${encodeURIComponent(phone)}/read`, { method: 'POST' });
  } catch (e) { console.warn('[WA] mark read error', e); }

  const c = waState.conversations.find(x => x.phone === phone);
  if (c) { c.unread = 0; }

  // Phone layout: slide the chat pane over the conversation list
  document.querySelector('.wa-layout')?.classList.add('chat-open');

  _waRenderConvList();
  _waRenderChatHeader();
  _waRenderMessages();
  _waRenderCustomerPanel();
  _waFetchContactInfo(phone);
  let historyMsgs = [];
  try {
    const histRes = await DbClient.fetch(`/api/whatsapp/linked-device/history/${encodeURIComponent(phone)}`);
    if (histRes.ok && histRes.messages && histRes.messages.length) historyMsgs = histRes.messages;
  } catch (_) {}
  // The DB (whatsapp_messages) can hold rows that are no longer on the phone
  // (revoked, or left over from a previous session). When the live WhatsApp
  // history fetch succeeds it is the source of truth: render exactly that, so
  // the chat matches the phone. _waFetchMessages still refreshes the
  // customer/contact metadata; only the message list comes from history. Fall
  // back to the DB conversation when the live fetch yields nothing (link down).
  await _waFetchMessages(phone);
  if (historyMsgs.length) waState.messages = historyMsgs;
  _waRenderMessages();
  _waRenderCustomerPanel();
}

async function _waCheckStatus() {
  const indicator = document.getElementById('wa-status-indicator');
  const qrContainer = document.getElementById('wa-qr-display');
  const qrHeader = document.getElementById('wa-qr-header');
  const inboxView = document.getElementById('wa-inbox-view');
  const startBtn = document.getElementById('wa-start-btn');
  try {
    const res = await DbClient.fetch('/api/whatsapp/linked-device/status');
    const s = res.state || 'disconnected';
    const isConnected = s === 'connected';

    if (qrHeader) qrHeader.style.display = isConnected ? 'none' : 'block';
    if (inboxView) inboxView.style.display = isConnected ? 'flex' : 'none';

    if (indicator) {
      indicator.className = 'wa-status-dot ' + (isConnected ? 'online' : s === 'waiting_scan' || s === 'authenticated' ? 'connecting' : 'offline');
      indicator.title = isConnected ? `Connected ${res.phone||''}` : s === 'waiting_scan' ? 'Scan QR' : 'Disconnected';
    }

    _waRenderMonitorStrip(res);

    if (qrContainer) {
      if (res.qr && window.QRCode) {
        qrContainer.innerHTML = '';
        new QRCode(qrContainer, { text: res.qr, width: 256, height: 256 });
      } else if (res.qr) {
        qrContainer.innerHTML = `<pre style="font-size:10px;line-height:1;color:#333;direction:ltr;text-align:center;overflow:hidden;">${esc(res.qr)}</pre>`;
      } else if (s === 'connected') {
        qrContainer.innerHTML = '<span style="color:#25d366;">✓ Connected</span>';
      } else if (s === 'starting' || s === 'disconnected') {
        qrContainer.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;gap:8px;"><div class="wa-qr-spinner"></div><span style="color:var(--wa-text-secondary);font-size:13px;">Generating QR code...</span></div>';
      } else {
        qrContainer.innerHTML = '<span style="color:#999;">Click "Start Pairing" to begin</span>';
      }
    }

    if (startBtn) {
      startBtn.style.display = (s === 'waiting_scan' || s === 'authenticated' || s === 'connected') ? 'none' : 'inline-block';
    }
    return s;
  } catch (e) { console.warn('[WA] status check error', e); return 'error'; }
}

// ── WhatsApp live monitor strip ────────────────────────────────
// A compact health strip between the header and the chat list: connection
// state, worker uptime, and self-restarts in the last hour. The parent only
// started counting worker self-restarts (restartsLastHour) after the sync
// bug, where a runaway self-heal loop looked "connected" while silently
// dropping incoming messages — this makes that state visible in the UI.
// Re-rendered from the same 5s _waCheckStatus poll; no extra requests.
let _waMonitorFailStreak = 0;
function _waRenderMonitorStrip(res) {
  const el = document.getElementById('wa-monitor-strip');
  if (!el) return; // monitor not on screen (QR view) — nothing to update
  if (!res || res.ok === false) {
    _waMonitorFailStreak++;
    if (_waMonitorFailStreak < 2) return; // one transient failure: keep last good render
    el.style.display = 'block';
    el.innerHTML = `<div class="wa-mon wa-mon-warn"><span class="wa-mon-dot" style="background:#e6a700;"></span>
      <span class="wa-mon-label">Monitor</span>
      <span class="wa-mon-val" style="color:#e6a700;">status unavailable</span>
      <span class="wa-mon-val">— worker may be down; check the server logs</span></div>`;
    return;
  }
  _waMonitorFailStreak = 0;
  const up = typeof res.workerUptimeSec === 'number' ? res.workerUptimeSec : 0;
  const rst = typeof res.restartsLastHour === 'number' ? res.restartsLastHour : 0;
  const state = res.state || 'disconnected';
  const conn = state === 'connected';
  const stateLabel = { connected: 'Connected', waiting_scan: 'Waiting for QR scan', authenticated: 'Authenticated', starting: 'Starting…', disconnected: 'Disconnected', error: 'Error', auth_failed: 'Auth failed' }[state] || state;
  const stateColor = conn ? '#25d366' : (state === 'waiting_scan' || state === 'authenticated' || state === 'starting') ? '#e6a700' : '#d93025';
  const fmtUp = up >= 3600 ? `${Math.floor(up/3600)}h ${Math.floor((up%3600)/60)}m` : up >= 60 ? `${Math.floor(up/60)}m ${up%60}s` : `${up}s`;
  // Alerts: restart loop or a worker that keeps dying young (<3 min) —
  // either means incoming messages are probably being dropped.
  const alerts = [];
  if (rst > 0) alerts.push(`${rst} restart${rst > 1 ? 's' : ''} in the last hour`);
  if (conn && up > 0 && up < 180) alerts.push('worker keeps dying young (<3 min uptime)');
  // Inbound freshness: age of the newest stored incoming message. Red past 10
  // minutes — WhatsApp conversations rarely go quiet that long while the
  // account is connected, so this is the visible symptom of a stalled sync
  // (missed webhooks, a wedged worker page, poisoned /chats, …).
  let lastInHtml = '<span class="wa-mon-label">Last msg</span><span class="wa-mon-val">—</span>';
  let staleInbound = false;
  if (typeof res.lastInboundMsAgo === 'number') {
    const mins = res.lastInboundMsAgo / 60000;
    staleInbound = mins >= 10;
    const fmtLast = mins >= 60 ? `${Math.floor(mins/60)}h ${Math.floor(mins%60)}m ago` : mins >= 1 ? `${Math.floor(mins)}m ago` : 'just now';
    lastInHtml = `<span class="wa-mon-label">Last msg</span><span class="wa-mon-val" style="${staleInbound ? 'color:#d93025;font-weight:600;' : ''}">${esc(fmtLast)}</span>`;
  }
  if (staleInbound) alerts.push(`no inbound message for ${Math.floor(res.lastInboundMsAgo / 60000)} min — sync may be stalled`);
  const alertHtml2 = alerts.length
    ? `<span class="wa-mon-alert">⚠ ${esc(alerts.join(' · '))}</span>`
    : (conn ? '<span class="wa-mon-ok">✓ sync healthy</span>' : '');
  el.style.display = 'block';
  el.innerHTML = `<div class="wa-mon${alerts.length || staleInbound ? ' wa-mon-warn' : ''}">
    <span class="wa-mon-dot" style="background:${stateColor};${conn ? 'animation:none;' : ''}"></span>
    <span class="wa-mon-label">Status</span><span class="wa-mon-val" style="color:${stateColor};font-weight:600;">${esc(stateLabel)}</span>
    <span class="wa-mon-label">Phone</span><span class="wa-mon-val">${esc(res.phone || '—')}</span>
    <span class="wa-mon-label">Uptime</span><span class="wa-mon-val">${esc(fmtUp)}</span>
    <span class="wa-mon-label">Restarts/h</span><span class="wa-mon-val" style="${rst > 0 ? 'color:#d93025;font-weight:600;' : ''}">${rst}</span>
    ${lastInHtml}
    ${alertHtml2}
  </div>`;
}

async function _waDisconnect() {
  if (!confirm('Disconnect WhatsApp? You will need to scan QR again to reconnect.')) return;
  try {
    await DbClient.fetch('/api/whatsapp/linked-device/logout', { method: 'POST' });
  } catch (_) {}
  waState.conversations = [];
  waState.messages = [];
  waState.selectedPhone = null;
  waContactsFetched = false;
  const inbox = document.getElementById('wa-inbox-view');
  const header = document.getElementById('wa-qr-header');
  if (inbox) inbox.style.display = 'none';
  if (header) header.style.display = 'block';
  _waStartQrPolling();
}

async function _waStartPairing() {
  const btn = document.getElementById('wa-start-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Starting...'; }
  try {
    await DbClient.fetch('/api/whatsapp/linked-device/start', { method: 'POST' });
  } catch (e) { console.warn('[WA] start error', e); }
  if (btn) { btn.disabled = false; btn.textContent = 'Start Pairing'; }
  _waStartQrPolling();
}

function _waStartQrPolling() {
  if (waQrPollTimer) clearInterval(waQrPollTimer);
  let elapsed = 0;
  waQrPollTimer = setInterval(async () => {
    elapsed += 1000;
    const s = await _waCheckStatus();
    if (s === 'connected' || s === 'authenticated' || elapsed >= 30000) {
      clearInterval(waQrPollTimer);
      waQrPollTimer = null;
    }
  }, 1000);
}

// Voice recording
let waRecordTimer = null;
let waRecordSeconds = 0;

function _waToggleRecording() {
  const btn = document.getElementById('wa-record-btn');
  if (!btn) return;
  if (waRecorder && waRecorder.state === 'recording') {
    waRecorder.stop();
  } else {
    _waStartRecording(btn);
  }
}

function _waUpdateRecordTimer() {
  waRecordSeconds++;
  const m = String(Math.floor(waRecordSeconds / 60)).padStart(2, '0');
  const s = String(waRecordSeconds % 60).padStart(2, '0');
  const bar = document.getElementById('wa-reply-bar');
  if (bar && bar.style.display === 'flex') {
    bar.querySelector('.wa-record-timer').textContent = `${m}:${s}`;
  }
}

async function _waStartRecording(btn) {
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) {
    alert('Voice recording requires HTTPS or localhost.');
    return;
  }
  try {
    const stream = await md.getUserMedia({ audio: true });
    waRecordingChunks = [];
    const oggOpus = 'audio/ogg; codecs=opus';
    const mime = MediaRecorder.isTypeSupported(oggOpus) ? oggOpus : 'audio/webm';
    waRecorder = new MediaRecorder(stream, { mimeType: mime });
    waRecorder.mimeType_ = mime;
    waRecorder.ondataavailable = e => { if (e.data.size > 0) waRecordingChunks.push(e.data); };
    waRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      clearInterval(waRecordTimer);
      waRecordTimer = null;
      _waHideRecordBar();
      if (!waRecordingChunks.length) return;
      const blobType = waRecorder.mimeType_ || 'audio/webm';
      const blob = new Blob(waRecordingChunks, { type: blobType });
      waRecordingChunks = [];
      if (blob.size < 1000) return;
      await _waSendAudio(blob);
    };
    waRecorder.start();
    btn.classList.add('recording');
    btn.title = 'Stop recording';
    waRecordSeconds = 0;
    _waShowRecordBar();
    waRecordTimer = setInterval(_waUpdateRecordTimer, 1000);
  } catch (e) {
    alert('Microphone access denied: ' + e.message);
  }
}

function _waShowRecordBar() {
  const bar = document.getElementById('wa-reply-bar');
  if (!bar) return;
  bar.innerHTML = `
    <div class="wa-reply-content" style="flex:1;display:flex;align-items:center;gap:12px;">
      <div class="wa-record-dot"></div>
      <span class="wa-record-timer">00:00</span>
      <span style="color:var(--wa-text-secondary);font-size:13px;">Recording voice message...</span>
    </div>
    <div class="wa-reply-close" onclick="_waToggleRecording()" title="Cancel recording">✕</div>
  `;
  bar.style.display = 'flex';
}

function _waHideRecordBar() {
  const bar = document.getElementById('wa-reply-bar');
  if (bar) bar.style.display = 'none';
  const btn = document.getElementById('wa-record-btn');
  if (btn) { btn.classList.remove('recording'); btn.title = 'Voice message'; }
}

async function _waSendAudio(blob) {
  if (!waState.selectedPhone) return;
  const input = document.getElementById('wa-send-input');
  if (input) input.placeholder = 'Sending voice...';
  try {
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    reader.onloadend = async () => {
      const base64 = reader.result.split(',')[1];
      const res = await DbClient.fetch('/api/whatsapp/linked-device/send-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: waState.selectedPhone, audio: base64, mimetype: blob.type || 'audio/webm' })
      });
      if (input) input.placeholder = 'Type a message (/ for quick replies)';
      if (res.ok && res.message) {
        const msg = res.message;
        const existing = waState.messages.find(m => m.id === msg.id);
        if (!existing) waState.messages.push(msg);
        const c = waState.conversations.find(x => x.phone === waState.selectedPhone);
        if (c) {
          c.lastMessageAt = _waNormalizeTs(msg.timestamp);
          c.lastMessage = _waMsgText(msg) || (msg.mediaPath ? 'Media' : '');
        }
        _waSortConversations();
        _waRenderMessages();
        _waRenderConvList();
        _waScrollBottom();
      } else {
        console.warn('[WA] audio send failed:', res.error || res);
        alert('Failed to send voice: ' + (res.error || 'Unknown error'));
      }
    };
  } catch (e) {
    if (input) input.placeholder = 'Type a message (/ for quick replies)';
    console.warn('[WA] audio send error', e);
    alert('Voice send error: ' + e.message);
  }
}

function _waScrollBottom() {
  const area = document.getElementById('wa-messages');
  if (area) area.scrollTop = area.scrollHeight;
}

let waAttachFiles = [];

function _waTriggerAttach() {
  const input = document.getElementById('wa-file-input');
  if (input) input.click();
}

function _waHandleFileSelect(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (!files.length || !waState.selectedPhone) return;
  for (const f of files) {
    if (f.size > 100 * 1024 * 1024) { alert(f.name + ': File too large (max 100MB)'); continue; }
    const entry = { file: f, preview: null, crop: null, sending: false, sent: false, error: null, progress: 0 };
    waAttachFiles.push(entry);
    if (f.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => { entry.preview = reader.result; _waRenderAttachPanel(); };
      reader.readAsDataURL(f);
    } else if (f.type.startsWith('video/')) {
      const url = URL.createObjectURL(f);
      entry.preview = null;
      entry.videoUrl = url;
    } else if (f.type.startsWith('audio/')) {
      entry.preview = null;
    }
  }
  _waRenderAttachPanel();
}

function _waRenderAttachPanel() {
  const panel = document.getElementById('wa-attach-panel');
  if (!panel) return;
  if (!waAttachFiles.length) { panel.style.display = 'none'; return; }
  panel.style.display = 'flex';
  const items = waAttachFiles.map((f, i) => {
    const isImage = f.file.type.startsWith('image/');
    const isVideo = f.file.type.startsWith('video/');
    const thumb = f.preview
      ? `<img src="${f.preview}" class="wa-attach-thumb">`
      : isVideo
        ? `<div class="wa-attach-thumb wa-attach-thumb-video"><svg width="24" height="24" viewBox="0 0 24 24" fill="white"><polygon points="5 3 19 12 5 21 5 3"/></svg></div>`
        : `<div class="wa-attach-thumb wa-attach-thumb-file"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>`;
    const progressBar = f.sending && !f.sent
      ? `<div class="wa-attach-progress"><div class="wa-attach-progress-bar" style="width:${f.progress}%"></div></div>`
      : '';
    const status = f.sent ? '<div class="wa-attach-done">✓</div>' : f.error ? '<div class="wa-attach-error">✕</div>' : '';
    const cropBtn = isImage ? `<button class="wa-attach-crop-btn" onclick="_waShowCrop(${i})" title="Crop"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/></svg></button>` : '';
    const removeBtn = f.sending ? '' : `<button class="wa-attach-remove-btn" onclick="_waRemoveAttach(${i})">✕</button>`;
    return `<div class="wa-attach-item ${f.sent ? 'sent' : ''}">${thumb}${progressBar}${status}<div class="wa-attach-item-actions">${cropBtn}${removeBtn}</div><div class="wa-attach-name">${esc(f.file.name.length > 15 ? f.file.name.slice(0,12) + '...' : f.file.name)}</div></div>`;
  }).join('');
  const hasImages = waAttachFiles.some(f => f.file.type.startsWith('image/'));
  const allSent = waAttachFiles.every(f => f.sent || f.error);
  const sending = waAttachFiles.some(f => f.sending && !f.sent);
  panel.innerHTML = `
    <div class="wa-attach-header">
      <span>${waAttachFiles.length} file${waAttachFiles.length > 1 ? 's' : ''} selected</span>
      <button class="wa-attach-clear-btn" onclick="_waClearAttach()">✕ Clear</button>
    </div>
    <div class="wa-attach-list">${items}</div>
    <div class="wa-attach-footer">
      ${!allSent && !sending ? `<button class="btn-primary wa-attach-send-btn" onclick="_waSendAllFiles()"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg> Send ${waAttachFiles.filter(f=>!f.sent&&!f.error).length}</button>` : ''}
      ${sending ? '<div class="wa-attach-sending">Sending...</div>' : ''}
      ${allSent ? '<div class="wa-attach-sent-all">All files sent ✓</div>' : ''}
    </div>
  `;
}

function _waRemoveAttach(idx) {
  waAttachFiles.splice(idx, 1);
  _waRenderAttachPanel();
}

function _waClearAttach() {
  waAttachFiles = [];
  _waRenderAttachPanel();
}

function _waShowCrop(idx) {
  const entry = waAttachFiles[idx];
  if (!entry || !entry.preview) return;
  const modal = document.getElementById('wa-qr-modal');
  if (!modal) return;
  let cropX = 0, cropY = 0, cropW = 0, cropH = 0;
  let imgEl = null;
  let isDragging = false, dragStart = null, dragEdge = null;
  modal.innerHTML = `
    <div class="wa-modal-overlay" onclick="_waCloseCrop()"></div>
    <div class="wa-modal-content" style="max-width:600px;">
      <div class="wa-modal-header">
        <h3>Crop Image</h3>
        <button onclick="_waCloseCrop()">✕</button>
      </div>
      <div class="wa-modal-body" style="padding:16px;text-align:center;">
        <div class="wa-crop-container" id="wa-crop-container">
          <img id="wa-crop-img" src="${entry.preview}" style="max-width:100%;max-height:400px;display:block;margin:0 auto;" onload="_waInitCrop(this)">
          <div class="wa-crop-overlay" id="wa-crop-overlay"></div>
          <div class="wa-crop-box" id="wa-crop-box"></div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px;justify-content:center;">
          <button class="btn-primary" onclick="_waApplyCrop(${idx})">Apply Crop</button>
          <button onclick="_waCloseCrop()">Cancel</button>
        </div>
      </div>
    </div>
  `;
  modal.style.display = 'flex';
  window._waCropIdx = idx;
}

function _waInitCrop(img) {
  const container = document.getElementById('wa-crop-container');
  const box = document.getElementById('wa-crop-box');
  const overlay = document.getElementById('wa-crop-overlay');
  if (!container || !box || !overlay) return;
  const rect = container.getBoundingClientRect();
  const iw = img.naturalWidth, ih = img.naturalHeight;
  const dw = img.clientWidth, dh = img.clientHeight;
  const size = Math.min(dw, dh) * 0.8;
  cropX = (dw - size) / 2;
  cropY = (dh - size) / 2;
  cropW = size;
  cropH = size;
  _waUpdateCropBox();
  let startX, startY, origX, origY, origW, origH;
  box.onmousedown = (e) => {
    e.preventDefault();
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origX = cropX;
    origY = cropY;
    origW = cropW;
    origH = cropH;
    const bx = e.offsetX, by = e.offsetY;
    const edge = 20;
    if (bx < edge) dragEdge = 'left';
    else if (bx > cropW - edge) dragEdge = 'right';
    else if (by < edge) dragEdge = 'top';
    else if (by > cropH - edge) dragEdge = 'bottom';
    else dragEdge = 'move';
  };
  document.onmousemove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const imgClient = img.getBoundingClientRect();
    const maxW = img.clientWidth, maxH = img.clientHeight;
    if (dragEdge === 'move') {
      cropX = Math.max(0, Math.min(maxW - cropW, origX + dx));
      cropY = Math.max(0, Math.min(maxH - cropH, origY + dy));
    } else if (dragEdge === 'right') {
      cropW = Math.max(40, Math.min(maxW - cropX, origW + dx));
      cropH = cropW;
    } else if (dragEdge === 'bottom') {
      cropH = Math.max(40, Math.min(maxH - cropY, origH + dy));
      cropW = cropH;
    } else if (dragEdge === 'left') {
      const nw = Math.max(40, origW - dx);
      cropX = origX + origW - nw;
      cropW = nw;
      cropH = cropW;
    } else if (dragEdge === 'top') {
      const nh = Math.max(40, origH - dy);
      cropY = origY + origH - nh;
      cropH = nh;
      cropW = cropH;
    }
    _waUpdateCropBox();
  };
  document.onmouseup = () => { isDragging = false; dragEdge = null; };
  window._waCropImgEl = img;
  window._waCropDW = dw;
  window._waCropDH = dh;
}

function _waUpdateCropBox() {
  const box = document.getElementById('wa-crop-box');
  if (!box) return;
  box.style.left = cropX + 'px';
  box.style.top = cropY + 'px';
  box.style.width = cropW + 'px';
  box.style.height = cropH + 'px';
}

function _waApplyCrop(idx) {
  const entry = waAttachFiles[idx];
  const img = window._waCropImgEl;
  if (!entry || !img) { _waCloseCrop(); return; }
  const canvas = document.createElement('canvas');
  const dw = window._waCropDW, dh = window._waCropDH;
  const scaleX = img.naturalWidth / dw;
  const scaleY = img.naturalHeight / dh;
  const sx = cropX * scaleX, sy = cropY * scaleY;
  const sw = cropW * scaleX, sh = cropH * scaleY;
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const croppedFile = new File([blob], entry.file.name, { type: 'image/jpeg' });
    const reader = new FileReader();
    reader.onload = () => {
      entry.file = croppedFile;
      entry.preview = reader.result;
      entry.crop = { x: Math.round(sx), y: Math.round(sy), w: Math.round(sw), h: Math.round(sh) };
      _waRenderAttachPanel();
    };
    reader.readAsDataURL(croppedFile);
    _waCloseCrop();
  }, 'image/jpeg', 0.92);
}

function _waCloseCrop() {
  const modal = document.getElementById('wa-qr-modal');
  if (modal) modal.style.display = 'none';
  document.onmousemove = null;
  document.onmouseup = null;
}

async function _waSendAllFiles() {
  const phone = waState.selectedPhone;
  if (!phone) return;
  const toSend = waAttachFiles.filter(f => !f.sent && !f.error && !f.sending);
  for (const entry of toSend) {
    entry.sending = true;
    entry.progress = 10;
    _waRenderAttachPanel();
    try {
      const reader = new FileReader();
      await new Promise((resolve, reject) => {
        reader.onload = () => resolve();
        reader.onerror = reject;
        reader.readAsDataURL(entry.file);
      });
      const base64 = reader.result.split(',')[1];
      entry.progress = 40;
      _waRenderAttachPanel();
      const isMedia = entry.file.type.startsWith('image/') || entry.file.type.startsWith('video/') || entry.file.type.startsWith('audio/');
      const url = isMedia ? '/api/whatsapp/linked-device/send-media' : '/api/whatsapp/linked-device/send-media';
      const res = await DbClient.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: phone, media: base64, mimetype: entry.file.type || 'application/octet-stream', filename: entry.file.name })
      });
      entry.progress = 80;
      _waRenderAttachPanel();
      if (res.ok && res.message) {
        const existing = waState.messages.find(m => m.id === res.message.id);
        if (!existing) waState.messages.push(res.message);
        entry.sent = true;
        entry.progress = 100;
      } else {
        entry.error = res.error || 'Failed';
      }
    } catch (e) {
      entry.error = e.message || 'Error';
    }
    entry.sending = false;
    _waRenderAttachPanel();
  }
  _waRenderMessages();
  _waRenderConvList();
  _waScrollBottom();
  const allDone = waAttachFiles.every(f => f.sent || f.error);
  if (allDone) {
    setTimeout(() => { waAttachFiles = []; _waRenderAttachPanel(); }, 2000);
  }
}

async function _waSearch(query) {
  waState.searchQuery = query;
  if (!query || query.length < 2) { waState.searchResults = []; _waRenderSearchResults(); return; }
  try {
    const res = await DbClient.fetch(`/api/whatsapp/search?q=${encodeURIComponent(query)}`);
    if (res.ok) waState.searchResults = res.results || [];
    _waRenderSearchResults();
  } catch (e) { console.warn('[WA] search error', e); }
}

function _waRenderSearchResults() {
  const panel = document.getElementById('wa-search-results');
  if (!panel) return;
  if (!waState.searchResults.length) {
    panel.innerHTML = waState.searchQuery ? '<div class="wa-empty" style="padding:20px;">No results found</div>' : '';
    panel.style.display = waState.searchQuery ? 'block' : 'none';
    return;
  }
  panel.style.display = 'block';
  panel.innerHTML = waState.searchResults.map(r => {
    const time = _waTime(r.timestamp);
    const highlight = (text, q) => {
      if (!q) return esc(text);
      const escaped = esc(text);
      const re = new RegExp(`(${esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
      return escaped.replace(re, '<mark>$1</mark>');
    };
    return `<div class="wa-search-item" onclick="_waSelectConv('${esc(r.phone)}');document.getElementById('wa-search-input').value='';waState.searchResults=[];waState.searchQuery='';_waRenderSearchResults();">
      <div class="wa-search-name">${esc(r.name || _waFormatPhone(r.phone))}</div>
      <div class="wa-search-text">${highlight(r.text, waState.searchQuery)}</div>
      <div class="wa-search-time">${time}</div>
    </div>`;
  }).join('');
}

async function _waFetchQuickReplies() {
  try {
    const res = await DbClient.fetch('/api/whatsapp/quick-replies');
    if (res.ok) waState.quickReplies = res.quickReplies || [];
  } catch (e) { console.warn('[WA] fetch quick replies error', e); }
}

function _waShowQuickReplies() {
  const modal = document.getElementById('wa-qr-modal');
  if (!modal) return;
  const qrList = waState.quickReplies;
  modal.innerHTML = `
    <div class="wa-modal-overlay" onclick="_waCloseQuickReplies()"></div>
    <div class="wa-modal-content">
      <div class="wa-modal-header">
        <h3>Quick Replies</h3>
        <button onclick="_waCloseQuickReplies()">✕</button>
      </div>
      <div class="wa-modal-body">
        <div class="wa-qr-form">
          <input type="text" id="wa-qr-shortcut" placeholder="/shortcut" style="width:120px;">
          <input type="text" id="wa-qr-text" placeholder="Reply text..." style="flex:1;">
          <button class="btn-primary" onclick="_waSaveQuickReply()">Save</button>
        </div>
        <div class="wa-qr-list">
          ${qrList.length ? qrList.map(r => `
            <div class="wa-qr-item">
              <div class="wa-qr-shortcut">${esc(r.shortcut)}</div>
              <div class="wa-qr-text">${esc(r.text)}</div>
              <div class="wa-qr-actions">
                <button onclick="_waUseQuickReply('${esc(r.text)}')" title="Use"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
                <button onclick="_waDeleteQuickReply('${esc(r.id)}')" title="Delete"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>
              </div>
            </div>
          `).join('') : '<div class="wa-empty" style="padding:20px;">No quick replies yet. Add one above.</div>'}
        </div>
      </div>
    </div>
  `;
  modal.style.display = 'flex';
}

function _waCloseQuickReplies() {
  const modal = document.getElementById('wa-qr-modal');
  if (modal) modal.style.display = 'none';
}

async function _waSaveQuickReply() {
  const shortcut = document.getElementById('wa-qr-shortcut')?.value?.trim();
  const text = document.getElementById('wa-qr-text')?.value?.trim();
  if (!shortcut || !text) return;
  try {
    await DbClient.fetch('/api/whatsapp/quick-replies', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shortcut, text })
    });
    await _waFetchQuickReplies();
    _waShowQuickReplies();
  } catch (e) { console.warn('[WA] save quick reply error', e); }
}

async function _waDeleteQuickReply(id) {
  try {
    await DbClient.fetch(`/api/whatsapp/quick-replies/${id}`, { method: 'DELETE' });
    await _waFetchQuickReplies();
    _waShowQuickReplies();
  } catch (e) { console.warn('[WA] delete quick reply error', e); }
}

function _waUseQuickReply(text) {
  const input = document.getElementById('wa-send-input');
  if (input) input.value = text;
  _waCloseQuickReplies();
  if (input) input.focus();
}

function _waCheckQuickReplyShortcut(e) {
  const input = document.getElementById('wa-send-input');
  if (!input) return;
  const val = input.value.trim();
  if (!val.startsWith('/')) return;
  const match = waState.quickReplies.find(r => r.shortcut.toLowerCase() === val.toLowerCase());
  if (match) {
    input.value = match.text;
  }
}

async function _waFetchStats() {
  try {
    const res = await DbClient.fetch('/api/whatsapp/stats');
    if (res.ok) waState.stats = res.stats || null;
  } catch (e) { console.warn('[WA] fetch stats error', e); }
}

function _waRenderDashboard() {
  const dash = document.getElementById('wa-dashboard');
  if (!dash || !waState.stats) { if (dash) dash.style.display = 'none'; return; }
  const s = waState.stats;
  dash.style.display = 'block';
  dash.innerHTML = `
    <div class="wa-dash-cards">
      <div class="wa-dash-card">
        <div class="wa-dash-num">${s.totalConv}</div>
        <div class="wa-dash-label">Total Conversations</div>
      </div>
      <div class="wa-dash-card wa-dash-open">
        <div class="wa-dash-num">${s.openConv}</div>
        <div class="wa-dash-label">Open</div>
      </div>
      <div class="wa-dash-card wa-dash-pending">
        <div class="wa-dash-num">${s.pendingConv}</div>
        <div class="wa-dash-label">Pending</div>
      </div>
      <div class="wa-dash-card wa-dash-closed">
        <div class="wa-dash-num">${s.closedConv}</div>
        <div class="wa-dash-label">Closed</div>
      </div>
      <div class="wa-dash-card wa-dash-unread">
        <div class="wa-dash-num">${s.unreadTotal}</div>
        <div class="wa-dash-label">Unread</div>
      </div>
      <div class="wa-dash-card wa-dash-today">
        <div class="wa-dash-num">${s.todayMsgs}</div>
        <div class="wa-dash-label">Today's Messages</div>
      </div>
    </div>
  `;
}

function _waSetFilter(filter) {
  waState.filter = filter;
  waContactsFetched = false;
  document.querySelectorAll('.wa-filter-tab').forEach(t => t.classList.toggle('active', t.dataset.filter === filter));
  _waFetchConversations().then(() => _waRenderConvList());
}

function renderWhatsApp(container) {
  container.innerHTML = `
    <div id="wa-qr-header">
      <div style="max-width:500px;margin:40px auto;text-align:center;">
        <h2 style="font-size:20px;color:var(--wa-text);margin-bottom:8px;">WhatsApp Business</h2>
        <p style="color:var(--wa-text-secondary);font-size:13px;margin-bottom:24px;">Connect your WhatsApp number to send and receive messages from the ERP.</p>
        <div class="wa-qr-box" style="display:inline-block;">
          <div id="wa-qr-display" style="width:256px;height:256px;display:flex;align-items:center;justify-content:center;color:#999;">Checking status...</div>
        </div>
        <div style="margin-top:16px;">
          <button class="btn-primary" id="wa-start-btn" onclick="_waStartPairing()">Start Pairing</button>
        </div>
        <div style="margin-top:20px;max-width:400px;margin-left:auto;margin-right:auto;text-align:left;font-size:13px;color:var(--wa-text-secondary);">
          <p><strong>How to pair:</strong></p>
          <ol style="margin:8px 0 0 20px;line-height:1.8;">
            <li>Open WhatsApp on your phone</li>
            <li>Tap Menu (⋮) → Linked Devices → Link a Device</li>
            <li>Scan the QR code above</li>
          </ol>
        </div>
      </div>
    </div>

    <div id="wa-inbox-view" style="display:none;flex-direction:column;height:100%;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <h2 style="font-size:20px;color:var(--wa-text);margin:0;">WhatsApp</h2>
        <div style="display:flex;align-items:center;gap:12px;">
          <div id="wa-status-indicator" class="wa-status-dot online" title="Connected"></div>
          <div id="wa-status-text" style="font-size:12px;color:var(--wa-text-secondary);">Connected</div>
          <button class="wa-toolbar-btn" onclick="_waDisconnect()" title="Disconnect" style="color:#d93025;" id="wa-disconnect-btn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18.36 6.64a9 9 0 0 1 0 12.73M5.64 5.64a9 9 0 0 0 0 12.73"/><path d="M1 1l22 22"/><line x1="12" y1="2" x2="12" y2="6"/></svg></button>
          <button class="wa-toolbar-btn" onclick="_waToggleChatSearch()" title="Search" style="font-size:18px;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></button>
        </div>
      </div>
      <div id="wa-dashboard" style="display:none;"></div>
      <div id="wa-monitor-strip" style="display:none;"></div>
      <div class="wa-layout" style="flex:1;">
        <div class="wa-conv-list">
          <div class="wa-conv-header"><span>Chats</span></div>
          <div class="wa-search-bar">
            <input type="text" id="wa-search-input" placeholder="Search messages..." oninput="_waSearch(this.value)">
          </div>
          <div id="wa-search-results" class="wa-search-results" style="display:none;"></div>
          <div class="wa-filter-tabs">
            <button class="wa-filter-tab active" data-filter="all" onclick="_waSetFilter('all')">All</button>
            <button class="wa-filter-tab" data-filter="open" onclick="_waSetFilter('open')">Open</button>
            <button class="wa-filter-tab" data-filter="pending" onclick="_waSetFilter('pending')">Pending</button>
            <button class="wa-filter-tab" data-filter="closed" onclick="_waSetFilter('closed')">Closed</button>
            <button class="wa-filter-tab" data-filter="archived" onclick="_waSetFilter('archived')">Archived</button>
          </div>
          <div class="wa-conv-items" id="wa-conv-list">
            <div class="wa-empty" style="padding:40px 0;">No conversations</div>
          </div>
        </div>
        <div class="wa-chat-area" id="wa-chat-area">
          <div class="wa-chat-header" id="wa-chat-header"></div>
          <div class="wa-chat-search" id="wa-chat-search" style="display:none;">
            <input type="text" id="wa-chat-search-input" placeholder="Search in conversation..." oninput="_waChatSearch(this.value)">
            <button class="wa-toolbar-btn" onclick="_waToggleChatSearch()" title="Close">✕</button>
          </div>
          <div class="wa-messages" id="wa-messages">
            <div class="wa-no-select">
              <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              <div>Select a conversation</div>
            </div>
          </div>
          <div class="wa-reply-bar" id="wa-reply-bar" style="display:none;"></div>
          <div id="wa-emoji-panel" class="wa-emoji-panel" style="display:none;"></div>
          <input type="file" id="wa-file-input" style="display:none" onchange="_waHandleFileSelect(event)" accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip,.rar" multiple>
          <div id="wa-attach-panel" class="wa-attach-panel" style="display:none;"></div>
          <div class="wa-send-bar">
            <button class="wa-toolbar-btn" onclick="_waTriggerAttach()" title="Attach file"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg></button>
            <button class="wa-toolbar-btn" onclick="_waToggleEmoji()" title="Emoji"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></button>
            <button class="wa-toolbar-btn" onclick="_waShowQuickReplies()" title="Quick Replies"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></button>
            <button id="wa-record-btn" class="wa-record-btn" onclick="_waToggleRecording()" title="Voice message">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
            </button>
            <input type="text" id="wa-send-input" placeholder="Type a message..." onkeydown="_waHandleKeydown(event)" oninput="_waCheckQuickReplyShortcut(event)">
            <button id="wa-send-btn" onclick="_waSendMessage()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            </button>
          </div>
        </div>
        <div class="wa-customer-panel" id="wa-customer-panel"></div>
      </div>
    </div>
    <div id="wa-qr-modal" class="wa-modal" style="display:none;"></div>
    <div id="wa-context-menu" class="wa-context-menu" style="display:none;"></div>
  `;

  waState = { ...waState, conversations: [], messages: [], selectedPhone: null, customer: null, replyingTo: null, typing: {}, filter: 'all', searchQuery: '', searchResults: [], chatSearchQuery: '' };

  DbClient.fetch('/api/whatsapp/linked-device/start', { method: 'POST' }).catch(() => {});

  _waStartQrPolling();
  _waFetchQuickReplies();
  _waFetchStats().then(() => _waRenderDashboard());

  if (waPollTimer) clearInterval(waPollTimer);
  waPollTimer = setInterval(_waPoll, 5000);

  if (waSyncTimer) clearInterval(waSyncTimer);
  waSyncTimer = setInterval(() => {
    if (waState.selectedPhone) _waRefreshActiveChat();
    _waRefreshChatList();
  }, 15000);

  document.addEventListener('click', _waHideContextMenu);

  if (waStatusTimer) clearInterval(waStatusTimer);
  waStatusTimer = setInterval(_waCheckStatus, 5000);

  document.addEventListener('visibilitychange', function _waVisibilityHandler() {
    if (!document.hidden) {
      _waPoll();
      _waCheckStatus();
      _waRefreshChatList();
      if (waState.selectedPhone) _waRefreshActiveChat();
    }
  });
}


