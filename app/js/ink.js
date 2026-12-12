// One painter for strokes, used both by the live map (InkLine canvas layer) and by the PNG exporter,
// so what you see is what you share. Handles: plain, highlighter, dashed trails, arrows,
// Apple Pencil pressure, and a contrasting halo (outline) on satellite imagery.

const L = window.L;

export const HL_ALPHA = 0.4;
export const HL_SCALE = 2.5;

/** Effective drawn width of a stroke item in CSS px. */
export function strokeWidth(item) {
  return item.hl ? item.width * HL_SCALE : item.width;
}

function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

export function haloColor(color) {
  return isLight(color) ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.9)';
}

/**
 * Paint a stroke.
 * ctx: 2D context; pts: [{x,y}] in ctx space; item: stroke item; opts.halo: draw outline.
 */
export function paintStroke(ctx, pts, item, { halo = false } = {}) {
  if (!pts.length) return;
  const w = strokeWidth(item);
  ctx.save();
  ctx.lineCap = item.dash ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  if (item.hl) ctx.globalAlpha = HL_ALPHA;
  const dash = item.dash ? [w * 1.6, w * 1.4] : [];
  const head = item.arrow && pts.length >= 2 ? arrowHead(pts, w) : null;

  const pass = (color, extra) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.setLineDash(extra > 0 ? [] : dash);
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, w / 2 + extra / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.pr && item.pr.length === pts.length) {
      // Pressure: one segment at a time.
      ctx.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        ctx.lineWidth = w * pressureScale((item.pr[i - 1] + item.pr[i]) / 2) + extra;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = w + extra;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    if (head) {
      ctx.setLineDash([]);
      ctx.lineWidth = extra || 1;
      ctx.beginPath();
      ctx.moveTo(head[0].x, head[0].y);
      ctx.lineTo(head[1].x, head[1].y);
      ctx.lineTo(head[2].x, head[2].y);
      ctx.closePath();
      ctx.fill();
      if (extra) ctx.stroke();
    }
  };
  if (halo && !item.hl) pass(haloColor(item.color), Math.max(4, w * 0.6));
  pass(item.color, 0);
  ctx.restore();
}

export function pressureScale(p) {
  return 0.35 + 1.3 * Math.max(0, Math.min(1, p)); // 0.5 -> 1.0x
}

/** Triangle at the end of the line, pointing along the last few pixels. */
function arrowHead(pts, w) {
  const tip = pts[pts.length - 1];
  let base = pts[0];
  for (let i = pts.length - 2; i >= 0; i--) {
    if (Math.hypot(tip.x - pts[i].x, tip.y - pts[i].y) > 12) { base = pts[i]; break; }
  }
  const ang = Math.atan2(tip.y - base.y, tip.x - base.x);
  const len = Math.max(16, w * 3.2), half = Math.max(10, w * 2);
  const bx = tip.x - Math.cos(ang) * len, by = tip.y - Math.sin(ang) * len;
  const nx = -Math.sin(ang) * half, ny = Math.cos(ang) * half;
  return [{ x: tip.x + Math.cos(ang) * w * 0.5, y: tip.y + Math.sin(ang) * w * 0.5 }, { x: bx + nx, y: by + ny }, { x: bx - nx, y: by - ny }];
}

/**
 * Leaflet canvas layer that paints with paintStroke. The item is held by reference so live strokes
 * (which grow) and committed ones share the code.
 */
export const InkLine = L.Polyline.extend({
  initialize(latlngs, item, options) {
    this.item = item;
    const w = strokeWidth(item);
    // weight only sizes the redraw bounds; we paint ourselves.
    L.Polyline.prototype.initialize.call(this, latlngs, {
      interactive: false,
      smoothFactor: 0,
      noClip: true,
      ...options,
      weight: w * (item.pr ? 1.7 : 1) + (item.arrow ? w * 5 + 24 : 0) + 12,
    });
  },
  setHalo(on) { this.options.halo = on; if (this._map) this.redraw(); },
  // Project once per view (like Leaflet does), unrounded for smooth lines on retina. Painting then uses the
  // same frame as the canvas even if a partial redraw happens mid-gesture.
  _project() {
    L.Polyline.prototype._project.call(this);
    const map = this._map;
    const origin = map.getPixelOrigin();
    this._inkPts = this._latlngs.map((ll) => map.project(ll).subtract(origin));
  },
  _updatePath() {
    const r = this._renderer;
    if (!r || !r._drawing || !this._map || !this._inkPts) return;
    if (this._pxBounds && r._bounds && !r._bounds.intersects(this._pxBounds)) return; // off-screen
    const pts = this._inkPts;
    const halo = !!this.options.halo;
    if (this.item.dash && pts.length > 1 && r._bounds) {
      // Clip long dashed lines (zoomed far in they can be millions of px long).
      const b = r._bounds.pad ? r._bounds : r._bounds;
      let part = [];
      for (let i = 1; i < pts.length; i++) {
        const seg = L.LineUtil.clipSegment(pts[i - 1], pts[i], b, i > 1, true);
        if (!seg) { if (part.length) { paintStroke(r._ctx, part, this.item, { halo }); part = []; } continue; }
        if (!part.length) part.push(seg[0]);
        part.push(seg[1]);
        if (seg[1] !== pts[i]) { paintStroke(r._ctx, part, this.item, { halo }); part = []; }
      }
      if (part.length) paintStroke(r._ctx, part, this.item, { halo });
      return;
    }
    paintStroke(r._ctx, pts, this.item, { halo });
  },
  _containsPoint() { return false; },
});
