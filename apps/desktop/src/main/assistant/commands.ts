import type { Action, Browser } from './types';

/**
 * Everyday commands understood on this computer, with no AI and no internet.
 * A command is only handled here when every part of it is understood; anything
 * else returns null, so nothing is half done on a guess.
 */

const SITES: Record<string, string> = {
  youtube: 'https://www.youtube.com/',
  google: 'https://www.google.com/',
  gmail: 'https://mail.google.com/',
  'google maps': 'https://www.google.com/maps',
  maps: 'https://www.google.com/maps',
  'google drive': 'https://drive.google.com/',
  'google calendar': 'https://calendar.google.com/',
  'google docs': 'https://docs.google.com/',
  'google sheets': 'https://sheets.google.com/',
  'google meet': 'https://meet.google.com/',
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  linkedin: 'https://www.linkedin.com/',
  twitter: 'https://x.com/',
  reddit: 'https://www.reddit.com/',
  wikipedia: 'https://www.wikipedia.org/',
  amazon: 'https://www.amazon.com/',
  github: 'https://github.com/',
  netflix: 'https://www.netflix.com/',
  chatgpt: 'https://chatgpt.com/',
  claude: 'https://claude.ai/',
};

/** Windows Settings pages by the words people use for them. */
export const SETTINGS_PAGES: Record<string, string> = {
  settings: 'ms-settings:',
  windows: 'ms-settings:',
  display: 'ms-settings:display',
  screen: 'ms-settings:display',
  'night light': 'ms-settings:nightlight',
  sound: 'ms-settings:sound',
  audio: 'ms-settings:sound',
  notifications: 'ms-settings:notifications',
  notification: 'ms-settings:notifications',
  focus: 'ms-settings:quiethours',
  power: 'ms-settings:powersleep',
  battery: 'ms-settings:batterysaver',
  storage: 'ms-settings:storagesense',
  multitasking: 'ms-settings:multitasking',
  clipboard: 'ms-settings:clipboard',
  about: 'ms-settings:about',
  system: 'ms-settings:about',
  bluetooth: 'ms-settings:bluetooth',
  devices: 'ms-settings:connecteddevices',
  printer: 'ms-settings:printers',
  printers: 'ms-settings:printers',
  mouse: 'ms-settings:mousetouchpad',
  touchpad: 'ms-settings:devices-touchpad',
  typing: 'ms-settings:typing',
  keyboard: 'ms-settings:typing',
  network: 'ms-settings:network',
  internet: 'ms-settings:network',
  wifi: 'ms-settings:network-wifi',
  vpn: 'ms-settings:network-vpn',
  hotspot: 'ms-settings:network-mobilehotspot',
  'airplane mode': 'ms-settings:network-airplanemode',
  proxy: 'ms-settings:network-proxy',
  personalization: 'ms-settings:personalization',
  background: 'ms-settings:personalization-background',
  wallpaper: 'ms-settings:personalization-background',
  colors: 'ms-settings:colors',
  colours: 'ms-settings:colors',
  themes: 'ms-settings:themes',
  theme: 'ms-settings:themes',
  'lock screen': 'ms-settings:lockscreen',
  taskbar: 'ms-settings:taskbar',
  'start menu': 'ms-settings:personalization-start',
  apps: 'ms-settings:appsfeatures',
  'default apps': 'ms-settings:defaultapps',
  startup: 'ms-settings:startupapps',
  'startup apps': 'ms-settings:startupapps',
  accounts: 'ms-settings:yourinfo',
  account: 'ms-settings:yourinfo',
  'sign in': 'ms-settings:signinoptions',
  time: 'ms-settings:dateandtime',
  'date and time': 'ms-settings:dateandtime',
  language: 'ms-settings:regionlanguage',
  region: 'ms-settings:regionformatting',
  gaming: 'ms-settings:gaming-gamebar',
  accessibility: 'ms-settings:easeofaccess',
  privacy: 'ms-settings:privacy',
  microphone: 'ms-settings:privacy-microphone',
  camera: 'ms-settings:privacy-webcam',
  location: 'ms-settings:privacy-location',
  update: 'ms-settings:windowsupdate',
  updates: 'ms-settings:windowsupdate',
  'windows update': 'ms-settings:windowsupdate',
};

const BROWSERS: Record<string, Browser> = {
  chrome: 'chrome',
  'google chrome': 'chrome',
  edge: 'msedge',
  'microsoft edge': 'msedge',
  firefox: 'firefox',
};

/** Fixed phrases that are one keyboard shortcut in nearly every app. */
const SHORTCUTS: [RegExp, string, string][] = [
  [/^(?:open )?(?:a )?new tab$/, 'ctrl+t', 'Opened a new tab.'],
  [/^close (?:this |the |current )*tab$/, 'ctrl+w', 'Closed the tab.'],
  [/^(?:re-?open|restore) (?:the )?(?:last |closed )*tab$/, 'ctrl+shift+t', 'Reopened the tab.'],
  [/^(?:go to )?(?:the )?next tab$/, 'ctrl+Tab', 'Next tab.'],
  [/^(?:go to )?(?:the )?previous tab$/, 'ctrl+shift+Tab', 'Previous tab.'],
  [/^(?:open )?(?:a )?new window$/, 'ctrl+n', 'Opened a new window.'],
  [/^(?:refresh|reload)(?: (?:the |this )?page)?$/, 'F5', 'Refreshed.'],
  [/^go back$/, 'alt+Left', 'Went back.'],
  [/^go forward$/, 'alt+Right', 'Went forward.'],
  [/^(?:show|go to) (?:the |my )?desktop$/, 'super+d', 'Here is your desktop.'],
  [/^minimi[sz]e (?:everything|all(?: windows)?)$/, 'super+d', 'Here is your desktop.'],
  [/^(?:switch|change|next) (?:window|windows|app|apps)$/, 'alt+Tab', 'Switched window.'],
  [/^copy(?: (?:this|that|it))?$/, 'ctrl+c', 'Copied.'],
  [/^cut(?: (?:this|that|it))?$/, 'ctrl+x', 'Cut.'],
  [/^paste(?: (?:this|that|it|here))?$/, 'ctrl+v', 'Pasted.'],
  [/^undo(?: (?:this|that|it))?$/, 'ctrl+z', 'Undone.'],
  [/^redo(?: (?:this|that|it))?$/, 'ctrl+y', 'Redone.'],
  [/^select (?:all|everything)$/, 'ctrl+a', 'Selected everything.'],
  [/^save(?: (?:this|that|it|(?:the |this )?(?:file|document)))?$/, 'ctrl+s', 'Saved.'],
  [/^zoom in$/, 'ctrl+plus', 'Zoomed in.'],
  [/^zoom out$/, 'ctrl+minus', 'Zoomed out.'],
  [/^(?:go )?full ?screen$/, 'F11', 'Full screen.'],
  [/^(?:page|scroll) down$/, 'Page_Down', 'Scrolled down.'],
  [/^(?:page|scroll) up$/, 'Page_Up', 'Scrolled up.'],
  [/^(?:scroll|go) to (?:the )?top$/, 'ctrl+Home', 'At the top.'],
  [/^(?:scroll|go) to (?:the )?(?:bottom|end)$/, 'ctrl+End', 'At the bottom.'],
  [
    /^(?:play|pause|resume|stop)(?: (?:the |this )?(?:music|song|video|playback))$|^(?:play|pause)$/,
    'media_play',
    'Done.',
  ],
  [/^(?:next|skip)(?: (?:the |this )?(?:song|track|video))$|^skip$/, 'media_next', 'Next one.'],
  [/^(?:previous|last) (?:song|track)$/, 'media_previous', 'Previous one.'],
  [/^open (?:the )?(?:task view|all windows)$/, 'super+Tab', 'Here are your windows.'],
  [/^open (?:the )?clipboard(?: history)?$/, 'super+v', 'Here is your clipboard.'],
  [/^open (?:the )?(?:start menu|start)$/, 'super', 'Opened the start menu.'],
];

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  'one hundred': 100,
  half: 50,
  max: 100,
  maximum: 100,
  full: 100,
  minimum: 0,
};

const VERB =
  /^(?:open|launch|start|run|close|quit|exit|switch|go|search|google|look|find|turn|set|mute|unmute|increase|decrease|raise|lower|reduce|type|write|press|hit|take|play|pause|resume|skip|next|minimi[sz]e|maximi[sz]e|show|lock|copy|paste|cut|undo|redo|save|select|scroll|zoom|refresh|reload|stop|enable|disable|make)\b/i;

/** Politeness and filler that people say around a command. */
function tidy(raw: string): string {
  let s = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  for (;;) {
    const before = s;
    s = s
      .replace(/^(?:um+|uh+|okay|ok|so|and|then|now|hey|please|just)[,. ]+/i, '')
      .replace(/^(?:can|could|would|will) you (?:please )?/i, '')
      .replace(/^i (?:want|need|would like) (?:you )?to /i, '')
      .replace(/^(?:let's|help me(?: to)?) /i, '')
      .replace(/[,. ]+(?:please|for me|now|right now|thanks|thank you)[.!? ]*$/i, '')
      .replace(/[.!?, ]+$/, '');
    if (s === before) return s;
  }
}

/** Splits "open Chrome and search for flights", but not "search for cats and dogs". */
function split(text: string): string[] {
  // Dictated text may hold any words, so it is never cut into more commands.
  const dictation = /(?:^|\s(?:and|then)\s)(?:type|write)\s/i.exec(text);
  const head = dictation ? text.slice(0, dictation.index) : text;
  const tail = dictation ? text.slice(dictation.index).trim() : '';
  const parts: string[] = [];
  for (const piece of head.split(/\s*,?\s+(?:and then|and|then)\s+|\.\s+|,\s+(?:then\s+)?/i)) {
    const p = tidy(piece);
    if (!p) continue;
    if (parts.length && !VERB.test(p)) {
      const start = head.toLowerCase().lastIndexOf(parts[parts.length - 1]!.toLowerCase());
      const end = head.toLowerCase().indexOf(p.toLowerCase(), start) + p.length;
      parts[parts.length - 1] = head.slice(start, end);
    } else parts.push(p);
  }
  if (tail) {
    const words = tail.replace(/^(?:and then|and|then)\s+/i, '');
    // The one thing people do say after dictating.
    const enter = /^(.+?),? (?:and|then|and then) ((?:press|hit) (?:the )?enter(?: key)?)$/i.exec(
      words,
    );
    if (enter) parts.push(enter[1]!, enter[2]!);
    else parts.push(words);
  }
  return parts;
}

function level(word: string): number | null {
  const w = word.replace(/\s*(?:%|percent|per cent)$/i, '').trim();
  const n = /^\d{1,3}$/.test(w) ? Number(w) : NUMBER_WORDS[w];
  return n === undefined || n > 100 ? null : n;
}

export function searchUrl(where: string | undefined, query: string): string {
  const q = encodeURIComponent(query);
  switch (where) {
    case 'youtube':
      return `https://www.youtube.com/results?search_query=${q}`;
    case 'google maps':
    case 'maps':
      return `https://www.google.com/maps/search/${q}`;
    case 'wikipedia':
      return `https://en.wikipedia.org/w/index.php?search=${q}`;
    case 'amazon':
      return `https://www.amazon.com/s?k=${q}`;
    default:
      return `https://www.google.com/search?q=${q}`;
  }
}

function levelCommand(s: string, noun: string): { level?: number; delta?: number } | null {
  let m = new RegExp(`^(?:set |turn |change |put |make )?(?:the )?${noun} (?:to|at) (.+)$`).exec(s);
  if (m) {
    const n = level(m[1]!);
    return n === null ? null : { level: n };
  }
  m = new RegExp(
    `^(?:turn |put )?(?:the )?${noun} (up|down)(?: by (.+))?$|^turn (up|down) (?:the )?${noun}(?: by (.+))?$|^(increase|raise|decrease|lower|reduce) (?:the )?${noun}(?: by (.+))?$`,
  ).exec(s);
  if (!m) return null;
  const up = /^(?:up|increase|raise)$/.test((m[1] ?? m[3] ?? m[5])!);
  const by = m[2] ?? m[4] ?? m[6];
  const n = by ? level(by) : 10;
  return n === null ? null : { delta: up ? n : -n };
}

function parseOne(original: string): Action | null {
  const s = original.toLowerCase().replace(/wi-fi|wi fi/g, 'wifi');
  let m: RegExpExecArray | null;

  if ((m = /^(?:type|write)(?: in| out)?[:,]? (.+)$/is.exec(original))) {
    // "Write an email to Sam" is a job to do, not words to type.
    if (/^write\b/i.test(original) && /^(?:an?|the|my|to|some)\b/i.test(m[1]!)) return null;
    return { type: 'typeText', text: m[1]! };
  }

  for (const [re, combo, label] of SHORTCUTS) if (re.test(s)) return { type: 'keys', combo, label };

  if ((m = /^(?:press|hit) (?:the )?(.+?)(?: key| button)?$/.exec(s))) {
    const combo = m[1]!.replace(/\s*(?:\+|\bplus\b|\band\b)\s*/g, '+').replace(/ /g, '+');
    return isKeyCombo(combo) ? { type: 'keys', combo, label: `Pressed ${m[1]}.` } : null;
  }

  if (/^mute(?: (?:the )?(?:sound|volume|computer|audio|pc))?$/.test(s))
    return { type: 'volume', mute: true };
  if (/^unmute(?: (?:the )?(?:sound|volume|computer|audio|pc))?$/.test(s))
    return { type: 'volume', mute: false };
  const vol = levelCommand(s, '(?:volume|sound)');
  if (vol) return { type: 'volume', ...vol };
  const bright = levelCommand(s, '(?:screen )?brightness');
  if (bright) return { type: 'brightness', ...bright };

  const before = /^(turn on|switch on|enable|turn off|switch off|disable) (?:the )?(.+)$/.exec(s);
  const after = /^(?:turn|switch) (?:the )?(.+) (on|off)$/.exec(s);
  if (before || after) {
    const on = before ? /on$|^enable$/.test(before[1]!) : after![2] === 'on';
    const what = before ? before[2]! : after![1]!;
    if (/^dark (?:mode|theme)$/.test(what)) return { type: 'switch', name: 'dark mode', on };
    if (/^light (?:mode|theme)$/.test(what)) return { type: 'switch', name: 'dark mode', on: !on };
    if (what === 'bluetooth' || what === 'wifi') return { type: 'switch', name: what, on };
    if (/^(?:sound|volume)$/.test(what)) return { type: 'volume', mute: !on };
    return null;
  }
  if ((m = /^(?:switch|change|go) to (dark|light) (?:mode|theme)$/.exec(s)))
    return { type: 'switch', name: 'dark mode', on: m[1] === 'dark' };

  if (/^lock(?: (?:the |my |this )?(?:computer|pc|laptop|screen))?$/.test(s))
    return { type: 'power', kind: 'lock' };
  if (/^(?:put (?:the |my |this )?(?:computer|pc|laptop) to sleep|go to sleep)$/.test(s))
    return { type: 'power', kind: 'sleep' };
  if (/^(?:restart|reboot)(?: (?:the |my |this )?(?:computer|pc|laptop))?$/.test(s))
    return { type: 'power', kind: 'restart' };
  if (
    /^(?:shut ?down|turn off|switch off)(?: (?:the |my |this )?(?:computer|pc|laptop))$|^shut ?down$/.test(
      s,
    )
  )
    return { type: 'power', kind: 'shutdown' };

  if (/^take (?:a )?(?:screen ?shot|picture of (?:the|my) screen)$|^screen ?shot$/.test(s))
    return { type: 'saveScreenshot' };
  if (/^(?:start|begin) (?:taking )?(?:the )?(?:meeting )?notes$/.test(s))
    return { type: 'notes', start: true };
  if (/^(?:stop|finish|end) (?:taking )?(?:the )?(?:meeting )?notes$/.test(s))
    return { type: 'notes', start: false };
  if (/^(?:what(?:'s| is) the (?:time|date)|what time is it|what day is it)/.test(s))
    return { type: 'time' };

  // Searching
  const where = '(google maps|maps|google|youtube|wikipedia|amazon|the web|the internet|web)';
  m = new RegExp(`^search (?:on |in )?${where} for (.+)$`, 'i').exec(original);
  if (m) return search(m[1]!.toLowerCase(), m[2]!);
  m = new RegExp(`^(?:search|look)(?: for| up)? (.+) (?:on|in) ${where}$`, 'i').exec(original);
  if (m) return search(m[2]!.toLowerCase(), m[1]!);
  if ((m = /^(?:search(?: for| up)?|google|look up) (.+)$/i.exec(original))) {
    // "Search my email for ..." needs to look inside an app.
    if (/^(?:my|this|the|in|on)\b/i.test(m[1]!)) return null;
    return search(undefined, m[1]!);
  }

  // Windows on screen
  if ((m = /^(close|minimi[sz]e|maximi[sz]e) (?:this|the|current|it)(?: (?:window|app))?$/.exec(s)))
    return { type: 'window', kind: windowKind(m[1]!), name: null };
  if (
    (m = /^(close|quit|exit|minimi[sz]e|maximi[sz]e) (?:the )?(.+?)(?: (?:app|window))?$/.exec(s))
  )
    return simpleName(m[2]!) ? { type: 'window', kind: windowKind(m[1]!), name: m[2]! } : null;
  if ((m = /^(?:switch|go back) to (?:the )?(.+?)(?: (?:app|window))?$/.exec(s)))
    return simpleName(m[1]!) ? { type: 'window', kind: 'focus', name: m[1]! } : null;

  // Opening things
  if (
    (m =
      /^(?:open|launch|start|run|go to|show|take me to)(?: up)? (?:the |my )?(.+?)(?: (?:app|application|website|site|page))?$/.exec(
        s,
      ))
  )
    return open(m[1]!, /^(?:open|launch|start|run)\b/.test(s));
  return null;
}

function windowKind(verb: string): 'close' | 'minimize' | 'maximize' {
  return verb.startsWith('min') ? 'minimize' : verb.startsWith('max') ? 'maximize' : 'close';
}

/** Names are short. A longer phrase is a request that needs thinking about. */
function simpleName(name: string): boolean {
  return name.split(' ').length <= 4 && !/\b(?:and|then|to|for|with|from|that|which)\b/.test(name);
}

function search(where: string | undefined, query: string): Action {
  const place = where && /^(?:youtube|google maps|maps|wikipedia|amazon)$/.test(where) ? where : '';
  return {
    type: 'openUrl',
    url: searchUrl(place || undefined, query),
    label: `Searching ${place || 'the web'} for ${query}.`,
  };
}

function open(name: string, isOpenVerb: boolean): Action | null {
  const page = name.replace(/^(?:windows )?settings (?:for|of) /, '');
  const settings = /^(.+?) settings?$/.exec(name)?.[1] ?? (page !== name ? page : null);
  if (name === 'settings' || name === 'windows settings')
    return { type: 'openSettings', uri: 'ms-settings:', label: 'Settings' };
  if (settings) {
    const uri = SETTINGS_PAGES[settings];
    return uri ? { type: 'openSettings', uri, label: `${settings} settings` } : null;
  }
  if (name === 'windows update')
    return { type: 'openSettings', uri: SETTINGS_PAGES[name]!, label: name };
  if (SITES[name]) return { type: 'openUrl', url: SITES[name], label: `Opening ${name}.` };
  const domain = name.replace(/ dot /g, '.').replace(/^https?:\/\//, '');
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/.test(domain))
    return { type: 'openUrl', url: `https://${domain}`, label: `Opening ${domain}.` };
  return isOpenVerb && simpleName(name) ? { type: 'openApp', name } : null;
}

const NAMED_KEY =
  /^(?:ctrl|control|alt|shift|super|win|windows|enter|return|escape|esc|tab|space|spacebar|backspace|delete|insert|home|end|up|down|left|right|page_?up|page_?down|f(?:[1-9]|1[0-9]|2[0-4])|[a-z0-9])$/i;

function isKeyCombo(combo: string): boolean {
  return combo.split('+').every((k) => NAMED_KEY.test(k));
}

/** The actions for a command, or null when any part of it is not understood. */
export function parseCommand(raw: string): Action[] | null {
  const parts = split(tidy(raw));
  if (!parts.length || parts.length > 6) return null;
  const actions: Action[] = [];
  for (const part of parts) {
    const a = parseOne(part);
    if (!a) return null;
    const prev = actions[actions.length - 1];
    // "Open Chrome and search for X" is one step in that browser, not two windows.
    if (a.type === 'openUrl' && prev?.type === 'openApp' && BROWSERS[prev.name]) {
      actions[actions.length - 1] = { ...a, browser: BROWSERS[prev.name] };
      continue;
    }
    actions.push(a);
  }
  return actions;
}

/** Words that start hands-free listening: "Hey computer". Returns what follows them, or null. */
export function afterWakeWord(text: string): string | null {
  const m = /^\W*(?:(?:hey|hi|ok|okay|hello)[\s,.]+)computer\b[\s,.!?]*(.*)$/is.exec(text);
  return m ? m[1]!.trim() : null;
}

export function isStop(text: string): boolean {
  return /^\W*(?:stop|cancel|never ?mind|stop (?:it|that|now)|forget it)\W*$/i.test(text);
}

export function yesOrNo(text: string): boolean | null {
  const s = tidy(text).toLowerCase();
  if (/^(?:yes|yeah|yep|yup|sure|okay|ok|go ahead|do it|confirm|yes,? (?:go ahead|do it))$/.test(s))
    return true;
  if (/^(?:no|nope|don't|do not|no,? (?:don't|stop|cancel))$/.test(s) || isStop(s)) return false;
  return null;
}
