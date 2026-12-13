import {buildNetwork,sample} from './traffic-network.js'
import {clamp} from './geo.js'
import {hitsParked,openWater} from './driving.js'

export const capacity=48
export const fleetLimit=capacity+32
const reach=1050
const forward=(p,q)=>(q.x-p.x)*Math.sin(p.heading)-(q.z-p.z)*Math.cos(p.heading)
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const gapToEnd=c=>c.lane.length-c.s
const onTurn=c=>c.s>=c.lane.length&&c.turn
const sq=v=>v*v

// Use the actual swept paths rather than holding an entire crossroads.
// Straight traffic in opposite lanes, for example, can enter together.
export function conflicting(a,b){
  if(a.node!==b.node)return false
  if(a.exit===b.exit||a.lane===b.lane)return true
  for(const p of a.points)for(const q of b.points)if(sq(p.x-q.x)+sq(p.z-q.z)<5.3)return true
  return false
}

function at(car,s){
  if(s<=car.lane.length||!car.turn)return sample(car.lane,s)
  s-=car.lane.length
  if(s<car.turn.length)return sample(car.turn,s)
  return sample(car.turn.exit,s-car.turn.length)
}
function poseAt(car,s){
  const p=at(car,s),a=at(car,s-1.26),b=at(car,s+1.26)
  return {x:p.x,z:p.z,heading:Math.atan2(b.x-a.x,a.z-b.z)}
}
function place(car,p=poseAt(car,car.s)){
  car.x=p.x;car.z=p.z;car.heading=p.heading
  car.box=[car.x,car.z,-car.heading]
}
function obstacle(view,p){
  return !view.ready(p.x,p.z)||view.inside(p.x,p.z)||openWater(view,p.x,p.z,p.y)||view.parked(p.x,p.z,p.heading)
}
const separate=(a,b)=>Math.abs(a-b)>2.9
const playerY=p=>p.drive?.pose?.y??p.level
function occupiedByPlayer(p,player){
  if(player.fly||separate(p.y,playerY(player)))return false
  if(!player.drive)return dist(p,player)<2.65
  return hitsParked(p.x,p.z,p.heading,[[player.x,player.z,-player.heading]])
}
function exitClear(car,cars){
  return !cars.some(c=>c!==car&&c.lane===car.turn.exit&&c.s<7.6)
}
function playerCrossing(car,player){
  if(player.fly||separate(car.y,playerY(player)))return false
  const node=car.turn.node
  const v=player.drive?.speed||0
  const dx=node.x-player.x,dz=node.z-player.z
  if(Math.hypot(dx,dz)<6.3)return true
  if(Math.abs(v)<.5)return false
  const a=Math.sin(player.heading),b=Math.cos(player.heading)
  const eta=(dx*a-dz*b)/v
  return eta>0&&eta<2.3&&Math.abs(dx*b+dz*a)<4.8
}
function priority(c){
  // Through traffic and the circulating lane have priority. A turn across
  // opposing traffic waits. Age the queue to avoid starving a side road.
  const across=Math.sign(c.turn.angle)!==c.lane.side&&Math.abs(c.turn.angle)>.45
  const eta=Math.max(0,gapToEnd(c))/Math.max(3,c.speed)
  return (c.lane.roundabout?16:0)+c.lane.rank*2-(across?1.7:0)-Math.min(3,eta)+Math.max(0,c.wait-3)*2
}

// One reservation lasts until the back of the car clears the crossing.
// A faster vehicle behind a queue must never claim its leader's turn.
export function grantTurns(cars,player){
  const reserved=[],queue=[]
  for(const c of cars){
    c.yielding=false
    if(c.clearing)reserved.push(c.clearing)
    if(!c.turn?.node.junction)continue
    if(c.granted||onTurn(c)){reserved.push(c.turn);continue}
    const gap=gapToEnd(c)
    if(gap>Math.max(14,c.speed*2.7))continue
    if(cars.some(other=>other!==c&&other.lane===c.lane&&other.s>c.s)){
      c.yielding=true
      continue
    }
    queue.push(c)
  }
  queue.sort((a,b)=>priority(b)-priority(a)||a.id-b.id)
  for(const c of queue){
    if(!exitClear(c,cars)||playerCrossing(c,player)||reserved.some(t=>conflicting(t,c.turn))){
      c.yielding=true
      continue
    }
    reserved.push(c.turn)
    if(gapToEnd(c)<Math.max(3,c.speed*.75))c.granted=true
  }
}

function targetSpeed(c,cars,player){
  const gap=gapToEnd(c)
  let goal=c.lane.speed*c.pace
  // Begin braking before the stop line or corner, rather than changing
  // speed at the node. Use a safe headway for traffic on the same lane.
  const slow=(metres,limit=0,rate=3.6)=>{
    goal=Math.min(goal,Math.sqrt(limit*limit+2*rate*Math.max(0,metres)))
  }
  if(!c.turn||c.yielding)slow(gap-.6)
  else{
    const crossing=c.turn
    slow(gap,crossing.speed)
    if(crossing.node.junction&&!onTurn(c)){
      const giveWay=crossing.node.lanes.some(l=>l.roundabout&&!c.lane.roundabout||l.rank>c.lane.rank)
      if(giveWay)slow(gap-1.3,2.9)
    }
  }
  const follow=(d,speed)=>{
    const room=d-5.9
    slow(room,Math.max(0,speed))
    goal=Math.min(goal,Math.max(0,speed+(room-1.25*c.speed)*.72))
  }
  for(const other of cars){
    if(other===c)continue
    if(other.lane===c.lane&&other.s>c.s)follow(other.s-c.s,other.speed)
    else if(other.lane===c.turn?.exit)follow(gap+c.turn.length+other.s,other.speed)
  }
  if(!player.fly&&!separate(c.y,playerY(player))){
    const dx=player.x-c.x,dz=player.z-c.z
    const a=Math.sin(c.heading),b=Math.cos(c.heading)
    const along=dx*a-dz*b,lateral=Math.abs(dx*b+dz*a)
    if(along>0&&along<50&&lateral<(player.drive?2.05:1.58)){
      follow(along,(player.drive?.speed||0)*Math.cos(player.heading-c.heading))
    }
  }
  return goal
}

export function createTraffic(view){
  let graph,centre,revision,age=0,elapsed=0,sequence=0,seed=9623,spawnTime=0
  let candidates=[],cars=[],enabled=true
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  function choose(lane){
    if(lane.exits.length<2)return lane.exits[0]
    const weights=lane.exits.map(t=>(t.exit.exits.length?1:.12)*
      (Math.abs(t.angle)<.48?3.5:1)*(t.exit.rank>=lane.rank?1:.72))
    let roll=rand()*weights.reduce((n,w)=>n+w,0)
    return lane.exits.find((t,i)=>(roll-=weights[i])<=0)||lane.exits[0]
  }
  function level(c,p){
    return view.driveHeight?.(p.x,p.z,c.lane.first.road)
  }
  function retain(c,player){
    const d=dist(c,player)
    // Recycle stalled vehicles only when they are out of view. Keep even
    // a distant visible queue until the scene fog conceals it.
    if(d<120)return true
    const ahead=forward(player,c)
    const inSight=c.visible??(ahead>0)
    if(inSight)return d<1150
    if(player.drive&&ahead>d*.4)return d<reach+60
    return d<(player.drive&&ahead<0?320:530)&&c.wait<12
  }
  function rebind(c,next){
    let lane=next.tracks.get(c.lane.id)
    let turn=next.tracks.get(c.turn?.id)
    // A clipped road or newly arrived intersection can change the lane
    // endpoints. Match the position and travel direction, not just its ID.
    if(!lane||!onTurn(c)&&dist(c,sample(lane,c.s))>.65){
      if(onTurn(c))return
      let best=2.25,along
      lane=undefined
      for(const candidate of next.lanes){
        const r=candidate.first.road,old=c.lane.first.road
        if(old.id&&r.id!==old.id||!!r.bridge!==!!old.bridge)continue
        const {points,distances}=candidate
        for(let i=1;i<points.length;i++){
          const a=points[i-1],b=points[i],dx=b.x-a.x,dz=b.z-a.z
          const len=distances[i]-distances[i-1]
          if(len<.01||dx*Math.sin(c.heading)-dz*Math.cos(c.heading)<.78*len)continue
          const t=clamp(((c.x-a.x)*dx+(c.z-a.z)*dz)/(len*len),0,1)
          const error=Math.hypot(a.x+dx*t-c.x,a.z+dz*t-c.z)
          if(error>=best)continue
          best=error;lane=candidate;along=distances[i-1]+t*len
        }
      }
      if(!lane)return
      c.s=along
      c.granted=false
      turn=lane.exits.find(t=>t.exit.id===c.turn?.exit.id)
    }
    if(onTurn(c)&&!turn)return
    c.lane=lane
    c.turn=turn||choose(lane)
    c.clearing=next.tracks.get(c.clearing?.id)
  }
  function rebuild(player,rev){
    const {x,z}=player
    // Shift the simulation window up the road. Keep the original coverage
    // behind the car, without rebuilding a kilometre in every direction.
    const lead=player.drive?230:0,radius=670+lead
    const cx=x+Math.sin(player.heading)*lead,cz=z-Math.cos(player.heading)*lead
    const next=buildNetwork(view.trafficRoads(cx,cz,radius),view.sideAt,cx,cz,radius)
    cars=cars.filter(c=>retain(c,player))
    for(const c of cars)rebind(c,next)
    const first=!graph||dist(centre,player)>360
    graph=next;centre={x,z,driving:!!player.drive,heading:player.heading};revision=rev;age=0
    candidates=[]
    for(const lane of graph.lanes){
      if(lane.length<19||!lane.exits.length&&lane.length<100)continue
      const n=Math.max(1,Math.floor(lane.length/68))
      for(let j=0;j<n;j++){
        const s=6+(j+.2+.6*rand())*(lane.length-12)/n
        if(!lane.exits.length&&lane.length-s<75)continue
        const p=sample(lane,s),distance=dist(p,player)
        if(distance<15||distance>(player.drive?reach:465))continue
        const ahead=forward(player,p),far=distance>465
        if(far&&ahead<distance*.40)continue
        const across=Math.sqrt(Math.max(0,distance*distance-ahead*ahead))
        const sameRoad=player.drive?.road?.name&&lane.first.road.name===player.drive.road.name
        const score=far?across+Math.abs(distance-820)*.2+rand()*70-lane.rank*25-(sameRoad?160:0):
          distance*(.73+.59*rand())+(ahead<0?28:0)-lane.rank*8
        candidates.push({lane,s,p,score,far})
      }
    }
    candidates.sort((a,b)=>a.score-b.score)
    spawn(player,first)
  }
  function spawn(player,first=false){
    // Reserve the extra slots for distant lanes, even in dense cities.
    let nearby=0
    for(const c of cars)if(dist(c,player)<=465)nearby++
    const local=candidates.filter(c=>!c.far).length
    const target=Math.min(capacity,Math.max(8,Math.ceil(local*.47)))
    let close=Math.min(first?capacity:5,target-nearby)
    let far=player.drive?Math.min(first?32:12,32-(cars.length-nearby)):0
    for(const {lane,s,p} of candidates){
      if(cars.length>=fleetLimit||close<=0&&far<=0)break
      const d=dist(p,player),ahead=forward(player,p)
      const distant=d>465
      if(distant?(far<=0||d>reach||ahead<d*.40):close<=0)continue
      // Replenish the forward view out in the haze, never next to the
      // player. Side roads and the area behind can fill in closer.
      if(!first&&d<(player.drive?(ahead>d*.40?720:ahead>0?330:165):150))continue
      if(cars.some(c=>dist(c,p)<(c.lane===lane?32:13)))continue
      if(obstacle(view,p)||obstacle(view,sample(lane,s+4)))continue
      const c={id:++sequence,born:first?elapsed-2:elapsed,lane,s,turn:choose(lane),pace:.82+.17*rand(),speed:0,wait:0,
        style:Math.floor(rand()*12),phase:rand(),granted:false,braking:false}
      place(c)
      c.y=level(c,c)
      c.speed=Math.min(8,lane.speed*c.pace*.85,Math.sqrt(gapToEnd(c)*4))
      cars.push(c)
      if(distant)far--
      else close--
    }
  }
  function advance(c,dt,player){
    const change=clamp(c.goal-c.speed,-5.7*dt,2.2*dt)
    c.braking=change<-.55*dt||c.speed<.4
    c.speed=Math.max(0,c.speed+change)
    let step=c.speed*dt
    if(c.yielding||!c.turn)step=Math.min(step,Math.max(0,gapToEnd(c)-.48))
    const proposed=poseAt(c,c.s+step)
    proposed.y=level(c,proposed)
    if(step&&(obstacle(view,proposed)||occupiedByPlayer(proposed,player)||
      cars.some(other=>other!==c&&!separate(other.y,proposed.y)&&Math.abs(other.x-proposed.x)<5&&Math.abs(other.z-proposed.z)<5&&
        hitsParked(proposed.x,proposed.z,proposed.heading,[other.box])))){
      step=0
    }
    if(step<.0001){c.speed=0;c.braking=true;c.wait+=dt}
    else c.wait=0
    c.s+=step
    if(c.clearing&&c.s>3.5)c.clearing=null
    if(c.turn&&c.s>=c.lane.length+c.turn.length){
      c.s-=c.lane.length+c.turn.length
      if(c.turn.node.junction)c.clearing=c.turn
      c.lane=c.turn.exit
      c.turn=choose(c.lane)
      c.granted=false
    }
    if(step){place(c,proposed);c.y=proposed.y}
    c.signal=0
    if(c.turn?.node.junction&&gapToEnd(c)<Math.max(16,c.speed*2.6)){
      if(c.lane.roundabout)c.signal=c.turn.exit.roundabout?0:c.lane.side
      else if(Math.abs(c.turn.angle)>.47)c.signal=Math.sign(c.turn.angle)
    }
  }
  function update(player,dt,rev){
    if(!enabled)return false
    const previousCount=cars.length
    age+=dt;elapsed+=dt;spawnTime+=dt
    if(!centre||dist(centre,player)>140||centre.driving!==!!player.drive||
      age>.55&&(rev!==revision||player.drive&&Math.cos(player.heading-centre.heading)<.65))rebuild(player,rev)
    if(spawnTime>(player.drive?1:2)){
      spawnTime=0
      cars=cars.filter(c=>retain(c,player))
      spawn(player)
    }
    for(let t=Math.min(dt,.12);t>0;t-=1/30){
      const h=Math.min(t,1/30)
      grantTurns(cars,player)
      for(const c of cars)c.goal=targetSpeed(c,cars,player)
      for(const c of cars)advance(c,h,player)
    }
    return cars.length>0||previousCount>0
  }
  return {update,get cars(){return cars},get time(){return elapsed},
    get enabled(){return enabled},
    set enabled(on){enabled=on;if(!on){cars=[];candidates=[];graph=centre=null}},
    occupied:(x,z,h,y)=>cars.some(c=>!separate(c.y,y)&&Math.abs(c.x-x)<5&&Math.abs(c.z-z)<5&&hitsParked(x,z,h,[c.box]))}
}
