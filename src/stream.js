import * as T from 'three'
import {sideAt} from './road-rules.js'
import {createTraffic} from './traffic.js'
import {drivable,hitsParked} from './driving.js'
import {geography,rad,contains,project} from './geo.js'
import {modelCatalogue} from './model-catalogue.js'
import {londonEye} from './london-eye.js'
import {supportedFootprint} from './footprints.js'
import {vectors} from './vector.js'
import {elevations} from './elevations.js'
import {addBridges,deckAt} from './bridges.js'
import {grade,sampleGrid,stitch,gridSampler} from './terrain.js'
import {drawGround} from './stream-ground.js'
import {districts,releaseGroup} from './detail.js'

const count=2**14
const key=(i,j)=>i+'/'+j
const extent=(x,z)=>Math.max(Math.abs(x),Math.abs(z))
const later=()=>new Promise(resolve=>setTimeout(resolve,0))
const mix=(a,b,f)=>a+(b-a)*f

// Work in metres around the selected postcode, with a shared slippy-map frame.
export function projection(home){
  const tile=(lng,lat)=>[(lng+180)*count/360,(1-Math.asinh(Math.tan(lat*rad))/Math.PI)*count/2]
  const [u,v]=tile(home.lng,home.lat)
  const metres=40075016.686*Math.cos(home.lat*rad)/count
  const fromTile=(i,j)=>[(i-u)*metres,(j-v)*metres]
  const toTile=(x,z)=>[u+x/metres,v+z/metres]
  const project=(lng,lat)=>{
    const [x,y]=tile(lng,lat)
    return fromTile(x+count*Math.round((u-x)/count),y)
  }
  function position(x,z){
    const [i,j]=toTile(x,z)
    return [((360*i/count)%360+360)%360-180,Math.atan(Math.sinh(Math.PI*(1-2*j/count)))/rad]
  }
  return {toTile,fromTile,position,project,metres}
}

// Clip buffered footprints to a single tile so shared edges don't flicker.
function clipRing(points){
  let ring=points
  for(const axis of [0,1])for(const edge of [0,1]){
    const keep=p=>edge?p[axis]<=1:p[axis]>=0
    if(ring.every(keep))continue
    const next=[]
    let prev=ring.at(-1)
    for(const p of ring){
      if(keep(prev)!==keep(p)){
        const t=(edge-prev[axis])/(p[axis]-prev[axis])
        const hit=[mix(prev[0],p[0],t),mix(prev[1],p[1],t)]
        hit[axis]=edge
        next.push(hit)
      }
      if(keep(p))next.push(p)
      prev=p
    }
    ring=next
  }
  return ring
}

function release(tile){
  releaseGroup(tile.group)
  if(tile.map)tile.map.width=tile.map.height=0
}

export function createStream(home,tex,onChange){
  const frame=projection(home)
  const drivingSide=(x,z)=>sideAt(frame,x,z)
  let roadRevision=0
  const group=new T.Group()
  const vector=vectors(),elevation=elevations()
  const loaded=new Map(),pending=new Map(),errors=new Map()
  let desired=[],lastX=Infinity,lastZ=Infinity,disposed=false,detailFrame=0,queue=[]
  const location=(x,z)=>frame.toTile(x,z).map(Math.floor)
  const get=(x,z)=>loaded.get(key(...location(x,z)))
  const ready=(x,z)=>!!get(x,z)
  function height(x,z){
    const [u,v]=frame.toTile(x,z),i=Math.floor(u),j=Math.floor(v)
    return loaded.get(key(i,j))?.sample(u-i,v-j)??0
  }
  function updateModels(){
    if(disposed)return
    const models=catalogue.all()
    for(const tile of loaded.values())for(const cell of tile.cells)cell.showModels(models)
    onChange()
  }
  const catalogue=modelCatalogue(frame,group,{
    height,ready,changed:onChange,refresh:updateModels,
    neighbours:()=>[...loaded.values()].flatMap(t=>t.cells.flatMap(c=>c.original))
  })
  function inside(x,z){
    return get(x,z)?.geo.inside(x,z)??false
  }
  function* driveSegments(x,z,range){
    for(const tile of loaded.values()){
      if(tile.distance(x,z)>range)continue
      yield* tile.geo.segments
    }
  }
  function driveHeight(x,z,ref){
    const tile=get(x,z),ground=height(x,z)
    if(!tile?.hasDecks)return ground
    return deckAt(tile.roads.nearby(x,z),x,z,ground,ref)?.y??ground
  }
  function roadAt(x,z,ref){
    const tile=get(x,z)
    if(!tile)return
    if(tile.hasDecks){
      const deck=deckAt(tile.roads.nearby(x,z),x,z,height(x,z),ref)
      if(deck)return deck.road
    }
    let distance=Infinity,road
    for(const s of tile.roads.nearby(x,z)){
      if(s.deck||!drivable(s.road))continue
      const {d}=project(s,x,z)
      if(d<=s.road.w/2+.15&&d<distance){distance=d;road=s.road}
    }
    return road
  }
  function water(x,z){
    const tile=get(x,z)
    if(!tile?.water.length)return false
    const [a,b]=frame.toTile(x,z),u=a-tile.i,v=b-tile.j
    return tile.water.some(p=>u>=p.x0&&u<=p.x1&&v>=p.z0&&v<=p.z1&&
      contains(p.poly,u,v)&&!p.holes.some(h=>contains(h,u,v)))
  }
  function parked(x,z,heading){
    for(const tile of loaded.values()){
      if(tile.distance(x,z)>5)continue
      for(const cell of tile.cells){
        const cars=cell.detail?.userData.parked
        if(cars?.length&&cell.distance(x,z)<5&&hitsParked(x,z,heading,cars))return true
      }
    }
    return false
  }
  function nearest(x,z,named=false){
    const clear=p=>ready(p.x,p.z)&&(named||!inside(p.x,p.z))
    let result
    for(const tile of loaded.values()){
      if(result&&result.d<tile.distance(x,z)-70)continue
      const p=tile.geo.nearest(x,z,named,clear)
      if(p&&(!result||p.d<result.d))result=p
    }
    return result
  }
  function names(x,z,span){
    const results=new Map()
    const collect=index=>{
      for(const s of index.segments){
        if(!s.road.name)continue
        const a=s.ax+s.dx/2,b=s.az+s.dz/2
        if(extent(x-a,z-b)>span||!ready(a,b))continue
        const old=results.get(s.road.name)
        if(!old||old.len<s.len)results.set(s.road.name,s)
      }
    }
    for(const tile of loaded.values())collect(tile.geo)
    return results
  }
  // Only one near-field patch per frame. All other patches keep their
  // inexpensive skyline meshes until the replacement is completely built.
  function enhance(){
    detailFrame=0
    if(disposed||!queue.length)return
    const cell=queue.shift()
    try{cell.upgrade()}
    catch(error){console.error('Detail unavailable',error);cell.failed=true}
    if(queue.length)detailFrame=requestAnimationFrame(enhance)
    onChange()
  }
  function priorities(){
    queue=[]
    for(const tile of loaded.values())for(const cell of tile.cells){
      cell.range=cell.distance(lastX,lastZ)
      if(cell.range>405)cell.downgrade()
      if(!cell.detail&&!cell.failed&&cell.range<295)queue.push(cell)
    }
    queue.sort((a,b)=>a.range-b.range)
    if(!detailFrame&&queue.length)detailFrame=requestAnimationFrame(enhance)
  }
  async function build(entry){
    const {i,j,id}=entry
    // Keep a continuous local frame while wrapping requests at the date line.
    const tx=(i%count+count)%count
    const [data,source]=await Promise.all([vector.sample(tx,j,frame.metres),elevation.sample(tx,j)])
    if(disposed||!desired.some(e=>e.id===id))return
    const point=(u,v)=>frame.fromTile(i+u,j+v)
    const grid=grade(sampleGrid(source.sample),data.roads,frame.metres)
    await later()
    if(disposed||!desired.some(e=>e.id===id))return
    // No yields between matching the visible edges and committing this tile.
    const adjacent=offsets=>offsets.map(([a,b])=>loaded.get(key(i+a,j+b)))
    stitch(grid,adjacent([[-1,0],[1,0],[0,-1],[0,1]]),adjacent([[-1,-1],[1,-1],[-1,1],[1,1]]))
    const sample=gridSampler(grid)
    const height=(x,z)=>{
      const [u,v]=frame.toTile(x,z)
      return sample(u-i,v-j)
    }
    data.buildings=data.buildings.filter(b=>supportedFootprint(b,sample,frame.metres))
    const sources={terrain:source.name,zoom:source.zoom,spacing:frame.metres/source.pixels,roads:data.roadSource,release:data.release,
      buildingRelease:data.buildingRelease,buildingProviders:data.buildingProviders,buildingSource:data.buildingSource,
      supplement:data.buildings.filter(b=>b.provider).length,extra:data.buildings.filter(b=>b.extra).length,buildings:data.buildings.length}
    const tile={i,j,id,sources,point,sample,data,height,metres:frame.metres,distance:entry.distance,group:new T.Group()}
    try{
      const coords=p=>point(...p)
      const bounds=[...point(0,0),...point(1,1)]
      tile.sideAt=drivingSide
      const roads=data.roads.map(road=>({...road,pts:road.pts.map(coords),bounds,
        links:road.links?.map(([u,v,id])=>[...point(u,v),id])}))
      const buildings=[]
      for(const b of data.buildings){
        const poly=clipRing(b.poly).map(coords)
        if(poly.length<3)continue
        const holes=(b.holes||[]).map(r=>clipRing(r).map(coords)).filter(r=>r.length>=3)
        buildings.push({...b,poly,holes})
      }
      const blocks=buildings.filter(b=>b.minHeight<2).map(b=>[b.poly,b.holes])
      tile.geo=geography({blocks,roads})
      addBridges(tile,grid,tex)
      tile.water=data.areas.filter(area=>area.kind==='water').map(area=>{
        const {poly,holes}=area
        let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
        for(const [x,z] of poly){
          x0=Math.min(x0,x);x1=Math.max(x1,x)
          z0=Math.min(z0,z);z1=Math.max(z1,z)
        }
        return {poly,holes,x0,x1,z0,z1}
      })
      tile.map=drawGround(tile,tex)
      tile.models=data.landmarks.map(m=>londonEye(tile,m))
      tile.cells=districts(tile,buildings,tex)
      const at=tile.cells.find(c=>c.distance(lastX,lastZ)===0)
      if(at)at.upgrade()
      const models=catalogue.all()
      if(models.length)for(const cell of tile.cells)cell.showModels(models)
      loaded.set(id,tile)
      roadRevision++
      group.add(tile.group)
      catalogue.pump()
      priorities()
    }catch(error){
      release(tile)
      throw error
    }
  }
  function load(entry){
    if(pending.has(entry.id))return pending.get(entry.id)
    errors.delete(entry.id)
    const job=build(entry).catch(e=>{
      if(!disposed&&desired.some(t=>t.id===entry.id)){
        errors.set(entry.id,Date.now())
        console.warn('Unable to load map tile',entry.id,e.stack)
      }
    }).finally(()=>{
      pending.delete(entry.id)
      if(disposed)return
      pump()
      onChange()
    })
    pending.set(entry.id,job)
    return job
  }
  function pump(){
    for(const entry of desired){
      if(pending.size>=2)break
      if(!loaded.has(entry.id)&&!errors.has(entry.id)&&!pending.has(entry.id))load(entry)
    }
  }
  function around(x,z,force=false){
    if(disposed||(!force&&Math.hypot(x-lastX,z-lastZ)<85))return
    lastX=x;lastZ=z
    const [a,b]=location(x,z),range=Math.min(frame.metres*.94,1210)
    desired=[]
    for(let j=b-1;j<=b+1;j++)for(let i=a-1;i<=a+1;i++){
      if(j<0||j>=count)continue
      const id=key(i,j)
      const distance=(east,south)=>{
        const [u,v]=frame.toTile(east,south)
        return frame.metres*Math.max(0,i-u,u-i-1,j-v,v-j-1)
      }
      const d=distance(x,z)
      if(d<=range||(loaded.has(id)&&d<range+210))desired.push({i,j,id,distance,d})
    }
    desired.sort((a,b)=>a.d-b.d)
    const wanted=new Set(desired.map(t=>t.id))
    for(const [id,tile] of loaded)if(!wanted.has(id)){release(tile);loaded.delete(id);roadRevision++}
    for(const [id,time] of errors)if(!wanted.has(id)||Date.now()-time>30000)errors.delete(id)
    priorities()
    catalogue.around(x,z)
    pump()
    onChange()
  }
  // A landmark and its preferred camera can be in different tiles. Keep
  // the scene anchored at the landmark while preparing both positions.
  async function prepareCamera(x,z){
    if(disposed||ready(x,z))return
    const entry=desired.find(e=>e.id===key(...location(x,z)))
    if(entry&&!errors.has(entry.id))await load(entry)
  }
  function mappedHeight(){
    let top=0
    for(const cell of get(0,0)?.cells||[])for(const b of cell.original){
      if(b.height>top&&contains(b.poly,0,0))top=b.height
    }
    return top
  }
  async function prepare(x=0,z=0){
    around(x,z,true)
    await pending.get(key(...location(x,z)))
    if(!ready(x,z))throw Error('Could not load this map. Check your internet connection and try again.')
  }
  function paint(c,sx,sy){
    for(const tile of loaded.values()){
      const [x,z]=tile.point(0,0),[a,b]=tile.point(1,0),[d,e]=tile.point(0,1)
      c.save()
      c.setTransform(sx(a)-sx(x),sy(b)-sy(z),sx(d)-sx(x),sy(e)-sy(z),sx(x),sy(z))
      c.drawImage(tile.map,0,0,1.0006,1.0006)
      c.restore()
    }
  }
  function* trafficRoads(x,z,radius){
    for(const tile of loaded.values())if(tile.distance(x,z)<radius+70)yield* tile.geo.roads
  }
  const traffic=createTraffic({height,driveHeight,roadAt,ready,parked,water,inside,trafficRoads,sideAt:drivingSide})
  function animate(time,player,dt){
    let changed=traffic.update(player,dt,roadRevision)
    for(const tile of loaded.values())for(const model of tile.models)if(model.update(time,player))changed=true
    return changed
  }
  function landmarks(){
    return [...loaded.values()].flatMap(tile=>tile.models).concat(catalogue.all())
  }
  function status(){
    const cells=[...loaded.values()].flatMap(t=>t.cells)
    return {loading:pending.size+queue.length,missing:errors.size,
      tiles:loaded.size,detailed:cells.filter(c=>c.detail).length,degraded:cells.some(c=>c.failed)}
  }
  function retry(){
    errors.clear()
    for(const tile of loaded.values())for(const cell of tile.cells)cell.failed=false
    around(lastX,lastZ,true)
  }
  function dispose(){
    disposed=true
    if(detailFrame)cancelAnimationFrame(detailFrame)
    queue=[]
    catalogue.dispose()
    vector.dispose();elevation.dispose()
    for(const tile of loaded.values())release(tile)
    loaded.clear()
    group.removeFromParent()
  }
  function* navigationRoads(){for(const tile of loaded.values())yield* tile.geo.roads}
  return {home,group,frame,navigationRoads,traffic,sideAt:drivingSide,animate,landmarks,driveSegments,roadAt,driveHeight,water,parked,modelStatus:catalogue.status,sources:(x,z)=>get(x,z)?.sources,height,inside,nearest,names,ready,around,prepare,prepareCamera,mappedHeight,paint,status,retry,dispose}
}

