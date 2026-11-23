/* ═══════════════════════════════════════════════════════════════════
   LIST CONTROLS — one shared sort + count toolbar for every data table

   Why this file exists
   ───────────────────
   Nine business lists each shipped their own copy of the same row-hiding
   search filter, and none of them could be sorted at all: there was no
   <th onclick>, no sort state, and no way to answer "newest invoice",
   "largest quotation" or "customers in Cairo" without scanning by eye.

   How it works
   ────────────
   LC_DEFS below is a declarative registry keyed by <table id>. Each entry
   lists which columns are sortable and how to read them. Column *labels*
   are read from the existing <th> textContent at attach time, so i18n
   stays automatic and no label is ever duplicated here.

   attachAllListControls() is idempotent and is re-run by a MutationObserver
   on #view-container, which is what makes the controls survive
   _refreshView(), setLanguage(), inventory tab switches and tbody-only
   re-renders (customer save/delete, filterInv).

   Design notes that are easy to get wrong later
   ─────────────────────────────────────────────
   • Rows are REORDERED, never re-celled. The mobile card CSS keys off
     td:nth-child and every filterX() hides rows via style.display — both
     only survive if the <td> order is untouched.
   • Every pass must be a no-op when nothing changed (toolbar already
     present, order already correct, count text unchanged), otherwise the
     MutationObserver loops. It converges after at most two passes.
   • Rows carrying a colspan attribute are empty-state placeholders; they
     are pinned to the end rather than sorted.
   • Sort state lives in window._listState (memory only), which is what
     makes it survive a re-render without persisting to disk.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var LC_BAR = 'lc-bar';
  var LC_ATTR = 'data-lc-bar';

  /* ── Registry ──────────────────────────────────────────────────────
     i    : 0-based cell index of the column
     type : 'string' | 'number' | 'date' | 'money'   (default 'string')
     filter : name of the existing filterX() function for this list, used
              by Reset to clear the list's search box too.
     Default direction: 'date' and 'money' sort newest/largest first,
     'number' and 'string' sort ascending.                                    */
  var LC_DEFS = {
    'inv-table': { filter: 'filterInvoices', cols: [
      { i: 0 }, { i: 1 }, { i: 2, type: 'date' }, { i: 3, type: 'money' }, { i: 4 }
    ] },
    'q-table': { filter: 'filterQuotations', cols: [
      { i: 0 }, { i: 1 }, { i: 2, type: 'date' }, { i: 3, type: 'date' },
      { i: 4, type: 'money' }, { i: 5 }
    ] },
    'rec-table': { filter: 'filterReceipts', cols: [
      { i: 0 }, { i: 1 }, { i: 2, type: 'money' }, { i: 3, type: 'date' }
    ] },
    'customers-table': { filter: 'filterCustomers', cols: [
      { i: 0, type: 'number', noSearch: true }, { i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }, { i: 5 }
    ] },
    'leads-tbl': { filter: 'filterLeads', cols: [
      { i: 0, type: 'number', noSearch: true }, { i: 1 }, { i: 2 }, { i: 3 }, { i: 4, type: 'money' },
      { i: 5 }, { i: 6 }, { i: 7 }, { i: 8, type: 'date' }
    ] },
    /* inventory: column 0 is the thumbnail, so it is deliberately absent. */
    'inv-items-table': { filter: 'filterInv', cols: [
      { i: 1 }, { i: 2 }, { i: 3 }, { i: 4, type: 'number' }, { i: 5, type: 'number' },
      { i: 6, type: 'money' }, { i: 7, type: 'money' }, { i: 8 }
    ] },
    'inv-movements-table': { cols: [
      { i: 0, type: 'date' }, { i: 1 }, { i: 2 }, { i: 3, type: 'number' },
      { i: 4 }, { i: 5 }, { i: 6 }, { i: 7 }
    ] },
    'inv-lowstock-table': { cols: [
      { i: 0 }, { i: 1 }, { i: 2, type: 'number' }, { i: 3, type: 'number' },
      { i: 4, type: 'number' }
    ] },
    'po-table': { filter: 'filterPO', cols: [
      { i: 0 }, { i: 1, type: 'date' }, { i: 2 }, { i: 3, type: 'number' },
      { i: 4, type: 'money' }, { i: 5 }
    ] },
    'purch-table': { filter: 'filterPurchases', cols: [
      { i: 0 }, { i: 1, type: 'date' }, { i: 2 }, { i: 3, type: 'number' },
      { i: 4, type: 'money' }, { i: 5, type: 'number' }, { i: 6, type: 'money' },
      { i: 7, type: 'money' }, { i: 8 }
    ] },
    'dispatch-list-table': { filter: 'filterDispatch', cols: [
      { i: 0 }, { i: 1, type: 'date' }, { i: 2 }, { i: 3 },
      { i: 4, type: 'number' }, { i: 5 }
    ] }
  };
  window.LC_DEFS = LC_DEFS;

  window._listState = window._listState || {};

  var _lcSeq = 0;
  var _lcTimer = null;
  var _lcObserver = null;

  /* Translate if i18n is loaded, otherwise fall back to the source key —
     same contract as window.__ so a missing translation never shows a
     raw identifier to the user. */
  function _t(k) { return (typeof __ === 'function') ? __(k) : k; }

  /* ── Value normalisation ───────────────────────────────────────── */

  function _num(v) {
    var s = String(v == null ? '' : v).replace(/[^0-9.\-]/g, '');
    if (s === '' || s === '-' || s === '.' || s === '-.') return null;
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }

  /* Dates in this app are ISO (see _isoToday), which Date.parse handles.
     The explicit dd/mm/yyyy branch exists for hand-entered values; where
     day and month are both <= 12 the day-first reading is used, which is
     the convention this app's locale follows. */
  function _date(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return null;
    var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (m) {
      var a = +m[1], b = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      var day, mon;
      if (a > 12) { day = a; mon = b; }
      else if (b > 12) { mon = a; day = b; }
      else { day = a; mon = b; }
      var t = new Date(y, mon - 1, day).getTime();
      return isNaN(t) ? null : t;
    }
    var t2 = Date.parse(s);
    return isNaN(t2) ? null : t2;
  }

  function _cellVal(td, type) {
    var t = (td.textContent || '').replace(/\s+/g, ' ').trim();
    if (type === 'number' || type === 'money') return _num(t);
    if (type === 'date') return _date(t);
    return t;
  }

  /* Unparseable values always sort last, in BOTH directions, so a list
     never ends with a wall of blanks regardless of which way it is sorted. */
  function _compare(a, b, type, dir) {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    var r;
    if (type === 'string') {
      r = String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
    } else {
      r = a < b ? -1 : (a > b ? 1 : 0);
    }
    if (!r) return 0;
    return dir === 'desc' ? -r : r;
  }

  /* ── Row access ────────────────────────────────────────────────── */

  function _rowsOf(table) {
    var tb = table.tBodies && table.tBodies[0];
    if (!tb) return null;
    var all = Array.prototype.slice.call(tb.rows);
    var data = [], placeholders = [];
    all.forEach(function (r) {
      if (r.hasAttribute('colspan')) placeholders.push(r); else data.push(r);
    });
    return { tb: tb, data: data, placeholders: placeholders };
  }

  /* Stamp every row with a stable sequence number the first time it is
     seen. A full tbody re-render produces fresh rows in data order, so
     the sequence is what "Reset" restores the original order from. */
  function _stamp(rows) {
    rows.forEach(function (r) {
      if (!r.hasAttribute('data-lc-seq')) r.setAttribute('data-lc-seq', String(++_lcSeq));
    });
  }

  function _reorder(tb, ordered, placeholders) {
    var frag = document.createDocumentFragment();
    ordered.forEach(function (r) { frag.appendChild(r); });
    placeholders.forEach(function (r) { frag.appendChild(r); });
    tb.appendChild(frag);
  }

  /* ── Sorting ───────────────────────────────────────────────────── */

  function _colOf(def, idx) {
    for (var i = 0; i < def.cols.length; i++) if (def.cols[i].i === idx) return def.cols[i];
    return null;
  }

  function _applySort(table, def, state) {
    var got = _rowsOf(table);
    if (!got || got.data.length < 2) return;
    _stamp(got.data);

    var col = (state && state.col >= 0) ? _colOf(def, state.col) : null;
    if (!col) return;                       // no active sort — leave DOM order alone

    var type = col.type || 'string';
    var keyed = got.data.map(function (r, idx) {
      var td = r.cells[col.i];
      return {
        r: r,
        v: td ? _cellVal(td, type) : null,
        seq: +r.getAttribute('data-lc-seq') || 0,
        idx: idx
      };
    });

    keyed.sort(function (a, b) {
      var c = _compare(a.v, b.v, type, state.dir);
      return c || (a.seq - b.seq);          // stable: equal keys keep their order
    });

    /* Only touch the DOM when the order actually changes — this is what
       stops the MutationObserver from re-firing forever. */
    var changed = keyed.some(function (k, i) { return got.data[i] !== k.r; });
    if (!changed) return;
    _reorder(got.tb, keyed.map(function (k) { return k.r; }), got.placeholders);
  }

  function _restoreOrder(table) {
    var got = _rowsOf(table);
    if (!got || got.data.length < 2) return;
    _stamp(got.data);
    var ordered = got.data.slice().sort(function (a, b) {
      return (+a.getAttribute('data-lc-seq') || 0) - (+b.getAttribute('data-lc-seq') || 0);
    });
    var changed = ordered.some(function (r, i) { return got.data[i] !== r; });
    if (!changed) return;
    _reorder(got.tb, ordered, got.placeholders);
  }

  /* ── State ─────────────────────────────────────────────────────── */

  /* The default order of a list is its DATE column, newest first: the
     question a business list is opened for is almost always "what is new?".
     A list without a date column keeps the order the data came in.
     "Original order" stays available in the dropdown for anyone who wants
     the raw insertion order. */
  function _defaultSort(def) {
    var cols = (def && def.cols) || [];
    for (var i = 0; i < cols.length; i++) {
      if (cols[i].type === 'date') return { col: cols[i].i, dir: 'desc' };
    }
    return { col: -1, dir: 'asc' };
  }

  function _state(id) {
    if (!window._listState[id]) {
      var d = _defaultSort(LC_DEFS[id]);
      window._listState[id] = { col: d.col, dir: d.dir };
    }
    return window._listState[id];
  }

  /* Reset means "back to how this list opens", not "back to whatever the
     database happened to return first". */
  function _resetState(def, state) {
    var d = _defaultSort(def);
    state.col = d.col;
    state.dir = d.dir;
    return state;
  }

  /* ── Toolbar ───────────────────────────────────────────────────── */

  /* A single-child wrapper with overflow is the scroll container the
     table lives in (inventory, CRM). The toolbar must sit OUTSIDE it or
     it would scroll away with the columns. */
  function _host(table) {
    var p = table.parentElement;
    var view = document.getElementById('view-container');
    if (p && p.tagName === 'DIV' && p.children.length === 1 && p !== view &&
        /overflow/i.test(p.getAttribute('style') || '')) return p;
    return table;
  }

  function _buildBar(table, def, state) {
    var bar = document.createElement('div');
    bar.className = LC_BAR;
    bar.setAttribute(LC_ATTR, table.id);

    var left = document.createElement('div');
    left.className = 'lc-left';

    var lbl = document.createElement('label');
    lbl.className = 'lc-label';
    lbl.setAttribute('for', 'lc-sel-' + table.id);
    lbl.textContent = _t('Sort by');
    left.appendChild(lbl);

    var sel = document.createElement('select');
    sel.id = 'lc-sel-' + table.id;
    sel.className = 'lc-select';
    sel.setAttribute('aria-label', _t('Sort by'));
    var none = document.createElement('option');
    none.value = '-1';
    none.textContent = _t('Original order');
    sel.appendChild(none);

    var head = table.tHead && table.tHead.rows[0];
    def.cols.forEach(function (c) {
      var th = head ? head.cells[c.i] : null;
      var o = document.createElement('option');
      o.value = String(c.i);
      /* Labels come straight from the rendered <th>, so they follow the
         active language without being listed a second time here. */
      o.textContent = th ? (th.textContent || '').replace(/\s+/g, ' ').trim() : ('#' + (c.i + 1));
      sel.appendChild(o);
    });
    left.appendChild(sel);

    var dir = document.createElement('button');
    dir.type = 'button';
    dir.className = 'lc-dir';
    left.appendChild(dir);

    bar.appendChild(left);

    var right = document.createElement('div');
    right.className = 'lc-right';

    var count = document.createElement('span');
    count.className = 'lc-count';
    right.appendChild(count);

    var reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'lc-reset';
    reset.textContent = _t('Reset');
    right.appendChild(reset);

    bar.appendChild(right);

    sel.addEventListener('change', function () {
      var idx = parseInt(sel.value, 10);
      var st = _state(table.id);
      if (isNaN(idx) || idx < 0) {
        st.col = -1;
        _restoreOrder(table);
      } else {
        st.col = idx;
        st.dir = _defaultDir(_colOf(def, idx));
        _applySort(table, def, st);
      }
      _sync(table, def, st);
    });

    dir.addEventListener('click', function () {
      var st = _state(table.id);
      if (st.col < 0) {                    // nothing chosen yet — sort by first column
        st.col = def.cols[0].i;
        st.dir = _defaultDir(def.cols[0]);
      } else {
        st.dir = st.dir === 'asc' ? 'desc' : 'asc';
      }
      _applySort(table, def, st);
      _sync(table, def, st);
    });

    reset.addEventListener('click', function () {
      var st = _state(table.id);
      _resetState(def, st);
      _applySort(table, def, st);
      if (def.filter) {
        var input = document.querySelector('[oninput^="' + def.filter + '"]');
        if (input) input.value = '';
        if (typeof window[def.filter] === 'function') window[def.filter]('');
      }
      _sync(table, def, st);
    });

    /* Insert fully built, so the observer sees exactly one mutation. */
    var host = _host(table);
    host.parentElement.insertBefore(bar, host);
    return bar;
  }

  function _defaultDir(col) {
    if (!col) return 'asc';
    return (col.type === 'date' || col.type === 'money') ? 'desc' : 'asc';
  }

  function _sync(table, def, state) {
    var bar = document.querySelector('[' + LC_ATTR + '="' + table.id + '"]');
    if (!bar) return;

    var sel = bar.querySelector('.lc-select');
    if (sel && sel.value !== String(state.col)) sel.value = String(state.col);

    var dirBtn = bar.querySelector('.lc-dir');
    if (dirBtn) {
      var mark = state.col < 0 ? '↕' : (state.dir === 'desc' ? '▼' : '▲');
      var lbl = state.col < 0 ? _t('Sort direction')
        : (state.dir === 'desc' ? _t('Descending') : _t('Ascending'));
      if (dirBtn.textContent !== mark) dirBtn.textContent = mark;
      if (dirBtn.getAttribute('aria-label') !== lbl) dirBtn.setAttribute('aria-label', lbl);
      if (dirBtn.getAttribute('title') !== lbl) dirBtn.setAttribute('title', lbl);
    }

    /* aria-sort is the only thing a screen reader sees for sort state. */
    var head = table.tHead && table.tHead.rows[0];
    if (head) {
      def.cols.forEach(function (c) {
        var th = head.cells[c.i];
        if (!th) return;
        var want = state.col === c.i ? (state.dir === 'desc' ? 'descending' : 'ascending') : 'none';
        if (th.getAttribute('aria-sort') !== want) th.setAttribute('aria-sort', want);
      });
    }

    _updateCount(table);
  }

  function _updateCount(table) {
    var bar = document.querySelector('[' + LC_ATTR + '="' + table.id + '"]');
    if (!bar) return;
    var el = bar.querySelector('.lc-count');
    if (!el) return;
    var got = _rowsOf(table);
    if (!got) return;
    var total = got.data.length;
    var shown = 0;
    got.data.forEach(function (r) { if (r.style.display !== 'none') shown++; });
    var txt = _t('{shown} of {total}').replace('{shown}', shown).replace('{total}', total);
    if (el.textContent !== txt) el.textContent = txt;   // guarded: avoids an observer loop
  }

  /* ── Header wiring ─────────────────────────────────────────────── */

  function _wireHeaders(table, def) {
    var head = table.tHead && table.tHead.rows[0];
    if (!head) return;
    def.cols.forEach(function (c) {
      var th = head.cells[c.i];
      if (!th) return;
      th.classList.add('lc-th');
      th.setAttribute('tabindex', '0');
      th.setAttribute('role', 'columnheader');
      th.setAttribute('aria-sort', 'none');
      var fire = function (ev) {
        if (ev) ev.preventDefault();
        var st = _state(table.id);
        if (st.col === c.i) {
          st.dir = st.dir === 'asc' ? 'desc' : 'asc';
        } else {
          st.col = c.i;
          st.dir = _defaultDir(c);
        }
        _applySort(table, def, st);
        _sync(table, def, st);
      };
      th.addEventListener('click', fire);
      th.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') fire(ev);
      });
    });
    table._lcWired = true;
  }

  /* ── Attach (idempotent) ───────────────────────────────────────── */

  function _attach(table, def) {
    if (!table.tBodies || !table.tBodies[0]) return;
    var state = _state(table.id);

    /* The table element is recreated by every container.innerHTML
       render, so a missing bar / missing wiring means a fresh table and
       both must be rebuilt. Only tbody-level updates keep them alive. */
    if (!document.querySelector('[' + LC_ATTR + '="' + table.id + '"]')) _buildBar(table, def, state);
    if (!table._lcWired) _wireHeaders(table, def);

    _applySort(table, def, state);
    _sync(table, def, state);
  }

  function attachAllListControls() {
    Object.keys(LC_DEFS).forEach(function (id) {
      var table = document.getElementById(id);
      if (table && table.tagName === 'TABLE') _attach(table, LC_DEFS[id]);
    });
  }
  window.attachAllListControls = attachAllListControls;

  /* ── Search ────────────────────────────────────────────────────────
     Hides rows rather than re-rendering them, which is what lets a sort
     survive a search and keeps the row count honest ("5 of 40", not
     "5 of 5").

     It matches ONLY the columns declared in LC_DEFS. The Actions column
     is absent from every entry on purpose: these tables used to match
     against whole-row textContent, so a one-letter query like "e" or a
     term like "dup" hit every row because each row carries Edit/Dup/
     Print buttons. `noSearch` additionally excludes pure index columns
     (the "#" counters in customers and leads) from matching.

      A cell may carry a `data-search` attribute with extra text that is
      searchable but NOT part of its visible textContent — the Purchase
      Costs / PO "Items" cells render only a count, while the real
      product names live there for search. Sorting keeps reading
      textContent, so numeric ordering of those columns is unaffected. */
  function searchRows(tableId, q) {
    var def = LC_DEFS[tableId];
    var table = document.getElementById(tableId);
    if (!def || !table) return;
    var got = _rowsOf(table);
    if (!got) return;

    var needle = String(q == null ? '' : q).toLowerCase().replace(/\s+/g, ' ').trim();
    var cols = def.cols;

    got.data.forEach(function (r) {
      var want = '';
      if (needle) {
        var hit = false;
        for (var i = 0; i < cols.length; i++) {
          if (cols[i].noSearch) continue;
          var td = r.cells[cols[i].i];
          if (!td) continue;
          var hay = td.textContent.toLowerCase();
          var extra = td.getAttribute('data-search');
          if (extra) hay += ' ' + extra.toLowerCase();
          if (hay.indexOf(needle) !== -1) { hit = true; break; }
        }
        if (!hit) want = 'none';
      }
      if (r.style.display !== want) r.style.display = want;   // no-op when unchanged
    });

    _updateCount(table);
  }
  /* `_`-prefixed entries exist so tests can assert the sort semantics
     directly instead of only through the DOM. */
  window.LC = {
    search: searchRows,
    attach: attachAllListControls,
    defs: LC_DEFS,
    _num: _num,
    _date: _date,
    _cellVal: _cellVal,
    _compare: _compare,
    _defaultSort: _defaultSort,
    _resetState: _resetState,
    _state: _state
  };

  /* ── React to every re-render ──────────────────────────────────── */

  function _schedule() {
    if (_lcTimer) return;
    _lcTimer = setTimeout(function () { _lcTimer = null; attachAllListControls(); }, 16);
  }

  function _observe() {
    if (_lcObserver || typeof MutationObserver === 'undefined') return;
    var root = document.getElementById('view-container');
    if (!root) return;
    /* childList only: attribute writes (aria-sort, class) must not
       re-enter, or _sync would schedule itself. */
    _lcObserver = new MutationObserver(_schedule);
    _lcObserver.observe(root, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { _observe(); attachAllListControls(); });
  } else {
    _observe();
    attachAllListControls();
  }
})();
