@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
if not exist node_modules\openclaw\package.json (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1"
  if errorlevel 1 (pause & exit /b 1)
)
node src/web/server.js --open
if errorlevel 1 pause
