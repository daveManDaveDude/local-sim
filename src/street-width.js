import {clamp} from './geo.js'

// Class widths occasionally run straight through the houses on a narrow
// street. Only shrink an estimate if repeated pairs of facing walls agree.
// A garden, a gap in the row or a single corner is not evidence of width.
export function fitStreets(data,metres){
  const bins=new Map(),bin=x=>Math.floor(x/20),key=(x,z)=>x+4096*z
  for(const {poly,minHeight} of data.buildings){
    if(minHeight>1)continue
    for(let i=0,j=poly.length-1;i<poly.length;j=i++){
      const x=poly[j][0]*metres,z=poly[j][1]*metres
      const u=poly[i][0]*metres,v=poly[i][1]*metres
      const edge=[x,z,u,v]
      for(let a=bin(Math.min(x,u));a<=bin(Math.max(x,u));a++)
        for(let b=bin(Math.min(z,v));b<=bin(Math.max(z,v));b++){
          const id=key(a,b)
          if(!bins.has(id))bins.set(id,[])
          bins.get(id).push(edge)
        }
    }
  }
  function section(x,z,tx,tz){
    let left=10,right=10
    for(let a=bin(x-10);a<=bin(x+10);a++)for(let b=bin(z-10);b<=bin(z+10);b++){
      const edges=bins.get(key(a,b))
      if(!edges)continue
      for(const [ax,az,bx,bz] of edges){
        const p=(ax-x)*tx+(az-z)*tz,q=(bx-x)*tx+(bz-z)*tz
        if((p<0)===(q<0))continue
        const f=p/(p-q)
        const d=(az-z+f*(bz-az))*tx-(ax-x+f*(bx-ax))*tz
        if(d<0)left=Math.min(left,-d)
        else right=Math.min(right,d)
      }
    }
    if(left<10&&right<10&&Math.min(left,right)>1.6)return left+right
  }
  for(const road of data.roads){
    if(road.measured||road.bridge||road.label||road.w<4.5||
        !['residential','living_street','tertiary','secondary'].includes(road.kind))continue
    const widths=[]
    let count=0
    for(let i=1;i<road.pts.length;i++){
      const x=road.pts[i-1][0]*metres,z=road.pts[i-1][1]*metres
      const dx=road.pts[i][0]*metres-x,dz=road.pts[i][1]*metres-z
      const length=Math.hypot(dx,dz)
      for(let d=3;d<=length-3;d+=6){
        const w=section(x+dx*d/length,z+dz*d/length,dx/length,dz/length)
        if(w)widths.push(w)
        count++
      }
    }
    if(widths.length<3||widths.length<count*.65)continue
    widths.sort((a,b)=>a-b)
    const quantile=f=>widths[Math.floor(f*widths.length)]
    if(quantile(.75)-quantile(.25)>1.5)continue
    // Reserve space for a footway each side, keeping the same width for
    // road surfacing, kerbs, navigation, and the height adjustment.
    const gap=quantile(.5)
    const w=clamp(gap-2*clamp(gap*.17,.7,1.5),3,road.w)
    if(w<road.w-.2)road.w=Math.round(w*10)/10
  }
}
