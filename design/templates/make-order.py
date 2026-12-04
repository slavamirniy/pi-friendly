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


def rail_row(kind, name, meta):
    return (
        f'        <button class="tpl-rail-row" data-template="{kind}">\n'
        f'          <span class="thumb" data-kind="{kind}"></span>\n'
        f'          <span><strong>{name}</strong><small>{meta}</small></span>\n'
        f'          {CHEV}\n'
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
rail4 = "".join(rail_row(*t) for t in TEMPLATES[:4])
cards2 = "".join(card_lg(*t) for t in TEMPLATES[:2])
rows3 = proj_row("Магазин цветов", "1 чат · на прошлой неделе") + proj_row("Бот для заявок", "3 чата · 2 августа") + proj_row("Смета ремонта", "1 чат · в июле")
rows2 = proj_row("Магазин цветов", "1 чат · на прошлой неделе") + proj_row("Бот для заявок", "3 чата · 2 августа")

# 1 — шаблоны блоком справа, проекты слева, «с нуля» тихой ссылкой
v1 = f'''    <div class="cols projects-left">
      <div>
        <h1 class="title">С чего начнём?</h1>
        <p class="sub" style="margin-top: 8px">Продолжите проект или возьмите готовый шаблон справа.</p>

        <p class="section-label">Продолжить</p>
{CONTINUE}
        <p class="section-label">Ваши проекты</p>
        <div class="proj-list">
{rows3}          <button class="proj-all">Все проекты (4)<span>{ARROW}</span></button>
        </div>

        <div class="footline">
          <button class="blank-link">{PLUS}Создать проект с нуля</button>
        </div>
      </div>

      <div class="tpl-block">
        <div class="tpl-head">
          <p class="section-label">Шаблоны</p>
          <button class="quiet">все</button>
        </div>
        <div class="tpl-grid">
{tiles4}        </div>
      </div>
    </div>
'''

# 2 — шаблоны во всю ширину сверху, проекты ниже
v2 = f'''    <div class="screen-head" style="margin-bottom: 18px">
      <div>
        <h1 class="title">С чего начнём?</h1>
        <p class="sub" style="margin-top: 8px">Готовый шаблон спросит пару вопросов и сразу начнёт работу.</p>
      </div>
      <button class="blank-link">{PLUS}Создать с нуля</button>
    </div>

    <div class="tpl-top">
{tiles4}    </div>
    <div class="footline" style="margin-top: 8px">
      <button class="quiet">Все шаблоны (5)</button>
    </div>

    <div class="divider-label"><p class="section-label">Или вернитесь к проекту</p><i></i></div>
{CONTINUE}
    <div class="proj-list" style="margin-top: 6px">
{rows2}    </div>
    <button class="proj-all" style="margin-top: 2px">Все проекты (4)<span>{ARROW}</span></button>
'''

# 3 — шаблоны узким рейлом справа, проекты крупно слева
v3 = f'''    <div class="cols projects-left narrow-rail">
      <div>
        <h1 class="title">Ваши проекты</h1>
        <p class="sub" style="margin-top: 8px">Нажмите, чтобы продолжить. Справа — готовые шаблоны для новой задачи.</p>

        <div style="margin-top: 20px">
{CONTINUE}        </div>
        <div class="proj-list" style="margin-top: 6px">
{rows3}        </div>
        <button class="proj-all" style="margin-top: 2px">Все проекты (4)<span>{ARROW}</span></button>

        <div class="footline">
          <button class="blank-link">{PLUS}Нужен пустой проект</button>
        </div>
      </div>

      <div>
        <p class="section-label" style="margin-top: 0">Начать с шаблона</p>
        <div class="tpl-rail">
{rail4}        </div>
        <button class="quiet" style="margin-top: 10px">Все шаблоны (5)</button>
      </div>
    </div>
'''

# 4 — два больших шаблона слева, проекты плитками справа
v4 = f'''    <div class="cols" style="grid-template-columns: 336px minmax(0, 1fr)">
      <div>
        <p class="section-label" style="margin-top: 0">Начать с шаблона</p>
        <div class="tpl-cards">
{cards2}        </div>
        <button class="quiet" style="margin-top: 10px">Все шаблоны (5)</button>
        <div class="footline" style="margin-top: 18px">
          <button class="blank-link">{PLUS}Создать с нуля</button>
        </div>
      </div>

      <div>
        <h1 class="title">Ваши проекты</h1>
        <p class="sub" style="margin-top: 8px">4 проекта. Продолжите с того места, где остановились.</p>
        <div class="proj-tiles" style="margin-top: 18px">
          <button class="proj-tile on-dark">
            <span class="head"><span class="ic">{FOLDER}</span><span class="tag">Последний</span></span>
            <strong>Сайт пекарни</strong>
            <small>2 чата · вы писали вчера</small>
            <span class="pill">Открыть</span>
          </button>
          <button class="proj-tile"><span class="ic">{FOLDER}</span><strong>Магазин цветов</strong><small>1 чат · неделю назад</small></button>
          <button class="proj-tile"><span class="ic">{FOLDER}</span><strong>Бот для заявок</strong><small>3 чата · 2 августа</small></button>
        </div>
        <button class="proj-all" style="margin-top: 2px">Все проекты (4)<span>{ARROW}</span></button>
      </div>
    </div>
'''

pages = [
    ("order-1-templates-right.html", "Порядок · 1 — шаблоны блоком справа", "Порядок · <b>1 — шаблоны блоком справа</b>", v1, "w960"),
    ("order-2-templates-top.html", "Порядок · 2 — шаблоны во всю ширину", "Порядок · <b>2 — шаблоны во всю ширину</b>", v2, "w960"),
    ("order-3-rail-right.html", "Порядок · 3 — шаблоны рейлом справа", "Порядок · <b>3 — шаблоны рейлом справа</b>", v3, "w880"),
    ("order-4-two-cards.html", "Порядок · 4 — два больших шаблона", "Порядок · <b>4 — два больших шаблона</b>", v4, "w960"),
]

for name, title, label, body, width in pages:
    out = PAGE.format(title=title, width=width, body=body, CARD=CARD, label=label)
    Path(name).write_text(out, encoding="utf-8")
    print("wrote", name)
