@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo.
echo [Stellar] sync to GitHub: main + tag + Release
echo.
node scripts\sync-github.mjs %*
if errorlevel 1 goto fail
echo.
echo Done. Press any key to close.
pause >nul
exit /b 0
:fail
echo.
echo Sync failed. Read the message above.
pause
exit /b 1
