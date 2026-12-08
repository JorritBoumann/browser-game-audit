import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { audit } from '../src/audit.ts';
import type { AuditReport, Check } from '../src/types.ts';
import { browser, channel, closeBrowser, fixture, serveFixture } from './helpers.ts';

after(closeBrowser);

const check = (report: AuditReport, id: string): Check => {
  const found = report.checks.find((c) => c.id === id);
  assert.ok(found, `check ${id} is in the report`);
  return found;
};

test('a well-built game passes every phone check', async () => {
  const report = await audit({ target: fixture('good'), channel, profiles: ['phone'], embed: false, sampleSeconds: 1 }, await browser());
  for (const id of ['mobile.renders', 'mobile.viewport-meta', 'mobile.fits-screen', 'mobile.touch', 'mobile.no-page-scroll', 'mobile.tap-starts', 'mobile.portrait', 'mobile.pixel-ratio']) {
    assert.equal(check(report, id).status, 'pass', id);
  }
  assert.ok(check(report, 'mobile.frame-rate'));
});

test('a desktop-only game fails on the phone', async () => {
  const report = await audit({ target: fixture('sloppy'), channel, profiles: ['phone'], embed: false, sampleSeconds: 1 }, await browser());
  assert.equal(check(report, 'mobile.viewport-meta').status, 'fail');
  assert.equal(check(report, 'mobile.fits-screen').status, 'fail');
  assert.equal(check(report, 'mobile.touch').status, 'warn', 'mouse listeners only');
  assert.equal(check(report, 'mobile.no-page-scroll').status, 'fail');
});

test('a well-built game runs in a frame, without storage, from a subfolder', async () => {
  const report = await audit({ target: fixture('good'), channel, profiles: [], sampleSeconds: 1 }, await browser());
  for (const id of ['embedding.loads-in-iframe', 'embedding.fits-frame', 'embedding.keys-in-frame', 'embedding.storage-blocked', 'embedding.relative-paths']) {
    assert.equal(check(report, id).status, 'pass', id);
  }
});

test('root-absolute URLs and unguarded storage break an embedded game', async () => {
  const report = await audit({ target: fixture('sloppy'), channel, profiles: [], sampleSeconds: 1 }, await browser());
  assert.equal(check(report, 'embedding.relative-paths').status, 'fail');
  assert.match(check(report, 'embedding.relative-paths').summary, /game\.js/);
  assert.notEqual(check(report, 'embedding.storage-blocked').status, 'pass');
  assert.equal(check(report, 'embedding.fits-frame').status, 'warn');
});

test('a host that forbids framing is reported with the header that does it', async () => {
  const server = await serveFixture('good', { headers: { 'x-frame-options': 'DENY' } });
  try {
    const report = await audit({ target: server.url, channel, profiles: [], sampleSeconds: 1 }, await browser());
    const framed = check(report, 'embedding.loads-in-iframe');
    assert.equal(framed.status, 'fail');
    assert.match(framed.summary, /X-Frame-Options: DENY/);
  } finally {
    await server.close();
  }
});
