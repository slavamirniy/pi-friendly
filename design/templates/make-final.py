from pathlib import Path

FOLDER = '<svg viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h4l3 4h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 0h9"/></svg>'
CHEV = '<svg class="proj-chevron" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>'
PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'
ARROW = '<svg viewBox="0 0 24 24"><path d="M5 12h14M14 7l5 5-5 5"/></svg>'

TEMPLATES = [
    ("site", "Сайт с формой заявки", "3 вопроса"),
    ("shop", "Интернет-магазин", "4 вопроса"),
    ("bot", "Телеграм-бот", "3 вопроса"),
    ("game", "Игра «Змейка»", "2 вопроса"),
]


def tile(kind, name, meta):
    return (
        f'        <button class="tile" data-template="{kind}">\n'
        f'          <span class="thumb" data-kind="{kind}"></span>\n'
        f'          <span class="name">{name}</span>\n'
        f'          <span class="meta">{meta}</span>\n'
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
<link rel="stylesheet" href="final.css">
<script src="thumbs.js" defer></script>
<script src="cards.js" defer></script>
</head>
<body data-card="sheet" data-autoopen="0">
<div class="screen">
  <div class="wrap w960">
{body}  </div>
</div>
{CARD}
<div class="badge">{label}</div>
</body>
</html>
'''

tiles4 = "".join(tile(*t) for t in TEMPLATES)

# базовая сетка: 4 шаблона + квадрат «создать проект» = 5 в ряд
v1 = f'''    <div class="screen-head" style="margin-bottom: 18px">
      <div>
        <h1 class="title">С чего начнём?</h1>
        <p class="sub" style="margin-top: 8px">Готовый шаблон спросит пару вопросов и сразу начнёт работу.</p>
      </div>
    </div>

    <div class="tpl-top six">
        <button class="tile new-tile">
          <span class="thumb">''' + PLUS + f'''</span>
          <span class="name">Создать проект</span>
          <span class="meta">С нуля, своими словами</span>
        </button>
{tiles4}        <button class="more-tpl">
          <span class="box">''' + ARROW + f'''</span>
          <span class="name">Все шаблоны</span>
          <span class="meta">Ещё 1 шаблон</span>
        </button>
    </div>

    <div class="divider-label"><p class="section-label">Ваши проекты</p><i></i></div>
{CONTINUE}
    <div class="proj-list" style="margin-top: 6px">
{proj_row("Магазин цветов", "1 чат · на прошлой неделе")}{proj_row("Бот для заявок", "3 чата · 2 августа")}    </div>
    <button class="proj-all" style="margin-top: 2px">Все проекты (4)<span>{ARROW}</span></button>
'''

pages = [
    ("final-1.html", "Финал · пунктирный квадрат справа", "Финал · <b>пунктирный квадрат первым слева</b>", v1),
]

for name, title, label, body in pages:
    Path(name).write_text(PAGE.format(title=title, body=body, CARD=CARD, label=label), encoding="utf-8")
    print("wrote", name)
