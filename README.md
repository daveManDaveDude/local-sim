# World Explorer

Open **World Explorer.html** in a current browser with WebGL 2 and hardware acceleration. This file contains the interface, renderer, fonts and shared materials. All destinations require internet access. If your browser restricts requests from local files, use **Launch World Explorer.cmd** on Windows with Node.js installed. The launcher serves the built application on the local loopback interface and opens it in your browser.

## Explore

Press **L** or click the location at the top left. Start typing a landmark, place or road name. Click a suggestion, or use the arrow keys and **Enter**. Include the town or country to narrow the matches. Try `Shibuya, Tokyo` or `Baker Street, London`. A road result takes you to one mapped section of the road. Use **M** to explore nearby streets.

Enter a postal code or ZIP code and pick the result in the right country. A country name helps when codes repeat, for example `2000, Australia` or `10115, Germany`. Full UK postcodes such as `SW1A 2AA` open directly. International postal areas depend on map coverage. If there is no exact match, check the suggested names or try a road and town. You can also choose London, Edinburgh, Cardiff or Belfast, or enter decimal latitude and longitude separated by a comma. For example, `-33.9249, 18.4241` takes you to Cape Town. South and west are negative. The latitude range is ±85°. Ordinary trips start in **Drive** on a nearby road. If there is no clear road within 260 metres, you start in Fly. To see the exact coordinates or postcode centre, choose **Fly** and press **R**. If a new trip fails, close the picker to continue at the previous location.

Choose a **Fly to view** result to arrive in Fly mode facing the landmark. **Eiffel Tower**, **Statue of Liberty** and **London Eye** also work as direct searches with Enter. For other landmarks, try `Colosseum, Rome` and choose the landmark in the list. For a shared name, check the town and country before travelling. Press **R** in Fly mode to restore the starting view.

The camera uses the mapped location, terrain and footprint and can refine its view when a matching 3D model arrives. Moving or looking around takes priority over automatic framing. Many sites lack a compatible 3D model, so the view may show ordinary map geometry or just the surroundings.

| Control | Action |
| --- | --- |
| W / S or ↑ / ↓ | Accelerate / brake, then reverse |
| A / D or ← / → | Steer |
| Space | Brake |
| C | Enter Drive or recover on a nearby road |
| N | Set a sat nav destination in Drive |
| V | Open the garage in Drive. Press 1, 2 or 3 to change car |
| T | Switch simulated traffic on or off |
| Drag / scroll | Orbit the car / adjust camera distance |
| W A S D in Walk or Fly | Move |
| Drag or arrow keys in Walk or Fly | Look around |
| F | Switch between walking and flying |
| Q / E | Descend / ascend |
| Shift | Move faster on foot or in flight |
| L | Search worldwide or change location |
| M | Browse nearby streets or travel on the map |
| P | Look for Panoramax photos on the map |
| G | Open Real imagery |
| R | Return to your starting point |
| H | Hide or restore controls |
| ? | Read controls and credits |

Drive uses a third-person camera and a speedometer in mph. Drag to inspect the car and surroundings. The camera settles back behind the car when moving. Use the joystick to steer on touchscreens and the Gas, Brake and Rev pedals to control speed. Open **M** and select a road to move the car there. Press **C** after getting stuck or **R** to return to the starting area.

Press **V** or select the car name below the speedometer to open the garage. Choose the **Apex GT** sports coupé (86 mph), **Coast RS** roadster (100 mph) or **Ridge 4×4** SUV (80 mph). The roadster accelerates quickest and the SUV holds more speed off-road. Changing cars stops you in place. The browser remembers your choice when local storage is available.

The car follows the terrain and mapped bridge decks, slows down off-road and stops at mapped buildings, parked cars, steep drops, water and unloaded areas. Collision boundaries are approximate. Decorative trees, garden walls and lampposts are scenery. Drive uses mapped road shapes, including estimated widths. Your car starts on the local driving side. You can still steer freely.

### Sat nav

In Drive, press **N** or select **Sat nav**. Search for a postcode, street, landmark, place or coordinates, or select **Pick on the local map**. Click a point or a street name to start guidance from your current position. Cyan arrows mark the route on the road and the minimap shows the route and destination. The display shows the next driving instruction, its distance and the remaining route distance in miles. Select the destination to change it or **×** to stop guidance.

Nearby routes use the simulator's loaded lanes. For longer trips or missing local connections the browser sends start and destination coordinates to [OSRM](https://project-osrm.org/) for a driving route. Missing a turn or driving back along the route triggers a new calculation. The route can end on a nearby street, and differences between the routing map and simulated roads can affect guidance. For simulation only.

### Traffic

The simulator manages up to 48 nearby cars and reserves another 32 places for traffic ahead in Drive. On loaded roads, it looks up to 1,050 m ahead. New traffic in front of you fades in at a distance as you drive. Press **T** or use the traffic switch in **Help** to clear the roads or bring traffic back. The speedometer shows which side to keep to. The simulator uses [country-coder](https://github.com/rapideditor/country-coder) locally to determine left or right traffic. Boundaries are approximate. Unidentified locations default to the right.

Cars use the outside through lane on divided roads, following the local driving side. Lane counts use map data where available and estimates from road width and class elsewhere. Nearby cars keep their progress as the map streams, and visible queues wait in place. Cars leave space behind other vehicles, brake for the player and signal turns. At junctions they check for crossing paths and a clear exit. Road class, circulating traffic on roundabouts, approaching vehicles and waiting time influence who goes first. Where the map lacks a roundabout label, the simulator looks for compact circular one-way routes with multiple exits and the local direction of circulation. Drivers use mapped one-way directions, speed caps, access rules and direct turn restrictions where available from [Overture](https://docs.overturemaps.org/schema/reference/transportation/segment/). The fallback map has less detail. Traffic avoids very narrow two-way roads and driveways where identified.

Traffic is fictional. The simulation estimates priority at lights and stop signs. It has no live vehicle positions, real signal timings, lane changes, time-dependent restrictions or multi-junction turn restrictions. Mapping gaps, tight turns and stacked roads can cause cars to stop or take an unexpected route.

Walk follows the terrain at a nominal eye height of 1.68 m and lands on a mapped route where possible. Fly maintains a height above the terrain up to 420 m. On touchscreens, use the joystick and swipe to look around.

The local area map covers a 2 km square. The streamed scene loads nearby areas ahead of you and releases distant ones. If a map request fails, movement stops at the unloaded edge. Click **Retry** when connected. If all elevation sources fail, the affected area stays unloaded. Click the source names at the bottom or open Help to check the current road provider and elevation pixel spacing.

## Detail and accuracy

Every postcode uses the same live pipeline. The simulator starts with the detailed OpenStreetMap geometry from OpenFreeMap and checks [Overture Buildings](https://docs.overturemaps.org/guides/buildings/) for additional outlines, including Microsoft building footprints derived from aerial images. It rejects overlapping additions. The same set of buildings controls the map, walking collisions, tree placement and 3D rendering. Open Help to see how many extra outlines loaded in the current tile. At close range the simulator draws roof edges, ridges, gables, chimneys, bay windows, walls, garden boundaries, trees, kerbs, lamps and parked vehicles where appropriate. More distant areas use simplified geometry. Some mapped structures have courtyards, upper sections or passages. The renderer preserves these shapes where possible.

[Photon](https://github.com/komoot/photon) by komoot uses [OpenStreetMap](https://www.openstreetmap.org/copyright) data to search for names and international postal codes worldwide. The picker filters familiar landmarks and cached results locally. After a pause, it sends name fragments of three or more characters to Photon for suggestions. Submitted name searches and names in visit links may also go to Photon. Full UK postcodes and decimal coordinate pairs bypass Photon. Up to 24 searches stay in memory until the page closes or reloads. Results and street coverage vary by location. The public server is intended for occasional lookups and availability can vary.

[Postcodes.io](https://postcodes.io/) receives full UK postcodes. Coordinates are parsed locally. [Mapterhorn](https://mapterhorn.com/data-access/) provides terrain and [Overture Maps](https://docs.overturemaps.org/examples/overture-tiles/) supplies road geometry. [OpenFreeMap](https://openfreemap.org/) provides the initial building footprints, land cover and backup roads. Overture supplies additional building footprints. [Mapzen terrain via AWS](https://registry.opendata.aws/terrain-tiles/) supplies backup elevations. Map and elevation providers receive requests for the surrounding tiles as you move. If the main Overture Buildings host fails, the app checks Overture’s public AWS mirror. It can also reuse recent building tiles while the page stays open. For every tile, including those with live Overture coverage, [Milleleaf World Buildings](https://huggingface.co/datasets/milleleaf/world-buildings) on Hugging Face and [VIDA](https://source.coop/vida/google-microsoft-osm-open-buildings) on Source Cooperative supply additional outlines by map coordinates. Overlapping features give priority to OpenFreeMap, followed by Overture, Milleleaf and VIDA. These services receive requests for the surrounding map region. All locations use the same online process. Coverage depends on the available surveys and services. Open **Help** to see the sources and the number of outlines they added in the current tile.

The ground follows the street gradient along each road. The simulator evens out the surface across the carriageway and blends it into its surroundings. See [TERRAIN.md](TERRAIN.md) for the BeamNG.Earth review, method and measured results.

Local map coverage and the resolution of elevation samples vary. Image-derived outlines can merge neighbouring houses, miss extensions and include garages, sheds and farm buildings. The London Eye is a custom model based on mapped geometry and [published dimensions](https://www.londoneye.com/about-us/history/). Compatible contributions from the [3D Model Repository](https://3dmr.eu/) load automatically when you approach their mapped locations. Live terrain cannot reproduce a one-metre LiDAR survey everywhere. Heights and street details include estimates. Generic photo textures repeat across buildings. The model does not establish public rights of way or provide survey-grade measurements. For very long journeys, choose a nearby location to refresh the local metric scale.

## Explore landmarks

Press **M** to see nearby landmarks highlighted at the top of the street list. Choose **Fly to viewpoint** for a camera position facing the model. Help shows the active models, source links, credits and licences. The simulator sends a rounded location to 3dmr.eu when loading an area and after travelling about a kilometre. Buildings remain available if a model is missing, unsuitable or cannot load. Models are contributed by the community, so coverage and placement vary. Wide structures and bridges can be less accurate.

You can open a view directly by adding a fragment such as `#visit=50.48,-3.54&view=341,35,-7` to the simulator address. The view values are compass heading in degrees, height above ground in metres and camera pitch in degrees. This example faces the Teignmouth Road cliff. Steep rock faces use vertically projected [Cliff Side](https://polyhaven.com/a/cliff_side) textures. The placement test for extra footprints prevents inferred houses and gardens hanging over drops without editing terrain elevations.

## Real imagery

Photos on the map requests [Panoramax](https://panoramax.fr/) images for the visible area. Click a yellow marker for its source and licence, then **Walk here** to land nearby. Coverage and image dates vary.

Google Earth and Street View links open separately and share the selected coordinates and heading with Google. No Google key is needed for those links or for the main simulator. The server-launched version also includes a separate optional Google 3D and Street View viewer. This requires a [Maps JavaScript API browser key](https://developers.google.com/maps/documentation/javascript/get-api-key). Restrict it to Maps JavaScript API and the displayed website. [Usage charges](https://developers.google.com/maps/documentation/javascript/usage-and-billing) may apply. The key goes to Google's browser script and is not saved. The main simulator does not incorporate Google imagery into its 3D models.

## Credits

Elevation © [Mapterhorn and its source providers](https://mapterhorn.com/attribution/). Transportation and buildings © [Overture Maps Foundation and contributors](https://docs.overturemaps.org/attribution/), including © OpenStreetMap contributors under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

[OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL. [Mapzen terrain sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) include UK terrain © Environment Agency copyright and/or database right 2015. All rights reserved. European terrain uses EU-funded Copernicus EU-DEM data. Global terrain includes NOAA ETOPO1 and USGS GMTED2010 and SRTM.

[Postcodes.io licences](https://postcodes.io/docs/licences/) apply. Contains Ordnance Survey, National Statistics and NRS data © Crown copyright and database right 2025. Contains Royal Mail data © Royal Mail copyright and database right 2025. Northern Ireland postcode data is free for non-commercial use. Commercial use requires a licence from NI Land & Property Services.

The sky and surface materials are [Poly Haven CC0 assets](https://polyhaven.com/license). House and tree texture atlases were generated for this project. The window and garage door textures adapt Derek Harper’s [Roadworks, Shirburn Road](https://commons.wikimedia.org/wiki/File:Roadworks,_Shirburn_Road,_Torquay_-_geograph.org.uk_-_6278075.jpg) and [Garages, Thurlow Hill](https://commons.wikimedia.org/wiki/File:Garages,_Thurlow_Hill,_Torquay_-_geograph.org.uk_-_4265033.jpg) via Geograph and Wikimedia Commons. The renderer selects and projects image strips onto window and shutter geometry. The originals and adaptations use [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/). See THIRD-PARTY.txt for software and font licences.

The Statue of Liberty model from [3D Model Repository](https://3dmr.eu/model/74) is scaled and coloured in the browser. The height and orientation follow [National Park Service statistics](https://www.nps.gov/stli/learn/historyculture/statue-statistics.htm). The Eiffel Tower and other compatible models are discovered near the destination.

Landmark models are retrieved from [3D Model Repository](https://3dmr.eu/) under the model's [CC0](https://creativecommons.org/publicdomain/zero/1.0/) or [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) terms. The simulator transforms the position and orientation of each model for display. See Help and the linked model pages for individual credits. The ZIP files contain no downloaded GLB models.

## Development

Set `VITE_ROUTER_URL` to the base URL of a compatible OSRM driving server before building for frequent or public use. The default public demo service has limited capacity.

For more than occasional name searches, [run your own Photon instance](https://github.com/komoot/photon) and set `VITE_PHOTON_URL` to its full HTTPS search endpoint ending in `/api/` before building. Allow cross-origin GET requests from the application and, if you support standalone HTML, the file origin. With the default endpoint and the built server running at `http://127.0.0.1:4173/`, `npm run check:search:live` verifies real name searches and streamed views in the server and portable builds.

Use `npm ci`, then `npm run dev`. Run `npm run build` for dist and World Explorer.html. Run `npm run check:buildings` to test the London Eye, TR27 5HL and SW1A 2AA with live data. Add `-- --cornwall --no-buildings` to verify Pen-Tye with both Overture Buildings hosts blocked. Use `-- --cornwall --mirror --portable` to test the alternate host in the single HTML file. Run `npm run check:world-buildings -- --portable` for international postcode selection and worldwide building fallback in the standalone build. The server starts with `node tools/serve.mjs`.

Run `npm test` for traffic, driving, camera, collision, geometry, road grading, mesh joins, surface filtering, roof, projection and location checks. With Playwright Chromium installed, `npm run check` tests the production assets using simulated map, postcode, terrain and Google responses. The map tests encode sample geometry into vector tiles and exercise the production decoder. The optional project reference geometry in sources/benchmark stays outside the shipping build. `npm run check:portable` tests the single HTML build. `npm run check:live` uses real public map services for the four quick trips, a manually entered postcode and a location in South Africa.

Run `npm run check:landmark-search` with the local server open to test live suggestions and fly views in New York, Paris, Rome and London. Run `npm run check:drive` for a live driving test on the local server. Run `npm run check:traffic` for left- and right-hand traffic in London and Paris. Add `-- --portable` for the standalone build. Run `npm run check:scenery` for the live cliff view plus London, Paris, Rome and Berlin. Run `npm run check:landmarks` for the user interface, viewpoint navigation and travel links. Add `-- --portable` to test the single HTML file or `-- --no-models` to simulate an unreachable repository.
