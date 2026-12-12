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
  terrain: {
    label: 'Terrain',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Terrain_Base/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxNativeZoom: 9, // beyond z9 Esri serves 'Map data not yet available' tiles outside the US
      maxZoom: 19,
      updateWhenIdle: false,
      crossOrigin: 'anonymous',
      attribution: 'Terrain: Esri, USGS, NOAA',
    },
    exportAttribution: 'Terrain: Esri, USGS, NOAA',
  },
};

// Transparent layers drawn above the base map (any combination).
export const OVERLAYS = {
  roads: {
    label: 'Roads',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
    options: { maxNativeZoom: 19, maxZoom: 19, updateWhenIdle: false, crossOrigin: 'anonymous', attribution: 'Roads: Esri, HERE, Garmin, &copy; OpenStreetMap contributors' },
    exportAttribution: 'Roads: Esri, HERE, Garmin, © OpenStreetMap',
  },
  places: {
    label: 'Countries & names',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    options: { maxNativeZoom: 19, maxZoom: 19, updateWhenIdle: false, crossOrigin: 'anonymous', attribution: 'Borders &amp; names: Esri, HERE, Garmin' },
    exportAttribution: 'Borders & names: Esri, HERE, Garmin',
  },
};

// Countries through history (aourednik/historical-basemaps, GPL-3.0), fetched at runtime from a pinned commit.
export const HISTORY_BASE = 'https://cdn.jsdelivr.net/gh/aourednik/historical-basemaps@2bc211ee968eef5706857a171e68c199ae47c80f/geojson/';
export const HISTORY_ATTRIBUTION = 'Historical borders (approximate): <a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noopener">historical-basemaps</a>';
export const HISTORY_EXPORT_ATTRIBUTION = 'Historical borders (approximate): historical-basemaps';
// Negative = BC. Each has a file world_<year>.geojson (bc years: world_bc<N>.geojson).
export const HISTORY_YEARS = [
  -123000, -10000, -8000, -5000, -4000, -3000, -2000, -1500, -1000, -700, -500, -400, -323, -300, -200, -100, -1,
  100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1279, 1300, 1400, 1492, 1500, 1530, 1600, 1650,
  1700, 1715, 1783, 1800, 1815, 1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2000, 2010,
];
export const HISTORY_DEFAULT_YEAR = 1914;

// Directions
export const ROUTE_URLS = {
  car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
  foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
};
export const ROUTE_ATTRIBUTION = 'Routes: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">FOSSGIS / OSRM</a>, &copy; OpenStreetMap · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">fix the map</a>';
export const ROUTE_EXPORT_ATTRIBUTION = 'Routes: FOSSGIS / OSRM, © OpenStreetMap';
export const ROUTE_LIMITS_KM = { car: 5000, foot: 800 }; // straight-line; keeps requests light on a volunteer server
export const SAIL_KNOTS = 6;
export const SHIP_KNOTS = 20;
export const SAIL_MAX_CONNECTOR_KM = 350; // further than this from the sea network: "that's far from the sea"
export const FLY_KMH = 850;
export const FLY_OVERHEAD_MIN = 30;
export const ROUTE_MAX_POINTS = 1500;
export const MODES = [
  { id: 'car', emoji: '🚗', label: 'Car', color: '#1e88e5' },
  { id: 'foot', emoji: '🚶', label: 'Walk', color: '#43a047' },
  { id: 'sail', emoji: '⛵', label: 'Sail', color: '#00838f', dash: true },
  { id: 'fly', emoji: '✈️', label: 'Fly', color: '#8e24aa', dash: true },
];

export const SEARCH_URL = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=0';
export const AREA_MIN_ZOOM = 12; // "On this map" needs a town-sized view or closer (40 results max)

// Quick picks for "In this area": the word sent to search, and the pin emoji.
export const AREA_CATEGORIES = [
  { q: 'restaurant', label: 'Restaurants', emoji: '🍽️' },
  { q: 'cafe', label: 'Cafés', emoji: '☕' },
  { q: 'ice cream', label: 'Ice cream', emoji: '🍦' },
  { q: 'church', label: 'Churches', emoji: '⛪' },
  { q: 'school', label: 'Schools', emoji: '🏫' },
  { q: 'playground', label: 'Playgrounds', emoji: '🛝' },
  { q: 'park', label: 'Parks', emoji: '🌳' },
  { q: 'museum', label: 'Museums', emoji: '🏛️' },
];
export const RELIGION_EMOJI = { christian: '⛪', muslim: '🕌', jewish: '🕍', hindu: '🛕', buddhist: '🛕', sikh: '🛐' };

// Pin emoji for typed searches, by OSM type.
export const TYPE_EMOJI = {
  restaurant: '🍽️', fast_food: '🍔', cafe: '☕', ice_cream: '🍦', bakery: '🥐', pub: '🍺', bar: '🍸',
  place_of_worship: '🛐', cathedral: '⛪', church: '⛪', chapel: '⛪', mosque: '🕌', synagogue: '🕍', temple: '🛕',
  school: '🏫', kindergarten: '🏫', university: '🎓', college: '🎓', playground: '🛝', park: '🌳', garden: '🌷',
  museum: '🏛️', gallery: '🖼️', attraction: '⭐', viewpoint: '👀', zoo: '🦁', aquarium: '🐠', theme_park: '🎢',
  supermarket: '🛒', convenience: '🛒', mall: '🛍️', hospital: '🏥', clinic: '🏥', pharmacy: '💊', doctors: '🩺',
  library: '📚', toilets: '🚻', cinema: '🎬', theatre: '🎭', swimming_pool: '🏊', sports_centre: '🏟️', stadium: '🏟️',
  pitch: '⚽', hotel: '🏨', fuel: '⛽', parking: '🅿️', station: '🚉', bus_station: '🚌', police: '🚓',
  fire_station: '🚒', post_office: '📮', bank: '🏦', castle: '🏰', ruins: '🏚️', monument: '🗿', memorial: '🗿',
  beach: '🏖️', peak: '⛰️', bicycle_rental: '🚲', toy: '🧸', books: '📖', bicycle: '🚲',
};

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
