import * as T from 'three'
import {clamp,project} from './geo.js'
import {laneCount} from './road-rules.js'
import {resolution} from './terrain.js'

const end=s=>[s.ax+s.dx,s.az+s.dz]
const start=s=>[s.ax,s.az]
const normal=s=>[-s.dz/s.len,s.dx/s.len]
function join(a,b){
  const [x,z]=normal(a),[u,v]=normal(b)
  const d=Math.max(1,1+x*u+z*v)
  return [(x+u)/d,(z+v)/d]
}

// Follow the mapped chain across bends and attribute breaks. Anchor only
// at the two abutments. A valley sample in the middle is the ground BELOW.
export function planBridges(segments,ground){
  const spans=segments.filter(s=>s.road.bridge&&!s.road.label&&s.road.w>=2.45)
  const pending=new Set(spans),chains=[]
  const match=(a,b)=>{
    const [x,z]=end(a)
    return Math.hypot(x-b.ax,z-b.az)<.55&&a.road.level===b.road.level&&
      (a.dx*b.dx+a.dz*b.dz)>.62*a.len*b.len
  }
  while(pending.size){
    const first=pending.values().next().value,chain=[first]
    pending.delete(first)
    for(const forward of [true,false])while(pending.size){
      const next=spans.find(s=>pending.has(s)&&(forward?match(chain.at(-1),s):match(s,chain[0])))
      if(!next)break
      pending.delete(next)
      if(forward)chain.push(next)
      else chain.unshift(next)
    }
    const length=chain.reduce((n,s)=>n+s.len,0)
    const y0=ground(...start(chain[0]))+.075,y1=ground(...end(chain.at(-1)))+.075
    const height=d=>y0+(y1-y0)*d/length
    let d=0
    chain.forEach((s,i)=>{
      s.deck={d,length,y0:height(d),y1:height(d+s.len),
        a:join(chain[i-1]||s,s),b:join(s,chain[i+1]||s)}
      d+=s.len
    })
    chains.push(chain)
  }
  return chains
}

// A numeric reference follows the previous wheel height. Road references
// select a layer explicitly at spawn and for a lane-following vehicle.
export function deckAt(segments,x,z,ground,ref){
  let best,distance=Infinity
  for(const s of segments){
    if(!s.deck)continue
    const p=project(s,x,z)
    if(p.d>s.road.w*.5+.26||p.d>=distance)continue
    if((x-p.x)*s.dx+(z-p.z)*s.dz>0.18*s.len||
       (x-p.x)*s.dx+(z-p.z)*s.dz<-.18*s.len)continue
    const t=((p.x-s.ax)*s.dx+(p.z-s.az)*s.dz)/(s.len*s.len)
    const y=s.deck.y0+(s.deck.y1-s.deck.y0)*t
    if(typeof ref==='number'&&Math.abs(y-ref)>Math.abs(ground-ref)+.55)continue
    if(ref&&typeof ref==='object'&&!ref.bridge&&(!ref.id||ref.id!==s.road.id))continue
    best={road:s.road,y}
    distance=p.d
  }
  return best
}

// Trim protruding terrain at the deck without raising the road beneath it.
function clearDeck(s,tile,grid){
  const step=tile.metres/resolution,[ox,oz]=tile.point(0,0)
  const radius=s.road.w/2+1.4
  const lo=(a,b,o)=>Math.max(1,Math.floor((Math.min(a,a+b)-o-radius)/step))
  const hi=(a,b,o)=>Math.min(resolution-1,Math.ceil((Math.max(a,a+b)-o+radius)/step))
  const x1=hi(s.ax,s.dx,ox),z1=hi(s.az,s.dz,oz)
  for(let j=lo(s.az,s.dz,oz);j<=z1;j++)for(let i=lo(s.ax,s.dx,ox);i<=x1;i++){
    const x=ox+i*step-s.ax,z=oz+j*step-s.az
    const d=(x*s.dx+z*s.dz)/s.len
    if(d<-.5||d>s.len+.5||Math.abs(x*s.dz-z*s.dx)>radius*s.len)continue
    const y=s.deck.y0+(s.deck.y1-s.deck.y0)*clamp(d/s.len,0,1)
    const k=j*(resolution+1)+i
    grid[k]=Math.min(grid[k],y-.09)
  }
}

export function addBridges(tile,grid,tex){
  const chains=planBridges(tile.geo.segments,tile.height)
  if(!chains.length)return
  const asphalt=[],faces=[],colours=[]
  const concrete=0xa09e96,steel=0x737e82,paint=0xe4e2d9
  function quad(col,a,b,c,d){
    const dest=col?faces:asphalt
    dest.push(...a,...b,...c,...a,...c,...d)
    if(col){
      const {r,g,b:blue}=new T.Color(col)
      for(let i=0;i<6;i++)colours.push(r,g,blue)
    }
  }
  for(const chain of chains)for(const s of chain){
    clearDeck(s,tile,grid)
    const {a,b,y0,y1,d,length}=s.deck
    const half=s.road.w*.5,count=laneCount(s.road)
    const at=(u,w,h=0)=>{
      const t=u/s.len
      return [s.ax+t*s.dx+(a[0]+(b[0]-a[0])*t)*w,y0+(y1-y0)*t+h,
        s.az+t*s.dz+(a[1]+(b[1]-a[1])*t)*w]
    }
    const strip=(col,l,r,h,u=0,v=s.len)=>quad(col,at(u,l,h),at(u,r,h),at(v,r,h),at(v,l,h))
    const beam=(col,l,r,low,high,u=0,v=s.len)=>{
      strip(col,l,r,high,u,v)
      strip(col,r,l,low,u,v)
      for(const w of [l,r])quad(col,at(u,w,low),at(v,w,low),at(v,w,high),at(u,w,high))
      for(const q of [u,v])quad(col,at(q,l,low),at(q,r,low),at(q,r,high),at(q,l,high))
    }
    strip(null,-half,half,0)
    beam(concrete,-half-.32,half+.32,-.63,-.055)
    for(let k=1;k<count;k++){
      const w=(k/count-.5)*s.road.w
      for(let q=-(d%5.8);q<s.len;q+=5.8)if(q+2.6>0)
        strip(paint,w-.078,w+.078,.018,Math.max(0,q),Math.min(q+2.6,s.len))
    }
    for(const sign of [-1,1]){
      const edge=sign*half
      strip(paint,edge-sign*.32,edge-sign*.18,.018)
      beam(concrete,edge,edge+sign*.36,-.23,.25)
      for(const h of [.55,.92])beam(steel,edge+sign*.08,edge+sign*.22,h,h+.10)
      for(let q=1.5-d%3;q<s.len;q+=3)if(q>=0)
        beam(steel,edge+sign*.10,edge+sign*.2,.24,.98,Math.max(0,q-.06),Math.min(q+.06,s.len))
    }
    if(length>32)for(let q=24-d%24;q<s.len;q+=24){
      if(d+q>length-8||q<1||q>s.len-1)continue
      const [x,y,z]=at(q,0),base=tile.height(x,z)-y
      if(base> -2.6||tile.geo.segments.some(r=>!r.road.bridge&&!r.road.label&&
        project(r,x,z).d<r.road.w/2+half*.65+2))continue
      beam(concrete,-half*.55,half*.55,base-2,-.61,q-.68,q+.68)
      beam(concrete,-half*.86,half*.86,-1.2,-.6,q-.9,q+.9)
    }
  }
  for(const array of [asphalt,faces]){
    if(!array.length)continue
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(array,3))
    if(array===asphalt){
      const uv=[]
      for(let i=0;i<array.length;i+=3)uv.push(array[i]/5.5,array[i+2]/5.5)
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    }else g.setAttribute('color',new T.Float32BufferAttribute(colours,3))
    g.computeVertexNormals()
    const material=new T.MeshLambertMaterial({side:T.DoubleSide,
      ...(array===asphalt?{map:tex.asphalt}:{vertexColors:true})})
    const mesh=new T.Mesh(g,material)
    mesh.castShadow=mesh.receiveShadow=true
    tile.group.add(mesh)
  }
  tile.hasDecks=true
}
