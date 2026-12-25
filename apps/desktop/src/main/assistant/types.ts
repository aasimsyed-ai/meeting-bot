/** What the assistant can do to the computer, kept free of Electron and Windows details. */

export type SwitchName = 'dark mode' | 'bluetooth' | 'wifi';
export type PowerKind = 'lock' | 'sleep' | 'restart' | 'shutdown';
export type WindowKind = 'focus' | 'close' | 'minimize' | 'maximize';
export type Browser = 'chrome' | 'msedge' | 'firefox';
export type MouseButton = 'left' | 'right' | 'middle';

export type Action =
  | { type: 'openApp'; name: string }
  | { type: 'openUrl'; url: string; label: string; browser?: Browser }
  | { type: 'openSettings'; uri: string; label: string }
  | { type: 'window'; kind: WindowKind; name: string | null }
  | { type: 'keys'; combo: string; repeat?: number; label: string }
  | { type: 'typeText'; text: string }
  | { type: 'volume'; level?: number; delta?: number; mute?: boolean }
  | { type: 'brightness'; level?: number; delta?: number }
  | { type: 'switch'; name: SwitchName; on: boolean }
  | { type: 'power'; kind: PowerKind }
  | { type: 'saveScreenshot' }
  | { type: 'notes'; start: boolean }
  | { type: 'time' };

export interface Picture {
  /** Base64 JPEG. */
  data: string;
  width: number;
  height: number;
}

/** Positions are fractions of the main screen (0..1), so display scaling never matters. */
export interface Point {
  x: number;
  y: number;
}

export type MouseOp =
  | { op: 'move'; at: Point }
  | { op: 'down' | 'up'; button: MouseButton; at?: Point }
  | { op: 'click'; button: MouseButton; count: number; at?: Point; modifiers?: string }
  | { op: 'drag'; from: Point; to: Point; modifiers?: string }
  | {
      op: 'scroll';
      direction: 'up' | 'down' | 'left' | 'right';
      amount: number;
      at?: Point;
      modifiers?: string;
    };

export interface Desktop {
  /** Opens an installed app by its spoken name and returns its real name. */
  openApp(name: string): Promise<string>;
  openUrl(url: string, browser?: Browser): Promise<void>;
  openSettings(uri: string): Promise<void>;
  /** Acts on the window that best matches a name (null: the window in front). */
  window(kind: WindowKind, name: string | null): Promise<string>;
  keys(combo: string, repeat?: number, holdMs?: number): Promise<void>;
  typeText(text: string): Promise<void>;
  /** Returns the new level, 0 to 100. */
  volume(v: { level?: number; delta?: number; mute?: boolean }): Promise<number>;
  brightness(v: { level?: number; delta?: number }): Promise<number>;
  setSwitch(name: SwitchName, on: boolean): Promise<void>;
  power(kind: PowerKind): Promise<void>;
  /** The main screen, or a part of it (fractions), scaled to a size the model accepts. */
  screenshot(region?: { from: Point; to: Point }): Promise<Picture>;
  saveScreenshot(): Promise<string>;
  mouse(op: MouseOp): Promise<void>;
  /** Mouse position as fractions of the main screen. */
  cursor(): Point | Promise<Point>;
  runScript(script: string, signal: AbortSignal): Promise<string>;
  speak(text: string): void;
  hush(): void;
  /** Called before keys or the mouse are used, so they never land in our own window. */
  stepAside(): Promise<void>;
  dispose(): void;
}

/** A problem with a message that is fine to show and say. */
export class AssistantError extends Error {
  constructor(
    message: string,
    readonly code: 'not_found' | 'unsupported' | 'failed' | 'stopped' = 'failed',
  ) {
    super(message);
  }
}

export interface ConfirmRequest {
  question: string;
  /** The exact thing that will run, shown but not spoken. */
  detail?: string;
}
