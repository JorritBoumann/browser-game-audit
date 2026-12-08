import { difference } from '../pixels.ts';
import { pct, sleep, type ProbeContext } from './context.ts';

/** Phone checks: runs in a session with a phone-sized landscape screen, touch input and a dense display. */
export async function checkMobile(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  const page = session.page;
  const surface = ctx.facts.surface ?? await session.surface();
  const first = ctx.facts.firstFrameMs;

  ctx.add({
    id: 'mobile.renders', category: 'mobile', title: 'Draws on a phone', weight: 3,
    status: first === null || first === undefined ? 'fail' : 'pass',
    summary: first === null || first === undefined
      ? 'On the phone profile the game surface was still one flat colour after 20 seconds.'
      : `The game drew its first frame on the phone profile (${session.viewport.width} by ${session.viewport.height}, touch).`,
    advice: first === null || first === undefined ? 'The game draws on desktop size but not at phone size or pixel density. Check for a size-dependent setup path, and for render targets that exceed the device limits at a 3x pixel ratio.' : undefined,
    evidence: { firstFrameMs: first ?? null, viewport: session.viewport },
  });

  const layout = await page.evaluate(() => ({
    viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
    innerWidth: window.innerWidth, innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight,
    bodyTouchAction: getComputedStyle(document.body).touchAction,
  }));
  const hasViewport = /width\s*=\s*device-width/i.test(layout.viewportMeta);
  ctx.add({
    id: 'mobile.viewport-meta', category: 'mobile', title: 'Viewport tag', weight: 2,
    status: hasViewport ? 'pass' : 'fail',
    summary: hasViewport ? `Viewport tag present: "${layout.viewportMeta}".`
      : `No viewport tag with width=device-width. A phone lays the page out ${layout.innerWidth} pixels wide and shrinks it to fit, so everything is tiny.`,
    advice: hasViewport ? undefined : 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page head.',
    evidence: { viewportMeta: layout.viewportMeta, layoutWidth: layout.innerWidth },
  });

  const overflowX = layout.scrollWidth > layout.innerWidth + 2;
  const overflowY = layout.scrollHeight > layout.innerHeight + 2;
  const outside = surface.kind === 'canvas' && (surface.box.x + surface.box.width > layout.innerWidth + 2 || surface.box.y + surface.box.height > layout.innerHeight + 2);
  const coverage = surface.kind !== 'canvas' ? 1
    : (Math.max(0, Math.min(surface.box.x + surface.box.width, layout.innerWidth) - Math.max(0, surface.box.x)) * Math.max(0, Math.min(surface.box.y + surface.box.height, layout.innerHeight) - Math.max(0, surface.box.y))) / (layout.innerWidth * layout.innerHeight);
  ctx.add({
    id: 'mobile.fits-screen', category: 'mobile', title: 'Fits a phone screen', weight: 2,
    status: outside ? 'fail' : overflowX || overflowY ? 'warn' : coverage < 0.5 ? 'warn' : 'pass',
    summary: outside ? `The canvas is laid out ${Math.round(surface.box.width)} by ${Math.round(surface.box.height)} pixels in a page ${layout.innerWidth} pixels wide, on a ${session.viewport.width} by ${session.viewport.height} phone screen: part of the game is off screen.`
      : overflowX || overflowY ? `The page is larger than the screen (${layout.scrollWidth} by ${layout.scrollHeight} against a ${layout.innerWidth} by ${layout.innerHeight} viewport), so it scrolls under the player's finger.`
      : coverage < 0.5 ? `The game covers only ${pct(coverage)} of the phone screen.`
      : `The game covers ${pct(coverage)} of the phone screen and the page does not scroll.`,
    advice: outside || overflowX || overflowY || coverage < 0.5 ? 'Size the canvas to the window (100vw by 100dvh, or the largest box that keeps the aspect ratio) and give html and body overflow: hidden and no margin.' : undefined,
    evidence: { layout, box: surface.box, coverage },
  });

  // Touch: is the game listening, and does a drag change what is on screen?
  const before = await session.shoot(surface);
  await sleep(page, 400);
  const idleShot = await session.shoot(surface);
  const idle = difference(before.image, idleShot.image);
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const cx = surface.box.x + Math.min(surface.box.width, session.viewport.width) / 2;
  const cy = surface.box.y + Math.min(surface.box.height, session.viewport.height) / 2;
  await session.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
  for (let i = 1; i <= 8; i += 1) {
    await session.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + i * 6, y: cy - i * 14 }] });
    await sleep(page, 40);
  }
  const during = await session.shoot(surface);
  await session.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(page, 200);
  const scrollAfter = await page.evaluate(() => window.scrollY);
  const active = difference(idleShot.image, during.image);
  if (scrollAfter !== scrollBefore) await page.evaluate(() => window.scrollTo(0, 0));

  const probes = await session.probes();
  const listeners = (type: string): number => probes.reduce((sum, probe) => sum + (probe.listeners[type] ?? 0), 0);
  const touchListeners = listeners('touchstart') + listeners('touchmove') + listeners('pointerdown') + listeners('pointermove');
  const mouseOnly = touchListeners === 0 && listeners('mousedown') + listeners('mousemove') > 0;
  ctx.add({
    id: 'mobile.touch', category: 'mobile', title: 'Playable by touch', weight: 3,
    status: touchListeners > 0 ? 'pass' : mouseOnly ? 'warn' : 'fail',
    summary: touchListeners > 0 ? `Listens for touch or pointer events. During a drag ${pct(active)} of the screen changed, against ${pct(idle)} with no input.`
      : mouseOnly ? 'Only mouse listeners are registered. A tap arrives as a click, but dragging and multi-touch will not work.'
      : 'No touch, pointer or mouse listeners: on a phone there is no way to play.',
    advice: touchListeners > 0 ? undefined : 'Add pointer events (pointerdown, pointermove, pointerup) for the main controls. They cover mouse, touch and pen with one code path. A keyboard-only game needs on-screen controls on a phone.',
    evidence: { touchstart: listeners('touchstart'), pointerdown: listeners('pointerdown'), mousedown: listeners('mousedown'), idleChange: idle, activeChange: active },
  });

  ctx.add({
    id: 'mobile.no-page-scroll', category: 'mobile', title: 'Dragging does not scroll the page', weight: 2,
    status: scrollAfter !== scrollBefore ? 'fail' : 'pass',
    summary: scrollAfter !== scrollBefore ? `Dragging a finger over the game scrolled the page by ${Math.abs(scrollAfter - scrollBefore)} pixels.`
      : `A drag over the game left the page where it was (touch-action on body: ${layout.bodyTouchAction}).`,
    advice: scrollAfter !== scrollBefore ? 'Set touch-action: none on the canvas (or on html and body for a full-screen game) so the browser does not scroll, zoom or navigate back while the player drags.' : undefined,
    evidence: { scrollBefore, scrollAfter, touchAction: layout.bodyTouchAction },
  });

  ctx.add({
    id: 'mobile.tap-starts', category: 'mobile', title: 'A tap starts the game', weight: 1,
    status: ctx.facts.reachedGameplay ? 'pass' : 'warn',
    summary: ctx.facts.reachedGameplay ? 'The screen changed after a tap on the game.' : 'Nothing visibly changed after a tap on the game.',
    advice: ctx.facts.reachedGameplay ? undefined : 'Start on tap. A phone has no Enter key, and a "press any key" screen is a dead end there.',
  });

  // Portrait: portals do not want a "rotate your phone" wall, so see what a portrait screen gets.
  await page.setViewportSize({ width: session.viewport.height, height: session.viewport.width });
  await sleep(page, 600);
  const portraitSurface = await session.surface();
  const portrait = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight, sw: document.documentElement.scrollWidth }));
  const portraitShot = await session.shoot(portraitSurface);
  await ctx.keep('phone-portrait', 'Phone held upright', portraitShot.png);
  const portraitFits = portraitSurface.box.x + portraitSurface.box.width <= portrait.w + 2 && portrait.sw <= portrait.w + 2;
  ctx.add({
    id: 'mobile.portrait', category: 'mobile', title: 'Usable with the phone held upright', weight: 0.5,
    status: portraitFits ? 'pass' : 'warn',
    summary: portraitFits ? `Held upright (${session.viewport.height} by ${session.viewport.width}) the game still fits the screen width. Look at the screenshot to judge whether it is playable or shows a rotate hint.`
      : `Held upright (${session.viewport.height} by ${session.viewport.width}) the game is laid out ${Math.round(portraitSurface.box.width)} pixels wide in a page ${portrait.w} wide and runs off the screen.`,
    advice: portraitFits ? undefined : 'Handle resize and orientation change: refit the canvas to the new window size. If the game only works sideways, show a clear rotate hint that fits the upright screen.',
    evidence: { portrait, box: portraitSurface.box },
  });
  await page.setViewportSize(session.viewport);
}
