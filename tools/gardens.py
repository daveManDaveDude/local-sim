from world import *
d=json.load(open(P/'district.json'))
roads,lands,_=network()
nh=lidar('dsm')-lidar('dtm')
gardens=[]
edges=[]
for poly,base,h,r,theme,dark,dx,dz in d['blocks']:
 p=s.Polygon(poly)
 if theme<0 or p.area<28 or max(abs(p.centroid.x),abs(p.centroid.y))>630:continue
 gardens.append(p)
 # Connect terrace divides towards measured hedge and fence returns.
 if h<3.7:continue
 u=[x*dx+z*dz for x,z in poly]
 v=[z*dx-x*dz for x,z in poly]
 for a in (min(u),):
  for b,sign in [(min(v),-1),(max(v),1)]:
   x,z=dx*a-dz*b,dz*a+dx*b
   if p.distance(s.Point(x,z))>1.8:continue
   edges.append(s.LineString([(x,z),(x-dz*sign*14,z+dx*sign*14)]))
lawn=mask([(l.buffer(w/2+1.75),1) for l,_,_,w,_ in roads]+[(s.Polygon(b[0]),1) for b in d['blocks']]+[(g,1) for g,k in lands if k in ('park','pitch','school','industrial')])
fences=[]
for edge in edges:
 points=[]
 for i in range(15):
  p=edge.interpolate(i)
  if i<3 and sample(lawn,p.x,p.y):continue
  if sample(lawn,p.x,p.y):break
  points.append([round(p.x,1),round(p.y,1)])
 if len(points)<4:continue
 H=[sample(nh,x,z) for x,z in points]
 n=len(H)
 if sum(1 for h in H if h>.32)<n*.18:continue
 fences.append([points,round(float(np.clip(np.percentile(H,75),.87,1.84)),1)])
print(len(fences))
(P/'gardens.json').write_text(json.dumps(fences,separators=(',',':')))
