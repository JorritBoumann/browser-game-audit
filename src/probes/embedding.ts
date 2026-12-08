import type { Browser } from 'playwright';
import { openSession, type Session } from '../browser.ts';
import { servePages, serveFolder } from '../server.ts';
import type { AuditOptions, Check } from '../types.ts';
import { sleep } from './context.ts';
import { firstFrame } from './start.ts';

type Add = (check: Check) => void;
type Keep = (name: string, caption: string, png: Buffer) => Promise<void>;

const FRAME = { width: 960, height: 540 };

const wrapper = (src: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Portal</title>
<style>body{margin:0;background:#1b1b1f;font-family:sans-serif;color:#ddd}header{height:56px;display:flex;align-items:center;padding:0 16px;background:#26262c}
main{display:flex;justify-content:center;padding:24px}iframe{border:0;width:${FRAME.width}px;height:${FRAME.height}px;background:#000}</style></head>
<body><header>Some game portal</header><main>
<iframe id="game" src="${src}" allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>
</main><p style="height:1500px"></p></body></html>`;

/**
 * How the game behaves where portals put it: in an iframe on another site,
 * with storage blocked, and in a subfolder.
 */
export async function checkEmbedding(browser: Browser, url: string, options: AuditOptions, local: boolean, add: Add, keep: Keep): Promise<void> {
  // 1. Inside a cross-origin iframe.
  const portal = await servePages((pathname) => (pathname === '/' ? { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: wrapper(url) } : null));
  let session: Session | null = null;
  try {
    session = await openSession(browser, portal.url, 'desktop');
    const page = session.page;
    const first = await firstFrame(session, 12_000);
    const surface = first.surface;
    const inFrame = surface?.kind === 'canvas' && surface.inChildFrame;
    const gameDocument = session.network.find((entry) => entry.isDocument && entry.url.split('#')[0] === url.split('#')[0]);
    const xfo = gameDocument?.headers['x-frame-options'] ?? '';
    const csp = gameDocument?.headers['content-security-policy'] ?? '';
    const ancestors = /frame-ancestors[^;]*/i.exec(csp)?.[0] ?? '';
    const blocked = (Boolean(xfo) || Boolean(ancestors)) && !inFrame;
    if (first.png) await keep('embedded', 'Inside an iframe on another site', await page.screenshot());

    add({
      id: 'embedding.loads-in-iframe', category: 'embedding', title: 'Runs inside an iframe on another site', weight: 3,
      status: inFrame && first.ms !== null ? 'pass' : surface?.kind === 'page' && !blocked ? 'info' : 'fail',
      summary: inFrame && first.ms !== null ? `Embedded in a ${FRAME.width} by ${FRAME.height} frame on a different origin, the game drew its first frame.`
        : blocked ? `The host refuses to be framed (${xfo ? `X-Frame-Options: ${xfo}` : ancestors}). No portal can embed this URL.`
        : surface?.kind === 'page' ? 'No canvas was found inside the frame. If this is a DOM game, check the embedded screenshot by eye.'
        : 'Embedded in a frame on a different origin, the game drew nothing within 12 seconds.',
      advice: inFrame && first.ms !== null ? undefined
        : blocked ? 'Remove X-Frame-Options and the frame-ancestors directive for the game\'s files, or allow the portals you publish on.'
        : 'Open the game in an iframe on another origin and read the console. Usual causes: storage or cookies blocked for third-party frames, code that reads window.top or parent, and absolute URLs.',
      evidence: { xFrameOptions: xfo, frameAncestors: ancestors, firstFrameMs: first.ms, pageErrors: session.pageErrors.slice(0, 3) },
    });

    if (inFrame && surface) {
      const scroll = await surface.frame.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: window.innerWidth, h: window.innerHeight }));
      const fits = surface.box.width <= FRAME.width + 2 && surface.box.height <= FRAME.height + 2 && scroll.sw <= scroll.w + 2 && scroll.sh <= scroll.h + 2;
      add({
        id: 'embedding.fits-frame', category: 'embedding', title: 'Fits the frame it is given', weight: 2,
        status: fits ? 'pass' : 'warn',
        summary: fits ? `In a ${FRAME.width} by ${FRAME.height} frame the game fits without scrollbars.`
          : `In a ${FRAME.width} by ${FRAME.height} frame the game needs ${Math.max(scroll.sw, Math.round(surface.box.width))} by ${Math.max(scroll.sh, Math.round(surface.box.height))} pixels, so it is cut off or scrolls inside the frame.`,
        advice: fits ? undefined : 'Size the game from its own window (the frame), not from the screen or a fixed size. Portals choose the frame size, and it changes with the visitor\'s screen.',
        evidence: { frame: FRAME, canvas: { width: surface.box.width, height: surface.box.height }, scroll },
      });

      // Keys only reach a frame that has focus. Click the game, press a key, see whether the game's frame got it.
      // Click the middle of the visible frame: the canvas itself may be larger than the frame.
      const frameBox = await page.locator('#game').boundingBox();
      const clickX = frameBox ? frameBox.x + frameBox.width / 2 : surface.box.x + surface.box.width / 2;
      const clickY = frameBox ? frameBox.y + frameBox.height / 2 : surface.box.y + surface.box.height / 2;
      await page.mouse.click(clickX, clickY);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      await sleep(page, 150);
      const inner = await surface.frame.evaluate(() => (window as unknown as { __audit?: { keys: { code: string; prevented: boolean }[] } }).__audit?.keys ?? []).catch(() => []);
      const outerScroll = await page.evaluate(() => window.scrollY);
      const received = inner.some((key) => key.code === 'ArrowRight' || key.code === 'ArrowDown');
      add({
        id: 'embedding.keys-in-frame', category: 'embedding', title: 'Keys reach the game and stay there', weight: 2,
        status: !received ? 'warn' : outerScroll !== 0 ? 'fail' : 'pass',
        summary: !received ? 'After a click on the embedded game, key presses did not arrive in its frame.'
          : outerScroll !== 0 ? `Arrow keys reached the game and also scrolled the surrounding page by ${outerScroll} pixels.`
          : 'After a click on the game, arrow keys arrived in its frame and the surrounding page did not scroll.',
        advice: !received ? 'Make the canvas focusable (tabindex="0") and focus it on pointer down, so keyboard input works after one click inside a frame.'
          : outerScroll !== 0 ? 'Call preventDefault() on the keys the game uses. Inside a portal, an unhandled arrow key or Space scrolls the portal page.' : undefined,
        evidence: { keysSeenInFrame: inner.length, outerScroll },
      });
    }
  } finally {
    await session?.close();
    await portal.close();
  }

  // 2. With storage blocked, as some browsers do for third-party frames.
  let blockedSession: Session | null = null;
  try {
    blockedSession = await openSession(browser, url, 'desktop', { blockStorage: true });
    const first = await firstFrame(blockedSession, 10_000);
    await sleep(blockedSession.page, 500);
    const errors = blockedSession.pageErrors;
    add({
      id: 'embedding.storage-blocked', category: 'embedding', title: 'Survives blocked storage', weight: first.ms === null ? 3 : 2,
      status: first.ms === null ? 'fail' : errors.length > 0 ? 'warn' : 'pass',
      summary: first.ms === null ? `With localStorage blocked the game drew nothing${errors[0] ? `: ${errors[0]}` : ''}.`
        : errors.length > 0 ? `With localStorage blocked the game still drew, but threw: ${errors[0]}`
        : 'With localStorage and sessionStorage throwing on access, the game loaded and drew as usual.',
      advice: first.ms !== null && errors.length === 0 ? undefined : 'Wrap every localStorage and sessionStorage access in try/catch and fall back to memory. Browsers that block third-party storage throw on the first access, and an uncaught throw at startup leaves a blank frame.',
      evidence: { firstFrameMs: first.ms, errors: errors.slice(0, 3) },
    });

    // 3. Root-absolute URLs in the page: they resolve to the portal's root, not the game's folder.
    const rooted = await blockedSession.page.evaluate(() => {
      const found: string[] = [];
      for (const el of document.querySelectorAll('[src], link[href]')) {
        const value = el.getAttribute('src') ?? el.getAttribute('href') ?? '';
        if (value.startsWith('/') && !value.startsWith('//')) found.push(`<${el.tagName.toLowerCase()}> ${value}`);
      }
      return found;
    }).catch(() => [] as string[]);

    let subfolder: { ok: boolean; failed: string[] } | null = null;
    if (local) {
      const nested = await serveFolder(options.target, { prefix: '/games/some-game/' });
      let nestedSession: Session | null = null;
      try {
        nestedSession = await openSession(browser, `${nested.url}games/some-game/`, 'desktop');
        const moved = await firstFrame(nestedSession, 8000);
        // Only the game's own files count: a font from another host fails or loads the same from any folder.
        const failed = nestedSession.network
          .filter((entry) => (entry.status >= 400 || entry.failed) && new URL(entry.url).host === new URL(nested.url).host && !/favicon/.test(entry.url))
          .map((entry) => new URL(entry.url).pathname);
        subfolder = { ok: moved.ms !== null && failed.length === 0, failed };
      } finally {
        await nestedSession?.close();
        await nested.close();
      }
    }
    add({
      id: 'embedding.relative-paths', category: 'embedding', title: 'Works from a subfolder', weight: subfolder && !subfolder.ok ? 3 : 2,
      status: subfolder && !subfolder.ok ? 'fail' : rooted.length > 0 ? 'warn' : subfolder ? 'pass' : 'pass',
      summary: subfolder && !subfolder.ok ? (subfolder.failed.length ? `Served from /games/some-game/ the game broke: ${subfolder.failed.slice(0, 3).join(', ')} could not be loaded.` : 'Served from /games/some-game/ the game drew nothing.')
        : rooted.length > 0 ? `${rooted.length} URL${rooted.length === 1 ? '' : 's'} in the page start at the site root: ${rooted.slice(0, 3).join(', ')}.`
        : subfolder ? 'Served from /games/some-game/ the game loaded every file and drew its first frame.'
        : 'The page references no root-absolute URLs. (Audit a local build folder to have it actually served from a subfolder.)',
      advice: (subfolder && !subfolder.ok) || rooted.length > 0 ? 'Use relative URLs ("./game.js", not "/game.js"). With Vite set base: "./". Portals and itch.io serve your files from a folder you do not choose.' : undefined,
      evidence: { rootAbsolute: rooted, subfolder },
    });
  } finally {
    await blockedSession?.close();
  }
}
