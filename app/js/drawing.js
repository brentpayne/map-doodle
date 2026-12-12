// Items <-> Leaflet layers, live stroke rendering, eraser hit-testing.
import { ERASE_RADIUS } from './config.js';

const L = window.L;

export class DrawingLayer {
  constructor(mapView) {
    this.mv = mapView;
    this.map = mapView.map;
    this.renderer = mapView.renderer;
    this.group = L.layerGroup().addTo(this.map);
    this.layers = new Map(); // item id -> layer
    this.live = null;
  }

  /** Make the rendered layers match items (adds missing, removes extras, keeps order). */
  sync(items) {
    const want = new Set(items.map((i) => i.id));
    for (const [id, layer] of this.layers) {
      if (!want.has(id)) { this.group.removeLayer(layer); this.layers.delete(id); }
    }
    let reorder = false;
    for (const item of items) {
      if (!this.layers.has(item.id)) {
        const layer = makeLayer(item, this.renderer);
        this.layers.set(item.id, layer);
        this.group.addLayer(layer);
        reorder = true;
      }
    }
    // Restored items (undo of erase) must reappear in their original stacking order.
    if (reorder && items.length > 1) {
      for (const item of items) {
        const layer = this.layers.get(item.id);
        if (layer && layer.bringToFront) layer.bringToFront();
      }
    }
  }

  clearAll() {
    this.group.clearLayers();
    this.layers.clear();
    this.cancelLive();
  }

  // ---- Live stroke --------------------------------------------------------
  beginLive(latlng, color, width) {
    this.cancelLive();
    this.live = L.polyline([latlng], strokeStyle(color, width, this.renderer)).addTo(this.map);
  }
  extendLive(latlng) {
    if (this.live) this.live.addLatLng(latlng);
  }
  cancelLive() {
    if (this.live) { this.map.removeLayer(this.live); this.live = null; }
  }

  // ---- Eraser -------------------------------------------------------------
  /** Cache screen geometry for the length of one eraser drag (the view can't change mid-drag). */
  beginErase(items) {
    const map = this.map;
    this.eraseCache = new Map();
    for (const item of items) {
      const pts = item.t === 'sticker' ? [map.latLngToContainerPoint(item.at)] : item.pts.map((ll) => map.latLngToContainerPoint(ll));
      const r = ERASE_RADIUS + (item.t === 'sticker' ? item.size : item.width) / 2;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
      this.eraseCache.set(item.id, { pts, r, box: [x0 - r, y0 - r, x1 + r, y1 + r] });
    }
  }
  endErase() { this.eraseCache = null; }

  /** Ids of items within the eraser radius of container point p. */
  hitTest(items, p) {
    const hits = [];
    const map = this.map;
    for (const item of items) {
      const c = this.eraseCache && this.eraseCache.get(item.id);
      if (c) {
        const [x0, y0, x1, y1] = c.box;
        if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      }
      if (item.t === 'sticker') {
        const q = c ? c.pts[0] : map.latLngToContainerPoint(item.at);
        if (Math.hypot(q.x - p.x, q.y - p.y) <= ERASE_RADIUS + item.size / 2) hits.push(item.id);
      } else {
        const r = ERASE_RADIUS + item.width / 2;
        const pts = c ? c.pts : item.pts.map((ll) => map.latLngToContainerPoint(ll));
        if (pts.length === 1) {
          if (Math.hypot(pts[0].x - p.x, pts[0].y - p.y) <= r) hits.push(item.id);
          continue;
        }
        for (let i = 1; i < pts.length; i++) {
          if (segDist(p, pts[i - 1], pts[i]) <= r) { hits.push(item.id); break; }
        }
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

export function strokeStyle(color, width, renderer) {
  return { color, weight: width, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false, renderer, smoothFactor: 0 };
}

function makeLayer(item, renderer) {
  if (item.t === 'sticker') {
    const s = item.size;
    return L.marker(item.at, {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        className: 'md-sticker',
        html: `<span style="font-size:${Math.round(s * 0.85)}px;line-height:${s}px">${item.emoji}</span>`,
        iconSize: [s, s],
        iconAnchor: [s / 2, s / 2],
      }),
    });
  }
  if (item.pts.length === 1) {
    return L.circleMarker(item.pts[0], {
      radius: item.width / 2, stroke: false, fill: true, fillColor: item.color, fillOpacity: 1, interactive: false, renderer,
    });
  }
  return L.polyline(item.pts, strokeStyle(item.color, item.width, renderer));
}

function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
