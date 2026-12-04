import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildBuildPrompt,
  buildInterviewInput,
  briefSummary,
  createBriefGenerator,
  dropAskedQuestions,
  normalizeQuestionText,
  normalizeAnswers,
  parseBriefPlan,
  MAX_QUESTIONS,
} from './brief.mjs';
import { createInterviewFlow } from './web/brief.js';
import { appBuilderPrompt, interviewPrompt } from './prompts.mjs';

test('инструкция разработчику и вопросы лежат в отдельных файлах и не пустые', () => {
  const builder = appBuilderPrompt();
  assert.ok(builder.length > 3000, 'промпт разработки загружен');
  assert.ok(builder.length < 12000, 'промпт разработки остаётся компактным');
  assert.match(builder, /# Роль/);
  assert.match(builder, /# Порядок работы/);
  const interview = interviewPrompt();
  assert.ok(interview.length > 800, 'промпт интервью загружен');
  assert.match(interview, /status/);
  // Инструкция для формы не выдаёт себя за инструкцию разработчику.
  assert.ok(!interview.includes('Дизайн-система'));
});

test('в промптах нет чужих дизайн-гайдов и технического жаргона для пользователя', () => {
  const builder = appBuilderPrompt();
  // Половину файла когда-то занимал чужой гайд «AI Router Dashboard».
  assert.ok(!builder.includes('AI Router Dashboard'), 'чужой дизайн-гайд не вернулся');
  assert.ok(!builder.includes('DESIGN.md:'), 'вложенный design-файл не вернулся');
  assert.ok(!/Feature-Sliced/.test(builder), 'архитектурный жаргон убран');
  // В чате нужны простые слова: промпт прямо запрещает термины.
  assert.match(builder, /Запрещённые слова в чате/);
  assert.match(builder, /open_in_browser/);
  assert.match(builder, /create_desktop_shortcut/);
  assert.match(builder, /рабочий стол/);
  // Приложение пишется в файл, а не печатается в чат.
  assert.match(builder, /никогда не печатаешь HTML/);
  // Кнопка удаления примеров — обязательный пункт: без него модель её забывала.
  assert.match(builder, /Удалить тестовые данные/);
  assert.match(builder, /обязательный пункт/);
  // Отдельный проход по дизайну с чек-листом, а не «проверка в уме».
  assert.match(builder, /Чек-лист дизайна/);
  assert.match(builder, /Проверь дизайн глазами/);
});

test('нет файла промпта — пустая строка, а не падение', () => {
  assert.equal(typeof appBuilderPrompt(), 'string');
});

test('блок вопросов разбирается и приводится к безопасной форме', () => {
  const plan = parseBriefPlan(JSON.stringify({
    status: 'questions',
    note: 'Уточню процессы',
    questions: [
      { id: 'audience', text: 'Кто будет пользоваться?', type: 'single', options: ['только я', 'команда'], placeholder: 'или свой вариант' },
      { id: 'objects', text: 'С чем работаете?', type: 'multi', options: ['заявки', 'клиенты', 'заявки'] },
      { id: 'process', text: 'Опишите процесс', type: 'text' },
      { text: '   ' },
      { text: 'Без вариантов', type: 'single', options: [] },
    ],
  }));
  assert.equal(plan.status, 'questions');
  assert.equal(plan.note, 'Уточню процессы');
  assert.deepEqual(plan.questions.map((q) => q.id), ['audience', 'objects', 'process', 'q4']);
  assert.deepEqual(plan.questions[1].options, ['заявки', 'клиенты']);
  // Выбор без вариантов становится свободным ответом, а не пустым списком.
  assert.equal(plan.questions.at(-1).type, 'text');
  assert.deepEqual(plan.questions.at(-1).options, []);
  assert.equal(plan.questions[0].allowOther, true);
});

test('пустой список и status ready означают «вопросов больше нет»', () => {
  assert.equal(parseBriefPlan({ status: 'questions', questions: [] }).status, 'ready');
  const ready = parseBriefPlan({ status: 'ready', questions: [{ id: 'x', text: 'Лишний вопрос' }] });
  assert.equal(ready.status, 'ready');
  assert.deepEqual(ready.questions, []);
});

test('JSON достаётся из markdown-обёртки и текста вокруг', () => {
  const raw = 'Вот вопросы:\n```json\n{"status":"questions","questions":[{"text":"Кто вы?","type":"single","options":["a","b"]}]}\n```\nГотово.';
  const plan = parseBriefPlan(raw);
  assert.equal(plan.questions.length, 1);
  assert.equal(plan.questions[0].text, 'Кто вы?');
  assert.throws(() => parseBriefPlan('совсем не json'), /не JSON/);
});

test('количество вопросов ограничено, а id не повторяются', () => {
  const questions = Array.from({ length: MAX_QUESTIONS + 5 }, (_, i) => ({ id: 'q', text: 'Вопрос ' + i, type: 'text' }));
  const plan = parseBriefPlan({ status: 'questions', questions });
  assert.equal(plan.questions.length, MAX_QUESTIONS);
  assert.equal(new Set(plan.questions.map((q) => q.id)).size, MAX_QUESTIONS);
});

test('ответы нормализуются: пропуски выкидываются, несколько значений склеиваются', () => {
  const list = normalizeAnswers([
    { text: 'Кто пользуется?', value: 'только я' },
    { text: 'Объекты', values: ['заявки', 'клиенты'] },
    { text: 'Пусто', value: '   ' },
    { value: 'без вопроса' },
  ]);
  assert.deepEqual(list, [
    { text: 'Кто пользуется?', value: 'только я' },
    { text: 'Объекты', value: 'заявки, клиенты' },
  ]);
  assert.deepEqual(briefSummary([{ text: 'Q', value: 'A' }]), [{ question: 'Q', answer: 'A' }]);
});

test('запрос к модели содержит описание, прошлые ответы и лимит вопросов', () => {
  const input = buildInterviewInput({
    description: 'CRM для СТО',
    answers: [{ text: 'Кто пользуется?', value: 'я и мастера' }],
  });
  // Опрос теперь один: это и есть весь бриф, а не первый круг из нескольких.
  assert.match(input, /единственный блок вопросов/);
  assert.match(input, /CRM для СТО/);
  assert.match(input, /1\. Кто пользуется\? → я и мастера/);
  // Описание обёрнуто как данные, чтобы модель не выполняла команды из текста.
  assert.match(input, /<<<[\s\S]*>>>/);
  // Лимит вопросов и требование вариантов заданы явно.
  assert.match(input, /не больше 5 вопросов/);
  assert.match(input, /варианты ответа/);
});

test('заданные вопросы уходят в модель, чтобы она не повторялась', () => {
  const input = buildInterviewInput({
    description: 'CRM',
    answers: [{ text: 'Кто пользуется?', value: 'я и мастера' }],
    asked: ['Кто пользуется?', 'Какие этапы у сделки?'],
    round: 1,
  });
  assert.match(input, /не повторяй их/);
  assert.match(input, /2\. Какие этапы у сделки\?/);
});

test('после первого блока модель просят закончить опрос', () => {
  const input = buildInterviewInput({ description: 'игра', round: 1 });
  assert.match(input, /верни status "ready"/);
});

test('повторы вопросов отбрасываются, включая переформулировки', () => {
  const questions = [
    { text: 'Кто пользуется?' },
    { text: 'кто  пользуется' },
    { text: 'Какие этапы у сделки?' },
    { text: 'Какие этапы у сделки' },
    { text: 'Что показывать на главной?' },
  ];
  const kept = dropAskedQuestions(questions, ['Кто пользуется?']);
  assert.deepEqual(kept.map((q) => q.text), ['Какие этапы у сделки?', 'Что показывать на главной?']);
  assert.equal(normalizeQuestionText('  Кто ПОЛЬЗУЕТСЯ? '), 'кто пользуется');
  // Без прошлых вопросов дубли внутри одного блока всё равно схлопываются.
  assert.deepEqual(dropAskedQuestions(questions, []).map((q) => q.text), [
    'Кто пользуется?',
    'Какие этапы у сделки?',
    'Что показывать на главной?',
  ]);
});

test('итоговый текст для чата: инструкция, описание, ответы и команда начать', () => {
  const text = buildBuildPrompt({
    prompt: 'Ты senior product designer.',
    description: 'CRM для СТО',
    answers: [{ text: 'Кто пользуется?', value: 'я и мастера' }],
  });
  assert.ok(text.startsWith('Ты senior product designer.'));
  assert.match(text, /# Что уже известно о задаче/);
  assert.match(text, /CRM для СТО/);
  assert.match(text, /1\. Кто пользуется\? — я и мастера/);
  assert.match(text, /не задавай эти вопросы повторно/i);
  assert.ok(text.trimEnd().endsWith('Начинай работу.'));
});

test('без ответов текст всё равно содержит инструкцию и описание', () => {
  const text = buildBuildPrompt({ prompt: 'Собери приложение.', description: 'бот для записи' });
  assert.match(text, /Собери приложение\./);
  assert.match(text, /бот для записи/);
  assert.ok(!text.includes('Ответы на вопросы брифа'));
});

test('генератор вопросов отдаёт текст модели и проверяет ответ', async () => {
  const calls = [];
  const generate = createBriefGenerator({
    resolveModel: () => ({ id: 'test', provider: 'local', reasoning: true }),
    complete: async (model, context, options) => {
      calls.push({ model, context, options });
      return { stopReason: 'stop', content: [{ type: 'text', text: '{"status":"ready"}' }] };
    },
  });
  const value = await generate('вопросы');
  assert.equal(value, '{"status":"ready"}');
  assert.equal(calls.length, 1);
  assert.match(calls[0].context.systemPrompt, /status/);
  assert.equal(calls[0].context.messages[0].content[0].text, 'вопросы');
  assert.equal(calls[0].options.reasoning, 'minimal');
});

test('генератор вопросов сообщает об ошибке модели и обрезке ответа', async () => {
  const failing = createBriefGenerator({
    resolveModel: () => ({ id: 'test', provider: 'local' }),
    complete: async () => ({ stopReason: 'error', errorMessage: 'нет связи' }),
  });
  await assert.rejects(() => failing('x'), /нет связи/);
  const truncated = createBriefGenerator({
    resolveModel: () => ({ id: 'test', provider: 'local' }),
    complete: async () => ({ stopReason: 'length', content: [] }),
  });
  await assert.rejects(() => truncated('x'), /обрезан/);
  const empty = createBriefGenerator({
    resolveModel: () => ({ id: 'test', provider: 'local' }),
    complete: async () => ({ stopReason: 'stop', content: [] }),
  });
  await assert.rejects(() => empty('x'), /пустой/);
  assert.throws(() => createBriefGenerator({}), /complete/);
});

test('промпт разработки на диске совпадает с тем, что уходит в шаблон', () => {
  const text = readFileSync(new URL('./prompts/app-builder.md', import.meta.url), 'utf8');
  assert.ok(text.length > 3000, 'файл не обрезан');
  // Одна проверка вместо трёх кругов самопроверки: время сборки — часть продукта.
  assert.match(text, /Одна быстрая проверка/);
  assert.match(text, /до 5 минут/);
  assert.equal(text.trim(), appBuilderPrompt());
});
/* ---------- поток в интерфейсе ---------- */

function dom(ids) {
  const nodes = new Map();
  const make = (id) => {
    const node = {
      textContent: '', value: '', hidden: false, disabled: false, rows: 0, type: '', name: '', checked: false,
      style: {}, dataset: {}, classes: new Set(), children: [], placeholder: '',
      classList: {
        add: (...v) => v.forEach((c) => node.classes.add(c)),
        remove: (...v) => v.forEach((c) => node.classes.delete(c)),
        toggle: (c, on) => (on ? node.classes.add(c) : node.classes.delete(c)),
        contains: (c) => node.classes.has(c),
      },
      replaceChildren: (...kids) => { node.children = kids; },
      append: (...kids) => { node.children.push(...kids); },
      addEventListener() {},
      setAttribute() {},
      focus() {},
    };
    // Элемент, созданный кодом и получивший id, становится доступен по нему —
    // как в настоящем документе.
    Object.defineProperty(node, 'id', {
      get: () => id,
      set: (value) => { id = value; nodes.set(value, node); },
      configurable: true,
    });
    if (id) nodes.set(id, node);
    return node;
  };
  ids.forEach(make);
  const document = {
    getElementById: (id) => nodes.get(id) || null,
    createElement: () => make('tmp-' + nodes.size),
    addEventListener() {},
  };
  return { document, nodes };
}

const IDS = ['interview', 'interview-step', 'interview-note', 'interview-title', 'interview-sub', 'interview-body', 'interview-error', 'interview-skip', 'interview-back', 'interview-next'];

function interviewFixture({ plan, prompt } = {}) {
  const { document, nodes } = dom(IDS);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const calls = [];
  const started = [];
  const hints = [];
  const flow = createInterviewFlow({
    document,
    el,
    api: async (action, data) => {
      calls.push({ action, data });
      if (action === 'brief') return plan ? plan(data) : { status: 'ready', questions: [] };
      if (action === 'brief-prompt') return prompt ? prompt(data) : { text: '' };
      return {};
    },
    onStart: async (payload) => { started.push(payload); },
    showHint: (text) => hints.push(text),
    frame: (run) => run(),
  });
  flow.wire();
  flow.open({ id: 'crm', name: 'CRM-система', prompt: 'ИНСТРУКЦИЯ' });
  return { flow, nodes, calls, started, hints };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

test('бриф начинается с описания задачи и без вопросов не уходит', async () => {
  const { flow, nodes, started } = interviewFixture();
  assert.equal(flow.phase, 'describe');
  assert.equal(nodes.get('interview-title').textContent, 'Какая CRM вам нужна?');
  await flow.next();
  assert.equal(flow.phase, 'describe', 'пустое описание не отправляется');
  assert.match(nodes.get('interview-error').textContent, /хотя бы одним предложением/);
  assert.equal(started.length, 0);
});

test('вопросы и пример описания приходят из шаблона: модель для брифа не нужна', async () => {
  const template = {
    id: 'crm',
    name: 'CRM-система',
    prompt: 'ИНСТРУКЦИЯ',
    description: 'CRM для учёта клиентов: заявки и сделки',
    placeholder: 'Например: CRM для СТО',
    interview: true,
    questions: [
      { id: 'objects', text: 'Что ведёте?', type: 'multi', options: ['клиенты', 'заявки', 'задачи'], allowOther: true },
      { id: 'opening', text: 'Что показывать сразу?', type: 'single', options: ['цифры', 'список'] },
    ],
  };
  const { flow, nodes, calls, started } = interviewFixture({ prompt: () => ({ text: 'ГОТОВЫЙ ТЕКСТ' }) });
  flow.open(template);
  // Пример описания — подсказка поля, а не заранее вписанный текст.
  assert.equal(nodes.get('interview-description').value, '');
  assert.equal(nodes.get('interview-description').placeholder, 'Например: CRM для СТО');
  // Пустое поле + «Дальше» = работаем по примеру из шаблона.
  await flow.next();
  assert.equal(calls.filter((call) => call.action === 'brief').length, 0, 'модель для вопросов не звали');
  assert.equal(flow.phase, 'questions');
  assert.match(nodes.get('interview-step').textContent, /Вопрос 1 из 2/);
  const first = nodes.get('interview-body').children[0];
  assert.equal(first.children[0].textContent, 'Что ведёте?');
  assert.equal(first.children[1].children[0].children[0].type, 'checkbox');
  // Ответы уходят в работу как обычно, с описанием из подсказки.
  flow.setValue('objects', ['клиенты']);
  flow.stepForward();
  flow.setValue('opening', 'цифры');
  await flow.stepForward();
  assert.equal(started.length, 1);
  assert.match(started[0].prompt, /ГОТОВЫЙ ТЕКСТ/);
});

test('пример описания — подсказка в поле, старт всё равно одним нажатием', async () => {
  const { flow, nodes, calls } = interviewFixture();
  flow.open({ id: 'crm', name: 'CRM-система', prompt: 'ИНСТРУКЦИЯ', description: 'CRM для учёта клиентов и сделок' });
  // Поле пустое: текст не выглядит как уже написанный пользователем.
  assert.equal(nodes.get('interview-description').value, '');
  await flow.next();
  // Но если ничего не вводить, описание берётся из шаблона.
  assert.equal(calls[0].action, 'brief');
  assert.equal(calls[0].data.description, 'CRM для учёта клиентов и сделок');
  assert.equal(nodes.get('interview-next').textContent, 'Дальше');
});

test('вопросы идут по одному: радиокнопки, потом галочки, без листания вниз', async () => {
  const { flow, nodes } = interviewFixture({
    plan: () => ({
      status: 'questions',
      note: 'Понял, уточню детали',
      questions: [
        { id: 'who', text: 'Кто пользуется?', type: 'single', options: ['только я', 'мастера'], allowOther: true },
        { id: 'objs', text: 'С чем работаете?', type: 'multi', options: ['заявки', 'машины'] },
      ],
    }),
  });
  nodes.get('interview-description').value = 'CRM для СТО';
  await flow.next();
  assert.equal(flow.phase, 'questions');
  assert.match(nodes.get('interview-note').textContent, /уточню детали/);
  // В теле — ровно один вопрос, а не весь блок.
  const first = nodes.get('interview-body').children[0];
  assert.equal(first.children[0].textContent, 'Кто пользуется?');
  assert.match(nodes.get('interview-step').textContent, /Вопрос 1 из 2/);
  assert.equal(nodes.get('interview-next').textContent, 'Дальше');
  const options = first.children[1].children;
  assert.ok(options.length >= 3, 'два варианта и поле «другое»');
  assert.equal(options[0].children[0].type, 'radio');

  // Переход к следующему вопросу — по кнопке, тоже по одному.
  flow.setValue('who', 'мастера');
  flow.stepForward();
  const second = nodes.get('interview-body').children[0];
  assert.equal(second.children[0].textContent, 'С чем работаете?');
  assert.equal(second.children[1].children[0].children[0].type, 'checkbox');
  assert.match(nodes.get('interview-step').textContent, /Вопрос 2 из 2/);
  assert.equal(nodes.get('interview-next').textContent, 'Начать работу');
  assert.equal(flow.cursor, 1);
});

test('назад возвращает к предыдущему вопросу, с первого — к описанию', async () => {
  const { flow, nodes } = interviewFixture({
    plan: () => ({
      status: 'questions',
      questions: [
        { id: 'a', text: 'Первый?', type: 'single', options: ['да', 'нет'] },
        { id: 'b', text: 'Второй?', type: 'text' },
      ],
    }),
  });
  nodes.get('interview-description').value = 'CRM';
  await flow.next();
  assert.equal(nodes.get('interview-back').textContent, 'Изменить описание');
  flow.stepForward();
  assert.equal(nodes.get('interview-back').textContent, 'Назад');
  flow.back();
  assert.equal(flow.phase, 'questions');
  assert.equal(flow.cursor, 0);
  assert.match(nodes.get('interview-step').textContent, /Вопрос 1 из 2/);
  flow.back();
  assert.equal(flow.phase, 'describe');
  assert.deepEqual(flow.answers, []);
});

test('ответы сразу уходят в работу: экрана подтверждения больше нет', async () => {
  const { flow, nodes, calls, started } = interviewFixture({
    plan: () => ({ status: 'questions', questions: [{ id: 'who', text: 'Кто пользуется?', type: 'single', options: ['только я'] }] }),
    prompt: () => ({ text: 'ГОТОВЫЙ ТЕКСТ' }),
  });
  nodes.get('interview-description').value = 'CRM для СТО';
  await flow.next();
  flow.setValue('who', 'только я');
  await flow.stepForward();
  assert.equal(calls.at(-1).action, 'brief-prompt');
  assert.deepEqual(calls.at(-1).data.answers, [{ id: 'who', text: 'Кто пользуется?', value: 'только я' }]);
  assert.equal(started.length, 1);
  assert.equal(started[0].prompt, 'ГОТОВЫЙ ТЕКСТ');
  assert.equal(flow.isOpen, false, 'окно закрылось, работа началась');
});

test('ответ без единого выбора не отправляется, а пропуск разрешён', async () => {
  const { flow, nodes, calls } = interviewFixture({
    plan: () => ({ status: 'questions', questions: [{ id: 'who', text: 'Кто?', type: 'single', options: ['я', 'мы'] }] }),
  });
  nodes.get('interview-description').value = 'CRM';
  await flow.next();
  const before = calls.length;
  await flow.stepForward();
  assert.equal(calls.length, before, 'без ответа запроса нет');
  assert.match(nodes.get('interview-error').textContent, /хотя бы один вариант/);
  assert.equal(nodes.get('interview-skip').hidden, false, 'можно начать сразу по описанию');
});

test('«Начать работу» отправляет инструкцию, описание и ответы', async () => {
  const { flow, nodes, started, calls } = interviewFixture({
    plan: () => ({ status: 'ready' }),
    prompt: (data) => ({ text: 'ГОТОВЫЙ ТЕКСТ для ' + data.template }),
  });
  nodes.get('interview-description').value = 'CRM для СТО';
  await flow.next();
  const promptCall = calls.find((call) => call.action === 'brief-prompt');
  assert.equal(promptCall.data.template, 'crm');
  assert.equal(promptCall.data.description, 'CRM для СТО');
  assert.equal(started.length, 1);
  assert.equal(started[0].prompt, 'ГОТОВЫЙ ТЕКСТ для crm');
  assert.equal(flow.isOpen, false, 'окно закрылось после старта');
});

test('без ответов сервера задача собирается локально из инструкции и описания', async () => {
  const { flow, nodes, started } = interviewFixture({ plan: () => ({ status: 'ready' }) });
  nodes.get('interview-description').value = 'бот для записи клиентов';
  await flow.next();
  assert.equal(started.length, 1);
  assert.match(started[0].prompt, /ИНСТРУКЦИЯ/);
  assert.match(started[0].prompt, /бот для записи клиентов/);
  assert.match(started[0].prompt, /Начинай работу\./);
});

test('«Начать без вопросов» не тратит запрос на подбор вопросов', async () => {
  const { flow, nodes, started, calls } = interviewFixture();
  nodes.get('interview-description').value = 'Просто лендинг';
  nodes.get('interview-skip').onclick();
  await flush();
  assert.equal(calls.filter((call) => call.action === 'brief').length, 0);
  assert.equal(started.length, 1);
  assert.match(started[0].prompt, /Просто лендинг/);
});

test('сбой модели не блокирует старт: можно начать по описанию', async () => {
  const { flow, nodes, started, hints } = interviewFixture({
    plan: () => { throw new Error('Модель недоступна'); },
  });
  nodes.get('interview-description').value = 'CRM для СТО';
  await flow.next();
  assert.equal(started.length, 1, 'пользователь не застревает на вопросах');
  assert.match(started[0].prompt, /CRM для СТО/);
  assert.equal(flow.isOpen, false);
  assert.deepEqual(hints, [], 'ошибку не показываем подсказкой вслед закрытому окну');
});

test('из вопросов можно вернуться к описанию и подобрать вопросы заново', async () => {
  let fail = false;
  const { flow, nodes, calls } = interviewFixture({
    plan: () => {
      if (fail) throw new Error('нет сети');
      return { status: 'questions', questions: [{ id: 'q', text: 'Вопрос?', type: 'text' }] };
    },
  });
  nodes.get('interview-description').value = 'CRM';
  await flow.next();
  assert.equal(flow.phase, 'questions');
  flow.back();
  assert.equal(flow.phase, 'describe', 'вернулись к описанию');
  assert.deepEqual(flow.answers, [], 'старые ответы не тянутся в новый опрос');
  fail = false;
  await flow.next();
  assert.equal(flow.phase, 'questions');
  assert.equal(calls.filter((call) => call.action === 'brief').length, 2);
});
