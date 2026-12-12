// The drawing screen: toolbars, gestures -> drawing ops, autosave.
import { PALETTE, WIDTHS, STICKERS, STICKER_SIZE, AUTOSAVE_MS, VIEW_SAVE_MS, LAYERS } from './config.js';
import { GestureController } from './gestures.js';
import { History } from './history.js';
import { MapView } from './mapview.js';
import { DrawingLayer } from './drawing.js';
import { store, newId, AutoSaver } from './store.js';
import { exportPng, makeThumb, shareFile } from './exporter.js';
import { searchPlaces } from './search.js';
import { btn, el, icon, confirmDialog, promptDialog, infoDialog, toast, escapeHtml } from './ui.js';

const L = window.L;
const DRAW_TOOLS = ['pen', 'eraser', 'sticker'];

export class Editor {
  constructor(root, { onExit }) {
    this.root = root;
    this.onExit = onExit;
    this.doc = null;
    this.history = null;
    this.tool = 'hand';
    this.lastDrawTool = 'pen';
    this.color = PALETTE[2].value;
    this.width = WIDTHS[1];
    this.sticker = STICKERS[1];
    this.stroke = null; // in-progress stroke {pts:[{ll,px}], tool, ...}
    this.erasing = null; // Set of ids hidden during an eraser drag

    this.buildDom();
    this.mv = new MapView(this.mapEl);
    this.drawing = new DrawingLayer(this.mv);
    this.saver = new AutoSaver(() => this.doc);
    this.gestures = new GestureController(this.gestureHandlers(), () => this.tool);
    this.wirePointers();
    this.mv.map.on('moveend', () => this.onViewChanged());
    new ResizeObserver(() => this.mv.map.invalidateSize({ pan: false })).observe(this.mapEl);
    window.addEventListener('online', () => this.updateOffline());
    window.addEventListener('offline', () => this.updateOffline());
    window.addEventListener('md-save-failed', () => toast('Saving isn’t working right now. Don’t close the app yet. A grown-up can try "Back up" on the Maps screen.', 8000));
  }

  // ---- DOM -------------------------------------------------------------
  buildDom() {
    const r = this.root;
    r.innerHTML = '';
    const top = el('header', { class: 'topbar' });
    this.mapsBtn = btn('grid', 'Maps', { class: 'btn wide', 'data-act': 'maps', onclick: () => this.exit() });
    this.titleBtn = el('button', { type: 'button', class: 'title', 'data-act': 'rename', onclick: () => this.rename() });
    const spacer = el('div', { class: 'spacer' });
    this.undoBtn = btn('undo', 'Undo', { 'data-act': 'undo', onclick: () => this.undo() });
    this.redoBtn = btn('redo', 'Redo', { 'data-act': 'redo', onclick: () => this.redo() });
    this.clearBtn = btn('trash', 'Clear', { 'data-act': 'clear', onclick: () => this.clear() });
    const sep = el('div', { class: 'sep' });
    this.findBtn = btn('search', 'Find', { 'data-act': 'find', onclick: () => this.openFind() });
    this.meBtn = btn('locate', 'Me', { 'data-act': 'locate', onclick: () => this.locate() });
    this.layerBtn = btn('layers', 'Satellite', { 'data-act': 'layer', onclick: () => this.toggleBase() });
    this.shareBtn = btn('share', 'Share', { 'data-act': 'share', onclick: () => this.share() });
    top.append(this.mapsBtn, this.titleBtn, spacer, this.undoBtn, this.redoBtn, this.clearBtn, sep, this.findBtn, this.meBtn, this.layerBtn, this.shareBtn);

    const rail = el('nav', { class: 'rail', 'aria-label': 'Drawing tools' });
    const tools = el('div', { class: 'group tools' });
    this.toolBtns = {
      hand: btn('move', 'Move', { 'data-tool': 'hand' }),
      pen: btn('pen', 'Pen', { 'data-tool': 'pen' }),
      eraser: btn('eraser', 'Eraser', { 'data-tool': 'eraser' }),
      sticker: btn('stamp', 'Stamp', { 'data-tool': 'sticker' }),
    };
    for (const [t, b] of Object.entries(this.toolBtns)) {
      b.addEventListener('click', () => { if (t === 'sticker') { if (this.tool !== 'sticker') { this.setTool('sticker'); this.stampPop.hidden = false; } else this.toggleStamps(); } else this.setTool(t); });
      tools.append(b);
    }
    this.stampIcon = el('span', { class: 'stamp-current' });
    this.toolBtns.sticker.querySelector('.ic').replaceWith(this.stampIcon);

    const colors = el('div', { class: 'group colors' });
    this.colorBtns = PALETTE.map((c) => {
      const b = el('button', { type: 'button', class: 'swatch', 'aria-label': c.name, 'data-color': c.value, onclick: () => { this.color = c.value; this.setTool('pen'); this.savePrefs(); } },
        `<span style="background:${c.value}"></span>`);
      colors.append(b);
      return b;
    });
    const widths = el('div', { class: 'group widths' });
    const names = ['Thin', 'Medium', 'Thick'];
    this.widthBtns = WIDTHS.map((w, i) => {
      const b = el('button', { type: 'button', class: 'btn width', 'aria-label': names[i], 'data-width': String(w), onclick: () => { this.width = w; this.setTool('pen'); } },
        `<span class="dot" style="width:${w + 4}px;height:${w + 4}px"></span><span class="lbl">${names[i]}</span>`);
      widths.append(b);
      return b;
    });
    rail.append(tools, el('div', { class: 'sep' }), widths, el('div', { class: 'sep sep-colors' }), colors);

    const mapWrap = el('div', { class: 'map-wrap' });
    this.mapEl = el('div', { class: 'map', id: 'map' });
    const zoom = el('div', { class: 'zoom' });
    zoom.append(
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Zoom in', 'data-act': 'zoom-in', onclick: () => this.mv.zoomBy(1) }, icon('plus')),
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Zoom out', 'data-act': 'zoom-out', onclick: () => this.mv.zoomBy(-1) }, icon('minus')),
    );
    this.banner = el('div', { class: 'banner', hidden: true }, 'No internet — map pictures will come back when you are online. Your drawing is safe.');
    this.hint = el('div', { class: 'hint', hidden: true });
    this.hint.append(el('span', {}, 'Tip: two fingers move and zoom the map.'),
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Dismiss tip', 'data-act': 'hint-close', onclick: () => { this.hint.hidden = true; store.setMeta('hintSeen', true); } }, icon('close')));
    this.stampPop = el('div', { class: 'popover stamps', hidden: true });
    for (const s of STICKERS) {
      this.stampPop.append(el('button', { type: 'button', class: 'stamp', 'aria-label': `Stamp ${s}`, 'data-stamp': s, onclick: () => { this.sticker = s; this.stampPop.hidden = true; this.setTool('sticker'); this.savePrefs(); } }, s));
    }
    this.findPanel = this.buildFind();
    mapWrap.append(this.mapEl, zoom, this.banner, this.hint, this.stampPop, this.findPanel);

    r.append(top, rail, mapWrap);
  }

  buildFind() {
    const panel = el('div', { class: 'popover find', hidden: true });
    const form = el('form', { class: 'find-form' });
    this.findInput = el('input', { type: 'search', placeholder: 'Search for a place', enterkeyhint: 'search', autocomplete: 'off', 'aria-label': 'Search for a place' });
    form.append(this.findInput,
      el('button', { type: 'submit', class: 'big primary', 'data-act': 'find-go' }, 'Search'),
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Close search', 'data-act': 'find-close', onclick: () => { panel.hidden = true; } }, icon('close')));
    this.findResults = el('div', { class: 'results' });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = this.findInput.value;
      if (!q.trim()) return;
      this.findInput.blur();
      this.findResults.innerHTML = '<p class="muted">Searching…</p>';
      try {
        const results = await searchPlaces(q);
        this.findResults.innerHTML = '';
        if (!results.length) { this.findResults.innerHTML = '<p class="muted">Nothing found. Try another name.</p>'; return; }
        for (const res of results) {
          this.findResults.append(el('button', { type: 'button', class: 'result', onclick: () => {
            panel.hidden = true;
            if (res.bbox) this.mv.fitBounds(res.bbox); else this.mv.flyTo(res.lat, res.lng, 15);
          } }, escapeHtml(res.name)));
        }
      } catch {
        this.findResults.innerHTML = '<p class="muted">Search isn’t working right now. Check the internet and try again.</p>';
      }
    });
    panel.append(form, this.findResults);
    return panel;
  }

  // ---- Open / close ------------------------------------------------------
  async open(doc, { isNew = false } = {}) {
    this.closePopovers();
    this.doc = doc;
    this.history = new History(doc.items);
    this.drawing.clearAll();
    this.mv.setBase(doc.base || 'street');
    this.mv.map.invalidateSize({ pan: false });
    this.mv.setView(doc.view);
    this.drawing.sync(doc.items);
    const prefs = (await store.getMeta('prefs')) || {};
    if (prefs.color) this.color = prefs.color;
    if (prefs.width) this.width = prefs.width;
    if (prefs.sticker) this.sticker = prefs.sticker;
    this.setTool(isNew ? 'hand' : (prefs.tool || 'hand'), { save: false });
    this.renderTitle();
    this.renderHistory();
    this.updateOffline();
    if (!(await store.getMeta('hintSeen'))) this.hint.hidden = false;
    store.setMeta('lastMapId', doc.id);
  }

  async exit() {
    if (this.exiting) return;
    this.exiting = true;
    try {
      this.gestures.reset();
      await this.finishSession();
      this.onExit();
    } finally { this.exiting = false; }
  }

  /** Flush the document and refresh its thumbnail. */
  async finishSession() {
    if (!this.doc) return;
    this.doc.view = this.mv.getView();
    this.saver.pending = true;
    await this.saver.flush();
    try {
      this.doc.thumb = await makeThumb(this.mv, this.doc.items);
      this.saver.pending = true;
      await this.saver.flush();
    } catch (err) { console.warn('thumbnail failed', err); }
  }

  // ---- Tools ---------------------------------------------------------------
  setTool(tool, { save = true } = {}) {
    this.gestures.reset();
    this.tool = tool;
    if (DRAW_TOOLS.includes(tool)) this.lastDrawTool = tool;
    this.stampPop.hidden = true;
    this.renderTools();
    if (save) this.savePrefs();
  }

  savePrefs() {
    store.setMeta('prefs', { tool: this.tool, color: this.color, width: this.width, sticker: this.sticker });
  }

  toggleStamps() {
    this.findPanel.hidden = true;
    this.stampPop.hidden = !this.stampPop.hidden;
  }

  renderTools() {
    for (const [t, b] of Object.entries(this.toolBtns)) b.classList.toggle('active', t === this.tool);
    this.toolBtns.pen.style.color = this.color === '#ffffff' ? '' : this.color;
    this.stampIcon.textContent = this.sticker;
    for (const b of this.colorBtns) b.classList.toggle('active', b.dataset.color === this.color);
    for (const b of this.widthBtns) {
      b.classList.toggle('active', +b.dataset.width === this.width);
      b.querySelector('.dot').style.background = this.color === '#ffffff' ? '#999' : this.color;
    }
    this.mapEl.dataset.tool = this.tool;
  }

  renderTitle() {
    this.titleBtn.innerHTML = `<span class="name">${escapeHtml(this.doc.name)}</span>${icon('edit')}`;
    this.titleBtn.setAttribute('aria-label', `Rename map ${this.doc.name}`);
    const other = this.doc.base === 'satellite' ? 'street' : 'satellite';
    this.layerBtn.querySelector('.lbl').textContent = LAYERS[other].label;
    this.layerBtn.setAttribute('aria-label', `Show ${LAYERS[other].label} map`);
  }

  renderHistory() {
    this.undoBtn.disabled = !this.history.canUndo();
    this.redoBtn.disabled = !this.history.canRedo();
    this.clearBtn.disabled = this.doc.items.length === 0;
  }

  closePopovers() {
    this.stampPop.hidden = true;
    this.findPanel.hidden = true;
  }

  // ---- Pointer plumbing ---------------------------------------------------
  wirePointers() {
    const m = this.mapEl;
    const norm = (kind, e) => {
      const p = this.mv.toContainer(e.clientX, e.clientY);
      return { kind, id: e.pointerId, pointerType: e.pointerType || 'mouse', isPrimary: e.isPrimary, x: p.x, y: p.y, t: e.timeStamp || performance.now() };
    };
    m.addEventListener('pointerdown', (e) => {
      if (e.target.closest && e.target.closest('.leaflet-control')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.closePopovers();
      try { m.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      e.preventDefault();
      this.gestures.handle(norm('down', e));
    });
    m.addEventListener('pointermove', (e) => {
      const d = this.gestures.drawing;
      if (d && d.id === e.pointerId && e.getCoalescedEvents) {
        const list = e.getCoalescedEvents();
        if (list.length > 1) { for (const ce of list) this.gestures.handle(norm('move', ce)); return; }
      }
      this.gestures.handle(norm('move', e));
    });
    m.addEventListener('pointerup', (e) => this.gestures.handle(norm('up', e)));
    m.addEventListener('pointercancel', (e) => this.gestures.handle(norm('cancel', e)));
    // Safari page-level pinch/double-tap.
    m.addEventListener('gesturestart', (e) => e.preventDefault());
    m.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  gestureHandlers() {
    return {
      drawStart: ({ x, y, pointerType }) => {
        const tool = this.tool === 'hand' ? this.lastDrawTool : this.tool; // pencil draws in Move
        this.mv.halt(); // a flyTo in progress would smear the stroke
        const ll = this.mv.map.containerPointToLatLng([x, y]);
        this.stroke = { tool, z: this.mv.map.getZoom(), pts: [ll], color: this.color, width: this.width, last: { x, y } };
        if (tool === 'pen') {
          this.drawing.beginLive(ll, this.color, this.width);
        } else if (tool === 'eraser') {
          this.erasing = new Set();
          this.drawing.beginErase(this.doc.items);
          this.eraseAt(x, y);
        }
      },
      drawMove: ({ x, y }) => {
        const s = this.stroke;
        if (!s) return;
        if (s.tool === 'pen') {
          const ll = this.mv.map.containerPointToLatLng([x, y]);
          s.pts.push(ll);
          this.drawing.extendLive(ll);
        } else if (s.tool === 'eraser') {
          // Sweep from the last sample so a fast swipe can't skip over a thin line.
          const dx = x - s.last.x, dy = y - s.last.y;
          const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 10));
          for (let i = 1; i <= n; i++) this.eraseAt(s.last.x + (dx * i) / n, s.last.y + (dy * i) / n);
        }
        s.last = { x, y };
      },
      drawEnd: ({ x, y, tap }) => {
        const s = this.stroke;
        this.stroke = null;
        if (!s) return;
        if (s.tool === 'pen') {
          this.drawing.cancelLive();
          if (tap) s.pts = [s.pts[0]]; // a jittery tap is a dot, not a zero-length line
          this.commit({ type: 'add', items: [this.makeStroke(s)] });
        } else if (s.tool === 'eraser') {
          const ids = [...this.erasing];
          this.erasing = null;
          this.drawing.endErase();
          const op = this.history.removeOp(ids);
          if (op) this.commit(op);
        } else if (s.tool === 'sticker') {
          const ll = this.mv.map.containerPointToLatLng([x, y]);
          this.commit({ type: 'add', items: [{ id: newId('s'), t: 'sticker', emoji: this.sticker, size: STICKER_SIZE, at: round(ll) }] });
        }
      },
      drawDiscard: () => {
        const s = this.stroke;
        this.stroke = null;
        if (!s) return;
        if (s.tool === 'pen') this.drawing.cancelLive();
        if (s.tool === 'eraser' && this.erasing) {
          this.drawing.setHidden([...this.erasing], false);
          this.drawing.restack(this.doc.items);
          this.drawing.endErase();
          this.erasing = null;
        }
      },
      transformStart: (pts) => { this.closePopovers(); this.mv.transformStart(pts); },
      transformMove: (pts) => this.mv.transformMove(pts),
      transformEnd: (opts) => this.mv.transformEnd(opts),
    };
  }

  makeStroke(s) {
    const map = this.mv.map;
    let pts = s.pts.map((ll) => { const p = map.project(ll, s.z); p.ll = ll; return p; });
    if (pts.length > 2) pts = L.LineUtil.simplify(pts, 1);
    return { id: newId('k'), t: 'stroke', color: s.color, width: s.width, z: Math.round(s.z * 100) / 100, pts: pts.map((p) => round(p.ll)) };
  }

  eraseAt(x, y) {
    const visible = this.doc.items.filter((i) => !this.erasing.has(i.id));
    const hits = this.drawing.hitTest(visible, { x, y });
    if (!hits.length) return;
    for (const id of hits) this.erasing.add(id);
    this.drawing.setHidden(hits, true);
  }

  // ---- Ops -------------------------------------------------------------
  commit(op) {
    this.history.do(op);
    this.afterChange();
  }
  undo() { if (this.history.undo()) this.afterChange(); }
  redo() { if (this.history.redo()) this.afterChange(); }
  afterChange() {
    this.drawing.sync(this.doc.items);
    this.renderHistory();
    this.saver.schedule(AUTOSAVE_MS);
  }

  async clear() {
    if (!this.doc.items.length) return;
    const yes = await confirmDialog({ title: 'Clear the whole drawing?', message: 'You can still press Undo afterwards.', yes: 'Clear it', no: 'Keep my drawing' });
    if (!yes) return;
    const op = this.history.clearOp();
    if (op) this.commit(op);
  }

  async rename() {
    const name = await promptDialog({ title: 'Name this map', value: this.doc.name, ok: 'Save' });
    if (!name) return;
    this.doc.name = name;
    this.renderTitle();
    this.saver.schedule(AUTOSAVE_MS);
  }

  toggleBase() {
    this.doc.base = this.doc.base === 'satellite' ? 'street' : 'satellite';
    this.mv.setBase(this.doc.base);
    this.renderTitle();
    this.saver.schedule(AUTOSAVE_MS);
  }

  onViewChanged() {
    if (!this.doc) return;
    this.doc.view = this.mv.getView();
    this.saver.schedule(VIEW_SAVE_MS);
  }

  openFind() {
    this.stampPop.hidden = true;
    this.findPanel.hidden = !this.findPanel.hidden;
    if (!this.findPanel.hidden) setTimeout(() => this.findInput.focus(), 50);
  }

  locate() {
    if (!navigator.geolocation) { toast('This iPad can’t share its location.'); return; }
    toast('Finding you…', 11000);
    navigator.geolocation.getCurrentPosition(
      (pos) => { toast('Here you are!', 1500); this.mv.flyTo(pos.coords.latitude, pos.coords.longitude, 16); },
      (err) => toast(err.code === 1 ? 'Location is turned off for this app. A grown-up can allow it in Settings.' : 'Couldn’t find where you are right now.', 4000),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  async share() {
    this.gestures.reset();
    let result;
    try {
      result = await exportPng(this.mv, this.doc.items);
    } catch (err) {
      console.error(err);
      toast('Couldn’t make a picture. Try again.');
      return;
    }
    const filename = `${this.doc.name.replace(/[^\w\- ]+/g, '').trim() || 'map'}.png`;
    if (result.fallback) toast('The map picture couldn’t be included, so this is just your drawing.', 4000);
    else if (result.partial) toast('Some map squares hadn’t loaded yet, so they’re grey in the picture.', 4000);
    if (await shareFile(result.blob, filename, this.doc.name)) return;
    // Fallback: show the picture to press-and-hold (iOS) or download (desktop).
    const url = URL.createObjectURL(result.blob);
    const extra = el('div', { class: 'preview' });
    extra.append(el('img', { src: url, alt: 'Your map picture' }), el('a', { href: url, download: filename, class: 'big', 'data-act': 'download' }, 'Download picture'));
    await infoDialog({ title: 'Your picture', message: 'Press and hold the picture to save it.', extra, ok: 'Done' });
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  updateOffline() {
    this.banner.hidden = navigator.onLine !== false;
  }

  // ---- Lifecycle hooks from main.js -------------------------------------
  flushNow() {
    if (!this.doc) return Promise.resolve();
    this.gestures.reset(); // commits a real stroke in progress; clears pointers whose 'up' we'll never see
    this.doc.view = this.mv.getView();
    this.saver.pending = true;
    return this.saver.flush();
  }
}

function round(ll) {
  return [Math.round(ll.lat * 1e7) / 1e7, Math.round(ll.lng * 1e7) / 1e7];
}

export function newMapDoc(name, view) {
  const now = Date.now();
  return { id: newId('m'), name, createdAt: now, updatedAt: now, view: { ...view }, base: 'street', items: [], thumb: null };
}
