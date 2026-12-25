VOICE ASSISTANT FOR WINDOWS
===========================

Install or update: open PowerShell, paste this line and press Enter.

irm https://raw.githubusercontent.com/aasimsyed-ai/meeting-bot/claude/practical-wozniak-epjmbn/windows/get-voice-assistant.ps1 | iex

If you already have this folder from git, double-click Install.cmd instead.
No administrator rights are needed.

1. A window opens. Choose Download (one time, about 250 MB).
2. Press Ctrl + Shift + Space anywhere and speak. Allow the microphone the first time.

Next time, use the "Voice Assistant" icon on your desktop. Keep its window open or
minimized: closing it turns the assistant off.

What is in here: readable scripts only. They run in Node.js (downloaded from nodejs.org,
checked, and signed by its makers), Microsoft Edge and Windows PowerShell, so Windows
Smart App Control can stay on.

To remove everything, double-click Uninstall.cmd in %LOCALAPPDATA%\Voice Assistant.
