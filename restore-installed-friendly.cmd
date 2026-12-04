@echo off
setlocal
set "EXT=%USERPROFILE%\.pi\agent\extensions"
set "TARGET=%EXT%\pi-friendly"
set "BACKUP=%USERPROFILE%\.pi\agent\backups\pi-friendly.backup-20261115-110042"
echo This restores the original installed pi-friendly (0.12.9).
echo Close pi before continuing.
pause
if not exist "%BACKUP%" (
  echo Backup not found: %BACKUP%
  pause
  exit /b 1
)
if exist "%TARGET%" rmdir /s /q "%TARGET%"
move "%BACKUP%" "%TARGET%"
if errorlevel 1 (
  echo Restore failed. Close pi and try again.
  pause
  exit /b 1
)
echo Restored. Old version is back at %TARGET%.
pause
