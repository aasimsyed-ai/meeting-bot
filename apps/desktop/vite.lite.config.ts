import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vite';

const out = join(__dirname, 'out-lite', 'Voice Assistant');
const app = join(out, 'app');
const sherpa = dirname(createRequire(import.meta.url).resolve('sherpa-onnx/package.json'));

/** The script edition of the voice assistant: a folder of scripts, with no program files. */
export default defineConfig({
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: app,
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: {
      input: {
        'voice-assistant': join(__dirname, 'src/lite/main.ts'),
        'speech-worker': join(__dirname, 'src/lite/speech-worker.ts'),
      },
      output: { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name].mjs' },
      external: ['sherpa-onnx-node', 'electron'],
    },
  },
  plugins: [
    {
      name: 'copy-scripts',
      closeBundle() {
        mkdirSync(join(app, 'sherpa'), { recursive: true });
        for (const f of [
          'index.html',
          'page.js',
          'page.css',
          'mic.js',
          'shortcut.ps1',
          'setup.ps1',
        ])
          cpSync(join(__dirname, 'lite', f), join(app, f));
        cpSync(join(__dirname, 'resources/assistant.ps1'), join(app, 'assistant.ps1'));
        for (const f of ['Install.cmd', 'Uninstall.cmd', 'README.txt'])
          cpSync(join(__dirname, 'lite', f), join(out, f));
        cpSync(sherpa, join(app, 'sherpa'), { recursive: true, dereference: true });
      },
    },
  ],
});
