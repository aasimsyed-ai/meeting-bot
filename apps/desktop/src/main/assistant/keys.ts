/** Key names (as people and the AI write them) to Windows virtual key codes. */
const KEYS: Record<string, number> = {
  ctrl: 0x11,
  control: 0x11,
  control_l: 0x11,
  control_r: 0xa3,
  alt: 0x12,
  alt_l: 0x12,
  alt_r: 0xa5,
  option: 0x12,
  shift: 0x10,
  shift_l: 0x10,
  shift_r: 0xa1,
  super: 0x5b,
  super_l: 0x5b,
  win: 0x5b,
  windows: 0x5b,
  cmd: 0x5b,
  meta: 0x5b,
  return: 0x0d,
  enter: 0x0d,
  kp_enter: 0x0d,
  escape: 0x1b,
  esc: 0x1b,
  tab: 0x09,
  space: 0x20,
  spacebar: 0x20,
  backspace: 0x08,
  delete: 0x2e,
  insert: 0x2d,
  home: 0x24,
  end: 0x23,
  up: 0x26,
  down: 0x28,
  left: 0x25,
  right: 0x27,
  page_up: 0x21,
  pageup: 0x21,
  prior: 0x21,
  page_down: 0x22,
  pagedown: 0x22,
  next: 0x22,
  menu: 0x5d,
  caps_lock: 0x14,
  print: 0x2c,
  printscreen: 0x2c,
  plus: 0xbb,
  equal: 0xbb,
  '=': 0xbb,
  minus: 0xbd,
  '-': 0xbd,
  comma: 0xbc,
  ',': 0xbc,
  period: 0xbe,
  '.': 0xbe,
  slash: 0xbf,
  '/': 0xbf,
  semicolon: 0xba,
  ';': 0xba,
  grave: 0xc0,
  '`': 0xc0,
  bracketleft: 0xdb,
  '[': 0xdb,
  backslash: 0xdc,
  '\\': 0xdc,
  bracketright: 0xdd,
  ']': 0xdd,
  apostrophe: 0xde,
  "'": 0xde,
  media_play: 0xb3,
  media_next: 0xb0,
  media_previous: 0xb1,
};

export function keyCodes(combo: string): number[] {
  // "ctrl++" means Ctrl and the plus key.
  const parts = combo
    .trim()
    .replace(/\+\+$/, '+plus')
    .split('+')
    .map((p) => p.trim());
  if (combo.trim() === '+') return [KEYS.plus!];
  return parts.map((p) => {
    const k = p.toLowerCase();
    const f = /^f([1-9]|1\d|2[0-4])$/.exec(k);
    const code = f
      ? 0x6f + Number(f[1])
      : /^[a-z0-9]$/.test(k)
        ? k.toUpperCase().charCodeAt(0)
        : KEYS[k];
    if (code === undefined) throw new Error(`Unknown key: ${p}`);
    return code;
  });
}
