/* EEP question and class-list importers. Pure functions, no network. */
(function (global) {
  'use strict';
  const LETTERS = 'ABCDEFGH';
  const clean = s => String(s == null ? '' : s).replace(/ /g, ' ').replace(/[ \t]+/g, ' ').trim();

  const RX = {
    question: /^\s*(?:q(?:uestion)?\s*)?(\d{1,3})\s*[.):\-]\s*(.+)$/i,
    questionBare: /^\s*(?:q(?:uestion)?\s*)(\d{1,3})\s*$/i,
    option: /^\s*(\*)?\s*[([]?([a-h])[)\].:]\s*(\*)?\s*(.+?)\s*(\*|\(correct\)|\[correct\]|✓|✔)?\s*$/i,
    answer: /^\s*(?:correct\s+answer|answer|ans|key|correct)\s*[:\-=.]?\s*\(?([a-h])\)?\b/i,
    keyHeader: /^\s*(?:answer\s*key|answers|marking\s*scheme|key)\s*:?\s*$/i,
    keyPair: /(\d{1,3})\s*[.):\-]?\s*\(?([a-h])\)?(?=\s|,|;|$)/gi
  };

  /** Splits "A. one  B. two  C. three" written on one line into separate option lines. */
  function splitInlineOptions(line) {
    for (const up of [true, false]) {
      const A = up ? 'A' : 'a', B = up ? 'B' : 'b', rest = up ? 'A-H' : 'a-h';
      const has = new RegExp('(^|\\s)[([]?' + A + '[).:\\]]\\s.*\\s[([]?' + B + '[).:\\]]\\s');
      if (has.test(line)) {
        const parts = line.split(new RegExp('\\s+(?=[([]?[' + rest + '][).:\\]]\\s)'));
        if (parts.length > 1) return parts;
      }
    }
    return [line];
  }

  /**
   * Parses plain text into questions. Recognises:
   *   1. Question text            A. option / (a) option / a) option
   *   Answer: C                   *C. option or C. option *  (marks the correct one)
   *   An "Answer key" section at the end:  1. C  2. A  3-D ...
   *   Blocks separated by blank lines with unlettered options (first line = question).
   */
  function parseText(text) {
    let lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    // answer key section at the end
    const key = {};
    for (let i = lines.length - 1; i >= 0; i--) {
      if (RX.keyHeader.test(lines[i])) {
        const tail = lines.slice(i + 1).join(' ');
        let m; RX.keyPair.lastIndex = 0;
        while ((m = RX.keyPair.exec(tail))) key[Number(m[1])] = m[2].toUpperCase();
        if (Object.keys(key).length) lines = lines.slice(0, i);
        break;
      }
    }
    const expanded = [];
    lines.forEach(l => splitInlineOptions(l).forEach(p => expanded.push(p)));

    const qs = [];
    let cur = null, lastWasOption = false;
    const push = () => { if (cur) qs.push(cur); cur = null; };
    for (let raw of expanded) {
      const line = clean(raw);
      if (!line) { lastWasOption = false; if (cur && cur.options.length >= 2 && cur.unlettered) push(); continue; }
      let m;
      if ((m = line.match(RX.answer)) && cur) { cur.answerLetter = m[1].toUpperCase(); continue; }
      if ((m = line.match(RX.option)) && cur && (cur.options.length || !cur.unlettered)) {
        const letter = m[2].toUpperCase();
        const expected = LETTERS[cur.options.length];
        if (letter === expected || (cur.options.length === 0 && letter === 'A')) {
          cur.options.push(clean(m[4]));
          if (m[1] || m[3] || m[5]) cur.answerLetter = letter;
          lastWasOption = true; continue;
        }
      }
      if ((m = line.match(RX.question))) {
        push();
        cur = { n: Number(m[1]), stem: clean(m[2]), options: [], answerLetter: '' };
        lastWasOption = false; continue;
      }
      if ((m = line.match(RX.questionBare))) { push(); cur = { n: Number(m[1]), stem: '', options: [], answerLetter: '' }; continue; }
      // continuation or unlettered block
      if (!cur) { cur = { n: qs.length + 1, stem: line, options: [], answerLetter: '', unlettered: true }; continue; }
      if (cur.unlettered && cur.stem) { cur.options.push(line.replace(/^\s*[-•▪◦]\s*/, '')); continue; }
      if (lastWasOption && cur.options.length) cur.options[cur.options.length - 1] += ' ' + line;
      else cur.stem = clean(cur.stem + ' ' + line);
    }
    push();
    return qs.filter(q => q.stem && q.options.length >= 2).map((q, i) => {
      const letter = q.answerLetter || key[q.n] || key[i + 1] || '';
      const idx = letter ? LETTERS.indexOf(letter) : -1;
      return { stem: q.stem, options: q.options.slice(0, 8), answer: idx >= 0 && idx < q.options.length ? idx : '', marks: 1 };
    });
  }

  /** Converts Word HTML (from mammoth) into numbered text so auto-numbered lists survive. */
  function htmlToText(html) {
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const out = [];
    let qCounter = 0;
    function walk(node, depth) {
      node.childNodes.forEach(el => {
        if (el.nodeType !== 1) return;
        const tag = el.tagName.toLowerCase();
        if ((tag === 'ol' || tag === 'ul') && depth === 0 && !el.querySelector('ol, ul')) {
          const items = Array.from(el.children).filter(li => li.tagName.toLowerCase() === 'li');
          const texts = items.map(li => clean(li.textContent));
          const bold = items.map(li => { const b = li.querySelector('strong, b'); return !!b && clean(b.textContent).length >= clean(li.textContent).length - 2; });
          // flat list of "question, option, option, ..." groups (Word list levels not linked)
          let k = 0;
          for (const n of [4, 3, 5, 2, 6]) {
            if (texts.length < n + 1 || texts.length % (n + 1)) continue;
            let good = 0, groups = texts.length / (n + 1);
            for (let g = 0; g < groups; g++) {
              const grp = texts.slice(g * (n + 1), g * (n + 1) + n + 1);
              const stem = grp[0];
              if (/[?:]\s*$/.test(stem) || stem.length >= Math.max.apply(null, grp.slice(1).map(s => s.length))) good++;
            }
            if (good / groups >= 0.7) { k = n; break; }
          }
          if (k) {
            for (let i = 0; i < texts.length; i++) {
              const pos = i % (k + 1);
              if (pos === 0) { qCounter++; out.push(''); out.push(qCounter + '. ' + texts[i]); }
              else out.push(LETTERS[pos - 1] + '. ' + texts[i] + (bold[i] ? ' *' : ''));
            }
            out.push('');
            return;
          }
        }
        if (tag === 'ol' || tag === 'ul') {
          let i = 0;
          el.childNodes.forEach(li => {
            if (li.nodeType !== 1 || li.tagName.toLowerCase() !== 'li') return;
            const own = Array.from(li.childNodes).filter(n => !(n.nodeType === 1 && /^(ol|ul)$/i.test(n.tagName))).map(n => n.textContent).join(' ');
            const strong = li.querySelector(':scope > strong, :scope > b');
            if (depth === 0) { qCounter++; out.push(qCounter + '. ' + clean(own)); }
            else out.push(LETTERS[i] + '. ' + clean(own) + (strong && strong.textContent.trim() === clean(own) ? ' *' : ''));
            i++;
            li.childNodes.forEach(n => { if (n.nodeType === 1 && /^(ol|ul)$/i.test(n.tagName)) walk({ childNodes: [n] }, depth + 1); });
          });
          out.push('');
        } else if (tag === 'p' || /^h\d$/.test(tag)) {
          let t = clean(el.textContent);
          const m = t.match(RX.question);
          if (m) qCounter = Number(m[1]);
          // bold option = correct answer
          const bold = el.querySelector('strong, b');
          if (bold && RX.option.test(t) && clean(bold.textContent).length >= clean(t).length - 4) t += ' *';
          out.push(t);
        } else if (tag === 'table') {
          el.querySelectorAll('tr').forEach(tr => out.push(Array.from(tr.children).map(td => clean(td.textContent)).join(' | ')));
          out.push('');
        } else walk(el, depth);
      });
    }
    walk(doc.body.firstChild, 0);
    return out.join('\n');
  }

  async function parseDocx(arrayBuffer) {
    if (!global.mammoth) throw new Error('The Word reader did not load. Refresh the page and try again.');
    const res = await global.mammoth.convertToHtml({ arrayBuffer });
    const text = htmlToText(res.value);
    return { questions: parseText(text), text };
  }

  function normHeader(h) { return clean(h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  /** Reads an Excel/CSV workbook (first sheet) of questions. */
  function parseQuestionSheet(arrayBuffer) {
    if (!global.XLSX) throw new Error('The Excel reader did not load. Refresh the page and try again.');
    const wb = global.XLSX.read(arrayBuffer, { type: 'array' });
    const rows = global.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false });
    if (!rows.length) return { questions: [] };
    const head = rows[0].map(normHeader);
    const find = (...names) => head.findIndex(h => names.includes(h));
    let qCol = find('question', 'questions', 'stem', 'questiontext', 'q');
    const optCols = [];
    for (let i = 0; i < 8; i++) {
      const L = LETTERS[i].toLowerCase();
      const c = find(L, 'option' + L, 'opt' + L, 'choice' + L, 'option' + (i + 1), String(i + 1));
      if (c >= 0) optCols.push(c);
    }
    const aCol = find('answer', 'correct', 'correctanswer', 'key', 'ans');
    const mCol = find('marks', 'mark', 'points', 'score');
    const eCol = find('explanation', 'reason', 'rationale', 'feedback');
    let body = rows.slice(1);
    if (qCol < 0 || optCols.length < 2) {
      // no recognisable header: assume Question, A, B, C, D, Answer
      qCol = 0; optCols.length = 0; for (let i = 1; i <= 4; i++) optCols.push(i);
      body = rows;
    }
    const qs = body.map(r => {
      const options = optCols.map(c => clean(r[c])).filter(Boolean);
      let ans = aCol >= 0 ? clean(r[aCol]) : (qCol === 0 && optCols[optCols.length - 1] + 1 < r.length ? clean(r[optCols[optCols.length - 1] + 1]) : '');
      let idx = '';
      if (/^[a-h]$/i.test(ans)) idx = LETTERS.indexOf(ans.toUpperCase());
      else if (/^\d$/.test(ans) && Number(ans) >= 1) idx = Number(ans) - 1;
      else if (ans) { const k = options.findIndex(o => o.toLowerCase() === ans.toLowerCase()); if (k >= 0) idx = k; }
      if (idx !== '' && !(idx < options.length)) idx = '';
      return { stem: clean(r[qCol]), options, answer: idx, marks: mCol >= 0 && Number(r[mCol]) > 0 ? Number(r[mCol]) : 1,
               explanation: eCol >= 0 ? clean(r[eCol]) : '' };
    }).filter(q => q.stem && q.options.length >= 2);
    return { questions: qs };
  }

  /** Reads a class list from Excel/CSV rows or pasted text. Returns [{studentId, fullName, phone, email}] */
  function parseRosterRows(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(normHeader);
    const find = (...names) => head.findIndex(h => names.some(n => h === n || h.indexOf(n) === 0));
    let id = find('studentid', 'indexnumber', 'index', 'id', 'regno', 'registration', 'matric');
    let name = find('studentfullname', 'fullname', 'name', 'studentname');
    let phone = find('phone', 'phonenumber', 'mobile', 'telephone', 'contact');
    let email = find('email', 'emailaddress', 'mail');
    let body = rows.slice(1);
    if (id < 0 || name < 0) { id = 0; name = 1; phone = 2; email = 3; body = rows; }
    return body.map(r => ({ studentId: clean(r[id]), fullName: clean(r[name]), phone: phone >= 0 ? clean(r[phone]) : '', email: email >= 0 ? clean(r[email]) : '' }))
               .filter(x => x.studentId || x.fullName);
  }
  function parseRosterSheet(arrayBuffer) {
    const wb = global.XLSX.read(arrayBuffer, { type: 'array' });
    return parseRosterRows(global.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false }));
  }
  function parseRosterText(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
    const rows = lines.map(l => (l.indexOf('\t') >= 0 ? l.split('\t') : l.split(/\s*,\s*|\s*;\s*/)));
    return parseRosterRows(rows);
  }

  global.EEPParse = { parseText, htmlToText, parseDocx, parseQuestionSheet, parseRosterRows, parseRosterSheet, parseRosterText, LETTERS };
})(typeof window !== 'undefined' ? window : globalThis);
