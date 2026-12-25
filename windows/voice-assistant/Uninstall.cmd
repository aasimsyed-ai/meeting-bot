@echo off
rem Removes the Voice Assistant, its settings and its speech files.
rem One line on purpose: this file is among those being removed. "goto" stops Windows looking for it.
cd /d "%TEMP%" & powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\setup.ps1" -Action Uninstall & (if "%VOICE_ASSISTANT_NOPAUSE%"=="" pause) & (goto) 2>nul & exit /b 0
