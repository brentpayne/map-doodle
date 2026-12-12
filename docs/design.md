# Map Doodle — design

Status: draft for implementation, 2026-12-12. Working name "Map Doodle".

**Parent answers (2026-12-12):** son is 10–13, so tool buttons show an icon plus a short label and the fuller toolset is fine. Hosting is GitHub Pages under the parent's account. **Lead's calls:** the keyless Esri satellite layer is accepted for personal use, with a key as the fallback. Because lost drawings are an anti-goal, "Back up / restore all maps to a file" moves from Optional into v1: a JSON download via the share sheet, plus an import file picker in the gallery.

## 1. Intent

A parent asked for "an app I can install on my son's iPad that allows you to draw on maps with touch screens." Map Doodle is a real map (street and satellite) that a child of roughly 6–12 can scribble on with a finger: routes to school, treasure maps, "my house", invented countries. The drawing stays stuck to the ground when the map moves.

**Goals**
- Open, find a place, draw within 30 seconds, with no reading required beyond a map name.
- Drawing and moving the map never fight each other.
- Work is never lost: autosave always, undo for everything, confirm before anything destructive.
- Looks like a tool, not a toy: plain icons, calm colours, no mascots or sounds.

**Non-goals (v1)**: collaboration, accounts, sync between devices, offline maps, vector editing of strokes, iPhone-sized layout, Android polish.

**Anti-goals**
- A drawing disappearing by accident (stray palm, app closed, mis-tap on Clear or Delete).
- A stray line appearing when the child meant to pan or pinch.
- Tap targets under 56 px; controls that need precision or a long press to discover.
- Ads, accounts, analytics, third-party scripts, any link that leaves the app (attribution links excepted, see §4).

## 2. Core interaction: drawing vs. pan/zoom

| Option | For | Against |
|---|---|---|
| A. Mode toggle only (Draw / Move) | Unambiguous | Constant toggling; "why won't it move?" |
| B. One finger draws, two fingers pan/zoom | No toggling; matches Procreate, Notes | Long one-finger pans impossible; pinch start can leave a stray mark |
| C. Pencil draws, finger pans | Best when a Pencil exists | Useless without a Pencil; we don't know there is one |

**Decision: B, plus a Hand tool, plus Pencil palm rejection.** Tools are Hand, Pen, Eraser, Sticker. Two fingers always pan/zoom whatever the tool. The Hand tool gives ordinary one-finger map panning for long trips. Large +/− buttons cover children who cannot pinch.

Exact behaviour (Pointer Events on the map container; `touch-action: none`):

1. **Hand tool**: Leaflet defaults (one-finger drag, pinch, double-tap zoom).
2. **Pen / Eraser / Sticker**: `map.dragging` and `doubleClickZoom` disabled, `touchZoom` left enabled. First pointer down starts a *candidate* stroke; it renders immediately.
3. **Second finger lands mid-stroke**:
   - stroke younger than 250 ms **or** shorter than 30 px: discard it silently (it was the start of a pinch). Nothing enters undo history.
   - otherwise: commit the stroke as drawn so far (a long careful line must not vanish because a palm landed). It is undoable.
   Either way the gesture becomes pan/zoom, and **no drawing resumes until every finger has lifted**. A finger left down after a pinch does not draw.
4. `pointercancel` (system swipe, notification): same rule as 3.
5. **Tap without moving** (under 4 px): Pen makes a dot, Sticker places a stamp, Eraser removes the stroke under the finger.
6. **Apple Pencil** (`pointerType === "pen"`): always draws with the current drawing tool, even in Hand. While a pen stroke is in progress, touch pointers are ignored (palm rejection) and do not trigger rule 3.
7. A stroke that starts on the map continues under toolbars (pointer capture). A pointer that starts on a toolbar never draws.
8. Page-level pinch, double-tap zoom, text selection, callout and rubber-band scrolling are all suppressed (`gesturestart` preventDefault, `user-select: none`, `-webkit-touch-callout: none`, fixed body, `overscroll-behavior: none`).
9. A new map opens in Hand (you have to get somewhere first); an existing map opens in the last tool used. Choosing a colour or width selects Pen. First run shows a one-line dismissible hint: "Two fingers move the map."

## 3. Geography anchoring and stroke width

- Each pointer sample is converted with `map.containerPointToLatLng` at capture time and stored as `[lat, lng]` (7 decimals). Coalesced events are used where available; the committed stroke is simplified with `L.LineUtil.simplify` at 1 px tolerance.
- Committed items are Leaflet layers on a single canvas renderer (`L.canvas({ padding: 0.5 })`), so Leaflet handles reprojection on pan and zoom. The in-progress stroke is drawn on the same renderer as a live polyline.
- **Width is screen-constant** (CSS pixels at every zoom). Rationale: a route drawn at street level stays visible when zoomed out to the city; it is Leaflet's native behaviour; it exports predictably. Known cost: a small detailed doodle becomes a blob when zoomed far out. Each stroke records the zoom it was drawn at (`z`) so a later version can fade or scale without a migration.
- Stickers are also screen-constant, anchored at their centre.

## 4. Map providers (terms checked 2026-12-12)

| Layer | URL | Signup | Terms that bind us |
|---|---|---|---|
| Street: OSM standard tiles | `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, maxZoom 19 | None | Visible "© OpenStreetMap contributors" linking to openstreetmap.org/copyright; browser must send a real Referer (do not set a `no-referrer` policy); honour HTTP caching; **no bulk download, no prefetch, no offline packs**; service is best-effort with no guarantee. One family is far below any concern. |
| Satellite: Esri World Imagery | `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`, `maxNativeZoom` 18, `maxZoom` 19 | None technically | Attribution "Powered by Esri" plus "Esri, Maxar, Earthstar Geographics, and the GIS User Community". **Honest caveat**: the endpoint answers without a key and is commonly used this way, but Esri's terms expect apps to use an ArcGIS account and API key. Personal, non-commercial, tiny-volume use is low risk but is a grey area, not a grant. |
| Search: Nominatim | `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=` | None | Max 1 request/second, **no autocomplete** (search on submit only), cache results, attribution as OSM. |

Fallback if the parent wants the satellite layer fully above board: a free ArcGIS Location Platform account (API key, free monthly basemap tile allowance) or MapTiler free tier. The layer definition lives in one config object so this is a five-line change. Confirm current free-tier numbers at signup time.

**CORS / export**: both tile servers return `Access-Control-Allow-Origin: *` (verified with a request carrying an `Origin` header). Both layers must be created with `crossOrigin: "anonymous"` from first load so cached tiles never taint the export canvas.

**Privacy, stated plainly**: tile and search servers see the iPad's IP address and which areas are viewed and searched. Nothing else leaves the device.

## 5. v1 feature set

- **Pen**: 8 colours (black, white, red, orange, yellow, green, blue, purple), 3 widths (4 / 8 / 16 px), round caps and joins.
- **Eraser**: stroke-level. Tap or drag; any stroke or sticker within 22 px of the finger is removed. One drag is one undo step.
- **Stickers**: 12 system emoji (house, star, heart, flag, tree, car, X mark, pin, tent, paw, treasure chest stand-in "gem", smiley). No image assets. Lowest priority item inside v1.
- **Undo / redo**: operation stack (`add`, `remove`, `clear`), 100 deep, per open map, in memory.
- **Clear**: confirm dialog with two large buttons ("Keep my drawing" is the prominent one). Clear is itself undoable.
- **Find**: search field (submit only, up to 5 results as large rows) and "Where am I" (Geolocation, one-shot `flyTo`, plain message if denied). No continuous tracking.
- **Street / Satellite** toggle, saved per map.
- **Maps gallery**: thumbnail grid; New, open, rename, delete (confirm dialog). The last open map reopens on launch.
- **Share picture**: PNG of the current view. Composite onto an offscreen canvas at device pixel ratio: loaded tile images at their positions, then strokes and stickers via `latLngToContainerPoint`, then attribution text burned into the corner. Deliver with `navigator.share({ files })` (Save Image / AirDrop); fallback is a full-screen preview with "press and hold to save". If the canvas is tainted or a tile is missing, export the drawing on a plain background and say so.
- **Shell**: `display: standalone`, `viewport-fit=cover`, all bars padded with `env(safe-area-inset-*)`, landscape and portrait, light theme only.

## 6. Layout

All controls at least 56×56 px with 8 px gaps; colour swatches 48 px inside a 56 px hit area. Leaflet's attribution stays visible bottom-right and is never covered.

Landscape (1180×820 typical):

```
+--------------------------------------------------------------------------+
| [Maps]  My treasure map (tap to rename)   [Find] [Me] [Street|Sat] [Share]|
+------+-------------------------------------------------------------------+
| Hand |                                                             [ + ] |
| Pen  |                                                             [ - ] |
| Erase|                                                                   |
| Stamp|                         M A P                                     |
|------|                                                                   |
| o o  |                                                                   |
| o o  |  colours (2 x 4)                                                  |
| o o  |                                                                   |
| o o  |                                                                   |
|------|                                                                   |
| . o O|  widths                                                           |
|------|                                                                   |
| Undo |                                                                   |
| Redo |                                                                   |
| Clear|                                       (c) OpenStreetMap contributors|
+------+-------------------------------------------------------------------+
```

Portrait: the left rail becomes a two-row bottom bar; the top bar collapses Find/Me/Layer/Share into icons only.

```
+----------------------------------------------+
| [Maps]  My treasure map      [F][Me][L][Sh]  |
+----------------------------------------------+
|                                        [ + ] |
|                  M A P                 [ - ] |
|                                              |
|                         (c) OpenStreetMap    |
+----------------------------------------------+
| Hand Pen Erase Stamp | . o O | Undo Redo Clr |
| o  o  o  o  o  o  o  o   (colours)           |
+----------------------------------------------+
```

The active tool has a filled background; the Pen icon is tinted with the current colour. Stamp opens a 4×3 popover above the rail. Gallery is a full-screen grid of 240 px cards with a large "+ New map" card first.

## 7. Data model and storage

IndexedDB database `map-doodle`, version 1, hand-written ~40-line promise wrapper (no library).

```
store "maps" (keyPath "id")
{
  id: "m_<uuid>", name: "My treasure map",
  createdAt, updatedAt,                       // epoch ms
  view: { lat, lng, zoom }, base: "street" | "satellite",
  items: [
    { id, t: "stroke",  color: "#e53935", width: 8, z: 16, pts: [[lat,lng], ...] },
    { id, t: "sticker", emoji: "⭐", size: 40, at: [lat,lng] }
  ],
  thumb: Blob | null                          // 480x320 PNG
}
store "meta" (key-value): schemaVersion, lastMapId, lastTool, lastColor, lastWidth, hintSeen
```

- **Autosave**: every committed operation schedules a whole-document write 400 ms later; view changes debounce at 2 s; `visibilitychange → hidden` and `pagehide` flush immediately. There is no Save button.
- Thumbnail regenerates when leaving a map (reuses the export compositor); failure leaves the old one.
- Call `navigator.storage.persist()` on first launch.
- **Limits to state to the parent**: drawings live only on that iPad, inside the installed app. Removing the home-screen icon deletes them. Storage is tied to the site address, so moving hosting later strands old drawings (see §11).

## 8. Architecture

No build step, ES modules, relative URLs everywhere (the app is served from a sub-path).

```
app/
  index.html  manifest.webmanifest  sw.js
  css/app.css
  js/main.js        boot, routing between gallery and editor
  js/config.js      tile layers, search URL, palette, sizes
  js/mapview.js     Leaflet setup, layers, locate, zoom buttons
  js/gestures.js    pointer state machine from §2 (no Leaflet imports; unit-testable)
  js/drawing.js     items <-> Leaflet layers, hit-testing for eraser
  js/history.js     undo/redo stack (pure)
  js/store.js       IndexedDB wrapper, autosave scheduler
  js/exporter.js    PNG compositor, thumbnails, share
  js/search.js      Nominatim client with 1 req/s guard
  js/ui.js          toolbars, dialogs, gallery
  icons/            icon-180.png (apple-touch-icon), icon-192.png, icon-512.png, inline SVG tool icons
  vendor/leaflet/   leaflet.js, leaflet.css, images/   (+ VERSION.txt)
tests/              Playwright specs, fixtures/tile.png
docs/design.md
package.json        dev only: @playwright/test, http-server
```

- **Leaflet 1.9.4** (current stable), not MapLibre: we only need raster tiles, it is ~42 KB gzipped, needs no WebGL, and its canvas renderer and pinch handling do most of §2–3. Vendor with `npm pack leaflet@1.9.4`, copy `dist/leaflet.js`, `dist/leaflet.css`, `dist/images/` into `app/vendor/leaflet/`, record version and tarball SHA in `VERSION.txt`. No other runtime dependency; no CDN.
- **Dev only**: `@playwright/test` (latest 1.x, pinned in `package.json`) and `http-server`.
- **Service worker**: precache the app shell under a versioned cache name; cache-first for shell with update on next launch; **tiles and Nominatim are passed straight through to the network** (the browser HTTP cache handles them, which complies with OSM policy). Offline, the app opens and drawings show over grey tiles with an "No internet — map pictures will come back" banner.
- iOS meta: `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style=default`, `apple-touch-icon`. Target iPadOS 16+.

## 9. Testing

**Automated (Mac, `npx playwright test`)**: WebKit project with the `iPad Pro 11 landscape` descriptor plus one portrait run; Playwright `webServer` serves `app/` on localhost. All tile and Nominatim requests are routed to local fixtures, so tests are deterministic and never touch OSM. The app exposes a read-only `window.__md` (item count, tool, view, history depth) only when loaded with `?test=1`.

Multi-touch is driven by a helper that dispatches synthetic `PointerEvent`s (`pointerType`, `pointerId`) on the map container; Leaflet 1.9 uses pointer events on WebKit, so the same helper drives pinch.

Specs:
1. One-finger drag in Pen adds one stroke; its lat/lng are unchanged after pan and zoom, and its screen position moves with the map.
2. Second pointer at 100 ms: no stroke, map zoom/centre changes. Second pointer after a long stroke: stroke kept, then map moves.
3. Remaining finger after a pinch does not draw.
4. Pen pointer draws in Hand tool; touch during pen stroke is ignored.
5. Hand tool drag pans and adds nothing.
6. Eraser removes the hit stroke only; undo restores it; redo removes it again.
7. Clear requires confirm; cancel keeps items; undo after clear restores all.
8. Reload restores map, view, base layer and items; flush on `visibilitychange`.
9. Gallery: create, rename, delete-with-confirm, reopen last map.
10. Export yields a non-empty, untainted PNG blob containing stroke pixels.
11. Every interactive control's bounding box is at least 56×56 px in both orientations.
12. Service worker: second load succeeds with network offline.

`gestures.js` and `history.js` also get plain module tests run in the page.

**Visual checks by agents**: use `page.screenshot()` (page viewport only) or an element screenshot. Never capture the desktop or whole screen.

**Manual iPad checklist** (synthetic events cannot prove real Safari gesture arbitration):
- Add to Home Screen; launches without Safari chrome; icon and name correct.
- Draw fast scribbles: no lag, no page scroll, no text-selection bubble, no double-tap zoom.
- Pinch in Pen mode: no stray mark. Rest a palm mid-stroke: line is kept.
- Rotate with a drawing open; nothing under the notch, home indicator or rounded corners.
- Swipe the app away, relaunch: same map, same drawing.
- Airplane mode: app opens, drawing visible, banner shown.
- Share picture → Save Image lands in Photos with attribution visible.
- Location prompt: allow and deny paths. Pencil, if owned: draws while a finger pans.
- Hand the iPad to the child for five minutes and watch without helping.

## 10. Definition of done ("usable")

1. Installs from the hosted HTTPS URL to the home screen and runs standalone in both orientations.
2. Street and satellite layers load with correct, visible attribution.
3. One finger draws; two fingers pan/zoom in every tool; a pinch never leaves a mark; a long stroke is never discarded.
4. Strokes and stickers stay on their geography at every zoom.
5. 8 colours, 3 widths, eraser, stickers, undo/redo (at least 100 steps) all work.
6. Clear and Delete need confirmation; Clear can be undone.
7. Killing the app at any moment loses at most the stroke in progress.
8. Multiple named maps: create, rename, reopen, delete; back up all maps to a file and restore from it.
9. Search and "Where am I" move the map; failures show a plain message.
10. Share picture produces a PNG with map, drawing and attribution.
11. All controls at least 56 px; nothing hidden behind a long press.
12. No network requests except tiles, Nominatim and the app's own origin.
13. All automated specs pass; the manual checklist has been run on the real iPad.

## 11. Hosting and deploy

**Recommendation: GitHub Pages.** The parent needs a free GitHub account, nothing else. No map-service signup is required for v1.

1. Create a public repository `map-doodle` and push this project (Pages on the free plan needs a public repo; the app contains no personal data).
2. Add a Pages workflow (`actions/upload-pages-artifact` with `path: app`, then `actions/deploy-pages`); in Settings → Pages choose "GitHub Actions".
3. The app is live at `https://<user>.github.io/map-doodle/`. Bump the cache version in `sw.js` on every release.
4. On the iPad: open the URL in Safari → Share → Add to Home Screen.

If the parent wants the source private, use Cloudflare Pages (free account, `wrangler pages deploy app`). **Choose once**: iOS ties saved drawings to the site address, so switching host later means the old drawings stay behind in the old install.

## 12. Optional, later

Apple Pencil pressure and tilt; highlighter (translucent) pen; white outline under strokes for legibility on satellite; shapes and arrows; text labels; distance measuring ("how far is school?"); GPS trail recording; backup and restore of a map as a file; sharing a map between devices; offline map areas (needs a provider that permits it, not OSM standard tiles); zoom-scaled strokes; duplicate map; more sticker sets; dark theme; parental notes or a lock on Delete.

## 13. v1.1 (2026-12-12): optional improvements built
Everything in §12 is built, except offline map areas, because OSM's tile policy forbids it; it needs a provider account. In more detail:
- **Pencil pressure:** per-point `pr` array on strokes, painted segment by segment. Tilt is not used.
- **Marker:** `hl` strokes at 40% opacity and 2.5× width.
- **Satellite outlines:** a contrasting halo on every stroke when the base is satellite. It is automatic, with no toggle.
- **Shapes:** line, arrow (`arrow` flag; the head is screen-constant), box and circle, stored as stroke points built in screen space.
- **Text labels:** `t:"text"` items (`text`, `color`, `size`, `at`).
- **Measure:** path length in miles/feet or km/m, which can be switched; it is not saved.
- **Walk:** watchPosition, accuracy at most 50 m, steps at least 5 m, wake lock; commits a `dash` stroke with no simplification.
- **Movement:** fling momentum, and an animated pinch snap.
- **Gallery and stamps:** duplicate a map; six stamp sets.
- **Send:** a single-map `.mapdoodle.json`, imported with Restore.
- **Parent lock:** a 4-digit PIN in meta `parentPin` is required for Delete.
- **Dark theme:** `prefers-color-scheme`.
- **Rendering:** one `paintStroke` (`js/ink.js`) draws both the screen (`InkLine` canvas layer) and the exported PNG.

## 14. v1.2 design: layers, history, better search, directions (2026-12-12)
The parent asked for: search for cities, countries and locations; roads; historic maps and countries; and directions by road, walking, sailing and flying. **No signups.** Every source below was checked live with CORS today.

### Layers (the top-bar "Satellite" toggle becomes a **Layers** popover)
- **Base**, one of:
  - Street (OSM).
  - Satellite (Esri World_Imagery).
  - **Terrain** (Esri World_Terrain_Base, native z≤13, no labels; a clean background for history).
- **Overlays**, any combination, in a custom pane at z 250 (above base tiles, below history and drawings):
  - **Roads** (Esri Reference/World_Transportation).
  - **Countries & names** (Esri Reference/World_Boundaries_and_Places).
- Stored per map: `doc.base` adds 'terrain'; new `doc.overlays = {roads, places}` and `doc.history = {on, year}`.

### History: countries through time
- **Data:** aourednik/historical-basemaps GeoJSON, 59 snapshot years from 123000 BC to 2012 (1–3.5 MB each). Fetched at runtime from jsDelivr, pinned to commit 2bc211ee…, and cached by the SW (cache-first, runtime cache). GPL-3.0; we don't redistribute it. Attribution: "Historical borders: historical-basemaps (A. Ourednik), approximate".
- **Rendering:**
  - Polygons on their own canvas renderer in pane 'history' (z 350): pastel fill from a hash of NAME at 35%, 1 px dark border.
  - Labels are DOM markers in pane z 380 (pointer-events none), shown only when the feature's on-screen bbox is wider than its label. They are refreshed on zoomend.
- **Controls** in the Layers popover: History on/off; a year stepper (◀ year ▶, ≥56 px); a range slider over the snapshot list. Years are shown as "500 BC" / "1914".
  - Turning History on while on Street switches the base to Terrain, which the user can switch back.
- **Tap to identify:** in the Move tool, a tap (a transform with no movement) on a history polygon toasts "Roman Empire · in 100 AD" (point-in-polygon on the loaded features).

### Search
- Results show a type chip: Country, State, City, Town, Village, Landmark, or category · type.
- Results use `accept-language` set to the device language. A country result fits its bbox.
- Placeholder: "Search for a city, country or place". Still submit-only, at most 1 request per second (Nominatim policy).

### Directions (new top-bar button)
- **Panel:**
  - From and To fields. Each has "Me" (geolocation) and "Pick on map" (the next tap on the map sets it; a banner says so).
  - Typed names are geocoded with the first Nominatim result, and the resolved name is shown.
  - Mode buttons: 🚗 Car, 🚶 Walk, 🚲 Bike, ⛵ Sail, ✈️ Fly. "Go" computes the route.
- **Result:**
  - A preview line (thick, haloed, colour per mode) with start and end pins, and a chip such as "🚗 412 km · about 4 h 30 min".
  - **Add to map** commits a stroke item (dashed for Sail and Fly) plus 🚩/📍 stickers, as one undo step. **Clear** removes the preview.
- **Car, Walk, Bike:** routing.openstreetmap.de/routed-{car,foot,bike} (OSRM v5).
  - Policy: at most 1 request per second, attribution, and a "fix the map" link. Attribution "Routes: FOSSGIS / OSRM, © OpenStreetMap" plus a link to openstreetmap.org/fixthemap, shown while a route is displayed.
  - `overview=full` under 300 km straight-line, otherwise `simplified`.
  - NoRoute (e.g. across an ocean) gives a plain message suggesting Sail or Fly.
- **Sail:**
  - Eurostat searoute "marnet_plus_50km" sea-lane network (EUPL-1.2), converted once offline from GPKG to a compact JSON graph, vendored at app/data/marnet.json with its licence notice, and loaded lazily.
  - The browser runs Dijkstra (A*) with a binary heap. Start and end snap to the nearest network node, joined by a straight dashed connector from the land point. The route is unwrapped across the antimeridian.
  - Time at sailboat speed (6 kn), also shown for a ship (20 kn): "about 9 days by sailboat (3 days by ship)".
- **Fly:** a great-circle path (64 slerp points, unwrapped). Time is distance ÷ 850 km/h + 30 min.
- **Units:** follow the measure units setting.

### Export
- **Tiles:** collected from every pane, sorted by pane z-index, then zoom level, then DOM order.
- **History:** the history canvas is drawn in by its screen rect, and visible labels by fillText.
- **Attribution:** burned in from the active layers.

### Not doing
Old scanned map imagery (David Rumsey, NLS and similar) needs API keys. It is an optional later add with a parent signup.

### v1.2 as built (2026-12-12)
§14 was implemented with all of Fable's design-review points. The code review then found one blocker: Terrain served "no data" tiles above z9 outside the US, so `maxNativeZoom` is now 9. Its 7 should-fixes are also done: the history year race, cancelled touches being read as taps, Pencil "Tap map", stale Go requests, the `toString` base check on restore, the routing credit kept while route strokes exist (`src: 'osrm'`), and the nits. The Bike mode was dropped.

## 15. v1.3 design: search in this area (2026-12-12)
**Request:** search for churches, restaurants and the like, and show them in the area on screen.

**Source:**
- Nominatim with `viewbox=<current map bounds>&bounded=1&limit=40`. Checked live: restaurant 40, church 28, playground 40, ice cream 40, museum 28, café 26, school 40 results in central London.
- It goes through the existing search queue (1 request per second, cached). The cache key includes the box, rounded to 3 decimals.
- Overpass was rejected: the main instance bans us outright, and its policy allows only one-off use.
- Limitation: the "pizza" kind of cuisine search returns nothing, so the empty message suggests category words.

**UI (in the existing Find panel):**
- A two-button switch: 🌍 **Anywhere** | 🔍 **In this area**.
  - It defaults to *In this area* when zoom ≥ 13, otherwise *Anywhere*, and remembers the last choice for the session.
- In-area mode shows category chips, about 12 of them, each 56 px or more: Restaurants 🍽️, Cafés ☕, Ice cream 🍦, Churches ⛪, Schools 🏫, Playgrounds 🛝, Parks 🌳, Museums 🏛️, Shops 🛒, Hospitals 🏥, Libraries 📚, Toilets 🚻. Typed words work too.
- Below zoom 10, the search is refused: "Zoom in closer to search this area."
- Results:
  - Emoji pins on the map in a `results` marker pane. They don't use pointer events; taps are hit-tested by the editor.
  - A list in the panel (name, kind, street). Tapping a list item flies to it.
  - The panel closes and a chip shows "⛪ 28 here" with **Search here** (re-run in the current view), **Keep on map**, and ✕.
  - **Keep on map** commits a sticker per result as one undo step.
- A tap on a pin in Move toasts its name and kind. Precedence: directions picking, then pins, then history identify.
- The emoji comes from the chip category, or else from a type map (place_of_worship → 🛐, restaurant → 🍽️ …), or 📍.
- Pins are cleared on a new map, on exit, or when ✕ is tapped.

### v1.3 as built (2026-12-12)
Changes from Fable's design review:
- **Layout:** no Anywhere/In-this-area switch. The search box always searches anywhere; a separate **On this map** button and 8 category buttons search the view.
- **Limits:** a minimum zoom of 12. The count shows "40+ … zoom in for more" when it hits the limit.
- **Pins:** above the stamps, with a white disc behind each emoji. Religion-specific emoji (⛪🕌🕍🛕, else 🛐).
- **Keeping pins:** **Keep all** adds stamps. Tapping a pin offers **Keep this one**, which adds the stamp plus its name, or the stamp only if the place has no name.
- **Search here:** enabled only after the map moves. Requests that are superseded are never sent. Showing results switches to Move so that pins can be tapped.
