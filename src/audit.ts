import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Browser } from 'playwright';
import { detectRenderer, launch, openSession, type Session } from './browser.ts';
import type { ProbeContext } from './probes/context.ts';
import { checkEmbedding } from './probes/embedding.ts';
import { checkHygiene } from './probes/hygiene.ts';
import { checkInput } from './probes/input.ts';
import { checkLifecycle } from './probes/lifecycle.ts';
import { measureLoading } from './probes/loading.ts';
import { checkMobile } from './probes/mobile.ts';
import { measureFrameRate } from './probes/performance.ts';
import { inspectRendering } from './probes/rendering.ts';
import { enterGameplay, waitForFirstFrame } from './probes/start.ts';
import { PORTALS, portalChecks, type Measured } from './portals.ts';
import { score } from './score.ts';
import { serveFolder, type Served } from './server.ts';
import type { AuditOptions, AuditReport, Check, Screenshot } from './types.ts';

export const VERSION = '0.1.0';

export const DEFAULTS: Omit<AuditOptions, 'target'> = {
  profiles: ['desktop', 'phone'],
  keys: ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'KeyD', 'KeyW', 'KeyA', 'KeyS', 'Space'],
  sampleSeconds: 5,
  channel: 'chromium',
  headless: true,
  skip: [],
};

function isUrl(target: string): boolean {
  return /^https?:\/\//i.test(target);
}

/** Runs every probe against a game and returns the report. */
export async function audit(input: Partial<AuditOptions> & { target: string }, shared?: Browser): Promise<AuditReport> {
  const options: AuditOptions = { ...DEFAULTS, ...input };
  const log = options.log ?? (() => {});
  const started = Date.now();
  const checks: Check[] = [];
  const screenshots: Screenshot[] = [];

  let served: Served | null = null;
  let url = options.target;
  const local = !isUrl(options.target);
  if (local) {
    const folder = path.resolve(options.target);
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`Not a URL and not a folder: ${options.target}`);
    if (!existsSync(path.join(folder, 'index.html'))) throw new Error(`No index.html in ${folder}`);
    served = await serveFolder(folder);
    url = served.url;
  }
  if (options.outDir) await mkdir(options.outDir, { recursive: true });

  const browser = shared ?? await launch(options.channel, options.headless, options.forceWebGPU);
  let environment = { browser: `${browser.browserType().name()} ${browser.version()}`, renderer: 'unknown', softwareRendering: false, platform: process.platform };

  let measured: Measured | null = null;
  let drewOnDesktop: boolean | null = null;

  const context = (session: Session): ProbeContext => ({
    options, session, local, softwareRendering: environment.softwareRendering, checks, screenshots, facts: {},
    add(check) { if (!options.skip.includes(check.id)) checks.push(check); },
    async keep(name, caption, png) {
      if (!options.outDir) return;
      const file = `${name}.png`;
      await writeFile(path.join(options.outDir, file), png);
      screenshots.push({ name, file, caption });
    },
  });

  try {
    if (options.profiles.includes('desktop')) {
      log('desktop: loading');
      // Ask about the graphics hardware on a blank page, so the question does not show up in the game's own records.
      const blank = await browser.newPage();
      const detected = await detectRenderer(blank).finally(() => blank.close());
      environment = { ...environment, renderer: detected.renderer, softwareRendering: detected.software };
      const session = await openSession(browser, url, 'desktop');
      try {
        const ctx = context(session);
        await waitForFirstFrame(ctx);
        drewOnDesktop = ctx.facts.firstFrameMs !== null && ctx.facts.firstFrameMs !== undefined;
        log('desktop: starting the game');
        await enterGameplay(ctx);
        await inspectRendering(ctx);
        log('desktop: testing input');
        await checkInput(ctx);
        log(`desktop: sampling ${options.sampleSeconds} s of play`);
        await measureFrameRate(ctx);
        log('desktop: hiding and showing the tab');
        await checkLifecycle(ctx);
        log('desktop: measuring downloads');
        await measureLoading(ctx);
        await checkHygiene(ctx);
        measured = { initialBytes: ctx.facts.initialBytes ?? 0, totalBytes: ctx.facts.totalBytes ?? 0, totalRequests: ctx.facts.totalRequests ?? 0 };
      } finally {
        await session.close();
      }
    }
    if (options.profiles.includes('phone')) {
      log('phone: loading');
      const session = await openSession(browser, url, 'phone');
      try {
        const ctx = context(session);
        await waitForFirstFrame(ctx);
        await enterGameplay(ctx);
        await inspectRendering(ctx);
        log('phone: touch and layout');
        await checkMobile(ctx);
        log(`phone: sampling ${options.sampleSeconds} s of play`);
        await measureFrameRate(ctx);
      } finally {
        await session.close();
      }
    }
    if (options.embed !== false) {
      const ctx = context(null as unknown as Session);
      if (drewOnDesktop === false) {
        // One cause, one failure: a game that draws nothing by itself would fail every embedding check for the same reason.
        ctx.add({
          id: 'embedding.loads-in-iframe', category: 'embedding', title: 'Runs inside an iframe on another site', status: 'skip', weight: 3,
          summary: 'Not tested: the game drew nothing when opened directly, so embedding it would only repeat that failure.',
        });
      } else {
        log('embedding: iframe, blocked storage, subfolder');
        await checkEmbedding(browser, url, options, local, ctx.add, ctx.keep);
      }
    }
  } finally {
    if (!shared) await browser.close();
    await served?.close();
  }

  if (measured) {
    for (const check of portalChecks(measured, { ...PORTALS, ...options.budgets })) if (!options.skip.includes(check.id)) checks.push(check);
  }
  const scored = score(checks);
  return {
    tool: { name: 'browser-game-audit', version: VERSION },
    target: options.target, url, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started,
    environment, ...scored, checks, screenshots,
  };
}
