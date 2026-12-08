import type { ProbeContext } from './context.ts';

/** Which graphics API the game uses, and whether the canvas is the right size for the screen. */
export async function inspectRendering(ctx: ProbeContext): Promise<void> {
  const { session } = ctx;
  const surface = ctx.facts.surface ?? await session.surface();
  const probes = await session.probes();
  const contexts = probes.flatMap((probe) => probe.contexts);
  const asked = [...new Set(contexts.map((c) => c.type))];
  const got = [...new Set(contexts.filter((c) => c.ok).map((c) => c.type))];
  const webgpu = probes.some((probe) => probe.gpuAdapterRequested) || got.includes('webgpu');
  const api = webgpu && got.includes('webgpu') ? 'WebGPU'
    : got.includes('webgl2') ? 'WebGL 2' : got.includes('webgl') || got.includes('experimental-webgl') ? 'WebGL 1'
    : got.includes('2d') ? 'Canvas 2D' : got.includes('bitmaprenderer') ? 'ImageBitmap' : surface.kind === 'page' ? 'DOM' : 'unknown';
  const failedOnly = asked.length > 0 && got.length === 0;

  if (session.profile === 'desktop') {
    ctx.add({
      id: 'rendering.api', category: 'rendering', title: 'Graphics API', weight: failedOnly ? 3 : 1,
      status: failedOnly ? 'fail' : api === 'WebGL 1' ? 'warn' : 'pass',
      summary: failedOnly
        ? `The game asked for ${asked.join(', ')} and got no context.`
        : `Renders with ${api}${webgpu && api !== 'WebGPU' ? ' after asking for WebGPU (fallback in use on this machine)' : ''}. Contexts requested: ${asked.join(', ') || 'none'}.`,
      advice: failedOnly ? 'The browser refused every graphics context the game asked for. Add a fallback, and show a message when none is available.'
        : api === 'WebGL 1' ? 'WebGL 1 is legacy. WebGL 2 is available in nearly every browser and gives you instancing, more texture formats and better performance for free.'
        : undefined,
      evidence: { api, requested: asked, created: got, webgpuAdapterRequested: probes.some((p) => p.gpuAdapterRequested) },
    });
  }

  if (surface.kind !== 'canvas' || !surface.backing) return;
  const ratio = await session.page.evaluate(() => window.devicePixelRatio);
  const scale = surface.backing.width / Math.max(1, surface.box.width);
  const coverage = (Math.min(surface.box.width, session.viewport.width) * Math.min(surface.box.height, session.viewport.height)) / (session.viewport.width * session.viewport.height);
  const spans = surface.box.width >= session.viewport.width * 0.95 || surface.box.height >= session.viewport.height * 0.95;
  const overflow = surface.box.width > session.viewport.width + 2 || surface.box.height > session.viewport.height + 2;

  if (session.profile === 'desktop') {
    ctx.add({
      id: 'rendering.resolution', category: 'rendering', title: 'Canvas resolution matches its size', weight: 1,
      status: scale < 0.7 ? 'warn' : 'pass',
      summary: `The canvas draws ${surface.backing.width} by ${surface.backing.height} pixels into ${Math.round(surface.box.width)} by ${Math.round(surface.box.height)} on screen (${scale.toFixed(2)} drawn pixels per screen pixel, device pixel ratio ${ratio}).`,
      advice: scale < 0.7 ? 'The canvas is stretched: it draws fewer pixels than it covers, so the game looks blurry. Set canvas.width and height from its on-screen size times the device pixel ratio, and update them on resize.' : undefined,
      evidence: { backing: surface.backing, css: { width: surface.box.width, height: surface.box.height }, scale, devicePixelRatio: ratio },
    });
    ctx.add({
      id: 'rendering.fills-viewport', category: 'rendering', title: 'Uses the available screen', weight: 1,
      status: overflow ? 'warn' : spans || coverage >= 0.6 ? 'pass' : 'warn',
      summary: overflow
        ? `The canvas (${Math.round(surface.box.width)} by ${Math.round(surface.box.height)}) is larger than the ${session.viewport.width} by ${session.viewport.height} window, so part of the game is off screen.`
        : `The canvas covers ${Math.round(coverage * 100)}% of a ${session.viewport.width} by ${session.viewport.height} window.`,
      advice: overflow || !(spans || coverage >= 0.6)
        ? 'Scale the canvas to the window while keeping its aspect ratio. Portals show games at many sizes, and a fixed-size canvas is either cut off or tiny.' : undefined,
      evidence: { coverage, box: surface.box, viewport: session.viewport },
    });
  } else {
    // On a phone, drawing every device pixel of a 3x screen costs far more than it shows.
    ctx.add({
      id: 'mobile.pixel-ratio', category: 'mobile', title: 'Pixel ratio is capped on phones', weight: 1,
      status: scale > 2.2 ? 'warn' : scale < 0.7 ? 'warn' : 'pass',
      summary: `On the phone profile (device pixel ratio ${ratio}) the canvas draws ${scale.toFixed(2)} pixels per screen pixel: ${surface.backing.width} by ${surface.backing.height}.`,
      advice: scale > 2.2 ? 'Cap the pixel ratio at 2, or 1.5 for a 3D game. A 3x phone screen has nine times the pixels of a 1x one, and the GPU pays for all of them.'
        : scale < 0.7 ? 'The canvas is stretched on phones and looks blurry. Size it from its on-screen size times a capped device pixel ratio.' : undefined,
      evidence: { backing: surface.backing, scale, devicePixelRatio: ratio },
    });
  }
}
