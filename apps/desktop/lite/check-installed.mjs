// Used by CI on a real Windows machine: drives the installed assistant the way its page does,
// by voice, and checks what really happened to the computer.
//   node check-installed.mjs <app folder> <recording of "Switch to dark mode">
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const [app, wav] = process.argv.slice(2);
const child = spawn(process.execPath, [join(app, 'voice-assistant.mjs')], {
  env: { ...process.env, VOICE_ASSISTANT_NO_WINDOW: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (why) => {
  console.error(`FAILED: ${why}`);
  child.kill();
  process.exit(1);
};
setTimeout(() => fail('took too long'), 240_000).unref();
child.on('exit', () => fail('the assistant stopped'));

const url = await new Promise((resolve) => {
  createInterface({ input: child.stdout }).on('line', (l) => {
    if (l.startsWith('http://')) resolve(new URL(l));
  });
});
const headers = { 'X-Secret': url.hash.slice(1) };
const call = (name, body) =>
  fetch(`${url.origin}/${name}`, {
    method: 'POST',
    headers,
    body: ArrayBuffer.isView(body) ? body : JSON.stringify(body ?? null),
  });

let last = null;
let micOn = false;
const events = await fetch(`${url.origin}/events`, { method: 'POST', headers });
void (async () => {
  let rest = '';
  for await (const chunk of events.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      const m = JSON.parse(line);
      if (m.type === 'status') last = m;
      else {
        micOn = m.on;
        if (!m.on) await call('mic-stopped');
      }
    }
  }
})();
const until = async (what, ok) => {
  while (!ok()) await wait(200);
  console.log(`ok: ${what}`);
};
const dark = () =>
  /AppsUseLightTheme\s+REG_DWORD\s+0x0/.test(
    execFileSync('reg', [
      'query',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize',
    ]).toString(),
  );
const run = async (text) => {
  const before = last.status.history[0]?.id ?? 0;
  await call('run', text);
  await until(text, () => (last.status.history[0]?.id ?? 0) > before);
  const h = last.status.history[0];
  console.log(`   ${h.reply}`);
  return h;
};

await until('started', () => last !== null);
await run('Switch to light mode');
if (dark()) fail('light mode was not turned on');
if (!last.status.speechReady) await call('speech');
await until('speech downloaded', () => {
  if (last.download?.error) fail(last.download.error);
  return last.status.speechReady;
});

// Speak: the recording is sent in small pieces, as fast as a microphone would.
await call('toggle');
await until('listening', () => micOn);
const pcm = readFileSync(wav).subarray(44);
for (let i = 0; micOn && i < pcm.length; i += 3200) {
  await call('audio', pcm.subarray(i, i + 3200));
  await wait(95);
}
await until('heard', () => last.status.state === 'idle' && /dark/i.test(last.status.heard));
console.log(`   "${last.status.heard}" -> ${last.status.message}`);
if (!dark()) fail('dark mode was not turned on');

if (!(await run('Take a screenshot')).ok) fail('no screenshot');
if (!(await run('Open Notepad')).ok) fail('Notepad did not open');
if (!last.status.shortcutOk) fail('the shortcut was not registered');
const key = `sk-ant-${'test'.repeat(8)}`;
const answer = await call('key', key);
if (!answer.ok || (await answer.json()) !== true) fail(`key not saved (${answer.status})`);
await until('key saved', () => last.hasKey);
const saved = readFileSync(
  join(process.env.LOCALAPPDATA, 'Voice Assistant', 'settings.json'),
  'utf8',
);
if (saved.includes(key)) fail('the key was saved in the open');
await call('key', '');
console.log('Everything worked.');
child.removeAllListeners('exit');
child.kill();
process.exit(0);
