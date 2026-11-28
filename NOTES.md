# NOTES – handover

_Last updated: 2026-11-28 · v0.5.0 · Phases 1-3, 5 done; 4 and 6 built, waiting on setup_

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
- `src/core/aseprite.ts` – .aseprite writer (RGBA, cropped zlib cels, sRGB
  profile, old+new palette chunks, layers bottom-first) and reader (RGBA,
  grayscale, indexed; linked cels; groups flattened; tilemaps/reference layers
  skipped with warnings). `src/core/png.ts`, `gif.ts` (own LZW + median cut),
  `exports.ts` (file names, PNG/GIF/sheet+JSON in Aseprite's array format).
- Input modes live in `view.ts`: stylus mode (pen draws, fingers pan, touches
  ignored while a pen is down), cursor mode (trackpad-style crosshair + the
  Draw button in `editorScreen.ts`), tile mode (3×3 render; `Editor.opts.wrap`
  wraps plotting), reference image (drawn behind/over the pixels).
- Reference images and snapshots are separate IndexedDB stores (DB v2);
  snapshots hold `.aseprite` bytes. Reference images are never part of the
  sprite, so they can't reach exports, Drive or GitHub.
- GitHub publish: `src/app/github.ts` (Git data API, one commit, blob-sha
  diff), `githubConfig.ts` (repo/branch/prefs; token via `secrets.ts` →
  Android Keystore), `http.ts` (CapacitorHttp on device), `publishQueue.ts`
  (offline queue in IndexedDB v3). UI: `publishPanel.ts`, `githubSetup.ts`.
- Drive sync: `src/app/sync/drive.ts` (REST v3 via fetch), `engine.ts`
  (pure sync rules, fully tested with a fake Drive), `service.ts` (folders,
  local store adapter, triggers, snapshots/palettes backup, Game Assets),
  `googleAuth.ts` (Capgo Social Login, drive.file scope; MainActivity
  forwards the activity result). UI: `drivePanel.ts`, home sync line.
  Sync runs on launch, resume, returning home and Sync now; the open sprite
  is skipped. The Web client ID is entered in the app (or VITE_GOOGLE_WEB_CLIENT_ID).
- `src/ui/exportPanel.ts` – Export panel. Import lives in the New sprite panel.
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
- Autosave stores the sprite as a structured-clone object in IndexedDB (fast
  and safe when the app is backgrounded). The `.aseprite` file is generated
  when a sprite leaves the device. Benchmarks: a 64 px, 3-layer, 8-frame
  sprite encodes in ~30 ms; a 256 px, 3-layer, 32-frame noise worst case in
  ~0.4 s (zlib level 1). Phase 4 should encode for Drive in a Web Worker.
- The update check reads `version.json` from `main`; it 404s quietly until the
  work is merged to `main`.
- APKs are debug-signed until the signing-key secrets are added (Kris is
  away from the laptop): each new APK needs an uninstall first, which wipes
  local sprites.
- Waiting on Kris: signing key secrets, Google Cloud project, GitHub token,
  rclone on the laptop (see docs/SETUP_CHECKLIST.md). Then: verify option C
  (GOOGLE_DRIVE_SETUP.md §8), real sync test, real publish test, Aseprite check.
- Ideas for later: encode .aseprite for sync in a Web Worker; Drive changes
  API for even less data; tags; more brush sizes.
