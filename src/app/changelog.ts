export const CHANGELOG: { version: string; date: string; items: string[] }[] = [
  {
    version: '0.2.0',
    date: '2026-11-28',
    items: [
      'Layers: add, duplicate, delete, move up/down, hide, opacity and rename.',
      'Timeline with frame thumbnails: new, duplicate, delete and move frames.',
      'Per-frame duration (or set all frames at once).',
      'Onion skin: see 1–3 frames before/after, with optional red/blue tint.',
      'Play/stop animation preview. Tap the canvas to stop.',
      'Drawing on a hidden layer is blocked with a reminder.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-28',
    items: [
      'First build: core drawing and local saving.',
      'Pencil with pixel-perfect mode, eraser, fill, line, rectangle, ellipse, eyedropper, select/move.',
      'X/Y mirror drawing.',
      'Canvas sizes 8–256 with templates, pinch-zoom, two-finger pan, pixel grid.',
      'PICO-8, DB16, DB32 and Game Boy palettes, custom palettes, .gpl import/export.',
      'Undo/redo with big history; two-finger tap = undo, three-finger tap = redo.',
      'Projects save automatically on the device. PNG export.',
    ],
  },
];
