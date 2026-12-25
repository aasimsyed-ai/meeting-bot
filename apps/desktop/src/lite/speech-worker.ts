import { parentPort, workerData } from 'node:worker_threads';
import { SpeechEngine } from '../main/transcription/engine';
import type { ModelPaths } from '../main/transcription/models';
import { wasmSherpa } from './sherpa-wasm';

export type ToWorker = { type: 'audio'; samples: Float32Array } | { type: 'flush'; id: number };
export type FromWorker =
  { type: 'ready' } | { type: 'text'; text: string } | { type: 'flushed'; id: number };

const port = parentPort!;
const send = (m: FromWorker) => port.postMessage(m);
const engine = await SpeechEngine.create(workerData as ModelPaths, {
  speakerLabels: false,
  numThreads: 1,
  sherpa: wasmSherpa(),
});
port.on('message', (m: ToWorker) => {
  const segments = m.type === 'audio' ? engine.push('mic', m.samples) : engine.flush();
  for (const s of segments) send({ type: 'text', text: s.text });
  if (m.type === 'flush') send({ type: 'flushed', id: m.id });
});
send({ type: 'ready' });
