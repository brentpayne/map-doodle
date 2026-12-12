// Directions: road/walk/bike via FOSSGIS OSRM, sailing over Eurostat's sea-lane network, flying on a great circle.
// Every function returns { latlngs: [[lat, lng], ...] (longitudes unwrapped), meters, seconds, note? }.
import { ROUTE_URLS, ROUTE_LIMITS_KM, SAIL_KNOTS, SHIP_KNOTS, SAIL_MAX_CONNECTOR_KM, FLY_KMH, FLY_OVERHEAD_MIN } from './config.js';

const R_KM = 6371.0088;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export class RouteError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function distanceKm(a, b) {
  const [la1, lo1] = a, [la2, lo2] = b;
  const dla = rad(la2 - la1), dlo = rad(lo2 - lo1);
  const h = Math.sin(dla / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(dlo / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Shift each longitude by ±360 so consecutive points never jump more than 180° (draws across the date line).
export function unwrap(latlngs) {
  const out = [];
  let prev = null;
  for (const [lat, lng0] of latlngs) {
    let lng = lng0;
    if (prev !== null) {
      while (lng - prev > 180) lng -= 360;
      while (lng - prev < -180) lng += 360;
    }
    out.push([lat, lng]);
    prev = lng;
  }
  return out;
}

/** Wrap a longitude into [-180, 180]. */
export function wrapLng(lng) {
  const w = ((((lng + 180) % 360) + 360) % 360) - 180;
  return w === -180 && lng > 0 ? 180 : w;
}

/**
 * Cut an unwrapped line where it crosses the date line, so every piece stays inside the map's ±180° bounds.
 * Returns an array of pieces (each [[lat, lng], ...] with |lng| <= 180).
 */
export function splitAntimeridian(latlngs) {
  if (!latlngs.length) return [];
  const pieces = [];
  let shift = -360 * Math.floor((latlngs[0][1] + 180) / 360); // brings the first point into range
  let cur = [];
  for (let i = 0; i < latlngs.length; i++) {
    const [lat, raw] = latlngs[i];
    let lng = raw + shift;
    if (i > 0 && (lng > 180 || lng < -180)) {
      const [plat, praw] = latlngs[i - 1];
      const plng = praw + shift;
      const edge = lng > 180 ? 180 : -180;
      const t = (edge - plng) / (lng - plng);
      const clat = plat + (lat - plat) * t;
      cur.push([clat, edge]);
      pieces.push(cur);
      shift += lng > 180 ? -360 : 360;
      lng = raw + shift;
      cur = [[clat, -edge]];
    }
    cur.push([lat, lng]);
  }
  pieces.push(cur);
  return pieces.filter((p) => p.length >= 2);
}

/** Douglas–Peucker in Web Mercator until the line has at most maxPoints points. */
export function simplifyLine(latlngs, maxPoints) {
  if (latlngs.length <= maxPoints) return latlngs;
  const merc = latlngs.map(([lat, lng]) => {
    const la = Math.max(-85, Math.min(85, lat));
    return [lng, deg(Math.log(Math.tan(Math.PI / 4 + rad(la) / 2)))];
  });
  let tol = 1e-4; // degrees-ish
  for (;;) {
    const keep = new Uint8Array(merc.length);
    keep[0] = keep[merc.length - 1] = 1;
    const stack = [[0, merc.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      const [x1, y1] = merc[i], [x2, y2] = merc[j];
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
      let best = -1, bestD = tol * tol;
      for (let k = i + 1; k < j; k++) {
        const [x, y] = merc[k];
        let t = len2 ? ((x - x1) * dx + (y - y1) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const ex = x1 + t * dx - x, ey = y1 + t * dy - y, d = ex * ex + ey * ey;
        if (d > bestD) { bestD = d; best = k; }
      }
      if (best > 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
    }
    const out = latlngs.filter((_, k) => keep[k]);
    if (out.length <= maxPoints) return out;
    tol *= 2;
  }
}

// ---- Fly ---------------------------------------------------------------
export function flyRoute(a, b0, n = 128) {
  // Exactly opposite points have no single great circle: nudge the end a hair.
  const b = distanceKm(a, b0) > 20000 ? [b0[0] + 0.01, b0[1] + 0.01] : b0;
  const km = distanceKm(a, b);
  const toVec = ([lat, lng]) => [Math.cos(rad(lat)) * Math.cos(rad(lng)), Math.cos(rad(lat)) * Math.sin(rad(lng)), Math.sin(rad(lat))];
  const va = toVec(a), vb = toVec(b);
  const omega = km / R_KM;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let x, y, z;
    if (omega < 1e-9) [x, y, z] = va;
    else {
      const s1 = Math.sin((1 - t) * omega) / Math.sin(omega), s2 = Math.sin(t * omega) / Math.sin(omega);
      x = s1 * va[0] + s2 * vb[0]; y = s1 * va[1] + s2 * vb[1]; z = s1 * va[2] + s2 * vb[2];
    }
    pts.push([Math.max(-85, Math.min(85, deg(Math.atan2(z, Math.hypot(x, y))))), deg(Math.atan2(y, x))]);
  }
  pts[0] = [a[0], a[1]];
  pts[n] = [b[0], b[1]];
  return { latlngs: unwrap(pts), meters: km * 1000, seconds: (km / FLY_KMH) * 3600 + FLY_OVERHEAD_MIN * 60 };
}

// ---- Road / walk / bike (OSRM, FOSSGIS servers: max 1 request per second) -------------
let lastOsrm = 0;
export async function roadRoute(mode, a, b, { signal } = {}) {
  const limit = ROUTE_LIMITS_KM[mode];
  const straight = distanceKm(a, b);
  if (straight > limit) throw new RouteError('toofar', mode === 'car' ? 'That’s too far for driving directions. Try ✈️ Fly or ⛵ Sail.' : 'That’s much too far to walk! Try 🚗 Car or ✈️ Fly.');
  const wait = lastOsrm + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastOsrm = Date.now();
  const overview = straight < 300 ? 'full' : 'simplified';
  const url = `${ROUTE_URLS[mode]}/${a[1].toFixed(6)},${a[0].toFixed(6)};${b[1].toFixed(6)},${b[0].toFixed(6)}?overview=${overview}&geometries=geojson&alternatives=false&steps=false`;
  let res;
  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new RouteError('network', 'Couldn’t reach the directions service. Are you online?');
  }
  let data = null;
  try { data = await res.json(); } catch { /* fallthrough */ }
  if (!data || data.code !== 'Ok' || !data.routes || !data.routes.length) {
    const code = data && data.code;
    if (code === 'NoRoute' || code === 'NoSegment') throw new RouteError('noroute', 'There’s no road (or path) between those places. Try ⛵ Sail or ✈️ Fly.');
    if (res.status === 429) throw new RouteError('busy', 'The directions service is busy. Wait a moment and try again.');
    throw new RouteError('failed', 'Couldn’t get directions right now. Try again in a moment.');
  }
  const r = data.routes[0];
  const coords = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  // OSRM snaps to the nearest road; join the exact start/end so the line touches the pins.
  if (distanceKm(coords[0], a) > 0.01) coords.unshift([a[0], a[1]]);
  if (distanceKm(coords[coords.length - 1], b) > 0.01) coords.push([b[0], b[1]]);
  return { latlngs: unwrap(coords), meters: r.distance, seconds: r.duration };
}

// ---- Sail (A* over the sea-lane graph) ------------------------------------
let graphPromise = null;
export function loadSeaGraph(url = new URL('../data/marnet.json', import.meta.url).href) {
  if (!graphPromise) {
    graphPromise = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`sea lanes ${r.status}`);
      return r.json();
    }).then(buildGraph).catch((e) => { graphPromise = null; throw new RouteError('network', 'Couldn’t load the sea lanes. Are you online?'); });
  }
  return graphPromise;
}

function buildGraph(raw) {
  const n = raw.n.length / 2;
  const lat = new Float64Array(n), lng = new Float64Array(n);
  for (let i = 0; i < n; i++) { lng[i] = raw.n[2 * i]; lat[i] = raw.n[2 * i + 1]; }
  const adj = Array.from({ length: n }, () => []);
  raw.e.forEach(([a, b, w], ei) => { adj[a].push(b, w / 10, ei); adj[b].push(a, w / 10, ei); });
  return { n, lat, lng, adj, edges: raw.e };
}

function nearestNode(g, p) {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < g.n; i++) {
    // cheap equirectangular prefilter, exact check for close ones
    const dLat = g.lat[i] - p[0];
    let dLng = Math.abs(g.lng[i] - p[1]); if (dLng > 180) dLng = 360 - dLng;
    const approx = dLat * dLat + (dLng * Math.cos(rad(p[0]))) ** 2;
    if (approx > bestD * 1.2 + 1) continue;
    const d = distanceKm([g.lat[i], g.lng[i]], p);
    if (d < bestD) { bestD = d; best = i; }
    if (approx < bestD) bestD = Math.min(bestD, d);
  }
  return best;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export async function seaRoute(a, b) {
  const g = await loadSeaGraph();
  const s = nearestNode(g, a), t = nearestNode(g, b);
  const sP = [g.lat[s], g.lng[s]], tP = [g.lat[t], g.lng[t]];
  const farA = distanceKm(a, sP) > SAIL_MAX_CONNECTOR_KM, farB = distanceKm(b, tP) > SAIL_MAX_CONNECTOR_KM;
  if (farA || farB) {
    throw new RouteError('inland', `${farA && farB ? 'Both places are' : farA ? 'The start is' : 'The end is'} far from the sea. Pick a port or a place on the coast.`);
  }
  const dist = new Float64Array(g.n).fill(Infinity);
  const prevNode = new Int32Array(g.n).fill(-1), prevEdge = new Int32Array(g.n).fill(-1);
  const done = new Uint8Array(g.n);
  const h = (i) => distanceKm([g.lat[i], g.lng[i]], tP) * 0.999;
  dist[s] = 0;
  const heap = new Heap(); heap.push(h(s), s);
  while (heap.size) {
    const u = heap.pop();
    if (done[u]) continue;
    done[u] = 1;
    if (u === t) break;
    const list = g.adj[u];
    for (let j = 0; j < list.length; j += 3) {
      const v = list[j], nd = dist[u] + list[j + 1];
      if (nd < dist[v]) { dist[v] = nd; prevNode[v] = u; prevEdge[v] = list[j + 2]; heap.push(nd + h(v), v); }
    }
  }
  if (!Number.isFinite(dist[t])) throw new RouteError('noroute', 'Couldn’t find a way by sea between those places.');
  // Rebuild geometry from edges (edge interior points are stored a→b; reverse when walked b→a).
  const seq = [];
  for (let v = t; v !== s; v = prevNode[v]) seq.push(v);
  seq.reverse();
  const pts = [[a[0], a[1]], sP];
  let u = s;
  for (const v of seq) {
    const [ea, , , , interior] = g.edges[prevEdge[v]];
    const mid = [];
    for (let i = 0; i < interior.length; i += 2) mid.push([interior[i + 1], interior[i]]);
    if (ea !== u) mid.reverse();
    pts.push(...mid, [g.lat[v], g.lng[v]]);
    u = v;
  }
  pts.push([b[0], b[1]]);
  const latlngs = unwrap(pts);
  let km = 0;
  for (let i = 1; i < latlngs.length; i++) km += distanceKm(latlngs[i - 1], latlngs[i]);
  const kmh = (kn) => kn * 1.852;
  return {
    latlngs,
    meters: km * 1000,
    seconds: (km / kmh(SAIL_KNOTS)) * 3600,
    shipSeconds: (km / kmh(SHIP_KNOTS)) * 3600,
    connectorKm: distanceKm(a, sP) + distanceKm(tP, b),
  };
}

// ---- Formatting ---------------------------------------------------------
export function formatDuration(s) {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return `${min} min`;
  const h = min / 60;
  if (h < 24) { const hh = Math.floor(h), mm = Math.round(min - hh * 60); return mm ? `${hh} h ${mm} min` : `${hh} h`; }
  const d = h / 24;
  const n = d < 10 ? Math.round(d * 10) / 10 : Math.round(d);
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}
