import type { OverlayAction } from '../../shared/channels';
import type { AssistantStatus } from '../../shared/types';

declare global {
  interface Window {
    overlayBridge: {
      onStatus(listener: (s: AssistantStatus) => void): void;
      send(action: OverlayAction): void;
    };
  }
}

const bridge = window.overlayBridge;
const el = (id: string) => document.getElementById(id)!;
const card = el('card');

const TITLES: Record<AssistantStatus['state'], string> = {
  idle: 'Done',
  listening: 'Listening',
  thinking: 'Thinking',
  working: 'Working',
  confirm: 'Is this okay?',
};

/** Everything is set as plain text: words from the microphone or the AI are never markup. */
function put(id: string, text: string) {
  el(id).textContent = text;
  el(id).hidden = !text;
}

bridge.onStatus((s) => {
  card.dataset.state = s.state;
  put('title', s.state === 'idle' && !s.ok ? 'That did not work' : TITLES[s.state]);
  put('heard', s.heard ? `“${s.heard}”` : '');
  put('message', s.question?.question ?? s.message);
  put('detail', s.question?.detail ?? '');
  el('answer').hidden = s.state !== 'confirm';
  // While it works, clicks pass through this window, so a button there would not respond.
  el('stop').hidden = s.state !== 'listening';
  put(
    'hint',
    s.state === 'listening'
      ? 'Say what you need. It starts when you stop talking.'
      : s.state === 'confirm'
        ? 'Click, or say yes or no.'
        : s.state === 'working' || s.state === 'thinking'
          ? 'Press your shortcut again to stop.'
          : '',
  );
  bridge.send({ type: 'height', height: Math.ceil(card.getBoundingClientRect().height) + 16 });
});

el('yes').addEventListener('click', () => bridge.send({ type: 'yes' }));
el('no').addEventListener('click', () => bridge.send({ type: 'no' }));
el('stop').addEventListener('click', () => bridge.send({ type: 'stop' }));
bridge.send({ type: 'ready' });
