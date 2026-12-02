@echo off
rem Same as google-keys.cmd (kept for the old name).
cd /d "%~dp0"
node tools\google-keys.js "%~1"
echo.
pause
