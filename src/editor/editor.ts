import { RGBA, TRANSPARENT } from '../core/color';
import { Sprite, getCel, compositeFrame, celKey } from '../core/sprite';
import { History, Command, pixelDiffCommand, simpleCommand } from '../core/history';
import { line, rect, ellipse, floodFill, PixelPerfectTracker, Pt } from '../core/raster';

export type ToolId = 'pencil' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'fill' | 'picker' | 'select';

export interface Rect { x: number; y: number; w: number; h: number; }

interface Floating { buf: Uint32Array; w: number; h: number; x: number; y: number; base: Uint32Array; }

interface Stroke {
  tool: ToolId;
  key: string;
  cel: Uint32Array;
  snapshot: Uint32Array;
  start: Pt;
  last: Pt;
  pp: PixelPerfectTracker | null;
  // select tool
  selMode?: 'new' | 'move';
  selStart?: Rect | null;
  moved?: boolean;
}

export interface ToolOptions {
  pixelPerfect: boolean;
  filled: boolean;
  mirrorX: boolean;
  mirrorY: boolean;
}

/**
 * Holds the open sprite plus all editing state. UI code listens via `onChange`
 * and calls the stroke methods with sprite-space pixel coordinates.
 */
export class Editor {
  history = new History();
  layerId: number;
  frameId: number;
  color: RGBA;
  tool: ToolId = 'pencil';
  opts: ToolOptions = { pixelPerfect: true, filled: false, mirrorX: false, mirrorY: false };
  selection: Rect | null = null;
  private floating: Floating | null = null;
  private stroke: Stroke | null = null;
  private listeners = new Set<(what: string) => void>();
  /** Bumped on every pixel/document change, for cheap "is the view stale" checks. */
  revision = 0;

  constructor(public sprite: Sprite) {
    this.layerId = sprite.layers[sprite.layers.length - 1].id;
    this.frameId = sprite.frames[0].id;
    this.color = sprite.palette[Math.min(1, sprite.palette.length - 1)] ?? 0xff000000;
    this.history.onChange = () => this.emit('history');
  }

  on(fn: (what: string) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what: string) {
    if (what === 'pixels' || what === 'doc' || what === 'history') this.revision++;
    for (const fn of this.listeners) fn(what);
  }

  get w() { return this.sprite.width; }
  get h() { return this.sprite.height; }
  get activeCel() { return getCel(this.sprite, this.layerId, this.frameId); }
  get isStroking() { return !!this.stroke; }

  setTool(t: ToolId) {
    if (t !== 'select') this.anchor();
    this.tool = t;
    this.emit('tool');
  }

  setColor(c: RGBA) { this.color = c; this.emit('color'); }

  // ---------------------------------------------------------------- strokes

  begin(p: Pt) {
    if (this.stroke) this.cancel();
    const cel = this.activeCel;
    if (this.tool !== 'select') this.anchor();
    const s: Stroke = {
      tool: this.tool,
      key: celKey(this.layerId, this.frameId),
      cel,
      snapshot: cel.slice(),
      start: { ...p },
      last: { ...p },
      pp: this.tool === 'pencil' && this.opts.pixelPerfect ? new PixelPerfectTracker() : null,
    };
    this.stroke = s;
    switch (s.tool) {
      case 'pencil':
      case 'eraser':
        this.freehand(s, p);
        break;
      case 'fill': {
        const c = this.tool === 'fill' ? this.color : TRANSPARENT;
        for (const q of this.mirrorPoints(p.x, p.y)) {
          floodFill(cel, this.w, this.h, q.x, q.y, c, this.selection ? (x, y) => this.inSel(x, y) : undefined);
        }
        break;
      }
      case 'picker':
        this.pick(p);
        break;
      case 'select':
        this.selectBegin(s, p);
        break;
      default:
        this.drawShape(s, p);
    }
    this.emit('pixels');
  }

  move(p: Pt) {
    const s = this.stroke;
    if (!s || (p.x === s.last.x && p.y === s.last.y)) return;
    switch (s.tool) {
      case 'pencil':
      case 'eraser':
        line(s.last.x, s.last.y, p.x, p.y, (x, y) => this.freehand(s, { x, y }));
        break;
      case 'picker':
        this.pick(p);
        break;
      case 'fill':
        break;
      case 'select':
        this.selectMove(s, p);
        break;
      default:
        s.cel.set(s.snapshot);
        this.drawShape(s, p);
    }
    s.last = { ...p };
    this.emit('pixels');
  }

  end() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    if (s.tool === 'select') {
      this.selectEnd(s);
      return;
    }
    if (s.tool === 'picker') { this.emit('pixels'); return; }
    this.commitPixels(s, labelFor(s.tool));
  }

  /** Abort the current stroke and restore the pixels (used when a 2nd finger lands). */
  cancel() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    s.cel.set(s.snapshot);
    if (s.tool === 'select') this.selection = s.selStart ?? null;
    this.emit('pixels');
    this.emit('selection');
  }

  private commitPixels(s: Stroke, label: string, extra?: { undo: () => void; redo: () => void }) {
    const key = s.key;
    const cmd = pixelDiffCommand(label, () => this.celByKey(key), s.snapshot, s.cel.slice());
    if (!cmd && !extra) return;
    if (extra) {
      const base = cmd;
      this.history.push({
        label, bytes: (base?.bytes ?? 0) + 64,
        undo: () => { base?.undo(); extra.undo(); },
        redo: () => { base?.redo(); extra.redo(); },
      });
    } else this.history.push(cmd!);
    this.emit('pixels');
  }

  private celByKey(key: string): Uint32Array {
    const [l, f] = key.split(':').map(Number);
    return getCel(this.sprite, l, f);
  }

  // ------------------------------------------------------------- plotting

  private inSel(x: number, y: number) {
    const r = this.selection;
    return !r || (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  }

  mirrorPoints(x: number, y: number): Pt[] {
    const pts: Pt[] = [{ x, y }];
    const mx = this.w - 1 - x, my = this.h - 1 - y;
    if (this.opts.mirrorX) pts.push({ x: mx, y });
    if (this.opts.mirrorY) pts.push({ x, y: my });
    if (this.opts.mirrorX && this.opts.mirrorY) pts.push({ x: mx, y: my });
    return pts;
  }

  private plot(cel: Uint32Array, x: number, y: number, c: RGBA) {
    for (const q of this.mirrorPoints(x, y)) {
      if (q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h || !this.inSel(q.x, q.y)) continue;
      cel[q.y * this.w + q.x] = c;
    }
  }

  private unplot(s: Stroke, x: number, y: number) {
    for (const q of this.mirrorPoints(x, y)) {
      if (q.x < 0 || q.y < 0 || q.x >= this.w || q.y >= this.h) continue;
      const i = q.y * this.w + q.x;
      s.cel[i] = s.snapshot[i];
    }
  }

  private freehand(s: Stroke, p: Pt) {
    const c = s.tool === 'eraser' ? TRANSPARENT : this.color;
    this.plot(s.cel, p.x, p.y, c);
    if (s.pp) {
      const drop = s.pp.add(p);
      if (drop) this.unplot(s, drop.x, drop.y);
    }
  }

  private drawShape(s: Stroke, p: Pt) {
    const plot = (x: number, y: number) => this.plot(s.cel, x, y, this.color);
    const a = s.start;
    if (s.tool === 'line') line(a.x, a.y, p.x, p.y, plot);
    else if (s.tool === 'rect') rect(a.x, a.y, p.x, p.y, this.opts.filled, plot);
    else if (s.tool === 'ellipse') ellipse(a.x, a.y, p.x, p.y, this.opts.filled, plot);
  }

  private pick(p: Pt) {
    if (p.x < 0 || p.y < 0 || p.x >= this.w || p.y >= this.h) return;
    const out = compositeFrame(this.sprite, this.frameId, new Uint32Array(this.w * this.h));
    const c = out[p.y * this.w + p.x];
    if (c >>> 24) this.setColor(c);
  }

  // ------------------------------------------------------------- selection

  private selectBegin(s: Stroke, p: Pt) {
    s.selStart = this.selection ? { ...this.selection } : null;
    s.moved = false;
    if (this.selection && this.inSelStrict(p)) {
      s.selMode = 'move';
      if (!this.floating) this.lift();
      else s.snapshot = s.cel.slice();
    } else {
      this.anchor();
      s.snapshot = s.cel.slice();
      s.selMode = 'new';
      this.selection = { x: p.x, y: p.y, w: 1, h: 1 };
    }
    this.emit('selection');
  }

  private inSelStrict(p: Pt) {
    const r = this.selection!;
    return p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;
  }

  private selectMove(s: Stroke, p: Pt) {
    s.moved = true;
    if (s.selMode === 'new') {
      const x0 = Math.max(0, Math.min(s.start.x, p.x)), y0 = Math.max(0, Math.min(s.start.y, p.y));
      const x1 = Math.min(this.w - 1, Math.max(s.start.x, p.x)), y1 = Math.min(this.h - 1, Math.max(s.start.y, p.y));
      this.selection = { x: x0, y: y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1) };
    } else if (this.floating) {
      const f = this.floating;
      f.x += p.x - s.last.x;
      f.y += p.y - s.last.y;
      this.stampFloating();
    }
    this.emit('selection');
  }

  private selectEnd(s: Stroke) {
    if (s.selMode === 'new') {
      if (!s.moved) this.selection = null; // a tap deselects
      const before = s.selStart ?? null, after = this.selection ? { ...this.selection } : null;
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        this.history.push(simpleCommand('Select', () => this.setSel(before), () => this.setSel(after)));
      }
    } else {
      const before = s.selStart, after = this.selection ? { ...this.selection } : null;
      this.commitPixels(s, 'Move', { undo: () => this.setSel(before ?? null), redo: () => this.setSel(after) });
    }
    this.emit('selection');
  }

  private setSel(r: Rect | null) {
    this.floating = null;
    this.selection = r ? { ...r } : null;
    this.emit('selection');
  }

  /** Pick the selected pixels up so they can be dragged around. */
  private lift() {
    const r = this.selection!, cel = this.activeCel;
    const buf = new Uint32Array(r.w * r.h);
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        const sx = r.x + x, sy = r.y + y;
        if (sx < 0 || sy < 0 || sx >= this.w || sy >= this.h) continue;
        buf[y * r.w + x] = cel[sy * this.w + sx];
        cel[sy * this.w + sx] = 0;
      }
    }
    this.floating = { buf, w: r.w, h: r.h, x: r.x, y: r.y, base: cel.slice() };
    this.stampFloating();
  }

  private stampFloating() {
    const f = this.floating!, cel = this.activeCel;
    cel.set(f.base);
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const c = f.buf[y * f.w + x];
        const dx = f.x + x, dy = f.y + y;
        if (!(c >>> 24) || dx < 0 || dy < 0 || dx >= this.w || dy >= this.h) continue;
        cel[dy * this.w + dx] = c;
      }
    }
    this.selection = { x: f.x, y: f.y, w: f.w, h: f.h };
  }

  /** Drop any floating pixels where they are. */
  anchor() { this.floating = null; }

  selectAll() {
    this.anchor();
    const before = this.selection, after = { x: 0, y: 0, w: this.w, h: this.h };
    this.selection = after;
    this.history.push(simpleCommand('Select all', () => this.setSel(before), () => this.setSel(after)));
    this.emit('selection');
  }

  deselect() {
    if (!this.selection) return;
    this.anchor();
    const before = this.selection;
    this.selection = null;
    this.history.push(simpleCommand('Deselect', () => this.setSel(before), () => this.setSel(null)));
    this.emit('selection');
  }

  clearSelection() {
    const r = this.selection;
    if (!r) return;
    this.anchor();
    const cel = this.activeCel, before = cel.slice();
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) cel[y * this.w + x] = 0;
    }
    const key = celKey(this.layerId, this.frameId);
    const cmd = pixelDiffCommand('Clear', () => this.celByKey(key), before, cel.slice());
    if (cmd) this.history.push(cmd);
    this.emit('pixels');
  }

  flipSelection(axis: 'h' | 'v') {
    const r = this.selection ?? { x: 0, y: 0, w: this.w, h: this.h };
    this.anchor();
    const cel = this.activeCel, before = cel.slice();
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const sx = axis === 'h' ? r.x + r.w - 1 - x : r.x + x;
      const sy = axis === 'v' ? r.y + r.h - 1 - y : r.y + y;
      const dx = r.x + x, dy = r.y + y;
      if (dx < 0 || dy < 0 || dx >= this.w || dy >= this.h || sx < 0 || sy < 0 || sx >= this.w || sy >= this.h) continue;
      cel[dy * this.w + dx] = before[sy * this.w + sx];
    }
    const key = celKey(this.layerId, this.frameId);
    const cmd = pixelDiffCommand('Flip', () => this.celByKey(key), before, cel.slice());
    if (cmd) this.history.push(cmd);
    this.emit('pixels');
  }

  // ------------------------------------------------------------- history

  undo() {
    if (this.stroke) this.cancel();
    this.anchor();
    const c = this.history.undo();
    if (c) this.emit('pixels');
    return c;
  }

  redo() {
    if (this.stroke) this.cancel();
    this.anchor();
    const c = this.history.redo();
    if (c) this.emit('pixels');
    return c;
  }

  /** Record a non-pixel change (palette, rename …) that has already been applied. */
  record(cmd: Command) { this.history.push(cmd); this.emit('doc'); }
}

function labelFor(t: ToolId): string {
  return ({ pencil: 'Pencil', eraser: 'Eraser', line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', fill: 'Fill', picker: 'Pick', select: 'Select' } as const)[t];
}
