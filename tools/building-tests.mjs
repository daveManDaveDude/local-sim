import assert from 'node:assert/strict'
import * as T from 'three'
import {decodeBuildings} from '../src/vector.js'
import {fillGaps} from '../src/footprints.js'
import {eyeSite,eyeView,identifyLandmarks} from '../src/landmarks.js'
import {londonEye} from '../src/london-eye.js'
import {profile} from '../src/stream-buildings.js'
import {projection} from '../src/stream.js'
import {fixture} from './test-tiles.mjs'

const rect=(x,z,w,d)=>[[x,z],[x+w,z],[x+w,z+d],[x,z+d]]
const make=(poly,properties={},holes=[])=>({poly,properties,holes})
const house=make(rect(.2,.2,.08,.055),{'@geometry_source':'Microsoft ML Buildings',height:4.5})
const outline=make(rect(.5,.2,.08,.055),{'@geometry_source':'OpenStreetMap',height:9})
const underground=make(rect(.1,.8,.06,.065),{is_underground:1})
const {extra}=decodeBuildings(fixture(0,0,[],[house,outline,underground]))
assert.equal(extra.length,1)
assert.equal(extra[0].height,4.5)
assert.equal(extra[0].extra,true)
const courtyard=make(rect(.41,.41,.18,.18),{},[rect(.45,.45,.10,.10).reverse()])
const original=[courtyard,house,outline]
const candidates=[...extra,make(rect(.205,.199,.08,.055)),make(rect(.218,.1,.01,.2)),
  make(rect(.47,.47,.02,.02)),make(rect(.62,.53,.04,.04)),make(rect(1.02,.5,.01,.01))]
assert.equal(fillGaps(original,candidates),2)
assert.deepEqual(original,[courtyard,house,outline,candidates[3],candidates[4]])
const road={kind:'residential',pts:[[.15,.23],[.6,.23]]}
assert.equal(fillGaps([],[house],[road]),0)
assert.equal(fillGaps([],[house],[{...road,pts:[[.22,.21],[.6,.23]]}]),0)
for(const flag of ['bridge','driveway','tunnel','label']){
  assert.equal(fillGaps([],[house],[{...road,[flag]:true}]),1)
}
assert.equal(fillGaps([],[{...house,minHeight:6}],[road]),1)
assert.equal(fillGaps([],[house],[{...road,pts:[[.15,.26],[.6,.26]]}]),1)
const bungalow=profile({...extra[0],poly:rect(0,0,10,8)},()=>10)
assert.ok(bungalow.rise>0&&!bungalow.shed)
assert.equal(bungalow.peak,14.5)
assert.equal(profile({...extra[0],poly:rect(0,0,10,8),flat:true},()=>10).rise,0)

const frame=projection(eyeView),[u,v]=frame.toTile(...frame.project(eyeSite.lng,eyeSite.lat))
const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j
const part=make(rect(a-.001,b-.013,.002,.026))
const neighbour=make(rect(a+.002,b+.022,.065,.12))
const data={attractions:[{name:'London Eye',u:a,v:b}],buildings:[part,neighbour]}
assert.deepEqual(identifyLandmarks(data,[],i+1,j),[])
assert.deepEqual(data.buildings,[part,neighbour])
const marks=identifyLandmarks(data,[],i,j)
assert.equal(marks.length,1)
assert.deepEqual(data.buildings,[neighbour])
const anchor={ref:'w204068874',poly:rect(a-.003,b-.043,.006,.086)}
assert.equal(identifyLandmarks({buildings:[part]},[anchor],i,j).length,1)
const tile={group:new T.Group(),height:()=>0,point:(u,v)=>frame.fromTile(u+i,v+j)}
const model=londonEye(tile,marks[0])
const pods=tile.group.getObjectByName('Level capsules').children[0]
assert.equal(pods.count,32)
const camera={x:0,z:0,heading:eyeView.camera.heading}
const p=new T.Matrix4()
assert.ok(model.update(450000,camera))
pods.getMatrixAt(0,p)
assert.ok(Math.abs(p.elements[13])<.001&&Math.abs(p.elements[14]-64)<.001)
assert.equal(p.elements[5],1)
assert.ok(model.update(1800000,camera))
pods.getMatrixAt(0,p)
assert.ok(Math.abs(p.elements[13]-64)<.001&&Math.abs(p.elements[14])<.001)
assert.equal(model.update(1801000,{...camera,x:-1100}),false)
console.log('Passed building coverage, overlap, roof, landmark and capsule motion checks')
