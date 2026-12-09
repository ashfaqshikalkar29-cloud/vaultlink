@echo off
setlocal enabledelayedexpansion
title VaultLink v0.1 (Web :3001 ^| API :8001 ^| AvighnaLink :2500)

cd /d "%~dp0"

echo.
echo  ============================================================
echo   VaultLink v0.1 — Obsidian Vault Launcher
echo   Frontend :3001  ^|  Backend API :8001  ^|  AvighnaLink :2500
echo  ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm is not installed or not in PATH.
  pause
  exit /b 1
)

for %%P in (3001 8001) do (
  for /f "tokens=5" %%A in ('netstat -ano ^| findstr /R /C:":%%P .*LISTENING"') do (
    if not "%%A"=="0" (
      echo [VaultLink] Clearing stale listener PID %%A on port %%P...
      taskkill /F /PID %%A >nul 2>nul
    )
  )
)

if not exist "node_modules" (
  echo [VaultLink] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

if not exist ".env.local" (
  echo [VaultLink] .env.local missing — running npm run env:sync...
  call npm run env:sync
  if errorlevel 1 (
    echo [ERROR] env:sync failed. Check .env.deploy.local.
    pause
    exit /b 1
  )
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:2500' -UseBasicParsing -TimeoutSec 2; exit 0 } catch { if ($_.Exception.Response) { exit 0 }; exit 1 }" >nul 2>nul
if errorlevel 1 (
  echo [VaultLink] AvighnaLink :2500 -^> OFFLINE ^(Dev Fallback active^)
) else (
  echo [VaultLink] AvighnaLink :2500 -^> ONLINE
)

echo [VaultLink] Starting browser readiness poller for http://localhost:3001 ...
start "" /B powershell -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -Uri 'http://localhost:3001/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process 'http://localhost:3001'; break } } catch {}; Start-Sleep -Seconds 1 }"

echo [VaultLink] Launching Web (:3001) and API (:8001)...
echo.
call npm run dev

echo.
echo [VaultLink] Process exited with code %ERRORLEVEL%.
pause
