/* Electronic Examination Portal (EEP) - lecturer portal */
(function () {
  'use strict';
  const API = window.EEP_API;
  const P = window.EEPParse;
  const app = document.getElementById('app');
  const LETTERS = 'ABCDEFGH';

  /* ------------------------------------------------------------------ helpers */
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Question text: lines that start with | are drawn as a table (first row = column headings).
     Everything is escaped, so no HTML from a question can run. */
  /** Two questions are the same when their text and options match, ignoring case, spacing and option order. */
  const qKey = q => String(q.stem || '').toLowerCase().replace(/\s+/g, ' ').trim() + '||' + (q.options || []).map(o => String(o).toLowerCase().replace(/\s+/g, ' ').trim()).sort().join('|');

  function richText(s) {
    const lines = String(s == null ? '' : s).replace(/\r\n?/g, '\n').split('\n');
    let out = '', text = [], rows = [];
    const flushText = () => { const t = text.join('\n').replace(/^\n+|\n+$/g, ''); if (t) out += '<div class="stem-text">' + esc(t) + '</div>'; text = []; };
    const flushRows = () => {
      if (!rows.length) return;
      const cells = rows.filter(r => !/^\|[\s:|-]*-[\s:|-]*$/.test(r))
        .map(r => r.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim()));
      const width = Math.max.apply(null, cells.map(r => r.length));
      out += '<div class="stem-table-wrap"><table class="stem-table">' + cells.map((r, i) => {
        while (r.length < width) r.push('');
        return '<tr>' + r.map(c => i === 0 ? '<th>' + esc(c) + '</th>' : '<td>' + esc(c) + '</td>').join('') + '</tr>';
      }).join('') + '</table></div>';
      rows = [];
    };
    lines.forEach(l => { if (/^\s*\|/.test(l)) { flushText(); rows.push(l.trim()); } else { flushRows(); text.push(l); } });
    flushText(); flushRows();
    return out;
  }
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  };
  const fmtDate = t => t ? new Date(Number(t)).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  const fromLocalInput = v => v ? new Date(v).toISOString() : '';
  const num = (v, d) => { const n = Number(v); return isFinite(n) ? Math.round(n * 100) / 100 : d; };
  const plural = (n, w, many) => n + ' ' + (n === 1 ? w : (many || w + 's'));
  const examLink = code => location.href.split('#')[0].replace(/index\.html$/, '') + '#/exam/' + code;

  const state = { token: store.get('eep_token'), me: null, perms: [], roleName: '' };
  const can = p => !!state.me && (state.me.role === 'superadmin' || state.perms.indexOf(p) >= 0);
  let programmesCache = null;
  async function programmes(force) { if (!programmesCache || force) programmesCache = (await api('programme.list')).programmes; return programmesCache; }
  const progName = (list, id) => (list.find(p => p.id === id) || {}).name || '';
  const levelsUpTo = max => LEVELS.filter(l => Number(l) <= Number(max || 400));
  const LEVELS = ['100', '200', '300', '400'];
  const CATS = { quiz: 'Class quiz', assignment: 'Assignment', mid: 'Mid-semester examination', exam: 'End-of-semester examination' };
  const opts = (list, cur, blank) => (blank != null ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(o => { const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
  const levelOpts = (cur, blank) => opts(LEVELS.map(l => [l, 'Level ' + l]), cur, blank);
  const semOpts = (cur, blank) => opts([['First', 'First Semester'], ['Second', 'Second Semester']], cur, blank);
  const levelOf = c => { const m = String((c && c.level) || '').match(/[1-4]00/); return m ? m[0] : ''; };
  const thisYear = () => { const d = new Date(), y = d.getFullYear(); return d.getMonth() >= 7 ? y + '/' + (y + 1) : (y - 1) + '/' + y; };
  /** Live view of the waiting room on the quiz page, refreshed while the page is open. */
  let seatsTimer = null;
  function seatsPanel(quiz) {
    clearTimeout(seatsTimer);
    const draw = async () => {
      const el = $('#seats');
      if (!el || !document.body.contains(el)) return;   // left the page
      try {
        const r = await api('quiz.seats', { id: quiz.id });
        if (!r.seats) { el.innerHTML = ''; return; }
        const last = r.waiting && r.lastStartAt ? new Date(Date.now() + (r.lastStartAt - r.now)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
        el.innerHTML = '<div class="seats-bar"><div><b>' + r.writing + '</b><span>of ' + r.seats + ' seats in use</span></div><div><b>' + r.waiting + '</b><span>waiting in the queue</span></div>' +
          (r.called ? '<div><b>' + r.called + '</b><span>called, starting now</span></div>' : '') +
          (last ? '<div><b>' + last + '</b><span>estimated start of the last in the queue</span></div>' : '') + '</div>';
      } catch (e) { el.innerHTML = ''; return; }
      seatsTimer = setTimeout(draw, 20000);
    };
    draw();
  }
  const periodText = q => [q.level ? 'L' + q.level : '', q.semester ? q.semester + ' sem.' : '', q.academicYear || ''].filter(Boolean).join(' · ');

  /* Sorting: click (or press Enter on) any column heading to sort the table by it; click again to reverse.
     Works for every table, keeps the order when the rows are redrawn (filters, refresh), and reads typed scores. */
  const sortState = {};
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const NO_SORT = '.perm-t, .stem-table, .grade-t, .no-sort';
  function headCols(table) {
    const map = new Map(), used = [];
    Array.from(table.tHead ? table.tHead.rows : []).forEach((tr, r) => {
      let c = 0;
      Array.from(tr.cells).forEach(th => {
        while (used[r] && used[r][c]) c++;
        const cs = th.colSpan || 1, rs = th.rowSpan || 1;
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) (used[r + i] = used[r + i] || [])[c + j] = 1;
        if (cs === 1) map.set(th, c);
        c += cs;
      });
    });
    return map;
  }
  function sortValue(td) {
    if (!td) return null;
    let t = td.dataset.sort;
    if (t === undefined) { const inp = td.querySelector('input:not([type=checkbox]):not([type=radio]), select, textarea'); t = inp ? inp.value : td.textContent; }
    t = String(t).replace(/\s+/g, ' ').trim();
    if (t === '' || t === '–' || t === '-' || t === '—') return null;
    const d = t.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})(?:,? (\d{1,2}):(\d{2}))?/);
    if (d && MONTHS[d[2].toLowerCase()] !== undefined) return new Date(+d[3], MONTHS[d[2].toLowerCase()], +d[1], +(d[4] || 0), +(d[5] || 0)).getTime();
    const n = t.replace(/,/g, '').match(/^[-+]?\d+(\.\d+)?(?=\s*(%|\/|\(|$|\s))/);
    return n ? parseFloat(n[0]) : t.toLowerCase();
  }
  function tableKey(table) {
    const all = $$('table'), i = all.indexOf(table);
    return location.hash.split('?')[0] + '|' + (table.id || i) + '|' + ($('.modal-bg') && table.closest('.modal-bg') ? 'm' : '');
  }
  function applySort(table, st) {
    const map = headCols(table), body = table.tBodies[0];
    if (!body) return;
    let col = -1;
    map.forEach((c, th) => { th.classList.remove('sort-asc', 'sort-desc'); th.removeAttribute('aria-sort'); if (c === st.col) { col = c; th.classList.add(st.dir > 0 ? 'sort-asc' : 'sort-desc'); th.setAttribute('aria-sort', st.dir > 0 ? 'ascending' : 'descending'); } });
    if (col < 0) return;
    const rows = Array.from(body.rows), data = rows.filter(r => r.cells.length > 1), rest = rows.filter(r => r.cells.length <= 1);
    const keyed = data.map((r, i) => ({ r, i, v: sortValue(r.cells[col]) }));
    keyed.sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;   // blanks always last
      const x = typeof a.v === 'number', y = typeof b.v === 'number';
      const c = x && y ? a.v - b.v : x ? -1 : y ? 1 : natCmp(a.v, b.v);
      return (c || a.i - b.i) * (c ? st.dir : 1);
    });
    if (keyed.every((k, i) => data[i] === k.r)) return;
    sorting = true;
    keyed.forEach(k => body.appendChild(k.r)); rest.forEach(r => body.appendChild(r));
    Promise.resolve().then(() => { sorting = false; });
  }
  let sorting = false;
  function decorateTables(root) {
    $$('table', root).forEach(t => {
      if (t.matches(NO_SORT) || !t.tHead) return;
      headCols(t).forEach((c, th) => {
        if (th.classList.contains('can-sort') || !th.textContent.trim() || th.querySelector('input')) return;
        th.classList.add('can-sort'); th.tabIndex = 0; th.title = 'Sort by this column';
      });
      const st = sortState[tableKey(t)];
      if (st) applySort(t, st);
    });
  }
  function onSortClick(e) {
    const th = e.target.closest('th.can-sort'); if (!th) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (e.type === 'keydown') e.preventDefault();
    const table = th.closest('table'), col = headCols(table).get(th), key = tableKey(table), old = sortState[key];
    const st = sortState[key] = { col, dir: old && old.col === col ? -old.dir : 1 };
    applySort(table, st);
  }
  document.addEventListener('click', onSortClick);
  document.addEventListener('keydown', onSortClick);
  new MutationObserver(recs => {
    if (sorting) return;
    const seen = new Set();
    recs.forEach(m => {
      if (m.target.tagName === 'TBODY') { const t = m.target.closest('table'); if (t && !seen.has(t)) { seen.add(t); const st = sortState[tableKey(t)]; if (st && !t.matches(NO_SORT)) applySort(t, st); } return; }
      m.addedNodes.forEach(n => { if (n.nodeType === 1 && (n.tagName === 'TABLE' || n.querySelector && n.querySelector('table'))) decorateTables(n.tagName === 'TABLE' ? n.parentNode : n); });
    });
  }).observe(document.body, { childList: true, subtree: true });

  /* Saved copies of read-only replies. A screen opens at once from the saved copy, then refreshes when the
     server answers. Any change (save, delete, login...) wipes every saved copy, so nothing stale is shown after it. */
  const READS = { 'me.get': 1, 'course.list': 1, 'quiz.list': 1, 'programme.list': 1, 'gradebook.list': 1, 'student.list': 1,
                  'register.list': 1, 'admin.lecturers': 1, 'student.me': 1, 'student.results': 1, 'ping': 2, 'portal.public': 2 };
  // how long a saved copy counts as fresh (no re-check); exam windows open and close by the clock, so the student home always re-checks
  const FRESH = { 'student.me': 0, 'quiz.list': 10000 }, FRESH_MS = 60000, MAX_AGE_MS = 12 * 3600000, CPREFIX = 'eepc|';
  const inflight = {};
  let cacheGen = 0, refreshTimer = null, softRefresh = false;
  const shash = s => { let x = 7; s = String(s); for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return x.toString(36); };
  function cacheKey(p) {
    const rest = Object.assign({}, p); delete rest.token; delete rest.action;
    return CPREFIX + (READS[p.action] === 2 ? 'pub' : shash(p.token || '')) + '|' + p.action + '|' + JSON.stringify(rest);
  }
  function cacheGet(k) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && Date.now() - v.t < MAX_AGE_MS ? v : null; } catch (e) { return null; } }
  function cacheSet(k, d) {
    try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), d: d })); }
    catch (e) { cacheClear(); }   // storage full: start afresh rather than fail
  }
  function cacheClear() {
    cacheGen++;
    try { Object.keys(localStorage).forEach(k => { if (k.indexOf(CPREFIX) === 0) localStorage.removeItem(k); }); } catch (e) {}
  }
  const clone = d => JSON.parse(JSON.stringify(d));
  function fetchRead(key, payload) {
    if (!inflight[key]) {
      const gen = cacheGen;
      inflight[key] = rawApi(payload).then(d => { if (gen === cacheGen) cacheSet(key, d); return d; })
        .finally(() => { delete inflight[key]; });
    }
    return inflight[key].then(clone);
  }
  /** Safe to redraw the screen under the user? Not while a dialog is open or something is being typed or changed. */
  function safeToRedraw() {
    if ($('.modal-bg') || gbDirty) return false;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
    return !$$('#app input, #app textarea, #app select').some(el =>
      el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked
        : el.tagName === 'SELECT' ? Array.from(el.options).some(o => o.selected !== o.defaultSelected)
        : el.value !== el.defaultValue);
  }
  function scheduleRefresh(hashAt) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (location.hash !== hashAt || !safeToRedraw()) return;
      state.me = null;            // pick up role or name changes too (from the saved copy, no wait)
      softRefresh = true; route();
    }, 60);
  }

  async function api(action, body) {
    const payload = Object.assign({ action: action, token: state.token }, body || {});
    if (!READS[action]) { try { return await rawApi(payload); } finally { cacheClear(); } }
    const key = cacheKey(payload), hit = cacheGet(key);
    if (!hit) return fetchRead(key, payload);
    if (Date.now() - hit.t > (FRESH[action] !== undefined ? FRESH[action] : FRESH_MS)) {
      const old = JSON.stringify(hit.d), hashAt = location.hash;
      fetchRead(key, payload).then(d => { if (JSON.stringify(d) !== old) scheduleRefresh(hashAt); }).catch(() => {});
    }
    return hit.d;
  }

  async function rawApi(payload) {
    if (!API || /PASTE/.test(API)) throw new Error('The portal is not connected to its server yet. The administrator must set the server address in config.js.');
    let res;
    try {
      res = await fetch(API, { method: 'POST', body: JSON.stringify(payload) });
    } catch (e) { throw new Error('Could not reach the server. Check your internet connection and try again.'); }
    let data;
    try { data = await res.json(); } catch (e) { throw new Error('The server sent an unexpected reply. Try again in a moment.'); }
    if (!data.ok) {
      const err = new Error(data.error || 'Request failed.'); err.code = data.code;
      if (data.code === 'AUTH') { logoutLocal(); location.hash = '#/login'; }
      if (data.code === 'MUSTCHANGE') { if (state.me) state.me.mustChange = true; location.hash = '#/change-password'; }
      if (data.code === 'SAUTH') { studentLogoutLocal(); location.hash = '#/student/login'; }
      throw err;
    }
    return data;
  }

  function toast(msg, isErr) {
    $$('.toast').forEach(x => x.remove());
    const t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : ''); t.textContent = msg; t.setAttribute('role', 'status');
    document.body.appendChild(t);
    setTimeout(() => t.remove(), isErr ? 5200 : 3000);
  }

  async function busy(btn, fn) {
    const html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>' + html;
    try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = html; }
  }

  function modal(html, opts) {
    opts = opts || {};
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(bg);
    let closed = false;
    const close = () => { if (closed) return; closed = true; bg.remove(); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
    const first = bg.querySelector('input, select, textarea, button:not([data-close])');
    if (first) setTimeout(() => { if (!bg.contains(document.activeElement)) first.focus(); }, 30);
    return { el: bg, close };
  }

  function confirmBox(title, text, okLabel, danger, typeToConfirm) {
    return new Promise(resolve => {
      const m = modal('<div class="modal-head"><h2>' + esc(title) + '</h2></div><p>' + text + '</p>' +
        (typeToConfirm ? '<div class="field"><label class="f">Type <b>' + esc(typeToConfirm) + '</b> to confirm</label><input type="text" id="cf-type" autocomplete="off"></div>' : '') +
        '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" id="cf-ok">' + esc(okLabel) + '</button></div>');
      const ok = $('#cf-ok', m.el);
      if (typeToConfirm) { ok.disabled = true; $('#cf-type', m.el).addEventListener('input', e => { ok.disabled = e.target.value.trim().toUpperCase() !== typeToConfirm.toUpperCase(); }); }
      ok.addEventListener('click', () => { const v = typeToConfirm ? $('#cf-type', m.el).value : true; m.close(); resolve(v); });
      m.el.addEventListener('click', e => { if (e.target === m.el || e.target.closest('[data-close]')) resolve(false); });
    });
  }

  function errBox(el, msg) { el.innerHTML = msg ? '<div class="alert alert-err" role="alert">' + esc(msg) + '</div>' : ''; }
  function okBox(el, msg, html) { el.innerHTML = msg ? '<div class="alert alert-ok" role="status">' + (html ? msg : esc(msg)) + '</div>' : ''; }
  function formData(form) { const o = {}; new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; }); return o; }
  function readFile(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file.')); r.readAsArrayBuffer(file); }); }
  function pickFile(accept) {
    return new Promise(resolve => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
      i.onchange = () => resolve(i.files[0] || null); i.click();
    });
  }
  const libs = {};
  function need(name) {
    const src = { xlsx: 'vendor/xlsx.min.js', mammoth: 'vendor/mammoth.browser.min.js' }[name];
    if (name === 'xlsx' && window.XLSX) return Promise.resolve();
    if (name === 'mammoth' && window.mammoth) return Promise.resolve();
    return libs[name] || (libs[name] = new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = src; sc.onload = res;
      sc.onerror = () => { delete libs[name]; rej(new Error('Could not load the file reader. Check your connection and try again.')); };
      document.head.appendChild(sc);
    }));
  }
  async function downloadSheet(filename, sheets) {
    try { await need('xlsx'); } catch (e) { toast(e.message, true); return; }
    const wb = XLSX.utils.book_new();
    sheets.forEach(s => {
      const ws = XLSX.utils.aoa_to_sheet(s.rows);
      ws['!cols'] = (s.widths || []).map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws, s.name);
    });
    XLSX.writeFile(wb, filename);
  }
  const safeName = s => String(s).replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_').slice(0, 60);

  /* ------------------------------------------------------------------ icons */
  const I = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z"/><path d="M4 17a3 3 0 0 1 3-3h11"/></svg>',
    quiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16M15 4v16"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.9.7 3.1 2.5 3.5 5.2"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
    cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>'
  };

  /* ------------------------------------------------------------------ auth screens */
  function authLayout(inner, who) {
    const student = who === 'student';
    return '<div class="auth"><aside class="auth-side"><div><div class="seal lg">EEP</div>' +
      '<h1>Electronic Examination Portal</h1>' +
      (student ? '<p>Your quizzes, examinations and results in one place. Sign in with your Student ID and the password you registered with.</p>' +
        '<ul class="auth-points"><li>See the quizzes open for your courses</li><li>Start an exam without retyping your details</li><li>View and print your results once they are released</li><li>Keep your phone and email up to date</li></ul>'
      : '<p>Set, run and mark timed exams for your courses, with your class list as the gate and every attempt on record.</p>' +
        '<ul class="auth-points"><li>Import questions from Word, Excel or pasted text</li><li>Server-kept timer; one page or one question at a time, your choice</li>' +
        '<li>Camera snapshots, fullscreen and tab-switch monitoring</li><li>Gradebook and result form in your school\'s Excel layout</li></ul>') + '</div>' +
      '<p class="small auth-note">' + (student ? 'Lost your password and have no email on file? The examinations office can reset it.' : 'Staff accounts are set up by the portal administrator.') + '</p></aside>' +
      '<main class="auth-main"><div class="auth-card"><div class="who-switch" role="tablist" aria-label="Who is signing in">' +
      '<a role="tab" href="#/student/login" class="' + (student ? 'on' : '') + '" aria-selected="' + student + '">Student</a><a role="tab" href="#/login" class="' + (student ? '' : 'on') + '" aria-selected="' + !student + '">Lecturer or staff</a></div>' + inner + '</div></main></div>';
  }

  /** First sign-in with a temporary password: choose your own before anything else. */
  function viewChangeTemp() {
    if (location.hash !== '#/change-password') history.replaceState(null, '', '#/change-password');
    const me = state.me;
    app.innerHTML = authLayout('<h2>Choose your own password</h2><p class="muted">Welcome, ' + esc(me.fullName) + '. You signed in with a temporary password. Choose your own password to continue: the temporary one stops working once you do.</p><div id="msg"></div>' +
      '<form id="f" novalidate><div class="field"><label class="f" for="cur">Temporary password <span class="hint">(from your email)</span></label><input id="cur" name="current" type="password" autocomplete="current-password" required></div>' +
      '<div class="field"><label class="f" for="np">New password</label><input id="np" name="password" type="password" autocomplete="new-password" required><p class="hint" style="margin-top:4px">At least 8 characters, with letters and numbers.</p></div>' +
      '<div class="field"><label class="f" for="np2">Confirm new password</label><input id="np2" name="confirm" type="password" autocomplete="new-password" required></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit">Save my password and continue</button></form>' +
      '<p class="switch"><a href="#" id="lo">Log out</a></p>');
    const m = $('#msg');
    $('#lo').addEventListener('click', async e => { e.preventDefault(); try { await api('auth.logout'); } catch (x) {} logoutLocal(); location.hash = '#/login'; });
    $('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (!d.current || !d.password) return errBox(m, 'Enter the temporary password and your new password.');
      if (d.password !== d.confirm) return errBox(m, 'The two new passwords do not match.');
      await busy($('button[type=submit]'), async () => {
        try { const r = await api('me.password', d); state.me = r.me || Object.assign(me, { mustChange: false }); toast('Password saved. Welcome to the portal.'); location.hash = '#/dashboard'; route(); }
        catch (err) { errBox(m, err.message); }
      });
    });
  }

  function viewLogin() {
    store.set('eep_who', 'lecturer');
    app.innerHTML = authLayout('<h2>Lecturer and staff log in</h2><p class="muted">Use your email address and password. New staff: use the temporary password in the email from the administrator.</p><div id="msg"></div>' +
      '<form id="f" novalidate><div class="field"><label class="f" for="u">Email address</label><input id="u" name="username" type="text" inputmode="email" autocomplete="username" required></div>' +
      '<div class="field"><label class="f" for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit">Log in</button></form>' +
      '<p class="switch"><a href="#/forgot">Forgot your password?</a></p><p class="switch" id="newacct">New staff member? The administrator creates your account and emails you your sign-in details.</p>');
    const m = $('#msg');
    Promise.all([api('ping'), api('portal.public')]).then(([pg, pub]) => { if (!pg.hasAdmin || pub.staffSignup) $('#newacct').innerHTML = 'New lecturer? <a href="#/register">Create an account</a>'; }).catch(() => {});
    if (sessionStorage.getItem('eep_flash')) { okBox(m, sessionStorage.getItem('eep_flash')); sessionStorage.removeItem('eep_flash'); }
    $('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (!d.username || !d.password) return errBox(m, 'Enter your username and password.');
      await busy($('button[type=submit]'), async () => {
        try {
          const r = await api('auth.login', d);
          state.token = r.token; state.me = null; programmesCache = null; store.set('eep_token', r.token); store.set('eep_who', 'lecturer');
          location.hash = '#/dashboard';
        } catch (err) { errBox(m, err.message); }
      });
    });
  }

  async function viewRegister() {
    let firstUser = false, open = true;
    try { const [pg, pub] = await Promise.all([api('ping'), api('portal.public')]); firstUser = !pg.hasAdmin; open = firstUser || !!pub.staffSignup; } catch (e) {}
    if (!open) {
      app.innerHTML = authLayout('<h2>Staff accounts</h2><p>Staff accounts are created by the administrator. Ask them to add you: you will get an email with your username (your email address) and a temporary password.</p><p class="switch"><a href="#/login">Back to log in</a></p>');
      return;
    }
    app.innerHTML = authLayout('<h2>Create a lecturer account</h2>' +
      (firstUser ? '<div class="alert alert-info">You are the first person to register, so this account becomes the super administrator. You will approve other lecturers and decide what each role can do.</div>'
                 : '<p class="muted">The administrator approves new accounts. You will get an email when yours is approved.</p>') +
      '<div id="msg"></div><form id="f" novalidate>' +
      '<div class="grid-2"><div class="field"><label class="f" for="t">Title <span class="hint">(optional)</span></label><select id="t" name="title"><option></option><option>Mr</option><option>Mrs</option><option>Ms</option><option>Dr</option><option>Prof</option><option>Rev</option></select></div>' +
      '<div class="field"><label class="f" for="n">Full name</label><input id="n" name="fullName" type="text" autocomplete="name" required></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="e">Email</label><input id="e" name="email" type="email" autocomplete="email" required></div>' +
      '<div class="field"><label class="f" for="ph">Phone</label><input id="ph" name="phone" type="tel" autocomplete="tel"></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="in">Institution</label><input id="in" name="institution" type="text"></div>' +
      '<div class="field"><label class="f" for="dp">Department</label><input id="dp" name="department" type="text"></div></div>' +
      '<div class="field"><label class="f" for="u">Username <span class="hint">(4 to 30 letters, numbers, dots, dashes)</span></label><input id="u" name="username" type="text" autocomplete="username" required></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="p">Password <span class="hint">(8+ characters, letters and numbers)</span></label><input id="p" name="password" type="password" autocomplete="new-password" required></div>' +
      '<div class="field"><label class="f" for="p2">Confirm password</label><input id="p2" name="confirm" type="password" autocomplete="new-password" required></div></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button></form>' +
      '<p class="switch">Already registered? <a href="#/login">Log in</a></p>');
    const m = $('#msg');
    $('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (d.password !== d.confirm) return errBox(m, 'The two passwords do not match.');
      await busy($('button[type=submit]'), async () => {
        try {
          const r = await api('auth.register', d);
          sessionStorage.setItem('eep_flash', r.message);
          location.hash = '#/login';
        } catch (err) { errBox(m, err.message); window.scrollTo(0, 0); }
      });
    });
  }

  function viewForgot() {
    app.innerHTML = authLayout('<h2>Reset your password</h2><p class="muted">We email a 6-digit code to the address on your account.</p><div id="msg"></div>' +
      '<form id="f1" novalidate><div class="field"><label class="f" for="u">Username or email</label><input id="u" name="username" type="text" autocomplete="username" required></div>' +
      '<button class="btn btn-primary btn-block" type="submit">Send reset code</button></form>' +
      '<form id="f2" class="hidden" novalidate style="margin-top:8px"><div class="field"><label class="f" for="c">6-digit code from the email</label><input id="c" name="code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="p">New password</label><input id="p" name="password" type="password" autocomplete="new-password" required></div>' +
      '<div class="field"><label class="f" for="p2">Confirm new password</label><input id="p2" name="confirm" type="password" autocomplete="new-password" required></div></div>' +
      '<button class="btn btn-primary btn-block" type="submit">Change password</button></form>' +
      '<p class="switch"><a href="#/login">Back to log in</a></p>');
    const m = $('#msg');
    let who = '';
    $('#f1').addEventListener('submit', async e => {
      e.preventDefault();
      who = $('#u').value.trim();
      if (!who) return errBox(m, 'Enter your username or email.');
      await busy($('#f1 button'), async () => {
        try { const r = await api('auth.forgot', { username: who }); okBox(m, r.message); $('#f2').classList.remove('hidden'); $('#c').focus(); }
        catch (err) { errBox(m, err.message); }
      });
    });
    $('#f2').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (d.password !== d.confirm) return errBox(m, 'The two passwords do not match.');
      await busy($('#f2 button'), async () => {
        try { const r = await api('auth.reset', { username: who, code: d.code, password: d.password }); sessionStorage.setItem('eep_flash', r.message); location.hash = '#/login'; }
        catch (err) { errBox(m, err.message); }
      });
    });
  }

  function logoutLocal() { state.token = null; state.me = null; store.set('eep_token', null); cacheClear(); }

  /* ------------------------------------------------------------------ shell */
  async function ensureMe() {
    if (!state.token) { location.hash = '#/login'; return false; }
    if (!state.me) {
      // ask for what the first screen needs at the same time, instead of one after the other
      const first = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (first !== 'profile' && first !== 'admin' && first !== 'settings') api('course.list').catch(() => {});
      if (!first || first === 'dashboard') api('quiz.list').catch(() => {});
      try { const r = await api('me.get'); state.me = r.me; state.perms = r.perms || []; state.roleName = r.roleName || ''; state.selfCourses = !!r.lecturerCourses; } catch (e) { location.hash = '#/login'; return false; }
    }
    return true;
  }

  function shell(active, inner) {
    const me = state.me;
    const nav = [['dashboard', 'Dashboard', I.home], ['courses', 'Courses and class lists', I.book], ['quizzes', 'Quizzes and exams', I.quiz], ['gradebooks', 'Gradebooks and result forms', I.grid], ['analytics', 'Analytics', I.chart]];
    nav.splice(2, 0, ['programmes', 'Programmes', I.layers]);
    if (can('students.view')) nav.push(['students', 'Student register', I.users]);
    if (can('lecturers.approve') || can('staff.manage')) nav.push(['admin', 'Staff and roles', I.shield]);
    if (me.role === 'superadmin') nav.push(['settings', 'Portal settings', I.cog]);
    nav.push(['profile', 'My account', I.user]);
    app.innerHTML = '<div class="topbar-m"><button id="menu" aria-label="Open menu">&#9776;</button><div class="seal" style="width:34px;height:34px;font-size:.66rem">EEP</div><b>Examination Portal</b></div>' +
      '<div class="shell"><aside class="side" id="side"><a class="brand" href="#/dashboard"><div class="seal">EEP</div><div class="brand-name">Examination Portal<span>Electronic Examination Portal</span></div></a>' +
      '<nav>' + nav.map(n => '<a href="#/' + n[0] + '" class="' + (active === n[0] ? 'on' : '') + '">' + n[2] + esc(n[1]) + '</a>').join('') + '</nav>' +
      '<div class="me"><b>' + esc((me.title ? me.title + ' ' : '') + me.fullName) + '</b><span>' + esc(me.username) + (me.role !== 'lecturer' ? ' · ' + esc(state.roleName || me.role) : '') + '</span><br><button id="logout">Log out</button></div></aside>' +
      '<main class="main" id="main">' + inner + '</main></div>';
    $('#logout').addEventListener('click', async () => { try { await api('auth.logout'); } catch (e) {} logoutLocal(); location.hash = '#/login'; });
    $('#menu').addEventListener('click', () => $('#side').classList.toggle('open'));
    return $('#main');
  }
  const loading = '<div class="empty"><span class="spin" style="display:inline-block;width:22px;height:22px;border:3px solid var(--ink);border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span><p>Loading…</p></div>';

  /* ------------------------------------------------------------------ dashboard */
  async function viewDashboard() {
    const main = shell('dashboard', loading);
    let courses, quizzes;
    try { [courses, quizzes] = await Promise.all([api('course.list'), api('quiz.list')]); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    courses = courses.courses; quizzes = quizzes.quizzes;
    const open = quizzes.filter(q => q.status === 'open');
    const students = courses.reduce((t, c) => t + c.students, 0);
    const hour = new Date().getHours();
    main.innerHTML = '<div class="page-head"><div><h1>Good ' + (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening') + ', ' + esc(state.me.fullName.split(' ')[0]) + '</h1>' +
      '<p>' + (open.length ? plural(open.length, 'quiz') + ' open right now.' : 'No quiz is open right now.') + '</p></div>' +
      '<div class="row-actions"><a class="btn btn-ghost" href="#/courses">Add a course</a><button class="btn btn-primary" id="newq">Create a quiz</button></div></div>' +
      '<div class="stats"><div class="stat"><b>' + courses.length + '</b><span>courses</span></div><div class="stat"><b>' + students + '</b><span>students on class lists</span></div>' +
      '<div class="stat"><b>' + quizzes.length + '</b><span>quizzes</span></div><div class="stat"><b>' + quizzes.reduce((t, q) => t + q.inProgress, 0) + '</b><span>students writing now</span></div></div>' +
      '<div class="panel"><div class="panel-head"><h2>Recent quizzes</h2><a href="#/quizzes">All quizzes</a></div>' + quizTable(quizzes.slice(0, 8)) + '</div>' +
      (courses.length ? '' : '<div class="panel"><div class="empty"><h3>Start with a course</h3><p>Create a course and add its class list. Every quiz belongs to a course, and only students on its class list can sign in.</p><a class="btn btn-primary" href="#/courses">Create a course</a></div></div>');
    $('#newq').addEventListener('click', () => newQuizDialog(courses));
    bindQuizRows(main);
  }

  function quizTable(quizzes) {
    if (!quizzes.length) return '<div class="empty"><h3>No quizzes yet</h3><p>Create a quiz, add questions and mark the correct answers.</p></div>';
    return '<div class="table-wrap"><table class="t"><thead><tr><th>Quiz</th><th>Course</th><th>Level and semester</th><th>Status</th><th class="num">Questions</th><th class="num">Attempts</th><th>Code</th></tr></thead><tbody>' +
      quizzes.map(q => '<tr class="click" data-quiz="' + q.id + '"><td><b>' + esc(q.title) + '</b>' + (q.unanswered ? '<br><span class="need small">' + plural(q.unanswered, 'question') + ' without an answer</span>' : '') + '</td>' +
        '<td>' + esc(q.courseCode) + (q.lecturerName && !q.mine ? '<br><span class="small muted">' + esc(q.lecturerName) + '</span>' : '') + (q.category && q.category !== 'quiz' ? '<br><span class="small muted">' + esc(CATS[q.category]) + '</span>' : '') + '</td><td>' + (esc(periodText(q)) || '<span class="small muted">Not set</span>') + '</td><td><span class="chip chip-' + q.status + '">' + esc(q.status) + '</span>' + (q.inProgress ? ' <span class="small muted">' + q.inProgress + ' writing</span>' : '') + '</td>' +
        '<td class="num">' + q.questions + '</td><td class="num">' + q.attempts + '</td><td><code>' + esc(q.code) + '</code></td></tr>').join('') + '</tbody></table></div>';
  }
  function bindQuizRows(root) { $$('tr[data-quiz]', root).forEach(tr => tr.addEventListener('click', () => { location.hash = '#/quiz/' + tr.dataset.quiz; })); }

  function newQuizDialog(courses, courseId) {
    if (!courses.length) { toast('Create a course first.', true); location.hash = '#/courses'; return; }
    const m = modal('<div class="modal-head"><h2>Create a quiz</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="nm"></div>' +
      '<form id="nf"><div class="field"><label class="f" for="nc">Course</label><select id="nc" name="courseId">' +
      courses.map(c => '<option value="' + c.id + '"' + (c.id === courseId ? ' selected' : '') + '>' + esc(c.code + ' · ' + c.title) + '</option>').join('') + '</select></div>' +
      '<div class="field"><label class="f" for="nt">Title</label><input id="nt" name="title" type="text" placeholder="e.g. Quiz 1, or Mid-semester examination" required></div>' +
      '<div class="grid-3"><div class="field"><label class="f" for="nlv">Level</label><select id="nlv" name="level">' + levelOpts(levelOf(courses.find(c => c.id === courseId) || courses[0]), 'Choose') + '</select></div>' +
      '<div class="field"><label class="f" for="nse">Semester</label><select id="nse" name="semester">' + semOpts('', 'Choose') + '</select></div>' +
      '<div class="field"><label class="f" for="nay">Academic year</label><input id="nay" name="academicYear" type="text" value="' + esc(thisYear()) + '"></div></div>' +
      '<div class="field"><label class="f" for="nca">Type</label><select id="nca" name="category">' + opts(Object.entries(CATS), 'quiz') + '</select></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="nd">Duration (minutes)</label><input id="nd" name="durationMin" type="number" min="1" value="30"></div>' +
      '<div class="field"><label class="f" for="ns">Quiz total score</label><input id="ns" name="totalScore" type="number" min="0" placeholder="Same as number of questions"></div></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Create quiz</button></div></form>');
    $('#nc', m.el).addEventListener('change', e => { const lv = levelOf(courses.find(c => c.id === e.target.value)); if (lv) $('#nlv', m.el).value = lv; });
    $('#nf', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      await busy($('#nf button[type=submit]', m.el), async () => {
        try {
          if (!d.level || !d.semester) return errBox($('#nm', m.el), 'Choose the level and the semester.');
          const r = await api('quiz.create', { courseId: d.courseId, title: d.title, settings: { durationMin: Number(d.durationMin) || 30, totalScore: Number(d.totalScore) || 0, level: d.level, semester: d.semester, academicYear: d.academicYear, category: d.category } });
          m.close(); location.hash = '#/quiz/' + r.id + '/questions';
        } catch (err) { errBox($('#nm', m.el), err.message); }
      });
    });
  }

  /* ------------------------------------------------------------------ courses */
  let coursesAll = false;
  async function viewCourses() {
    const main = shell('courses', loading);
    const mng = can('staff.manage'), canCreate = mng || state.selfCourses;
    const all = coursesAll && (can('results.viewAll') || mng), sup = state.me.role === 'superadmin';
    let courses;
    try { courses = (await api('course.list', { all })).courses; } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const others = all && courses.some(c => !c.mine);
    const taughtBy = c => [c.teaching === 'main' ? 'You' : esc(c.lecturerName)].concat((c.coNames || []).map((n, i) => c.coLecturers[i] === state.me.id ? 'You (co-lecturer)' : esc(n))).join(', ');
    const showWho = others || mng || courses.some(c => (c.coLecturers || []).length);
    const acts = c => (mng ? '<button class="btn btn-ghost btn-sm" data-editc="' + c.id + '">Edit</button>' : '') + (sup && !c.mine ? '<button class="btn btn-ghost btn-sm" data-delc="' + c.id + '">Delete</button>' : '');
    main.innerHTML = '<div class="page-head"><div><h1>' + (mng ? 'Courses and class lists' : 'My courses') + '</h1><p>' +
      (mng ? 'Create courses and assign each one to a lecturer and any co-lecturers. They see it straight away and add students from the register. ' : canCreate ? '' : 'Courses are assigned to you by the administrator. Add students from the register to each class list. ') +
      'Only students on a course\'s class list can sign in to its quizzes.' + (all && others ? ' Courses you do not teach are greyed out: only their lecturers can open them.' : '') + '</p></div>' + (canCreate ? '<button class="btn btn-primary" id="addc">Create a course</button>' : '') + '</div>' +
      (can('results.viewAll') || mng ? '<div class="toolbar"><label class="check" style="margin:0"><input type="checkbox" id="call"' + (all ? ' checked' : '') + '><span>All lecturers</span></label></div>' : '') +
      (courses.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>Code</th><th>Title</th>' + (showWho ? '<th>Taught by</th>' : '') + '<th>Programme</th><th>Level and semester</th><th class="num">Students</th><th class="num">Quizzes</th>' + (mng || (others && sup) ? '<th></th>' : '') + '</tr></thead><tbody>' +
        courses.map(c => '<tr' + (c.mine ? ' class="click" data-c="' + c.id + '"' : ' class="muted-row"') + '><td><b>' + esc(c.code) + '</b>' + (c.teaching === 'co' ? ' <span class="chip chip-draft">co-lecturer</span>' : '') + '</td><td>' + esc(c.title) + '</td>' + (showWho ? '<td class="small">' + taughtBy(c) + '</td>' : '') + '<td>' + esc(c.programme || '') + '</td><td>' + esc([levelOf(c) ? 'Level ' + levelOf(c) : c.level, c.semester ? c.semester + ' semester' : ''].filter(Boolean).join(' · ')) + '</td><td class="num">' + c.students + '</td><td class="num">' + c.quizzes + '</td>' +
          (mng || (others && sup) ? '<td><div class="row-actions">' + acts(c) + '</div></td>' : '') + '</tr>').join('') +
        '</tbody></table></div>' : '<div class="panel"><div class="empty"><h3>No courses yet</h3><p>' + (canCreate ? 'Create the first course' + (mng ? ' and assign it to a lecturer.' : ', then add its class list.') : 'No course has been assigned to you yet. The administrator assigns courses; they appear here as soon as they do.') + '</p></div></div>');
    if ($('#addc')) $('#addc').addEventListener('click', () => courseDialog());
    if ($('#call')) $('#call').addEventListener('change', e => { coursesAll = e.target.checked; viewCourses(); });
    $$('tr[data-c]').forEach(tr => tr.addEventListener('click', () => { location.hash = '#/course/' + tr.dataset.c; }));
    $$('[data-editc]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); courseDialog(courses.find(x => x.id === b.dataset.editc)); }));
    $$('[data-delc]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); const c = courses.find(x => x.id === b.dataset.delc); deleteCourse(c, c.lecturerName); }));
  }

  /** Super administrator only: deletes a course; with quizzes or gradebooks, after the course code is typed. */
  async function deleteCourse(c, owner) {
    const who = owner ? ' (' + esc(owner) + '\'s course)' : '';
    if (!(await confirmBox('Delete ' + c.code, 'Delete <b>' + esc(c.code + ' ' + c.title) + '</b>' + who + ' and its class list? Students stay on the student register. This cannot be undone.', 'Delete course', true))) return;
    const gone = () => { toast(c.code + ' deleted.'); if (location.hash === '#/courses') route(); else location.hash = '#/courses'; };
    try { await api('course.delete', { id: c.id }); gone(); }
    catch (err) {
      if (err.code !== 'CONFIRM') return toast(err.message, true);
      if (!(await confirmBox('Delete ' + c.code + ' and everything in it', esc(err.message) + ' This cannot be undone. Download any results you need first.', 'Delete everything', true, c.code))) return;
      try { await api('course.delete', { id: c.id, confirm: c.code }); gone(); } catch (e2) { toast(e2.message, true); }
    }
  }

  async function courseDialog(c) {
    c = c || {};
    const mng = can('staff.manage');
    let progs = [], staff = [];
    try { progs = (await programmes()).filter(p => p.status !== 'archived' || p.id === c.programmeId); } catch (e) {}
    if (mng) { try { staff = (await api('staff.options')).staff; } catch (e) {} }
    const lead = c.lecturerId || '', co = new Set(c.coLecturers || []);
    const who = mng ? '<div class="field"><label class="f" for="clec">Lecturer</label><select id="clec" name="lecturerId" required>' + opts(staff.map(x => [x.id, x.name + (x.department ? ' (' + x.department + ')' : '')]), lead, 'Choose the lecturer') + '</select></div>' +
      '<div class="field"><span class="f">Co-lecturers <span class="hint">(optional; they share the class list, quizzes and gradebooks)</span></span><div class="co-list" id="colist">' +
      staff.map(x => '<label class="check"><input type="checkbox" value="' + x.id + '"' + (co.has(x.id) ? ' checked' : '') + (x.id === lead ? ' disabled' : '') + '><span>' + esc(x.name) + '</span></label>').join('') + '</div></div>' : '';
    const m = modal('<div class="modal-head"><h2>' + (c.id ? 'Edit course' : 'Create a course') + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="cm"></div>' +
      '<form id="cf"><div class="field"><label class="f" for="cpg">Programme</label><select id="cpg" name="programmeId">' + opts(progs.map(p => [p.id, p.name + (p.award ? ' (' + p.award + ', to Level ' + p.maxLevel + ')' : '')]), c.programmeId || '', progs.length ? 'Not part of a programme' : 'No programmes yet') + '</select>' +
      (progs.length ? '' : '<p class="hint" style="margin-top:6px">The examinations office adds programmes under Programmes. You can still create the course now.</p>') + '</div>' +
      '<div class="grid-3"><div class="field"><label class="f" for="cl">Level</label><select id="cl" name="level"></select></div>' +
      '<div class="field"><label class="f" for="csm">Semester</label><select id="csm" name="semester">' + semOpts(c.semester || '', 'Not set') + '</select></div>' +
      '<div class="field"><label class="f" for="ccr">Credit hours</label><input id="ccr" name="credit" type="number" min="0" max="20" value="' + esc(c.credit) + '"></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="cc">Course code</label><input id="cc" name="code" type="text" value="' + esc(c.code) + '" placeholder="e.g. ENH 211" required></div>' +
      '<div class="field"><label class="f" for="ct">Course title</label><input id="ct" name="title" type="text" value="' + esc(c.title) + '" placeholder="e.g. Introduction to Biostatistics" required></div></div>' + who +
      '<div class="modal-foot">' + (c.id && state.me.role === 'superadmin' ? '<button type="button" class="btn btn-danger" id="cdel" style="margin-right:auto">Delete course</button>' : '') + '<button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">' + (c.id ? 'Save course' : 'Create course') + '</button></div></form>');
    if ($('#cdel', m.el)) $('#cdel', m.el).addEventListener('click', () => { m.close(); deleteCourse(c); });
    const syncLevels = () => {
      const p = progs.find(x => x.id === $('#cpg', m.el).value), cur = $('#cl', m.el).value || levelOf(c);
      $('#cl', m.el).innerHTML = opts(levelsUpTo(p ? p.maxLevel : 400).map(l => [l, 'Level ' + l]), cur, 'Not set');
    };
    $('#cpg', m.el).addEventListener('change', syncLevels); syncLevels();
    if ($('#clec', m.el)) $('#clec', m.el).addEventListener('change', e => { $$('#colist input', m.el).forEach(x => { x.disabled = x.value === e.target.value; if (x.disabled) x.checked = false; }); });
    $('#cf', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (mng) { if (!d.lecturerId) return errBox($('#cm', m.el), 'Choose the lecturer who teaches this course.'); d.coLecturers = $$('#colist input:checked', m.el).map(x => x.value); }
      await busy($('#cf button[type=submit]', m.el), async () => {
        try {
          const r = await api('course.save', Object.assign({ id: c.id }, d)); m.close();
          const teach = !mng || d.lecturerId === state.me.id || (d.coLecturers || []).includes(state.me.id);
          toast(mng && !c.id ? d.code.toUpperCase() + ' created and assigned.' : 'Course saved.');
          const to = teach ? '#/course/' + r.id : '#/courses';
          if (location.hash === to) route(); else location.hash = to;
        }
        catch (err) { errBox($('#cm', m.el), err.message); }
      });
    });
  }

  async function viewCourse(id) {
    const main = shell('courses', loading);
    let data, courses, quizzes;
    try { [data, courses, quizzes] = await Promise.all([api('student.list', { courseId: id }), api('course.list'), api('quiz.list', { courseId: id })]); }
    catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const course = courses.courses.find(c => c.id === id) || data.course;
    const students = data.students;
    const dupRows = students.length - new Set(students.map(st => sidKey(st.studentId))).size;
    main.innerHTML = '<div class="crumb"><a href="#/courses">Courses</a></div><div class="page-head"><div><h1>' + esc(course.code) + ' · ' + esc(course.title) + '</h1><p>' + plural(students.length, 'student') + ' on the class list' + (levelOf(course) ? ' · Level ' + levelOf(course) : '') + (course.semester ? ' · ' + esc(course.semester) + ' semester' : '') + (course.programme ? ' · ' + esc(course.programme) : '') + '</p></div>' +
      '<div class="row-actions">' + (can('staff.manage') || state.selfCourses ? '<button class="btn btn-ghost" id="editc">Edit course</button>' : '') + '<a class="btn btn-ghost" href="#/analytics/' + course.id + '">Analytics</a><button class="btn btn-ghost" id="newg">New gradebook</button><button class="btn btn-primary" id="newq">Create a quiz</button></div></div>' +
      '<div class="panel"><div class="panel-head"><h2>Class list</h2><div class="row-actions"><button class="btn btn-ghost btn-sm" id="tpl">Download template</button><button class="btn btn-ghost btn-sm" id="exp">Download class list</button>' +
      (can('courses.import') ? '<button class="btn btn-primary btn-sm" id="fromreg">Add from student register</button>' : '') + '<button class="btn btn-' + (can('courses.import') ? 'ghost' : 'primary') + ' btn-sm" id="imp">Import from Excel</button><button class="btn btn-ghost btn-sm" id="add">Add one student</button></div></div>' +
      '<div class="toolbar"><input type="search" class="grow" id="q" placeholder="Search by name, Student ID or phone"><button class="btn btn-ghost btn-sm" id="dedupe"' + (dupRows ? '' : ' disabled') + ' title="' + (dupRows ? plural(dupRows, 'repeated row') + ' on this list' : 'No student appears twice') + '">Remove duplicates' + (dupRows ? ' (' + dupRows + ')' : '') + '</button><button class="btn btn-ghost btn-sm" id="delsel" disabled>Remove selected</button>' +
      '<button class="btn btn-danger btn-sm" id="clear"' + (students.length ? '' : ' disabled') + '>Remove all students</button></div>' +
      (students.length ? '<div class="table-wrap"><table class="t" id="tbl"><thead><tr><th style="width:36px"><input type="checkbox" id="all" aria-label="Select all"></th><th>Student ID</th><th>Full name</th><th>Phone</th><th>Email</th><th></th></tr></thead><tbody>' +
        students.map(s => '<tr data-s="' + s.id + '" data-text="' + esc((s.studentId + ' ' + s.fullName + ' ' + s.phone).toLowerCase()) + '"><td><input type="checkbox" class="sel" aria-label="Select ' + esc(s.fullName) + '"></td><td><b>' + esc(s.studentId) + '</b></td><td>' + esc(s.fullName) + '</td><td>' + esc(s.phone) + '</td><td>' + esc(s.email) + '</td><td><button class="btn btn-ghost btn-sm" data-edit="' + s.id + '">Edit</button></td></tr>').join('') +
        '</tbody></table></div>' : '<div class="empty"><h3>The class list is empty</h3><p>Import an Excel or CSV file, or paste the list. Columns: Student ID, Full name, Phone, Email (optional).</p></div>') + '</div>' +
      '<div class="panel"><div class="panel-head"><h2>Quizzes in this course</h2></div>' + quizTable(quizzes.quizzes) + '</div>';
    bindQuizRows(main);
    if ($('#editc')) $('#editc').addEventListener('click', () => courseDialog(course));
    $('#newq').addEventListener('click', () => newQuizDialog(courses.courses, id));
    $('#newg').addEventListener('click', () => newGradebookDialog(courses.courses, id));
    $('#tpl').addEventListener('click', () => downloadSheet('EEP_class_list_template.xlsx', [{ name: 'Class list', widths: [16, 32, 16, 30], rows: [['Student ID', 'Full name', 'Phone', 'Email'], ['ASH/24/001', 'Ama Serwaa Mensah', '0241234567', 'amamensah@gmail.com']] }]));
    $('#exp').addEventListener('click', () => downloadSheet(safeName(course.code) + '_class_list.xlsx', [{ name: 'Class list', widths: [16, 32, 16, 30], rows: [['Student ID', 'Full name', 'Phone', 'Email']].concat(students.map(s => [s.studentId, s.fullName, s.phone, s.email])) }]));
    $('#imp').addEventListener('click', () => importStudentsDialog(id, students.length));
    if ($('#fromreg')) $('#fromreg').addEventListener('click', () => fromRegisterDialog(course, students));
    $('#add').addEventListener('click', () => studentDialog(id));
    $$('[data-edit]').forEach(b => b.addEventListener('click', () => studentDialog(id, students.find(s => s.id === b.dataset.edit))));
    const q = $('#q');
    q.addEventListener('input', () => { const v = q.value.toLowerCase().trim(); $$('#tbl tbody tr').forEach(tr => { tr.style.display = !v || tr.dataset.text.includes(v) ? '' : 'none'; }); });
    const updSel = () => { $('#delsel').disabled = !$$('.sel:checked').length; };
    $$('.sel').forEach(c => c.addEventListener('change', updSel));
    if ($('#all')) $('#all').addEventListener('change', e => { $$('#tbl tbody tr').forEach(tr => { if (tr.style.display !== 'none') $('.sel', tr).checked = e.target.checked; }); updSel(); });
    $('#delsel').addEventListener('click', async () => {
      const ids = $$('.sel:checked').map(c => c.closest('tr').dataset.s);
      if (!(await confirmBox('Remove ' + plural(ids.length, 'student') + '?', 'They will no longer be able to sign in to this course\'s quizzes. Results they already have are kept.', 'Remove', true))) return;
      try { await api('student.delete', { courseId: id, ids }); toast(plural(ids.length, 'student') + ' removed.'); route(); } catch (e) { toast(e.message, true); }
    });
    $('#dedupe').addEventListener('click', async e => {
      if (!(await confirmBox('Remove duplicates', 'Students listed more than once (the same Student ID, ignoring spaces, slashes and dashes) are reduced to one row each. Quiz results stay with the student.', 'Remove duplicates'))) return;
      await busy(e.currentTarget, async () => { try { const r = await api('student.dedupe', { courseId: id }); toast(r.removed ? plural(r.removed, 'repeated row') + ' removed.' : 'No duplicates found.'); route(); } catch (err) { toast(err.message, true); } });
    });
    $('#clear').addEventListener('click', async () => {
      const typed = await confirmBox('Remove all students from ' + course.code + '?', 'Use this when the class has finished the course. All ' + students.length + ' students will be removed from the class list. Past results stay in each quiz.', 'Remove all students', true, course.code);
      if (!typed) return;
      try { const r = await api('student.clear', { courseId: id, confirm: typed }); toast(plural(r.removed, 'student') + ' removed.'); route(); } catch (e) { toast(e.message, true); }
    });
  }

  function studentDialog(courseId, s) {
    s = s || {};
    const m = modal('<div class="modal-head"><h2>' + (s.id ? 'Edit student' : 'Add a student') + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="sm"></div>' +
      '<form id="sf"><div class="grid-2"><div class="field"><label class="f" for="si">Student ID</label><input id="si" name="studentId" type="text" value="' + esc(s.studentId) + '" required></div>' +
      '<div class="field"><label class="f" for="sp">Phone</label><input id="sp" name="phone" type="tel" value="' + esc(s.phone) + '" placeholder="0241234567" required></div></div>' +
      '<div class="field"><label class="f" for="sn">Full name</label><input id="sn" name="fullName" type="text" value="' + esc(s.fullName) + '" required></div>' +
      '<div class="field"><label class="f" for="se">Email <span class="hint">(optional)</span></label><input id="se" name="email" type="email" value="' + esc(s.email) + '"></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save student</button></div></form>');
    $('#sf', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      await busy($('#sf button[type=submit]', m.el), async () => {
        try { await api('student.save', Object.assign({ courseId, id: s.id }, formData(e.target))); m.close(); toast('Student saved.'); route(); }
        catch (err) { errBox($('#sm', m.el), err.message); }
      });
    });
  }

  function importStudentsDialog(courseId, existing) {
    let rows = [];
    const m = modal('<div class="modal-head"><h2>Import students</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="im"></div>' +
      '<p class="muted">Columns: <b>Student ID</b>, <b>Full name</b>, <b>Phone</b>, and optionally <b>Email</b>. A header row is detected automatically. Phone numbers without the leading 0 are fixed for you.</p>' +
      '<div class="dropzone" id="dz" tabindex="0"><b>Choose an Excel or CSV file</b><br><span class="muted small">or drop it here</span></div>' +
      '<p style="text-align:center;margin:10px 0" class="muted">or paste rows copied from Excel</p><textarea id="pt" placeholder="ASH/24/001&#9;Ama Serwaa Mensah&#9;0241234567&#9;amamensah@gmail.com"></textarea>' +
      '<div id="prev" style="margin-top:12px"></div>' +
      '<div class="field" style="margin-top:12px"><label class="check"><input type="radio" name="mode" value="append" checked><span><b>Add to the class list</b>, updating students whose ID is already there</span></label>' +
      '<label class="check" style="margin-top:6px"><input type="radio" name="mode" value="replace"><span><b>Replace the class list</b>' + (existing ? ' (removes the ' + existing + ' current students)' : '') + '</span></label></div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="go" disabled>Import</button></div>', { wide: true });
    const show = list => {
      rows = list;
      $('#go', m.el).disabled = !rows.length;
      $('#prev', m.el).innerHTML = rows.length ? '<p><b>' + plural(rows.length, 'row') + ' found.</b> First rows:</p><div class="table-wrap"><table class="t"><thead><tr><th>Student ID</th><th>Full name</th><th>Phone</th><th>Email</th></tr></thead><tbody>' +
        rows.slice(0, 6).map(r => '<tr><td>' + esc(r.studentId) + '</td><td>' + esc(r.fullName) + '</td><td>' + esc(r.phone) + '</td><td>' + esc(r.email) + '</td></tr>').join('') + '</tbody></table></div>' : '';
    };
    const fromFile = async f => { if (!f) return; try { await need('xlsx'); show(P.parseRosterSheet(await readFile(f))); } catch (e) { errBox($('#im', m.el), e.message); } };
    const dz = $('#dz', m.el);
    dz.addEventListener('click', async () => fromFile(await pickFile('.xlsx,.xls,.csv')));
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('over'); fromFile(e.dataTransfer.files[0]); });
    $('#pt', m.el).addEventListener('input', e => show(P.parseRosterText(e.target.value)));
    $('#go', m.el).addEventListener('click', async e => {
      const mode = $('input[name=mode]:checked', m.el).value;
      await busy(e.currentTarget, async () => {
        try {
          const r = await api('student.import', { courseId, rows, mode });
          if (r.problems && r.problems.length) {
            $('#im', m.el).innerHTML = '<div class="alert alert-info"><b>' + r.added + ' added, ' + r.updated + ' updated, ' + r.skipped + ' skipped.</b><br>' + r.problems.map(esc).join('<br>') + '</div>';
            $('#go', m.el).textContent = 'Done'; $('#go', m.el).onclick = () => { m.close(); route(); };
          } else { m.close(); toast(r.added + ' added, ' + r.updated + ' updated.'); route(); }
        } catch (err) { errBox($('#im', m.el), err.message); }
      });
    });
  }

  /* ------------------------------------------------------------------ quizzes list */
  let allMode = false;
  async function viewQuizzes() {
    const main = shell('quizzes', loading);
    let quizzes, courses;
    try { [quizzes, courses] = await Promise.all([api('quiz.list', { all: allMode && can('results.viewAll') }), api('course.list')]); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    quizzes = quizzes.quizzes; courses = courses.courses;
    main.innerHTML = '<div class="page-head"><div><h1>Quizzes</h1><p>Open a quiz to edit questions, change settings, share the link or download results.</p></div><button class="btn btn-primary" id="newq">Create a quiz</button></div>' +
      '<div class="toolbar"><select id="fc" style="max-width:320px"><option value="">All courses</option>' + courses.map(c => '<option value="' + c.id + '">' + esc(c.code) + '</option>').join('') + '</select>' +
      '<select id="fl" style="max-width:160px">' + levelOpts('', 'All levels') + '</select><select id="fm" style="max-width:190px">' + semOpts('', 'Both semesters') + '</select>' +
      '<select id="fs" style="max-width:200px"><option value="">Any status</option><option value="draft">Draft</option><option value="open">Open</option><option value="closed">Closed</option></select>' +
      (can('results.viewAll') ? '<label class="check" style="margin:0"><input type="checkbox" id="fall"' + (allMode ? ' checked' : '') + '><span>All lecturers</span></label>' : '') + '</div><div id="list"></div>';
    const draw = () => {
      const c = $('#fc').value, s = $('#fs').value, l = $('#fl').value, m = $('#fm').value;
      $('#list').innerHTML = quizTable(quizzes.filter(q => (!c || q.courseId === c) && (!s || q.status === s) && (!l || q.level === l) && (!m || q.semester === m)));
      bindQuizRows($('#list'));
    };
    ['#fc', '#fs', '#fl', '#fm'].forEach(x => $(x).addEventListener('change', draw)); draw();
    if ($('#fall')) $('#fall').addEventListener('change', e => { allMode = e.target.checked; viewQuizzes(); });
    $('#newq').addEventListener('click', () => newQuizDialog(courses));
  }

  /* ------------------------------------------------------------------ single quiz */
  const quizCache = {};
  /* =========================== Analytics: course overview with rankings, and question analysis =========================== */

  const pct = v => v == null || !isFinite(v) ? '–' : (Math.round(v * 10) / 10) + '%';
  const CAT_NAMES = { quiz: 'Quiz', assignment: 'Assignment', mid: 'Mid-semester', exam: 'End of semester', test: 'Class test', other: 'Other' };

  /** One-series bar chart in SVG: bars from a zero baseline, light grid, optional dashed reference line, a tooltip on every bar. */
  function barChart(o) {
    const n = o.values.length, top0 = Math.max(1, ...o.values.map(v => v || 0));
    const step = o.max ? o.max / 4 : Math.max(1, Math.ceil(top0 / 4)), max = o.max || step * 4;   // whole-number ticks for counts
    const W = Math.max(520, n * 30 + 48), H = o.height || 260, L = 40, B = 46, T = 14, R = 8;
    const ih = H - T - B, bw = (W - L - R) / Math.max(n, 1), y = v => T + ih - (v / max) * ih;
    const grid = [0, .25, .5, .75, 1].map(f => { const v = max * f, yy = y(v); return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" class="ch-grid"/><text x="' + (L - 6) + '" y="' + (yy + 4) + '" class="ch-ax" text-anchor="end">' + (Math.round(v * 10) / 10) + (o.unit || '') + '</text>'; }).join('');
    const bars = o.values.map((v, i) => {
      const w = Math.max(2, Math.min(bw - 4, 72)), x = L + i * bw + (bw - w) / 2, top = v ? y(v) : T + ih, h = T + ih - top, r = Math.min(4, w / 2, h);
      const path = h > 0 ? 'M' + x + ',' + (T + ih) + 'V' + (top + r) + 'Q' + x + ',' + top + ' ' + (x + r) + ',' + top + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + top + ' ' + (x + w) + ',' + (top + r) + 'V' + (T + ih) + 'Z' : '';
      const lab = String(o.labels[i]), short = lab.length > 9 && n > 6 ? lab.slice(0, 8) + '…' : lab;
      return '<g class="ch-bar" tabindex="0"><title>' + esc(o.tips ? o.tips[i] : lab + ': ' + v) + '</title><rect x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + (ih + B) + '" fill="transparent"/>' +
        (path ? '<path d="' + path + '"/>' : '') + (o.showValues !== false && n <= 14 && v != null ? '<text x="' + (x + w / 2) + '" y="' + (Math.min(top, o.marks && o.marks[i] != null ? y(o.marks[i]) - 3 : top) - 5) + '" class="ch-val" text-anchor="middle">' + esc(o.fmt ? o.fmt(v) : v) + '</text>' : '') +
        '<text x="' + (x + w / 2) + '" y="' + (H - B + 16) + '" class="ch-ax" text-anchor="middle">' + esc(short) + '</text></g>';
    }).join('');
    const marks = (o.marks || []).map((m, i) => { if (m == null) return ''; const w = Math.max(2, Math.min(bw - 4, 72)), x = L + i * bw + (bw - w) / 2; return '<line x1="' + (x - 3) + '" x2="' + (x + w + 3) + '" y1="' + y(m) + '" y2="' + y(m) + '" class="ch-mark"/>'; }).join('');
    const legend = o.legend ? '<div class="ch-legend">' + o.legend.map((l, i) => '<span><i class="' + (i ? 'lg-mark' : 'lg-bar') + '"></i>' + esc(l) + '</span>').join('') + '</div>' : '';
    const ref = o.ref != null ? '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(o.ref) + '" y2="' + y(o.ref) + '" class="ch-ref"/><text x="' + (W - R) + '" y="' + (y(o.ref) - 5) + '" class="ch-ax" text-anchor="end">' + esc(o.refLabel || '') + '</text>' : '';
    return '<figure class="chart"><figcaption>' + esc(o.title) + '</figcaption>' + legend + '<div class="chart-scroll"><svg viewBox="0 0 ' + W + ' ' + H + '" style="min-width:' + Math.min(W, n * 26 + 48) + 'px" role="img" aria-label="' + esc(o.title) + '">' + grid +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (T + ih) + '" y2="' + (T + ih) + '" class="ch-base"/>' + bars + marks + ref + '</svg></div>' + (o.note ? '<p class="muted small">' + esc(o.note) + '</p>' : '') + '</figure>';
  }

  /** Competition ranking (1, 2, 2, 4) on a numeric key, highest first; rows without a value are not ranked. */
  function rankBy(rows, key) {
    const ranked = rows.filter(r => r[key] != null).sort((a, b) => b[key] - a[key]);
    ranked.forEach((r, i) => { r.rank = i && ranked[i - 1][key] === r[key] ? ranked[i - 1].rank : i + 1; });
    rows.filter(r => r[key] == null).forEach(r => { r.rank = null; });
    return ranked.concat(rows.filter(r => r[key] == null));
  }

  async function viewAnalytics(courseId) {
    const main = shell('analytics', loading);
    if (!courseId) {
      let cs; try { cs = (await api('course.list')).courses.filter(c => !c.archived); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
      main.innerHTML = '<div class="page-head"><div><h1>Analytics</h1><p>Choose a course to see how the class is doing: quiz averages, score spread, rankings and students who need attention.</p></div></div>' +
        (cs.length ? '<div class="card-grid">' + cs.map(c => '<a class="pick-card" href="#/analytics/' + c.id + '"><b>' + esc(c.code) + '</b><span>' + esc(c.title) + '</span><span class="muted small">' + plural(c.students || 0, 'student') + ' · ' + plural(c.quizzes || 0, 'quiz', 'quizzes') + '</span></a>').join('') + '</div>'
          : '<div class="panel"><div class="empty"><h3>No courses yet</h3><p>Add a course and give a quiz first.</p></div></div>');
      return;
    }
    let d; try { d = await api('course.analytics', { courseId }); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const F = analyticsFilters[courseId] = analyticsFilters[courseId] || { period: '', cat: '', gb: d.gradebooks[0] ? d.gradebooks[0].id : '', rankBy: 'avg' };
    const periods = [...new Set(d.quizzes.map(q => [q.academicYear, q.semester ? q.semester + ' semester' : ''].filter(Boolean).join(', ')).filter(Boolean))];
    const cats = [...new Set(d.quizzes.map(q => q.category).filter(Boolean))];
    main.innerHTML = '<div class="crumb"><a href="#/analytics">Analytics</a></div><div class="page-head"><div><h1>' + esc(d.course.code) + ' · ' + esc(d.course.title) + '</h1><p>Latest submitted attempt per student. Click any column heading to sort.</p></div>' +
      '<div class="row-actions"><a class="btn btn-ghost" href="#/course/' + d.course.id + '">Open the course</a><button class="btn btn-primary" id="anx">Download rankings</button></div></div>' +
      '<div class="toolbar">' + (periods.length > 1 ? '<select id="afp" style="max-width:240px">' + opts(periods, F.period, 'All periods') + '</select>' : '') +
      (cats.length > 1 ? '<select id="afc" style="max-width:200px">' + opts(cats.map(c => [c, CAT_NAMES[c] || c]), F.cat, 'All types') + '</select>' : '') +
      (d.gradebooks.length ? '<select id="afg" style="max-width:280px">' + opts(d.gradebooks.map(g => [g.id, 'Gradebook: ' + g.label]), F.gb, 'No gradebook column') + '</select>' : '') +
      '<select id="afr" style="max-width:240px">' + opts([['avg', 'Rank by quiz average'], ['gb', 'Rank by gradebook total']].filter(x => x[0] === 'avg' || d.gradebooks.length), F.rankBy) + '</select></div><div id="anb"></div>';
    const draw = () => {
      const qs = d.quizzes.filter(q => (!F.period || [q.academicYear, q.semester ? q.semester + ' semester' : ''].filter(Boolean).join(', ') === F.period) && (!F.cat || q.category === F.cat));
      const gb = d.gradebooks.find(g => g.id === F.gb);
      const rows = d.students.map(s => {
        const sc = d.scores[s.key] || {}, took = qs.filter(q => sc[q.id]), ps = took.map(q => sc[q.id].p);
        const g = gb && gb.rows[s.key];
        return { s, sc, taken: took.length, missed: s.onList ? qs.length - took.length : 0, avg: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null,
                 best: ps.length ? Math.max(...ps) : null, worst: ps.length ? Math.min(...ps) : null, viol: took.reduce((t, q) => t + (sc[q.id].v || 0), 0),
                 auto: took.filter(q => sc[q.id].st === 'auto').length, gbTotal: g && g.total != null ? Number(g.total) : null, grade: g ? g.grade : '' };
      }).filter(r => r.s.onList || r.taken || r.gbTotal != null);
      const ordered = rankBy(rows, F.rankBy === 'gb' ? 'gbTotal' : 'avg');
      const passM = qs.length ? Math.round(qs.reduce((t, q) => t + q.passMark, 0) / qs.length) : 50;
      const onList = rows.filter(r => r.s.onList).length, avgs = rows.filter(r => r.avg != null).map(r => r.avg);
      const classAvg = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
      const expected = qs.reduce((t) => t + onList, 0), sat = rows.filter(r => r.s.onList).reduce((t, r) => t + r.taken, 0);
      const qStats = qs.map(q => { const ps = rows.map(r => r.sc[q.id] && r.sc[q.id].p).filter(v => v != null).sort((a, b) => a - b);
        const m = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null, med = ps.length ? (ps.length % 2 ? ps[(ps.length - 1) / 2] : (ps[ps.length / 2 - 1] + ps[ps.length / 2]) / 2) : null;
        return { q, n: ps.length, mean: m, median: med, pass: ps.length ? ps.filter(v => v >= q.passMark).length / ps.length * 100 : null, hi: ps.length ? ps[ps.length - 1] : null, lo: ps.length ? ps[0] : null, part: onList ? ps.length / onList * 100 : null }; });
      const bins = Array(10).fill(0); avgs.forEach(v => { bins[Math.min(9, Math.floor(v / 10))]++; });
      const risk = rows.filter(r => r.s.onList && ((r.avg != null && r.avg < passM) || r.missed >= 2 || r.auto)).sort((a, b) => (a.avg == null ? -1 : a.avg) - (b.avg == null ? -1 : b.avg));
      const gradeDist = gb ? gb.grades.map(g => [g, rows.filter(r => r.grade === g).length]) : [];
      const tile = (v, l) => '<div class="stat"><b>' + v + '</b><span>' + l + '</span></div>';
      $('#anb').innerHTML = '<div class="stats">' + tile(onList, 'students on the class list') + tile(qs.length, qs.length === 1 ? 'quiz included' : 'quizzes included') + tile(pct(classAvg), 'class average') +
          tile(avgs.length ? pct(avgs.filter(v => v >= passM).length / avgs.length * 100) : '–', 'averaging ' + passM + '% or more') + tile(expected ? pct(sat / expected * 100) : '–', 'of expected attempts made') + '</div>' +
        (qs.length ? '<div class="chart-row"><div class="panel">' + barChart({ title: 'Class average per quiz (%)', labels: qStats.map(x => x.q.title), values: qStats.map(x => x.mean == null ? 0 : Math.round(x.mean * 10) / 10), max: 100, unit: '%', fmt: v => v + '%', ref: passM, refLabel: 'pass ' + passM + '%',
            tips: qStats.map(x => x.q.title + ': average ' + pct(x.mean) + ', median ' + pct(x.median) + ', ' + x.n + ' sat') }) + '</div>' +
          '<div class="panel">' + barChart({ title: 'Students by quiz average', labels: bins.map((_, i) => i * 10 + '–' + (i === 9 ? 100 : i * 10 + 9)), values: bins, tips: bins.map((b, i) => plural(b, 'student') + ' averaging ' + i * 10 + '–' + (i === 9 ? 100 : i * 10 + 9) + '%') }) + '</div></div>' : '<div class="panel"><div class="empty"><h3>No quizzes match</h3><p>Change the filters, or give a quiz in this course.</p></div></div>') +
        (gradeDist.length ? '<div class="panel">' + barChart({ title: 'Grades in ' + gb.label, labels: gradeDist.map(x => x[0]), values: gradeDist.map(x => x[1]), tips: gradeDist.map(x => x[0] + ': ' + plural(x[1], 'student')) }) + '</div>' : '') +
        '<div class="panel"><div class="panel-head"><h2>Rankings</h2><span class="muted small">' + (F.rankBy === 'gb' ? 'By gradebook total' : 'By average of the quizzes included') + '. Equal scores share a rank.</span></div><div class="table-wrap"><table class="t" id="rankt"><thead><tr><th class="num">Rank</th><th>Student ID</th><th>Full name</th>' +
          qs.map(q => '<th class="num" title="' + esc(q.title) + '">' + esc(q.title.length > 14 ? q.title.slice(0, 13) + '…' : q.title) + '</th>').join('') + '<th class="num">Average</th><th class="num">Taken</th><th class="num">Best</th><th class="num">Lowest</th>' + (gb ? '<th class="num">Gradebook total</th><th>Grade</th>' : '') + '<th class="num">Violations</th></tr></thead><tbody>' +
          ordered.map(r => '<tr><td class="num" data-sort="' + (r.rank == null ? '' : r.rank) + '">' + (r.rank == null ? '–' : r.rank <= 3 ? '<span class="rank-top">' + r.rank + '</span>' : r.rank) + '</td><td><b>' + esc(r.s.studentId) + '</b></td><td>' + esc(r.s.fullName) + (r.s.onList ? '' : ' <span class="small muted">(not on the class list)</span>') + '</td>' +
            qs.map(q => { const x = r.sc[q.id]; return '<td class="num">' + (x ? pct(x.p) + (x.st === 'auto' ? ' <span class="chip chip-flag" title="Submitted automatically after violations">auto</span>' : '') : '<span class="muted">–</span>') + '</td>'; }).join('') +
            '<td class="num"><b>' + pct(r.avg) + '</b></td><td class="num">' + r.taken + '/' + qs.length + '</td><td class="num">' + pct(r.best) + '</td><td class="num">' + pct(r.worst) + '</td>' +
            (gb ? '<td class="num">' + (r.gbTotal == null ? '–' : r.gbTotal) + '</td><td>' + (r.grade ? '<span class="grade g-' + esc(r.grade.replace('+', 'p')) + '">' + esc(r.grade) + '</span>' : '') + '</td>' : '') +
            '<td class="num">' + (r.viol ? '<span class="chip chip-flag">' + r.viol + '</span>' : '0') + '</td></tr>').join('') + '</tbody></table></div></div>' +
        '<div class="panel"><div class="panel-head"><h2>Quiz by quiz</h2></div><div class="table-wrap"><table class="t" id="qsumt"><thead><tr><th>Quiz</th><th>Type</th><th>Date</th><th class="num">Sat</th><th class="num">Turnout</th><th class="num">Average</th><th class="num">Median</th><th class="num">Pass rate</th><th class="num">Highest</th><th class="num">Lowest</th><th></th></tr></thead><tbody>' +
          qStats.map(x => '<tr><td><b>' + esc(x.q.title) + '</b></td><td>' + esc(CAT_NAMES[x.q.category] || x.q.category || '') + '</td><td class="small" data-sort="' + x.q.date + '">' + fmtDate(x.q.date).split(',')[0] + '</td><td class="num">' + x.n + '</td><td class="num">' + pct(x.part) + '</td><td class="num">' + pct(x.mean) + '</td><td class="num">' + pct(x.median) + '</td><td class="num">' + pct(x.pass) + '</td><td class="num">' + pct(x.hi) + '</td><td class="num">' + pct(x.lo) + '</td>' +
            '<td><a class="btn btn-ghost btn-sm" href="#/quiz/' + x.q.id + '/analysis">Question analysis</a></td></tr>').join('') + '</tbody></table></div></div>' +
        '<div class="panel"><div class="panel-head"><h2>Students who need attention</h2><span class="muted small">Average below ' + passM + '%, two or more quizzes missed, or a quiz submitted automatically after violations.</span></div>' +
          (risk.length ? '<div class="table-wrap"><table class="t" id="riskt"><thead><tr><th>Student ID</th><th>Full name</th><th class="num">Average</th><th class="num">Missed</th><th>Why</th></tr></thead><tbody>' +
            risk.map(r => '<tr><td><b>' + esc(r.s.studentId) + '</b></td><td>' + esc(r.s.fullName) + '</td><td class="num">' + pct(r.avg) + '</td><td class="num">' + r.missed + '</td><td class="small">' +
              [r.avg == null ? 'has not sat any quiz' : r.avg < passM ? 'average below ' + passM + '%' : '', r.missed >= 2 ? 'missed ' + r.missed + ' quizzes' : '', r.auto ? plural(r.auto, 'quiz', 'quizzes') + ' submitted automatically' : ''].filter(Boolean).join('; ') + '</td></tr>').join('') + '</tbody></table></div>'
            : '<div class="empty"><h3>No one flagged</h3><p>Every student on the class list is at or above the pass mark and has sat the quizzes.</p></div>') + '</div>';
      $('#anx').onclick = () => downloadSheet(safeName(d.course.code) + '_rankings.xlsx', [{ name: 'Rankings', widths: [7, 18, 32].concat(qs.map(() => 14), [10, 8, (gb ? 14 : 0), (gb ? 8 : 0), 10]).filter(Boolean),
        rows: [['Rank', 'Student ID', 'Full name'].concat(qs.map(q => q.title + ' (%)'), ['Average (%)', 'Taken'], gb ? ['Gradebook total', 'Grade'] : [], ['Violations'])]
          .concat(ordered.map(r => [r.rank == null ? '' : r.rank, r.s.studentId, r.s.fullName].concat(qs.map(q => r.sc[q.id] ? r.sc[q.id].p : ''), [r.avg == null ? '' : Math.round(r.avg * 10) / 10, r.taken], gb ? [r.gbTotal == null ? '' : r.gbTotal, r.grade] : [], [r.viol]))) }]);
    };
    const bind = (id, k) => { const e = $(id); if (e) e.addEventListener('change', ev => { F[k] = ev.target.value; draw(); }); };
    bind('#afp', 'period'); bind('#afc', 'cat'); bind('#afg', 'gb'); bind('#afr', 'rankBy');
    draw();
  }
  const analyticsFilters = {};

  async function tabAnalysis(el, quiz) {
    el.innerHTML = loading;
    let d; try { d = await api('quiz.analysis', { id: quiz.id }); } catch (e) { el.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const S = d.summary;
    if (!S.n) { el.innerHTML = '<div class="panel"><div class="empty"><h3>No submitted attempts yet</h3><p>Question analysis appears once students have submitted this quiz.</p></div></div>'; return; }
    const discLabel = v => v == null ? '<span class="muted">–</span>' : v >= 0.3 ? v.toFixed(2) + ' <span class="small muted">good</span>' : v >= 0.2 ? v.toFixed(2) + ' <span class="small muted">fair</span>' : v >= 0 ? v.toFixed(2) + ' <span class="small muted">poor</span>' : '<b class="danger-text">' + v.toFixed(2) + '</b> <span class="small muted">negative</span>';
    const kr = S.kr20 == null ? '–' : S.kr20.toFixed(2);
    const krNote = S.kr20 == null ? 'Needs 10 or more students who all answered the same full set of questions.' : S.kr20 >= 0.8 ? 'High: the questions measure the same ability consistently.' : S.kr20 >= 0.6 ? 'Acceptable for a class test.' : 'Low: scores are not very consistent across questions. Review the weakest questions below.';
    const flagged = d.items.filter(x => x.flags.length).length;
    el.innerHTML = '<div class="stats"><div class="stat"><b>' + S.n + '</b><span>students analysed</span></div><div class="stat"><b>' + pct(S.mean) + '</b><span>average (SD ' + S.sd + ')</span></div><div class="stat"><b>' + pct(S.median) + '</b><span>median (IQR ' + S.q1 + '–' + S.q3 + ')</span></div>' +
        '<div class="stat"><b>' + pct(S.passRate) + '</b><span>at or above the ' + d.quiz.passMark + '% pass mark</span></div><div class="stat"><b>' + kr + '</b><span>reliability (KR-20)</span></div></div>' +
      '<p class="muted small" style="margin-top:-6px">Reliability: ' + esc(krNote) + (S.autoSubmitted ? ' ' + plural(S.autoSubmitted, 'attempt was', 'attempts were') + ' submitted automatically after violations.' : '') + '</p>' +
      '<div class="chart-row"><div class="panel">' + barChart({ title: 'Students by score (%)', labels: d.distribution.map((_, i) => i * 10 + '–' + (i === 9 ? 100 : i * 10 + 9)), values: d.distribution, tips: d.distribution.map((b, i) => plural(b, 'student') + ' scored ' + i * 10 + '–' + (i === 9 ? 100 : i * 10 + 9) + '%') }) + '</div>' +
        '<div class="panel">' + barChart({ title: 'Share of students who got each question right (%)', labels: d.items.map(x => 'Q' + x.n), values: d.items.map(x => x.pCorrect || 0), max: 100, unit: '%', showValues: d.items.length <= 14, fmt: v => Math.round(v) + '%',
            tips: d.items.map(x => 'Question ' + x.n + ': ' + pct(x.pCorrect) + ' right (' + x.correct + ' of ' + x.seen + ')') }) + '</div></div>' +
      '<div class="panel"><div class="panel-head"><h2>Question by question</h2><div class="row-actions">' + (flagged ? '<label class="check" style="margin:0"><input type="checkbox" id="onlyflag"> Only questions with a flag (' + flagged + ')</label>' : '') + '<button class="btn btn-ghost btn-sm" id="iax">Download</button></div></div>' +
        '<p class="muted small">% right is the difficulty: under 30% is very hard, over 90% very easy. Discrimination compares the top and bottom 27% of students' + (S.groupSize ? ' (' + S.groupSize + ' each)' : '') + ': 0.30 or more is good; a negative value means weaker students did better, which usually means a wrong answer key or a misleading question.' + (S.groupSize ? '' : ' It needs at least 10 students.') + '</p>' +
        '<div class="table-wrap"><table class="t" id="itemt"><thead><tr><th class="num">#</th><th>Question</th><th class="num">% right</th><th class="num">Discrimination</th>' +
          'ABCDEFGH'.slice(0, Math.max(...d.items.map(x => x.options.length))).split('').map(L => '<th class="num">' + L + '</th>').join('') + '<th class="num">Blank</th><th>Flags</th></tr></thead><tbody>' +
          d.items.map(x => '<tr data-flag="' + (x.flags.length ? 1 : 0) + '"><td class="num">' + x.n + '</td><td class="item-stem" title="' + esc(x.stem) + '">' + esc(x.stem.split('\n')[0].slice(0, 110)) + (x.stem.length > 110 || x.stem.includes('\n') ? '…' : '') + '</td>' +
            '<td class="num" data-sort="' + (x.pCorrect == null ? '' : x.pCorrect) + '"><span class="mini-bar"><i style="width:' + (x.pCorrect || 0) + '%"></i></span>' + pct(x.pCorrect) + '</td><td class="num" data-sort="' + (x.discrimination == null ? '' : x.discrimination) + '">' + discLabel(x.discrimination) + '</td>' +
            x.options.map((o, k) => '<td class="num' + (k === x.answer ? ' key-cell' : '') + '" title="' + esc('ABCDEFGH'[k] + '. ' + o + (k === x.answer ? ' (correct answer)' : '')) + '">' + x.counts[k] + (x.seen ? '<span class="small muted"> ' + Math.round(x.counts[k] / x.seen * 100) + '%</span>' : '') + '</td>').join('') +
            '<td class="num">' + x.blank + '</td><td>' + x.flags.map(f => '<span class="chip ' + (/key/.test(f) ? 'chip-flag' : 'chip-pending') + '">' + esc(f) + '</span>').join(' ') + '</td></tr>').join('') + '</tbody></table></div>' +
        '<p class="muted small">The correct option is shaded. Each count is the number of students who chose that option.</p></div>' + pairsPanel(d.pairs);
    if ($('#onlyflag', el)) $('#onlyflag', el).addEventListener('change', e => { $$('#itemt tbody tr', el).forEach(tr => { tr.style.display = e.target.checked && tr.dataset.flag !== '1' ? 'none' : ''; }); });
    $('#iax', el).addEventListener('click', () => downloadSheet(safeName(d.quiz.title) + '_question_analysis.xlsx', [{ name: 'Questions', widths: [5, 60, 10, 14, 8, 8, 8, 8, 8, 8, 40],
      rows: [['#', 'Question', '% right', 'Discrimination', 'Correct', 'A', 'B', 'C', 'D', 'Blank', 'Flags']].concat(d.items.map(x => [x.n, x.stem, x.pCorrect, x.discrimination == null ? '' : x.discrimination, x.answer == null ? '' : 'ABCDEFGH'[x.answer]].concat([0, 1, 2, 3].map(k => x.counts[k] == null ? '' : x.counts[k]), [x.blank, x.flags.join('; ')]))) },
      { name: 'Summary', widths: [28, 14], rows: [['Students', S.n], ['Average (%)', S.mean], ['SD', S.sd], ['Median (%)', S.median], ['Lowest (%)', S.min], ['Highest (%)', S.max], ['Pass rate (%)', S.passRate], ['KR-20', S.kr20 == null ? '' : S.kr20]] }]));
  }

  /** Pairs of students who share far more identical wrong answers than chance allows. */
  function pairsPanel(P) {
    if (!P || !P.checked) return '';
    const head = '<div class="panel"><div class="panel-head"><h2>Matching wrong answers</h2></div>';
    const how = '<p class="muted small">Every pair of students is compared on the questions both got wrong. For each of those questions, chance is how often the other students picked the same wrong option, so matching on a rarely chosen wrong option counts for more than matching on a popular one. A pair is listed only when its matches are very unlikely by chance (after allowing for the ' + P.checked.toLocaleString() + ' pairs checked) and they share at least 5 identical wrong answers. Treat it as a reason to look closer, with the photos, seating and start times, not as proof: students who revised from the same wrong notes can match too.</p>';
    if (!P.list.length) return head + '<p>No pair of students stands out.</p>' + how + '</div>';
    return head + '<p><b>' + plural(P.list.length, 'pair') + ' of students chose the same wrong options far more often than chance.</b></p>' +
      '<div class="table-wrap"><table class="t"><thead><tr><th>Student</th><th>Student</th><th class="num">Both wrong</th><th class="num">Same wrong option</th><th class="num">Expected by chance</th><th class="num">Chance of this many</th><th class="num">Scores (%)</th></tr></thead><tbody>' +
      P.list.map(x => '<tr><td><b>' + esc(x.a) + '</b> ' + esc(x.aName) + '</td><td><b>' + esc(x.b) + '</b> ' + esc(x.bName) + '</td><td class="num">' + x.bothWrong + '</td><td class="num"><b>' + x.sameWrong + '</b></td><td class="num">' + x.expected + '</td>' +
        '<td class="num" data-sort="' + x.p + '">' + (x.p < 1e-6 ? 'under 1 in a million' : '1 in ' + Math.round(1 / x.p).toLocaleString()) + '</td><td class="num">' + Math.round(x.aPct) + ' / ' + Math.round(x.bPct) + '</td></tr>').join('') +
      '</tbody></table></div>' + how + '</div>';
  }

  async function viewQuiz(id, tab) {
    tab = tab || 'questions';
    const main = shell('quizzes', loading);
    let quiz, courses;
    try { [quiz, courses] = await Promise.all([api('quiz.get', { id }), api('course.list')]); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    quiz = quiz.quiz; courses = courses.courses; quizCache[id] = quiz;
    const missing = quiz.questions.filter(q => q.answer === '' || q.answer === null).length;
    const ro = !!quiz.readOnly;
    if (ro) tab = 'results';
    const tabs = ro ? [['results', 'Results (read only)'], ['analysis', 'Question analysis']] : [['questions', 'Questions'], ['settings', 'Settings and rules'], ['share', 'Open and share'], ['results', 'Results'], ['analysis', 'Question analysis']];
    main.innerHTML = '<div class="crumb"><a href="#/quizzes">Quizzes</a> / ' + esc(quiz.courseCode) + '</div>' +
      '<div class="page-head"><div><h1>' + esc(quiz.title) + '</h1><p><span class="chip chip-' + quiz.status + '">' + quiz.status + '</span> &nbsp;' + esc(quiz.courseCode + ' · ' + quiz.courseTitle) + (periodText(quiz.settings) ? ' · ' + esc(periodText(quiz.settings)) : '') + (quiz.settings.questionsPerStudent > 0 && quiz.settings.questionsPerStudent < quiz.questions.length ? ' · ' + quiz.settings.questionsPerStudent + ' random of ' + quiz.questions.length + ' questions' : '') + ' · code <code>' + esc(quiz.code) + '</code></p></div>' +
      (ro ? '<p class="muted" style="margin:0">Set by ' + esc(quiz.lecturerName) + '. You can view its results only.</p></div>' : '<div class="row-actions"><button class="btn btn-ghost" id="dup">Duplicate</button><button class="btn btn-ghost" id="del">Delete</button></div></div>') +
      '<nav class="tabs">' + tabs.map(t => '<a href="#/quiz/' + id + '/' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + (t[0] === 'questions' && missing ? '<span class="count">' + missing + '</span>' : '') + '</a>').join('') + '</nav><div id="seats"></div><div id="tab"></div>';
    if (!ro && quiz.status === 'open' && quiz.settings.seatLimit > 0) seatsPanel(quiz);
    if (!ro) $('#dup').addEventListener('click', async () => { try { const r = await api('quiz.duplicate', { id }); toast('Copy created.'); location.hash = '#/quiz/' + r.id; } catch (e) { toast(e.message, true); } });
    if (!ro) $('#del').addEventListener('click', async () => {
      const typed = await confirmBox('Delete this quiz?', 'This deletes the quiz, its questions and all its results. Photos in Google Drive are not deleted.', 'Delete quiz', true, quiz.code);
      if (!typed) return;
      try { await api('quiz.delete', { id, confirm: typed }); toast('Quiz deleted.'); location.hash = '#/quizzes'; } catch (e) { toast(e.message, true); }
    });
    const el = $('#tab');
    if (tab === 'questions') tabQuestions(el, quiz);
    else if (tab === 'settings') tabSettings(el, quiz, courses);
    else if (tab === 'share') tabShare(el, quiz);
    else if (tab === 'analysis') tabAnalysis(el, quiz);
    else tabResults(el, quiz);
  }

  /* ---------- questions editor */
  function tabQuestions(el, quiz) {
    let qs = quiz.questions.map(q => ({ stem: q.stem, options: q.options.slice(), answer: q.answer === '' || q.answer === null ? '' : Number(q.answer), marks: q.marks || 1, explanation: q.explanation || '' }));
    let dirty = false;
    const setDirty = v => { dirty = v; const n = $('#dirty', el); if (n) n.textContent = v ? 'Unsaved changes' : 'All changes saved'; };
    window.onbeforeunload = () => (dirty ? 'You have unsaved questions.' : undefined);
    el.innerHTML = '<div class="panel"><div class="panel-head"><div><h2>Add questions</h2><p class="muted" style="margin:4px 0 0">Imported questions are added below for you to check. Then click the letter of each correct answer: that is your marking scheme.</p></div><button class="btn btn-ghost btn-sm" id="qtpl">Download Excel template</button></div>' +
      '<div class="import-grid"><button class="import-card" id="iw"><b>Upload a Word file</b><span>.docx with numbered questions and lettered options</span></button>' +
      '<button class="import-card" id="ix"><b>Upload an Excel file</b><span>Columns: Question, A, B, C, D, Answer, Marks</span></button>' +
      '<button class="import-card" id="ip"><b>Paste questions</b><span>Copy from anywhere and paste as text</span></button></div>' +
      '<details style="margin-top:12px"><summary class="muted">Formats the importer understands</summary><pre class="fmt">1. Which scale are hygiene grades A to D measured on?\nA. Nominal\nB. Ordinal\nC. Interval\nD. Ratio\nAnswer: B\n\nAlso accepted: a) b) c), (a) (b), a star after the correct option (B. Ordinal *),\na bold correct option in Word, or an "Answer key" list at the end:  1. B  2. D  3. A</pre></details></div>' +
      '<div class="panel-head"><h2 id="qcount"></h2><div class="row-actions"><button class="btn btn-ghost btn-sm" id="allmarks">Set marks for all</button><button class="btn btn-ghost btn-sm" id="clearall">Remove all questions</button></div></div>' +
      '<div class="draw-box panel"><div class="draw-text"><h3>Questions each student answers</h3><p class="muted small" style="margin:4px 0 0">Each student gets this many questions picked at random from the bank, so students sitting side by side get different papers. 0 gives everyone every question.</p></div>' +
        '<div class="draw-ctl"><label class="sr-only" for="perq">Questions each student answers</label><input id="perq" type="number" min="0" step="1" inputmode="numeric" value="' + (quiz.settings.questionsPerStudent || 0) + '"><span class="draw-of" id="drawof"></span><button class="btn btn-primary btn-sm" id="perqsave">Save</button></div>' +
        '<p class="draw-msg small" id="drawmsg"></p></div>' +
      '<div id="need"></div><div id="qlist"></div><button class="btn btn-ghost" id="addq">Add a question</button>' +
      '<div class="savebar"><span class="note" id="dirty">All changes saved</span><button class="btn btn-primary" id="save">Save questions</button></div>';

    let perSaved = Number(quiz.settings.questionsPerStudent) || 0;
    const drawInfo = () => {
      const n = qs.length, raw = $('#perq', el).value.trim(), k = raw === '' ? 0 : Number(raw);
      $('#drawof', el).textContent = 'of ' + plural(n, 'question') + ' in the bank';
      const m = $('#drawmsg', el); m.className = 'draw-msg small';
      if (!(k >= 0) || Math.round(k) !== k) { m.classList.add('danger-text'); m.textContent = 'Enter a whole number, or 0 for all questions.'; return; }
      const unsaved = k !== perSaved ? ' Not saved yet.' : '';
      const marks = qs.map(q => Number(q.marks || 0)), even = marks.every(x => x === marks[0]);
      if (!n) m.textContent = k ? 'Each student will get ' + plural(k, 'random question') + ' once the bank has more than ' + k + '.' + unsaved : 'Add questions to the bank first.' + unsaved;
      else if (k === 0 || k >= n) m.textContent = (k > n ? 'That is more than the ' + n + ' in the bank, so for now e' : 'E') + 'very student answers all ' + plural(n, 'question') + '.' + unsaved;
      else m.textContent = 'Each student gets ' + k + ' random questions out of ' + n + '.' + (even ? '' : ' Questions carry different marks, so every score is scaled to the same quiz total.') + unsaved;
      if (unsaved) m.classList.add('draw-pending');
    };
    const saveDraw = async () => {
      const raw = $('#perq', el).value.trim(), k = raw === '' ? 0 : Number(raw);
      if (!(k >= 0) || Math.round(k) !== k) { drawInfo(); return; }
      await busy($('#perqsave', el), async () => {
        try {
          const r = await api('quiz.setDraw', { id: quiz.id, questionsPerStudent: k });
          perSaved = r.questionsPerStudent; quiz.settings.questionsPerStudent = perSaved; $('#perq', el).value = perSaved; $('#perq', el).defaultValue = String(perSaved);
          drawInfo();
          toast(perSaved && perSaved < qs.length ? 'Saved. Each student gets ' + perSaved + ' random questions out of ' + qs.length + '.' : 'Saved. Every student answers all the questions.');
        } catch (e) { toast(e.message, true); }
      });
    };
    const draw = () => {
      drawInfo();
      const missing = qs.filter(q => q.answer === '').length;
      const totalMarks = qs.reduce((t, q) => t + Number(q.marks || 0), 0);
      const firstAt = {}, dupOf = qs.map((q, i) => { const k = qKey(q); if (!q.stem.trim()) return -1; if (firstAt[k] === undefined) { firstAt[k] = i; return -1; } return firstAt[k]; });
      $('#qcount', el).textContent = plural(qs.length, 'question') + ' · ' + num(totalMarks, 0) + ' marks';
      $('#need', el).innerHTML = missing ? '<div class="alert alert-info"><b>' + plural(missing, 'question') + ' still need a correct answer.</b> Click the letter beside the right option. The quiz cannot be opened until every question has one.</div>' : '';
      $('#qlist', el).innerHTML = qs.map((q, i) => '<div class="q-card' + (q.answer === '' ? ' missing' : '') + '" data-i="' + i + '"><div class="q-top"><span class="q-num">' + (i + 1) + '</span>' +
        '<div class="q-stem"><textarea data-f="stem" aria-label="Question ' + (i + 1) + '" placeholder="Question text. For a table, start each row on a new line with | and separate cells with |">' + esc(q.stem) + '</textarea><div class="stem-preview">' + (/^\s*\|/m.test(q.stem) ? richText(q.stem) : '') + '</div></div><div class="q-tools">' +
        '<button class="icon-btn" data-act="up" title="Move up" aria-label="Move up">&#8593;</button><button class="icon-btn" data-act="down" title="Move down" aria-label="Move down">&#8595;</button>' +
        '<button class="icon-btn" data-act="del" title="Delete question" aria-label="Delete question">&times;</button></div></div>' +
        '<div class="opts">' + q.options.map((o, k) => '<div class="opt-row' + (q.answer === k ? ' correct' : '') + '"><button class="mark" data-act="ans" data-k="' + k + '" title="Mark ' + LETTERS[k] + ' as the correct answer" aria-pressed="' + (q.answer === k) + '">' + LETTERS[k] + '</button>' +
          '<input type="text" data-f="opt" data-k="' + k + '" value="' + esc(o) + '" aria-label="Option ' + LETTERS[k] + '"><button class="icon-btn" data-act="delopt" data-k="' + k + '" aria-label="Remove option ' + LETTERS[k] + '">&times;</button></div>').join('') + '</div>' +
        '<div class="q-foot">' + (q.options.length < 8 ? '<button class="btn btn-ghost btn-sm" data-act="addopt">Add option</button>' : '') +
        '<label>Marks <input type="number" min="0" step="0.5" data-f="marks" value="' + esc(q.marks) + '"></label>' +
        (q.answer === '' ? '<span class="need">Select the correct answer</span>' : '<span>Correct answer: <b>' + LETTERS[q.answer] + '</b></span>') +
        (dupOf[i] >= 0 ? '<span class="need">Same question as number ' + (dupOf[i] + 1) + '. Delete one of them.</span>' : '') + '</div></div>').join('') ||
        '<div class="panel"><div class="empty"><h3>No questions yet</h3><p>Upload a Word or Excel file, paste questions, or add them one by one.</p></div></div>';
    };
    draw();
    $('#perq', el).addEventListener('input', drawInfo);
    $('#perq', el).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveDraw(); } });
    $('#perqsave', el).addEventListener('click', saveDraw);

    $('#qlist', el).addEventListener('input', e => {
      const card = e.target.closest('.q-card'); if (!card) return;
      const q = qs[Number(card.dataset.i)], f = e.target.dataset.f;
      if (f === 'stem') { q.stem = e.target.value; const pv = $('.stem-preview', card); if (pv) pv.innerHTML = /^\s*\|/m.test(q.stem) ? richText(q.stem) : ''; }
      if (f === 'opt') q.options[Number(e.target.dataset.k)] = e.target.value;
      if (f === 'marks') q.marks = Number(e.target.value) || 0;
      setDirty(true);
    });
    $('#qlist', el).addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const card = b.closest('.q-card'), i = Number(card.dataset.i), q = qs[i], k = Number(b.dataset.k);
      const act = b.dataset.act;
      if (act === 'ans') q.answer = q.answer === k ? '' : k;
      if (act === 'up' && i > 0) { qs.splice(i - 1, 0, qs.splice(i, 1)[0]); }
      if (act === 'down' && i < qs.length - 1) { qs.splice(i + 1, 0, qs.splice(i, 1)[0]); }
      if (act === 'del') qs.splice(i, 1);
      if (act === 'addopt') q.options.push('');
      if (act === 'delopt') { if (q.options.length <= 2) return toast('A question needs at least two options.', true); q.options.splice(k, 1); if (q.answer === k) q.answer = ''; else if (q.answer > k) q.answer--; }
      setDirty(true); draw();
      if (act === 'addopt') { const ins = $$('.q-card[data-i="' + i + '"] input[data-f=opt]', el); ins[ins.length - 1].focus(); }
    });
    $('#addq', el).addEventListener('click', () => { qs.push({ stem: '', options: ['', '', '', ''], answer: '', marks: 1 }); setDirty(true); draw(); const t = $$('.q-card textarea', el); t[t.length - 1].focus(); });
    $('#allmarks', el).addEventListener('click', async () => {
      const m = modal('<div class="modal-head"><h2>Set marks for all questions</h2></div><div class="field"><label class="f" for="mk">Marks per question</label><input id="mk" type="number" min="0" step="0.5" value="1"></div>' +
        '<p class="muted small">To make the whole quiz count for a fixed total (for example 20 marks), set "Quiz total score" in Settings instead; scores are scaled automatically.</p>' +
        '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="mko">Apply</button></div>');
      $('#mko', m.el).addEventListener('click', () => { const v = Number($('#mk', m.el).value) || 1; qs.forEach(q => (q.marks = v)); m.close(); setDirty(true); draw(); });
    });
    $('#clearall', el).addEventListener('click', async () => { if (!qs.length) return; if (await confirmBox('Remove all questions?', 'This clears the list on this page. Nothing changes until you click Save questions.', 'Remove all', true)) { qs = []; setDirty(true); draw(); } });
    $('#qtpl', el).addEventListener('click', () => downloadSheet('EEP_questions_template.xlsx', [{ name: 'Questions', widths: [60, 22, 22, 22, 22, 10, 8, 40], rows: [['Question', 'A', 'B', 'C', 'D', 'Answer', 'Marks', 'Explanation'],
      ['Hygiene grades A, B, C and D awarded to chop bars are measured on which scale?', 'Nominal', 'Ordinal', 'Interval', 'Ratio', 'B', 1, 'Ordered categories without equal intervals.']] }]));

    const addImported = (list, source) => {
      if (!list.length) return toast('No questions were found in that ' + source + '. Check the format guide below the buttons.', true);
      const withAns = list.filter(q => q.answer !== '').length;
      const m = modal('<div class="modal-head"><h2>' + plural(list.length, 'question') + ' found</h2></div><p>' + withAns + ' already have a correct answer marked; ' + (list.length - withAns) + ' will need you to select one.</p>' +
        '<div class="table-wrap" style="max-height:300px;overflow:auto"><table class="t"><tbody>' + list.slice(0, 40).map((q, i) => '<tr><td class="num">' + (i + 1) + '</td><td><div class="stem-inline">' + richText(q.stem) + '</div><span class="muted small">' + q.options.map((o, k) => (q.answer === k ? '<b>' + LETTERS[k] + '. ' + esc(o) + '</b>' : LETTERS[k] + '. ' + esc(o))).join(' &nbsp; ') + '</span></td></tr>').join('') + '</tbody></table></div>' +
        '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button>' + (qs.length ? '<button class="btn btn-ghost" id="rep">Replace the ' + qs.length + ' current questions</button>' : '') + '<button class="btn btn-primary" id="impadd">Add to quiz</button></div>', { wide: true });
      const go = replace => {
        const base = replace ? [] : qs, have = new Set(base.map(qKey)), add = [];
        list.forEach(q => { const k = qKey(q); if (have.has(k)) return; have.add(k); add.push({ stem: q.stem, options: q.options, answer: q.answer, marks: q.marks || 1, explanation: q.explanation || '' }); });
        qs = base.concat(add); m.close(); setDirty(true); draw();
        const skipped = list.length - add.length;
        toast(plural(add.length, 'question') + ' added' + (skipped ? '; ' + plural(skipped, 'duplicate') + ' skipped (already in the quiz or repeated in the file)' : '') + '. Check them, mark answers, then save.');
      };
      $('#impadd', m.el).addEventListener('click', () => go(false));
      if ($('#rep', m.el)) $('#rep', m.el).addEventListener('click', () => go(true));
    };
    $('#iw', el).addEventListener('click', async () => {
      const f = await pickFile('.docx'); if (!f) return;
      try { await need('mammoth'); const r = await P.parseDocx(await readFile(f)); addImported(r.questions, 'Word file'); } catch (e) { toast(e.message || 'Could not read that Word file. Save it as .docx and try again.', true); }
    });
    $('#ix', el).addEventListener('click', async () => {
      const f = await pickFile('.xlsx,.xls,.csv'); if (!f) return;
      try { await need('xlsx'); addImported(P.parseQuestionSheet(await readFile(f)).questions, 'Excel file'); } catch (e) { toast(e.message, true); }
    });
    $('#ip', el).addEventListener('click', () => {
      const m = modal('<div class="modal-head"><h2>Paste questions</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><textarea id="pq" style="min-height:300px" placeholder="1. Question text\nA. option\nB. option\nC. option\nD. option\nAnswer: B"></textarea>' +
        '<p class="muted small" id="pqn"></p><div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pqo">Read questions</button></div>', { wide: true });
      $('#pq', m.el).addEventListener('input', e => { const n = P.parseText(e.target.value).length; $('#pqn', m.el).textContent = n ? plural(n, 'question') + ' recognised so far.' : ''; });
      $('#pqo', m.el).addEventListener('click', () => { const list = P.parseText($('#pq', m.el).value); m.close(); addImported(list, 'text'); });
    });
    $('#save', el).addEventListener('click', async e => {
      const blank = qs.findIndex(q => !q.stem.trim() || q.options.filter(o => String(o).trim()).length < 2);
      if (blank >= 0) return toast('Question ' + (blank + 1) + ' needs text and at least two options.', true);
      const send = force => api('quiz.saveQuestions', { id: quiz.id, questions: qs, force });
      await busy(e.currentTarget, async () => {
        try { await send(false); }
        catch (err) {
          if (err.code !== 'HAS_ATTEMPTS') return toast(err.message, true);
          if (!(await confirmBox('Students have already taken this quiz', esc(err.message), 'Save anyway', true))) return;
          try { await send(true); await api('results.rescore', { id: quiz.id }); } catch (e2) { return toast(e2.message, true); }
        }
        setDirty(false); window.onbeforeunload = null;
        toast('Questions saved.'); route();
      });
    });
  }

  /* ---------- settings */
  function sw(name, on) { return '<label class="switch-i"><input type="checkbox" name="' + name + '"' + (on ? ' checked' : '') + '><span></span></label>'; }
  function trow(name, on, title, desc) { return '<div class="toggle-row"><div class="t-label"><b>' + title + '</b><span>' + desc + '</span></div>' + sw(name, on) + '</div>'; }

  function tabSettings(el, quiz, courses) {
    const s = quiz.settings;
    const nq = quiz.questions.length;
    const markSum = quiz.questions.reduce((t, q) => t + Number(q.marks || 1), 0);
    el.innerHTML = '<div id="sm"></div><form id="sf" class="panel">' +
      '<div class="set-group"><div><h3>Basics</h3><p>Title, course and instructions shown to students before they start.</p></div><div>' +
        '<div class="grid-2"><div class="field"><label class="f" for="st">Quiz title</label><input id="st" name="title" type="text" value="' + esc(quiz.title) + '"></div>' +
        '<div class="field"><label class="f" for="sc">Course</label><select id="sc" name="courseId">' + courses.map(c => '<option value="' + c.id + '"' + (c.id === quiz.courseId ? ' selected' : '') + '>' + esc(c.code + ' · ' + c.title) + '</option>').join('') + '</select></div></div>' +
        '<div class="grid-3"><div class="field"><label class="f" for="slv">Level</label><select id="slv" name="level">' + levelOpts(s.level, 'Not set') + '</select></div>' +
        '<div class="field"><label class="f" for="sse">Semester</label><select id="sse" name="semester">' + semOpts(s.semester, 'Not set') + '</select></div>' +
        '<div class="field"><label class="f" for="say">Academic year</label><input id="say" name="academicYear" type="text" value="' + esc(s.academicYear) + '" placeholder="' + esc(thisYear()) + '"></div></div>' +
        '<div class="field"><label class="f" for="sca">Type</label><select id="sca" name="category" style="max-width:360px">' + opts(Object.entries(CATS), s.category) + '</select></div>' +
        '<div class="field"><label class="f" for="si">Extra instructions <span class="hint">(added to the standard instructions; optional)</span></label><textarea id="si" name="instructions" placeholder="e.g. A basic calculator is allowed. Write your answers within the time.">' + esc(s.instructions) + '</textarea></div></div></div>' +
      '<div class="set-group"><div><h3>Timing</h3><p>The clock runs on the server, so closing the page does not stop it.</p></div><div>' +
        '<div class="grid-3"><div class="field"><label class="f" for="sd">Duration (minutes)</label><input id="sd" name="durationMin" type="number" min="1" max="600" value="' + s.durationMin + '"></div>' +
        '<div class="field"><label class="f" for="so">Opens at <span class="hint">(optional)</span></label><input id="so" name="openAt" type="datetime-local" value="' + toLocalInput(s.openAt) + '"></div>' +
        '<div class="field"><label class="f" for="sx">Closes at <span class="hint">(optional)</span></label><input id="sx" name="closeAt" type="datetime-local" value="' + toLocalInput(s.closeAt) + '"></div></div>' +
        '<div class="grid-2"><div class="field"><label class="f" for="sl">Latest start, minutes after opening <span class="hint">(0 = any time)</span></label><input id="sl" name="latestStartMin" type="number" min="0" value="' + s.latestStartMin + '"></div><div></div></div>' +
        trow('hardClose', s.hardClose, 'End every attempt at the closing time', 'A student who starts late gets only the time left before closing.') + '</div></div>' +
      '<div class="set-group"><div><h3>Scoring</h3><p>How marks are counted and reported.</p></div><div>' +
        '<div class="grid-3"><div class="field"><label class="f" for="ts">Quiz total score <span class="hint">(0 = sum of marks)</span></label><input id="ts" name="totalScore" type="number" min="0" step="0.5" value="' + s.totalScore + '"></div>' +
        '<div class="field"><label class="f" for="cv">Convert score to <span class="hint">(e.g. 100 for %, 30 for a 30% weight; 0 = off)</span></label><input id="cv" name="convertTo" type="number" min="0" step="0.5" value="' + s.convertTo + '"></div>' +
        '<div class="field"><label class="f" for="pm">Pass mark (%)</label><input id="pm" name="passMark" type="number" min="0" max="100" value="' + s.passMark + '"></div></div>' +
        '<div class="alert alert-info" id="scoreex"></div></div></div>' +
      '<div class="set-group"><div><h3>Question delivery</h3><p>What each student sees.</p></div><div>' +
        '<div class="grid-3"><div class="field"><label class="f" for="qp">Questions each student answers <span class="hint">(random from the ' + nq + ' in the bank; 0 = all)</span></label><input id="qp" name="questionsPerStudent" type="number" min="0" step="1" value="' + s.questionsPerStudent + '"></div>' +
        '<div class="field"><label class="f" for="ma">Attempts allowed</label><input id="ma" name="maxAttempts" type="number" min="1" max="10" value="' + s.maxAttempts + '"></div>' +
        '<div class="field"><label class="f" for="sr">After submitting, students see</label><select id="sr" name="showResult"><option value="none"' + (s.showResult === 'none' ? ' selected' : '') + '>Nothing (results released later)</option><option value="score"' + (s.showResult === 'score' ? ' selected' : '') + '>Their score</option><option value="review"' + (s.showResult === 'review' ? ' selected' : '') + '>Score and correct answers</option></select></div></div>' +
        '<div class="grid-2"><div class="field"><label class="f" for="slg">Students sign in with</label><select id="slg" name="studentLogin">' + opts([['password', 'Student ID and portal password (recommended)'], ['phone', 'Student ID and class-list phone number'], ['either', 'Either of the two']], s.studentLogin) + '</select></div>' +
        '<div class="field"><label class="f" for="prl">Release to the student portal</label><select id="prl" name="portalRelease">' + opts([['none', 'Not yet (keep results private)'], ['score', 'Score, and your note if you add one'], ['review', 'Score and the full answer review']], s.portalRelease) + '</select></div></div>' +
        trow('shuffleQuestions', s.shuffleQuestions, 'Shuffle question order', 'Each student gets the questions in a different order.') +
        trow('shuffleOptions', s.shuffleOptions, 'Shuffle answer options', 'A, B, C and D appear in a different order for each student.') +
        trow('oneQuestionPerPage', s.oneQuestionPerPage, 'Show one question per page', 'Off (default): all questions are on one scrolling page and students answer in any order. On: one question at a time with a Next button.') +
        '<div id="backrow">' + trow('allowBack', s.allowBack, 'Allow going back to earlier questions', 'Only with one question per page. Off: once a student clicks Next, the answer is final and there is no Previous button.') + '</div></div></div>' +
      '<div class="set-group"><div><h3>Waiting room</h3><p>For large classes. Starting many students at the same moment is what slows the server most.</p></div><div>' +
        '<div class="field"><label class="f" for="sl">Students writing at the same time <span class="hint">(0 = no limit; suggested 80 for a class over 100)</span></label><input id="sl" name="seatLimit" type="number" min="0" max="1000" step="1" value="' + (s.seatLimit || 0) + '"></div>' +
        '<p class="hint" style="margin:6px 0 0">When the seats are full, students wait in a queue that shows their place and an estimated start time, and start by themselves when someone finishes. Each student still gets the full exam time from their own start, and students already in the queue can start after the closing time.</p></div></div>' +
      '<div class="set-group"><div><h3>Student emails</h3><p>Sent from your Google account to every student on the class list who has an email address.</p></div><div>' +
        trow('notifyPublish', s.notifyPublish, 'Email students when you open this quiz', 'Each student gets the link, the exam code and the opening and closing times, once.') +
        trow('remindStudents', s.remindStudents, 'Remind students twice a day in the 48 hours before it opens', 'At 8 AM and 6 PM Ghana time, up to four reminders. Needs an opening time above. Not sent for assignments.') + '</div></div>' +
      '<div class="set-group"><div><h3>Security and monitoring</h3><p>Every event is recorded against the attempt for you to review.</p></div><div>' +
        trow('camera', s.camera, 'Camera required (recommended)', 'Students cannot start without a working camera and cannot turn it off: turning it off counts as a violation and hides the exam until it is back on. A photo is taken at intervals and saved to your Google Drive.') +
        '<div class="grid-2"><div class="field" style="margin-top:8px"><label class="f" for="ci">Seconds between photos</label><input id="ci" name="cameraIntervalSec" type="number" min="30" max="1800" value="' + s.cameraIntervalSec + '"></div>' +
        '<div class="field" style="margin-top:8px"><label class="f" for="ac">Exam access code <span class="hint">(optional; announce it in the room)</span></label><input id="ac" name="accessCode" type="text" value="' + esc(s.accessCode) + '" autocomplete="off"></div></div>' +
        trow('requireFullscreen', s.requireFullscreen, 'Require fullscreen', 'The exam opens fullscreen; leaving it is recorded as a violation.') +
        trow('blockCopy', s.blockCopy, 'Block copy, paste, right-click and printing', 'Attempts are blocked and recorded.') +
        trow('watermark', s.watermark, 'Watermark the screen with the student\'s name and ID', 'Discourages photographing and sharing questions.') +
        '<p class="hint" style="margin:6px 0 0">Students always see a warning after every violation, with the number they have left, and a counter stays in the top bar.</p>' +
        '<div class="field" style="margin-top:10px"><label class="f" for="mv">Submit automatically after this many violations <span class="hint">(0 = only flag them)</span></label><input id="mv" name="maxViolations" type="number" min="0" max="50" value="' + s.maxViolations + '" style="max-width:160px"></div>' +
        '<div class="field"><label class="f" for="ll">Submit automatically when a student stays away from the exam longer than <span class="hint">(seconds; 0 = off; 10 to 600)</span></label><input id="ll" name="leaveLimitSec" type="number" min="0" max="600" step="5" value="' + s.leaveLimitSec + '" style="max-width:160px"><p class="hint" style="margin:4px 0 0">30 to 60 seconds suits a closed-book exam. An incoming phone call counts as leaving, so students are told to turn on Do Not Disturb.</p></div>' +
        trow('pauseOnDisconnect', s.pauseOnDisconnect, 'Pause the clock when a student loses connection or their phone switches off', 'The questions are hidden while they are offline, and they continue from where they stopped. Leaving the exam page never pauses the clock.') +
        '<div class="field" style="margin-top:8px"><label class="f" for="mp">Most clock time a student can get back this way, in total <span class="hint">(minutes, 1 to 60)</span></label><input id="mp" name="maxPauseMin" type="number" min="1" max="60" value="' + s.maxPauseMin + '" style="max-width:160px"></div>' +
        '<p class="muted small">Violations: leaving the exam tab or window, exiting fullscreen, copy or paste attempts, right-click, developer-tool and print shortcuts. A second phone or a helper out of camera view cannot be detected by any browser.</p></div></div>' +
      '<div class="savebar"><span class="note">Changes apply to students who start after you save.</span><button class="btn btn-primary" type="submit">Save settings</button></div></form>';
    const f = $('#sf', el);
    const ex = () => {
      const ts = Number(f.totalScore.value) || 0, cv = Number(f.convertTo.value) || 0;
      const qps = Number(f.questionsPerStudent.value) || nq;
      const total = ts || num(markSum / (nq || 1) * Math.min(qps, nq), 0);
      $('#scoreex', el).innerHTML = nq ? 'Example: a student who gets 80% of the marks scores <b>' + num(total * 0.8, 0) + ' out of ' + total + '</b>' + (cv ? ', reported as <b>' + num(cv * 0.8, 0) + ' out of ' + cv + '</b>' : '') + '. The Excel download shows the ' + (cv ? 'converted score' : 'score') + ' as "Quiz Score".' : 'Add questions to see a scoring example.';
    };
    ['totalScore', 'convertTo', 'questionsPerStudent'].forEach(n => f[n].addEventListener('input', ex)); ex();
    const backSync = () => { const on = f.oneQuestionPerPage.checked; f.allowBack.disabled = !on; $('#backrow', el).style.opacity = on ? '' : '.5'; };
    f.oneQuestionPerPage.addEventListener('change', backSync); backSync();
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(f);
      const settings = {};
      ['instructions', 'accessCode', 'showResult', 'level', 'semester', 'academicYear', 'category', 'studentLogin', 'portalRelease'].forEach(k => (settings[k] = d[k] || ''));
      ['durationMin', 'latestStartMin', 'totalScore', 'convertTo', 'passMark', 'questionsPerStudent', 'maxAttempts', 'cameraIntervalSec', 'maxViolations', 'leaveLimitSec', 'maxPauseMin', 'seatLimit'].forEach(k => (settings[k] = Number(d[k]) || 0));
      ['hardClose', 'shuffleQuestions', 'shuffleOptions', 'oneQuestionPerPage', 'allowBack', 'camera', 'requireFullscreen', 'blockCopy', 'watermark', 'notifyPublish', 'remindStudents', 'pauseOnDisconnect'].forEach(k => (settings[k] = !!f[k].checked));
      settings.warnOnViolation = true;
      settings.openAt = fromLocalInput(d.openAt); settings.closeAt = fromLocalInput(d.closeAt);
      if (settings.openAt && settings.closeAt && settings.closeAt <= settings.openAt) return errBox($('#sm', el), 'The closing time must be after the opening time.');
      if (Math.round(settings.questionsPerStudent) !== settings.questionsPerStudent) return errBox($('#sm', el), 'Questions each student answers must be a whole number.');
      await busy($('button[type=submit]', f), async () => {
        try { await api('quiz.saveSettings', { id: quiz.id, title: d.title, courseId: d.courseId, settings }); errBox($('#sm', el), ''); quiz.settings.questionsPerStudent = settings.questionsPerStudent;
          toast(settings.questionsPerStudent && settings.questionsPerStudent < nq ? 'Settings saved. Each student gets ' + settings.questionsPerStudent + ' random questions out of ' + nq + '.' : 'Settings saved.'); }
        catch (err) { errBox($('#sm', el), err.message); window.scrollTo(0, 0); }
      });
    });
  }

  /* ---------- open and share */
  function tabShare(el, quiz) {
    const link = examLink(quiz.code);
    const missing = quiz.questions.filter(q => q.answer === '' || q.answer === null).length;
    const s = quiz.settings;
    const msg = 'Dear students,\n\nYour ' + quiz.courseCode + ' quiz "' + quiz.title + '" will be taken on the Electronic Examination Portal.\n\nLink: ' + link + '\nExam code: ' + quiz.code +
      '\nTime allowed: ' + s.durationMin + ' minutes' + (s.openAt ? '\nOpens: ' + fmtDate(Date.parse(s.openAt)) : '') + (s.closeAt ? '\nCloses: ' + fmtDate(Date.parse(s.closeAt)) : '') +
      (s.studentLogin === 'phone' ? '\n\nSign in with your Student ID and the phone number on the class list.' : '\n\nSign in with your Student ID and your student portal password. Not registered yet? Register first at ' + location.href.split('#')[0] + '#/student/register') + (s.camera ? ' Your camera will take photos during the exam, so sit in good light facing the screen.' : '') +
      ' Use a charged device with stable internet. Do not leave the exam page once you start.\n';
    el.innerHTML = '<div class="panel"><div class="panel-head"><h2>Who can take this quiz</h2></div><div class="status-pick">' +
      '<button data-st="draft" class="' + (quiz.status === 'draft' ? 'on' : '') + '"><b>Draft</b><span>Students cannot start. Edit freely.</span></button>' +
      '<button data-st="open" class="' + (quiz.status === 'open' ? 'on' : '') + '"><b>Open</b><span>Students on the class list can start' + (s.openAt || s.closeAt ? ' within the scheduled times' : '') + '.</span></button>' +
      '<button data-st="closed" class="' + (quiz.status === 'closed' ? 'on' : '') + '"><b>Closed</b><span>No new starts. Students writing now can finish their time.</span></button></div>' +
      (missing ? '<div class="alert alert-info" style="margin-top:14px">' + plural(missing, 'question') + ' still need a correct answer before you can open this quiz.</div>' : '') + '</div>' +
      alertsPanel(quiz) +
      '<div class="panel"><div class="panel-head"><h2>Exam link</h2></div><div class="linkbox"><input type="text" readonly value="' + esc(link) + '" id="lk"><button class="btn btn-primary" id="cp">Copy link</button><a class="btn btn-ghost" href="' + esc(link) + '" target="_blank" rel="noopener">Preview</a></div>' +
      '<p style="margin-top:14px">Exam code: <span class="code-big">' + esc(quiz.code) + '</span></p><p class="muted small">Preview opens the student page. Do not start the exam with a real student\'s details: it would use up their attempt.</p></div>' +
      '<div class="panel"><div class="panel-head"><h2>Message to students</h2><button class="btn btn-ghost btn-sm" id="cpm">Copy message</button></div><textarea id="msgt" style="min-height:220px">' + esc(msg) + '</textarea></div>';
    $$('[data-st]', el).forEach(b => b.addEventListener('click', async () => {
      if (b.dataset.st === quiz.status) return;
      try {
        const r = await api('quiz.setStatus', { id: quiz.id, status: b.dataset.st, portal: location.href.split('#')[0] });
        const m = r.mail;
        let t = 'Quiz is now ' + b.dataset.st + '.';
        if (m && !m.busy) t += ' ' + (m.emailed ? plural(m.emailed, 'student') + ' emailed the link.' : '') + (m.waiting ? ' ' + m.waiting + ' more ' + (m.limitReached ? 'wait for tomorrow: Gmail\'s daily sending limit was reached.' : 'go out within 10 minutes.') : '') + (m.noEmail ? ' ' + plural(m.noEmail, 'student has', 'students have') + ' no email address.' : '');
        else if (m && m.busy) t += ' The emails go out within 10 minutes.';
        toast(t); route();
      } catch (e) { toast(e.message, true); }
    }));
    const copy = (text, label) => { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(label + ' copied.')).catch(() => toast('Select the text and copy it with Ctrl+C.', true)); };
    $('#cp', el).addEventListener('click', () => copy(link, 'Link'));
    $('#cpm', el).addEventListener('click', () => copy($('#msgt', el).value, 'Message'));
  }

  /** What students are told by email about this quiz: the publish email and the reminders. */
  function alertsPanel(quiz) {
    const s = quiz.settings, a = quiz.alerts;
    if (!a) return '';
    const lines = [];
    const nobody = a.students - a.withEmail;
    if (!s.notifyPublish) lines.push('Publish email is off. Turn it on under Settings and rules.');
    else if (quiz.status !== 'open') lines.push('When you open this quiz, the ' + plural(a.withEmail, 'student') + ' with an email address get the link and the exam code by email.');
    else lines.push('Publish email sent to <b>' + a.published + ' of ' + a.withEmail + '</b> students with an email address.' + (a.published < a.withEmail ? ' The rest go out within 10 minutes, or tomorrow if Gmail\'s daily limit is reached.' : ''));
    if (s.category === 'assignment') lines.push('Reminders are not sent for assignments.');
    else if (!s.remindStudents) lines.push('Reminders are off.');
    else if (!s.openAt) lines.push('Reminders need an opening time. Set one under Settings and rules, and students get up to four reminders (8 AM and 6 PM, Ghana time) in the 48 hours before it opens.');
    else {
      lines.push('Reminders: 8 AM and 6 PM, Ghana time, in the 48 hours before it opens on ' + esc(fmtDate(Date.parse(s.openAt))) + '.' +
        (a.remindersSent ? ' Sent so far: ' + plural(a.remindersSent, 'email') + ' in ' + plural(a.reminderRounds, 'round') + '.' : '') +
        (quiz.status === 'open' ? (a.nextReminder ? ' Next: <b>' + esc(fmtDate(a.nextReminder)) + '</b>.' : (Date.parse(s.openAt) > Date.now() ? '' : ' It has opened, so no more reminders.')) : ' They start once the quiz is open.'));
    }
    if (nobody > 0) lines.push('<span class="danger-text">' + plural(nobody, 'student has', 'students have') + ' no email address</span> and will not be told. Ask them to add one under My details in the student portal.');
    return '<div class="panel alerts-panel"><div class="panel-head"><h2>Emails to students</h2></div>' + lines.map(l => '<p>' + l + '</p>').join('') +
      '<p class="muted small">A personal Gmail account can send about 100 emails a day across the whole portal. Publish emails go first; reminders use what is left.</p></div>';
  }

  const awayText = ms => { const s = Math.round((ms || 0) / 1000); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm' + (s % 60 ? ' ' + (s % 60) + 's' : ''); };

  /* ---------- results */
  const statusLabel = { submitted: 'Submitted', timed_out: 'Time ran out', auto_submitted: 'Auto-submitted', in_progress: 'Writing', absent: 'Absent' };
  let resultsTimer = null;
  /* Releasing results: one dialog for quizzes and gradebooks. "Email students" sends each student with a result a short
     note (no scores) to check their dashboard; each student is emailed once, and what the daily limit holds back can be sent later. */
  const REL_OPTS = { quiz: [['score', 'Scores only'], ['review', 'Scores and the question review (answers and explanations)']],
                     gradebook: [['total', 'Total, grade and your note'], ['full', 'Full breakdown: every score, total, grade and note']] };
  const REL_NAMES = { score: 'scores only', review: 'scores and question review', total: 'total, grade and note', full: 'full breakdown' };
  function noticeText(n) {
    if (!n || !n.eligible) return '';
    if (!n.withEmail) return 'None of the ' + plural(n.eligible, 'student') + ' with a result has an email address on file.';
    return 'Emailed ' + n.sent + ' of ' + n.withEmail + ' students with an email address' + (n.eligible > n.withEmail ? ' (' + (n.eligible - n.withEmail) + ' have none)' : '') + '.';
  }
  function mailToast(r, released) {
    const m = r.mail;
    let t = released ? 'Results released to students.' : '';
    if (m) t += ' ' + (m.emailed ? plural(m.emailed, 'student') + ' emailed.' : 'No new emails to send.') + (m.notYet ? ' ' + m.notYet + ' not yet: Gmail\'s daily sending limit was reached. Press "Email the rest" tomorrow.' : '') + (m.failed ? ' ' + m.failed + ' could not be sent.' : '');
    toast(t.trim(), !!(m && (m.notYet || m.failed)));
  }
  function releaseDialog(kind, id, current, notice, onDone) {
    const pick = current && current !== 'none' ? current : REL_OPTS[kind][0][0];
    const canMail = notice && notice.withEmail > 0;
    const m = modal('<div class="modal-head"><h2>Release results to students</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
      '<p>Choose what students see in their portal:</p>' + REL_OPTS[kind].map(o => '<label class="check"><input type="radio" name="rel" value="' + o[0] + '"' + (o[0] === pick ? ' checked' : '') + '> ' + esc(o[1]) + '</label>').join('') +
      '<div class="rel-mail"><label class="check"><input type="checkbox" id="rnotify"' + (canMail || !(notice && notice.eligible) ? ' checked' : ' disabled') + '> Email students to check their dashboard</label>' +
      '<p class="muted small">' + (notice && notice.eligible ? (canMail ? notice.withEmail + ' of ' + plural(notice.eligible, 'student') + ' with a result have an email address' + (notice.sent ? '; ' + notice.sent + ' already emailed and will not be emailed again' : '') + '. ' : 'None of the students with a result has an email address on file. ') : 'Each student with a result and an email address on file gets one short note. ') +
        'The email says the results are ready and links to the student portal. It never shows scores.</p></div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="cf-ok">Release</button></div>', { onClose: () => onDone && onDone(null) });
    let done = false;
    $('#cf-ok', m.el).addEventListener('click', e => busy(e.currentTarget, async () => {
      try {
        const r = await api('results.release', { kind, id, release: $('input[name=rel]:checked', m.el).value, notify: !!($('#rnotify', m.el) && $('#rnotify', m.el).checked), portal: location.href.split('#')[0] });
        done = true; mailToast(r, true); const cb = onDone; onDone = null; m.close(); cb && cb(r);
      } catch (err) { toast(err.message, true); }
    }));
    return m;
  }
  async function emailRest(kind, id, after) {
    try { const r = await api('results.notify', { kind, id, portal: location.href.split('#')[0] }); mailToast(r, false); after && after(r); } catch (e) { toast(e.message, true); }
  }

  async function tabResults(el, quiz) {
    el.innerHTML = loading;
    let data;
    try { data = await api('results.get', { id: quiz.id }); } catch (e) { el.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const Q = data.quiz, rows = data.rows;
    const done = rows.filter(r => r.status !== 'absent' && r.status !== 'in_progress');
    const scoreOf = r => (Q.convertTo > 0 ? r.converted : r.score);
    const outOf = Q.convertTo > 0 ? Q.convertTo : Q.totalScore;
    const avg = done.length ? done.reduce((t, r) => t + (scoreOf(r) || 0), 0) / done.length : 0;
    const best = done.length ? Math.max.apply(null, done.map(r => scoreOf(r) || 0)) : 0;
    const passed = done.filter(r => (r.percent || 0) >= Q.passMark).length;
    const flagged = rows.filter(r => r.violations > 0).length;
    const shared = rows.filter(r => r.sameDevice && r.sameDevice.length);
    el.innerHTML = '<div class="stats"><div class="stat"><b>' + done.length + ' / ' + rows.length + '</b><span>submitted</span></div><div class="stat"><b>' + rows.filter(r => r.status === 'in_progress').length + '</b><span>writing now</span></div>' +
      '<div class="stat"><b>' + num(avg, 0) + '</b><span>average, out of ' + outOf + '</span></div><div class="stat"><b>' + num(best, 0) + '</b><span>highest</span></div>' +
      '<div class="stat"><b>' + (done.length ? Math.round(passed / done.length * 100) : 0) + '%</b><span>passed (' + Q.passMark + '% pass mark)</span></div><div class="stat"><b>' + flagged + '</b><span>with violations</span></div></div>' +
      (Q.readOnly ? '' : '<div class="release-bar" id="qrel"></div>') +
      (shared.length ? '<div class="alert alert-err"><b>' + plural(shared.length, 'student') + ' sat this quiz on a device another student also used.</b> It can mean one person wrote for others, or students shared a lab computer between sessions. Check the photos and start times before deciding. Look for the "same device" mark below.</div>' : '') +
      '<div class="toolbar"><input type="search" class="grow" id="rq" placeholder="Search by name or Student ID"><select id="rf" style="max-width:220px"><option value="">Everyone</option><option value="done">Submitted</option><option value="in_progress">Writing now</option><option value="absent">Absent</option><option value="flag">With violations or flags</option></select>' +
      '<button class="btn btn-ghost" id="rr">Refresh</button>' + (Q.readOnly ? '' : '<button class="btn btn-ghost" id="rs">Re-score</button>') + '<button class="btn btn-primary" id="rx">Download Excel</button></div>' +
      (Q.readOnly ? '' : '<p class="muted small" style="margin:-4px 0 10px">Open <i>Details</i> to add a note for a student; students see notes once results are released.</p>') +
      '<div class="table-wrap"><table class="t" id="rt"><thead><tr><th>Student ID</th><th>Full name</th><th>Status</th><th class="num">Score / ' + outOf + '</th><th class="num">%</th><th class="num">Answered</th><th class="num">Violations</th><th>Photos</th><th></th></tr></thead><tbody>' +
      rows.map(r => '<tr data-st="' + r.status + '" data-flag="' + (r.violations > 0 || (r.sameDevice && r.sameDevice.length) ? 1 : 0) + '" data-text="' + esc((r.studentId + ' ' + r.fullName).toLowerCase()) + '"><td><b>' + esc(r.studentId) + '</b></td><td>' + esc(r.fullName) + '</td>' +
        '<td><span class="chip chip-' + r.status + '">' + (statusLabel[r.status] || r.status) + '</span></td>' +
        '<td class="num">' + (scoreOf(r) == null ? '' : num(scoreOf(r), 0)) + '</td><td class="num">' + (r.percent == null ? '' : num(r.percent, 0)) + '</td>' +
        '<td class="num">' + (r.status === 'absent' ? '' : (r.answered + ' / ' + r.totalQuestions)) + '</td>' +
        '<td class="num">' + (r.violations ? '<span class="chip chip-flag">' + r.violations + '</span>' : (r.status === 'absent' ? '' : '0')) + (r.flags && r.flags.camera_off ? ' <span class="small muted" title="Camera off or refused">cam off</span>' : '') +
          (r.flags && r.flags.awayMs >= 5000 ? ' <span class="small muted" title="Total time away from the exam page">away ' + awayText(r.flags.awayMs) + '</span>' : '') +
          (r.flags && r.flags.pauses ? ' <span class="small muted" title="Clock paused for lost connection: ' + r.flags.pauses + ' time(s)">paused ' + awayText(r.flags.pausedMs) + '</span>' : '') +
          (r.sameDevice && r.sameDevice.length ? ' <span class="chip chip-flag" title="Same browser on the same device as ' + esc(r.sameDevice.join(', ')) + '">same device as ' + esc(r.sameDevice.slice(0, 2).join(', ')) + (r.sameDevice.length > 2 ? ' +' + (r.sameDevice.length - 2) : '') + '</span>' : '') + '</td>' +
        '<td>' + (r.photosUrl ? '<a href="' + esc(r.photosUrl) + '" target="_blank" rel="noopener">Open</a>' : '') + '</td>' +
        '<td>' + (r.attemptId ? '<button class="btn btn-ghost btn-sm" data-att="' + r.attemptId + '">Details' + (r.note ? ' <span class="note-dot" title="Has a note">&#9998;</span>' : '') + '</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>';
    const drawRel = () => {
      const bar = $('#qrel', el); if (!bar) return;
      const on = Q.release && Q.release !== 'none', n = Q.notice || {};
      bar.innerHTML = '<div class="rel-state"><b>' + (on ? 'Released to students: ' + esc(REL_NAMES[Q.release] || Q.release) : 'Not released: students see nothing in their portal') + '</b>' +
        (on && n.eligible ? '<span class="small muted">' + esc(noticeText(n)) + '</span>' : '') + '</div><div class="row-actions">' +
        (on ? (n.waiting ? '<button class="btn btn-ghost btn-sm" id="qmail">Email the rest (' + n.waiting + ')</button>' : '') + '<button class="btn btn-ghost btn-sm" id="qchg">Change</button><button class="btn btn-ghost btn-sm danger-text" id="qwd">Withdraw</button>'
            : '<button class="btn btn-primary" id="qrelbtn">Release results</button>') + '</div>';
      const after = r => { if (!r) return; if (r.release) { Q.release = r.release; quiz.settings.portalRelease = r.release; } if (r.notice) Q.notice = r.notice; drawRel(); };
      if ($('#qrelbtn', bar)) $('#qrelbtn', bar).onclick = () => releaseDialog('quiz', quiz.id, Q.release, Q.notice, after);
      if ($('#qchg', bar)) $('#qchg', bar).onclick = () => releaseDialog('quiz', quiz.id, Q.release, Q.notice, after);
      if ($('#qmail', bar)) $('#qmail', bar).onclick = e => busy(e.currentTarget, () => emailRest('quiz', quiz.id, after));
      if ($('#qwd', bar)) $('#qwd', bar).onclick = async () => {
        if (!(await confirmBox('Withdraw the results?', 'Students will no longer see this quiz\'s results in their portal. No email is sent.', 'Withdraw', true))) return;
        try { after(await api('results.release', { kind: 'quiz', id: quiz.id, release: 'none' })); toast('Results withdrawn.'); } catch (err) { toast(err.message, true); }
      };
    };
    drawRel();
    const filt = () => {
      const v = $('#rq', el).value.toLowerCase().trim(), f = $('#rf', el).value;
      $$('#rt tbody tr', el).forEach(tr => {
        const st = tr.dataset.st;
        const okF = !f || (f === 'done' ? (st !== 'absent' && st !== 'in_progress') : f === 'flag' ? tr.dataset.flag === '1' : st === f);
        tr.style.display = okF && (!v || tr.dataset.text.includes(v)) ? '' : 'none';
      });
    };
    $('#rq', el).addEventListener('input', filt); $('#rf', el).addEventListener('change', filt);
    $('#rr', el).addEventListener('click', () => tabResults(el, quiz));
    if ($('#rs', el)) $('#rs', el).addEventListener('click', async e => { await busy(e.currentTarget, async () => { try { const r = await api('results.rescore', { id: quiz.id }); toast(plural(r.rescored, 'attempt') + ' re-scored.'); tabResults(el, quiz); } catch (err) { toast(err.message, true); } }); });
    $('#rx', el).addEventListener('click', () => exportResults(Q, rows));
    $$('[data-att]', el).forEach(b => b.addEventListener('click', () => attemptDialog(b.dataset.att, () => tabResults(el, quiz), Q.readOnly)));
    clearTimeout(resultsTimer);
    if (Q.status === 'open') resultsTimer = setTimeout(() => { if (location.hash.indexOf('/results') > 0 && !$('.modal-bg')) tabResults(el, quiz); }, 30000);
  }

  function exportResults(Q, rows) {
    const conv = Q.convertTo > 0;
    const outOf = conv ? Q.convertTo : Q.totalScore;
    const scoreOf = r => (r.status === 'absent' ? 'Absent' : (r.status === 'in_progress' ? 'Not submitted' : num(conv ? r.converted : r.score, 0)));
    const main = [['Student ID', 'Student Full Name', 'Quiz Score']].concat(rows.map(r => [r.studentId, r.fullName.replace(' (removed from class list)', ''), scoreOf(r)]));
    const det = [['Student ID', 'Student Full Name', 'Status', 'Marks obtained', 'Marks possible', 'Score (out of ' + Q.totalScore + ')', conv ? 'Converted (out of ' + Q.convertTo + ')' : 'Converted', 'Percent', 'Pass/Fail', 'Answered', 'Violations', 'Tab/window left', 'Fullscreen exits', 'Copy/paste attempts', 'Camera off', 'Time away (s)', 'Clock paused (s)', 'Same device as', 'Started', 'Submitted', 'Photos folder']]
      .concat(rows.map(r => [r.studentId, r.fullName, statusLabel[r.status] || r.status, r.raw == null ? '' : r.raw, r.maxRaw || '', r.score == null ? '' : r.score, conv ? (r.converted == null ? '' : r.converted) : '',
        r.percent == null ? '' : r.percent, r.percent == null ? '' : (r.percent >= Q.passMark ? 'Pass' : 'Fail'), r.status === 'absent' ? '' : r.answered + '/' + r.totalQuestions, r.violations || 0,
        r.flags ? (r.flags.tab_hidden || 0) + (r.flags.window_blur || 0) : '', r.flags ? r.flags.fullscreen_exit || 0 : '', r.flags ? (r.flags.copy || 0) + (r.flags.paste || 0) : '', r.flags ? r.flags.camera_off || 0 : '', r.flags ? Math.round((r.flags.awayMs || 0) / 1000) : '', r.flags ? Math.round((r.flags.pausedMs || 0) / 1000) : '', (r.sameDevice || []).join(', '),
        r.startedAt ? fmtDate(r.startedAt) : '', r.submittedAt ? fmtDate(r.submittedAt) : '', r.photosUrl || '']));
    downloadSheet(safeName(Q.courseCode + '_' + Q.title) + '_results.xlsx', [
      { name: 'Results', widths: [18, 36, 14], rows: main.concat([[], ['Quiz Score is out of ' + outOf + (conv ? ' (converted from ' + Q.totalScore + ')' : '') + '.']]) },
      { name: 'Details', widths: [16, 32, 16, 10, 10, 12, 14, 9, 9, 10, 10, 10, 10, 10, 10, 12, 12, 18, 18, 18, 46], rows: det }]);
  }

  async function attemptDialog(attemptId, refresh, readOnly) {
    const m = modal(loading, { wide: true });
    let a;
    try { a = (await api('results.attempt', { attemptId })).attempt; } catch (e) { $('.modal', m.el).innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div><div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>'; return; }
    const evName = { started: 'Started', resumed: 'Signed in again', tab_hidden: 'Left the exam tab', window_blur: 'Left the exam window', fullscreen_exit: 'Exited fullscreen', copy: 'Tried to copy', paste: 'Tried to paste',
      context_menu: 'Right-click', devtools_key: 'Developer tools shortcut', print_key: 'Print or screenshot key', camera_on: 'Camera on', camera_off: 'Camera turned off', camera_denied: 'Camera refused or unavailable',
      submitted: 'Submitted', timed_out: 'Time ran out', auto_submitted: 'Submitted automatically', no_fullscreen: 'Device cannot go fullscreen',
      paused: 'Clock paused (connection lost)', no_contact: 'No contact', back: 'Came back to the exam' };
    $('.modal', m.el).innerHTML = '<div class="modal-head"><div><h2>' + esc(a.fullName) + '</h2><p class="muted">' + esc(a.studentId) + ' · ' + esc(statusLabel[a.status] || a.status) + ' · score ' + esc(a.score) + (a.percent !== '' ? ' (' + esc(a.percent) + '%)' : '') + '</p></div><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
      '<div class="row-actions" style="margin-bottom:14px">' + (a.photosUrl ? '<a class="btn btn-ghost btn-sm" href="' + esc(a.photosUrl) + '" target="_blank" rel="noopener">Open photos in Drive</a>' : '<span class="muted small">No photos were received.</span>') +
      (readOnly ? '' : '<button class="btn btn-ghost btn-sm" id="ext">Give extra time</button><button class="btn btn-ghost btn-sm" id="rst">Allow a fresh attempt</button>') + '</div>' +
      (readOnly ? (a.note ? '<div class="alert alert-info"><b>Lecturer\'s note:</b> ' + esc(a.note) + '</div>' : '')
        : '<div class="field"><label class="f" for="anote">Note for this student <span class="hint">(shown in their portal once results are released)</span></label><textarea id="anote" maxlength="500" style="min-height:70px">' + esc(a.note || '') + '</textarea>' +
          '<div class="row-actions" style="margin-top:6px"><button class="btn btn-ghost btn-sm" id="anotesave">Save note</button></div></div>') +
      '<div class="grid-2"><div><h3>Activity</h3><div class="table-wrap" style="max-height:340px;overflow:auto"><table class="t"><tbody>' +
      a.events.map(e => '<tr><td class="small muted" style="white-space:nowrap">' + new Date(e.t).toLocaleTimeString('en-GB') + '</td><td>' + esc(evName[e.type] || e.type) + (e.d ? '<br><span class="small muted">' + esc(e.d) + '</span>' : '') + '</td></tr>').join('') +
      '</tbody></table></div><p class="small muted" style="margin-top:8px">Device: ' + esc(a.device || 'unknown') + '</p></div>' +
      '<div><h3>Answers</h3><div class="table-wrap" style="max-height:380px;overflow:auto"><table class="t"><tbody>' +
      a.items.map(it => '<tr><td class="num">' + it.n + '</td><td><div class="stem-inline">' + richText(it.stem) + '</div><span class="small">' + (it.chosen == null ? '<span class="muted">Not answered</span>' : (it.chosen === it.correct ? '<span style="color:var(--green)">Correct: ' : '<span style="color:var(--red)">Chose ' + LETTERS[it.chosen] + ': ') + esc((it.options || [])[it.chosen]) + '</span>') +
        (it.chosen !== it.correct && it.correct != null ? '<br><span class="muted">Answer: ' + LETTERS[it.correct] + '. ' + esc((it.options || [])[it.correct]) + '</span>' : '') + '</span></td></tr>').join('') + '</tbody></table></div></div></div>';
    if ($('#anotesave', m.el)) $('#anotesave', m.el).addEventListener('click', async e => {
      await busy(e.currentTarget, async () => { try { await api('results.note', { attemptId, note: $('#anote', m.el).value }); toast('Note saved.'); refresh(); } catch (err) { toast(err.message, true); } });
    });
    if (readOnly) return;
    $('#ext', m.el).addEventListener('click', async () => {
      const v = prompt('How many extra minutes? If the attempt has ended, it reopens for this many minutes.', '5');
      if (!v) return;
      try { const r = await api('results.extend', { attemptId, minutes: Number(v) }); toast(r.message); m.close(); refresh(); } catch (e) { toast(e.message, true); }
    });
    $('#rst', m.el).addEventListener('click', async () => {
      if (!(await confirmBox('Allow a fresh attempt?', 'This removes ' + esc(a.fullName) + '\'s current attempt and score so they can start again. Photos already taken stay in Drive.', 'Remove attempt', true))) return;
      try { const r = await api('results.resetAttempt', { attemptId }); toast(r.message); m.close(); refresh(); } catch (e) { toast(e.message, true); }
    });
  }

  /* ------------------------------------------------------------------ lecturers and roles */
  async function viewAdmin() {
    if (!can('lecturers.approve') && !can('staff.manage')) { location.hash = '#/dashboard'; return; }
    const main = shell('admin', loading), mng = can('staff.manage');
    let data;
    try { data = await api('admin.lecturers'); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const list = data.lecturers, roles = data.roles || {};
    const sup = state.me.role === 'superadmin';
    const pending = list.filter(l => l.status === 'pending');
    const editable = l => l.id !== state.me.id && l.role !== 'superadmin' && (sup || l.role !== 'admin');
    const roleChoices = l => [['lecturer', roles.lecturer || 'Lecturer'], ['examsofficer', roles.examsofficer || 'Examinations officer']].concat(sup || l.role === 'admin' ? [['admin', roles.admin || 'Administrator']] : []);
    main.innerHTML = '<div class="page-head"><div><h1>Staff and roles</h1><p>' + (mng ? 'Add staff here: they get an email with their username (their email address) and a temporary password, and choose their own password at first sign-in. ' : '') + (pending.length ? plural(pending.length, 'account') + ' waiting for approval.' : '') +
      (sup ? ' What each role can do is set under <a href="#/settings">Portal settings</a>.' : '') + '</p></div>' + (mng ? '<button class="btn btn-primary" id="addstaff">Add staff member</button>' : '') + '</div>' +
      '<div class="toolbar"><input type="search" class="grow" id="lq" placeholder="Search by name, username or email"></div>' +
      '<div class="table-wrap"><table class="t" id="lt"><thead><tr><th>Name</th><th>Username and email</th><th>Institution</th><th>Role</th><th>Status</th><th>Last log in</th><th></th></tr></thead><tbody>' +
      list.sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1) || a.fullName.localeCompare(b.fullName)).map(l => '<tr data-text="' + esc((l.fullName + ' ' + l.username + ' ' + l.email).toLowerCase()) + '"><td><b>' + esc((l.title ? l.title + ' ' : '') + l.fullName) + '</b></td>' +
        '<td>' + esc(l.username) + (l.username !== l.email ? '<br><span class="small muted">' + esc(l.email) + '</span>' : '') + (l.phone ? '<br><span class="small muted">' + esc(l.phone) + '</span>' : '') +
          (l.mustChange ? '<br><span class="chip chip-pending" title="Has not chosen their own password yet">' + (l.tempExpires && l.tempExpires < Date.now() ? 'temporary password expired' : 'temporary password') + '</span>' : '') + '</td><td>' + esc(l.institution) + '<br><span class="small muted">' + esc(l.department) + '</span></td>' +
        '<td>' + (editable(l) ? '<select data-role="' + l.id + '" aria-label="Role for ' + esc(l.fullName) + '" style="min-width:170px">' + opts(roleChoices(l), l.role) + '</select>' : '<span class="small">' + esc(roles[l.role] || l.role) + '</span>') + '</td>' +
        '<td><span class="chip chip-' + l.status + '">' + l.status + '</span></td><td class="small">' + (l.lastLogin ? fmtDate(l.lastLogin) : '<span class="muted">Never</span>') + '</td><td><div class="row-actions">' +
        (!editable(l) ? '' : (mng ? '<button class="btn btn-ghost btn-sm" data-edit="' + l.id + '">Edit</button><button class="btn btn-ghost btn-sm" data-temp="' + l.id + '">New temporary password</button>' : '') +
          (l.status !== 'active' ? '<button class="btn btn-primary btn-sm" data-set="active" data-id="' + l.id + '">' + (l.status === 'pending' ? 'Approve' : 'Enable') + '</button>' : '') + (l.status !== 'disabled' ? '<button class="btn btn-ghost btn-sm" data-set="disabled" data-id="' + l.id + '">' + (l.status === 'pending' ? 'Decline' : 'Disable') + '</button>' : '')) +
        '</div></td></tr>').join('') + '</tbody></table></div>';
    $('#lq').addEventListener('input', e => { const v = e.target.value.toLowerCase().trim(); $$('#lt tbody tr').forEach(tr => { tr.style.display = !v || tr.dataset.text.includes(v) ? '' : 'none'; }); });
    if ($('#addstaff')) $('#addstaff').addEventListener('click', () => staffDialog(null, roles, sup));
    $$('[data-edit]', main).forEach(b => b.addEventListener('click', () => staffDialog(list.find(x => x.id === b.dataset.edit), roles, sup)));
    $$('[data-temp]', main).forEach(b => b.addEventListener('click', async () => {
      const l = list.find(x => x.id === b.dataset.temp);
      if (!(await confirmBox('New temporary password', 'Send <b>' + esc(l.fullName) + '</b> a new temporary password at ' + esc(l.email) + '? Their current password stops working and they are signed out. They choose their own password when they next sign in.', 'Send it'))) return;
      try { showTemp(l.fullName, await api('staff.tempPassword', { id: l.id })); route(); } catch (e) { toast(e.message, true); }
    }));
    $$('[data-set]', main).forEach(b => b.addEventListener('click', async () => {
      const l = list.find(x => x.id === b.dataset.id);
      try { await api('admin.setStatus', { lecturerId: l.id, status: b.dataset.set, role: l.role }); toast(b.dataset.set === 'active' ? 'Approved. They have been emailed.' : 'Account disabled.'); route(); } catch (e) { toast(e.message, true); }
    }));
    $$('[data-role]', main).forEach(sel => sel.addEventListener('change', async () => {
      const l = list.find(x => x.id === sel.dataset.role);
      try { await api('admin.setStatus', { lecturerId: l.id, status: l.status, role: sel.value }); l.role = sel.value; toast(l.fullName + ' is now ' + (roles[sel.value] || sel.value) + '.'); } catch (e) { toast(e.message, true); sel.value = l.role; }
    }));
  }

  /** Shows a temporary password once, with a copy button, after an account is made or a new password is sent. */
  function showTemp(name, r) {
    const m = modal('<div class="modal-head"><h2>Sign-in details for ' + esc(name) + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
      (r.emailed ? '<div class="alert alert-ok">Emailed to ' + esc(r.email || (r.lecturer && r.lecturer.email) || '') + '.</div>' : '<div class="alert alert-err">The email could not be sent. Give them these details yourself.</div>') +
      '<p>Username: <b>' + esc(r.email || (r.lecturer && r.lecturer.email) || '') + '</b></p><p>Temporary password: <code class="temp-pass">' + esc(r.tempPassword) + '</code> <button class="btn btn-ghost btn-sm" id="cpy">Copy</button></p>' +
      '<p class="muted small">It works until ' + esc(fmtDate(r.expires)) + '. It is shown only now: if the email does not arrive, share it in person or by WhatsApp. They must choose their own password at first sign-in.</p>' +
      '<div class="modal-foot"><button class="btn btn-primary" data-close>Done</button></div>');
    $('#cpy', m.el).addEventListener('click', () => { try { navigator.clipboard.writeText(r.tempPassword); toast('Copied.'); } catch (e) {} });
  }

  function staffDialog(l, roles, sup) {
    l = l || {};
    const roleList = [['lecturer', roles.lecturer || 'Lecturer'], ['examsofficer', roles.examsofficer || 'Examinations officer']].concat(sup ? [['admin', roles.admin || 'Administrator']] : []);
    const m = modal('<div class="modal-head"><h2>' + (l.id ? 'Edit ' + esc(l.fullName) : 'Add a staff member') + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="sfm"></div>' +
      '<form id="sff"><div class="grid-2"><div class="field"><label class="f" for="st">Title <span class="hint">(optional)</span></label><select id="st" name="title">' + opts(['', 'Mr', 'Mrs', 'Ms', 'Dr', 'Prof', 'Rev'].map(x => [x, x]), l.title || '') + '</select></div>' +
      '<div class="field"><label class="f" for="sn">Full name</label><input id="sn" name="fullName" type="text" value="' + esc(l.fullName || '') + '" required></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="se">Email address <span class="hint">(also the username)</span></label><input id="se" name="email" type="email" value="' + esc(l.email || '') + '" required></div>' +
      '<div class="field"><label class="f" for="sp">Phone <span class="hint">(optional)</span></label><input id="sp" name="phone" type="tel" value="' + esc(l.phone || '') + '"></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="sd">Department <span class="hint">(optional)</span></label><input id="sd" name="department" type="text" value="' + esc(l.department || '') + '"></div>' +
      '<div class="field"><label class="f" for="sr">Role</label><select id="sr" name="role">' + opts(roleList, l.role || 'lecturer') + '</select></div></div>' +
      (l.id ? '' : '<p class="muted small">They get an email with their username and a temporary password that works for 72 hours. You also see the password once, in case the email goes astray.</p>') +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">' + (l.id ? 'Save' : 'Create account and email them') + '</button></div></form>');
    $('#sff', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      await busy($('#sff button[type=submit]', m.el), async () => {
        try {
          const r = await api('staff.save', Object.assign({ id: l.id }, formData(e.target)));
          m.close();
          if (r.tempPassword) showTemp(r.lecturer.fullName, r); else toast('Saved.');
          route();
        } catch (err) { errBox($('#sfm', m.el), err.message); }
      });
    });
  }

  /* ------------------------------------------------------------------ portal settings (super admin) */
  async function viewSettings(tab) {
    if (state.me.role !== 'superadmin') { location.hash = '#/dashboard'; return; }
    tab = tab || 'general';
    const main = shell('settings', loading);
    const head = '<div class="page-head"><div><h1>Portal settings</h1><p>Only the super administrator sees this page.</p></div></div>' +
      '<nav class="tabs"><a href="#/settings/general" class="' + (tab === 'general' ? 'on' : '') + '">Registration and roles</a><a href="#/settings/activity" class="' + (tab === 'activity' ? 'on' : '') + '">Activity log</a></nav>';
    if (tab === 'activity') return viewActivity(main, head);
    let data;
    try { data = await api('settings.get'); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const s = data.settings, P = data.perms, R = data.roles;
    const roleKeys = ['admin', 'examsofficer', 'lecturer'];
    main.innerHTML = head + '<div id="sm"></div><form id="stf" class="panel">' +
      '<div class="set-group"><div><h3>Student registration</h3><p>Who can create a student account on the portal.</p></div><div>' +
        trow('studentRegistration', s.studentRegistration, 'Students can register themselves', 'Off: only staff with the right permission can add students to the register.') +
        trow('studentApproval', s.studentApproval, 'New registrations need approval', 'On: a new student cannot log in until someone with "Approve new student registrations" approves them. Records the office added in advance and that a student claims are not held back.') +
        '<div class="field" style="margin-top:12px"><label class="f" for="yg">Year groups <span class="hint">(one per line, e.g. 2024/2025 admission)</span></label><textarea id="yg" name="yearGroups" style="min-height:110px">' + esc(s.yearGroups.join('\n')) + '</textarea>' +
        '<p class="hint" style="margin-top:6px">Students choose one when they register. Programmes are managed on the <a href="#/programmes">Programmes</a> page.</p></div></div></div>' +
      '<div class="set-group"><div><h3>Staff accounts and courses</h3><p>Who creates staff accounts and courses.</p></div><div>' +
        trow('staffSignup', s.staffSignup, 'Staff can sign up themselves', 'Off (recommended): accounts are created on the Staff and roles page, and each person gets a temporary password by email. On: anyone can request an account, which then waits for approval.') +
        trow('lecturerCourses', s.lecturerCourses, 'Lecturers can create their own courses', 'Off (recommended): courses are created by the administrator and assigned to a lecturer and any co-lecturers. On: lecturers may also create and rename courses they teach.') + '</div></div>' +
      '<div class="set-group"><div><h3>What each role can do</h3><p>The super administrator can always do everything. Changes apply at once.</p></div><div><div class="table-wrap"><table class="t perm-t"><thead><tr><th>Permission</th>' +
        roleKeys.map(r => '<th class="num">' + esc(R[r]) + '</th>').join('') + '</tr></thead><tbody>' +
        Object.keys(P).map(p => '<tr><td>' + esc(P[p]) + '</td>' + roleKeys.map(r => '<td class="num"><input type="checkbox" data-rp="' + r + '|' + p + '" aria-label="' + esc(R[r] + ': ' + P[p]) + '"' + (s.rolePerms[r].indexOf(p) >= 0 ? ' checked' : '') + '></td>').join('') + '</tr>').join('') +
        '</tbody></table></div><p class="hint" style="margin-top:8px">Assign roles to people on <a href="#/admin">Lecturers and roles</a>. Every change here is written to the activity log.</p></div></div>' +
      '<div class="savebar"><span class="note">Settings apply to everyone on the portal.</span><button class="btn btn-primary" type="submit">Save settings</button></div></form><div class="panel" id="bkp"></div>';
    const drawBackups = b => {
      if (!b) return;
      $('#bkp').innerHTML = '<div class="set-group"><div><h3>Backups</h3><p>A full copy of the EEP Database is saved in your Google Drive every ' + b.everyDays + ' days. The newest ' + b.keep + ' copies are kept; older ones go to the Drive bin.</p></div><div>' +
        (b.last ? '<p>Last backup: <b>' + fmtDate(b.last) + '</b>' + (b.lastUrl ? ' (<a href="' + esc(b.lastUrl) + '" target="_blank" rel="noopener">open it</a>)' : '') + '<br><span class="muted small">Next automatic backup: ' + fmtDate(b.next) + ', or within 10 minutes after.</span></p>'
                : '<p><b>No backup yet.</b> The first automatic backup runs within the next 10 minutes, or you can make one now.</p>') +
        '<div class="row-actions"><button type="button" class="btn btn-primary btn-sm" id="bknow">Back up now</button>' + (b.folderUrl ? '<a class="btn btn-ghost btn-sm" href="' + esc(b.folderUrl) + '" target="_blank" rel="noopener">Open the backups folder</a>' : '') + '</div>' +
        '<details class="small restore-help"><summary>How to restore from a backup</summary><ol>' +
          '<li>Open the backups folder and open the copy from before the problem.</li>' +
          '<li>To bring back a few records (a deleted student or quiz result), copy those rows from the backup into the same tab of the EEP Database, at the bottom.</li>' +
          '<li>To go back completely, replace the rows in each tab of the EEP Database with the rows from the backup. Do not delete or rename the tabs or the header row.</li>' +
          '<li>Changes made by hand show in the portal within 10 minutes.</li></ol></details></div></div>';
      $('#bknow').addEventListener('click', e => busy(e.currentTarget, async () => {
        try { const r = await api('backup.now'); toast('Backup saved: ' + r.backup.name + '.'); drawBackups(r.backups); } catch (err) { toast(err.message, true); }
      }));
    };
    drawBackups(data.backups);
    $('#stf').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, rp = { admin: [], examsofficer: [], lecturer: [] };
      $$('[data-rp]', f).forEach(c => { if (c.checked) { const [r, p] = c.dataset.rp.split('|'); rp[r].push(p); } });
      const body = { studentRegistration: f.studentRegistration.checked, studentApproval: f.studentApproval.checked, staffSignup: f.staffSignup.checked, lecturerCourses: f.lecturerCourses.checked, yearGroups: f.yearGroups.value.split('\n').map(x => x.trim()).filter(Boolean), rolePerms: rp };
      await busy($('button[type=submit]', f), async () => { try { await api('settings.save', { settings: body }); toast('Settings saved.'); } catch (err) { errBox($('#sm'), err.message); } });
    });
  }

  async function viewActivity(main, head) {
    let entries;
    try { entries = (await api('audit.list', { limit: 1000 })).entries; } catch (e) { main.innerHTML = head + '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const label = { 'settings.save': 'Settings changed', 'lecturer.status': 'Lecturer account', 'student.edit': 'Student corrected', 'student.add': 'Student added', 'student.import': 'Students imported', 'student.resetPassword': 'Student password reset',
      'student.approve': 'Students approved', 'student.disable': 'Students disabled', 'student.level': 'Level changed', 'student.yearGroup': 'Year group changed', 'student.delete': 'Students deleted', 'student.promote': 'Year group promoted',
      'programme.add': 'Programme added', 'programme.edit': 'Programme changed', 'programme.delete': 'Programme deleted', 'gradebook.release': 'Results released', 'gradebook.saveMarks': 'Gradebook scores saved',
      'attempt.reset': 'Attempt removed', 'backup.make': 'Backup made', 'student.deleteFull': 'Students deleted', 'attempt.extend': 'Extra time given', 'quiz.delete': 'Quiz deleted', 'course.clear': 'Class list cleared' };
    main.innerHTML = head + '<div class="toolbar"><input type="search" class="grow" id="aq" placeholder="Search who, what or target"><button class="btn btn-ghost" id="ax">Download Excel</button></div>' +
      (entries.length ? '<div class="table-wrap"><table class="t" id="at"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Target</th><th>Details</th></tr></thead><tbody>' +
        entries.map(x => '<tr data-text="' + esc((x.actor + ' ' + x.action + ' ' + (label[x.action] || '') + ' ' + x.target + ' ' + x.detail).toLowerCase()) + '"><td class="small" style="white-space:nowrap">' + fmtDate(x.at) + '</td><td class="small">' + esc(x.actor) + '</td><td>' + esc(label[x.action] || x.action) + '</td><td>' + esc(x.target) + '</td><td class="small muted">' + esc(x.detail) + '</td></tr>').join('') +
        '</tbody></table></div><p class="muted small">Showing the latest ' + entries.length + ' entries.</p>' : '<div class="panel"><div class="empty"><h3>Nothing recorded yet</h3><p>Approvals, corrections, password resets, releases and deletions appear here.</p></div></div>');
    if ($('#aq')) $('#aq').addEventListener('input', e => { const v = e.target.value.toLowerCase().trim(); $$('#at tbody tr').forEach(tr => { tr.style.display = !v || tr.dataset.text.includes(v) ? '' : 'none'; }); });
    $('#ax').addEventListener('click', () => downloadSheet('EEP_activity_log.xlsx', [{ name: 'Activity', widths: [20, 32, 26, 40, 70], rows: [['When', 'Who', 'What', 'Target', 'Details']].concat(entries.map(x => [fmtDate(x.at), x.actor, label[x.action] || x.action, x.target, x.detail])) }]));
  }

  /* ------------------------------------------------------------------ programmes */
  async function viewProgrammes() {
    const main = shell('programmes', loading);
    let data;
    try { data = await api('programme.list'); programmesCache = data.programmes; } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const list = data.programmes, manage = data.canManage;
    main.innerHTML = '<div class="page-head"><div><h1>Programmes</h1><p>Each programme has its own levels. Courses belong to a programme, level and semester; students register into a programme.</p></div>' +
      (manage ? '<button class="btn btn-primary" id="addp">Add a programme</button>' : '') + '</div>' +
      (list.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>Programme</th><th>Award</th><th>Levels</th><th>Admits at</th><th class="num">Students</th><th class="num">Courses</th><th>Status</th></tr></thead><tbody>' +
        list.map(p => '<tr' + (manage ? ' class="click" data-p="' + p.id + '"' : '') + '><td><b>' + esc(p.name) + '</b>' + (p.code ? '<br><span class="small muted">' + esc(p.code) + '</span>' : '') + '</td><td>' + esc(p.award) + '</td>' +
          '<td>Level 100 to ' + esc(p.maxLevel) + ' <span class="small muted">(' + (Number(p.maxLevel) / 100) + ' years)</span></td><td>' + p.entryLevels.map(l => 'Level ' + l).join(', ') + '</td>' +
          '<td class="num">' + p.students + '</td><td class="num">' + p.courses + (p.myCourses ? ' <span class="small muted">(' + p.myCourses + ' yours)</span>' : '') + '</td><td><span class="chip chip-' + (p.status === 'archived' ? 'closed' : 'open') + '">' + (p.status === 'archived' ? 'archived' : 'active') + '</span></td></tr>').join('') +
        '</tbody></table></div>' : '<div class="panel"><div class="empty"><h3>No programmes yet</h3><p>' + (manage ? 'Add your programmes, for example BSc. Environmental Health &amp; Sanitation (degree, Level 100 to 400) and a diploma (Level 100 to 300).' : 'The examinations office adds programmes. You can still create courses without one.') + '</p></div></div>');
    if (manage) {
      $('#addp').addEventListener('click', () => programmeDialog());
      $$('tr[data-p]').forEach(tr => tr.addEventListener('click', () => programmeDialog(list.find(p => p.id === tr.dataset.p))));
    }
  }

  function programmeDialog(p) {
    p = p || { award: 'Degree', maxLevel: '400', entryLevels: ['100'], status: 'active' };
    const m = modal('<div class="modal-head"><h2>' + (p.id ? 'Edit programme' : 'Add a programme') + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="pm2"></div>' +
      '<form id="pf2"><div class="field"><label class="f" for="pn">Programme name</label><input id="pn" name="name" value="' + esc(p.name || '') + '" placeholder="e.g. BSc. Environmental Health &amp; Sanitation" required></div>' +
      '<div class="grid-3"><div class="field"><label class="f" for="pc">Short code <span class="hint">(optional)</span></label><input id="pc" name="code" value="' + esc(p.code || '') + '" placeholder="e.g. BSC-EHS"></div>' +
      '<div class="field"><label class="f" for="pa">Award</label><select id="pa" name="award">' + opts(['Degree', 'Diploma', 'Certificate', 'Other'], p.award) + '</select></div>' +
      '<div class="field"><label class="f" for="px">Final level</label><select id="px" name="maxLevel">' + opts([['200', 'Level 200 (2 years)'], ['300', 'Level 300 (3 years)'], ['400', 'Level 400 (4 years)']], p.maxLevel) + '</select></div></div>' +
      '<div class="field"><span class="f">Students can be admitted at</span><div class="row-actions" id="pe"></div><p class="hint" style="margin-top:6px">Tick Level 200 or 300 for direct or top-up entry.</p></div>' +
      '<div class="field"><label class="f" for="ps">Status</label><select id="ps" name="status" style="max-width:320px">' + opts([['active', 'Active'], ['archived', 'Archived (no new registrations or courses)']], p.status) + '</select></div>' +
      '<div class="modal-foot">' + (p.id ? '<button type="button" class="btn btn-ghost" id="pdel" style="margin-right:auto">Delete</button>' : '') + '<button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save programme</button></div></form>');
    const drawEntry = () => {
      const max = Number($('#px', m.el).value), cur = $$('[data-el]', m.el).length ? $$('[data-el]:checked', m.el).map(c => c.value) : p.entryLevels;
      $('#pe', m.el).innerHTML = LEVELS.filter(l => Number(l) <= max).map(l => '<label class="check" style="margin:0 12px 0 0"><input type="checkbox" data-el value="' + l + '"' + (cur.indexOf(l) >= 0 ? ' checked' : '') + '><span>Level ' + l + '</span></label>').join('');
    };
    $('#pa', m.el).addEventListener('change', e => { if (!p.id) { $('#px', m.el).value = e.target.value === 'Diploma' ? '300' : e.target.value === 'Degree' ? '400' : $('#px', m.el).value; drawEntry(); } });
    $('#px', m.el).addEventListener('change', drawEntry); drawEntry();
    $('#pf2', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      d.entryLevels = $$('[data-el]:checked', m.el).map(c => c.value);
      await busy($('#pf2 button[type=submit]', m.el), async () => { try { await api('programme.save', Object.assign({ id: p.id }, d)); m.close(); programmesCache = null; toast('Programme saved.'); route(); } catch (err) { errBox($('#pm2', m.el), err.message); } });
    });
    if ($('#pdel', m.el)) $('#pdel', m.el).addEventListener('click', async () => {
      try { await api('programme.delete', { id: p.id }); m.close(); programmesCache = null; toast('Programme deleted.'); route(); } catch (err) { errBox($('#pm2', m.el), err.message); }
    });
  }

  /* ------------------------------------------------------------------ student register */
  const statusName = { active: 'active', pending: 'waiting for approval', disabled: 'disabled', graduated: 'graduated' };
  const regFilters = { programmeId: '', yearGroup: '', level: '', status: '', q: '' };
  async function viewStudentRegister() {
    if (!can('students.view')) { location.hash = '#/dashboard'; return; }
    const main = shell('students', loading);
    let data, progs;
    try { [data, progs] = await Promise.all([api('register.list'), programmes(true)]); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const list = data.students.sort((a, b) => natCmp(a.studentId, b.studentId));
    const F = regFilters, canEdit = can('students.edit'), canAdd = can('students.add'), canApprove = can('students.approve') || canEdit;
    const pend = list.filter(s => s.status === 'pending').length;
    const dupCount = list.filter(s => (s.possibleDuplicates || []).length).length, cols = data.contacts ? 9 : 8;
    main.innerHTML = '<div class="page-head"><div><h1>Student register</h1><p>' + plural(list.length, 'student') + ' across all programmes and year groups.' + (pend ? ' <b>' + pend + ' waiting for approval.</b>' : '') + ' Lecturers add students from here to their courses.</p></div>' +
      '<div class="row-actions">' + (canEdit ? '<button class="btn btn-ghost" id="rdup">Find duplicates</button>' : '') + (canAdd ? '<button class="btn btn-ghost" id="rimp">Import from Excel</button><button class="btn btn-ghost" id="radd">Add a student</button>' : '') + '<button class="btn btn-primary" id="rexp">Download register</button></div></div>' +
      '<div class="toolbar"><select id="fp" style="max-width:280px">' + opts(progs.map(p => [p.id, p.name]), F.programmeId, 'All programmes') + '</select>' +
      '<select id="fy" style="max-width:190px">' + opts(data.yearGroups, F.yearGroup, 'All year groups') + '</select><select id="flv" style="max-width:150px">' + levelOpts(F.level, 'All levels') + '</select>' +
      '<select id="fst" style="max-width:220px">' + opts([['active', 'Active'], ['pending', 'Waiting for approval'], ['graduated', 'Graduated'], ['disabled', 'Disabled'], ['dups', 'Possible duplicates (' + dupCount + ')']], F.status, 'Any status') + '</select>' +
      '<input type="search" class="grow" id="fq" placeholder="Search by name or Student ID' + (data.contacts ? ', phone or email' : '') + '" value="' + esc(F.q) + '"></div>' +
      '<div class="toolbar bulkbar" id="bulk"><span id="selc" class="muted small">None selected</span>' +
      (canApprove ? '<button class="btn btn-ghost btn-sm" data-op="approve">Approve</button>' : '') +
      (canEdit ? '<button class="btn btn-ghost btn-sm" data-op="promote">Promote to next level</button><button class="btn btn-ghost btn-sm" data-op="level">Set level</button><button class="btn btn-ghost btn-sm" data-op="yearGroup">Set year group</button><button class="btn btn-ghost btn-sm" data-op="disable">Disable</button><button class="btn btn-ghost btn-sm" data-op="delete">Delete</button>' : '') + '</div>' +
      '<div class="table-wrap"><table class="t" id="rt"><thead><tr><th><input type="checkbox" id="rall" aria-label="Select all shown"></th><th>Student ID</th><th>Full name</th><th>Programme</th><th>Level</th><th>Year group</th>' + (data.contacts ? '<th>Phone and email</th>' : '') + '<th>Status</th><th class="num">Courses</th></tr></thead><tbody></tbody></table></div><p class="muted small" id="rcount"></p>';
    const shown = () => list.filter(s => (!F.programmeId || s.programmeId === F.programmeId) && (!F.yearGroup || s.yearGroup === F.yearGroup) && (!F.level || s.level === F.level) && (!F.status || (F.status === 'dups' ? (s.possibleDuplicates || []).length : s.status === F.status)) &&
      (!F.q || (s.studentId + ' ' + s.fullName + ' ' + s.phone + ' ' + s.email).toLowerCase().includes(F.q.toLowerCase())));
    const sel = new Set();
    const draw = () => {
      const rows = shown();
      $('#rt tbody').innerHTML = rows.map(s => '<tr data-id="' + s.id + '"' + (canEdit ? ' class="click"' : '') + '><td><input type="checkbox" data-sel="' + s.id + '"' + (sel.has(s.id) ? ' checked' : '') + ' aria-label="Select ' + esc(s.fullName) + '"></td><td><b>' + esc(s.studentId) + '</b></td><td>' + esc(s.fullName) +
        (!s.hasPassword ? ' <span class="small muted" title="Added by the office; the student has not registered yet">(not registered yet)</span>' : '') + (s.mustChange ? ' <span class="small muted">(temporary password)</span>' : '') +
        ((s.possibleDuplicates || []).length ? ' <span class="chip chip-pending" title="' + esc('Same ' + s.possibleDuplicates.map(d => d.why + ' as ' + d.studentId).join('; ') + '. Check whether this is one student registered twice.') + '">possible duplicate</span>' : '') + '</td>' +
        '<td class="small">' + esc(s.programme) + '</td><td>' + esc(s.level) + (s.entryLevel && s.entryLevel !== '100' ? '<br><span class="small muted">entered at ' + esc(s.entryLevel) + '</span>' : '') + '</td><td>' + esc(s.yearGroup) + '</td>' +
        (data.contacts ? '<td class="small">' + esc(s.phone) + (s.email ? '<br><span class="muted">' + esc(s.email) + '</span>' : '') + '</td>' : '') + '<td><span class="chip chip-' + (s.status === 'active' ? 'open' : s.status === 'pending' ? 'pending' : s.status === 'graduated' ? 'draft' : 'closed') + '">' + statusName[s.status] + '</span></td><td class="num">' + s.courses + '</td></tr>').join('') ||
        '<tr><td colspan="' + cols + '"><div class="empty"><h3>No students match</h3><p>' + (list.length ? 'Change the filters above.' : 'Students appear here when they register, or when staff add them.') + '</p></div></td></tr>';
      $('#rcount').textContent = rows.length + ' shown';
      $('#selc').textContent = sel.size ? sel.size + ' selected' : 'None selected';
      $$('#bulk [data-op]').forEach(b => { b.disabled = !sel.size; });
      $('#rall').checked = rows.length > 0 && rows.every(s => sel.has(s.id));
    };
    $('#fp').addEventListener('change', e => { F.programmeId = e.target.value; draw(); });
    $('#fy').addEventListener('change', e => { F.yearGroup = e.target.value; draw(); });
    $('#flv').addEventListener('change', e => { F.level = e.target.value; draw(); });
    $('#fst').addEventListener('change', e => { F.status = e.target.value; draw(); });
    $('#fq').addEventListener('input', e => { F.q = e.target.value.trim(); draw(); });
    $('#rall').addEventListener('change', e => { shown().forEach(s => { if (e.target.checked) sel.add(s.id); else sel.delete(s.id); }); draw(); });
    $('#rt').addEventListener('click', e => {
      const cb = e.target.closest('[data-sel]');
      if (cb) { if (cb.checked) sel.add(cb.dataset.sel); else sel.delete(cb.dataset.sel); draw(); return; }
      const tr = e.target.closest('tr[data-id]');
      if (tr && canEdit) studentRecordDialog(list.find(s => s.id === tr.dataset.id), progs, data.yearGroups, list);
    });
    $$('#bulk [data-op]').forEach(b => b.addEventListener('click', () => bulkRegister(b.dataset.op, [...sel], list, data.yearGroups)));
    if ($('#rdup')) $('#rdup').addEventListener('click', duplicatesDialog);
    $('#rexp').addEventListener('click', () => {
      const rows = shown();
      downloadSheet('Student_register' + (F.yearGroup ? '_' + safeName(F.yearGroup) : '') + '.xlsx', [{ name: 'Register', widths: [18, 32, 38, 8, 10, 16, 14, 28, 14, 10],
        rows: [['Student ID', 'Full name', 'Programme', 'Level', 'Entry level', 'Year group', 'Phone', 'Email', 'Status', 'Courses']].concat(rows.map(s => [s.studentId, s.fullName, s.programme, s.level, s.entryLevel, s.yearGroup, s.phone, s.email, statusName[s.status], s.courses])) }]);
    });
    if (canAdd) {
      $('#radd').addEventListener('click', () => studentRecordDialog(null, progs, data.yearGroups));
      $('#rimp').addEventListener('click', () => registerImportDialog(progs, data.yearGroups));
    }
    draw();
  }

  /** Delete students from the system: always the portal account, optionally their class-list places and their results. */
  function deleteStudentsDialog(ids, names) {
    const sup = state.me && state.me.role === 'superadmin';
    const m = modal('<div class="modal-head"><h2>Delete ' + esc(names) + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
      '<p>The student portal account is deleted, so they can no longer log in. Choose what else to remove:</p>' +
      '<label class="check"><input type="checkbox" id="dcl" checked> Remove from every course class list</label>' +
      (sup ? '<label class="check"><input type="checkbox" id="dres"> Also delete their quiz results, exam photos and gradebook rows</label>' +
             '<div class="alert alert-err" id="dwarn" hidden><b>Results cannot be recovered.</b> Download the result forms and quiz results first if the school may need them. Type <b>DELETE</b> to confirm.<input id="dtype" autocomplete="off" style="margin-top:8px" aria-label="Type DELETE"></div>'
           : '<p class="muted small">Quiz results and gradebook rows are kept. Only the super administrator can delete results.</p>') +
      '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" id="dgo">Delete</button></div>');
    const go = $('#dgo', m.el), res = $('#dres', m.el), sync = () => { const r = res && res.checked; if (res) $('#dwarn', m.el).hidden = !r; go.disabled = !!r && $('#dtype', m.el).value.trim().toUpperCase() !== 'DELETE'; };
    if (res) { res.addEventListener('change', sync); $('#dtype', m.el).addEventListener('input', sync); }
    go.addEventListener('click', () => busy(go, async () => {
      try {
        const r = await api('register.bulk', { op: 'delete', ids, classLists: $('#dcl', m.el).checked, results: !!(res && res.checked), confirm: res && res.checked ? $('#dtype', m.el).value : '' });
        m.close();
        toast(plural(r.done, 'student') + ' deleted' + (r.classLists ? ', removed from ' + plural(r.classLists, 'class list place') : '') + (r.attempts || r.marks ? ', ' + plural(r.attempts, 'quiz result') + ' and ' + plural(r.marks, 'gradebook row') + ' deleted' : '') + '.');
        route();
      } catch (e) { toast(e.message, true); }
    }));
  }

  async function bulkRegister(op, ids, list, yearGroups) {
    if (!ids.length) return;
    const names = ids.length === 1 ? (list.find(s => s.id === ids[0]) || {}).fullName : plural(ids.length, 'student');
    const body = { op, ids };
    if (op === 'level' || op === 'yearGroup') {
      const v = await pickValue(op === 'level' ? 'Set the level for ' + names : 'Set the year group for ' + names, op === 'level' ? LEVELS.map(l => [l, 'Level ' + l]) : yearGroups, op === 'yearGroup');
      if (!v) return;
      body[op] = v;
    } else if (op === 'promote') {
      if (!(await confirmBox('Promote ' + names + '?', 'Each student moves up one level. Students already at their programme\'s final level are marked graduated: they keep portal access to their results but cannot sit exams.', 'Promote'))) return;
    } else if (op === 'disable') {
      if (!(await confirmBox('Disable ' + names + '?', 'They are signed out and cannot log in or sit exams until re-activated. Their results are kept.', 'Disable', true))) return;
    } else if (op === 'delete') {
      return deleteStudentsDialog(ids, names);
    }
    try { const r = await api('register.bulk', body); toast(op === 'promote' ? r.promoted + ' moved up a level, ' + r.graduated + ' marked graduated.' : 'Done for ' + plural(r.done, 'student') + '.'); route(); } catch (e) { toast(e.message, true); }
  }

  function pickValue(title, choices, free) {
    return new Promise(resolve => {
      const m = modal('<div class="modal-head"><h2>' + esc(title) + '</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
        '<div class="field">' + (free ? '<input id="pv" list="pvl" placeholder="e.g. 2024/2025"><datalist id="pvl">' + choices.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>' : '<select id="pv">' + opts(choices, '') + '</select>') + '</div>' +
        '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="pvok">Apply</button></div>', { onClose: () => resolve('') });
      $('#pvok', m.el).addEventListener('click', () => { const v = $('#pv', m.el).value.trim(); if (!v) return; resolve(v); m.close(); });
    });
  }

  function studentRecordDialog(s, progs, yearGroups, list) {
    const isNew = !s;
    s = s || { status: 'active', level: '100', entryLevel: '100' };
    const m = modal('<div class="modal-head"><div><h2>' + (isNew ? 'Add a student to the register' : esc(s.fullName)) + '</h2>' + (isNew ? '' : '<p class="muted small">' + (s.hasPassword ? 'Registered' : 'Not registered yet') + (s.lastLogin ? ' · last log in ' + fmtDate(s.lastLogin) : '') + ' · on ' + plural(s.courses, 'class list') + '</p>') + '</div><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="srm"></div>' +
      '<form id="srf"><div class="grid-2"><div class="field"><label class="f" for="r1">Student ID (index number)</label><input id="r1" name="studentId" value="' + esc(s.studentId || '') + '" required></div>' +
      '<div class="field"><label class="f" for="r2">Full name</label><input id="r2" name="fullName" value="' + esc(s.fullName || '') + '" required></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="r3">Phone</label><input id="r3" name="phone" type="tel" value="' + esc(s.phone || '') + '"></div><div class="field"><label class="f" for="r4">Email</label><input id="r4" name="email" type="email" value="' + esc(s.email || '') + '"></div></div>' +
      '<div class="field"><label class="f" for="r5">Programme</label><select id="r5" name="programmeId">' + opts(progs.map(p => [p.id, p.name]), s.programmeId || '', progs.length ? 'Choose' : 'Add a programme first') + '</select></div>' +
      '<div class="grid-3"><div class="field"><label class="f" for="r6">Admitted at</label><select id="r6" name="entryLevel"></select></div><div class="field"><label class="f" for="r7">Current level</label><select id="r7" name="level"></select></div>' +
      '<div class="field"><label class="f" for="r8">Year group</label><input id="r8" name="yearGroup" list="r8l" value="' + esc(s.yearGroup || '') + '"><datalist id="r8l">' + yearGroups.map(y => '<option value="' + esc(y) + '">').join('') + '</datalist></div></div>' +
      (isNew ? '' : '<div class="field"><label class="f" for="r9">Status</label><select id="r9" name="status" style="max-width:300px">' + opts([['active', 'Active'], ['pending', 'Waiting for approval'], ['graduated', 'Graduated'], ['disabled', 'Disabled']], s.status) + '</select></div>') +
      (isNew ? '<p class="muted small">The student then registers on the portal with this Student ID and phone number to set their own password.</p>' : '<p class="muted small">Corrections to the Student ID, name or phone are copied to every class list, quiz result and gradebook that holds this student, and recorded in the activity log.</p>') +
      (!isNew && (s.possibleDuplicates || []).length ? '<div class="alert alert-info"><b>Possible duplicate.</b> ' + s.possibleDuplicates.map(d => esc(d.studentId) + ' ' + esc(((list || []).find(x => x.studentId === d.studentId) || {}).fullName || '') + ' has the same ' + esc(d.why)).join('; ') + '. If this is one student registered twice, keep the correct record and delete the other.</div>' : '') +
      '<div class="modal-foot">' + (isNew ? '' : '<button type="button" class="btn btn-ghost" id="rpw">Reset password</button><button type="button" class="btn btn-ghost danger-text" id="rdel" style="margin-right:auto">Delete student</button>') + '<button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">' + (isNew ? 'Add student' : 'Save corrections') + '</button></div></form>', { wide: true });
    if ($('#rdel', m.el)) $('#rdel', m.el).addEventListener('click', () => { m.close(); deleteStudentsDialog([s.id], s.fullName + ' (' + s.studentId + ')'); });
    const sync = () => {
      const p = progs.find(x => x.id === $('#r5', m.el).value), max = p ? p.maxLevel : 400;
      const e = $('#r6', m.el).value || s.entryLevel, l = $('#r7', m.el).value || s.level;
      $('#r6', m.el).innerHTML = opts((p ? p.entryLevels : LEVELS).map(x => [x, 'Level ' + x]), e);
      $('#r7', m.el).innerHTML = opts(levelsUpTo(max).map(x => [x, 'Level ' + x]), l);
    };
    $('#r5', m.el).addEventListener('change', sync); sync();
    $('#srf', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      await busy($('#srf button[type=submit]', m.el), async () => {
        try { await api('register.save', isNew ? d : Object.assign({ id: s.id }, d)); m.close(); toast(isNew ? 'Student added.' : 'Corrections saved and copied to class lists and results.'); route(); }
        catch (err) { errBox($('#srm', m.el), err.message); }
      });
    });
    if ($('#rpw', m.el)) $('#rpw', m.el).addEventListener('click', async e => {
      if (!(await confirmBox('Reset ' + s.fullName + '\'s password?', 'A temporary password is created. They are signed out and must choose their own password the next time they log in, before they can sit an exam.', 'Reset password'))) return;
      try { const r = await api('register.resetPassword', { id: s.id }); okBox($('#srm', m.el), 'Temporary password: <b class="mono">' + esc(r.password) + '</b>. Give it to ' + esc(s.fullName) + ' privately. It works once until they change it.', true); } catch (err) { errBox($('#srm', m.el), err.message); }
    });
  }

  function registerImportDialog(progs, yearGroups) {
    let rows = [];
    const m = modal('<div class="modal-head"><h2>Import students into the register</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="rim"></div>' +
      '<p class="muted">Columns: <b>Student ID, Full name, Phone, Email</b>, and optionally <b>Programme, Year group, Level, Entry level</b>. Anything missing is taken from the choices below. Existing Student IDs are updated, not duplicated.</p>' +
      '<div class="grid-2"><div class="field"><label class="f" for="ip1">Programme</label><select id="ip1">' + opts(progs.map(p => [p.id, p.name]), '', 'From the file') + '</select></div><div class="field"><label class="f" for="ip2">Year group</label><input id="ip2" list="ip2l"><datalist id="ip2l">' + yearGroups.map(y => '<option value="' + esc(y) + '">').join('') + '</datalist></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="ip3">Level</label><select id="ip3">' + levelOpts('', 'From the file') + '</select></div><div class="field"><label class="f" for="ip4">Admitted at</label><select id="ip4">' + levelOpts('', 'Same as level') + '</select></div></div>' +
      '<div class="dropzone" id="idz2" tabindex="0"><b>Choose an Excel or CSV file</b><br><span class="muted small">or drop it here</span></div><p style="text-align:center;margin:10px 0" class="muted">or paste rows copied from Excel</p><textarea id="ipt2" placeholder="SOHAEHSS240001&#9;Ama Mensah&#9;0241234567"></textarea>' +
      '<div id="ipv" style="margin-top:10px"></div><div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="igo2" disabled>Import</button></div>', { wide: true });
    const norm = h => String(h || '').toLowerCase().replace(/[^a-z]/g, '');
    const fromGrid = grid => {
      grid = grid.filter(r => r.some(c => String(c).trim() !== ''));
      if (!grid.length) { rows = []; return show(); }
      const head = grid[0].map(norm), hasHead = head.some(h => /studentid|index|idno|name/.test(h));
      const col = re => hasHead ? head.findIndex(h => re.test(h)) : -1;
      const ci = { id: hasHead ? col(/studentid|index|idno|regno|^id$/) : 0, name: hasHead ? col(/name/) : 1, phone: hasHead ? col(/phone|tel|mobile/) : 2, email: hasHead ? col(/email/) : 3,
                   prog: col(/programme|program/), yg: col(/yeargroup|cohort|admission/), lv: col(/^level$|currentlevel/), el: col(/entry/) };
      const at = (r, i) => i >= 0 && r[i] !== undefined ? String(r[i]).trim() : '';
      rows = grid.slice(hasHead ? 1 : 0).map(r => ({ studentId: at(r, ci.id), fullName: at(r, ci.name), phone: at(r, ci.phone), email: at(r, ci.email), programme: at(r, ci.prog), yearGroup: at(r, ci.yg), level: at(r, ci.lv).replace(/\D/g, ''), entryLevel: at(r, ci.el).replace(/\D/g, '') })).filter(r => r.studentId || r.fullName);
      show();
    };
    const show = () => {
      $('#ipv', m.el).innerHTML = rows.length ? '<p><b>' + plural(rows.length, 'student') + ' found.</b> First rows:</p><div class="table-wrap"><table class="t"><tbody>' + rows.slice(0, 5).map(r => '<tr><td>' + esc(r.studentId) + '</td><td>' + esc(r.fullName) + '</td><td class="small">' + esc(r.phone) + '</td><td class="small">' + esc(r.programme || '') + '</td></tr>').join('') + '</tbody></table></div>' : '';
      $('#igo2', m.el).disabled = !rows.length;
    };
    const dz = $('#idz2', m.el);
    const fromFile = async f => { if (!f) return; try { await need('xlsx'); const wb = XLSX.read(await readFile(f), { type: 'array' }); fromGrid(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' })); } catch (e) { errBox($('#rim', m.el), 'Could not read that file.'); } };
    dz.addEventListener('click', async () => fromFile(await pickFile('.xlsx,.xls,.csv')));
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('over'); fromFile(e.dataTransfer.files[0]); });
    $('#ipt2', m.el).addEventListener('input', e => fromGrid(e.target.value.replace(/\r/g, '').split('\n').map(l => l.split('\t'))));
    $('#igo2', m.el).addEventListener('click', async e => {
      await busy(e.currentTarget, async () => {
        try {
          const r = await api('register.import', { rows, programmeId: $('#ip1', m.el).value, yearGroup: $('#ip2', m.el).value.trim(), level: $('#ip3', m.el).value, entryLevel: $('#ip4', m.el).value });
          $('#ipv', m.el).innerHTML = '<div class="alert alert-' + (r.skipped ? 'err' : 'ok') + '">' + r.added + ' added, ' + r.updated + ' updated' + (r.skipped ? ', ' + r.skipped + ' skipped:<br>' + r.problems.map(esc).join('<br>') : '.') + '</div>';
          $('#igo2', m.el).disabled = true;
          if (!r.skipped) { m.close(); toast(r.added + ' added, ' + r.updated + ' updated.'); route(); }
        } catch (err) { errBox($('#rim', m.el), err.message); }
      });
    });
  }

  /* ---------- duplicates on the student register */
  async function duplicatesDialog() {
    const m = modal(loading, { wide: true });
    let d;
    try { d = await api('register.duplicates'); } catch (e) { $('.modal', m.el).innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div><div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>'; return; }
    const groups = d.groups, sameId = groups.filter(g => g.sameId);
    const reasonText = g => 'Same ' + g.reasons.map(x => x === 'Student ID' ? 'Student ID' : x).join(' and ');
    const card = (g, i) => '<div class="dup-group" data-g="' + i + '"><div class="dup-head"><b>' + esc(reasonText(g)) + '</b>' + (g.sameId ? ' <span class="chip chip-open">certainly one student</span>' : ' <span class="chip chip-pending">check before merging</span>') + '</div>' +
      '<div class="table-wrap"><table class="t"><thead><tr><th>Keep</th><th>Student ID</th><th>Name</th><th>Programme</th><th>Phone and email</th><th>Signed up</th><th class="num">Courses</th><th class="num">Results</th></tr></thead><tbody>' +
      g.members.map(x => '<tr><td><input type="radio" name="k' + i + '" value="' + x.id + '"' + (x.id === g.keep ? ' checked' : '') + ' aria-label="Keep ' + esc(x.studentId) + '"></td><td><b>' + esc(x.studentId) + '</b></td><td>' + esc(x.fullName) + '</td><td class="small">' + esc(x.programme) + (x.level ? ', L' + esc(x.level) : '') + (x.yearGroup ? '<br>' + esc(x.yearGroup) : '') + '</td>' +
        '<td class="small">' + esc(x.phone) + (x.email ? '<br>' + esc(x.email) : '') + '</td><td>' + (x.hasPassword ? 'Yes' : '<span class="muted">No</span>') + '</td><td class="num">' + x.courses + '</td><td class="num">' + x.results + '</td></tr>').join('') +
      '</tbody></table></div><div class="dup-foot"><button class="btn btn-primary btn-sm" data-merge="' + i + '">Keep the ticked record, merge the others into it</button></div></div>';
    $('.modal', m.el).innerHTML = '<div class="modal-head"><div><h2>Duplicates on the register</h2><p class="muted small">Records that share a Student ID (ignoring spaces, slashes and dashes), a phone number or an email. Merging keeps one record and moves the others\' class lists, quiz results and gradebook marks onto it, then deletes them.</p></div><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
      (groups.length ? '<div class="alert alert-info">' + plural(groups.length, 'group') + ' found.' + (sameId.length ? ' ' + plural(sameId.length, 'group shares', 'groups share') + ' the same Student ID, so each is certainly one student: you can merge those in one step. Check the others one by one: two students can share a phone.' : ' None share a Student ID, so check each group before merging: two students can share a phone.') + '</div>' +
        (sameId.length ? '<p><button class="btn btn-primary" id="mall">Merge all ' + sameId.length + ' with the same Student ID</button></p>' : '') +
        '<div class="dup-list">' + groups.map(card).join('') + '</div>'
        : '<div class="empty"><h3>No duplicates</h3><p>Every student on the register has their own Student ID, phone number and email.</p></div>') +
      '<div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>';
    const done = (r, what) => { toast(plural(r.merged, 'record') + ' merged' + what + '.'); m.close(); route(); };
    if ($('#mall', m.el)) $('#mall', m.el).addEventListener('click', async e => {
      if (!(await confirmBox('Merge ' + plural(sameId.length, 'group'), 'For each group, the record the student signed up with (or the most used one) is kept. The others are folded into it and deleted. This cannot be undone.', 'Merge'))) return;
      await busy(e.currentTarget, async () => { try { done(await api('register.merge', { all: true }), ''); } catch (err) { toast(err.message, true); } });
    });
    $$('[data-merge]', m.el).forEach(b => b.addEventListener('click', async () => {
      const i = Number(b.dataset.merge), g = groups[i], keep = ($('input[name=k' + i + ']:checked', m.el) || {}).value;
      const kept = g.members.find(x => x.id === keep), others = g.members.filter(x => x.id !== keep);
      if (!(await confirmBox('Merge into ' + kept.studentId, 'Keep <b>' + esc(kept.studentId + ' ' + kept.fullName) + '</b> and merge ' + others.map(x => '<b>' + esc(x.studentId + ' ' + x.fullName) + '</b>').join(', ') + ' into it. Their class lists, results and marks move to ' + esc(kept.studentId) + ', and their records are deleted. This cannot be undone.' + (g.sameId ? '' : ' Only do this if they are really the same student.'), 'Merge', true, g.sameId ? '' : 'MERGE'))) return;
      await busy(b, async () => { try { done(await api('register.merge', { keepId: keep, removeIds: others.map(x => x.id) }), ' into ' + kept.studentId); } catch (err) { toast(err.message, true); } });
    }));
  }

  /* ---------- add students from the register to a course */
  async function fromRegisterDialog(course, roster) {
    const m = modal(loading, { wide: true });
    let data, progs;
    try { [data, progs] = await Promise.all([api('register.list'), programmes()]); } catch (e) { $('.modal', m.el).innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div><div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>'; return; }
    const onList = new Set(roster.map(s => sidKey(s.studentId)));
    const F = { programmeId: course.programmeId || '', level: levelOf(course), yearGroup: '', q: '' };
    const sel = new Set();
    const list = data.students.filter(s => s.status === 'active').sort((a, b) => natCmp(a.studentId, b.studentId));
    $('.modal', m.el).innerHTML = '<div class="modal-head"><div><h2>Add students to ' + esc(course.code) + '</h2><p class="muted small">Filters start at this course\'s programme and level. Students already on the class list are greyed out.</p></div><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
      '<div class="toolbar"><select id="ap" style="max-width:260px">' + opts(progs.map(p => [p.id, p.name]), F.programmeId, 'All programmes') + '</select><select id="al" style="max-width:150px">' + levelOpts(F.level, 'All levels') + '</select>' +
      '<select id="ay" style="max-width:180px">' + opts(data.yearGroups, '', 'All year groups') + '</select><input type="search" class="grow" id="aq" placeholder="Search"></div>' +
      '<div class="toolbar"><label class="check" style="margin:0"><input type="checkbox" id="aall"><span>Select all shown</span></label><span class="muted small" id="ac"></span></div>' +
      '<div class="table-wrap" style="max-height:48vh;overflow:auto"><table class="t" id="atb"><tbody></tbody></table></div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="ago" disabled>Add to class list</button></div>';
    const shown = () => list.filter(s => (!F.programmeId || s.programmeId === F.programmeId) && (!F.level || s.level === F.level) && (!F.yearGroup || s.yearGroup === F.yearGroup) &&
      (!F.q || (s.studentId + ' ' + s.fullName).toLowerCase().includes(F.q.toLowerCase())));
    const draw = () => {
      const rows = shown(), addable = rows.filter(s => !onList.has(sidKey(s.studentId)));
      $('#atb tbody', m.el).innerHTML = rows.map(s => { const on = onList.has(sidKey(s.studentId)); return '<tr' + (on ? ' class="muted"' : '') + '><td style="width:36px"><input type="checkbox" data-a="' + s.id + '"' + (on ? ' disabled checked' : sel.has(s.id) ? ' checked' : '') + ' aria-label="Select ' + esc(s.fullName) + '"></td><td><b>' + esc(s.studentId) + '</b></td><td>' + esc(s.fullName) + (on ? ' <span class="small">(already on the class list)</span>' : '') + '</td><td class="small">' + esc(s.programme) + '</td><td>L' + esc(s.level) + '</td><td class="small">' + esc(s.yearGroup) + '</td></tr>'; }).join('') ||
        '<tr><td><div class="empty"><h3>No students match</h3><p>Change the filters. Students must be registered and active.</p></div></td></tr>';
      $('#ac', m.el).textContent = rows.length + ' shown · ' + sel.size + ' selected';
      $('#ago', m.el).disabled = !sel.size;
      $('#aall', m.el).checked = addable.length > 0 && addable.every(s => sel.has(s.id));
    };
    $('#ap', m.el).addEventListener('change', e => { F.programmeId = e.target.value; draw(); });
    $('#al', m.el).addEventListener('change', e => { F.level = e.target.value; draw(); });
    $('#ay', m.el).addEventListener('change', e => { F.yearGroup = e.target.value; draw(); });
    $('#aq', m.el).addEventListener('input', e => { F.q = e.target.value.trim(); draw(); });
    $('#aall', m.el).addEventListener('change', e => { shown().filter(s => !onList.has(sidKey(s.studentId))).forEach(s => { if (e.target.checked) sel.add(s.id); else sel.delete(s.id); }); draw(); });
    $('#atb', m.el).addEventListener('change', e => { const c = e.target.closest('[data-a]'); if (!c) return; if (c.checked) sel.add(c.dataset.a); else sel.delete(c.dataset.a); draw(); });
    $('#ago', m.el).addEventListener('click', async e => {
      await busy(e.currentTarget, async () => {
        try {
          const r = await api('course.addFromRegister', { courseId: course.id, ids: [...sel] }); m.close();
          toast(plural(r.added, 'student') + ' added to ' + course.code + (r.updated ? ', ' + r.updated + ' updated' : '') + '.' + (r.skipped && r.skipped.length ? ' Skipped as duplicates: ' + r.skipped.slice(0, 3).join('; ') + (r.skipped.length > 3 ? ' and ' + (r.skipped.length - 3) + ' more' : '') + '.' : ''), r.skipped && r.skipped.length ? 'warn' : false);
          route();
        }
        catch (err) { toast(err.message, true); }
      });
    });
    draw();
  }

  /* ------------------------------------------------------------------ profile */
  function viewProfile() {
    const me = state.me;
    const main = shell('profile', '');
    main.innerHTML = '<div class="page-head"><div><h1>My account</h1><p>Your details appear on exam pages and on emails from the portal.</p></div></div>' +
      '<div class="panel"><h2>Details</h2><div id="pm"></div><form id="pf"><div class="grid-2"><div class="field"><label class="f" for="t">Title</label><input id="t" name="title" type="text" value="' + esc(me.title) + '"></div>' +
      '<div class="field"><label class="f" for="n">Full name</label><input id="n" name="fullName" type="text" value="' + esc(me.fullName) + '"></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="e">Email</label><input id="e" name="email" type="email" value="' + esc(me.email) + '"></div><div class="field"><label class="f" for="ph">Phone</label><input id="ph" name="phone" type="tel" value="' + esc(me.phone) + '"></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="i">Institution</label><input id="i" name="institution" type="text" value="' + esc(me.institution) + '"></div><div class="field"><label class="f" for="d">Department</label><input id="d" name="department" type="text" value="' + esc(me.department) + '"></div></div>' +
      '<p class="muted small">Username: <b>' + esc(me.username) + '</b> (cannot be changed)</p><button class="btn btn-primary" type="submit">Save details</button></form></div>' +
      '<div class="panel"><h2>Change password</h2><div id="pw"></div><form id="pwf"><div class="grid-3"><div class="field"><label class="f" for="c">Current password</label><input id="c" name="current" type="password" autocomplete="current-password"></div>' +
      '<div class="field"><label class="f" for="np">New password</label><input id="np" name="password" type="password" autocomplete="new-password"></div><div class="field"><label class="f" for="np2">Confirm new password</label><input id="np2" name="confirm" type="password" autocomplete="new-password"></div></div>' +
      '<button class="btn btn-primary" type="submit">Change password</button></form></div>';
    $('#pf').addEventListener('submit', async e => {
      e.preventDefault();
      await busy($('#pf button'), async () => { try { state.me = (await api('me.update', formData(e.target))).me; okBox($('#pm'), 'Details saved.'); } catch (err) { errBox($('#pm'), err.message); } });
    });
    $('#pwf').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (d.password !== d.confirm) return errBox($('#pw'), 'The two new passwords do not match.');
      await busy($('#pwf button'), async () => { try { const r = await api('me.password', d); okBox($('#pw'), r.message); e.target.reset(); } catch (err) { errBox($('#pw'), err.message); } });
    });
  }

  /* ------------------------------------------------------------------ gradebooks */
  const r2 = (x, d) => { const f = Math.pow(10, d || 0); return Math.round(x * f + 1e-9) / f; };
  const scoreVal = v => { if (v === undefined || v === null || String(v).trim() === '') return null; if (String(v).trim().toUpperCase() === 'ABS') return 'ABS'; const n = Number(v); return isFinite(n) ? n : NaN; };
  const gbColumns = cfg => cfg.assignments.map(a => ({ key: a.id, label: a.name, max: a.max, kind: 'a' }))
    .concat([{ key: 'mid', label: 'Mid-semester', max: cfg.midMax, kind: 'mid' }, { key: 'exam', label: 'End of semester', max: cfg.examMax, kind: 'exam' }]);
  const sidKey = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const natCmp = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });

  /** Weighted parts, total and grade for one student. Raw scores stay as typed. */
  function gbCompute(sc, cfg) {
    const d = cfg.decimals || 0;
    const pcts = cfg.assignments.map(a => { const v = scoreVal(sc[a.id]); if (v === null) return cfg.blankIsZero ? 0 : null; if (v === 'ABS') return 0; return isNaN(v) ? null : v / a.max * 100; });
    const got = pcts.filter(p => p !== null);
    const aPct = got.length ? got.reduce((t, p) => t + p, 0) / got.length : null;
    const aW = aPct === null ? null : aPct * cfg.assignWeight / 100;
    const m = scoreVal(sc.mid), e = scoreVal(sc.exam);
    const midW = m === null ? (cfg.blankIsZero ? 0 : null) : m === 'ABS' ? 0 : isNaN(m) ? null : m / cfg.midMax * cfg.midWeight;
    const examW = e === null || (typeof e === 'number' && isNaN(e)) ? null : e === 'ABS' ? 0 : e / cfg.examMax * cfg.examWeight;
    const parts = [aW, midW, examW].filter(p => p !== null);
    const total = parts.length ? (cfg.totalFrom === 'exact' ? r2(parts.reduce((t, p) => t + p, 0), d) : r2(parts.reduce((t, p) => t + r2(p, d), 0), d)) : null;
    let grade = '';
    if (e === null) grade = 'INC';
    else if (e === 'ABS') grade = 'ABS';
    else if (total !== null) { const g = cfg.grades.find(x => total >= x.min); grade = g ? g.grade : ''; }
    return { aW: aW === null ? null : r2(aW, d), midW: midW === null ? null : r2(midW, d), examW: examW === null ? null : r2(examW, d), total, grade };
  }

  let gbAll = false;
  const releaseChip = r => r === 'full' ? '<span class="chip chip-open">Full breakdown</span>' : r === 'total' ? '<span class="chip chip-open">Total and grade</span>' : '<span class="chip chip-draft">Not released</span>';
  async function viewGradebooks() {
    const main = shell('gradebooks', loading);
    let gbs, courses;
    try { [gbs, courses] = await Promise.all([api('gradebook.list', { all: gbAll && can('results.viewAll') }), api('course.list')]); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    gbs = gbs.gradebooks; courses = courses.courses;
    main.innerHTML = '<div class="page-head"><div><h1>Gradebooks and result forms</h1><p>One gradebook per course and semester. Enter assignment, mid-semester and end-of-semester scores, then download the result form for the examination office.</p></div><button class="btn btn-primary" id="newg">New gradebook</button></div>' +
      '<div class="toolbar"><select id="gl" style="max-width:160px">' + levelOpts('', 'All levels') + '</select><select id="gm" style="max-width:190px">' + semOpts('', 'Both semesters') + '</select>' +
      (can('results.viewAll') ? '<label class="check" style="margin:0"><input type="checkbox" id="gall"' + (gbAll ? ' checked' : '') + '><span>All lecturers</span></label>' : '') + '</div><div id="glist"></div>';
    const draw = () => {
      const l = $('#gl').value, m = $('#gm').value, list = gbs.filter(g => (!l || g.level === l) && (!m || g.semester === m));
      $('#glist').innerHTML = list.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>Course</th><th>Academic year</th><th>Level</th><th>Semester</th><th>Class</th><th class="num">Students</th><th class="num">Exam scores entered</th><th>Released to students</th><th>Last change</th></tr></thead><tbody>' +
        list.map(g => '<tr class="click" data-g="' + g.id + '"><td><b>' + esc(g.courseCode) + '</b><br><span class="small muted">' + esc(g.courseTitle) + (g.lecturerName && !g.mine ? ' · ' + esc(g.lecturerName) : '') + '</span></td><td>' + esc(g.year) + '</td><td>Level ' + esc(g.level) + '</td><td>' + esc(g.semester) + '</td><td>' + esc(g.className) + '</td>' +
          '<td class="num">' + g.students + '</td><td class="num">' + g.withExam + (g.students ? ' / ' + g.students : '') + '</td><td>' + releaseChip(g.release) + '</td><td>' + fmtDate(g.updatedAt) + '</td></tr>').join('') + '</tbody></table></div>'
        : '<div class="panel"><div class="empty"><h3>No gradebooks' + (gbs.length ? ' match' : ' yet') + '</h3><p>Create one for a course and semester. Students on the course\'s class list are added automatically.</p></div></div>';
      $$('tr[data-g]').forEach(tr => tr.addEventListener('click', () => { location.hash = '#/gradebook/' + tr.dataset.g; }));
    };
    $('#gl').addEventListener('change', draw); $('#gm').addEventListener('change', draw); draw();
    if ($('#gall')) $('#gall').addEventListener('change', e => { gbAll = e.target.checked; viewGradebooks(); });
    $('#newg').addEventListener('click', () => newGradebookDialog(courses));
  }

  function newGradebookDialog(courses, courseId) {
    if (!courses.length) { toast('Create a course first.', true); location.hash = '#/courses'; return; }
    const first = courses.find(c => c.id === courseId) || courses[0];
    const m = modal('<div class="modal-head"><h2>New gradebook</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="gnm"></div>' +
      '<form id="gnf"><div class="field"><label class="f" for="gc">Course</label><select id="gc" name="courseId">' + courses.map(c => '<option value="' + c.id + '"' + (c.id === first.id ? ' selected' : '') + '>' + esc(c.code + ' · ' + c.title) + '</option>').join('') + '</select></div>' +
      '<div class="grid-3"><div class="field"><label class="f" for="gy">Academic year</label><input id="gy" name="year" type="text" value="' + esc(thisYear()) + '" required></div>' +
      '<div class="field"><label class="f" for="gs">Semester</label><select id="gs" name="semester" required>' + semOpts(first.semester || '', 'Choose') + '</select></div>' +
      '<div class="field"><label class="f" for="glv">Level</label><select id="glv" name="level" required>' + levelOpts(levelOf(first), 'Choose') + '</select></div></div>' +
      '<div class="field"><label class="f" for="gcl">Class <span class="hint">(printed after CLASS: on the form; optional)</span></label><input id="gcl" name="className" type="text" placeholder="e.g. BSc EHS Level 200"></div>' +
      '<p class="muted small">The usual weighting is set for you: assignments 20%, mid-semester 20%, end of semester 60%. You can change it, the number of assignments and the grade scale under Setup.</p>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Create gradebook</button></div></form>');
    $('#gc', m.el).addEventListener('change', e => { const c = courses.find(x => x.id === e.target.value), lv = levelOf(c); if (lv) $('#glv', m.el).value = lv; if (c && c.semester) $('#gs', m.el).value = c.semester; });
    $('#gnf', m.el).addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      await busy($('#gnf button[type=submit]', m.el), async () => {
        try { const r = await api('gradebook.save', d); m.close(); location.hash = '#/gradebook/' + r.id; }
        catch (err) { errBox($('#gnm', m.el), err.message); }
      });
    });
  }

  let gbDirty = false;
  window.addEventListener('beforeunload', e => { if (gbDirty) { e.preventDefault(); e.returnValue = ''; } });

  async function viewGradebook(id, tab) {
    tab = tab || 'scores';
    const main = shell('gradebooks', loading);
    let data;
    try { data = await api('gradebook.get', { id }); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const gb = data.gradebook;
    gbDirty = false;
    main.innerHTML = '<div class="crumb"><a href="#/gradebooks">Gradebooks</a> / ' + esc(gb.courseCode) + '</div>' +
      '<div class="page-head"><div><h1>' + esc(gb.courseCode + ' · ' + gb.courseTitle) + '</h1><p>' + esc(gb.year) + ' · ' + esc(gb.semester) + ' Semester · Level ' + esc(gb.level) + (gb.className ? ' · ' + esc(gb.className) : '') + '</p></div>' +
      '<div class="row-actions">' + (gb.readOnly ? '' : '<button class="btn btn-ghost" id="gdel">Delete</button>') + '<button class="btn btn-primary" id="gxl">Download result form</button></div></div>' +
      (gb.readOnly ? '<div class="alert alert-info">Kept by ' + esc(gb.lecturerName) + '. You can view it and download the result form, but not change it.</div>'
        : '<div class="release-bar"><label for="grel"><b>Release to students</b></label><select id="grel">' + opts([['none', 'Not released (students see nothing)'], ['total', 'Total, grade and your note'], ['full', 'Full breakdown: every score, total, grade and note']], gb.release) + '</select>' +
          '<button class="btn btn-ghost btn-sm" id="gmail" hidden>Email the rest</button><span class="small muted" id="grelnote">' + (gb.release !== 'none' && gb.releasedAt ? 'Released ' + fmtDate(gb.releasedAt) + '. Students see changes as soon as you save scores. ' + esc(noticeText(gb.notice)) : 'Students cannot see anything until you release.') + '</span></div>') +
      '<nav class="tabs"><a href="#/gradebook/' + id + '/scores" class="' + (tab === 'scores' ? 'on' : '') + '">Scores</a>' + (gb.readOnly ? '' : '<a href="#/gradebook/' + id + '/setup" class="' + (tab === 'setup' ? 'on' : '') + '">Setup, weights and grades</a>') + '</nav><div id="tab"></div>';
    const el = $('#tab');
    const rows = data.rows.map(r => ({ studentId: r.studentId, fullName: r.fullName, onList: r.onList, saved: r.saved, note: r.note || '', scores: Object.assign({}, r.scores) })).sort((a, b) => natCmp(a.studentId, b.studentId));
    if ($('#grel')) $('#grel').addEventListener('change', async e => {
      const v = e.target.value;
      if (v !== 'none' && gbDirty) { e.target.value = gb.release; return toast('Save the scores first, then release.', true); }
      const after = r => {
        if (!r) { e.target.value = gb.release; return; }
        gb.release = r.release; gb.releasedAt = Date.now(); if (r.notice) gb.notice = r.notice;
        $('#grelnote').textContent = r.release === 'none' ? 'Results are hidden from students.' : 'Released just now. Students see changes as soon as you save scores. ' + noticeText(gb.notice);
        drawGbMail();
      };
      if (v === 'none') { try { after(await api('results.release', { kind: 'gradebook', id: gb.id, release: 'none' })); toast('Results hidden from students.'); } catch (err) { toast(err.message, true); e.target.value = gb.release; } return; }
      releaseDialog('gradebook', gb.id, v, gb.notice, after);
    });
    const drawGbMail = () => {
      const b = $('#gmail'); if (!b) return;
      const w = gb.release !== 'none' && gb.notice && gb.notice.waiting;
      b.hidden = !w; b.textContent = 'Email the rest (' + (w || 0) + ')';
    };
    if ($('#gmail')) { $('#gmail').addEventListener('click', e => busy(e.currentTarget, () => emailRest('gradebook', gb.id, r => { gb.notice = r.notice; $('#grelnote').textContent = 'Released. ' + noticeText(gb.notice); drawGbMail(); }))); drawGbMail(); }
    $('#gxl').addEventListener('click', () => {
      if (gbDirty) return toast('Save the scores first, then download.', true);
      exportResultForm(gb, rows);
    });
    if ($('#gdel')) $('#gdel').addEventListener('click', async () => {
      const typed = await confirmBox('Delete this gradebook?', 'All scores in it will be deleted. Quiz results are not affected.', 'Delete gradebook', true, gb.courseCode);
      if (!typed) return;
      try { await api('gradebook.delete', { id }); gbDirty = false; toast('Gradebook deleted.'); location.hash = '#/gradebooks'; } catch (e) { toast(e.message, true); }
    });
    if (tab === 'setup' && !gb.readOnly) gbSetup(el, gb, rows, data.quizzes); else gbScores(el, gb, rows, data.quizzes);
  }

  function gbScores(el, gb, rows, quizzes) {
    const cfg = gb.config, cols = gbColumns(cfg), d = cfg.decimals, RO = !!gb.readOnly;
    const wsum = cfg.assignWeight + cfg.midWeight + cfg.examWeight;
    const fmt = v => (v === null || v === undefined ? '' : String(v));
    const head = '<tr><th rowspan="2" class="stick">Student ID</th><th rowspan="2" class="stick2">Full name</th>' +
      (cfg.assignments.length ? '<th colspan="' + (cfg.assignments.length + 1) + '" class="grp">Assignments</th>' : '') +
      '<th colspan="2" class="grp">Mid-semester</th><th colspan="2" class="grp">End of semester</th><th rowspan="2" class="num">Total<br><span class="small">/100</span></th><th rowspan="2">Grade</th><th rowspan="2">Note</th><th rowspan="2"></th></tr><tr>' +
      cfg.assignments.map(a => '<th class="num">' + esc(a.name) + '<br><span class="small">/' + a.max + '</span></th>').join('') +
      (cfg.assignments.length ? '<th class="num w">' + cfg.assignWeight + '%</th>' : '') +
      '<th class="num">Score<br><span class="small">/' + cfg.midMax + '</span></th><th class="num w">' + cfg.midWeight + '%</th>' +
      '<th class="num">Score<br><span class="small">/' + cfg.examMax + '</span></th><th class="num w">' + cfg.examWeight + '%</th></tr>';
    const links = {};
    (cfg.assignments || []).forEach(a => { if (a.quiz) links[a.id] = a.quiz; });
    if (cfg.midQuiz) links.mid = cfg.midQuiz;
    const quizTitle = id => ((quizzes || []).find(q => q.id === id) || {}).title || 'a quiz';
    const cellCls = (r, k) => !links[k] ? '' : (r.scores._m && r.scores._m[k]) ? ' manual' : ' linked';
    const cellTip = (r, k) => !links[k] ? '' : (r.scores._m && r.scores._m[k]) ? ' title="Typed over the score from ' + esc(quizTitle(links[k])) + '. Clear the cell to use the quiz score again."' : ' title="From ' + esc(quizTitle(links[k])) + '"';
    const rowHtml = (r, i) => {
      const c = gbCompute(r.scores, cfg);
      const inp = col => '<td class="in' + cellCls(r, col.key) + '"' + cellTip(r, col.key) + '><input class="sc" data-r="' + i + '" data-k="' + col.key + '" value="' + esc(fmt(r.scores[col.key])) + '" inputmode="decimal" autocomplete="off" aria-label="' + esc(col.label + ' for ' + r.fullName) + '"' + (RO ? ' disabled' : '') + '></td>';
      return '<tr data-i="' + i + '" data-text="' + esc((r.studentId + ' ' + r.fullName).toLowerCase()) + '"><td class="stick"><b>' + esc(r.studentId) + '</b></td><td class="stick2">' + esc(r.fullName) + (r.onList ? '' : ' <span class="small muted" title="Not on the current class list">(not on class list)</span>') + '</td>' +
        cfg.assignments.map(a => inp(cols.find(x => x.key === a.id))).join('') + (cfg.assignments.length ? '<td class="num w" data-o="aW">' + fmt(c.aW) + '</td>' : '') +
        inp(cols.find(x => x.key === 'mid')) + '<td class="num w" data-o="midW">' + fmt(c.midW) + '</td>' +
        inp(cols.find(x => x.key === 'exam')) + '<td class="num w" data-o="examW">' + fmt(c.examW) + '</td>' +
        '<td class="num tot" data-o="total">' + fmt(c.total) + '</td><td data-o="grade"><span class="grade g-' + esc(c.grade.replace('+', 'p')) + '">' + esc(c.grade) + '</span></td>' +
        '<td><button class="btn btn-ghost btn-sm note-btn' + (r.note ? ' has' : '') + '" data-note="' + i + '" title="' + esc(r.note || 'Add a note for this student') + '"' + (RO && !r.note ? ' disabled' : '') + '>' + (r.note ? '&#9998; Note' : (RO ? '' : '+ Note')) + '</button></td>' +
        '<td>' + (RO ? '' : '<button class="icon-btn sm" data-rm="' + i + '" aria-label="Remove ' + esc(r.fullName) + ' from this gradebook" title="Remove from this gradebook">&times;</button>') + '</td></tr>';
    };
    el.innerHTML = (wsum !== 100 ? '<div class="alert alert-err">The weights add up to ' + wsum + '%, not 100%. Fix them under Setup.</div>' : '') +
      '<div class="stats" id="gstats"></div>' +
      '<div class="toolbar"><input type="search" class="grow" id="gq" placeholder="Search by name or Student ID">' +
      (RO ? '' : '<button class="btn btn-ghost btn-sm" id="gquiz"' + (quizzes.length ? '' : ' disabled title="No quizzes in this course yet"') + '>Fill a column from a quiz</button>' +
      '<button class="btn btn-ghost btn-sm" id="gimp">Import scores</button><button class="btn btn-ghost btn-sm" id="gent">Download score entry sheet</button><button class="btn btn-ghost btn-sm" id="gadd">Add a student</button>') + '</div>' +
      (RO ? '' : '<p class="muted small" style="margin:-4px 0 10px">Type a score or <b>ABS</b> for absent. Enter moves down. You can paste a column copied from Excel into the first cell. An empty end-of-semester score shows as <b>INC</b> (incomplete). Notes are shown to the student once you release results.</p>') +
      '<div class="table-wrap gb-wrap"><table class="t gb" id="gbt"><thead>' + head + '</thead><tbody>' + rows.map(rowHtml).join('') + '</tbody></table></div>' +
      (rows.length ? '' : '<div class="panel"><div class="empty"><h3>No students</h3><p>Add the class list to the course, or import scores from a file with Student IDs and names.</p></div></div>') +
      (RO ? '' : '<div class="savebar"><span class="note" id="gnote">All scores saved.</span><button class="btn btn-primary" id="gsave">Save scores</button></div>');

    const table = $('#gbt', el);
    const stats = () => {
      const done = rows.filter(r => scoreVal(r.scores.exam) !== null);
      const comp = done.map(r => gbCompute(r.scores, cfg)).filter(c => c.total !== null && c.grade !== 'ABS');
      const avg = comp.length ? comp.reduce((t, c) => t + c.total, 0) / comp.length : 0;
      const dist = {};
      comp.forEach(c => { dist[c.grade] = (dist[c.grade] || 0) + 1; });
      const failG = cfg.grades[cfg.grades.length - 1].grade;
      $('#gstats', el).innerHTML = '<div class="stat"><b>' + rows.length + '</b><span>students</span></div><div class="stat"><b>' + done.length + '</b><span>end-of-semester scores entered</span></div>' +
        '<div class="stat"><b>' + (comp.length ? num(avg, 1) : '–') + '</b><span>average total</span></div>' +
        '<div class="stat"><b>' + (comp.length ? Math.round(comp.filter(c => c.grade !== failG).length / comp.length * 100) + '%' : '–') + '</b><span>passed</span></div>' +
        '<div class="stat wide"><div class="dist">' + cfg.grades.map(g => '<span class="grade g-' + esc(g.grade.replace('+', 'p')) + '">' + esc(g.grade) + ' <b>' + (dist[g.grade] || 0) + '</b></span>').join('') + '</div><span>grade distribution</span></div>';
    };
    const setDirty = v => { if (RO) return; gbDirty = v; $('#gnote', el).textContent = v ? 'You have unsaved changes.' : 'All scores saved.'; $('#gnote', el).classList.toggle('need', v); };
    $$('[data-note]', table).forEach(b => b.addEventListener('click', () => {
      const r = rows[Number(b.dataset.note)];
      const m = modal('<div class="modal-head"><div><h2>Note for ' + esc(r.fullName) + '</h2><p class="muted small">' + esc(r.studentId) + (RO ? '' : ' · shown to the student in their portal once you release results') + '</p></div><button class="icon-btn" data-close aria-label="Close">&times;</button></div>' +
        (RO ? '<p>' + esc(r.note) + '</p><div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>'
          : '<textarea id="gn" maxlength="500" style="min-height:110px" placeholder="e.g. Good improvement since the mid-semester. See me about Section B.">' + esc(r.note) + '</textarea><p class="hint">Up to 500 characters.</p>' +
            '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="gnok">Keep note</button></div>'));
      if (!RO) $('#gnok', m.el).addEventListener('click', () => { r.note = $('#gn', m.el).value.trim(); m.close(); b.classList.toggle('has', !!r.note); b.innerHTML = r.note ? '&#9998; Note' : '+ Note'; b.title = r.note || 'Add a note for this student'; setDirty(true); toast('Note kept. Save scores to store it.'); });
    }));
    const validate = (inp) => {
      const col = cols.find(c => c.key === inp.dataset.k), v = scoreVal(inp.value);
      const bad = v !== null && v !== 'ABS' && (isNaN(v) || v < 0 || v > col.max);
      inp.classList.toggle('bad', bad);
      inp.title = bad ? 'Enter a number from 0 to ' + col.max + ', or ABS' : '';
      return !bad;
    };
    const refreshRow = i => {
      const tr = $('tr[data-i="' + i + '"]', table); if (!tr) return;
      const c = gbCompute(rows[i].scores, cfg);
      ['aW', 'midW', 'examW', 'total'].forEach(k => { const td = $('[data-o="' + k + '"]', tr); if (td) td.textContent = fmt(c[k]); });
      $('[data-o="grade"]', tr).innerHTML = '<span class="grade g-' + esc(c.grade.replace('+', 'p')) + '">' + esc(c.grade) + '</span>';
    };
    const setScore = (i, k, raw, fromQuiz) => {
      const v = String(raw == null ? '' : raw).trim(), sc = rows[i].scores;
      if (links[k] && !fromQuiz) {
        sc._m = sc._m || {};
        if (v === '') {   // back to the quiz score
          delete sc._m[k];
          const q = gb.linked && gb.linked[k] && gb.linked[k][String(rows[i].studentId).toUpperCase()];
          if (q !== undefined) { sc[k] = q; const t = $('input.sc[data-r="' + i + '"][data-k="' + k + '"]', table); if (t) setTimeout(() => { t.value = fmt(q); }, 0); } else delete sc[k];
        } else { sc._m[k] = 1; sc[k] = /^abs$/i.test(v) ? 'ABS' : v; }
        const td = $('input.sc[data-r="' + i + '"][data-k="' + k + '"]', table); if (td) { const cell = td.closest('td'); cell.className = 'in' + cellCls(rows[i], k); cell.title = ''; }
        if (!Object.keys(sc._m).length) delete sc._m;
        return;
      }
      if (v === '') delete sc[k]; else sc[k] = /^abs$/i.test(v) ? 'ABS' : v;
    };
    $$('input.sc', table).forEach(validate);
    table.addEventListener('input', e => {
      const inp = e.target.closest('input.sc'); if (!inp) return;
      const i = Number(inp.dataset.r);
      setScore(i, inp.dataset.k, inp.value); validate(inp); refreshRow(i); setDirty(true); stats();
    });
    const visibleRows = () => $$('tbody tr', table).filter(tr => tr.style.display !== 'none').map(tr => Number(tr.dataset.i));
    const focusCell = (i, k) => { const t = $('input.sc[data-r="' + i + '"][data-k="' + k + '"]', table); if (t) { t.focus(); t.select(); } };
    table.addEventListener('keydown', e => {
      const inp = e.target.closest('input.sc'); if (!inp) return;
      if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const vis = visibleRows(), pos = vis.indexOf(Number(inp.dataset.r));
      const nxt = vis[pos + (e.key === 'ArrowUp' ? -1 : 1)];
      if (nxt !== undefined) focusCell(nxt, inp.dataset.k);
    });
    table.addEventListener('paste', e => {
      const inp = e.target.closest('input.sc'); if (!inp) return;
      const text = (e.clipboardData || window.clipboardData).getData('text');
      if (!/[\t\n]/.test(text.trim())) return;
      e.preventDefault();
      const grid = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
      const vis = visibleRows(), start = vis.indexOf(Number(inp.dataset.r)), keys = cols.map(c => c.key), k0 = keys.indexOf(inp.dataset.k);
      let n = 0;
      grid.forEach((line, ri) => {
        const i = vis[start + ri]; if (i === undefined) return;
        line.forEach((cell, ci) => {
          const k = keys[k0 + ci]; if (!k) return;
          setScore(i, k, cell);
          const t = $('input.sc[data-r="' + i + '"][data-k="' + k + '"]', table);
          if (t) { t.value = rows[i].scores[k] == null ? '' : rows[i].scores[k]; validate(t); }
          n++;
        });
        refreshRow(i);
      });
      setDirty(true); stats(); toast(plural(n, 'score') + ' pasted.');
    });
    if (RO) {
      $('#gq', el).addEventListener('input', e => { const v = e.target.value.toLowerCase().trim(); $$('tbody tr', table).forEach(tr => { tr.style.display = !v || tr.dataset.text.includes(v) ? '' : 'none'; }); });
      stats(); return;
    }
    $('#gq', el).addEventListener('input', e => { const v = e.target.value.toLowerCase().trim(); $$('tbody tr', table).forEach(tr => { tr.style.display = !v || tr.dataset.text.includes(v) ? '' : 'none'; }); });
    $$('[data-rm]', table).forEach(b => b.addEventListener('click', async () => {
      const r = rows[Number(b.dataset.rm)];
      if (!(await confirmBox('Remove ' + r.fullName + '?', 'Their scores in this gradebook are removed when you save. The class list is not changed.', 'Remove', true))) return;
      rows.splice(Number(b.dataset.rm), 1); gbDirty = true; gbScores(el, gb, rows, quizzes); setDirty(true);
    }));
    $('#gadd', el).addEventListener('click', () => {
      const m = modal('<div class="modal-head"><h2>Add a student to this gradebook</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="gam"></div>' +
        '<form id="gaf"><div class="grid-2"><div class="field"><label class="f" for="gai">Student ID / Index No.</label><input id="gai" name="studentId" required></div><div class="field"><label class="f" for="gan">Full name</label><input id="gan" name="fullName" required></div></div>' +
        '<p class="muted small">Use this for a student who wrote the paper but is not on the class list. To let them sign in to quizzes, add them to the course class list instead.</p>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Add</button></div></form>');
      $('#gaf', m.el).addEventListener('submit', e => {
        e.preventDefault(); const d = formData(e.target);
        if (rows.some(r => r.studentId.toUpperCase() === d.studentId.toUpperCase())) return errBox($('#gam', m.el), 'That Student ID is already in the gradebook.');
        rows.push({ studentId: d.studentId.toUpperCase(), fullName: d.fullName.toUpperCase() === d.fullName ? d.fullName : d.fullName, onList: false, saved: false, scores: {} });
        rows.sort((a, b) => natCmp(a.studentId, b.studentId)); m.close(); gbScores(el, gb, rows, quizzes); setDirty(true);
      });
    });
    $('#gquiz', el).addEventListener('click', () => quizToColumnDialog(gb, rows, quizzes, () => { gbScores(el, gb, rows, quizzes); setDirty(true); }));
    $('#gimp', el).addEventListener('click', () => importScoresDialog(gb, rows, () => { rows.sort((a, b) => natCmp(a.studentId, b.studentId)); gbScores(el, gb, rows, quizzes); setDirty(true); }));
    $('#gent', el).addEventListener('click', () => downloadSheet(safeName(gb.courseCode + '_' + gb.year + '_' + gb.semester) + '_score_entry.xlsx', [{ name: 'Scores', widths: [20, 34].concat(cols.map(() => 16)),
      rows: [['Student ID', 'Full name'].concat(cols.map(c => c.label + ' (out of ' + c.max + ')'))].concat(rows.map(r => [r.studentId, r.fullName].concat(cols.map(c => { const v = r.scores[c.key]; return v == null ? '' : (isNaN(Number(v)) ? v : Number(v)); })))) }]));
    $('#gsave', el).addEventListener('click', async e => {
      const bad = $$('input.sc.bad', table);
      if (bad.length) { bad[0].focus(); return toast(plural(bad.length, 'score') + ' cannot be saved. Each must be a number within the maximum, or ABS.', true); }
      await busy(e.currentTarget, async () => {
        try {
          const r = await api('gradebook.saveMarks', { id: gb.id, rows: rows.map(x => ({ studentId: x.studentId, fullName: x.fullName, scores: x.scores, note: x.note || '' })) });
          rows.forEach(x => { x.saved = true; }); setDirty(false); toast(plural(r.saved, 'student') + ' saved.');
        } catch (err) { toast(err.message, true); }
      });
    });
    setDirty(gbDirty); stats();
  }

  function quizToColumnDialog(gb, rows, quizzes, done) {
    const cols = gbColumns(gb.config);
    const guess = q => q.category === 'mid' ? 'mid' : q.category === 'exam' ? 'exam' : (cols.find(c => c.kind === 'a' && !rows.some(r => r.scores[c.key] != null)) || cols[0]).key;
    const m = modal('<div class="modal-head"><h2>Fill a column from a quiz</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="qcm"></div>' +
      '<div class="field"><label class="f" for="qcq">Quiz</label><select id="qcq">' + quizzes.map(q => '<option value="' + q.id + '">' + esc(q.title + (periodText(q) ? ' (' + periodText(q) + ')' : '') + ' · ' + q.status) + '</option>').join('') + '</select></div>' +
      '<div class="field"><label class="f" for="qcc">Put the scores in</label><select id="qcc">' + cols.map(c => '<option value="' + c.key + '">' + esc(c.label) + ' (out of ' + c.max + ')</option>').join('') + '</select></div>' +
      '<p class="muted small">Each student\'s quiz percentage is converted to the column\'s maximum. Students who did not submit the quiz keep what is already in the column.</p>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="qcgo">Fill column</button></div>');
    const sync = () => { const q = quizzes.find(x => x.id === $('#qcq', m.el).value); if (q) $('#qcc', m.el).value = guess(q); };
    $('#qcq', m.el).addEventListener('change', sync); sync();
    $('#qcgo', m.el).addEventListener('click', async e => {
      const col = cols.find(c => c.key === $('#qcc', m.el).value);
      await busy(e.currentTarget, async () => {
        try {
          const r = await api('gradebook.quizScores', { id: gb.id, quizId: $('#qcq', m.el).value, max: col.max });
          let n = 0;
          rows.forEach(x => { const v = r.scores[x.studentId.toUpperCase()]; if (v !== undefined) { x.scores[col.key] = String(v); n++; } });
          m.close(); done(); toast(n + ' of ' + rows.length + ' students filled from "' + r.quizTitle + '". Save to keep them.');
        } catch (err) { errBox($('#qcm', m.el), err.message); }
      });
    });
  }

  function importScoresDialog(gb, rows, done) {
    const cols = gbColumns(gb.config);
    let grid = [], hdr = -1, idCol = 0, nameCol = -1, map = {};
    const m = modal('<div class="modal-head"><h2>Import scores</h2><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div id="ism"></div>' +
      '<p class="muted">Use the score entry sheet you downloaded, or any sheet with a <b>Student ID</b> (or Index No.) column and score columns. Students are matched by Student ID.</p>' +
      '<div class="dropzone" id="idz" tabindex="0"><b>Choose an Excel or CSV file</b><br><span class="muted small">or drop it here</span></div>' +
      '<p style="text-align:center;margin:10px 0" class="muted">or paste rows copied from Excel (Student ID first)</p><textarea id="ipt" placeholder="SOHAEHSS230001&#9;76&#10;SOHAEHSS230002&#9;36"></textarea>' +
      '<div id="imap" style="margin-top:12px"></div><div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="igo" disabled>Put scores in the gradebook</button></div>', { wide: true });
    const norm = s => String(s == null ? '' : s).toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9+]+/g, ' ').trim();
    const guessCol = h => {
      const t = norm(h); if (!t) return '';
      const exact = cols.find(c => norm(c.label) === t); if (exact) return exact.key;
      if (/mid/.test(t)) return 'mid';
      if (/end|exam|final|script/.test(t)) return 'exam';
      const a = t.match(/^(?:assignment|assign|asg|a)\s*(\d+)$/); if (a) { const c = cols.filter(x => x.kind === 'a')[Number(a[1]) - 1]; if (c) return c.key; }
      return '';
    };
    const analyse = g => {
      grid = g.filter(r => r.some(c => String(c).trim() !== ''));
      hdr = grid.findIndex(r => r.some(c => /student\s*id|index|^id$|reg/i.test(String(c).trim())));
      const header = hdr >= 0 ? grid[hdr].map(String) : [];
      idCol = hdr >= 0 ? header.findIndex(c => /student\s*id|index|^id$|reg/i.test(c.trim())) : 0;
      nameCol = hdr >= 0 ? header.findIndex(c => /name/i.test(c)) : -1;
      const body = grid.slice(hdr + 1);
      const width = Math.max(0, ...grid.map(r => r.length));
      if (hdr < 0 && width >= 2) { const numeric = body.filter(r => r[1] !== '' && isFinite(Number(r[1]))).length; if (numeric < body.length / 2) nameCol = 1; }
      map = {};
      for (let c = 0; c < width; c++) {
        if (c === idCol || c === nameCol) continue;
        map[c] = hdr >= 0 ? guessCol(header[c]) : (width === 2 || (width === 3 && nameCol === 1) ? 'exam' : '');
      }
      draw();
    };
    const draw = () => {
      const body = grid.slice(hdr + 1), header = hdr >= 0 ? grid[hdr] : [];
      const known = new Set(rows.map(r => r.studentId.toUpperCase()));
      const ids = body.map(r => String(r[idCol] || '').trim().toUpperCase()).filter(Boolean);
      const unknown = ids.filter(x => !known.has(x));
      const sc = Object.keys(map);
      $('#imap', m.el).innerHTML = !grid.length ? '' : '<p><b>' + plural(ids.length, 'row') + ' found.</b> ' + (ids.length - unknown.length) + ' match students in this gradebook' + (unknown.length ? ', ' + unknown.length + ' do not' : '') + '.</p>' +
        (sc.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>Column in your file</th><th>First values</th><th>Put into</th></tr></thead><tbody>' + sc.map(c => '<tr><td>' + esc(header[c] || 'Column ' + (Number(c) + 1)) + '</td><td class="small muted">' + esc(body.slice(0, 3).map(r => r[c]).join(', ')) + '</td><td><select data-map="' + c + '"><option value="">Skip</option>' +
          cols.map(x => '<option value="' + x.key + '"' + (map[c] === x.key ? ' selected' : '') + '>' + esc(x.label) + ' (/' + x.max + ')</option>').join('') + '</select></td></tr>').join('') + '</tbody></table></div>' : '<div class="alert alert-err">No score columns found.</div>') +
        (unknown.length ? '<label class="check" style="margin-top:10px"><input type="checkbox" id="iadd"' + (nameCol >= 0 ? '' : ' disabled') + '><span>Add the ' + unknown.length + ' unmatched students to this gradebook' + (nameCol >= 0 ? '' : ' (needs a name column)') + ': ' + esc(unknown.slice(0, 5).join(', ')) + (unknown.length > 5 ? '…' : '') + '</span></label>' : '');
      $$('[data-map]', m.el).forEach(s => s.addEventListener('change', () => { map[s.dataset.map] = s.value; $('#igo', m.el).disabled = !Object.values(map).some(Boolean); }));
      $('#igo', m.el).disabled = !Object.values(map).some(Boolean);
    };
    const fromFile = async f => { if (!f) return; try { await need('xlsx'); const wb = XLSX.read(await readFile(f), { type: 'array' }); analyse(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' })); } catch (e) { errBox($('#ism', m.el), e.message || 'Could not read that file.'); } };
    const dz = $('#idz', m.el);
    dz.addEventListener('click', async () => fromFile(await pickFile('.xlsx,.xls,.csv')));
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('over'); fromFile(e.dataTransfer.files[0]); });
    $('#ipt', m.el).addEventListener('input', e => analyse(e.target.value.replace(/\r/g, '').split('\n').map(l => l.split(/\t|,(?=\s*[^\s])/).map(c => c.trim()))));
    $('#igo', m.el).addEventListener('click', () => {
      const add = $('#iadd', m.el) && $('#iadd', m.el).checked;
      const byId = {}; rows.forEach(r => { byId[r.studentId.toUpperCase()] = r; });
      let n = 0, bad = 0;
      grid.slice(hdr + 1).forEach(line => {
        const id = String(line[idCol] || '').trim().toUpperCase(); if (!id) return;
        let r = byId[id];
        if (!r && add) { r = { studentId: id, fullName: String(line[nameCol] || '').trim(), onList: false, saved: false, scores: {} }; rows.push(r); byId[id] = r; }
        if (!r) return;
        Object.keys(map).forEach(c => {
          const k = map[c]; if (!k) return;
          const v = String(line[c] == null ? '' : line[c]).trim(); if (v === '') return;
          r.scores[k] = /^abs/i.test(v) ? 'ABS' : v; n++;
          const sv = scoreVal(v), col = cols.find(x => x.key === k);
          if (sv !== 'ABS' && (isNaN(sv) || sv < 0 || sv > col.max)) bad++;
        });
      });
      m.close(); done();
      toast(plural(n, 'score') + ' imported' + (bad ? '; ' + bad + ' need fixing (shown in red)' : '') + '. Save to keep them.', bad > 0);
    });
  }

  function gbSetup(el, gb, rows, quizzes) {
    const c = JSON.parse(JSON.stringify(gb.config));
    quizzes = quizzes || [];
    const quizOpts = sel => '<option value="">Typed in (not linked)</option>' + quizzes.map(q => '<option value="' + esc(q.id) + '"' + (q.id === sel ? ' selected' : '') + '>' + esc(q.title + (periodText(q) ? ' (' + periodText(q) + ')' : '')) + '</option>').join('');
    // Quiz 1 -> Assignment 1 and so on, and the mid-semester quiz -> Mid-semester, preferring quizzes of this gradebook's year and semester
    const suggest = () => {
      const inPeriod = q => (!q.academicYear || q.academicYear === gb.year) && (!q.semester || q.semester === gb.semester);
      const pool = quizzes.filter(inPeriod).concat(quizzes.filter(q => !inPeriod(q)));
      const numOf = t => { const x = String(t).match(/(?:quiz|assignment|test|exercise|class\s*test)\s*#?\s*(\d+)/i); return x ? Number(x[1]) : null; };
      const used = new Set();
      let n = 0;
      c.assignments.forEach((a, i) => {
        const want = numOf(a.name) || i + 1;
        const q = pool.find(q => !used.has(q.id) && q.category !== 'mid' && q.category !== 'exam' && numOf(q.title) === want);
        if (q) { a.quiz = q.id; used.add(q.id); n++; }
      });
      const mid = pool.find(q => q.category === 'mid') || pool.find(q => /mid/i.test(q.title));
      if (mid) { c.midQuiz = mid.id; n++; }
      return n;
    };
    const draw = () => {
      el.innerHTML = '<div id="gsm"></div><form id="gsf" class="panel">' +
        '<div class="set-group"><div><h3>Period</h3><p>Which offering of the course this gradebook is for.</p></div><div>' +
          '<div class="grid-3"><div class="field"><label class="f" for="gy2">Academic year</label><input id="gy2" name="year" value="' + esc(gb.year) + '"></div>' +
          '<div class="field"><label class="f" for="gs2">Semester</label><select id="gs2" name="semester">' + semOpts(gb.semester) + '</select></div>' +
          '<div class="field"><label class="f" for="gl2">Level</label><select id="gl2" name="level">' + levelOpts(gb.level) + '</select></div></div>' +
          '<div class="field"><label class="f" for="gc2">Class</label><input id="gc2" name="className" value="' + esc(gb.className) + '"></div></div></div>' +
        '<div class="set-group"><div><h3>Result form heading</h3><p>Printed at the top of the Excel result form.</p></div><div>' +
          '<div class="field"><label class="f" for="hi">Institution</label><input id="hi" name="institution" value="' + esc(c.institution) + '" placeholder="e.g. Accra School of Hygiene, Korle-Bu"></div>' +
          '<div class="field"><label class="f" for="hp">Programme</label><input id="hp" name="programme" value="' + esc(c.programme) + '" placeholder="e.g. BSc. Environmental Health &amp; Sanitation Programme"></div>' +
          '<div class="grid-3"><div class="field"><label class="f" for="hf">Form title</label><input id="hf" name="formTitle" value="' + esc(c.formTitle) + '"></div>' +
          '<div class="field"><label class="f" for="ht">Tutor</label><input id="ht" name="tutor" value="' + esc(c.tutor) + '"></div>' +
          '<div class="field"><label class="f" for="hc">Credit</label><input id="hc" name="credit" value="' + esc(c.credit) + '"></div></div></div></div>' +
        '<div class="set-group"><div><h3>Assignments</h3><p>Up to 10. Their average makes the assignment part of the score.</p></div><div><div id="asg">' +
          c.assignments.map((a, i) => '<div class="asg-row"><div class="field"><label class="f">Name</label><input data-an="' + i + '" value="' + esc(a.name) + '"></div><div class="field"><label class="f">Marked out of</label><input type="number" min="1" max="1000" data-am="' + i + '" value="' + a.max + '"></div>' +
            '<div class="field"><label class="f">Scores come from</label><select class="link-sel" data-aq="' + i + '">' + quizOpts(a.quiz) + '</select></div><div class="field" style="align-self:end"><button type="button" class="btn btn-ghost btn-sm" data-ad="' + i + '">Remove</button></div></div>').join('') +
          '<div class="field asg-row"><div class="field"><label class="f">Mid-semester</label><input value="Mid-semester" disabled></div><div></div><div class="field"><label class="f">Scores come from</label><select class="link-sel" id="midq">' + quizOpts(c.midQuiz) + '</select></div><div></div></div>' +
          (quizzes.length ? '<p class="muted small">A column linked to a quiz fills itself with each student\'s latest submitted score, converted to the column\'s maximum, and stays up to date. You can still type over a score; clear the cell to go back to the quiz score.</p>' : '<p class="muted small">Create quizzes in this course to link them to columns here.</p>') +
          '</div><div class="row-actions"><button type="button" class="btn btn-ghost btn-sm" id="aadd"' + (c.assignments.length >= 10 ? ' disabled' : '') + '>Add an assignment</button>' +
          (quizzes.length ? '<button type="button" class="btn btn-ghost btn-sm" id="alink">Link quizzes automatically</button>' : '') + '</div></div></div>' +
        '<div class="set-group"><div><h3>Weights</h3><p>How much each part counts. They must add up to 100.</p></div><div>' +
          '<div class="grid-3"><div class="field"><label class="f" for="wa">Assignments (%)</label><input id="wa" name="assignWeight" type="number" min="0" max="100" value="' + c.assignWeight + '"></div>' +
          '<div class="field"><label class="f" for="wm">Mid-semester (%)</label><input id="wm" name="midWeight" type="number" min="0" max="100" value="' + c.midWeight + '"></div>' +
          '<div class="field"><label class="f" for="we">End of semester (%)</label><input id="we" name="examWeight" type="number" min="0" max="100" value="' + c.examWeight + '"></div></div>' +
          '<div class="grid-3"><div></div><div class="field"><label class="f" for="mm">Mid-semester marked out of</label><input id="mm" name="midMax" type="number" min="1" max="1000" value="' + c.midMax + '"></div>' +
          '<div class="field"><label class="f" for="em">End of semester marked out of</label><input id="em" name="examMax" type="number" min="1" max="1000" value="' + c.examMax + '"></div></div><div id="wsum"></div></div></div>' +
        '<div class="set-group"><div><h3>Rounding</h3><p>How the weighted columns and total are worked out.</p></div><div>' +
          '<div class="grid-2"><div class="field"><label class="f" for="rd">Decimal places in weighted columns and total</label><select id="rd" name="decimals">' + opts([['0', 'Whole numbers'], ['1', 'One decimal place'], ['2', 'Two decimal places']], c.decimals) + '</select></div>' +
          '<div class="field"><label class="f" for="rt">Total is</label><select id="rt" name="totalFrom">' + opts([['rounded', 'The sum of the rounded columns (adds up on paper)'], ['exact', 'The exact sum, rounded once']], c.totalFrom) + '</select></div></div>' +
          trow('blankIsZero', c.blankIsZero, 'Count a blank assignment or mid-semester score as zero', 'Off: a blank is left out of the average. The end-of-semester score is never counted as zero when blank; the student is marked INC.') + '</div></div>' +
        '<div class="set-group"><div><h3>Grade scale</h3><p>A total at or above the lowest mark gets that grade. Grade points give students a provisional GPA in their portal; leave them empty to show no GPA.</p></div><div><table class="t grade-t"><thead><tr><th>Grade</th><th>Lowest total</th><th>Grade points</th><th></th></tr></thead><tbody>' +
          c.grades.map((g, i) => '<tr><td><input data-gg="' + i + '" value="' + esc(g.grade) + '" style="max-width:90px"></td><td><input type="number" min="0" max="100" data-gm="' + i + '" value="' + g.min + '" style="max-width:110px"></td><td><input type="number" min="0" max="10" step="0.1" data-gp="' + i + '" value="' + (g.points === '' || g.points == null ? '' : g.points) + '" style="max-width:110px"></td><td><button type="button" class="btn btn-ghost btn-sm" data-gd="' + i + '">Remove</button></td></tr>').join('') +
          '</tbody></table><div class="row-actions" style="margin-top:8px"><button type="button" class="btn btn-ghost btn-sm" id="gadd2">Add a grade</button><button type="button" class="btn btn-ghost btn-sm" id="gdef">Use the default scale</button></div>' +
          '<p class="muted small">Default: A 80–100 (4.0), B+ 75–79 (3.5), B 70–74 (3.0), C+ 65–69 (2.5), C 60–64 (2.0), D+ 55–59 (1.5), D 50–54 (1.0), F below 50 (0).</p></div></div>' +
        '<div class="savebar"><span class="note">Saving does not change any scores you entered.</span><button class="btn btn-primary" type="submit">Save setup</button></div></form>';
      const f = $('#gsf', el);
      const sum = () => { const s = Number(f.assignWeight.value) + Number(f.midWeight.value) + Number(f.examWeight.value); $('#wsum', el).innerHTML = s === 100 ? '' : '<div class="alert alert-err">The weights add up to ' + s + '%. They must add up to 100%.</div>'; };
      ['assignWeight', 'midWeight', 'examWeight'].forEach(n => f[n].addEventListener('input', sum)); sum();
      const pull = () => {
        const d = formData(f);
        ['institution', 'programme', 'formTitle', 'tutor', 'credit'].forEach(k => (c[k] = d[k]));
        ['assignWeight', 'midWeight', 'examWeight', 'midMax', 'examMax', 'decimals'].forEach(k => (c[k] = Number(d[k])));
        c.totalFrom = d.totalFrom; c.blankIsZero = f.blankIsZero.checked;
        c.assignments.forEach((a, i) => { a.name = $('[data-an="' + i + '"]', el).value.trim() || ('Assignment ' + (i + 1)); a.max = Number($('[data-am="' + i + '"]', el).value) || 100; const qs = $('[data-aq="' + i + '"]', el); a.quiz = qs ? qs.value : ''; });
        c.midQuiz = $('#midq', el) ? $('#midq', el).value : '';
        c.grades.forEach((g, i) => { g.grade = $('[data-gg="' + i + '"]', el).value.trim(); g.min = Number($('[data-gm="' + i + '"]', el).value) || 0; const pv = $('[data-gp="' + i + '"]', el).value; g.points = pv === '' ? '' : Number(pv); });
        gb.year = d.year; gb.semester = d.semester; gb.level = d.level; gb.className = d.className;
      };
      if ($('#alink', el)) $('#alink', el).addEventListener('click', () => { pull(); const n = suggest(); draw(); toast(n ? plural(n, 'column') + ' linked. Check the choices, then save the setup.' : 'No quiz titles matched. Choose the quiz for each column yourself.', !n); });
      $('#aadd', el).addEventListener('click', () => { pull(); let n = 1; while (c.assignments.some(a => a.id === 'a' + n)) n++; c.assignments.push({ id: 'a' + n, name: 'Assignment ' + (c.assignments.length + 1), max: 100 }); draw(); });
      $$('[data-ad]', el).forEach(b => b.addEventListener('click', async () => {
        pull(); const a = c.assignments[Number(b.dataset.ad)];
        const has = rows.filter(r => r.scores[a.id] != null && r.scores[a.id] !== '').length;
        if (has && !(await confirmBox('Remove ' + a.name + '?', plural(has, 'student') + ' have a score in it. Those scores are deleted the next time you save scores.', 'Remove', true))) return;
        c.assignments.splice(Number(b.dataset.ad), 1); draw();
      }));
      $('#gadd2', el).addEventListener('click', () => { pull(); c.grades.push({ grade: '', min: 0 }); draw(); });
      $('#gdef', el).addEventListener('click', () => { pull(); c.grades = [[80, 'A', 4], [75, 'B+', 3.5], [70, 'B', 3], [65, 'C+', 2.5], [60, 'C', 2], [55, 'D+', 1.5], [50, 'D', 1], [0, 'F', 0]].map(x => ({ min: x[0], grade: x[1], points: x[2] })); draw(); });
      $$('[data-gd]', el).forEach(b => b.addEventListener('click', () => { pull(); c.grades.splice(Number(b.dataset.gd), 1); draw(); }));
      f.addEventListener('submit', async e => {
        e.preventDefault(); pull();
        if (c.assignWeight + c.midWeight + c.examWeight !== 100) return errBox($('#gsm', el), 'The weights must add up to 100%.');
        if (!c.grades.filter(g => g.grade).length) return errBox($('#gsm', el), 'Add at least one grade.');
        if (!c.grades.some(g => g.grade && g.min === 0)) return errBox($('#gsm', el), 'One grade must start at 0 so every total gets a grade.');
        await busy($('button[type=submit]', f), async () => {
          try { await api('gradebook.save', { id: gb.id, year: gb.year, semester: gb.semester, level: gb.level, className: gb.className, config: c }); toast('Setup saved.'); location.hash = '#/gradebook/' + gb.id + '/scores'; }
          catch (err) { errBox($('#gsm', el), err.message); window.scrollTo(0, 0); }
        });
      });
    };
    draw();
  }

  /** The result form in the examination office layout (see the Accra School of Hygiene template). */
  async function exportResultForm(gb, rows) {
    try { await need('xlsx'); } catch (e) { toast(e.message, true); return; }
    const cfg = gb.config, A = cfg.assignments, n = A.length, d = cfg.decimals;
    const hasA = n > 0;
    const cA = 3, cAW = 3 + n, cM = hasA ? cAW + 1 : 3, cMW = cM + 1, cE = cMW + 1, cEW = cE + 1, cT = cEW + 1, cR = cT + 1, last = cR;
    const thin = { style: 'thin', color: { rgb: '000000' } };
    const box = { top: thin, bottom: thin, left: thin, right: thin };
    const F = (o) => Object.assign({ name: 'Calibri', sz: 12 }, o || {});
    const S = {
      title: { font: F({ bold: true, sz: 13 }), alignment: { horizontal: 'center', vertical: 'center' } },
      label: { font: F({ bold: true, sz: 12 }), alignment: { vertical: 'center' } },
      th: { font: F({ bold: true }), alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: box },
      thL: { font: F({ bold: true }), alignment: { horizontal: 'left', vertical: 'center' }, border: box },
      td: { font: F(), alignment: { horizontal: 'center', vertical: 'center' }, border: box },
      tdL: { font: F(), alignment: { horizontal: 'left', vertical: 'center' }, border: box },
      small: { font: F({ sz: 10 }), alignment: { vertical: 'center' } }
    };
    const ws = {};
    const put = (r, c, v, s, z) => {
      const ref = XLSX.utils.encode_cell({ r, c });
      const cell = v === null || v === undefined || v === '' ? { t: 's', v: '' } : (typeof v === 'number' ? { t: 'n', v } : { t: 's', v: String(v) });
      if (s) cell.s = s; if (z && cell.t === 'n') cell.z = z;
      ws[ref] = cell;
    };
    const merges = [];
    const merge = (r1, c1, r2, c2) => merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });
    const up = s => String(s || '').toUpperCase();
    // heading
    put(0, 1, up(cfg.institution), S.title); merge(0, 1, 0, last);
    put(1, 1, up(cfg.programme), S.title); merge(1, 1, 1, last);
    put(2, 1, up(cfg.formTitle), S.title); merge(2, 1, 2, last);
    put(3, 2, 'COURSE: ' + up(gb.courseTitle), S.label); put(3, cM, 'CREDIT: ' + (cfg.credit || ''), S.label);
    put(4, 2, 'CLASS: ' + up(gb.className || ('Level ' + gb.level)), S.label);
    put(5, 2, 'TUTOR:  ' + up(cfg.tutor), S.label);
    put(5, hasA ? cAW : cM, 'YEAR: ' + gb.year, S.label);
    put(5, cE, 'SEMESTER: ' + (gb.semester === 'First' ? 'ONE' : 'TWO'), S.label);
    // table header (3 rows)
    const H = 6;
    for (let r = H; r <= H + 2; r++) for (let c = 1; c <= last; c++) put(r, c, '', S.th);
    put(H, 1, 'INDEX NO', S.thL); put(H + 1, 1, '', S.thL); put(H + 2, 1, '', S.thL);
    put(H, 2, 'NAME OF STUDENT', S.thL); put(H + 1, 2, '', S.thL); put(H + 2, 2, '', S.thL);
    if (hasA) { put(H, cA, 'ASSIGNMENT', S.th); merge(H, cA, H, cAW); }
    put(H, cM, 'MID', S.th); merge(H, cM, H, cMW); put(H + 1, cM, 'SEMESTER', S.th); merge(H + 1, cM, H + 1, cMW);
    put(H, cE, 'END OF', S.th); merge(H, cE, H, cEW); put(H + 1, cE, 'SEMESTER', S.th); merge(H + 1, cE, H + 1, cEW);
    put(H, cT, 'TOTAL', S.thL); put(H, cR, 'REMARK', S.thL);
    const pct = max => (max === 100 ? '100%' : 'Out of ' + max);
    A.forEach((a, i) => put(H + 2, cA + i, pct(a.max), S.th));
    if (hasA) put(H + 2, cAW, cfg.assignWeight + '%', S.th);
    put(H + 2, cM, pct(cfg.midMax), S.th); put(H + 2, cMW, cfg.midWeight + '%', S.th);
    put(H + 2, cE, pct(cfg.examMax), S.th); put(H + 2, cEW, cfg.examWeight + '%', S.th);
    put(H + 2, cT, '100%', S.th);
    // students
    const z = d ? '0.' + '0'.repeat(d) : '0';
    const raw = v => { const x = scoreVal(v); return x === null ? '' : x === 'ABS' ? 'ABS' : isNaN(x) ? String(v) : x; };
    const sorted = rows.slice().sort((a, b) => natCmp(a.studentId, b.studentId));
    sorted.forEach((st, i) => {
      const r = H + 3 + i, c = gbCompute(st.scores, cfg);
      put(r, 1, up(st.studentId), S.tdL); put(r, 2, up(st.fullName), S.tdL);
      A.forEach((a, j) => put(r, cA + j, raw(st.scores[a.id]), S.td));
      if (hasA) put(r, cAW, c.aW, S.td, z);
      put(r, cM, raw(st.scores.mid), S.td); put(r, cMW, c.midW, S.td, z);
      put(r, cE, raw(st.scores.exam), S.td); put(r, cEW, c.examW, S.td, z);
      put(r, cT, c.total, S.td, z); put(r, cR, c.grade, S.td);
    });
    // footer
    let r = H + 3 + sorted.length + 1;
    put(r, 2, 'Grading: ' + cfg.grades.map((g, i) => g.grade + ' ' + g.min + (i === 0 ? '–100' : '–' + (cfg.grades[i - 1].min - (d ? Math.pow(10, -d) : 1)))).join(',  ') + '.  INC = no end-of-semester score;  ABS = absent.', S.small);
    r += 2; put(r, 2, "TUTOR'S SIGNATURE: ..............................................", S.label); put(r, cE, 'DATE: ............................', S.label);
    r += 2; put(r, 2, "HEAD OF DEPARTMENT: ............................................", S.label); put(r, cE, 'DATE: ............................', S.label);
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: last } });
    ws['!merges'] = merges;
    const widths = [{ wch: 2 }, { wch: 20 }, { wch: 34 }];
    for (let c = 3; c <= last; c++) widths.push({ wch: c === cR ? 11 : c === cT ? 10 : 9 });
    ws['!cols'] = widths;
    ws['!rows'] = Array.from({ length: r + 1 }, (_, i) => ({ hpt: i < H ? 20 : 19 }));
    ws['!margins'] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
    // summary sheet
    const comp = sorted.map(x => gbCompute(x.scores, cfg));
    const graded = comp.filter(x => x.grade !== 'INC' && x.grade !== 'ABS');
    const sum = [['Summary', gb.courseCode + ' · ' + gb.courseTitle], ['Academic year', gb.year], ['Semester', gb.semester], ['Level', gb.level], ['Students', sorted.length],
      ['With end-of-semester score', graded.length], ['Incomplete (INC)', comp.filter(x => x.grade === 'INC').length], ['Absent (ABS)', comp.filter(x => x.grade === 'ABS').length],
      ['Average total', graded.length ? r2(graded.reduce((t, x) => t + x.total, 0) / graded.length, 1) : ''], [], ['Grade', 'Number of students']]
      .concat(cfg.grades.map(g => [g.grade, graded.filter(x => x.grade === g.grade).length]))
      .concat([[], ['Weights', 'Assignments ' + cfg.assignWeight + '%, mid-semester ' + cfg.midWeight + '%, end of semester ' + cfg.examWeight + '%'],
        ['Total', cfg.totalFrom === 'exact' ? 'Exact sum of the weighted parts, rounded once' : 'Sum of the rounded weighted columns'], ['Prepared with', 'Electronic Examination Portal (EEP), ' + fmtDate(Date.now())]]);
    const ws2 = XLSX.utils.aoa_to_sheet(sum);
    ws2['!cols'] = [{ wch: 28 }, { wch: 60 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Result Form');
    XLSX.utils.book_append_sheet(wb, ws2, 'Summary');
    saveXlsxForPrint(wb, safeName(gb.courseCode + ' Result Form ' + gb.year.replace('/', '-') + ' Sem ' + (gb.semester === 'First' ? '1' : '2')) + '.xlsx');
  }

  /** Writes the workbook with the first sheet set to print landscape, centred, one page wide. */
  function saveXlsxForPrint(wb, filename) {
    try {
      const cfb = XLSX.CFB.read(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), { type: 'array' });
      const e = XLSX.CFB.find(cfb, '/xl/worksheets/sheet1.xml');
      let xml = new TextDecoder().decode(e.content);
      xml = xml.replace(/(<worksheet[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
        .replace(/<pageMargins([^>]*)\/>/, '<printOptions horizontalCentered="1"/><pageMargins$1/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>');
      e.content = new TextEncoder().encode(xml); e.size = e.content.length;
      const out = XLSX.CFB.write(cfb, { type: 'array', fileType: 'zip' });
      const url = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) { XLSX.writeFile(wb, filename); }
  }

  /* ------------------------------------------------------------------ student portal */
  const sstate = { token: store.get('eep_stoken'), me: (() => { try { return JSON.parse(store.get('eep_sme') || 'null'); } catch (e) { return null; } })() };
  function studentLogoutLocal() { sstate.token = null; sstate.me = null; store.set('eep_stoken', null); store.set('eep_sme', null); cacheClear(); }
  function studentSaveMe(me) { sstate.me = me; store.set('eep_sme', JSON.stringify(me)); }
  const sapi = (action, body) => api(action, Object.assign({ token: sstate.token }, body || {}));

  async function studentRoute(page, sub) {
    store.set('eep_who', 'student');
    if (page === 'login') return sstate.token ? (location.hash = '#/student') : viewStudentLogin();
    if (page === 'register') return viewStudentRegistration();
    if (page === 'forgot') return viewStudentForgot();
    if (!sstate.token) { location.hash = '#/student/login'; return; }
    if (!softRefresh) window.scrollTo(0, 0);
    softRefresh = false;
    if (page === 'results') return viewStudentResults();
    if (page === 'performance') return viewStudentPerformance();
    if (page === 'profile') return viewStudentProfile();
    return viewStudentHome();
  }

  function viewStudentLogin() {
    app.innerHTML = authLayout('<h2>Student log in</h2><p class="muted">Use your Student ID (index number) and the password you registered with.</p><div id="msg"></div>' +
      '<form id="f" novalidate><div class="field"><label class="f" for="sid">Student ID</label><input id="sid" name="studentId" type="text" autocomplete="username" autocapitalize="characters" required></div>' +
      '<div class="field"><label class="f" for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit">Log in</button></form>' +
      '<p class="switch"><a href="#/student/forgot">Forgot your password?</a></p><p class="switch">First time here? <a href="#/student/register">Register as a student</a></p>', 'student');
    const m = $('#msg');
    if (sessionStorage.getItem('eep_sflash')) { okBox(m, sessionStorage.getItem('eep_sflash')); sessionStorage.removeItem('eep_sflash'); }
    $('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (!d.studentId || !d.password) return errBox(m, 'Enter your Student ID and password.');
      await busy($('button[type=submit]'), async () => {
        try { const r = await api('student.login', d); sstate.token = r.token; store.set('eep_stoken', r.token); studentSaveMe(r.student); location.hash = '#/student'; }
        catch (err) { errBox(m, err.message); }
      });
    });
  }

  async function viewStudentRegistration() {
    app.innerHTML = authLayout(loading, 'student');
    let pub;
    try { pub = await api('portal.public'); } catch (e) { $('.auth-card').innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    if (!pub.studentRegistration) { $('.auth-card').innerHTML = '<h2>Student registration is closed</h2><p class="muted">Ask the examinations office to add you to the student register. You can then <a href="#/student/register">register</a> to set your password once it reopens, or log in if you already have an account.</p><p class="switch"><a href="#/student/login">Back to log in</a></p>'; return; }
    const progs = pub.programmes;
    app.innerHTML = authLayout('<h2>Register as a student</h2><p class="muted">Use your details exactly as on your student ID card. ' + (pub.studentApproval ? 'The examinations office approves new accounts before you can log in.' : 'You can log in straight after registering.') + ' If the office already added you, use the same Student ID and phone number to set your password.</p><div id="msg"></div>' +
      (progs.length ? '' : '<div class="alert alert-info">No programmes have been set up yet. Ask the examinations office to add your programme first.</div>') +
      '<form id="f" novalidate><div class="grid-2"><div class="field"><label class="f" for="r1">Student ID (index number)</label><input id="r1" name="studentId" autocapitalize="characters" autocomplete="username" required></div>' +
      '<div class="field"><label class="f" for="r2">Full name</label><input id="r2" name="fullName" autocomplete="name" required></div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="r3">Phone number</label><input id="r3" name="phone" type="tel" autocomplete="tel" placeholder="0241234567" required></div>' +
      '<div class="field"><label class="f" for="r4">Email <span class="hint">(for password resets)</span></label><input id="r4" name="email" type="email" autocomplete="email"></div></div>' +
      '<div class="field"><label class="f" for="r5">Programme</label><select id="r5" name="programmeId" required>' + opts(progs.map(p => [p.id, p.name]), '', 'Choose your programme') + '</select></div>' +
      '<div class="grid-3"><div class="field"><label class="f" for="r6">Admitted at</label><select id="r6" name="entryLevel"></select></div><div class="field"><label class="f" for="r7">Current level</label><select id="r7" name="level"></select></div>' +
      '<div class="field"><label class="f" for="r8">Year group</label>' + (pub.yearGroups.length ? '<select id="r8" name="yearGroup" required>' + opts(pub.yearGroups, '', 'Choose') + '</select>' : '<input id="r8" name="yearGroup" placeholder="e.g. 2024/2025" required>') + '</div></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="r9">Password <span class="hint">(8+ characters, letters and numbers)</span></label><input id="r9" name="password" type="password" autocomplete="new-password" required></div>' +
      '<div class="field"><label class="f" for="r10">Confirm password</label><input id="r10" name="confirm" type="password" autocomplete="new-password" required></div></div>' +
      '<button class="btn btn-primary btn-block btn-lg" type="submit">Register</button></form><p class="switch">Already registered? <a href="#/student/login">Log in</a></p>', 'student');
    const sync = () => {
      const p = progs.find(x => x.id === $('#r5').value);
      const e = $('#r6').value, l = $('#r7').value;
      $('#r6').innerHTML = p ? opts(p.entryLevels.map(x => [x, 'Level ' + x]), e || p.entryLevels[0]) : '<option value="">Choose a programme</option>';
      const min = Number($('#r6').value || 100);
      $('#r7').innerHTML = p ? opts(levelsUpTo(p.maxLevel).filter(x => Number(x) >= min).map(x => [x, 'Level ' + x]), l || String(min)) : '<option value="">Choose a programme</option>';
    };
    $('#r5').addEventListener('change', sync); $('#r6').addEventListener('change', sync); sync();
    const m = $('#msg');
    $('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const d = formData(e.target);
      if (!d.programmeId) return errBox(m, 'Choose your programme.');
      if (d.password !== d.confirm) return errBox(m, 'The two passwords do not match.');
      await busy($('#f button[type=submit]'), async () => {
        try { const r = await api('student.register', d); sessionStorage.setItem('eep_sflash', r.message); location.hash = '#/student/login'; }
        catch (err) { errBox(m, err.message); window.scrollTo(0, 0); }
      });
    });
  }

  function viewStudentForgot() {
    app.innerHTML = authLayout('<h2>Reset your password</h2><p class="muted">If you gave an email address when you registered, we send a 6-digit code there. Otherwise the examinations office can reset your password.</p><div id="msg"></div>' +
      '<form id="f1" novalidate><div class="field"><label class="f" for="u">Student ID</label><input id="u" name="studentId" autocapitalize="characters" required></div><button class="btn btn-primary btn-block" type="submit">Send reset code</button></form>' +
      '<form id="f2" class="hidden" novalidate style="margin-top:8px"><div class="field"><label class="f" for="c">6-digit code from the email</label><input id="c" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="p">New password</label><input id="p" name="password" type="password" autocomplete="new-password" required></div><div class="field"><label class="f" for="p2">Confirm new password</label><input id="p2" name="confirm" type="password" autocomplete="new-password" required></div></div>' +
      '<button class="btn btn-primary btn-block" type="submit">Change password</button></form><p class="switch"><a href="#/student/login">Back to log in</a></p>', 'student');
    const m = $('#msg'); let who = '';
    $('#f1').addEventListener('submit', async e => {
      e.preventDefault(); who = $('#u').value.trim();
      if (!who) return errBox(m, 'Enter your Student ID.');
      await busy($('#f1 button'), async () => { try { const r = await api('student.forgot', { studentId: who }); okBox(m, r.message); $('#f2').classList.remove('hidden'); $('#c').focus(); } catch (err) { errBox(m, err.message); } });
    });
    $('#f2').addEventListener('submit', async e => {
      e.preventDefault(); const d = formData(e.target);
      if (d.password !== d.confirm) return errBox(m, 'The two passwords do not match.');
      await busy($('#f2 button'), async () => { try { const r = await api('student.reset', { studentId: who, code: d.code, password: d.password }); sessionStorage.setItem('eep_sflash', r.message); location.hash = '#/student/login'; } catch (err) { errBox(m, err.message); } });
    });
  }

  function studentShell(active, inner) {
    const me = sstate.me || {};
    const nav = [['', 'Home'], ['results', 'My results'], ['performance', 'My performance'], ['profile', 'My details']];
    app.innerHTML = '<div class="s-top no-print"><div class="s-top-in"><a class="s-brand" href="#/student"><div class="seal" style="width:38px;height:38px;font-size:.7rem">EEP</div><span>Student portal</span></a>' +
      '<nav class="s-nav">' + nav.map(n => '<a href="#/student' + (n[0] ? '/' + n[0] : '') + '" class="' + (active === n[0] ? 'on' : '') + '">' + n[1] + '</a>').join('') + '</nav>' +
      '<div class="s-me"><b>' + esc(me.fullName || '') + '</b><span>' + esc(me.studentId || '') + '</span></div><button class="btn btn-ghost btn-sm" id="slogout">Log out</button></div></div>' +
      '<main class="s-main" id="smain">' + inner + '</main>';
    $('#slogout').addEventListener('click', async () => { try { await sapi('student.logout'); } catch (e) {} studentLogoutLocal(); location.hash = '#/student/login'; });
    return $('#smain');
  }

  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th');
  const position = (rank, tied, size) => rank == null ? '–' : (tied ? 'Joint ' : '') + ordinal(rank) + ' of ' + size;

  /** The student's own results that lecturers have released, against the class. No other student is named. */
  async function viewStudentPerformance() {
    const main = studentShell('performance', loading);
    let d; try { d = await sapi('student.performance'); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    if (!d.courses.length) {
      main.innerHTML = '<div class="page-head"><div><h1>My performance</h1></div></div><div class="panel"><div class="empty"><h3>Nothing to show yet</h3><p>Your performance appears here once your lecturers release quiz or course results.</p></div></div>';
      return;
    }
    const tile = (v, l) => '<div class="stat"><b>' + v + '</b><span>' + l + '</span></div>';
    main.innerHTML = '<div class="page-head"><div><h1>My performance</h1><p>Only results your lecturers have released. Class figures use every student\'s latest attempt, never show anyone else\'s name, and appear once ' + d.minClass + ' or more students have results.</p></div></div>' +
      d.courses.map(c => {
        const above = c.quizzes.filter(q => q.percent >= q.passMark).length;
        return '<section class="panel perf-course"><div class="panel-head"><h2>' + esc(c.code) + ' · ' + esc(c.title) + '</h2></div>' +
          (c.quizzes.length ? '<div class="stats">' + tile(pct(c.average), 'your average') + tile(c.classAverage != null ? pct(c.classAverage) : '–', 'class average') +
              tile(position(c.rank, c.tied, c.classSize), 'your position in the class') + tile(above + ' of ' + c.quizzes.length, 'at or above the pass mark') + '</div>' +
            (c.quizzes.length > 1 || c.quizzes.some(q => q.classMean != null) ? barChart({ title: 'Your score in each quiz (%)', labels: c.quizzes.map(q => q.title), values: c.quizzes.map(q => q.percent), max: 100, unit: '%', fmt: v => Math.round(v) + '%',
                marks: c.quizzes.map(q => q.classMean), legend: c.quizzes.some(q => q.classMean != null) ? ['Your score', 'Class average'] : null,
                tips: c.quizzes.map(q => q.title + ': you ' + pct(q.percent) + (q.classMean != null ? ', class average ' + pct(q.classMean) : '')) }) : '') +
            '<div class="table-wrap"><table class="t"><thead><tr><th>Quiz</th><th>Date</th><th class="num">Your score</th><th class="num">Class average</th><th class="num">Middle score</th><th class="num">Highest</th><th>Your position</th></tr></thead><tbody>' +
            c.quizzes.map(q => '<tr><td><b>' + esc(q.title) + '</b></td><td class="small" data-sort="' + q.date + '">' + fmtDate(q.date).split(',')[0] + '</td><td class="num"><b>' + pct(q.percent) + '</b> <span class="muted small">(' + q.score + '/' + q.total + ')</span></td>' +
              '<td class="num">' + pct(q.classMean) + '</td><td class="num">' + pct(q.classMedian) + '</td><td class="num">' + pct(q.classHigh) + '</td><td>' + position(q.rank, q.tied, q.classSize) +
              (q.below ? '<br><span class="small muted">You scored higher than ' + q.below + '% of the class</span>' : '') + '</td></tr>').join('') + '</tbody></table></div>' : '') +
          (c.gradebooks.length ? '<h3 class="perf-sub">Course result</h3><div class="table-wrap"><table class="t"><thead><tr><th>Semester</th><th class="num">Your total</th><th>Grade</th><th class="num">Class average</th><th class="num">Highest</th><th>Your position</th></tr></thead><tbody>' +
            c.gradebooks.map(g => '<tr><td>' + esc(g.label) + '</td><td class="num"><b>' + (g.total == null ? '–' : g.total) + '</b></td><td>' + (g.grade ? '<span class="grade">' + esc(g.grade) + '</span>' : '') + '</td><td class="num">' + (g.classMean == null ? '–' : g.classMean) + '</td><td class="num">' + (g.classHigh == null ? '–' : g.classHigh) + '</td><td>' + position(g.rank, g.tied, g.classSize) + '</td></tr>').join('') + '</tbody></table></div>' : '') +
          '</section>';
      }).join('');
  }

  function mustChangeCard(main) {
    main.innerHTML = '<div class="panel" style="max-width:620px;margin:0 auto"><h1 style="font-size:1.5rem">Choose your own password</h1><p class="muted">You logged in with a temporary password from the examinations office. Choose your own password to continue. You cannot sit an exam until you do.</p><div id="pw"></div>' +
      '<form id="pwf"><div class="field"><label class="f" for="c">Temporary password</label><input id="c" name="current" type="password" autocomplete="current-password"></div>' +
      '<div class="grid-2"><div class="field"><label class="f" for="np">New password</label><input id="np" name="password" type="password" autocomplete="new-password"></div><div class="field"><label class="f" for="np2">Confirm new password</label><input id="np2" name="confirm" type="password" autocomplete="new-password"></div></div>' +
      '<button class="btn btn-primary" type="submit">Save my password</button></form></div>';
    $('#pwf').addEventListener('submit', async e => {
      e.preventDefault(); const d = formData(e.target);
      if (d.password !== d.confirm) return errBox($('#pw'), 'The two new passwords do not match.');
      await busy($('#pwf button'), async () => { try { await sapi('student.password', d); studentSaveMe(Object.assign({}, sstate.me, { mustChange: false })); toast('Password saved.'); viewStudentHome(); } catch (err) { errBox($('#pw'), err.message); } });
    });
  }

  async function viewStudentHome() {
    const main = studentShell('', loading);
    let d;
    try { d = await sapi('student.me'); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    studentSaveMe(d.student);
    if (d.student.mustChange) return mustChangeCard(main);
    const st = d.student, Q = d.quizzes;
    const done = q => q.myStatus && q.myStatus !== 'in_progress';
    const openNow = Q.filter(q => q.status === 'open' && q.window.state === 'open' && (!done(q) || q.attempts < q.maxAttempts));
    const soon = Q.filter(q => q.status === 'open' && q.window.state === 'not_yet');
    const finished = Q.filter(done);
    const card = q => '<div class="s-card"><div class="s-card-k">' + esc(q.courseCode) + ' · ' + esc(CATS[q.category] || 'Quiz') + '</div><h3>' + esc(q.title) + '</h3><p class="muted small">' + q.durationMin + ' minutes' + (q.closeAt ? ' · closes ' + esc(fmtDate(Date.parse(q.closeAt))) : '') + (q.myStatus === 'in_progress' ? ' · <b>in progress</b>' : '') + '</p>' +
      (st.status === 'active' ? '<a class="btn btn-primary" href="#/exam/' + esc(q.code) + '">' + (q.myStatus === 'in_progress' ? 'Continue' : 'Open exam') + '</a>' : '<span class="muted small">Graduated accounts cannot sit exams.</span>') + '</div>';
    main.innerHTML = '<div class="s-hello"><h1>Hello, ' + esc(st.fullName.split(' ')[0]) + '</h1><p class="muted">' + esc(st.programme) + ' · Level ' + esc(st.level) + ' · ' + esc(st.yearGroup) + (st.status === 'graduated' ? ' · <b>graduated</b>' : '') + '</p></div>' +
      '<section><h2 class="s-h">Open now</h2>' + (openNow.length ? '<div class="s-cards">' + openNow.map(card).join('') + '</div>' : '<p class="muted">No exams are open for you right now.</p>') + '</section>' +
      (soon.length ? '<section><h2 class="s-h">Coming up</h2><div class="table-wrap"><table class="t"><tbody>' + soon.map(q => '<tr><td><b>' + esc(q.courseCode) + '</b> ' + esc(q.title) + '</td><td>' + esc(CATS[q.category] || '') + '</td><td>Opens ' + esc(fmtDate(Date.parse(q.openAt))) + '</td></tr>').join('') + '</tbody></table></div></section>' : '') +
      (finished.length ? '<section><h2 class="s-h">Done</h2><div class="table-wrap"><table class="t"><thead><tr><th>Course</th><th>Quiz or exam</th><th>Status</th><th class="num">Result</th></tr></thead><tbody>' +
        finished.map(q => '<tr><td>' + esc(q.courseCode) + '</td><td>' + esc(q.title) + '</td><td>Submitted</td><td class="num">' + (q.result ? num(q.result.score, 1) + ' / ' + q.result.total + ' (' + num(q.result.percent, 0) + '%)' : '<span class="muted small">Not released yet</span>') + '</td></tr>').join('') + '</tbody></table></div>' +
        '<p class="small"><a href="#/student/results">See all released results and print your statement</a></p></section>' : '') +
      '<section><h2 class="s-h">My courses</h2>' + (d.courses.length ? '<div class="table-wrap"><table class="t"><thead><tr><th>Code</th><th>Title</th><th>Level</th><th>Lecturer</th></tr></thead><tbody>' + d.courses.map(c => '<tr><td><b>' + esc(c.code) + '</b></td><td>' + esc(c.title) + '</td><td>' + esc(c.level) + '</td><td>' + esc(c.lecturer) + '</td></tr>').join('') + '</tbody></table></div>'
        : '<div class="panel"><div class="empty"><h3>You are not on any class list yet</h3><p>Your lecturers add you to their courses from the student register. If a course is missing, tell the lecturer your Student ID: <b>' + esc(st.studentId) + '</b>.</p></div></div>') + '</section>';
    if (finished.length) sapi('student.results').catch(() => {});   // get the results page ready before it is opened
  }

  async function viewStudentResults() {
    const main = studentShell('results', loading);
    let d;
    try { d = await sapi('student.results'); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const st = d.student;
    if (st.mustChange) return mustChangeCard(main);
    // group released course results by academic year and semester; provisional GPA from grade points x credit hours
    const groups = {};
    d.courses.forEach(c => { const k = c.year + '|' + c.semester; (groups[k] = groups[k] || []).push(c); });
    const keys = Object.keys(groups).sort((a, b) => { const [ya, sa] = a.split('|'), [yb, sb] = b.split('|'); return ya.localeCompare(yb) || (sa === 'First' ? -1 : 1) - (sb === 'First' ? -1 : 1); });
    const gpa = list => { let pts = 0, cr = 0; list.forEach(c => { const p = Number(c.points), k = Number(c.credit); if (c.points !== '' && c.points != null && isFinite(p) && k > 0) { pts += p * k; cr += k; } }); return cr ? { gpa: pts / cr, credits: cr } : null; };
    const all = gpa(d.courses);
    const partRow = c => !c.parts ? '' : '<div class="s-parts small">' + c.parts.assignments.map(a => esc(a.name) + ': ' + esc(a.score == null || a.score === '' ? '-' : a.score) + '/' + a.max).join(' · ') +
      (c.parts.assignWeighted != null ? ' → <b>' + c.parts.assignWeighted + '</b> of ' + c.parts.assignWeight : '') + '<br>Mid-semester: ' + esc(c.parts.mid == null || c.parts.mid === '' ? '-' : c.parts.mid) + '/' + c.parts.midMax + (c.parts.midWeighted != null ? ' → <b>' + c.parts.midWeighted + '</b> of ' + c.parts.midWeight : '') +
      ' · End of semester: ' + esc(c.parts.exam == null || c.parts.exam === '' ? '-' : c.parts.exam) + '/' + c.parts.examMax + (c.parts.examWeighted != null ? ' → <b>' + c.parts.examWeighted + '</b> of ' + c.parts.examWeight : '') + '</div>';
    main.innerHTML = '<div class="page-head no-print"><div><h1>My results</h1><p>Only results your lecturers have released appear here.</p></div><button class="btn btn-primary" id="sprint"' + (d.courses.length || d.quizzes.length ? '' : ' disabled') + '>Print or save as PDF</button></div>' +
      '<div class="statement"><div class="st-head"><div class="seal">EEP</div><div><h2>Provisional statement of results</h2><p><b>' + esc(st.fullName) + '</b> · ' + esc(st.studentId) + '<br>' + esc(st.programme) + ' · Level ' + esc(st.level) + ' · Year group ' + esc(st.yearGroup) + '</p></div></div>' +
      (keys.length ? keys.map(k => { const [yr, sem] = k.split('|'), list = groups[k], g = gpa(list);
        return '<h3 class="st-sem">' + esc(yr) + ' · ' + esc(sem) + ' semester</h3><div class="table-wrap"><table class="t"><thead><tr><th>Code</th><th>Course</th><th class="num">Credit</th><th class="num">Total</th><th>Grade</th><th class="num">Points</th></tr></thead><tbody>' +
          list.map(c => '<tr><td><b>' + esc(c.courseCode) + '</b></td><td>' + esc(c.courseTitle) + partRow(c) + (c.note ? '<div class="s-note"><b>Lecturer\'s note:</b> ' + esc(c.note) + '</div>' : '') + '</td><td class="num">' + esc(c.credit) + '</td><td class="num"><b>' + (c.total == null ? '' : c.total) + '</b></td><td><span class="grade g-' + esc(String(c.grade).replace('+', 'p')) + '">' + esc(c.grade) + '</span></td><td class="num">' + (c.points === '' || c.points == null ? '' : Number(c.points).toFixed(1)) + '</td></tr>').join('') +
          '</tbody></table></div>' + (g ? '<p class="st-gpa">Semester GPA (provisional): <b>' + g.gpa.toFixed(2) + '</b> from ' + g.credits + ' credit hours</p>' : ''); }).join('') +
        (all && keys.length > 1 ? '<p class="st-gpa big">Cumulative GPA (provisional): <b>' + all.gpa.toFixed(2) + '</b> from ' + all.credits + ' credit hours</p>' : '')
        : '<p class="muted">No course results have been released to you yet.</p>') +
      (d.quizzes.length ? '<h3 class="st-sem">Quizzes and examinations</h3><div class="table-wrap"><table class="t"><thead><tr><th>Course</th><th>Title</th><th>Type</th><th class="num">Score</th><th class="num">%</th><th class="no-print"></th></tr></thead><tbody>' +
        d.quizzes.map((q, i) => '<tr><td>' + esc(q.courseCode) + '</td><td>' + esc(q.title) + (q.note ? '<div class="s-note"><b>Lecturer\'s note:</b> ' + esc(q.note) + '</div>' : '') + '</td><td>' + esc(CATS[q.category] || 'Quiz') + '</td><td class="num">' + num(q.score, 1) + ' / ' + q.total + (q.converted != null ? '<br><span class="small muted">' + num(q.converted, 1) + ' / ' + q.convertTo + '</span>' : '') + '</td><td class="num">' + num(q.percent, 0) + '</td>' +
          '<td class="no-print">' + (q.review ? '<button class="btn btn-ghost btn-sm" data-rev="' + i + '">Review answers</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>' : '') +
      '<p class="st-foot small">Generated from the Electronic Examination Portal on ' + esc(fmtDate(Date.now())) + '. Provisional: this is not an official transcript. Results can change after examination board approval.</p></div>';
    if ($('#sprint')) $('#sprint').addEventListener('click', () => window.print());
    $$('[data-rev]').forEach(b => b.addEventListener('click', () => {
      const q = d.quizzes[Number(b.dataset.rev)];
      modal('<div class="modal-head"><div><h2>' + esc(q.title) + '</h2><p class="muted small">' + esc(q.courseCode) + ' · ' + num(q.score, 1) + ' / ' + q.total + '</p></div><button class="icon-btn" data-close aria-label="Close">&times;</button></div><div class="review">' +
        q.review.map(r => '<div class="rv"><div class="qn">Question ' + r.n + '</div><div class="stem">' + richText(r.stem) + '</div>' + r.options.map((o, k) => '<div class="rv-o' + (k === r.correct ? ' ok' : '') + (k === r.chosen && k !== r.correct ? ' bad' : '') + '"><b>' + LETTERS[k] + '.</b> ' + esc(o) + (k === r.chosen ? ' <span class="small">(your answer)</span>' : '') + '</div>').join('') + '</div>').join('') + '</div>', { wide: true });
    }));
  }

  async function viewStudentProfile() {
    const main = studentShell('profile', loading);
    let d;
    try { d = await sapi('student.me'); } catch (e) { main.innerHTML = '<div class="alert alert-err">' + esc(e.message) + '</div>'; return; }
    const st = d.student; studentSaveMe(st);
    main.innerHTML = '<div class="page-head"><div><h1>My details</h1><p>To correct your name, Student ID, programme or level, contact the examinations office.</p></div></div>' +
      '<div class="panel"><dl class="s-dl"><dt>Student ID</dt><dd>' + esc(st.studentId) + '</dd><dt>Full name</dt><dd>' + esc(st.fullName) + '</dd><dt>Programme</dt><dd>' + esc(st.programme) + '</dd><dt>Level</dt><dd>' + esc(st.level) + (st.entryLevel ? ' (admitted at ' + esc(st.entryLevel) + ')' : '') + '</dd><dt>Year group</dt><dd>' + esc(st.yearGroup) + '</dd><dt>Status</dt><dd>' + esc(statusName[st.status] || st.status) + '</dd></dl></div>' +
      '<div class="panel"><h2>Contact details</h2><div id="pm"></div><form id="pf"><div class="grid-2"><div class="field"><label class="f" for="ph">Phone</label><input id="ph" name="phone" type="tel" value="' + esc(st.phone) + '"></div><div class="field"><label class="f" for="em">Email <span class="hint">(for password resets)</span></label><input id="em" name="email" type="email" value="' + esc(st.email) + '"></div></div><button class="btn btn-primary" type="submit">Save</button></form></div>' +
      '<div class="panel"><h2>Change password</h2><div id="pw"></div><form id="pwf"><div class="grid-3"><div class="field"><label class="f" for="c">Current password</label><input id="c" name="current" type="password" autocomplete="current-password"></div><div class="field"><label class="f" for="np">New password</label><input id="np" name="password" type="password" autocomplete="new-password"></div><div class="field"><label class="f" for="np2">Confirm new password</label><input id="np2" name="confirm" type="password" autocomplete="new-password"></div></div><button class="btn btn-primary" type="submit">Change password</button></form></div>';
    $('#pf').addEventListener('submit', async e => { e.preventDefault(); await busy($('#pf button'), async () => { try { const r = await sapi('student.update', formData(e.target)); studentSaveMe(r.student); okBox($('#pm'), 'Saved.'); } catch (err) { errBox($('#pm'), err.message); } }); });
    $('#pwf').addEventListener('submit', async e => {
      e.preventDefault(); const d2 = formData(e.target);
      if (d2.password !== d2.confirm) return errBox($('#pw'), 'The two new passwords do not match.');
      await busy($('#pwf button'), async () => { try { const r = await sapi('student.password', d2); okBox($('#pw'), r.message); e.target.reset(); } catch (err) { errBox($('#pw'), err.message); } });
    });
  }

  /* ------------------------------------------------------------------ router */
  let lastHash = location.hash;
  async function route() {
    if (gbDirty && location.hash !== lastHash) {
      if (!window.confirm('You have unsaved scores in this gradebook. Leave without saving?')) { history.replaceState(null, '', lastHash); return; }
      gbDirty = false;
    }
    lastHash = location.hash;
    window.onbeforeunload = null;
    clearTimeout(resultsTimer);
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    document.body.classList.remove('exam-body', 'exam-live');
    if (parts[0] === 'exam') { window.EEPExam.start(app, parts[1] || ''); return; }
    if (window.EEPExam) window.EEPExam.stop();
    if (parts[0] === 'student') return studentRoute(parts[1] || '', parts[2] || '');
    if (parts[0] === 'register') return viewRegister();
    if (parts[0] === 'forgot') return viewForgot();
    if (!state.token && parts[0] !== 'login' && (sstate.token || store.get('eep_who') !== 'lecturer')) { location.hash = sstate.token ? '#/student' : '#/student/login'; return; }
    if (parts[0] === 'login' || !state.token) return viewLogin();
    const soft = softRefresh; softRefresh = false;
    if (!(await ensureMe())) return;
    if (!soft) window.scrollTo(0, 0);
    if (state.me.mustChange) return viewChangeTemp();
    switch (parts[0]) {
      case 'courses': return viewCourses();
      case 'course': return viewCourse(parts[1]);
      case 'quizzes': return viewQuizzes();
      case 'quiz': return viewQuiz(parts[1], parts[2]);
      case 'gradebooks': return viewGradebooks();
      case 'gradebook': return viewGradebook(parts[1], parts[2]);
      case 'analytics': return viewAnalytics(parts[1]);
      case 'admin': return viewAdmin();
      case 'students': return viewStudentRegister();
      case 'programmes': return viewProgrammes();
      case 'settings': return viewSettings(parts[1]);
      case 'profile': return viewProfile();
      default: return viewDashboard();
    }
  }
  /* Sign-out after 10 minutes without activity, for staff and students alike. Activity in any tab counts for all tabs.
     A warning appears one minute before. While someone is active, a light keep-alive tells the server every few minutes,
     so a long stretch of typing (a gradebook, say) never ends in a surprise sign-out. The exam screen has its own rules. */
  const IDLE_MS = 10 * 60000, WARN_MS = 9 * 60000, PING_MS = 4 * 60000;
  let lastAct = Date.now(), lastPing = Date.now(), idleWarn = null, idleTick = null;
  const signedInAs = () => state.token ? 'staff' : sstate.token ? 'student' : '';
  const onExam = () => /^#\/exam\//.test(location.hash);
  function lastActivity() { let shared = 0; try { shared = Number(localStorage.getItem('eep_act')) || 0; } catch (e) {} return Math.max(lastAct, shared); }
  function markActive() {
    const now = Date.now();
    if (now - lastAct < 2000 && !idleWarn) return;
    lastAct = now;
    try { localStorage.setItem('eep_act', String(now)); } catch (e) {}
    if (idleWarn) { idleWarn.remove(); idleWarn = null; }
    const who = signedInAs();
    if (who && !onExam() && now - lastPing > PING_MS) {
      lastPing = now;
      (who === 'staff' ? rawApi({ action: 'auth.touch', token: state.token }) : rawApi({ action: 'student.touch', token: sstate.token })).catch(() => {});
    }
  }
  ['mousedown', 'keydown', 'touchstart', 'wheel', 'scroll', 'input'].forEach(ev => document.addEventListener(ev, markActive, { passive: true, capture: true }));
  let moveT = 0; document.addEventListener('mousemove', () => { const n = Date.now(); if (n - moveT > 5000) { moveT = n; markActive(); } }, { passive: true });
  function idleSignOut() {
    const who = signedInAs();
    if (idleWarn) { idleWarn.remove(); idleWarn = null; }
    $$('.modal-bg').forEach(m => m.remove());
    gbDirty = false; window.onbeforeunload = null;
    const msg = 'You were signed out after 10 minutes without activity. Log in again to continue.';
    try { sessionStorage.setItem(who === 'staff' ? 'eep_flash' : 'eep_sflash', msg); } catch (e) {}
    if (who === 'staff') { rawApi({ action: 'auth.logout', token: state.token }).catch(() => {}); logoutLocal(); location.hash = '#/login'; }
    else { rawApi({ action: 'student.logout', token: sstate.token }).catch(() => {}); studentLogoutLocal(); location.hash = '#/student/login'; }
  }
  function checkIdle() {
    if (!signedInAs() || onExam()) { if (idleWarn) { idleWarn.remove(); idleWarn = null; } return; }
    const idle = Date.now() - lastActivity();
    if (idle >= IDLE_MS) return idleSignOut();
    if (idle >= WARN_MS) {
      const left = Math.max(1, Math.ceil((IDLE_MS - idle) / 1000));
      if (!idleWarn) {
        idleWarn = document.createElement('div'); idleWarn.className = 'idle-warn'; idleWarn.setAttribute('role', 'alertdialog'); idleWarn.setAttribute('aria-live', 'assertive');
        idleWarn.innerHTML = '<div><b>Still there?</b><p></p></div><button class="btn btn-primary">Stay signed in</button>';
        $('button', idleWarn).addEventListener('click', () => { lastPing = 0; markActive(); });
        document.body.appendChild(idleWarn);
      }
      $('p', idleWarn).textContent = 'You will be signed out in ' + left + ' second' + (left === 1 ? '' : 's') + ' because there has been no activity.' + (gbDirty ? ' Unsaved gradebook changes will be lost.' : '');
    } else if (idleWarn) { idleWarn.remove(); idleWarn = null; }
  }
  idleTick = setInterval(checkIdle, 1000);
  // signing out in one tab signs out the others
  window.addEventListener('storage', e => {
    if (e.key === 'eep_token' && !e.newValue && state.token) { logoutLocal(); location.hash = '#/login'; }
    if (e.key === 'eep_stoken' && !e.newValue && sstate.token) { studentLogoutLocal(); location.hash = '#/student/login'; }
  });
  window.addEventListener('hashchange', route);
  window.EEPApp = { api: null, route };
  route();
})();
