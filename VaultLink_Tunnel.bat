@echo off
title VaultLink Webhook Tunnel (:8001 -> trycloudflare)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js was not found in PATH.
    echo Install Node.js LTS from https://nodejs.org/ and retry.
    pause
    exit /b 1
)

where cloudflared >nul 2>nul
if errorlevel 1 (
    echo [ERROR] cloudflared was not found in PATH.
    echo Install it via winget:
    echo   winget install --id Cloudflare.cloudflared
    pause
    exit /b 1
)

node scripts/tunnel.mjs
pause
