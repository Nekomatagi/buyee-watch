@echo off
rem Double-click to connect Gmail for the watch alerts.
cd /d "%~dp0"
node tools\get-gmail-token.js "" suebsamarnk@gmail.com
echo.
pause
