import { AssistantError, type Desktop, type Picture, type Point } from './types';

/** Stands in for the real computer in automated tests: it only remembers what was asked. */
export class TestDesktop implements Desktop {
  readonly log: string[] = [];
  mouseAt: Point = { x: 0.5, y: 0.5 };
  private level = 50;

  private note(what: string): void {
    this.log.push(what);
  }

  async openApp(name: string) {
    if (/missing/.test(name))
      throw new AssistantError(`I could not find an app called ${name}.`, 'not_found');
    this.note(`app ${name}`);
    return name;
  }
  async openUrl(url: string, browser?: string) {
    this.note(`url ${url}${browser ? ` in ${browser}` : ''}`);
  }
  async openSettings(uri: string) {
    this.note(`settings ${uri}`);
  }
  async window(kind: string, name: string | null) {
    this.note(`window ${kind} ${name ?? 'front'}`);
    return name ?? 'the window';
  }
  async keys(combo: string, repeat = 1) {
    this.note(`keys ${combo}${repeat > 1 ? ` x${repeat}` : ''}`);
  }
  async typeText(text: string) {
    this.note(`type ${text}`);
  }
  async volume(v: { level?: number; delta?: number; mute?: boolean }) {
    this.level = v.level ?? this.level + (v.delta ?? 0);
    this.note(`volume ${JSON.stringify(v)}`);
    return this.level;
  }
  async brightness(v: { level?: number; delta?: number }) {
    this.note(`brightness ${JSON.stringify(v)}`);
    return v.level ?? 50 + (v.delta ?? 0);
  }
  async setSwitch(name: string, on: boolean) {
    this.note(`switch ${name} ${on ? 'on' : 'off'}`);
  }
  async power(kind: string) {
    this.note(`power ${kind}`);
  }
  async screenshot(region?: { from: Point; to: Point }): Promise<Picture> {
    this.note(region ? `zoom ${JSON.stringify(region)}` : 'screenshot');
    return { data: 'AAAA', width: 1000, height: 500 };
  }
  async saveScreenshot() {
    this.note('save screenshot');
    return 'screenshot.png';
  }
  async mouse(op: Parameters<Desktop['mouse']>[0]) {
    if ('at' in op && op.at) this.mouseAt = op.at;
    this.note(`mouse ${JSON.stringify(op)}`);
  }
  cursor() {
    return this.mouseAt;
  }
  async runScript(script: string) {
    this.note(`script ${script}`);
    return 'script output';
  }
  speak(text: string) {
    this.note(`say ${text}`);
  }
  hush() {}
  async stepAside() {}
  dispose() {}
}
