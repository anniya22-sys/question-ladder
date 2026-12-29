(function () {
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var DEMO = !CONFIG.API_URL;
  var TEACHER = params.get('t') === '1';
  var AUTO = { student: (params.get('s') || '').toUpperCase(), task: params.get('task') || '' }; // 교사 화면의 "해 보기"가 넘겨주는 값
  if (params.get('embed') === '1') document.body.classList.add('embed');

  var me = { student: '', classCode: params.get('c') || '' };
  var tasks = [];
  var doneIds = {};            // 끝낸 과제(서버 기록 + 이번 접속)
  var canRedo = true;          // 끝낸 과제를 다시 할 수 있는지
  var reviewWords = [];        // 전에 자주 틀린 낱말(누적 안내가 켜져 있을 때)
  var play = null;             // 진행 중인 과제 상태

  // ---------- 서버 ----------
  function api(action, payload) {
    var body = Object.assign({ action: action, student: me.student, classCode: me.classCode }, payload || {});
    if (DEMO) return Demo.handle(body);
    // Apps Script 는 text/plain 본문이어야 사전 요청 없이 받는다.
    return fetch(CONFIG.API_URL, { method: 'POST', body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }

  // ---------- 화면 전환 ----------
  function show(name) {
    ['login', 'tasks', 'play'].forEach(function (n) { $('screen-' + n).hidden = n !== name; });
    window.scrollTo(0, 0);
  }

  function imageSrc(image) {
    return /^https?:\/\//.test(image) ? image : 'img/' + (image || 'blank') + '.svg';
  }

  // ---------- 들어가기 ----------
  function initLogin() {
    $('demoBadge').hidden = !DEMO;
    $('classRow').hidden = DEMO || !!me.classCode;
    $('classInput').value = me.classCode;
    var saved = sessionStorage.getItem('ql_student');
    if (saved) $('studentInput').value = saved;

    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = $('studentInput').value.trim().toUpperCase();
      var err = $('loginError');
      err.hidden = true;
      if (!/^[A-Z][A-Z0-9]{0,7}$/.test(code)) {
        err.textContent = '번호는 영어 글자로 시작해요. 예: A03';
        err.hidden = false;
        return;
      }
      me.student = code;
      if (!$('classRow').hidden) me.classCode = $('classInput').value.trim();
      var btn = e.target.querySelector('button');
      btn.disabled = true; btn.textContent = '불러오는 중…';
      api('tasks').then(function (res) {
        if (!res.ok) throw new Error(res.message || '과제를 불러오지 못했어요.');
        tasks = res.tasks;
        doneIds = res.done || {}; canRedo = res.redo !== false; reviewWords = res.words || [];
        sessionStorage.setItem('ql_student', code);
        $('whoBadge').textContent = code; $('whoBadge').hidden = false; $('exitBtn').hidden = false;
        renderTasks(); show('tasks');
        var first = tasks.filter(function (t) { return t.id === AUTO.task; })[0];
        AUTO.task = '';
        if (first) startTask(first);
      }).catch(function (ex) {
        if (/수업 코드/.test(ex.message)) $('classRow').hidden = false;
        err.textContent = ex.message || '연결하지 못했어요. 선생님께 알려 주세요.';
        err.hidden = false;
      }).then(function () { btn.disabled = false; btn.textContent = '시작하기'; });
    });

    $('exitBtn').addEventListener('click', function () {
      stopSpeaking();
      me.student = ''; doneIds = {}; play = null;
      $('whoBadge').hidden = true; $('exitBtn').hidden = true;
      show('login');
    });
  }

  // ---------- 과제 목록 ----------
  function renderTasks() {
    var grid = $('taskGrid');
    grid.innerHTML = '';
    var doneCount = 0, saved = loadSaved();
    tasks.forEach(function (t, i) {
      var done = !!doneIds[t.id];
      var doing = !done && saved && saved.taskId === t.id;
      if (done) doneCount += 1;
      var card = document.createElement('button');
      card.className = 'task-card' + (done ? ' is-done' : '');
      card.innerHTML =
        '<span class="task-num">' + (i + 1) + '</span>' +
        '<img alt="" loading="lazy">' +
        '<span class="task-title"></span>' +
        (done ? '<span class="task-check" aria-label="끝냄">✓</span>' : '') +
        (doing ? '<span class="task-doing">하던 중</span>' : '');
      card.querySelector('img').src = imageSrc(t.image);
      card.querySelector('.task-title').textContent = t.title || ('그림 ' + (i + 1));
      card.addEventListener('click', function () {
        if (done && !canRedo) { $('taskProgress').textContent = '이미 끝낸 그림이에요. 다른 그림을 골라 보세요.'; return; }
        startTask(t);
      });
      grid.appendChild(card);
    });
    $('reviewWords').hidden = !reviewWords.length;
    $('reviewList').innerHTML = '';
    reviewWords.forEach(function (w) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = w;
      b.addEventListener('click', function () { speak(w); });
      $('reviewList').appendChild(b);
    });
    $('taskProgress').textContent = tasks.length
      ? (doneCount === tasks.length ? '모두 끝냈어요. 수고했어요!' : tasks.length + '개 가운데 ' + doneCount + '개를 끝냈어요.')
      : '아직 준비된 그림이 없어요.';
  }

  // ---------- 활동 ----------
  function startTask(t) {
    play = {
      task: t, state: null, busy: false, usedKorean: false, spoke: false,
      cancels: 0, maxCancels: 2, undo: null, log: [],
      session: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      shownAt: Date.now()
    };
    $('taskImage').src = imageSrc(t.image);
    $('chat').innerHTML = '';
    $('answerForm').hidden = false; $('doneBar').hidden = true;
    $('answerInput').value = '';
    resetTeacher(t);
    show('play');
    addBot({ text: 'Look at the picture. What do you see?', text_ko: '그림을 보세요. 무엇이 보이나요? 영어 문장으로 말해 보세요.' });
    if (t.hint && t.hint.text_ko) { // 지난 기록에서 자주 빠뜨린 정보를 미리 알려 준다
      var tip = document.createElement('div');
      tip.className = 'tip'; tip.textContent = '💡 ' + t.hint.text_ko;
      $('chat').appendChild(tip);
    }
    var saved = loadSaved();
    if (saved && saved.taskId === t.id && saved.state) resume(saved);
    $('answerInput').focus();
  }

  // ---------- 하던 과제 이어 하기(이 기기에만 저장) ----------
  function saveKey() { return 'ql_play_' + me.student; }
  function loadSaved() {
    try {
      var v = JSON.parse(localStorage.getItem(saveKey()));
      return v && Date.now() - v.at < 12 * 3600000 ? v : null;
    } catch (ex) { return null; }
  }
  function persist() {
    try {
      localStorage.setItem(saveKey(), JSON.stringify({ at: Date.now(), taskId: play.task.id, session: play.session,
        state: play.state, view: play.view || null, cancels: play.cancels, log: play.log }));
    } catch (ex) {}
  }
  function forget() { try { localStorage.removeItem(saveKey()); } catch (ex) {} }

  function resume(saved) {
    play.session = saved.session; play.state = saved.state; play.view = saved.view;
    play.cancels = saved.cancels || 0; play.log = saved.log || [];
    play.log.forEach(function (e) {
      var meRow = addMe(e.me), botRow = addBot(e.reply, e.me);
      if (e.cancelled) markCancelled(meRow, botRow);
    });
    if (play.view) updateTeacher(play.view);
  }

  function markCancelled(meRow, botRow) {
    meRow.classList.add('is-cancelled'); botRow.classList.add('is-cancelled');
    var tag = document.createElement('span');
    tag.className = 'cancel-tag'; tag.textContent = '취소했어요';
    meRow.appendChild(tag);
  }

  function addBot(reply, answer) {
    var row = document.createElement('div');
    row.className = 'msg bot' + (reply.kind === 'done' ? ' is-done' : '');
    row.innerHTML =
      '<img class="avatar" src="img/mascot.svg" alt="">' +
      '<div class="bubble"><p class="en"></p><p class="ko" hidden></p><div class="polished" hidden></div>' +
      '<div class="tools"><button type="button" class="tool speak">🔊 듣기</button>' +
      '<button type="button" class="tool korean">우리말로 보기</button></div></div>';
    row.querySelector('.en').textContent = reply.text;
    var ko = row.querySelector('.ko');
    ko.textContent = reply.text_ko || '';
    var koBtn = row.querySelector('.korean');
    if (!reply.text_ko) koBtn.hidden = true;
    koBtn.addEventListener('click', function () {
      ko.hidden = false; koBtn.hidden = true;
      if (row === $('chat').lastElementChild) scrollChat();
      if (play && !reply.done) play.usedKorean = true;
    });
    var speakBtn = row.querySelector('.speak');
    if (!('speechSynthesis' in window)) speakBtn.hidden = true;
    speakBtn.addEventListener('click', function () { speak(reply.text); });
    if (reply.note_ko) {
      var praise = document.createElement('p');
      praise.className = 'praise'; praise.textContent = reply.note_ko;
      row.querySelector('.bubble').insertBefore(praise, row.querySelector('.polished'));
    }
    if (reply.polished) {
      var p = row.querySelector('.polished');
      p.hidden = false;
      p.innerHTML = '<span>이렇게 쓰면 더 좋아요</span><strong></strong>';
      p.querySelector('strong').innerHTML = markFixes(answer || '', reply.polished);
    }
    $('chat').appendChild(row);
    scrollChat();
    return row;
  }

  // 고친 문장에서 학생이 쓰지 않은 낱말에 표시를 한다.
  function markFixes(answer, polished) {
    var norm = function (w) { return w.toLowerCase().replace(/[^a-z0-9']/g, ''); };
    var left = {};
    answer.split(/\s+/).forEach(function (w) { var k = norm(w); if (k) left[k] = (left[k] || 0) + 1; });
    return polished.split(/\s+/).map(function (w) {
      var k = norm(w);
      if (!k || !answer) return escapeHtml(w);
      if (left[k]) { left[k] -= 1; return escapeHtml(w); }
      return '<mark>' + escapeHtml(w) + '</mark>';
    }).join(' ');
  }

  function addMe(text) {
    var row = document.createElement('div');
    row.className = 'msg me';
    row.innerHTML = '<div class="bubble"><p class="en"></p></div>';
    row.querySelector('.en').textContent = text;
    $('chat').appendChild(row);
    scrollChat();
    return row;
  }

  // ---------- 방금 보낸 응답 취소 ----------
  function clearUndo() {
    if (play && play.undo && play.undo.btn) play.undo.btn.remove();
    if (play) play.undo = null;
  }

  function offerUndo(u) {
    if (play.cancels >= play.maxCancels) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'undo';
    btn.textContent = '↩ 다시 쓸게요';
    btn.addEventListener('click', cancelLast);
    u.meRow.appendChild(btn);
    u.btn = btn;
    play.undo = u;
  }

  function cancelLast() {
    if (!play || play.busy || !play.undo) return;
    var u = play.undo;
    setBusy(true); u.btn.disabled = true;
    api('cancel', { taskId: play.task.id, session: play.session, turn: play.state.turn }).then(function (res) {
      if (!res.ok) throw new Error(res.message || '');
      play.state = u.state; play.view = u.view;
      play.cancels += 1;
      play.usedKorean = false; play.spoke = false; play.shownAt = Date.now();
      markCancelled(u.meRow, u.botRow);
      if (play.log.length) play.log[play.log.length - 1].cancelled = true;
      persist();
      clearUndo();
      if (u.view) updateTeacher(u.view); else resetTeacher(play.task);
      $('answerInput').value = u.text;
    }).catch(function (ex) {
      u.btn.disabled = false;
      addNotice(ex.message || '취소하지 못했어요. 다시 눌러 주세요.');
    }).then(function () {
      if (play) { setBusy(false); $('answerInput').focus(); }
    });
  }

  function addTyping() {
    var row = document.createElement('div');
    row.className = 'msg bot typing';
    row.id = 'typing';
    row.innerHTML = '<img class="avatar" src="img/mascot.svg" alt=""><div class="bubble"><span></span><span></span><span></span></div>';
    $('chat').appendChild(row);
    scrollChat();
  }

  function scrollChat() {
    var c = $('chat');
    requestAnimationFrame(function () { c.scrollTop = c.scrollHeight; });
  }

  function setBusy(b) {
    play.busy = b;
    $('sendBtn').disabled = b; $('answerInput').disabled = b; $('micBtn').disabled = b;
  }

  function submitAnswer(e) {
    e.preventDefault();
    if (!play || play.busy) return;
    var text = $('answerInput').value.trim();
    if (!text) return;
    clearUndo();
    var meRow = addMe(text);
    var before = { state: play.state, view: play.view || null };
    $('answerInput').value = '';
    setBusy(true);
    addTyping();
    var payload = {
      taskId: play.task.id, session: play.session, state: play.state, text: text,
      input: play.spoke ? 'speech' : 'typing', usedKorean: play.usedKorean,
      hint: play.task.hint ? play.task.hint.slot : '',
      seconds: Math.round((Date.now() - play.shownAt) / 1000)
    };
    api('turn', payload).then(function (res) {
      if (!res.ok) throw new Error(res.message || '');
      play.state = res.state;
      play.usedKorean = false; play.spoke = false; play.shownAt = Date.now();
      removeTyping();
      var botRow = addBot(res.reply, text);
      updateTeacher(res.view);
      play.view = res.view;
      play.log.push({ me: text, reply: res.reply });
      if (res.reply.done) forget(); else persist();
      if (res.view && res.view.maxCancels !== undefined) play.maxCancels = res.view.maxCancels;
      if (res.reply.done) finishTask(res.reply.status);
      else offerUndo({ meRow: meRow, botRow: botRow, text: text, state: before.state, view: before.view });
    }).catch(function (ex) {
      removeTyping();
      meRow.remove();
      addNotice(ex.message || '연결이 잠깐 끊겼어요. 다시 보내 주세요.');
      $('answerInput').value = text;
    }).then(function () {
      if (play) { setBusy(false); if (!$('answerForm').hidden) $('answerInput').focus(); }
    });
  }

  function removeTyping() { var t = $('typing'); if (t) t.remove(); }

  function addNotice(text) {
    var row = document.createElement('div');
    row.className = 'notice';
    row.textContent = text;
    $('chat').appendChild(row);
    scrollChat();
  }

  function finishTask(status) {
    doneIds[play.task.id] = status;
    $('answerForm').hidden = true;
    $('doneBar').hidden = false;
    var left = tasks.filter(function (t) { return !doneIds[t.id]; });
    $('nextBtn').textContent = left.length ? '다음 그림 →' : '그림 목록으로';
    $('nextBtn').focus();
    scrollChat();
  }

  function goNext() {
    stopSpeaking();
    var left = tasks.filter(function (t) { return !doneIds[t.id]; });
    if (left.length) startTask(left[0]);
    else { renderTasks(); show('tasks'); }
  }

  // ---------- 교사 보기 ----------
  function resetTeacher(t) {
    $('teacherPanel').hidden = !TEACHER;
    if (!TEACHER) return;
    $('tMode').textContent = '-';
    $('tSlots').innerHTML = (t.slots || []).map(function (l) { return '<span class="chip">' + escapeHtml(l) + '</span>'; }).join('');
    $('tGrammar').textContent = '-'; $('tSpelling').textContent = '-'; $('tIndex').textContent = '-';
    Array.prototype.forEach.call($('tLadder').children, function (li) { li.className = ''; });
  }

  function updateTeacher(v) {
    if (!TEACHER || !v) return;
    $('tMode').textContent = v.mode === 'model' ? '완성 문장 제시' : '질문 사다리';
    $('tSlots').innerHTML = v.slots.map(function (s) {
      var cls = s.now ? 'chip on' : (s.ever ? 'chip half' : 'chip');
      return '<span class="' + cls + '">' + escapeHtml(s.label) + '</span>';
    }).join('');
    $('tLadder').hidden = v.mode === 'model';
    Array.prototype.forEach.call($('tLadder').children, function (li) {
      var lv = Number(li.dataset.level);
      li.className = lv === v.level ? 'now' : (lv <= v.maxLevel ? 'used' : '');
    });
    $('tGrammar').textContent = v.grammar && v.grammar.length ? v.grammar.join(' / ') : (DEMO ? '연습 모드에서는 보지 않음' : '오류 없음');
    $('tSpelling').textContent = v.spelling && v.spelling.length ? v.spelling.join(' / ') : '오류 없음';
    $('tIndex').textContent = v.status === 'done' ? (v.index === null ? '완성' : v.index + ' (완성)') : (v.status === 'incomplete' ? '미완성' : '-');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  // ---------- 소리 ----------
  function speak(text) {
    if (!('speechSynthesis' in window)) return;
    stopSpeaking();
    var u = new SpeechSynthesisUtterance(text.replace(/_+/g, ' blank '));
    u.lang = 'en-US'; u.rate = 0.9;
    speechSynthesis.speak(u);
  }
  function stopSpeaking() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }

  function initMic() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    var btn = $('micBtn');
    btn.hidden = false;
    var rec = null;
    btn.addEventListener('click', function () {
      if (rec) { rec.stop(); return; }
      stopSpeaking();
      rec = new SR();
      rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 1;
      btn.classList.add('is-on');
      rec.onresult = function (ev) {
        var t = '';
        for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
        $('answerInput').value = t;
        if (play) play.spoke = true;
      };
      rec.onerror = function (ev) {
        if (ev.error === 'not-allowed') addNotice('마이크를 쓸 수 없어요. 글자로 입력해 주세요.');
      };
      rec.onend = function () { btn.classList.remove('is-on'); rec = null; $('answerInput').focus(); };
      rec.start();
    });
    // 받아쓴 글을 손으로 고치면 쓰기로 기록한다.
    $('answerInput').addEventListener('keydown', function (e) { if (play && e.key.length === 1) play.spoke = false; });
  }

  // ---------- 시작 ----------
  initLogin();
  initMic();
  $('answerForm').addEventListener('submit', submitAnswer);
  $('nextBtn').addEventListener('click', goNext);
  $('backBtn').addEventListener('click', function () { stopSpeaking(); renderTasks(); show('tasks'); });
  show('login');
  if (/^[A-Z][A-Z0-9]{0,7}$/.test(AUTO.student)) { $('studentInput').value = AUTO.student; $('loginForm').requestSubmit(); }
})();
