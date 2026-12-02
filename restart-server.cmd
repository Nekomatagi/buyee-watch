@echo off
rem Double-click to restart the watch server (reads .env and the code again).
rem It asks for admin once (Yes on the Windows prompt): the server runs "before sign-in",
rem where a normal window is not allowed to stop it.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File windows\restart.ps1
