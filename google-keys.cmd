@echo off
rem Google keys: install a new key (drag the downloaded client_secret JSON here, or just double-click),
rem check the keys in use, and delete old key files.
cd /d "%~dp0"
node tools\google-keys.js "%~1"
echo.
pause
