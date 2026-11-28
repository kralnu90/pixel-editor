// Colours are stored as packed 32-bit RGBA in the byte order of ImageData
// (R, G, B, A in memory). On little-endian devices (all Android phones and
// tablets) the uint32 value is therefore 0xAABBGGRR.

export type RGBA = number;

export const TRANSPARENT: RGBA = 0;

export function rgba(r: number, g: number, b: number, a = 255): RGBA {
  return ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
}

export const red = (c: RGBA) => c & 255;
export const green = (c: RGBA) => (c >>> 8) & 255;
export const blue = (c: RGBA) => (c >>> 16) & 255;
export const alpha = (c: RGBA) => (c >>> 24) & 255;

export function toHex(c: RGBA, withAlpha = false): string {
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return '#' + h(red(c)) + h(green(c)) + h(blue(c)) + (withAlpha ? h(alpha(c)) : '');
}

export function fromHex(hex: string): RGBA | null {
  let s = hex.trim().replace(/^#/, '');
  if (s.length === 3) s = s.split('').map((ch) => ch + ch).join('');
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(s)) return null;
  const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
  return rgba(n(0), n(2), n(4), s.length === 8 ? n(6) : 255);
}

export function toCss(c: RGBA): string {
  return `rgba(${red(c)},${green(c)},${blue(c)},${(alpha(c) / 255).toFixed(3)})`;
}

/** Straight-alpha "normal" blend of src over dst, with an extra 0-255 opacity. */
export function blendOver(dst: RGBA, src: RGBA, opacity = 255): RGBA {
  const sa = (alpha(src) * opacity) / 255;
  if (sa <= 0) return dst;
  const da = alpha(dst);
  if (sa >= 255 || da === 0) {
    return sa >= 255 ? (src | 0xff000000) >>> 0 : rgba(red(src), green(src), blue(src), Math.round(sa));
  }
  const s = sa / 255;
  const d = (da / 255) * (1 - s);
  const outA = s + d;
  const mix = (sc: number, dc: number) => Math.round((sc * s + dc * d) / outA);
  return rgba(mix(red(src), red(dst)), mix(green(src), green(dst)), mix(blue(src), blue(dst)), Math.round(outA * 255));
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
