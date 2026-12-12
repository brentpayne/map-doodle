const { test, expect } = require('@playwright/test');
const { openApp, drag, setTool, state } = require('./helpers');

test('boots into a first map and draws a stroke @portrait', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const external = await openApp(page);
  await expect(page.locator('.title .name')).toHaveText('My first map');
  await setTool(page, 'pen');
  await drag(page, { from: [200, 200], to: [400, 300] });
  const s = await state(page);
  expect(s.items).toHaveLength(1);
  expect(s.items[0].t).toBe('stroke');
  await page.screenshot({ path: `test-results/smoke-${test.info().project.name}.png` });
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
