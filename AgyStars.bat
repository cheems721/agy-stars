@echo off
setlocal
title AgyStars - Antigravity Star Organizer

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH. Please install Node.js 20+ and try again.
  pause
  exit /b 1
)

echo Starting AgyStars dashboard...
node "%~dp0app\server.mjs" --open
if errorlevel 1 (
  echo.
  echo [ERROR] AgyStars exited with an error.
  pause
  exit /b 1
)
