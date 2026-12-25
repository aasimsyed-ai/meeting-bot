const secret = location.hash.slice(1);
const $ = (id) => document.getElementById(id);
const pretty = (s) => s.replace('Control', 'Ctrl').replaceAll('+', ' + ');

async function call(name, body, raw = false) {
  const res = await fetch(`/${name}`, {
    method: 'POST',
    headers: { 'X-Secret': secret },
    body: raw ? body : JSON.stringify(body ?? null),
  });
  return res.ok ? res.json() : null;
}

// ------------------------------------------------------------------ microphone

let mic = null;
let sending = Promise.resolve();
let turn = Promise.resolve();

async function micOn() {
  if (mic) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.audioWorklet.addModule('/mic.js');
    const node = new AudioWorkletNode(ctx, 'mic');
    node.port.onmessage = (e) => {
      sending = sending.then(() => call('audio', e.data, true)).catch(() => undefined);
    };
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
    await ctx.resume();
    mic = { stream, ctx };
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    await call('mic-failed', err.name === 'NotAllowedError');
  }
}

async function micOff() {
  const was = mic;
  mic = null;
  was?.stream.getTracks().forEach((t) => t.stop());
  await was?.ctx.close();
  await sending;
  await call('mic-stopped');
}

// ------------------------------------------------------------------ showing

const LABELS = {
  listening: 'Listening',
  thinking: 'Working',
  working: 'Working',
  confirm: 'Is this okay?',
};

function show({ status, settings, hasKey, download }) {
  const busy = status.state !== 'idle';
  $('talk').textContent = busy ? `${LABELS[status.state]}... (click to stop)` : 'Talk';
  $('talk').disabled = !busy && !status.speechReady;
  $('heard').textContent = status.heard ? `"${status.heard}"` : '';
  $('message').textContent = status.message;
  $('question').hidden = !status.question;
  $('detail').textContent = status.question?.detail ?? '';
  $('detail').hidden = !status.question?.detail;
  $('shortcut-hint').textContent = status.shortcutOk
    ? `Or press ${pretty(settings.shortcut)} anywhere, then speak.`
    : `Another program already uses ${pretty(settings.shortcut)}. Pick a different shortcut below.`;
  $('get').hidden = status.speechReady;
  const loading = download && !download.error;
  $('get-text').textContent =
    download?.error ??
    (loading
      ? `Downloading: ${Math.round(download.progress * 100)}%`
      : 'To understand your voice on this PC, it needs a one-time download (about 250 MB).');
  $('get-bar').hidden = !loading;
  $('get-bar').value = download?.progress ?? 0;
  $('get-button').hidden = Boolean(loading);
  $('get-button').textContent = download?.error ? 'Try again' : 'Download';
  $('shortcut').value = settings.shortcut;
  for (const id of ['handsFree', 'speak', 'smart']) $(id).checked = settings[id];
  $('key-form').hidden = !settings.smart || hasKey;
  $('forget').hidden = !hasKey;
  $('recent').hidden = status.history.length === 0;
  $('history').replaceChildren(
    ...status.history.map((h) => {
      const li = document.createElement('li');
      const small = document.createElement('small');
      small.textContent = h.reply;
      li.append(h.heard, small);
      return li;
    }),
  );
}

for (const s of ['Control+Shift+Space', 'Control+Alt+Space', 'Control+Shift+A', 'F9'])
  $('shortcut').append(new Option(pretty(s), s));
$('shortcut').onchange = (e) => call('settings', { shortcut: e.target.value });
for (const id of ['handsFree', 'speak', 'smart'])
  $(id).onchange = (e) => call('settings', { [id]: e.target.checked });
$('talk').onclick = () => call('toggle');
$('yes').onclick = () => call('confirm', true);
$('no').onclick = () => call('confirm', false);
$('get-button').onclick = () => call('speech');
$('forget').onclick = () => call('key', '');
$('command').onsubmit = (e) => {
  e.preventDefault();
  const text = $('text').value.trim();
  if (text) call('run', text);
  $('text').value = '';
};
$('key-form').onsubmit = async (e) => {
  e.preventDefault();
  const ok = await call('key', $('key').value);
  if (ok) $('key').value = '';
  else $('message').textContent = 'That does not look like a Claude key. It starts with sk-ant-.';
};

const res = await fetch('/events', { method: 'POST', headers: { 'X-Secret': secret } });
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
let rest = '';
for (;;) {
  const { value, done } = await reader.read().catch(() => ({ done: true }));
  if (done) break;
  const lines = (rest + value).split('\n');
  rest = lines.pop();
  for (const line of lines) {
    const m = JSON.parse(line);
    if (m.type === 'mic') turn = turn.then(m.on ? micOn : micOff).catch(() => undefined);
    else show(m);
  }
}
$('talk').disabled = true;
$('message').textContent = 'The assistant has stopped. Close this window and open it again.';
