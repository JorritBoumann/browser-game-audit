import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';
import { launch } from '../src/browser.ts';
import { serveFolder, type Served } from '../src/server.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const fixture = (name: string): string => path.join(here, '..', 'fixtures', 'games', name);

/** PW_CHANNEL=chrome runs the tests in an installed Chrome instead of Playwright's Chromium. */
export const channel = process.env.PW_CHANNEL ?? 'chromium';

let shared: Browser | null = null;
export async function browser(): Promise<Browser> {
  shared ??= await launch(channel, true);
  return shared;
}
export async function closeBrowser(): Promise<void> {
  await shared?.close();
  shared = null;
}

export async function serveFixture(name: string, options?: Parameters<typeof serveFolder>[1]): Promise<Served> {
  return serveFolder(fixture(name), options);
}
