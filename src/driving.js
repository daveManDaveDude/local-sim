import {vehicleFor,maxSpeed} from './vehicles.js'
import {laneOffset} from './road-rules.js'
import {clamp,project} from './geo.js'

// Distances are metres, time is seconds, heading is clockwise from north.
const streets=new Set(['motorway','trunk','primary','secondary','tertiary','residential','living_street','service','track'])
export const drivable=r=>!r.label&&streets.has(r.kind)&&r.w>=2.45
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const approach=(v,target,step)=>v+clamp(target-v,-step,step)
const ease=(v,target,k,dt)=>v+(target-v)*(1-Math.exp(-k*dt))
const sin=Math.sin,cos=Math.cos
const axle=1.32,halfTrack=.79

// Exact horizontal separation of two oriented rectangles, including the
// leading and trailing corners on turns. Cheap circle rejection first.
export function hitsParked(x,z,heading,parked){
  // Same envelope from either direction so two turning vehicles agree
  // about clearance regardless of which one moved first this tick.
  const a=sin(heading),b=cos(heading),width=.92,length=2.1
  for(const [px,pz,yaw] of parked){
    const dx=x-px,dz=z-pz
    if(dx*dx+dz*dz>23)continue
    const u=Math.abs(cos(heading+yaw)),v=Math.abs(sin(heading+yaw))
    const across=width*(1+u)+length*v,along=length*(1+u)+width*v
    if(Math.abs(dx*b+dz*a)>across||Math.abs(dx*a-dz*b)>along)continue
    if(Math.abs(dx*cos(yaw)-dz*sin(yaw))>across||Math.abs(dx*sin(yaw)+dz*cos(yaw))>along)continue
    return true
  }
  return false
}

function surfaceY(view,x,z,ref){
  return view.driveHeight?view.driveHeight(x,z,ref):view.height(x,z)
}
// The land-cover and road layers come from independent maps. A water
// polygon can extend over the road surface at fords, culverts and quays.
export function openWater(view,x,z,level){
  if(!view.water(x,z))return false
  const road=view.roadAt(x,z,level)
  return !road||!drivable(road)
}
export function obstruction(view,x,z,heading,ref){
  const a=sin(heading),b=cos(heading)
  const level=surfaceY(view,x,z,ref)
  if(typeof ref==='number'&&Math.abs(level-ref)>.94)return 'slope'
  for(const f of [1.98,0,-1.98]){
    for(const side of [-.86,.86,0]){
      const u=x+f*a+side*b,v=z-f*b+side*a
      if(!view.ready(u,v))return 'edge'
      if(view.inside(u,v))return 'building'
      if(Math.abs(surfaceY(view,u,v,level)-level)>.32+.65*Math.hypot(f,side))return 'slope'
    }
    if(openWater(view,x+f*a,z-f*b,level))return 'water'
  }
  if(view.traffic?.occupied(x,z,heading,level))return 'traffic'
  return view.parked(x,z,heading)?'parked':''
}

// Rank physical road segments independently of the map's label layer.
// Test both directions at junctions and prefer a clear run out of the spawn.
export function findStart(view,x,z,heading,name=''){
  const candidates=[]
  const norm=s=>s.toLowerCase().replace(/['’]/g,'')
  const wanted=norm(name)
  for(const s of view.driveSegments(x,z,260)){
    if(!drivable(s.road)||s.road.closed||s.road.driveway)continue
    const p=project(s,x,z)
    if(p.d>260||!view.ready(p.x,p.z))continue
    const rank=p.d+(s.road.kind==='service'?16:s.road.kind==='track'?35:0)
      +(s.road.w<4?6:0)-(wanted&&norm(s.road.name||'')===wanted?65:0)
    candidates.push({...p,rank})
  }
  candidates.sort((a,b)=>a.rank-b.rank)
  let best,score=Infinity
  for(const p of candidates.slice(0,36)){
    if(p.rank>score+9)break
    const {s}=p
    const along=((p.x-s.ax)*s.dx+(p.z-s.az)*s.dz)/s.len
    for(const offset of [0,5,-5,11,-11,18,-18]){
      const t=along+offset
      if(offset&&(t<0||t>s.len))continue
      const centreX=p.x+offset*s.dx/s.len,centreZ=p.z+offset*s.dz/s.len
      const cost=p.rank+Math.abs(offset)*.88
      if(cost>score+9)continue
      const side=view.sideAt?.(centreX,centreZ)??0
      const lane=laneOffset(s.road,side)
      for(const dir of [1,-1]){
        if(s.road.oneway&&s.road.oneway!==dir)continue
        const h=dir===1?p.heading:p.heading+Math.PI
        const u=centreX+cos(h)*lane,v=centreZ+sin(h)*lane
        if(obstruction(view,u,v,h,s.road))continue
        let value=cost+(1-cos(h-heading))*2.4
        for(const dist of [4,9,16,26]){
          const px=u+sin(h)*dist,pz=v-cos(h)*dist
          if(obstruction(view,px,pz,h,s.road)){value+=dist<=4?35:dist<=9?18:5;break}
          if(!view.roadAt(px,pz)){value+=dist<=9?10:2;break}
          value-=2
        }
        if(value<score){score=value;best={x:u,z:v,heading:h,level:surfaceY(view,u,v,s.road)}}
      }
    }
  }
  return best
}

// Use four tyre contact points so a crossfall banks the body and a crest
// doesn't swing the camera down as soon as the front axle clears it.
export function contact(view,x,z,heading,ref){
  const a=sin(heading),b=cos(heading)
  const level=(side,f)=>surfaceY(view,x+side*b+f*a,z+side*a-f*b,ref)
  const fl=level(-halfTrack,axle),fr=level(halfTrack,axle)
  const rl=level(-halfTrack,-axle),rr=level(halfTrack,-axle)
  return {y:(fl+fr+rl+rr)/4,pitch:Math.atan((fl+fr-rl-rr)/(4*axle)),
    roll:Math.atan((fr+rr-fl-rl)/(4*halfTrack))}
}

export function mount(view,player,at){
  const pose=contact(view,at.x,at.z,at.heading,at.level)
  Object.assign(player,at,{fly:false,alt:1.25,pitch:0,drive:{
    speed:0,steer:0,spin:0,braking:false,reverseDelay:0,pose,
    road:view.roadAt(at.x,at.z,pose.y),tilt:0,lean:0,blocked:'',
    yaw:at.heading,orbit:0,lift:0,zoom:1,grade:pose.pitch,lookTime:0
  }})
}

export function stepCar(view,p,control,dt){
  const car=p.drive
  const {brake,throttle,turn,looking}=control
  const spec=vehicleFor(p),max=maxSpeed(spec)
  const before=car.speed
  car.blocked=''
  car.braking=brake||throttle<0&&before>=0
  const surface=car.road
  const loose=!surface||surface.kind==='track'||surface.surface==='unpaved'
  // Substeps keep thin obstacles solid even when loading a new tile stalls a frame.
  let left=dt
  while(left>1e-6){
    const h=Math.min(left,1/90)
    left-=h
    let v=car.speed
    const limit=loose?spec.loose*.44704:max
    const drag=.8+v*v*.003+(loose?1.45:0)
    const opposite=throttle*v<0
    if(brake||opposite){
      v=approach(v,0,h*(brake?spec.brakes:9.8))
      if(opposite&&throttle<0)car.reverseDelay=.24
    }else if(throttle&&!(throttle<0&&car.reverseDelay>0)){
      const power=throttle>0?spec.power:4.5
      const slope=sin(car.pose.pitch)*5
      v+=(power*throttle-slope*Math.abs(throttle))*h
    }
    if(throttle>=0)car.reverseDelay=0
    else car.reverseDelay=Math.max(0,car.reverseDelay-h)
    const slowing=loose&&car.speed>limit
    v=approach(v,0,h*(drag+(slowing?9:0)))
    v=clamp(v,-8,slowing?max:limit)
    const steerLimit=.57*spec.steering/(1+.019*v*v)
    car.steer=approach(car.steer,clamp(turn,-1,1)*steerLimit,h*(turn?1.65:2.5))
    const d=v*h,delta=Math.tan(car.steer)*d/(axle*2)
    if(d){
      const mid=p.heading+delta/2
      const x=p.x+sin(mid)*d+cos(mid)*axle*delta
      const z=p.z-cos(mid)*d+sin(mid)*axle*delta
      const hit=obstruction(view,x,z,p.heading+delta,car.pose.y)
      if(hit){
        car.blocked=hit
        car.speed=0
        car.braking=true
        break
      }
      p.x=x;p.z=z;p.heading+=delta
      car.spin=(car.spin-d/.345)%(2*Math.PI)
    }
    car.speed=v
  }
  car.road=view.roadAt(p.x,p.z,car.pose.y)
  car.pose=contact(view,p.x,p.z,p.heading,car.pose.y)
  const acceleration=(car.speed-before)/Math.max(.01,dt)
  car.tilt=ease(car.tilt,clamp(acceleration*.004,-.04,.022),9,dt)
  car.lean=ease(car.lean,clamp(car.steer*car.speed**2*.0023,-.052,.052),8,dt)
  car.grade=ease(car.grade,car.pose.pitch,6,dt)
  car.yaw+=wrap(p.heading-car.yaw)*(1-Math.exp(-8*dt))
  car.lookTime=Math.max(0,car.lookTime-dt)
  if(!looking&&!car.lookTime&&Math.abs(car.speed)>.2){
    car.orbit=ease(car.orbit,0,3.5,dt)
    car.lift=ease(car.lift,0,3.5,dt)
  }
}

export function chase(view,p,aspect){
  const d=p.drive
  const heading=d.yaw+d.orbit,a=sin(heading),b=cos(heading)
  const distance=(8.1+Math.abs(d.speed)*.058)*d.zoom*clamp(.72/aspect,1,1.35)
  let span=distance
  const targetY=d.pose.y+1
  const grade=d.grade*cos(d.orbit)
  let y=targetY+span*(.373+d.lift-Math.tan(grade))
  // Sweep from the roof out to the desired camera. Pull in before a wall,
  // raise over a crest, and look down when the car is backed up to a wall.
  for(let t=.45;t<=distance+.44;t+=.45){
    const step=Math.min(distance,t),x=p.x-a*step,z=p.z+b*step
    if(!view.ready(x,z)||view.inside(x,z)){
      span=Math.max(.1,step-.54)
      y=Math.max(d.pose.y+3.6,targetY+span*.45)
      break
    }
    const clearance=surfaceY(view,x,z,d.pose.y)+.54
    y=Math.max(y,targetY+(clearance-targetY)*distance/step)
  }
  const pitch=Math.atan2(targetY-y,span)+.1*clamp((span-5)/3,0,1)
  return {x:p.x-a*span,z:p.z+b*span,y,heading,pitch}
}
