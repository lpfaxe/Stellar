@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Harden state/ ACLs (Windows needs WRITE_DAC; the directory owner normally has it,
rem so no UAC prompt in the usual case). This NEVER blocks startup: if it cannot get
rem permission it prints a copy-pasteable command and exits 0.
rem See docs/guides/SECURITY_BASELINE.md ("secrets at rest").
node scripts\harden-state-acl.mjs --quiet
:loop
for %%A in ("state\bridge.err.log") do if %%~zA GTR 5242880 move /Y "state\bridge.err.log" "state\bridge.err.log.1" >nul 2>&1
node src\bridge.js 2>> "state\bridge.err.log"
set code=%errorlevel%
if not "%code%"=="0" echo [%date% %time%] bridge exited (code %code%)>> "state\bridge.err.log"
if "%code%"=="2" (
    echo [%date% %time%] bridge already running in another window. Exiting.
    pause
    exit /b 2
)
echo [%date% %time%] bridge exited (code %code%), restarting in 5 seconds...
timeout /t 5 /nobreak >nul
goto loop
