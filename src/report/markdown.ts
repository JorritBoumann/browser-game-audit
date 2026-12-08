import type { AuditReport, Status } from '../types.ts';

const ICON: Record<Status, string> = { pass: '✅', warn: '⚠️', fail: '❌', info: 'ℹ️', skip: '➖' };

/** The report as Markdown, sized for a pull request comment or a job summary. */
export function markdownReport(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`## Game audit: ${report.score}/100 (${report.grade})`, '', `\`${report.target}\``, '');
  lines.push('| Area | Score | Passed | Warnings | Failed |', '| --- | ---: | ---: | ---: | ---: |');
  for (const c of report.categories) lines.push(`| ${c.title} | ${c.score ?? 'n/a'} | ${c.pass} | ${c.warn} | ${c.fail} |`);
  const problems = report.checks.filter((check) => (check.status === 'fail' || check.status === 'warn') && !check.id.startsWith('portal.'));
  if (problems.length) {
    lines.push('', '### What to fix', '');
    for (const check of problems.sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail') || (b.weight ?? 1) - (a.weight ?? 1))) {
      lines.push(`- ${ICON[check.status]} **${check.title}** (\`${check.id}\`): ${check.summary}${check.advice ? ` _${check.advice}_` : ''}`);
    }
  } else {
    lines.push('', 'Nothing to fix: every scored check passed.');
  }
  const portals = report.checks.filter((check) => check.id.startsWith('portal.'));
  if (portals.length) {
    lines.push('', '### Portal size limits', '');
    for (const check of portals) lines.push(`- ${ICON[check.status]} ${check.title.replace(' size limits', '')}: ${check.summary}`);
  }
  if (report.environment.softwareRendering) lines.push('', '_Frame rate was measured on a software renderer and is not part of the score._');
  return lines.join('\n') + '\n';
}
