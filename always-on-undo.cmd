@echo off
rem Puts back every PC setting that always-on.cmd changed. Asks for admin.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\always-on.ps1" -Undo
echo.
pause
