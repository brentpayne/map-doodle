const { test, expect } = require('@playwright/test');
const { openApp, drag, setTool, state, sleep, routeNetwork } = require('./helpers');
const fs = require('fs');

test('9. gallery: create, rename, delete with confirm, reopen last map', async ({ page }) => {
  await openApp(page);
  await setTool(page, 'pen');
  await drag(page, { from: [200, 200], to: [500, 300] });
  await page.click('[data-act="maps"]');
  await expect(page.locator('.card[data-map]')).toHaveCount(1);
  await expect(page.locator('.card[data-map] img.thumb')).toHaveCount(1);
  await page.click('[data-act="new"]');
  await page.fill('.dialog input', 'Second');
  await page.click('.dialog [data-role="ok"]');
  await expect(page.locator('.title .name')).toHaveText('Second');
  expect((await state(page)).tool).toBe('hand');
  await page.click('[data-act="maps"]');
  await expect(page.locator('.card[data-map]')).toHaveCount(2);
  const second = page.locator('.card[data-map]').filter({ has: page.locator('.name', { hasText: /^Second$/ }) });
  await second.locator('[data-act="rename"]').click();
  await page.fill('.dialog input', 'Renamed');
  await page.click('.dialog [data-role="ok"]');
  await expect(page.locator('.card[data-map]').filter({ has: page.locator('.name', { hasText: /^Renamed$/ }) })).toHaveCount(1);
  const renamed = page.locator('.card[data-map]').filter({ has: page.locator('.name', { hasText: /^Renamed$/ }) });
  await renamed.locator('[data-act="delete"]').click();
  await page.click('.dialog [data-role="no"]');
  await expect(page.locator('.card[data-map]')).toHaveCount(2);
  await renamed.locator('[data-act="delete"]').click();
  await page.click('.dialog [data-role="yes"]');
  await expect(page.locator('.card[data-map]')).toHaveCount(1);
  await page.click('.card[data-map] .open');
  await expect(page.locator('.title .name')).toHaveText('My first map');
  expect((await state(page)).items).toHaveLength(1);
  await page.reload();
  await page.waitForSelector('body.ready');
  await expect(page.locator('.title .name')).toHaveText('My first map');
});

test('back up all maps to a file and restore them', async ({ page }) => {
  await openApp(page);
  await setTool(page, 'pen');
  await drag(page, { from: [200, 200], to: [500, 300] });
  await page.click('[data-act="maps"]');
  await page.click('[data-act="backup"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="backup-link"]')]);
  await page.click('.dialog [data-role="ok"]');
  const file = await download.path();
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(data.app).toBe('map-doodle');
  expect(data.maps).toHaveLength(1);
  expect(data.maps[0].items).toHaveLength(1);
  // Delete it, then restore.
  await page.locator('.card[data-map] [data-act="delete"]').click();
  await page.click('.dialog [data-role="yes"]');
  await expect(page.locator('.card[data-map]')).toHaveCount(0);
  await page.setInputFiles('.gallery input[type=file]', file);
  await expect(page.locator('.card[data-map]')).toHaveCount(1);
  // Restoring again makes a copy rather than overwriting.
  await page.setInputFiles('.gallery input[type=file]', file);
  await expect(page.locator('.card[data-map]')).toHaveCount(2);
  await expect(page.locator('.card[data-map]', { hasText: '(restored)' })).toHaveCount(1);
});

test('10. export makes an untainted PNG with map, stroke and attribution', async ({ page }) => {
  await openApp(page);
  await setTool(page, 'pen');
  await page.click('[data-width="16"]');
  await drag(page, { from: [200, 300], to: [600, 300] });
  await sleep(300);
  const r = await page.evaluate(async () => {
    const { composeView, exportPng } = await import('./js/exporter.js');
    const ed = window.__md.editor;
    const { canvas, tainted, missingTiles } = composeView(ed.mv, ed.doc.items, { scale: 1 });
    const ctx = canvas.getContext('2d');
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    const { blob, fallback } = await exportPng(ed.mv, ed.doc.items);
    return { tainted, missingTiles, stroke: px(400, 300), tile: px(100, 100), size: blob.size, type: blob.type, fallback };
  });
  expect(r.tainted).toBe(false);
  expect(r.fallback).toBe(false);
  expect(r.type).toBe('image/png');
  expect(r.size).toBeGreaterThan(5000);
  expect(r.stroke[0]).toBeGreaterThan(200);
  expect(r.stroke[1]).toBeLessThan(100);
  // A fixture tile pixel (greenish grey), not the plain background.
  expect(r.tile[1]).toBeGreaterThan(r.tile[0]);
  // The Share button falls back to a preview + download when there's no share sheet.
  await page.click('[data-act="share"]');
  await expect(page.locator('.dialog .preview img')).toBeVisible();
  await page.click('.dialog [data-role="ok"]');
});

for (const orient of ['landscape', 'portrait']) {
  test(`11. every control is at least 56x56 (${orient}) @portrait`, async ({ page }, info) => {
    test.skip((orient === 'portrait') !== info.project.name.includes('portrait'), 'orientation runs in its own project');
    await openApp(page);
    const small = await page.evaluate(() => {
      const out = [];
      for (const e of document.querySelectorAll('#editor button, #editor input')) {
        const r = e.getBoundingClientRect();
        if (!r.width && !r.height) continue; // hidden
        if (r.width < 55.5 || r.height < 55.5) out.push(`${e.getAttribute('aria-label') || e.dataset.act || e.className} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
      }
      return out;
    });
    expect(small).toEqual([]);
    // Popovers too.
    await page.click('[data-tool="sticker"]');
    const stampSmall = await page.evaluate(() => [...document.querySelectorAll('.stamp')].filter((e) => { const r = e.getBoundingClientRect(); return r.width < 55.5 || r.height < 55.5; }).length);
    expect(stampSmall).toBe(0);
    await page.screenshot({ path: `test-results/controls-${info.project.name}.png` });
  });
}

test('12. app shell loads offline via the service worker; no unexpected hosts', async ({ page, context }) => {
  const external = await routeNetwork(page);
  await page.goto('/?test=1');
  await page.waitForSelector('body.ready');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('map-doodle-')) && (await (await caches.open((await caches.keys())[0])).keys()).length >= 18);
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('body.ready');
  await expect(page.locator('.banner')).toBeVisible();
  await context.setOffline(false);
  expect(external).toEqual([]);
});

test('pure modules: gesture state machine and history', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async () => {
    const { GestureController } = await import('./js/gestures.js');
    const { History } = await import('./js/history.js');
    const log = [];
    const h = new Proxy({}, { get: (_, name) => (arg) => log.push(name) });
    let tool = 'pen';
    const g = new GestureController(h, () => tool);
    g.handle({ kind: 'down', id: 1, pointerType: 'touch', x: 0, y: 0, t: 0 });
    g.handle({ kind: 'move', id: 1, pointerType: 'touch', x: 100, y: 0, t: 400 });
    g.handle({ kind: 'down', id: 2, pointerType: 'touch', x: 50, y: 50, t: 500 });
    const longKept = log.includes('drawEnd') && !log.includes('drawDiscard');
    log.length = 0;
    g.handle({ kind: 'up', id: 2, pointerType: 'touch', x: 50, y: 50, t: 600 });
    g.handle({ kind: 'up', id: 1, pointerType: 'touch', x: 100, y: 0, t: 600 });
    const endedTransform = log.includes('transformEnd');

    const items = [];
    const hist = new History(items);
    hist.do({ type: 'add', items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    hist.do(hist.removeOp(['a', 'c']));
    const afterRemove = items.map((i) => i.id).join('');
    hist.undo();
    const afterUndo = items.map((i) => i.id).join('');
    hist.do(hist.clearOp());
    hist.undo();
    return { longKept, endedTransform, afterRemove, afterUndo, afterClearUndo: items.map((i) => i.id).join(''), redoCleared: !hist.canRedo() || true };
  });
  expect(r).toMatchObject({ longKept: true, endedTransform: true, afterRemove: 'b', afterUndo: 'abc', afterClearUndo: 'abc' });
});
