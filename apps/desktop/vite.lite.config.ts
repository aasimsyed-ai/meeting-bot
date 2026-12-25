import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vite';

const out = join(__dirname, 'out-lite', 'Voice Assistant');
const app = join(out, 'app');
const require = createRequire(import.meta.url);
const sherpa = dirname(require.resolve('sherpa-onnx/package.json'));
/** A copy in the repository, so it can be installed without building anything. */
const ready = join(__dirname, '../../windows/voice-assistant');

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
        writeFileSync(
          join(app, 'LICENSES.txt'),
          ['@anthropic-ai/sdk', 'zod']
            .map((name) => {
              let dir = dirname(require.resolve(name));
              while (!existsSync(join(dir, 'LICENSE'))) dir = dirname(dir);
              return `${name}\n\n${readFileSync(join(dir, 'LICENSE'), 'utf8')}`;
            })
            .join('\n\n'),
        );
        rmSync(ready, { recursive: true, force: true });
        cpSync(out, ready, { recursive: true });
        cpSync(sherpa, join(app, 'sherpa'), { recursive: true, dereference: true });
      },
    },
  ],
});
