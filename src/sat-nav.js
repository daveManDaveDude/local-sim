import * as T from 'three'
import {localRoute,remoteRoute,closest,miles,guidance} from './navigation.js'
import {laneOffset} from './road-rules.js'
import {sample} from './traffic-network.js'

const el=id=>document.getElementById(id)
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)

// Sample across the chevron and along its arms so the paint hugs hills.
function markers(){
  const geo=new T.BufferGeometry(),vertices=new T.BufferAttribute(new Float32Array(32*12*3),3)
  geo.setAttribute('position',vertices)
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({color:0x43f5ff,side:T.DoubleSide,
    transparent:true,opacity:.92,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3}))
  mesh.frustumCulled=false
  mesh.visible=false
  function draw(view,line,progress,p){
    if(mesh.parent!==view.group)view.group.add(mesh)
    let n=0,level=p.drive.pose.y
    function arrow(d){
      const centre=sample(line,d)
      if(!view.ready(centre.x,centre.z))return
      const a=Math.sin(centre.heading),b=Math.cos(centre.heading)
      // OSRM returns road centrelines. Place its chevrons in the same
      // through lane as traffic when the simulator has a matching road.
      if(line.scale){
        const road=view.roadAt(centre.x,centre.z,level)
        if(road){
          const offset=laneOffset(road,view.sideAt(centre.x,centre.z))
          const x=centre.x+b*offset,z=centre.z+a*offset
          if(view.roadAt(x,z,level)===road){centre.x=x;centre.z=z}
        }
      }
      level=view.driveHeight(centre.x,centre.z,level)
      function vertex(side,f){
        const x=centre.x+side*b+f*a,z=centre.z+side*a-f*b
        vertices.setXYZ(n++,x,view.driveHeight(x,z,level)+.105,z)
      }
      for(const side of [-.95,.95]){
        vertex(0,1.25);vertex(side,-.38);vertex(side,-1.3)
        vertex(0,1.25);vertex(side,-1.3);vertex(0,.33)
      }
    }
    for(let d=Math.ceil((progress+4)/8)*8;d<Math.min(progress+170,line.length-3);d+=8)arrow(d)
    if(line.length-progress<170)arrow(line.length-1)
    geo.setDrawRange(0,n)
    vertices.needsUpdate=true
    mesh.visible=n>0
  }
  return {draw,hide(){mesh.visible=false;mesh.removeFromParent()}}
}

export function satNav(invalidate){
  const paint=markers()
  let active,lastRoute=0
  function status(title,detail,instruction=''){
    el('nav-instruction').textContent=instruction
    el('nav-instruction').hidden=!instruction
    el('nav-title').textContent=title
    el('nav-detail').textContent=detail
    el('nav-detail').hidden=!detail
    el('nav-stop').hidden=!active
    invalidate()
  }
  function stop(){
    active?.request?.abort()
    if(active)active.view.route=null
    active=null
    paint.hide()
    status('Sat nav','')
  }
  function arrive(){
    active.view.route=null
    active.arrived=true
    paint.hide()
    status('Arrived',active.name)
  }
  async function plan(nav,p){
    const {view,end,name}=nav
    paint.hide()
    view.route=null
    nav.request=new AbortController()
    status(nav.line?'Rerouting…':'Finding route…',name)
    lastRoute=performance.now()
    const origin={x:p.x,z:p.z,heading:p.heading}
    let line
    try{
      line=localRoute(view,origin,end)||await remoteRoute(view.frame,origin,end,nav.request.signal)
    }catch{ /* The driver can retry without losing their selected destination. */ }
    if(active!==nav)return
    nav.request=null
    if(!line||gap(origin,line.points[0])>55){
      nav.failed=true
      status('No route · Retry','Choose another point or check connection')
      return
    }
    nav.line=view.route=line
    nav.progress=line.progress=0
    nav.offSince=null
    nav.furthest=0
    nav.joining=gap(origin,line.points[0])>12
    nav.next=0
    invalidate()
  }
  function start(view,p,end,name){
    stop()
    active={view,end,name}
    if(gap(p,end)<12)return arrive()
    plan(active,p)
  }
  function update(p,t){
    const nav=active
    if(!nav||nav.request||nav.failed||nav.arrived)return
    if(!p.drive){paint.hide();return}
    if(t<nav.next)return
    nav.next=t+100
    const {line,progress,view}=nav
    let at=closest(line,p,progress-55,progress+115)
    if(at.d>24)at=closest(line,p)
    if(at.d<=10||at.s>5)nav.joining=false
    const joining=nav.joining&&at.d<=55
    const alignment=Math.cos(at.heading-p.heading)
    const forward=p.drive.speed>1
    // A missed turn can leave the driver on a parallel road inside the
    // old distance threshold. Confirm the mismatch across several frames.
    const wrongWay=forward&&alignment<-.45&&at.s<nav.furthest-6
    const missed=forward&&alignment<.45&&at.d>5
    if(!joining&&(at.d>11||wrongWay||missed)){
      nav.offSince??=t
      if(t-nav.offSince>=450){
        paint.hide()
        if(t-lastRoute>2200)plan(nav,p)
        else status('Off route',nav.name,'Recalculating route…')
      }
      return
    }
    nav.offSince=null
    nav.furthest=Math.max(nav.furthest,at.s)
    nav.progress=line.progress=at.s
    const left=(line.length-at.s)*(line.scale||1)
    if(left<12&&gap(p,line.points.at(-1))<14)return arrive()
    paint.draw(view,line,at.s,p)
    status(miles(left)+' left',nav.name,joining?'Join the route':guidance(line,at.s,p.heading))
  }
  return {start,update,stop,retry(p){
    if(!active?.failed)return false
    start(active.view,p,active.end,active.name)
    return true
  }}
}
