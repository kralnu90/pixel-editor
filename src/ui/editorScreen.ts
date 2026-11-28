import { Editor, ToolId } from '../editor/editor';
import { CanvasView } from '../editor/view';
import { Sprite, compositeFrame } from '../core/sprite';
import { toCss, toHex } from '../core/color';
import { simpleCommand } from '../core/history';
import { h, iconBtn, openPanel, toast, promptDialog, toggleRow, tileBtn, onLongPress, esc } from './dom';
import { icon, IconName } from './icons';
import { openPalettePanel, pickColor } from './palettePanel';
import { ProjectMeta, saveProject } from '../app/storage';
import { settings, saveSettings } from '../app/settings';
import { shareFile } from '../app/platform';
import { blip } from '../app/sound';
import { openSettingsPanel, openHowTo } from './menus';
import { createTimeline } from './timeline';

interface Group { id: string; label: string; tools: ToolId[]; }

const GROUPS: Group[] = [
  { id: 'draw', label: 'Draw', tools: ['pencil', 'eraser'] },
  { id: 'shape', label: 'Shapes', tools: ['line', 'rect', 'ellipse'] },
  { id: 'fill', label: 'Fill', tools: ['fill', 'picker'] },
  { id: 'select', label: 'Select', tools: ['select'] },
];

const TOOL_INFO: Record<ToolId, { name: string; icon: IconName }> = {
  pencil: { name: 'Pencil', icon: 'pencil' },
  eraser: { name: 'Eraser', icon: 'eraser' },
  line: { name: 'Line', icon: 'line' },
  rect: { name: 'Rectangle', icon: 'rect' },
  ellipse: { name: 'Ellipse', icon: 'ellipse' },
  fill: { name: 'Fill', icon: 'bucket' },
  picker: { name: 'Eyedropper', icon: 'picker' },
  select: { name: 'Select', icon: 'select' },
};

export function slugify(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sprite';
}

export async function spriteToPng(sp: Sprite, frameId: number, scale = 1): Promise<Uint8Array> {
  const buf = compositeFrame(sp, frameId, new Uint32Array(sp.width * sp.height));
  const src = document.createElement('canvas');
  src.width = sp.width; src.height = sp.height;
  const img = new ImageData(new Uint8ClampedArray(buf.buffer as ArrayBuffer), sp.width, sp.height);
  src.getContext('2d')!.putImageData(img, 0, 0);
  let out = src;
  if (scale !== 1) {
    out = document.createElement('canvas');
    out.width = sp.width * scale; out.height = sp.height * scale;
    const c = out.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    c.drawImage(src, 0, 0, out.width, out.height);
  }
  const blob = await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('PNG failed'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export function makeThumb(sp: Sprite, frameId: number, size = 96): string {
  const buf = compositeFrame(sp, frameId, new Uint32Array(sp.width * sp.height));
  const src = document.createElement('canvas');
  src.width = sp.width; src.height = sp.height;
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer as ArrayBuffer), sp.width, sp.height), 0, 0);
  const s = Math.max(1, Math.floor(size / Math.max(sp.width, sp.height)));
  const out = document.createElement('canvas');
  out.width = sp.width * s; out.height = sp.height * s;
  const c = out.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export interface EditorScreen { el: HTMLElement; destroy(): Promise<void>; handleBack(): boolean; }

export function openEditor(root: HTMLElement, meta: ProjectMeta, sprite: Sprite, goHome: () => void): EditorScreen {
  const st = settings();
  const ed = new Editor(sprite);
  ed.opts.pixelPerfect = st.pixelPerfect;
  const lastTool: Record<string, ToolId> = { draw: 'pencil', shape: 'line', fill: 'fill', select: 'select' };

  // ---------------------------------------------------------------- layout
  const nameBtn = h('button', { class: 'doc-name', onclick: () => rename() });
  const zoomLabel = h('span', { class: 'zoom-label' });
  const undoBtn = iconBtn('undo', 'Undo', () => doUndo());
  const redoBtn = iconBtn('redo', 'Redo', () => doRedo());
  const top = h('header', { class: 'topbar' },
    iconBtn('back', 'Home', () => goHome(), 'home-btn'),
    nameBtn,
    h('div', { class: 'spacer' }),
    zoomLabel, undoBtn, redoBtn,
    iconBtn('dots', 'Sprite menu', () => openSpriteMenu()));

  const stage = h('div', { class: 'stage' });
  const status = h('div', { class: 'status' });
  const fitBtn = iconBtn('fit', 'Zoom to fit', () => view.fit(), 'fit-btn');
  stage.append(status, fitBtn);

  const colorBtn = h('button', { class: 'cur-color', 'aria-label': 'Palette', onclick: () => { blip('tap'); openPalettePanel(ed); } });
  onLongPress(colorBtn, async () => {
    const c = await pickColor(ed.color, 'Current colour');
    if (c != null) ed.setColor(c);
  });
  const swatches = h('div', { class: 'swatches' });
  const pal = h('div', { class: 'palbar' }, colorBtn, swatches);

  const toolbar = h('nav', { class: 'toolbar' });
  const el = h('div', { class: `editor ${st.leftHanded ? 'left-handed' : ''}` }, top, stage, pal, toolbar);
  root.replaceChildren(el);

  const view = new CanvasView(stage, ed, {
    onUndoGesture: () => doUndo(true),
    onRedoGesture: () => doRedo(true),
    onCursor: (x, y, inside) => { status.textContent = inside ? `${x}, ${y}` : ''; },
    onZoom: (s) => { zoomLabel.textContent = `${Math.round(s * 100)}%`; },
    onBeforeDraw: () => {
      if (playing) { stopPlayback(); return false; }
      if (ed.blockedByHiddenLayer) { blip('error'); toast(`"${ed.layer.name}" is hidden – show it to draw`, 1800); return false; }
      return true;
    },
  });
  view.showGrid = st.showGrid;
  view.onion = { ...st.onion };

  // ---------------------------------------------------------------- playback
  let playing = false;
  let playTimer = 0;
  let playStartFrame = ed.frameId;
  const tick = () => {
    playTimer = window.setTimeout(() => {
      const fr = ed.sprite.frames;
      ed.setFrame(fr[(ed.frameIndex + 1) % fr.length].id);
      tick();
    }, ed.frame.duration);
  };
  const startPlayback = () => {
    if (ed.sprite.frames.length < 2) { toast('Add a second frame to play an animation'); return; }
    closePopover();
    playing = true;
    view.playing = true;
    playStartFrame = ed.frameId;
    timeline.refresh();
    tick();
  };
  function stopPlayback() {
    if (!playing) return;
    clearTimeout(playTimer);
    playing = false;
    view.playing = false;
    ed.setFrame(playStartFrame);
    view.invalidate();
    timeline.refresh();
  }

  const timeline = createTimeline(ed, {
    isPlaying: () => playing,
    togglePlay: () => (playing ? stopPlayback() : startPlayback()),
    onion: () => view.onion,
    setOnion: (o) => { view.onion = o; saveSettings({ onion: o }); view.invalidate(); timeline.refresh(); },
    placePopover: (pop, anchor) => placePopover(pop, anchor),
    closePopover: () => closePopover(),
  });
  el.insertBefore(timeline.el, pal);

  // ---------------------------------------------------------------- toolbar
  let popover: HTMLElement | null = null;
  const closePopover = () => { popover?.remove(); popover = null; };

  const renderToolbar = () => {
    const btns = GROUPS.map((g) => {
      const active = g.tools.includes(ed.tool);
      const t = active ? ed.tool : lastTool[g.id];
      const b = h('button', {
        class: `tool ${active ? 'on' : ''}`, 'aria-label': TOOL_INFO[t].name,
        html: `${icon(TOOL_INFO[t].icon)}<span>${TOOL_INFO[t].name}</span>${g.tools.length > 1 || g.id !== 'fill' ? '<i class="more-dot"></i>' : ''}`,
        onclick: () => {
          blip('tap');
          if (!active) { ed.setTool(lastTool[g.id]); closePopover(); }
          else openGroupPopover(g, b);
        },
      });
      onLongPress(b, () => { if (!g.tools.includes(ed.tool)) ed.setTool(lastTool[g.id]); openGroupPopover(g, b); });
      return b;
    });
    const mirrorOn = ed.opts.mirrorX || ed.opts.mirrorY;
    const mb = h('button', {
      class: `tool ${mirrorOn ? 'on-alt' : ''}`, 'aria-label': 'Mirror',
      html: `${icon('mirror')}<span>Mirror${mirrorOn ? ' ' + [ed.opts.mirrorX ? 'X' : '', ed.opts.mirrorY ? 'Y' : ''].join('') : ''}</span><i class="more-dot"></i>`,
      onclick: () => { blip('tap'); openMirrorPopover(mb); },
    });
    toolbar.replaceChildren(...btns, mb);
  };

  const placePopover = (pop: HTMLElement, anchor: HTMLElement) => {
    closePopover();
    popover = pop;
    document.body.appendChild(pop);
    const a = anchor.getBoundingClientRect(), r = pop.getBoundingClientRect();
    const landscape = el.classList.contains('is-landscape') && !!anchor.closest('.toolbar');
    let x: number, y: number;
    if (landscape) {
      x = st.leftHanded ? a.left - r.width - 8 : a.right + 8;
      y = Math.min(window.innerHeight - r.height - 8, Math.max(8, a.top));
    } else {
      x = Math.min(window.innerWidth - r.width - 8, Math.max(8, a.left + a.width / 2 - r.width / 2));
      y = a.top - r.height - 8;
    }
    pop.style.left = `${x}px`;
    pop.style.top = `${Math.max(8, y)}px`;
    setTimeout(() => document.addEventListener('pointerdown', outside, { capture: true }), 0);
    function outside(e: Event) {
      if (popover && !popover.contains(e.target as Node) && !anchor.contains(e.target as Node)) {
        // A tap on the canvas only closes the popover; it must not draw.
        if ((e.target as HTMLElement).classList?.contains('view-canvas')) { e.stopPropagation(); e.preventDefault(); }
        closePopover();
        document.removeEventListener('pointerdown', outside, { capture: true });
      } else if (!popover) document.removeEventListener('pointerdown', outside, { capture: true });
    }
  };

  const openGroupPopover = (g: Group, anchor: HTMLElement) => {
    const pop = h('div', { class: 'popover' });
    const toolsRow = h('div', { class: 'pop-tools' }, ...g.tools.map((t) => h('button', {
      class: `pop-tool ${ed.tool === t ? 'on' : ''}`,
      html: `${icon(TOOL_INFO[t].icon)}<span>${TOOL_INFO[t].name}</span>`,
      onclick: () => { blip('tap'); ed.setTool(t); openGroupPopover(g, anchor); },
    })));
    if (g.tools.length > 1) pop.append(toolsRow);
    if (g.id === 'draw') {
      pop.append(toggleRow('Pixel-perfect', ed.opts.pixelPerfect, (v) => { ed.opts.pixelPerfect = v; saveSettings({ pixelPerfect: v }); }, 'Removes doubled corner pixels'));
    } else if (g.id === 'shape') {
      pop.append(toggleRow('Filled', ed.opts.filled, (v) => { ed.opts.filled = v; }, 'Rectangle and ellipse'));
    } else if (g.id === 'select') {
      const act = (ic: IconName, label: string, fn: () => void) => h('button', { class: 'pop-tool', html: `${icon(ic)}<span>${label}</span>`, onclick: () => { blip('tap'); fn(); closePopover(); } });
      pop.append(h('div', { class: 'pop-tools' },
        act('select', 'All', () => ed.selectAll()),
        act('close', 'Deselect', () => ed.deselect()),
        act('trash', 'Clear', () => ed.clearSelection())),
        h('div', { class: 'pop-tools' },
          act('flipH', 'Flip H', () => ed.flipSelection('h')),
          act('flipV', 'Flip V', () => ed.flipSelection('v'))),
        h('p', { class: 'hint' }, 'Drag to select. Drag inside the box to move.'));
    } else if (g.id === 'fill') {
      pop.append(h('p', { class: 'hint' }, ed.tool === 'fill' ? 'Fills touching pixels of the same colour.' : 'Tap the canvas to pick a colour.'));
    }
    placePopover(pop, anchor);
  };

  const openMirrorPopover = (anchor: HTMLElement) => {
    const pop = h('div', { class: 'popover' },
      toggleRow('Mirror X', ed.opts.mirrorX, (v) => { ed.opts.mirrorX = v; renderToolbar(); view.invalidate(); }, 'Left ↔ right'),
      toggleRow('Mirror Y', ed.opts.mirrorY, (v) => { ed.opts.mirrorY = v; renderToolbar(); view.invalidate(); }, 'Top ↕ bottom'));
    placePopover(pop, anchor);
  };

  // ---------------------------------------------------------------- palette bar
  const renderPalette = () => {
    colorBtn.style.setProperty('--c', toCss(ed.color));
    colorBtn.title = toHex(ed.color);
    swatches.replaceChildren(...ed.sprite.palette.map((c) => h('button', {
      class: `swatch ${c === ed.color ? 'on' : ''}`, style: { background: toCss(c) }, 'aria-label': toHex(c),
      onclick: () => ed.setColor(c),
    })));
  };

  // ---------------------------------------------------------------- actions
  const renderHistory = () => {
    undoBtn.disabled = !ed.history.canUndo;
    redoBtn.disabled = !ed.history.canRedo;
  };
  const doUndo = (gesture = false) => {
    stopPlayback();
    const c = ed.undo();
    blip(c ? 'undo' : 'error');
    if (gesture) toast(c ? `Undo: ${c.label}` : 'Nothing to undo', 900);
  };
  const doRedo = (gesture = false) => {
    stopPlayback();
    const c = ed.redo();
    blip(c ? 'redo' : 'error');
    if (gesture) toast(c ? `Redo: ${c.label}` : 'Nothing to redo', 900);
  };

  const rename = async () => {
    const n = await promptDialog('Rename sprite', 'Name', ed.sprite.name, 'Rename');
    if (!n || n === ed.sprite.name) return;
    const before = ed.sprite.name;
    const apply = (v: string) => { ed.sprite.name = v; meta.name = v; nameBtn.textContent = v; ed.emit('doc'); };
    apply(n);
    ed.record(simpleCommand('Rename', () => apply(before), () => apply(n)));
  };

  const exportPng = () => {
    openPanel('Export PNG', (body, p) => {
      const sp = ed.sprite;
      body.append(h('p', { class: 'hint' }, `Saves the current frame as ${slugify(sp.name)}.png. Pick a size:`),
        h('div', { class: 'tile-row' }, ...[1, 2, 4, 8].map((s) => h('button', {
          class: 'tile', html: `${icon('image')}<span>${s}× · ${sp.width * s}×${sp.height * s}</span>`,
          onclick: async () => {
            try {
              const png = await spriteToPng(sp, ed.frameId, s);
              p.close();
              await shareFile(`${slugify(sp.name)}${s > 1 ? `@${s}x` : ''}.png`, png, 'image/png', 'Export PNG');
            } catch { toast('Export cancelled'); }
          },
        }))));
    });
  };

  const openSpriteMenu = () => {
    openPanel('Sprite', (body, p) => {
      body.append(h('div', { class: 'tile-grid' },
        tileBtn('fit', 'Zoom to fit', () => { view.fit(); p.close(); }),
        tileBtn('grid', view.showGrid ? 'Hide pixel grid' : 'Show pixel grid', () => {
          view.showGrid = !view.showGrid; saveSettings({ showGrid: view.showGrid }); view.invalidate(); p.close();
        }),
        tileBtn('image', 'Export PNG', () => { p.close(); exportPng(); }),
        tileBtn('pencil', 'Rename', () => { p.close(); rename(); }),
        tileBtn('help', 'How to use', () => openHowTo()),
        tileBtn('gear', 'Settings', () => openSettingsPanel(() => applySettings())),
      ), h('p', { class: 'hint center' }, `${sprite.width}×${sprite.height} px · ${esc(sprite.paletteName)} palette · ${ed.history.size} history steps`));
    });
  };

  const applySettings = () => {
    const s = settings();
    el.classList.toggle('left-handed', s.leftHanded);
    view.showGrid = s.showGrid;
    ed.opts.pixelPerfect = s.pixelPerfect;
    view.invalidate();
  };

  // ---------------------------------------------------------------- orientation
  const mq = window.matchMedia('(orientation: landscape)');
  const applyOrientation = () => { el.classList.toggle('is-landscape', mq.matches); closePopover(); };
  mq.addEventListener('change', applyOrientation);
  applyOrientation();

  // ---------------------------------------------------------------- saving
  let saveTimer = 0;
  let saving: Promise<void> = Promise.resolve();
  let dirty = false;
  const saveNow = () => {
    clearTimeout(saveTimer);
    if (!dirty) return saving;
    dirty = false;
    meta.updatedAt = Date.now();
    meta.name = ed.sprite.name;
    meta.width = ed.sprite.width;
    meta.height = ed.sprite.height;
    meta.frames = ed.sprite.frames.length;
    meta.thumb = makeThumb(ed.sprite, ed.sprite.frames[0].id);
    saving = saving.then(() => saveProject(meta, ed.sprite)).catch((e) => { console.error(e); toast('Could not save!', 3000); dirty = true; });
    return saving;
  };
  const scheduleSave = () => { dirty = true; clearTimeout(saveTimer); saveTimer = window.setTimeout(saveNow, 800); };
  const onHide = () => { if (document.visibilityState === 'hidden') saveNow(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', saveNow);

  // ---------------------------------------------------------------- keyboard (desktop / BT keyboard)
  const keys: Record<string, ToolId> = { b: 'pencil', e: 'eraser', l: 'line', u: 'rect', o: 'ellipse', g: 'fill', i: 'picker', m: 'select' };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); }
    else if (!e.ctrlKey && !e.metaKey && keys[k]) ed.setTool(keys[k]);
    else if (k === 'escape') ed.deselect();
    else if (k === 'delete' || k === 'backspace') ed.clearSelection();
    else if (k === '+' || k === '=') view.zoomBy(1.25);
    else if (k === '-') view.zoomBy(0.8);
    else if (k === ',' || k === '.') {
      stopPlayback();
      const fr = ed.sprite.frames, n = fr.length;
      ed.setFrame(fr[(ed.frameIndex + (k === '.' ? 1 : n - 1)) % n].id);
    }
    else if (k === 'enter') playing ? stopPlayback() : startPlayback();
  };
  window.addEventListener('keydown', onKey);

  // ---------------------------------------------------------------- wiring
  ed.on((what) => {
    if (what === 'tool') {
      const g = GROUPS.find((gr) => gr.tools.includes(ed.tool));
      if (g) lastTool[g.id] = ed.tool;
      renderToolbar();
    }
    if (what === 'color' || what === 'palette') renderPalette();
    if (what === 'history') renderHistory();
    if (what === 'pixels' && ed.isStroking) return;
    if (what === 'pixels' || what === 'doc' || what === 'palette' || what === 'history') scheduleSave();
  });

  nameBtn.textContent = ed.sprite.name;
  renderToolbar();
  renderPalette();
  renderHistory();

  if (!st.seenHelp) {
    saveSettings({ seenHelp: true });
    setTimeout(() => toast('Tip: two-finger tap = undo, three-finger tap = redo', 3500), 600);
  }

  return {
    el,
    async destroy() {
      stopPlayback();
      timeline.destroy();
      closePopover();
      await saveNow();
      view.destroy();
      mq.removeEventListener('change', applyOrientation);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', saveNow);
      window.removeEventListener('keydown', onKey);
    },
    handleBack() {
      if (popover) { closePopover(); return true; }
      return false;
    },
  };
}
