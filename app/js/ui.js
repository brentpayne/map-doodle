// Icons, dialogs and toasts. Plain DOM.
const P = {
  move: '<polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/>',
  pen: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  eraser: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  stamp: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  locate: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
  close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  text: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
  line: '<line x1="4" y1="20" x2="20" y2="4"/>',
  arrow: '<line x1="5" y1="19" x2="19" y2="5"/><polyline points="9 5 19 5 19 15"/>',
  box: '<rect x="4" y="5" width="16" height="14" rx="1"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m9 20 3-6 3 3v5"/><path d="M8 11l3-3 3 2 3 1"/><path d="M11 8l-1 6"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><line x1="12" y1="1" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="1" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="23" y2="12"/>',
  pin: '<path d="M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  swap: '<polyline points="17 3 21 7 17 11"/><line x1="21" y1="7" x2="7" y2="7"/><polyline points="7 13 3 17 7 21"/><line x1="3" y1="17" x2="17" y2="17"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  chevL: '<polyline points="15 18 9 12 15 6"/>',
  chevR: '<polyline points="9 18 15 12 9 6"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
};

export function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
}

export function el(tag, attrs = {}, html = '') {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  if (html) e.innerHTML = html;
  return e;
}

/** Icon + label button. */
export function btn(iconName, label, attrs = {}) {
  return el('button', { type: 'button', class: 'btn', 'aria-label': label, ...attrs },
    `${icon(iconName)}<span class="lbl">${escapeHtml(label)}</span>`);
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---- Dialogs ---------------------------------------------------------------
function modal(build) {
  return new Promise((resolve) => {
    const root = document.getElementById('dialog-root');
    const backdrop = el('div', { class: 'backdrop' });
    const box = el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' });
    backdrop.appendChild(box);
    const done = (v) => { backdrop.remove(); resolve(v); };
    build(box, done);
    root.appendChild(backdrop);
    const focus = box.querySelector('[data-autofocus]');
    if (focus) {
      backdrop.classList.add('top'); // stay above the on-screen keyboard
      focus.focus(); // synchronous, so iOS still counts it as part of the tap
      if (focus.select) focus.select();
    }
  });
}

/** Two big buttons. The safe choice ("no") is the prominent one. */
export function confirmDialog({ title, message = '', yes, no }) {
  return modal((box, done) => {
    box.append(el('h2', {}, escapeHtml(title)));
    if (message) box.append(el('p', {}, escapeHtml(message)));
    const row = el('div', { class: 'row' });
    row.append(
      el('button', { type: 'button', class: 'big danger', 'data-role': 'yes', onclick: () => done(true) }, escapeHtml(yes)),
      el('button', { type: 'button', class: 'big primary', 'data-role': 'no', onclick: () => done(false) }, escapeHtml(no)),
    );
    box.append(row);
  });
}

export function promptDialog({ title, message = '', value = '', ok = 'OK', cancel = 'Cancel', maxLength = 40, numeric = false, secret = false }) {
  return modal((box, done) => {
    box.append(el('h2', {}, escapeHtml(title)));
    if (message) box.append(el('p', {}, escapeHtml(message)));
    const form = el('form');
    const input = el('input', {
      type: secret ? 'password' : 'text', value, maxlength: String(maxLength), 'data-autofocus': true, autocomplete: 'off', enterkeyhint: 'done',
      inputmode: numeric ? 'numeric' : null, pattern: numeric ? '[0-9]*' : null,
    });
    form.append(input);
    const row = el('div', { class: 'row' });
    row.append(
      el('button', { type: 'button', class: 'big', 'data-role': 'cancel', onclick: () => done(null) }, escapeHtml(cancel)),
      el('button', { type: 'submit', class: 'big primary', 'data-role': 'ok' }, escapeHtml(ok)),
    );
    form.append(row);
    form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value.trim(); done(v || null); });
    box.append(form);
  });
}

export function infoDialog({ title, message, ok = 'OK', extra }) {
  return modal((box, done) => {
    box.append(el('h2', {}, escapeHtml(title)));
    if (message) box.append(el('p', {}, escapeHtml(message)));
    if (extra) box.append(extra);
    const row = el('div', { class: 'row' });
    row.append(el('button', { type: 'button', class: 'big primary', 'data-role': 'ok', onclick: () => done(true) }, escapeHtml(ok)));
    box.append(row);
  });
}

let toastTimer = 0;
export function toast(message, ms = 3000) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/** "450 feet", "2.40 miles", "800 meters", "12.5 km". */
export function formatDistance(m, units) {
  const comma = (n, d) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (units === 'imperial') {
    const ft = m * 3.28084;
    if (ft < 1000) return `${Math.round(ft / 10) * 10 || Math.round(ft)} feet`;
    const mi = m / 1609.344;
    return `${mi < 10 ? mi.toFixed(2) : mi < 100 ? mi.toFixed(1) : comma(Math.round(mi), 0)} miles`;
  }
  if (m < 1000) return `${Math.round(m)} meters`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(2) : km < 100 ? km.toFixed(1) : comma(Math.round(km), 0)} km`;
}
