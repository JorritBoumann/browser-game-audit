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
const run = async (name: string) => audit({ target: fixture(name), channel, profiles: ['desktop'], embed: false, sampleSeconds: 1 }, await browser());

test('a well-built game pauses, goes quiet and comes back', async () => {
  const report = await run('good');
  assert.equal(check(report, 'lifecycle.pauses-when-hidden').status, 'pass');
  assert.equal(check(report, 'lifecycle.audio-stops').status, 'pass');
  assert.equal(check(report, 'lifecycle.resumes').status, 'pass');
  assert.equal(check(report, 'hygiene.errors').status, 'pass');
  assert.equal(check(report, 'hygiene.dialogs').status, 'pass');
  assert.equal(check(report, 'hygiene.third-party').status, 'pass');
  assert.equal(check(report, 'hygiene.page-basics').status, 'pass');
});

test('a game that ignores the tab being hidden fails, and so does its sound', async () => {
  const report = await run('sloppy');
  assert.equal(check(report, 'lifecycle.pauses-when-hidden').status, 'fail');
  assert.equal(check(report, 'lifecycle.audio-stops').status, 'fail');
  assert.equal(check(report, 'hygiene.dialogs').status, 'warn');
  assert.match(check(report, 'hygiene.dialogs').summary, /Welcome to my game/);
  assert.equal(check(report, 'hygiene.page-basics').status, 'warn');
});

test('uncaught errors fail the audit of a broken game', async () => {
  const report = await run('broken');
  const errors = check(report, 'hygiene.errors');
  assert.equal(errors.status, 'fail');
  assert.match(errors.summary, /undefinedFunctionCall/);
  assert.deepEqual(errors.evidence!.console, ['Texture atlas failed to load']);
});
