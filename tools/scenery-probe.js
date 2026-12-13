import {createWorld} from '../src/scene.js'
import {createStream} from '../src/stream.js'
const tests={
  cliff:[50.48,-3.54,50.48,-3.54,341,35,-7],
  paris:[48.85826,2.29450,48.86053,2.29105,135,145,3],
  london:[51.5007,-.12457,51.500885,-.12287,261,49,0],
  rome:[41.89026,12.49235,41.8885,12.4902,42,99,-15],
  berlin:[52.51627,13.37770,52.5163,13.37928,270,19,-3]
}
let world,view
export async function inspect(name){
  const [lat,lng,at,lon,bearing,alt,tilt]=tests[name]
  world??=await createWorld(document.querySelector('canvas'))
  view?.dispose()
  view=createStream({lat,lng},world.textures,()=>{})
  const [x,z]=view.frame.project(lon,at)
  await view.prepare(x,z)
  world.attach(view)
  const start=performance.now()
  while((view.status().loading||view.modelStatus().busy)&&performance.now()-start<75000)await new Promise(resolve=>setTimeout(resolve,70))
  const player={x,z,alt,y:view.height(x,z)+alt,heading:bearing*Math.PI/180,pitch:tilt*Math.PI/180,fly:true}
  view.animate(0,player)
  world.draw(player)
  const buildings=[]
  const remaining=[]
  for(const m of view.landmarks().filter(m=>m.info)){
    for(const tile of view.loaded.values())for(const cell of tile.cells)for(const b of cell.buildings){
      const a=b.poly.map(([p,q])=>[Math.round(p-m.x),Math.round(q-m.z)])
      const box=[0,1,2,3].map(k=>(k<2?Math.min:Math.max)(...a.map(p=>p[k%2])))
      const [l,t,r,d]=box
      if(Math.hypot((l+r)*.5,(t+d)*.5)<m.width&&b.height>7)remaining.push([b.height,b.minHeight,box])
    }
  }
  for(const tile of view.loaded.values()){
    for(const b of tile.data.buildings){
      const pts=b.poly.map(([a,c])=>tile.point(a,c))
      const X=pts.map(t=>t[0]),Z=pts.map(t=>t[1])
      const cx=(Math.min(...X)+Math.max(...X))/2,cz=(Math.min(...Z)+Math.max(...Z))/2
      if(Math.hypot(cx,cz)>310)continue
      const pts3=pts.map(([e,s])=>[e-x,s-z,view.height(e,s)].map(n=>Math.round(n*10)/10))
      const heights=pts3.map(t=>t[2])
      buildings.push({tile:tile.id,extra:b.extra||false,x:Math.round(cx-x),z:Math.round(cz-z),
        h:b.height,r:Math.round(Math.max(...heights)-Math.min(...heights)),pts:pts3})
    }
  }
  return {summary:{...view.status(),source:view.sources(x,z),player:player.y,catalogue:view.modelStatus(),models:view.landmarks().map(m=>[m.name,m.width,m.height,m.root?.rotation.y])},remaining,buildings}
}
