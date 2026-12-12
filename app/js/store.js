// Tiny IndexedDB wrapper. Stores: "maps" (keyPath id), "meta" (key/value).
const DB_NAME = 'map-doodle';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('maps')) db.createObjectStore('maps', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => {
        const db = req.result;
        // iOS can drop the connection while the app is frozen; reopen next time.
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
}

async function tx(storeName, mode, fn) {
  try {
    return await txOnce(storeName, mode, fn);
  } catch (err) {
    dbPromise = null; // retry once on a fresh connection
    return txOnce(storeName, mode, fn);
  }
}

async function txOnce(storeName, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    let result;
    const req = fn(store);
    if (req) req.onsuccess = () => { result = req.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const store = {
  getMap: (id) => tx('maps', 'readonly', (s) => s.get(id)),
  putMap: (map) => tx('maps', 'readwrite', (s) => s.put(map)),
  deleteMap: (id) => tx('maps', 'readwrite', (s) => s.delete(id)),
  listMaps: async () => {
    const all = (await tx('maps', 'readonly', (s) => s.getAll())) || [];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  getMeta: (key) => tx('meta', 'readonly', (s) => s.get(key)),
  setMeta: (key, value) => tx('meta', 'readwrite', (s) => s.put(value, key)),
};

export function newId(prefix) {
  const rnd = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${rnd}`;
}

/** Debounced saver for one map document. flush() writes immediately. */
export class AutoSaver {
  constructor(getDoc) {
    this.getDoc = getDoc;
    this.timer = null;
    this.pending = false;
    this.writing = Promise.resolve();
  }
  schedule(ms) {
    this.pending = true;
    if (this.timer) {
      // Keep the sooner deadline.
      if (this.deadline <= Date.now() + ms) return;
      clearTimeout(this.timer);
    }
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(() => this.flush(), ms);
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.pending) return this.writing;
    this.pending = false;
    const doc = this.getDoc();
    if (!doc) return this.writing;
    doc.updatedAt = Date.now();
    // Snapshot so later mutations don't race the write.
    const snapshot = { ...doc, items: doc.items.slice(), view: { ...doc.view } };
    this.write(snapshot);
    return this.writing;
  }

  /** Write a snapshot; on failure keep it and retry, even after the editor has moved on. */
  write(snapshot) {
    this.writing = this.writing.then(() => store.putMap(snapshot)).then(() => {
      this.failures = 0;
      if (this.failed && this.failed.id === snapshot.id && this.failed.updatedAt <= snapshot.updatedAt) this.failed = null;
    }, (err) => {
      console.error('save failed', err);
      this.failures = (this.failures || 0) + 1;
      if (this.failures === 2) window.dispatchEvent(new CustomEvent('md-save-failed'));
      if (!this.failed || this.failed.id !== snapshot.id || this.failed.updatedAt <= snapshot.updatedAt) this.failed = snapshot;
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => { const s = this.failed; if (s) this.write(s); }, 2000);
    });
  }
}
