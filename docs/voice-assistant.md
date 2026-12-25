# Voice assistant (Windows)

Say what you need and the app does it on your PC.

![The Assistant page](screenshots/16-assistant.png)

## Set up

1. Open the app and choose **Assistant** on the left.
2. Turn on **Voice assistant**. If it asks for a speech download, choose **Download** (one time, about 250 MB). If you already have the speech engine for meetings, it uses that.
3. Press **Ctrl + Shift + Space** anywhere and speak. It starts when you stop talking.

Press the shortcut again to stop. The first command takes a few seconds longer while the speech engine starts.

## If Windows Smart App Control blocks the app

Use the script edition. It does the same things without a program file of its own: signed Node.js runs it, Edge shows its window, and Windows PowerShell does the work. Leave Smart App Control on. Open PowerShell and paste:

```powershell
irm https://raw.githubusercontent.com/aasimsyed-ai/meeting-bot/claude/practical-wozniak-epjmbn/windows/get-voice-assistant.ps1 | iex
```

Then choose **Download** in its window. It covers the voice assistant only, not meeting notes. Settings, logs and speech files are in `%LOCALAPPDATA%\Voice Assistant`, with an `Uninstall.cmd` that removes them all.

Its source is `apps/desktop/src/lite` and `apps/desktop/lite`. After changing it, run `pnpm --filter @meeting-assistant/desktop build:lite`, which also refreshes the ready copy in `windows/voice-assistant`. CI installs and uses it by voice with Microsoft's sample Smart App Control policy enforced, and first checks that an unsigned program is blocked.

## What it understands on its own (free, on your PC)

- Open and close apps, switch between windows, minimize and maximize
- Open websites, and search Google, YouTube, Maps, Wikipedia or Amazon
- Open any common page of Windows Settings ("open display settings")
- Volume, brightness, dark mode, Bluetooth and Wi-Fi
- Type what you say, press keys, copy, paste, undo, save, new tab, scroll
- Play, pause and skip music
- Screenshots, lock, sleep, restart, shut down
- Start and stop meeting notes

You can join commands: "Open Chrome and search for flights to Dubai".

## Smart control (optional)

For anything else, turn on **Smart control** and add your own Claude API key from https://platform.claude.com. Claude then looks at your screen and uses the mouse and keyboard, step by step. It costs a little credit per job, and pictures of your screen are sent to Claude while it works.

It should ask before it sends, buys or deletes anything, but it can make mistakes, so keep an eye on it. Do not leave passwords or private things on the screen while it works. Move the mouse or press the shortcut to take over.

## Hands-free (optional)

Turn on **Hands-free** and say "Hey computer, open Spotify". The microphone stays on, but the listening happens on your PC and nothing is kept.

## Limits

- English commands
- The main screen only
- Programs running as administrator, and the Windows permission pop-up, cannot be controlled
