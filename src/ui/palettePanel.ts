import { RGBA, toHex, fromHex, toCss, rgbToHsv, hsvToRgb, red, green, blue, rgba, mixColors, colorRamp, MixMode, isEmptySlot } from '../core/color';
import { colorWheel } from './colorWheel';
import { PRESET_PALETTES, Palette, parseGpl, serializeGpl, addColors, filledColors, closeGaps, MAX_PALETTE } from '../core/palettes';
import { simpleCommand } from '../core/history';
import { Editor } from '../editor/editor';
import { h, openPanel, toast, promptDialog, confirmDialog, esc, onLongPress, toggleRow } from './dom';
import { icon } from './icons';
import { localGet, localSet } from '../app/settings';
import { shareFile, pickFile } from '../app/platform';
import { blip } from '../app/sound';

const CUSTOM_KEY = 'kpl.customPalettes.v1';

export function customPalettes(): Palette[] {
  return localGet<{ name: string; colors: number[] }[]>(CUSTOM_KEY, []).map((p) => ({ name: p.name, colors: p.colors }));
}
function saveCustom(list: Palette[]) {
  localSet(CUSTOM_KEY, list.map((p) => ({ name: p.name, colors: p.colors })));
}

/** Colour picker with a hue/saturation wheel. Resolves the chosen colour, or
 *  null if cancelled. Pass the palette to show its colours as dots. */
export function pickColor(initial: RGBA, title = 'Edit colour', palette: RGBA[] = []): Promise<RGBA | null> {
  return new Promise((resolve) => {
    let [hh, ss, vv] = rgbToHsv(red(initial), green(initial), blue(initial));
    let answered = false;
    const preview = h('div', { class: 'cp-preview' });
    const hex = h('input', { class: 'text-input cp-hex', type: 'text', maxlength: 7, autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const mk = (max: number, step: number, cls: string) => h('input', { type: 'range', min: 0, max, step, class: `cp-range ${cls}` }) as HTMLInputElement;
    const hr = mk(359, 1, 'cp-h'), sr = mk(100, 1, 'cp-s'), vr = mk(100, 1, 'cp-v');
    const current = () => { const [r, g, b] = hsvToRgb(hh, ss, vv); return rgba(r, g, b); };
    const wheel = colorWheel({
      onPick: (nh, ns) => { hh = nh; ss = ns; sync(); },
      onMarker: palette.length ? (c) => { [hh, ss, vv] = rgbToHsv(red(c), green(c), blue(c)); blip('tap'); sync(); } : undefined,
    });
    const sync = (fromHexField = false) => {
      const c = current();
      preview.style.background = toCss(c);
      if (!fromHexField) hex.value = toHex(c);
      hr.value = String(Math.round(hh)); sr.value = String(Math.round(ss * 100)); vr.value = String(Math.round(vv * 100));
      const [r1, g1, b1] = hsvToRgb(hh, 1, 1);
      sr.style.background = `linear-gradient(90deg, ${toCss(rgba(...hsvToRgb(hh, 0, vv)))}, ${toCss(rgba(...hsvToRgb(hh, 1, vv)))})`;
      vr.style.background = `linear-gradient(90deg, #000, rgb(${r1},${g1},${b1}))`;
      wheel.draw({ h: hh, s: ss, v: vv, showPick: true, markers: palette, selected: palette.includes(c) ? c : null });
    };
    hr.oninput = () => { hh = +hr.value; sync(); };
    sr.oninput = () => { ss = +sr.value / 100; sync(); };
    vr.oninput = () => { vv = +vr.value / 100; sync(); };
    hex.oninput = () => {
      const c = fromHex(hex.value);
      if (c != null) { [hh, ss, vv] = rgbToHsv(red(c), green(c), blue(c)); sync(true); }
    };
    const p = openPanel(title, (body) => {
      body.append(
        h('div', { class: 'cp-top' }, h('div', { class: 'cp-old', style: { background: toCss(initial) } }), preview, hex),
        h('div', { class: 'cp-body' },
          wheel.el,
          h('div', { class: 'cp-sliders' },
            h('label', { class: 'cp-label' }, 'Brightness', vr),
            h('label', { class: 'cp-label' }, 'Hue', hr),
            h('label', { class: 'cp-label' }, 'Saturation', sr),
            ...(palette.length ? [h('p', { class: 'hint' }, 'Dots on the wheel are your palette colours. Tap one to start from it.')] : []))),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => { answered = true; resolve(null); p.close(); } }, 'Cancel'),
          h('button', { class: 'btn btn-primary', onclick: () => { answered = true; blip('ok'); resolve(current()); p.close(); } }, 'Use colour')),
      );
      sync();
    }, { wide: true, onClose: () => { if (!answered) resolve(null); } });
  });
}

// Mix tab state survives closing and reopening the palette panel.
const mix = { a: null as RGBA | null, b: null as RGBA | null, active: 'a' as 'a' | 'b', t: 0.5, steps: 5, mode: 'smooth' as MixMode };
// Wheel tab: brightness the disc is shown at, and the last colour picked on it.
const wheelTab = { v: 1, pick: null as RGBA | null };

/** Replace the sprite palette as one undoable step. */
export function setPalette(ed: Editor, colors: RGBA[], name: string) {
  const sp = ed.sprite;
  const before = { colors: sp.palette.slice(), name: sp.paletteName };
  const after = { colors: colors.slice(), name };
  const apply = (v: typeof before) => { sp.palette = v.colors.slice(); sp.paletteName = v.name; ed.emit('palette'); };
  apply(after);
  ed.record(simpleCommand('Palette', () => apply(before), () => apply(after)));
}

export function openPalettePanel(ed: Editor) {
  openPanel('Palette', (body, panel) => {
    const tabs = h('div', { class: 'tabs' });
    const content = h('div', { class: 'tab-content' });
    type Tab = 'colors' | 'wheel' | 'mix' | 'palettes';
    let tab: Tab = 'colors';
    const tabBtn = (t: Tab, label: string) => h('button', { class: `tab ${tab === t ? 'on' : ''}`, onclick: () => { tab = t; render(); } }, label);
    const renderTabs = () => {
      tabs.replaceChildren(tabBtn('colors', 'Colours'), tabBtn('wheel', 'Wheel'), tabBtn('mix', 'Mix'), tabBtn('palettes', 'Palettes'));
    };

    /** Add colours to the sprite palette (skipping ones already in it) as one undo step. */
    const addToPalette = (cols: RGBA[]) => {
      const sp = ed.sprite;
      const r = addColors(sp.palette, cols);
      if (!r.added && !r.skipped) { toast('Already in the palette'); return; }
      if (!r.added) { toast(`A palette can hold up to ${MAX_PALETTE} colours`); return; }
      setPalette(ed, r.palette, sp.paletteName);
      blip('ok');
      if (r.skipped) toast(`Palette full: added ${r.added} of ${r.added + r.skipped}`, 2500);
      else toast(r.added === 1 ? 'Added to the palette' : `Added ${r.added} colours`);
    };

    const renderColors = () => {
      const sp = ed.sprite;
      const grid = h('div', { class: 'swatch-grid big' });
      sp.palette.forEach((c, i) => {
        if (isEmptySlot(c)) {
          grid.append(h('button', { class: 'swatch empty', 'aria-label': 'Empty slot – add a colour', html: icon('plus'), onclick: async () => {
            const n = await pickColor(ed.color, 'New colour', sp.palette);
            if (n == null) return;
            const cols = sp.palette.slice(); cols[i] = n;
            setPalette(ed, cols, sp.paletteName);
            ed.setColor(n); render();
          } }));
          return;
        }
        const sw = h('button', {
          class: `swatch ${c === ed.color ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
          onclick: () => { ed.setColor(c); render(); },
        });
        onLongPress(sw, async () => {
          const n = await pickColor(c, 'Edit colour', sp.palette);
          if (n == null) return;
          const cols = sp.palette.slice(); cols[i] = n;
          setPalette(ed, cols, sp.paletteName);
          if (ed.color === c) ed.setColor(n);
          render();
        });
        grid.append(sw);
      });
      content.replaceChildren(
        h('p', { class: 'hint' }, `${esc(sp.paletteName)} · ${filledColors(sp.palette).length} colours. Tap to use, long-press to edit. Tap + to fill an empty slot.`),
        grid,
        h('div', { class: 'tile-row' },
          h('button', { class: 'tile', html: `${icon('plus')}<span>Add colour</span>`, onclick: async () => {
            if (!sp.palette.some(isEmptySlot) && sp.palette.length >= MAX_PALETTE) { toast(`A palette can hold up to ${MAX_PALETTE} colours`); return; }
            const n = await pickColor(ed.color, 'New colour', sp.palette);
            if (n == null) return;
            const r = addColors(sp.palette, [n]);
            if (r.added) setPalette(ed, r.palette, sp.paletteName);
            ed.setColor(n); render();
          } }),
          h('button', { class: 'tile', html: `${icon('trash')}<span>Remove current</span>`, onclick: () => {
            const i = sp.palette.indexOf(ed.color);
            if (i < 0) { toast('The current colour is not in the palette'); return; }
            if (filledColors(sp.palette).length <= 1) return;
            setPalette(ed, sp.palette.filter((_, j) => j !== i), sp.paletteName);
            render();
          } }),
          ...(sp.palette.some(isEmptySlot) ? [h('button', { class: 'tile', html: `${icon('check')}<span>Close gaps</span>`, onclick: () => {
            setPalette(ed, closeGaps(sp.palette), sp.paletteName);
            toast('Empty slots removed'); render();
          } })] : []),
        ),
      );
    };

    const renderWheel = () => {
      const sp = ed.sprite;
      const pickBox = h('div', { class: 'cp-preview' });
      const pickHex = h('span', { class: 'mono' });
      const useBtn = h('button', { class: 'btn btn-small btn-primary', onclick: () => { if (wheelTab.pick != null) { ed.setColor(wheelTab.pick); blip('ok'); draw(); } } }, 'Use');
      const addBtn = h('button', { class: 'btn btn-small', onclick: () => { if (wheelTab.pick != null) { addToPalette([wheelTab.pick]); ed.setColor(wheelTab.pick); draw(); } } }, 'Add to palette');
      const wheel = colorWheel({
        onPick: (hh, ss) => { const [r, g, b] = hsvToRgb(hh, ss, wheelTab.v); wheelTab.pick = rgba(r, g, b); draw(); },
        onMarker: (c) => { ed.setColor(c); wheelTab.pick = null; blip('tap'); draw(); },
      });
      const vr = h('input', { type: 'range', min: 10, max: 100, step: 1, value: Math.round(wheelTab.v * 100), class: 'cp-range cp-v' }) as HTMLInputElement;
      vr.oninput = () => {
        wheelTab.v = +vr.value / 100;
        if (wheelTab.pick != null) {
          const [hh, ss] = rgbToHsv(red(wheelTab.pick), green(wheelTab.pick), blue(wheelTab.pick));
          const [r, g, b] = hsvToRgb(hh, ss, wheelTab.v); wheelTab.pick = rgba(r, g, b);
        }
        draw();
      };
      const pickRow = h('div', { class: 'wheel-pick' }, pickBox, pickHex, useBtn, addBtn);
      const draw = () => {
        const p = wheelTab.pick;
        const [hh, ss] = p != null ? rgbToHsv(red(p), green(p), blue(p)) : [0, 0];
        wheel.draw({ h: hh, s: ss, v: wheelTab.v, showPick: p != null, markers: sp.palette, selected: ed.color });
        pickRow.style.visibility = p != null ? 'visible' : 'hidden';
        if (p != null) { pickBox.style.background = toCss(p); pickHex.textContent = toHex(p).toUpperCase(); }
        vr.style.background = `linear-gradient(90deg, #000, #fff)`;
      };
      content.replaceChildren(
        h('p', { class: 'hint' }, 'Your palette on a colour wheel: hue goes round, colours get stronger towards the edge. Tap a dot to use it, or drag on the wheel to find a new colour.'),
        h('div', { class: 'cp-body' }, wheel.el,
          h('div', { class: 'cp-sliders' },
            h('label', { class: 'cp-label' }, 'Wheel brightness', vr),
            pickRow)),
      );
      draw();
    };

    const renderMix = () => {
      const sp = ed.sprite;
      if (mix.a == null) mix.a = ed.color;
      if (mix.b == null) mix.b = filledColors(sp.palette).find((c) => c !== mix.a) ?? rgba(255, 255, 255);
      const slotSwatch: Record<'a' | 'b', HTMLElement> = {} as Record<'a' | 'b', HTMLElement>;
      const slot = (k: 'a' | 'b', label: string) => {
        const c = mix[k]!;
        const sw = slotSwatch[k] = h('i', { style: { background: toCss(c) } });
        const btn = h('button', { class: 'mix-slot-btn', 'aria-label': `Colour ${label}`, onclick: () => { mix.active = k; blip('tap'); renderMix(); } },
          sw, h('small', {}, label));
        onLongPress(btn, async () => {
          const n = await pickColor(mix[k]!, `Colour ${k.toUpperCase()}`, sp.palette);
          if (n != null) { mix[k] = n; renderMix(); }
        });
        // Type a hex code (with or without #, 3 or 6 digits). Updates live while typing.
        const hexIn = h('input', {
          class: 'text-input mix-hex', type: 'text', maxlength: 7, value: toHex(c).toUpperCase(),
          autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-label': `Hex code for colour ${label}`,
        }) as HTMLInputElement;
        const parse = () => { const v = fromHex(hexIn.value); return v == null ? null : (v | 0xff000000) >>> 0; };
        hexIn.onfocus = () => { if (mix.active !== k) { mix.active = k; wrap.classList.add('on'); slotWrap[k === 'a' ? 'b' : 'a']?.classList.remove('on'); } hexIn.select(); };
        hexIn.oninput = () => {
          const v = parse();
          hexIn.classList.toggle('bad', v == null && hexIn.value.replace('#', '').length >= 3);
          if (v != null) { mix[k] = v; refresh(); }
        };
        hexIn.onchange = () => {
          if (parse() == null) { toast('Use a hex code like #FF5D8F'); blip('error'); }
          renderMix();
        };
        hexIn.onkeydown = (e) => { if (e.key === 'Enter') hexIn.blur(); };
        const wrap = h('div', { class: `mix-slot ${mix.active === k ? 'on' : ''}` }, btn, hexIn);
        slotWrap[k] = wrap;
        return wrap;
      };
      const slotWrap: Partial<Record<'a' | 'b', HTMLElement>> = {};
      const result = () => mixColors(mix.a!, mix.b!, mix.t, mix.mode);
      const resBox = h('div', { class: 'mix-result' });
      const resHex = h('span', { class: 'mono' });
      const amount = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(mix.t * 100), class: 'cp-range' }) as HTMLInputElement;
      const amountLabel = h('span', {});
      const showResult = () => {
        const c = result();
        resBox.style.background = toCss(c);
        resHex.textContent = toHex(c).toUpperCase();
        amountLabel.textContent = `${Math.round((1 - mix.t) * 100)}% A · ${Math.round(mix.t * 100)}% B`;
      };
      amount.oninput = () => { mix.t = +amount.value / 100; showResult(); };
      const rampRow = h('div', { class: 'mix-ramp' });
      let ramp: RGBA[] = [];
      /** Update everything that depends on A and B, without rebuilding the tab (keeps the keyboard open). */
      const refresh = () => {
        slotSwatch.a.style.background = toCss(mix.a!);
        slotSwatch.b.style.background = toCss(mix.b!);
        amount.style.background = `linear-gradient(90deg, ${colorRamp(mix.a!, mix.b!, 8, mix.mode).map(toCss).join(',')})`;
        ramp = colorRamp(mix.a!, mix.b!, mix.steps, mix.mode);
        rampRow.replaceChildren(...ramp.map((c) => h('button', {
          class: `swatch ${c === ed.color ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
          onclick: () => { ed.setColor(c); blip('tap'); renderMix(); },
        })));
        showResult();
      };
      const stepBtn = (d: number, label: string) => h('button', { class: 'btn btn-small', onclick: () => { mix.steps = Math.max(3, Math.min(12, mix.steps + d)); renderMix(); } }, label);
      const grid = h('div', { class: 'swatch-grid' }, ...filledColors(sp.palette).map((c) => h('button', {
        class: `swatch ${c === mix[mix.active] ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
        onclick: () => { mix[mix.active] = c; mix.active = mix.active === 'a' ? 'b' : 'a'; renderMix(); },
      })));
      content.replaceChildren(
        h('p', { class: 'hint' }, 'Pick two colours and blend them. Tap A or B, then tap a palette colour below, type a hex code, or long-press A or B for the colour wheel.'),
        h('div', { class: 'mix-slots' },
          slot('a', 'A'),
          h('button', { class: 'btn btn-small', 'aria-label': 'Swap', onclick: () => { [mix.a, mix.b] = [mix.b, mix.a]; renderMix(); } }, '⇄'),
          slot('b', 'B')),
        h('label', { class: 'cp-label' }, h('span', { class: 'mix-amount' }, 'Mix ', amountLabel), amount),
        h('div', { class: 'wheel-pick' }, resBox, resHex,
          h('button', { class: 'btn btn-small btn-primary', onclick: () => { ed.setColor(result()); blip('ok'); toast('Colour set'); } }, 'Use'),
          h('button', { class: 'btn btn-small', onclick: () => { const c = result(); addToPalette([c]); ed.setColor(c); } }, 'Add to palette')),
        h('h3', {}, 'Ramp'),
        h('p', { class: 'hint' }, 'Even steps from A to B – handy for shading. Tap a step to use it.'),
        rampRow,
        h('div', { class: 'stepper' }, h('span', {}, 'Steps'), stepBtn(-1, '−'), h('b', { class: 'num' }, String(mix.steps)), stepBtn(1, '+'),
          h('button', { class: 'btn btn-small', onclick: () => { addToPalette(ramp); renderMix(); } }, 'Add ramp to palette')),
        toggleRow('Smooth mixing', mix.mode === 'smooth', (v) => { mix.mode = v ? 'smooth' : 'rgb'; renderMix(); },
          'Blends the way your eye expects. Turn off for plain RGB mixing.'),
        h('h3', {}, 'Palette'),
        grid,
      );
      refresh();
    };

    const paletteCard = (p: Palette, actions: HTMLElement[]) => h('div', { class: 'pal-card' },
      h('div', { class: 'pal-strip' }, ...p.colors.slice(0, 32).map((c) => h('i', { style: { background: toCss(c) } }))),
      h('div', { class: 'pal-meta' }, h('b', {}, p.name), h('small', {}, `${filledColors(p.colors).length} colours`)),
      h('div', { class: 'pal-actions' }, ...actions));

    const renderPalettes = () => {
      const load = (p: Palette) => h('button', { class: 'btn btn-small btn-primary', onclick: async () => {
        if (!(await confirmDialog('Load palette?', `Replace this sprite's palette with "${p.name}"? Pixels keep their colours. You can undo this.`, 'Load'))) return;
        setPalette(ed, p.colors, p.name);
        { const f = filledColors(p.colors); if (f.length) ed.setColor(f[Math.min(1, f.length - 1)]); }
        toast(`Loaded ${p.name}`); render();
      } }, 'Load');
      const customs = customPalettes();
      content.replaceChildren(
        h('div', { class: 'tile-row' },
          h('button', { class: 'tile', html: `${icon('check')}<span>Save current</span>`, onclick: async () => {
            const name = await promptDialog('Save palette', 'Palette name', ed.sprite.paletteName + (PRESET_PALETTES.some((p) => p.name === ed.sprite.paletteName) ? ' (custom)' : ''), 'Save');
            if (!name) return;
            const list = customPalettes().filter((p) => p.name !== name);
            list.unshift({ name, colors: ed.sprite.palette.slice() });
            saveCustom(list);
            ed.sprite.paletteName = name; ed.emit('palette');
            toast('Palette saved'); render();
          } }),
          h('button', { class: 'tile', html: `${icon('import')}<span>Import .gpl</span>`, onclick: async () => {
            const f = await pickFile('');
            if (!f) return;
            try {
              const p = parseGpl(await f.text(), f.name.replace(/\.gpl$/i, ''));
              const list = customPalettes().filter((q) => q.name !== p.name);
              list.unshift(p);
              saveCustom(list);
              toast(`Imported ${p.name} (${p.colors.length} colours)`); render();
            } catch (e) { blip('error'); toast((e as Error).message, 3000); }
          } }),
          h('button', { class: 'tile', html: `${icon('share')}<span>Export .gpl</span>`, onclick: async () => {
            const sp = ed.sprite;
            const file = sp.paletteName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'palette';
            try { await shareFile(`${file}.gpl`, serializeGpl({ name: sp.paletteName, colors: sp.palette }), 'text/plain', 'Export palette'); }
            catch (e) { toast('Export cancelled'); }
          } }),
        ),
        h('h3', {}, 'Presets'),
        ...PRESET_PALETTES.map((p) => paletteCard(p, [load(p)])),
        h('h3', {}, 'My palettes'),
        ...(customs.length ? [] : [h('p', { class: 'hint' }, 'Nothing here yet. Save the current palette or import a .gpl file.')]),
        ...customs.map((p) => paletteCard(p, [
          load(p),
          h('button', { class: 'btn btn-small', 'aria-label': 'Delete', html: icon('trash'), onclick: async () => {
            if (!(await confirmDialog('Delete palette?', `Delete "${p.name}" from My palettes?`, 'Delete', true))) return;
            saveCustom(customPalettes().filter((q) => q.name !== p.name)); render();
          } }),
        ])),
      );
    };

    const render = () => {
      renderTabs();
      if (tab === 'colors') renderColors();
      else if (tab === 'wheel') renderWheel();
      else if (tab === 'mix') renderMix();
      else renderPalettes();
    };
    body.append(tabs, content);
    render();
    void panel;
  }, { wide: true });
}
