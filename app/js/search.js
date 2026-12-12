// Nominatim search: submit-only, at most 1 request per second, cached.
import { SEARCH_URL } from './config.js';

const cache = new Map();
let lastRequest = 0;

export async function searchPlaces(query) {
  const q = query.trim();
  if (!q) return [];
  const key = q.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const wait = lastRequest + 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();
  const res = await fetch(SEARCH_URL + encodeURIComponent(q), { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const data = await res.json();
  const results = data.map((r) => ({
    name: r.display_name,
    lat: +r.lat,
    lng: +r.lon,
    bbox: r.boundingbox ? [[+r.boundingbox[0], +r.boundingbox[2]], [+r.boundingbox[1], +r.boundingbox[3]]] : null,
  }));
  cache.set(key, results);
  return results;
}
