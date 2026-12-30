# Middlebury Simulation (unofficial)

A walkable 3D model of the Middlebury College campus in Vermont that runs in the browser.

**Unofficial project by Ben Horwitz. Not affiliated with, endorsed by or connected to Middlebury College.** No college
logos, seals or mascot artwork are used.

It is a static site: no backend, no build step, and no chat. The one outside request at runtime is
the Google tag at the top of `index.html`, for visitor statistics: remove it if you copy this site.

## Run it

```sh
python3 tools/serve.py 5390     # then open http://127.0.0.1:5390/
```

Click and move the mouse to look (or drag), WASD or arrows to walk, Shift to run, Space to jump. Press F to fly: Space goes up, C
goes down, the mouse wheel sets the speed, and F again lands. Look at a building
to see its name. P swaps the panther for a football player on an electric scooter (or `?as=rider`). The signpost lists places:
click a blade to go there. M opens the campus map (`src/map.js`): drag, zoom, search, and tap a spot, then Go here. G starts a round of golf, where the panther stands up on two legs.

On a phone or tablet: the left side of the screen is a stick (push it to the rim to run), the right side looks around, and
the buttons jump and fly. Phones get lighter graphics (`src/quality.js`; `?lite=0` or `?lite=1` overrides).

Two seasons: it opens in winter; the Winter and Fall buttons, keys 2 and 1, or `?season=fall` in the address switch. In winter, N (or the
button) cycles light snow, heavy snow and clear. Any static file host works for publishing. On GitHub: Settings > Pages >
Deploy from a branch > `main`, `/ (root)`.

## Rebuild the map

```sh
python3 tools/fetch_campus.py --name middlebury --center 44.009,-73.177 --radius 800
pip install numpy scipy pillow laspy lazrs
python3 tools/bake_lidar.py --name middlebury
python3 tools/bake_ortho.py --name middlebury
python3 tools/bake_trees.py --name middlebury
python3 tools/bake_horizon.py --name middlebury
python3 tools/bake_roofs.py --name middlebury     # needs shapely
python3 tools/extend_campus.py --help             # last: grows the map to the Knoll and the golf course
```

The first command makes the map with estimated building heights. The second replaces the estimates with measurements
from the USGS 2023 laser scan of Vermont: ground, building heights and roof shapes, towers, and one tree per real
treetop. Buildings finished after the scan (New Battell Hall, for example) keep their estimated height.

Changes from the toolkit's version of this script:

- If Overpass cannot be reached it falls back to OpenStreetMap's own API (`--osm overpass|api` forces one).
- Elevation comes from Terrain Tiles on AWS, which is USGS bare-earth data here. `--dem openmeteo` gives the
  toolkit's original source.

Building names are as mapped in OpenStreetMap, so Mead Chapel appears as "Middlebury Chapel".

## Trees, snow and the panther

- **Trees** (`src/trees.js`): 14 species groups, each grown from its own crown shape. Species come from Middlebury
  College's campus tree map where a tree is on it (`tools/bake_trees.py`); the rest are inferred. Position and height
  come from the laser scan. Each tree's fall colour is picked from its species' usual range, not matched tree by tree.
- **Snow** (`src/snow.js`): open ground carries drifted snow, plowed walks and roads a thin crust with banks along the
  edges. Paws press tracks that stay until new snow fills them, deep snow slows you, and while it snows the depth grows
  (much faster than real life) until the plows come round.
- **The panther** (`src/panther.js`): an original cartoon mascot in blue plush and a plain navy jersey. No photograph of
  the game-day costume was found to work from, so it is a best guess, not a copy, and carries no college artwork.
- **The football player** (`src/rider.js`): number 00, nobody in particular.
- **Horizon** (`src/sky.js`): the real terrain out to 60 km, Green Mountains to the east and Adirondacks to the west.
- **Beyond the map** (`src/wilds.js`): trees past the mapped square, out to about 3.5 km. Where they stand is made up from
  noise and the shape of the land, not from a survey.

## Skiing at the Snow Bowl

In winter a pop-up (or the signpost, or the link at the top right) takes you to the Middlebury Snow Bowl. It is open to
roam like the campus: you arrive at the foot of a lift and go where you like. Ski up to any of the four lifts and press E
(or tap the button) to ride, look around on the way, then take any trail or the woods, climb back up, or fly (F). P
changes character, N changes the snowfall, R finds the nearest trail, and M opens a map where a tap takes you anywhere.
G (or the Snowmobile button) gets you on a snowmobile that climbs. The lifts in `src/lifts.js` are modelled on photographs.
There is no road to it and no clock or score. The football player skis; the panther snowboards on all fours.
`src/ski.js` is loaded only when you first go.

- **Mountain**: `data/middlebury-bowl.json`, made by `tools/bake_bowl.py` from OpenStreetMap's lifts, towers and trails and
  the USGS laser scan's ground and trees. Runs that start partway down are reached by the trails that lead to them.
- **Physics** (`slide()` in `src/ski.js`): gravity along the real slope, glide friction 0.04, air drag for an 80 kg skier
  standing or tucked, edges that hold up to a limit and then skid, carved turns no tighter than the sidecut or about 1 g
  allows, and flight when the ground drops away. `toolkit.ski.lab(degrees, speed)` is a test slope for checking it.
- **Estimated**: the look of the lodge, chairs and towers, tower heights, and the chairs' speed (faster than life).

## Golf

`src/golf.js` plays the 18 holes of the Ralph Myhre course, from the Blue tees unless you change them. Fairways, greens,
bunkers and hole lines are OpenStreetMap's; pars, handicaps and yardages are the published scorecard's. Each tee is the
mapped one whose distance agrees with the card; where the map has none, a mown pad is added at the card's distance (an
estimate). `tools/bake_golf.py` works those out, and makes the course's ground (2 m grid from the laser scan) and the
colour of its rough (from the state's aerial) as `data/middlebury-links.*`. Bunkers the scan shows as shallow are cut to
40 cm.

`src/flight.js` has the physics: drag, lift from backspin, curve, bounce, roll and lies. Club distances, turf speeds and
the size of a miss are estimates. Hold for power, then tap as the marker crosses the line. On the green, beads run
downhill over a grid that goes from blue (level) to red (steep). Scores stay in your browser.

## Shops and restaurants

`src/shops.js` builds the fronts listed under `shops` in `data/middlebury-style.json`. The Marquis, the buildings either
side of it and the Battell Block follow photographs. The others are plain timber fronts: names and addresses are
OpenStreetMap's, and the fronts themselves are estimates. Plain lettering, no logos.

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
- **Tree species**: Middlebury College campus tree map (https://sites.middlebury.edu/middland/campus-tree-map/).
- **Distant terrain**: Terrain Tiles on AWS (https://registry.opendata.aws/terrain-tiles/).
- **Golf scorecard**: https://www.golfpass.com/travel-advisor/courses/12899-ralph-myhre-golf-course
- **Lettering**: National Park typeface, SIL Open Font License, in `vendor/national-park/`.
- **three.js** 0.170.0: MIT, vendored in `vendor/three/`.

## Campus life

- **Parking**: `python3 tools/bake_lots.py --name middlebury --osm full.json` works out the marked spaces of every mapped lot
  (style.json `ground.stalls`), checked against the aerials. `src/cars.js` shapes the cars, which belong to no real make.
- **Traffic and people**: `src/life.js` parks cars, drives them along the mapped streets on the right, and walks people along the mapped
  paths. `src/crowd.js` draws the people. Who is where is made up. Bike racks, benches and lamps are at OpenStreetMap's positions;
  the lawn chairs are placed by us.
- **Alumni Stadium** (`src/stadium.js`): plan from the state's aerial, heights from the laser scan, look from the college's drone
  photograph (https://athletics.middlebury.edu/images/2026/9/3/DJI_0016.JPG). The college's logo at midfield is left out.
- **Playing fields**: only fields that show markings in the aerials get lines and goals (`ground.fields`).

## Buildings up close

`tools/bake_roofs.py` turns the laser scan of every larger roof into clean flat planes with real walls where the height
steps. It first drops the echoes that came from leaves above a roof, and it fits houses with a few simple gabled or hipped
wings. `data/middlebury-style.json` then says what photographs show and a scan cannot: wall material, window size and
rhythm (`win`), doors, columns, chimneys, dormers and cupolas (`deco`, drawn by `src/details.js`), and whole wings built by
hand (`parts`). Halls without an entry have typical windows for their size, which are a guess. Ordinary houses also get a front door
toward the nearest road, and some a porch or chimney, by rule (`src/homes.js`): plausible, but not a record of any real house.

`src/solids.js` makes everything drawn solid: walls, roofs, stairs, columns and tree trunks. You can land on roofs.
