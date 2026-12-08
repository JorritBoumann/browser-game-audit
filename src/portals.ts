import { mb, MB } from './probes/context.ts';
import type { Check, PortalBudget } from './types.ts';

// Published size limits of web game portals. They change: each entry carries its
// source and the date it was last read. Override or extend them with "budgets"
// in the config file.
export const PORTALS: Record<string, PortalBudget> = {
  poki: {
    name: 'Poki', initialMB: 8,
    source: 'https://sdk.poki.com/new-requirements', checked: '2026-12-08',
  },
  crazygames: {
    name: 'CrazyGames', initialMB: 50, totalMB: 250, files: 1500,
    source: 'https://docs.crazygames.com/requirements/technical/', checked: '2026-12-08',
  },
  'crazygames-mobile': {
    name: 'CrazyGames mobile homepage', initialMB: 20,
    source: 'https://docs.crazygames.com/requirements/technical/', checked: '2026-12-08',
  },
  gamesnacks: {
    name: 'GameSnacks', initialMB: 15,
    source: 'https://developers.google.com/gamesnacks/developer', checked: '2026-12-08',
  },
};

export type Measured = { initialBytes: number; totalBytes: number; totalRequests: number };

/**
 * One check per portal. They carry weight 0: a game that is too big for one
 * portal is not a worse game, so the limits are shown next to the score, not in it.
 */
export function portalChecks(measured: Measured, budgets: Record<string, PortalBudget>): Check[] {
  return Object.entries(budgets).map(([id, budget]) => {
    const over: string[] = [];
    if (budget.initialMB !== undefined && measured.initialBytes > budget.initialMB * MB) over.push(`first download ${mb(measured.initialBytes)} of ${budget.initialMB} MB`);
    if (budget.totalMB !== undefined && measured.totalBytes > budget.totalMB * MB) over.push(`total ${mb(measured.totalBytes)} of ${budget.totalMB} MB`);
    if (budget.files !== undefined && measured.totalRequests > budget.files) over.push(`${measured.totalRequests} of ${budget.files} files`);
    const limits = [budget.initialMB !== undefined && `first download ${budget.initialMB} MB`, budget.totalMB !== undefined && `total ${budget.totalMB} MB`, budget.files !== undefined && `${budget.files} files`].filter(Boolean).join(', ');
    return {
      id: `portal.${id}`, category: 'loading', title: `${budget.name} size limits`, weight: 0,
      status: over.length === 0 ? 'pass' : 'fail',
      summary: over.length === 0
        ? `Within the limits (${limits}): first download ${mb(measured.initialBytes)}, total ${mb(measured.totalBytes)}, ${measured.totalRequests} files.`
        : `Over the limit: ${over.join('; ')}.`,
      advice: over.length === 0 ? undefined : `Limits as published${budget.checked ? ` (read ${budget.checked})` : ''}: ${limits}. Check ${budget.source ?? 'the portal\'s requirements page'} for the current numbers.`,
      evidence: { ...budget, ...measured },
    } satisfies Check;
  });
}
