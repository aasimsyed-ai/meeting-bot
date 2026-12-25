// Speaks one short command into a WAV file for the assistant's voice test.
//   node scripts/synth-command.mjs <tts-model-dir> <out.wav> [text]
import { createRequire } from 'node:module';
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');

const [dir, out, text = 'Set the volume to thirty.'] = process.argv.slice(2);
if (!dir || !out) {
  console.error('usage: node scripts/synth-command.mjs <tts-model-dir> <out.wav> [text]');
  process.exit(1);
}
const tts = new sherpa.OfflineTts({
  model: {
    vits: {
      model: `${dir}/en_US-libritts_r-medium.onnx`,
      tokens: `${dir}/tokens.txt`,
      dataDir: `${dir}/espeak-ng-data`,
      noiseScale: 0.0001,
      noiseScaleW: 0.0001,
    },
    numThreads: 2,
  },
  maxNumSentences: 1,
});
const a = tts.generate({ text, sid: 10, speed: 1 });
const speech = new sherpa.LinearResampler(tts.sampleRate, 16000).flush(a.samples);
// One second of quiet before, twenty after, like a person who stops talking.
const all = new Float32Array(16000 * 21 + speech.length);
all.set(speech, 16000);
sherpa.writeWave(out, { samples: all, sampleRate: 16000 });
