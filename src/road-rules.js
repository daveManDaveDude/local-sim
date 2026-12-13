import {driveSide} from '@rapideditor/country-coder'

// Positive offsets point to the right of the direction of travel.
// The boundary data is bundled and never receives network requests.
export function sideAt(frame,x,z){
  return driveSide(frame.position(x,z))==='left'?-1:1
}
// One centreline can represent an entire one-way carriageway. When lane
// counts are missing, infer through lanes only on wide arterial roads.
export function laneCount(road){
  if(road.lanes>0)return clampLanes(road.lanes,road.w)
  if(!road.oneway)return road.w>=4.45?2:1
  if(road.link||road.roundabout||road.w<5.65)return 1
  if(!['motorway','trunk','primary','secondary','tertiary'].includes(road.kind))return 1
  return clampLanes(Math.round(road.w/3.6),road.w)
}
function clampLanes(n,w){
  return Math.max(1,Math.min(6,Math.floor(w/2.6),Math.round(n)))
}
export function laneOffset(road,side){
  const n=laneCount(road)
  if(n===1)return 0
  return side*road.w*(n-1)/(2*n)
}

const directions=['forward','backward']
const motor=new Set(['vehicle','motor_vehicle','car'])
function applies(when={},heading){
  when=when||{}
  return (!when.heading||when.heading===heading)&&!when.during&&!when.vehicle&&!when.using&&
    !when.recognized&&(!when.mode||when.mode.some(mode=>motor.has(mode)))
}
function speed(rule){
  const s=rule?.max_speed
  if(!(s?.value>0))return
  return s.value*(s.unit==='mph'?.44704:1/3.6)
}

// Apply unconditional rules for ordinary passenger cars only. A restriction
// for trucks, a particular time of day or a vehicle dimension isn't universal.
export function trafficRules(access,speeds,turns){
  const allowed=directions.map(dir=>{
    let open=true
    for(const r of access)if(applies(r.when,dir)){
      if(r.access_type==='denied'||r.access_type==='private')open=false
      if(r.access_type==='allowed')open=true
    }
    return open
  })
  const [forward,backward]=allowed
  const limits=directions.map(dir=>speed(speeds.find(r=>applies(r.when,dir)&&speed(r))))
  const banned=[]
  for(const t of turns){
    if(t.sequence?.length!==1)continue
    for(const dir of directions)if(applies(t.when,dir)){
      const {segment_id,connector_id}=t.sequence[0]
      banned.push({dir,segment_id,connector_id,exit:t.final_heading})
    }
  }
  return {closed:!forward&&!backward,oneway:forward===backward?0:forward?1:-1,limits,banned}
}

export function turnAllowed(incoming,outgoing,node){
  return !incoming.road.banned?.some(t=>t.dir===incoming.dir&&
    t.segment_id===outgoing.road.id&&(!t.connector_id||node.ids.has(t.connector_id))&&
    (!t.exit||t.exit===outgoing.dir))
}
