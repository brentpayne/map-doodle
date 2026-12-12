// Directions panel: From / To (typed, "Me", or tapped on the map), Car / Walk / Sail / Fly, a preview line with a
// summary chip, and "Add to map" which turns the route into ordinary drawing items (one undo step).
import { MODES, ROUTE_MAX_POINTS } from './config.js';
import { roadRoute, seaRoute, flyRoute, splitAntimeridian, simplifyLine, formatDuration, wrapLng, RouteError } from './routing.js';
import { searchPlaces } from './search.js';
import { InkLine } from './ink.js';
import { newId } from './store.js';
import { el, icon, escapeHtml, toast, formatDistance } from './ui.js';

const L = window.L;
const START_EMOJI = '📍';
const END_EMOJI = '🚩';
const LABEL = { from: 'start', to: 'finish' };

export class Directions {
  constructor(ed) {
    this.ed = ed;
    this.mode = 'car';
    this.ends = { from: null, to: null }; // { lat, lng, label }
    this.route = null; // { mode, latlngs, meters, seconds, ... }
    this.preview = [];
    this.ctrl = null;
    this.gen = 0; // bumped by every Go and reset; stale answers are dropped
    this.arming = null;
    this.build();
  }

  get map() { return this.ed.mv.map; }

  build() {
    const p = el('div', { class: 'popover directions', hidden: true, 'data-panel': 'directions' });
    const row = (which, tag) => {
      const input = el('input', { type: 'text', placeholder: which === 'from' ? 'Where from? (a town, a place…)' : 'Where to?', autocomplete: 'off', enterkeyhint: 'go', 'aria-label': `${tag} place`, 'data-field': which });
      input.addEventListener('input', () => { const e = this.ends[which]; if (e && input.value !== e.label) this.ends[which] = null; });
      const r = el('div', { class: 'dir-row' });
      r.append(el('span', { class: 'dir-tag' }, tag), input,
        el('button', { type: 'button', class: 'btn small', 'aria-label': `Use my location for ${tag}`, 'data-act': `${which}-me`, onclick: () => this.useMe(which) }, `${icon('locate')}<span class="lbl">Me</span>`),
        el('button', { type: 'button', class: 'btn small', 'aria-label': `Tap the map to choose ${tag}`, 'data-act': `${which}-pick`, onclick: () => this.arm(which) }, `${icon('pin')}<span class="lbl">Tap map</span>`));
      return { r, input };
    };
    const from = row('from', 'From'), to = row('to', 'To');
    this.inputs = { from: from.input, to: to.input };
    const form = el('form', { class: 'dir-form' });
    form.addEventListener('submit', (e) => { e.preventDefault(); this.go(); });
    const modes = el('div', { class: 'modes', role: 'group', 'aria-label': 'How to travel' });
    this.modeBtns = MODES.map((m) => {
      const b = el('button', { type: 'button', class: 'btn mode', 'data-mode': m.id, 'aria-label': m.label, onclick: () => { this.mode = m.id; this.renderModes(); } },
        `<span class="mode-ic">${m.emoji}</span><span class="lbl">${m.label}</span>`);
      modes.append(b);
      return b;
    });
    const actions = el('div', { class: 'dir-actions' });
    actions.append(
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Swap start and finish', 'data-act': 'swap', onclick: () => this.swap() }, icon('swap')),
      el('button', { type: 'submit', class: 'big primary', 'data-act': 'dir-go' }, 'Go'),
      el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Close directions', 'data-act': 'dir-close', onclick: () => this.close() }, icon('close')),
    );
    form.append(from.r, to.r, modes, actions);
    this.status = el('div', { class: 'results dir-status', 'aria-live': 'polite' });
    p.append(form, this.status);
    this.panel = p;

    // Summary chip shown with the preview line.
    this.chip = el('div', { class: 'chip route', hidden: true, 'data-chip': 'route' });
    this.chipText = el('span', { class: 'chip-main' });
    this.chip.append(this.chipText,
      el('button', { type: 'button', class: 'big primary', 'data-act': 'route-add', onclick: () => this.addToMap() }, 'Add to map'),
      el('button', { type: 'button', class: 'btn icon-only flat', 'aria-label': 'Remove route', 'data-act': 'route-clear', onclick: () => this.clearRoute() }, icon('close')));

    // "Tap the map" prompt.
    this.pickChip = el('div', { class: 'chip pick', hidden: true, 'data-chip': 'pick' });
    this.pickText = el('span', { class: 'chip-main' });
    this.pickChip.append(el('span', { class: 'chip-ic' }, icon('pin')), this.pickText,
      el('button', { type: 'button', class: 'big', 'data-act': 'pick-cancel', onclick: () => this.disarm(true) }, 'Cancel'));
    this.renderModes();
  }

  renderModes() {
    for (const b of this.modeBtns) b.classList.toggle('active', b.dataset.mode === this.mode);
  }

  get isOpen() { return !this.panel.hidden; }

  open() {
    this.disarm(false);
    // Start from the last place found with Find, if nothing is set yet.
    const last = this.ed.lastPlace;
    if (!this.ends.from && !this.inputs.from.value && last) this.setEnd('from', last);
    this.panel.hidden = false;
    this.status.innerHTML = '';
    const target = !this.inputs.from.value ? this.inputs.from : (!this.inputs.to.value ? this.inputs.to : null);
    if (target) target.focus();
  }

  close() {
    this.panel.hidden = true;
    for (const i of Object.values(this.inputs)) i.blur();
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  setEnd(which, place) {
    this.ends[which] = place;
    this.inputs[which].value = place.label;
  }

  swap() {
    const f = this.ends.from, t = this.ends.to, fv = this.inputs.from.value, tv = this.inputs.to.value;
    this.ends.from = t; this.ends.to = f;
    this.inputs.from.value = tv; this.inputs.to.value = fv;
  }

  useMe(which) {
    if (!navigator.geolocation) { this.say('This iPad can’t share its location.'); return; }
    this.say('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (pos) => { this.setEnd(which, { lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'My location' }); this.say(''); },
      (err) => this.say(err.code === 1 ? 'Location is turned off for this app. A grown-up can allow it in Settings.' : 'Couldn’t find where you are right now.'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  // ---- Tap the map to choose ------------------------------------------------
  arm(which) {
    this.arming = which;
    this.armPrevTool = this.ed.tool;
    this.ed.setTool('hand', { save: false });
    this.close();
    this.pickText.textContent = `Tap the map to choose the ${LABEL[which]}`;
    this.pickChip.hidden = false;
  }

  disarm(reopen) {
    if (!this.arming) return;
    this.arming = null;
    this.pickChip.hidden = true;
    if (this.armPrevTool && this.armPrevTool !== 'hand') this.ed.setTool(this.armPrevTool, { save: false });
    this.armPrevTool = null;
    if (reopen) { this.panel.hidden = false; this.status.innerHTML = ''; }
  }

  /** Called by the editor for a tap (finger in Move, or Pencil). Returns true if we used it. */
  onMapTap(p) {
    if (!this.arming) return false;
    const which = this.arming;
    const ll = p.ll || this.map.containerPointToLatLng([p.x, p.y]);
    this.disarm(true);
    this.setEnd(which, { lat: ll.lat, lng: wrapLng(ll.lng), label: 'Point on the map' });
    return true;
  }

  // ---- Routing -------------------------------------------------------------
  say(text) {
    this.status.innerHTML = text ? `<p class="muted">${escapeHtml(text)}</p>` : '';
  }

  /** Resolve a field to a place, asking "which one?" when a name matches several. Returns null if waiting. */
  async resolve(which) {
    const input = this.inputs[which];
    const e = this.ends[which];
    if (e && input.value === e.label) return e;
    const q = input.value.trim();
    if (!q) { this.say(which === 'from' ? 'Where are you starting from?' : 'Where are you going?'); input.focus(); return null; }
    this.say(`Looking for “${q}”…`);
    let results;
    try { results = await searchPlaces(q); } catch { this.say('Search isn’t working right now. Check the internet and try again.'); return null; }
    if (!results.length) { this.say(`Couldn’t find “${q}”. Try another name.`); return null; }
    if (results.length === 1) { this.setEnd(which, placeOf(results[0])); return this.ends[which]; }
    this.status.innerHTML = '';
    this.status.append(el('p', { class: 'muted' }, `Which “${escapeHtml(q)}” for the ${LABEL[which]}?`));
    for (const r of results) {
      this.status.append(resultButton(r, () => { this.setEnd(which, placeOf(r)); this.go(); }));
    }
    return null;
  }

  async go() {
    for (const i of Object.values(this.inputs)) i.blur();
    const gen = ++this.gen;
    if (this.ctrl) { this.ctrl.abort(); this.ctrl = null; }
    const a = await this.resolve('from');
    if (!a || gen !== this.gen) return;
    const b = await this.resolve('to');
    if (!b || gen !== this.gen) return;
    if (Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6) { this.say('Start and finish are the same place!'); return; }
    const ctrl = new AbortController();
    this.ctrl = ctrl;
    const mode = this.mode;
    this.say(mode === 'sail' ? 'Charting a course over the sea…' : mode === 'fly' ? 'Plotting the flight…' : 'Finding the way…');
    let r;
    try {
      const A = [a.lat, a.lng], B = [b.lat, b.lng];
      if (mode === 'fly') r = flyRoute(A, B);
      else if (mode === 'sail') r = await seaRoute(A, B);
      else r = await roadRoute(mode, A, B, { signal: ctrl.signal });
    } catch (err) {
      if (err.name === 'AbortError' || this.ctrl !== ctrl || gen !== this.gen) return;
      this.ctrl = null;
      this.say(err instanceof RouteError ? err.message : 'Couldn’t find a way. Try again.');
      if (!(err instanceof RouteError)) console.warn(err);
      return;
    }
    if (this.ctrl !== ctrl || gen !== this.gen) return;
    this.ctrl = null;
    this.say('');
    this.showRoute({ ...r, mode, from: a, to: b });
    this.close();
  }

  showRoute(route) {
    this.clearPreview();
    this.route = route;
    const m = MODES.find((x) => x.id === route.mode);
    const ink = { color: m.color, width: 8, dash: m.dash || undefined };
    const pieces = splitAntimeridian(route.latlngs);
    route.pieces = pieces;
    const halo = true;
    for (const piece of pieces) {
      this.preview.push(new InkLine(piece, ink, { renderer: this.ed.mv.renderer, halo }).addTo(this.map));
    }
    const first = pieces[0][0], lastPiece = pieces[pieces.length - 1], last = lastPiece[lastPiece.length - 1];
    route.pins = [first, last];
    for (const [ll, emoji] of [[first, START_EMOJI], [last, END_EMOJI]]) {
      this.preview.push(L.marker(ll, {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'md-sticker', html: `<span style="font-size:34px;line-height:40px">${emoji}</span>`, iconSize: [40, 40], iconAnchor: [20, 20] }),
      }).addTo(this.map));
    }
    this.ed.updateRouteAttribution();
    this.renderChip();
    this.chip.hidden = false;
    const bounds = L.latLngBounds(pieces.flat());
    this.ed.mv.halt();
    this.map.flyToBounds(bounds, { padding: [70, 70], maxZoom: 16, duration: 1.2 });
  }

  renderChip() {
    const r = this.route;
    if (!r) return;
    const m = MODES.find((x) => x.id === r.mode);
    const dist = formatDistance(r.meters, this.ed.units);
    let time = `about ${formatDuration(r.seconds)}`;
    if (r.mode === 'sail') time += ` by sailboat (${formatDuration(r.shipSeconds)} by ship)`;
    if (r.mode === 'fly') time += ' flying';
    if (r.mode === 'foot') time += ' walking';
    if (r.mode === 'car') time += ' driving';
    this.chipText.textContent = `${m.emoji} ${dist} · ${time}`;
  }

  clearPreview() {
    for (const l of this.preview) this.map.removeLayer(l);
    this.preview = [];
    this.ed.updateRouteAttribution();
  }

  /** A road or walking route from the routing service is on screen (needs its credit shown). */
  get showsOsrm() { return !!(this.route && (this.route.mode === 'car' || this.route.mode === 'foot') && this.preview.length); }

  clearRoute() {
    this.clearPreview();
    this.route = null;
    this.chip.hidden = true;
  }

  addToMap() {
    const r = this.route;
    if (!r || !this.ed.doc) return;
    const m = MODES.find((x) => x.id === r.mode);
    const z = Math.round(this.map.getZoom() * 100) / 100;
    const total = r.pieces.reduce((n, p) => n + p.length, 0);
    const items = r.pieces.map((piece) => {
      const budget = Math.max(2, Math.floor((ROUTE_MAX_POINTS * piece.length) / total));
      const pts = simplifyLine(piece, budget).map(([lat, lng]) => [Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6]);
      const item = { id: newId('k'), t: 'stroke', color: m.color, width: 8, z, pts };
      if (m.dash) item.dash = true;
      if (r.mode === 'car' || r.mode === 'foot') item.src = 'osrm'; // keeps the routing credit on screen and in pictures
      return item;
    });
    const [p0, p1] = r.pins;
    items.push({ id: newId('s'), t: 'sticker', emoji: START_EMOJI, size: 40, at: [p0[0], p0[1]] });
    items.push({ id: newId('s'), t: 'sticker', emoji: END_EMOJI, size: 40, at: [p1[0], p1[1]] });
    this.ed.commit({ type: 'add', items });
    this.clearRoute();
    toast('Route added to your map. Undo takes it away.', 2500);
  }

  /** New map opened, or leaving the editor. */
  reset() {
    this.gen++;
    if (this.ctrl) { this.ctrl.abort(); this.ctrl = null; }
    this.disarm(false);
    this.clearRoute();
    this.close();
    this.ends = { from: null, to: null };
    this.inputs.from.value = '';
    this.inputs.to.value = '';
    this.status.innerHTML = '';
  }
}

export function placeOf(r) {
  return { lat: r.lat, lng: wrapLng(r.lng), label: r.name + (r.detail ? `, ${r.detail.split(',').slice(-1)[0].trim()}` : '') };
}

/** A search result as a button: name, what it is, and where. Text is escaped (it comes from the internet). */
export function resultButton(r, onclick) {
  return el('button', { type: 'button', class: 'result', onclick },
    `<span class="r-top"><span class="r-name">${escapeHtml(r.name)}</span><span class="kind">${escapeHtml(r.kind)}</span></span>`
    + (r.detail ? `<span class="r-detail">${escapeHtml(r.detail)}</span>` : ''));
}
