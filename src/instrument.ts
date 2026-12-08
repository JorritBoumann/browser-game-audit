// Runs inside every frame of the audited page before any of its own scripts.
// It only observes: which graphics contexts the game asks for, which events it
// listens to, whether it cancels the default action of game keys, what its
// AudioContexts are doing, and how evenly animation frames arrive.
//
// It is written as a function and injected as text, so it must not reference
// anything outside its own body.

export type PageProbe = {
  contexts: { type: string; ok: boolean }[];
  gpuAdapterRequested: boolean;
  listeners: Record<string, number>;
  keys: { code: string; prevented: boolean }[];
  audio: { state: string }[];
  frames: number[];
  sampling: boolean;
  storageBlocked: boolean;
};

export function instrument(blockStorage: boolean): void {
  const w = window as unknown as { __audit?: PageProbe & { audioRefs: AudioContext[] } };
  if (w.__audit) return;
  const probe: PageProbe & { audioRefs: AudioContext[] } = {
    contexts: [], gpuAdapterRequested: false, listeners: {}, keys: [], audio: [], frames: [], sampling: false,
    storageBlocked: blockStorage, audioRefs: [],
  };
  w.__audit = probe;

  // Graphics contexts.
  const wrapGetContext = (proto: { getContext?: unknown } | undefined): void => {
    if (!proto || typeof proto.getContext !== 'function') return;
    const original = proto.getContext as (this: unknown, ...args: unknown[]) => unknown;
    proto.getContext = function (this: unknown, ...args: unknown[]) {
      const result = original.apply(this, args);
      probe.contexts.push({ type: String(args[0]), ok: result !== null && result !== undefined });
      return result;
    };
  };
  wrapGetContext(HTMLCanvasElement.prototype as unknown as { getContext?: unknown });
  if (typeof OffscreenCanvas !== 'undefined') wrapGetContext(OffscreenCanvas.prototype as unknown as { getContext?: unknown });
  const gpu = (navigator as unknown as { gpu?: { requestAdapter?: (...args: unknown[]) => unknown } }).gpu;
  if (gpu && typeof gpu.requestAdapter === 'function') {
    const original = gpu.requestAdapter.bind(gpu);
    gpu.requestAdapter = (...args: unknown[]) => { probe.gpuAdapterRequested = true; return original(...args); };
  }

  // Event listeners the page registers.
  const watched = new Set(['visibilitychange', 'blur', 'focus', 'pagehide', 'keydown', 'keyup', 'pointerdown', 'pointermove',
    'touchstart', 'touchmove', 'mousedown', 'mousemove', 'wheel', 'resize', 'orientationchange', 'gamepadconnected', 'contextmenu']);
  const originalAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, ...rest: unknown[]) {
    if (watched.has(type)) {
      // Count only listeners added by the page's own scripts. Automation tooling injects helpers that add
      // listeners too; those run from evaluated code with no script URL in the call stack.
      const stack = String(new Error().stack ?? '');
      if (/(https?|file):\/\//.test(stack) && !stack.includes('__playwright')) probe.listeners[type] = (probe.listeners[type] ?? 0) + 1;
    }
    return (originalAdd as (this: EventTarget, ...args: unknown[]) => void).call(this, type, ...rest);
  };

  // Does the game cancel the default action of keys? Read the flag after the event has finished dispatching.
  originalAdd.call(window, 'keydown', (event: Event) => {
    const key = event as KeyboardEvent;
    setTimeout(() => probe.keys.push({ code: key.code, prevented: key.defaultPrevented }), 0);
  }, true);

  // AudioContexts.
  const globals = window as unknown as Record<string, unknown>;
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Original = globals[name] as (new (...args: unknown[]) => AudioContext) | undefined;
    if (typeof Original !== 'function') continue;
    const Wrapped = function (this: unknown, ...args: unknown[]) {
      const instance = new Original(...args);
      probe.audioRefs.push(instance);
      return instance;
    } as unknown as { prototype: unknown };
    Wrapped.prototype = Original.prototype;
    Object.setPrototypeOf(Wrapped, Original);
    globals[name] = Wrapped;
  }

  // Frame pacing. An independent requestAnimationFrame loop shares the main thread with the game, so
  // when the game's frame takes too long, the gaps between these callbacks show it.
  let last = 0;
  const tick = (now: number): void => {
    if (probe.sampling && last > 0) probe.frames.push(now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // Optional: behave like a browser that blocks storage in a third-party frame.
  if (blockStorage) {
    const deny = (): never => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
    for (const name of ['localStorage', 'sessionStorage']) {
      try { Object.defineProperty(window, name, { configurable: true, get: deny }); } catch { /* not configurable here */ }
    }
  }
}

/** Read the probe out of a frame, with AudioContext states resolved to plain data. */
export function readProbe(): PageProbe | null {
  const probe = (window as unknown as { __audit?: PageProbe & { audioRefs: AudioContext[] } }).__audit;
  if (!probe) return null;
  return {
    contexts: probe.contexts, gpuAdapterRequested: probe.gpuAdapterRequested, listeners: probe.listeners, keys: probe.keys,
    audio: probe.audioRefs.map((context) => ({ state: context.state })), frames: probe.frames, sampling: probe.sampling,
    storageBlocked: probe.storageBlocked,
  };
}
