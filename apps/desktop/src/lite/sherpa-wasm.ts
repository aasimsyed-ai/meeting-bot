import { createRequire } from 'node:module';
import type * as Sherpa from 'sherpa-onnx-node';

interface WasmVad {
  acceptWaveform(samples: Float32Array): void;
  isEmpty(): boolean;
  front(): { start: number; samples: Float32Array };
  pop(): void;
  flush(): void;
}
interface WasmStream {
  acceptWaveform(sampleRate: number, samples: Float32Array): void;
  free(): void;
}
interface WasmRecognizer {
  createStream(): WasmStream;
  decode(s: WasmStream): void;
  getResult(s: WasmStream): { text: string };
}

/**
 * The speech engine as WebAssembly, in the shape the app's own engine expects. It has no program
 * files of its own, so Windows has nothing unsigned to block.
 */
export function wasmSherpa(): typeof Sherpa {
  const wasm = createRequire(import.meta.url)('./sherpa/index.js') as {
    createVad(config: unknown): WasmVad;
    createOfflineRecognizer(config: unknown): WasmRecognizer;
  };
  class Vad {
    private readonly vad: WasmVad;
    constructor(config: object, seconds: number) {
      this.vad = wasm.createVad({ ...config, bufferSizeInSeconds: seconds });
    }
    acceptWaveform = (s: Float32Array) => this.vad.acceptWaveform(s);
    isEmpty = () => this.vad.isEmpty();
    front = () => this.vad.front();
    pop = () => this.vad.pop();
    flush = () => this.vad.flush();
  }
  class OfflineRecognizer {
    private readonly rec: WasmRecognizer;
    constructor(config: object) {
      const c = config as { modelConfig: object };
      this.rec = wasm.createOfflineRecognizer({
        ...c,
        modelConfig: { ...c.modelConfig, numThreads: 1 },
      });
    }
    createStream() {
      const stream = this.rec.createStream();
      return {
        stream,
        acceptWaveform: (a: { samples: Float32Array; sampleRate: number }) =>
          stream.acceptWaveform(a.sampleRate, a.samples),
      };
    }
    decode = (s: { stream: WasmStream }) => this.rec.decode(s.stream);
    getResult(s: { stream: WasmStream }) {
      const r = this.rec.getResult(s.stream);
      // WebAssembly memory is not cleaned up by itself. Each result is read exactly once.
      s.stream.free();
      return r;
    }
  }
  return { Vad, OfflineRecognizer } as unknown as typeof Sherpa;
}
