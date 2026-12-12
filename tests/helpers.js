const path = require('path');
const fs = require('fs');

const TILE = fs.readFileSync(path.join(__dirname, 'fixtures', 'tile.png'));
const SEARCH = JSON.stringify([
  { display_name: 'Eiffel Tower, Paris, France', lat: '48.8582599', lon: '2.2945006', boundingbox: ['48.8574753', '48.8590453', '2.2933119', '2.2956897'] },
  { display_name: 'Paris, Texas, USA', lat: '33.6609', lon: '-95.5555', boundingbox: ['33.6', '33.7', '-95.6', '-95.5'] },
]);

/** Route all third-party traffic to fixtures; record any unexpected hosts. */
async function routeNetwork(page) {
  const external = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const url = route.request().url();
    if (/tile\.openstreetmap\.org|arcgisonline\.com/.test(url)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: TILE, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (/nominatim\.openstreetmap\.org/.test(url)) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: SEARCH, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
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
