import assert from 'node:assert/strict'
import {sideAt,trafficRules,laneCount} from '../src/road-rules.js'
import {buildNetwork,sample} from '../src/traffic-network.js'
import {capacity,fleetLimit,createTraffic,conflicting,grantTurns} from '../src/traffic.js'
import {findStart,hitsParked} from '../src/driving.js'

for(const [lon,lat,expected] of [
  [-3.54,50.48,-1],[2.294,48.858,1],[-73.99,40.75,1],[139.76,35.69,-1],
  [151.21,-33.87,-1],[114.17,22.30,-1],[114.06,22.54,1],[-58.38,-34.6,1]
])assert.equal(sideAt({position:()=>[lon,lat]},0,0),expected,'side at '+lon+','+lat)

const denied=when=>({when,access_type:'denied'})
const rules=trafficRules([denied({mode:['car'],heading:'backward'}),denied({mode:['bicycle']}),
  denied({mode:['vehicle'],during:'Mo-Fr'})],[{max_speed:{value:20,unit:'mph'},when:{heading:'forward'}}],
  [{sequence:[{connector_id:'pin',segment_id:'side'}],when:{heading:'forward'},final_heading:'forward'}])
assert.equal(rules.oneway,1)
assert.ok(Math.abs(rules.limits[0]-8.9408)<1e-5)
assert.equal(rules.limits[1],undefined)
assert.ok(trafficRules([denied({mode:['motor_vehicle']})],[],[]).closed)
assert.equal(trafficRules([denied({heading:'forward'})],[],[]).oneway,-1)

const street=(pts,options={})=>({pts,kind:'residential',w:6,...options})
const vertical=street([[0,100],[0,-100]])
const horizontal=street([[-100,0],[100,0]],{kind:'primary'})
const fly={fly:true,x:0,z:0,heading:0}
const clear={ready:()=>true,inside:()=>false,parked:()=>false,water:()=>false,height:()=>0,roadAt:()=>true}
const car=(turn,id)=>({turn,id,lane:turn.lane,s:turn.lane.length-2,speed:4,wait:0})
for(const side of [-1,1]){
  const {lanes}=buildNetwork([horizontal,vertical],()=>side)
  assert.equal(lanes.length,8)
  const lane=lanes.find(l=>l.from.z===100)
  assert.equal(lane.exits.length,3)
  assert.equal(Math.sign(sample(lane,30).x),side)
  const spawn=findStart({...clear,sideAt:()=>side,driveSegments:()=>[
    {road:vertical,ax:0,az:100,dx:0,dz:-200,len:200}]},0,30,0)
  assert.equal(spawn.x,sample(lane,30).x)

  const straight=l=>l.exits.find(t=>Math.abs(t.angle)<.01)
  const through=straight(lane)
  const opposing=straight(lanes.find(l=>l.from.z===-100))
  const major=straight(lanes.find(l=>l.from.x===-100))
  const across=lane.exits.find(t=>Math.sign(t.angle)===-side)
  assert.ok(!conflicting(through,opposing))
  assert.ok(conflicting(across,opposing))
  assert.ok(conflicting(through,major))
  // Give the car that should yield the lower ID to test priority before tie-breaking.
  for(const [a,b] of [[through,major],[across,opposing]]){
    const low=car(a,1),high=car(b,2)
    grantTurns([low,high],fly)
    assert.ok(low.yielding&&high.granted)
  }
  const pair=[car(through,1),car(opposing,2)]
  grantTurns(pair,fly)
  assert.ok(pair.every(c=>c.granted))
  const blocked=car(through,1)
  grantTurns([blocked,{lane:through.exit,s:2}],fly)
  assert.ok(blocked.yielding)
  grantTurns([blocked],{x:0,z:0,heading:0,drive:{speed:0}})
  assert.ok(blocked.yielding)
  grantTurns([blocked],{x:-15,z:0,heading:Math.PI/2,drive:{speed:10}})
  assert.ok(blocked.yielding)
  grantTurns([blocked],fly)
  assert.ok(blocked.granted)
  const late=car(major,3)
  grantTurns([late,blocked],fly)
  assert.ok(late.yielding)
}

const network=(...roads)=>buildNetwork(roads,()=>1).lanes
assert.equal(network({...horizontal,bridge:true},vertical).length,4)
assert.equal(network({...horizontal,closed:true}).length,0)
assert.equal(network({...horizontal,oneway:-1})[0].from.x,100)
// A surface break immediately before a T junction must not put the
// stop line inside the conflict zone or hide the junction from drivers.
const split=network(horizontal,street([[0,100],[0,1.25]],{id:'approach'}),
  street([[0,1.25],[0,0]],{id:'approach',w:6.5}))
const incoming=split.find(l=>l.from.z===100)
assert.ok(incoming.to.junction&&incoming.exits.length===2)
assert.ok(sample(incoming,incoming.length).z>5)
const links=[[0,0,'pin']]
const restricted=network({...vertical,...rules,links},{...horizontal,id:'side',links})
const approach=restricted.find(l=>l.from.z===100)
assert.equal(approach.exits.length,2)
assert.ok(approach.exits.every(t=>t.exit.to.x!==100))

// Mapped roundabouts are often several separate unlabelled ways.
// Test clockwise in Britain, counter-clockwise in France and exclude blocks.
function loop(side,segments){
  const pts=Array.from({length:segments},(_,i)=>{
    const a=-side*2*Math.PI*i/segments
    return [12*Math.cos(a),12*Math.sin(a)]
  })
  const roads=pts.map((p,i)=>street([p,pts[(i+1)%segments]],{oneway:1}))
  for(let i=0;i<segments;i+=segments/4)roads.push(street([pts[i].map(v=>v*5),pts[i]],{kind:'primary'}))
  return buildNetwork(roads,()=>side).lanes
}
for(const side of [-1,1]){
  const lanes=loop(side,16)
  const ring=lanes.filter(l=>l.roundabout)
  assert.equal(ring.length,16)
  assert.ok(ring.every(l=>l.speed<6))
  const entry=lanes.find(l=>!l.roundabout&&l.to.junction)
  const circulating=ring.find(l=>l.to===entry.to)
  const newcomer=car(entry.exits.find(t=>t.exit.roundabout),1)
  const previous=car(circulating.exits.find(t=>t.exit.roundabout),2)
  grantTurns([newcomer,previous],fly)
  assert.ok(newcomer.yielding&&previous.granted)
  assert.ok(!loop(side,4).some(l=>l.roundabout))
}
// Both directions of a divided road should use the outer through lane.
const divided={...vertical,w:7.5,kind:'primary',oneway:1}
for(const side of [-1,1])for(const oneway of [-1,1]){
  const [lane]=buildNetwork([{...divided,oneway}],()=>side).lanes
  assert.equal(sample(lane,50).x,side*oneway*1.875)
}
assert.equal(laneCount({...divided,w:4.5}),1)
assert.equal(laneCount({...divided,link:true}),1)
assert.equal(laneCount({...divided,roundabout:true}),1)
assert.equal(laneCount({...divided,lanes:1}),1)
assert.equal(laneCount({...divided,w:10.5,lanes:3}),3)

// Simulate a newly streamed road end, then a visible queue stuck at the
// edge of a loading area and a temporarily absent section of its route.
let roads=[{...divided,id:'artery',pts:[[0,410],[0,-480]]}]
const city={...clear,trafficRoads:()=>roads,sideAt:()=>-1,driveHeight:()=>8}
const trip=createTraffic(city)
trip.update(fly,.03,1)
const leader=trip.cars.find(c=>c.z< -130)
assert.ok(leader)
assert.ok(trip.occupied(leader.x,leader.z,leader.heading,8))
assert.ok(!trip.occupied(leader.x,leader.z,leader.heading,0))
const old=leader.lane,prior=leader.z
roads=[{...roads[0],pts:[[0,480],[0,-500]]}]
trip.update(fly,.6,2)
assert.ok(trip.cars.includes(leader)&&leader.lane!==old)
assert.ok(leader.z<prior&&leader.z>prior-3)
leader.visible=true
leader.wait=18
leader.speed=0
roads=[]
city.ready=()=>false
for(let i=0;i<90;i++)trip.update(fly,.033,3)
assert.ok(trip.cars.includes(leader))
leader.visible=false
for(let i=0;i<90;i++)trip.update(fly,.033,3)
assert.ok(!trip.cars.includes(leader))

const grid=[]
for(let n=-180;n<=180;n+=60){
  grid.push(street([[n,-250],[n,250]]),street([[-250,n],[250,n]]))
}
const fleet=createTraffic({...clear,trafficRoads:()=>grid,sideAt:()=>-1})
fleet.update(fly,1/30,1)
assert.equal(fleet.cars.length,capacity)
const first=fleet.cars[0]
assert.ok(fleet.occupied(first.x,first.z,first.heading))
const start=first.lane.id
let flags=0,signals=0,braking=0,yielded=0
for(let i=0;i<600;i++){
  fleet.update(fly,1/30,2)
  for(const c of fleet.cars){
    assert.ok(Number.isFinite(c.x+c.z+c.heading+c.speed)&&c.speed>=0)
    for(const d of fleet.cars){
      if(d.id>c.id&&Math.abs(c.x-d.x)<5&&Math.abs(c.z-d.z)<5)
        assert.ok(!hitsParked(c.x,c.z,c.heading,[d.box]),'cars overlap at frame '+i)
    }
    if(c.lane.id!==start&&c===first)flags++
    if(c.signal)signals++
    if(c.braking)braking++
    if(c.yielding)yielded++
  }
}
assert.ok(flags&&signals&&braking&&yielded)
assert.ok(fleet.cars.filter(c=>c.speed>.5).length>capacity*.6)
fleet.enabled=false
assert.equal(fleet.cars.length,0)
assert.ok(!fleet.occupied(first.x,first.z,first.heading))
fleet.enabled=true
fleet.update(fly,1/30,3)
assert.ok(fleet.cars.length>0)
console.log('Passed driving sides, road rules, junction priority, player avoidance and 20 seconds of moving traffic')

// Cruise at 100 mph through repeated road graph refreshes. The traffic
// window should stay populated without inserting cars just ahead of us.
{
  const road={kind:'motorway',w:7.5,oneway:1,name:'Highway'}
  const pts=x=>Array.from({length:351},(_,i)=>[x,1800-i*20])
  const roads=[{...road,id:'f',pts:pts(0)},{...road,id:'b',pts:pts(12).reverse()}]
  const city={trafficRoads:()=>roads,sideAt:()=>-1,ready:()=>true,inside:()=>false,parked:()=>false,water:()=>false,height:()=>0,driveHeight:()=>0}
  const fleet=createTraffic(city)
  const player={x:1.85,z:0,heading:0,drive:{road,speed:44.704,pose:{y:0}}}
  const seen=new Set()
  let min=Infinity,max=0,added=0,least=Infinity,peak=0
  for(let i=0;i<=1200;i++){
    fleet.update(player,1/30,1+Math.floor(i/90))
    let ahead=0
    for(const c of fleet.cars){
      const d=player.z-c.z
      c.visible=d>0
      if(d>0&&d<1050)ahead++
      if(!seen.has(c.id)){
        seen.add(c.id)
        if(i>0&&d>0){min=Math.min(min,d);max=Math.max(max,d);added++}
      }
    }
    least=Math.min(least,ahead)
    peak=Math.max(peak,fleet.cars.length)
    player.z-=player.drive.speed/30
  }
  assert.ok(added>20&&least>=4,'traffic should remain ahead throughout the trip')
  assert.ok(peak<=fleetLimit)
  assert.ok(min>=715&&max>1000,'replacements must appear near the horizon')
  console.log('100 mph drive: '+added+' new vehicles ahead, nearest '+Math.round(min)+' m')
}
