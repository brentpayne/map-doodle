const { defineConfig, devices } = require('@playwright/test');
process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || require('path').join(__dirname, '.pw-browsers');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 30000,
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:8765/', trace: 'retain-on-failure' },
  webServer: {
    command: 'npx http-server app -p 8765 -a 127.0.0.1 -c-1 --silent',
    url: 'http://127.0.0.1:8765/index.html',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'ipad-landscape', use: { ...devices['iPad Pro 11 landscape'], browserName: 'webkit' } },
    { name: 'ipad-portrait', use: { ...devices['iPad Pro 11'], browserName: 'webkit' }, grep: /@portrait/ },
  ],
});
