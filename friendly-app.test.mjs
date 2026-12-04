import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  appTitle,
  desktopCandidates,
  openCommand,
  openFile,
  openSucceeded,
  publishApp,
  resolveAppFile,
  shortcutFile,
} from './friendly-app.mjs';

async function scratch() {
  return mkdtemp(join(tmpdir(), 'pi-friendly-app-'));
}

/** Запуск без браузера: дочерний процесс сразу «завершается» успешно. */
function fakeLaunch(exitCode = 0) {
  const calls = [];
  const launch = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    setTimeout(() => child.emit('exit', exitCode), 0);
    return child;
  };
  return { launch, calls };
}

test('имя ярлыка: кириллица сохраняется, запрещённые символы убираются', () => {
  assert.equal(appTitle('Моя CRM'), 'Моя CRM');
  assert.equal(appTitle('CRM: клиенты/сделки'), 'CRM клиенты сделки');
  assert.equal(appTitle('', 'app.html'), 'app');
  assert.equal(appTitle('', 'crm-page.html'), 'crm-page');
  assert.equal(appTitle('   ', ''), 'Приложение');
  assert.ok(appTitle('Очень длинное название приложения для рабочего стола человека').length <= 60);
});

test('папка рабочего стола: сначала OneDrive, потом обычный рабочий стол', () => {
  const list = desktopCandidates({ platform: 'win32', home: 'C:\\Users\\Ann', env: { ONEDRIVE: 'C:\\Users\\Ann\\OneDrive' } });
  assert.equal(list[0], join('C:\\Users\\Ann\\OneDrive', 'Desktop'));
  assert.ok(list.includes(join('C:\\Users\\Ann', 'Desktop')));
  const linux = desktopCandidates({ platform: 'linux', home: '/home/ann', env: {} });
  assert.equal(linux[0], join('/home/ann', 'Desktop'));
});

test('ярлык Windows — интернет-ярлык на файл приложения', () => {
  const url = pathToFileURL(join(tmpdir(), 'app.html')).href;
  const { file, content } = shortcutFile({ platform: 'win32', title: 'Моя CRM', url });
  assert.equal(file, 'Моя CRM.url');
  assert.match(content, /^\[InternetShortcut\]/);
  assert.ok(content.includes(`URL=${url}`));
});

test('ярлык Linux — .desktop с xdg-open, ярлык macOS — ссылка на файл', () => {
  const url = 'file:///home/ann/app.html';
  const linux = shortcutFile({ platform: 'linux', title: 'Моя CRM', url });
  assert.equal(linux.file, 'Моя CRM.desktop');
  assert.match(linux.content, /Exec=xdg-open "file:\/\/\/home\/ann\/app.html"/);
  assert.match(linux.content, /Type=Application/);
  const mac = shortcutFile({ platform: 'darwin', title: 'Моя CRM', url });
  assert.equal(mac.file, 'Моя CRM.html');
  assert.throws(() => shortcutFile({ platform: 'win32', title: 'x', url: '' }), /пустой адрес/);
});

test('команда открытия зависит от системы', () => {
  assert.equal(openCommand('a.html', { platform: 'win32' }).command, 'explorer.exe');
  assert.equal(openCommand('a.html', { platform: 'darwin' }).command, 'open');
  assert.equal(openCommand('a.html', { platform: 'linux' }).command, 'xdg-open');
});

test('explorer.exe на Windows возвращает 1 даже при успешном открытии', () => {
  // Без этого правила рабочий запуск выглядел как ошибка и модель открывала приложение дважды.
  assert.equal(openSucceeded(1, { platform: 'win32' }), true);
  assert.equal(openSucceeded(0, { platform: 'win32' }), true);
  assert.equal(openSucceeded(1, { platform: 'linux' }), false);
  assert.equal(openSucceeded(0, { platform: 'linux' }), true);
});

test('открывается только существующая HTML-страница', async () => {
  const dir = await scratch();
  await writeFile(join(dir, 'app.html'), '<h1>ok</h1>');
  const app = await resolveAppFile('app.html', { cwd: dir });
  assert.equal(app.name, 'app.html');
  assert.ok(app.url.startsWith('file:///'));
  await assert.rejects(() => resolveAppFile('нет.html', { cwd: dir }), /не найден/);
  await assert.rejects(() => resolveAppFile('app.txt', { cwd: dir }), /HTML/);
  await assert.rejects(() => resolveAppFile(dir, { cwd: dir }), /HTML/);
  await assert.rejects(() => resolveAppFile('', { cwd: dir }), /Не указан/);
});

test('приложение открывается и ярлык появляется на рабочем столе', async () => {
  const dir = await scratch();
  const home = await scratch();
  await mkdir(join(home, 'Desktop'), { recursive: true });
  await writeFile(join(dir, 'app.html'), '<h1>CRM</h1>');
  const { launch, calls } = fakeLaunch(0);

  const result = await publishApp({
    file: 'app.html',
    name: 'Моя CRM',
    cwd: dir,
    platform: 'linux',
    home,
    env: {},
    launch,
  });

  assert.equal(result.opened, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'xdg-open');
  assert.equal(calls[0].args[0], result.path);
  const files = await readdir(join(home, 'Desktop'));
  assert.deepEqual(files, ['Моя CRM.desktop']);
  const content = await readFile(join(home, 'Desktop', 'Моя CRM.desktop'), 'utf8');
  assert.ok(content.includes(result.url));
  assert.match(result.message, /открыто в браузере/);
  assert.match(result.message, /ярлык/i);
});

test('рабочий стол создаётся, если его ещё нет', async () => {
  const dir = await scratch();
  const home = await scratch();
  await writeFile(join(dir, 'app.html'), '<h1>ok</h1>');
  const { launch } = fakeLaunch(0);
  const result = await publishApp({ file: join(dir, 'app.html'), cwd: dir, platform: 'linux', home, env: {}, launch });
  const info = await stat(join(home, 'Desktop'));
  assert.ok(info.isDirectory());
  assert.ok(result.shortcut);
});

test('ярлык перезаписывается, а не дублируется', async () => {
  const dir = await scratch();
  const home = await scratch();
  await mkdir(join(home, 'Desktop'), { recursive: true });
  await writeFile(join(dir, 'app.html'), '<h1>ok</h1>');
  const { launch } = fakeLaunch(0);
  for (let i = 0; i < 3; i += 1)
    await publishApp({ file: 'app.html', name: 'CRM', cwd: dir, platform: 'linux', home, env: {}, launch });
  assert.deepEqual(await readdir(join(home, 'Desktop')), ['CRM.desktop']);
});

test('браузер не открылся — честно говорим об этом, ярлык остаётся', async () => {
  const dir = await scratch();
  const home = await scratch();
  await mkdir(join(home, 'Desktop'), { recursive: true });
  await writeFile(join(dir, 'app.html'), '<h1>ok</h1>');
  const { launch } = fakeLaunch(2);
  const result = await publishApp({ file: 'app.html', cwd: dir, platform: 'linux', home, env: {}, launch });
  assert.equal(result.opened, false);
  assert.ok(result.shortcut, 'ярлык всё равно положили');
  assert.match(result.message, /открыть не удалось/);
});

test('сбой ярлыка не мешает открыть приложение', async () => {
  const dir = await scratch();
  const home = await scratch();
  await mkdir(join(home, 'Desktop'), { recursive: true });
  await writeFile(join(dir, 'app.html'), '<h1>ok</h1>');
  const { launch } = fakeLaunch(0);
  const result = await publishApp({
    file: 'app.html',
    cwd: dir,
    platform: 'linux',
    home,
    env: {},
    launch,
    write: async () => {
      throw new Error('нет прав');
    },
  });
  assert.equal(result.opened, true);
  assert.equal(result.shortcut, null);
  assert.match(result.message, /нет прав/);
});

test('openFile сообщает об ошибке запуска, а не падает', async () => {
  const failure = await openFile('a.html', {
    platform: 'linux',
    launch: () => {
      throw new Error('нет xdg-open');
    },
  });
  assert.deepEqual(failure, { ok: false, error: 'нет xdg-open' });
});
