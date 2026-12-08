import type { AuditReport } from '../types.ts';

/** A small SVG badge with the score, for a README. */
export function badge(report: Pick<AuditReport, 'score' | 'grade'>): string {
  const colour = report.score >= 90 ? '#2ea44f' : report.score >= 75 ? '#7cb342' : report.score >= 60 ? '#d4a017' : report.score >= 45 ? '#e67e22' : '#d73a49';
  const label = 'game audit';
  const value = `${report.score} ${report.grade}`;
  const left = 74;
  const right = 46;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${left + right}" height="20" role="img" aria-label="${label}: ${value}">
<title>${label}: ${value}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${left + right}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${left}" height="20" fill="#555"/><rect x="${left}" width="${right}" height="20" fill="${colour}"/><rect width="${left + right}" height="20" fill="url(#s)"/></g>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${left / 2}" y="14">${label}</text><text x="${left + right / 2}" y="14" font-weight="bold">${value}</text></g>
</svg>
`;
}
