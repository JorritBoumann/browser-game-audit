import { PNG } from 'pngjs';

// Small image measurements on screenshots. Screenshots are the only way to see
// what a WebGL or WebGPU canvas shows from the outside: the page cannot read its
// own pixels back reliably, and a cross-origin frame cannot be read at all.

export type Image = { width: number; height: number; data: Uint8Array };

export function decode(png: Buffer): Image {
  const image = PNG.sync.read(png);
  return { width: image.width, height: image.height, data: image.data };
}

/**
 * How much there is to see, from 0 (one flat colour) to 1. It is the share of
 * sampled pixels that differ from the most common colour, after rounding
 * colours to 5 bits per channel so compression noise does not count.
 */
export function variety(image: Image): number {
  const counts = new Map<number, number>();
  let samples = 0;
  const step = Math.max(1, Math.floor((image.width * image.height) / 20000));
  for (let pixel = 0; pixel < image.width * image.height; pixel += step) {
    const i = pixel * 4;
    const key = ((image.data[i]! >> 3) << 10) | ((image.data[i + 1]! >> 3) << 5) | (image.data[i + 2]! >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    samples += 1;
  }
  let top = 0;
  for (const count of counts.values()) if (count > top) top = count;
  return samples === 0 ? 0 : 1 - top / samples;
}

/** Number of distinct (rounded) colours in the sample. A real scene has dozens; an error screen has two or three. */
export function colours(image: Image): number {
  const seen = new Set<number>();
  const step = Math.max(1, Math.floor((image.width * image.height) / 20000));
  for (let pixel = 0; pixel < image.width * image.height; pixel += step) {
    const i = pixel * 4;
    seen.add(((image.data[i]! >> 3) << 10) | ((image.data[i + 1]! >> 3) << 5) | (image.data[i + 2]! >> 3));
  }
  return seen.size;
}

/** Share of sampled pixels that changed between two screenshots of the same size, from 0 to 1. */
export function difference(a: Image, b: Image): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  let samples = 0;
  const step = Math.max(1, Math.floor((a.width * a.height) / 20000));
  for (let pixel = 0; pixel < a.width * a.height; pixel += step) {
    const i = pixel * 4;
    const delta = Math.abs(a.data[i]! - b.data[i]!) + Math.abs(a.data[i + 1]! - b.data[i + 1]!) + Math.abs(a.data[i + 2]! - b.data[i + 2]!);
    if (delta > 24) changed += 1;
    samples += 1;
  }
  return samples === 0 ? 0 : changed / samples;
}
