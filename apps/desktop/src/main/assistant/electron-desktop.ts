import { desktopCapturer, screen, type NativeImage } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssistantError, type Picture, type Point } from './types';
import { MAX_HEIGHT, MAX_WIDTH, WindowsDesktop } from './windows-desktop';

/** The Windows computer, with the screen seen through Electron. */
export class ElectronDesktop extends WindowsDesktop {
  constructor(
    private readonly opts: {
      helperPath: string;
      picturesDir: () => string;
      stepAside: () => Promise<void>;
    },
  ) {
    super(opts);
  }

  private async capture(): Promise<NativeImage> {
    const main = screen.getPrimaryDisplay();
    const thumbnailSize = {
      width: Math.round(main.size.width * main.scaleFactor),
      height: Math.round(main.size.height * main.scaleFactor),
    };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
    const source = sources.find((s) => s.display_id === String(main.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty())
      throw new AssistantError('I could not see the screen.');
    return source.thumbnail;
  }

  async screenshot(region?: { from: Point; to: Point }): Promise<Picture> {
    let img = await this.capture();
    if (region) {
      const { width, height } = img.getSize();
      const x = Math.floor(region.from.x * width);
      const y = Math.floor(region.from.y * height);
      img = img.crop({
        x,
        y,
        width: Math.max(1, Math.min(width - x, Math.ceil((region.to.x - region.from.x) * width))),
        height: Math.max(
          1,
          Math.min(height - y, Math.ceil((region.to.y - region.from.y) * height)),
        ),
      });
    }
    const size = img.getSize();
    const fit = Math.min(MAX_WIDTH / size.width, MAX_HEIGHT / size.height);
    // Whole screens are only made smaller. Zoomed parts are made larger, to be readable.
    const scale = region ? Math.min(fit, 4) : Math.min(fit, 1);
    if (scale !== 1)
      img = img.resize({
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
        quality: 'best',
      });
    return { data: img.toJPEG(82).toString('base64'), ...img.getSize() };
  }

  async saveScreenshot(): Promise<string> {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const path = join(this.opts.picturesDir(), `Screenshot ${stamp}.png`);
    writeFileSync(path, (await this.capture()).toPNG());
    return path;
  }

  cursor(): Point {
    const p = screen.getCursorScreenPoint();
    const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
    return { x: (p.x - x) / width, y: (p.y - y) / height };
  }
}
