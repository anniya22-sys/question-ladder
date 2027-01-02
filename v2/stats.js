// 기록 줄을 받아 교사 화면에 쓸 값을 계산한다. 시트의 "요약 갱신"과 같은 기준이다.
var Stats = (function () {
  function rate(a, b) { return b ? Math.round(a / b * 1000) / 10 : null; }
  function avg(arr) { return arr.length ? Math.round(arr.reduce(function (x, y) { return x + y; }, 0) / arr.length * 100) / 100 : null; }
  function blank(v) { return v === '' || v === null || v === undefined; }
  function modeBox() { return { n: 0, done: 0, first: 0, turns: 0, doneSecs: [], idx: [], idxAll: [] }; }

  function build(rows) {
    var sessions = {}, order = [];
    var byLevel = [0, 1, 2, 3, 4].map(function () { return { y: 0, n: 0 }; });
    var check = { o: 0, x: 0 }, cancelled = 0, turns = 0, spell = {};

    rows.forEach(function (r) {
      var id = r.session + '|' + r.student + '|' + r.task;
      var s = sessions[id];
      if (!s) {
        s = sessions[id] = { id: id, start: r.time, student: r.student, task: r.task, mode: r.mode === '완성문장' ? 'model' : 'ladder',
          turns: 0, first: false, status: '진행', index: null, indexAll: null, helps: 0, y: 0, n: 0, grammar: 0, spelling: 0,
          korean: 0, secs: 0, cancels: 0, cancelLevel: -1, firstMissing: [], firstFilled: [], hint: '', rows: [] };
        order.push(id);
      }
      s.rows.push(r);
      if (r.cancel) { // 취소한 응답은 세지 않되, 취소 전에 본 도움 단계는 남긴다
        cancelled += 1; s.cancels += 1;
        if (!blank(r.level)) s.cancelLevel = Math.max(s.cancelLevel, Number(r.level));
        return;
      }
      turns += 1; s.turns += 1;
      if (Number(r.turn) === 1) {
        if (r.status === '완성') s.first = true;
        s.firstMissing = String(r.missing || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
        s.firstFilled = String(r.filled || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
        s.hint = String(r.hint || '').trim();
      }
      s.status = r.status;
      if (!blank(r.index)) s.index = Number(r.index);
      if (r.help) s.helps += 1;
      if (r.sup === 'Y') s.y += 1; else if (r.sup === 'N') s.n += 1;
      if (!blank(r.prevLevel) && byLevel[r.prevLevel] && (r.sup === 'Y' || r.sup === 'N')) byLevel[r.prevLevel][r.sup === 'Y' ? 'y' : 'n'] += 1;
      if (r.grammar) s.grammar += 1;
      if (r.spelling) s.spelling += 1;
      if (r.korean === 'Y') s.korean += 1;
      if (!blank(r.secs)) s.secs += Number(r.secs) || 0;
      var c = String(r.check || '').trim().toUpperCase();
      if (c === 'O') check.o += 1; else if (c === 'X') check.x += 1;
      String(r.spelling || '').split(' / ').forEach(function (item) {
        var p = item.split('→');
        if (p.length < 2 || !p[1].trim()) return;
        var word = p[1].trim().toLowerCase(), k = r.student + '|' + word;
        if (!spell[k]) spell[k] = { student: r.student, word: word, n: 0, forms: {}, tasks: {} };
        spell[k].n += 1; spell[k].forms[p[0].trim().toLowerCase()] = true; spell[k].tasks[r.task] = true;
      });
    });

    var modes = { ladder: modeBox(), model: modeBox() };
    var indexDist = [0, 0, 0, 0, 0], students = {}, tasks = {};
    // 누적 안내: 안내한 과제와 안 한 과제의 첫 응답 비교
    var guide = { on: { n: 0, first: 0, kept: 0 }, off: { n: 0, first: 0 } };
    var list = order.map(function (id) { return sessions[id]; });
    list.forEach(function (s) {
      if (s.index !== null) s.indexAll = Math.max(s.index, s.cancelLevel);
      var done = s.status === '완성';
      var st = students[s.student] || (students[s.student] = { id: s.student, ladder: modeBox(), model: modeBox(), y: 0, n: 0, grammar: 0, spelling: 0, cancels: 0, turns: 0, last: '', labels: {} });
      var tk = tasks[s.task] || (tasks[s.task] = { id: s.task, ladder: modeBox(), model: modeBox(), missing: {} });
      [modes[s.mode], st[s.mode], tk[s.mode]].forEach(function (b) {
        b.n += 1; b.turns += s.turns;
        if (done) { b.done += 1; b.doneSecs.push(s.secs); }
        if (s.first) b.first += 1;
        if (s.index !== null) { b.idx.push(s.index); b.idxAll.push(s.indexAll); }
      });
      if (done && s.mode === 'ladder' && s.index !== null && indexDist[s.index] !== undefined) indexDist[s.index] += 1;
      st.y += s.y; st.n += s.n; st.grammar += s.grammar; st.spelling += s.spelling; st.cancels += s.cancels; st.turns += s.turns;
      if (String(s.start) > st.last) st.last = String(s.start);
      s.firstMissing.forEach(function (m) { tk.missing[m] = (tk.missing[m] || 0) + 1; });
      s.firstMissing.concat(s.firstFilled).forEach(function (l) {
        var a = st.labels[l] || (st.labels[l] = { opp: 0, miss: 0 });
        a.opp += 1; if (s.firstMissing.indexOf(l) >= 0) a.miss += 1;
      });
      if (s.turns) {
        var gbox = s.hint ? guide.on : guide.off;
        gbox.n += 1; if (s.first) gbox.first += 1;
        if (s.hint && s.firstMissing.indexOf(s.hint) < 0) guide.on.kept += 1;
      }
    });

    return {
      sessions: list,
      totals: { students: Object.keys(students).length, sessions: list.length, turns: turns, cancelled: cancelled },
      check: check, modes: modes, byLevel: byLevel, indexDist: indexDist, guide: guide,
      students: Object.keys(students).sort().map(function (k) { return students[k]; }),
      tasks: tasks,
      spell: Object.keys(spell).map(function (k) {
        var x = spell[k];
        return { student: x.student, word: x.word, n: x.n, tasks: Object.keys(x.tasks).length, forms: Object.keys(x.forms) };
      }).sort(function (a, b) { return b.n - a.n; })
    };
  }

  return { build: build, rate: rate, avg: avg };
})();

if (typeof module !== 'undefined') module.exports = Stats;
