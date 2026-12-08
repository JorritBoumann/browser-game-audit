import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { AuditReport } from '../src/types.ts';
import { channel, fixture } from './helpers.ts';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.ts');
const run = (args: string[]): Promise<{ code: number; stdout: string; stderr: string }> =>
  new Promise((resolve) => execFile(process.execPath, [cli, ...args], { env: { ...process.env, NO_COLOR: '1' }, timeout: 180_000 },
    (error, stdout, stderr) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : 2) : 0, stdout, stderr })));

test('cli: help, version and bad input', async () => {
  assert.match((await run(['--help'])).stdout, /Usage/);
  assert.match((await run(['--version'])).stdout, /^\d+\.\d+\.\d+/);
  const missing = await run(['./does-not-exist']);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /Not a URL and not a folder/);
  assert.equal((await run([fixture('good'), '--profiles', 'tablet'])).code, 2);
});

test('cli: writes every report file and enforces --min-score', async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'audit-cli-'));
  try {
    const good = await run([fixture('good'), '--out', out, '--channel', channel, '--seconds', '1', '--profiles', 'desktop', '--no-embed', '--min-score', '90', '--quiet']);
    assert.equal(good.code, 0, good.stderr);
    for (const file of ['report.html', 'report.json', 'report.md', 'badge.svg', 'desktop-gameplay.png']) assert.ok(existsSync(path.join(out, file)), file);
    const report = JSON.parse(await readFile(path.join(out, 'report.json'), 'utf8')) as AuditReport;
    assert.ok(report.score >= 90);
    assert.match(await readFile(path.join(out, 'report.html'), 'utf8'), /data:image\/png;base64/);

    const bad = await run([fixture('blank'), '--no-files', '--channel', channel, '--seconds', '1', '--profiles', 'desktop', '--no-embed', '--min-score', '90', '--quiet']);
    assert.equal(bad.code, 1);
    assert.match(bad.stderr, /below the required 90/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
