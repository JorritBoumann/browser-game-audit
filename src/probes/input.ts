import { difference } from '../pixels.ts';
import { pct, sleep, type ProbeContext } from './context.ts';

const SCROLL_KEYS = ['ArrowDown', 'ArrowUp', 'Space'];

/** Keyboard handling: does the game listen, does it react, and do game keys leak through and scroll the page? */
export async function checkInput(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  if (session.profile !== 'desktop') return;
  const page = session.page;
  const surface = ctx.facts.surface ?? await session.surface();

  // How much the screen changes by itself, then how much it changes while keys are held.
  const a = await session.shoot(surface);
  await sleep(page, 500);
  const b = await session.shoot(surface);
  const idle = difference(a.image, b.image);
  const keys = ctx.options.keys.slice(0, 4);
  for (const key of keys) {
    await page.keyboard.down(key);
    await sleep(page, 180);
    await page.keyboard.up(key);
  }
  const c = await session.shoot(surface);
  const active = difference(b.image, c.image);

  const scrollBefore = await page.evaluate(() => ({ y: window.scrollY, x: window.scrollX }));
  for (const key of SCROLL_KEYS) { await page.keyboard.press(key); await sleep(page, 60); }
  await sleep(page, 150);
  const scrollAfter = await page.evaluate(() => ({ y: window.scrollY, x: window.scrollX }));
  const scrolled = scrollAfter.y !== scrollBefore.y || scrollAfter.x !== scrollBefore.x;
  if (scrolled) await page.evaluate(() => window.scrollTo(0, 0));

  const probes = await session.probes();
  const listeners = (type: string): number => probes.reduce((sum, probe) => sum + (probe.listeners[type] ?? 0), 0);
  const pressed = probes.flatMap((probe) => probe.keys);
  const leaked = [...new Set(pressed.filter((key) => SCROLL_KEYS.includes(key.code) && !key.prevented).map((key) => key.code))];
  const keyboard = listeners('keydown') + listeners('keyup') > 0;
  const pointer = listeners('pointerdown') + listeners('mousedown') + listeners('pointermove') + listeners('mousemove') > 0;
  const touch = listeners('touchstart') + listeners('touchmove') + listeners('pointerdown') > 0;
  const gamepad = listeners('gamepadconnected') > 0;
  const methods = [keyboard && 'keyboard', pointer && 'mouse or pointer', touch && 'touch', gamepad && 'gamepad'].filter(Boolean) as string[];

  ctx.add({
    id: 'input.keyboard', category: 'input', title: 'Responds to the keyboard', weight: 2,
    status: keyboard ? 'pass' : pointer ? 'info' : 'warn',
    summary: keyboard
      ? `Listens for key events. While ${keys.join(', ')} were held, ${pct(active)} of the screen changed, against ${pct(idle)} with no input.`
      : pointer ? 'No key listeners: the game is played with the mouse or by touch only.'
      : 'The page registers no keyboard, mouse or touch listeners, so nothing a player does can reach the game.',
    advice: keyboard || pointer ? undefined : 'Register input listeners on window or on the canvas. If the game runs in a nested frame that the audit could not see into, ignore this.',
    evidence: { methods, idleChange: idle, activeChange: active, keys },
  });

  ctx.add({
    id: 'input.methods', category: 'input', title: 'Input methods', status: 'info',
    summary: methods.length ? `The game listens for: ${methods.join(', ')}.` : 'No input listeners were registered.',
    evidence: { keydown: listeners('keydown'), pointerdown: listeners('pointerdown'), mousedown: listeners('mousedown'), touchstart: listeners('touchstart'), gamepadconnected: listeners('gamepadconnected') },
  });

  if (keyboard) {
    ctx.add({
      id: 'input.keys-scroll', category: 'input', title: 'Game keys do not scroll the page', weight: 2,
      status: scrolled ? 'fail' : leaked.length > 0 ? 'warn' : 'pass',
      summary: scrolled
        ? `Pressing the arrow keys and Space scrolled the page by ${Math.abs(scrollAfter.y - scrollBefore.y)} pixels while the game had focus.`
        : leaked.length > 0 ? `The game does not cancel the default action of ${leaked.join(', ')}. This page has nothing to scroll, but inside a portal's page those keys will scroll the site under the game.`
        : 'Arrow keys and Space are cancelled by the game and do not reach the page.',
      advice: scrolled || leaked.length > 0 ? 'Call event.preventDefault() in the keydown handler for the keys the game uses (arrows, Space, and Tab if used).' : undefined,
      evidence: { scrolled, notPrevented: leaked, scrollBefore, scrollAfter },
    });
  }
}
