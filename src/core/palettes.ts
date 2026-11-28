import { RGBA, fromHex, toHex, rgba, red, green, blue } from './color';

export interface Palette { name: string; colors: RGBA[]; builtIn?: boolean; }

const hex = (list: string) => list.trim().split(/\s+/).map((h) => fromHex(h)!);

// Colour values of well-known public palettes (credited in the app's Credits screen).
export const PRESET_PALETTES: Palette[] = [
  {
    name: 'PICO-8',
    builtIn: true,
    colors: hex(`000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8
                 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa`),
  },
  {
    name: 'DB16',
    builtIn: true,
    colors: hex(`140c1c 442434 30346d 4e4a4e 854c30 346524 d04648 757161
                 597dce d27d2c 8595a1 6daa2c d2aa99 6dc2ca dad45e deeed6`),
  },
  {
    name: 'DB32',
    builtIn: true,
    colors: hex(`000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a
                 fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74
                 306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87
                 696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30`),
  },
  {
    name: 'Game Boy',
    builtIn: true,
    colors: hex(`0f380f 306230 8bac0f 9bbc0f`),
  },
];

export const DEFAULT_PALETTE = PRESET_PALETTES[2];

/** Parse a GIMP palette (.gpl). Throws with a readable message on bad input. */
export function parseGpl(text: string, fallbackName = 'Imported'): Palette {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (!lines[0] || !/^GIMP Palette/i.test(lines[0].trim())) {
    throw new Error('Not a GIMP palette: the first line should be "GIMP Palette".');
  }
  let name = fallbackName;
  const colors: RGBA[] = [];
  let hasAlpha = false;
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    const m = /^Name:\s*(.*)$/i.exec(l);
    if (m) { name = m[1].trim() || name; continue; }
    if (/^Columns:/i.test(l)) continue;
    if (/^Channels:\s*RGBA/i.test(l)) { hasAlpha = true; continue; }
    const parts = l.split(/\s+/);
    const nums = parts.slice(0, 3).map(Number);
    if (nums.length === 3 && nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      // "Channels: RGBA" palettes (written by newer Aseprite/GIMP) add an alpha column.
      const a = hasAlpha && /^\d+$/.test(parts[3] ?? '') ? Math.min(255, +parts[3]) : 255;
      colors.push(rgba(nums[0], nums[1], nums[2], a));
    }
  }
  if (!colors.length) throw new Error('No colours found in this palette file.');
  if (colors.length > 256) colors.length = 256;
  return { name, colors };
}

export function serializeGpl(p: Palette): string {
  const out = ['GIMP Palette', `Name: ${p.name}`, `Columns: ${Math.min(16, p.colors.length)}`, '#'];
  for (const c of p.colors) {
    const pad = (n: number) => String(n).padStart(3, ' ');
    out.push(`${pad(red(c))} ${pad(green(c))} ${pad(blue(c))}\t${toHex(c).slice(1)}`);
  }
  return out.join('\n') + '\n';
}
