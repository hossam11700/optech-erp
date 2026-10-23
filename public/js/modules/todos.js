// ═══════════════════════════════════════════
// TODO LIST — operations task management
// ═══════════════════════════════════════════

const TODO_CATEGORIES = ['Installation','Support','Admin','Client','Supply'];
const TODO_CAT_COLORS = {Installation:'#6a1b9a',Support:'#1565C0',Admin:'#2E7D32',Client:'#e65100',Supply:'#00897B'};
const TODO_PRI_COLORS = {high:'#c62828',medium:'#e65100',low:'#888'};
const TODO_MAX = 200;

let _todoFilter = 'all';

function _todosTrim() {
    if (db.todos.length > TODO_MAX) {
        const done = db.todos.filter(t => t.done);
        const toRemove = db.todos.length - TODO_MAX;
        if (done.length >= toRemove) {
            done.sort((a, b) => (a.created || '') < (b.created || '') ? -1 : 1);
            const removeIds = new Set(done.slice(0, toRemove).map(t => t.id));
            db.todos = db.todos.filter(t => !removeIds.has(t.id));
        }
    }
}

function _addTodo() {
    const titleEl = document.getElementById('todo-add-title');
    const catEl = document.getElementById('todo-add-cat');
    const priEl = document.getElementById('todo-add-pri');
    const dueEl = document.getElementById('todo-add-due');
    if (!titleEl) return;
    const title = titleEl.value.trim();
    if (!title) { toast(__('Enter a task title'), 'warn'); return; }
    db.todos.unshift({
        id: Date.now().toString(),
        title: title,
        done: false,
        category: catEl ? catEl.value : 'Admin',
        priority: priEl ? priEl.value : 'medium',
        dueDate: dueEl ? dueEl.value : '',
        assignee: '',
        notes: '',
        created: _isoToday()
    });
    _todosTrim();
    saveDB('todos');
    logActivity('todo', __('Added task: ') + title);
    titleEl.value = '';
    if (dueEl) dueEl.value = '';
    _renderTodoList();
}

function _toggleTodo(id) {
    const t = db.todos.find(x => x.id === id);
    if (!t) return;
    t.done = !t.done;
    saveDB('todos');
    _renderTodoList();
}

function _deleteTodo(id) {
    const idx = db.todos.findIndex(x => x.id === id);
    if (idx === -1) return;
    const removed = db.todos.splice(idx, 1)[0];
    saveDB('todos');
    logActivity('todo', __('Deleted task: ') + removed.title, {action:'delete',collection:'todos',data:JSON.stringify(removed)});
    toast(__('Task deleted'), 'info');
    _renderTodoList();
}

function _editField(id, field, value) {
    const t = db.todos.find(x => x.id === id);
    if (!t) return;
    t[field] = value;
    saveDB('todos');
    _renderTodoList();
}

let _dragId = null;
function _dragStart(e, id) {
    _dragId = id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    const row = e.target.closest('.todo-row');
    if (row) setTimeout(() => row.style.opacity = '.3', 0);
}
function _dragOver(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const section = e.target.closest('[data-priority]');
    if (section && !section.classList.contains('drag-over')) {
        section.classList.add('drag-over');
    }
}
function _dragLeave(e) {
    const section = e.target.closest('[data-priority]');
    if (section && !section.contains(e.relatedTarget)) {
        section.classList.remove('drag-over');
    }
}
function _drop(e, targetPriority) {
    e.preventDefault();
    const section = e.target.closest('[data-priority]');
    if (section) section.classList.remove('drag-over');
    const id = _dragId || e.dataTransfer.getData('text/plain');
    if (!id) return;
    const t = db.todos.find(x => x.id === id);
    if (!t) return;
    if (targetPriority === 'done') {
        t.done = true;
    } else {
        t.done = false;
        t.priority = targetPriority;
    }
    saveDB('todos');
    logActivity('todo', __('Moved task "') + t.title + __('" to ') + targetPriority);
    _renderTodoList();
}
function _todoGroups() {
    const groups = { high: [], medium: [], low: [], done: [] };
    (db.todos || []).forEach(t => {
        if (t.done) { groups.done.push(t); return; }
        groups[t.priority || 'medium'].push(t);
    });
    const sortByDue = (a, b) => (a.dueDate || '').localeCompare(b.dueDate || '');
    groups.high.sort(sortByDue);
    groups.medium.sort(sortByDue);
    groups.low.sort(sortByDue);
    groups.done.sort((a, b) => (b.updated || b.created || '') < (a.updated || a.created || '') ? -1 : 1);
    return groups;
}

function _todoRowHTML(t) {
    const catColor = TODO_CAT_COLORS[t.category] || '#888';
    const isOverdue = t.dueDate && t.dueDate < _isoToday() && !t.done;
    return `<div class="todo-row" data-id="${t.id}" draggable="true" ondragstart="_dragStart(event,'${t.id}')" style="display:flex;align-items:center;gap:10px;padding:6px 10px;margin:2px -10px;border-radius:6px;cursor:grab;${t.done?'opacity:.5;':''}${isOverdue?'background:rgba(198,40,40,.04);':''}">
        <input type="checkbox" ${t.done?'checked':''} onchange="_toggleTodo('${t.id}')" style="cursor:pointer;width:16px;height:16px;accent-color:#2E7D32;flex-shrink:0;">
        <div style="flex:1;min-width:0;cursor:pointer;" onclick="_inlineEditShow(this,'${t.id}','title')">
            <span style="font-size:13px;font-weight:600;${t.done?'text-decoration:line-through;color:var(--text-muted);':''}">${escapeHtml(t.title)}</span>
            ${isOverdue?`<span style="font-size:10px;color:#c62828;margin-left:6px;">${icon('warning')} ${__('Overdue')}</span>`:''}
        </div>
        <span style="font-size:10px;background:${catColor}18;color:${catColor};padding:2px 10px;border-radius:8px;font-weight:600;white-space:nowrap;cursor:pointer;" onclick="_inlineEditShow(this,'${t.id}','category')">${t.category||'Admin'}</span>
        <span style="font-size:11px;color:var(--text-muted,#888);white-space:nowrap;cursor:pointer;min-width:75px;text-align:center;" onclick="_inlineEditShow(this,'${t.id}','dueDate')">${t.dueDate || '—'}</span>
        ${t.assignee?`<span style="font-size:10px;color:var(--text-muted);background:var(--border-color,#eee);padding:1px 8px;border-radius:8px;white-space:nowrap;">${escapeHtml(t.assignee)}</span>`:''}
        <button onclick="_deleteTodo('${t.id}')" style="background:none;border:none;cursor:pointer;color:#c62828;font-size:13px;padding:2px 6px;line-height:1;border-radius:4px;opacity:.4;transition:opacity .15s;" title="${__('Delete')}" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=.4">${_S.x}</button>
    </div>
    ${t.notes ? `<div style="font-size:11px;color:var(--text-muted,#888);padding:2px 0 4px 36px;font-style:italic;border-left:2px solid var(--border-color,#eee);">${escapeHtml(t.notes)}</div>` : ''}`;
}

function _inlineEditShow(el, id, field) {
    if (el.querySelector('input,select')) return;
    const t = db.todos.find(x => x.id === id);
    if (!t) return;
    const current = t[field] || '';
    if (field === 'category') {
        const sel = document.createElement('select');
        sel.style.cssText = 'font-size:11px;padding:1px 4px;border:1px solid #1565C0;border-radius:4px;outline:none;background:var(--card-bg,white);';
        TODO_CATEGORIES.forEach(c => {
            const o = document.createElement('option');
            o.value = c; o.textContent = c;
            if (c === current) o.selected = true;
            sel.appendChild(o);
        });
        sel.onchange = () => { _editField(id, field, sel.value); };
        sel.onblur = () => { _editField(id, field, sel.value); };
        el.textContent = '';
        el.appendChild(sel);
        sel.focus();
    } else if (field === 'priority') {
        const sel = document.createElement('select');
        sel.style.cssText = 'font-size:11px;padding:1px 4px;border:1px solid #1565C0;border-radius:4px;outline:none;background:var(--card-bg,white);';
        ['low','medium','high'].forEach(p => {
            const o = document.createElement('option');
            o.value = p; o.textContent = p.charAt(0).toUpperCase() + p.slice(1);
            if (p === current) o.selected = true;
            sel.appendChild(o);
        });
        sel.onchange = () => { _editField(id, field, sel.value); };
        sel.onblur = () => { _editField(id, field, sel.value); };
        el.textContent = '';
        el.appendChild(sel);
        sel.focus();
    } else if (field === 'dueDate') {
        const inp = document.createElement('input');
        inp.type = 'date';
        inp.value = current;
        inp.style.cssText = 'font-size:11px;padding:1px 4px;border:1px solid #1565C0;border-radius:4px;outline:none;width:100px;background:var(--card-bg,white);';
        inp.onchange = () => { _editField(id, field, inp.value); };
        inp.onblur = () => { _editField(id, field, inp.value); };
        el.textContent = '';
        el.appendChild(inp);
        inp.focus();
    } else {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = current;
        inp.style.cssText = 'font-size:13px;padding:1px 4px;border:1px solid #1565C0;border-radius:4px;outline:none;width:80%;background:var(--card-bg,white);font-family:inherit;';
        inp.onkeydown = (e) => {
            if (e.key === 'Enter') { _editField(id, field, inp.value); }
            if (e.key === 'Escape') { _editField(id, field, current); }
        };
        inp.onblur = () => { _editField(id, field, inp.value); };
        el.textContent = '';
        el.appendChild(inp);
        inp.focus();
        inp.select();
    }
}

function _todoStats() {
    const todos = db.todos || [];
    const total = todos.length;
    const done = todos.filter(t => t.done).length;
    const active = total - done;
    const overdue = todos.filter(t => !t.done && t.dueDate && t.dueDate < _isoToday()).length;
    const byCat = {};
    TODO_CATEGORIES.forEach(c => { byCat[c] = todos.filter(t => !t.done && t.category === c).length; });
    return { total, done, active, overdue, byCat };
}

function _renderTodoList() {
    const listEl = document.getElementById('todo-list-area');
    const summaryEl = document.getElementById('todo-summary-area');
    if (!listEl) return;
    const groups = _todoGroups();
    const groupLabels = {
        high: { label: __('High Priority'), color: '#c62828' },
        medium: { label: __('Medium Priority'), color: '#e65100' },
        low: { label: __('Low Priority'), color: '#888' },
        done: { label: __('Completed'), color: '#2E7D32' }
    };

    let html = '';
    for (const [key, label] of Object.entries(groupLabels)) {
        const items = groups[key];
        if (!items || !items.length) continue;
        if (_todoFilter === 'active' && key === 'done') continue;
        if (_todoFilter === 'done' && key !== 'done') continue;
        html += `<div data-priority="${key}" ondragover="_dragOver(event)" ondragleave="_dragLeave(event)" ondrop="_drop(event,'${key}')" style="margin-bottom:12px;background:var(--bg-gray,#f8faf9);border-radius:var(--radius-md,7px);border-left:3px solid ${label.color};padding:10px 14px;box-shadow:0 1px 4px rgba(0,0,0,.03);transition:border-color .2s,box-shadow .2s;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                <span style="width:10px;height:10px;border-radius:50%;background:${label.color};flex-shrink:0;box-shadow:0 0 6px ${label.color}55;"></span>
                <span style="font-size:12px;font-weight:700;color:${label.color};text-transform:uppercase;letter-spacing:.5px;">${label.label}</span>
                <span style="font-size:10px;color:var(--text-muted);background:var(--card-bg,white);padding:0 9px;border-radius:9px;font-weight:600;line-height:18px;border:1px solid var(--border-color,#eee);">${items.length}</span>
            </div>`;
        html += items.map(t => _todoRowHTML(t)).join('');
        html += '</div>';
    }
    if (!html) {
        html = '<div style="text-align:center;padding:28px 20px;color:var(--text-muted,#888);font-size:13px;"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#888" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;margin:0 auto 10px;"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>' + __('No tasks yet — add your first one above.') + '</div>';
    }
    listEl.innerHTML = html;

    if (summaryEl) {
        const stats = _todoStats();
        let catHtml = '';
        TODO_CATEGORIES.forEach(c => {
            if (stats.byCat[c] > 0) {
                catHtml += `<div style="display:flex;justify-content:space-between;font-size:11px;padding:2px 0;"><span style="color:${TODO_CAT_COLORS[c]};">${c}</span><span>${stats.byCat[c]}</span></div>`;
            }
        });
        summaryEl.innerHTML = `
            <div style="font-size:12px;font-weight:700;margin-bottom:6px;">${__('Summary')}</div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
                <span style="font-size:11px;color:var(--text-muted);">${__('Total: ')}<strong>${stats.total}</strong></span>
                <span style="font-size:11px;color:#2E7D32;">${__('Done: ')}<strong>${stats.done}</strong></span>
                <span style="font-size:11px;color:#c62828;">${__('Overdue: ')}<strong>${stats.overdue}</strong></span>
            </div>
            ${catHtml ? '<div style="border-top:1px solid var(--border-color,#eee);padding-top:4px;">' + catHtml + '</div>' : ''}
            <div style="margin-top:8px;display:flex;gap:6px;">
                <button onclick="_filterTodos('all')" id="todo-f-all" style="font-size:10px;padding:2px 10px;border-radius:10px;border:1px solid var(--border-color,#ddd);background:var(--card-bg,white);cursor:pointer;color:var(--text-color);">${__('All')}</button>
                <button onclick="_filterTodos('active')" id="todo-f-active" style="font-size:10px;padding:2px 10px;border-radius:10px;border:1px solid var(--border-color,#ddd);background:var(--card-bg,white);cursor:pointer;color:var(--text-color);">${__('Active')}</button>
                <button onclick="_filterTodos('done')" id="todo-f-done" style="font-size:10px;padding:2px 10px;border-radius:10px;border:1px solid var(--border-color,#ddd);background:var(--card-bg,white);cursor:pointer;color:var(--text-color);">${__('Done')}</button>
            </div>`;
    }
}

function _filterTodos(filter) {
    _todoFilter = filter;
    document.querySelectorAll('[id^="todo-f-"]').forEach(b => { b.style.background = 'var(--card-bg,white)'; b.style.color = 'var(--text-color)'; });
    const active = document.getElementById('todo-f-' + filter);
    if (active) { active.style.background = '#1A4325'; active.style.color = 'white'; active.style.borderColor = '#1A4325'; }
    _renderTodoList();
}

function renderTodoSection(container) {
    const stats = _todoStats();
    container.innerHTML = `
    <div style="background:var(--card-bg,white);padding:20px;border-radius:8px;margin-top:20px;box-shadow:0 2px 10px rgba(0,0,0,.05);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="margin:0;display:flex;align-items:center;gap:6px;font-size:15px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>${__(' Operations Tasks')}</h3>
            <div style="display:flex;gap:6px;align-items:center;">
                <span style="font-size:11px;color:var(--text-muted);background:var(--border-color);padding:2px 10px;border-radius:10px;font-weight:600;">${stats.active}${__(' active')}</span>
                <button onclick="document.getElementById('todo-add-bar').style.display='flex';this.style.display='none'" style="background:#1A4325;color:white;border:none;padding:5px 14px;border-radius:6px;cursor:pointer;font-size:11px;font-weight:600;">${__('+ Add Task')}</button>
            </div>
        </div>
        <div id="todo-add-bar" style="display:none;align-items:center;gap:8px;margin-bottom:12px;padding:10px;background:var(--bg-gray,#f5f5f5);border-radius:8px;flex-wrap:wrap;">
            <input id="todo-add-title" type="text" placeholder="${__('Task title...')}" style="flex:1;min-width:140px;border:1.5px solid var(--border-color,#ddd);padding:7px 10px;border-radius:6px;font-size:13px;outline:none;font-family:inherit;background:var(--card-bg,white);">
            <select id="todo-add-cat" style="border:1.5px solid var(--border-color,#ddd);padding:7px 8px;border-radius:6px;font-size:12px;outline:none;background:var(--card-bg,white);">
                ${TODO_CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('')}
            </select>
            <select id="todo-add-pri" style="border:1.5px solid var(--border-color,#ddd);padding:7px 8px;border-radius:6px;font-size:12px;outline:none;background:var(--card-bg,white);">
                <option value="low">${__('Low')}</option>
                <option value="medium" selected>${__('Medium')}</option>
                <option value="high">${__('High')}</option>
            </select>
            <input id="todo-add-due" type="date" style="border:1.5px solid var(--border-color,#ddd);padding:6px 8px;border-radius:6px;font-size:12px;outline:none;background:var(--card-bg,white);">
            <button onclick="_addTodo()" style="background:#2E7D32;color:white;border:none;padding:7px 16px;border-radius:6px;cursor:pointer;font-size:12px;font-weight:700;">${__('+ Add')}</button>
            <button onclick="document.getElementById('todo-add-bar').style.display='none';document.querySelector('[onclick*=\"Add Task\"]').style.display='inline-block'" style="background:transparent;border:none;cursor:pointer;color:#888;font-size:16px;padding:4px;">×</button>
        </div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:16px;">
            <div id="todo-list-area" style="max-height:420px;overflow-y:auto;"></div>
            <div id="todo-summary-area" style="padding:8px 0;"></div>
        </div>
    </div>`;
    _renderTodoList();
    _filterTodos('all');
}
