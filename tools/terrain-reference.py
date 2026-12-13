"""Make local test points from the original EA DTM and road centre lines.
The source GeoTIFFs, survey positions and reference data stay outside dist.
"""
import json
import numpy as np
from pyproj.enums import TransformDirection
import rasterio
from photos import S, tr

# Test exact 1 m pixel centres on the original British National Grid.
x, z = np.meshgrid(np.arange(-495.5,500,10),np.arange(-495.5,500,10))
grid = np.stack([x.ravel(),z.ravel()],axis=1)
roads = json.loads((S/'benchmark/district.json').read_text(encoding='utf8'))['roads']
points = set()
for road in roads:
    if road['w'] < 4 or road['kind'] in ('steps', 'path', 'footway'): continue
    pts = np.array(road['pts'])
    for a,b in zip(pts,pts[1:]):
        length = np.linalg.norm(b-a)
        if length < 0.01: continue
        for p in np.arange(0,length,5):
            e,s = np.floor(a+(b-a)*p/length)+0.5
            if abs(e)<500 and abs(s)<500: points.add((e,s))
samples = np.vstack([grid,sorted(points)])
east,north = 291000+samples[:,0],65000-samples[:,1]
h = np.full(len(samples),np.nan)
for tif in S.glob('SX96*_DTM_1m.tif'):
    with rasterio.open(tif) as src:
        rows,cols = map(np.array,rasterio.transform.rowcol(src.transform,east,north))
        valid = (cols>=0)&(rows>=0)&(cols<src.width)&(rows<src.height)
        if valid.any():
            h[valid] = src.read(1,masked=True)[rows[valid],cols[valid]].filled(np.nan)
assert np.isfinite(h).all(), 'Survey tiles missing or incomplete'
lon,lat = tr.transform(east,north,direction=TransformDirection.INVERSE)
out = np.column_stack([lon,lat,h,np.arange(len(h))>=len(grid)]).round(8).tolist()
(S/'terrain-reference.json').write_text(json.dumps(out),encoding='utf8')
print(len(grid),'area samples and',len(points),'street samples')
