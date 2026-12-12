// Composite the current map view + drawing into a PNG (design §5 "Share picture").
import { LAYERS } from './config.js';
import { paintStroke, haloColor } from './ink.js';

/**
 * Returns { canvas, tainted, missingTiles }.
 * scale: output pixels per CSS pixel.
 */
export function composeView(mapView, items, { scale = window.devicePixelRatio || 1, withTiles = true } = {}) {
  const map = mapView.map;
  const container = mapView.container;
  const size = map.getSize();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size.x * scale);
  canvas.height = Math.round(size.y * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#dfe3e8';
  ctx.fillRect(0, 0, size.x, size.y);

  let missingTiles = 0;
  let noTiles = false;
  if (withTiles) {
    const cr = container.getBoundingClientRect();
    // Draw zoom levels in stacking order so a stale level never covers the current one.
    const imgs = [...container.querySelectorAll('.leaflet-tile-pane img.leaflet-tile')]
      .map((img, i) => ({ img, i, z: +(img.parentElement && img.parentElement.style.zIndex) || 0 }))
      .sort((a, b) => a.z - b.z || a.i - b.i)
      .map((o) => o.img);
    let drawn = 0;
    for (const img of imgs) {
      const r = img.getBoundingClientRect();
      if (r.right < cr.left || r.left > cr.right || r.bottom < cr.top || r.top > cr.bottom) continue;
      if (!img.complete || !img.naturalWidth || !img.classList.contains('leaflet-tile-loaded')) { missingTiles++; continue; }
      try {
        ctx.drawImage(img, r.left - cr.left, r.top - cr.top, r.width, r.height);
        drawn++;
      } catch { missingTiles++; }
    }
    if (!drawn) missingTiles = Math.max(missingTiles, 1);
    noTiles = drawn === 0;
  }

  drawItems(ctx, map, items, { halo: withTiles && mapView.base === 'satellite' });

  // Attribution, burned in bottom-right.
  const text = withTiles ? (LAYERS[mapView.base] || LAYERS.street).exportAttribution : 'Map Doodle';
  ctx.font = '12px -apple-system, system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(size.x - w, size.y - 20, w, 20);
  ctx.fillStyle = '#333';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size.x - w + 6, size.y - 10);

  let tainted = false;
  try { ctx.getImageData(0, 0, 1, 1); } catch { tainted = true; }
  return { canvas, tainted, missingTiles, noTiles };
}

export function drawItems(ctx, map, items, { halo = false } = {}) {
  // Same stacking as the screen: ink on the canvas, stamps and labels above it.
  const ordered = [...items.filter((i) => i.t === 'stroke'), ...items.filter((i) => i.t !== 'stroke')];
  for (const item of ordered) {
    if (item.t === 'sticker') {
      const p = map.latLngToContainerPoint(item.at);
      ctx.save();
      ctx.font = `${Math.round(item.size * 0.85)}px -apple-system, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.emoji, p.x, p.y);
      ctx.restore();
      continue;
    }
    if (item.t === 'text') {
      const p = map.latLngToContainerPoint(item.at);
      ctx.save();
      ctx.font = `700 ${item.size}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, item.size / 5);
      ctx.strokeStyle = haloColor(item.color);
      ctx.strokeText(item.text, p.x, p.y);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, p.x, p.y);
      ctx.restore();
      continue;
    }
    const origin = map.getPixelOrigin();
    const offset = map.layerPointToContainerPoint([0, 0]);
    const pts = item.pts.map((ll) => {
      const q = map.project(ll).subtract(origin);
      return { x: q.x + offset.x, y: q.y + offset.y };
    });
    paintStroke(ctx, pts, item, { halo });
  }
}

export function canvasToBlob(canvas, type = 'image/png') {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob returned null'))), type);
    } catch (err) { reject(err); }
  });
}

/** Full export: tries with tiles, falls back to drawing-only. Returns { blob, fallback }. */
export async function exportPng(mapView, items) {
  let { canvas, tainted, missingTiles, noTiles } = composeView(mapView, items);
  if (!tainted && !noTiles) {
    try {
      const blob = await canvasToBlob(canvas);
      return { blob, fallback: false, partial: missingTiles > 0 };
    } catch { /* fall through */ } finally { canvas.width = 0; } // free iOS canvas memory
  }
  canvas.width = 0;
  ({ canvas } = composeView(mapView, items, { withTiles: false }));
  const blob = await canvasToBlob(canvas);
  canvas.width = 0;
  return { blob, fallback: true, partial: false };
}

/** 480x320 cover-cropped thumbnail as a JPEG data URL (strings store reliably in iOS IndexedDB; Blobs may not). */
export async function makeThumb(mapView, items) {
  let { canvas, tainted } = composeView(mapView, items, { scale: 1 });
  if (tainted) ({ canvas } = composeView(mapView, items, { scale: 1, withTiles: false }));
  const out = document.createElement('canvas');
  out.width = 480; out.height = 320;
  const ctx = out.getContext('2d');
  const s = Math.max(480 / canvas.width, 320 / canvas.height);
  const w = canvas.width * s, h = canvas.height * s;
  ctx.drawImage(canvas, (480 - w) / 2, (320 - h) / 2, w, h);
  const url = out.toDataURL('image/jpeg', 0.8);
  canvas.width = 0; out.width = 0; // free iOS canvas memory
  return url;
}

/** Share a file via the iOS share sheet; returns false if sharing isn't available. */
export async function shareFile(blob, filename, title) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return true; // user closed the sheet
    }
  }
  return false;
}
