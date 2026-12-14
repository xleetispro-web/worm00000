@echo off
setlocal enabledelayedexpansion

title WormGPT Production Server (Windows Server 2025)
cd /d "%~dp0"

echo ============================================================================
echo   WormGPT - Self-Contained Production Launcher (Windows Server 2025 VPS)
echo ============================================================================
echo.

REM 1. Check Node.js installation
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo         Download and install Node.js 22 LTS from https://nodejs.org/
    echo         Then close this window and run start-server.bat again.
    echo.
    pause
    exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODE_VER=%%v
echo [OK] Detected Node.js %NODE_VER%

REM 2. Ensure .env file exists (auto-create from .env.example on first run)
if not exist ".env" (
    if exist ".env.example" (
        copy /y ".env.example" ".env" >nul
        echo.
        echo [ACTION REQUIRED] Created a new ".env" file from ".env.example".
        echo   Please open ".env" in Notepad and paste your keys:
        echo     - VENICE_API_KEY   (your Venice AI API key)
        echo     - ADMIN_PASSWORD   (strong password for /admin)
        echo     - PORT             (3000 or 80)
        echo     - APP_URL          (e.g. http://YOUR_VPS_IP:3000 or https://yourdomain.com)
        echo.
        echo   Save ".env" and run start-server.bat again.
        echo.
        pause
        exit /b 0
    ) else (
        echo [ERROR] Neither ".env" nor ".env.example" was found in %cd%.
        pause
        exit /b 1
    )
)

REM 3. Install dependencies if node_modules is missing (or pass --reinstall)
if not exist "node_modules" (
    echo [1/3] Installing Node.js dependencies ^(npm install^)...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed. Check internet connection or Build Tools.
        pause
        exit /b 1
    )
) else if /i "%~1"=="--reinstall" (
    echo [1/3] Reinstalling dependencies ^(npm install^)...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
) else (
    echo [1/3] Dependencies already installed ^(run "start-server.bat --reinstall" to refresh^).
)

REM 4. Build production frontend if dist\index.html is missing (or pass --rebuild)
if not exist "dist\index.html" (
    echo [2/3] Building production frontend ^(npm run build^)...
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Frontend build failed.
        pause
        exit /b 1
    )
) else if /i "%~1"=="--rebuild" (
    echo [2/3] Rebuilding production frontend ^(npm run build^)...
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Frontend build failed.
        pause
        exit /b 1
    )
) else (
    echo [2/3] Production frontend bundle ready ^(run "start-server.bat --rebuild" after UI edits^).
)

REM 5. Launch single-port production Express + SQLite server
set NODE_ENV=production
echo [3/3] Starting WormGPT production server...
echo       Press Ctrl+C to stop the server.
echo ============================================================================
echo.

call npm run start:prod
set EXIT_CODE=%errorlevel%

echo.
echo [INFO] Server stopped with exit code %EXIT_CODE%.
pause
exit /b %EXIT_CODE%
