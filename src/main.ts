import './styles.css';
import { App as CapApp } from '@capacitor/app';
import { renderHome } from './ui/home';
import { openEditor, EditorScreen } from './ui/editorScreen';
import { closeTopPanel, h, toast } from './ui/dom';
import { markSvg } from './brand/mark';
import { loadProject, requestPersistence } from './app/storage';
import { saveSettings } from './app/settings';
import { checkForUpdate } from './app/update';
import { isNative } from './app/platform';
import { startPublishQueue, onQueueMessage, processQueue } from './app/publishQueue';

const root = document.getElementById('app')!;
let editor: EditorScreen | null = null;
let updateVersion: string | null = null;

async function goHome() {
  if (editor) { const e = editor; editor = null; await e.destroy(); }
  await renderHome(root, openProject, updateVersion);
}

async function openProject(id: string) {
  const rec = await loadProject(id);
  if (!rec) { toast('Could not open that sprite'); return goHome(); }
  saveSettings({ lastProjectId: id });
  if (editor) await editor.destroy();
  editor = openEditor(root, rec.meta, rec.sprite, goHome, openProject);
}

function splash(): Promise<void> {
  const el = h('div', { class: 'splash', html: `${markSvg(96)}<h1>Kralnu Pixel Labs</h1><small>Kralnu Games · built with Claude</small>` });
  document.body.appendChild(el);
  return new Promise((res) => setTimeout(() => { el.classList.add('fade'); setTimeout(() => { el.remove(); res(); }, 250); }, 900));
}

async function boot() {
  requestPersistence();
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  await Promise.all([splash(), renderHome(root, openProject, null)]);

  checkForUpdate().then((v) => { if (v) { updateVersion = v; if (!editor) renderHome(root, openProject, v); } });
  onQueueMessage((m) => toast(m, 3500));
  startPublishQueue();

  if (isNative()) {
    CapApp.addListener('backButton', () => {
      if (closeTopPanel()) return;
      if (editor?.handleBack()) return;
      if (editor) { goHome(); return; }
      CapApp.exitApp();
    });
    CapApp.addListener('resume', () => {
      processQueue();
      checkForUpdate().then((v) => { if (v && v !== updateVersion) { updateVersion = v; if (!editor) renderHome(root, openProject, v); } });
    });
  }
}

boot();
