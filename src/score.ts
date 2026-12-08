import type { CategoryId, CategoryScore, Check } from './types.ts';

// How checks become a score.
//
// Each check that passed counts 1, a warning counts 0.5, a failure counts 0,
// weighted by the check's weight. "info" and "skip" do not count. A category's
// score is the weighted mean of its checks, and the total is the weighted mean
// of the categories that have a score. One failed check with weight 3 or more
// caps the total at 49: a game that never draws a frame is not a C.
//
// A category whose main measurement could not be scored has no score at all.
// Frame rate measured on a software renderer is the usual case: the category
// then reads "not measured" and does not count, instead of showing 100 on the
// strength of a memory check.

export const CATEGORIES: { id: CategoryId; title: string; weight: number }[] = [
  { id: 'loading', title: 'Loading', weight: 20 },
  { id: 'rendering', title: 'Rendering', weight: 15 },
  { id: 'performance', title: 'Frame rate', weight: 15 },
  { id: 'input', title: 'Input', weight: 10 },
  { id: 'mobile', title: 'Phone', weight: 15 },
  { id: 'embedding', title: 'Embedding', weight: 12 },
  { id: 'lifecycle', title: 'Pause and resume', weight: 6 },
  { id: 'hygiene', title: 'Errors and hygiene', weight: 7 },
];

const VALUE = { pass: 1, warn: 0.5, fail: 0 } as const;

export function score(checks: Check[]): { score: number; grade: 'A' | 'B' | 'C' | 'D' | 'F'; categories: CategoryScore[] } {
  const categories: CategoryScore[] = CATEGORIES.map(({ id, title, weight }) => {
    const mine = checks.filter((check) => check.category === id);
    const main = mine.find((check) => (check.weight ?? 1) >= 3 && (check.status === 'info' || check.status === 'skip'));
    const scored = main ? [] : mine.filter((check) => check.status in VALUE);
    const total = scored.reduce((sum, check) => sum + (check.weight ?? 1), 0);
    const earned = scored.reduce((sum, check) => sum + (check.weight ?? 1) * VALUE[check.status as keyof typeof VALUE], 0);
    return {
      id, title, weight,
      score: total === 0 ? null : Math.round((earned / total) * 100),
      pass: scored.filter((c) => c.status === 'pass').length,
      warn: scored.filter((c) => c.status === 'warn').length,
      fail: scored.filter((c) => c.status === 'fail').length,
    };
  });
  const counted = categories.filter((category) => category.score !== null);
  const weight = counted.reduce((sum, category) => sum + category.weight, 0);
  let total = weight === 0 ? 0 : Math.round(counted.reduce((sum, category) => sum + category.weight * (category.score as number), 0) / weight);
  if (checks.some((check) => check.status === 'fail' && (check.weight ?? 1) >= 3)) total = Math.min(total, 49);
  const grade = total >= 90 ? 'A' : total >= 75 ? 'B' : total >= 60 ? 'C' : total >= 45 ? 'D' : 'F';
  return { score: total, grade, categories };
}
