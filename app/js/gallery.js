// The "Maps" screen: thumbnails, new/open/rename/delete, back up and restore.
import { store, newId } from './store.js';
import { el, btn, icon, escapeHtml, confirmDialog, promptDialog, toast, infoDialog } from './ui.js';
import { shareFile } from './exporter.js';
import { normalizeDoc } from './editor.js';

export class Gallery {
  constructor(root, { onOpen, onNew }) {
    this.root = root;
    this.onOpen = onOpen;
    this.onNew = onNew;
    this.urls = [];
    const header = el('header', { class: 'topbar' });
    header.append(
      el('h1', {}, 'My maps'),
      el('div', { class: 'spacer' }),
      btn('lock', 'Parent', { class: 'btn wide', 'data-act': 'parent', onclick: () => this.parentLock() }),
      btn('download', 'Back up', { class: 'btn wide', 'data-act': 'backup', onclick: () => this.backup() }),
      btn('upload', 'Restore', { class: 'btn wide', 'data-act': 'restore', onclick: () => this.fileInput.click() }),
    );
    this.fileInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    this.fileInput.addEventListener('change', () => this.restore());
    this.grid = el('div', { class: 'grid' });
    root.append(header, this.grid, this.fileInput);
  }

  async render() {
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    const token = (this.renderToken = (this.renderToken || 0) + 1);
    const maps = await store.listMaps();
    if (token !== this.renderToken) return; // a newer render is in flight
    this.grid.innerHTML = '';
    this.grid.append(el('button', { type: 'button', class: 'card new', 'data-act': 'new', onclick: () => this.onNew() },
      `${icon('plus')}<span>New map</span>`));
    for (const m of maps) {
      const card = el('div', { class: 'card', 'data-map': m.id });
      let thumb = '<div class="thumb empty"></div>';
      if (typeof m.thumb === 'string' && m.thumb.startsWith('data:image/')) {
        thumb = `<img class="thumb" src="${m.thumb}" alt="">`;
      }
      const open = el('button', { type: 'button', class: 'open', 'aria-label': `Open ${m.name}`, onclick: () => this.onOpen(m.id) },
        `${thumb}<span class="name">${escapeHtml(m.name)}</span><span class="date">${new Date(m.updatedAt).toLocaleDateString()}</span>`);
      const actions = el('div', { class: 'actions' });
      actions.append(
        btn('edit', 'Rename', { 'data-act': 'rename', onclick: () => this.rename(m) }),
        btn('copy', 'Copy', { 'data-act': 'copy', onclick: () => this.copy(m) }),
        btn('send', 'Send', { 'data-act': 'send', onclick: () => this.send(m) }),
        btn('trash', 'Delete', { 'data-act': 'delete', onclick: () => this.remove(m) }),
      );
      card.append(open, actions);
      this.grid.append(card);
    }
  }

  async rename(m) {
    const name = await promptDialog({ title: 'Name this map', value: m.name, ok: 'Save' });
    if (!name) return;
    const doc = await store.getMap(m.id);
    doc.name = name;
    doc.updatedAt = Date.now();
    await store.putMap(doc);
    this.render();
  }

  async copy(m) {
    const doc = await store.getMap(m.id);
    if (!doc) return;
    const now = Date.now();
    const copy = { ...doc, id: newId('m'), name: `${doc.name} copy`.slice(0, 40), createdAt: now, updatedAt: now, items: JSON.parse(JSON.stringify(doc.items)) };
    await store.putMap(copy);
    await this.render();
    toast(`Made “${copy.name}”.`);
  }

  /** Send one map to another device (AirDrop, Messages, Files…). They open it with Restore. */
  async send(m) {
    const doc = await store.getMap(m.id);
    if (!doc) return;
    const { thumb, ...rest } = doc;
    const blob = new Blob([JSON.stringify({ app: 'map-doodle', version: 2, exportedAt: new Date().toISOString(), maps: [rest] })], { type: 'application/json' });
    const filename = `${doc.name.replace(/[^\w\- ]+/g, '').trim() || 'map'}.mapdoodle.json`;
    if (await shareFile(blob, filename, doc.name)) return;
    const url = URL.createObjectURL(blob);
    const extra = el('div', { class: 'preview' });
    extra.append(el('a', { href: url, download: filename, class: 'big primary', 'data-act': 'send-link' }, 'Save map file'));
    await infoDialog({ title: `Send “${doc.name}”`, message: 'Save the file, send it to the other iPad, then tap Restore there and pick the file.', extra, ok: 'Done' });
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /** Parent lock: when a PIN is set, deleting a map needs it. */
  async parentLock() {
    const pin = await store.getMeta('parentPin');
    if (!pin) {
      const a = await promptDialog({ title: 'Set a parent PIN', message: 'Choose 4 digits. Deleting a map will need this PIN.', ok: 'Lock', numeric: true, secret: true, maxLength: 4 });
      if (!a) return;
      if (!/^\d{4}$/.test(a)) { toast('The PIN must be 4 digits.'); return; }
      const again = await promptDialog({ title: 'Type the PIN again', ok: 'Lock', numeric: true, secret: true, maxLength: 4 });
      if (again !== a) { toast('The PINs didn’t match. Nothing was locked.'); return; }
      await store.setMeta('parentPin', a);
      toast('Locked. Deleting maps now needs the PIN.');
      return;
    }
    const b = await promptDialog({ title: 'Remove the parent lock?', message: 'Enter the PIN to unlock.', ok: 'Unlock', numeric: true, secret: true, maxLength: 4 });
    if (!b) return;
    if (b !== pin) { toast('That PIN isn’t right.'); return; }
    await store.setMeta('parentPin', null);
    toast('Unlocked.');
  }

  async checkPin() {
    const pin = await store.getMeta('parentPin');
    if (!pin) return true;
    const b = await promptDialog({ title: 'Parent PIN needed', message: 'Ask a grown-up to enter the PIN.', ok: 'OK', numeric: true, secret: true, maxLength: 4 });
    if (b === pin) return true;
    if (b) toast('That PIN isn’t right.');
    return false;
  }

  async remove(m) {
    if (!(await this.checkPin())) return;
    const yes = await confirmDialog({ title: `Delete “${m.name}”?`, message: 'This can’t be undone.', yes: 'Delete it', no: 'Keep it' });
    if (!yes) return;
    await store.deleteMap(m.id);
    if ((await store.getMeta('lastMapId')) === m.id) await store.setMeta('lastMapId', null);
    this.render();
  }

  async backup() {
    const maps = await store.listMaps();
    if (!maps.length) { toast('No maps to back up yet.'); return; }
    const data = {
      app: 'map-doodle',
      version: 2,
      exportedAt: new Date().toISOString(),
      maps: maps.map(({ thumb, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const filename = `map-doodle-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (await shareFile(blob, filename, 'Map Doodle backup')) return;
    const url = URL.createObjectURL(blob);
    const extra = el('div', { class: 'preview' });
    extra.append(el('a', { href: url, download: filename, class: 'big primary', 'data-act': 'backup-link' }, 'Save backup file'));
    await infoDialog({ title: 'Back up your maps', message: 'Tap the button and keep the file somewhere safe (for example in Files or iCloud Drive). Use Restore to bring maps back.', extra, ok: 'Done' });
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async restore() {
    const file = this.fileInput.files && this.fileInput.files[0];
    this.fileInput.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { data = null; }
    if (!data || data.app !== 'map-doodle' || !Array.isArray(data.maps)) {
      await infoDialog({ title: 'That file isn’t a Map Doodle backup', message: 'Pick a backup file (map-doodle-backup…) or a sent map (….mapdoodle.json).' });
      return;
    }
    const existing = new Set((await store.listMaps()).map((m) => m.id));
    let count = 0;
    for (const m of data.maps) {
      if (!validMap(m)) continue;
      // Only known fields, each checked: files can come from anywhere.
      const doc = normalizeDoc({
        id: m.id, name: m.name.slice(0, 60), createdAt: Number.isFinite(m.createdAt) ? m.createdAt : Date.now(), updatedAt: Date.now(),
        view: { lat: m.view.lat, lng: m.view.lng, zoom: m.view.zoom }, base: m.base, overlays: m.overlays, history: m.history,
        items: m.items.filter(validItem), thumb: null,
      });
      if (existing.has(doc.id)) { doc.id = newId('m'); doc.name = `${doc.name} (restored)`; }
      await store.putMap(doc);
      count++;
    }
    await this.render();
    toast(count ? `Restored ${count} map${count === 1 ? '' : 's'}.` : 'No maps found in that file.');
  }
}

const isLL = (a) => Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]);
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Files can come from anywhere (Send/AirDrop), so only well-formed items get in, and strings that reach
// the page are constrained.
function validItem(i) {
  if (!i || typeof i.id !== 'string' || i.id.length > 80) return false;
  if (i.t === 'sticker') {
    if (typeof i.emoji !== 'string' || i.emoji.length > 16 || /[<>&"']/.test(i.emoji) || !Number.isFinite(i.size) || !isLL(i.at)) return false;
    i.size = clamp(i.size, 10, 120);
    return true;
  }
  if (i.t === 'text') {
    if (typeof i.text !== 'string' || !isColor(i.color) || !Number.isFinite(i.size) || !isLL(i.at)) return false;
    i.text = i.text.slice(0, 40);
    i.size = clamp(i.size, 10, 60);
    return true;
  }
  if (i.t !== 'stroke' || !isColor(i.color) || !Number.isFinite(i.width) || !Array.isArray(i.pts) || !i.pts.length || !i.pts.every(isLL)) return false;
  i.width = clamp(i.width, 1, 40);
  if (i.src !== undefined && i.src !== 'osrm') delete i.src;
  if (i.pr && !(Array.isArray(i.pr) && i.pr.length === i.pts.length && i.pr.every(Number.isFinite))) delete i.pr;
  return true;
}

function validMap(m) {
  return m && typeof m.id === 'string' && typeof m.name === 'string' && Array.isArray(m.items)
    && m.view && Number.isFinite(m.view.lat) && Number.isFinite(m.view.lng) && Number.isFinite(m.view.zoom);
}
