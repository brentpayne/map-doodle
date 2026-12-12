// The drawing screen: toolbars, gestures -> drawing ops, autosave, measuring, walk recording.
import {
  PALETTE, WIDTHS, STAMP_SETS, STICKER_SIZE, AUTOSAVE_MS, VIEW_SAVE_MS, LAYERS, OVERLAYS, SHAPES, TEXT_SIZES,
  TRAIL_MIN_STEP_M, TRAIL_MAX_ACCURACY_M, AREA_CATEGORIES, HISTORY_DEFAULT_YEAR, HISTORY_ATTRIBUTION, ROUTE_ATTRIBUTION,
} from './config.js';
import { GestureController } from './gestures.js';
import { History } from './history.js';
import { MapView } from './mapview.js';
import { DrawingLayer } from './drawing.js';
import { InkLine } from './ink.js';
import { store, newId, AutoSaver } from './store.js';
import { exportPng, makeThumb, shareFile } from './exporter.js';
import { searchPlaces } from './search.js';
import { LayerPanel } from './layerpanel.js';
import { HistoryBorders, nearestYear, formatYear } from './borders.js';
import { Directions, resultButton, placeOf } from './directions.js';
import { AreaSearch } from './areasearch.js';
import { btn, el, icon, confirmDialog, promptDialog, infoDialog, toast, escapeHtml, formatDistance } from './ui.js';

const L = window.L;
const DRAW_TOOLS = ['pen', 'hl', 'eraser', 'sticker', 'text', 'shape', 'measure'];
const INK_TOOLS = ['pen', 'hl', 'shape', 'text']; // tools that use colour and width
const MEASURE_STYLE = { color: '#ff6d00', width: 5, dash: true };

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
    this.sticker = STAMP_SETS[0].stamps[0];
    this.stampSet = 0;
    this.shape = 'arrow';
    this.units = /^en-(US|LR)|^my\b/i.test(navigator.language || '') ? 'imperial' : 'metric';
    this.stroke = null; // in-progress stroke
    this.erasing = null; // Set of ids hidden during an eraser drag
    this.measureLayer = null;
    this.trail = null; // walk recording state
    this.lastPlace = null; // last place picked in Find (Directions starts there)
    this.tapCand = null; // a possible one-finger tap in Move

    this.buildDom();
    this.mv = new MapView(this.mapEl);
    this.borders = new HistoryBorders(this.mv, { onLoading: (on, year, err) => this.onHistoryLoading(on, year, err) });
    this.mv.history = this.borders; // for the picture export
    this.area = new AreaSearch(this);
    this.chips.append(this.area.chip, this.area.oneChip);
    this.mv.onBaseFailed = (key) => {
      toast(`The ${LAYERS[key].label} map isn’t loading right now, so here’s the Street map.`, 4000);
      this.setBase('street');
    };
    this.drawing = new DrawingLayer(this.mv);
    this.saver = new AutoSaver(() => this.doc);
    this.gestures = new GestureController(this.gestureHandlers(), () => this.tool);
    this.wirePointers();
    this.mv.map.on('moveend', () => { this.onViewChanged(); if (this.trail && this.trail.dirty) this.refreshTrailLayer(); });
    new ResizeObserver(() => this.mv.map.invalidateSize({ pan: false })).observe(this.mapEl);
    window.addEventListener('online', () => this.updateOffline());
    window.addEventListener('offline', () => this.updateOffline());
    window.addEventListener('md-save-failed', () => toast('Saving isn’t working right now. Don’t close the app yet. A grown-up can try "Back up" on the Maps screen.', 8000));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.trail) this.keepAwake(); });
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
    this.routeBtn = btn('route', 'Route', { 'data-act': 'route', onclick: () => this.openDirections() });
    this.walkBtn = btn('walk', 'Walk', { 'data-act': 'walk', onclick: () => this.toggleWalk() });
    this.layerBtn = btn('layers', 'Layers', { 'data-act': 'layers', onclick: () => this.openLayers() });
    this.shareBtn = btn('share', 'Share', { 'data-act': 'share', onclick: () => this.share() });
    top.append(this.mapsBtn, this.titleBtn, spacer, this.undoBtn, this.redoBtn, this.clearBtn, sep, this.findBtn, this.routeBtn, this.meBtn, this.walkBtn, this.layerBtn, this.shareBtn);

    const rail = el('nav', { class: 'rail', 'aria-label': 'Drawing tools' });
    const tools = el('div', { class: 'group tools' });
    this.toolBtns = {
      hand: btn('move', 'Move', { 'data-tool': 'hand' }),
      pen: btn('pen', 'Pen', { 'data-tool': 'pen' }),
      hl: btn('highlighter', 'Marker', { 'data-tool': 'hl' }),
      eraser: btn('eraser', 'Eraser', { 'data-tool': 'eraser' }),
      sticker: btn('stamp', 'Stamp', { 'data-tool': 'sticker' }),
      text: btn('text', 'Text', { 'data-tool': 'text' }),
      shape: btn('arrow', 'Shape', { 'data-tool': 'shape' }),
      measure: btn('ruler', 'Measure', { 'data-tool': 'measure' }),
    };
    for (const [t, b] of Object.entries(this.toolBtns)) {
      b.addEventListener('click', () => this.onToolButton(t));
      tools.append(b);
    }
    this.stampIcon = el('span', { class: 'stamp-current' });
    this.toolBtns.sticker.querySelector('.ic').replaceWith(this.stampIcon);

    const colors = el('div', { class: 'group colors' });
    this.colorBtns = PALETTE.map((c) => {
      const b = el('button', { type: 'button', class: 'swatch', 'aria-label': c.name, 'data-color': c.value, onclick: () => { this.color = c.value; this.setTool(INK_TOOLS.includes(this.tool) ? this.tool : 'pen'); } },
        `<span style="background:${c.value}"></span>`);
      colors.append(b);
      return b;
    });
    const widths = el('div', { class: 'group widths' });
    const names = ['Thin', 'Medium', 'Thick'];
    this.widthBtns = WIDTHS.map((w, i) => {
      const b = el('button', { type: 'button', class: 'btn width', 'aria-label': names[i], 'data-width': String(w), onclick: () => { this.width = w; this.setTool(INK_TOOLS.includes(this.tool) ? this.tool : 'pen'); } },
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

    // Status chips (measure result, walk recording)
    this.chips = el('div', { class: 'chips' });
    this.measureChip = el('div', { class: 'chip', hidden: true, 'data-chip': 'measure' });
    this.measureText = el('button', { type: 'button', class: 'chip-main', 'data-act': 'units', 'aria-label': 'Change units', onclick: () => this.toggleUnits() });
    this.measureChip.append(el('span', { class: 'chip-ic' }, icon('ruler')), this.measureText,
      el('button', { type: 'button', class: 'btn icon-only flat', 'aria-label': 'Close measurement', 'data-act': 'measure-close', onclick: () => this.clearMeasure() }, icon('close')));
    this.walkChip = el('div', { class: 'chip rec', hidden: true, 'data-chip': 'walk' });
    this.walkText = el('span', { class: 'chip-main' });
    this.walkChip.append(el('span', { class: 'rec-dot' }), this.walkText,
      el('button', { type: 'button', class: 'big danger', 'data-act': 'walk-stop', onclick: () => this.toggleWalk() }, 'Stop'));
    this.chips.append(this.measureChip, this.walkChip);

    this.stampPop = this.buildStamps();
    this.shapePop = el('div', { class: 'popover shapes', hidden: true });
    for (const s of SHAPES) {
      this.shapePop.append(el('button', { type: 'button', class: 'btn', 'data-shape': s.id, 'aria-label': s.label, onclick: () => { this.shape = s.id; this.shapePop.hidden = true; this.setTool('shape'); } },
        `${icon(s.id)}<span class="lbl">${s.label}</span>`));
    }
    this.findPanel = this.buildFind();
    this.layerPanel = new LayerPanel({
      setBase: (key) => this.setBase(key),
      setOverlay: (key, on) => this.setOverlay(key, on),
      setHistory: (on) => this.setHistory(on),
      setYear: (year, opts) => this.setHistoryYear(year, opts),
    });
    this.directions = new Directions(this);
    this.chips.append(this.directions.chip, this.directions.pickChip);
    mapWrap.append(this.mapEl, zoom, this.chips, this.banner, this.hint, this.stampPop, this.shapePop, this.findPanel, this.layerPanel.panel, this.directions.panel);

    r.append(top, rail, mapWrap);
  }

  buildStamps() {
    const pop = el('div', { class: 'popover stamps', hidden: true });
    const tabs = el('div', { class: 'stamp-tabs' });
    const grid = el('div', { class: 'stamp-grid' });
    const show = (i) => {
      this.stampSet = i;
      for (const [j, t] of [...tabs.children].entries()) t.classList.toggle('active', j === i);
      grid.innerHTML = '';
      for (const s of STAMP_SETS[i].stamps) {
        grid.append(el('button', { type: 'button', class: 'stamp', 'aria-label': `Stamp ${s}`, 'data-stamp': s, onclick: () => { this.sticker = s; pop.hidden = true; this.setTool('sticker'); } }, s));
      }
    };
    STAMP_SETS.forEach((set, i) => {
      tabs.append(el('button', { type: 'button', class: 'btn tab', 'data-set': set.name, 'aria-label': set.name, onclick: () => show(i) },
        `<span class="tab-ic">${set.icon}</span><span class="lbl">${set.name}</span>`));
    });
    pop.append(tabs, grid);
    this.showStampSet = show;
    show(0);
    return pop;
  }

  buildFind() {
    const panel = el('div', { class: 'popover find', hidden: true });
    const form = el('form', { class: 'find-form' });
    this.findInput = el('input', { type: 'search', placeholder: 'A city, country or place…', enterkeyhint: 'search', autocomplete: 'off', 'aria-label': 'Search for a city, country or place' });
    form.append(this.findInput,
      el('button', { type: 'submit', class: 'big primary', 'data-act': 'find-go' }, 'Search'),
      el('button', { type: 'button', class: 'big', 'data-act': 'find-here', onclick: () => this.findHere({ q: this.findInput.value.trim() }) }, 'On this map'),
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Close search', 'data-act': 'find-close', onclick: () => { panel.hidden = true; } }, icon('close')));
    // Quick picks: things to find on the part of the map on screen.
    const cats = el('div', { class: 'area-cats' });
    cats.append(el('h3', {}, 'Find on this map'));
    const grid = el('div', { class: 'cat-grid' });
    for (const c of AREA_CATEGORIES) {
      grid.append(el('button', { type: 'button', class: 'btn cat', 'data-cat': c.q, 'aria-label': `${c.label} on this map`, onclick: () => this.findHere(c) },
        `<span class="opt-ic">${c.emoji}</span><span class="lbl">${escapeHtml(c.label)}</span>`));
    }
    cats.append(grid);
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
          this.findResults.append(resultButton(res, () => {
            panel.hidden = true;
            this.lastPlace = placeOf(res);
            this.goToPlace(res);
          }));
        }
      } catch {
        this.findResults.innerHTML = '<p class="muted">Search isn’t working right now. Check the internet and try again.</p>';
      }
    });
    panel.append(form, cats, this.findResults);
    return panel;
  }

  /** Search the part of the map on screen ("restaurants", "churches"…) and show pins. */
  async findHere(query) {
    if (!query.q) { this.findResults.innerHTML = '<p class="muted">Type what to look for (like “bakery” or “castle”), or tap one of the pictures.</p>'; return; }
    this.findInput.blur();
    const say = (t) => { this.findResults.innerHTML = t ? `<p class="muted">${escapeHtml(t)}</p>` : ''; };
    const results = await this.area.run(query, say);
    if (results && results.length && !this.findPanel.hidden) this.findPanel.hidden = true;
  }

  /** Fly to a search result; countries and big regions fit on screen whole. */
  goToPlace(res) {
    if (res.bbox) {
      const [[s, w], [n, e]] = res.bbox;
      // Countries with far-flung islands (France, USA…) have huge boxes: fall back to their centre.
      if (e - w > 120 || n - s > 80) { this.mv.flyTo(res.lat, res.lng, res.kind === 'Country' ? 4 : 6); return; }
      this.mv.fitBounds(res.bbox);
    } else this.mv.flyTo(res.lat, res.lng, 15);
  }

  // ---- Open / close ------------------------------------------------------
  async open(doc, { isNew = false } = {}) {
    this.closePopovers();
    this.clearMeasure();
    this.directions.reset();
    this.area.clear();
    normalizeDoc(doc);
    this.autoTerrain = false;
    this.doc = doc;
    this.history = new History(doc.items);
    this.drawing.clearAll();
    this.applyLayers();
    this.mv.map.invalidateSize({ pan: false });
    this.mv.setView(doc.view);
    this.drawing.sync(doc.items);
    this.updateRouteAttribution();
    const prefs = (await store.getMeta('prefs')) || {};
    if (prefs.color) this.color = prefs.color;
    if (prefs.width) this.width = prefs.width;
    if (prefs.sticker) this.sticker = prefs.sticker;
    if (prefs.shape) this.shape = prefs.shape;
    if (prefs.units) this.units = prefs.units;
    if (Number.isInteger(prefs.stampSet) && STAMP_SETS[prefs.stampSet]) this.showStampSet(prefs.stampSet);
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
      if (this.trail) this.stopWalk();
      this.clearMeasure();
      this.directions.reset();
      this.area.clear();
      await this.finishSession();
      this.onExit();
    } finally { this.exiting = false; }
  }

  /** Flush the document and refresh its thumbnail. */
  async finishSession() {
    if (!this.doc) return;
    this.mv.halt();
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
  onToolButton(t) {
    const popFor = { sticker: this.stampPop, shape: this.shapePop }[t];
    if (popFor) {
      if (this.tool !== t) { this.setTool(t); popFor.hidden = false; } else { this.findPanel.hidden = true; popFor.hidden = !popFor.hidden; }
      return;
    }
    this.setTool(t);
  }

  setTool(tool, { save = true } = {}) {
    this.gestures.reset();
    if (tool !== 'measure') this.clearMeasure();
    this.tool = tool;
    if (DRAW_TOOLS.includes(tool)) this.lastDrawTool = tool;
    this.stampPop.hidden = true;
    this.shapePop.hidden = true;
    this.renderTools();
    if (save) this.savePrefs();
  }

  savePrefs() {
    store.setMeta('prefs', { tool: this.tool, color: this.color, width: this.width, sticker: this.sticker, shape: this.shape, units: this.units, stampSet: this.stampSet });
  }

  renderTools() {
    for (const [t, b] of Object.entries(this.toolBtns)) b.classList.toggle('active', t === this.tool);
    const tint = this.color === '#ffffff' ? '' : this.color;
    this.toolBtns.pen.style.color = tint;
    this.toolBtns.hl.style.color = tint;
    this.stampIcon.textContent = this.sticker;
    this.toolBtns.shape.querySelector('.ic').outerHTML = icon(this.shape);
    for (const b of this.colorBtns) b.classList.toggle('active', b.dataset.color === this.color);
    for (const b of this.widthBtns) {
      b.classList.toggle('active', +b.dataset.width === this.width);
      b.querySelector('.dot').style.background = this.color === '#ffffff' ? '#999' : this.color;
    }
    for (const b of this.shapePop.children) b.classList.toggle('active', b.dataset.shape === this.shape);
    this.mapEl.dataset.tool = this.tool;
  }

  renderTitle() {
    this.titleBtn.innerHTML = `<span class="name">${escapeHtml(this.doc.name)}</span>${icon('edit')}`;
    this.titleBtn.setAttribute('aria-label', `Rename map ${this.doc.name}`);
  }

  renderHistory() {
    this.undoBtn.disabled = !this.history.canUndo();
    this.redoBtn.disabled = !this.history.canRedo();
    this.clearBtn.disabled = this.doc.items.length === 0;
  }

  closePopovers() {
    this.stampPop.hidden = true;
    this.shapePop.hidden = true;
    this.findPanel.hidden = true;
    this.layerPanel.close();
    this.directions.close();
  }

  // ---- Pointer plumbing ---------------------------------------------------
  wirePointers() {
    const m = this.mapEl;
    const norm = (kind, e) => {
      const p = this.mv.toContainer(e.clientX, e.clientY);
      return { kind, id: e.pointerId, pointerType: e.pointerType || 'mouse', isPrimary: e.isPrimary, pressure: e.pressure, x: p.x, y: p.y, t: e.timeStamp || performance.now() };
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
      drawStart: ({ x, y, pointerType, pressure }) => {
        if (this.directions.arming) { this.stroke = { tool: 'pick', start: { x, y } }; return; } // Pencil choosing a point
        const tool = this.tool === 'hand' ? this.lastDrawTool : this.tool; // pencil draws in Move
        this.mv.halt(); // a flyTo in progress would smear the stroke
        const map = this.mv.map;
        const ll = map.containerPointToLatLng([x, y]);
        const s = { tool, z: map.getZoom(), pts: [ll], color: this.color, width: this.width, start: { x, y }, last: { x, y } };
        this.stroke = s;
        if (tool === 'pen' || tool === 'hl') {
          if (pointerType === 'pen' && pressure > 0 && tool === 'pen') s.pr = [pressure];
          s.ink = { color: s.color, width: s.width, hl: tool === 'hl' || undefined, pr: s.pr };
          this.drawing.beginLive([ll], s.ink);
        } else if (tool === 'shape') {
          s.shape = this.shape;
          s.ink = { color: s.color, width: s.width, arrow: s.shape === 'arrow' || undefined };
          this.drawing.beginLive([ll], s.ink);
        } else if (tool === 'measure') {
          this.clearMeasure();
          s.meters = 0;
          this.drawing.beginLive([ll], { ...MEASURE_STYLE });
          this.showMeasure(0);
        } else if (tool === 'eraser') {
          this.erasing = new Set();
          this.drawing.beginErase(this.doc.items);
          this.eraseAt(x, y);
        }
      },
      drawMove: ({ x, y, pressure }) => {
        const s = this.stroke;
        if (!s) return;
        const map = this.mv.map;
        if (s.tool === 'pen' || s.tool === 'hl') {
          const ll = map.containerPointToLatLng([x, y]);
          s.pts.push(ll);
          if (s.pr) s.pr.push(pressure > 0 ? pressure : s.pr[s.pr.length - 1]);
          this.drawing.extendLive(ll);
        } else if (s.tool === 'shape') {
          this.drawing.setLive(this.shapeLatLngs(s.shape, s.start, { x, y }));
        } else if (s.tool === 'measure') {
          const ll = map.containerPointToLatLng([x, y]);
          s.meters += map.distance(s.pts[s.pts.length - 1], ll);
          s.pts.push(ll);
          this.drawing.extendLive(ll);
          this.showMeasure(s.meters);
        } else if (s.tool === 'eraser') {
          // Sweep from the last sample so a fast swipe can't skip over a thin line.
          const dx = x - s.last.x, dy = y - s.last.y;
          const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 10));
          for (let i = 1; i <= n; i++) this.eraseAt(s.last.x + (dx * i) / n, s.last.y + (dy * i) / n);
        }
        s.last = { x, y };
      },
      drawEnd: ({ x, y, tap, interrupted }) => {
        const s = this.stroke;
        this.stroke = null;
        if (!s) return;
        if (interrupted && (s.tool === 'text' || s.tool === 'sticker' || s.tool === 'pick')) return; // it became a pinch, not a tap
        if (s.tool === 'pick') {
          if (Math.hypot(x - s.start.x, y - s.start.y) < 12) this.directions.onMapTap({ x, y });
          return;
        }
        const map = this.mv.map;
        if (s.tool === 'pen' || s.tool === 'hl') {
          this.drawing.cancelLive();
          if (tap) { s.pts = [s.pts[0]]; if (s.pr) s.pr = [s.pr[0]]; } // a jittery tap is a dot
          this.commit({ type: 'add', items: [this.makeStroke(s)] });
        } else if (s.tool === 'shape') {
          this.drawing.cancelLive();
          if (Math.hypot(x - s.start.x, y - s.start.y) < 8) { toast('Drag to draw a shape.', 1500); return; }
          s.pts = this.shapeLatLngs(s.shape, s.start, { x, y });
          this.commit({ type: 'add', items: [this.makeStroke(s, { arrow: s.shape === 'arrow', simplify: false })] });
        } else if (s.tool === 'measure') {
          if (tap || s.pts.length < 2) { this.clearMeasure(); this.drawing.cancelLive(); toast('Drag along a path to measure it.', 1800); return; }
          // Keep the measured line on screen (not saved) until the next measurement or tool change.
          this.measureLayer = this.drawing.live;
          this.drawing.live = null;
          this.showMeasure(s.meters);
        } else if (s.tool === 'eraser') {
          const ids = [...this.erasing];
          this.erasing = null;
          this.drawing.endErase();
          const op = this.history.removeOp(ids);
          if (op) this.commit(op);
        } else if (s.tool === 'sticker') {
          const ll = map.containerPointToLatLng([x, y]);
          this.commit({ type: 'add', items: [{ id: newId('s'), t: 'sticker', emoji: this.sticker, size: STICKER_SIZE, at: round(ll) }] });
        } else if (s.tool === 'text') {
          this.addText(map.containerPointToLatLng([x, y]), s.color, s.width);
        }
      },
      drawDiscard: () => {
        const s = this.stroke;
        this.stroke = null;
        if (!s) return;
        if (['pen', 'hl', 'shape'].includes(s.tool)) this.drawing.cancelLive();
        if (s.tool === 'measure') { this.drawing.cancelLive(); this.clearMeasure(); }
        if (s.tool === 'eraser' && this.erasing) {
          this.drawing.setHidden([...this.erasing], false);
          this.drawing.restack(this.doc.items);
          this.drawing.endErase();
          this.erasing = null;
        }
      },
      transformStart: (pts) => {
        this.closePopovers();
        // One finger going down in Move might be a tap (pick a place for directions, name a country) —
        // unless it is stopping a moving map.
        const map = this.mv.map;
        const moving = map._animatingZoom || (map._panAnim && map._panAnim._inProgress) || !!map._flyToFrame;
        this.tapCand = !this.mv.gesture && !moving && pts.length === 1
          ? { x: pts[0].x, y: pts[0].y, t: performance.now(), ll: map.containerPointToLatLng([pts[0].x, pts[0].y]) } : null;
        this.mv.transformStart(pts);
      },
      transformMove: (pts) => {
        const c = this.tapCand;
        if (c && (pts.length !== 1 || Math.hypot(pts[0].x - c.x, pts[0].y - c.y) > 12)) this.tapCand = null;
        this.mv.transformMove(pts);
      },
      transformEnd: (opts = {}) => {
        const c = this.tapCand;
        if (opts.restart || opts.cancelled) this.tapCand = null;
        this.mv.transformEnd(opts);
        if (!opts.restart && !opts.cancelled && c) {
          this.tapCand = null;
          if (performance.now() - c.t < 600) this.onMapTap(c);
        }
      },
    };
  }

  /** Shape outline as lat/lngs, built in screen space so circles look round. */
  shapeLatLngs(shape, a, b) {
    const map = this.mv.map;
    const ll = (p) => map.containerPointToLatLng([p.x, p.y]);
    if (shape === 'box') {
      return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a].map(ll);
    }
    if (shape === 'circle') {
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      const out = [];
      for (let i = 0; i <= 48; i++) {
        const t = (i / 48) * Math.PI * 2;
        out.push(ll({ x: a.x + r * Math.cos(t), y: a.y + r * Math.sin(t) }));
      }
      return out;
    }
    return [ll(a), ll(b)];
  }

  makeStroke(s, { arrow = false, simplify = true, dash = false } = {}) {
    const map = this.mv.map;
    let pts = s.pts.map((ll, i) => { const p = map.project(ll, s.z); p.ll = ll; if (s.pr) p.pr = s.pr[i]; return p; });
    if (simplify && pts.length > 2) pts = L.LineUtil.simplify(pts, s.pr ? 0.5 : 1);
    const item = { id: newId('k'), t: 'stroke', color: s.color, width: s.width, z: Math.round(s.z * 100) / 100, pts: pts.map((p) => round(p.ll)) };
    if (s.tool === 'hl') item.hl = true;
    if (arrow) item.arrow = true;
    if (dash) item.dash = true;
    if (s.pr) item.pr = pts.map((p) => Math.round((p.pr ?? 0.5) * 100) / 100);
    return item;
  }

  eraseAt(x, y) {
    const visible = this.doc.items.filter((i) => !this.erasing.has(i.id));
    const hits = this.drawing.hitTest(visible, { x, y });
    if (!hits.length) return;
    for (const id of hits) this.erasing.add(id);
    this.drawing.setHidden(hits, true);
  }

  async addText(ll, color, width) {
    const text = await promptDialog({ title: 'Write a label', value: '', ok: 'Add', maxLength: 40 });
    if (!text || !this.doc) return;
    this.commit({ type: 'add', items: [{ id: newId('t'), t: 'text', text, color, size: TEXT_SIZES[width] || 24, at: round(ll) }] });
  }

  // ---- Measure ---------------------------------------------------------------
  showMeasure(meters) {
    this.measureMeters = meters;
    this.measureText.textContent = formatDistance(meters, this.units);
    this.measureChip.hidden = false;
  }
  toggleUnits() {
    this.units = this.units === 'imperial' ? 'metric' : 'imperial';
    if (this.measureMeters !== undefined) this.measureText.textContent = formatDistance(this.measureMeters, this.units);
    if (this.trail) this.renderWalk();
    this.directions.renderChip();
    this.savePrefs();
  }
  clearMeasure() {
    if (this.measureLayer) { this.mv.map.removeLayer(this.measureLayer); this.measureLayer = null; }
    this.measureChip.hidden = true;
    this.measureMeters = undefined;
  }

  // ---- Walk (GPS trail) recording -------------------------------------------
  toggleWalk() {
    if (this.trail) { this.stopWalk(); return; }
    if (!navigator.geolocation) { toast('This iPad can’t share its location.'); return; }
    const map = this.mv.map;
    const ink = { color: this.color === '#ffffff' ? PALETTE[7].value : this.color, width: 8, dash: true };
    this.trail = { pts: [], meters: 0, ink, layer: new InkLine([], ink, { renderer: this.mv.renderer, halo: this.doc.base === 'satellite' }).addTo(map), first: true };
    this.walkBtn.classList.add('active');
    this.walkChip.hidden = false;
    this.renderWalk('Finding you…');
    this.keepAwake();
    this.trail.watch = navigator.geolocation.watchPosition(
      (pos) => this.onWalkFix(pos),
      (err) => {
        if (err.code === 1) { toast('Location is turned off for this app. A grown-up can allow it in Settings.', 5000); this.stopWalk(); }
        else if (this.trail && !this.trail.pts.length) this.renderWalk('Still looking for GPS… try going outside.');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
    toast('Recording your walk. Keep Map Doodle open on the screen while you walk.', 5000);
  }

  onWalkFix(pos) {
    const t = this.trail;
    if (!t) return;
    const { latitude, longitude, accuracy } = pos.coords;
    if (accuracy > TRAIL_MAX_ACCURACY_M) { this.renderWalk('Waiting for a better GPS signal…'); return; }
    const ll = L.latLng(latitude, longitude);
    const now = Date.now();
    // A long gap (app was in the background) starts a new piece instead of a straight jump across it.
    if (t.lastFix && now - t.lastFix > 60000 && t.pts.length) this.saveWalkPiece();
    t.lastFix = now;
    const last = t.pts[t.pts.length - 1];
    if (last) {
      const d = this.mv.map.distance(last, ll);
      if (d < TRAIL_MIN_STEP_M) return;
      t.meters += d;
    }
    t.pts.push(ll);
    this.refreshTrailLayer();
    if (t.first) { t.first = false; this.mv.flyTo(latitude, longitude, Math.max(this.mv.map.getZoom(), 17)); }
    this.renderWalk();
  }

  /** Update the live trail, but not mid-gesture/animation (the canvas is in an older frame then). */
  refreshTrailLayer() {
    const t = this.trail;
    if (!t) return;
    const map = this.mv.map;
    if (this.mv.gesture || map._animatingZoom || (map._panAnim && map._panAnim._inProgress)) { t.dirty = true; return; }
    t.dirty = false;
    t.layer.setLatLngs(t.pts);
  }

  /** Commit the trail so far as its own stroke and keep recording (protects against iOS ending the app). */
  saveWalkPiece() {
    const t = this.trail;
    if (!t || !this.doc) return;
    if (t.pts.length >= 2) {
      const s = { tool: 'pen', z: this.mv.map.getZoom(), pts: t.pts, color: t.ink.color, width: t.ink.width };
      this.commit({ type: 'add', items: [this.makeStroke(s, { dash: true, simplify: false })] }); // GPS points are already >= 5 m apart
      t.saved = (t.saved || 0) + 1;
    }
    t.pts = [];
    t.layer.setLatLngs([]);
  }

  renderWalk(status) {
    if (!this.trail) return;
    this.walkText.textContent = status || `Recording walk · ${formatDistance(this.trail.meters, this.units)}`;
  }

  stopWalk() {
    const t = this.trail;
    if (!t) return;
    this.trail = null;
    navigator.geolocation.clearWatch(t.watch);
    this.walkBtn.classList.remove('active');
    this.walkChip.hidden = true;
    if (this.wakeLock) { this.wakeLock.release().catch(() => {}); this.wakeLock = null; }
    this.trail = t; // saveWalkPiece works on this.trail
    this.saveWalkPiece();
    this.trail = null;
    this.mv.map.removeLayer(t.layer);
    if (t.saved) toast(`Walk saved: ${formatDistance(t.meters, this.units)}.`, 3000);
    else toast('The walk was too short to draw.', 2500);
  }

  async keepAwake() {
    try {
      if (navigator.wakeLock && !this.wakeLock) {
        const lock = await navigator.wakeLock.request('screen');
        if (!this.trail) { lock.release().catch(() => {}); return; } // walk stopped while we waited
        this.wakeLock = lock;
        lock.addEventListener('release', () => { if (this.wakeLock === lock) this.wakeLock = null; });
      }
    } catch { /* not supported or not allowed */ }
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
    this.updateRouteAttribution();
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

  // ---- Layers -----------------------------------------------------------------
  openLayers() {
    const open = this.layerPanel.isOpen;
    this.closePopovers();
    if (!open) { this.layerPanel.render(this.doc); this.layerPanel.toggle(); }
  }

  /** Show the document's base map, overlays and history layer. */
  applyLayers() {
    const d = this.doc;
    this.mv.setBase(d.base);
    // Modern names rest while the historical map is on (they'd clash).
    this.mv.setOverlays({ roads: d.overlays.roads, places: d.overlays.places && !d.history.on });
    const halo = d.base === 'satellite';
    this.drawing.setHalo(halo, d.items);
    if (this.trail) this.trail.layer.setHalo(halo);
    if (this.measureLayer) this.measureLayer.setHalo(halo);
    const attr = this.mv.map.attributionControl;
    if (d.history.on) {
      if (!this.histAttr) { attr.addAttribution(HISTORY_ATTRIBUTION); this.histAttr = true; }
      const b = this.borders;
      if (!b.on || (b.year !== d.history.year && b.loadingYear !== d.history.year)) b.show(d.history.year);
    } else {
      if (this.histAttr) { attr.removeAttribution(HISTORY_ATTRIBUTION); this.histAttr = false; }
      if (this.borders.on) this.borders.hide();
    }
    if (this.layerPanel.isOpen) this.layerPanel.render(d);
  }

  layersChanged() {
    this.applyLayers();
    this.saver.schedule(AUTOSAVE_MS);
  }

  setBase(key) {
    if (typeof key !== 'string' || !Object.hasOwn(LAYERS, key) || !this.doc) return;
    this.doc.base = key;
    this.layersChanged();
  }

  setOverlay(key, on) {
    if (typeof key !== 'string' || !Object.hasOwn(OVERLAYS, key) || !this.doc) return;
    this.doc.overlays[key] = !!on;
    this.layersChanged();
  }

  setHistory(on) {
    if (!this.doc) return;
    this.doc.history.on = !!on;
    // The street map is busy with today's borders and names; plain terrain suits history better.
    if (on && this.doc.base === 'street') { this.doc.base = 'terrain'; this.autoTerrain = true; }
    else if (!on && this.autoTerrain && this.doc.base === 'terrain') { this.doc.base = 'street'; this.autoTerrain = false; }
    if (on) toast(`Countries in ${formatYear(this.doc.history.year)}. Use the arrows to travel in time.`, 3000);
    this.layersChanged();
  }

  setHistoryYear(year, { now }) {
    if (!this.doc) return;
    this.doc.history.year = nearestYear(year);
    this.saver.schedule(AUTOSAVE_MS);
    this.layerPanel.renderYear(this.doc.history.year);
    clearTimeout(this.yearTimer);
    const load = () => { if (this.doc && this.doc.history.on) this.borders.setYear(this.doc.history.year); };
    if (now) load(); else this.yearTimer = setTimeout(load, 350); // tapping the arrows quickly skips the years in between
  }

  onHistoryLoading(on, year, err) {
    this.layerPanel.setLoading(on);
    if (err) {
      toast('Couldn’t load that year’s map. Check the internet and try again.', 3500);
      // Show the year that is actually on screen.
      if (this.doc && this.borders.year !== null) {
        this.doc.history.year = this.borders.year;
        this.layerPanel.renderYear(this.borders.year);
        this.saver.schedule(AUTOSAVE_MS);
      }
    }
  }

  /** Routing credit while a road/walk route is previewed or drawn (FOSSGIS / OSRM policy). */
  updateRouteAttribution() {
    const want = this.directions.showsOsrm || !!(this.doc && this.doc.items.some((i) => i.src === 'osrm'));
    this.mv.routeCredit = want;
    if (want === !!this.routeAttr) return;
    this.routeAttr = want;
    const a = this.mv.map.attributionControl;
    if (want) a.addAttribution(ROUTE_ATTRIBUTION); else a.removeAttribution(ROUTE_ATTRIBUTION);
  }

  /** A quick one-finger tap in Move. */
  onMapTap(p) {
    if (this.directions.onMapTap(p)) return;
    if (this.area.onMapTap(p)) return;
    if (this.doc && this.doc.history.on && this.borders.features.length) {
      const name = this.borders.identify(p.ll || this.mv.map.containerPointToLatLng([p.x, p.y]));
      if (name) toast(`${name} · ${formatYear(this.borders.year)}`, 2500);
    }
  }

  openDirections() {
    const open = this.directions.isOpen;
    this.closePopovers();
    if (!open) this.directions.open();
  }

  onViewChanged() {
    if (!this.doc) return;
    this.doc.view = this.mv.getView();
    this.saver.schedule(VIEW_SAVE_MS);
  }

  openFind() {
    const open = !this.findPanel.hidden;
    this.closePopovers();
    this.findPanel.hidden = open;
    if (!this.findPanel.hidden) this.findInput.focus();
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
    this.mv.halt(); // capture a settled view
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
    this.gestures.reset();
    if (this.trail) this.saveWalkPiece(); // keep the walk so far even if iOS ends the app // commits a real stroke in progress; clears pointers whose 'up' we'll never see
    this.doc.view = this.mv.getView();
    this.saver.pending = true;
    return this.saver.flush();
  }
}

function round(ll) {
  return [Math.round(ll.lat * 1e7) / 1e7, Math.round(ll.lng * 1e7) / 1e7];
}

export { formatDistance };

export function newMapDoc(name, view) {
  const now = Date.now();
  return normalizeDoc({ id: newId('m'), name, createdAt: now, updatedAt: now, view: { ...view }, base: 'street', items: [], thumb: null });
}

/** Fill in layer settings for maps made before v1.2 (and repair odd values). */
export function normalizeDoc(doc) {
  if (typeof doc.base !== 'string' || !Object.hasOwn(LAYERS, doc.base)) doc.base = 'street';
  const o = doc.overlays && typeof doc.overlays === 'object' ? doc.overlays : {};
  doc.overlays = { roads: o.roads === true, places: o.places === true };
  const h = doc.history && typeof doc.history === 'object' ? doc.history : {};
  doc.history = { on: h.on === true, year: nearestYear(Number.isFinite(h.year) ? h.year : HISTORY_DEFAULT_YEAR) };
  return doc;
}
