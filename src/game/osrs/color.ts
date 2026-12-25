/**
 * HSL16 -> RGB palette, ported from rs-map-viewer's ColorUtil.buildPalette
 * (itself a port of the client's Rasterizer3D palette). Brightness 0.8 matches
 * the world bake, so actors and the bank share one colour response.
 *
 * Portions Copyright (c) 2022-2023, dennisdev (https://github.com/dennisdev/rs-map-viewer)
 * BSD 2-Clause License; see ./NOTICE.
 */

export const PALETTE_BRIGHTNESS = 0.8;

let linearTable: Float32Array | null = null;
let linearReady: Uint8Array | null = null;

function brighten(rgb: number, brightness: number): number {
  const r = Math.pow((rgb >> 16) / 256, brightness);
  const g = Math.pow(((rgb >> 8) & 0xff) / 256, brightness);
  const b = Math.pow((rgb & 0xff) / 256, brightness);
  return (((r * 256) | 0) << 16) | (((g * 256) | 0) << 8) | ((b * 256) | 0);
}

function channel(p: number, q: number, t: number): number {
  if (6 * t < 1) return p + (q - p) * 6 * t;
  if (2 * t < 1) return q;
  if (3 * t < 2) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

/** Packed 0xRRGGBB (sRGB) for an HSL16 colour. Worked out one at a time: the game draws a small part of the 65,536. */
export function hslToRgb(hsl: number): number {
  const hue = ((hsl >> 10) & 63) / 64 + 0.0078125;
  const saturation = ((hsl >> 7) & 7) / 8 + 0.0625;
  const lightness = (hsl & 127) / 128;
  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  const r = channel(p, q, hue + 1 / 3 > 1 ? hue + 1 / 3 - 1 : hue + 1 / 3);
  const g = channel(p, q, hue);
  const b = channel(p, q, hue < 1 / 3 ? hue - 1 / 3 + 1 : hue - 1 / 3);
  return brighten((((r * 256) | 0) << 16) + (((g * 256) | 0) << 8) + ((b * 256) | 0), PALETTE_BRIGHTNESS);
}

/** CSS hex for an HSL16 colour, e.g. for designer swatches. */
export function hslToCss(hsl: number): string {
  return `#${hslToRgb(hsl).toString(16).padStart(6, "0")}`;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Writes the linear-light RGB of an HSL16 colour into `out` at `offset`.
 * three.js treats vertex colours as linear and encodes to sRGB on output, so
 * this reproduces the client's on-screen colour exactly.
 */
export function writeLinearRgb(hsl: number, out: Float32Array, offset: number): void {
  const key = hsl & 0xffff;
  if (!linearTable || !linearReady) {
    linearTable = new Float32Array(0x10000 * 3);
    linearReady = new Uint8Array(0x10000);
  }
  if (!linearReady[key]) {
    const rgb = hslToRgb(key);
    linearTable[key * 3] = srgbToLinear(((rgb >> 16) & 0xff) / 255);
    linearTable[key * 3 + 1] = srgbToLinear(((rgb >> 8) & 0xff) / 255);
    linearTable[key * 3 + 2] = srgbToLinear((rgb & 0xff) / 255);
    linearReady[key] = 1;
  }
  out[offset] = linearTable[key * 3]!;
  out[offset + 1] = linearTable[key * 3 + 1]!;
  out[offset + 2] = linearTable[key * 3 + 2]!;
}
