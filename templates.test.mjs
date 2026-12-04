import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { templates, publicTemplates, sortTemplates, loadTemplates, findTemplate, normalizeRemoteTemplates, routerEndpoint, templatesSource, templatesSupported } from './templates.mjs';
import { questionsLabel, plural, splitTemplates, buildBriefPrompt, createTemplateFlow } from './web/templates.js';

test('встроенный набор: один шаблон-интервью с компактной инструкцией', () => {
  assert.equal(templates.length, 1, 'пока единственный шаблон');
  const [item] = templates;
  assert.equal(item.id, 'crm');
  assert.equal(item.interview, true, 'вопросы подбирает модель');
  assert.deepEqual(item.questions, [], 'готовых вопросов нет — их генерирует модель');
  assert.ok(item.name.trim().length > 2);
  assert.ok(item.lead.trim().length > 10);
  assert.ok(item.hint.trim().length > 3);
  // Инструкция — это реальный файл, но короткий: длинный промпт дороже и медленнее.
  assert.ok(item.prompt.length > 3000, 'инструкция не обрезана');
  assert.ok(item.prompt.length < 12000, 'инструкция остаётся компактной');
  assert.match(item.prompt, /# Роль/);
  assert.match(item.prompt, /# Порядок работы/);
  // Готовое приложение открывается само, а не остаётся текстом в чате.
  assert.match(item.prompt, /open_in_browser/);
  assert.match(item.prompt, /create_desktop_shortcut/);
  // Итоговая команда добавляется уже при сборке задачи (buildBuildPrompt).
  assert.match(item.description, /CRM/i);
});

test('каждый непустой набор вопросов остаётся валидным', () => {
  const ids = new Set();
  for (const item of templates) {
    assert.match(item.id, /^[a-z0-9-]+$/, item.id);
    assert.ok(!ids.has(item.id), `повтор id: ${item.id}`);
    ids.add(item.id);
    if (item.interview) continue;
    assert.ok(item.questions.length >= 2, item.id);
    const questionIds = item.questions.map(q => q.id);
    assert.equal(new Set(questionIds).size, questionIds.length, `повтор вопроса в ${item.id}`);
  }
});

test('список шаблонов: популярные первыми, помеченный шаблон — интервью', () => {
  const list = publicTemplates();
  assert.deepEqual(list.map(t => t.id), ['crm']);
  assert.equal(list[0].popular, true);
  assert.equal(list[0].interview, true);
  // перемешанный вход даёт тот же порядок
  assert.deepEqual(publicTemplates([...templates].reverse()).map(t => t.id), list.map(t => t.id));
});

test('сортировка не мутирует исходный массив и уважает localeCompare при равном order', () => {
  const input = [
    { id: 'b', name: 'Бета', group: 'more', order: 10 },
    { id: 'a', name: 'Альфа', group: 'more', order: 10 },
    { id: 'p', name: 'Популярный', group: 'popular', order: 99 },
  ];
  const copy = input.map(item => ({ ...item }));
  const sorted = sortTemplates(input);
  assert.deepEqual(input, copy);
  assert.deepEqual(sorted.map(t => t.id), ['p', 'a', 'b']);
});

test('публичная форма отдаёт инструкцию, флаг интервью и пустой список вопросов', () => {
  const [first] = publicTemplates();
  assert.equal(first.order, undefined);
  assert.equal(first.group, undefined);
  assert.equal(first.interview, true);
  assert.equal(typeof first.prompt, 'string');
  assert.deepEqual(first.questions, []);
});

test('loadTemplates имитирует сеть и отдаёт тот же порядок', async () => {
  const started = Date.now();
  const list = await loadTemplates({ delayMs: 30 });
  assert.ok(Date.now() - started >= 25);
  assert.deepEqual(list.map(t => t.id), publicTemplates().map(t => t.id));
});

test('findTemplate находит шаблон и не падает на неизвестном id', () => {
  assert.equal(findTemplate('crm').name, 'CRM-система');
  // Старые id из прежних версий больше не существуют.
  assert.equal(findTemplate('shop'), null);
  assert.equal(findTemplate('nope'), null);
  assert.equal(findTemplate(undefined), null);
});

test('склонение работает для 0, 11 и 21', () => {
  assert.equal(plural(0, 'чат', 'чата', 'чатов'), '0 чатов');
  assert.equal(plural(1, 'чат', 'чата', 'чатов'), '1 чат');
  assert.equal(plural(3, 'чат', 'чата', 'чатов'), '3 чата');
  assert.equal(plural(11, 'чат', 'чата', 'чатов'), '11 чатов');
  assert.equal(plural(21, 'чат', 'чата', 'чатов'), '21 чат');
  assert.equal(plural(112, 'чат', 'чата', 'чатов'), '112 чатов');
});

test('подпись количества вопросов склоняется', () => {
  assert.equal(questionsLabel(1), '1 вопрос');
  assert.equal(questionsLabel(2), '2 вопроса');
  assert.equal(questionsLabel(4), '4 вопроса');
  assert.equal(questionsLabel(5), '5 вопросов');
  assert.equal(questionsLabel(11), '11 вопросов');
  assert.equal(questionsLabel(0), 'без вопросов');
});

test('ряд делится на видимые и скрытые шаблоны', () => {
  const many = [1, 2, 3, 4, 5, 6].map((n) => ({ id: 't' + n }));
  const { visible, rest, total } = splitTemplates(many, 4);
  assert.equal(visible.length, 4);
  assert.equal(rest.length, 2);
  assert.equal(total, 6);
  assert.deepEqual(splitTemplates([], 4), { visible: [], rest: [], total: 0 });
  assert.deepEqual(splitTemplates(undefined, 4), { visible: [], rest: [], total: 0 });
});

test('бриф задаёт вопросы по порядку и собирает только заполненные ответы', () => {
  const template = {
    id: 'test', name: 'Тест', prompt: 'Собери приложение.',
    questions: [
      { id: 'who', text: 'Кто пользуется?', short: 'Кто', placeholder: '' },
      { id: 'what', text: 'Что делаем?', short: 'Что', placeholder: '' },
    ],
  };
  const text = buildBriefPrompt(template, ['Автомеханик', '']);
  assert.ok(text.startsWith(template.prompt));
  assert.ok(text.includes('Ответы на вопросы:'));
  assert.ok(text.includes('— Кто пользуется?: Автомеханик'));
  assert.ok(!text.includes('Что делаем?'));
  assert.equal(buildBriefPrompt(template, []), template.prompt);
});

/* ---------- поток в интерфейсе ---------- */

function dom(list) {
  const nodes = new Map();
  const make = (id) => {
    const node = {
      id,
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      style: { width: '', height: '' },
      dataset: {},
      classes: new Set(),
      children: [],
      placeholder: '',
      classList: {
        add: (...v) => v.forEach(c => node.classes.add(c)),
        remove: (...v) => v.forEach(c => node.classes.delete(c)),
        toggle: (c, on) => (on ? node.classes.add(c) : node.classes.delete(c)),
        contains: c => node.classes.has(c),
      },
      replaceChildren: (...kids) => { node.children = kids; },
      append: (...kids) => { node.children.push(...kids); },
      addEventListener() {},
      setAttribute() {},
      focus() {},
      scrollHeight: 64,
      getBoundingClientRect: () => ({ width: 100, height: 100 }),
    };
    nodes.set(id, node);
    return node;
  };
  for (const id of list) make(id);
  const document = {
    getElementById: id => nodes.get(id) || null,
    createElement: () => make(`tmp-${nodes.size}`),
    createElementNS: () => make(`svg-${nodes.size}`),
    addEventListener() {},
  };
  return { document, nodes };
}

function flowFixture({ api } = {}) {
  const ids = [
    'onboarding-templates', 'template-card', 'tpl-card-name', 'tpl-card-lead', 'tpl-card-count', 'tpl-card-label',
    'tpl-card-preview', 'tpl-card-questions', 'tpl-card-start', 'tpl-card-back',
    'brief', 'brief-title', 'brief-step', 'brief-question', 'brief-progress-bar',
    'brief-answer', 'brief-error', 'brief-back', 'brief-next',
  ];
  const { document, nodes } = dom(ids);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const hints = [];
  let created = null;
  const flow = createTemplateFlow({
    document,
    el,
    icon: () => document.createElementNS(),
    thumb: () => document.createElementNS(),
    api: api || (async () => ({ templates: publicTemplates() })),
    onProjectCreated: async (payload) => { created = payload; },
    showHint: (text) => hints.push(text),
  });
  flow.wire();
  return { flow, nodes, hints, created: () => created };
}

test('ряд плиток сначала показывает скелеты, затем шаблоны и действия', async () => {
  const { flow, nodes } = flowFixture();
  flow.load();
  const row = nodes.get('onboarding-templates');
  assert.equal(row.hidden, false);
  assert.ok(row.children.every(node => node.className === 'tpl-tile skeleton'));

  await flow.load();
  const tiles = row.children.filter(node => String(node.className).startsWith('tpl-tile'));
  assert.equal(tiles.length, 2, '«Создать проект» и единственный шаблон');
  assert.ok(row.children.some(node => node.className.includes('is-new')), 'кнопка «Создать проект»');
  assert.equal(flow.list.length, publicTemplates().length);
  assert.equal(nodes.get('onboarding-templates').hidden, false);
});

const footLinks = (row) => {
  const foot = row.children.find((node) => node.className === 'tpl-foot');
  return foot ? foot.children : [];
};
const linkText = (link) => link.children.map((kid) => kid.textContent).join(' ');

test('служебных ссылок нет, пока список помещается в один ряд', async () => {
  const { flow, nodes } = flowFixture();
  await flow.load();
  const row = nodes.get('onboarding-templates');
  // Единственный шаблон: ни «Все шаблоны», ни «Обновить» не нужны.
  assert.deepEqual(footLinks(row), []);
  assert.equal(row.children[0].className, 'tpl-tile is-new', 'создание проекта первым');
});

test('лишние шаблоны раскрываются ссылкой из служебной строки', async () => {
  const many = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: 't' + n, name: 'Шаблон ' + n, hint: 'h', lead: 'l', kind: 'board', icon: 'file',
    popular: true, interview: false, questions: [], prompt: 'p',
  }));
  const { flow, nodes } = flowFixture({ api: async () => ({ templates: many }) });
  await flow.load();
  const row = nodes.get('onboarding-templates');
  const tiles = () => row.children.filter((node) => String(node.className).startsWith('tpl-tile'));
  assert.equal(tiles().length, 1 + 4, 'создать проект и четыре шаблона в первом ряду');
  const links = footLinks(row);
  assert.equal(links.length, 1, 'в служебной строке только переключатель');
  assert.ok(linkText(links[0]).includes('Все шаблоны'), 'ссылка раскрывает список');

  links[0].onclick();
  assert.equal(tiles().length, 1 + many.length, 'все шаблоны раскрыты');
  const expanded = footLinks(row);
  assert.ok(linkText(expanded.at(-1)).includes('Свернуть'), 'ссылка предлагает свернуть');

  expanded.at(-1).onclick();
  assert.equal(tiles().length, 1 + 4, 'свернулось обратно');
  assert.ok(linkText(footLinks(row)[0]).includes('Все шаблоны'), 'снова предлагает раскрыть');
});

test('карточка шаблона-интервью не обещает готовый список вопросов', () => {
  const { flow, nodes } = flowFixture();
  flow.openCard(findTemplate('crm'));
  assert.equal(nodes.get('template-card').hidden, false);
  assert.equal(nodes.get('tpl-card-name').textContent, 'CRM-система');
  assert.match(nodes.get('tpl-card-count').textContent, /Вопросы подберу/);
  assert.equal(nodes.get('tpl-card-questions').children.length, 0);
  assert.equal(nodes.get('tpl-card-start').textContent, 'Начать');
  flow.closeCard();
  assert.equal(nodes.get('template-card').classes.has('is-open'), false);
});

test('карточка шаблона с готовыми вопросами показывает их количество', () => {
  const { flow, nodes } = flowFixture();
  const template = {
    id: 'x', name: 'Тест', lead: 'Описание', kind: 'board', interview: false,
    questions: [
      { id: 'a', text: 'Первый?', short: 'Первый', placeholder: '' },
      { id: 'b', text: 'Второй?', short: 'Второй', placeholder: '' },
    ],
    prompt: 'p',
  };
  flow.openCard(template);
  assert.equal(nodes.get('tpl-card-count').textContent, '2 вопроса');
  assert.equal(nodes.get('tpl-card-questions').children.length, 2);
  assert.equal(nodes.get('tpl-card-start').textContent, 'Начать');
});

test('сбой загрузки шаблонов оставляет только создание с нуля и не ломает экран', async () => {
  const ids = ['onboarding-templates', 'template-card', 'tpl-card-name', 'tpl-card-lead', 'tpl-card-count', 'tpl-card-preview', 'tpl-card-questions', 'tpl-card-start', 'tpl-card-back'];
  const { document, nodes } = dom(ids);
  const hints = [];
  const el = (tag, text, cls) => Object.assign(document.createElement(tag), text != null ? { textContent: text } : {}, cls ? { className: cls } : {});
  const flow = createTemplateFlow({
    document,
    el,
    icon: () => document.createElementNS(),
    thumb: () => document.createElementNS(),
    api: async () => { throw new Error('нет сети'); },
    showHint: text => hints.push(text),
  });
  await flow.load();
  assert.equal(flow.failed?.message, 'нет сети');
  assert.equal(flow.list.length, 0);
  assert.ok(hints.length > 0);
  const row = nodes.get('onboarding-templates');
  // «Создать проект» и ссылка повтора в служебной строке: без неё пользователю
  // пришлось бы перезагружать страницу, чтобы ещё раз попробовать.
  assert.equal(row.children.length, 2);
  assert.ok(row.children[0].className.includes('is-new'));
  assert.equal(row.children[1].className, 'tpl-foot');
  assert.ok(linkText(row.children[1].children[0]).includes('Обновить шаблоны'));
});


/* ---------- загрузка с сервера ---------- */

const serverTemplate = (id = 'crm', extra = {}) => ({
  id, name: 'CRM-система', hint: 'Клиенты', lead: 'Учёт клиентов', kind: 'board', icon: 'agents',
  popular: true, prompt: 'Сделай CRM-систему.', questions: [{ id: 'who', text: 'Кто пользуется?', short: 'Кто', placeholder: '' }],
  ...extra,
});

const connection = { getConnection: async () => ({ baseURL: 'http://localhost:8080/v1', apiKey: 'key-1' }) };

test('шаблоны загружаются с роутера и кешируются на диск', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  const cacheFile = join(dir, 'cache.json');
  try {
    const urls = [];
    const fetcher = async (url) => {
      urls.push(url);
      return { ok: true, status: 200, headers: new Map([['etag', '"v1"']]), json: async () => ({ templates: [serverTemplate()], version: 'v1' }) };
    };
    // Map не имеет get() как у Headers — добавим совместимый метод.
    const list = await loadTemplates({ ...connection, cacheFile, fetcher });
    assert.equal(urls[0], 'http://localhost:8080/router/templates');
    assert.deepEqual(list.map(t => t.id), ['crm']);
    assert.equal(templatesSource(), 'server');
    const cache = JSON.parse(await readFile(cacheFile, 'utf8'));
    assert.equal(cache.etag, '"v1"');
    assert.deepEqual(cache.templates.map(t => t.id), ['crm']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('при недоступном сервере используется сохранённая копия', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  const cacheFile = join(dir, 'cache.json');
  try {
    const cache = { etag: '"v1"', savedAt: Date.now(), templates: [serverTemplate('saved', { name: 'Сохранённый' })] };
    await (await import('node:fs/promises')).writeFile(cacheFile, JSON.stringify(cache));
    const fetcher = async () => { throw new Error('нет сети'); };
    const list = await loadTemplates({ ...connection, cacheFile, fetcher });
    assert.deepEqual(list.map(t => t.id), ['saved']);
    assert.equal(templatesSource(), 'cache');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('если роутер не отдаёт шаблоны, список берётся с нашего сервера', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  try {
    const calls = [];
    const fetcher = async (url) => {
      calls.push(url);
      // Роутер: раздела ещё нет. Наш статический файл: шаблон с вариантами.
      if (url.includes('/router/templates')) return { ok: false, status: 404, headers: new Map(), json: async () => ({}) };
      return {
        ok: true,
        status: 200,
        headers: new Map([['etag', '"static-1"']]),
        json: async () => ({
          version: 'test',
          templates: [
            {
              id: 'crm',
              name: 'CRM-система',
              description: 'CRM для учёта клиентов',
              placeholder: 'Например: CRM для СТО',
              kind: 'board',
              icon: 'agents',
              popular: true,
              interview: true,
              questions: [
                { id: 'objects', text: 'Что ведёте?', type: 'multi', options: ['клиенты', 'заявки', 'задачи'] },
                { id: 'opening', text: 'Что показывать?', type: 'single', options: ['цифры', 'список'] },
              ],
            },
          ],
        }),
      };
    };
    const list = await loadTemplates({ ...connection, cacheFile: join(dir, 'cache.json'), fetcher, force: true });
    assert.ok(calls.some((url) => url.endsWith('/templates.json')), 'сходили за статическим списком');
    assert.deepEqual(list.map(t => t.id), ['crm']);
    assert.equal(templatesSource(), 'server');
    assert.equal(templatesSupported(), true);
    // Описание и подсказка поля приезжают с сервера, а не из кода клиента.
    assert.equal(list[0].description, 'CRM для учёта клиентов');
    assert.equal(list[0].placeholder, 'Например: CRM для СТО');
    // Вопросы с вариантами ответа тоже с сервера.
    assert.equal(list[0].questions.length, 2);
    assert.equal(list[0].questions[0].type, 'multi');
    assert.deepEqual(list[0].questions[0].options, ['клиенты', 'заявки', 'задачи']);
    // Инструкция сборки не пришла с сервером — берём свою.
    assert.ok(list[0].prompt.length > 1000);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('404 от сервера — это отсутствие раздела, а не сбой загрузки', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  try {
    const fetcher = async () => ({ ok: false, status: 404, headers: new Map(), json: async () => ({}) });
    const list = await loadTemplates({ ...connection, cacheFile: join(dir, 'none.json'), fetcher, force: true });
    assert.deepEqual(list.map(t => t.id), publicTemplates().map(t => t.id));
    assert.equal(templatesSource(), 'builtin');
    // Клиент не должен предлагать «Обновить шаблоны»: на сервере раздела нет.
    assert.equal(templatesSupported(), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('рабочий сервер помечает список как поддерживаемый', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  try {
    const fetcher = async () => ({ ok: true, status: 200, headers: new Map(), json: async () => ({ templates: [serverTemplate('crm')] }) });
    await loadTemplates({ ...connection, cacheFile: join(dir, 'cache.json'), fetcher, force: true });
    assert.equal(templatesSupported(), true);
    assert.equal(templatesSource(), 'server');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('без сервера и кеша остаётся встроенный список', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  try {
    const fetcher = async () => ({ ok: false, status: 503, headers: new Map(), json: async () => ({}) });
    const list = await loadTemplates({ ...connection, cacheFile: join(dir, 'none.json'), fetcher });
    assert.deepEqual(list.map(t => t.id), publicTemplates().map(t => t.id));
    assert.equal(templatesSource(), 'builtin');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ответ 304 переиспользует сохранённый список без записи на диск', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-templates-'));
  const cacheFile = join(dir, 'cache.json');
  try {
    const cache = { etag: '"v1"', savedAt: Date.now(), templates: [serverTemplate('saved')] };
    await (await import('node:fs/promises')).writeFile(cacheFile, JSON.stringify(cache));
    const headers = [];
    const fetcher = async (url, options) => {
      headers.push(options.headers['If-None-Match']);
      return { ok: false, status: 304, headers: new Map(), json: async () => ({}) };
    };
    const list = await loadTemplates({ ...connection, cacheFile, fetcher });
    assert.deepEqual(headers, ['"v1"']);
    assert.deepEqual(list.map(t => t.id), ['saved']);
    assert.equal(templatesSource(), 'server');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('нормализация отбрасывает испорченные записи и чинит превью', () => {
  const list = normalizeRemoteTemplates([
    serverTemplate(),
    { id: 'Bad ID', name: 'x', prompt: 'p' },
    { id: 'no-prompt', name: 'y' },
    serverTemplate('unknown-kind', { kind: 'spaceship', questions: [{ text: 'Без id' }] }),
  ]);
  // Шаблон без инструкции больше не отбрасывается: серверный список может
  // нести только название и вопросы, а инструкция остаётся в расширении.
  assert.deepEqual(list.map(t => t.id), ['crm', 'no-prompt', 'unknown-kind']);
  assert.ok(list[1].prompt.length > 1000, 'взята инструкция сборки из расширения');
  assert.equal(list[2].kind, 'board', 'неизвестное превью заменяется безопасным');
  assert.equal(list[2].questions[0].id, 'q1', 'вопросу без id присваивается номер');
  assert.throws(() => normalizeRemoteTemplates({ templates: [] }), /некорректный список/);
});

test('серверный флаг интервью доходит до интерфейса', () => {
  const [remote] = normalizeRemoteTemplates([
    { id: 'crm', name: 'CRM-система', prompt: 'Собери CRM.', interview: true, questions: [] },
    { id: 'old', name: 'Старый', prompt: 'p', questions: [{ id: 'q', text: 'Вопрос?' }] },
  ]);
  assert.equal(remote.interview, true);
  assert.deepEqual(remote.questions, []);
  const [, plain] = normalizeRemoteTemplates([
    { id: 'crm', name: 'CRM-система', prompt: 'Собери CRM.', interview: true, questions: [] },
    { id: 'old', name: 'Старый', prompt: 'p', questions: [{ id: 'q', text: 'Вопрос?' }] },
  ]);
  assert.equal(plain.interview, false, 'без флага — обычный шаблон с вопросами');
  assert.equal(plain.questions.length, 1);
});

test('адрес роутера строится только для https или локального http', () => {
  assert.equal(routerEndpoint('https://router.example/v1/', '/router/templates'), 'https://router.example/router/templates');
  assert.equal(routerEndpoint('http://127.0.0.1:8080', '/router/templates'), 'http://127.0.0.1:8080/router/templates');
  assert.throws(() => routerEndpoint('http://router.example/v1', '/router/templates'), /Небезопасный адрес/);
  assert.throws(() => routerEndpoint('https://u:p@router.example/v1', '/router/templates'), /не настроено/);
});

test('список из кеша показывает плитку обновления и повторяет запрос', async () => {
  let calls = 0;
  const list = [serverTemplate('saved', { name: 'Сохранённый' })];
  const { flow, nodes, hints } = flowFixture({
    api: async () => {
      calls += 1;
      return { templates: list, source: 'cache' };
    },
  });
  await flow.load();
  const row = nodes.get('onboarding-templates');
  const refresh = () => footLinks(row).at(-1);
  assert.ok(linkText(refresh()).includes('Обновить шаблоны'), 'ссылка обновления видна');
  assert.ok(hints.some((text) => text.includes('сохранённые')), 'подсказка про сохранённый список');
  const tilesBefore = row.children.filter((node) => String(node.className).startsWith('tpl-tile')).length;
  refresh().onclick();
  // Во время повтора плитки остаются на месте: ряд не мигает скелетами.
  assert.equal(row.children.filter((node) => String(node.className).startsWith('tpl-tile')).length, tilesBefore);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls, 2, 'повтор сходил на сервер ещё раз');
});
