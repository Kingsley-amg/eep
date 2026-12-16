/* Electronic Examination Portal (EEP) - student exam */
(function () {
  'use strict';
  const API = window.EEP_API;
  const LETTERS = 'ABCDEFGH';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Question text: lines that start with | are drawn as a table (first row = column headings).
     Everything is escaped, so no HTML from a question can run. */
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
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  };

  let root = null, code = '', info = null, st = null, sess = '';
  let stream = null, camTimer = null, tick = null, deadline = 0, busy = false, choice = null, timeUpSent = false;
  let listeners = [], lastViolation = {}, active = false, warnOpen = false;
  // check-ins, interruptions and time away
  let beat = null, offline = false, offSince = 0, offTimer = null, frozenLeft = 0, pausedSeen = 0, leftAt = 0, leaveSent = Promise.resolve();
  const BEAT_MS = 20000;
  let lastContact = 0;
  // all-questions-on-one-page mode
  let answers = {}, dirty = false, saving = false, saveTimer = null, lastSaveOk = true;

  async function call(action, body, tries) {
    tries = tries == null ? 2 : tries;
    let busyTries = 0;
    for (let i = 0; i <= tries; i++) {
      try {
        const r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ action }, body)) });
        const out = await r.json();
        if (out && out.code === 'BUSY' && busyTries < 4) {   // the server asked us to wait: try again shortly, without bothering the student
          busyTries++; i--;
          await new Promise(res => setTimeout(res, 1500 + Math.random() * 3000 * busyTries));
          continue;
        }
        if (out && out.ok && sess && body && body.sess === sess) lastContact = Date.now();
        return out;
      } catch (e) {
        if (i === tries) return { ok: false, error: 'Connection problem. Check your internet and try again. Your timer is still running.', net: true };
        await new Promise(res => setTimeout(res, 1200 * (i + 1)));
      }
    }
  }

  function on(target, ev, fn, opts) { target.addEventListener(ev, fn, opts); listeners.push([target, ev, fn, opts]); }
  function offAll() { listeners.forEach(l => l[0].removeEventListener(l[1], l[2], l[3])); listeners = []; }

  function stop() {
    active = false;
    offAll();
    clearInterval(tick); tick = null;
    clearInterval(beat); beat = null; clearTimeout(offTimer); offTimer = null; offline = false;
    clearTimeout(camTimer); camTimer = null;
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    document.body.classList.remove('exam-body', 'exam-live');
    $$('.watermark, .cam-float, .warn-veil, .net-veil').forEach(n => n.remove());
  }

  async function start(el, examCode) {
    stop();
    root = el; code = String(examCode || '').toUpperCase();
    document.body.classList.add('exam-body');
    document.title = 'Exam · Electronic Examination Portal';
    root.innerHTML = '<div class="x-wrap"><div class="empty"><p>Loading the exam…</p></div></div>';
    if (!code) return fatal('No exam code', 'Open the exam link your lecturer shared. It ends with #/exam/ followed by a code.');
    const r = await call('exam.info', { code });
    if (!r.ok) return fatal('Exam not available', r.error);
    info = r.exam;
    document.title = info.title + ' · EEP';
    sess = store.get('eep_sess_' + code) || '';
    if (sess) {
      const s = await call('exam.state', { sess });
      if (s.ok && (s.screen === 'question' || s.screen === 'all')) return resumeGate(s);
      if (s.ok && s.screen === 'done') { store.set('eep_sess_' + code, null); return showDone(s); }
      store.set('eep_sess_' + code, null); sess = '';
    }
    landing();
  }

  function header() {
    return '<div class="x-head"><div class="seal">EEP</div><div class="who"><b>Electronic Examination Portal</b>' + esc(info ? info.institution || info.lecturer : '') + '</div></div>';
  }

  function fatal(title, text) {
    root.innerHTML = '<div class="x-wrap">' + (info ? header() : '<div class="x-head"><div class="seal">EEP</div><div class="who"><b>Electronic Examination Portal</b></div></div>') +
      '<div class="panel done-card"><h2>' + esc(title) + '</h2><p class="muted">' + esc(text) + '</p></div></div>';
  }

  function fmtWhen(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''; }

  function rulesHtml() {
    const i = info, items = [];
    items.push('<b>Format.</b> ' + i.questions + ' multiple-choice questions. Choose the one best answer for each. The quiz is marked out of ' + i.totalScore + '.');
    items.push('<b>Time.</b> You have ' + i.durationMin + ' minutes. The countdown starts when you click <i>Start the exam</i> and is kept on the server.' + (i.closeAt ? ' The exam closes at ' + esc(fmtWhen(i.closeAt)) + '.' : ''));
    items.push(i.pauseOnDisconnect ? '<b>If your connection drops or your phone switches off.</b> Your clock pauses and the questions are hidden until you are back. Open the same link and sign in again if the page closed: you continue from where you stopped. Up to ' + i.maxPauseMin + ' minutes can be given back in total, and pauses shorter than about a minute are not counted. Leaving the exam page yourself never pauses the clock.'
      : '<b>If your connection drops.</b> Keep answering: your answers are kept on this device and sent when you are back online. The clock keeps running.');
    items.push('<b>Automatic submission.</b> When the time reaches zero your answers are submitted automatically. Unanswered questions score zero.');
    items.push(!i.oneQuestionPerPage ? '<b>Answering.</b> All the questions are on one page. Answer them in any order and change an answer at any time before you submit. Each answer is saved as soon as you choose it. Click <i>Submit exam</i> at the bottom when you finish.'
      : i.allowBack ? '<b>Moving between questions.</b> One question is shown at a time. You can go back and change answers until you submit.'
      : '<b>No going back.</b> One question is shown at a time. Once you click <i>Next</i>, your answer is saved and cannot be changed.');
    items.push('<b>One attempt.</b> You have ' + (i.maxAttempts > 1 ? i.maxAttempts + ' attempts' : 'one attempt') + '. If the page closes or your phone restarts, open the same link and sign in again: you continue where you stopped, with the time that is left.');
    if (i.camera) items.push('<b>Camera required.</b> You cannot start without your camera, and it must stay on until you submit. Turning it off, covering it or blocking it is recorded as a violation and hides the exam until the camera is back on. Your camera takes a photo of you about every ' + (i.cameraIntervalSec < 90 ? i.cameraIntervalSec + ' seconds' : Math.round(i.cameraIntervalSec / 60) + ' minutes') + ' during the exam. Photos go only to your lecturer\'s Google Drive and are used to confirm who wrote the exam. A small preview shows in the corner so you can see you are in frame. If you refuse the camera or it stops, you can continue, but your attempt is flagged for your lecturer.');
    if (i.requireFullscreen) items.push('<b>Fullscreen.</b> The exam fills the screen. Leaving fullscreen is recorded.');
    items.push('<b>Stay on the exam page.</b> Switching to another tab, app or window is recorded, with how long you were away, and the Back button is turned off. Each time a rule is broken the questions are covered and you see a warning and how many violations you have left' + (i.maxViolations > 0 ? '. After ' + i.maxViolations + ' violations your exam is submitted automatically with the answers you have saved' : '') + '.' + (i.leaveLimitSec ? ' <b>Staying away for more than ' + i.leaveLimitSec + ' seconds submits your exam at once.</b>' : '') + ' Incoming calls count as leaving: turn on Do Not Disturb before you start.');
    if (i.blockCopy) items.push('<b>No copying.</b> Copy, paste, right-click, printing and screenshot shortcuts are blocked and recorded.');
    if (i.watermark) items.push('<b>Watermark.</b> Your name and Student ID appear faintly across the screen.');
    items.push('<b>Conduct.</b> Work alone. Notes, other websites and help from other people are not allowed. Never use another student\'s details: it uses up their attempt.');
    items.push('<b>Before you start.</b> Charge your device, use stable internet, sit in good light facing the screen, and close other apps.');
    items.push('<b>Results.</b> ' + (i.showResult === 'none' ? 'Your score is not shown when you finish. Your lecturer will release results.' : i.showResult === 'score' ? 'You see your score when you finish.' : 'You see your score and the correct answers when you finish.'));
    return '<ol class="rules">' + items.map(x => '<li>' + x + '</li>').join('') + '</ol>';
  }

  function landing() {
    const i = info;
    const w = i.window || {};
    let banner = '';
    if (i.status === 'draft') banner = '<div class="alert alert-info">This exam is not open yet. Wait for your lecturer to open it, then reload this page.</div>';
    else if (i.status === 'closed') banner = '<div class="alert alert-err">This exam is closed.</div>';
    else if (w.state === 'not_yet') banner = '<div class="alert alert-info">This exam opens on ' + esc(fmtWhen(i.openAt)) + '. Reload this page then.</div>';
    else if (w.state === 'ended') banner = '<div class="alert alert-err">This exam has ended.</div>';
    const canStart = i.status === 'open' && w.state === 'open';
    root.innerHTML = '<div class="x-wrap">' + header() +
      '<section class="x-hero"><div class="course">' + esc(i.courseCode + ' · ' + i.courseTitle) + '</div><h1>' + esc(i.title) + '</h1><div>' + esc(i.lecturer) + '</div>' +
      '<div class="x-facts"><div><b>' + i.questions + '</b><span>questions</span></div><div><b>' + i.durationMin + '</b><span>minutes</span></div><div><b>' + i.totalScore + '</b><span>marks</span></div><div><b>' + i.maxAttempts + '</b><span>attempt' + (i.maxAttempts > 1 ? 's' : '') + '</span></div></div></section>' +
      banner +
      '<div class="panel"><h2>Instructions</h2><p class="muted">Read every point before you start.</p>' + rulesHtml() +
      (i.instructions ? '<div class="alert alert-info" style="margin-top:14px;white-space:pre-wrap"><b>From your lecturer:</b>\n' + esc(i.instructions) + '</div>' : '') + '</div>' +
      (i.camera ? '<div class="panel"><h2>Camera check</h2><div class="cam-check"><div class="cam-box" id="camBox">Camera off</div><div><p>Turn on your camera now to check that your face is clearly visible. Your browser will ask for permission: choose <b>Allow</b>.</p>' +
        '<button class="btn btn-ghost" id="camBtn" type="button">Turn on camera</button><p class="small muted" id="camMsg" style="margin-top:8px"></p></div></div></div>' : '') +
      '<div class="panel"><h2>Sign in</h2><div id="msg"></div><form id="sf" novalidate>' + signInFields(i) +
      (i.needsAccessCode ? '<div class="field"><label class="f" for="sac">Exam access code <span class="hint">(given in the exam room)</span></label><input id="sac" name="accessCode" type="text" autocomplete="off"></div>' : '') +
      '<label class="check"><input type="checkbox" id="agree"><span>I have read the instructions. I understand the ' + i.durationMin + '-minute timer starts when I click <i>Start the exam</i>' +
      (i.oneQuestionPerPage && !i.allowBack ? ', that I cannot go back after clicking <i>Next</i>' : '') + (i.camera ? ', and I agree to camera photos being taken and sent to my lecturer during the exam' : '') + '.</span></label>' +
      '<button class="btn btn-primary btn-lg btn-block" type="submit" id="go" style="margin-top:16px"' + (canStart ? '' : ' disabled') + '>Start the exam</button></form></div></div>';
    if (i.camera) $('#camBtn').addEventListener('click', () => startCamera(true));
    $('#sf').addEventListener('submit', e => { e.preventDefault(); signIn(); });
    if ($('#notme')) $('#notme').addEventListener('click', e => { e.preventDefault(); useAccount = false; landing(); });
    if ($('#usephone')) $('#usephone').addEventListener('click', e => { e.preventDefault(); usePhone = !usePhone; landing(); });
  }

  // How this student signs in: their portal session, Student ID + password, or Student ID + class-list phone
  let useAccount = true, usePhone = false;
  const student = () => { try { const t = store.get('eep_stoken'), me = JSON.parse(store.get('eep_sme') || 'null'); return t && me ? { token: t, me } : null; } catch (e) { return null; } };
  function signInMode(i) {
    if (i.studentLogin === 'phone') return 'phone';
    if (useAccount && student() && !student().me.mustChange) return 'account';
    if (i.studentLogin === 'either' && usePhone) return 'phone';
    return 'password';
  }
  function signInFields(i) {
    const mode = signInMode(i), portal = location.href.split('#')[0];
    if (mode === 'account') {
      const me = student().me;
      return '<div class="signed-as"><div><b>' + esc(me.fullName) + '</b><span>' + esc(me.studentId) + ' · signed in to the student portal</span></div><a href="#" id="notme">Not you?</a></div>';
    }
    return '<div class="grid-2"><div class="field"><label class="f" for="sid">Student ID</label><input id="sid" name="studentId" type="text" autocomplete="username" autocapitalize="characters" placeholder="Your index number"></div>' +
      (mode === 'phone' ? '<div class="field"><label class="f" for="sph">Phone number</label><input id="sph" name="phone" type="tel" autocomplete="tel" placeholder="0241234567"></div></div>'
        : '<div class="field"><label class="f" for="spw">Portal password</label><input id="spw" name="password" type="password" autocomplete="current-password"></div></div>' +
          '<p class="small muted" style="margin:-6px 0 12px">No account yet? <a href="' + esc(portal) + '#/student/register">Register on the student portal</a> first. Forgot it? <a href="' + esc(portal) + '#/student/forgot">Reset your password</a>.</p>') +
      (i.studentLogin === 'either' ? '<p class="small" style="margin:-4px 0 12px"><a href="#" id="usephone">' + (mode === 'phone' ? 'Sign in with your portal password instead' : 'Sign in with the phone number on the class list instead') + '</a></p>' : '');
  }

  const camHelp = e => 'The camera could not start (' + (e && e.name === 'NotAllowedError' ? 'permission refused' : 'no camera found, or another app is using it') +
    '). This exam needs your camera. Allow the camera for this site (the camera icon in the address bar or your browser settings), close other apps that use the camera, then try again.';

  /** Camera stopped, unplugged, blocked by the browser, or muted for a while (privacy switch, lens covered by the system): the student must turn it back on. */
  function watchTrack(sm) {
    sm.getVideoTracks().forEach(t => {
      t.onended = () => { if (stream === sm) { stream = null; cameraLost('Camera stopped'); } };
      t.onmute = () => { clearTimeout(muteTimer); muteTimer = setTimeout(() => { if (stream === sm && t.muted) { try { t.stop(); } catch (e) {} stream = null; cameraLost('Camera blocked or covered'); } }, 6000); };
      t.onunmute = () => clearTimeout(muteTimer);
    });
  }
  let muteTimer = null;

  function cameraLost(why) {
    if (!active) return;
    camFloatState(false);
    countViolation('camera_off', why);
    if ($('.cam-veil')) return;
    const v = document.createElement('div'); v.className = 'warn-veil cam-veil'; v.setAttribute('role', 'alertdialog');
    v.innerHTML = '<div class="box"><h2>Turn your camera back on</h2><p>The camera must stay on for the whole exam. Turning it off was recorded as a violation, and the exam stays hidden until the camera is back on. Your time is still running.</p>' +
      '<p class="viol-left"></p><button class="btn btn-gold btn-lg" id="camback">Turn the camera back on</button><p class="small" id="cammsg" style="margin-top:10px"></p></div>';
    document.body.appendChild(v);
    updateViol();
    $('#camback', v).addEventListener('click', async () => {
      const ok = await startCamera(false);
      if (!ok) { $('#cammsg', v).textContent = camHelp(lastCamError); return; }
      attachFloat(); report('camera_on', 'turned back on'); scheduleShot(2500); v.remove();
    });
  }

  function attachFloat() {
    let cf = $('.cam-float');
    if (!cf) { cf = document.createElement('div'); cf.className = 'cam-float'; document.body.appendChild(cf); }
    cf.classList.remove('off'); cf.innerHTML = '<span class="rec">REC</span>';
    const vd = document.createElement('video'); vd.autoplay = true; vd.muted = true; vd.playsInline = true; vd.srcObject = stream; cf.appendChild(vd);
  }
  let lastCamError = null;

  async function startCamera(preview) {
    if (stream) return true;
    const msg = $('#camMsg');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { if (msg) msg.textContent = 'This browser cannot use the camera, and this exam needs one. Open the exam link in Chrome, Edge, Firefox or Safari.'; return false; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      watchTrack(stream);
      if (preview && $('#camBox')) {
        const v = document.createElement('video'); v.autoplay = true; v.muted = true; v.playsInline = true; v.srcObject = stream;
        $('#camBox').innerHTML = ''; $('#camBox').appendChild(v);
        if (msg) msg.textContent = 'Camera is on. Make sure your whole face is visible.';
        $('#camBtn').textContent = 'Camera is on'; $('#camBtn').disabled = true;
      }
      return true;
    } catch (e) {
      lastCamError = e;
      if (msg) msg.textContent = camHelp(e);
      return false;
    }
  }

  async function goFullscreen() {
    const el = document.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fn) return false;
    try { await fn.call(el); return true; } catch (e) { return false; }
  }
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

  async function signIn() {
    const m = $('#msg');
    const show = t => { m.innerHTML = t ? '<div class="alert alert-err" role="alert">' + esc(t) + '</div>' : ''; };
    const mode = signInMode(info);
    const creds = {};
    if (mode === 'account') creds.studentToken = student().token;
    else {
      creds.studentId = $('#sid').value.trim();
      if (!creds.studentId) return show('Enter your Student ID.');
      if (mode === 'phone') { creds.phone = $('#sph').value.trim(); if (!creds.phone) return show('Enter your phone number.'); }
      else { creds.password = $('#spw').value; if (!creds.password) return show('Enter your portal password.'); }
    }
    if (!$('#agree').checked) return show('Tick the box to confirm you have read the instructions' + (info.camera ? ' and agree to camera photos.' : '.'));
    const go = $('#go'); go.disabled = true; go.textContent = 'Checking your details…';
    if (info.requireFullscreen) await goFullscreen();
    let camOk = false;
    if (info.camera) {
      camOk = await startCamera(false);
      if (!camOk) { go.disabled = false; go.textContent = 'Start the exam'; if (document.exitFullscreen && isFull()) document.exitFullscreen().catch(() => {}); return show(camHelp(lastCamError)); }
    }
    const r = await call('exam.start', Object.assign({ code, accessCode: $('#sac') ? $('#sac').value.trim() : '', consent: true, device: deviceInfo(), did: deviceId() }, creds));
    go.disabled = false; go.textContent = 'Start the exam';
    if (!r.ok) {
      if (document.exitFullscreen && isFull()) document.exitFullscreen().catch(() => {});
      if (r.code === 'SAUTH') { store.set('eep_stoken', null); store.set('eep_sme', null); useAccount = false; landing(); $('#msg').innerHTML = '<div class="alert alert-err" role="alert">Your portal session has ended. Sign in with your Student ID and password.</div>'; return; }
      return show(r.error);
    }
    if (r.screen === 'queue') return waitInQueue(r, creds, camOk);
    sess = r.sess; store.set('eep_sess_' + code, sess);
    beginLive(r, camOk);
  }

  /* The waiting room: the seats are full, so the student waits for a turn. The page shows their place and an estimated
     start time that counts down here, checks in now and then, and starts the exam by itself when it is their turn.
     The exam clock only starts when the exam itself starts. */
  let qTimer = null, qTick = null;
  function waitInQueue(r, creds, camOk) {
    let ticket = r.ticket, etaAt = Date.now() + (r.etaMs || 60000), calledBy = 0, starting = false;
    const mmss = ms => { const t = Math.max(0, Math.round(ms / 1000)); const m = Math.floor(t / 60), x = t % 60; return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ':' + String(x).padStart(2, '0'); };
    root.innerHTML = '<div class="x-wrap">' + header() + '<div class="panel done-card queue-card" aria-live="polite">' +
      '<div class="q-ring" aria-hidden="true"><span id="qpos">' + (r.position || '') + '</span></div>' +
      '<h2 id="qtitle">You are in the queue</h2><p class="muted" id="qtext"></p>' +
      '<p class="q-count"><span class="small muted" id="qlabel">Estimated start in</span><b id="qeta">' + mmss(etaAt - Date.now()) + '</b></p>' +
      '<p class="small muted">Keep this page open. Your exam starts here by itself when it is your turn, and your exam time only starts then.</p>' +
      '<div id="qmsg"></div></div></div>';
    const paint = q => {
      if (q.called) {
        calledBy = q.startBy ? Date.now() + (q.startBy - q.now) : Date.now() + 180000;
        $('#qtitle').textContent = 'It is your turn';
        $('#qtext').textContent = 'Your exam is starting now.';
        $('#qpos').textContent = '✓';
        return;
      }
      etaAt = Date.now() + q.etaMs;
      $('#qpos').textContent = q.position;
      $('#qtext').textContent = q.position === 1 ? 'You are next. ' + q.writing + ' of ' + q.seats + ' students are writing now.'
        : (q.position - 1) + ' student' + (q.position === 2 ? ' is' : 's are') + ' ahead of you. ' + q.writing + ' of ' + q.seats + ' are writing now.';
    };
    const go = async () => {
      if (starting) return; starting = true;
      clearInterval(qTick); clearTimeout(qTimer);
      $('#qlabel').textContent = 'Starting';
      $('#qeta').textContent = '…';
      const s = await call('exam.start', Object.assign({ code, ticket, consent: true, device: deviceInfo(), did: deviceId() }, creds));
      starting = false;
      if (!s.ok) { $('#qmsg').innerHTML = '<div class="alert alert-err" role="alert">' + esc(s.error) + '</div>'; schedule(10); return; }
      if (s.screen === 'queue') { ticket = s.ticket; paint(s); tick(); schedule(s.poll || 15); return; }
      sess = s.sess; store.set('eep_sess_' + code, sess);
      beginLive(s, camOk);
    };
    const poll = async () => {
      const q = await call('exam.queue', { code, ticket }, 1);
      if (!q.ok) { if (q.code === 'NOQUEUE') return go(); schedule(20); return; }
      if (q.screen === 'go' || q.screen === 'gone' || q.called) { if (q.called) paint(q); return go(); }
      paint(q); schedule(q.poll || 20);
    };
    const schedule = sec => { clearTimeout(qTimer); qTimer = setTimeout(poll, sec * 1000 * (0.85 + Math.random() * 0.3)); };
    const tick = () => { clearInterval(qTick); qTick = setInterval(() => { const el = $('#qeta'); if (el) el.textContent = mmss(etaAt - Date.now()); }, 1000); };
    paint(r); tick(); schedule(r.poll || 20);
  }

  /** A random id kept by this browser, so the lecturer can see when two students sat on one device. */
  function deviceId() {
    let d = store.get('eep_did');
    if (!/^[a-z0-9]{12,40}$/.test(d || '')) { d = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join(''); store.set('eep_did', d); }
    return d;
  }
  function deviceInfo() {
    const ua = navigator.userAgent;
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Other';
    const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return os + ' · ' + br + ' · ' + screen.width + 'x' + screen.height;
  }

  function resumeGate(s) {
    root.innerHTML = '<div class="x-wrap">' + header() + '<div class="panel done-card"><div class="seal lg">EEP</div><h2>Your exam is in progress</h2><p class="muted">' + esc(s.name) + ', ' +
      (s.screen === 'all' ? 'you have answered ' + s.answeredCount + ' of ' + s.total + ' questions' : 'you are on question ' + (s.index + 1) + ' of ' + s.total) +
      '. Your saved answers are kept. The timer kept running while you were away.</p><div id="resmsg"></div><button class="btn btn-primary btn-lg" id="cont">Continue the exam</button></div></div>';
    $('#cont').addEventListener('click', async () => {
      if (info.requireFullscreen) await goFullscreen();
      const camOk = info.camera ? await startCamera(false) : false;
      if (info.camera && !camOk) { $('#resmsg').innerHTML = '<div class="alert alert-err" role="alert">' + esc(camHelp(lastCamError)) + '</div>'; return; }
      const fresh = await call('exam.state', { sess });
      if (!fresh.ok) { store.set('eep_sess_' + code, null); return fatal('Session ended', fresh.error); }
      beginLive(fresh, camOk);
    });
  }

  /* ------------------------------------------------------------------ live exam */
  function beginLive(s, camOk) {
    active = true; st = s;
    document.body.classList.add('exam-live');
    if (info.watermark) {
      const wm = document.createElement('div'); wm.className = 'watermark';
      const line = (s.name + '  ' + s.studentId + '  ').repeat(8);
      wm.innerHTML = Array.from({ length: 14 }, (_, i) => '<div style="top:' + (i * 9 - 10) + '%">' + esc(line) + '</div>').join('');
      document.body.appendChild(wm);
    }
    if (info.camera) {
      const cf = document.createElement('div'); cf.className = 'cam-float'; cf.innerHTML = '<span class="rec">REC</span>';
      document.body.appendChild(cf);
      if (stream) { attachFloat(); report('camera_on', ''); scheduleShot(2500); }
      else cameraLost('Camera not available');
    }
    if (info.requireFullscreen && !(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) report('no_fullscreen', 'Device does not support fullscreen');
    guard();
    startBeat();
    render(s);
  }

  function camFloatState(onState) {
    const cf = $('.cam-float'); if (!cf) return;
    cf.classList.toggle('off', !onState);
    if (!onState) cf.innerHTML = '<span class="rec" style="background:#c8423b">CAMERA OFF</span>';
  }

  function scheduleShot(ms) {
    clearTimeout(camTimer);
    const base = (info.cameraIntervalSec || 120) * 1000;
    camTimer = setTimeout(takeShot, ms != null ? ms : base * (0.8 + Math.random() * 0.4));
  }

  function takeShot() {
    if (!active) return;
    if (!stream) { scheduleShot(); return; }
    const v = $('.cam-float video');
    if (!v || !v.videoWidth) { scheduleShot(4000); return; }
    const c = document.createElement('canvas');
    const w = 320, h = Math.round(320 * v.videoHeight / v.videoWidth);
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    try {   // a nearly black picture usually means the lens is covered
      const px = c.getContext('2d').getImageData(0, 0, w, h).data; let sum = 0, n = 0;
      for (let i = 0; i < px.length; i += 160) { sum += px[i] + px[i + 1] + px[i + 2]; n += 3; }
      if (n && sum / n < 14 && Date.now() - (lastViolation.dark || 0) > 120000) { lastViolation.dark = Date.now(); report('camera_dark', 'Picture almost black'); notice('Your camera picture is almost black. Uncover the camera and sit facing the screen in good light.'); }
    } catch (e) {}
    const data = c.toDataURL('image/jpeg', 0.6);
    call('exam.photo', { sess, image: data, index: st && st.index != null ? st.index : '' }, 1).then(r => { if (r && r.code === 'MOVED') moved(r.error); });
    scheduleShot();
  }

  function report(type, detail) {
    if (!active || !sess) return Promise.resolve();
    return call('exam.event', { sess, type, detail: detail || '' }, 1).then(r => {
      if (!r) return;
      if (r.ok && r.screen === 'done') { showDone(r); return; }
      if (r.ok && typeof r.violations === 'number' && st) { st.violations = Math.max(st.violations || 0, r.violations); if (r.maxViolations !== undefined) info.maxViolations = r.maxViolations; updateViol(); }
      if (!r.ok && r.code === 'MOVED') moved(r.error);
    });
  }

  const VIOLATION_TEXT = {
    camera_off: 'Your camera was turned off or blocked.', tab_hidden: 'You left the exam tab or switched apps.', window_blur: 'You clicked outside the exam window.', fullscreen_exit: 'You left fullscreen.',
    copy: 'Copying is not allowed.', paste: 'Pasting is not allowed.', context_menu: 'Right-click is not allowed.', devtools_key: 'Developer tools are not allowed.', print_key: 'Printing and screenshots are not allowed.'
  };

  function violation(type, detail) {
    const now = Date.now();
    // one leaving action fires blur, hidden and fullscreen exit together: count it once
    if ((type === 'window_blur' || type === 'tab_hidden' || type === 'fullscreen_exit') && now - (lastViolation.leave || 0) < 2500) return;
    if (type === 'window_blur' || type === 'tab_hidden' || type === 'fullscreen_exit') lastViolation.leave = now;
    if (now - (lastViolation[type] || 0) < 1500) return;
    lastViolation[type] = now;
    const leaving = type === 'window_blur' || type === 'tab_hidden' || type === 'fullscreen_exit';
    if (leaving && !leftAt) leftAt = now;
    const sent = countViolation(type, detail);
    if (leaving) leaveSent = sent || Promise.resolve();
    warn(type);
  }

  function countViolation(type, detail) {
    st.violations = (st.violations || 0) + 1;
    updateViol();
    return report(type, detail);
  }

  /** The student is back on the exam page: tell the server how long they were away (it decides, with its own clock). */
  function cameBack() {
    if (!active || !leftAt || document.hidden) return;
    const ms = Date.now() - leftAt; leftAt = 0;
    const p = $('.viol-away'); if (p) p.textContent = ms >= 2000 ? 'You were away from the exam for ' + fmtAway(ms) + '.' : '';
    leaveSent.then(() => report('back', String(ms)));
  }
  function fmtAway(ms) { const sec = Math.round(ms / 1000); return sec < 60 ? sec + ' seconds' : Math.floor(sec / 60) + ' min ' + (sec % 60) + ' s'; }

  /* Regular check-in. The server adds back time lost to a dropped connection or a dead phone (not to leaving the page). */
  // any successful request counts as a check-in, so the page only pings when it has been quiet for a while
  function startBeat() { clearInterval(beat); beat = setInterval(() => { if (active && !document.hidden && !offline && Date.now() - lastContact > BEAT_MS / 2) ping(); }, BEAT_MS); }
  async function ping() {
    const sentAt = Date.now();
    const r = await call('exam.ping', { sess }, 1);
    if (!active || (offline && sentAt < offSince)) return;   // a reply to a request sent before the connection dropped
    if (!r || r.net) { goOffline(); return; }
    if (!r.ok) { if (r.code === 'MOVED') moved(r.error); return; }
    if (r.screen === 'done') { showDone(r); return; }
    const was = offline;
    if (offline) goOnline();
    if (typeof r.remainingMs === 'number') deadline = Date.now() + r.remainingMs;
    if (r.pausedMs > pausedSeen) {
      if (pausedSeen || was || r.pauses) notice('Your connection was lost, so your clock was paused. ' + fmtAway(r.pausedMs - pausedSeen) + ' was added back to your time.');
      pausedSeen = r.pausedMs;
    }
    drawTimer();
  }
  function goOffline() {
    if (!active || offline) return;
    offline = true; offSince = Date.now();
    frozenLeft = Math.max(0, deadline - Date.now());
    if (info.pauseOnDisconnect) {
      let v = $('.net-veil');
      if (!v) {
        v = document.createElement('div'); v.className = 'net-veil'; v.setAttribute('role', 'alertdialog');
        v.innerHTML = '<div class="box"><h2>No connection</h2><p>Your clock is paused and the questions are hidden until you are back online. Your answers are kept on this device.</p>' +
          '<p class="small">Check your Wi-Fi or mobile data. If your phone switches off, open the exam link again and sign in: you continue where you stopped. Up to ' + info.maxPauseMin + ' minutes of lost time can be given back in total.</p>' +
          '<p class="net-try small">Trying to reconnect…</p></div>';
        document.body.appendChild(v);
      }
    } else notice('No connection. Keep answering: your answers are kept on this device and sent when you are back online. Your clock keeps running.');
    retryOnline();
  }
  function retryOnline() { clearTimeout(offTimer); offTimer = setTimeout(async () => { if (!active || !offline) return; await ping(); if (offline) retryOnline(); }, 5000); }
  function goOnline() {
    offline = false; clearTimeout(offTimer);
    $$('.net-veil').forEach(n => n.remove());
    if (st && st.screen === 'all' && dirty) queueSave(0);
  }

  /** "2 of 5 violations used, 3 left": in the top bar all the time, and on every warning. */
  function violText(long) {
    const n = (st && st.violations) || 0, max = info.maxViolations || 0;
    if (max > 0) {
      const left = Math.max(0, max - n);
      if (!long) return n ? n + ' of ' + max + ' violations' : 'No violations';
      return left > 1 ? 'You have ' + left + ' violations left. After ' + max + ' your exam is submitted automatically.'
        : left === 1 ? 'Last warning: one more violation and your exam is submitted automatically.' : 'Your exam is being submitted automatically.';
    }
    return long ? (n === 1 ? '1 violation recorded.' : n + ' violations recorded.') + ' Your lecturer sees every one.' : (n ? n + (n === 1 ? ' violation' : ' violations') : 'No violations');
  }
  function violHtml() { return '<div class="x-viol" id="xviol" aria-live="polite"></div>'; }
  function updateViol() {
    const n = (st && st.violations) || 0, max = info.maxViolations || 0, left = max ? max - n : 99;
    const b = $('#xviol');
    if (b) { b.textContent = violText(false); b.className = 'x-viol' + (n ? ' has' : '') + (left <= 1 ? ' last' : ''); }
    $$('.viol-left').forEach(p => { p.innerHTML = '<b>' + esc(violText(true)) + '</b>'; p.classList.toggle('last', left <= 1); });
  }

  function warn(type) {
    let v = $('.warn-veil:not(.cam-veil)');
    if (!v) {
      v = document.createElement('div'); v.className = 'warn-veil'; v.setAttribute('role', 'alertdialog');
      v.innerHTML = '<div class="box"><h2>Violation recorded</h2><p class="viol-what"></p><p class="viol-away"></p><p class="viol-left"></p>' +
        (info.leaveLimitSec ? '<p class="small">Staying away from the exam for more than ' + info.leaveLimitSec + ' seconds submits it automatically.</p>' : '') +
        '<button class="btn btn-gold btn-lg" id="backbtn">Return to the exam</button></div>';
      document.body.appendChild(v);
      $('#backbtn', v).addEventListener('click', async () => {
        if (info.requireFullscreen && !isFull()) await goFullscreen();
        v.remove(); warnOpen = false;
        cameBack();
      });
    }
    warnOpen = true;
    $('.viol-what', v).textContent = (VIOLATION_TEXT[type] || 'This action is not allowed.') + ' Your lecturer can see this.';
    updateViol();
  }

  function notice(text) {
    let n = $('.x-notice');
    if (!n) { n = document.createElement('div'); n.className = 'x-notice'; n.setAttribute('role', 'status'); document.body.appendChild(n); }
    n.textContent = text; n.hidden = false;
    clearTimeout(n._t); n._t = setTimeout(() => { n.hidden = true; }, 12000);
  }

  function guard() {
    on(document, 'visibilitychange', () => { if (document.hidden) violation('tab_hidden', ''); });
    on(window, 'blur', () => { setTimeout(() => { if (active && !document.hidden && !document.hasFocus()) violation('window_blur', ''); }, 300); });
    const fsChange = () => { if (active && info.requireFullscreen && !isFull()) violation('fullscreen_exit', ''); };
    on(document, 'fullscreenchange', fsChange); on(document, 'webkitfullscreenchange', fsChange);
    if (info.blockCopy) {
      ['copy', 'cut'].forEach(ev => on(document, ev, e => { e.preventDefault(); violation('copy', ev); }));
      on(document, 'paste', e => { e.preventDefault(); violation('paste', ''); });
      on(document, 'contextmenu', e => { e.preventDefault(); violation('context_menu', ''); });
      on(document, 'selectstart', e => { if (!e.target.closest || !e.target.closest('input, textarea')) e.preventDefault(); });
      on(document, 'dragstart', e => e.preventDefault());
      on(window, 'beforeprint', () => violation('print_key', 'print dialog'));
      on(document, 'keydown', e => {
        const k = (e.key || '').toLowerCase(), mod = e.ctrlKey || e.metaKey;
        if (k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(k)) || (mod && k === 'u')) { e.preventDefault(); violation('devtools_key', e.key); return; }
        if (mod && ['p', 's'].includes(k)) { e.preventDefault(); violation('print_key', (e.ctrlKey ? 'Ctrl+' : 'Cmd+') + e.key); return; }
        if (mod && ['c', 'x', 'a'].includes(k)) { e.preventDefault(); violation('copy', 'Ctrl+' + e.key); return; }
        if (mod && k === 'v') { e.preventDefault(); violation('paste', 'Ctrl+V'); return; }
      });
      on(document, 'keyup', e => { if (e.key === 'PrintScreen') violation('print_key', 'PrintScreen'); });
    }
    on(window, 'beforeunload', e => { if (active) { e.preventDefault(); e.returnValue = ''; } });
    on(document, 'visibilitychange', () => { if (!document.hidden) { cameBack(); if (!offline) ping(); } });
    on(window, 'focus', cameBack);
    on(window, 'offline', goOffline);
    on(window, 'online', () => { if (offline) ping(); });
    // the Back button (or a back swipe) stays on the exam
    try { history.pushState({ eepExam: 1 }, '', location.href); } catch (e) {}
    on(window, 'popstate', () => {
      if (!active) return;
      try { history.pushState({ eepExam: 1 }, '', location.href); } catch (e) {}
      notice('The Back button does not work during the exam. Use the buttons on the page.');
    });
  }

  function timerHtml() {
    return '<div class="timer" id="timer" role="timer" aria-live="off"><svg viewBox="0 0 62 62"><circle class="track" cx="31" cy="31" r="27"/><circle class="bar" id="tbar" cx="31" cy="31" r="27" stroke-dasharray="169.6" stroke-dashoffset="0"/></svg><div class="tt" id="tt">--:--</div></div>';
  }

  function render(s) {
    if (s.screen === 'all') return renderAll(s);
    st = s; choice = s.chosen;
    if (s.screen !== 'question') return;
    if (!$('#xq')) {
      root.innerHTML = '<div class="x-bar"><div class="x-bar-in"><div class="seal" style="width:36px;height:36px;font-size:.7rem">EEP</div><div class="who"><b>' + esc(s.name) + '</b> · ' + esc(s.studentId) + '<br>' + esc(info.courseCode + ' · ' + info.title) + '</div>' + violHtml() + timerHtml() + '</div><div class="x-progress"><div id="prog"></div></div></div>' +
        '<div class="x-wrap" style="padding-top:0"><div id="xq"></div></div>';
    }
    updateViol();
    const total = s.total;
    $('#prog').style.width = ((s.answeredCount || 0) / total * 100) + '%';
    const last = s.index === total - 1;
    $('#xq').innerHTML = '<div class="x-q"><div class="qn">Question ' + (s.index + 1) + ' of ' + total + '</div><div class="stem">' + richText(s.stem) + '</div>' +
      '<div role="radiogroup" aria-label="Answer options">' + s.options.map((o, k) => '<button type="button" role="radio" aria-checked="' + (choice === k) + '" class="x-opt' + (choice === k ? ' sel' : '') + '" data-k="' + k + '"><span class="l">' + LETTERS[k] + '</span><span class="txt">' + esc(o) + '</span></button>').join('') + '</div>' +
      '<div id="qmsg"></div><div class="x-nav">' +
      (s.allowBack ? '<button class="btn btn-ghost" id="prev"' + (s.index === 0 ? ' disabled' : '') + '>Previous</button>' : '<span></span>') +
      '<div class="row-actions">' + (s.allowBack ? '<button class="btn btn-ghost" id="fin">Submit exam</button>' : '') +
      '<button class="btn btn-primary btn-lg" id="next" disabled>' + (last ? (s.allowBack ? 'Save answer' : 'Submit exam') : 'Next') + '</button></div></div>' +
      (s.allowBack && s.answeredMap ? '<div class="palette" aria-label="Questions">' + s.answeredMap.map((d, i) => '<button class="' + (d ? 'done ' : '') + (i === s.index ? 'cur' : '') + '" data-go="' + i + '" aria-label="Question ' + (i + 1) + '">' + (i + 1) + '</button>').join('') + '</div>' : '') +
      (s.allowBack ? '' : '<p class="x-note">Your answer is final once you click Next.</p>') + '</div>';
    $$('.x-opt').forEach(b => b.addEventListener('click', () => {
      choice = Number(b.dataset.k);
      $$('.x-opt').forEach(x => { x.classList.toggle('sel', x === b); x.setAttribute('aria-checked', x === b); });
      $('#next').disabled = busy;
    }));
    $('#next').disabled = choice == null || busy;
    $('#next').addEventListener('click', () => {
      if (choice == null) return;
      if (last && !s.allowBack) { confirmSubmit(() => send('next')); return; }
      send(last && s.allowBack ? 'stay' : 'next');
    });
    if ($('#prev')) $('#prev').addEventListener('click', () => (choice != null ? send('prev') : jump(s.index - 1)));
    if ($('#fin')) $('#fin').addEventListener('click', () => confirmSubmit(async () => {
      if (choice != null && choice !== s.chosen) await send('stay', true);
      finish();
    }));
    $$('[data-go]').forEach(b => b.addEventListener('click', () => jump(Number(b.dataset.go))));
    deadline = Date.now() + s.remainingMs;
    if (!tick) tick = setInterval(drawTimer, 250);
    drawTimer();
    window.scrollTo(0, 0);
  }

  function confirmSubmit(fn) {
    const unanswered = st.screen === 'all' ? st.total - Object.keys(answers).length
      : st.allowBack && st.answeredMap ? st.answeredMap.filter(x => !x).length - (choice != null && !st.answeredMap[st.index] ? 1 : 0) : 0;
    const v = document.createElement('div'); v.className = 'modal-bg';
    v.innerHTML = '<div class="modal"><h2>Submit your exam?</h2><p>' + (unanswered > 0 ? 'You have ' + unanswered + ' unanswered question' + (unanswered > 1 ? 's' : '') + '. ' : '') + 'After submitting you cannot change any answer.</p>' +
      '<div class="modal-foot"><button class="btn btn-ghost" id="no">Keep working</button><button class="btn btn-primary" id="yes">Submit exam</button></div></div>';
    document.body.appendChild(v);
    $('#no', v).addEventListener('click', () => v.remove());
    $('#yes', v).addEventListener('click', () => { v.remove(); fn(); });
  }

  async function send(direction, quiet) {
    if (busy) return;
    busy = true; $('#next').disabled = true;
    const qm = $('#qmsg');
    if (!quiet) qm.innerHTML = '<p class="x-note">Saving your answer…</p>';
    const r = await call('exam.answer', { sess, qid: st.qid, choice, direction });
    busy = false;
    handle(r, qm);
  }

  async function jump(i) {
    if (busy) return;
    busy = true;
    const r = await call('exam.goto', { sess, index: i });
    busy = false;
    handle(r, $('#qmsg'));
  }

  async function finish() {
    busy = true;
    const r = await call('exam.finish', { sess });
    busy = false;
    handle(r, $('#qmsg'));
  }

  function handle(r, qm) {
    if (!r.ok) {
      if (r.code === 'MOVED') return moved(r.error);
      if (r.code === 'NOSESSION') { store.set('eep_sess_' + code, null); stop(); return fatal('Session ended', r.error); }
      if (qm) qm.innerHTML = '<div class="alert alert-err">' + esc(r.error) + '</div>';
      if ($('#next')) $('#next').disabled = choice == null;
      return;
    }
    if (r.screen === 'done') return showDone(r);
    if (r.screen === 'saved') return;
    render(r);
  }

  /* ---------- all questions on one page */
  const ansKey = () => 'eep_ans_' + code + '_' + sess.slice(-8);
  function renderAll(s) {
    st = s;
    answers = {};
    s.items.forEach(it => { if (it.chosen != null && it.chosen >= 0) answers[it.qid] = it.chosen; });
    // answers chosen offline before the page closed
    try { const local = JSON.parse(store.get(ansKey()) || '{}'); Object.keys(local).forEach(q => { if (s.items.some(it => it.qid === q)) { answers[q] = local[q]; dirty = true; } }); } catch (e) {}
    root.innerHTML = '<div class="x-bar"><div class="x-bar-in"><div class="seal" style="width:36px;height:36px;font-size:.7rem">EEP</div><div class="who"><b>' + esc(s.name) + '</b> · ' + esc(s.studentId) + '<br>' + esc(info.courseCode + ' · ' + info.title) + '</div>' + violHtml() + timerHtml() + '</div><div class="x-progress"><div id="prog"></div></div></div>' +
      '<div class="x-wrap" style="padding-top:0"><div class="x-allhead"><span id="acount"></span><span id="savest" class="savest" aria-live="polite"></span></div><div id="xall">' +
      s.items.map((it, n) => '<section class="x-q x-q-all" id="q' + n + '" data-q="' + esc(it.qid) + '"><div class="qn">Question ' + (n + 1) + ' of ' + s.total + '</div><div class="stem">' + richText(it.stem) + '</div>' +
        '<div role="radiogroup" aria-label="Answer options for question ' + (n + 1) + '">' + it.options.map((o, k) => '<button type="button" role="radio" aria-checked="false" class="x-opt" data-k="' + k + '"><span class="l">' + LETTERS[k] + '</span><span class="txt">' + esc(o) + '</span></button>').join('') + '</div></section>').join('') +
      '</div><div class="palette" id="pal" aria-label="Jump to a question">' + s.items.map((it, n) => '<button type="button" data-jump="' + n + '" aria-label="Question ' + (n + 1) + '">' + (n + 1) + '</button>').join('') + '</div>' +
      '<div id="qmsg"></div><div class="x-submit"><button class="btn btn-primary btn-lg" id="fin">Submit exam</button></div>' +
      '<p class="x-note">Each answer is saved as you choose it. You can change any answer until you submit or the time runs out.</p></div>';
    updateViol();
    $$('.x-q-all').forEach(sec => {
      const qid = sec.dataset.q;
      $$('.x-opt', sec).forEach(b => b.addEventListener('click', () => {
        if (timeUpSent) return;
        answers[qid] = Number(b.dataset.k);
        dirty = true; store.set(ansKey(), JSON.stringify(answers));
        paintAll(); queueSave(600);
      }));
    });
    $$('[data-jump]').forEach(b => b.addEventListener('click', () => { const t = $('#q' + b.dataset.jump); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    $('#fin').addEventListener('click', () => confirmSubmit(finishAll));
    paintAll();
    if (dirty) queueSave(0);
    deadline = Date.now() + s.remainingMs;
    if (!tick) tick = setInterval(drawTimer, 250);
    drawTimer();
    window.scrollTo(0, 0);
  }

  function paintAll() {
    const n = Object.keys(answers).length;
    $$('.x-q-all').forEach((sec, i) => {
      const a = answers[sec.dataset.q];
      $$('.x-opt', sec).forEach(b => { const on = Number(b.dataset.k) === a; b.classList.toggle('sel', on); b.setAttribute('aria-checked', on); });
      const p = $('[data-jump="' + i + '"]'); if (p) p.classList.toggle('done', a != null);
    });
    $('#prog').style.width = (n / st.total * 100) + '%';
    $('#acount').textContent = n + ' of ' + st.total + ' answered';
    const ss = $('#savest');
    if (ss) { ss.textContent = saving ? 'Saving…' : dirty ? (lastSaveOk ? 'Saving…' : 'Not saved yet. Retrying…') : 'All answers saved'; ss.className = 'savest' + (!lastSaveOk && dirty ? ' bad' : ''); }
  }

  function queueSave(ms) { clearTimeout(saveTimer); saveTimer = setTimeout(saveAll, ms); }

  async function saveAll() {
    if (!active || saving || !dirty) return;
    saving = true; dirty = false; paintAll();
    const sent = Object.assign({}, answers);
    const r = await call('exam.answer', { sess, answers: sent }, 1);
    saving = false;
    if (!r || !r.ok) {
      dirty = true; lastSaveOk = false;
      if (!r || r.net) goOffline();
      if (r && (r.code === 'MOVED' || r.code === 'NOSESSION')) return handle(r, $('#qmsg'));
      paintAll(); queueSave(4000); return;
    }
    if (r.screen === 'done') return showDone(r);
    lastSaveOk = true;
    if (!dirty) store.set(ansKey(), null);
    paintAll();
    if (dirty) queueSave(300);
  }

  async function finishAll() {
    clearTimeout(saveTimer);
    $('#fin').disabled = true;
    $('#qmsg').innerHTML = '<p class="x-note">Submitting…</p>';
    const r = await call('exam.finish', { sess, answers: Object.assign({}, answers) });
    if (r && r.ok) store.set(ansKey(), null);
    if ($('#fin')) $('#fin').disabled = false;
    handle(r, $('#qmsg'));
  }

  function drawTimer() {
    const frozen = offline && info.pauseOnDisconnect;
    const left = frozen ? frozenLeft : Math.max(0, deadline - Date.now());
    const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
    const tt = $('#tt'), bar = $('#tbar'), t = $('#timer');
    if (!tt) return;
    tt.textContent = String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    const totalMs = (info.durationMin || 1) * 60000;
    bar.style.strokeDashoffset = String(169.6 * (1 - Math.min(1, left / totalMs)));
    t.className = 'timer' + (left <= 60000 ? ' bad' : left <= 5 * 60000 ? ' warn' : '');
    if (left <= 0 && !timeUpSent && !frozen) {
      timeUpSent = true;
      $$('.x-opt').forEach(b => (b.disabled = true));
      if ($('#qmsg')) $('#qmsg').innerHTML = '<div class="alert alert-info">Time is up. Submitting your exam…</div>';
      clearTimeout(saveTimer);
      call('exam.timeup', st && st.screen === 'all' ? { sess, answers: Object.assign({}, answers) } : { sess }).then(r => { timeUpSent = !!(r && r.ok && r.screen === 'done'); handle(r || { ok: false, error: 'Connection problem.' }, $('#qmsg')); });
    }
  }

  function moved(text) {
    stop();
    store.set('eep_sess_' + code, null);
    fatal('Exam opened on another device', text || 'You signed in to this exam somewhere else. Continue on that device, or reload this page and sign in again to continue here.');
  }

  /** The exam is over: end the student portal session too, so the next person at this computer starts signed out. */
  function signOutStudent() {
    const t = store.get('eep_stoken');
    if (t) call('student.logout', { token: t }, 1).catch(() => {});
    store.set('eep_stoken', null); store.set('eep_sme', null);
    try { Object.keys(localStorage).forEach(k => { if (k.indexOf('eepc|') === 0) localStorage.removeItem(k); }); } catch (e) {}
    return !!t;
  }

  function showDone(r) {
    const wasActive = active;
    signOutStudent();
    if (sess) store.set(ansKey(), null);
    stop();
    store.set('eep_sess_' + code, null);
    if (wasActive && document.exitFullscreen && isFull()) document.exitFullscreen().catch(() => {});
    const label = { submitted: 'Your answers have been submitted.', timed_out: 'Time ran out. Your answers were submitted automatically.', auto_submitted: r.reason && !/violations$/.test(r.reason) ? 'Your exam was submitted automatically: ' + r.reason + '.' : 'Your exam was submitted automatically because of repeated violations.' };
    let res = '';
    if (r.result) {
      const x = r.result;
      res = '<p class="muted" style="margin-top:18px">Your score</p><div class="score-big">' + x.score + ' / ' + x.total + '</div><p>' + x.percent + '%' + (x.converted != null ? ' · ' + x.converted + ' out of ' + x.convertTo : '') + ' · ' + (x.percent >= x.passMark ? 'Pass' : 'Below the pass mark') + '</p>';
      if (x.review) res += '<div style="margin-top:20px">' + x.review.map(it => '<div class="review-item"><b>' + it.n + '.</b> <div class="stem-inline">' + richText(it.stem) + '</div>' +
        (it.chosen == null ? '<span class="no">Not answered.</span>' : it.chosen === it.correct ? '<span class="ok">Correct: ' + LETTERS[it.chosen] + '. ' + esc(it.options[it.chosen]) + '</span>' : '<span class="no">Your answer: ' + LETTERS[it.chosen] + '. ' + esc(it.options[it.chosen]) + '</span>') +
        (it.chosen !== it.correct ? '<br><span class="muted">Correct answer: ' + LETTERS[it.correct] + '. ' + esc(it.options[it.correct]) + '</span>' : '') + '</div>').join('') + '</div>';
    }
    root.innerHTML = '<div class="x-wrap">' + header() + '<div class="panel done-card"><div class="seal lg">EEP</div><h2>Exam submitted</h2><p class="muted">' + esc(label[r.status] || 'Your exam is complete.') + '</p>' +
      (res || '<p class="muted">Your lecturer will release the results.</p>') +
      '<p class="signed-out">You have been signed out. To see your results later, <a href="#/student/login">log in to the student portal</a> again.</p></div></div>';
  }

  window.EEPExam = { start, stop };
})();
