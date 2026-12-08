import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AuditOptions, StartStep } from './types.ts';

export type FileConfig = Partial<Pick<AuditOptions, 'profiles' | 'start' | 'keys' | 'sampleSeconds' | 'channel' | 'budgets' | 'skip' | 'embed' | 'trustFrameRate'>> & {
  /** Exit with an error when the score is lower. */
  minScore?: number;
};

const KNOWN = new Set(['profiles', 'start', 'keys', 'sampleSeconds', 'channel', 'budgets', 'skip', 'embed', 'trustFrameRate', 'minScore', '$schema']);

/** Reads game-audit.config.json from the given path, or from the current folder when it exists. */
export async function loadConfig(explicit?: string, cwd = process.cwd()): Promise<FileConfig> {
  const file = explicit ? path.resolve(cwd, explicit) : path.join(cwd, 'game-audit.config.json');
  if (!existsSync(file)) {
    if (explicit) throw new Error(`Config file not found: ${file}`);
    return {};
  }
  let parsed: unknown;
  try { parsed = JSON.parse(await readFile(file, 'utf8')); } catch (error) { throw new Error(`${file} is not valid JSON: ${(error as Error).message}`); }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${file} must contain a JSON object`);
  const unknown = Object.keys(parsed).filter((key) => !KNOWN.has(key));
  if (unknown.length) throw new Error(`${file}: unknown setting${unknown.length === 1 ? '' : 's'} ${unknown.join(', ')}. Known settings: ${[...KNOWN].filter((k) => k !== '$schema').join(', ')}`);
  return parsed as FileConfig;
}

/**
 * Parses the --start option: steps separated by commas.
 * `click` (centre), `click:0.5:0.8` (position as a share of the game's width and height), `key:Enter`, `wait:500`.
 */
export function parseStart(text: string): StartStep[] {
  return text.split(',').map((raw) => {
    const [kind, ...rest] = raw.trim().split(':');
    if (kind === 'click') {
      const x = rest[0] === undefined ? 0.5 : Number(rest[0]);
      const y = rest[1] === undefined ? 0.5 : Number(rest[1]);
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) throw new Error(`--start: click position must be two numbers from 0 to 1, got "${raw}"`);
      return { click: [x, y] };
    }
    if (kind === 'key' && rest[0]) return { key: rest[0] };
    if (kind === 'wait' && Number(rest[0]) >= 0) return { wait: Number(rest[0]) };
    throw new Error(`--start: cannot read step "${raw}". Use click, click:X:Y, key:NAME or wait:MILLISECONDS.`);
  });
}
