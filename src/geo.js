export const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
export const rad=Math.PI/180
export function project(s,x,z) {
  const t=clamp(((x-s.ax)*s.dx+(z-s.az)*s.dz)/(s.len*s.len),0,1)
  const px=s.ax+t*s.dx,pz=s.az+t*s.dz
  return {x:px,z:pz,d:Math.hypot(px-x,pz-z),heading:Math.atan2(s.dx,-s.dz),s}
}

export function contains(poly,x,z){
  let hit=false
  for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const [a,b]=poly[i],[c,d]=poly[j]
    if((b>z)!=(d>z)&&x<(c-a)*(z-b)/(d-b)+a) hit=!hit
  }
  return hit
}

export function geography(d) {
  const segments=[],names=new Map(),grid=new Map()
  for(const road of d.roads) {
    for(let i=1;i<road.pts.length;i++) {
      const [ax,az]=road.pts[i-1],[bx,bz]=road.pts[i]
      const s={ax,az,dx:bx-ax,dz:bz-az,len:Math.hypot(bx-ax,bz-az)}
      if(!s||s.len<.01) continue
      s.road=road
      segments.push(s)
      if(!road.name)continue
      const old=names.get(road.name)
      if (!old||s.len>old.len) names.set(road.name,s)
    }
  }
  const cell=(x,z)=>Math.floor(x/16)*200000+Math.floor(z/16)
  for(const block of d.blocks) {
    const [poly]=block
    const xx=poly.map(p=>p[0]),zz=poly.map(p=>p[1])
    for(let u=Math.floor(Math.min(...xx)/16);u<=Math.floor(Math.max(...xx)/16);u++)
      for(let v=Math.floor(Math.min(...zz)/16);v<=Math.floor(Math.max(...zz)/16);v++) {
        const k=u*200000+v
        if(!grid.has(k)) grid.set(k,[])
        grid.get(k).push(block)
      }
  }
  function inside(x,z) {
    for(const [poly,holes] of grid.get(cell(x,z))||[]) {
      if(contains(poly,x,z)&&!holes?.some(hole=>contains(hole,x,z)))return true
    }
    return false
  }
  function nearest(x,z,named=false,accept) {
    let best
    for(const s of segments) {
      if(named?!s.road.name:s.road.label)continue
      if (best && (Math.abs(s.ax-x)>best.d+s.len||Math.abs(s.az-z)>best.d+s.len))continue
      const p=project(s,x,z)
      if ((!best||p.d<best.d)&&(!accept||accept(p)))best=p
    }
    return best
  }
  return {...d,segments,names,inside,nearest}
}
