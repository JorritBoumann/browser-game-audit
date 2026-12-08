import type { Session, Surface } from '../browser.ts';
import { colours, difference, variety } from '../pixels.ts';
import type { StartStep } from '../types.ts';
import { ms, sleep, type ProbeContext } from './context.ts';

const DEFAULT_START: StartStep[] = [{ click: [0.5, 0.5] }, { wait: 500 }, { key: 'Enter' }, { wait: 300 }, { key: 'Space' }, { wait: 300 }];

export type FirstFrame = { ms: number | null; variety: number; colours: number; png: Buffer | null; surface: Surface | null };

/**
 * Polls a screenshot of the game surface until it is no longer one flat colour.
 * Returns the time of the first frame with content, or null after the timeout.
 */
export async function firstFrame(session: Session, timeoutMs = 20_000): Promise<FirstFrame> {
  const deadline = session.now() + timeoutMs;
  const result: FirstFrame = { ms: null, variety: 0, colours: 0, png: null, surface: null };
  while (session.now() < deadline) {
    const surface = await session.surface();
    const shot = await session.shoot(surface);
    result.variety = variety(shot.image);
    result.colours = colours(shot.image);
    result.png = shot.png;
    result.surface = surface;
    // More than a flat fill: a few colours and a visible share of non-background pixels.
    if (result.colours >= 3 && result.variety > 0.004) { result.ms = session.now(); break; }
    await sleep(session.page, 250);
  }
  return result;
}

/** Waits for the first frame of the main session and reports on it. */
export async function waitForFirstFrame(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  const first = await firstFrame(session);
  const firstFrameMs = first.ms;
  const lastVariety = first.variety;
  const lastColours = first.colours;
  if (first.surface) ctx.facts.surface = first.surface;
  ctx.facts.firstFrameMs = firstFrameMs;
  session.mark('firstFrame');
  if (first.png) await ctx.keep(`${session.profile}-loaded`, `After loading (${session.profile})`, first.png);

  const surface = ctx.facts.surface;
  if (session.profile !== 'desktop') return;

  ctx.add({
    id: 'rendering.surface', category: 'rendering', title: 'Game surface found', weight: 0.5,
    status: surface?.kind === 'canvas' ? 'pass' : 'info',
    summary: surface?.kind === 'canvas'
      ? `Found a ${Math.round(surface.box.width)} by ${Math.round(surface.box.height)} canvas${surface.inChildFrame ? ' inside a nested frame' : ''}${surface.canvasCount > 1 ? ` (${surface.canvasCount} canvases on the page, the largest is audited)` : ''}.`
      : 'No canvas element found. The page is audited as a DOM game: screenshots cover the whole page.',
    evidence: { kind: surface?.kind, box: surface?.box, backing: surface?.backing, canvasCount: surface?.canvasCount },
  });

  ctx.add({
    id: 'rendering.not-blank', category: 'rendering', title: 'Draws a first frame', weight: 3,
    status: firstFrameMs === null ? 'fail' : 'pass',
    summary: firstFrameMs === null
      ? `The game surface was still one flat colour 20 seconds after loading (${lastColours} colour${lastColours === 1 ? '' : 's'}).`
      : `The game surface showed content ${ms(firstFrameMs)} after navigation started.`,
    advice: firstFrameMs === null
      ? 'Open the page and check the console. A WebGL game can fail to draw without throwing: look for a lost context, a shader that did not compile, or a post-processing pass that outputs a flat colour.'
      : undefined,
    evidence: { firstFrameMs, variety: Number(lastVariety.toFixed(4)), colours: lastColours },
  });

  // A 3D game on a CPU renderer spends seconds compiling shaders that take milliseconds on a GPU.
  // A slow first frame there says nothing about a player's device, so it is reported and not scored.
  const probes = await session.probes();
  const gpuGame = probes.some((probe) => probe.gpuAdapterRequested || probe.contexts.some((c) => c.ok && /webgl|webgpu/.test(c.type)));
  const unreliable = ctx.softwareRendering && gpuGame && firstFrameMs !== null && firstFrameMs > 3000 && ctx.options.trustFrameRate !== true;
  ctx.add({
    id: 'loading.first-frame', category: 'loading', title: 'Time to first frame', weight: 2,
    status: firstFrameMs === null ? 'fail' : unreliable ? 'info' : firstFrameMs <= 3000 ? 'pass' : firstFrameMs <= 8000 ? 'warn' : 'fail',
    summary: firstFrameMs === null
      ? 'No frame appeared within 20 seconds.'
      : `First content on screen after ${ms(firstFrameMs)}${ctx.local ? ' (served from this machine, so a real connection will be slower)' : ''}.${unreliable ? ' Not scored: this browser draws on the CPU, where a 3D game starts many times slower than on a GPU.' : ''}`,
    advice: unreliable || (firstFrameMs !== null && firstFrameMs <= 3000) ? undefined
      : 'Show something within three seconds: draw a first frame or a progress bar before the heavy assets arrive, and load everything the first ten seconds of play do not need afterwards.',
    evidence: { firstFrameMs },
  });
}

/**
 * Gets from the loaded page into gameplay the way a player would: click or tap
 * the game, then try Enter and Space. `options.start` replaces the default steps.
 */
export async function enterGameplay(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  const surface = ctx.facts.surface ?? await session.surface();
  const before = await session.shoot(surface);
  const steps = ctx.options.start ?? DEFAULT_START;
  const done: string[] = [];
  for (const step of steps) {
    if ('click' in step) {
      const x = surface.box.x + surface.box.width * step.click[0];
      const y = surface.box.y + surface.box.height * step.click[1];
      if (session.profile === 'phone') await session.page.touchscreen.tap(x, y);
      else await session.page.mouse.click(x, y);
      done.push(session.profile === 'phone' ? 'tap' : 'click');
    } else if ('key' in step) {
      await session.page.keyboard.press(step.key);
      done.push(step.key);
    } else {
      await sleep(session.page, step.wait);
    }
  }
  await sleep(session.page, 700);
  const after = await session.shoot(surface);
  const changed = difference(before.image, after.image);
  await sleep(session.page, 400);
  const later = await session.shoot(surface);
  const animating = difference(after.image, later.image);
  // Reaching gameplay shows as a changed screen. A menu that only blinks a cursor changes far less than this.
  const reached = changed > 0.01 || animating > 0.002;
  ctx.facts.reachedGameplay = reached;
  ctx.facts.gameplayMs = session.now();
  ctx.facts.surface = surface;
  session.mark('gameplay');
  await ctx.keep(`${session.profile}-gameplay`, `After starting (${session.profile})`, later.png);

  if (session.profile !== 'desktop') return;
  ctx.add({
    id: 'input.start', category: 'input', title: 'Starts with one click or key', weight: 2,
    status: reached ? 'pass' : 'warn',
    summary: reached
      ? `The screen changed after ${done.join(', ')} (${(changed * 100).toFixed(1)}% of pixels), and the game ${animating > 0.002 ? 'is animating' : 'then holds still'}.`
      : `Nothing visibly changed after ${done.join(', ')}. The audit may be looking at a menu, so the gameplay measurements below describe that screen.`,
    advice: reached ? undefined
      : 'Let a click, a tap, Enter or Space start the game from the first screen. If your game needs other steps, pass them with --start or the "start" field in the config file.',
    evidence: { steps: done, changed: Number(changed.toFixed(4)), animating: Number(animating.toFixed(4)) },
  });
}
