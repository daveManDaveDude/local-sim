import assert from 'node:assert/strict'
import {planBridges,deckAt} from '../src/bridges.js'
import {geography} from '../src/geo.js'
import {drivable,findStart,hitsParked,contact,mount,stepCar,chase,obstruction} from '../src/driving.js'

const road={w:6,kind:'residential',name:'Main Street',pts:[[0,5000],[0,-5000]]}
const path={w:4,kind:'footway',name:'Walk',pts:[[2,450],[2,-450]]}
const phantom={...road,label:true,pts:[[3,450],[3,-450]]}
const {segments}=geography({roads:[path,phantom,road],blocks:[]})
const free={
  driveSegments:()=>segments, ready:()=>true,inside:()=>false,height:()=>0,water:()=>false,
  parked:()=>false,roadAt:(x,z)=>Math.abs(x)<3?road:null
}
assert.ok(drivable(road)&&!drivable(path)&&!drivable(phantom))
const start=findStart(free,2,0,0)
assert.equal(start.x,0)
assert.equal(start.z,0)
assert.equal(start.heading,0)
assert.equal(findStart(free,320,0,0),undefined)
assert.equal(findStart({...free,inside:()=>true},0,0,0),undefined)
const avoidance=findStart({...free,inside:(x,z)=>z< -3},2,0,0)
assert.ok(Math.cos(avoidance.heading)<0)
assert.ok(hitsParked(0,0,0,[[1,1,0]]))
assert.ok(!hitsParked(0,0,0,[[2,0,0]]))
assert.ok(hitsParked(0,0,0,[[2,0,Math.PI/2]]))
const pose=contact({...free,height:(x,z)=>5+.07*x-.2*z},0,0,0)
assert.ok(Math.abs(pose.y-5)<.001&&Math.abs(pose.pitch-Math.atan(.2))<.001&&Math.abs(pose.roll-Math.atan(.07))<.001)

function drive(seconds,control,p={},view=free,hz=60){
  if(!p.drive)mount(view,p,start)
  for(let i=0;i<Math.round(seconds*hz);i++)stepCar(view,p,{turn:0,throttle:0,...control},1/hz)
  return p
}
// An attribute boundary splits a bridge over a second street right at
// the lowest point of a cutting. Both layers should remain driveable.
const upper={...road,kind:'primary',bridge:true,oneway:1,w:7.5,level:1}
const overpass=geography({blocks:[],roads:[
  {...upper,pts:[[0,45],[0,0]]},{...upper,pts:[[0,0],[0,-45]]},
  {...road,pts:[[-90,0],[90,0]]}
]}).segments
const ground=(x,z)=>Math.min(9,Math.max(0,Math.abs(z)-32))
assert.equal(planBridges(overpass,ground).length,1)
const deck=(x,z,ref)=>deckAt(overpass,x,z,ground(x,z),ref)?.y??ground(x,z)
assert.equal(deck(0,0,0),0)
assert.equal(deck(0,0,road),0)
assert.equal(deck(0,0,9),9.075)
assert.equal(deck(5,0,9),0)
const over={...free,height:ground,driveHeight:deck,sideAt:()=>-1,driveSegments:()=>overpass,
  roadAt:(x,z,ref)=>deckAt(overpass,x,z,ground(x,z),ref)?.road||road}
const upperStart=findStart(over,0,12,0)
assert.equal(upperStart.x,-1.875)
assert.equal(upperStart.level,9.075)
const crossing={}
mount(over,crossing,{...upperStart,z:51,level:9})
for(let n=0;n<420;n++){
  drive(1/60,{throttle:1},crossing,over)
  assert.ok(!crossing.drive.blocked&&crossing.drive.pose.y>=9)
}
assert.ok(crossing.z< -50)
assert.equal(obstruction(over,0,0,Math.PI/2,0),'')
assert.equal(obstruction(over,3.35,0,0,9),'slope')

const gas={throttle:1},car=drive(3,gas)
assert.ok(car.z< -21&&car.drive.speed>13&&car.drive.speed<19)
assert.ok(Math.abs(car.z-drive(3,gas,{},free,20).z)<.25)
const behind=chase(free,car,1.5)
assert.ok(behind.z>car.z+6&&behind.y>3&&behind.pitch<0)
const close=chase({...free,inside:(x,z)=>z>car.z+3},car,1.5)
assert.ok(close.z<car.z+3&&close.y>2)
drive(2,{brake:true},car)
assert.equal(car.drive.speed,0)
assert.ok(car.drive.braking)
const at=car.z
drive(2,{throttle:-1},car)
assert.ok(car.z>at+4&&car.drive.speed<0)
assert.ok(drive(1,{throttle:1,turn:1}).heading>0)
assert.ok(drive(1,{throttle:-1,turn:1}).heading<0)
for(const [vehicle,mph] of [['gt',86],['roadster',100],['trail',80]]){
  const fast=drive(20,gas,{vehicle})
  assert.ok(Math.abs(fast.drive.speed/.44704-mph)<.05)
  drive(4,{brake:true},fast)
  assert.equal(fast.drive.speed,0)
}
assert.ok(drive(15,gas,{vehicle:'trail'},{...free,roadAt:()=>null}).drive.speed>12)
const crossCountry=drive(20,gas,{}, {...free,roadAt:()=>null})
assert.ok(crossCountry.drive.speed<9&&crossCountry.drive.speed>5)
const overlap={...free,water:()=>true}
assert.ok(drive(4,gas,{},overlap).z< -30)
assert.equal(obstruction(overlap,6,0,0),'water')
assert.equal(obstruction({...overlap,roadAt:()=>path},0,0,0),'water')
assert.equal(obstruction({...over,water:()=>true},0,0,0,9),'')
for(const [cause,obstacle] of [
  ['edge',{ready:(x,z)=>z> -16}],
  ['building',{inside:(x,z)=>z< -16&&z> -16.5}],
  ['water',{water:(x,z)=>z< -16,roadAt:()=>null}],
  ['slope',{height:(x,z)=>z< -16?-8:0}],
  ['parked',{parked:(x,z,h)=>hitsParked(x,z,h,[[0,-18.1,0]])}]
]){
  const view={...free,...obstacle}
  const p=drive(5,gas,{},view,17)
  assert.equal(p.drive.blocked,cause)
  assert.equal(p.drive.speed,0)
  assert.ok(p.z> -14.1&&p.z< -13.5)
  assert.equal(obstruction(view,p.x,p.z,p.heading),'')
  drive(1,{throttle:-1},p,view)
  assert.ok(p.z> -13)
}
console.log('Driving checks passed for spawn clearance, handling, slopes, camera and collisions')
