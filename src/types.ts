// The data model of an audit. Everything a reporter shows comes from these types,
// and report.json is exactly an AuditReport.

export type Status = 'pass' | 'warn' | 'fail' | 'info' | 'skip';

export type CategoryId = 'loading' | 'rendering' | 'performance' | 'input' | 'mobile' | 'embedding' | 'lifecycle' | 'hygiene';

export type Check = {
  /** Stable identifier, e.g. `loading.initial-size`. Documented in docs/CHECKS.md. */
  id: string;
  category: CategoryId;
  title: string;
  status: Status;
  /** What was measured, in one sentence, with the numbers. */
  summary: string;
  /** What to do about it. Present on warn and fail. */
  advice?: string;
  /** Raw numbers and lists behind the summary. */
  evidence?: Record<string, unknown>;
  /** Relative importance inside its category. Default 1. */
  weight?: number;
  /** The measurement its category exists for. If it could not be scored, the category has no score. */
  main?: boolean;
};

export type ProfileName = 'desktop' | 'phone';

export type StartStep =
  | { click: [number, number] }
  | { key: string }
  | { wait: number };

export type AuditOptions = {
  /** A URL, or a path to a folder with an index.html (it is served locally). */
  target: string;
  profiles: ProfileName[];
  /** How to get from page load into gameplay. Default: click the canvas, then Enter, then Space. */
  start?: StartStep[];
  /** Keys held during the input and frame-rate measurements. */
  keys: string[];
  /** Seconds of gameplay sampled for frame rate. */
  sampleSeconds: number;
  /** Playwright browser channel: 'chromium' (default) or an installed browser such as 'chrome'. */
  channel: string;
  headless: boolean;
  /** Override portal limits or add your own, in megabytes. */
  budgets?: Record<string, PortalBudget>;
  /** Score frame-rate checks even when the browser draws on the CPU. Off by default: such numbers do not describe a player's device. */
  trustFrameRate?: boolean;
  /** Start the browser with WebGPU forced on. Only useful on a machine with a GPU where headless mode hides it. */
  forceWebGPU?: boolean;
  /** Set to false to leave out the embedding checks (iframe, blocked storage, subfolder). */
  embed?: boolean;
  /** Check ids to leave out. */
  skip: string[];
  /** Write screenshots here. */
  outDir?: string;
  log?: (line: string) => void;
};

export type PortalBudget = {
  name: string;
  /** Megabytes downloaded before gameplay starts. */
  initialMB?: number;
  /** Megabytes downloaded in total. */
  totalMB?: number;
  files?: number;
  source?: string;
  checked?: string;
};

export type CategoryScore = { id: CategoryId; title: string; score: number | null; weight: number; pass: number; warn: number; fail: number };

export type Screenshot = { name: string; file: string; caption: string };

export type AuditReport = {
  tool: { name: string; version: string };
  target: string;
  url: string;
  startedAt: string;
  durationMs: number;
  environment: {
    browser: string;
    renderer: string;
    /** True when the browser draws on the CPU. Frame-rate numbers are then reported but not scored. */
    softwareRendering: boolean;
    platform: string;
  };
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  categories: CategoryScore[];
  checks: Check[];
  screenshots: Screenshot[];
};
