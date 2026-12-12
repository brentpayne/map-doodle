const { test, expect } = require('@playwright/test');
const { openApp, drag, setTool, state, sleep } = require('./helpers');

const pt = (page, kind, id, x, y, type = 'touch') =>
  page.evaluate(([k, id, x, y, t]) => window.__pt[k](id, x, y, t), [kind, id, x, y, type]);

async function screenPos(page, ll) {
  return page.evaluate((ll) => { const p = window.__md.map.latLngToContainerPoint(ll); return { x: p.x, y: p.y }; }, ll);
}

test.describe('drawing vs. moving', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('1. a stroke stays on its geography after pan and zoom', async ({ page }) => {
    await setTool(page, 'pen');
    await drag(page, { from: [300, 300], to: [500, 400] });
    const before = await state(page);
    expect(before.items).toHaveLength(1);
    const ll = before.items[0].pts[0];
    const p0 = await screenPos(page, ll);
    expect(Math.abs(p0.x - 300)).toBeLessThan(2);
    expect(Math.abs(p0.y - 300)).toBeLessThan(2);
    await page.click('[data-act="zoom-in"]');
    await sleep(400);
    await setTool(page, 'hand');
    await drag(page, { from: [400, 400], to: [500, 600] });
    const after = await state(page);
    expect(after.items[0].pts).toEqual(before.items[0].pts);
    await sleep(150); // canvas redraws on the next animation frame
    const p1 = await screenPos(page, ll);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeGreaterThan(50);
    // And the rendered map agrees: the canvas has red pixels at the projected point.
    const red = await page.evaluate(({ x, y }) => {
      const c = document.querySelector('#map canvas');
      const r = c.getBoundingClientRect(), m = document.querySelector('#map').getBoundingClientRect();
      const s = c.width / r.width;
      const d = c.getContext('2d').getImageData((x + m.left - r.left) * s, (y + m.top - r.top) * s, 1, 1).data;
      return [d[0], d[1], d[2], d[3]];
    }, p1);
    expect(red[0]).toBeGreaterThan(180);
    expect(red[1]).toBeLessThan(120);
  });

  test('2a. a quick second finger (pinch start) leaves no mark and zooms', async ({ page }) => {
    await setTool(page, 'pen');
    const z0 = (await state(page)).zoom;
    await pt(page, 'down', 1, 400, 400);
    await pt(page, 'move', 1, 404, 402);
    await pt(page, 'down', 2, 500, 400);
    for (let i = 1; i <= 10; i++) {
      await pt(page, 'move', 1, 400 - i * 15, 400);
      await pt(page, 'move', 2, 500 + i * 15, 400);
      await sleep(16);
    }
    await pt(page, 'up', 2, 650, 400);
    await pt(page, 'up', 1, 250, 400);
    await sleep(100);
    const s = await state(page);
    expect(s.items).toHaveLength(0);
    expect(s.history.undo).toBe(0);
    expect(s.zoom).toBeGreaterThan(z0);
    expect(Number.isInteger(s.zoom)).toBe(true);
  });

  test('2b. a long stroke is kept when a palm lands, then the map moves', async ({ page }) => {
    await setTool(page, 'pen');
    await pt(page, 'down', 1, 200, 200);
    for (let i = 1; i <= 20; i++) { await pt(page, 'move', 1, 200 + i * 10, 200); await sleep(16); }
    const c0 = (await state(page)).center;
    await pt(page, 'down', 2, 600, 600);
    for (let i = 1; i <= 10; i++) {
      await pt(page, 'move', 1, 400, 200 + i * 10);
      await pt(page, 'move', 2, 600, 600 + i * 10);
      await sleep(16);
    }
    await pt(page, 'up', 2, 600, 700);
    await pt(page, 'up', 1, 400, 300);
    await sleep(100);
    const s = await state(page);
    expect(s.items).toHaveLength(1);
    expect(s.center.lat).not.toBeCloseTo(c0.lat, 6);
  });

  test('3. the finger left down after a pinch does not draw', async ({ page }) => {
    await setTool(page, 'pen');
    await pt(page, 'down', 1, 400, 400);
    await pt(page, 'down', 2, 500, 400);
    await pt(page, 'move', 2, 600, 400);
    await pt(page, 'up', 2, 600, 400);
    for (let i = 1; i <= 10; i++) { await pt(page, 'move', 1, 400, 400 + i * 10); await sleep(16); }
    await pt(page, 'up', 1, 400, 500);
    const s = await state(page);
    expect(s.items).toHaveLength(0);
    // After everything lifts, drawing works again.
    await drag(page, { from: [300, 300], to: [350, 380] });
    expect((await state(page)).items).toHaveLength(1);
  });

  test('4. Apple Pencil draws in Move; touches during a pen stroke are ignored', async ({ page }) => {
    await setTool(page, 'hand');
    const c0 = (await state(page)).center;
    await pt(page, 'down', 7, 300, 300, 'pen');
    await pt(page, 'move', 7, 340, 320, 'pen');
    await pt(page, 'down', 1, 600, 600); // palm
    await pt(page, 'move', 1, 700, 700);
    for (let i = 1; i <= 10; i++) { await pt(page, 'move', 7, 340 + i * 10, 320, 'pen'); await sleep(10); }
    await pt(page, 'up', 1, 700, 700);
    await pt(page, 'up', 7, 440, 320, 'pen');
    const s = await state(page);
    expect(s.items).toHaveLength(1);
    expect(s.center.lat).toBeCloseTo(c0.lat, 6);
    expect(s.tool).toBe('hand');
  });

  test('5. Move tool pans and adds nothing', async ({ page }) => {
    await setTool(page, 'hand');
    const c0 = (await state(page)).center;
    await drag(page, { from: [500, 400], to: [300, 300] });
    const s = await state(page);
    expect(s.items).toHaveLength(0);
    expect(s.center.lng).toBeGreaterThan(c0.lng);
  });

  test('a tap with the pen makes a dot; a pointercancel on a young stroke discards it', async ({ page }) => {
    await setTool(page, 'pen');
    await pt(page, 'down', 1, 300, 300);
    await pt(page, 'up', 1, 300, 300);
    let s = await state(page);
    expect(s.items).toHaveLength(1);
    expect(s.items[0].pts).toHaveLength(1);
    await pt(page, 'down', 1, 400, 400);
    await pt(page, 'move', 1, 410, 400);
    await pt(page, 'cancel', 1, 410, 400);
    s = await state(page);
    expect(s.items).toHaveLength(1);
  });
});

test.describe('review fixes', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('palm lands before the Pencil: the palm leaves nothing, the Pencil draws', async ({ page }) => {
    await setTool(page, 'pen');
    await pt(page, 'down', 1, 600, 600); // palm
    for (let i = 1; i <= 5; i++) { await pt(page, 'move', 1, 600 + i * 10, 600); await sleep(60); }
    await pt(page, 'down', 7, 300, 300, 'pen');
    for (let i = 1; i <= 10; i++) { await pt(page, 'move', 7, 300 + i * 10, 300, 'pen'); await pt(page, 'move', 1, 650, 600 + i * 5); await sleep(10); }
    await pt(page, 'up', 7, 400, 300, 'pen');
    await pt(page, 'up', 1, 650, 650);
    const s = await state(page);
    expect(s.items).toHaveLength(1);
    const p = await screenPos(page, s.items[0].pts[0]);
    expect(Math.abs(p.x - 300)).toBeLessThan(2);
  });

  test('a lost pointerup does not wedge drawing', async ({ page }) => {
    await setTool(page, 'pen');
    await pt(page, 'down', 1, 300, 300);
    await pt(page, 'move', 1, 310, 300);
    // ... the 'up' for pointer 1 never arrives (system gesture). A new primary touch starts:
    await drag(page, { id: 5, from: [200, 500], to: [500, 500] }); // id 5 is not primary in helper; simulate primary:
    await page.evaluate(() => {
      const m = document.querySelector('#map'), r = m.getBoundingClientRect();
      const f = (k, x, y) => m.dispatchEvent(new PointerEvent('pointer' + k, { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: r.left + x, clientY: r.top + y }));
      f('down', 200, 600); for (let i = 1; i <= 10; i++) f('move', 200 + i * 30, 600); f('up', 500, 600);
    });
    const s = await state(page);
    expect(s.items.length).toBeGreaterThanOrEqual(1);
    expect(s.items.some((i) => i.pts.length >= 2 && Math.abs(i.pts[0][0] - i.pts[i.pts.length - 1][0]) < 1e-6)).toBe(true);
  });

  test('a fast eraser swipe still catches a thin line between samples', async ({ page }) => {
    await setTool(page, 'pen');
    await page.click('[data-width="4"]');
    await drag(page, { from: [400, 100], to: [400, 600] });
    await setTool(page, 'eraser');
    await drag(page, { from: [200, 300], to: [600, 300], steps: 2 }); // 200px jumps
    expect((await state(page)).items).toHaveLength(0);
  });

  test('changing colour mid-stroke keeps the stroke in the colour it was drawn', async ({ page }) => {
    await setTool(page, 'pen');
    await pt(page, 'down', 1, 200, 200);
    for (let i = 1; i <= 10; i++) { await pt(page, 'move', 1, 200 + i * 20, 200); await sleep(16); }
    await page.click('[data-color="#43a047"]');
    await pt(page, 'up', 1, 400, 200);
    const s = await state(page);
    expect(s.items[0].color).toBe('#e53935');
  });
});

test('a pinch whose fingers lift one at a time glides to a whole zoom without jumping', async ({ page }) => {
  await openApp(page);
  await setTool(page, 'pen');
  await pt(page, 'down', 1, 400, 400);
  await pt(page, 'down', 2, 500, 400);
  for (let i = 1; i <= 6; i++) { await pt(page, 'move', 1, 400 - i * 7, 400); await pt(page, 'move', 2, 500 + i * 7, 400); await sleep(16); }
  await pt(page, 'up', 2, 542, 400); // fractional zoom right now
  for (let i = 1; i <= 5; i++) { await pt(page, 'move', 1, 358 + i * 10, 400 + i * 10); await sleep(16); }
  await sleep(50);
  const under = await page.evaluate(() => { const l = window.__md.map.containerPointToLatLng([408, 450]); return [l.lat, l.lng]; });
  await pt(page, 'up', 1, 408, 450);
  await sleep(700);
  const s = await state(page);
  expect(Number.isInteger(s.zoom)).toBe(true);
  const p = await screenPos(page, under);
  expect(Math.hypot(p.x - 408, p.y - 450)).toBeLessThan(4); // the point under the finger stays under it
  expect(s.items).toHaveLength(0);
});

test('a failed save is retried even after leaving the map', async ({ page }) => {
  await openApp(page);
  await setTool(page, 'pen');
  await page.evaluate(() => {
    const s = window.__md.store; const real = s.putMap; let fails = 2;
    window.__fails = 0;
    s.putMap = (m) => (fails-- > 0 ? (window.__fails++, Promise.reject(new Error('boom'))) : real(m));
  });
  await drag(page, { from: [200, 200], to: [500, 300] });
  await page.click('[data-act="maps"]');
  await page.waitForFunction(async () => ((await window.__md.store.listMaps())[0].items || []).length === 1, null, { timeout: 10000 });
  expect(await page.evaluate(() => window.__fails)).toBe(2);
});
