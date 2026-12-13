import {buildNetwork,sample} from './traffic-network.js'
import {clamp} from './geo.js'

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export function closest(line,p,lo=0,hi=Infinity){
  let best={d:Infinity}
  const {points,distances}=line
  for(let i=1;i<points.length;i++){
    if(distances[i]<lo)continue
    if(distances[i-1]>hi)break
    const a=points[i-1],b=points[i],x=b.x-a.x,z=b.z-a.z
    const t=clamp(((p.x-a.x)*x+(p.z-a.z)*z)/(x*x+z*z||1),0,1)
    const d=Math.hypot(a.x+t*x-p.x,a.z+t*z-p.z)
    if(d<best.d)best={d,s:distances[i-1]+t*(distances[i]-distances[i-1]),heading:Math.atan2(x,-z)}
  }
  return best
}
export function routeLine(list){
  const points=[],distances=[],steps=[]
  let length=0
  for(const point of list){
    if(points.length){
      const delta=distance(points.at(-1),point)
      if(delta<.03){
        if(point.instruction)steps.push({s:length,text:point.instruction})
        continue
      }
      length+=delta
    }
    if(point.instruction)steps.push({s:length,text:point.instruction})
    points.push({x:point.x,z:point.z})
    distances.push(length)
  }
  return points.length>1?{points,distances,length,steps}:null
}

// Route on the same directed lanes and curved junction paths used by traffic.
// Start and finish can both be partway along a lane.
export function localRoute(view,p,end){
  const gap=distance(p,end)
  if(gap>1800||!view.ready(end.x,end.z))return
  const {lanes}=buildNetwork(view.navigationRoads(),view.sideAt,(p.x+end.x)/2,(p.z+end.z)/2,600+gap/2)
  const starts=[],goals=new Map()
  let nearest=Infinity
  for(const lane of lanes){
    const from=closest(lane,p),to=closest(lane,end)
    if(from.d<22)starts.push({lane,s:from.s,cost:from.d*6+10*(1-Math.cos(from.heading-p.heading))})
    if(to.d<65){goals.set(lane,to);nearest=Math.min(nearest,to.d)}
  }
  if(!starts.length||!goals.size)return
  const best=new Map(),queue=[]
  let finish,score=Infinity
  function enter(record){
    const {lane,s,cost}=record
    const goal=goals.get(lane)
    if(goal&&goal.d<nearest+6&&goal.s>=s){
      const value=cost+goal.s-s+goal.d*4
      if(value<score){score=value;finish=record}
    }
    const exit=cost+lane.length-s
    if(exit>=score||exit>=(best.get(lane)??Infinity))return
    best.set(lane,exit)
    queue.push(record)
  }
  const min=Math.min(...starts.map(a=>a.cost))
  for(const from of starts)if(from.cost<=min+42)enter(from)
  for(const prev of queue){
    const cost=prev.cost+prev.lane.length-prev.s
    if(cost>best.get(prev.lane)||cost>=score)continue
    for(const turn of prev.lane.exits)enter({prev,turn,lane:turn.exit,s:0,cost:cost+turn.length})
  }
  if(!finish)return
  const chain=[],points=[]
  for(let step=finish;step;step=step.prev)chain.unshift(step)
  for(const step of chain){
    const {lane,s,turn}=step
    if(turn){
      const {angle}=turn,name=lane.first.road.name
      const onto=name?' onto '+name:''
      let instruction
      if(lane.roundabout&&!turn.lane.roundabout)instruction='Enter the roundabout'
      else if(!lane.roundabout&&turn.lane.roundabout)instruction='Exit the roundabout'+onto
      else if(!lane.roundabout&&Math.abs(angle)>.55)
        instruction=(angle>0?'Turn right':'Turn left')+onto
      else if(turn.node.junction&&turn.lane.exits.length>1)
        instruction=(Math.abs(angle)<.23?'Go straight':angle>0?'Keep right':'Keep left')+onto
      points.push({...turn.points[0],instruction},...turn.points.slice(1))
    }
    const stop=step===finish?goals.get(lane).s:lane.length
    points.push(sample(lane,s))
    lane.points.forEach((q,i)=>{if(lane.distances[i]>s&&lane.distances[i]<stop)points.push(q)})
    points.push(sample(lane,stop))
  }
  return routeLine(points)
}

export async function remoteRoute(frame,p,end,signal){
  const coords=[p,end].map(q=>frame.position(q.x,q.z).map(n=>n.toFixed(6)).join(',')).join(';')
  const host=import.meta.env?.VITE_ROUTER_URL||'https://router.project-osrm.org'
  const response=await fetch(host+'/route/v1/driving/'+coords+'?overview=full&geometries=geojson&steps=true',{
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),referrerPolicy:'no-referrer',credentials:'omit'})
  if(!response.ok)return
  const data=await response.json()
  const route=data.routes?.[0]
  if(!route||data.waypoints?.some(w=>w.distance>350))return
  const steps=route.legs?.flatMap(leg=>leg.steps||[])||[]
  const project=pair=>{
    const [x,z]=frame.project(...pair)
    return {x,z}
  }
  // Step boundaries preserve the correct occurrence of a junction on loops.
  const points=[]
  for(const step of steps){
    const coords=step.geometry?.coordinates
    if(!coords?.length)continue
    points.push({...project(coords[0]),instruction:describeStep(step)})
    for(let i=1;i<coords.length;i++)points.push(project(coords[i]))
  }
  const line=routeLine(points)||routeLine(route.geometry.coordinates.map(project))
  if(line)line.scale=route.distance/line.length
  return line
}

export function describeStep({maneuver={},name,ref}){
  const {type,modifier,exit}=maneuver
  const onto=name||ref?' onto '+(name||ref):''
  if(!type||type==='depart'||type==='arrive')return
  if(type==='roundabout'||type==='rotary')
    return exit?'At the roundabout take exit '+exit+onto:'Enter the roundabout'
  if(type.startsWith('exit '))return 'Exit the roundabout'+onto
  if(modifier==='uturn')return 'Make a U-turn'+onto
  const side=modifier?.endsWith('left')?'left':modifier?.endsWith('right')?'right':''
  const direction=side?' '+side:''
  if(type==='fork')return 'Keep'+(direction||' straight')+onto
  if(type==='off ramp')return 'Take the exit'+(side?' on the'+direction:'')+onto
  if(type==='on ramp')return 'Take the slip road'+onto
  if(type==='merge')return 'Merge'+direction+onto
  if(!side)return 'Continue straight'+onto
  if(modifier.startsWith('slight'))return 'Bear'+direction+onto
  return (modifier.startsWith('sharp')?'Turn sharp':'Turn')+direction+onto
}

export function miles(d){
  const mi=d/1609.344
  if(mi>0&&mi<.01)return '<0.01 mi'
  return mi.toFixed(mi<10?2:1)+' mi'
}

export function guidance(line,s,heading){
  if(Math.cos(sample(line,s).heading-heading)<-.55)return 'Turn around'
  const next=line.steps.find(step=>step.s>=s-3)
  if(!next)return 'Continue to your destination'
  const d=(next.s-s)*(line.scale||1)
  if(d<13)return next.text
  return 'In '+miles(d)+', '+next.text[0].toLowerCase()+next.text.slice(1)
}
