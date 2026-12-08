import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CATEGORIES } from '../score.ts';
import type { AuditReport, Check, Status } from '../types.ts';

const esc = (text: unknown): string => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LABEL: Record<Status, string> = { pass: 'Pass', warn: 'Warning', fail: 'Fail', info: 'Info', skip: 'Skipped' };
const tone = (score: number | null): string => (score === null ? 'none' : score >= 90 ? 'good' : score >= 60 ? 'mid' : 'bad');

const CSS = `
:root{--bg:#f6f5f1;--card:#fff;--ink:#1d1f24;--soft:#5d6470;--line:#e3e1da;--good:#1f8a4c;--mid:#b7791f;--bad:#c53030;--info:#2b6cb0;--none:#8a8f98}
@media(prefers-color-scheme:dark){:root{--bg:#14161a;--card:#1d2026;--ink:#e9ebef;--soft:#9aa2ae;--line:#2c3038;--good:#4ade80;--mid:#fbbf24;--bad:#f87171;--info:#60a5fa;--none:#6b7280}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1040px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:15px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--soft);margin:0 0 6px}
h2{font-size:20px;margin:44px 0 14px}.target{font-size:26px;font-weight:700;word-break:break-all;margin:0 0 4px}
.meta{color:var(--soft);font-size:13px}.top{display:grid;grid-template-columns:auto 1fr;gap:36px;align-items:center;margin:28px 0 8px}
.ring{position:relative;width:168px;height:168px}.ring svg{transform:rotate(-90deg)}.ring b{position:absolute;inset:0;display:grid;place-items:center;font-size:52px;font-weight:800}
.ring span{position:absolute;left:0;right:0;bottom:30px;text-align:center;font-size:13px;color:var(--soft);font-weight:600}
.cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}
.cat{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}.cat i{font-style:normal;font-size:13px;color:var(--soft)}
.cat strong{display:block;font-size:24px}.bar{height:5px;border-radius:3px;background:var(--line);margin-top:8px;overflow:hidden}.bar u{display:block;height:100%}
.good{color:var(--good)}.mid{color:var(--mid)}.bad{color:var(--bad)}.none{color:var(--none)}
.bg-good{background:var(--good)}.bg-mid{background:var(--mid)}.bg-bad{background:var(--bad)}.bg-none{background:var(--none)}
.note{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--mid);border-radius:8px;padding:12px 16px;margin:20px 0;font-size:14px}
.check{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:8px 0;display:grid;grid-template-columns:84px 1fr;gap:6px 14px}
.chip{font-size:12px;font-weight:700;border-radius:999px;padding:3px 0;text-align:center;height:24px;color:#fff}
.chip.pass{background:var(--good)}.chip.warn{background:var(--mid)}.chip.fail{background:var(--bad)}.chip.info{background:var(--info)}.chip.skip{background:var(--none)}
@media(prefers-color-scheme:dark){.chip{color:#14161a}}
.check h3{margin:0;font-size:15px}.check code{font-size:12px;color:var(--soft);font-weight:400;margin-left:8px}
.check p{margin:4px 0 0}.advice{color:var(--soft)}.advice::before{content:"How to fix: ";font-weight:600;color:var(--ink)}
details{margin-top:8px}summary{cursor:pointer;font-size:12px;color:var(--soft)}pre{font-size:12px;overflow:auto;background:var(--bg);padding:10px;border-radius:6px;margin:6px 0 0}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}figure{margin:0}figure img{width:100%;border-radius:8px;border:1px solid var(--line);display:block}
figcaption{font-size:13px;color:var(--soft);margin-top:6px}table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}
td,th{text-align:left;padding:10px 14px;border-top:1px solid var(--line);font-size:14px;vertical-align:top}th{border-top:0;color:var(--soft);font-weight:600}
footer{margin-top:56px;color:var(--soft);font-size:13px}a{color:var(--info)}
@media(max-width:640px){.top{grid-template-columns:1fr}.check{grid-template-columns:1fr}.chip{width:84px}}
`;

function checkBlock(check: Check): string {
  return `<div class="check"><div class="chip ${check.status}">${LABEL[check.status]}</div><div>
<h3>${esc(check.title)}<code>${esc(check.id)}</code></h3><p>${esc(check.summary)}</p>
${check.advice ? `<p class="advice">${esc(check.advice)}</p>` : ''}
${check.evidence ? `<details><summary>Measurements</summary><pre>${esc(JSON.stringify(check.evidence, null, 2))}</pre></details>` : ''}
</div></div>`;
}

/** A single self-contained HTML page: no external files, screenshots embedded. */
export async function htmlReport(report: AuditReport, shotsDir?: string): Promise<string> {
  const circumference = 2 * Math.PI * 74;
  const cats = report.categories.map((c) => `<div class="cat"><i>${esc(c.title)}</i><strong class="${tone(c.score)}">${c.score ?? 'n/a'}</strong>
<div class="bar"><u class="bg-${tone(c.score)}" style="width:${c.score ?? 0}%"></u></div></div>`).join('');

  const order: Status[] = ['fail', 'warn', 'info', 'skip', 'pass'];
  const sections = CATEGORIES.map(({ id, title }) => {
    const checks = report.checks.filter((check) => check.category === id && !check.id.startsWith('portal.'))
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    return checks.length ? `<h2>${esc(title)}</h2>${checks.map(checkBlock).join('')}` : '';
  }).join('');

  const portals = report.checks.filter((check) => check.id.startsWith('portal.'));
  const portalTable = portals.length ? `<h2>Portal size limits</h2><table><tr><th>Portal</th><th>Result</th><th>Detail</th></tr>${portals.map((check) =>
    `<tr><td>${esc(check.title.replace(' size limits', ''))}</td><td class="${check.status === 'pass' ? 'good' : 'bad'}"><b>${check.status === 'pass' ? 'Within limits' : 'Over'}</b></td><td>${esc(check.summary)}${check.advice ? `<br><span class="meta">${esc(check.advice)}</span>` : ''}</td></tr>`).join('')}</table>
<p class="meta">Portal limits are shown for reference and are not part of the score.</p>` : '';

  let shots = '';
  if (shotsDir && report.screenshots.length) {
    const figures: string[] = [];
    for (const shot of report.screenshots) {
      const data = await readFile(path.join(shotsDir, shot.file)).catch(() => null);
      if (data) figures.push(`<figure><img alt="${esc(shot.caption)}" src="data:image/png;base64,${data.toString('base64')}"><figcaption>${esc(shot.caption)}</figcaption></figure>`);
    }
    if (figures.length) shots = `<h2>What the audit saw</h2><div class="shots">${figures.join('')}</div>`;
  }

  const count = (status: Status): number => report.checks.filter((check) => check.status === status && !check.id.startsWith('portal.')).length;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Game audit: ${esc(report.target)} (${report.score})</title><style>${CSS}</style></head><body><main>
<h1>Game audit</h1><p class="target">${esc(report.target)}</p>
<p class="meta">${esc(new Date(report.startedAt).toUTCString())} · ${(report.durationMs / 1000).toFixed(0)} s · ${esc(report.environment.browser)} · ${esc(report.environment.renderer)}</p>
<div class="top"><div class="ring"><svg width="168" height="168" viewBox="0 0 168 168"><circle cx="84" cy="84" r="74" fill="none" stroke="var(--line)" stroke-width="12"/>
<circle cx="84" cy="84" r="74" fill="none" stroke="var(--${tone(report.score)})" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(circumference * report.score / 100).toFixed(1)} ${circumference.toFixed(1)}"/></svg>
<b class="${tone(report.score)}">${report.score}</b><span>grade ${report.grade}</span></div>
<div><p>${count('pass')} checks passed, ${count('warn')} warnings, ${count('fail')} failed, ${count('info')} for information.</p><div class="cats">${cats}</div></div></div>
${report.environment.softwareRendering ? `<div class="note"><b>Frame rate was not scored.</b> This audit ran in a browser that draws on the CPU (${esc(report.environment.renderer)}), so frame times say nothing about a player's device. Everything else is unaffected. Run the audit on a machine with a GPU for frame rate.</div>` : ''}
${shots}${sections}${portalTable}
<footer>Made with <a href="https://github.com/JorritBoumann/browser-game-audit">browser-game-audit</a> ${esc(report.tool.version)}. What each check means and how it is measured: docs/CHECKS.md in the repository.</footer>
</main></body></html>`;
}
