import assert from 'node:assert/strict'
import {GroupedSource} from '../src/archives.js'
import {buildingFallback} from '../src/building-backup.js'
import {overtureArchives,decodeBuildings} from '../src/vector.js'
import {fillGaps} from '../src/footprints.js'
import {fixture} from './test-tiles.mjs'

const controller=new AbortController()
const missing=async()=>{throw Error('service unavailable')}
const offline=()=>({getHeader:missing})
const catalog=async()=>({ok:true,json:async()=>({links:[{rel:'child',href:'2026-11-18.0/catalog.json'}]})})
const query=(read,x=2400,y=5000)=>read('buildings',x,y,decodeBuildings)
const signal=controller.signal

// Test contiguous range grouping without a network request.
const source=new GroupedSource('https://example.org/mock',signal)
let reads=0
source.fetchGroup=async(offset,length)=>{
  reads++
  return {data:Uint8Array.from({length},(_,i)=>offset+i).buffer}
}
const group=await Promise.all([source.getBytes(50,3),source.getBytes(48,2),source.getBytes(9500,4)])
assert.equal(reads,2)
assert.deepEqual([...new Uint8Array(group[0].data)],[50,51,52])
assert.deepEqual([...new Uint8Array(group[1].data)],[48,49])

// Simulate two globally indexed services. Every child tile carries a
// different outline. Check the reprojection in both hemispheres and at
// the date line, including deduplication against the primary map.
const ring=(x,y)=>[[x,y],[x+.04,y],[x+.04,y+.04],[x,y+.04]]
const packet=(layer,properties)=>fixture(0,0,[],[{poly:ring(.1,.1),holes:[],properties}],layer)
const regional=packet('buildings',{height:6,type:'building'})
const globalTile=packet('goog_msft_osm_building_footprints',{bf_source:'microsoft'})
const index=async()=>Response.json({regions:[
  {source:'overture',bbox:[-180,-85.1,180,85.1],tiles:'https://huggingface.co/buckets/milleleaf/world-buildings/resolve/v/2026-09-23.1/r001.pmtiles'},
  {source:'overture',bbox:[-180,-90,180,90],tiles:'https://example.org/ignored.pmtiles'}
]})
const fake=url=>{
  assert.ok(!url.includes('example.org'))
  const region=url.startsWith('https://huggingface.co')
  return {getHeader:async()=>({maxZoom:16}),getZxy:async z=>{
    assert.equal(z,region?16:14)
    return {data:region?regional:globalTile}
  }}
}
const rescue=buildingFallback(signal,fake,index)
const globalRead=overtureArchives(signal,offline,missing,rescue)
for(const [x,y] of [[0,4783],[11970,10003],[16383,8362]]){
  const result=await query(globalRead,x,y)
  assert.equal(result.source,'alternate')
  assert.equal(result.data.extra.length,17)
  const buildings=[{poly:ring(.1,.1),holes:[]}]
  assert.equal(fillGaps(buildings,result.data.extra),16)
  for(const [cx,cy] of [[.025,.025],[.775,.775]])
    assert.ok(buildings.some(b=>Math.hypot(b.poly[0][0]-cx,b.poly[0][1]-cy)<.001))
}
const worldOnly=buildingFallback(signal,fake,missing)
assert.equal((await worldOnly(14,1315,3476)).providers,'VIDA')
// Simulate a temporary failure at each level of the indexed archive.
// A reader with a failed directory cannot recover without being reopened.
let indexes=0,archives=0
const intermittent=buildingFallback(signal,url=>{
  if(!url.includes('huggingface'))return fake(url)
  archives++
  if(archives===1)return offline()
  if(archives===2)return {...fake(url),getZxy:missing}
  return fake(url)
},()=>++indexes===1?missing():index())
const retried=await intermittent(14,7200,4000)
assert.equal(retried.data.extra.length,17)
assert.equal(indexes,2)
assert.equal(archives,3)
const nowhere=buildingFallback(signal,offline,missing)
const outage=overtureArchives(signal,offline,missing,nowhere)
assert.equal(await query(outage),null)

const data=fixture(0,0,[],[{poly:[[.3,.3],[.31,.3],[.31,.31],[.3,.31]],holes:[],properties:{height:8}}])
const good=()=>({getHeader:async()=>({}),getZxy:async()=>({data})})
const calls=[]
const mirror=overtureArchives(controller.signal,url=>{
  calls.push(url)
  if(url.includes('tiles.overturemaps.org'))return {...good(),getZxy:missing}
  return good()
},catalog,nowhere)
assert.equal((await query(mirror,3333,5555)).source,'mirror')
assert.equal(calls.length,2)
assert.ok(calls[1].startsWith('https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles/'))
const recovered=await query(outage,3333,5555)
assert.equal(recovered.source,'session')
assert.equal(recovered.data.extra[0].height,8)
assert.equal(await query(outage,3333,5556),null)
const empty=overtureArchives(controller.signal,()=>({
  getHeader:async()=>({}),getZxy:async()=>({data:new ArrayBuffer(0)})
}),catalog,nowhere)
assert.equal((await query(empty,3333,5555)).source,'session')
assert.equal(await query(empty),null)
const live=overtureArchives(controller.signal,good,catalog,nowhere)
const primary=await query(live)
assert.equal(primary.source,'live')
// A healthy primary tile keeps its own geometry and gains only the
// non-overlapping outlines from regional and worldwide archives.
const combined=[...primary.data.extra]
const extras=(await rescue(14,2400,5000)).data.extra
assert.equal(fillGaps(combined,[...primary.data.extra,...extras]),17)
assert.equal(fillGaps(combined,extras),0)
assert.equal(combined[0].height,8)
assert.equal(combined.filter(b=>b.provider==='Milleleaf').length,16)
assert.equal(combined.filter(b=>b.provider==='VIDA').length,1)
const cutoff=new AbortController()
const stalled=buildingFallback(signal,fake,()=>new Promise(()=>{}))
const partial=stalled(14,2400,5000,cutoff.signal)
setTimeout(()=>cutoff.abort(),10)
assert.equal((await partial).providers,'VIDA')
assert.equal((await query(outage)).source,'session')
controller.abort()
await assert.rejects(query(outage),{name:'AbortError'})
console.log('Passed building mirror, worldwide cold start, tile joins, session reuse and cancellation checks')
