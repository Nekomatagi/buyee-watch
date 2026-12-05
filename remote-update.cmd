@echo off
rem One time, at home: lets the console's Install button install updates (asks for admin once). "remote-update.cmd undo" removes it.
cd /d "%~dp0"
if /i "%1"=="undo" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\remote-update.ps1" -Undo
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\remote-update.ps1"
)
