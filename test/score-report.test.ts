import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig, parseStart } from '../src/config.ts';
import { portalChecks, PORTALS } from '../src/portals.ts';
import { badge } from '../src/report/badge.ts';
import { htmlReport } from '../src/report/html.ts';
import { markdownReport } from '../src/report/markdown.ts';
import { terminalReport } from '../src/report/terminal.ts';
import { score } from '../src/score.ts';
import type { AuditReport, Check } from '../src/types.ts';

const check = (id: string, status: Check['status'], weight?: number): Check =>
  ({ id, category: id.split('.')[0] as Check['category'], title: id, status, summary: `${id} is ${status}`, weight, advice: status === 'fail' ? 'Fix <it> & retry' : undefined });

const report = (checks: Check[]): AuditReport => ({
  tool: { name: 'browser-game-audit', version: 'test' }, target: 'https://example.com/<game>', url: 'https://example.com/', startedAt: '2026-12-08T00:00:00.000Z', durationMs: 12_000,
  environment: { browser: 'chromium 1', renderer: 'llvmpipe', softwareRendering: true, platform: 'linux' }, ...score(checks), checks, screenshots: [],
});

test('score: weighted mean per category, then across categories', () => {
  const result = score([check('loading.a', 'pass', 3), check('loading.b', 'fail', 1), check('input.a', 'warn')]);
  assert.equal(result.categories.find((c) => c.id === 'loading')!.score, 75);
  assert.equal(result.categories.find((c) => c.id === 'input')!.score, 50);
  // (20 * 75 + 10 * 50) / 30
  assert.equal(result.score, 67);
  assert.equal(result.grade, 'C');
  assert.equal(result.categories.find((c) => c.id === 'mobile')!.score, null, 'a category with no checks has no score');
});

test('score: information does not count, and a critical failure caps the total', () => {
  assert.equal(score([check('loading.a', 'pass'), check('loading.b', 'info')]).score, 100);
  const capped = score([check('loading.a', 'pass', 10), check('rendering.a', 'pass', 10), check('mobile.renders', 'fail', 3), check('mobile.b', 'pass', 30)]);
  assert.ok(capped.score <= 49);
  assert.equal(capped.grade, 'D');
});

test('score: a category whose main measurement was not scored is left out', () => {
  const result = score([{ ...check('performance.frame-rate', 'info', 3), main: true }, check('performance.memory', 'pass'), check('loading.a', 'warn'),
    check('mobile.frame-rate', 'info', 3), check('mobile.touch', 'pass')]);
  assert.equal(result.categories.find((c) => c.id === 'performance')!.score, null);
  assert.equal(result.categories.find((c) => c.id === 'mobile')!.score, 100, 'other categories keep their score');
  // (20 * 50 + 15 * 100) / 35
  assert.equal(result.score, 71);
});

test('portal limits compare the measured sizes with each portal', () => {
  const checks = portalChecks({ initialBytes: 12 * 1024 * 1024, totalBytes: 30 * 1024 * 1024, totalRequests: 40 }, PORTALS);
  const status = Object.fromEntries(checks.map((c) => [c.id, c.status]));
  assert.deepEqual(status, { 'portal.poki': 'fail', 'portal.crazygames': 'pass', 'portal.crazygames-mobile': 'pass', 'portal.gamesnacks': 'pass' });
  assert.ok(checks.every((c) => c.weight === 0), 'portal limits never change the score');
  assert.match(checks[0]!.summary, /12\.0 MB of 8 MB/);
});

test('reports: terminal, Markdown, HTML and badge all carry the score and the problems', async () => {
  const sample = report([check('loading.size', 'fail', 3), check('input.keys', 'warn'), check('rendering.ok', 'pass')]);
  const text = terminalReport(sample);
  assert.match(text, /loading\.size/);
  assert.match(text, /Fix <it> & retry/);
  assert.doesNotMatch(text, /rendering\.ok/, 'passed checks are hidden unless verbose');
  assert.match(terminalReport(sample, true), /rendering\.ok/);

  const md = markdownReport(sample);
  assert.match(md, new RegExp(`## Game audit: ${sample.score}/100`));
  assert.match(md, /\*\*loading\.size\*\*/);

  const html = await htmlReport(sample);
  assert.match(html, /https:\/\/example\.com\/&lt;game&gt;/, 'the target is escaped');
  assert.match(html, /Fix &lt;it&gt; &amp; retry/);
  assert.doesNotMatch(html, /<script/i, 'the report runs no script');
  assert.match(html, /Frame rate was not scored/);

  const svg = badge(sample);
  assert.match(svg, new RegExp(`>${sample.score} ${sample.grade}<`));
});

test('config: reads known settings, rejects unknown ones, parses start steps', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'audit-config-'));
  try {
    assert.deepEqual(await loadConfig(undefined, folder), {});
    await writeFile(path.join(folder, 'game-audit.config.json'), JSON.stringify({ minScore: 80, keys: ['KeyZ'], start: [{ key: 'Enter' }] }));
    assert.deepEqual(await loadConfig(undefined, folder), { minScore: 80, keys: ['KeyZ'], start: [{ key: 'Enter' }] });
    await writeFile(path.join(folder, 'bad.json'), JSON.stringify({ minimumScore: 80 }));
    await assert.rejects(loadConfig('bad.json', folder), /unknown setting minimumScore/);
    await assert.rejects(loadConfig('missing.json', folder), /not found/);
    assert.ok((await readFile(path.join(folder, 'bad.json'), 'utf8')).length > 0);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  assert.deepEqual(parseStart('click, wait:500, key:Enter, click:0.2:0.9'), [{ click: [0.5, 0.5] }, { wait: 500 }, { key: 'Enter' }, { click: [0.2, 0.9] }]);
  assert.throws(() => parseStart('tap'), /cannot read step/);
  assert.throws(() => parseStart('click:2:0'), /from 0 to 1/);
});
