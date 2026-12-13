import * as T from 'three'
import {project} from './geo.js'
import {profile,drawBuildings,joinStoreys} from './stream-buildings.js'
import {buildings,vegetation,streetObjects,boxes} from './features.js'
import {streetDetail} from './streets.js'
import {groundPatch} from './stream-ground.js'

const divisions=4
const hash=(x,z)=>(Math.imul(Math.round(x*10),73856093)^Math.imul(Math.round(z*10),19349663))>>>0
const key=(x,z)=>x*200000+z

// Index the physical carriageways once. The label layer often follows a
// simplified, displaced line and must never generate a second set of props.
function roadIndex(segments){
  const grid=new Map()
  const cell=n=>Math.floor(n/32)
  for(const s of segments){
    if(s.road.label)continue
    const {ax,az,dx,dz}=s
    for(let i=cell(Math.min(ax,ax+dx)-8);i<=cell(Math.max(ax,ax+dx)+8);i++)
      for(let j=cell(Math.min(az,az+dz)-8);j<=cell(Math.max(az,az+dz)+8);j++){
        const k=key(i,j)
        if(!grid.has(k))grid.set(k,[])
        grid.get(k).push(s)
      }
  }
  const nearby=(x,z)=>grid.get(key(cell(x),cell(z)))||[]
  function nearest(x,z){
    let best
    for(let i=cell(x)-1;i<=cell(x)+1;i++)for(let j=cell(z)-1;j<=cell(z)+1;j++){
      for(const s of grid.get(key(i,j))||[]){
        if(s.road.w<2.6)continue
        const p=project(s,x,z)
        if(!best||p.d<best.d)best=p
      }
    }
    return best
  }
  function onRoad(x,z,except,margin=.15){
    return nearby(x,z).some(s=>s!==except&&project(s,x,z).d<s.road.w/2+margin)
  }
  return {nearest,onRoad,nearby}
}

function streetLayout(cell,tile,roads){
  const curb=[],gardens=[],lamps=[],cars=[],trees=[],bushes=[]
  const {inside}=tile.geo,{height}=tile
  const belongs=([x,z])=>x>=cell.x&&x<cell.x+cell.size&&z>=cell.z&&z<cell.z+cell.size
  for(const s of cell.segments){
    const {ax,az,dx,dz,len,road}=s
    if(road.bridge)continue
    const tx=dx/len,tz=dz/len,half=road.w/2
    const at=(d,w)=>[ax+d*tx+w*tz,az+d*tz-w*tx]
    const seed=hash(ax,az)
    const residential=road.kind==='residential'||road.kind==='living_street'
    for(const side of [-1,1]){
      // Stop the raised kerb through junctions, including crossing paths.
      const steps=Math.ceil(len/1.45)
      let line=[]
      for(let n=0;n<=steps;n++){
        const p=at(n*len/steps,side*half)
        if(roads.onRoad(...p,s,-.08)||inside(...p)){
          line=[]
          continue
        }
        if(line.length&&belongs([(line.at(-1)[0]+p[0])/2,(line.at(-1)[1]+p[1])/2])){
          if(line.length===1)curb.push(line)
          line.push(p)
        }else line=[p]
      }
      if(side===(seed%2?1:-1)&&road.kind!=='service'){
        for(let d=6+seed%14;d<len-2;d+=35){
          const p=at(d,(half+1.02)*side)
          if(belongs(p)&&!inside(...p)&&!roads.onRoad(...p,s,.52))lamps.push([...p,-Math.atan2(-tx,tz)])
        }
      }
      if(!residential)continue
      // Leave both moving lanes clear. Reserve kerbside parking only
      // where there is space outside the traffic lanes.
      const parkingRoom=road.oneway?half>2.95:half>4.58
      // Keep parked cars away from crossings and mapped buildings.
      for(let d=5+seed%3;d<len-4;d+=8.7){
        const p=at(d,side*(half-.91))
        const pick=hash(...p)
        if(!parkingRoom||!belongs(p)||pick%9>2||side!==(seed%3?1:-1))continue
        if([-2.6,0,2.6].some(t=>{
          const q=at(d+t,side*(half-.91))
          return inside(...q)||roads.onRoad(...q,s,1.75)
        }))continue
        const forward=road.oneway?road.oneway===1:side===-tile.sideAt(...p)
        cars.push([...p,Math.atan2(tx,tz)+(forward?0:Math.PI)])
      }
      for(let d=3.6;d<len-2.7;d+=7.4){
        const setback=half+1.94
        const p=at(d,side*setback)
        if(!belongs(p))continue
        const pick=hash(...p)
        const clear=q=>!inside(...q)&&!roads.onRoad(...q,s,.7)
        const path=[-2.45,-1.2,0,1.2,2.45].map(t=>at(d+t,side*setback))
        if(!path.every(clear))continue
        const house=[3,6,10,14].some(back=>inside(...at(d,side*(setback+back))))
        if(house&&pick%7!==0)gardens.push([path,.66+(pick%6)*.11])
        const plant=at(d,side*(setback+1.85))
        if(clear(plant)&&clear(at(d,side*(setback+3)))){
          if(pick%7===0)trees.push([...plant,5+pick%6,4+pick%3])
          else if(house)bushes.push([...plant,1.2+pick%11*.13])
        }
      }
    }
  }
  return {height,inside,nearest:roads.nearest,seed:cell.seed,curb,gardens,lamps,cars,trees,bushes,points:cell.points}
}

// Larger commercial blocks, elevated parts and courtyards retain their
// original rings. Add projecting lintels, floor bands and a parapet.
function cityTrim(group,large,height){
  const bar=boxes(group)
  for(const b of large){
    const p=profile(b,height)
    if(!p||b.masonry||p.rise||p.eave-p.bottom<5)continue
    const {poly,peak,bottom}=p
    for(let i=0;i<poly.length;i++){
      const [x,z]=poly[i],[u,v]=poly[(i+1)%poly.length]
      const length=Math.hypot(u-x,v-z)
      if(length<2.8)continue
      const rot=-Math.atan2(v-z,u-x)
      const ledge=(y,h,d,c)=>bar((u+x)/2,y,(v+z)/2,length+.12,h,d,c,rot)
      ledge(peak,.24,.36,0xa7a198)
      ledge(peak-.24,.18,.32,0x565457)
      if(length>5&&peak-bottom>8){
        ledge(bottom+3.17,.21,.39,0xb9b3aa)
        const bays=Math.max(1,Math.round(length/6.2))
        for(let k=1;k<bays;k++){
          const f=k/bays
          bar(x+(u-x)*f,(peak+bottom)/2,z+(v-z)*f,.21,peak-bottom,.27,0xaba598,rot)
        }
      }
    }
  }
  bar.finish()
}

export function releaseGroup(group){
  group.removeFromParent()
  const materials=new Set()
  group.traverse(obj=>{
    for(const texture of obj.userData.textures||[]){
      texture.dispose()
      if(texture.image?.getContext)texture.image.width=texture.image.height=0
    }
    obj.geometry?.dispose()
    if(obj.isInstancedMesh)obj.dispose()
    if(obj.customDepthMaterial)materials.add(obj.customDepthMaterial)
    if(obj.material)materials.add(obj.material)
  })
  for(const m of materials)m.dispose()
}

// Inferred terrace divisions stop before another footprint, a pavement or
// the tile perimeter. Keep a break in the frontage for access to the road.
function sideGardens(geo,tile,p){
  if(!p.rise||p.area<36)return
  const sign=Math.sign(T.ShapeUtils.area(p.poly.map(v=>new T.Vector2(...v))))
  const [left,top]=tile.point(0,0)
  for(let i=0;i<p.poly.length;i++){
    const [x,z]=p.poly[i],[u,v]=p.poly[(i+1)%p.poly.length]
    const len=Math.hypot(u-x,v-z)
    if(len<5||Math.abs(p.dx*(u-x)+p.dz*(v-z))<len*.75)continue
    const n=Math.max(1,Math.round(len/6.6))
    const nx=sign*(v-z)/len,nz=sign*(x-u)/len
    for(let k=0;k<n;k++){
      const ax=x+(u-x)*k/n,az=z+(v-z)*k/n
      const path=[],pick=hash(ax,az)
      for(let d=1;d<=8+pick%7;d++){
        const a=ax+nx*d,b=az+nz*d
        if(a<left||b<top||a>left+tile.metres||b>top+tile.metres)break
        if(geo.inside(a,b)||tile.roads.onRoad(a,b,null,1.8))break
        if(Math.abs(tile.height(a,b)-tile.height(a-nx,b-nz))>.68)break
        path.push([a,b])
      }
      if(path.length<4)continue
      geo.gardens.push([path,.88+(pick%10)*.088])
      if(path.length>7&&pick%4===0){
        const [a,b]=path.at(-3)
        if(!tile.roads.onRoad(a,b,null,3.6))geo.trees.push([a,b,4.7+pick%7,4.8])
      }
    }
  }
}

function enhance(cell,tile,tex){
  const group=new T.Group()
  try{
    const geo=streetLayout(cell,tile,tile.roads)
    const blocks=[],large=[]
    for(const b of cell.buildings){
      const p=profile(b,tile.height)
      if(!p)continue
      if(b.masonry||p.raised||p.holes.length||p.peak-p.bottom>16||p.poly.length>80){
        large.push(b)
        continue
      }
      const style=p.area>700&&p.peak-p.bottom<7?-1:p.seed%9
      if(style>=0)sideGardens(geo,tile,p)
      blocks.push([p.poly,p.bottom,p.eave-p.bottom,p.rise,style,p.seed%5!==1,p.dx,p.dz,b.extra&&p.area>=35&&!p.shed])
    }
    geo.blocks=blocks
    groundPatch(group,tile,cell,tex,true)
    if(blocks.length)buildings(group,geo,tex)
    drawBuildings(group,large,tex,tile.height)
    cityTrim(group,large,tile.height)
    streetObjects(group,geo,tex)
    vegetation(group,geo,tex)
    streetDetail(group,geo,tex.sky)
    group.userData.parked=geo.cars
    group.userData.stats={buildings:blocks.length+large.length,cars:geo.cars.length,
      kerbs:geo.curb.length,lamps:geo.lamps.length,gardens:geo.gardens.length,trees:geo.trees.length}
    return group
  }catch(error){
    releaseGroup(group)
    throw error
  }
}

export function districts(tile,objects,tex){
  const {point,height,geo}=tile
  const [x0,z0]=point(0,0),size=tile.metres/divisions
  tile.roads=roadIndex(geo.segments)
  joinStoreys(objects,height)
  const cells=[]
  for(let j=0;j<divisions;j++)for(let i=0;i<divisions;i++){
    const x=x0+i*size,z=z0+j*size
    const seed=hash(tile.i*divisions+i,tile.j*divisions+j)
    const cell={x,z,i,j,divisions,size,seed,segments:[],buildings:[],points:[],simple:new T.Group()}
    cell.distance=(a,b)=>Math.hypot(Math.max(x-a,a-x-size,0),Math.max(z-b,b-z-size,0))
    cells.push(cell)
  }
  const index=a=>Math.min(divisions-1,Math.max(0,Math.floor(a/size)))
  const owner=(x,z)=>cells[index(x-x0)+divisions*index(z-z0)]
  for(const b of objects){
    const centre=b.poly.reduce(([a,d],[x,z])=>[a+x,d+z],[0,0])
    owner(centre[0]/b.poly.length,centre[1]/b.poly.length).buildings.push(b)
  }
  for(const [u,v,kind] of tile.data.points||[]){
    if(u<0||v<0||u>=1||v>=1)continue
    const [x,z]=point(u,v)
    owner(x,z).points.push([x,z,kind])
  }
  for(const s of geo.segments){
    if(s.road.label||s.road.w<4||s.len<.35||['motorway','trunk','track'].includes(s.road.kind))continue
    const {ax,az,dx,dz}=s
    for(let j=index(Math.min(az,az+dz)-z0-11);j<=index(Math.max(az,az+dz)-z0+11);j++)
      for(let i=index(Math.min(ax,ax+dx)-x0-11);i<=index(Math.max(ax,ax+dx)-x0+11);i++)
        cells[j*divisions+i].segments.push(s)
  }
  for(const cell of cells){
    groundPatch(cell.simple,tile,cell,tex,false)
    drawBuildings(cell.simple,cell.buildings,tex,height)
    tile.group.add(cell.simple)
    cell.upgrade=()=>{
      if(cell.detail)return
      cell.detail=enhance(cell,tile,tex)
      tile.group.add(cell.detail)
      cell.simple.visible=false
    }
    // Imported models arrive asynchronously. Swap only the affected cells
    // and keep the old scene intact until both replacement meshes are ready.
    cell.original=cell.buildings
    cell.showModels=models=>{
      const next=cell.original.filter(b=>!models.some(m=>m.covers(b)))
      for(const model of models)if(model.masonry){
        for(let i=0;i<next.length;i++)next[i]=model.masonry.get(next[i])||next[i]
      }
      if(next.length===cell.buildings.length&&next.every((b,i)=>b===cell.buildings[i]))return
      const simple=new T.Group()
      let detail
      try{
        groundPatch(simple,tile,cell,tex,false)
        drawBuildings(simple,next,tex,height)
        if(cell.detail)detail=enhance({...cell,buildings:next},tile,tex)
      }catch(error){
        releaseGroup(simple)
        console.warn('Keeping original street geometry',error.message)
        return
      }
      releaseGroup(cell.simple)
      if(cell.detail)releaseGroup(cell.detail)
      cell.buildings=next
      cell.simple=simple
      cell.detail=detail
      simple.visible=!detail
      tile.group.add(simple)
      if(detail)tile.group.add(detail)
    }
    cell.downgrade=()=>{
      if(!cell.detail)return
      releaseGroup(cell.detail)
      cell.detail=null
      cell.simple.visible=true
    }
  }
  return cells
}
