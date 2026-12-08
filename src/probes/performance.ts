import { MB, mb, ms, sleep, type ProbeContext } from './context.ts';

const percentile = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

type Sample = { frames: number[]; longTasks: number[] };

/**
 * Frame pacing and main-thread stalls while the game is being played. An
 * animation-frame loop injected next to the game records the gap between frames,
 * and a PerformanceObserver records tasks that block the main thread for over 50 ms.
 */
export async function measureFrameRate(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  const page = session.page;
  const surface = ctx.facts.surface ?? await session.surface();
  const frame = surface.frame;

  await frame.evaluate(() => {
    const w = window as unknown as { __audit: { frames: number[]; sampling: boolean }; __auditTasks?: number[]; __auditObserver?: PerformanceObserver };
    w.__audit.frames = [];
    w.__auditTasks = [];
    try {
      w.__auditObserver = new PerformanceObserver((list) => { for (const entry of list.getEntries()) w.__auditTasks!.push(entry.duration); });
      w.__auditObserver.observe({ entryTypes: ['longtask'] });
    } catch { /* longtask is not available in this browser */ }
    w.__audit.sampling = true;
  });

  // Play while sampling: hold each game key in turn, on the phone drag a finger around.
  const until = session.now() + ctx.options.sampleSeconds * 1000;
  let turn = 0;
  const cx = surface.box.x + surface.box.width / 2;
  const cy = surface.box.y + surface.box.height / 2;
  while (session.now() < until) {
    if (session.profile === 'phone') {
      const angle = turn * 1.3;
      await session.cdp.send('Input.dispatchTouchEvent', { type: turn === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x: cx + Math.cos(angle) * 60, y: cy + Math.sin(angle) * 40 }] });
      await sleep(page, 300);
    } else {
      const key = ctx.options.keys[turn % ctx.options.keys.length] ?? 'ArrowRight';
      await page.keyboard.down(key);
      await sleep(page, 350);
      await page.keyboard.up(key);
    }
    turn += 1;
  }
  if (session.profile === 'phone') await session.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  const sample: Sample = await frame.evaluate(() => {
    const w = window as unknown as { __audit: { frames: number[]; sampling: boolean }; __auditTasks?: number[]; __auditObserver?: PerformanceObserver };
    w.__audit.sampling = false;
    w.__auditObserver?.disconnect();
    return { frames: w.__audit.frames, longTasks: w.__auditTasks ?? [] };
  });
  await session.cdp.send('Performance.enable').catch(() => {});
  const heap = await session.cdp.send('Performance.getMetrics').then(
    (result) => result.metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0, () => 0);

  const prefix = session.profile === 'phone' ? 'mobile' : 'performance';
  const category = session.profile === 'phone' ? 'mobile' : 'performance';
  const where = session.profile === 'phone' ? ' on the phone profile' : '';
  const sorted = [...sample.frames].sort((x, y) => x - y);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / Math.max(1, sorted.length);
  const p95 = percentile(sorted, 0.95);
  const slow = sorted.filter((value) => value > 34).length / Math.max(1, sorted.length);
  const blocked = sample.longTasks.reduce((sum, value) => sum + Math.max(0, value - 50), 0);
  const blockedShare = blocked / (ctx.options.sampleSeconds * 1000);
  // A browser drawing on the CPU says nothing about a player's GPU. Report the numbers, do not score them.
  const scored = !ctx.softwareRendering || ctx.options.trustFrameRate === true;
  const note = scored ? '' : ' Not scored: this browser draws on the CPU (software rendering), so the numbers do not describe a player\'s device. Run the audit on a machine with a GPU.';

  if (sorted.length < 10) {
    ctx.add({
      id: `${prefix}.frame-rate`, category, title: `Frame rate${where}`, status: 'skip', weight: 3, main: session.profile === 'desktop',
      summary: `Only ${sorted.length} animation frames arrived in ${ctx.options.sampleSeconds} s, too few to measure.`,
    });
  } else {
    ctx.add({
      id: `${prefix}.frame-rate`, category, title: `Frame rate${where}`, weight: 3, main: session.profile === 'desktop',
      status: !scored ? 'info' : p95 <= 20 ? 'pass' : p95 <= 34 ? 'warn' : 'fail',
      summary: `${(1000 / mean).toFixed(0)} frames per second on average over ${ctx.options.sampleSeconds} s of play. 95% of frames took ${ms(p95)} or less, ${Math.round(slow * 100)}% took longer than 34 ms (below 30 fps).${note}`,
      advice: scored && p95 > 20 ? 'Profile a few seconds of play in the browser\'s performance panel. Usual causes: too many draw calls (merge or instance), full-resolution post-processing, uncapped pixel ratio, and per-frame allocations that trigger garbage collection.' : undefined,
      evidence: { frames: sorted.length, fps: Number((1000 / mean).toFixed(1)), meanMs: Number(mean.toFixed(2)), p50Ms: Number(percentile(sorted, 0.5).toFixed(2)), p95Ms: Number(p95.toFixed(2)), p99Ms: Number(percentile(sorted, 0.99).toFixed(2)), maxMs: Number((sorted.at(-1) ?? 0).toFixed(2)), slowShare: Number(slow.toFixed(3)), softwareRendering: ctx.softwareRendering },
    });
  }

  if (session.profile !== 'desktop') return;
  ctx.add({
    id: 'performance.long-tasks', category: 'performance', title: 'Main thread stays free', weight: 2,
    status: !scored ? 'info' : blockedShare <= 0.02 ? 'pass' : blockedShare <= 0.1 ? 'warn' : 'fail',
    summary: sample.longTasks.length === 0
      ? `No task blocked the main thread for more than 50 ms during ${ctx.options.sampleSeconds} s of play.${note}`
      : `${sample.longTasks.length} tasks blocked the main thread for more than 50 ms, ${ms(blocked)} of blocking in ${ctx.options.sampleSeconds} s (longest ${ms(Math.max(...sample.longTasks))}).${note}`,
    advice: scored && blockedShare > 0.02 ? 'Something runs too long between frames: a synchronous load or parse, a physics step that does not fit in a frame, or garbage collection. Move heavy work to a worker or spread it over several frames.' : undefined,
    evidence: { longTasks: sample.longTasks.length, blockingMs: Math.round(blocked), longestMs: Math.round(Math.max(0, ...sample.longTasks)) },
  });

  ctx.add({
    id: 'performance.memory', category: 'performance', title: 'JavaScript memory', weight: 1,
    status: heap <= 256 * MB ? 'pass' : heap <= 512 * MB ? 'warn' : 'fail',
    summary: `${mb(heap)} of JavaScript heap in use after ${ctx.options.sampleSeconds} s of play. GPU memory for textures and geometry comes on top and is not visible from here.`,
    advice: heap <= 256 * MB ? undefined : 'Mobile browsers reload a tab that uses too much memory. Release what a level no longer needs, and avoid keeping decoded images and audio in JavaScript once they are uploaded.',
    evidence: { jsHeapBytes: heap },
  });
}
