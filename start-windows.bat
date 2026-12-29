@echo off
title SuperMart Operations Manager Console - Localhost:8080
echo ========================================================
echo   Starting SuperMart Operations Console on Localhost...
echo ========================================================

where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  if not exist "%~dp0node_modules" (
    echo Installing Node packages...
    pushd "%~dp0"
    call npm install
    popd
  )
  start "" "http://localhost:8080"
  pushd "%~dp0"
  call npm start
  popd
) else (
  echo Launching with built-in Windows server ^(No Node.js required^)...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
)
pause
