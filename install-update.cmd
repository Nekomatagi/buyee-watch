@echo off
rem Installs the update Claude prepared (snapshot first, then copy, then restart). Asks for admin once.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\install-update.ps1"
