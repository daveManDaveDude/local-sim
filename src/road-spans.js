// Overture's "between" fractions refer to the original feature. A tile
// stores only the intersecting length plus a buffer. Follow matching IDs
// in adjoining tiles, subtracting the overlap at each boundary.
const edge=v=>v<0?-1:v>1?1:0
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const pinned=(p,links)=>links.some(q=>distance(p,q)<.00045)
const facing=(pts,reverse)=>reverse?pts.slice().reverse():pts

function continuation(near,tip,parts,id,reverse){
  let best,error=.001
  const vx=tip[0]-near[0],vz=tip[1]-near[1]
  for(const part of parts){
    if(part.p.id!==id)continue
    const pts=facing(part.pts,reverse)
    for(let k=1;k<pts.length;k++){
      const a=pts[k-1],b=pts[k],dx=b[0]-a[0],dz=b[1]-a[1]
      const l2=dx*dx+dz*dz
      if(!l2||dx*vx+dz*vz<=0)continue
      const t=Math.max(0,Math.min(1,((tip[0]-a[0])*dx+(tip[1]-a[1])*dz)/l2))
      const d=distance(tip,[a[0]+t*dx,a[1]+t*dz])
      if(d>=error)continue
      error=d
      best={pts,links:part.links,k,tail:(1-t)*Math.sqrt(l2)}
    }
  }
  return best
}

async function extension(feature,read,reverse){
  let pts=facing(feature.pts,reverse),links=feature.links,x=0,z=0,length=0
  for(let hop=0;hop<=5;hop++){
    const end=pts.at(-1),dx=edge(end[0]),dz=edge(end[1])
    if(!dx&&!dz||pinned(end,links))return length
    if(hop===5)return
    x+=dx;z+=dz
    const parts=await read(x,z)
    if(!parts)return
    const local=([a,b])=>[a-dx,b-dz]
    const next=continuation(local(pts.at(-2)),local(end),parts,feature.p.id,reverse)
    if(!next)return
    pts=next.pts
    links=next.links
    length+=next.tail
    for(let k=next.k+1;k<pts.length;k++)length+=distance(pts[k-1],pts[k])
  }
}

// Only adjust a feature if we found both true ends. A partial length
// would move restrictions, widths and bridges to contradictory locations.
export async function spanLengths(feature,read){
  const [before,after]=await Promise.all([extension(feature,read,true),extension(feature,read,false)])
  if(Number.isFinite(before+after))return {before,after}
}
