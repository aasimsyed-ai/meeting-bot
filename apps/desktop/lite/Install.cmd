@echo off
rem Installs the Voice Assistant for you only, then opens it.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\setup.ps1" -Action Install %*
set RESULT=%ERRORLEVEL%
if "%VOICE_ASSISTANT_NOPAUSE%"=="" pause
exit /b %RESULT%
