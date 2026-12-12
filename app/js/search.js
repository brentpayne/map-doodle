// Nominatim search: submit-only, at most 1 request per second, cached. Every geocode in the app goes through here.
import { SEARCH_URL } from './config.js';

const cache = new Map();
let lastRequest = 0;
let chain = Promise.resolve();

const KINDS = {
  country: 'Country', state: 'State', province: 'Province', region: 'Region', county: 'County',
  city: 'City', town: 'Town', village: 'Village', hamlet: 'Village', suburb: 'Neighborhood', neighbourhood: 'Neighborhood',
  quarter: 'Neighborhood', borough: 'Borough', municipality: 'Town', island: 'Island', archipelago: 'Islands',
  continent: 'Continent', ocean: 'Ocean', sea: 'Sea', bay: 'Bay', lake: 'Lake', river: 'River', peak: 'Mountain',
  volcano: 'Volcano', mountain_range: 'Mountains', national_park: 'Park', park: 'Park', road: 'Street',
  aerodrome: 'Airport', airport: 'Airport', station: 'Station', school: 'School', university: 'University',
  museum: 'Museum', attraction: 'Landmark', monument: 'Monument', memorial: 'Monument', castle: 'Castle',
  ruins: 'Ruins', archaeological_site: 'Ancient site', stadium: 'Stadium', zoo: 'Zoo', theme_park: 'Theme park',
  building: 'Building', house: 'Address', postcode: 'Postcode',
  restaurant: 'Restaurant', cafe: 'Café', fast_food: 'Fast food', ice_cream: 'Ice cream', bakery: 'Bakery', pub: 'Pub',
  place_of_worship: 'Place of worship', cathedral: 'Cathedral', church: 'Church', playground: 'Playground',
  supermarket: 'Supermarket', hospital: 'Hospital', library: 'Library', toilets: 'Toilets', cinema: 'Cinema',
};
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

/** Friendly label for what a result is: "Country", "City", "Landmark"… */
export function kindOf(r) {
  for (const k of [r.addresstype, r.type, r.category]) if (own(KINDS, k)) return KINDS[k];
  if (r.category === 'tourism' || r.category === 'historic') return 'Landmark';
  if (r.category === 'natural' || r.category === 'waterway') return 'Nature';
  if (r.category === 'amenity' || r.category === 'shop') return 'Place';
  const k = r.addresstype || r.type || '';
  return k ? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Place';
}

/**
 * Search Nominatim. With `area` ({ south, west, north, east }) only places inside that box are returned
 * (up to 40) — used for "In this area" (restaurants, churches…).
 */
export function searchPlaces(query, { area = null, lang = null, isStale = null } = {}) {
  const q = query.trim();
  if (!q) return Promise.resolve([]);
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const box = area ? [r3(area.west), r3(area.north), r3(area.east), r3(area.south)].join(',') : '';
  const key = `${q.toLowerCase()}|${box}|${lang || ''}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  // Serialize requests so two lookups (e.g. From and To) still honour the 1-per-second limit.
  const run = chain.then(async () => {
    if (cache.has(key)) return cache.get(key);
    const wait = lastRequest + 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (isStale && isStale()) return null; // superseded while queued: don't spend a request on it
    lastRequest = Date.now();
    const url = `${SEARCH_URL}${box ? `&limit=40&bounded=1&extratags=1&viewbox=${box}` : '&limit=6'}${lang ? `&accept-language=${lang}` : ''}&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Search failed (${res.status})`);
    const data = await res.json();
    const results = data.map((r) => {
      const full = String(r.display_name || '');
      const name = String(r.name || full.split(',')[0] || 'Place');
      return {
        name,
        detail: full.startsWith(name) ? full.slice(name.length).replace(/^,\s*/, '') : full,
        full,
        kind: kindOf(r),
        type: String(r.type || ''),
        category: String(r.category || ''),
        religion: String((r.extratags && r.extratags.religion) || ''),
        named: !!r.name,
        lat: +r.lat,
        lng: +r.lon,
        bbox: r.boundingbox ? [[+r.boundingbox[0], +r.boundingbox[2]], [+r.boundingbox[1], +r.boundingbox[3]]] : null,
      };
    }).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
    cache.set(key, results);
    while (cache.size > 50) cache.delete(cache.keys().next().value);
    return results;
  });
  chain = run.catch(() => {});
  return run;
}
