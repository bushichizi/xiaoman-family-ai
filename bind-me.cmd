@echo off
chcp 65001 >nul
cd /d "%~dp0"
node --disable-warning=ExperimentalWarning scripts/bind-me.js
pause
