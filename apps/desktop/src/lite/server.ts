import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

export interface Page {
  body: string | Buffer;
  type: string;
}

/**
 * Serves our page and answers it, only on this computer. Any website the user visits could try to
 * reach a local address, so every request needs the right host and a secret made at each start.
 */
export class LocalServer {
  readonly secret = randomBytes(24).toString('hex');
  private readonly listeners = new Set<ServerResponse>();
  private port = 0;
  private readonly http = createServer((req, res) => {
    this.handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  constructor(
    private readonly opts: {
      pages: Record<string, Page>;
      call: (name: string, body: Buffer) => Promise<unknown>;
      connected: () => void;
      left: () => void;
    },
  ) {}

  async start(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.http.once('error', reject);
      this.http.listen(0, '127.0.0.1', resolve);
    });
    this.port = (this.http.address() as { port: number }).port;
    // After "#" the secret is never sent in an address or kept by the server.
    return `http://127.0.0.1:${this.port}/#${this.secret}`;
  }

  get open(): boolean {
    return this.listeners.size > 0;
  }

  emit(message: unknown): boolean {
    for (const res of this.listeners) res.write(`${JSON.stringify(message)}\n`);
    return this.open;
  }

  stop(): void {
    for (const res of this.listeners) res.end();
    this.http.close();
    this.http.closeAllConnections();
  }

  private allowed(req: IncomingMessage): boolean {
    const given = Buffer.from(String(req.headers['x-secret'] ?? ''));
    const want = Buffer.from(this.secret);
    return given.length === want.length && timingSafeEqual(given, want);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const own = `127.0.0.1:${this.port}`;
    const origin = req.headers.origin;
    if (req.headers.host !== own || (origin && origin !== `http://${own}`)) {
      res.writeHead(403).end();
      return;
    }
    const path = (req.url ?? '/').split('?')[0]!;
    if (req.method === 'GET') {
      const page = Object.hasOwn(this.opts.pages, path) ? this.opts.pages[path] : undefined;
      if (page) res.writeHead(200, { 'Content-Type': page.type }).end(page.body);
      else res.writeHead(404).end();
      return;
    }
    if (req.method !== 'POST' || !this.allowed(req)) {
      res.writeHead(403).end();
      return;
    }
    if (path === '/events') {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      this.listeners.add(res);
      res.on('close', () => {
        this.listeners.delete(res);
        if (!this.open) this.opts.left();
      });
      this.opts.connected();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > 256 * 1024) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(c as Buffer);
    }
    const answer = await this.opts.call(path.slice(1), Buffer.concat(chunks));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer ?? null));
  }
}
