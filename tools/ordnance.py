from pathlib import Path
import shapefile,zipfile,json
from shapely import geometry, affinity
def get(name):
 z=zipfile.ZipFile('sources/os.zip')
 src=next(k for k in z.namelist() if k.endswith('_'+name+'.shp'))
 r=shapefile.Reader(shp=z.open(src),dbf=z.open(src[:-3]+'dbf'),shx=z.open(src[:-3]+'shx'),encoding="latin-1")
 data=[]
 for q in r.iterShapeRecords(bbox=(290110,64355,292110,66355)):
  p=affinity.affine_transform(geometry.shape(q.shape.__geo_interface__),[1,0,0,-1,-291000,65000])
  data.append((p,q.record.as_dict()))
 print(name,len(data),data[0][1],sum(a.intersection(geometry.box(-500,-500,500,500)).area for a,_ in data))
 Path(f'sources/{name}.json').write_text(json.dumps([[geometry.mapping(p),t] for p,t in data],default=str))
for n in ('Road','Building','ImportantBuilding','Woodland'):get(n)
