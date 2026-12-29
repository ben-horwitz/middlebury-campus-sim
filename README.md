# Middlebury Campus Walk (unofficial)

A walkable 3D model of the Middlebury College campus in Vermont that runs in the browser.

**Unofficial student project. Not affiliated with, endorsed by or connected to Middlebury College.** No college
logos, seals or mascot artwork are used.

It is a static site: no backend, no build step, no chat, and no outside requests at runtime.

## Run it

```sh
python3 tools/serve.py 5390     # then open http://127.0.0.1:5390/
```

Click and move the mouse to look (or drag), WASD or arrows to walk, Shift to run, Space to jump. Press F to fly: Space goes up, C
goes down, the mouse wheel sets the speed, and F again lands. Look at a building
to see its name. Any static file host works for publishing. On GitHub: Settings > Pages >
Deploy from a branch > `main`, `/ (root)`.

## Rebuild the map

```sh
python3 tools/fetch_campus.py --name middlebury --center 44.009,-73.177 --radius 800
pip install numpy scipy pillow laspy lazrs
python3 tools/bake_lidar.py --name middlebury
```

The first command makes the map with estimated building heights. The second replaces the estimates with measurements
from the USGS 2023 laser scan of Vermont: ground, building heights and roof shapes, towers, and one tree per real
treetop. Buildings finished after the scan (New Battell Hall, for example) keep their estimated height.

Changes from the toolkit's version of this script:

- If Overpass cannot be reached it falls back to OpenStreetMap's own API (`--osm overpass|api` forces one).
- Elevation comes from Terrain Tiles on AWS, which is USGS bare-earth data here. `--dem openmeteo` gives the
  toolkit's original source.

Building names are as mapped in OpenStreetMap, so Mead Chapel appears as "Middlebury Chapel".

## Materials

`tools/bake_ortho.py --name middlebury` (after `tools/bake_lidar.py`) measures every roof's colour, and the hard courts,
from the Vermont Center for Geographic Information's public aerial imagery. The imagery itself is not stored.

Wall materials for individual buildings are in `data/middlebury-style.json`, by OpenStreetMap id, judged by eye from
published photos of each building and from OpenStreetMap tags. Davis Family Library and New Battell Hall are composed
there by hand (`parts`); New Battell's heights are estimated, because it is newer than the laser scan. No photos are
included in this project.

## Credits and licences

- **Code**: MIT, see [LICENSE](LICENSE). Built on the campus toolkit from Stanford Simulator
  (https://stanfordsimulator.com/toolkit); its own readme is [docs/TOOLKIT.md](docs/TOOLKIT.md).
- **Map data**: © OpenStreetMap contributors, Open Database License (ODbL),
  https://www.openstreetmap.org/copyright. `data/middlebury.json` is a derived database and is also under the ODbL.
- **Elevation, roofs and trees**: 3DEP lidar courtesy of the U.S. Geological Survey, project VT_Statewide_2_A23
  (https://registry.opendata.aws/usgs-lidar/).
- **three.js** 0.170.0: MIT, vendored in `vendor/three/`.
