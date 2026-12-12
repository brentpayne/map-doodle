// Undo/redo over an items array. Pure: no DOM, no Leaflet.
// Ops: {type:'add', items}, {type:'remove', entries:[{item,index}]}, {type:'clear', items}
import { HISTORY_LIMIT } from './config.js';

export function applyOp(items, op) {
  if (op.type === 'add') {
    items.push(...op.items);
  } else if (op.type === 'remove') {
    const ids = new Set(op.entries.map((e) => e.item.id));
    for (let i = items.length - 1; i >= 0; i--) if (ids.has(items[i].id)) items.splice(i, 1);
  } else if (op.type === 'clear') {
    items.length = 0;
  }
}

export function invertOp(items, op) {
  if (op.type === 'add') {
    const ids = new Set(op.items.map((i) => i.id));
    for (let i = items.length - 1; i >= 0; i--) if (ids.has(items[i].id)) items.splice(i, 1);
  } else if (op.type === 'remove') {
    const sorted = [...op.entries].sort((a, b) => a.index - b.index);
    for (const e of sorted) items.splice(Math.min(e.index, items.length), 0, e.item);
  } else if (op.type === 'clear') {
    items.length = 0;
    items.push(...op.items);
  }
}

export class History {
  constructor(items, limit = HISTORY_LIMIT) {
    this.items = items;
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }
  do(op) {
    applyOp(this.items, op);
    this.undoStack.push(op);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  /** Build a remove op from item ids, capturing current indices. */
  removeOp(ids) {
    const set = new Set(ids);
    const entries = [];
    this.items.forEach((item, index) => { if (set.has(item.id)) entries.push({ item, index }); });
    return entries.length ? { type: 'remove', entries } : null;
  }
  clearOp() {
    return this.items.length ? { type: 'clear', items: [...this.items] } : null;
  }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  undo() {
    const op = this.undoStack.pop();
    if (!op) return false;
    invertOp(this.items, op);
    this.redoStack.push(op);
    return true;
  }
  redo() {
    const op = this.redoStack.pop();
    if (!op) return false;
    applyOp(this.items, op);
    this.undoStack.push(op);
    return true;
  }
}
