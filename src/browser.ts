import { chromium, devices, type Browser, type BrowserContext, type CDPSession, type ElementHandle, type Frame, type Page } from 'playwright';
import { instrument, readProbe, type PageProbe } from './instrument.ts';
import { decode, type Image } from './pixels.ts';
import type { ProfileName } from './types.ts';

export type NetworkEntry = {
  url: string;
  type: string;
  status: number;
  mime: string;
  /** Bytes over the wire, after compression. */
  transfer: number;
  /** Bytes after decompression. */
  decoded: number;
  encoding: string;
  headers: Record<string, string>;
  startedAt: number;
  finishedAt: number | null;
  failed: string | null;
  isDocument: boolean;
};

export type Surface = {
  kind: 'canvas' | 'page';
  frame: Frame;
  handle: ElementHandle | null;
  /** Position and size on the page, in CSS pixels. */
  box: { x: number; y: number; width: number; height: number };
  /** Backing-store size of the canvas, in device pixels. */
  backing: { width: number; height: number } | null;
  canvasCount: number;
  inChildFrame: boolean;
};

export type Session = {
  profile: ProfileName;
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  url: string;
  viewport: { width: number; height: number };
  network: NetworkEntry[];
  consoleErrors: string[];
  consoleWarnings: number;
  pageErrors: string[];
  dialogs: string[];
  /** Milliseconds since navigation started. */
  now(): number;
  marks: Record<string, number>;
  mark(name: string): void;
  surface(): Promise<Surface>;
  shoot(surface?: Surface): Promise<{ png: Buffer; image: Image }>;
  probes(): Promise<PageProbe[]>;
  close(): Promise<void>;
};

const PROFILES: Record<ProfileName, Parameters<Browser['newContext']>[0]> = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  // A phone held sideways, with touch and a real device pixel ratio. Emulated in Chromium: it covers size,
  // touch and pixel density, not Safari itself.
  phone: { ...devices['iPhone 13 landscape'] },
};

export async function launch(channel: string, headless: boolean, forceWebGPU = false): Promise<Browser> {
  return chromium.launch({
    channel: channel === 'chromium' ? 'chromium' : channel,
    headless,
    // By default the browser decides whether WebGPU is available, as it would for a player. Forcing it on is
    // for machines with a real GPU where headless mode hides it. On a CPU-only machine a forced WebGPU device
    // is unstable and most engines draw nothing with it.
    args: forceWebGPU ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] : [],
  });
}

export type OpenOptions = { blockStorage?: boolean; waitUntil?: 'load' | 'domcontentloaded' | 'commit'; timeoutMs?: number };

export async function openSession(browser: Browser, url: string, profile: ProfileName, options: OpenOptions = {}): Promise<Session> {
  const context = await browser.newContext({ ...PROFILES[profile], ignoreHTTPSErrors: false });
  await context.addInitScript(instrument, options.blockStorage ?? false);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  const network: NetworkEntry[] = [];
  const byId = new Map<string, NetworkEntry>();
  let origin = Date.now();
  const now = (): number => Date.now() - origin;

  await cdp.send('Network.enable');
  // Child frames on another origin run in their own process. Attach to them so their downloads are counted too.
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const listen = (client: CDPSession): void => {
    client.on('Network.requestWillBeSent', (event) => {
      if (event.request.url.startsWith('data:') || event.request.url.startsWith('blob:')) return;
      const entry: NetworkEntry = {
        url: event.request.url, type: event.type ?? 'Other', status: 0, mime: '', transfer: 0, decoded: 0, encoding: '',
        headers: {}, startedAt: now(), finishedAt: null, failed: null, isDocument: event.type === 'Document',
      };
      byId.set(event.requestId, entry);
      network.push(entry);
    });
    client.on('Network.responseReceived', (event) => {
      const entry = byId.get(event.requestId);
      if (!entry) return;
      entry.status = event.response.status;
      entry.mime = event.response.mimeType;
      entry.headers = Object.fromEntries(Object.entries(event.response.headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
      entry.encoding = entry.headers['content-encoding'] ?? '';
    });
    client.on('Network.dataReceived', (event) => {
      const entry = byId.get(event.requestId);
      if (entry) entry.decoded += event.dataLength;
    });
    client.on('Network.loadingFinished', (event) => {
      const entry = byId.get(event.requestId);
      if (!entry) return;
      entry.transfer = event.encodedDataLength;
      entry.finishedAt = now();
    });
    client.on('Network.loadingFailed', (event) => {
      const entry = byId.get(event.requestId);
      if (!entry) return;
      entry.failed = event.errorText;
      entry.finishedAt = now();
    });
  };
  listen(cdp);

  const consoleErrors: string[] = [];
  let consoleWarnings = 0;
  const pageErrors: string[] = [];
  const dialogs: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
    else if (message.type() === 'warning') consoleWarnings += 1;
  });
  page.on('pageerror', (error) => pageErrors.push(String(error.message).slice(0, 300)));
  // A modal dialog freezes the page. Record it and get it out of the way.
  page.on('dialog', (dialog) => { dialogs.push(`${dialog.type()}: ${dialog.message().slice(0, 120)}`); void dialog.dismiss().catch(() => {}); });

  origin = Date.now();
  await page.goto(url, { waitUntil: options.waitUntil ?? 'load', timeout: options.timeoutMs ?? 45_000 });
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  const marks: Record<string, number> = {};

  const surface = async (): Promise<Surface> => {
    let best: Surface | null = null;
    let canvasCount = 0;
    for (const frame of page.frames()) {
      const handles = await frame.$$('canvas').catch(() => []);
      for (const handle of handles) {
        canvasCount += 1;
        const box = await handle.boundingBox().catch(() => null);
        if (!box || box.width < 32 || box.height < 32) continue;
        if (!best || box.width * box.height > best.box.width * best.box.height) {
          const backing = await handle.evaluate((el) => ({ width: (el as HTMLCanvasElement).width, height: (el as HTMLCanvasElement).height }));
          best = { kind: 'canvas', frame, handle, box, backing, canvasCount: 0, inChildFrame: frame !== page.mainFrame() };
        }
      }
    }
    if (best) { best.canvasCount = canvasCount; return best; }
    // No canvas: a game built from DOM elements. Treat the whole page as the surface.
    return { kind: 'page', frame: page.mainFrame(), handle: null, box: { x: 0, y: 0, ...viewport }, backing: null, canvasCount: 0, inChildFrame: false };
  };

  return {
    profile, context, page, cdp, url, viewport, network, consoleErrors, pageErrors, dialogs,
    get consoleWarnings() { return consoleWarnings; },
    now, marks,
    mark(name) { marks[name] = now(); },
    surface,
    async shoot(given) {
      const target = given ?? await surface();
      const clip = {
        x: Math.max(0, target.box.x), y: Math.max(0, target.box.y),
        width: Math.max(1, Math.min(target.box.width, viewport.width - Math.max(0, target.box.x))),
        height: Math.max(1, Math.min(target.box.height, viewport.height - Math.max(0, target.box.y))),
      };
      const png = await page.screenshot({ clip, scale: 'css' });
      return { png, image: decode(png) };
    },
    async probes() {
      const results: PageProbe[] = [];
      for (const frame of page.frames()) {
        const probe = await frame.evaluate(readProbe).catch(() => null);
        if (probe) results.push(probe);
      }
      return results;
    },
    async close() { await context.close().catch(() => {}); },
  };
}

/** The graphics hardware the browser draws with, and whether it is a software fallback. */
export async function detectRenderer(page: Page): Promise<{ renderer: string; software: boolean }> {
  const renderer = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return 'no WebGL';
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    const name = extension ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  }).catch(() => 'unknown');
  return { renderer, software: /swiftshader|llvmpipe|software|basic render/i.test(renderer) };
}
