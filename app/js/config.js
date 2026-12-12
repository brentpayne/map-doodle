// All provider details and tunables live here so swapping a provider is a small change.
export const LAYERS = {
  street: {
    label: 'Street',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 19,
      updateWhenIdle: false,
      crossOrigin: 'anonymous',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    },
    exportAttribution: '© OpenStreetMap contributors',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxNativeZoom: 18,
      maxZoom: 19,
      updateWhenIdle: false,
      crossOrigin: 'anonymous',
      attribution: 'Powered by Esri &mdash; Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    },
    exportAttribution: 'Powered by Esri — Esri, Maxar, Earthstar Geographics, GIS User Community',
  },
};

export const SEARCH_URL = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=';

export const PALETTE = [
  { name: 'Black', value: '#1d1d1f' },
  { name: 'White', value: '#ffffff' },
  { name: 'Red', value: '#e53935' },
  { name: 'Orange', value: '#fb8c00' },
  { name: 'Yellow', value: '#fdd835' },
  { name: 'Green', value: '#43a047' },
  { name: 'Blue', value: '#1e88e5' },
  { name: 'Purple', value: '#8e24aa' },
];

export const WIDTHS = [4, 8, 16];

export const STAMP_SETS = [
  { name: 'Signs', icon: '⭐', stamps: ['⭐', '❤️', '🚩', '📍', '✅', '❗', '❓', '⚠️', '🔥', '💤', '🎉', '🙂'] },
  { name: 'Places', icon: '🏠', stamps: ['🏠', '🏫', '🏥', '🏪', '🏰', '⛪', '🏟️', '🏕️', '⛺', '🗼', '🌉', '🏖️'] },
  { name: 'Nature', icon: '🌲', stamps: ['🌲', '🌳', '🌴', '🌵', '🌻', '🍄', '⛰️', '🌋', '🌊', '☀️', '🌈', '❄️'] },
  { name: 'Animals', icon: '🐾', stamps: ['🐶', '🐱', '🐴', '🐄', '🐻', '🦊', '🦌', '🐿️', '🦅', '🐟', '🐍', '🐾'] },
  { name: 'Travel', icon: '🚗', stamps: ['🚗', '🚌', '🚲', '🚂', '✈️', '🚁', '⛵', '🚀', '🚦', '⛽', '🅿️', '🚧'] },
  { name: 'Treasure', icon: '💎', stamps: ['❌', '💎', '🗝️', '🏴‍☠️', '⚓', '🧭', '🪙', '📦', '💰', '🗺️', '🔦', '⛏️'] },
];
export const STICKERS = STAMP_SETS.flatMap((s) => s.stamps);

export const SHAPES = [
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'box', label: 'Box' },
  { id: 'circle', label: 'Circle' },
];

// Text label size per width choice (Thin / Medium / Thick).
export const TEXT_SIZES = { 4: 18, 8: 24, 16: 34 };

// GPS trail recording
export const TRAIL_MIN_STEP_M = 5;
export const TRAIL_MAX_ACCURACY_M = 50;
export const STICKER_SIZE = 40;

export const DEFAULT_VIEW = { lat: 39.5, lng: -98.35, zoom: 4 }; // whole USA

// Gesture thresholds (design §2)
export const DISCARD_MS = 250;
export const DISCARD_PX = 30;
export const TAP_PX = 4;
export const ERASE_RADIUS = 22;

export const HISTORY_LIMIT = 100;
export const AUTOSAVE_MS = 400;
export const VIEW_SAVE_MS = 2000;
