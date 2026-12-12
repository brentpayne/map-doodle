// Layers popover: base map (Street / Satellite / Terrain), overlays (Roads, Countries & names) and
// "Countries in history" with a year picker. Changes go through callbacks; the editor owns the document.
import { LAYERS, OVERLAYS, HISTORY_YEARS } from './config.js';
import { formatYear, nearestYear } from './borders.js';
import { el, icon } from './ui.js';

const BASE_EMOJI = { street: '🗺️', satellite: '🛰️', terrain: '⛰️' };
const OVERLAY_EMOJI = { roads: '🛣️', places: '🏳️' };

export class LayerPanel {
  /**
   * cb: { setBase(key), setOverlay(key, on), setHistory(on), setYear(year, { now }) }
   */
  constructor(cb) {
    this.cb = cb;
    this.state = { base: 'street', overlays: {}, history: { on: false, year: 1914 } };
    this.loading = false;
    this.stepTimer = 0;
    const p = el('div', { class: 'popover layerpop', hidden: true, 'data-panel': 'layers' });
    p.append(el('h3', {}, 'Map'));
    const bases = el('div', { class: 'seg' });
    this.baseBtns = Object.entries(LAYERS).map(([key, def]) => {
      const b = el('button', { type: 'button', class: 'btn opt', 'data-base': key, 'aria-label': `${def.label} map`, onclick: () => this.cb.setBase(key) },
        `<span class="opt-ic">${BASE_EMOJI[key] || ''}</span><span class="lbl">${def.label}</span>`);
      bases.append(b);
      return b;
    });
    p.append(bases, el('h3', {}, 'Show on top'));
    const ovs = el('div', { class: 'seg' });
    this.overlayBtns = Object.entries(OVERLAYS).map(([key, def]) => {
      const b = el('button', { type: 'button', class: 'btn opt', 'data-overlay': key, 'aria-label': def.label, 'aria-pressed': 'false', onclick: () => this.cb.setOverlay(key, !this.state.overlays[key]) },
        `<span class="opt-ic">${OVERLAY_EMOJI[key] || ''}</span><span class="lbl">${def.label}</span>`);
      ovs.append(b);
      return b;
    });
    p.append(ovs, el('h3', {}, 'History'));
    this.histBtn = el('button', { type: 'button', class: 'btn opt wide-opt', 'data-act': 'history', 'aria-pressed': 'false', 'aria-label': 'Countries in history', onclick: () => this.cb.setHistory(!this.state.history.on) },
      '<span class="opt-ic">🏛️</span><span class="lbl">Countries in history</span>');
    p.append(this.histBtn);

    const years = el('div', { class: 'years', hidden: true });
    this.prevBtn = el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Earlier', 'data-act': 'year-prev', onclick: () => this.step(-1) }, icon('chevL'));
    this.nextBtn = el('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Later', 'data-act': 'year-next', onclick: () => this.step(1) }, icon('chevR'));
    this.yearLbl = el('span', { class: 'year', 'data-role': 'year' });
    this.spinner = el('span', { class: 'spin', hidden: true, 'aria-label': 'Loading' });
    const stepper = el('div', { class: 'stepper' });
    stepper.append(this.prevBtn, this.yearLbl, this.spinner, this.nextBtn);
    this.slider = el('input', { type: 'range', min: '0', max: String(HISTORY_YEARS.length - 1), step: '1', 'aria-label': 'Year', 'data-role': 'year-slider' });
    // Scrubbing only updates the label; the (multi-MB) year loads when the finger lifts.
    this.slider.addEventListener('input', () => { this.yearLbl.textContent = formatYear(HISTORY_YEARS[+this.slider.value]); });
    this.slider.addEventListener('change', () => this.cb.setYear(HISTORY_YEARS[+this.slider.value], { now: true }));
    this.note = el('p', { class: 'muted small' }, 'Borders long ago are approximate. Tap a country in Move to see its name.');
    years.append(stepper, this.slider, this.note);
    this.years = years;
    p.append(years);
    this.panel = p;
  }

  get isOpen() { return !this.panel.hidden; }
  toggle() { this.panel.hidden = !this.panel.hidden; }
  close() { this.panel.hidden = true; }

  step(dir) {
    const i = HISTORY_YEARS.indexOf(nearestYear(this.state.history.year));
    const j = Math.max(0, Math.min(HISTORY_YEARS.length - 1, i + dir));
    if (j === i) return;
    const year = HISTORY_YEARS[j];
    this.state.history.year = year;
    this.renderYear(year);
    clearTimeout(this.stepTimer);
    this.cb.setYear(year, { now: false }); // the editor saves it now and loads after a short pause
  }

  setLoading(on) {
    this.loading = on;
    this.spinner.hidden = !on;
  }

  renderYear(year) {
    this.yearLbl.textContent = formatYear(year);
    this.slider.value = String(HISTORY_YEARS.indexOf(nearestYear(year)));
    const i = HISTORY_YEARS.indexOf(nearestYear(year));
    this.prevBtn.disabled = i <= 0;
    this.nextBtn.disabled = i >= HISTORY_YEARS.length - 1;
  }

  render(state) {
    this.state = state;
    for (const b of this.baseBtns) b.classList.toggle('active', b.dataset.base === state.base);
    for (const b of this.overlayBtns) {
      const key = b.dataset.overlay;
      const on = !!state.overlays[key];
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      // Modern names would clash with the historical map, so they rest while History is on.
      b.disabled = key === 'places' && state.history.on;
    }
    this.histBtn.classList.toggle('active', state.history.on);
    this.histBtn.setAttribute('aria-pressed', String(state.history.on));
    this.years.hidden = !state.history.on;
    this.renderYear(state.history.year);
  }
}
