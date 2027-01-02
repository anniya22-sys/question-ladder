(function () {
  var $ = function (id) { return document.getElementById(id); };
  var DEMO = !CONFIG.API_URL;
  var code = '';
  var data = null;      // 서버에서 받은 것: rows, tasks, settings, models, callsToday
  var stats = null;     // 거른 기록으로 계산한 값
  var view = { tab: 'summary', student: null, checkOpenOnly: true, checkShown: 30, tryWho: 'TEST', tryTask: '', tryShown: '' };
  var TEST_IDS = ['TEST', 'BTEST']; // "해 보기"에서 쓰는 번호. 계산에서 늘 뺀다.
  var LEVELS = QL.LEVEL_NAMES;
  var MODE_KO = { ladder: '질문 사다리', model: '완성 문장 제시' };

  function normGrade(v) { return String(v === null || v === undefined ? '' : v).replace(/학년/g, '').trim(); }
  function rosterGrade(id) {
    var hit = (data.roster || []).filter(function (x) { return x.id === id; })[0];
    return hit ? normGrade(hit.grade) : '';
  }
  function rowGrade(r) { return normGrade(r.grade) || rosterGrade(String(r.student).toUpperCase()); }

  function fillGrades() {
    var seen = {}, sel = $('fGrade'), cur = sel.value;
    (data.roster || []).forEach(function (x) { if (normGrade(x.grade)) seen[normGrade(x.grade)] = true; });
    data.rows.forEach(function (r) { if (normGrade(r.grade)) seen[normGrade(r.grade)] = true; });
    var list = Object.keys(seen).sort();
    sel.innerHTML = '<option value="">전체</option>' + list.map(function (g) { return '<option value="' + esc(g) + '">' + esc(g) + '학년</option>'; }).join('');
    sel.value = list.indexOf(cur) >= 0 ? cur : '';
    sel.parentNode.hidden = !list.length;
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function pct(a, b) { var r = Stats.rate(a, b); return r === null ? '-' : r + '%'; }
  function num(v) { return v === null || v === undefined ? '-' : v; }
  function sum(arr) { return arr.reduce(function (x, y) { return x + y; }, 0); }

  // ---------- 서버 ----------
  function api(action, payload) {
    var body = Object.assign({ action: action, teacherCode: code }, payload || {});
    if (DEMO) return Promise.resolve(Sample.handle(body));
    return fetch(CONFIG.API_URL, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }

  function load() {
    $('dataInfo').textContent = '불러오는 중…';
    return api('teacher').then(function (res) {
      if (!res.ok) throw new Error(res.message || '자료를 불러오지 못했습니다.');
      res.rows = res.rows.map(function (arr) { var o = {}; res.keys.forEach(function (k, i) { o[k] = arr[i]; }); return o; });
      data = res;
      fillGrades();
      refresh();
    });
  }

  // ---------- 거르기 ----------
  function filtered() {
    var days = $('fPeriod').value, from = '';
    if (days !== 'all') {
      var d = new Date(Date.now() - (Number(days) - 1) * 86400000);
      from = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    var skip = $('fExclude').value.toUpperCase().split(/[,\s]+/).filter(Boolean), grade = $('fGrade').value;
    return data.rows.filter(function (r) {
      if (!r.session) return false;
      if (grade && rowGrade(r) !== grade) return false;
      if (from && String(r.time).slice(0, 10) < from) return false;
      var st = String(r.student).toUpperCase();
      if (TEST_IDS.indexOf(st) >= 0) return false;
      return !skip.some(function (p) { return st.indexOf(p) === 0; });
    });
  }

  function refresh() {
    var rows = filtered();
    stats = Stats.build(rows);
    $('dataInfo').textContent = '기록 ' + rows.length + '줄' + (rows.length < data.rows.length ? ' (전체 ' + data.rows.length + '줄 가운데)' : '');
    render();
  }

  function render() {
    ['summary', 'students', 'tasks', 'try', 'check', 'settings'].forEach(function (t) { $('tab-' + t).hidden = t !== view.tab; });
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) { b.classList.toggle('is-on', b.dataset.tab === view.tab); });
    ({ summary: renderSummary, students: renderStudents, tasks: renderTasks, 'try': renderTry, check: renderCheck, settings: renderSettings })[view.tab]();
  }

  function taskById(id) { return data.tasks.filter(function (t) { return t.id === id; })[0] || null; }

  // ---------- 요약 ----------
  function bar(label, value, max, text, tip) {
    var w = max ? Math.max(0, Math.min(100, value / max * 100)) : 0;
    return '<div class="bar-row" title="' + esc(tip || '') + '"><span class="bar-label">' + esc(label) + '</span>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + w + '%"></div></div><span class="bar-value">' + text + '</span></div>';
  }

  function renderSummary() {
    var s = stats, t = s.totals, L = s.modes.ladder, M = s.modes.model;
    var checked = s.check.o + s.check.x;
    var html = '<div class="tiles">' +
      tile('참여 학생', t.students, '명') + tile('과제 수행', t.sessions, '학생이 과제를 한 번 한 것') +
      tile('응답', t.turns, '취소한 응답 ' + t.cancelled + '개는 뺌') +
      tile('AI 판정 정확도', checked ? pct(s.check.o, checked) : '-', checked ? '교사가 확인한 ' + checked + '개 기준' : '아직 확인한 응답이 없음') + '</div>';

    var row = function (name, a, b, hint) {
      return '<tr><td>' + name + (hint ? '<br><small>' + hint + '</small>' : '') + '</td><td class="num">' + a + '</td><td class="num">' + b + '</td></tr>';
    };
    var per = function (x, n) { return n ? Math.round(x / n * 100) / 100 : '-'; };
    html += '<div class="panel"><h2>방식 비교</h2><p class="note">같은 학생이 과제에 따라 두 방식을 번갈아 쓴 결과입니다. 표본이 작을 때는 차이를 그대로 믿기 어렵습니다.</p>' +
      '<div class="table-wrap"><table class="t-table"><thead><tr><th></th><th class="num">질문 사다리</th><th class="num">완성 문장 제시</th></tr></thead><tbody>' +
      row('과제 수행 수', L.n, M.n) +
      row('완성률', pct(L.done, L.n), pct(M.done, M.n), '필수 정보를 모두 담은 문장을 만든 비율') +
      row('첫 응답 완성률', pct(L.first, L.n), pct(M.first, M.n), '도움 없이 첫 응답에 완성한 비율') +
      row('평균 응답 횟수', per(L.turns, L.n), per(M.turns, M.n), '과제 하나에서 학생이 응답한 횟수') +
      row('완성까지 평균 시간', L.doneSecs.length ? Math.round(sum(L.doneSecs) / L.doneSecs.length) + '초' : '-', M.doneSecs.length ? Math.round(sum(M.doneSecs) / M.doneSecs.length) + '초' : '-', '완성한 과제만 셈') +
      '</tbody></table></div></div>';

    var g = s.guide;
    if (g.on.n) {
      html += '<div class="panel"><h2>누적 안내</h2><p class="note">지난 과제에서 자주 빠뜨린 정보를 과제를 시작할 때 미리 알려 준 결과입니다. 안내는 그 정보를 절반 넘게 빠뜨린 학생에게만 나가므로, 안내하지 않은 과제와 그대로 견주기는 어렵습니다.</p>' +
        '<div class="table-wrap"><table class="t-table"><thead><tr><th></th><th class="num">안내한 과제</th><th class="num">안내하지 않은 과제</th></tr></thead><tbody>' +
        row('과제 수행 수', g.on.n, g.off.n) +
        row('안내한 정보를 첫 응답에 넣은 비율', pct(g.on.kept, g.on.n), '-', '안내 전에는 이 학생들이 절반 넘게 빠뜨리던 정보') +
        row('첫 응답 완성률', pct(g.on.first, g.on.n), pct(g.off.first, g.off.n)) + '</tbody></table></div></div>';
    }

    html += '<div class="grid-2"><div class="panel"><h2>단계별 보충률</h2><p class="note">그 단계의 도움을 받은 바로 다음 응답에서 빠진 정보를 채운 비율입니다.</p><div class="bars">';
    s.byLevel.forEach(function (b, i) {
      var n = b.y + b.n;
      html += bar(i + ' ' + LEVELS[i], b.y, n, n ? pct(b.y, n) + ' <small>(' + b.y + '/' + n + ')</small>' : '<small>기록 없음</small>', LEVELS[i] + ': 도움 ' + n + '번 가운데 ' + b.y + '번 보충');
    });
    html += '</div></div>';

    var maxIdx = Math.max.apply(null, s.indexDist.concat([1]));
    html += '<div class="panel"><h2>질문 단계 지수 분포</h2><p class="note">질문 사다리로 완성한 과제가 가장 깊이 내려간 단계입니다. 낮을수록 적은 도움으로 완성했습니다. 평균 ' +
      num(Stats.avg(L.idx)) + (t.cancelled ? ', 취소한 응답까지 넣으면 ' + num(Stats.avg(L.idxAll)) : '') + '.</p><div class="bars">';
    s.indexDist.forEach(function (n, i) { html += bar(i + ' ' + LEVELS[i], n, maxIdx, n + '<small>건</small>', '지수 ' + i + ': ' + n + '건'); });
    html += '</div></div></div>';
    $('tab-summary').innerHTML = html;
  }

  function tile(k, v, sub) { return '<div class="tile"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(sub) + '</div></div>'; }

  // ---------- 학생 ----------
  function renderStudents() {
    var html = rosterHtml() + '<div class="panel"><h2>학생별</h2><p class="note">줄을 누르면 그 학생의 대화 기록이 아래에 나옵니다.</p>';
    if (!stats.students.length) html += '<p class="empty">기록이 아직 없습니다.</p>';
    else {
      html += '<div class="table-wrap"><table class="t-table"><thead><tr><th>학생</th><th class="num">사다리 완성</th><th class="num">완성 문장 완성</th><th class="num">평균 지수</th>' +
        '<th class="num">보충률</th><th class="num">철자 오류</th><th class="num">문법 오류</th><th class="num">취소</th><th>최근</th></tr></thead><tbody>';
      stats.students.forEach(function (s) {
        var g = rosterGrade(s.id);
        html += '<tr class="click' + (view.student === s.id ? ' is-on' : '') + '" data-student="' + esc(s.id) + '"><td><b>' + esc(s.id) + '</b>' + (g ? ' <small>' + esc(g) + '학년</small>' : '') + '</td>' +
          '<td class="num">' + s.ladder.done + '/' + s.ladder.n + '</td><td class="num">' + s.model.done + '/' + s.model.n + '</td>' +
          '<td class="num">' + num(Stats.avg(s.ladder.idx)) + '</td><td class="num">' + pct(s.y, s.y + s.n) + '</td>' +
          '<td class="num">' + s.spelling + '</td><td class="num">' + s.grammar + '</td><td class="num">' + s.cancels + '</td><td><small>' + esc(String(s.last).slice(5, 16)) + '</small></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div><div id="studentDetail"></div>';
    $('tab-students').innerHTML = html;
    Array.prototype.forEach.call(document.querySelectorAll('#tab-students tr.click'), function (tr) {
      tr.addEventListener('click', function () { view.student = tr.dataset.student; renderStudents(); });
    });
    if (view.student) renderStudentDetail();
    bindRoster();
  }

  // ---------- 학생 명단 ----------
  function rosterHtml() {
    var groups = {}, order = [];
    (data.roster || []).forEach(function (x) {
      var g = normGrade(x.grade);
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(x.id);
    });
    var html = '<div class="panel"><h2>학생 명단</h2><p class="note">명단에 번호가 하나라도 있으면 그 번호만 학생 화면에 들어올 수 있습니다. 비어 있으면 아무 번호나 받습니다. 이름은 적지 않습니다. ' +
      '학년을 적어 두면 과제를 학년별로 보여 줄 수 있습니다. 첫 글자가 B인 번호에는 과제의 B 번호 방식이 적용됩니다.</p><div class="roster">';
    if (!order.length) html += '<span class="t-info" style="margin:0">명단이 비어 있습니다.</span>';
    order.sort().forEach(function (g) {
      html += '<div class="roster-group"><span class="g">' + (g ? esc(g) + '학년' : '학년 없음') + '</span>' + groups[g].map(function (id) {
        return '<span class="roster-chip">' + esc(id) + '<button type="button" data-drop="' + esc(id) + '" title="명단에서 빼기" aria-label="' + esc(id) + ' 빼기">×</button></span>';
      }).join('') + '</div>';
    });
    html += '</div><form id="rosterForm" class="roster-add" autocomplete="off"><input id="rosterIds" placeholder="번호 (예: A01-A06, B01, B02)" maxlength="200" required>' +
      '<input id="rosterGrade" placeholder="학년" maxlength="10"><button class="btn-small" type="submit">명단에 넣기</button><span id="rosterMsg" class="error" hidden></span></form></div>';
    return html;
  }

  // "A01-A06, B01" 같은 글을 번호 목록으로 푼다.
  function parseIds(text) {
    var out = [], bad = [];
    text.toUpperCase().split(/[,\s]+/).filter(Boolean).forEach(function (tok) {
      var m = tok.match(/^([A-Z][A-Z0-9]*?)(\d+)-(?:[A-Z][A-Z0-9]*?)?(\d+)$/);
      if (m && Number(m[3]) >= Number(m[2]) && Number(m[3]) - Number(m[2]) < 100) {
        for (var n = Number(m[2]); n <= Number(m[3]); n++) out.push(m[1] + ('0000000' + n).slice(-m[2].length));
      } else out.push(tok);
    });
    out = out.filter(function (id) { var ok = /^[A-Z][A-Z0-9]{0,7}$/.test(id) && TEST_IDS.indexOf(id) < 0; if (!ok) bad.push(id); return ok; });
    return { ids: out, bad: bad };
  }

  function saveRoster(list) {
    var msg = $('rosterMsg');
    return api('saveRoster', { roster: list }).then(function (res) {
      if (!res.ok) throw new Error(res.message || '저장하지 못했습니다.');
      data.roster = res.roster;
      fillGrades(); renderStudents();
    }).catch(function (ex) { if (msg) { msg.textContent = ex.message || '저장하지 못했습니다.'; msg.hidden = false; } });
  }

  function bindRoster() {
    $('rosterForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var p = parseIds($('rosterIds').value), grade = normGrade($('rosterGrade').value), msg = $('rosterMsg');
      if (p.bad.length || !p.ids.length) { msg.textContent = '쓸 수 없는 번호: ' + (p.bad.join(', ') || '없음') + '. 영어 글자로 시작하고 8자까지입니다.'; msg.hidden = false; return; }
      var list = (data.roster || []).filter(function (x) { return p.ids.indexOf(x.id) < 0; })
        .concat(p.ids.map(function (id) { return { id: id, grade: grade }; }));
      saveRoster(list);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-drop]'), function (b) {
      b.addEventListener('click', function () { saveRoster(data.roster.filter(function (x) { return x.id !== b.dataset.drop; })); });
    });
  }

  function turnHtml(r) {
    var meta = [];
    if (r.missing) meta.push('빠진 정보: ' + esc(r.missing));
    if (r.spelling) meta.push('철자: ' + esc(r.spelling));
    if (r.grammar) meta.push('문법: ' + esc(r.grammar));
    if (r.sup) meta.push('직전 도움 뒤 ' + (r.sup === 'Y' ? '보충함' : '보충 못 함'));
    if (r.input === '말하기') meta.push('말하기');
    if (r.secs !== '' && r.secs !== null) meta.push(esc(r.secs) + '초');
    if (r.check) meta.push('교사 확인 ' + esc(r.check));
    var help = r.help ? r.help + (r.level !== '' && r.level !== null ? ' ' + r.level + '단계' : '') : (r.status === '완성' ? '완성' : r.status === '미완성' ? '끝' : '');
    return '<div class="turn' + (r.cancel ? ' is-cancelled' : '') + '"><span class="no">' + esc(r.turn) + '</span><div>' +
      '<div class="said">' + esc(r.text) + (r.cancel ? ' <span class="pill off">취소</span>' : '') + '</div>' +
      (meta.length ? '<div class="meta">' + meta.join(' · ') + '</div>' : '') +
      '<div class="ai"><b>' + esc(help) + '</b>' + esc(r.said) + (r.corrected && r.status === '완성' ? ' → ' + esc(r.corrected) : '') + '</div></div></div>';
  }

  function renderStudentDetail() {
    var id = view.student;
    var list = stats.sessions.filter(function (s) { return s.student === id; });
    var words = stats.spell.filter(function (x) { return x.student === id; });
    var html = '<div class="panel"><h2>' + esc(id) + ' 학생</h2>';
    if (words.length) {
      html += '<p class="note">틀리게 쓴 낱말: ' + words.map(function (w) {
        return '<b>' + esc(w.word) + '</b> ' + w.n + '번' + (w.tasks > 1 ? '(과제 ' + w.tasks + '개)' : '') + ' <small>' + esc(w.forms.join(', ')) + '</small>';
      }).join(' · ') + '</p>';
    } else html += '<p class="note">철자 오류 기록이 없습니다.</p>';
    var me = stats.students.filter(function (x) { return x.id === id; })[0];
    var labels = me ? Object.keys(me.labels).filter(function (l) { return me.labels[l].miss; })
      .sort(function (a, b) { return me.labels[b].miss / me.labels[b].opp - me.labels[a].miss / me.labels[a].opp; }) : [];
    if (labels.length) {
      html += '<p class="note">첫 응답에서 빠뜨린 정보: ' + labels.map(function (l) {
        var a = me.labels[l];
        return '<b>' + esc(l) + '</b> ' + a.miss + '/' + a.opp + (a.opp >= 3 && a.miss / a.opp >= 0.5 ? ' <span class="pill off">안내 대상</span>' : '');
      }).join(' · ') + '</p>';
    }
    list.slice().reverse().forEach(function (s) {
      var t = taskById(s.task);
      html += '<details class="session"><summary><span>' + esc(s.task) + (t && t.title ? ' ' + esc(t.title) : '') + '</span>' +
        '<span class="pill ' + s.mode + '">' + MODE_KO[s.mode] + '</span>' +
        '<span class="pill' + (s.status === '완성' ? ' done' : '') + '">' + esc(s.status) + (s.index !== null ? ' · 지수 ' + s.index : '') + '</span>' +
        '<span class="pill">응답 ' + s.turns + '번</span>' + (s.hint ? '<span class="pill">안내: ' + esc(s.hint) + '</span>' : '') + (s.cancels ? '<span class="pill off">취소 ' + s.cancels + '</span>' : '') +
        '<span class="when">' + esc(String(s.start).slice(0, 16)) + '</span></summary><div class="turns">' + s.rows.map(turnHtml).join('') + '</div></details>';
    });
    html += '</div>';
    $('studentDetail').innerHTML = html;
  }

  // ---------- 과제 ----------
  function renderTasks() {
    var html = '<div class="panel"><div class="panel-head"><div><h2>과제</h2><p class="note">과제를 고치면 학생 화면에는 30초쯤 뒤에 적용됩니다. 기록이 있는 과제의 필수 정보를 바꾸면 앞뒤 기록을 비교하기 어려워집니다.</p></div>' +
      '<button id="newTaskBtn" class="btn-primary btn-mid">+ 새 과제</button></div>';
    if (!data.tasks.length) html += '<p class="empty">과제가 아직 없습니다.</p>';
    else {
      html += '<div class="table-wrap"><table class="t-table"><thead><tr><th>과제</th><th>방식 (번호 첫 글자별)</th><th class="num">사다리 완성</th><th class="num">완성 문장 완성</th>' +
        '<th class="num">평균 지수</th><th>첫 응답에 많이 빠진 정보</th><th></th></tr></thead><tbody>';
      data.tasks.forEach(function (t) {
        var s = stats.tasks[t.id] || { ladder: { n: 0, done: 0, idx: [] }, model: { n: 0, done: 0 }, missing: {} };
        var miss = Object.keys(s.missing).sort(function (a, b) { return s.missing[b] - s.missing[a]; }).slice(0, 2)
          .map(function (k) { return esc(k) + ' ' + s.missing[k] + '번'; }).join(', ');
        html += '<tr><td><b>' + esc(t.id) + '</b> ' + esc(t.title) + (t.grades ? ' <span class="pill">' + esc(t.grades) + '학년</span>' : '') + (t.use ? '' : ' <span class="pill off">숨김</span>') + '<br><small>' + esc(t.target) + '</small></td>' +
          '<td><span class="pill ' + (t.mode === '사다리' ? 'ladder' : 'model') + '">일반: ' + esc(t.mode) + '</span> <span class="pill ' + (t.modeB === '사다리' ? 'ladder' : 'model') + '">B: ' + esc(t.modeB) + '</span>' +
          (t.mode === t.modeB ? '<br><small>두 집단이 같은 방식(교차 없음)</small>' : '') + '</td>' +
          '<td class="num">' + (s.ladder.n ? s.ladder.done + '/' + s.ladder.n : '-') + '</td><td class="num">' + (s.model.n ? s.model.done + '/' + s.model.n : '-') + '</td>' +
          '<td class="num">' + num(Stats.avg(s.ladder.idx)) + '</td><td>' + (miss || '<small>-</small>') + '</td>' +
          '<td><button class="btn-small" data-edit="' + esc(t.id) + '">고치기</button> ' + (t.use ? '<button class="btn-small" data-try="' + esc(t.id) + '">해 보기</button>' : '') + '</td></tr>';
      });
      html += '</tbody></table></div>';
    }
    var same = data.tasks.filter(function (t) { return t.mode === t.modeB; });
    if (same.length) {
      html += '<p class="note" style="margin:14px 0 0">두 집단이 같은 방식을 쓰는 과제가 ' + same.length + '개 있습니다. 교차 실험을 하려면 B 번호의 방식을 반대로 맞춥니다. ' +
        '<button id="crossBtn" class="btn-small">B 번호를 반대 방식으로 맞추기</button> <span id="crossMsg" class="error" hidden></span></p>';
    }
    html += '</div>';
    $('tab-tasks').innerHTML = html;
    if ($('crossBtn')) $('crossBtn').addEventListener('click', function () { crossAll(same); });
    $('newTaskBtn').addEventListener('click', function () { openTask(null); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-edit]'), function (b) {
      b.addEventListener('click', function () { openTask(taskById(b.dataset.edit)); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-try]'), function (b) {
      b.addEventListener('click', function () { view.tryTask = b.dataset['try']; view.tab = 'try'; render(); });
    });
  }

  // ---------- 해 보기: 학생 화면을 판정 칸과 함께 띄운다 ----------
  function renderTry() {
    var key = view.tryWho + '|' + view.tryTask + '|' + data.settings['수업 코드'];
    if (view.tryShown === key && $('tryFrame')) return; // 탭을 오갈 때 하던 과제가 지워지지 않게
    view.tryShown = key;
    var src = 'index.html?t=1&embed=1&s=' + view.tryWho + '&c=' + encodeURIComponent(data.settings['수업 코드'] || '') +
      (view.tryTask ? '&task=' + encodeURIComponent(view.tryTask) : '');
    var used = data.tasks.filter(function (t) { return t.use; });
    $('tab-try').innerHTML = '<div class="panel"><h2>해 보기</h2><p class="note">학생 화면을 그대로 써 보면서 AI의 판정과 도움 단계를 함께 봅니다. 여기서 한 응답도 기록에 남지만 요약 계산에서는 뺍니다.</p>' +
      '<div class="try-bar"><label>과제<select id="tryTask"><option value="">그림 목록에서 고르기</option>' +
      used.map(function (t) { return '<option value="' + esc(t.id) + '"' + (t.id === view.tryTask ? ' selected' : '') + '>' + esc(t.id + ' ' + t.title) + '</option>'; }).join('') + '</select></label>' +
      '<label>번호<select id="tryWho"><option value="TEST"' + (view.tryWho === 'TEST' ? ' selected' : '') + '>일반 번호의 방식으로</option>' +
      '<option value="BTEST"' + (view.tryWho === 'BTEST' ? ' selected' : '') + '>B 번호의 방식으로</option></select></label>' +
      '<button id="tryAgain" class="btn-small">처음부터 다시</button></div>' +
      '<iframe id="tryFrame" class="try-frame" title="학생 화면" allow="microphone"></iframe></div>';
    $('tryFrame').src = src;
    $('tryTask').addEventListener('change', function (e) { view.tryTask = e.target.value; renderTry(); });
    $('tryWho').addEventListener('change', function (e) { view.tryWho = e.target.value; renderTry(); });
    $('tryAgain').addEventListener('click', function () { view.tryShown = ''; renderTry(); });
  }

  function slotPairs(text) {
    return String(text || '').split(/[;\n]/).map(function (p) { var kv = p.split('='); return { label: kv[0].trim(), answer: kv.slice(1).join('=').trim() }; })
      .filter(function (x) { return x.label && x.answer; });
  }

  // 방식이 같은 과제의 B 번호 방식을 일반 번호의 반대로 바꾼다.
  function crossAll(list) {
    var btn = $('crossBtn'), msg = $('crossMsg');
    btn.disabled = true; msg.hidden = true;
    var next = function (i) {
      if (i >= list.length) return Promise.resolve();
      var t = Object.assign({}, list[i], { slots: slotPairs(list[i].slots), modeB: list[i].mode === '사다리' ? '완성문장' : '사다리' });
      return api('saveTask', { task: t, isNew: false }).then(function (res) {
        if (!res.ok) throw new Error(t.id + ': ' + (res.message || '저장하지 못했습니다.'));
        data.tasks = res.tasks;
        return next(i + 1);
      });
    };
    next(0).then(renderTasks).catch(function (ex) { renderTasks(); if ($('crossMsg')) { $('crossMsg').textContent = ex.message; $('crossMsg').hidden = false; } });
  }

  function imageSrc(image) { return /^https?:\/\//.test(image) ? image : 'img/' + (image || 'blank') + '.svg'; }

  function addSlotRow(label, answer) {
    var row = document.createElement('div');
    row.className = 'slot-row';
    row.innerHTML = '<input class="s-label" maxlength="30" placeholder="이름 (예: 누가)"><input class="s-answer" maxlength="80" placeholder="답 (예: the dog)"><button type="button" title="지우기" aria-label="지우기">×</button>';
    row.querySelector('.s-label').value = label || '';
    row.querySelector('.s-answer').value = answer || '';
    row.querySelector('button').addEventListener('click', function () { row.remove(); });
    $('tfSlots').appendChild(row);
  }

  var editingNew = false;
  function openTask(t) {
    editingNew = !t;
    $('taskDialogTitle').textContent = t ? '과제 고치기' : '새 과제';
    $('tfId').value = t ? t.id : ''; $('tfId').readOnly = !!t;
    $('tfTitle').value = t ? t.title : ''; $('tfImage').value = t ? t.image : '';
    $('tfScene').value = t ? t.scene : ''; $('tfTarget').value = t ? t.target : ''; $('tfOpen').value = t ? t.open_q : '';
    $('tfMode').value = t ? t.mode : '사다리'; $('tfModeB').value = t ? t.modeB : '완성문장';
    $('tfUse').checked = t ? t.use : true;
    $('tfGrades').value = t ? (t.grades || '') : '';
    $('tfSlots').innerHTML = '';
    var pairs = t ? t.slots.split(/[;\n]/).map(function (p) { var kv = p.split('='); return [kv[0].trim(), kv.slice(1).join('=').trim()]; }).filter(function (p) { return p[0]; }) : [];
    if (!pairs.length) pairs = [['누가', ''], ['무엇을 하는지', '']];
    pairs.forEach(function (p) { addSlotRow(p[0], p[1]); });
    $('taskError').hidden = true;
    previewImage();
    $('taskDialog').showModal();
  }

  function previewImage() {
    var v = $('tfImage').value.trim(), img = $('tfPreview');
    img.hidden = !v;
    if (v) img.src = imageSrc(v);
  }

  function saveTask(e) {
    e.preventDefault();
    var slots = Array.prototype.map.call(document.querySelectorAll('#tfSlots .slot-row'), function (row) {
      return { label: row.querySelector('.s-label').value.trim(), answer: row.querySelector('.s-answer').value.trim() };
    }).filter(function (s) { return s.label && s.answer; });
    var task = { id: $('tfId').value.trim(), use: $('tfUse').checked, title: $('tfTitle').value.trim(), image: $('tfImage').value.trim(),
      scene: $('tfScene').value.trim(), open_q: $('tfOpen').value.trim(), target: $('tfTarget').value.trim(), slots: slots,
      mode: $('tfMode').value, modeB: $('tfModeB').value, grades: normGrade($('tfGrades').value) };
    var err = $('taskError'), btn = $('tfSave');
    err.hidden = true; btn.disabled = true;
    api('saveTask', { task: task, isNew: editingNew }).then(function (res) {
      if (!res.ok) throw new Error(res.message || '저장하지 못했습니다.');
      data.tasks = res.tasks;
      $('taskDialog').close();
      renderTasks();
    }).catch(function (ex) { err.textContent = ex.message || '저장하지 못했습니다.'; err.hidden = false; })
      .then(function () { btn.disabled = false; });
  }

  // ---------- 판정 확인 ----------
  function renderCheck() {
    var all = stats.sessions.reduce(function (acc, s) { return acc.concat(s.rows); }, []).filter(function (r) { return !r.cancel; })
      .sort(function (a, b) { return b.row - a.row; });
    var open = all.filter(function (r) { return !r.check; });
    var list = (view.checkOpenOnly ? open : all).slice(0, view.checkShown);
    var total = view.checkOpenOnly ? open.length : all.length;
    var html = '<div class="panel"><h2>판정 확인</h2><p class="note">AI의 판정이 맞으면 O, 틀리면 X를 누릅니다. 빠진 정보, 철자, 문법 가운데 하나라도 틀리면 X입니다. 누른 것을 다시 누르면 지워집니다.</p>' +
      '<div class="check-bar"><label><input type="checkbox" id="openOnly"' + (view.checkOpenOnly ? ' checked' : '') + '> 확인하지 않은 것만</label>' +
      '<span>확인함 ' + (all.length - open.length) + ' / ' + all.length + '</span><span>O ' + stats.check.o + ' · X ' + stats.check.x + '</span></div>';
    if (!list.length) html += '<p class="empty">' + (all.length ? '모두 확인했습니다.' : '기록이 아직 없습니다.') + '</p>';
    list.forEach(function (r) {
      var t = taskById(r.task);
      html += '<div class="check-item"><div><div class="said">' + esc(r.text) + '</div>' +
        '<div class="target">' + esc(r.student) + ' · ' + esc(r.task) + ' · ' + esc(r.turn) + '번째 응답' + (t ? ' · 목표 문장: ' + esc(t.target) : '') + '</div><dl>' +
        '<dt>빠진 정보</dt><dd>' + (esc(r.missing) || '없음') + '</dd>' +
        '<dt>철자</dt><dd>' + (esc(r.spelling) || '없음') + '</dd>' +
        '<dt>문법</dt><dd>' + (esc(r.grammar) || '없음') + '</dd>' +
        '<dt>AI가 한 말</dt><dd>' + esc(r.said) + (r.corrected && r.status === '완성' ? ' → ' + esc(r.corrected) : '') + '</dd></dl></div>' +
        '<div class="ox" data-row="' + r.row + '"><button class="' + (r.check === 'O' ? 'on-o' : '') + '" data-v="O">O</button><button class="' + (r.check === 'X' ? 'on-x' : '') + '" data-v="X">X</button></div></div>';
    });
    if (total > list.length) html += '<p class="empty"><button id="moreCheck" class="btn-small">더 보기 (' + (total - list.length) + '개 남음)</button></p>';
    html += '</div>';
    $('tab-check').innerHTML = html;
    $('openOnly').addEventListener('change', function (e) { view.checkOpenOnly = e.target.checked; view.checkShown = 30; renderCheck(); });
    if ($('moreCheck')) $('moreCheck').addEventListener('click', function () { view.checkShown += 30; renderCheck(); });
    Array.prototype.forEach.call(document.querySelectorAll('.ox button'), function (b) {
      b.addEventListener('click', function () { setCheck(Number(b.parentNode.dataset.row), b.dataset.v, b.parentNode); });
    });
  }

  function setCheck(rowNo, v, box) {
    var r = data.rows.filter(function (x) { return x.row === rowNo; })[0];
    if (!r) return;
    var before = r.check, value = before === v ? '' : v;
    var paint = function () {
      box.children[0].className = r.check === 'O' ? 'on-o' : '';
      box.children[1].className = r.check === 'X' ? 'on-x' : '';
    };
    r.check = value; paint();
    Array.prototype.forEach.call(box.children, function (b) { b.disabled = true; });
    api('check', { row: rowNo, session: r.session, turn: r.turn, value: value }).then(function (res) {
      if (!res.ok) throw new Error(res.message || '');
      stats = Stats.build(filtered());
    }).catch(function (ex) {
      r.check = before; paint();
      alertLine(box, ex.message || '저장하지 못했습니다.');
    }).then(function () { Array.prototype.forEach.call(box.children, function (b) { b.disabled = false; }); });
  }

  function alertLine(near, text) {
    var p = document.createElement('p');
    p.className = 'error'; p.textContent = text;
    near.parentNode.appendChild(p);
    setTimeout(function () { p.remove(); }, 5000);
  }

  // ---------- 설정 ----------
  var MODEL_KO = { 'claude-sonnet-5-6': 'claude-sonnet-5-6 (권장)', 'claude-opus-5-6': 'claude-opus-5-6 (가장 꼼꼼, 값 2배)', 'claude-haiku-5-5': 'claude-haiku-5-5 (가장 쌈, 문법을 덜 잡음)' };

  function renderSettings() {
    var s = data.settings, base = location.href.replace(/teacher\.html.*$/, '');
    var link = base + (s['수업 코드'] ? '?c=' + encodeURIComponent(s['수업 코드']) : '');
    var opt = function (list, cur, label) { return list.map(function (v) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label ? label(v) : v) + '</option>'; }).join(''); };
    $('tab-settings').innerHTML = '<div class="panel"><h2>학생에게 알려 줄 주소</h2><p class="note">학생 태블릿에는 이 주소를 띄웁니다.</p>' +
      '<div class="link-box"><span id="studentLink">' + esc(link) + '</span><button id="copyLink" class="btn-small">복사</button></div></div>' +
      '<div class="panel"><h2>설정</h2><p class="note">저장하면 바로 적용됩니다. AI 키와 교사 코드는 여기서 바꿀 수 없고 구글 시트에서만 바꿉니다. 오늘 AI 호출 ' + esc(data.callsToday) + '번.</p>' +
      '<form id="settingsForm" class="f-form" autocomplete="off">' +
      '<label>수업 코드<input id="sCode" maxlength="20" value="' + esc(s['수업 코드']) + '"><small>학생 화면에 들어갈 때 쓰는 코드. 비우면 확인하지 않습니다.</small></label>' +
      '<label>AI 모델<select id="sModel">' + opt(data.models, s['모델'], function (m) { return MODEL_KO[m] || m; }) + '</select></label>' +
      '<label>판정 깊이<select id="sEffort">' + opt(['low', 'medium', 'high'], s['판정 깊이']) + '</select><small>높을수록 느립니다. 시험에서는 low로도 판정이 모두 맞았습니다.</small></label>' +
      '<label>하루 호출 한도<input id="sLimit" type="number" min="1" max="100000" value="' + esc(s['하루 호출 한도']) + '"><small>AI 호출이 이 횟수를 넘으면 그날은 멈춥니다.</small></label>' +
      '<label class="f-check"><input id="sPolish" type="checkbox"' + (String(s['다듬은 문장 보여주기']).toUpperCase() !== 'N' ? ' checked' : '') + '> 완성했지만 틀린 데가 있으면 고친 문장 보여 주기</label>' +
      '<label class="f-check"><input id="sRedo" type="checkbox"' + (String(s['끝낸 과제 다시 하기']).toUpperCase() === 'Y' ? ' checked' : '') + '> 학생이 끝낸 과제를 다시 할 수 있게 하기</label>' +
      '<label class="f-check"><input id="sGuide" type="checkbox"' + (String(s['누적 안내']).toUpperCase() === 'Y' ? ' checked' : '') + '> 누적 안내 켜기</label>' +
      '<small>켜면 학생이 지난 과제에서 자주 빠뜨린 정보를 과제를 시작할 때 알려 주고, 자주 틀린 낱말을 그림 목록 아래에 보여 줍니다. 두 방식에 똑같이 적용됩니다. 방식 비교를 먼저 하려면 시범 적용 후반에 켜세요.</small>' +
      '<p id="settingsError" class="error" role="alert" hidden></p>' +
      '<div class="f-actions"><span id="settingsSaved" class="saved" hidden>저장했습니다.</span><button class="btn-primary btn-mid" type="submit">저장</button></div></form></div>';
    $('copyLink').addEventListener('click', function () {
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { $('copyLink').textContent = '복사했습니다'; });
    });
    $('settingsForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = e.target.querySelector('button[type=submit]'), err = $('settingsError');
      err.hidden = true; $('settingsSaved').hidden = true; btn.disabled = true;
      var v = { '수업 코드': $('sCode').value.trim(), '모델': $('sModel').value, '판정 깊이': $('sEffort').value,
        '하루 호출 한도': Number($('sLimit').value), '다듬은 문장 보여주기': $('sPolish').checked ? 'Y' : 'N',
        '끝낸 과제 다시 하기': $('sRedo').checked ? 'Y' : 'N', '누적 안내': $('sGuide').checked ? 'Y' : 'N' };
      api('saveSettings', { settings: v }).then(function (res) {
        if (!res.ok) throw new Error(res.message || '저장하지 못했습니다.');
        data.settings = res.settings;
        renderSettings();
        $('settingsSaved').hidden = false;
      }).catch(function (ex) { err.textContent = ex.message || '저장하지 못했습니다.'; err.hidden = false; btn.disabled = false; });
    });
  }

  // ---------- 연습 모드의 예시 자료 ----------
  var Sample = (function () {
    var store = null;
    var SCRIPTS = {
      T1: [['The dog is eating food.'], ['The dog eating', 'The dov is eating food'], ['Eating', 'dog', 'Eating dog', 'food', 'The dog is eating food']],
      T2: [['The boy is playing soccer in the park.'], ['The boy is playing soccer', 'The boy is playing soccer in the park'], ['soccer', 'boy', 'boy soccer', 'boy soccer', 'park', 'The boy is playing soccer in the park']],
      T3: [['The girl is reading a book in the library.'], ['The girl is reading a book', 'The girl is reading a book in the libray'], ['book', 'girl', 'girl book', 'reading']],
      T4: [['The man is cooking in the kitchen.'], ['The man is cooking', 'The man is cooking in the kichen'], ['cook', 'cook', 'man cook', 'kitchen', 'The man is cooking in the kitchen']],
      T5: [['The cat is sleeping on the sofa.'], ['The cat is sleeping', 'The cat is sleeping on the sofa'], ['cat', 'cat', 'cat sleep', 'cat sleep', 'cat sleep sofa', 'cat sleep sofa']]
    };
    var KIND = { open: '열린 질문', focus: '초점 질문', choice: '선택 질문', frame: '문장 틀', model: '완성 문장', whole: '한 문장 요청' };

    function make() {
      var rows = [], rowNo = 2, seed = 7;
      var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      var students = ['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'B01', 'B02', 'B03', 'B04', 'B05', 'B06'];
      var today = new Date();
      students.forEach(function (st, si) {
        Demo._tasks.forEach(function (base, ti) {
          var task = Demo._taskFor(st, base.id), level = (si + ti) % 3, state = QL.initState();
          var day = new Date(today.getTime() - ((si + ti) % 5) * 86400000);
          var stamp = day.getFullYear() + '-' + ('0' + (day.getMonth() + 1)).slice(-2) + '-' + ('0' + day.getDate()).slice(-2) + ' 10:' + ('0' + (10 + si * 3 + ti)).slice(-2) + ':00';
          var session = 'demo' + si + '_' + ti, answers = SCRIPTS[base.id][level];
          var push = function (text, r, cancel) {
            var log = r.log;
            rows.push({ row: rowNo++, time: stamp, session: session, student: st, task: base.id, mode: task.mode === 'model' ? '완성문장' : '사다리',
              input: rnd() < 0.2 ? '말하기' : '쓰기', turn: log.turn, text: text, missing: log.missing.join(', '), filled: log.filled.join(', '),
              grammar: '', corrected: log.corrected, prevLevel: log.prevLevel === null ? '' : log.prevLevel,
              sup: log.supplemented === null ? '' : (log.supplemented ? 'Y' : 'N'), korean: log.prevKind ? (rnd() < 0.3 ? 'Y' : 'N') : '',
              secs: 6 + Math.floor(rnd() * 25), help: KIND[log.helpKind] || '', level: log.helpLevel === null ? '' : log.helpLevel, slot: log.helpSlot,
              said: log.helpText, status: { active: '진행', done: '완성', incomplete: '미완성' }[log.status], index: log.index === null ? '' : log.index,
              check: !cancel && rnd() < 0.35 ? (rnd() < 0.93 ? 'O' : 'X') : '', note: '', model: '', spelling: log.spelling.join(' / '), cancel: cancel ? '취소' : '' });
          };
          for (var i = 0; i < answers.length && state.status === 'active'; i++) {
            // 취소한 응답이 어떻게 보이는지 예시 하나
            if (st === 'A03' && base.id === 'T1' && i === 1) push('The dgo', QL.step(task, state, Demo._judge(task, 'The dgo')), true);
            var r = QL.step(task, state, Demo._judge(task, answers[i]));
            push(answers[i], r, false);
            state = r.state;
          }
        });
      });
      var tasks = Demo._tasks.map(function (t) {
        return { id: t.id, use: true, title: t.title, image: t.image, scene: '', open_q: '', target: t.target,
          slots: t.slots.map(function (s) { return s.label + '=' + s.answer; }).join('; '), grades: '',
          mode: t.mode === 'ladder' ? '사다리' : '완성문장', modeB: t.mode === 'ladder' ? '완성문장' : '사다리' };
      });
      rows.forEach(function (r) { r.grade = /0[1-3]$/.test(r.student) ? '5' : '6'; r.hint = (r.task === 'T4' || r.task === 'T5') && /[36]$/.test(r.student) ? '어디서' : ''; });
      return { rows: rows, tasks: tasks, roster: students.map(function (id) { return { id: id, grade: /0[1-3]$/.test(id) ? '5' : '6' }; }), settings: { '수업 코드': 'english', '모델': 'claude-sonnet-5-6', '판정 깊이': 'low', '하루 호출 한도': 2000, '다듬은 문장 보여주기': 'Y' } };
    }

    function handle(body) {
      if (!store) store = make();
      if (body.action === 'teacher') {
        var keys = Object.keys(store.rows[0]);
        return { ok: true, keys: keys, rows: store.rows.map(function (r) { return keys.map(function (k) { return r[k]; }); }),
          tasks: store.tasks, roster: store.roster, settings: store.settings, models: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5'], callsToday: 0 };
      }
      if (body.action === 'check') { store.rows.forEach(function (r) { if (r.row === body.row) r.check = body.value; }); return { ok: true }; }
      if (body.action === 'saveRoster') { store.roster = body.roster.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; }); return { ok: true, roster: store.roster }; }
      if (body.action === 'saveTask') {
        var t = Object.assign({}, body.task, { slots: body.task.slots.map(function (s) { return s.label + '=' + s.answer; }).join('; ') });
        if (!t.target || !body.task.slots.length) return { ok: false, message: '목표 문장과 필수 정보를 넣으세요.' };
        var at = store.tasks.map(function (x) { return x.id; }).indexOf(t.id);
        if (body.isNew && at >= 0) return { ok: false, message: '같은 ID의 과제가 이미 있습니다.' };
        if (at >= 0) store.tasks[at] = t; else store.tasks.push(t);
        return { ok: true, tasks: store.tasks };
      }
      store.settings = body.settings;
      return { ok: true, settings: store.settings };
    }
    return { handle: handle };
  })();

  // ---------- 시작 ----------
  function enter() {
    $('t-login').hidden = true; $('t-main').hidden = false;
    $('refreshBtn').hidden = false; $('exitBtn').hidden = DEMO;
  }

  $('demoBadge').hidden = !DEMO;
  $('fExclude').value = localStorage.getItem('ql_exclude') || '';
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('loginError'), btn = e.target.querySelector('button');
    err.hidden = true; btn.disabled = true; btn.textContent = '불러오는 중…';
    code = $('codeInput').value.trim();
    load().then(function () { $('codeInput').value = ''; enter(); })
      .catch(function (ex) { code = ''; err.textContent = ex.message || '연결하지 못했습니다.'; err.hidden = false; })
      .then(function () { btn.disabled = false; btn.textContent = '들어가기'; });
  });
  $('exitBtn').addEventListener('click', function () { code = ''; data = null; location.reload(); });
  $('refreshBtn').addEventListener('click', function () {
    var b = $('refreshBtn'); b.disabled = true;
    load().catch(function (ex) { $('dataInfo').textContent = ex.message || '불러오지 못했습니다.'; }).then(function () { b.disabled = false; });
  });
  $('fPeriod').addEventListener('change', refresh);
  $('fGrade').addEventListener('change', refresh);
  $('fExclude').addEventListener('input', function () { localStorage.setItem('ql_exclude', $('fExclude').value); refresh(); });
  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
    b.addEventListener('click', function () { view.tab = b.dataset.tab; render(); });
  });
  $('taskForm').addEventListener('submit', saveTask);
  $('tfCancel').addEventListener('click', function () { $('taskDialog').close(); });
  $('tfAddSlot').addEventListener('click', function () { addSlotRow('', ''); });
  $('tfImage').addEventListener('change', previewImage);

  if (DEMO) load().then(enter);
})();
