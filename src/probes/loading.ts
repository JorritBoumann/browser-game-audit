import type { NetworkEntry } from '../browser.ts';
import { kb, mb, MB, sleep, type ProbeContext } from './context.ts';

const TEXT = /javascript|json|css|html|svg|xml|wasm|text\//i;

const sum = (entries: NetworkEntry[], pick: (entry: NetworkEntry) => number): number => entries.reduce((total, entry) => total + pick(entry), 0);
const name = (url: string): string => {
  try { const u = new URL(url); return (u.pathname.split('/').filter(Boolean).pop() ?? u.hostname) + (u.search ? '?…' : ''); } catch { return url; }
};

/** What the player downloads: before gameplay, and in total once the page goes quiet. */
export async function measureLoading(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  const cutoff = session.marks.gameplay ?? session.now();

  // Let late downloads show up and finish: watch for at least 4 s after gameplay started, then until no
  // request has started for 1.5 s, at most 12 s in all.
  const deadline = session.now() + 12_000;
  while (session.now() < cutoff + 4000) await sleep(session.page, 250);
  while (session.now() < deadline) {
    const latest = Math.max(0, ...session.network.map((entry) => entry.startedAt));
    const open = session.network.some((entry) => entry.finishedAt === null);
    if (!open && session.now() - latest > 1500) break;
    await sleep(session.page, 250);
  }

  const all = session.network.filter((entry) => !entry.failed || entry.transfer > 0);
  const initial = all.filter((entry) => entry.startedAt <= cutoff);
  const initialBytes = sum(initial, (entry) => entry.transfer);
  const totalBytes = sum(all, (entry) => entry.transfer);
  ctx.facts.initialBytes = initialBytes;
  ctx.facts.totalBytes = totalBytes;
  ctx.facts.initialRequests = initial.length;
  ctx.facts.totalRequests = all.length;
  if (session.profile !== 'desktop') return;

  const largest = [...all].sort((a, b) => b.transfer - a.transfer).slice(0, 8)
    .map((entry) => ({ file: name(entry.url), transfer: entry.transfer, decoded: entry.decoded, type: entry.type, beforeGameplay: entry.startedAt <= cutoff }));

  ctx.add({
    id: 'loading.initial-size', category: 'loading', title: 'Download before gameplay', weight: 3,
    status: initialBytes <= 8 * MB ? 'pass' : initialBytes <= 20 * MB ? 'warn' : 'fail',
    summary: `${mb(initialBytes)} in ${initial.length} requests before the player can play (${mb(sum(initial, (entry) => entry.decoded))} uncompressed).`,
    advice: initialBytes <= 8 * MB ? undefined
      : `Bring the first download under 8 MB. The largest files are ${largest.slice(0, 3).map((f) => `${f.file} (${mb(f.transfer)})`).join(', ')}. Compress textures to KTX2 and models with meshopt, and load what the first seconds do not need after gameplay starts.`,
    evidence: { initialBytes, initialRequests: initial.length, largest },
  });

  ctx.add({
    id: 'loading.total-size', category: 'loading', title: 'Total download', weight: 1,
    status: totalBytes <= 50 * MB ? 'pass' : totalBytes <= 250 * MB ? 'warn' : 'fail',
    summary: `${mb(totalBytes)} in ${all.length} requests by the time the page went quiet, ${mb(totalBytes - initialBytes)} of it after gameplay started.`,
    advice: totalBytes <= 50 * MB ? undefined : 'Large totals cost players on mobile data and exceed some portals\' limits. Stream or split late content.',
    evidence: { totalBytes, totalRequests: all.length },
  });

  ctx.add({
    id: 'loading.requests', category: 'loading', title: 'Requests before gameplay', weight: 1,
    status: initial.length <= 100 ? 'pass' : initial.length <= 300 ? 'warn' : 'fail',
    summary: `${initial.length} requests before gameplay.`,
    advice: initial.length <= 100 ? undefined : 'Bundle scripts and pack small images into atlases. Hundreds of small requests are slow on mobile networks even when the bytes are few.',
    evidence: { initialRequests: initial.length },
  });

  // Compression of text-like files. A local folder is served without compression by this tool, so it cannot be judged.
  const texty = all.filter((entry) => TEXT.test(entry.mime) && entry.decoded > 20 * 1024);
  const plain = texty.filter((entry) => !entry.encoding);
  if (ctx.local) {
    ctx.add({
      id: 'loading.compression', category: 'loading', title: 'Text files are compressed', status: 'info',
      summary: `Not judged for a local folder. ${texty.length} text file${texty.length === 1 ? '' : 's'} over 20 kB (${mb(sum(texty, (e) => e.decoded))}) will shrink to roughly a quarter with gzip or Brotli on a real host.`,
      evidence: { files: texty.map((entry) => ({ file: name(entry.url), decoded: entry.decoded })) },
    });
  } else {
    const wasted = sum(plain, (entry) => entry.decoded);
    ctx.add({
      id: 'loading.compression', category: 'loading', title: 'Text files are compressed', weight: 1,
      status: plain.length === 0 ? 'pass' : wasted > 500 * 1024 ? 'fail' : 'warn',
      summary: plain.length === 0
        ? `All ${texty.length} text files over 20 kB arrive compressed.`
        : `${plain.length} text file${plain.length === 1 ? '' : 's'} (${mb(wasted)}) arrive uncompressed: ${plain.slice(0, 4).map((e) => `${name(e.url)} (${kb(e.decoded)})`).join(', ')}.`,
      advice: plain.length === 0 ? undefined : 'Turn on gzip or Brotli for JavaScript, JSON, CSS, HTML, SVG and Wasm on the host. It usually cuts these files by 70% or more.',
      evidence: { uncompressed: plain.map((entry) => ({ file: name(entry.url), decoded: entry.decoded, mime: entry.mime })) },
    });
  }

  const broken = session.network.filter((entry) => entry.failed || entry.status >= 400);
  // A missing favicon is noise, not a broken game.
  // A request the page itself cancelled (aborted before any response) is not a missing file either.
  // A request to another host can fail because of the network the audit runs on. Report it, do not fail on it.
  const ownHost = new URL(session.url).hostname;
  const foreign = (entry: NetworkEntry): boolean => { try { return new URL(entry.url).hostname !== ownHost; } catch { return true; } };
  const serious = broken.filter((entry) => !/favicon/i.test(entry.url) && !foreign(entry) && !(entry.status === 0 && /ERR_ABORTED/.test(entry.failed ?? '')));
  const foreignFailed = broken.filter(foreign);
  ctx.add({
    id: 'loading.failed-requests', category: 'loading', title: 'No failed requests', weight: 2,
    status: serious.length > 0 ? 'fail' : broken.length > 0 ? 'warn' : 'pass',
    summary: broken.length === 0 ? 'Every request succeeded.'
      : `${broken.length} request${broken.length === 1 ? '' : 's'} failed: ${broken.slice(0, 4).map((e) => `${name(e.url)} (${e.failed ?? e.status})`).join(', ')}.`,
    advice: broken.length === 0 ? undefined
      : serious.length === 0 && foreignFailed.length > 0 ? 'The failed requests went to other hosts. That can be the network this audit ran on, but it is also what a player behind a filter gets: the game should work without them. Bundle fonts and libraries with the game.'
      : 'Fix or remove the missing files. A failed asset often shows up later as a missing texture or a silent game.',
    evidence: { failed: broken.map((entry) => ({ url: entry.url, status: entry.status, error: entry.failed })) },
  });
}
