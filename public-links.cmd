@echo off
rem Makes the buttons in emails (Stop alerts / Normal / High) work from any phone (v0.7.35).
rem Uses Tailscale Funnel: only the /alerts pages get a public HTTPS address. Run it again any time.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\public-links.ps1"
pause
