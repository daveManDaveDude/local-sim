import assert from 'node:assert/strict'
import {bareGround,globalGround} from '../src/surface-model.js'
import {grade,gridSampler,sampleGrid,stitch,resolution} from '../src/terrain.js'
import {patchGeometry} from '../src/stream-ground.js'
import {projection} from '../src/stream.js'
import {decodeRoads,connectedRoads,roadFeatures} from '../src/vector.js'
import {fitStreets} from '../src/street-width.js'
import {resolveLocation} from './postcodes.mjs'
import {fixture} from './test-tiles.mjs'

const near=(a,b,tol=.0001)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
const at=await resolveLocation(' −33.9249, 18.4241 ')
assert.equal(at.lat,-33.9249)
assert.equal(at.lng,18.4241)
for(const input of ['90, 0','12, 198','12,','1,2,3'])
  await assert.rejects(resolveLocation(input),{status:400})
const frame=projection({lat:31,lng:179.999})
near(frame.project(...frame.position(700,100))[0],700)
assert.ok(frame.position(700,100)[0]<0)

const plane=sampleGrid((u,v)=>15+12*u+3*v,128)
const city=plane.slice()
for(let z=59;z<=69;z++)for(let x=59;x<=69;x++)city[129*z+x]+=14
city[40*129+40]+=70
const cleaned=bareGround(city,129,10)
for(let z=32;z<96;z++)for(let x=32;x<96;x++){
  const i=129*z+x
  if(i===40*129+40)near(cleaned[i],city[i])
  else near(cleaned[i],plane[i],1.35)
}
near(cleaned[129*64+64],plane[129*64+64],.6)
const globalMock=async x=>new Float32Array(512**2).fill(x)
const patch=await globalGround(20,4200,globalMock)
near(patch.heights[patch.border*patch.side+patch.border-1],4)
near(patch.heights[patch.border*patch.side+patch.border],5)
const segment={pts:[[.125,.5],[.5,.5],[.875,.5]],properties:{
  subtype:'road',class:'residential','@name':'Test Way',id:'one',
  width_rules:JSON.stringify([{between:[0,.25],value:4.5}]),
  road_flags:JSON.stringify([{between:[.25,.75],values:['is_bridge']},{between:[.75,1],values:['is_tunnel']}])
}}
const lines=decodeRoads(fixture(0,0,[segment]))
assert.equal(lines.length,2)
assert.equal(lines[0].name,'Test Way')
assert.equal(lines[0].w,4.5)
assert.ok(lines[0].measured&&!lines[0].bridge)
assert.ok(lines[1].bridge)
assert.deepEqual(lines[1].pts,[[.3125,.5],[.5,.5],[.6875,.5]])
// Three tiles with overlapping buffers. The bridge spans 40–60% of
// the two-tile-long feature, entirely inside the middle tile.
for(const reverse of [false,true]){
  function part(a,b){
    const line={pts:[[a,.5],[b,.5]],properties:{...segment.properties,
      road_flags:JSON.stringify([{between:[.4,.6],values:['is_bridge']}])}}
    if(reverse)line.pts.reverse()
    return roadFeatures(fixture(0,0,[line]))
  }
  const tiles=[part(.5,1.015625),part(-.015625,1.015625),part(-.015625,.5)]
  for(let i=0;i<3;i++){
    const result=await connectedRoads(tiles[i],async(dx,dz)=>dz?null:tiles[i+dx])
    const bridges=result.filter(r=>r.bridge)
    assert.equal(bridges.length,i===1?1:0)
    if(i===1){
      near(bridges[0].pts[0][0],reverse?.7:.3)
      near(bridges[0].pts.at(-1)[0],reverse?.3:.7)
    }
  }
  const missing=await connectedRoads(tiles[1],async()=>null)
  assert.ok(missing.length&&missing.some(r=>r.bridge))
}

const wall=z=>({poly:[[.1,z],[.9,z],[.9,z+.1],[.1,z+.1]],minHeight:0})
const trial=[{pts:segment.pts,kind:'residential',w:5.8},{pts:segment.pts,kind:'residential',measured:true,w:5.8}]
fitStreets({buildings:[wall(.37),wall(.53)],roads:trial},100)
near(trial[0].w,4)
near(trial[1].w,5.8)

const n=resolution,slope=(x,z)=>60+80*x-120*(z-.5)
const main={pts:[[.05,.5],[.95,.5]],kind:'residential',w:6}
const cross={...main,pts:[[.5,.1],[.5,.9]]}
const hill=sampleGrid(slope)
const road=gridSampler(grade(hill.slice(),[main],n))
near(road(.25,.5),slope(.25,.5))
near(road(.25,.5+2/n),road(.25,.5-2/n))
near(road(.75,.5)-road(.25,.5),40)
near(road(.75,.52),slope(.75,.52))
assert.deepEqual(grade(hill.slice(),['label','bridge','tunnel'].map(k=>({...main,[k]:true})),n),hill)
const first=grade(hill.slice(),[main,cross],n),second=grade(hill.slice(),[cross,main],n)
for(let i=0;i<first.length;i++)near(first[i],second[i])
near(gridSampler(first)(.5,.5),100)
const saddle=gridSampler([0,0,0,100])
near(saddle(.4,.4),0)
near(saddle(.7,.8),50)

// Simultaneous neighbours must share every actual vertex, even at corners.
const left={sample:(u,v)=>12+v},above={sample:(u,v)=>12+2*u}
const fixed=gridSampler(stitch(hill.slice(),[left,null,above,null]))
for(let i=0;i<=n;i++){
  near(fixed(0,i/n),left.sample(1,i/n))
  near(fixed(i/n,0),above.sample(i/n,1))
}
const corner=gridSampler(stitch(hill.slice(),[],[null,null,null,left]))
near(corner(1,1),12)
near(fixed(.2,.5),slope(.2,.5))

const tile={sample:road,point:(u,v)=>[u*n,v*n]}
function edge(i,detailed){
  const mesh=patchGeometry(tile,{i,j:2,divisions:4},detailed)
  const {position:p,normal}=mesh.attributes
  const points=[]
  assert.ok(mesh.index.array.every(k=>k<p.count))
  for(let k=0;k<p.count;k++){
    assert.ok(normal.getY(k)>0)
    if(p.getX(k)===n/2)points.push([p.getZ(k),p.getY(k)])
  }
  mesh.dispose()
  return points.sort((a,b)=>a[0]-b[0])
}
const full=edge(1,true)
assert.equal(full.length,n/4+1)
assert.deepEqual(full,edge(2,false))
console.log('Passed road attributes, grading, height continuity, terrain mesh and coordinate tests')
