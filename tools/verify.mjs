import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {geography} from '../src/geo.js'
import {projection} from '../src/stream.js'
import {gridSampler} from '../src/terrain.js'
import {joinStoreys,profile} from '../src/stream-buildings.js'
import {buildRoof} from '../src/roofs.js'
import {decodeTile} from '../src/vector.js'
import {fixture} from './test-tiles.mjs'

const close=(a,b)=>assert.ok(Math.abs(a-b)<.00001)
for(const home of [{lat:50.48,lng:-3.54},{lat:60.6,lng:-1.2},{lat:54.59,lng:-5.93}]){
  const frame=projection(home)
  for(const [x,z] of [[0,0],[10000,18000],[-20500,-3500]]){
    const [a,b]=frame.project(...frame.position(x,z))
    close(a,x);close(b,z)
  }
}
const grid=Array.from({length:129**2},(_,i)=>i%129+Math.floor(i/129))
const sample=gridSampler(grid)
close(sample(.4,.8),153.6)
close(sample(1,1),256)

const block={poly:[[0,0],[50,0],[50,30],[0,30]],minHeight:0,height:19}
const tower={poly:[[1,1],[4,1],[4,5],[1,5]],minHeight:30,height:43}
const canopy={poly:[[51,1],[58,1],[58,9],[51,9]],minHeight:4,height:5}
joinStoreys([tower,canopy,block],()=>12)
assert.equal(tower.support,31)
assert.equal(canopy.support,undefined)
const geo=geography({roads:[],blocks:[[block.poly,[tower.poly]]]})
assert.ok(!geo.inside(2,2)&&geo.inside(5,5))
assert.equal(geo.nearest(100,100),undefined)

let pitched=0,flat=0
for(const [i,j] of [[8030,5522],[8031,5522],[8186,5448]]){
  const data=decodeTile(fixture(i,j))
  assert.ok(data.roads.some(r=>r.name&&r.label))
  assert.ok(data.roads.some(r=>!r.label))
  for(const b of data.buildings){
    const world=ring=>ring.map(([x,z])=>[x*1500,z*1500])
    const p=profile({...b,poly:world(b.poly),holes:b.holes.map(world)},()=>35)
    if(!p||p.holes.length||p.raised||p.peak-p.bottom>16||p.poly.length>80)continue
    let area=0,peak=-Infinity
    const valid=(...points)=>assert.ok(points.flat().every(Number.isFinite))
    const roof={tri(a,b,c,u,v,w){
      const normalY=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
      assert.ok(normalY>0)
      valid(a,b,c,u,v,w)
      area+=normalY*.5
      peak=Math.max(peak,a[1],b[1],c[1])
    }}
    const trim={quad:(a,b,c,d)=>valid(a,b,c,d),tri:(a,b,c)=>valid(a,b,c)}
    const {walls}=buildRoof(p.poly,p.eave,p.rise,p.dx,p.dz,true,()=>false,roof,trim)
    for(let k=0;k<walls.length;k++)assert.deepEqual(walls[k][1],walls[(k+1)%walls.length][0])
    assert.ok(area>=p.area-.00001)
    close(peak,p.peak)
    p.rise?pitched++:flat++
  }
}
assert.ok(pitched>0)
const files=readdirSync('public')
assert.ok(!files.some(f=>/torquay|\.json$|\.bin$|photos/i.test(f)))
const ui=readFileSync('index.html','utf8')
assert.doesNotMatch(ui.match(/<dialog id="destinations"[\s\S]*?<\/dialog>/)[0],/Torquay|TQ1|offline/i)
console.log('Verified streamed roof sections and joins',{pitched,flat})
