@echo off
rem Double-click to publish: pull -> rebuild -> commit (you type the message) -> push to GitHub.
rem Optional message:  publish.bat "blog: new post"
cd /d %~dp0
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0publish.ps1" %*
echo.
pause
