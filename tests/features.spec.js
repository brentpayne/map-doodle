const { test, expect } = require('@playwright/test');
const { openApp, drag, setTool, state, sleep } = require('./helpers');

const pt = (page, kind, id, x, y, type = 'touch') =>
  page.evaluate(([k, id, x, y, t]) => window.__pt[k](id, x, y, t), [kind, id, x, y, type]);
const tap = async (page, x, y) => { await pt(page, 'down', 1, x, y); await pt(page, 'up', 1, x, y); };

test.describe('v1.1 tools', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('highlighter makes a translucent wide stroke', async ({ page }) => {
    await setTool(page, 'hl');
    await page.click('[data-color="#fdd835"]');
    expect((await state(page)).tool).toBe('hl');
    await drag(page, { from: [200, 300], to: [500, 300] });
    const s = await state(page);
    expect(s.items[0]).toMatchObject({ hl: true, color: '#fdd835' });
    await sleep(100);
    const px = await page.evaluate(() => {
      const c = document.querySelector('#map canvas'), m = document.querySelector('#map').getBoundingClientRect(), r = c.getBoundingClientRect();
      const k = c.width / r.width;
      return Array.from(c.getContext('2d').getImageData((350 + m.left - r.left) * k, (300 + m.top - r.top) * k, 1, 1).data);
    });
    expect(px[3]).toBeGreaterThan(60);
    expect(px[3]).toBeLessThan(160); // translucent
  });

  test('text tool places a label that can be erased and undone', async ({ page }) => {
    await setTool(page, 'text');
    await tap(page, 400, 300);
    await page.fill('.dialog input', 'Secret base');
    await page.click('.dialog [data-role="ok"]');
    await expect(page.locator('.md-text')).toHaveText('Secret base');
    expect((await state(page)).items[0]).toMatchObject({ t: 'text', text: 'Secret base' });
    await setTool(page, 'eraser');
    await tap(page, 400, 300);
    expect((await state(page)).items).toHaveLength(0);
    await page.click('[data-act="undo"]');
    await expect(page.locator('.md-text')).toHaveCount(1);
  });

  test('shapes: arrow, box and circle; a tap makes nothing', async ({ page }) => {
    await setTool(page, 'shape'); // opens the shape picker
    await page.click('[data-shape="arrow"]');
    await drag(page, { from: [200, 200], to: [400, 260] });
    await page.click('[data-tool="shape"]');
    await page.click('[data-shape="box"]');
    await drag(page, { from: [500, 200], to: [650, 300] });
    await page.click('[data-tool="shape"]');
    await page.click('[data-shape="circle"]');
    await drag(page, { from: [300, 500], to: [360, 500] });
    await tap(page, 700, 500);
    const s = await state(page);
    expect(s.items).toHaveLength(3);
    expect(s.items[0]).toMatchObject({ arrow: true });
    expect(s.items[0].pts).toHaveLength(2);
    expect(s.items[1].pts).toHaveLength(5);
    expect(s.items[2].pts).toHaveLength(49);
  });

  test('measure shows the path length and saves nothing; units toggle', async ({ page }) => {
    await setTool(page, 'measure');
    await drag(page, { from: [200, 300], to: [600, 300], steps: 20 });
    const expected = await page.evaluate(() => {
      const m = window.__md.map;
      return m.distance(m.containerPointToLatLng([200, 300]), m.containerPointToLatLng([600, 300]));
    });
    await expect(page.locator('[data-chip="measure"]')).toBeVisible();
    expect(await page.locator('[data-chip="measure"]').innerText()).not.toContain('<');
    await expect(page.locator('[data-chip="measure"] .chip-ic svg')).toHaveCount(1);
    const txt = await page.locator('[data-act="units"]').textContent();
    expect((await state(page)).items).toHaveLength(0);
    // Check the number against the real distance in whichever unit is shown.
    const n = parseFloat(txt.replace(/,/g, ''));
    const meters = /mile/.test(txt) ? n * 1609.344 : /km/.test(txt) ? n * 1000 : /feet/.test(txt) ? n / 3.28084 : n;
    expect(Math.abs(meters - expected) / expected).toBeLessThan(0.02);
    await page.click('[data-act="units"]');
    expect(await page.locator('[data-act="units"]').textContent()).not.toBe(txt);
    await setTool(page, 'pen');
    await expect(page.locator('[data-chip="measure"]')).toBeHidden();
  });

  test('Apple Pencil pressure is recorded per point', async ({ page }) => {
    await setTool(page, 'pen');
    await page.evaluate(() => {
      const m = document.querySelector('#map'), r = m.getBoundingClientRect();
      const f = (k, x, y, p) => m.dispatchEvent(new PointerEvent('pointer' + k, { bubbles: true, cancelable: true, pointerId: 3, pointerType: 'pen', pressure: p, clientX: r.left + x, clientY: r.top + y }));
      f('down', 200, 200, 0.2);
      for (let i = 1; i <= 20; i++) f('move', 200 + i * 15, 200 + (i % 2) * 20, 0.2 + i * 0.035);
      f('up', 500, 200, 0);
    });
    const it = (await state(page)).items[0];
    expect(it.pr).toBeTruthy();
    expect(it.pr).toHaveLength(it.pts.length);
    expect(it.pr[it.pr.length - 1]).toBeGreaterThan(it.pr[0]);
  });

  test('strokes get an outline on satellite, and export still works with every item type', async ({ page }) => {
    await setTool(page, 'pen');
    await drag(page, { from: [200, 300], to: [500, 300] });
    await setTool(page, 'sticker');
    await page.click('[data-stamp="⭐"]');
    await tap(page, 600, 400);
    await page.click('[data-act="layers"]');
    await page.click('[data-base="satellite"]');
    await page.click('[data-act="layers"]'); // close
    expect(await page.evaluate(() => window.__md.editor.drawing.halo)).toBe(true);
    await sleep(150);
    // Just outside the red line there should now be a light outline pixel.
    const px = await page.evaluate(() => {
      const c = document.querySelector('#map canvas'), m = document.querySelector('#map').getBoundingClientRect(), r = c.getBoundingClientRect();
      const k = c.width / r.width;
      return Array.from(c.getContext('2d').getImageData((350 + m.left - r.left) * k, (300 + 6 + m.top - r.top) * k, 1, 1).data);
    });
    expect(px[3]).toBeGreaterThan(150);
    expect(px[1]).toBeGreaterThan(200);
    const ok = await page.evaluate(async () => {
      const { exportPng } = await import('./js/exporter.js');
      const ed = window.__md.editor;
      ed.doc.items.push({ id: 'tx', t: 'text', text: 'Hi', color: '#1e88e5', size: 24, at: [ed.doc.view.lat, ed.doc.view.lng] });
      const r = await exportPng(ed.mv, ed.doc.items);
      return r.blob.size > 1000 && !r.fallback;
    });
    expect(ok).toBe(true);
  });

  test('stamp sets: switch tabs and pick an animal', async ({ page }) => {
    await setTool(page, 'sticker');
    await page.click('[data-set="Animals"]');
    await page.click('[data-stamp="🦊"]');
    await tap(page, 400, 400);
    expect((await state(page)).items[0]).toMatchObject({ t: 'sticker', emoji: '🦊' });
  });

  test('a quick flick keeps the map gliding after the finger lifts', async ({ page }) => {
    await setTool(page, 'hand');
    await drag(page, { from: [600, 400], to: [300, 400], steps: 6, stepMs: 10 });
    const a = (await state(page)).center;
    await sleep(300);
    const b = (await state(page)).center;
    expect(b.lng).toBeGreaterThan(a.lng); // still moving the same way
  });

  test('walk recording turns GPS fixes into a dashed trail', async ({ page }) => {
    await page.evaluate(() => {
      navigator.geolocation.watchPosition = (ok) => {
        let i = 0;
        const id = setInterval(() => {
          ok({ coords: { latitude: 40 + i * 0.0002, longitude: -100 + (i % 2) * 0.0003, accuracy: 10 } });
          if (++i >= 6) clearInterval(id);
        }, 30);
        return 42;
      };
      navigator.geolocation.clearWatch = () => {};
    });
    await page.click('[data-act="walk"]');
    await expect(page.locator('[data-chip="walk"]')).toBeVisible();
    await page.waitForFunction(() => /Recording walk/.test(document.querySelector('[data-chip="walk"]').textContent));
    await sleep(300);
    await page.click('[data-act="walk-stop"]');
    const it = (await state(page)).items[0];
    expect(it).toMatchObject({ t: 'stroke', dash: true });
    expect(it.pts.length).toBe(6);
  });
});

test.describe('gallery extras', () => {
  test('copy, send and the parent lock', async ({ page }) => {
    await openApp(page);
    await setTool(page, 'pen');
    await drag(page, { from: [200, 200], to: [500, 300] });
    await page.click('[data-act="maps"]');
    await page.click('.card[data-map] [data-act="copy"]');
    await expect(page.locator('.card[data-map]')).toHaveCount(2);
    await expect(page.locator('.card[data-map] .name', { hasText: /copy$/ })).toHaveCount(1);
    // Send one map: a single-map file that Restore accepts.
    await page.locator('.card[data-map]').first().locator('[data-act="send"]').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="send-link"]')]);
    await page.click('.dialog [data-role="ok"]');
    expect(dl.suggestedFilename()).toMatch(/\.mapdoodle\.json$/);
    // Lock with a PIN, then deleting needs it.
    await page.click('[data-act="parent"]');
    await page.fill('.dialog input', '1234');
    await page.click('.dialog [data-role="ok"]');
    await page.fill('.dialog input', '1234');
    await page.click('.dialog [data-role="ok"]');
    await page.locator('.card[data-map]').first().locator('[data-act="delete"]').click();
    await page.fill('.dialog input', '9999');
    await page.click('.dialog [data-role="ok"]');
    await expect(page.locator('.card[data-map]')).toHaveCount(2);
    await page.locator('.card[data-map]').first().locator('[data-act="delete"]').click();
    await page.fill('.dialog input', '1234');
    await page.click('.dialog [data-role="ok"]');
    await page.click('.dialog [data-role="yes"]');
    await expect(page.locator('.card[data-map]')).toHaveCount(1);
    await page.setInputFiles('.gallery input[type=file]', await dl.path());
    await expect(page.locator('.card[data-map]')).toHaveCount(2);
  });
});

test('dark theme follows the iPad setting @portrait', async ({ browser }, info) => {
  const ctx = await browser.newContext({ ...info.project.use, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await openApp(page);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).backgroundColor);
  expect(bg).toBe('rgb(44, 44, 46)');
  await page.screenshot({ path: `test-results/dark-${info.project.name}.png` });
  await ctx.close();
});

test.describe('v1.1 review fixes', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('restore rejects markup hidden in a crafted file', async ({ page }) => {
    const fs = require('fs'), path = require('path');
    const file = path.join(test.info().outputDir, 'evil.mapdoodle.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ app: 'map-doodle', version: 2, maps: [{ id: 'm_evil', name: 'Evil', updatedAt: 1, view: { lat: 0, lng: 0, zoom: 4 }, items: [
      { id: 'a', t: 'sticker', emoji: '<img src=x onerror="window.__pwned=1">', size: 40, at: [0, 0] },
      { id: 'b', t: 'text', text: 'hi', color: 'red;background:url(javascript:1)', size: 20, at: [0, 0] },
      { id: 'c', t: 'text', text: '<b>ok</b>', color: '#e53935', size: 20, at: [0, 0] },
    ] }] }));
    await page.click('[data-act="maps"]');
    await page.setInputFiles('.gallery input[type=file]', file);
    await page.click('.card[data-map] .open[aria-label="Open Evil"]');
    const s = await state(page);
    expect(s.items.map((i) => i.id)).toEqual(['c']);
    await expect(page.locator('.md-text')).toHaveText('<b>ok</b>'); // shown as text, not markup
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });

  test('a Text drag that turns into a pinch does not open the label dialog', async ({ page }) => {
    await setTool(page, 'text');
    await pt(page, 'down', 1, 300, 300);
    for (let i = 1; i <= 10; i++) { await pt(page, 'move', 1, 300 + i * 8, 300); await sleep(35); }
    await pt(page, 'down', 2, 500, 400);
    await pt(page, 'up', 2, 500, 400);
    await pt(page, 'up', 1, 380, 300);
    await sleep(100);
    await expect(page.locator('.dialog')).toHaveCount(0);
  });

  test('a walk in progress is saved when the app goes to the background', async ({ page }) => {
    await page.evaluate(() => {
      navigator.geolocation.watchPosition = (ok) => {
        [0, 1, 2, 3].forEach((i) => ok({ coords: { latitude: 40 + i * 0.0002, longitude: -100 + (i % 2) * 0.0003, accuracy: 10 } }));
        return 1;
      };
      navigator.geolocation.clearWatch = () => {};
    });
    await page.click('[data-act="walk"]');
    await page.evaluate(() => window.__md.editor.flushNow());
    expect((await state(page)).items).toHaveLength(1);
    expect(await page.evaluate(() => !!window.__md.editor.trail)).toBe(true); // still recording
  });
});
