@echo off
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
node --disable-warning=ExperimentalWarning scripts/bind-member.js
set "result=%errorlevel%"
pause
exit /b %result%
