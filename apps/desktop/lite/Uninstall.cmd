@echo off
rem Removes the Voice Assistant, its settings and its speech files.
cd /d "%TEMP%"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\setup.ps1" -Action Uninstall %*
set RESULT=%ERRORLEVEL%
if "%VOICE_ASSISTANT_NOPAUSE%"=="" pause
exit /b %RESULT%
