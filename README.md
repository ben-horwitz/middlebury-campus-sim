# Middlebury Campus Walk (unofficial)

A walkable 3D model of the Middlebury College campus in Vermont that runs in the browser.

**Unofficial student project. Not affiliated with, endorsed by or connected to Middlebury College.** No college
logos, seals or mascot artwork are used.

It is a static site: no backend, no build step, no chat, and no outside requests at runtime.

## Run it

```sh
python3 tools/serve.py 5390     # then open http://127.0.0.1:5390/
```

Click and move the mouse to look (or drag), WASD or arrows to walk, Shift to run, Space to jump. Look at a building
to see its name. Any static file host works for publishing; upload the folder as it is.

## Rebuild the map

```sh
python3 tools/fetch_campus.py --name middlebury --center 44.009,-73.177 --radius 800
```

Changes from the toolkit's version of this script:

- If Overpass cannot be reached it falls back to OpenStreetMap's own API (`--osm overpass|api` forces one).
- Elevation comes from Terrain Tiles on AWS, which is USGS bare-earth data here. `--dem openmeteo` gives the
  toolkit's original source.

Building names are as mapped in OpenStreetMap, so Mead Chapel appears as "Middlebury Chapel".

## Credits and licences

- **Code**: MIT, see [LICENSE](LICENSE). Built on the campus toolkit from Stanford Simulator
  (https://stanfordsimulator.com/toolkit); its own readme is [docs/TOOLKIT.md](docs/TOOLKIT.md).
- **Map data**: © OpenStreetMap contributors, Open Database License (ODbL),
  https://www.openstreetmap.org/copyright. `data/middlebury.json` is a derived database and is also under the ODbL.
- **Elevation**: 3DEP data courtesy of the U.S. Geological Survey, via Terrain Tiles on AWS
  (https://registry.opendata.aws/terrain-tiles/).
- **three.js** 0.170.0: MIT, vendored in `vendor/three/`.
