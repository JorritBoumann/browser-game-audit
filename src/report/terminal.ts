import { CATEGORIES } from '../score.ts';
import type { AuditReport, Check, Status } from '../types.ts';

const useColour = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number, text: string): string => (useColour ? `\x1b[${code}m${text}\x1b[0m` : text);
const MARK: Record<Status, string> = { pass: paint(32, '✓'), warn: paint(33, '!'), fail: paint(31, '✗'), info: paint(36, 'i'), skip: paint(90, '-') };

const wrap = (text: string, width: number, indent: string): string => {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line.length + word.length + 1 > width && line) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines.join(`\n${indent}`);
};

/** The report as plain text for a terminal. `verbose` also lists the checks that passed. */
export function terminalReport(report: AuditReport, verbose = false): string {
  const out: string[] = [];
  const colour = report.score >= 75 ? 32 : report.score >= 45 ? 33 : 31;
  out.push('', `${paint(1, 'Game audit')}  ${report.target}`, '');
  out.push(`  ${paint(colour, paint(1, `${report.score}`))} / 100   grade ${paint(colour, report.grade)}`, '');
  for (const category of report.categories) {
    const bar = category.score === null ? paint(90, 'not measured') : `${'█'.repeat(Math.round(category.score / 10)).padEnd(10, '░')} ${String(category.score).padStart(3)}`;
    out.push(`  ${category.title.padEnd(20)} ${bar}`);
  }
  out.push('');
  const line = (check: Check): void => {
    out.push(`  ${MARK[check.status]} ${paint(1, check.title)}  ${paint(90, check.id)}`);
    out.push(`    ${wrap(check.summary, 96, '    ')}`);
    if (check.advice) out.push(`    ${paint(36, '→')} ${wrap(check.advice, 94, '      ')}`);
  };
  for (const { id, title } of CATEGORIES) {
    const checks = report.checks.filter((check) => check.category === id && !check.id.startsWith('portal.'));
    const shown = checks.filter((check) => verbose || check.status === 'fail' || check.status === 'warn');
    if (shown.length === 0) continue;
    out.push(paint(1, title));
    shown.forEach(line);
    out.push('');
  }
  const portals = report.checks.filter((check) => check.id.startsWith('portal.'));
  if (portals.length) {
    out.push(paint(1, 'Portal size limits'));
    for (const check of portals) out.push(`  ${MARK[check.status]} ${check.title.replace(' size limits', '').padEnd(28)} ${check.summary}`);
    out.push('');
  }
  const count = (status: Status): number => report.checks.filter((check) => check.status === status && !check.id.startsWith('portal.')).length;
  out.push(`  ${count('pass')} passed, ${count('warn')} warnings, ${count('fail')} failed, ${count('info')} for information. ${(report.durationMs / 1000).toFixed(0)} s.`);
  if (report.environment.softwareRendering) out.push(`  ${paint(33, 'Note:')} this browser draws on the CPU (${report.environment.renderer.slice(0, 60)}). Frame rate was measured but not scored.`);
  out.push('');
  return out.join('\n');
}
