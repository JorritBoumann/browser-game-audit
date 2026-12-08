import { difference } from '../pixels.ts';
import { sleep, type ProbeContext } from './context.ts';

type MediaState = { audioContexts: string[]; playingMedia: number };

/**
 * What happens when the player switches tabs and comes back. The tab is not
 * really hidden (a hidden tab cannot be screenshotted): the page is told it is,
 * through the same events and properties a real tab switch produces.
 */
export async function checkLifecycle(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  if (session.profile !== 'desktop') return;
  const page = session.page;
  const surface = ctx.facts.surface ?? await session.surface();

  const media = async (): Promise<MediaState> => {
    const states: MediaState = { audioContexts: [], playingMedia: 0 };
    for (const frame of page.frames()) {
      const result = await frame.evaluate(() => {
        const probe = (window as unknown as { __audit?: { audioRefs: AudioContext[] } }).__audit;
        const playing = [...document.querySelectorAll('audio, video')].filter((el) => !(el as HTMLMediaElement).paused && !(el as HTMLMediaElement).muted).length;
        return { audioContexts: (probe?.audioRefs ?? []).map((context) => context.state as string), playingMedia: playing };
      }).catch(() => null);
      if (result) { states.audioContexts.push(...result.audioContexts); states.playingMedia += result.playingMedia; }
    }
    return states;
  };
  const setHidden = async (hidden: boolean): Promise<void> => {
    for (const frame of page.frames()) {
      await frame.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event(value ? 'blur' : 'focus'));
        if (value) window.dispatchEvent(new Event('pagehide'));
      }, hidden).catch(() => {});
    }
  };

  // Before: is the game moving at all?
  const a = await session.shoot(surface);
  await sleep(page, 450);
  const b = await session.shoot(surface);
  const movingBefore = difference(a.image, b.image);
  const mediaBefore = await media();

  await setHidden(true);
  await sleep(page, 500);
  const c = await session.shoot(surface);
  await sleep(page, 600);
  const d = await session.shoot(surface);
  const movingHidden = difference(c.image, d.image);
  const mediaHidden = await media();

  await setHidden(false);
  await page.mouse.click(surface.box.x + surface.box.width / 2, surface.box.y + surface.box.height / 2);
  // Try the usual ways back from a pause screen, one at a time, until the game moves again.
  let movingAfter = 0;
  const tried: string[] = ['click'];
  for (const key of ['Enter', 'Space', 'Escape', 'KeyP']) {
    await sleep(page, 400);
    const e = await session.shoot(surface);
    await sleep(page, 450);
    const f = await session.shoot(surface);
    movingAfter = difference(e.image, f.image);
    if (movingAfter > 0.002) break;
    await page.keyboard.press(key);
    tried.push(key);
  }

  const probes = await session.probes();
  const listens = probes.some((probe) => (probe.listeners.visibilitychange ?? 0) + (probe.listeners.blur ?? 0) + (probe.listeners.pagehide ?? 0) > 0);
  const wasMoving = movingBefore > 0.002;
  // Stopped means clearly less movement than before: a blinking prompt on a pause screen is not the game running.
  const stopped = movingHidden < Math.max(0.004, movingBefore * 0.25);

  ctx.add({
    id: 'lifecycle.pauses-when-hidden', category: 'lifecycle', title: 'Pauses when the tab is hidden', weight: 2,
    status: !wasMoving ? 'info' : stopped ? 'pass' : listens ? 'warn' : 'fail',
    summary: !wasMoving ? 'The game was not animating before the test, so pausing could not be observed.'
      : stopped ? 'The game stopped moving when the page was told it is hidden.'
      : listens ? `The game listens for the tab being hidden, but ${(movingHidden * 100).toFixed(1)}% of the screen kept changing. If that is an animated pause screen, this is fine.`
      : `The game kept running when the page was told it is hidden (${(movingHidden * 100).toFixed(1)}% of the screen changing) and registers no visibilitychange, blur or pagehide listener.`,
    advice: !wasMoving || stopped ? undefined
      : 'Pause on visibilitychange (document.hidden) and on window blur. Otherwise the clock runs and the player loses while looking at another tab, and timers keep the device busy in the background.',
    evidence: { movingBefore, movingHidden, listens },
  });

  const hadAudio = mediaBefore.audioContexts.length > 0 || mediaBefore.playingMedia > 0;
  const stillPlaying = mediaHidden.audioContexts.filter((state) => state === 'running').length + mediaHidden.playingMedia;
  ctx.add({
    id: 'lifecycle.audio-stops', category: 'lifecycle', title: 'Sound stops when the tab is hidden', weight: 2,
    status: !hadAudio ? 'info' : stillPlaying === 0 ? 'pass' : 'fail',
    summary: !hadAudio ? 'No Web Audio context and no playing media element were found, so there was no sound to check.'
      : stillPlaying === 0 ? 'Every audio context was suspended and no media element kept playing after the page was hidden.'
      : `${stillPlaying} audio source${stillPlaying === 1 ? '' : 's'} kept running after the page was hidden.`,
    advice: hadAudio && stillPlaying > 0 ? 'Call audioContext.suspend() (and pause media elements) when the page is hidden, and resume on return. Portals also require the game to be silent while an ad plays.' : undefined,
    evidence: { before: mediaBefore, hidden: mediaHidden },
  });

  ctx.add({
    id: 'lifecycle.resumes', category: 'lifecycle', title: 'Resumes after returning', weight: 1,
    status: !wasMoving ? 'info' : movingAfter > 0.002 ? 'pass' : 'warn',
    summary: !wasMoving ? 'Not observable: the game was not animating before the test.'
      : movingAfter > 0.002 ? `After returning, the game was moving again (after ${tried.join(', ')}).`
      : `After returning to the page and trying ${tried.join(', ')}, the game was still not moving.`,
    advice: wasMoving && movingAfter <= 0.002 ? 'Make the way back from the pause screen obvious and reachable with a click, a tap or Enter.' : undefined,
    evidence: { movingAfter, tried },
  });
}
