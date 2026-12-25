import { useEffect, useState, type ReactNode } from 'react';
import { Mic, Square } from 'lucide-react';
import { ApiError, call } from '../api';
import { useApp } from '../App';
import { useAppEvent } from '../lib/hooks';
import { Notice, Switch, useToast } from '../components/ui';
import { ModelNotice, mb } from './shared';
import {
  ASSISTANT_SHORTCUTS,
  type AssistantSettings,
  type AssistantShortcut,
  type AssistantStatus,
} from '../../shared/types';

const EXAMPLES = [
  'Open Chrome and search for flights to Dubai',
  'Turn on Bluetooth',
  'Set the volume to 30',
  'Open display settings',
  'Type hello, how are you',
  'Close Notepad',
  'Take a screenshot',
  'Start taking notes',
];

const SMART_EXAMPLES = [
  'Find the invoice PDF in my downloads and open it',
  'Write a reply to this email saying I will join at three',
  'Make the mouse pointer bigger',
];

const pretty = (s: string) => s.replace('Control', 'Ctrl').replaceAll('+', ' + ');

function Row({ title, hint, children }: { title: string; hint: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="text">
        <div style={{ fontWeight: 550 }}>{title}</div>
        <div className="hint">{hint}</div>
      </div>
      {children}
    </div>
  );
}

export function AssistantView() {
  const { settings, updateSettings, refreshInfo, model } = useApp();
  const toast = useToast();
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [command, setCommand] = useState('');
  const [key, setKey] = useState('');
  const a = settings.assistant;

  useEffect(() => void call('assistant:status').then(setStatus), []);
  useAppEvent((e) => {
    if (e.type === 'assistant') setStatus(e.status);
    else if (e.type === 'model' && !e.status.downloading)
      void call('assistant:status').then(setStatus);
  });

  const save = async (patch: Partial<AssistantSettings>) => {
    try {
      await updateSettings({ assistant: patch });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save that setting.', 'error');
    }
  };

  const saveKey = async () => {
    const r = await call('settings:setClaudeKey', key);
    toast(r.message, r.stored ? 'success' : 'warning');
    if (r.stored) setKey('');
    refreshInfo();
    await updateSettings({});
  };

  if (!status) return <div className="page page-narrow" aria-busy="true" />;
  const busy = status.state !== 'idle';

  return (
    <div className="page page-narrow">
      <header className="page-header">
        <div>
          <h1>Assistant</h1>
          <p className="sub">Say what you need and it does it on this computer.</p>
        </div>
      </header>

      {!status.supported && (
        <Notice tone="info">The voice assistant works on Windows for now.</Notice>
      )}

      {status.supported && (
        <div className="stack">
          <div className="card">
            <Row
              title="Voice assistant"
              hint="Opens apps and websites, changes settings, types and presses keys when you ask."
            >
              <Switch
                label="Voice assistant"
                checked={a.enabled}
                onChange={(v) => void save({ enabled: v })}
              />
            </Row>
          </div>

          {a.enabled && (
            <>
              {!status.speechReady &&
                (model.downloading ? (
                  <ModelNotice compact />
                ) : (
                  <Notice
                    tone={model.error ? 'warning' : 'accent'}
                    action={
                      <button
                        className="btn btn-sm"
                        onClick={() => void call('assistant:getSpeech')}
                      >
                        {model.error ? 'Try again' : 'Download'}
                      </button>
                    }
                  >
                    {model.error ??
                      `To understand your voice on this computer, it needs a one-time download (${mb(251_000_000)}).`}
                  </Notice>
                ))}
              {!status.shortcutOk && (
                <Notice tone="warning">
                  Another program already uses {pretty(a.shortcut)}. Pick a different shortcut
                  below.
                </Notice>
              )}

              <section className="card card-body stack" aria-label="Talk">
                <div className="row">
                  <button
                    className={`btn btn-lg ${busy ? 'btn-danger' : 'btn-primary'}`}
                    disabled={!busy && !status.speechReady}
                    onClick={() => void call(busy ? 'assistant:stop' : 'assistant:toggle')}
                  >
                    {busy ? <Square size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
                    {busy ? 'Stop' : 'Talk'}
                  </button>
                  <span className="muted small">
                    Or press <span className="kbd">{pretty(a.shortcut)}</span> anywhere, then speak.
                    {status.handsFree && ' Listening for “Hey computer”.'}
                  </span>
                </div>
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!command.trim() || busy) return;
                    void call('assistant:run', command.trim());
                    setCommand('');
                  }}
                >
                  <label htmlFor="assistant-command" className="sr-only">
                    Type a command
                  </label>
                  <input
                    id="assistant-command"
                    className="input"
                    style={{ flex: 1 }}
                    maxLength={1000}
                    placeholder="Or type it here"
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                  />
                  <button className="btn" type="submit" disabled={busy || !command.trim()}>
                    Do it
                  </button>
                </form>
                <div role="status">
                  {status.heard && <div className="small muted">“{status.heard}”</div>}
                  {status.message && <div>{status.message}</div>}
                </div>
                {status.question && (
                  <div className="stack">
                    {status.question.detail && (
                      <pre className="assistant-detail">{status.question.detail}</pre>
                    )}
                    <div className="row">
                      <button
                        className="btn btn-primary"
                        onClick={() => void call('assistant:confirm', true)}
                      >
                        Yes, go ahead
                      </button>
                      <button className="btn" onClick={() => void call('assistant:confirm', false)}>
                        No
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="section" aria-label="How it works">
                <h2 className="section-title">How it works</h2>
                <div className="card">
                  <Row title="Shortcut" hint="Press once to talk. Press again to stop it.">
                    <select
                      className="select"
                      aria-label="Shortcut"
                      style={{ width: 200 }}
                      value={a.shortcut}
                      onChange={(e) => void save({ shortcut: e.target.value as AssistantShortcut })}
                    >
                      {ASSISTANT_SHORTCUTS.map((s) => (
                        <option key={s} value={s}>
                          {pretty(s)}
                        </option>
                      ))}
                    </select>
                  </Row>
                  <Row
                    title="Hands-free"
                    hint="Say “Hey computer” and your command. The microphone stays on, and what it hears is checked on this computer and not kept. It rests while meeting notes are being taken."
                  >
                    <Switch
                      label="Hands-free"
                      checked={a.handsFree}
                      onChange={(v) => void save({ handsFree: v })}
                    />
                  </Row>
                  <Row title="Speak answers" hint="Says out loud what it did or needs to ask.">
                    <Switch
                      label="Speak answers"
                      checked={a.speak}
                      onChange={(v) => void save({ speak: v })}
                    />
                  </Row>
                  <Row
                    title="Smart control"
                    hint="For bigger jobs, Claude looks at your screen and uses the mouse and keyboard. While it works, your command and pictures of your screen are sent to Claude, and it uses credit on your own key. Move the mouse or press the shortcut to stop it."
                  >
                    <Switch
                      label="Smart control"
                      checked={a.smart}
                      onChange={(v) => void save({ smart: v })}
                    />
                  </Row>
                  {a.smart && !settings.ai.hasClaudeKey && (
                    <div className="setting-row">
                      <form
                        className="row"
                        style={{ flex: 1 }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void saveKey();
                        }}
                      >
                        <label htmlFor="assistant-key" className="sr-only">
                          Claude API key
                        </label>
                        <input
                          id="assistant-key"
                          className="input"
                          style={{ flex: 1 }}
                          type="password"
                          autoComplete="off"
                          placeholder="Claude API key (sk-ant-…)"
                          value={key}
                          onChange={(e) => setKey(e.target.value)}
                        />
                        <button className="btn" type="submit" disabled={!key.trim()}>
                          Save key
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              </section>

              <section className="section" aria-label="Things to try">
                <h2 className="section-title">Things to try</h2>
                <div className="card card-body">
                  <ul className="assistant-examples">
                    {EXAMPLES.map((x) => (
                      <li key={x}>“{x}”</li>
                    ))}
                    {a.smart && SMART_EXAMPLES.map((x) => <li key={x}>“{x}”</li>)}
                  </ul>
                </div>
              </section>

              {status.history.length > 0 && (
                <section className="section" aria-label="Recent">
                  <h2 className="section-title">Recent</h2>
                  <p className="small muted">Forgotten when you close the app.</p>
                  <div className="card">
                    {status.history.map((h) => (
                      <div key={h.id} className="setting-row">
                        <div className="text">
                          <div style={{ fontWeight: 550 }}>{h.heard}</div>
                          <div className="hint">{h.reply}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
