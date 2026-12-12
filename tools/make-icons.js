// Renders the app icon SVG to PNGs with WebKit. Run: node tools/make-icons.js
const { webkit } = require('playwright-core');
const path = require('path');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#2f8f5b"/>
  <path d="M0 330 C120 300 170 380 300 340 S460 300 512 320 V512 H0Z" fill="#3aa0e0"/>
  <path d="M60 0 L140 512" stroke="#f3e7c4" stroke-width="34"/>
  <path d="M0 170 L512 230" stroke="#f3e7c4" stroke-width="26"/>
  <path d="M110 120 C190 80 260 200 330 150 S420 120 430 210" fill="none" stroke="#e53935" stroke-width="26" stroke-linecap="round" stroke-dasharray="1 52"/>
  <path d="M110 120 C190 80 260 200 330 150 S420 120 430 210" fill="none" stroke="#e53935" stroke-width="22" stroke-linecap="round" stroke-dasharray="40 26"/>
  <g transform="translate(395 305) rotate(40)">
    <rect x="-34" y="-150" width="68" height="200" rx="10" fill="#fdd835" stroke="#1d1d1f" stroke-width="10"/>
    <path d="M-34 50 L0 120 L34 50Z" fill="#f3d2a2" stroke="#1d1d1f" stroke-width="10" stroke-linejoin="round"/>
    <path d="M-10 99 L0 120 L10 99Z" fill="#1d1d1f"/>
  </g>
  <text x="140" y="140" font-size="80" text-anchor="middle" dominant-baseline="middle" font-family="Apple Color Emoji">⭐</text>
</svg>`;
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 512, height: 512 } });
  await p.setContent(`<html><body style="margin:0">${svg.replace('<svg ', '<svg width="512" height="512" ')}</body></html>`);
  for (const size of [512, 192, 180]) {
    await p.setViewportSize({ width: size, height: size });
    await p.evaluate((s) => { const e = document.querySelector('svg'); e.setAttribute('width', s); e.setAttribute('height', s); }, size);
    await p.screenshot({ path: path.join(__dirname, '..', 'app', 'icons', `icon-${size}.png`), clip: { x: 0, y: 0, width: size, height: size } });
  }
  await b.close();
})();
