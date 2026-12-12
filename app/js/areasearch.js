// "On this map": find restaurants, churches… inside the part of the map on screen and show them as pins.
// Pins are temporary (not saved, not in pictures) until kept: "Keep all" adds stamps (one undo step),
// "Keep this one" adds a stamp and its name.
import { AREA_MIN_ZOOM, TYPE_EMOJI, RELIGION_EMOJI, STICKER_SIZE, TEXT_SIZES } from './config.js';
import { searchPlaces } from './search.js';
import { newId } from './store.js';
import { el, icon, escapeHtml, toast } from './ui.js';

const L = window.L;
const HIT_PX = 26;
const MAX = 40;

const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k); // OSM strings like "constructor" must not hit Object.prototype

export function emojiFor(r, fallback) {
  if (r.type === 'place_of_worship') return own(RELIGION_EMOJI, r.religion) ? RELIGION_EMOJI[r.religion] : '🛐';
  if (own(TYPE_EMOJI, r.type)) return TYPE_EMOJI[r.type];
  if (fallback) return fallback;
  return own(TYPE_EMOJI, r.category) ? TYPE_EMOJI[r.category] : '📍';
}

const round = (v) => Math.round(v * 1e7) / 1e7;

export class AreaSearch {
  constructor(ed) {
    this.ed = ed;
    this.results = [];
    this.query = null; // { q, label?, emoji? }
    this.pins = null;
    this.selected = null;
    this.gen = 0;
    this.chip = el('div', { class: 'chip area', hidden: true, 'data-chip': 'area' });
    this.chipText = el('span', { class: 'chip-main' });
    this.againBtn = el('button', { type: 'button', class: 'big', 'data-act': 'area-again', disabled: true, onclick: () => this.again() }, 'Search here');
    this.chip.append(this.chipText, this.againBtn,
      el('button', { type: 'button', class: 'big primary', 'data-act': 'area-keep', onclick: () => this.keepAll() }, 'Keep all'),
      el('button', { type: 'button', class: 'btn icon-only flat', 'aria-label': 'Remove search pins', 'data-act': 'area-clear', onclick: () => this.clear() }, icon('close')));
    // One pin picked by tapping it.
    this.oneChip = el('div', { class: 'chip area-one', hidden: true, 'data-chip': 'area-one' });
    this.oneText = el('span', { class: 'chip-main' });
    this.oneChip.append(this.oneText,
      el('button', { type: 'button', class: 'big primary', 'data-act': 'area-keep-one', onclick: () => this.keepOne() }, 'Keep this one'),
      el('button', { type: 'button', class: 'btn icon-only flat', 'aria-label': 'Close', 'data-act': 'area-one-close', onclick: () => this.select(null) }, icon('close')));
    // "Search here" only makes sense once the map has moved (and saves requests to the search service).
    this.ed.mv.map.on('moveend', () => { if (this.query) this.againBtn.disabled = false; });
  }

  get map() { return this.ed.mv.map; }

  canSearchHere() { return this.map.getZoom() >= AREA_MIN_ZOOM; }

  /** Search the area on screen. query: { q, label?, emoji? }. say(text) shows status messages. */
  async run(query, say = () => {}) {
    const what = query.label ? query.label.toLowerCase() : `“${query.q}”`;
    if (!this.canSearchHere()) { say('Zoom in closer (to a town or a part of a city) to search on the map.'); return null; }
    if (navigator.onLine === false) { say('No internet right now, so searching isn’t possible.'); return null; }
    const gen = ++this.gen;
    const doc = this.ed.doc;
    this.ed.mv.halt();
    const b = this.map.getBounds();
    const clampLat = (v) => Math.max(-85, Math.min(85, v));
    const area = { south: clampLat(b.getSouth()), west: Math.max(-180, b.getWest()), north: clampLat(b.getNorth()), east: Math.min(180, b.getEast()) };
    say(`Looking for ${what} on the map…`);
    let results;
    try {
      // Category words are English, so ask in English (place names then come back in English where known).
      results = await searchPlaces(query.q, { area, lang: query.label ? 'en' : null, isStale: () => gen !== this.gen || doc !== this.ed.doc });
    } catch {
      if (gen === this.gen) say('Search isn’t working right now. Check the internet and try again.');
      return null;
    }
    if (!results || gen !== this.gen || doc !== this.ed.doc) return null; // the map changed while we waited
    this.show(query, results);
    if (!results.length) say(`No ${what} found on this part of the map. Move or zoom out a little, or try another word.`);
    else say('');
    return results;
  }

  show(query, results) {
    const again = !!this.query && this.query === query;
    this.select(null);
    this.query = query;
    this.againBtn.disabled = true;
    this.results = results.map((r) => ({ ...r, emoji: emojiFor(r, query.emoji) }));
    this.total = this.results.length;
    // An empty "Search here" keeps the chip so they can move the map and try again.
    if (!this.results.length && !again) { this.removePins(); this.chip.hidden = true; return; }
    this.redrawPins();
    this.chip.hidden = false;
    if (this.results.length) {
      if (this.ed.tool !== 'hand') this.ed.setTool('hand'); // pins are tapped in Move (a tap would draw otherwise)
      toast('Tap a pin to see its name. Keep pins to put them in your picture.', 3500);
    }
  }

  renderCount() {
    const n = this.results.length, q = this.query;
    if (!q) return;
    const what = q.label ? q.label.toLowerCase() : `“${q.q}”`;
    const e = q.emoji || '📍';
    if (!n) this.chipText.textContent = `${e} No ${what} here · move the map and search again`;
    else if (this.total >= MAX && n === this.total) this.chipText.textContent = `${e} ${MAX}+ ${what} · zoom in for more`;
    else this.chipText.textContent = `${e} ${n} ${what} here`;
  }

  again() {
    if (!this.query) return;
    this.run(this.query, (t) => { if (t) toast(t, 3500); });
  }

  /** Turn all the pins into stamps (one undo step). */
  keepAll() {
    if (!this.results.length || !this.ed.doc) return;
    const items = this.results.map((r) => ({ id: newId('s'), t: 'sticker', emoji: r.emoji, size: STICKER_SIZE, at: [round(r.lat), round(r.lng)] }));
    this.ed.commit({ type: 'add', items });
    toast(`Added ${items.length} stamp${items.length === 1 ? '' : 's'} to your map. Undo takes them away.`, 2500);
    this.clear();
  }

  /** Keep the tapped pin: its stamp plus its name underneath (one undo step). */
  keepOne() {
    const r = this.selected;
    if (!r || !this.ed.doc) return;
    const map = this.map;
    const p = map.latLngToContainerPoint([r.lat, r.lng]);
    const under = map.containerPointToLatLng([p.x, p.y + 34]);
    const items = [{ id: newId('s'), t: 'sticker', emoji: r.emoji, size: STICKER_SIZE, at: [round(r.lat), round(r.lng)] }];
    // Unnamed places (many playgrounds) would get a street or house number as a label: stamp only.
    if (r.named) items.push({ id: newId('t'), t: 'text', text: r.name.slice(0, 40), color: '#1d1d1f', size: TEXT_SIZES[4], at: [round(under.lat), round(under.lng)] });
    this.ed.commit({ type: 'add', items });
    this.results = this.results.filter((x) => x !== r);
    this.select(null);
    if (this.results.length) this.redrawPins(); else this.clear();
  }

  redrawPins() {
    this.removePins();
    this.renderCount();
    if (!this.results.length) return;
    this.pins = L.layerGroup().addTo(this.map);
    for (const r of this.results) {
      L.marker([r.lat, r.lng], {
        pane: 'results', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'md-pin', html: `<span>${escapeHtml(r.emoji)}</span>`, iconSize: [36, 36], iconAnchor: [18, 18] }),
      }).addTo(this.pins);
    }
  }

  select(r) {
    this.selected = r;
    this.oneChip.hidden = !r;
    if (r) this.oneText.textContent = `${r.emoji} ${r.name} · ${r.kind}`;
  }

  /** A tap near a pin picks it. Returns true if it hit one. */
  onMapTap(p) {
    if (!this.pins || !this.results.length) return false;
    let best = null, bestD = HIT_PX;
    for (const r of this.results) {
      const q = this.map.latLngToContainerPoint([r.lat, r.lng]);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) { bestD = d; best = r; }
    }
    if (!best) return false;
    this.select(best);
    return true;
  }

  removePins() {
    if (this.pins) { this.map.removeLayer(this.pins); this.pins = null; }
  }

  clear() {
    this.gen++;
    this.removePins();
    this.select(null);
    this.results = [];
    this.query = null;
    this.chip.hidden = true;
  }
}
