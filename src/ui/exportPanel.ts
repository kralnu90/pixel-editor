import { Editor } from '../editor/editor';
import { exportAseprite, exportPng, exportGif, exportSheet, fileNames, ExportFile } from '../core/exports';
import { h, openPanel, toast } from './dom';
import { icon, IconName } from './icons';
import { settings, saveSettings } from '../app/settings';
import { shareFiles } from '../app/platform';
import { VERSION } from '../app/version';
import { blip } from '../app/sound';

/** Export panel: .aseprite source, PNG, GIF and a game-ready sprite sheet + JSON. */
export function openExportPanel(ed: Editor) {
  openPanel('Export', (body, panel) => {
    const sp = ed.sprite;
    let scale = settings().exportScale || 1;
    let layout = settings().sheetLayout || 'row';

    const scaleRow = h('div', { class: 'chips' });
    const layoutRow = h('div', { class: 'chips' });
    const tiles = h('div', { class: 'export-list' });

    const run = async (label: string, make: () => ExportFile[]) => {
      try {
        const files = make();
        blip('ok');
        panel.close();
        await shareFiles(files, label);
      } catch (e) {
        console.error(e);
        toast('Export cancelled');
      }
    };

    const row = (ic: IconName, title: string, files: string[], onClick: () => void) =>
      h('button', { class: 'export-row', onclick: onClick },
        h('span', { html: icon(ic) }),
        h('span', { class: 'export-meta' }, h('b', {}, title), h('small', {}, files.join(' + '))));

    const render = () => {
      const n = fileNames(sp.name, scale);
      const frames = sp.frames.length;
      scaleRow.replaceChildren(...[1, 2, 4, 8].map((s) => h('button', {
        class: `chip ${s === scale ? 'on' : ''}`, onclick: () => { scale = s; saveSettings({ exportScale: s }); render(); },
      }, `${s}× · ${sp.width * s}px`)));
      layoutRow.replaceChildren(...(['row', 'grid'] as const).map((l) => h('button', {
        class: `chip ${l === layout ? 'on' : ''}`, onclick: () => { layout = l; saveSettings({ sheetLayout: l }); render(); },
      }, l === 'row' ? 'One row' : 'Grid')));
      tiles.replaceChildren(
        row('duplicate', 'Aseprite file', [fileNames(sp.name).aseprite], () => run('Export .aseprite', () => [exportAseprite(sp)])),
        row('image', `PNG · frame ${ed.frameIndex + 1}`, [n.png], () => run('Export PNG', () => [exportPng(sp, ed.frameIndex, scale)])),
        row('play', `GIF · ${frames} frame${frames > 1 ? 's' : ''}`, [n.gif], () => run('Export GIF', () => [exportGif(sp, scale)])),
        row('tiles', 'Sprite sheet + JSON', [n.sheetPng, n.sheetJson], () => run('Export sprite sheet', () => {
          const s = exportSheet(sp, { scale, layout, appVersion: VERSION });
          return [s.png, s.json];
        })),
      );
    };

    body.append(
      tiles,
      h('h3', {}, 'Size (PNG, GIF, sheet)'), scaleRow,
      h('h3', {}, 'Sheet layout'), layoutRow,
      h('p', { class: 'hint' }, 'The .aseprite file keeps every layer, frame, duration and the palette, and opens directly in Aseprite. PNG, GIF and sheets leave out hidden layers.'),
    );
    render();
  }, { wide: true });
}
