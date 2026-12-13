import assert from 'node:assert/strict'
import {Group} from 'three'
import {satNav} from '../src/sat-nav.js'
import {localRoute,closest,guidance,miles,remoteRoute,routeLine,describeStep} from '../src/navigation.js'

const north={kind:'primary',w:7.5,pts:[[0,200],[0,0]],oneway:1}
const east={...north,name:'Market Street',pts:[[0,0],[250,0]]}
const p={x:-1.875,z:150,heading:0}
const goal={x:120,z:-1.875}
const view={navigationRoads:()=>[north,east],sideAt:()=>-1,ready:()=>true}
const line=localRoute(view,p,goal)
assert.ok(line.length>260&&line.length<280)
assert.ok(closest(line,{x:-1.875,z:80}).d<.01)
assert.equal(Math.round(closest(line,{x:-1.875,z:80}).s),70)
assert.match(guidance(line,90,0),/turn right onto Market Street/i)
assert.equal(guidance(line,0,Math.PI),'Turn around')
assert.equal(localRoute(view,{...goal,heading:0},p),undefined)
assert.equal(localRoute({...view,ready:()=>false},p,goal),undefined)
assert.equal(localRoute(view,p,{x:2500,z:0}),undefined)
assert.equal(miles(1609.344),'1.00 mi')
assert.equal(miles(480),'0.30 mi')
assert.equal(miles(13),'<0.01 mi')
assert.equal(describeStep({maneuver:{type:'roundabout',exit:3},name:'Main Road'}),'At the roundabout take exit 3 onto Main Road')
const loop=routeLine([{x:0,z:0},{x:0,z:400},{x:0,z:0}])
assert.equal(closest(loop,p,410,800).s,650)
const original=globalThis.fetch
try{
  globalThis.fetch=async url=>{
    assert.match(url,/steps=true/)
    return Response.json({routes:[{distance:150,legs:[{steps:[
      {maneuver:{type:'depart'},geometry:{coordinates:[[0,0],[0,50]]}},
      {maneuver:{type:'turn',modifier:'left'},name:'West Road',geometry:{coordinates:[[0,50],[50,50]]}}
    ]}]}]})
  }
  const frame={position:(x,z)=>[x,z],project:(x,z)=>[x,z]}
  const remote=await remoteRoute(frame,p,goal,new AbortController().signal)
  assert.equal(remote.scale,1.5)
  assert.equal(guidance(remote,0,Math.PI),'In 0.05 mi, turn left onto West Road')
}finally{globalThis.fetch=original}
// Drive past a right turn, then reach the original destination via the next street.
const ui={}
globalThis.document={getElementById:id=>ui[id]??={}}
const nav=satNav(()=>{})
const detour=[
  {...north,pts:[[0,0],[0,-100]]},
  {...east,name:'North Road',pts:[[0,-100],[80,-100]]},
  {...north,pts:[[80,-100],[80,0]]}
]
const city={...view,navigationRoads:()=>[north,east,...detour],driveHeight:()=>0,group:new Group()}
const driver={...p,drive:{pose:{y:0},speed:10}}
nav.start(city,driver,goal,'Test')
const t=performance.now()+3000
nav.update(driver,t)
const first=city.route
assert.ok(first)
assert.match(ui['nav-instruction'].textContent,/Market Street/)
driver.z=-14
nav.update(driver,t+200)
assert.equal(city.route,first)
driver.z=-21
nav.update(driver,t+800)
assert.ok(city.route&&city.route!==first)
nav.update(driver,t+950)
assert.match(ui['nav-instruction'].textContent,/North Road/)
Object.assign(driver,goal)
nav.update(driver,t+1200)
assert.equal(ui['nav-title'].textContent,'Arrived')
nav.stop()
assert.equal(city.group.children.length,0)
delete globalThis.document
console.log('Passed sat nav lane routing, one-way limits, progress, turns and distance checks')
