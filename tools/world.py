"""Build the simulator in metres; Z increases towards grid south."""
import json, math, zipfile, random
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
from scipy import ndimage as nd
import rasterio, shapely as s
from shapely import affinity
from shapely.geometry import shape
from rasterio.features import rasterize
from affine import Affine
from photos import S,P,tr
from pyproj.enums import TransformDirection

R=800
N=R*2
area=s.box(-500,-500,500,500)
outer=s.box(-R,-R,R,R)
random.seed(171)
rng=np.random.default_rng(171)
def read(k):return json.loads((S/(k+'.json')).read_text())
def polygons(g):
 if g.geom_type=='Polygon' and not g.is_empty:yield g
 elif hasattr(g,'geoms'):
  for a in g.geoms: yield from polygons(a)
def ring(p):
 return [[round(x,2),round(z,2)] for x,z in p.exterior.coords]
def sample(a,x,z):
 return float(a[min(N-1,max(0,round(z)+R)),min(N-1,max(0,round(x)+R))])
def lidar(kind):
 arrays=[]
 for tile in (9065,9060):
  file=S/(kind+str(tile)+'.zip')
  with zipfile.ZipFile(file) as arc:
   name=next(n for n in arc.namelist() if n.endswith('.tif'))
   if not (S/name).exists():arc.extract(name,S)
  with rasterio.open(S/name) as src:
   assert src.crs.to_epsg()==27700 and src.res==(1.,1.)
   win=rasterio.windows.from_bounds(291000-R-1,max(65000-R-1,src.bounds.bottom),291000+R+1,min(65000+R+1,src.bounds.top),src.transform)
   arrays.append(src.read(1,window=win))
 a=np.vstack(arrays)
 assert a.shape==(N+2,N+2) and a.min()>0
 return (a[1:,1:]+a[:-1,1:]+a[1:,:-1]+a[:-1,:-1])/4

def network():
 roads=[]; lands=[]; furniture=[]
 for i,pts,t in read('osm'):
  if len(pts)==1:
   furniture.append([*pts[0],t.get('highway','tree')])
   continue
  if len(pts)>3 and pts[0]==pts[-1]:
   kind=t.get('landuse',t.get('leisure',t.get('amenity',t.get('natural'))))
   if kind:lands.append((s.Polygon(pts).buffer(0),kind))
  if 'highway' not in t or t.get('area')=='yes': continue
  h=t['highway']
  width={'tertiary':7.0,'secondary':7.2,'residential':5.8,'service':3.6,'living_street':4.8,'track':2.6,'footway':1.55,'path':1.45,'steps':1.65,'cycleway':2.25,'pedestrian':3.7}.get(h,5.6)
  if t.get('service')=='driveway': width=2.9
  try:width=float(t['width'].strip(' m'))
  except (KeyError,ValueError):pass
  if t.get('oneway')=='yes' and h=='residential':width=4.4
  roads.append((s.LineString(pts),t.get('name',''),h,width,i))
 cover=s.union_all([l.buffer(6) for l,*_ in roads])
 for item,t in read('Road'):
  l=shape(item)
  if l.intersection(area).difference(cover).length>4:
   roads.append((l,t['DISTNAME'],'service' if 'Restricted' in t['CLASSIFICA'] else 'residential',3.6 if 'Restricted' in t['CLASSIFICA'] else 5.4,t['ID']))
 return roads,lands,furniture

def mask(items):
 return rasterize(items,out_shape=(N,N),transform=Affine(1,0,-R-.5,0,1,-R-.5),dtype='uint8')
def roadfile(roads):
 lines=[]
 for l,name,kind,w,osm in roads:
  for g in s.get_parts(l.intersection(outer)):
   if g.geom_type!='LineString' or g.length<.2:continue
   lines.append(dict(name=name,kind=kind,w=w,pts=[[round(x,2),round(y,2)] for x,y in g.coords],id=osm))
 return lines

def roof_rises(buildings,dsm):
 """Fit two pitched planes at the existing ridge. Leave ambiguous roofs alone."""
 rises={}
 for index,(poly,base,h,r,theme,dark,dx,dz) in enumerate(buildings):
  industrial=theme<0
  if not r and not industrial:continue
  # The outermost DSM cells often contain ground returns and vegetation.
  interior=s.Polygon(poly).buffer(-1.15)
  if interior.is_empty:continue
  l,t,w,m=interior.bounds
  j,i=np.mgrid[math.ceil(t):math.floor(m)+1,math.ceil(l):math.floor(w)+1]
  valid=s.contains_xy(interior,i,j)
  x,z=i[valid],j[valid]
  if len(x)<20:continue
  cross=np.array(poly)@[-dz,dx]
  half_width=np.ptp(cross)/2
  distance=np.abs(z*dx-x*dz-(cross.max()+cross.min())/2)
  if np.ptp(distance)<2:continue
  y=dsm[z+R,x+R]
  if industrial:
   # Rows of connected units can step up the hill. Fit their common
   # cross-slope after subtracting the local level in 4 m strips.
   if len(y)<40:continue
   strips=np.floor((x*dx+z*dz)/4)
   ids=np.unique(strips)
   levels=np.array([np.median(y[strips==i]) for i in ids])
   y=y-levels[np.searchsorted(ids,strips)]+np.median(y)
  model=np.column_stack([np.ones(len(y)),-distance])
  weight=np.ones(len(y))
  # Downweight chimneys, dormers and other returns above the roof plane.
  for _ in range(5):
   params=np.linalg.lstsq(model*weight[:,None],y*weight,rcond=None)[0]
   error=np.abs(y-model@params)
   weight=1/np.maximum(.23,error)
  peak,slope=params
  if not (.105 if industrial else .25)<slope<.9 or abs(peak-(base+h+r))>.65:continue
  if np.median(error)>.33 or np.quantile(error,.75)>.58:continue
  # Keep the ridge elevation and avoid large changes to the wall height.
  rise=round(float(slope*half_width),2)
  if .04<abs(rise-r)<=(2.4 if industrial else .95) and h+r-rise>=3.6:rises[str(index)]=rise
 return rises

def generate():
 dtm=lidar('dtm')
 dsm=lidar('dsm')
 roads,lands,furniture=network()
 near=nd.gaussian_filter(dtm,.88)
 (near*100).round().astype('<u2').tofile(P/'terrain.bin')
 nh=np.maximum(dsm[:-1,:-1]-dtm[:-1,:-1],0)
 print('Elevation',dtm[300:1301,300:1301].min(),dtm[300:1301,300:1301].max(),flush=True)
 street=mask([(l.buffer(w/2+.6),1) for l,n,k,w,i in roads])
 factories=mask([(p,1) for p,k in lands if k in ('industrial','commercial','retail')])
 fabric=[]
 for k in ('Building','ImportantBuilding'):
  for item,t in read(k):
   for p in polygons(shape(item).buffer(0).intersection(outer)):
    if p.area>8:fabric.append(p)
 # Some ImportantBuilding records include other OS outlines.
 corridors=s.union_all([l.buffer(min(1.75,w*.46)) for l,n,k,w,i in roads])
 fabric=list(polygons(s.union_all(fabric).difference(corridors)))
 occupied=mask([(p,1) for p in fabric])
 buildings=[]
 for raw in fabric:
  p=raw.simplify(.24)
  if p.area<9:continue
  # Use the long axis of each block to form stepped sections on hills.
  corners=list(p.minimum_rotated_rectangle.exterior.coords)
  lengths=[math.dist(a,b) for a,b in zip(corners,corners[1:])]
  i=int(np.argmax(lengths));length=lengths[i];width=min(lengths)
  x1,z1=corners[i]; x2,z2=corners[i+1]
  dx,dz=(x2-x1)/length,(z2-z1)/length
  x,z=p.centroid.coords[0]
  factory=bool(sample(factories,x,z)) or width>21 or p.area>700 and width>16
  sections=max(1,round(length/9)) if length>=17 and not factory and width<21 else 1
  theme=random.choices([0,1,2,3,4,5,6,7,8],[22,9,23,6,7,5,3,6,19])[0]
  slate=random.random()<.79
  for k in range(sections):
   a,b=length*k/sections,length*(k+1)/sections
   edge=s.Polygon([(x1+dx*u-dz*v,z1+dz*u+dx*v) for u,v in [(a-.002,-width-1),(b+.002,-width-1),(b+.002,width+1),(a-.002,width+1)]])
   for g in polygons(p.intersection(edge) if sections>1 else p):
    if g.area<6:continue
    x,z=g.centroid.coords[0]
    u,v,w,h=g.bounds
    J,I=np.mgrid[max(0,int(v+R)):min(N,math.ceil(h+R)),max(0,int(u+R)):min(N,math.ceil(w+R))]
    valid=s.contains_xy(g,I-R,J-R)
    H=nh[J[valid],I[valid]]
    if len(H)<3: continue
    height=float(np.percentile(H,77))
    if height<1.8:height=3 if g.area<42 else 7
    roof=0 if factory or height<4.15 or width<4 else min(width*.235,height*.265,3.0)
    ground=near[J[valid],I[valid]]
    bottom=float(np.median(ground))
    wall=max(2.35,height-roof*.75)
    buildings.append([ring(g)[:-1],round(bottom,2),round(wall,2),round(roof,2),theme if not factory else -1,1 if slate else 0,round(dx,4),round(dz,4)])
 print('Built sections',len(buildings),flush=True)
 greenery=nd.gaussian_filter(np.where((occupied==0)&(street==0),nh,0),.94)
 peaks=(nd.maximum_filter(greenery,7)==greenery)&(greenery>2.45)&(nd.maximum_filter(occupied,5)==0)
 crowns=[]
 for v,u in np.argwhere(peaks):
  h=min(24,float(greenery[v,u])*1.17)
  crowns.append([int(u)-R,int(v)-R,round(h,2),round(min(h*.97,random.uniform(5.9,11.8)),2)])
 print('Trees',len(crowns),flush=True)
 # Open-space vegetation and walls are approximations, constrained by the surveyed surface.
 brush=(greenery>.83)&(greenery<3.6)&(nd.maximum_filter(occupied,3)==0)&(street==0)&(factories==0)
 brush&=(rng.random(brush.shape)<.14)
 shrubs=[[int(u)-R,int(v)-R,round(float(greenery[v,u])*.91,2)] for v,u in np.argwhere(brush)]
 print('Shrubs',len(shrubs),flush=True)
 # Ambient occlusion on the ground from neighbouring surface returns.
 ambient=np.clip(1-.21*nd.gaussian_filter(np.minimum(nh/4,1),3)-.34*nd.gaussian_filter(np.minimum(nh/2,1),1.35),.48,1)
 def noise(f):return nd.zoom(rng.normal(0,1,(N//f,N//f)),f,order=1)
 ambient*=np.clip(.97+noise(16)*.07+noise(4)*.05,.78,1.12)
 Image.fromarray(np.minimum(255,ambient*250).astype('uint8')).save(P/'shade.png')
 material(lands,roads,fabric)
 # Linearised geodetic transform, valid only within this 1 km patch.
 def lonlat(x,z):return tr.transform(291000+x,65000-z,direction=TransformDirection.INVERSE)
 origin=lonlat(0,0)
 data=dict(roads=roadfile(roads),blocks=buildings,trees=crowns,bushes=shrubs,points=furniture,origin=origin,east=lonlat(1,0),south=lonlat(0,1),roofRises=roof_rises(buildings,dsm))
 (P/'district.json').write_text(json.dumps(data,separators=(',',':')))
 print('Roads',len(roads),'metres',sum(l.intersection(area).length for l,*_ in roads))
def material(lands,roads,fabric):
 # R=road surfacing, G=pavement or gravel, B=line paint. Remaining area is grass.
 scale=4
 m=Image.new('RGB',(N*scale,N*scale))
 d=ImageDraw.Draw(m)
 def points(p):return [((x+R)*scale,(z+R)*scale) for x,z in p]
 def fill(g,c):
  for p in polygons(g):d.polygon(points(p.exterior.coords),fill=c)
 for p,k in lands:
  if k in ('industrial','retail','parking','commercial','construction','school','place_of_worship'):
   fill(p,(90,165,0))
  elif k in ('pitch','playground'):fill(p,(0,35,0))
 for g in fabric:fill(g.buffer(1.6,quad_segs=2),(0,205,0))
 for category in range(4):
  for l,name,k,w,i in roads:
   if not l.intersects(outer):continue
   if category==0:
    if w>=4.4:fill(l.buffer(w/2+1.55),(0,255,0))
    elif w<2.7:fill(l.buffer(w/2),(0,230,0))
   elif category==1 and w>=4.4:fill(l.buffer(w/2+.18),(0,228,35))
   elif category==2 and w>=2.7:fill(l.buffer(w/2),(255,0,0))
   elif category==3 and k in ('tertiary','secondary','primary'):
    for a in np.arange(1,l.length-1,5.6):
     d.line(points([l.interpolate(b).coords[0] for b in (a,a+2.45)]),fill=(60,0,195),width=1)
 m.save(P/'surfacing.png')
if __name__=='__main__':generate()

