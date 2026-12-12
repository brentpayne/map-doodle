# Map Doodle

Draw on real maps (street or satellite) on an iPad. It's a home-screen web app with no accounts, no ads and no tracking. Drawings are saved on the iPad itself.

## Install on the iPad
1. Open the app's GitHub Pages address in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Always launch it from the home-screen icon. Its drawings belong to that icon: deleting the icon deletes the drawings, so use **Maps → Back up** now and then.

## How it works
- **One finger** draws with any drawing tool. **Two fingers** move and zoom the map, whatever tool is selected.
- **Move** tool: one finger pans, and a quick flick glides. The **+ / −** buttons zoom.
- Tools:
  - **Pen** (Apple Pencil pressure makes lines thicker or thinner)
  - **Marker** (see-through highlighter)
  - **Eraser**
  - **Stamp** (six sets: signs, places, nature, animals, travel, treasure)
  - **Text** labels
  - **Shape** (line, arrow, box, circle)
  - **Measure** (drag along a path to see how far it is; tap the distance to switch miles and km)
- **Walk** records a dashed GPS trail while you walk. Keep the app open on screen; it stays awake while recording.
- On **Satellite**, lines get an outline so they stand out.
- Undo and Redo go back up to 100 steps. **Clear** asks first, and you can undo it.
- **Find** searches for places. **Me** jumps to your location. **Share** makes a picture.
- **Maps** screen:
  - **Copy** a map.
  - **Send** one map to another iPad (AirDrop or Files), where you open it with **Restore**.
  - **Back up** all maps to a file.
  - **Parent** lock: a 4-digit PIN is then needed to delete a map.
- Dark mode follows the iPad's setting.

## Map data
- Street tiles: © OpenStreetMap contributors (tile usage policy: light personal use, no bulk download).
- Satellite: Esri World Imagery, used without a key for personal, low-volume use. To make it fully above board, get a free ArcGIS key and change `LAYERS.satellite` in `app/js/config.js`.

## Develop
```
npm install
npm run serve          # http://127.0.0.1:8765
npx playwright test    # WebKit, iPad landscape + portrait
```
Playwright browsers are kept in `.pw-browsers/`. Deploys run from `main` via `.github/workflows/pages.yml`. Bump `VERSION` in `app/sw.js` on every release.

## Manual iPad checklist
See `docs/design.md` §9. On top of that, check these, which automated tests can't cover:
- Pinch while in Pen and confirm no stray mark is left.
- Rest a palm partway through a stroke and confirm the line is kept.
- With a Pencil, put your palm down first and confirm the Pencil still draws.
- Swipe the app away mid-drawing, reopen it, and confirm the drawing is still there.
- Name a new map and confirm the dialog stays above the keyboard.
- Share a picture and save it to Photos.
- Back up, then open the file in Files.
- Use Walk outdoors for a few minutes and check the trail looks right.
- Press lightly, then hard, with a Pencil and check the line gets thicker.
- Hand the iPad to your son for five minutes and watch.
