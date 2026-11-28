// Small persistent settings in localStorage (always wrapped in try/catch).

export interface Settings {
  uiSounds: boolean;
  sfxVolume: number; // 0-1
  showGrid: boolean;
  pixelPerfect: boolean;
  leftHanded: boolean;
  lastProjectId: string | null;
  seenHelp: boolean;
  onion: { enabled: boolean; prev: number; next: number; opacity: number; tint: boolean };
  timelineOpen: boolean;
  exportScale: number;
  sheetLayout: 'row' | 'grid';
  stylusMode: boolean;
  cursorMode: boolean;
  stylusOffered: boolean;
}

const KEY = 'kpl.settings.v1';

const DEFAULTS: Settings = {
  uiSounds: true,
  sfxVolume: 0.4,
  showGrid: true,
  pixelPerfect: true,
  leftHanded: false,
  lastProjectId: null,
  seenHelp: false,
  onion: { enabled: false, prev: 1, next: 1, opacity: 0.35, tint: true },
  timelineOpen: true,
  exportScale: 1,
  sheetLayout: 'row',
  stylusMode: false,
  cursorMode: false,
  stylusOffered: false,
};

let cache: Settings | null = null;

export function settings(): Settings {
  if (cache) return cache;
  let stored: Partial<Settings> = {};
  try { stored = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
  cache = { ...DEFAULTS, ...stored };
  return cache;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  cache = { ...settings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* storage full or blocked */ }
  return cache;
}

export function resetSettings() {
  cache = { ...DEFAULTS };
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function localGet<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}

export function localSet(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}
