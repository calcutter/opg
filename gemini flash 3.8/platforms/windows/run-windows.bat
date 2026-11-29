@echo off
REM OPG Windows Launcher
echo ======================================
echo  Starting OPG on Windows...
echo ======================================

cd /d "%~dp0..\.."

if not exist "node_modules" (
    call npm install
)

if not exist "dist" (
    call npm run build
)

start "" http://localhost:3000
call npx vite preview --port 3000
