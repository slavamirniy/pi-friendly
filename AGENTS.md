# Контекст проекта (для агентов и людей)

`pi-friendly` — расширение для [pi](https://github.com/earendil-works/pi): дружелюбный TUI и локальный веб-интерфейс. В продукте «AI DIY» оно ставится поверх pi и работает на роутере `aipipego.com`.

## Что где лежит

| Путь | Роль |
|---|---|
| `index.ts` | точка входа расширения: регистрирует инструменты (`generate_image`, `open_in_browser`, `create_desktop_shortcut`), хост-мост, запускает веб-сервер, историю, лимиты |
| `friendly.mjs` | основная обвязка TUI: меню, статусы, команды, темы |
| `menu.mjs`, `surface.mjs`, `selection.mjs`, `hover.mjs`, `mouse.mjs`, `buttons.mjs` | отрисовка и ввод в терминале |
| `projects.mjs`, `project-form.mjs`, `folder-picker.mjs` | проекты и чаты: `~/.pi/agent/friendly-projects.jsonl` |
| `web-server.mjs` | локальный HTTP/WS-сервер; слушает `127.0.0.1` со случайным портом, отдаёт URL в браузер |
| `web-rpc.mjs`, `web-messages.mjs`, `web-host.mjs` | RPC между браузером и pi, хост-сессии |
| `web/` | сам веб-клиент: `app.js`, `app.css`, `index.html`, `brief.js`, `templates.js`, `billing-ui.js`, `work-path.js`, шрифты, звуки |
| `templates.mjs`, `templates.json`, `brief.mjs`, `prompts.mjs`, `prompts/*.md` | каталог шаблонов, бриф перед стартом, тексты промптов |
| `friendly-app.mjs` | готовое приложение: открыть в браузере (`open_in_browser`) и положить ярлык на рабочий стол (`create_desktop_shortcut`) |
| `subagents.mjs`, `subagents/agents/*.md`, `vendor/pi-subagent` | субагенты (scout/planner/worker/reviewer) |
| `billing.mjs`, `billing-panel.mjs`, `legal.mjs` | баланс, покупка кредитов, юридические тексты |
| `router/` | встроенный роутер (`index.ts`, `models.mjs`, `progress.mjs`, `safety.mjs`) |
| `voice.mjs`, `voice-worker.py`, `voice_audio.py` | голосовой ввод |
| `image-tool.mjs`, `image-history.mjs`, `text-history.mjs`, `reasoning-history.mjs`, `request-shaping.mjs` | генерация картинок и «стрижка» контекста |
| `title.mjs`, `activity.mjs`, `workspace.mjs`, `errors.mjs`, `exit-dialog.mjs`, `clipboard.mjs`, `legal.mjs` | мелочи жизненного цикла |
| `install-local.mjs`, `launch-local.cmd`, `restore-installed-friendly.cmd` | установка и запуск локальной копии |
| `design/` | макеты и превью, в runtime не входят |
| `web-old-vanilla/` | старый веб-клиент, только для сравнения |

Состояние пользователя живёт в `~/.pi/agent/`: `friendly-projects.jsonl`, `friendly-ui.json`, `friendly-model.json`, `friendly-voice/`, `templates-cache.json`, `purchase-consents.jsonl`, `models-store.json`, `sessions/`.

## Разработка

```sh
npm test                                  # 41 файл тестов, без платных вызовов моделей (сеть замокана)
pi -e ./index.ts                          # запустить pi с этим расширением
node smoke.mjs <путь к node_modules/@earendil-works/pi-coding-agent>
node install-local.mjs --dry-run          # что и откуда будет установлено
node install-local.mjs [--head] [--if-changed] [--quiet]
```

Живая установка — `~/.pi/agent/extensions/pi-friendly`. `install-local.mjs` делает её обычной копией репозитория (бэкап старой папки в `~/.pi/agent/backups/pi-friendly-<дата>`, маркер `.local-install.json`). Запуск для разработки — ярлык «AI DIY repo» → `launch-local.cmd`, он синхронизирует копию и стартует pi.

### Ловушки установки

- Установка из инсталлятора — «управляемая»: в корне лежит `bundle.json`/`bundled.ts`/`update.mjs`, а `index.ts`-загрузчик берёт версию из `.updates/versions/`. Копировать `web/*` или `web-server.mjs` в такую папку бесполезно — их никто не читает.
- Повторный прогон установщика (`aipipego.com`) возвращает управляемую схему и перезаписывает ярлык.
- `~/.pi/agent/git/github.com/slavamirniy/*` — клоны для git-установки, pi их не грузит.

## Шаблоны: правка без релиза

Список шаблонов живёт на сервере: `https://aipipego.com/install/templates.json`
(файл `/var/www/pi-installer/install/templates.json`, каталог переживает выкладки).
Там же название, описание для подсказки поля, вопросы с вариантами и, при желании,
своя инструкция сборки (`prompt`). Порядок источников в `templates.mjs`: роутер
(`GET /router/templates`, пока на бою 404) → наш `templates.json` → кеш
`~/.pi/agent/templates-cache.json` → встроенный список.

Менять шаблоны нужно так: правим `templates.json` в репозитории (история правок),
заливаем файл на сервер — и у всех новые шаблоны после перезапуска pi. Выпускать
новую версию расширения для этого не нужно. Если у шаблона есть вопросы с
вариантами, модель для брифа не вызывается вообще.

## Как выпускается обновление для всех

Код живёт только здесь; публикуемый payload генерируется из коммита, руками его не правят.

1. Коммит в `main` этого репозитория (версия — в `package.json`, например `0.17.11`).
2. В чекауте `slavamirniy/pi-router-extension`: `node installer/release.mjs /путь/к/pi-friendly` — соберёт payload (`installer/pi-friendly` + `bundle.json`), перепиннит манифест установщика, поднимет номер AI DIY (`1.0.x`), поставит тег и подпишет канал автообновления.
3. `git push origin main && git push origin refs/tags/v<версия>`.
4. Раскладка на сервере и рестарт бота — приватный deploy-репозиторий (в публичный не попадает).

Важно: `installer/bundle-friendly.mjs` — единственный источник файлов payload. Если новая фича читает данные с диска (`.md`, картинки, звуки), правило фильтра в этом скрипте нужно расширить, иначе в установке файла не будет.

## Правила

- Не коммитить секреты: ключ подписи выпусков, токены, пароли сервера.
- Не редактировать сгенерированное: `installer/pi-friendly/` в репозитории релизов, `.updates/` в установке.
- Версия Pi Friendly — только `package.json` этого репозитория. Номер AI DIY (`1.0.x`) — в репозитории релизов.
- Любая правка UI проверяется `npm test` плюс запуск `pi -e ./index.ts`; тесты не заменяют живой запуск. Форму брифа и подсказки-стрелки можно смотреть без моделей: `node web-preview.mjs` — это настоящий клиент с тестовыми данными; новый чат в превью пустой, поэтому подсказки видны как в продукте. Стенды с самодельной вёрсткой для проверки координат не годятся: положения кнопок и поля в них не такие, как в продукте.
- Промпты `prompts/*.md` — часть продукта: они влияют на время сборки и на расход токенов. Длинная инструкция и требование печатать HTML в чат прямо увеличивают счёт, а не «повышают качество».
- После выкладки открывать новый URL веб-интерфейса, старую вкладку не переиспользовать: серверные модули кешируются.
