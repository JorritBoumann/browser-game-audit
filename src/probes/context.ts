import type { Session, Surface } from '../browser.ts';
import type { AuditOptions, Check, Screenshot } from '../types.ts';

/** What the probes of one browser session share. */
export type ProbeContext = {
  options: AuditOptions;
  session: Session;
  /** True when the audited target is a local folder served by this tool. */
  local: boolean;
  softwareRendering: boolean;
  checks: Check[];
  screenshots: Screenshot[];
  add(check: Check): void;
  /** Saves a screenshot for the report (when an output folder is set). */
  keep(name: string, caption: string, png: Buffer): Promise<void>;
  /** Facts one probe leaves for the next. */
  facts: {
    surface?: Surface;
    firstFrameMs?: number | null;
    reachedGameplay?: boolean;
    gameplayMs?: number;
    initialBytes?: number;
    totalBytes?: number;
    initialRequests?: number;
    totalRequests?: number;
  };
};

export const MB = 1024 * 1024;
export const mb = (bytes: number): string => (bytes < 100 * 1024 ? `${Math.round(bytes / 1024)} kB` : `${(bytes / MB).toFixed(bytes < 10 * MB ? 2 : 1)} MB`);
export const kb = (bytes: number): string => `${Math.round(bytes / 1024)} kB`;
export const ms = (value: number): string => (value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`);
export const pct = (value: number): string => `${Math.round(value * 100)}%`;
export const sleep = (page: { waitForTimeout(ms: number): Promise<void> }, value: number): Promise<void> => page.waitForTimeout(value);
