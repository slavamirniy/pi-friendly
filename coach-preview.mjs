// Стенд подсказок-стрелок: настоящий web/onboarding.js на настоящих CSS,
// без pi и без моделей. Нужен, чтобы глазами проверить, куда встают стрелки
// при разных масштабах (то есть при разных ширинах окна).
//
//   node coach-preview.mjs            # печатает адрес
//   открыть в браузере, менять ширину окна или масштаб (Ctrl +/−)
//
// В установку не входит: имя с «preview» фильтр payload пропускает мимо.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('./web/', import.meta.url));
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };

// Мини-страница: форма названия проекта и поле ввода сообщения — ровно те
// элементы, к которым цепляются подсказки в продукте.
const harness = `<!doctype html>
<html data-theme="light"><head><meta charset="utf-8"><title>Подсказки</title>
<link rel="stylesheet" href="/templates.css"><link rel="stylesheet" href="/app.css">
<style>
 body{margin:0;background:#fff;color:#171717}
 .stage{padding:40px 24px}
 .name-step{width:min(576px,100%);margin:0 auto;display:grid;gap:14px;text-align:left}
 .name-step h1{font-size:22px;margin:0} .name-step p{margin:0;color:#808080}
 .onboarding-actions{display:grid;gap:8px}
 .composer-wrap{position:relative;max-width:904px;margin:140px auto 0}
 #composer{display:flex;flex-direction:column;border-radius:12px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.08)}
 .draft-area{display:flex}
 #draft{width:100%;min-height:62px;padding:12px 14px 6px;border:0;background:transparent;font:13.5px/1.55 system-ui;resize:none;outline:none}
 .composer-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 8px 7px}
 .mini{display:inline-flex;align-items:center;height:30px;padding:0 10px;border:0;border-radius:8px;background:#fafafa;box-shadow:0 0 0 1px rgba(0,0,0,.08);font:12px system-ui}
 .modes{display:flex;gap:8px;justify-content:center;margin-bottom:24px}
</style></head><body>
<div class="stage">
  <div class="modes">
    <button class="mini" onclick="__setMode('project')">название проекта</button>
    <button class="mini" onclick="__setMode('draft')">поле сообщения</button>
    <button class="mini" onclick="__setMode('send')">кнопка «Отправить»</button>
  </div>
  <div class="name-step">
    <h1>Как назовем ваш проект?</h1>
    <p>Название можно будет изменить позже.</p>
    <input id="project-name" class="onboarding-input" placeholder="Например, сайт пекарни">
    <div class="onboarding-actions">
      <button id="project-submit" class="onboarding-button primary">Создать проект</button>
      <button class="onboarding-button ghost">Назад</button>
    </div>
  </div>
  <div class="composer-wrap">
    <form id="composer">
      <div class="draft-area"><textarea id="draft" rows="1" placeholder="Напишите сообщение…"></textarea></div>
      <div class="composer-toolbar">
        <button id="mic" type="button" class="mini">микрофон</button>
        <button id="send" type="button" class="mini">Отправить</button>
      </div>
    </form>
  </div>
</div>
<script type="module">
import { createOnboarding } from '/onboarding.js';
const coach = createOnboarding({ document, window, icon: () => document.createElement('span') });
const base = { chatId: 'c1', connected: true, busy: false, loading: false, readOnly: false, hasMessages: false,
  voicePhase: 'ready', voiceTarget: 'chat', wizard: false, imageOpen: false, page: 'chat' };
const input = document.getElementById('project-name');
const draft = document.getElementById('draft');
coach.bindProject(input, document.getElementById('project-submit'));
window.__setMode = (mode) => {
  draft.value = '';
  if (mode === 'project') { coach.update({ ...base, page: 'create' }); return; }
  const wizard = mode === 'send';
  coach.update({ ...base, wizard, elements: wizard ? { draft: 'draft', composer: 'composer', send: 'send', mic: 'mic' } : null });
  if (wizard) { draft.value = 'Сделай CRM для клиентов'; draft.dispatchEvent(new Event('input')); coach.typed(); }
};
window.__setMode('project');
</script></body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(harness);
      return;
    }
    const data = await readFile(new URL('.' + url.pathname, `file://${web.replace(/\\/g, '/')}`));
    res.writeHead(200, { 'Content-Type': (types[extname(url.pathname)] || 'application/octet-stream') + '; charset=utf-8' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));
