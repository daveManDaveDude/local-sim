from world import *
from shapely.ops import linemerge
roads,lands,_=network()
dsm=lidar("dsm")
dtm=lidar("dtm")
nh=dsm-dtm
b=read("district") if (S/"district.json").exists() else json.load(open(P/"district.json"))
# Kerb runs are the shared boundary of estimated road and pavement areas, excluding intersections.
surface=s.union_all([l.buffer(w/2,quad_segs=4) for l,_,_,w,i in roads if w>=2.7])
edges=s.union_all([l.buffer(w/2+.15,quad_segs=4) for l,_,_,w,i in roads if w>=4.4])
runs=linemerge(edges.boundary.intersection(surface.buffer(.28)).intersection(s.box(-580,-580,580,580)))
curb=[]
for line in s.get_parts(runs):
 if line.length<1.7:continue
 curb.append([[round(x,2),round(z,2)] for x,z in line.simplify(.1).segmentize(1.35).coords])
# Keep only plausible parked-car locations suggested by elevated LiDAR returns parallel to a road.
cars=[]
for l,name,k,w,i in roads:
 if k not in ('residential','tertiary','secondary') or w<5.25:continue
 for offset in (w/2-1.1,-w/2+1.1):
  after=0
  for t in np.arange(4,l.length-3,1.):
   if t<after:continue
   p=l.interpolate(t);a=l.interpolate(t-2);b=l.interpolate(t+2)
   dx=(b.x-a.x)*.25;dz=(b.y-a.y)*.25
   x=p.x+offset*dz;z=p.y-offset*dx
   if max(abs(x),abs(z))>545:continue
   heights=[sample(nh,x+dx*j,z+dz*j) for j in (-1.5,-.6,.45,1.4)]
   if np.median(heights)<.71 or max(heights)>2.45 or min(heights)<.18:continue
   if any(math.hypot(x-xx,z-zz)<4.8 for xx,zz,_ in cars):continue
   cars.append([round(x,2),round(z,2),round(math.atan2(dx,dz)+(math.pi if offset<0 else 0),3)])
   after=t+5.7
print('kerbs',len(curb),'parked',len(cars))
(P/'streets.json').write_text(json.dumps(dict(curb=curb,cars=cars),separators=(',',':')))
# Baked ambient and directional shadows for distant geometry.
a=np.array(Image.open(P/'shade.png'),dtype='float32')
shadow=np.zeros_like(a)
for distance in range(2,35):
 dx,dz=round(.8*distance),round(-.6*distance)
 d=np.roll(dsm[:-1,:-1],(dz,dx),axis=(0,1))-dtm[:-1,:-1]-.78*distance
 shadow=np.maximum(shadow,np.clip(d,0,1))
a*=1-.15*nd.gaussian_filter(shadow,.86)
Image.fromarray(a.astype('uint8')).save(P/'lighting.png')
