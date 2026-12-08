import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { audit } from '../src/audit.ts';
import type { AuditReport, Status } from '../src/types.ts';
import { browser, channel, closeBrowser, fixture } from './helpers.ts';

after(closeBrowser);

const status = (report: AuditReport, id: string): Status | undefined => report.checks.find((check) => check.id === id)?.status;
const run = async (target: string) => audit({ target, channel, profiles: ['desktop'], sampleSeconds: 1 }, await browser());

test('a well-built game passes the loading and rendering checks', async () => {
  const report = await run(fixture('good'));
  for (const id of ['rendering.surface', 'rendering.not-blank', 'rendering.api', 'rendering.resolution', 'rendering.fills-viewport',
    'loading.first-frame', 'loading.initial-size', 'loading.total-size', 'loading.requests', 'loading.failed-requests', 'input.start']) {
    assert.equal(status(report, id), 'pass', id);
  }
  assert.equal(status(report, 'loading.compression'), 'info', 'a local folder is not judged on compression');
  assert.match(report.checks.find((c) => c.id === 'rendering.api')!.summary, /Canvas 2D/);
});

test('a canvas that only clears to one colour is reported as blank', async () => {
  const report = await run(fixture('blank'));
  assert.equal(status(report, 'rendering.not-blank'), 'fail');
  assert.equal(status(report, 'loading.first-frame'), 'fail');
  assert.ok(report.score <= 49, 'a game that draws nothing cannot score above 49');
  assert.match(report.checks.find((c) => c.id === 'rendering.api')!.summary, /WebGL/);
});

test('missing files are reported', async () => {
  const report = await run(fixture('broken'));
  assert.equal(status(report, 'loading.failed-requests'), 'fail');
  assert.match(report.checks.find((c) => c.id === 'loading.failed-requests')!.summary, /missing-engine\.js/);
});

test('a stretched fixed-size canvas is reported', async () => {
  const report = await run(fixture('sloppy'));
  assert.equal(status(report, 'rendering.resolution'), 'warn');
  assert.equal(status(report, 'rendering.fills-viewport'), 'warn');
});

test('a heavy first download fails the size check, and late downloads are counted separately', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'audit-heavy-'));
  try {
    await cp(fixture('good'), folder, { recursive: true });
    await writeFile(path.join(folder, 'textures.bin'), randomBytes(21 * 1024 * 1024));
    await writeFile(path.join(folder, 'level2.bin'), randomBytes(3 * 1024 * 1024));
    const html = await readFile(path.join(folder, 'index.html'), 'utf8');
    // textures.bin is fetched at load; level2.bin only once the player has been in the game for a moment.
    await writeFile(path.join(folder, 'index.html'), html.replace('</body>',
      `<script>fetch('./textures.bin').then(r => r.arrayBuffer()); let late; addEventListener('keydown', () => { clearTimeout(late); late = setTimeout(() => fetch('./level2.bin').then(r => r.arrayBuffer()), 2500); });</script></body>`));
    const report = await run(folder);
    const initial = report.checks.find((c) => c.id === 'loading.initial-size')!;
    assert.equal(initial.status, 'fail');
    const bytes = initial.evidence!.initialBytes as number;
    assert.ok(bytes > 21 * 1024 * 1024 && bytes < 22 * 1024 * 1024, `initial ${bytes}`);
    const total = report.checks.find((c) => c.id === 'loading.total-size')!.evidence!.totalBytes as number;
    assert.ok(total > 24 * 1024 * 1024, `total ${total}`);
    assert.match(initial.advice!, /textures\.bin/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
