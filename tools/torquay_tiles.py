"""Build a small offline Web Mercator tileset from the existing local surveys.

Run from the repository root after the original world and horizon generators.
All clipping and height estimation use metres until the last tiling step.
"""
import io
import json
import math
import zipfile
import numpy as np
import osmium
import rasterio
import shapefile
import shapely as s
from pyproj.enums import TransformDirection
from scipy.ndimage import map_coordinates

from photos import S, P, tr

Z = 2**14
X0, Y0 = 8030, 5521
COUNT, STEP, MARGIN = 3, 128, .015
OUTPUT = P / 'torquay'


def grid(x, y):
    lon = x * (360 / Z) - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - y * (2 / Z)))))
    return tr.transform(lon, lat)


def mercator(e, n):
    lon, lat = tr.transform(e, n, direction=TransformDirection.INVERSE)
    return ((lon + 180) * (Z / 360),
            (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * (Z / 2))


# Bounds include the buffered tile corners and extra space for road widths.
east, north = grid(*np.meshgrid([X0-MARGIN, X0+COUNT+MARGIN],
                                [Y0-MARGIN, Y0+COUNT+MARGIN]))
WEST, SOUTH = math.floor(east.min())-30, math.floor(north.min())-30
EAST, NORTH = math.ceil(east.max())+30, math.ceil(north.max())+30
EXTENT = s.box(WEST, SOUTH, EAST, NORTH)


def raster(kind):
    image = np.full((NORTH-SOUTH, EAST-WEST), np.nan, dtype=np.float32)
    for path in sorted(S.glob(f'SX*_{kind}_1m.tif')):
        with rasterio.open(path) as src:
            assert src.crs.to_epsg() == 27700 and src.res == (1., 1.)
            left, bottom, right, top = map(int, EXTENT.intersection(s.box(*src.bounds)).bounds)
            window = rasterio.windows.from_bounds(left, bottom, right, top, src.transform)
            image[NORTH-top:NORTH-bottom, left-WEST:right-WEST] = src.read(
                1, window=window, masked=True).filled(np.nan)
    return image


def terrain(dtm):
    # One 385-square grid ensures identical samples on both sides of every seam.
    axis = np.arange(COUNT*STEP+1) / STEP
    e, n = grid(*np.meshgrid(axis+X0, axis+Y0))
    heights = map_coordinates(dtm, [NORTH-n-.5, e-WEST-.5], order=1)
    missing = ~np.isfinite(heights)
    if missing.any():
        hills = np.fromfile(P/'hills.bin', dtype='<f4').reshape(1000, 1000)
        heights[missing] = map_coordinates(hills, [(70000-n[missing])/10-.5,
                                                    (e[missing]-285000)/10-.5], order=1)
    assert np.isfinite(heights).all() and heights.min() > -20 and heights.max() < 250
    print('Terrain metres', heights.min(), heights.max(), 'horizon fallbacks', missing.sum(), flush=True)
    return np.round(heights.astype(float), 2)


def ordnance(layer):
    with zipfile.ZipFile(S/'os.zip') as archive:
        stem = next(p[:-3] for p in archive.namelist() if p.endswith('_'+layer+'.shp'))
        streams = {ext: io.BytesIO(archive.read(stem+ext)) for ext in ('shp','shx','dbf')}
        with shapefile.Reader(encoding='latin-1', **streams) as reader:
            for record in reader.iterShapeRecords(bbox=EXTENT.bounds):
                g = s.geometry.shape(record.shape.__geo_interface__)
                if not g.is_valid:
                    g = s.make_valid(g)
                yield g.intersection(EXTENT), record.record.as_dict()


WIDTHS = {
    'primary': 7.5, 'secondary': 7.2, 'tertiary': 7, 'residential': 5.8,
    'service': 3.6, 'living_street': 4.8, 'track': 2.6, 'footway': 1.55,
    'path': 1.45, 'steps': 1.65, 'cycleway': 2.25, 'pedestrian': 3.7,
    'bridleway': 2.2, 'unclassified': 5.5, 'trunk': 8, 'road': 5.6
}
LAND = {
    'urban': ('residential', 'parking', 'school', 'university', 'college', 'hospital'),
    'industry': ('industrial', 'commercial', 'retail', 'construction'),
    'farm': ('farmland', 'farmyard', 'orchard', 'vineyard'),
    'grass': ('grass', 'meadow', 'grassland', 'pitch', 'recreation_ground', 'cemetery'),
    'park': ('park', 'garden', 'allotments', 'playground', 'golf_course', 'common'),
    'wood': ('wood', 'forest', 'scrub'), 'sand': ('beach', 'sand')
}
TYPES = {value: kind for kind, values in LAND.items() for value in values}


def network():
    roads, areas = [], []
    keys = ('leisure', 'natural', 'landuse', 'amenity')
    f = osmium.FileProcessor(str(S/'devon.osm.pbf')).with_locations()
    f.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
    f.with_filter(osmium.filter.KeyFilter('highway', *keys))
    for way in f:
        if len(way.nodes) < 2 or not way.nodes[0].location.valid():
            continue
        first = way.nodes[0]
        if not (-3.62 < first.lon < -3.44 and 50.4 < first.lat < 50.55):
            continue
        tags = dict(way.tags)
        h = tags.get('highway', '')
        road = h.removesuffix('_link') in WIDTHS and tags.get('area') != 'yes'
        land = next((TYPES[tags[k]] for k in keys if tags.get(k) in TYPES), None)
        if not road and not (land and way.is_closed()):
            continue
        pts = [(n.lon,n.lat) for n in way.nodes if n.location.valid()]
        if len(pts) < 2:
            continue
        coords = np.column_stack(tr.transform(*np.transpose(pts)))
        if road:
            line = s.LineString(coords).intersection(EXTENT)
            if line.length < .2:
                continue
            width = WIDTHS[h.removesuffix('_link')]
            if tags.get('service') == 'driveway':
                width = 2.9
            if tags.get('oneway') == 'yes' and h == 'residential':
                width = 4.4
            try:
                measured = float(tags['width'].strip(' m'))
                if .5 <= measured <= 35:
                    width = measured
            except (KeyError, ValueError):
                pass
            roads.append((line, dict(kind=h, name=tags.get('name',''), w=width)))
        elif len(pts) >= 4:
            area = s.Polygon(coords).buffer(0).intersection(EXTENT)
            if area.area > 8:
                areas.append((area, dict(kind=land)))

    # Supplement the OSM street network where the OS survey locates a missing road.
    covered = s.STRtree([line.buffer(6, quad_segs=3) for line, _ in roads])
    for line, tags in ordnance('Road'):
        if line.length < 4:
            continue
        neighbours = covered.query(line, predicate='intersects')
        missing = line.difference(s.union_all(covered.geometries[neighbours]))
        restricted = 'Restricted' in tags['CLASSIFICA']
        for part in s.get_parts(missing):
            if part.length > 4:
                roads.append((part, dict(name=tags['DISTNAME'] or '',
                                         kind='service' if restricted else 'residential',
                                         w=3.6 if restricted else 5.4)))
    # Use the surveyed tidal polygon including its holes instead of trying to
    # close individual OSM coastline segments at a tile boundary.
    shore = s.union_all([g for g, _ in ordnance('Foreshore')])
    for layer, kind in [('Woodland','wood'), ('SurfaceWater_Area','water'), ('TidalWater','water')]:
        for g, _ in ordnance(layer):
            if layer == 'TidalWater':
                g = g.difference(shore)
            if g.area > 8:
                areas.append((g,dict(kind=kind)))
    return roads, areas


def buildings(roads, dtm):
    surface = raster('DSM')
    surface -= dtm
    corridors = s.STRtree([line.buffer(min(1.75, data['w']*.46), quad_segs=2)
                           for line,data in roads])
    outlines = [g for name in ('Building','ImportantBuilding') for g, _ in ordnance(name)]
    measured, estimated = 0, 0
    for shape in s.get_parts(s.union_all(outlines)):
        hits = corridors.query(shape, predicate='intersects')
        if len(hits):
            shape = shape.difference(s.union_all(corridors.geometries[hits]))
        for poly in s.get_parts(shape):
            if poly.geom_type != 'Polygon' or poly.area < 8:
                continue
            poly = poly.simplify(.24)
            l,b,r,t = poly.bounds
            j,i = np.mgrid[NORTH-math.ceil(t):NORTH-math.floor(b),
                           math.floor(l)-WEST:math.ceil(r)-WEST]
            values = surface[j,i][s.contains_xy(poly, WEST+i+.5, NORTH-j-.5)]
            valid = values[np.isfinite(values)]
            h = float(np.percentile(valid,77)) if len(valid) >= 4 else 0
            if 1.8 <= h < 70:
                measured += 1
            else:
                estimated += 1
                h = 3 if poly.area < 42 else 7.5
            yield poly,dict(height=round(h,1),minHeight=0)
    print('Building heights from LiDAR', measured, 'estimated', estimated, flush=True)


def distribute(tiles, layer, features):
    shapes, values = zip(*features)
    projected = s.transform(shapes, mercator, interleaved=False)
    tree = s.STRtree(projected)
    for (x,y), data in tiles.items():
        region = s.box(x-MARGIN,y-MARGIN,x+1+MARGIN,y+1+MARGIN)
        for index in sorted(tree.query(region)):
            clipped = projected[index].intersection(region)
            local = s.transform(clipped, lambda xy: xy-[x,y])
            # Snap to six decimals before export, including the buffered edges.
            for geom in s.get_parts(s.set_precision(local, 1e-6)):
                if layer == 'roads' and geom.geom_type == 'LineString' and geom.length > .00012:
                    pts = np.round(geom.coords,6).tolist()
                    data[layer].append(dict(pts=pts,**values[index]))
                elif layer != 'roads' and geom.geom_type == 'Polygon' and geom.area > .0000008:
                    geom = s.orient_polygons(geom)
                    def ring(line):
                        return np.round(line.coords,6)[:-1].tolist()
                    data[layer].append(dict(poly=ring(geom.exterior),
                                            holes=[ring(k) for k in geom.interiors],**values[index]))


def main():
    dtm = raster('DTM')
    heights = terrain(dtm)
    tiles = {}
    for j in range(COUNT):
        for i in range(COUNT):
            patch = heights[j*STEP:(j+1)*STEP+1, i*STEP:(i+1)*STEP+1]
            tiles[X0+i,Y0+j] = dict(roads=[],buildings=[],areas=[],terrain=patch.ravel().tolist())
    roads, areas = network()
    print('Roads and areas', len(roads), len(areas), flush=True)
    distribute(tiles,'roads',roads)
    distribute(tiles,'areas',areas)
    distribute(tiles,'buildings',buildings(roads,dtm))
    OUTPUT.mkdir(exist_ok=True)
    total = 0
    for (x,y),tile in tiles.items():
        path = OUTPUT/f'{x}-{y}.json'
        path.write_text(json.dumps(tile,separators=(',',':'),allow_nan=False),encoding='utf8')
        total += path.stat().st_size
        grid_values = tile['terrain']
        if x > X0:
            assert grid_values[::STEP+1] == tiles[x-1,y]['terrain'][STEP::STEP+1]
        if y > Y0:
            assert grid_values[:STEP+1] == tiles[x,y-1]['terrain'][-STEP-1:]
        print(path, {k:len(v) for k,v in tile.items()}, flush=True)
    print('Checked tile boundary heights. Total bytes',total)


if __name__ == '__main__':
    main()
