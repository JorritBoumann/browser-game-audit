import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { audit } from '../src/audit.ts';
import type { AuditReport, Check } from '../src/types.ts';
import { browser, channel, closeBrowser, fixture } from './helpers.ts';

after(closeBrowser);

const check = (report: AuditReport, id: string): Check => {
  const found = report.checks.find((c) => c.id === id);
  assert.ok(found, `check ${id} is in the report`);
  return found;
};
const run = async (name: string, extra = {}) => audit({ target: fixture(name), channel, profiles: ['desktop'], embed: false, sampleSeconds: 2, ...extra }, await browser());

test('a well-built game handles keys and keeps them from the page', async () => {
  const report = await run('good', { trustFrameRate: true });
  assert.equal(check(report, 'input.keyboard').status, 'pass');
  assert.equal(check(report, 'input.keys-scroll').status, 'pass');
  assert.match(check(report, 'input.methods').summary, /keyboard, mouse or pointer, touch/);
  const frames = check(report, 'performance.frame-rate');
  assert.ok((frames.evidence!.frames as number) > 30, 'frames were sampled');
  // On a busy CPU-only machine an occasional stall is possible; a well-built game must never fail this.
  assert.notEqual(check(report, 'performance.long-tasks').status, 'fail');
  assert.equal(check(report, 'performance.memory').status, 'pass');
});

test('keys that scroll the page are a failure', async () => {
  const report = await run('sloppy', { trustFrameRate: true });
  const scroll = check(report, 'input.keys-scroll');
  assert.equal(scroll.status, 'fail');
  assert.match(scroll.advice!, /preventDefault/);
});

test('a busy main thread shows up as long tasks and slow frames', async () => {
  const report = await run('sloppy', { trustFrameRate: true });
  const frames = check(report, 'performance.frame-rate');
  assert.notEqual(frames.status, 'pass');
  assert.ok((frames.evidence!.p95Ms as number) > 30, `p95 ${frames.evidence!.p95Ms}`);
});

test('frame rate is reported but not scored on a software renderer', async () => {
  const report = await run('good');
  if (!report.environment.softwareRendering) return; // this machine has a GPU: nothing to check
  assert.equal(check(report, 'performance.frame-rate').status, 'info');
  assert.match(check(report, 'performance.frame-rate').summary, /Not scored/);
  assert.equal(report.categories.find((c) => c.id === 'performance')!.fail, 0);
});
