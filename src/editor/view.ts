import { Editor } from './editor';
import { compositeFrame } from '../core/sprite';

export interface ViewCallbacks {
  onUndoGesture(): void;
  onRedoGesture(): void;
  onCursor(x: number, y: number, inside: boolean): void;
  onZoom(scale: number): void;
  /** Called before a one-finger stroke starts; return false to stop it (and swallow the touch). */
  onBeforeDraw?(): boolean;
}

export interface OnionSettings {
  enabled: boolean;
  prev: number;
  next: number;
  /** 0-1 */
  opacity: number;
  tint: boolean;
}

interface Ptr { id: number; x: number; y: number; sx: number; sy: number; type: string; }

const TAP_MS = 320;
const TAP_SLOP = 14;
const MIN_SCALE = 0.5;
const MAX_SCALE = 96;

/**
 * Renders the sprite with zoom/pan and turns pointer input into strokes and
 * gestures: 1 finger draws, 2 fingers pinch-zoom/pan, 2-finger tap = undo,
 * 3-finger tap = redo. A mouse wheel zooms; middle/right drag pans.
 */
export class CanvasView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sprCanvas = document.createElement('canvas');
  private sprCtx: CanvasRenderingContext2D;
  private img!: ImageData;
  private buf!: Uint32Array;
  scale = 8;
  ox = 0;
  oy = 0;
  showGrid = true;
  onion: OnionSettings = { enabled: false, prev: 1, next: 1, opacity: 0.35, tint: true };
  /** While playing, onion skin is hidden. */
  playing = false;
  private onionCanvas = document.createElement('canvas');
  private onionKey = '';
  private dpr = 1;
  private dirty = true;
  private lastRev = -1;
  private raf = 0;
  private ptrs = new Map<number, Ptr>();
  private mode: 'idle' | 'draw' | 'gesture' | 'pan' = 'idle';
  private gestureStart = 0;
  private gestureMax = 0;
  private gestureMoved = false;
  private pinch: { d: number; mx: number; my: number; scale: number; ox: number; oy: number } | null = null;
  private resizeObs: ResizeObserver;
  private destroyed = false;

  constructor(private host: HTMLElement, private ed: Editor, private cb: ViewCallbacks) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view-canvas';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.sprCtx = this.sprCanvas.getContext('2d', { willReadFrequently: false })!;
    this.allocSprite();

    const c = this.canvas;
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onUp);
    c.addEventListener('lostpointercapture', this.onUp);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    ed.on(() => this.invalidate());
    this.resize();
    this.fit();
    this.loop();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.canvas.remove();
  }

  private allocSprite() {
    const { width: w, height: h } = this.ed.sprite;
    this.sprCanvas.width = w;
    this.sprCanvas.height = h;
    this.img = this.sprCtx.createImageData(w, h);
    this.buf = new Uint32Array(this.img.data.buffer);
  }

  invalidate() { this.dirty = true; }

  private resize() {
    const r = this.host.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.canvas.style.width = r.width + 'px';
    this.canvas.style.height = r.height + 'px';
    this.invalidate();
  }

  /** Zoom to fit the whole sprite with a margin, snapping to a whole-number scale when large. */
  fit() {
    const r = this.host.getBoundingClientRect();
    const { width: w, height: h } = this.ed.sprite;
    let s = Math.min((r.width - 24) / w, (r.height - 24) / h);
    if (s >= 2) s = Math.floor(s);
    this.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
    this.ox = Math.round((r.width - w * this.scale) / 2);
    this.oy = Math.round((r.height - h * this.scale) / 2);
    this.cb.onZoom(this.scale);
    this.invalidate();
  }

  private loop = () => {
    if (this.destroyed) return;
    const animSel = !!this.ed.selection;
    if (this.dirty || this.lastRev !== this.ed.revision || animSel) this.render();
    this.raf = requestAnimationFrame(this.loop);
  };

  private render() {
    this.dirty = false;
    this.lastRev = this.ed.revision;
    const { ctx, dpr } = this;
    const sp = this.ed.sprite;
    if (this.sprCanvas.width !== sp.width || this.sprCanvas.height !== sp.height) this.allocSprite();

    compositeFrame(sp, this.ed.frameId, this.buf);
    this.sprCtx.putImageData(this.img, 0, 0);

    const W = this.canvas.width, H = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = getComputedStyle(this.host).getPropertyValue('--canvas-bg') || '#15121f';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const s = this.scale, x0 = this.ox, y0 = this.oy, sw = sp.width * s, sh = sp.height * s;

    // Transparency checkerboard, in screen space so it stays readable at any zoom.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, sw, sh);
    ctx.clip();
    ctx.fillStyle = '#c9c6d3';
    ctx.fillRect(x0, y0, sw, sh);
    ctx.fillStyle = '#ece9f3';
    const cs = Math.max(4, Math.min(16, s * 2));
    const startX = Math.max(x0, x0 + Math.floor(-x0 / cs) * cs);
    const startY = Math.max(y0, y0 + Math.floor(-y0 / cs) * cs);
    const endX = Math.min(x0 + sw, this.canvas.width / dpr), endY = Math.min(y0 + sh, this.canvas.height / dpr);
    for (let y = startY; y < endY; y += cs) {
      for (let x = startX; x < endX; x += cs) {
        if (((Math.floor((x - x0) / cs) + Math.floor((y - y0) / cs)) & 1) === 0) ctx.fillRect(x, y, cs, cs);
      }
    }
    ctx.imageSmoothingEnabled = false;
    if (this.onion.enabled && !this.playing && sp.frames.length > 1) {
      this.updateOnion();
      ctx.drawImage(this.onionCanvas, x0, y0, sw, sh);
    }
    ctx.drawImage(this.sprCanvas, x0, y0, sw, sh);
    ctx.restore();

    // Pixel grid
    if (this.showGrid && s >= 6) {
      ctx.strokeStyle = 'rgba(30,20,50,0.18)';
      ctx.lineWidth = 1 / dpr;
      ctx.beginPath();
      const visL = Math.max(0, Math.floor(-x0 / s)), visR = Math.min(sp.width, Math.ceil((W / dpr - x0) / s));
      const visT = Math.max(0, Math.floor(-y0 / s)), visB = Math.min(sp.height, Math.ceil((H / dpr - y0) / s));
      for (let x = visL; x <= visR; x++) { const px = x0 + x * s; ctx.moveTo(px, y0 + visT * s); ctx.lineTo(px, y0 + visB * s); }
      for (let y = visT; y <= visB; y++) { const py = y0 + y * s; ctx.moveTo(x0 + visL * s, py); ctx.lineTo(x0 + visR * s, py); }
      ctx.stroke();
    }
    // Tile grid (tileset templates)
    if (sp.grid) {
      ctx.strokeStyle = 'rgba(80,200,255,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= sp.width; x += sp.grid.w) { ctx.moveTo(x0 + x * s + 0.5, y0); ctx.lineTo(x0 + x * s + 0.5, y0 + sh); }
      for (let y = 0; y <= sp.height; y += sp.grid.h) { ctx.moveTo(x0, y0 + y * s + 0.5); ctx.lineTo(x0 + sw, y0 + y * s + 0.5); }
      ctx.stroke();
    }
    // Outline of the canvas
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 0.5, y0 - 0.5, sw + 1, sh + 1);

    // Mirror axes
    const o = this.ed.opts;
    if (o.mirrorX || o.mirrorY) {
      ctx.strokeStyle = 'rgba(255,93,143,0.9)';
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (o.mirrorX) { ctx.moveTo(x0 + sw / 2, y0 - 8); ctx.lineTo(x0 + sw / 2, y0 + sh + 8); }
      if (o.mirrorY) { ctx.moveTo(x0 - 8, y0 + sh / 2); ctx.lineTo(x0 + sw + 8, y0 + sh / 2); }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Selection marching ants
    const sel = this.ed.selection;
    if (sel) {
      const rx = x0 + sel.x * s + 0.5, ry = y0 + sel.y * s + 0.5, rw = sel.w * s - 1, rh = sel.h * s - 1;
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#000';
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -((performance.now() / 60) % 8);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#fff';
      ctx.lineDashOffset += 4;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
    }
  }

  /** Build (and cache) one image holding the faded neighbouring frames. */
  private updateOnion() {
    const sp = this.ed.sprite, o = this.onion;
    const key = `${this.ed.revision}|${this.ed.frameId}|${o.prev}|${o.next}|${o.opacity}|${o.tint}|${sp.width}x${sp.height}`;
    if (key === this.onionKey) return;
    this.onionKey = key;
    const oc = this.onionCanvas;
    oc.width = sp.width; oc.height = sp.height;
    const octx = oc.getContext('2d')!;
    octx.clearRect(0, 0, oc.width, oc.height);
    const tmp = document.createElement('canvas');
    tmp.width = sp.width; tmp.height = sp.height;
    const tctx = tmp.getContext('2d')!;
    const img = tctx.createImageData(sp.width, sp.height);
    const buf = new Uint32Array(img.data.buffer);
    const cur = this.ed.frameIndex;
    // Farthest first, so nearer frames sit on top.
    const jobs: [number, number][] = [];
    for (let d = o.prev; d >= 1; d--) jobs.push([cur - d, d]);
    for (let d = o.next; d >= 1; d--) jobs.push([cur + d, -d]);
    for (const [fi, d] of jobs) {
      const f = sp.frames[fi];
      if (!f) continue;
      compositeFrame(sp, f.id, buf);
      if (o.tint) {
        // Previous frames lean red, next frames lean blue.
        const [tr, tg, tb] = d > 0 ? [255, 70, 90] : [60, 150, 255];
        for (let i = 0; i < buf.length; i++) {
          const c = buf[i];
          if (!(c >>> 24)) continue;
          const r = ((c & 255) + tr) >> 1, g = (((c >>> 8) & 255) + tg) >> 1, b = (((c >>> 16) & 255) + tb) >> 1;
          buf[i] = ((c & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
        }
      }
      tctx.putImageData(img, 0, 0);
      octx.globalAlpha = o.opacity / Math.abs(d);
      octx.drawImage(tmp, 0, 0);
    }
    octx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ input

  toSprite(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: Math.floor((clientX - r.left - this.ox) / this.scale),
      y: Math.floor((clientY - r.top - this.oy) / this.scale),
    };
  }

  private onDown = (e: PointerEvent) => {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p: Ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, type: e.pointerType };
    this.ptrs.set(e.pointerId, p);

    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      this.mode = 'pan';
      return;
    }
    const n = this.ptrs.size;
    if (n === 1 && this.mode === 'idle') {
      this.gestureStart = performance.now();
      if (this.cb.onBeforeDraw && !this.cb.onBeforeDraw()) {
        // Treat it like a gesture so the touch does nothing until all fingers lift.
        this.mode = 'gesture'; this.gestureMax = 1; this.gestureMoved = true;
        return;
      }
      this.mode = 'draw';
      this.ed.begin(this.toSprite(e.clientX, e.clientY));
    } else if (n >= 2) {
      if (this.mode === 'draw') {
        this.ed.cancel();
        // Count the first finger's down time as the start of the tap.
      } else if (this.mode === 'idle') {
        this.gestureStart = performance.now();
      }
      if (this.mode !== 'gesture') { this.gestureMax = 0; this.gestureMoved = false; }
      this.mode = 'gesture';
      this.gestureMax = Math.max(this.gestureMax, n);
      this.startPinch();
    }
  };

  private startPinch() {
    const [a, b] = [...this.ptrs.values()];
    if (!a || !b) { this.pinch = null; return; }
    const r = this.canvas.getBoundingClientRect();
    this.pinch = {
      d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mx: (a.x + b.x) / 2 - r.left,
      my: (a.y + b.y) / 2 - r.top,
      scale: this.scale, ox: this.ox, oy: this.oy,
    };
  }

  private onMove = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    const p = this.ptrs.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') {
        const sp = this.toSprite(e.clientX, e.clientY);
        this.cb.onCursor(sp.x, sp.y, this.inside(sp));
      }
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;

    if (this.mode === 'pan') {
      this.ox += dx; this.oy += dy; this.invalidate();
      return;
    }
    if (this.mode === 'draw') {
      // Use coalesced events for smooth fast strokes where available.
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ce of evs.length ? evs : [e]) this.ed.move(this.toSprite(ce.clientX, ce.clientY));
      const sp = this.toSprite(e.clientX, e.clientY);
      this.cb.onCursor(sp.x, sp.y, this.inside(sp));
      return;
    }
    if (this.mode === 'gesture') {
      if (Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_SLOP) this.gestureMoved = true;
      if (this.ptrs.size >= 2 && this.pinch) {
        const [a, b] = [...this.ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        const pz = this.pinch;
        const ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, pz.scale * (d / pz.d)));
        // Keep the sprite point that was under the start midpoint under the current midpoint.
        const wx = (pz.mx - pz.ox) / pz.scale, wy = (pz.my - pz.oy) / pz.scale;
        this.scale = ns;
        this.ox = mx - wx * ns;
        this.oy = my - wy * ns;
        this.cb.onZoom(ns);
        this.invalidate();
      }
    }
  };

  private onUp = (e: PointerEvent) => {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.delete(e.pointerId);
    const n = this.ptrs.size;
    if (this.mode === 'draw') {
      if (n === 0) { this.ed.end(); this.mode = 'idle'; }
      return;
    }
    if (this.mode === 'pan') {
      if (n === 0) this.mode = 'idle';
      return;
    }
    if (this.mode === 'gesture') {
      if (n >= 2) this.startPinch();
      else this.pinch = null;
      if (n === 0) {
        const quick = performance.now() - this.gestureStart < TAP_MS;
        if (quick && !this.gestureMoved) {
          if (this.gestureMax === 2) this.cb.onUndoGesture();
          else if (this.gestureMax === 3) this.cb.onRedoGesture();
        }
        this.mode = 'idle';
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    this.zoomAt(mx, my, this.scale * factor);
  };

  zoomAt(mx: number, my: number, ns: number) {
    ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, ns));
    const wx = (mx - this.ox) / this.scale, wy = (my - this.oy) / this.scale;
    this.scale = ns;
    this.ox = mx - wx * ns;
    this.oy = my - wy * ns;
    this.cb.onZoom(ns);
    this.invalidate();
  }

  zoomBy(f: number) {
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, this.scale * f);
  }

  private inside(p: { x: number; y: number }) {
    return p.x >= 0 && p.y >= 0 && p.x < this.ed.w && p.y < this.ed.h;
  }
}
