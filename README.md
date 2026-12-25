# Meeting Assistant

A desktop app that turns any meeting into notes you can act on. Open it, press **Start taking notes**, press **Stop**, and a moment later you have a short summary, the decisions, action items with owners and due dates, open questions, risks, and a follow-up email ready to review.

It works the same with Microsoft Teams, Zoom, Google Meet, Slack huddles or anything else, because it listens on your computer instead of joining the call. Speech is turned into text on your computer. Nothing leaves it unless you choose Cloud AI.

![Meeting notes](docs/screenshots/05-summary.png)

## Current status

**Working beta, not yet released.** The full flow works end to end and is tested on Linux, Windows and macOS in CI. On Linux it is also tested through the real operating-system audio and window paths with a stand-in meeting app (the capture harness), including a ten-minute meeting run exactly as a user would. It has **not** been used on real Teams, Zoom, Meet or Slack calls on real Windows or Mac laptops yet, and installers are unsigned. See [docs/status.md](docs/status.md) and [docs/capture-validation.md](docs/capture-validation.md) for the honest details.

## Features

- **Capture any meeting**: your microphone and the meeting's audio, captured separately. Pause, resume, stop from the app, the tray or keyboard shortcuts. The app notices when a meeting starts and offers to take notes, but never starts on its own.
- **Live transcript on your computer** with speaker labels ("You", "Speaker 2", ...). Rename a speaker once and the notes follow. Names are never invented.
- **Notes you can trust**: every decision and task links to the words it came from ("Why?"). Decisions are marked confirmed only when someone agreed. Dates like "by Thursday" become real dates, and anything unclear is marked "Needs review" instead of guessed.
- **Follow-up email**: reviewed by you, opened in your own mail app. It warns about recipients outside your company and never sends anything by itself.
- **My Tasks** across all meetings: open, in progress, blocked, overdue, completed.
- **Search and ask** across meetings ("What do I owe?", "What did we decide about the vendor?"), with links to the source.
- **Recurring meetings**: what changed since last time.
- **Voice assistant (Windows, new)**: press Ctrl + Shift + Space and say what you need. It opens apps and websites, searches, changes settings, types and presses keys, all understood on your computer. With Smart control turned on, Claude can look at the screen and do bigger jobs with the mouse and keyboard. Off until you turn it on. See [docs/voice-assistant.md](docs/voice-assistant.md).
- **Privacy**: local by default, raw audio deleted after processing, delete a meeting or everything at any time, optional automatic deletion.
- **Sample meetings** (Acme Demo Corporation) to try everything without a real meeting.

| Home                                  | Live                                          | Tasks                                   | Ask                                 |
| ------------------------------------- | --------------------------------------------- | --------------------------------------- | ----------------------------------- |
| ![Home](docs/screenshots/03-home.png) | ![Live](docs/screenshots/09-live-capture.png) | ![Tasks](docs/screenshots/07-tasks.png) | ![Ask](docs/screenshots/08-ask.png) |

## Supported platforms

| Platform                              | Status                                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Windows 10/11 x64                     | First class. Meeting audio through Windows loopback, no driver needed.                                     |
| macOS 14.2+ (Apple silicon and Intel) | First class. Meeting audio through Core Audio taps (needs the Screen & System Audio Recording permission). |
| macOS 12 to 14.1                      | Microphone only; the app says so.                                                                          |
| Linux x64                             | Best effort (PulseAudio or PipeWire).                                                                      |

Details and what has and has not been tested: [docs/platform-support.md](docs/platform-support.md).

On Windows, the [`windows`](windows/README.txt) folder has double-click files to install, open (and find) and uninstall the app, with no administrator rights needed.

## Architecture overview

```
apps/desktop      Electron app: capture, speech engine, storage, UI, email, tray
packages/core     Meeting intelligence in plain TypeScript: transcript cleanup,
                  extraction (offline rules, or a local or cloud model), validation, email, search, Q&A
```

1. A hidden window captures the microphone and meeting audio (macOS: AudioTee) as 16 kHz audio.
2. A separate process runs on-device speech recognition (sherpa-onnx: Silero VAD, Parakeet v3 by default, WeSpeaker) and saves lines as they are spoken. The text of shared slides is read on the device from still pictures of the meeting window (never video, pictures never kept).
3. At Stop, the transcript goes through one structured extraction pass (offline rules by default; a local model server or Claude optionally), then a validator that drops anything without evidence.
4. Everything is stored in SQLite with full-text search, in your user data folder.

More: [docs/architecture.md](docs/architecture.md), decisions in [docs/architecture-decisions.md](docs/architecture-decisions.md).

## Prerequisites

- To use: Windows 10/11, macOS 12+ (14.2+ for meeting audio) or Linux x64. About 550 MB of disk for the one-time speech engine download (about 300 MB with the smaller Standard model).
- To build: Node.js 22.12+, pnpm 10 (`corepack enable`). On Linux, Electron's usual system libraries.

## Getting started (from source)

```bash
pnpm install
pnpm dev                 # run the app
```

In the app, choose **Explore with sample meetings** to look around, or **Try a sample meeting** on Home to watch notes being taken without a microphone. For real meetings, download the speech engine when asked (one time).

No paid service is needed. Notes are made by the offline engine by default. For AI-written notes at no cost, point Settings → Local AI server at a local model such as Ollama; Claude with your own key is also supported but optional. Details: [docs/ai-providers.md](docs/ai-providers.md).

## Testing

```bash
pnpm lint && pnpm format:check && pnpm typecheck
pnpm test          # 258 core + 105 desktop unit tests
pnpm eval          # AI quality gate on 16 annotated meetings (-- --holdout, -- --hard for the other sets)
pnpm e2e           # Playwright drives the real Electron app (Linux: xvfb-run -a pnpm e2e)
```

Real capture through the OS audio and window paths, with a stand-in meeting app (Linux): [tests/capture/README.md](tests/capture/README.md).

What each layer covers and the manual real-device checklist: [docs/test-plan.md](docs/test-plan.md). Latest numbers: [docs/test-results.md](docs/test-results.md).

## Building installers

```bash
pnpm package       # installers for the current OS in apps/desktop/release/<version>/
```

CI builds unsigned Windows, macOS and Linux installers on every push. Signing is a release-stage task; what it will need is in [docs/release-prerequisites.md](docs/release-prerequisites.md). Releases and auto-update: [docs/deployment.md](docs/deployment.md).

## Documentation

|                                                                                   |                                                           |
| --------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [Status](docs/status.md)                                                          | What works, what does not, release readiness              |
| [Capture validation](docs/capture-validation.md)                                  | Real meeting capture: audit, test matrix, what was tested |
| [Product requirements](docs/product-requirements.md)                              | What the product must do and where each item stands       |
| [Project plan](docs/project-plan.md)                                              | Milestones and backlog                                    |
| [Architecture](docs/architecture.md), [decisions](docs/architecture-decisions.md) | How it is built and why                                   |
| [Security and privacy](docs/security.md)                                          | Data, hardening, AI safety                                |
| [Test plan](docs/test-plan.md), [results](docs/test-results.md)                   | How it is tested and the numbers                          |
| [Bug log](docs/bug-log.md), [risk register](docs/risk-register.md)                | Known bugs and risks                                      |
| [Platform support](docs/platform-support.md), [deployment](docs/deployment.md)    | Where it runs and how it ships                            |
| [Open-source dependencies](docs/open-source-dependencies.md)                      | What we reuse and the licenses                            |
| [AI engines](docs/ai-providers.md)                                                | Offline, mock, local model and optional Claude            |
| [Release prerequisites](docs/release-prerequisites.md)                            | Production-only items: signing, costs, free alternatives  |
| [Project memory](docs/project-memory.md)                                          | Durable facts for contributors                            |

## Privacy and consent

Please let people know when you are taking notes. In some places everyone in a conversation must agree before it is recorded.
