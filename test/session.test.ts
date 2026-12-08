import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { detectRenderer, openSession } from '../src/browser.ts';
import { variety } from '../src/pixels.ts';
import { browser, closeBrowser, serveFixture } from './helpers.ts';

after(closeBrowser);

test('a session finds the canvas, records downloads and reads the page probe', async () => {
  const server = await serveFixture('good');
  const session = await openSession(await browser(), server.url, 'desktop');
  try {
    await session.page.waitForTimeout(300);
    const surface = await session.surface();
    assert.equal(surface.kind, 'canvas');
    assert.equal(surface.box.width, 1280);
    assert.deepEqual(surface.backing, { width: 1280, height: 720 });

    const { image } = await session.shoot(surface);
    assert.ok(variety(image) > 0.02, 'the canvas shows something');

    const files = session.network.map((entry) => new URL(entry.url).pathname).sort();
    assert.deepEqual(files, ['/', '/game.js']);
    assert.ok(session.network.every((entry) => entry.status === 200 && entry.decoded > 0));

    const [probe] = await session.probes();
    assert.ok(probe);
    assert.deepEqual(probe.contexts, [{ type: '2d', ok: true }]);
    assert.ok((probe.listeners.visibilitychange ?? 0) >= 1);
    assert.ok((probe.listeners.pointerdown ?? 0) >= 1);

    await session.page.keyboard.press('ArrowDown');
    await session.page.waitForTimeout(50);
    const [after] = await session.probes();
    assert.deepEqual(after?.keys.at(-1), { code: 'ArrowDown', prevented: true });

    const renderer = await detectRenderer(session.page);
    assert.equal(typeof renderer.software, 'boolean');
  } finally {
    await session.close();
    await server.close();
  }
});

test('the phone profile has touch and a dense screen', async () => {
  const server = await serveFixture('good');
  const session = await openSession(await browser(), server.url, 'phone');
  try {
    const facts = await session.page.evaluate(() => ({ touch: navigator.maxTouchPoints, ratio: window.devicePixelRatio, w: innerWidth, h: innerHeight }));
    assert.ok(facts.touch > 0);
    assert.ok(facts.ratio >= 2);
    assert.ok(facts.w > facts.h, 'landscape');
  } finally {
    await session.close();
    await server.close();
  }
});
