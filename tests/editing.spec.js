const { test, expect } = require('@playwright/test');
const { openApp, drag, setTool, state, sleep, installPointerHelper } = require('./helpers');

const pt = (page, kind, id, x, y, type = 'touch') =>
  page.evaluate(([k, id, x, y, t]) => window.__pt[k](id, x, y, t), [kind, id, x, y, type]);

test.describe('editing', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('6. eraser removes only the hit stroke; undo restores; redo removes', async ({ page }) => {
    await setTool(page, 'pen');
    await drag(page, { from: [200, 200], to: [500, 200] });
    await drag(page, { from: [200, 500], to: [500, 500] });
    await setTool(page, 'eraser');
    await drag(page, { from: [350, 150], to: [350, 250] });
    let s = await state(page);
    expect(s.items).toHaveLength(1);
    expect(s.items[0].pts[0][0]).toBeLessThan((await page.evaluate(() => window.__md.map.containerPointToLatLng([200, 300]).lat)));
    await page.click('[data-act="undo"]');
    s = await state(page);
    expect(s.items).toHaveLength(2);
    await page.click('[data-act="redo"]');
    expect((await state(page)).items).toHaveLength(1);
  });

  test('one eraser drag across several strokes is one undo step', async ({ page }) => {
    await setTool(page, 'pen');
    for (const y of [200, 300, 400]) await drag(page, { from: [200, y], to: [500, y] });
    await setTool(page, 'eraser');
    await drag(page, { from: [350, 150], to: [350, 450], steps: 20 });
    expect((await state(page)).items).toHaveLength(0);
    await page.click('[data-act="undo"]');
    expect((await state(page)).items).toHaveLength(3);
  });

  test('7. clear asks first; keep keeps; clear can be undone', async ({ page }) => {
    await setTool(page, 'pen');
    await drag(page, { from: [200, 200], to: [500, 300] });
    await drag(page, { from: [200, 400], to: [500, 500] });
    await page.click('[data-act="clear"]');
    await page.click('.dialog [data-role="no"]');
    expect((await state(page)).items).toHaveLength(2);
    await page.click('[data-act="clear"]');
    await page.click('.dialog [data-role="yes"]');
    expect((await state(page)).items).toHaveLength(0);
    await page.click('[data-act="undo"]');
    expect((await state(page)).items).toHaveLength(2);
  });

  test('stickers: pick from the popover and tap to place', async ({ page }) => {
    await setTool(page, 'sticker'); // opens the picker
    await page.click('[data-set="Nature"]');
    await page.click('[data-stamp="🌲"]');
    await pt(page, 'down', 1, 400, 300);
    await pt(page, 'up', 1, 400, 300);
    const s = await state(page);
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ t: 'sticker', emoji: '🌲' });
    await expect(page.locator('.md-sticker')).toHaveCount(1);
  });

  test('colour and width apply to new strokes and select the pen', async ({ page }) => {
    await setTool(page, 'hand');
    await page.click('[data-color="#1e88e5"]');
    await page.click('[data-width="16"]');
    expect((await state(page)).tool).toBe('pen');
    await drag(page, { from: [200, 200], to: [400, 300] });
    expect((await state(page)).items[0]).toMatchObject({ color: '#1e88e5', width: 16 });
  });

  test('undo history holds at least 100 steps', async ({ page }) => {
    await setTool(page, 'pen');
    await page.evaluate(() => {
      const ed = window.__md.editor;
      for (let i = 0; i < 105; i++) ed.commit({ type: 'add', items: [{ id: 'k' + i, t: 'stroke', color: '#000', width: 4, z: 4, pts: [[40, -100 + i * 0.1]] }] });
    });
    for (let i = 0; i < 100; i++) await page.evaluate(() => window.__md.editor.undo());
    expect((await state(page)).items).toHaveLength(5);
  });

  test('8. reload restores map, view, base layer and drawing; hidden flushes at once', async ({ page }) => {
    await setTool(page, 'pen');
    await drag(page, { from: [200, 200], to: [500, 300] });
    await page.click('[data-act="layers"]');
    await page.click('[data-base="satellite"]');
    await page.click('[data-act="layers"]'); // close
    await page.click('[data-act="zoom-in"]');
    await sleep(400);
    const before = await state(page);
    // Simulate the app going to the background, then being killed immediately.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.evaluate(() => window.__md.editor.saver.writing);
    await page.reload();
    await page.waitForSelector('body.ready');
    await installPointerHelper(page);
    const after = await state(page);
    expect(after.items).toEqual(before.items);
    expect(after.view.zoom).toBe(before.view.zoom);
    expect(after.view.lat).toBeCloseTo(before.view.lat, 4);
    expect(await page.evaluate(() => window.__md.editor.doc.base)).toBe('satellite');
    await page.click('[data-act="layers"]');
    await expect(page.locator('[data-base="satellite"]')).toHaveClass(/active/);
  });

  test('9. search moves the map to the chosen place', async ({ page }) => {
    await page.click('[data-act="find"]');
    await page.fill('.find input', 'Eiffel');
    await page.click('[data-act="find-go"]');
    await page.click('.result >> nth=0');
    await page.waitForFunction(() => Math.abs(window.__md.map.getCenter().lat - 48.858) < 0.01 && window.__md.map.getZoom() === 17, null, { timeout: 5000 });
    expect((await state(page)).zoom).toBeGreaterThan(12);
  });

  test('"Me" explains plainly when location is denied', async ({ page, context }) => {
    await context.clearPermissions();
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = (_ok, err) => setTimeout(() => err({ code: 1 }), 10);
    });
    await page.click('[data-act="locate"]');
    await expect(page.locator('#toast')).toContainText('Location is turned off');
  });

  test('rename via the title', async ({ page }) => {
    await page.click('[data-act="rename"]');
    await page.fill('.dialog input', 'Treasure island');
    await page.click('.dialog [data-role="ok"]');
    await expect(page.locator('.title .name')).toHaveText('Treasure island');
  });
});
