import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PORTALS } from '../src/portals.ts';
import { CATEGORIES } from '../src/score.ts';
import type { AuditReport } from '../src/types.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('every check the example reports contain is documented', async () => {
  const docs = await readFile(path.join(root, 'docs', 'CHECKS.md'), 'utf8');
  const ids = new Set<string>(['hygiene.https']);
  for (const name of ['beacon-run', 'sloppy-game']) {
    const report = JSON.parse(await readFile(path.join(root, 'examples', name, 'report.json'), 'utf8')) as AuditReport;
    for (const check of report.checks) ids.add(check.id);
  }
  const missing = [...ids].filter((id) => !docs.includes(`\`${id}\``));
  assert.deepEqual(missing, [], 'check ids missing from docs/CHECKS.md');
  for (const id of Object.keys(PORTALS)) assert.ok(docs.includes(`portal.${id}`), `portal.${id}`);
});

test('the documented category weights are the ones in the code', async () => {
  const docs = await readFile(path.join(root, 'docs', 'CHECKS.md'), 'utf8');
  const row = `| ${CATEGORIES.map((category) => category.weight).join(' | ')} |`;
  assert.ok(docs.includes(row), `expected the weights row "${row}"`);
  assert.equal(CATEGORIES.reduce((sum, category) => sum + category.weight, 0), 100);
});

test('the example reports hold no paths from the machine that made them', async () => {
  for (const name of ['beacon-run', 'sloppy-game']) {
    for (const file of ['report.json', 'report.md', 'report.html']) {
      const text = await readFile(path.join(root, 'examples', name, file), 'utf8');
      assert.doesNotMatch(text, /\/home\/|\/Users\/|127\.0\.0\.1:\d/, `${name}/${file}`);
    }
  }
});
