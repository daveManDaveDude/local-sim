# Terrain and road review

**12 December 2026 · World Explorer**

The largest improvement in Torquay came from changing the elevation source. Shaping the ground under roads then removed most of the remaining side-to-side tilt. In the original square kilometre, mean absolute height difference from the saved Environment Agency terrain grid fell from **1.390 m to 0.231 m**. The largest difference left in the sample was **6.5 m**.

## What BeamNG.Earth does and what we used

I reviewed the [BeamNG.Earth repository](https://github.com/TecnaGamer/BeamNG.Earth), [architecture](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/docs/ARCHITECTURE.md) and [data sources](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/SOURCES.md), including the terrain, road loading, width estimation and grading implementations. Its README listed 1.11.3 beta at the time of review. World Explorer implements the relevant ideas in JavaScript. The browser needs no game installation, native terrain server, API key or local survey files.

### 1. Use local elevation detail where it exists

[BeamNG.Earth’s elevation loader](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/dem.py) prioritises regional terrain, uses available parent tiles where coverage thins out, and keeps another provider available. A 3D mesh with extra triangles alone cannot recover a street gradient that the source never sampled.

World Explorer requests the relevant parts of [Mapterhorn’s regional PMTiles files](https://mapterhorn.com/data-access/) over HTTP. Each zoom 14 scene tile takes up to four losslessly encoded zoom 15 elevation images. The browser decodes their RGB values into metres, joins the quadrants and interpolates between pixel centres. This caps download size per scene tile. The source can have deeper levels.

At the Torquay test location this gives 1,024 samples across about 1,557 m, roughly **1.52 m between pixels**, compared with about **24.32 m** in the previous Mapzen zoom 12 pipeline. Pixel spacing describes sampling density. The underlying survey, interpolation, coordinate conversion and edits for streets all affect accuracy.

Where zoom 15 is unavailable the browser checks zooms 14 and 13, then the global zoom 12 model. [Mapzen on AWS](https://registry.opendata.aws/terrain-tiles/) remains the last fallback. When all elevation providers fail, the simulator holds the unloaded edge for retry. Click the source names or open Help to see the active terrain source, zoom, spacing and road release.

### 2. Separate ground from surface objects

Where national terrain is missing, a global surface model may include treetops and roofs. [BeamNG.Earth’s surface filter](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/dsmground.py) estimates the ground under smaller raised features. In the browser the global Mapterhorn fallback uses a moving minimum followed by a moving maximum with a roughly 340 m wide window. This reduces isolated raised blocks. The correction fades on steep ground or large height differences to protect hills. Extra pixels from surrounding images keep the window working across boundaries. Regional data bypasses this filter.

This is an estimate. Narrow natural ridges can lose height and large clusters of buildings can remain. The Cape Town check at Darling Street showed a visibly smaller artificial rise after filtering. There was no independent survey comparison there.

### 3. Use the road network as geometry

[BeamNG.Earth’s map reader](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/pmtiles.py) uses spatial reads against Overture archives and can reconstruct longer features using adjacent tiles. World Explorer discovers the current [Overture Maps](https://docs.overturemaps.org/examples/overture-tiles/) transportation releases and requests zoom 14 segments. When a tile cuts a feature with a bridge or tunnel partway along it, the browser follows matching feature IDs into neighbouring tiles and removes overlapping buffer lengths. It then converts the full feature’s distance fractions to local positions. This lookup is bounded to eight adjacent tile requests and four seconds, with up to five hops per end. If either end is missing, the local fractions remain estimates. The browser applies width and structure flags along the line, skips indoor and tunnel segments, and excludes marked bridges from earthworks. It uses OpenFreeMap for buildings, land cover and backup street geometry. The two road networks are never painted over one another.

[BeamNG.Earth’s street width work](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/roadwidth.py) uses building faces to estimate the street corridor. World Explorer keeps recorded widths. For certain streets with estimated widths it tests cross-sections every 6 m. It narrows the estimate only when at least three pairs of opposing walls agree, cover at least 65% of the samples and have an interquartile spread of at most 1.5 m. It reserves space for footways. Setbacks and gardens make widening much less reliable, so this implementation only reduces estimates.

### 4. Shape the road and terrain together

[BeamNG.Earth’s grading implementation](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/grading.py) creates a road bed that follows local relief. World Explorer samples each street at intervals of up to 2 m. It uses the median of the centre and two nearby samples to resist kerb and wall spikes. A weighted local straight-line fit smooths short bumps while retaining steady climbs at the ends of segments. Larger roads get a longer smoothing distance.

The surface is levelled across the carriageway and shoulder. Beyond the shoulder it blends back into the terrain over 2.4–8 m depending on the height change. At junctions the participating streets contribute in proportion to their proximity. Walk height, object placement and the close terrain mesh use the same triangle interpolation. Distant patches reduce the triangle count and retain full-resolution edges. New tiles meet the edges of tiles already on screen.

World Explorer also applies the bridge-chain approach described in [BeamNG.Earth’s road grading code](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/grading.py). It joins aligned sections of a mapped bridge, samples the two ends and grades a separate deck along the route. Ground samples inside the span can describe a valley, water or a street below. The bridge surface, wheel contacts, AI car positions and camera use the same deck profile. Vehicles approaching on a lower street retain that level.

The road paint, traffic routes and player start use a common lane count. Mapped counts take priority when dimensions permit. A wide one-way through road can carry multiple lanes, while a narrow ramp or roundabout defaults to one. Traffic follows the outer lane on the local driving side. When streamed data changes a lane, the simulator matches vehicles by road, position and heading. Nearby or visible stopped cars remain in the scene.

## Torquay comparison

The test used the local 1 m Environment Agency digital terrain model in British National Grid squares SX96NW and SX96SW. It sampled a 1 km square around the project reference origin. A 10 m lattice provided 10,000 pixel centres. Sampling saved road lines at approximately 5 m intervals provided 2,969 distinct street pixel centres. OSTN15 converted the sample locations for comparison with the browser map.

The browser loaded two live scene tiles, 8031/5522 and 8030/5522. Both used Mapterhorn zoom 15 and Overture 2026-11-18.0. The baseline reproduced the previous Mapzen zoom 12 sampler and 128-interval terrain mesh. The comparison uses the close-range height field, including the join between tiles.

| Absolute height difference | Previous browser | New terrain before road shaping | Finished terrain |
| --- | ---: | ---: | ---: |
| Area mean | 1.390 m | 0.220 m | 0.231 m |
| Area median | 0.812 m | 0.110 m | 0.114 m |
| Area 95th percentile | 4.929 m | 0.799 m | 0.843 m |
| Area maximum | 23.199 m | 6.500 m | 6.500 m |
| Street mean | 0.957 m | 0.085 m | 0.091 m |
| Street 95th percentile | 3.119 m | 0.219 m | 0.251 m |
| Street maximum | 8.274 m | 1.370 m | 1.627 m |

Road shaping increased the mean street difference from the source survey by 6 mm. In exchange, the mean difference between points 3 m apart across the carriageway fell from 9.6 cm before shaping to 0.7 cm afterwards. The old model averaged 20.8 cm. This separate smoothness test used 5,573 cross-sections across both full tiles. Real roads have camber, drainage gradients and banking. This test measures levelling only.

The survey is a reference, and Mapterhorn may draw on the same underlying measurements. These results describe agreement in one location. They do not establish independent vertical accuracy or validate horizontal road positions. Different surveys, missing data, retaining walls, vertical datums and changes over time can all matter.

## Building coverage and landmarks

[BeamNG.Earth’s building renderer](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/buildings.py) uses Overture footprints and building parts. Its [landmark code](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/landmarks.py) selects individual structures by OpenStreetMap identifier and builds special geometry. The review did not find a London Eye model in that module.

World Explorer keeps the detailed building parts from OpenFreeMap, adding above-ground [Overture footprints](https://docs.overturemaps.org/schema/reference/buildings/building/) from other sources. A spatial index restricts polygon overlap tests to nearby outlines. The same merged geometry is used before fitting street widths, placing buildings, testing collisions and painting the ground. The aerial data includes Microsoft machine-detected building outlines. Widths, heights, roof shapes and building uses can be approximate.

For TR27 5HL, the OpenFreeMap zoom 14 tile 7948/5543 contained 10 individual outlines. The 2026-11-18.0 Overture release supplied 412 additional candidates, of which 390 passed the overlap and tile bounds checks. The number of outlines with bounding boxes within 300 m of the postcode rose from 4 to 177. This counts building outlines, including ancillary structures and merged terraces. It cannot tell us the number of homes. At Wright’s Lane, the tile retained the 2,679 original footprints and added 86. Counts will change as providers update their maps.

### Building coverage when a service fails

The browser normally uses the latest catalogued Overture release. If a building archive request fails, it tries the [public Overture AWS mirror](https://docs.overturemaps.org/examples/overture-tiles/) for the same release before trying the preceding release. The page can reuse recent successful Overture building tiles from memory, up to 96 tiles or 12 MiB.

For every tile, the browser also locates the requested area in the [Milleleaf World Buildings index](https://huggingface.co/datasets/milleleaf/world-buildings) and the [VIDA worldwide building archive](https://source.coop/vida/google-microsoft-osm-open-buildings). The regional layer provides Overture outlines with known heights. VIDA combines Google Open Buildings, Microsoft building footprints and OpenStreetMap. The browser checks for overlap in the order OpenFreeMap, Overture, Milleleaf and VIDA. It excludes additional ground-level outlines crossing mapped through-road centrelines, then checks the terrain support of the added outlines. Driveways and bridge decks are exempt. When Overture returns footprints, the browser waits up to 4.5 additional seconds for the alternative archives after the main map data arrives. It retains results from services that finish in time. When primary coverage is missing, both alternatives can use their full retries. This works for postal codes, street searches, coordinates and travel across tile boundaries.

In the regional archive, zoom 14 can omit smaller buildings. The loader reads up to 16 zoom 16 children of a zoom 14 tile and combines adjacent byte ranges. It projects each outline into the parent tile and keeps the most complete copy of a building repeated in a neighbouring buffer. A first visit to Pen-Tye with both primary building hosts blocked produced 403 outlines, including 393 additions. Counts can differ from the live Overture tile because the datasets use different vintages and geometry. There are no location-specific map tiles packaged with the app. If every additional source fails, OpenFreeMap coverage can be sparse.

The London Eye has hundreds of narrow, stacked polygons in the input, including supports and sections of the wheel. World Explorer locates the original way 204068874, derives the wheel axis and centre from its map geometry, and checks nearby polygons in that frame. Only parts fitting the wheel, frame and platform envelopes are replaced. The named OpenFreeMap attraction acts as a second identifier when Overture is unavailable. The original procedural model uses the [London Eye’s specifications](https://www.londoneye.com/about-us/history/) and [published engineering description](https://ingenia.org.uk/articles/the-wheel-the-british-airways-london-eye/). Its rim turns once every 30 minutes with 32 level capsules. The model position, platform, finishes and structural details are approximate. No game meshes or textures are used.

### Automatic model discovery

[BeamNG.Earth’s model loader](https://github.com/TecnaGamer/BeamNG.Earth/blob/main/server/threedmr.py) searches the [3D Model Repository](https://3dmr.eu/docs) for nearby objects, retrieves coordinates and mesh files, and fits the results to the local map. Its native implementation includes position overrides and bridge processing. The browser uses an independent JavaScript implementation. It loads original GLB files through Three.js, checks model dimensions and compares tall structures with upper sections from the mapped building data. It preserves rotations already present in the uploaded geometry. A projected outline identifies generated building meshes to hide while the replacement is available. Existing map geometry continues to govern walking collisions.

The browser requests a 2.7 km search radius and refreshes after about 1 km of travel. Downloads begin within 1.5 km on loaded tiles. Models beyond 1.9 km or outside the loaded map are released. To control network and memory use, the browser limits the search to 50 candidate records per request, two concurrent model downloads, eight visible models and 700,000 imported triangles. It accepts self-contained static GLB files up to 24 MiB and 350,000 triangles with supported materials and CC0 or CC BY 4.0 metadata. Availability, centring, scale and orientation depend on the contributor. This is a visual replacement and does not implement model-specific physics or bridge decks.

### Teignmouth Road comparison

The local and V3 site entry page and JavaScript matched before this update. The two builds can still receive different data if a service is unavailable. A test near the Torquay cliff, heading 341°, altitude 35 m reproduced five apparent houses in the rock face with the extra building layer. Disabling that layer removed them. This establishes the cause of the artefacts without establishing which responses a previous site session received.

The renderer now samples the edges of additional footprints before creating buildings or ground masks. It excludes severely unsupported candidates with both a large change in level and a steep local grade. Mapped and raised structures retain their existing treatment. Inferred fences stop at steep changes of level. Visible cliffs blend vertical projections of the [Poly Haven Cliff Side colour and normal maps](https://polyhaven.com/a/cliff_side). These are illustrative textures. The elevation grid and road grading are unchanged. The original survey comparison returned the same results after the change.

## Limits and checks

- Deck elevations are inferred from mapped bridge ends. Long spans cut by map tile boundaries, overlapping levels, missing structure tags and incorrect source elevations can give inaccurate results. Tunnels have no interiors. Buildings, street furniture, car placement and facade textures remain partly inferred. The scene does not reproduce Google Street View.
- Coverage varies internationally. The location picker accepts international postal codes, full UK postcodes and signed decimal coordinates between 85° south and 85° north. Local scale is based on the starting latitude. Re-centre after long trips.
- Browser checks exercised London, Belfast, Edinburgh, Cardiff, Torquay and Cape Town. Automated checks also cover triangle joins, bridge and tunnel handling, street slopes, junction order, fallback providers, failed trips, map jumps, walk and fly controls.
- To repeat the numerical test in the development workspace, run `python tools/terrain-reference.py` with the original survey files, OSTN15 grid and saved road geometry in `sources`. Then run `npm run benchmark:terrain` with Playwright Chromium installed. The result is saved to `sources/terrain-results.json`. Live provider releases may change. Test data stays outside the browser build.

Terrain © [Mapterhorn and its data providers](https://mapterhorn.com/attribution/). Transportation and buildings © [Overture Maps Foundation and contributors](https://docs.overturemaps.org/attribution/), including [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). See README.md for the remaining data and software credits.
