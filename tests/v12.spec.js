// v1.2: layers (terrain, roads, names), countries in history, richer search, directions (car, walk, sail, fly).
const { test, expect, devices } = require('@playwright/test');
const { openApp, state, setTool, sleep } = require('./helpers');

const pt = (page, kind, id, x, y, type = 'touch') =>
  page.evaluate(([k, id, x, y, t]) => window.__pt[k](id, x, y, t), [kind, id, x, y, type]);
const tap = async (page, x, y) => { await pt(page, 'down', 1, x, y); await pt(page, 'up', 1, x, y); };
const exportOk = (page) => page.evaluate(async () => {
  const { exportPng } = await import('./js/exporter.js');
  const ed = window.__md.editor;
  const r = await exportPng(ed.mv, ed.doc.items);
  return r.blob.size > 1000 && !r.fallback;
});
const route = (page) => page.evaluate(() => {
  const r = window.__md.editor.directions.route;
  return r && { meters: r.meters, n: r.latlngs.length, pieces: r.pieces.length };
});
async function directions(page, from, to, mode) {
  if (!(await page.locator('[data-panel="directions"]').isVisible())) await page.click('[data-act="route"]');
  await page.fill('[data-field="from"]', from);
  await page.fill('[data-field="to"]', to);
  await page.click(`[data-mode="${mode}"]`);
  await page.click('[data-act="dir-go"]');
}

test.describe('v1.2', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('layers: terrain base plus roads and names overlays, saved with the map and exported', async ({ page }) => {
    await page.click('[data-act="layers"]');
    await page.click('[data-base="terrain"]');
    await page.click('[data-overlay="roads"]');
    await page.click('[data-overlay="places"]');
    const doc = await page.evaluate(() => { const d = window.__md.editor.doc; return { base: d.base, overlays: d.overlays }; });
    expect(doc).toEqual({ base: 'terrain', overlays: { roads: true, places: true } });
    await expect(page.locator('.leaflet-overlays-pane .leaflet-layer')).toHaveCount(2);
    await expect(page.locator('img.leaflet-tile[src*="World_Terrain_Base"]').first()).toBeAttached();
    await expect(page.locator('img.leaflet-tile[src*="World_Transportation"]').first()).toBeAttached();
    await page.click('[data-overlay="roads"]');
    await expect(page.locator('.leaflet-overlays-pane .leaflet-layer')).toHaveCount(1);
    await sleep(300);
    expect(await exportOk(page)).toBe(true);
  });

  test('countries in history: load, labels, travel in time, tap a country, turn off', async ({ page }) => {
    await page.click('[data-act="layers"]');
    await page.click('[data-overlay="places"]');
    await page.click('[data-act="history"]');
    await expect(page.locator('.md-hist-label', { hasText: 'Testland 1914' })).toBeVisible();
    expect(await page.evaluate(() => window.__md.editor.doc.base)).toBe('terrain'); // street swaps to plain terrain
    await expect(page.locator('[data-overlay="places"]')).toBeDisabled();
    await expect(page.locator('.leaflet-overlays-pane .leaflet-layer')).toHaveCount(0); // today's names rest
    await expect(page.locator('.leaflet-control-attribution')).toContainText('historical-basemaps');
    await expect(page.locator('[data-role="year"]')).toHaveText('1914');
    // Quick arrow taps skip the years in between (1900 is never downloaded).
    await page.click('[data-act="year-prev"]');
    await page.click('[data-act="year-prev"]');
    await expect(page.locator('[data-role="year"]')).toHaveText('1880');
    await expect(page.locator('.md-hist-label', { hasText: 'Testland 1880' })).toBeVisible();
    expect(page.__requests.some((u) => u.includes('world_1900'))).toBe(false);
    // The slider reaches BC years.
    await page.evaluate(() => {
      const s = document.querySelector('[data-role="year-slider"]');
      s.value = '9';
      s.dispatchEvent(new Event('input'));
      s.dispatchEvent(new Event('change'));
    });
    await expect(page.locator('[data-role="year"]')).toHaveText('700 BC');
    await expect(page.locator('.md-hist-label', { hasText: 'Testland bc700' })).toBeVisible();
    expect(await page.evaluate(() => window.__md.editor.doc.history)).toEqual({ on: true, year: -700 });
    // Tap a country in Move to hear its name.
    await page.click('[data-act="layers"]');
    const p = await page.evaluate(() => { const q = window.__md.map.latLngToContainerPoint([38, -100]); return [q.x, q.y]; });
    await tap(page, p[0], p[1]);
    await expect(page.locator('#toast')).toHaveText('Testland bc700 · 700 BC');
    await sleep(200);
    expect(await exportOk(page)).toBe(true);
    // Off again: labels go, street and today's names come back.
    await page.click('[data-act="layers"]');
    await page.click('[data-act="history"]');
    await expect(page.locator('.md-hist-label')).toHaveCount(0);
    expect(await page.evaluate(() => window.__md.editor.doc.base)).toBe('street');
    await expect(page.locator('.leaflet-overlays-pane .leaflet-layer')).toHaveCount(1);
  });

  test('search results say what kind of place they are; countries fit on screen', async ({ page }) => {
    await page.click('[data-act="find"]');
    await page.fill('.find input', 'Paris');
    await page.click('[data-act="find-go"]');
    await expect(page.locator('.find .result .kind').first()).toHaveText('Landmark');
    await expect(page.locator('.find .result .kind').nth(1)).toHaveText('Town');
    await expect(page.locator('.find .result .r-detail').first()).toHaveText('Paris, France');
    await page.fill('.find input', 'Italy');
    await page.click('[data-act="find-go"]');
    await expect(page.locator('.find .result .kind')).toHaveText('Country');
    await page.click('.find .result');
    await page.waitForFunction(() => { const m = window.__md.map, c = m.getCenter(); return Math.abs(c.lat - 41.15) < 1.5 && Math.abs(c.lng - 12.7) < 1.5 && m.getZoom() >= 5; }, null, { timeout: 6000 });
    // France's box spans the globe (overseas islands), so we centre on France instead of the whole world.
    await page.click('[data-act="find"]');
    await page.fill('.find input', 'France');
    await page.click('[data-act="find-go"]');
    await page.click('.find .result');
    await page.waitForFunction(() => { const m = window.__md.map, c = m.getCenter(); return Math.abs(c.lat - 46.6) < 0.5 && Math.abs(c.lng - 1.88) < 0.5 && m.getZoom() === 4; }, null, { timeout: 6000 });
  });

  test('directions by car: preview with attribution, then one undo step on the map', async ({ page }) => {
    await directions(page, 'London', 'Oxford', 'car');
    await expect(page.locator('[data-chip="route"]')).toBeVisible();
    await expect(page.locator('[data-chip="route"] .chip-main')).toContainText('🚗');
    await expect(page.locator('[data-chip="route"] .chip-main')).toContainText('driving');
    expect(page.__requests.some((u) => u.includes('routed-car'))).toBe(true);
    await expect(page.locator('.leaflet-control-attribution')).toContainText('FOSSGIS');
    await expect(page.locator('[data-panel="directions"]')).toBeHidden();
    await page.click('[data-act="route-add"]');
    const s = await state(page);
    expect(s.items.map((i) => i.t)).toEqual(['stroke', 'sticker', 'sticker']);
    expect(s.items[0].pts.length).toBeGreaterThanOrEqual(3);
    expect(s.history.undo).toBe(1);
    await page.click('[data-act="undo"]');
    expect((await state(page)).items).toHaveLength(0);
    await expect(page.locator('.leaflet-control-attribution')).not.toContainText('FOSSGIS');
  });

  test('walking directions, and a name that matches several places asks which one', async ({ page }) => {
    await directions(page, 'London', 'Paris', 'foot');
    await expect(page.locator('.dir-status')).toContainText('Which “Paris” for the finish?');
    await page.click('.dir-status .result >> nth=0');
    await expect(page.locator('[data-chip="route"] .chip-main')).toContainText('walking');
    expect(page.__requests.some((u) => u.includes('routed-foot'))).toBe(true);
    await page.click('[data-act="route"]');
    await expect(page.locator('[data-field="to"]')).toHaveValue('Eiffel Tower, France');
    // Too far to walk.
    await directions(page, 'London', 'Tokyo', 'foot');
    await expect(page.locator('.dir-status')).toContainText('too far to walk');
  });

  test('no road across the ocean says so', async ({ page }) => {
    const code = await page.evaluate(async () => {
      const { roadRoute } = await import('./js/routing.js');
      try { await roadRoute('car', [40.7, -74], [45, -20]); return 'ok'; } catch (e) { return e.code; }
    });
    expect(code).toBe('noroute');
  });

  test('sailing follows the sea lanes; an inland start is refused', async ({ page }) => {
    await directions(page, 'New York', 'London', 'sail');
    await expect(page.locator('[data-chip="route"] .chip-main')).toContainText('by sailboat');
    const r = await route(page);
    expect(r.meters).toBeGreaterThan(5500e3);
    expect(r.meters).toBeLessThan(7500e3);
    expect(r.n).toBeGreaterThan(10);
    await page.click('[data-act="route-add"]');
    const s = await state(page);
    expect(s.items.filter((i) => i.t === 'stroke').every((i) => i.dash)).toBe(true);
    await directions(page, 'Denver', 'London', 'sail');
    await expect(page.locator('.dir-status')).toContainText('far from the sea');
  });

  test('flying across the Pacific is drawn on both sides of the date line', async ({ page }) => {
    await directions(page, 'Los Angeles', 'Tokyo', 'fly');
    await expect(page.locator('[data-chip="route"] .chip-main')).toContainText('flying');
    expect((await route(page)).pieces).toBe(2);
    await page.click('[data-act="route-add"]');
    const strokes = (await state(page)).items.filter((i) => i.t === 'stroke');
    expect(strokes).toHaveLength(2);
    expect(strokes.every((i) => i.pts.every(([lat, lng]) => Math.abs(lng) <= 180 && Math.abs(lat) <= 85))).toBe(true);
    // Units follow the measure setting.
    const txt = await page.evaluate(() => { const d = window.__md.editor.directions; return d.chipText.textContent; });
    expect(txt === '' || /km|miles/.test(txt)).toBe(true);
  });

  test('"Tap map" picks a point, then returns to the panel and the previous tool', async ({ page }) => {
    await setTool(page, 'pen');
    await page.click('[data-act="route"]');
    await page.click('[data-act="from-pick"]');
    await expect(page.locator('[data-chip="pick"]')).toBeVisible();
    expect((await state(page)).tool).toBe('hand');
    await tap(page, 400, 300);
    await expect(page.locator('[data-panel="directions"]')).toBeVisible();
    await expect(page.locator('[data-field="from"]')).toHaveValue('Point on the map');
    expect((await state(page)).tool).toBe('pen');
    expect((await state(page)).items).toHaveLength(0);
  });

  test('Directions starts from the last place found with Find', async ({ page }) => {
    await page.click('[data-act="find"]');
    await page.fill('.find input', 'London');
    await page.click('[data-act="find-go"]');
    await page.click('.find .result');
    await page.click('[data-act="route"]');
    await expect(page.locator('[data-field="from"]')).toHaveValue('London, United Kingdom');
  });

  test('restore keeps valid layer settings and repairs odd ones', async ({ page }) => {
    const fs = require('fs'), path = require('path');
    const file = path.join(test.info().outputDir, 'layers.mapdoodle.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const view = { lat: 40, lng: -100, zoom: 4 };
    fs.writeFileSync(file, JSON.stringify({ app: 'map-doodle', version: 2, maps: [
      { id: 'm_h', name: 'Hist', view, items: [], base: 'terrain', overlays: { roads: true, places: 'yes' }, history: { on: true, year: 1913 } },
      { id: 'm_o', name: 'Odd', view, items: [], base: '<b>', overlays: 5, history: 'x', extra: '<script>' },
    ] }));
    await page.click('[data-act="maps"]');
    await page.setInputFiles('.gallery input[type=file]', file);
    await expect(page.locator('.card[data-map]', { hasText: 'Odd' })).toHaveCount(1);
    const docs = await page.evaluate(async () => {
      const pick = (d) => ({ base: d.base, overlays: d.overlays, history: d.history, extra: d.extra });
      return [pick(await window.__md.store.getMap('m_h')), pick(await window.__md.store.getMap('m_o'))];
    });
    expect(docs[0]).toEqual({ base: 'terrain', overlays: { roads: true, places: false }, history: { on: true, year: 1914 } });
    expect(docs[1]).toEqual({ base: 'street', overlays: { roads: false, places: false }, history: { on: false, year: 1914 } });
  });
});

test.describe('v1.2 review fixes', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('going back to the year on screen cancels the other download', async ({ page }) => {
    await page.click('[data-act="layers"]');
    await page.click('[data-act="history"]');
    await expect(page.locator('.md-hist-label', { hasText: 'Testland 1914' })).toBeVisible();
    // Slow the next download down so we can change our mind while it is on its way.
    await page.route(/world_1920/, async (route) => { await sleep(1500); route.fallback(); });
    await page.click('[data-act="year-next"]');
    await sleep(500); // past the arrow pause: 1920 starts downloading
    await page.click('[data-act="year-prev"]');
    await sleep(2200);
    await expect(page.locator('[data-role="year"]')).toHaveText('1914');
    await expect(page.locator('.md-hist-label', { hasText: 'Testland 1914' })).toBeVisible();
    expect(await page.evaluate(() => window.__md.editor.borders.year)).toBe(1914);
  });

  test('a cancelled touch or a palm before the Pencil is not a tap', async ({ page }) => {
    await page.click('[data-act="route"]');
    await page.click('[data-act="from-pick"]');
    await pt(page, 'down', 1, 300, 300);
    await pt(page, 'cancel', 1, 300, 300);
    await pt(page, 'down', 2, 320, 320);
    await pt(page, 'down', 3, 330, 330, 'pen'); // pencil lands while a palm rests
    await pt(page, 'up', 3, 330, 330, 'pen'); // …and the pencil tap picks the point
    await pt(page, 'up', 2, 320, 320);
    await expect(page.locator('[data-field="from"]')).toHaveValue('Point on the map');
    const ll = await page.evaluate(() => { const e = window.__md.editor.directions.ends.from; return [e.lat, e.lng]; });
    const want = await page.evaluate(() => { const q = window.__md.map.containerPointToLatLng([330, 330]); return [q.lat, q.lng]; });
    expect(ll[0]).toBeCloseTo(want[0], 3);
    expect(ll[1]).toBeCloseTo(want[1], 3);
    expect((await state(page)).items).toHaveLength(0); // no pencil dot
  });

  test('the routing credit stays while a road route is on the map, and is in the picture', async ({ page }) => {
    await directions(page, 'London', 'Oxford', 'car');
    await expect(page.locator('[data-chip="route"]')).toBeVisible();
    await page.click('[data-act="route-add"]');
    await expect(page.locator('.leaflet-control-attribution')).toContainText('FOSSGIS');
    expect((await state(page)).items[0].src).toBe('osrm');
    await page.click('[data-act="undo"]');
    await expect(page.locator('.leaflet-control-attribution')).not.toContainText('FOSSGIS');
  });

  test('a map whose base is "toString" still opens (on Street)', async ({ page }) => {
    const base = await page.evaluate(async () => {
      const { normalizeDoc } = await import('./js/editor.js');
      return [normalizeDoc({ base: 'toString' }).base, normalizeDoc({ base: 'constructor' }).base, normalizeDoc({ base: 'satellite' }).base];
    });
    expect(base).toEqual(['street', 'street', 'satellite']);
  });

  test('durations read naturally', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { formatDuration, flyRoute } = await import('./js/routing.js');
      const anti = flyRoute([10, 20], [-10, -160]);
      return [formatDuration(86400), formatDuration(86400 * 2.5), formatDuration(3600), anti.latlngs.every(([a, b]) => Number.isFinite(a) && Number.isFinite(b))];
    });
    expect(out).toEqual(['1 day', '2.5 days', '1 h', true]);
  });
});

test.describe('v1.3 find on this map', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  const pinCenters = (page) => page.evaluate(() => [...document.querySelectorAll('.md-pin')].map((p) => {
    const r = p.getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect();
    return [r.left + r.width / 2 - m.left, r.top + r.height / 2 - m.top, p.textContent];
  }));

  test('churches on this map: pins with the right emoji, tap one, keep it with its name, keep the rest', async ({ page }) => {
    await page.click('[data-act="find"]');
    await page.click('[data-cat="church"]');
    await expect(page.locator('.find .results')).toContainText('Zoom in closer');
    await page.evaluate(() => window.__md.map.setView([51.5, -0.12], 14, { animate: false }));
    await page.click('[data-cat="church"]');
    await expect(page.locator('.md-pin')).toHaveCount(3);
    await expect(page.locator('[data-panel="find"], .find')).toBeHidden();
    await expect(page.locator('[data-chip="area"] .chip-main')).toHaveText('⛪ 3 churches here');
    const req = page.__requests.find((u) => u.includes('bounded=1'));
    expect(req).toContain('viewbox=');
    expect(req).toContain('accept-language=en');
    const pins = await pinCenters(page);
    expect(pins.map((p) => p[2]).sort()).toEqual(['⛪', '⛪', '🕌']);
    const mosque = pins.find((p) => p[2] === '🕌');
    await tap(page, mosque[0] + 5, mosque[1] - 4);
    await expect(page.locator('[data-chip="area-one"]')).toContainText('Central Mosque');
    await page.click('[data-act="area-keep-one"]');
    let s = await state(page);
    expect(s.items.map((i) => i.t)).toEqual(['sticker', 'text']);
    expect(s.items[0].emoji).toBe('🕌');
    expect(s.items[1].text).toBe('Central Mosque');
    await expect(page.locator('.md-pin')).toHaveCount(2);
    await expect(page.locator('[data-chip="area"] .chip-main')).toHaveText('⛪ 2 churches here');
    await page.click('[data-act="area-keep"]');
    s = await state(page);
    expect(s.items).toHaveLength(4);
    expect(s.history.undo).toBe(2);
    await expect(page.locator('.md-pin')).toHaveCount(0);
    await page.click('[data-act="undo"]');
    expect((await state(page)).items).toHaveLength(2);
  });

  test('40 results say "zoom in for more"; Search here wakes up after the map moves', async ({ page }) => {
    await page.evaluate(() => window.__md.map.setView([51.5, -0.12], 14, { animate: false }));
    await page.click('[data-act="find"]');
    await page.click('[data-cat="restaurant"]');
    await expect(page.locator('.md-pin')).toHaveCount(40);
    await expect(page.locator('[data-chip="area"] .chip-main')).toHaveText('🍽️ 40+ restaurants · zoom in for more');
    await expect(page.locator('[data-act="area-again"]')).toBeDisabled();
    await page.evaluate(() => window.__md.map.panBy([200, 0], { animate: false }));
    await expect(page.locator('[data-act="area-again"]')).toBeEnabled();
    await page.click('[data-act="area-clear"]');
    await expect(page.locator('.md-pin')).toHaveCount(0);
  });

  test('typed words search this map too; nothing found and empty box explain themselves', async ({ page }) => {
    await page.evaluate(() => window.__md.map.setView([51.5, -0.12], 14, { animate: false }));
    await page.click('[data-act="find"]');
    await page.click('[data-act="find-here"]');
    await expect(page.locator('.find .results')).toContainText('Type what to look for');
    await page.fill('.find input', 'castle');
    await page.click('[data-act="find-here"]');
    await expect(page.locator('.find .results')).toContainText('No “castle” found on this part of the map');
    const req = page.__requests.filter((u) => u.includes('bounded=1')).pop();
    expect(req).not.toContain('accept-language');
  });

  test('showing pins switches to Move; tapping categories quickly sends only the last search', async ({ page }) => {
    await setTool(page, 'pen');
    await page.evaluate(() => window.__md.map.setView([51.5, -0.12], 14, { animate: false }));
    // Three quick taps, before the first answer is back.
    await page.evaluate(() => {
      const ed = window.__md.editor;
      ed.findHere({ q: 'restaurant', label: 'Restaurants', emoji: '🍽️' });
      ed.findHere({ q: 'cafe', label: 'Cafés', emoji: '☕' });
      ed.findHere({ q: 'church', label: 'Churches', emoji: '⛪' });
    });
    await expect(page.locator('[data-chip="area"] .chip-main')).toHaveText('⛪ 3 churches here');
    await expect(page.locator('.md-pin')).toHaveCount(3);
    expect((await state(page)).tool).toBe('hand');
    const sent = page.__requests.filter((u) => u.includes('bounded=1'));
    expect(sent.some((u) => u.includes('q=church'))).toBe(true);
    expect(sent.some((u) => u.includes('q=cafe'))).toBe(false); // superseded while waiting its turn
  });

  test('odd OSM types never become a pin emoji', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const { emojiFor } = await import('./js/areasearch.js');
      return [emojiFor({ type: 'constructor', category: '__proto__' }), emojiFor({ type: 'place_of_worship', religion: 'toString' }), emojiFor({ type: 'cafe' }, '⛪')];
    });
    expect(out).toEqual(['📍', '🛐', '☕']);
  });

  test('pins are cleared when another map opens', async ({ page }) => {
    await page.evaluate(() => window.__md.map.setView([51.5, -0.12], 14, { animate: false }));
    await page.click('[data-act="find"]');
    await page.click('[data-cat="church"]');
    await expect(page.locator('.md-pin')).toHaveCount(3);
    await page.click('[data-act="maps"]');
    await expect(page.locator('.md-pin')).toHaveCount(0);
  });
});

test('top bar fits, and the Layers and Directions panels fit on screen @portrait', async ({ page }, info) => {
  await openApp(page);
  const over = await page.evaluate(() => { const t = document.querySelector('.topbar'); return t.scrollWidth - t.clientWidth; });
  expect(over).toBeLessThanOrEqual(0);
  for (const [act, sel] of [['layers', '.layerpop'], ['route', '.directions'], ['find', '.find']]) {
    await page.click(`[data-act="${act}"]`);
    if (act === 'layers') await page.click('[data-act="history"]');
    const r = await page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight }; }, sel);
    expect(r.l).toBeGreaterThanOrEqual(0);
    expect(r.r).toBeLessThanOrEqual(r.w);
    expect(r.b).toBeLessThanOrEqual(r.h);
    const small = await page.evaluate((s) => [...document.querySelectorAll(`${s} button, ${s} input`)].filter((e) => {
      const b = e.getBoundingClientRect();
      return (b.width || b.height) && (b.width < 55.5 || b.height < 55.5);
    }).map((e) => e.getAttribute('aria-label') || e.className), sel);
    expect(small).toEqual([]);
    await page.screenshot({ path: `test-results/v12-${act}-${info.project.name}.png` });
    await page.click(`[data-act="${act}"]`);
  }
});

test('iPad mini landscape: the top bar still fits', async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices['iPad Mini landscape'] });
  const page = await ctx.newPage();
  await openApp(page);
  const over = await page.evaluate(() => { const t = document.querySelector('.topbar'); return t.scrollWidth - t.clientWidth; });
  expect(over).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/v12-ipad-mini.png' });
  await ctx.close();
});
