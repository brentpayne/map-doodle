// Leaflet setup and our own pan/pinch (Leaflet's touch handlers are off so that
// drawing and map movement share one pointer state machine; see gestures.js).
import { LAYERS, OVERLAYS } from './config.js';

const L = window.L;

export class MapView {
  constructor(container) {
    this.container = container;
    this.map = L.map(container, {
      zoomControl: false,
      attributionControl: true,
      dragging: false,
      touchZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: true,
      scrollWheelZoom: true,
      inertia: false,
      zoomSnap: 1,
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: false,
      maxBounds: [[-85.06, -180], [85.06, 180]],
      maxBoundsViscosity: 1,
    });
    this.map.attributionControl.setPrefix(false);
    this.renderer = L.canvas({ padding: 0.1 }) // big padding exceeds iOS canvas limits on large iPads;
    this.renderers = [this.renderer];
    // Stacking: base tiles (200) < overlay tiles (250) < historical borders (350) < labels (380) < drawing (400).
    const pane = (name, z) => { const p = this.map.createPane(name); p.style.zIndex = String(z); return p; };
    pane('overlays', 250).style.pointerEvents = 'none';
    pane('history', 350).style.pointerEvents = 'none';
    pane('historyLabels', 380).style.pointerEvents = 'none';
    pane('results', 650).style.pointerEvents = 'none'; // search pins, above drawing and stamps
    this.layers = {};
    for (const [key, def] of Object.entries(LAYERS)) {
      this.layers[key] = L.tileLayer(def.url, def.options);
      this.layers[key].on('tileerror', () => this.onTileError(key));
      this.layers[key].on('tileload', () => { if (key === this.base) this.tileErrors = 0; });
    }
    this.overlays = {};
    for (const [key, def] of Object.entries(OVERLAYS)) this.overlays[key] = L.tileLayer(def.url, { ...def.options, pane: 'overlays' });
    this.overlayOn = {};
    this.base = null;
    this.onBaseFailed = null; // set by the editor
    // Long drags and flings can outrun the canvas padding: repaint when the view leaves the painted area.
    this.map.on('move', () => {
      const map = this.map;
      if (map._animatingZoom) return;
      const a = map.containerPointToLayerPoint([0, 0]), b = map.containerPointToLayerPoint(map.getSize());
      for (const r of this.renderers) {
        if (!r._map || !r._bounds || r._zoom !== map.getZoom()) continue;
        if (!r._bounds.contains(a) || !r._bounds.contains(b)) r._update();
      }
    });
    this.tileErrors = 0;
    this.gesture = null;
    this.raf = 0;
  }

  setBase(key) {
    if (typeof key !== 'string' || !Object.hasOwn(this.layers, key)) key = 'street';
    if (this.base === key) return;
    if (this.base) this.map.removeLayer(this.layers[this.base]);
    this.base = key;
    this.tileErrors = 0;
    const layer = this.layers[key];
    layer.addTo(this.map);
    layer.bringToBack();
  }

  /** The keyless Esri layers have no guarantee: if one keeps failing while we're online, tell the editor. */
  onTileError(key) {
    if (key !== this.base || key === 'street' || navigator.onLine === false) return;
    if (++this.tileErrors === 12 && this.onBaseFailed) this.onBaseFailed(key);
  }

  /** overlays: { roads: bool, places: bool } */
  setOverlays(want) {
    for (const [key, layer] of Object.entries(this.overlays)) {
      const on = !!(want && want[key]);
      if (on === !!this.overlayOn[key]) continue;
      this.overlayOn[key] = on;
      if (on) layer.addTo(this.map); else this.map.removeLayer(layer);
    }
  }

  setView(view) {
    this.map.setView([view.lat, view.lng], view.zoom, { animate: false });
  }

  getView() {
    const c = this.map.getCenter();
    return { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6), zoom: this.map.getZoom() };
  }

  /** Container-relative point from a client point. */
  toContainer(clientX, clientY) {
    const r = this.container.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  // ---- Pan / pinch -------------------------------------------------------
  transformStart(points) {
    const map = this.map;
    if (!this.gesture) this.halt(); // cancel flyTo / zoom animations (not on finger-count restarts)
    const c = centroid(points);
    const g = this.gesture || { moved: false };
    g.anchor = map.containerPointToLatLng([c.x, c.y]);
    g.z0 = map.getZoom();
    g.d0 = points.length >= 2 ? spread(points) : 0;
    g.last = c;
    g.zoom = g.z0;
    g.samples = [{ x: c.x, y: c.y, t: performance.now() }];
    this.gesture = g;
  }

  transformMove(points) {
    const g = this.gesture;
    if (!g) return;
    const map = this.map;
    const c = centroid(points);
    let zoom = g.z0;
    if (points.length >= 2 && g.d0 > 0) {
      zoom = g.z0 + Math.log2(spread(points) / g.d0);
      zoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
    }
    // Keep the anchor lat/lng under the centroid.
    const size = map.getSize();
    const anchorPx = map.project(g.anchor, zoom);
    const centerPx = anchorPx.subtract(L.point(c.x, c.y)).add(size.divideBy(2));
    const center = map.unproject(centerPx, zoom);
    g.last = c;
    g.zoom = zoom;
    const now = performance.now();
    g.samples.push({ x: c.x, y: c.y, t: now });
    while (g.samples.length > 2 && now - g.samples[0].t > 100) g.samples.shift();
    if (!g.moved) {
      map._moveStart(zoom !== map.getZoom(), false);
      g.moved = true;
    }
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => map._move(center, zoom, { pinch: true, round: false }));
  }

  transformEnd(opts = {}) {
    const g = this.gesture;
    if (opts.restart) {
      // Finger count changed: apply the pending frame now so transformStart re-anchors on the true view.
      if (g && g.moved) {
        cancelAnimationFrame(this.raf);
        const size = this.map.getSize();
        const centerPx = this.map.project(g.anchor, g.zoom).subtract(L.point(g.last.x, g.last.y)).add(size.divideBy(2));
        this.map._move(this.map.unproject(centerPx, g.zoom), g.zoom, { pinch: true, round: false });
      }
      return;
    }
    this.gesture = null;
    if (!g || !g.moved) return;
    cancelAnimationFrame(this.raf);
    const map = this.map;
    // Apply the final position synchronously, then settle on a whole zoom level.
    const size = map.getSize();
    const zoom = g.zoom;
    const centerPx = map.project(g.anchor, zoom).subtract(L.point(g.last.x, g.last.y)).add(size.divideBy(2));
    map._move(map.unproject(centerPx, zoom), zoom, { pinch: true, round: false });
    map._moveEnd(true);
    const snapped = Math.round(zoom);
    if (Math.abs(snapped - zoom) > 0.02) {
      // A real pinch: glide to the nearest whole zoom level around the fingers.
      this.glideZoom(L.point(g.last.x, g.last.y), snapped);
      return;
    }
    if (snapped !== zoom) map.setZoomAround(L.point(g.last.x, g.last.y), snapped, { animate: false });
    this.fling(g);
  }

  /** Momentum after a quick pan. */
  fling(g) {
    const s = g.samples;
    if (!s || s.length < 2) return;
    const a = s[0], b = s[s.length - 1];
    const dt = b.t - a.t;
    if (dt < 30 || performance.now() - b.t > 60) return; // too few samples, or finger stopped before lifting
    const vx = ((b.x - a.x) / dt) * 1000, vy = ((b.y - a.y) / dt) * 1000; // px/s
    const speed = Math.hypot(vx, vy);
    if (speed < 250) return;
    const limited = Math.min(speed, 4000);
    const k = limited / speed;
    const dur = Math.min(1.2, Math.max(0.25, limited / 3000));
    this.map.panBy([-vx * k * dur * 0.35, -vy * k * dur * 0.35], { animate: true, duration: dur, easeLinearity: 0.2, noMoveStart: true });
  }

  /** Animated zoom around a point, started synchronously so halt() can always see it. */
  glideZoom(point, zoom) {
    const map = this.map;
    const scale = map.getZoomScale(zoom);
    const viewHalf = map.getSize().divideBy(2);
    const offset = point.subtract(viewHalf).multiplyBy(1 - 1 / scale);
    const center = map.containerPointToLatLng(viewHalf.add(offset));
    if (map._zoomAnimated) {
      map._moveStart(true, false)._animateZoom(center, zoom, true);
    } else {
      map.setView(center, zoom, { animate: false });
    }
  }

  /** Stop any animation without starting Leaflet's animated zoom snap. */
  halt() {
    const m = this.map;
    if (m._animatingZoom) m._onZoomTransitionEnd(); // finish a zoom glide instantly
    if (m.getZoom() % 1) m.setView(m.getCenter(), m.getZoom(), { animate: false });
    else m.stop();
  }

  zoomBy(delta) {
    this.map.setZoom(Math.round(this.map.getZoom()) + delta);
  }

  flyTo(lat, lng, zoom) {
    this.map.flyTo([lat, lng], zoom, { duration: 1.2 });
  }

  fitBounds(bbox) {
    this.map.flyToBounds(bbox, { maxZoom: 17, duration: 1.2 });
  }
}

function centroid(points) {
  let x = 0, y = 0;
  for (const p of points) { x += p.x; y += p.y; }
  return { x: x / points.length, y: y / points.length };
}

function spread(points) {
  // Mean distance from centroid (2 fingers: half their distance; ratio is what matters).
  const c = centroid(points);
  let d = 0;
  for (const p of points) d += Math.hypot(p.x - c.x, p.y - c.y);
  return d / points.length || 1;
}
