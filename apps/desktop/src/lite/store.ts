import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { ASSISTANT_SHORTCUTS, type AssistantSettings } from '../shared/types';

export const settingsPatch = z
  .object({
    shortcut: z.enum(ASSISTANT_SHORTCUTS),
    handsFree: z.boolean(),
    smart: z.boolean(),
    speak: z.boolean(),
  })
  .partial()
  .strict();

const saved = settingsPatch.extend({ key: z.string().optional() }).partial();

/** Settings in one small file. The Claude key in it is locked to this Windows user. */
export class Store {
  private data: z.infer<typeof saved> = {};

  constructor(private readonly path: string) {
    if (!existsSync(path)) return;
    try {
      this.data = saved.parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      // A damaged file only means starting with the normal settings again.
    }
  }

  get settings(): AssistantSettings {
    const { key: _key, ...rest } = this.data;
    return {
      enabled: true,
      shortcut: ASSISTANT_SHORTCUTS[0],
      handsFree: false,
      smart: false,
      speak: true,
      ...rest,
    };
  }

  get lockedKey(): string | null {
    return this.data.key ?? null;
  }

  save(patch: z.infer<typeof saved>): void {
    this.data = { ...this.data, ...patch };
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(`${this.path}.new`, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    renameSync(`${this.path}.new`, this.path);
  }
}
