@chcp 65001 >nul
@echo off
setlocal
rem Запуск pi из этого репозитория: перед стартом расширение синхронизируется
rem с рабочей копией, поэтому «старая версия» после инсталлятора не вернётся.
set "PATH=C:\nvm4w\nodejs;C:\Users\User\AppData\Roaming\npm;%PATH%"
cd /d "C:\Users\User\Documents\AI DIY Projects"
node "%~dp0install-local.mjs" --if-changed --quiet
if errorlevel 1 echo Не удалось синхронизировать pi-friendly: запускаю то, что установлено.
call "C:\Users\User\AppData\Roaming\npm\pi.cmd"
if errorlevel 1 pause
