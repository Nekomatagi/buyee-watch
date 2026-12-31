@echo off
rem Opens the console to YOUR devices only (iPhone, laptop) through Tailscale, at port 8443 (v0.7.37).
rem Not public: only devices signed in to your Tailscale can open it. Run it again any time.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\console-access.ps1"
pause
