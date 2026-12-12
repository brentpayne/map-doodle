// Leaflet setup and our own pan/pinch (Leaflet's touch handlers are off so that
// drawing and map movement share one pointer state machine; see gestures.js).
import { LAYERS } from './config.js';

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
    this.layers = {};
    for (const [key, def] of Object.entries(LAYERS)) {
      this.layers[key] = L.tileLayer(def.url, def.options);
    }
    this.base = null;
    this.tileErrors = 0;
    this.gesture = null;
    this.raf = 0;
  }

  setBase(key) {
    if (!this.layers[key]) key = 'street';
    if (this.base === key) return;
    if (this.base) this.map.removeLayer(this.layers[this.base]);
    this.base = key;
    const layer = this.layers[key];
    layer.addTo(this.map);
    layer.bringToBack();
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
    if (Math.abs(snapped - zoom) > 1e-6) {
      map.setZoomAround(L.point(g.last.x, g.last.y), snapped, { animate: false });
    }
  }

  /** Stop any animation without starting Leaflet's animated zoom snap. */
  halt() {
    const m = this.map;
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
