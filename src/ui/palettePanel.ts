import { RGBA, toHex, fromHex, toCss, rgbToHsv, hsvToRgb, red, green, blue, rgba } from '../core/color';
import { PRESET_PALETTES, Palette, parseGpl, serializeGpl } from '../core/palettes';
import { simpleCommand } from '../core/history';
import { Editor } from '../editor/editor';
import { h, openPanel, toast, promptDialog, confirmDialog, esc, onLongPress } from './dom';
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

/** HSV colour picker. Resolves the chosen colour, or null if cancelled. */
export function pickColor(initial: RGBA, title = 'Edit colour'): Promise<RGBA | null> {
  return new Promise((resolve) => {
    let [hh, ss, vv] = rgbToHsv(red(initial), green(initial), blue(initial));
    let answered = false;
    const preview = h('div', { class: 'cp-preview' });
    const hex = h('input', { class: 'text-input cp-hex', type: 'text', maxlength: 7, autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const mk = (max: number, step: number, cls: string) => h('input', { type: 'range', min: 0, max, step, class: `cp-range ${cls}` }) as HTMLInputElement;
    const hr = mk(359, 1, 'cp-h'), sr = mk(100, 1, 'cp-s'), vr = mk(100, 1, 'cp-v');
    const current = () => { const [r, g, b] = hsvToRgb(hh, ss, vv); return rgba(r, g, b); };
    const sync = (fromHexField = false) => {
      const c = current();
      preview.style.background = toCss(c);
      if (!fromHexField) hex.value = toHex(c);
      hr.value = String(Math.round(hh)); sr.value = String(Math.round(ss * 100)); vr.value = String(Math.round(vv * 100));
      const [r1, g1, b1] = hsvToRgb(hh, 1, 1);
      sr.style.background = `linear-gradient(90deg, ${toCss(rgba(...hsvToRgb(hh, 0, vv)))}, ${toCss(rgba(...hsvToRgb(hh, 1, vv)))})`;
      vr.style.background = `linear-gradient(90deg, #000, rgb(${r1},${g1},${b1}))`;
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
        h('label', { class: 'cp-label' }, 'Hue', hr),
        h('label', { class: 'cp-label' }, 'Saturation', sr),
        h('label', { class: 'cp-label' }, 'Brightness', vr),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: () => { answered = true; resolve(null); p.close(); } }, 'Cancel'),
          h('button', { class: 'btn btn-primary', onclick: () => { answered = true; blip('ok'); resolve(current()); p.close(); } }, 'Use colour')),
      );
      sync();
    }, { onClose: () => { if (!answered) resolve(null); } });
  });
}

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
    let tab: 'colors' | 'palettes' = 'colors';
    const renderTabs = () => {
      tabs.replaceChildren(
        h('button', { class: `tab ${tab === 'colors' ? 'on' : ''}`, onclick: () => { tab = 'colors'; render(); } }, 'Colours'),
        h('button', { class: `tab ${tab === 'palettes' ? 'on' : ''}`, onclick: () => { tab = 'palettes'; render(); } }, 'Palettes'),
      );
    };

    const renderColors = () => {
      const sp = ed.sprite;
      const grid = h('div', { class: 'swatch-grid big' });
      sp.palette.forEach((c, i) => {
        const sw = h('button', {
          class: `swatch ${c === ed.color ? 'on' : ''}`, style: { background: toCss(c) }, title: toHex(c),
          onclick: () => { ed.setColor(c); render(); },
        });
        onLongPress(sw, async () => {
          const n = await pickColor(c);
          if (n == null) return;
          const cols = sp.palette.slice(); cols[i] = n;
          setPalette(ed, cols, sp.paletteName);
          if (ed.color === c) ed.setColor(n);
          render();
        });
        grid.append(sw);
      });
      content.replaceChildren(
        h('p', { class: 'hint' }, `${esc(sp.paletteName)} · ${sp.palette.length} colours. Tap to use, long-press to edit.`),
        grid,
        h('div', { class: 'tile-row' },
          h('button', { class: 'tile', html: `${icon('plus')}<span>Add colour</span>`, onclick: async () => {
            if (sp.palette.length >= 256) { toast('A palette can hold up to 256 colours'); return; }
            const n = await pickColor(ed.color, 'New colour');
            if (n == null) return;
            setPalette(ed, [...sp.palette, n], sp.paletteName);
            ed.setColor(n); render();
          } }),
          h('button', { class: 'tile', html: `${icon('trash')}<span>Remove current</span>`, onclick: () => {
            const i = sp.palette.indexOf(ed.color);
            if (i < 0) { toast('The current colour is not in the palette'); return; }
            if (sp.palette.length <= 1) return;
            setPalette(ed, sp.palette.filter((_, j) => j !== i), sp.paletteName);
            render();
          } }),
        ),
      );
    };

    const paletteCard = (p: Palette, actions: HTMLElement[]) => h('div', { class: 'pal-card' },
      h('div', { class: 'pal-strip' }, ...p.colors.slice(0, 32).map((c) => h('i', { style: { background: toCss(c) } }))),
      h('div', { class: 'pal-meta' }, h('b', {}, p.name), h('small', {}, `${p.colors.length} colours`)),
      h('div', { class: 'pal-actions' }, ...actions));

    const renderPalettes = () => {
      const load = (p: Palette) => h('button', { class: 'btn btn-small btn-primary', onclick: async () => {
        if (!(await confirmDialog('Load palette?', `Replace this sprite's palette with "${p.name}"? Pixels keep their colours. You can undo this.`, 'Load'))) return;
        setPalette(ed, p.colors, p.name);
        ed.setColor(p.colors[Math.min(1, p.colors.length - 1)]);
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
            const f = await pickFile('.gpl,text/plain');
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
      if (tab === 'colors') renderColors(); else renderPalettes();
    };
    body.append(tabs, content);
    render();
    void panel;
  }, { wide: true });
}
