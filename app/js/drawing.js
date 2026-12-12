// Items <-> Leaflet layers, live stroke rendering, eraser hit-testing.
// Item kinds: stroke (pen, highlighter, shapes, arrows, GPS trails), sticker (emoji), text (label).
import { ERASE_RADIUS } from './config.js';
import { InkLine, strokeWidth, haloColor } from './ink.js';
import { escapeHtml } from './ui.js';

const L = window.L;

export class DrawingLayer {
  constructor(mapView) {
    this.mv = mapView;
    this.map = mapView.map;
    this.renderer = mapView.renderer;
    this.group = L.layerGroup().addTo(this.map);
    this.layers = new Map(); // item id -> layer
    this.live = null;
    this.halo = false;
  }

  /** Outline strokes (used on satellite imagery). Rebuilds layers. */
  setHalo(on, items) {
    if (this.halo === on) return;
    this.halo = on;
    for (const layer of this.layers.values()) if (layer.setHalo) layer.setHalo(on);
    if (items) this.restack(items);
  }

  /** Make the rendered layers match items (adds missing, removes extras, keeps order). */
  sync(items) {
    const want = new Set(items.map((i) => i.id));
    for (const [id, layer] of this.layers) {
      if (!want.has(id)) { this.group.removeLayer(layer); this.layers.delete(id); }
    }
    let added = false;
    for (const item of items) {
      if (!this.layers.has(item.id)) {
        const layer = this.makeLayer(item);
        this.layers.set(item.id, layer);
        this.group.addLayer(layer);
        added = true;
      }
    }
    // Restored items (undo of erase) must reappear in their original stacking order.
    if (added && items.length > 1) this.restack(items);
  }

  clearAll() {
    this.group.clearLayers();
    this.layers.clear();
    this.cancelLive();
  }

  makeLayer(item) {
    if (item.t === 'sticker') {
      const s = item.size;
      return L.marker(item.at, {
        interactive: false, keyboard: false,
        icon: L.divIcon({
          className: 'md-sticker',
          html: `<span style="font-size:${Math.round(s * 0.85)}px;line-height:${s}px">${escapeHtml(item.emoji)}</span>`,
          iconSize: [s, s], iconAnchor: [s / 2, s / 2],
        }),
      });
    }
    if (item.t === 'text') {
      const color = /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : '#1d1d1f';
      const halo = haloColor(color);
      return L.marker(item.at, {
        interactive: false, keyboard: false,
        icon: L.divIcon({
          className: 'md-text',
          html: `<span style="color:${color};font-size:${+item.size || 24}px;--halo:${halo}">${escapeHtml(item.text)}</span>`,
          iconSize: null,
        }),
      });
    }
    return new InkLine(item.pts, item, { renderer: this.renderer, halo: this.halo });
  }

  // ---- Live stroke (pen, highlighter, shapes, measure, GPS trail) ----------
  /** item: a stroke-like object (color, width, hl, arrow, dash, pr) mutated as the stroke grows. */
  beginLive(latlngs, item) {
    this.cancelLive();
    this.liveItem = item;
    this.live = new InkLine(latlngs, item, { renderer: this.renderer, halo: this.halo }).addTo(this.map);
  }
  extendLive(latlng) {
    if (this.live) this.live.addLatLng(latlng);
  }
  setLive(latlngs) {
    if (this.live) this.live.setLatLngs(latlngs);
  }
  cancelLive() {
    if (this.live) { this.map.removeLayer(this.live); this.live = null; this.liveItem = null; }
  }

  // ---- Eraser -------------------------------------------------------------
  /** Cache screen geometry for the length of one eraser drag (the view can't change mid-drag). */
  beginErase(items) {
    this.eraseCache = new Map();
    for (const item of items) this.eraseCache.set(item.id, this.geometry(item));
  }
  endErase() { this.eraseCache = null; }

  geometry(item) {
    const map = this.map;
    if (item.t === 'text') {
      const layer = this.layers.get(item.id);
      const span = layer && layer.getElement && layer.getElement() && layer.getElement().firstChild;
      const c = map.latLngToContainerPoint(item.at);
      const w = span ? span.offsetWidth : item.text.length * item.size * 0.6;
      const h = span ? span.offsetHeight : item.size * 1.3;
      return { rect: true, box: [c.x - w / 2 - ERASE_RADIUS, c.y - h / 2 - ERASE_RADIUS, c.x + w / 2 + ERASE_RADIUS, c.y + h / 2 + ERASE_RADIUS] };
    }
    const pts = item.t === 'sticker' ? [map.latLngToContainerPoint(item.at)] : item.pts.map((ll) => map.latLngToContainerPoint(ll));
    const r = ERASE_RADIUS + (item.t === 'sticker' ? item.size : strokeWidth(item)) / 2;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    return { pts, r, box: [x0 - r, y0 - r, x1 + r, y1 + r] };
  }

  /** Ids of items within the eraser radius of container point p. */
  hitTest(items, p) {
    const hits = [];
    for (const item of items) {
      const g = (this.eraseCache && this.eraseCache.get(item.id)) || this.geometry(item);
      const [x0, y0, x1, y1] = g.box;
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      if (g.rect) { hits.push(item.id); continue; }
      const pts = g.pts;
      if (pts.length === 1) {
        if (Math.hypot(pts[0].x - p.x, pts[0].y - p.y) <= g.r) hits.push(item.id);
        continue;
      }
      for (let i = 1; i < pts.length; i++) {
        if (segDist(p, pts[i - 1], pts[i]) <= g.r) { hits.push(item.id); break; }
      }
    }
    return hits;
  }

  /** Re-apply stacking order (after re-adding hidden layers). */
  restack(items) {
    for (const item of items) {
      const layer = this.layers.get(item.id);
      if (layer && layer.bringToFront) layer.bringToFront();
    }
  }

  /** Temporarily hide items while an eraser drag is in progress. */
  setHidden(ids, hidden) {
    for (const id of ids) {
      const layer = this.layers.get(id);
      if (!layer) continue;
      if (hidden) this.group.removeLayer(layer); else this.group.addLayer(layer);
    }
  }
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
