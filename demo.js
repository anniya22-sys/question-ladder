// 연습 모드: AI 없이 낱말 찾기로 판정한다. 화면과 사다리 규칙을 시험하는 용도이며 문법은 보지 않는다.
var Demo = (function () {
  function slot(id, label, answer, words, focus, focusKo, choice, choiceKo, frame) {
    return { id: id, label: label, answer: answer, words: words,
      q: { slot_id: id, focus: focus, focus_ko: focusKo, choice: choice, choice_ko: choiceKo,
           frame: 'Try this: ' + frame, frame_ko: '이렇게 해 보세요: ' + frame } };
  }

  var TASKS = [
    { id: 'T1', title: '마당의 개', image: 'dog-yard', target: 'The dog is eating food.', mode: 'ladder', slots: [
      slot('s1', '누가', 'the dog', ['dog', 'puppy'], 'Who is eating?', '누가 먹고 있나요?', 'Is the dog eating, or is the cat eating?', '개가 먹고 있나요, 고양이가 먹고 있나요?', 'The __ is eating __.'),
      slot('s2', '무엇을 하는지', 'is eating', ['eat', 'eating', 'eats'], 'What is the dog doing?', '개가 무엇을 하고 있나요?', 'Is the dog eating or sleeping?', '개가 먹고 있나요, 자고 있나요?', 'The dog is __ food.'),
      slot('s3', '무엇을', 'food', ['food', 'meal', 'lunch', 'dinner'], 'What is the dog eating?', '개가 무엇을 먹고 있나요?', 'Is the dog eating food or a ball?', '개가 먹이를 먹고 있나요, 공을 먹고 있나요?', 'The dog is eating __.')
    ] },
    { id: 'T2', title: '공원의 축구', image: 'soccer-park', target: 'The boy is playing soccer in the park.', mode: 'ladder', slots: [
      slot('s1', '누가', 'the boy', ['boy', 'he'], 'Who is playing soccer?', '누가 축구를 하고 있나요?', 'Is the boy playing, or is the girl playing?', '남자아이가 하고 있나요, 여자아이가 하고 있나요?', 'The __ is playing soccer in the park.'),
      slot('s2', '무엇을 하는지', 'is playing soccer', ['soccer', 'football'], 'What is the boy doing?', '남자아이가 무엇을 하고 있나요?', 'Is the boy playing soccer or baseball?', '축구를 하고 있나요, 야구를 하고 있나요?', 'The boy is playing __ in the park.'),
      slot('s3', '어디서', 'in the park', ['park'], 'Where is the boy playing soccer?', '남자아이가 어디에서 축구를 하고 있나요?', 'Is he in the park or at school?', '공원에 있나요, 학교에 있나요?', 'The boy is playing soccer in the __.')
    ] },
    { id: 'T3', title: '도서관의 책', image: 'reading-library', target: 'The girl is reading a book in the library.', mode: 'model', slots: [
      slot('s1', '누가', 'the girl', ['girl', 'she'], '', '', '', '', ''),
      slot('s2', '무엇을 하는지', 'is reading a book', ['read', 'reading', 'reads'], '', '', '', '', ''),
      slot('s3', '어디서', 'in the library', ['library'], '', '', '', '', '')
    ] },
    { id: 'T4', title: '부엌의 요리', image: 'cooking-kitchen', target: 'The man is cooking in the kitchen.', mode: 'model', slots: [
      slot('s1', '누가', 'the man', ['man', 'dad', 'father', 'he'], '', '', '', '', ''),
      slot('s2', '무엇을 하는지', 'is cooking', ['cook', 'cooking', 'cooks'], '', '', '', '', ''),
      slot('s3', '어디서', 'in the kitchen', ['kitchen'], '', '', '', '', '')
    ] },
    { id: 'T5', title: '소파의 고양이', image: 'cat-sofa', target: 'The cat is sleeping on the sofa.', mode: 'ladder', slots: [
      slot('s1', '누가', 'the cat', ['cat', 'kitty'], 'Who is sleeping?', '누가 자고 있나요?', 'Is the cat sleeping, or is the dog sleeping?', '고양이가 자고 있나요, 개가 자고 있나요?', 'The __ is sleeping on the sofa.'),
      slot('s2', '무엇을 하는지', 'is sleeping', ['sleep', 'sleeping', 'sleeps'], 'What is the cat doing?', '고양이가 무엇을 하고 있나요?', 'Is the cat sleeping or eating?', '고양이가 자고 있나요, 먹고 있나요?', 'The cat is __ on the sofa.'),
      slot('s3', '어디서', 'on the sofa', ['sofa', 'couch'], 'Where is the cat sleeping?', '고양이가 어디에서 자고 있나요?', 'Is the cat on the sofa or on the bed?', '소파 위에 있나요, 침대 위에 있나요?', 'The cat is sleeping on the __.')
    ] }
  ];

  // B로 시작하는 번호는 방식을 반대로 쓴다(교차 적용 시험용).
  function taskFor(student, id) {
    var t = TASKS.filter(function (x) { return x.id === id; })[0];
    if (!t) return null;
    var copy = JSON.parse(JSON.stringify(t));
    if (student.charAt(0) === 'B') copy.mode = t.mode === 'ladder' ? 'model' : 'ladder';
    return copy;
  }

  function judge(task, text) {
    var words = text.toLowerCase().replace(/[^a-z\s']/g, ' ').split(/\s+/);
    var slots = task.slots.map(function (s) {
      return { id: s.id, present: s.words.some(function (w) { return words.indexOf(w) >= 0; }) };
    });
    return {
      slots: slots, grammar_errors: [], corrected: '',
      questions: task.slots.filter(function (s, i) { return !slots[i].present && s.q.focus; }).map(function (s) { return s.q; })
    };
  }

  function handle(body) {
    var student = String(body.student || '').toUpperCase();
    if (body.action === 'tasks') {
      return { ok: true, tasks: TASKS.map(function (t) {
        return { id: t.id, title: t.title, image: t.image, slots: t.slots.map(function (s) { return s.label; }) };
      }) };
    }
    var task = taskFor(student, body.taskId);
    if (!task) return { ok: false, message: '과제를 찾을 수 없습니다.' };
    var state = body.state || QL.initState();
    var r = QL.step(task, state, judge(task, body.text));
    r.state.history = (state.history || []).concat([body.text]);
    return { ok: true, reply: r.reply, state: r.state, view: r.view };
  }

  return {
    handle: function (body) {
      return new Promise(function (resolve) { setTimeout(function () { resolve(handle(body)); }, 500); });
    },
    _tasks: TASKS, _judge: judge, _taskFor: taskFor
  };
})();

if (typeof module !== 'undefined') module.exports = Demo;
