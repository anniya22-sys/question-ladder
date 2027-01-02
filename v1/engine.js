// 질문 사다리 규칙. 브라우저(연습 모드)와 Apps Script(Engine.gs)가 같은 내용을 쓴다.
// 이 파일을 고치면 apps-script/Engine.gs 에도 똑같이 붙여 넣는다.
var QL = (function () {
  var LEVEL_NAMES = ['열린 질문', '초점 질문', '선택 질문', '문장 틀', '시범'];
  var KIND_BY_LEVEL = ['open', 'focus', 'choice', 'frame', 'model'];

  var TEXT = {
    open: {
      en: 'What is happening in the picture? Tell me more.',
      ko: '그림에서 무슨 일이 일어나고 있나요? 조금 더 말해 보세요.'
    },
    whole: {
      en: 'Good! Now say it all in one sentence.',
      ko: '좋아요! 이제 한 문장으로 이어서 말해 보세요.'
    },
    done: { en: 'Great job!', ko: '참 잘했어요!' },
    doneFix: { en: 'Good job! Look at the sentence below.', ko: '잘했어요! 아래 문장에서 고친 곳을 살펴보세요.' },
    modelKo: '이 문장을 잘 보고, 직접 써 보세요.',
    endKo: '잘 노력했어요! 문장을 다시 한번 읽어 보세요.'
  };

  function initState() {
    return {
      turn: 0,          // 학생이 응답한 횟수
      filled: [],       // 지금까지 한 번이라도 말한 필수 정보 id
      targetSlot: null, // 지금 묻고 있는 필수 정보 id
      slotLevel: 0,     // 그 정보에 준 도움 단계
      maxLevel: -1,     // 이 과제에서 준 가장 높은 단계
      helps: 0,         // 도움을 준 횟수
      supplied: 0,      // 도움 직후 보충한 횟수
      wholeAsks: 0,     // "한 문장으로" 요청 횟수
      modelShows: 0,    // 완성 문장을 보여 준 횟수
      lastHelp: null,   // 직전에 준 도움 {kind, level, slot}
      history: [],      // 학생 응답 원문
      status: 'active'  // active | done | incomplete
    };
  }

  function slotById(task, id) {
    for (var i = 0; i < task.slots.length; i++) if (task.slots[i].id === id) return task.slots[i];
    return null;
  }

  function labels(task, ids) {
    return ids.map(function (id) { var s = slotById(task, id); return s ? s.label : id; });
  }

  function questionFor(judgment, slotId) {
    var qs = (judgment && judgment.questions) || [];
    for (var i = 0; i < qs.length; i++) if (qs[i].slot_id === slotId) return qs[i];
    return null;
  }

  function modelHelp(task, mode) {
    var en = mode === 'ladder'
      ? 'Listen: "' + task.target + '" Can you say it?'
      : 'Here is a good sentence: "' + task.target + '" Now you try.';
    return { kind: 'model', level: mode === 'ladder' ? 4 : null, slot: null, text: en, text_ko: TEXT.modelKo };
  }

  function ladderHelp(task, slot, level, judgment) {
    if (level >= 4) return modelHelp(task, 'ladder');
    var q = questionFor(judgment, slot.id) || {};
    var kind = KIND_BY_LEVEL[level];
    var en = q[kind], ko = q[kind + '_ko'];
    if (!en) { // AI가 질문을 주지 않았을 때의 예비 문장
      en = 'One thing is missing. Can you tell me more?';
      ko = '빠진 것이 있어요: ' + slot.label;
    }
    return { kind: kind, level: level, slot: slot.id, text: en, text_ko: ko || '' };
  }

  // 학생 응답 하나를 처리한다. judgment 는 AI(또는 연습 모드 판정기)의 판정 결과.
  function step(task, prev, judgment) {
    var s = JSON.parse(JSON.stringify(prev));
    var mode = task.mode === 'model' ? 'model' : 'ladder';
    s.turn += 1;

    var all = task.slots.map(function (x) { return x.id; });
    var present = [];
    ((judgment && judgment.slots) || []).forEach(function (x) {
      if (x.present && all.indexOf(x.id) >= 0 && present.indexOf(x.id) < 0) present.push(x.id);
    });
    var missingNow = all.filter(function (id) { return present.indexOf(id) < 0; });
    var newly = present.filter(function (id) { return s.filled.indexOf(id) < 0; });
    s.filled = all.filter(function (id) { return s.filled.indexOf(id) >= 0 || present.indexOf(id) >= 0; });
    var missingCum = all.filter(function (id) { return s.filled.indexOf(id) < 0; });
    var complete = missingNow.length === 0;

    // 직전 도움 뒤에 빠진 정보를 보충했는지
    var supplemented = null, prevHelp = s.lastHelp;
    if (prevHelp) {
      if (prevHelp.kind === 'open') supplemented = newly.length > 0 || complete;
      else if (prevHelp.slot) supplemented = present.indexOf(prevHelp.slot) >= 0;
      else supplemented = complete;
      if (supplemented) s.supplied += 1;
    }

    var help = null;
    if (complete) {
      s.status = 'done';
    } else if (mode === 'model') {
      if (s.modelShows >= 2) s.status = 'incomplete';
      else { help = modelHelp(task, 'model'); s.modelShows += 1; }
    } else if (prevHelp && prevHelp.kind === 'model') {
      s.status = 'incomplete'; // 시범을 보고도 완성하지 못함
    } else if (!prevHelp) {
      help = { kind: 'open', level: 0, slot: null, text: task.open_q || TEXT.open.en, text_ko: task.open_q_ko || TEXT.open.ko };
    } else if (missingCum.length === 0) {
      // 정보는 다 말했지만 한 문장으로 잇지 못한 경우
      s.wholeAsks += 1;
      if (s.wholeAsks > 2) help = modelHelp(task, 'ladder');
      else help = { kind: 'whole', level: null, slot: null, text: TEXT.whole.en, text_ko: TEXT.whole.ko };
    } else {
      var slot = slotById(task, missingCum[0]);
      var level = (s.targetSlot === slot.id) ? Math.min(s.slotLevel + 1, 4) : 1;
      s.targetSlot = slot.id;
      s.slotLevel = level;
      help = ladderHelp(task, slot, level, judgment);
    }

    if (help) {
      s.helps += 1;
      if (help.kind === 'model') s.modelShows = Math.max(s.modelShows, 1);
      if (help.level !== null && help.level > s.maxLevel) s.maxLevel = help.level;
    }
    s.lastHelp = help ? { kind: help.kind, level: help.level, slot: help.slot } : null;

    var index = null;
    if (s.status === 'done' && mode === 'ladder') index = Math.max(s.maxLevel, 0);

    var grammar = (judgment && judgment.grammar_errors) || [];
    var spelling = (judgment && judgment.spelling_errors) || [];
    var corrected = (judgment && judgment.corrected) || '';
    var reply;
    if (s.status === 'done') {
      var polished = (grammar.length || spelling.length) && corrected ? corrected : '';
      var praise = polished ? TEXT.doneFix : TEXT.done;
      reply = { kind: 'done', text: praise.en, text_ko: praise.ko, done: true, status: 'done', polished: polished };
    } else if (s.status === 'incomplete') {
      reply = { kind: 'end', text: 'Good try! The sentence is: "' + task.target + '"', text_ko: TEXT.endKo,
                done: true, status: 'incomplete', polished: '' };
    } else {
      reply = { kind: help.kind, level: help.level, text: help.text, text_ko: help.text_ko, done: false, status: 'active', polished: '' };
    }

    return {
      state: s,
      reply: reply,
      log: {
        turn: s.turn,
        missing: labels(task, missingNow),
        filled: labels(task, s.filled),
        grammar: grammar,
        spelling: spelling,
        corrected: corrected,
        prevLevel: prevHelp ? prevHelp.level : null,
        prevKind: prevHelp ? prevHelp.kind : '',
        supplemented: supplemented,
        helpKind: help ? help.kind : '',
        helpLevel: help ? help.level : null,
        helpSlot: help && help.slot ? labels(task, [help.slot])[0] : '',
        helpText: reply.text,
        status: s.status,
        index: index,
        firstComplete: s.turn === 1 && complete
      },
      view: { // 교사 보기용
        mode: mode,
        slots: task.slots.map(function (x) {
          return { label: x.label, now: present.indexOf(x.id) >= 0, ever: s.filled.indexOf(x.id) >= 0 };
        }),
        level: help ? help.level : null,
        maxLevel: s.maxLevel,
        grammar: grammar,
        spelling: spelling,
        index: index,
        status: s.status
      }
    };
  }

  return { initState: initState, step: step, LEVEL_NAMES: LEVEL_NAMES, TEXT: TEXT };
})();

if (typeof module !== 'undefined') module.exports = QL;
