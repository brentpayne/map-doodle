// Boot and routing between the Maps gallery and the editor.
import { DEFAULT_VIEW } from './config.js';
import { store } from './store.js';
import { Editor, newMapDoc } from './editor.js';
import { Gallery } from './gallery.js';
import { promptDialog } from './ui.js';

const params = new URLSearchParams(location.search);
const editorRoot = document.getElementById('editor');
const galleryRoot = document.getElementById('gallery');

const editor = new Editor(editorRoot, { onExit: () => showGallery() });
const gallery = new Gallery(galleryRoot, { onOpen: (id) => openMap(id), onNew: () => createMap() });

async function showGallery() {
  await store.setMeta('lastMapId', null);
  editor.doc = null;
  editorRoot.hidden = true;
  galleryRoot.hidden = false;
  await gallery.render();
}

async function openMap(id, opts) {
  const doc = await store.getMap(id);
  if (!doc) return showGallery();
  galleryRoot.hidden = true;
  editorRoot.hidden = false;
  await editor.open(doc, opts);
}

async function createMap({ ask = true } = {}) {
  let name = 'My first map';
  if (ask) {
    // Open the dialog inside the tap (no await first) so iOS shows the keyboard.
    name = await promptDialog({ title: 'Name your new map', value: 'My new map', ok: 'Start drawing' });
    if (!name) return;
  }
  const maps = await store.listMaps();
  const view = maps.length ? maps[0].view : DEFAULT_VIEW;
  const doc = newMapDoc(name, view);
  await store.putMap(doc);
  await openMap(doc.id, { isNew: true });
}

async function boot() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const last = await store.getMeta('lastMapId');
  if (last && (await store.getMap(last))) {
    await openMap(last);
  } else if ((await store.listMaps()).length) {
    await showGallery();
  } else {
    await createMap({ ask: false });
  }
  document.body.classList.add('ready');
}

// Save on the way out (iOS may kill a backgrounded app without warning).
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') editor.flushNow(); });
window.addEventListener('pagehide', () => editor.flushNow());
window.addEventListener('blur', () => editor.gestures.reset());
// Block Safari's page pinch/double-tap zoom everywhere.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

if ('serviceWorker' in navigator && !params.has('nosw')) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
}

if (params.has('test')) {
  window.__md = {
    editor,
    gallery,
    store,
    get items() { return editor.doc ? editor.doc.items : null; },
    get tool() { return editor.tool; },
    get view() { return editor.mv.getView(); },
    get history() { return editor.history ? { undo: editor.history.undoStack.length, redo: editor.history.redoStack.length } : null; },
    map: editor.mv.map,
  };
}

boot().catch((err) => {
  console.error(err);
  document.body.innerHTML = '<p style="padding:2rem;font:18px system-ui">Something went wrong starting Map Doodle. Close it and open it again.</p>';
});
