import type { ProbeContext } from './context.ts';

// Hosts that exist to serve ads or measure visitors. Not a complete list: enough to name the common ones in a report.
const TRACKERS = /google-analytics|googletagmanager|doubleclick|googlesyndication|facebook\.net|connect\.facebook|hotjar|segment\.(io|com)|mixpanel|amplitude|sentry\.io|clarity\.ms|adservice|adsystem|unityads|applovin|gameanalytics/i;

const site = (host: string): string => host.split('.').slice(-2).join('.');

/** Errors, blocking dialogs, third-party requests and the basics of the page itself. */
export async function checkHygiene(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  if (session.profile !== 'desktop') return;

  // "Failed to load resource" lines repeat the failed-requests check. Keep what the game itself logged.
  const logged = session.consoleErrors.filter((line) => !/Failed to load resource/i.test(line));
  const unique = (lines: string[]): string[] => [...new Set(lines)];
  ctx.add({
    id: 'hygiene.errors', category: 'hygiene', title: 'No JavaScript errors', weight: 3,
    status: session.pageErrors.length > 0 ? 'fail' : logged.length > 0 ? 'warn' : 'pass',
    summary: session.pageErrors.length > 0
      ? `${session.pageErrors.length} uncaught error${session.pageErrors.length === 1 ? '' : 's'}: ${unique(session.pageErrors).slice(0, 2).join(' | ')}`
      : logged.length > 0 ? `${logged.length} error${logged.length === 1 ? '' : 's'} logged to the console: ${unique(logged).slice(0, 2).join(' | ')}`
      : `No uncaught errors and nothing logged as an error (${session.consoleWarnings} console warning${session.consoleWarnings === 1 ? '' : 's'}).`,
    advice: session.pageErrors.length + logged.length > 0 ? 'Fix the errors or handle them. An uncaught exception in a frame callback usually stops the game loop for good.' : undefined,
    evidence: { uncaught: unique(session.pageErrors), console: unique(logged), warnings: session.consoleWarnings },
  });

  ctx.add({
    id: 'hygiene.dialogs', category: 'hygiene', title: 'No blocking dialogs', weight: 1,
    status: session.dialogs.length > 0 ? 'warn' : 'pass',
    summary: session.dialogs.length > 0 ? `The game opened ${session.dialogs.length} browser dialog${session.dialogs.length === 1 ? '' : 's'} (${session.dialogs[0]}).` : 'No alert, confirm or prompt dialogs.',
    advice: session.dialogs.length > 0 ? 'alert(), confirm() and prompt() freeze the page, look out of place, and are blocked in many embedded frames. Draw messages inside the game.' : undefined,
    evidence: { dialogs: session.dialogs },
  });

  const own = new URL(session.url).hostname;
  const hosts = new Map<string, number>();
  for (const entry of session.network) {
    let host: string;
    try { host = new URL(entry.url).hostname; } catch { continue; }
    if (site(host) === site(own)) continue;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
  const names = [...hosts.keys()];
  const trackers = names.filter((host) => TRACKERS.test(host));
  ctx.add({
    id: 'hygiene.third-party', category: 'hygiene', title: 'Requests to other hosts', weight: 1,
    status: trackers.length > 0 ? 'warn' : names.length > 0 ? 'warn' : 'pass',
    summary: names.length === 0 ? 'Every request went to the game\'s own host.'
      : `${names.length} other host${names.length === 1 ? '' : 's'} contacted: ${names.slice(0, 6).join(', ')}${trackers.length ? `. Advertising or analytics: ${trackers.join(', ')}` : ''}.`,
    advice: names.length === 0 ? undefined : 'Portals restrict third-party requests, and each one is a host that can be slow or blocked. Bundle fonts and libraries with the game, and check that any tracker is allowed where you publish.',
    evidence: { hosts: Object.fromEntries(hosts), trackers },
  });

  const basics = await session.page.evaluate(() => ({
    title: document.title.trim(),
    lang: document.documentElement.getAttribute('lang') ?? '',
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
  }));
  const missing = [!basics.title && 'a title', !basics.lang && 'a lang attribute'].filter(Boolean) as string[];
  ctx.add({
    id: 'hygiene.page-basics', category: 'hygiene', title: 'Page has a title and language', weight: 0.5,
    status: missing.length === 0 ? 'pass' : 'warn',
    summary: missing.length === 0 ? `Title "${basics.title}", language "${basics.lang}".` : `The page is missing ${missing.join(' and ')}.`,
    advice: missing.length === 0 ? undefined : 'Set <title> and <html lang="…">. The title is what shows in tabs, history and shares.',
    evidence: basics,
  });

  if (!ctx.local) {
    const secure = session.url.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(session.url);
    ctx.add({
      id: 'hygiene.https', category: 'hygiene', title: 'Served over HTTPS', weight: 2,
      status: secure ? 'pass' : 'fail',
      summary: secure ? 'The game is served from a secure origin.' : 'The game is served over plain HTTP.',
      advice: secure ? undefined : 'Serve the game over HTTPS. Browsers block an HTTP game inside an HTTPS page, and features such as gamepad, fullscreen and storage need a secure origin.',
    });
  }
}
