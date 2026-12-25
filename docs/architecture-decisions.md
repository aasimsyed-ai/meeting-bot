# Architecture decisions

Short records of decisions that shape the product. Newest last. Each one says what we chose, why, and what we gave up.

## ADR-001: Local-first desktop app, no platform APIs for the core flow

**Decision.** Notes come from what the user's own computer can hear and see (system audio, microphone, optional screen keyframes). Teams, Zoom, Google Meet and Slack APIs are not required for note taking.

**Why.** It works the same on every platform, needs no admin approval or paid API tiers, and matches the user's mental model: "open the app, start taking notes".

**Trade-off.** No native transcripts or attendee lists unless the user adds them. Calendar and platform adapters can be added later behind small interfaces.

## ADR-002: Electron for the desktop shell

**Options considered.** Electron, Tauri (Rust + webview), native apps per OS.

**Decision.** Electron 44 with electron-vite and electron-builder.

**Why.**

- System audio on Windows works through Chromium's WASAPI loopback (`setDisplayMediaRequestHandler` with `audio: 'loopback'`), with no native code.
- Microphone, screen thumbnails, tray, notifications, safe credential storage (`safeStorage`) and auto-update (`electron-updater`) are built in.
- Playwright can drive the real app on Linux, Windows and macOS in CI.
- One TypeScript codebase for UI, capture orchestration and AI.

**Trade-off.** Larger installer (~100 MB) than Tauri. Meetily shows Tauri + Rust works well, but it needs native audio code per OS that we would have to write and maintain.

## ADR-003: macOS system audio through Core Audio taps (AudioTee), not Chromium loopback

**Research.** Electron's macOS loopback only captures audio when Electron's own system picker drives capture. With a custom source it creates a track that never produces data (electron/electron#52738, open). AudioTee (MIT) wraps Apple's Core Audio taps API (macOS 14.2+) in a small Swift binary and streams PCM.

**Decision.** macOS 14.2+: AudioTee child process. Windows: Chromium WASAPI loopback. Linux: Chromium PulseAudio/PipeWire loopback (best effort). If system audio is unavailable, capture continues from the microphone and the app says so plainly.

**Trade-off.** One more binary to sign on macOS. macOS 13 and older cannot capture system audio in this version.

## ADR-004: sherpa-onnx for on-device speech (VAD, recognition, speaker labels)

**Options considered.** whisper.cpp bindings, transformers.js, cloud speech APIs, sherpa-onnx.

**Decision.** `sherpa-onnx-node` (Apache-2.0). One package gives voice activity detection (Silero), offline recognition (Moonshine, Whisper, Parakeet) and speaker embeddings, with prebuilt N-API binaries for Windows, macOS and Linux.

**Measured in this repo's spike** (4-core Linux container, 2 threads, 15.8 s synthetic meeting):

| Model                                | Download | Speed           | Result                |
| ------------------------------------ | -------- | --------------- | --------------------- |
| Moonshine tiny (int8)                | 108 MB   | ~6x real time   | Some word errors      |
| Moonshine base (int8)                | 251 MB   | ~10x real time  | Perfect on the sample |
| Parakeet TDT v3 (int8, 25 languages) | 487 MB   | ~7.5x real time | One dropped phrase    |

Default: Moonshine base (English). Multilingual option: Parakeet v3. Speaker labels come from online clustering of speaker embeddings (WeSpeaker ResNet34), which separated the two synthetic voices in the spike. Four voices needed a second pass (ADR-011).

**Trade-off.** Models are downloaded once (about 280 MB total by default). No cloud speech in the MVP.

## ADR-005: One structured AI pass plus a deterministic validator

**Decision.** Transcript, normalize, extract (one schema-constrained call), validate, summarize, draft email. No agents. Two interchangeable extractors:

- **Claude** (`claude-opus-5`, structured outputs, server-side refusal fallbacks) for best quality.
- **Rules** (offline, deterministic) for private mode, demo mode, tests and as the automatic fallback.

The validator is the hallucination guard: items without transcript evidence are dropped, unsupported owners and deadlines are cleared and marked "Needs review", injected instructions are rejected, and superseded decisions are demoted. The follow-up email is composed from validated notes by code, not by the model.

**Why.** A false action item is worse than a missing one. Validation in code is testable and model-independent.

## ADR-006: Long meetings are chunked, cached and synthesized

Transcripts up to about 150k characters (roughly 2.5 hours) go in one request. Longer ones are split with overlap. Each part's result is cached by content hash, and a small synthesis call merges the structured parts. Re-running analysis never re-sends unchanged parts.

## ADR-007: SQLite with FTS5 for storage and search (not PostgreSQL)

**Evaluated.** PostgreSQL full-text search (and PGlite), SQLite FTS5, a vector database.

**Decision.** SQLite with FTS5 through Node's built-in `node:sqlite` in the Electron main process. No vector database.

**Why.** A local-first app should not need a database server. FTS5 with BM25 ranking is fast enough for years of meetings. Search input is reduced to quoted literal terms, so users cannot inject FTS syntax. Semantic search can be added later if keyword search proves insufficient.

## ADR-008: Email is drafted in the app and sent by the user's own mail app

**Decision.** The default is "Open in your email app" (a `mailto:` draft with recipients, subject and body), plus "Copy". A mock provider records drafts for tests and demo mode and is always labelled as not sent. Gmail and Microsoft Graph adapters sit behind an `EmailProvider` interface and need OAuth client registrations to enable.

**Why.** No SMTP setup, no stored mail passwords, and the user always reviews and presses Send themselves. The app never claims an email was sent when it only opened a draft.

## ADR-009: Access policy in the core, even though the app is single-user today

Every meeting has a tenant and an owner. Reads and writes in the desktop data layer go through the same `can(principal, meeting, permission)` policy that a future sync server would use. This keeps data boundaries correct from day one without building a server now.

## ADR-010: Screen context as selective OCR of keyframes, never video

**Decision.** When screen context is on, the app samples the meeting window every few seconds, keeps a frame only when it changes noticeably (perceptual hash), runs OCR on kept frames, stores the text with a timestamp, and discards the image. Screen text is secondary evidence and is fenced as untrusted data in prompts.

**Why.** Understanding slides and dashboards is useful; recording video is costly, risky and out of scope.

## ADR-011: Speaker labels in two passes (live, then end of meeting)

**Measured.** On a synthetic four-voice meeting, cosine similarity between WeSpeaker embeddings of the same speaker went as low as 0.743, while two different speakers reached 0.806. No single threshold separates them on short segments, and a greedy online pass with 0.5 merged four people into two.

**Decision.** Live: online clustering at 0.72 so the transcript shows reasonable labels while the meeting runs. At Stop: average-linkage clustering (Lance-Williams update) over all meeting-audio segments at 0.75, capped at 400 core segments, then the transcript is relabelled. Labels the user has already renamed are never overwritten. The microphone channel is always "You".

**Result.** Four speakers found with purity 1.0 on the sample meeting. Real multi-person calls with similar voices, background noise or crosstalk have not been measured yet.

**Trade-off.** Labels can change once when the meeting ends. The UI shows the final labels after processing, and the notes are built from them.

## ADR-012: Speech buffers are copied inside Electron

Electron's V8 build forbids external array buffers. sherpa-onnx returns audio and embeddings as external buffers by default, which fails with "External buffers are not allowed" and silently stopped live transcription. The engine calls `vad.front(false)` and `extractor.compute(stream, false)` so results are copied into normal buffers. The real-audio E2E test covers this path.

## ADR-013: Sandboxed preloads are single files

A sandboxed preload can only `require` a few built-in modules, so a shared chunk (for example `chunks/channels-*.js`) makes the preload fail and the UI never gets its bridge. Both preloads are bundled as standalone CommonJS files. The capture preload inlines its two channel names, and a unit test checks they match the shared definitions and that no preload imports a chunk. electron-vite's `isolatedEntries` would do this automatically but crashes without a TTY in 5.0.0.

## ADR-014: No custom single-instance recovery on Windows

**Investigated.** The Windows crash test failed because relaunching after a "crash" reported that the app was already running. Leftover helper processes seemed to hold the single-instance lock, so a recovery path was built (a heartbeat file, then ending the dead instance's helpers).

**Found.** The heartbeat showed the old instance still alive: on Windows the process Playwright returns is not the app's main process, so the test never crashed the app. Once the test killed the real main process, the relaunch got the lock at once (5.1 s test, same as Linux) and the recovery path never ran.

**Decision.** Use Electron's single-instance lock as is. The recovery code was removed rather than kept "just in case", because code that ends processes should not ship on a disproven premise. A launch that is refused the lock says so on stderr.

## ADR-015: Free-first AI providers

**Decision.** The notes engine is an `Extractor`: the offline rules engine by default, or `LlmExtractor` with a provider. Providers: a deterministic mock (tests and development), any OpenAI-compatible server (free local models through Ollama, llama.cpp, LM Studio or vLLM), and Claude as an optional extra. All share one prompt, schema check, chunking, cache and the same validator, and any failure falls back to the offline engine.

**Why.** The product must work end to end with no paid service. A missing key means a local or mock implementation, never a blocked project. Tests of the AI path must be deterministic and free, so the mock replays recorded reference outputs and can be scripted to return hostile or broken output.

**Trade-off.** The offline engine is conservative, and real model quality (local or cloud) is not measured yet. Local models need a few GB of disk and a reasonably fast computer.

## ADR-016: Read slides, never record video

**Decision.** While notes are being taken, the app takes a small still picture of the meeting window every 3 seconds and reads its text on the device (tesseract.js) only when part of the window has new, settled content. Only the text is stored. Moving parts such as webcam tiles are ignored. The same watcher notices when the meeting window closes and suggests stopping; it never stops by itself.

**Why.** Slides carry names, dates and numbers that help people check their notes, but video would be heavy, intrusive and unnecessary. Reading only on change keeps CPU use low (about half a second per slide).

**Trade-off.** Text is secondary context: the offline engine does not create tasks or decisions from it. Screen reading needs the Screen Recording permission on macOS and has only been tested on Linux.

## ADR-017: Parakeet v3 is the default speech model

**Decision.** New installs use Parakeet v3 (int8) instead of Moonshine base. Moonshine base and tiny stay as smaller options.

**Why.** On the capture harness, Moonshine misheard "QA" every time and "firewall" in one of three captures, which changed tasks; Parakeet got those right in most runs and had a lower word error rate (1.9% against 3.5% on a four-voice meeting). Both are free and run on the device.

**Trade-off.** A bigger one-time download (487 MB compressed instead of 251 MB) and about twice the CPU; still about 4.7 times faster than real time on 2 threads. Existing installs keep their choice.

## ADR-018: Honest capture state and self-recovery

**Decision.** The capture session reports whether audio is actually arriving; the live screen, sidebar and tray share one headline and never say "Taking notes" when nothing is heard. Lost sources are restarted automatically with backoff and on any audio device change, and "Try again" restarts them on request. Meeting audio is captured without Chromium's voice processing.

**Why.** Found by the capture audit and harness: the app could claim to take notes while hearing nothing, could not recover a source mid-meeting, and captured loopback audio almost silent because of default voice processing.

## ADR-019: Voice assistant on Windows

**Decision.** The app can do things on the computer by voice. Everyday commands are matched by fixed rules on the device and only run when every part is understood. Anything else goes to Claude (the user's own key) only when Smart control is on, using screenshots, mouse and keyboard. Windows is driven through one PowerShell helper script instead of a native module. The assistant is off by default.

**Why.** Rules are instant, free, private and predictable, which suits most daily commands. Bigger jobs need something that can see the screen. A script that uses only what Windows ships needs no compiler, no extra dependency and can be read by anyone.

**Trade-off.** The rules know a limited set of phrases, in English. Only the main screen is used. Programs running as administrator cannot be controlled. Asking before clicks that send, buy or delete relies on the model following its instructions; scripts, restart and shut down are always held by the app itself until the user says yes.

## ADR-020: A script edition of the voice assistant for Smart App Control

**Context.** Windows Smart App Control blocks our unsigned app, has no allow button for one app, and signing costs money.

**Decision.** The assistant also ships as a folder of scripts. Signed Node.js runs the same assistant code, Edge shows a page served on 127.0.0.1, Windows PowerShell does the work, and speech recognition is the WebAssembly build of the same engine. Every request to the local page needs a secret made at each start, plus the right host and origin.

**Consequences.** Nothing unsigned has to run and Smart App Control stays on. It covers the voice assistant only. The built copy is kept in the repository so installing needs no build tools, and CI checks that it matches its source. CI also installs and uses it under Microsoft's sample Smart App Control policy, which is close to, but not the same as, the one on a person's PC.
