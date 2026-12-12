// Pointer state machine from design §2. No Leaflet, no DOM: feed it normalized events.
//
// event: { kind: 'down'|'move'|'up'|'cancel', id, pointerType: 'touch'|'pen'|'mouse', x, y, t }
// handlers:
//   drawStart({x,y,pointerType}), drawMove({x,y}), drawEnd({x,y,tap}), drawDiscard()
//   transformStart(points), transformMove(points), transformEnd()
//     points: array of {x,y} for the fingers moving the map
// getTool(): 'hand'|'pen'|'eraser'|'sticker'
import { DISCARD_MS, DISCARD_PX, TAP_PX } from './config.js';

export class GestureController {
  constructor(handlers, getTool) {
    this.h = handlers;
    this.getTool = getTool;
    this.pointers = new Map(); // id -> {x,y} (pointers that may move the map)
    this.ignored = new Set(); // touches ignored during a pen stroke
    this.drawing = null; // {id, pointerType, t0, len, x0, y0, lx, ly, maxDist}
    this.locked = false; // no new drawing until all fingers lift
    this.transforming = false;
  }

  get isDrawing() { return !!this.drawing; }

  handle(e) {
    switch (e.kind) {
      case 'down': return this.down(e);
      case 'move': return this.move(e);
      case 'up': return this.up(e, false);
      case 'cancel': return this.up(e, true);
    }
  }

  down(e) {
    if (e.pointerType === 'pen') {
      if (this.drawing && this.drawing.pointerType === 'pen') return;
      // Palm-first writing: whatever the palm started (a stroke or a pan) is undone and its touches ignored.
      if (this.drawing) { this.drawing = null; this.h.drawDiscard(); }
      if (this.transforming) { this.transforming = false; this.h.transformEnd({ cancelled: true }); }
      for (const id of this.pointers.keys()) this.ignored.add(id);
      this.pointers.clear();
      this.locked = false;
      this.startDraw(e);
      return;
    }
    // A primary touch means no other touches are down: drop pointers whose 'up' we never saw.
    if (e.isPrimary && e.pointerType === 'touch' && this.pointers.size) this.reset();
    if ((this.drawing && this.drawing.pointerType === 'pen') || e.t - (this.lastPenT || -1e9) < 1000) {
      this.ignored.add(e.id); // palm resting during or just after Pencil use
      return;
    }
    this.pointers.set(e.id, { x: e.x, y: e.y });
    const tool = this.getTool();
    if (tool !== 'hand' && this.pointers.size === 1 && !this.locked && !this.drawing) {
      this.startDraw(e);
      return;
    }
    // Two or more fingers (any tool), or one finger in Hand / after a pinch: move the map.
    if (this.drawing) {
      this.resolveInterrupted(e.t);
      this.locked = true;
    } else if (tool !== 'hand') {
      this.locked = true;
    }
    this.restartTransform();
  }

  move(e) {
    if (e.pointerType === 'pen') this.lastPenT = e.t;
    if (this.ignored.has(e.id)) return;
    const d = this.drawing;
    if (d && d.id === e.id) {
      d.len += Math.hypot(e.x - d.lx, e.y - d.ly);
      d.lx = e.x; d.ly = e.y;
      d.maxDist = Math.max(d.maxDist, Math.hypot(e.x - d.x0, e.y - d.y0));
      this.h.drawMove({ x: e.x, y: e.y, pressure: e.pressure });
      return;
    }
    const p = this.pointers.get(e.id);
    if (!p) return;
    p.x = e.x; p.y = e.y;
    if (this.transforming) this.h.transformMove(this.points());
  }

  up(e, cancelled) {
    if (e.pointerType === 'pen') this.lastPenT = e.t;
    if (this.ignored.delete(e.id)) return;
    const d = this.drawing;
    if (d && d.id === e.id) {
      this.drawing = null;
      if (cancelled) {
        if (this.isYoungOrShort(d, e.t)) this.h.drawDiscard();
        else this.h.drawEnd({ x: d.lx, y: d.ly, tap: false, interrupted: true });
      } else {
        this.h.drawEnd({ x: e.x, y: e.y, tap: d.maxDist < TAP_PX });
      }
    }
    if (this.pointers.delete(e.id)) {
      if (this.transforming) {
        if (this.pointers.size === 0) {
          this.transforming = false;
          this.h.transformEnd(cancelled ? { cancelled: true } : undefined);
        } else {
          this.restartTransform();
        }
      }
    }
    if (this.pointers.size === 0) this.locked = false;
  }

  startDraw(e) {
    this.drawing = { id: e.id, pointerType: e.pointerType, t0: e.t, len: 0, x0: e.x, y0: e.y, lx: e.x, ly: e.y, maxDist: 0 };
    this.h.drawStart({ x: e.x, y: e.y, pointerType: e.pointerType, pressure: e.pressure });
  }

  isYoungOrShort(d, t) {
    return t - d.t0 < DISCARD_MS || d.len < DISCARD_PX;
  }

  resolveInterrupted(t) {
    const d = this.drawing;
    this.drawing = null;
    if (this.isYoungOrShort(d, t)) this.h.drawDiscard();
    else this.h.drawEnd({ x: d.lx, y: d.ly, tap: false, interrupted: true });
  }

  restartTransform() {
    if (this.transforming) this.h.transformEnd({ restart: true });
    this.transforming = true;
    this.h.transformStart(this.points());
  }

  points() {
    return [...this.pointers.values()].map((p) => ({ x: p.x, y: p.y }));
  }

  /** Abort everything (e.g. tool switch, page hidden). */
  reset() {
    if (this.drawing) {
      const d = this.drawing;
      this.drawing = null;
      if (d.len >= DISCARD_PX) this.h.drawEnd({ x: d.lx, y: d.ly, tap: false, interrupted: true });
      else this.h.drawDiscard();
    }
    if (this.transforming) { this.transforming = false; this.h.transformEnd({ cancelled: true }); }
    this.pointers.clear();
    this.ignored.clear();
    this.locked = false;
  }
}
