export interface InstalledApp {
  name: string;
  id: string;
}

const ALIASES: Record<string, string> = {
  chrome: 'google chrome',
  edge: 'microsoft edge',
  browser: 'microsoft edge',
  'vs code': 'visual studio code',
  vscode: 'visual studio code',
  'visual code': 'visual studio code',
  teams: 'microsoft teams',
  explorer: 'file explorer',
  files: 'file explorer',
  'my files': 'file explorer',
  'command prompt': 'command prompt',
  cmd: 'command prompt',
  powershell: 'windows powershell',
  'microsoft word': 'word',
  'microsoft excel': 'excel',
  'microsoft powerpoint': 'powerpoint',
  'power point': 'powerpoint',
  'microsoft outlook': 'outlook',
  store: 'microsoft store',
  'whats app': 'whatsapp',
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();

/**
 * The best match for a spoken name, or null when nothing is close enough.
 * Works for installed apps and for the titles of open windows.
 */
export function bestMatch<T extends { name: string }>(spoken: string, items: T[]): T | null {
  const said = norm(spoken);
  if (!said) return null;
  let best: { item: T; score: number } | null = null;
  for (const wanted of new Set([said, norm(ALIASES[said] ?? said)])) {
    for (const item of items) {
      const have = norm(item.name);
      const score = similarity(wanted, have);
      if (score > (best?.score ?? 0)) best = { item, score };
    }
  }
  return best && best.score >= 0.6 ? best.item : null;
}

function similarity(wanted: string, have: string): number {
  if (!have) return 0;
  if (wanted === have) return 1;
  // Shorter names win, so "word" is Word and not "WordPad help and support".
  const short = 0.1 * (wanted.length / Math.max(wanted.length, have.length));
  const uninstaller = /\b(?:uninstall|help|readme|manual|website)\b/.test(have) ? 0.35 : 0;
  if (wanted.replace(/ /g, '') === have.replace(/ /g, '')) return 0.98;
  const words = have.split(' ');
  if (wanted.split(' ').every((w) => words.includes(w))) return 0.85 + short - uninstaller;
  if (words.some((_, i) => words.slice(i).join(' ').startsWith(wanted)) && wanted.length >= 3)
    return 0.7 + short - uninstaller;
  // Speech recognition is often one or two letters off ("Note pad", "Spotifi").
  const a = wanted.replace(/ /g, '');
  const b = have.replace(/ /g, '');
  if (a.length < 5) return 0;
  const near = 1 - distance(a, b) / Math.max(a.length, b.length);
  return near >= 0.8 ? near * 0.8 : 0;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length]!;
}
