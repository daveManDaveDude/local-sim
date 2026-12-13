import {clamp} from './geo.js'
import {drivable} from './driving.js'
import {laneOffset,turnAllowed} from './road-rules.js'

const rank={motorway:6,trunk:5,primary:4,secondary:3,tertiary:2,residential:1,living_street:1,service:0}
const speeds={motorway:25,trunk:19,primary:13.4,secondary:12,tertiary:11,residential:8.6,living_street:5,service:5}
const segmentDistance=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z)
const label=(x,z)=>Math.round(x*2)+','+Math.round(z*2)
const cross=(ax,az,bx,bz)=>ax*bz-az*bx
const mix=(a,b,t)=>a+(b-a)*t

// Trim the tile's drawing buffer at the actual seam so it doesn't make
// a second set of lanes. Connector points are snapped to the polyline.
function pieces(road,x,z,radius,segments){
  const [west,north,east,south]=road.bounds||[-Infinity,-Infinity,Infinity,Infinity]
  for(let k=1;k<road.pts.length;k++){
    const [ax,az]=road.pts[k-1],[bx,bz]=road.pts[k]
    if(Math.min(ax,bx)>x+radius||Math.max(ax,bx)<x-radius||
       Math.min(az,bz)>z+radius||Math.max(az,bz)<z-radius)continue
    const dx=bx-ax,dz=bz-az,len2=dx*dx+dz*dz
    if(len2<.08)continue
    let lo=0,hi=1
    if(dx){
      lo=Math.max(lo,((dx>0?west:east)-ax)/dx)
      hi=Math.min(hi,((dx>0?east:west)-ax)/dx)
    }else if(ax<west||ax>east)continue
    if(dz){
      lo=Math.max(lo,((dz>0?north:south)-az)/dz)
      hi=Math.min(hi,((dz>0?south:north)-az)/dz)
    }else if(az<north||az>south)continue
    if(hi<=lo)continue
    const cuts=[[lo],[hi]]
    for(const [u,v,id] of road.links||[]){
      const t=clamp(((u-ax)*dx+(v-az)*dz)/len2,lo,hi)
      if((ax+t*dx-u)**2+(az+t*dz-v)**2<1.2)cuts.push([t,id])
    }
    segments.push({road,ax,az,dx,dz,lo,hi,cuts})
  }
}

// OpenFreeMap has no Overture topology. Find at-grade intersections in
// small spatial bins only for that source. Never join across a bridge.
function crossings(segments){
  const grid=new Map(),bin=n=>Math.floor(n/36)
  for(const s of segments){
    if(s.road.links)continue
    const x0=bin(s.ax+Math.min(0,s.dx)),x1=bin(s.ax+Math.max(0,s.dx))
    const z0=bin(s.az+Math.min(0,s.dz)),z1=bin(s.az+Math.max(0,s.dz))
    const seen=new Set()
    for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
      const key=i*1e6+j
      if(!grid.has(key))grid.set(key,[])
      const bucket=grid.get(key)
      for(const a of bucket){
        if(seen.has(a)||a.road===s.road||a.road.bridge!==s.road.bridge||a.road.level!==s.road.level)continue
        seen.add(a)
        const det=cross(s.dx,s.dz,a.dx,a.dz)
        if(Math.abs(det)<1e-6)continue
        const dx=a.ax-s.ax,dz=a.az-s.az
        const t=cross(dx,dz,a.dx,a.dz)/det,u=cross(dx,dz,s.dx,s.dz)/det
        if(t<s.lo||t>s.hi||u<a.lo||u>a.hi)continue
        s.cuts.push([t]);a.cuts.push([u])
      }
      bucket.push(s)
    }
  }
}

function topology(segments){
  const nodes=[],pins=new Map(),bins=new Map(),edges=[]
  function point(x,z,id,road,end){
    if(id&&pins.has(id))return pins.get(id)
    const u=Math.round(x),v=Math.round(z)
    let n
    for(let i=u-1;i<=u+1&&!n;i++)for(let j=v-1;j<=v+1&&!n;j++){
      n=bins.get(i*1e6+j)?.find(a=>Math.abs(x-a.x)<.71&&Math.abs(z-a.z)<.71&&
        (a.layer===(road.level||0)&&a.bridge===!!road.bridge||end&&a.end))
    }
    if(!n){
      n={x,z,key:label(x,z),ids:new Set(),neighbours:new Set(),out:[],incoming:[],lanes:[],layer:road.level||0,bridge:!!road.bridge,end}
      nodes.push(n)
      const key=u*1e6+v
      if(!bins.has(key))bins.set(key,[])
      bins.get(key).push(n)
    }
    if(id){n.ids.add(id);pins.set(id,n)}
    return n
  }
  function connect(a,b,road,dir){
    if(a.out.some(e=>e.b===b))return
    const e={a,b,road,dir,len:segmentDistance(a,b)}
    a.out.push(e);b.incoming.push(e);edges.push(e)
  }
  for(const {ax,az,dx,dz,road,cuts} of segments){
    let prev
    cuts.sort((a,b)=>a[0]-b[0])
    for(const [t,id] of cuts){
      const x=ax+t*dx,z=az+t*dz
      const end=road.pts.some((p,k)=> (k===0||k===road.pts.length-1)&&Math.abs(p[0]-x)<.01&&Math.abs(p[1]-z)<.01)
      const n=point(x,z,id,road,end)
      if(prev&&prev!==n){
        n.neighbours.add(prev);prev.neighbours.add(n)
        if(road.oneway!==-1)connect(prev,n,road,'forward')
        if(road.oneway!==1)connect(n,prev,road,'backward')
      }
      prev=n
    }
  }
  for(const n of nodes)n.junction=n.neighbours.size>2
  return {nodes,edges}
}

// Some tiles encode a roundabout as separate one-way arcs without a tag.
// Accept only compact loops with multiple junctions, the local circulation
// direction and high circularity (4πA/P²). A square block scores only π/4.
function markCircles(edges,sideAt){
  for(const start of edges){
    if(!start.road.oneway||!start.a.junction||start.circleSpeed)continue
    const ring=[]
    let e=start,length=0,twiceArea=0
    while(e&&ring.length<96){
      ring.push(e)
      length+=e.len
      if(length>320)break
      twiceArea+=cross(e.a.x-start.a.x,e.a.z-start.a.z,e.b.x-start.a.x,e.b.z-start.a.z)
      if(e.b===start.a){
        if(length<18||ring.length<7||!ring.slice(1).some(q=>q.a.junction))break
        const circularity=-sideAt(start.a.x,start.a.z)*2*Math.PI*twiceArea/(length*length)
        if(circularity>.86){
          const speed=clamp(Math.sqrt(2.8*length/(2*Math.PI)),3,8.5)
          for(const q of ring)q.circleSpeed=speed
        }
        break
      }
      // Follow the smoothest one-way continuation. Bound both distance
      // and edge count, especially in dense downtown grids.
      let best=.45,next
      for(const q of e.b.out){
        if(!q.road.oneway||q.b===e.a)continue
        const dot=((e.b.x-e.a.x)*(q.b.x-q.a.x)+(e.b.z-e.a.z)*(q.b.z-q.a.z))/(e.len*q.len)
        if(dot>best){best=dot;next=q}
      }
      e=next
    }
  }
}

function path(points){
  const distances=[0]
  for(let i=1;i<points.length;i++)distances.push(distances.at(-1)+segmentDistance(points[i-1],points[i]))
  return {points,distances,length:distances.at(-1)}
}
export function sample(track,d){
  const {points,distances}=track
  let lo=0,hi=points.length-1
  while(lo+1<hi){
    const mid=(lo+hi)>>1
    if(distances[mid]<d)lo=mid
    else hi=mid
  }
  const a=points[lo],b=points[hi],t=clamp((d-distances[lo])/(distances[hi]-distances[lo]||1),0,1)
  return {x:mix(a.x,b.x,t),z:mix(a.z,b.z,t),heading:Math.atan2(b.x-a.x,a.z-b.z)}
}
function vector(a,b){
  const len=segmentDistance(a,b)||1
  return {x:(b.x-a.x)/len,z:(b.z-a.z)/len}
}
function laneFor(chain,side){
  const first=chain[0],last=chain.at(-1),from=first.a,to=last.b
  const vertices=[from,...chain.map(e=>e.b)]
  const points=vertices.map((p,i)=>{
    const a=chain[Math.max(0,i-1)],b=chain[Math.min(i,chain.length-1)]
    const prev=vector(a.a,a.b),next=vector(b.a,b.b)
    const angle=Math.max(1,1+prev.x*next.x+prev.z*next.z)
    const w=(laneOffset(a.road,side)+laneOffset(b.road,side))*.5/angle
    return {x:p.x-(prev.z+next.z)*w,z:p.z+(prev.x+next.x)*w}
  })
  const raw=path(points)
  const trim=n=>n.junction?Math.min(5.5,raw.length*.36):0
  const lo=trim(from),hi=raw.length-trim(to)
  const line=path([sample(raw,lo),...points.filter((p,i)=>raw.distances[i]>lo+.1&&raw.distances[i]<hi-.1),sample(raw,hi)])
  const road=first.road
  const limit=road.limits?.[first.dir==='forward'?0:1]
  return {...line,from,to,first,last,side,id:from.key+'>'+first.b.key+'>'+to.key,rank:rank[road.kind],
    speed:Math.min(speeds[road.kind],limit||Infinity,first.circleSpeed||(road.roundabout?7:Infinity)),
    roundabout:!!(road.roundabout||first.circleSpeed),exits:[]}
}

// Each turn has its own finite-width trajectory, not a pivot on the
// centre point. This also lets opposing, non-crossing flows run together.
function join(lane,exit){
  const a=sample(lane,lane.length),b=sample(exit,0)
  const angle=Math.atan2(Math.sin(b.heading-a.heading),Math.cos(b.heading-a.heading))
  const reach=Math.max(.05,segmentDistance(a,b)*(.33+.15*Math.abs(angle)))
  const points=[a]
  for(let i=1;i<10;i++){
    const t=i/10,u=1-t,v=t*t*(3-2*t)
    points.push({x:mix(a.x,b.x,v)+3*reach*t*u*(u*Math.sin(a.heading)-t*Math.sin(b.heading)),
      z:mix(a.z,b.z,v)-3*reach*t*u*(u*Math.cos(a.heading)-t*Math.cos(b.heading))})
  }
  points.push(b)
  const curve=path(points)
  const bend=Math.max(.05,Math.abs(angle))
  return {...curve,lane,exit,angle,node:lane.to,id:lane.id+'/'+exit.id,
    speed:Math.min(lane.speed,exit.speed,bend<.4?Infinity:clamp(Math.sqrt(3.3*curve.length/bend),3,10))}
}

// Attribute boundaries (e.g. a width or surface change) can be less
// than a metre before a junction. Keep the stop line on the full approach.
function continuous(a,b){
  if(a.road===b.road)return true
  const r=a.road,s=b.road,k=a.dir==='forward'?0:1
  return !!r.id&&r.id===s.id&&a.dir===b.dir&&r.oneway===s.oneway&&
    r.limits?.[k]===s.limits?.[k]&&r.roundabout===s.roundabout
}

export function buildNetwork(roads,sideAt,x=0,z=0,radius=670){
  const segments=[]
  for(const road of roads){
    if(!drivable(road)||road.driveway||road.closed||!(road.kind in rank)||!road.oneway&&road.w<4.45)continue
    pieces(road,x,z,radius,segments)
  }
  crossings(segments)
  const {nodes,edges}=topology(segments)
  markCircles(edges,sideAt)
  const lanes=[],tracks=new Map()
  function start(e){
    if(e.used)return
    const chain=[e]
    e.used=true
    let current=e
    while(current.b.neighbours.size===2){
      const next=current.b.out.find(n=>n.b!==current.a)
      if(!next||next.used||!continuous(current,next)||next.b===e.a)break
      next.used=true;chain.push(next);current=next
    }
    const lane=laneFor(chain,sideAt(e.a.x,e.a.z))
    if(lane.length<.05)return
    lanes.push(lane)
    lane.from.lanes.push(lane)
    tracks.set(lane.id,lane)
  }
  for(const e of edges)if(e.a.neighbours.size!==2||
    !e.a.incoming.some(other=>other.a!==e.b&&continuous(other,e)))start(e)
  for(const e of edges)start(e)
  for(const lane of lanes){
    for(const next of lane.to.lanes){
      if(next.first.b===lane.last.a||!turnAllowed(lane.last,next.first,lane.to))continue
      const turn=join(lane,next)
      if(Math.abs(turn.angle)>2.87)continue
      lane.exits.push(turn);tracks.set(turn.id,turn)
    }
  }
  return {lanes,tracks,nodes}
}
