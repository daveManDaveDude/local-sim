import {contains} from './geo.js'

// OpenFreeMap includes detailed building parts but its footprint coverage
// varies widely. Keep them, then fill gaps using other Overture sources.
function bounds({poly}){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(const [x,z] of poly){
    left=Math.min(left,x);top=Math.min(top,z)
    right=Math.max(right,x);bottom=Math.max(bottom,z)
  }
  return {left,top,right,bottom}
}
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const inside=(p,t)=>contains(t.poly,...p)&&!t.holes?.some(h=>contains(h,...p))
const cuts=(p,q,r,s)=>side(p,q,r)*side(p,q,s)<0&&side(r,s,p)*side(r,s,q)<0
function overlaps(a,b){
  if(a.poly.some(p=>inside(p,b))||b.poly.some(p=>inside(p,a)))return true
  // Also catch two intersecting edges with no vertex in the other footprint.
  for(let i=0,j=a.poly.length-1;i<a.poly.length;j=i++){
    const p=a.poly[j],q=a.poly[i]
    for(let u=0,v=b.poly.length-1;u<b.poly.length;v=u++){
      const r=b.poly[v],s=b.poly[u]
      if(cuts(p,q,r,s))return true
    }
  }
  return false
}

// An image-derived roof can be displaced onto a through road. Avoid
// turning it into a solid obstacle. Driveways can end inside garages.
const throughRoads=new Set(['motorway','trunk','primary','secondary','tertiary','residential','living_street'])
function blocks(b,a,c){
  if(inside(a,b)||inside(c,b))return true
  const ring=b.poly
  for(let i=0,j=ring.length-1;i<ring.length;j=i++)
    if(cuts(a,c,ring[j],ring[i]))return true
  return false
}

export function fillGaps(buildings,extra,roads=[]){
  if(!extra.length)return 0
  const bins=new Map()
  function visit(b,fn){
    for(let x=Math.floor(b.left*64);x<=b.right*64;x++)
      for(let z=Math.floor(b.top*64);z<=b.bottom*64;z++)
        if(fn(x+z*512))return true
    return false
  }
  function index(b){
    const record={...bounds(b),b}
    visit(record,id=>{
      if(!bins.has(id))bins.set(id,[])
      bins.get(id).push(record)
    })
  }
  const routes=new Map()
  for(const road of roads){
    if(road.bridge||road.tunnel||road.label||road.driveway||road.closed||!throughRoads.has(road.kind))continue
    for(let i=1;i<road.pts.length;i++){
      const line=[road.pts[i-1],road.pts[i]]
      visit(bounds({poly:line}),id=>{
        if(!routes.has(id))routes.set(id,[])
        routes.get(id).push(line)
      })
    }
  }
  for(const b of buildings)index(b)
  let added=0
  for(const b of extra){
    const box=bounds(b)
    if(box.right<=0||box.left>=1||box.bottom<=0||box.top>=1)continue
    const duplicate=visit(box,id=>bins.get(id)?.some(o=>
      box.right>o.left&&o.right>box.left&&box.bottom>o.top&&o.bottom>box.top&&overlaps(b,o.b)))
    if(duplicate||!(b.minHeight>0)&&visit(box,id=>routes.get(id)?.some(([a,c])=>blocks(b,a,c))))continue
    buildings.push(b)
    index(b)
    added++
  }
  return added
}

// Image-detected roofs can be displaced by parallax at a quarry rim.
// Test the support under the outline BEFORE creating gardens, walls, map
// masks or collisions. Preserve mapped structures and raised sections.
export function supportedFootprint(building,sample,metres){
  if(!building.extra||building.minHeight>0)return true
  const poly=building.poly
  let lo=Infinity,hi=-Infinity,steep=0
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [x,z]=poly[j],[u,v]=poly[i]
    const dist=Math.hypot(u-x,v-z)*metres
    if(!dist)continue
    const count=Math.min(80,Math.ceil(dist/2.5))
    let prev=sample(x,z)
    for(let k=1;k<=count;k++){
      const h=sample(x+(u-x)*k/count,z+(v-z)*k/count)
      lo=Math.min(lo,h);hi=Math.max(hi,h)
      steep=Math.max(steep,Math.abs(h-prev)*count/dist)
      prev=h
    }
  }
  const {left,right,top,bottom}=bounds(building)
  const span=metres*Math.hypot(right-left,bottom-top)
  return !(hi-lo>4.5&&steep>1.05&&(hi-lo>span*.55||hi-lo>12))
}
