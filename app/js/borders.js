// "Countries in history": historical-basemaps world snapshots drawn under the drawing, with country labels.
// One year is kept in memory; files come from jsDelivr (commit-pinned, so the browser's HTTP cache keeps them).
import { HISTORY_BASE, HISTORY_YEARS, HISTORY_DEFAULT_YEAR } from './config.js';
import { escapeHtml } from './ui.js';

const L = window.L;
const MAX_LABELS = 40;

export function formatYear(y) {
  if (y < 0) return `${(-y).toLocaleString('en-US')} BC`;
  return y < 1000 ? `AD ${y}` : String(y);
}

export function nearestYear(y) {
  if (!Number.isFinite(y)) return HISTORY_DEFAULT_YEAR;
  let best = HISTORY_YEARS[0];
  for (const v of HISTORY_YEARS) if (Math.abs(v - y) < Math.abs(best - y)) best = v;
  return best;
}

export function yearFile(y) {
  return `${HISTORY_BASE}world_${y < 0 ? `bc${-y}` : y}.geojson`;
}

function hue(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** Signed-area centroid of a ring of [lng, lat]. */
function ringInfo(ring) {
  let a = 0, cx = 0, cy = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[j], [x2, y2] = ring[i];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
    if (x2 < minX) minX = x2; if (x2 > maxX) maxX = x2; if (y2 < minY) minY = y2; if (y2 > maxY) maxY = y2;
  }
  a /= 2;
  const c = a ? [cy / (6 * a), cx / (6 * a)] : [(minY + maxY) / 2, (minX + maxX) / 2];
  return { area: Math.abs(a), center: c, bounds: [[minY, minX], [maxY, maxX]] };
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export class HistoryBorders {
  constructor(mapView, { onLoading } = {}) {
    this.mv = mapView;
    this.map = mapView.map;
    this.renderer = L.canvas({ padding: 0.1, pane: 'history' });
    this.labels = L.layerGroup();
    this.layer = null;
    this.features = []; // { name, polys: [[outer ring [lng,lat]...], ...], bbox, area, anchor, anchorBounds }
    this.year = null;
    this.on = false;
    this.loadingYear = null;
    this.ctrl = null;
    this.onLoading = onLoading || (() => {});
    this.cache = new Map(); // year -> parsed GeoJSON (at most 2)
    this.map.on('zoomend moveend', () => { if (this.on) this.updateLabels(); });
  }

  async show(year) {
    this.on = true;
    if (!this.mv.renderers.includes(this.renderer)) this.mv.renderers.push(this.renderer);
    this.labels.addTo(this.map);
    await this.setYear(year);
  }

  hide() {
    this.on = false;
    if (this.ctrl) { this.ctrl.abort(); this.ctrl = null; }
    this.loadingYear = null;
    this.onLoading(false);
    if (this.layer) { this.map.removeLayer(this.layer); }
    this.labels.clearLayers();
    this.map.removeLayer(this.labels);
    this.mv.renderers = this.mv.renderers.filter((r) => r !== this.renderer);
  }

  /** Load and draw a year (snaps to the nearest snapshot). Resolves false if superseded or failed. */
  async setYear(y) {
    const year = nearestYear(y);
    if (year === this.year && this.layer && this.map.hasLayer(this.layer)) {
      // Back to the year on screen: drop any other year still downloading.
      if (this.ctrl) { this.ctrl.abort(); this.ctrl = null; this.loadingYear = null; this.onLoading(false, year); }
      return true;
    }
    if (this.ctrl) this.ctrl.abort();
    const ctrl = new AbortController();
    this.ctrl = ctrl;
    this.loadingYear = year;
    this.onLoading(true, year);
    let data;
    try {
      data = this.cache.get(year);
      if (!data) {
        const res = await fetch(yearFile(year), { signal: ctrl.signal });
        if (!res.ok) throw new Error(`history ${res.status}`);
        data = await res.json();
        this.cache.set(year, data);
        while (this.cache.size > 2) this.cache.delete(this.cache.keys().next().value);
      }
    } catch (err) {
      if (this.ctrl === ctrl) { this.ctrl = null; this.loadingYear = null; this.onLoading(false, year, err.name === 'AbortError' ? null : err); }
      return false;
    }
    if (this.ctrl !== ctrl || !this.on) return false; // a newer year was asked for
    this.ctrl = null;
    this.loadingYear = null;
    try {
      this.draw(data, year);
    } catch (err) {
      console.warn('history draw failed', err);
      this.onLoading(false, year, err);
      return false;
    }
    this.onLoading(false, year);
    return true;
  }

  draw(data, year) {
    if (this.layer) this.map.removeLayer(this.layer);
    this.year = year;
    this.features = [];
    const feats = (data && Array.isArray(data.features)) ? data.features : [];
    for (const f of feats) {
      const g = f && f.geometry;
      if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      const name = (f.properties && typeof f.properties.NAME === 'string') ? f.properties.NAME.trim().slice(0, 60) : '';
      let best = null, area = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of polys) {
        const info = ringInfo(p[0]);
        area += info.area;
        if (!best || info.area > best.area) best = info;
        minY = Math.min(minY, info.bounds[0][0]); minX = Math.min(minX, info.bounds[0][1]);
        maxY = Math.max(maxY, info.bounds[1][0]); maxX = Math.max(maxX, info.bounds[1][1]);
      }
      if (!best) continue;
      // The centroid of a crescent can fall outside it; fall back to the bbox middle of the biggest piece.
      const biggest = polys.find((p) => ringInfo(p[0]).area === best.area);
      const anchor = pointInRing(best.center[1], best.center[0], biggest[0]) ? best.center
        : [(best.bounds[0][0] + best.bounds[1][0]) / 2, (best.bounds[0][1] + best.bounds[1][1]) / 2];
      this.features.push({ name, polys, area, bbox: [[minY, minX], [maxY, maxX]], anchor, anchorBounds: best.bounds });
    }
    this.layer = L.geoJSON(data, {
      pane: 'history',
      renderer: this.renderer,
      interactive: false,
      smoothFactor: 2,
      style: (f) => {
        const name = f.properties && f.properties.NAME;
        if (!name) return { stroke: false, fill: true, fillColor: '#9e9e9e', fillOpacity: 0.12 };
        return { color: '#4a4a4a', weight: 1, opacity: 0.7, fill: true, fillColor: `hsl(${hue(name)}, 60%, 62%)`, fillOpacity: 0.38 };
      },
    });
    if (this.on) this.layer.addTo(this.map);
    this.updateLabels();
  }

  updateLabels() {
    this.labels.clearLayers();
    if (!this.on || !this.features.length) return;
    const map = this.map;
    const view = map.getBounds().pad(0.05);
    const cands = [];
    for (const f of this.features) {
      if (!f.name || !view.contains(f.anchor)) continue;
      const a = map.latLngToContainerPoint(f.anchorBounds[0]), b = map.latLngToContainerPoint(f.anchorBounds[1]);
      const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      const need = Math.min(f.name.length, 24) * 7 + 8;
      if (w < need || h < 16) continue;
      cands.push(f);
    }
    cands.sort((x, y) => y.area - x.area);
    // Biggest countries first; a smaller one's label is skipped if it would overlap one already placed.
    const placed = [];
    for (const f of cands) {
      if (placed.length >= MAX_LABELS) break;
      const c = map.latLngToContainerPoint(f.anchor);
      const hw = (Math.min(f.name.length, 30) * 7.2) / 2 + 4, hh = 10;
      const box = { l: c.x - hw, r: c.x + hw, t: c.y - hh, b: c.y + hh };
      if (placed.some((p) => box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t)) continue;
      placed.push(box);
      L.marker(f.anchor, {
        pane: 'historyLabels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'md-hist-label', html: `<span>${escapeHtml(f.name)}</span>`, iconSize: null }),
      }).addTo(this.labels);
    }
  }

  /** Name of the (smallest) named area at a point, or null. */
  identify(latlng) {
    const x = latlng.lng, y = latlng.lat;
    let hit = null;
    for (const f of this.features) {
      if (!f.name) continue;
      const [[s, w], [n, e]] = f.bbox;
      if (y < s || y > n || x < w || x > e) continue;
      for (const p of f.polys) {
        if (pointInRing(x, y, p[0]) && !p.slice(1).some((hole) => pointInRing(x, y, hole))) {
          if (!hit || f.area < hit.area) hit = f;
          break;
        }
      }
    }
    return hit ? hit.name : null;
  }

  /** Visible labels for export: [{ text, x, y }] in container px. */
  labelSnapshot() {
    const out = [];
    this.labels.eachLayer((m) => {
      const p = this.map.latLngToContainerPoint(m.getLatLng());
      out.push({ text: m.getElement() ? m.getElement().textContent : '', x: p.x, y: p.y });
    });
    return out;
  }
}
