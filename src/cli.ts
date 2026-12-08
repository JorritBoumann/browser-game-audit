#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { audit, DEFAULTS, VERSION } from './audit.ts';
import { loadConfig, parseStart } from './config.ts';
import { badge } from './report/badge.ts';
import { htmlReport } from './report/html.ts';
import { markdownReport } from './report/markdown.ts';
import { terminalReport } from './report/terminal.ts';
import type { ProfileName } from './types.ts';

const HELP = `game-audit ${VERSION}

Opens a browser game, plays it for a few seconds and writes a scored report.

Usage
  game-audit <url or folder> [options]

  game-audit https://example.com/my-game/
  game-audit ./dist --min-score 80

Options
  --out <folder>        Where to write report.html, report.json, report.md, badge.svg and
                        screenshots. Default: ./audit-report
  --no-files            Print the terminal report only, write nothing.
  --json                Print the report as JSON instead of text.
  --verbose             List the checks that passed too.
  --min-score <n>       Exit with code 1 when the score is below n. For CI.
  --profiles <list>     desktop, phone or both. Default: desktop,phone
  --start <steps>       How to get into gameplay. Default: click,wait:500,key:Enter,wait:300,key:Space
                        Steps: click, click:X:Y (0 to 1), key:NAME, wait:MILLISECONDS
  --keys <list>         Keys held while measuring. Default: arrows, W A S D, Space
  --seconds <n>         Seconds of play sampled for frame rate. Default: 5
  --skip <ids>          Check ids to leave out, comma separated.
  --no-embed            Leave out the iframe, blocked-storage and subfolder checks.
  --trust-frame-rate    Score frame rate even when the browser draws on the CPU.
  --channel <name>      Browser to use: chromium (default), chrome, msedge.
  --headed              Show the browser window.
  --force-webgpu        Start the browser with WebGPU forced on (needs a real GPU).
  --config <file>       Settings file. Default: game-audit.config.json in this folder, if present.
  --quiet               No progress lines.
  --version, --help

Exit codes: 0 audit done, 1 score below --min-score, 2 the audit could not run.
`;

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' }, 'no-files': { type: 'boolean' }, json: { type: 'boolean' }, verbose: { type: 'boolean' },
      'min-score': { type: 'string' }, profiles: { type: 'string' }, start: { type: 'string' }, keys: { type: 'string' },
      seconds: { type: 'string' }, skip: { type: 'string' }, 'no-embed': { type: 'boolean' }, 'trust-frame-rate': { type: 'boolean' },
      channel: { type: 'string' }, headed: { type: 'boolean' }, 'force-webgpu': { type: 'boolean' }, config: { type: 'string' }, quiet: { type: 'boolean' },
      version: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.version) { console.log(VERSION); return 0; }
  if (values.help || positionals.length === 0) { console.log(HELP); return values.help ? 0 : 2; }
  if (positionals.length > 1) throw new Error(`One target at a time. Got: ${positionals.join(', ')}`);

  const file = await loadConfig(values.config);
  const list = (text: string | undefined): string[] | undefined => text?.split(',').map((part) => part.trim()).filter(Boolean);
  const profiles = (list(values.profiles) ?? file.profiles ?? DEFAULTS.profiles) as ProfileName[];
  for (const profile of profiles) if (profile !== 'desktop' && profile !== 'phone') throw new Error(`Unknown profile "${profile}". Use desktop, phone or both.`);
  const seconds = values.seconds === undefined ? file.sampleSeconds ?? DEFAULTS.sampleSeconds : Number(values.seconds);
  if (!(seconds >= 1 && seconds <= 60)) throw new Error('--seconds must be a number from 1 to 60');
  const minScore = values['min-score'] === undefined ? file.minScore : Number(values['min-score']);
  if (minScore !== undefined && !(minScore >= 0 && minScore <= 100)) throw new Error('--min-score must be a number from 0 to 100');

  const outDir = values['no-files'] ? undefined : path.resolve(values.out ?? 'audit-report');
  const quiet = values.quiet || values.json;
  const report = await audit({
    target: positionals[0] as string,
    profiles,
    start: values.start ? parseStart(values.start) : file.start,
    keys: list(values.keys) ?? file.keys ?? DEFAULTS.keys,
    sampleSeconds: seconds,
    channel: values.channel ?? file.channel ?? process.env.PW_CHANNEL ?? DEFAULTS.channel,
    headless: !values.headed,
    budgets: file.budgets,
    skip: list(values.skip) ?? file.skip ?? [],
    embed: values['no-embed'] ? false : file.embed,
    trustFrameRate: values['trust-frame-rate'] ?? file.trustFrameRate,
    forceWebGPU: values['force-webgpu'],
    outDir,
    log: quiet ? undefined : (line) => process.stderr.write(`  ${line}\n`),
  });

  if (outDir) {
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
    await writeFile(path.join(outDir, 'report.md'), markdownReport(report));
    await writeFile(path.join(outDir, 'badge.svg'), badge(report));
    await writeFile(path.join(outDir, 'report.html'), await htmlReport(report, outDir));
  }
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(terminalReport(report, values.verbose));
    if (outDir) console.log(`  Report: ${path.join(outDir, 'report.html')}\n`);
  }
  if (minScore !== undefined && report.score < minScore) {
    console.error(`Score ${report.score} is below the required ${minScore}.`);
    return 1;
  }
  return 0;
}

main().then((code) => { process.exitCode = code; }, (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`game-audit: ${message}`);
  if (/Executable doesn't exist|browserType.launch/.test(message)) console.error('Install the browser with: npx playwright install chromium   (or use --channel chrome)');
  process.exitCode = 2;
});
