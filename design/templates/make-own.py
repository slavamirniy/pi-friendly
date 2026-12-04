from pathlib import Path

FOLDER = '<svg viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h4l3 4h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 0h9"/></svg>'
CHEV = '<svg class="proj-chevron" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>'
PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
ARROW = '<svg viewBox="0 0 24 24"><path d="M5 12h14M14 7l5 5-5 5"/></svg>'
DOC = '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6"/></svg>'

TEMPLATES = [
    ("site", "Сайт с формой заявки", "3 вопроса"),
    ("shop", "Интернет-магазин", "4 вопроса"),
    ("bot", "Телеграм-бот", "3 вопроса"),
    ("game", "Игра «Змейка»", "2 вопроса"),
    ("board", "Таблица учёта", "3 вопроса"),
]


def tile(kind, name, meta):
    return (
        f'        <button class="tile" data-template="{kind}">\n'
        f'          <span class="thumb" data-kind="{kind}"></span>\n'
        f'          <span class="name">{name}</span>\n'
        f'          <span class="meta">{meta}</span>\n'
        f'        </button>\n'
    )


def card_lg(kind, name, meta):
    return (
        f'        <button class="tpl-card-lg" data-template="{kind}">\n'
        f'          <span class="thumb" data-kind="{kind}"></span>\n'
        f'          <span class="row2"><strong>{name}</strong><small>{meta}</small></span>\n'
        f'        </button>\n'
    )


def proj_row(name, meta):
    return (
        f'        <button class="proj-row sm">\n'
        f'          <span class="proj-icon">{FOLDER}</span>\n'
        f'          <span class="proj-copy"><strong>{name}</strong><small>{meta}</small></span>\n'
        f'          {CHEV}\n'
        f'        </button>\n'
    )


CONTINUE = (
    '        <button class="continue">\n'
    f'          <span class="ic">{FOLDER}</span>\n'
    '          <span><strong>Сайт пекарни</strong><small>2 чата · вы писали вчера</small></span>\n'
    '          <span class="open">Открыть</span>\n'
    '        </button>\n'
)

CARD = '''
<div class="overlay" id="overlay" hidden>
  <div class="card" id="card">
    <span class="thumb preview" data-kind="site" id="c-preview"></span>
    <div class="body">
      <p class="eyebrow">Шаблон · <span id="c-count"></span></p>
      <h2 id="c-name"></h2>
      <p class="lead" id="c-lead"></p>
      <p class="q-label">Что спрошу</p>
      <ol class="questions" id="c-questions"></ol>
    </div>
    <div class="actions">
      <button class="btn ghost" data-close>Назад</button>
      <button class="btn primary" data-start>Начать</button>
    </div>
  </div>
</div>
'''

PAGE = '''<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<link rel="stylesheet" href="base.css">
<link rel="stylesheet" href="cards.css">
<link rel="stylesheet" href="recent.css">
<link rel="stylesheet" href="layout.css">
<link rel="stylesheet" href="own.css">
<script src="thumbs.js" defer></script>
<script src="cards.js" defer></script>
</head>
<body data-card="sheet" data-autoopen="0">
<div class="screen">
  <div class="wrap {width}">
{body}  </div>
</div>
{CARD}
<div class="badge">{label}</div>
</body>
</html>
'''

tiles4 = "".join(tile(*t) for t in TEMPLATES[:4])
cards2 = "".join(card_lg(*t) for t in TEMPLATES[:2])
rows2 = proj_row("Магазин цветов", "1 чат · на прошлой неделе") + proj_row("Бот для заявок", "3 чата · 2 августа")

PROJECTS_BLOCK = f'''      <div>
        <h1 class="title">Ваши проекты</h1>
        <p class="sub" style="margin-top: 8px">Продолжите с того места, где остановились.</p>
        <div style="margin-top: 18px">
{CONTINUE}        </div>
        <div class="proj-list" style="margin-top: 6px">
{rows2}        </div>
        <button class="proj-all" style="margin-top: 2px">Все проекты (4)<span>{ARROW}</span></button>
      </div>
'''

# A — "с нуля" пятой плиткой в сетке шаблонов, пунктирной
vA = f'''    <div class="cols" style="grid-template-columns: minmax(0, 1fr) 384px">
      <div>
        <h1 class="title">С чего начнём?</h1>
        <p class="sub" style="margin-top: 8px">Готовый шаблон спросит пару вопросов и сразу начнёт работу.</p>

        <div class="tpl-top" style="grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 22px">
{tiles4}        </div>

        <button class="own-row">
          <span><strong>Или начните проект с нуля</strong><small>Пустая папка и свободный чат — вы сами описываете задачу</small></span>
          <span class="sign">{PLUS}с нуля</span>
        </button>
      </div>
{PROJECTS_BLOCK}    </div>
'''

# B — "с нуля" пятой плиткой в том же ряду (превью пунктиром)
vB = f'''    <div class="cols" style="grid-template-columns: minmax(0, 1fr) 384px">
      <div>
        <h1 class="title">С чего начнём?</h1>
        <p class="sub" style="margin-top: 8px">Выберите шаблон — или начните с пустого проекта.</p>

        <div class="tpl-top" style="grid-template-columns: repeat(5, minmax(0, 1fr)); margin-top: 22px">
{tiles4}          <button class="tile plus-tile">
            <span class="thumb">{PLUS}</span>
            <span class="name">Свой проект</span>
            <span class="meta">С нуля, без вопросов</span>
          </button>
        </div>
        <div class="footline" style="margin-top: 10px">
          <button class="quiet">Все шаблоны (5)</button>
        </div>
      </div>
{PROJECTS_BLOCK}    </div>
'''

# C — два больших шаблона + явная вторая кнопка "с нуля" под ними
vC = f'''    <div class="cols" style="grid-template-columns: 336px minmax(0, 1fr)">
      <div>
        <p class="section-label" style="margin-top: 0">Начать с шаблона</p>
        <div class="tpl-cards">
{cards2}        </div>
        <button class="quiet" style="margin-top: 10px">Все шаблоны (5)</button>

        <div class="under-bar">
          <span class="section-label" style="margin: 0">Другое действие</span>
        </div>
        <button class="action secondary" style="margin-top: 10px">{PLUS}Создать проект с нуля</button>
        <p class="sub" style="margin-top: 7px; font-size: 11px">Без шаблона: пустая папка и свободный чат.</p>
      </div>
{PROJECTS_BLOCK}    </div>
'''

# D — разделённая кнопка: "по шаблону / с нуля"
vD = f'''    <div class="cols" style="grid-template-columns: minmax(0, 1fr) 384px">
      <div>
        <h1 class="title">С чего начнём?</h1>
        <p class="sub" style="margin-top: 8px">Шаблон задаст несколько вопросов. Пустой проект — если хотите всё описать сами.</p>

        <div class="tpl-top" style="grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 22px">
{tiles4}        </div>

        <div class="split-cta">
          <button class="on">
            <strong>Взять шаблон</strong>
            <small>4 готовых · спросят 2–4 вопроса</small>
          </button>
          <button class="off">
            <strong>Создать с нуля</strong>
            <small>Пустая папка, задача словами</small>
          </button>
        </div>
      </div>
{PROJECTS_BLOCK}    </div>
'''

pages = [
    ("own-a-row.html", "Своё · A — строка под шаблонами", "Своё · <b>A — строка под шаблонами</b>", vA, "w960"),
    ("own-b-fifth-tile.html", "Своё · B — пятой плиткой", "Своё · <b>B — пятой плиткой</b>", vB, "w960"),
    ("own-c-under-cards.html", "Своё · C — кнопка под карточками", "Своё · <b>C — кнопка под карточками</b>", vC, "w960"),
    ("own-d-split-cta.html", "Своё · D — разделённая кнопка", "Своё · <b>D — разделённая кнопка</b>", vD, "w960"),
]

for name, title, label, body, width in pages:
    Path(name).write_text(PAGE.format(title=title, width=width, body=body, CARD=CARD, label=label), encoding="utf-8")
    print("wrote", name)
