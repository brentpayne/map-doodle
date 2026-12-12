const path = require('path');
const fs = require('fs');

const TILE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tile.png'));
let requestsGlobal = [];
const PLACES = {
  paris: [
    { name: 'Eiffel Tower', display_name: 'Eiffel Tower, Paris, France', addresstype: 'attraction', category: 'tourism', type: 'attraction', lat: '48.8582599', lon: '2.2945006', boundingbox: ['48.8574753', '48.8590453', '2.2933119', '2.2956897'] },
    { name: 'Paris', display_name: 'Paris, Texas, USA', addresstype: 'town', category: 'place', type: 'town', lat: '33.6609', lon: '-95.5555', boundingbox: ['33.6', '33.7', '-95.6', '-95.5'] },
  ],
  france: [{ name: 'France', display_name: 'France', addresstype: 'country', category: 'boundary', type: 'administrative', lat: '46.6', lon: '1.88', boundingbox: ['-50.2', '51.3', '-178.3', '172.3'] }],
  italy: [{ name: 'Italy', display_name: 'Italy', addresstype: 'country', category: 'boundary', type: 'administrative', lat: '42.6', lon: '12.67', boundingbox: ['35.2', '47.1', '6.6', '18.8'] }],
  london: [{ name: 'London', display_name: 'London, Greater London, England, United Kingdom', addresstype: 'city', category: 'place', type: 'city', lat: '51.5074', lon: '-0.1278', boundingbox: ['51.28', '51.69', '-0.51', '0.33'] }],
  'new york': [{ name: 'New York', display_name: 'New York, United States', addresstype: 'city', category: 'place', type: 'city', lat: '40.7128', lon: '-74.006', boundingbox: ['40.47', '40.92', '-74.26', '-73.70'] }],
  'los angeles': [{ name: 'Los Angeles', display_name: 'Los Angeles, California, United States', addresstype: 'city', category: 'place', type: 'city', lat: '34.0537', lon: '-118.2428', boundingbox: ['33.70', '34.34', '-118.67', '-118.15'] }],
  tokyo: [{ name: 'Tokyo', display_name: 'Tokyo, Japan', addresstype: 'city', category: 'place', type: 'city', lat: '35.6812', lon: '139.7671', boundingbox: ['35.5', '35.9', '139.5', '139.9'] }],
  denver: [{ name: 'Denver', display_name: 'Denver, Colorado, United States', addresstype: 'city', category: 'place', type: 'city', lat: '39.7392', lon: '-104.9903', boundingbox: ['39.61', '39.91', '-105.11', '-104.60'] }],
  oxford: [{ name: 'Oxford', display_name: 'Oxford, England, United Kingdom', addresstype: 'city', category: 'place', type: 'city', lat: '51.752', lon: '-1.2577', boundingbox: ['51.71', '51.80', '-1.33', '-1.18'] }],
};
// "On this map" searches: places spread inside the requested box.
const areaBody = (u, q) => {
  const [w, n, e, so] = u.searchParams.get('viewbox').split(',').map(Number);
  const at = (i, k) => ({ lat: String(so + ((n - so) * (i + 1)) / (k + 1)), lon: String(w + ((e - w) * (i + 1)) / (k + 1)) });
  if (q === 'church') {
    return JSON.stringify([
      { name: 'St Mary', display_name: 'St Mary, High Street', type: 'place_of_worship', category: 'amenity', addresstype: 'amenity', extratags: { religion: 'christian' }, ...at(0, 3) },
      { name: 'Central Mosque', display_name: 'Central Mosque, Park Road', type: 'place_of_worship', category: 'amenity', addresstype: 'amenity', extratags: { religion: 'muslim' }, ...at(1, 3) },
      { name: 'St John', display_name: 'St John, Mill Lane', type: 'place_of_worship', category: 'amenity', addresstype: 'amenity', extratags: { religion: 'christian' }, ...at(2, 3) },
    ]);
  }
  if (q === 'restaurant') return JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ name: `Diner ${i}`, display_name: `Diner ${i}, Street`, type: 'restaurant', category: 'amenity', ...at(i, 40) })));
  return '[]';
};
const searchBody = (url) => {
  const u = new URL(url);
  const q = decodeURIComponent((u.searchParams.get('q') || '')).toLowerCase().trim();
  if (u.searchParams.get('bounded') === '1') { requestsGlobal.push(url); return areaBody(u, q); }
  return JSON.stringify(PLACES[q] || PLACES.paris);
};

// Countries-in-history fixture: two named countries side by side and an unnamed area.
const box = (w, s, e, n) => [[[[w, s], [e, s], [e, n], [w, n], [w, s]]]];
const historyBody = (url) => {
  const year = (url.match(/world_(bc)?(\d+)\.geojson/) || []).slice(1).join('');
  return JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { NAME: `Testland ${year}` }, geometry: { type: 'MultiPolygon', coordinates: box(-110, 30, -90, 45) } },
    { type: 'Feature', properties: { NAME: 'Otherland' }, geometry: { type: 'MultiPolygon', coordinates: box(-90, 30, -70, 45) } },
    { type: 'Feature', properties: { NAME: null }, geometry: { type: 'MultiPolygon', coordinates: box(-110, 45, -70, 55) } },
  ] });
};

// OSRM fixture: a three-point route; "no route" when the ends are an ocean apart.
const routeBody = (url) => {
  const m = url.match(/driving\/([-\d.]+),([-\d.]+);([-\d.]+),([-\d.]+)/);
  const [, lng1, lat1, lng2, lat2] = m.map(Number);
  if (Math.abs(lng1 - lng2) > 40) return JSON.stringify({ code: 'NoRoute', message: 'Impossible route between points' });
  const mid = [(lng1 + lng2) / 2 + 0.05, (lat1 + lat2) / 2 + 0.05];
  return JSON.stringify({ code: 'Ok', routes: [{ distance: 19000, duration: 1500, geometry: { type: 'LineString', coordinates: [[lng1, lat1], mid, [lng2, lat2]] } }] });
};

/** Route all third-party traffic to fixtures; record any unexpected hosts. */
async function routeNetwork(page) {
  const external = [];
  const requests = (page.__requests = []);
  requestsGlobal = requests;
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const url = route.request().url();
    if (/tile\.openstreetmap\.org|arcgisonline\.com/.test(url)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: TILE, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (/nominatim\.openstreetmap\.org/.test(url)) return json(searchBody(url));
    if (/cdn\.jsdelivr\.net\/gh\/aourednik\/historical-basemaps/.test(url)) { requests.push(url); return json(historyBody(url)); }
    if (/routing\.openstreetmap\.de/.test(url)) { requests.push(url); return json(routeBody(url)); }
    external.push(url);
    return route.abort();
  });
  return external;
}

async function openApp(page, { query = '' } = {}) {
  const external = await routeNetwork(page);
  // No OS share sheet in tests: exercise the download/preview fallbacks instead.
  await page.addInitScript(() => { try { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); } catch {} });
  await page.goto(`/?test=1&nosw=1${query}`);
  await page.waitForSelector('body.ready');
  await installPointerHelper(page);
  return external;
}

/** window.__pt.{down,move,up,cancel}(id, x, y, type) dispatches PointerEvents on the map, x/y relative to the map. */
async function installPointerHelper(page) {
  await page.evaluate(() => {
    const map = () => document.querySelector('#map');
    const fire = (kind, id, x, y, type = 'touch') => {
      const r = map().getBoundingClientRect();
      const ev = new PointerEvent(`pointer${kind}`, {
        bubbles: true, cancelable: true, pointerId: id, pointerType: type, isPrimary: id === 1,
        clientX: r.left + x, clientY: r.top + y, button: kind === 'move' ? -1 : 0, buttons: kind === 'up' || kind === 'cancel' ? 0 : 1,
      });
      map().dispatchEvent(ev);
    };
    window.__pt = {
      down: (id, x, y, type) => fire('down', id, x, y, type),
      move: (id, x, y, type) => fire('move', id, x, y, type),
      up: (id, x, y, type) => fire('up', id, x, y, type),
      cancel: (id, x, y, type) => fire('cancel', id, x, y, type),
    };
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One-pointer drag in steps. */
async function drag(page, { id = 1, from, to, steps = 12, type = 'touch', stepMs = 16 }) {
  await page.evaluate(([id, x, y, t]) => window.__pt.down(id, x, y, t), [id, from[0], from[1], type]);
  for (let i = 1; i <= steps; i++) {
    const x = from[0] + ((to[0] - from[0]) * i) / steps;
    const y = from[1] + ((to[1] - from[1]) * i) / steps;
    await page.evaluate(([id, x, y, t]) => window.__pt.move(id, x, y, t), [id, x, y, type]);
    if (stepMs) await sleep(stepMs);
  }
  await page.evaluate(([id, x, y, t]) => window.__pt.up(id, x, y, t), [id, to[0], to[1], type]);
}

async function setTool(page, tool) {
  await page.click(`[data-tool="${tool}"]`);
}

async function state(page) {
  return page.evaluate(() => ({
    items: JSON.parse(JSON.stringify(window.__md.items)),
    tool: window.__md.tool,
    view: window.__md.view,
    zoom: window.__md.map.getZoom(),
    center: window.__md.map.getCenter(),
    history: window.__md.history,
  }));
}

async function mapSize(page) {
  return page.evaluate(() => { const r = document.querySelector('#map').getBoundingClientRect(); return { w: r.width, h: r.height }; });
}

module.exports = { openApp, drag, setTool, state, sleep, mapSize, routeNetwork, installPointerHelper };
