# NOTES – handover

_Last updated: 2026-11-28 · v0.2.0 · Phase 2 complete_

## Where things are
- `src/core/` – pure logic, no DOM: colours, sprite model (layers/frames/cels
  already in the model), raster algorithms (line, rect, ellipse, flood fill,
  pixel-perfect), undo history (compact pixel diffs), palettes + `.gpl`.
- `src/editor/editor.ts` – editing state and tools (strokes, mirror,
  selection/move with floating pixels, clipping to selection).
- `src/editor/view.ts` – canvas rendering + input. 1 finger draws, 2 fingers
  pinch/pan, 2-finger tap = undo, 3-finger tap = redo (cancels the stroke the
  first finger started).
- Layers/frames: structural edits (`Editor.structural`) snapshot the layer and
  frame lists plus a shallow copy of the cel map, so undo is cheap; pixel
  arrays are shared and changed only by pixel-diff commands. Layer visibility
  is deliberately not undoable.
- `src/ui/timeline.ts` – layer button, play/stop, onion skin popover, frame
  thumbnails (tap current frame for duplicate/duration/delete/move), add frame.
  `src/ui/layersPanel.ts` – layer list + actions.
- `src/ui/` – home, editor screen, panels (palette, colour picker, settings,
  more/credits), original pixel icons (`icons.ts`).
- `src/app/` – settings (localStorage), project storage (IndexedDB),
  platform helpers (share sheet, file picker, external links), version/update.
- `android/` – Capacitor project. Version comes from `package.json`; signing
  from env vars (CI) or `android/keystore.properties` (git-ignored).
- `scripts/gen-icons.mjs` – regenerates launcher icons + splash from
  `src/brand/mark.json`. `scripts/check-secrets.sh` – CI secret scan.

## Commands
- `npm run dev` – browser dev server · `npm test` – unit tests
- `npm run android:sync` – build web + copy into Android project
- `npm run check-secrets` – scan tracked files for secrets

## Known limits / next steps
- Projects are stored as structured-clone objects in IndexedDB. Phase 3
  switches the saved format to `.aseprite` bytes (the model already has
  layers, frames, durations and palette).
- The update check reads `version.json` from `main`; it 404s quietly until the
  work is merged to `main`.
- APKs are debug-signed until the signing-key secrets are added (Kris is
  away from the laptop): each new APK needs an uninstall first, which wipes
  local sprites.
- Next: Phase 3 (.aseprite read/write, PNG/GIF, sprite sheet + JSON).
