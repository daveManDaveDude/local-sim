import '@fontsource-variable/manrope'
import '@fontsource-variable/inter'
import './style.css'
import {createIcons,Car,Search,Footprints,Navigation,CircleHelp,Maximize,MapPin,ChevronUp,ChevronDown,ChevronRight,ChevronLeft,Expand,LocateFixed,Mouse,X,Camera,Earth,ArrowUpRight} from 'lucide'
import {clamp,rad} from './geo.js'
import {vehicles,vehicleFor,maxSpeed} from './vehicles.js'
import {findStart,mount,stepCar} from './driving.js'
import {satNav} from './sat-nav.js'
import {createWorld} from './scene.js'
import {compass,createMap} from './maps.js'
import {viewpoint} from './model-fit.js'
import {eyeView} from './landmarks.js'
import {createStream} from './stream.js'
import {resolveLocation} from '../tools/postcodes.mjs'
import {isNameSearch,searchPlaces,canSuggest,suggestions} from './location-search.js'
import {directLandmark,landmarkCamera,matchedModel} from './landmark-search.js'

const el=id=>document.getElementById(id)
createIcons({icons:{Car,Search,Footprints,Navigation,CircleHelp,Maximize,MapPin,ChevronRight,ChevronLeft,ChevronUp,ChevronDown,Expand,LocateFixed,Mouse,X,Camera,Earth,ArrowUpRight}})
const canvas=el('view')
const base={drive:null,x:0,z:0,heading:115*rad,pitch:-.51,fly:true,alt:86}
const player={...base}
try{player.vehicle=localStorage.getItem('explorer-car')}catch{}
const keys=new Set()
let toastTimer
function toast(message){
  el('toast').textContent=message
  el('toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>el('toast').classList.remove('show'),2100)
}
async function start(){
  const map=createMap()
  const world=await createWorld(canvas)
  const destinations=el('destinations'),input=el('postcode-input'),status=el('postcode-status')
  const atlas=el('atlas'),gallery=el('gallery')
  const modal=()=>document.querySelector('dialog[open]')
  const touch={x:0,y:0}
  function release(){keys.clear();touch.x=touch.y=0;el('stick').firstElementChild.style.transform=''}
  function open(dialog){release();modal()?.close();dialog.showModal()}
  function bind(id,fn){el(id).onclick=fn}
  for(const dialog of document.querySelectorAll('dialog')){
    dialog.querySelector('.close').onclick=()=>dialog.close()
    dialog.onclick=e=>{if(e.target===dialog&& !within(e,dialog))dialog.close()}
    dialog.querySelectorAll('a').forEach(a=>{a.target='_blank';a.rel='noopener noreferrer'})
  }
  let dirty=true
  const invalidate=()=>{dirty=true}
  const nav=satNav(invalidate)
  let navigating=false,picking=false
  bind('nav-start',()=>{if(!nav.retry(player))choose(true)})
  bind('nav-stop',nav.stop)
  bind('nav-pick',()=>openMap(false,true))
  window.addEventListener('resize',invalidate)
  document.fonts.ready.then(invalidate)
  let view,miniNames,focus,streetNames,pending,request=0
  function makeView(info){
    const next=createStream(info,world.textures,()=>{
      if(view!==next)return
      if(next.home.awaitingModel)refineView(next)
      world.refresh()
      updateTiles()
    })
    return next
  }
  function refineView(next){
    const model=matchedModel(next)
    if(!model)return
    const camera=landmarkCamera(next,world.camera.aspect,model)
    if(!camera)return
    const home=next.home
    // Update the return viewpoint, but never move someone who has already
    // walked, turned or flown away while the mesh was downloading.
    if(Object.keys(home.camera).every(k=>player[k]===home.camera[k]))Object.assign(player,camera)
    home.camera=camera
    home.awaitingModel=false
  }
  async function frameDestination(next){
    const aspect=world.camera.aspect
    let model=matchedModel(next)
    const preview=landmarkCamera(next,aspect,model,true)
    await next.prepareCamera(preview.x,preview.z)
    if(next!==pending)return
    model=matchedModel(next)
    next.home.camera=landmarkCamera(next,aspect,model)
    next.home.awaitingModel=!model&&!!next.home.camera
  }
  function updateTiles(){
    const {loading,missing,tiles,detailed,degraded}=view.status()
    const state=el('tile-state')
    state.dataset.tiles=tiles
    state.dataset.detailed=detailed
    state.hidden=!(loading||missing||degraded)
    state.classList.toggle('warning',!!missing||degraded)
    state.disabled=!missing&&!degraded
    state.textContent=missing?'Some areas unavailable · Retry':loading?'Loading nearby areas…':degraded?'Street detail unavailable · Retry':''
    miniNames=view.names(player.x,player.z,275)
    updateModels()
    if(atlas.open)updateAtlas()
    invalidate()
  }
  function updateModels(){
    const marks=view.landmarks().filter(m=>m.info)
    const {busy,failed}=view.modelStatus()
    el('model-state').textContent=busy?'Checking nearby 3D models…':
      failed?'Some landmark models are unavailable. Standard map geometry remains where needed.':
      marks.length?'Select a name on the street map to fly to a viewpoint.':'No repository models loaded nearby.'
    const credits=el('model-credits')
    credits.replaceChildren()
    for(const mark of marks){
      const row=document.createElement('p')
      const licence=mark.info.license?'https://creativecommons.org/licenses/by/4.0/':'https://creativecommons.org/publicdomain/zero/1.0/'
      row.append(link('https://3dmr.eu/model/'+mark.id,mark.name),' · 3D Model Repository · ',
        link(licence,mark.info.license?'CC BY 4.0':'CC0'),' · contributor '+String(mark.info.author).slice(0,48))
      credits.append(row)
    }
  }
  bind('tile-state',()=>view.retry())
  const trafficSwitch=el('traffic')
  function trafficStatus(){
    if(!view)return
    const side=view.sideAt(player.x,player.z)===-1?'left':'right'
    const state=el('traffic-status')
    state.dataset.side=side
    state.dataset.count=view.traffic.cars.length
    state.textContent='Keep '+side+' here. '+(view.traffic.enabled?view.traffic.cars.length+' simulated cars nearby.':'Traffic is off.')
  }
  function toggleTraffic(){
    view.traffic.enabled=trafficSwitch.checked
    trafficStatus()
    invalidate()
  }
  trafficSwitch.onchange=toggleTraffic
  el('guide').addEventListener('beforetoggle',trafficStatus)
  function activate(next,returnMode){
    nav.stop()
    view?.dispose()
    view=next
    view.traffic.enabled=trafficSwitch.checked
    document.body.classList.remove('starting')
    photos=[]
    el('photos').hidden=true
    world.attach(view)
    const {postcode,place,subtitle}=view.home
    const label=place+' · '+(subtitle||postcode)
    document.title=label+' · World Explorer'
    el('destination').title=label+' · Change location (L)'
    el('view').setAttribute('aria-label','3D view of '+label)
    el('place').textContent=place
    el('current-code').textContent=subtitle||postcode
    el('map-place').textContent=el('imagery-place').textContent=label
    Object.assign(player,base,view.home.camera)
    // Keep authored landmark shots and explicit camera links in Fly.
    if(returnMode==='drive'||(!returnMode&&!view.home.camera&&!view.home.landmark)){
      if(!startDrive(0,0,player.heading,view.home.kind==='Road'?view.home.place:'')){
        toast('No clear road nearby. Starting in Fly mode.')
      }
    }
    if(returnMode==='walk')changeMode(false)
    view.around(player.x,player.z)
    updateTiles()
    mode()
  }
  const results=el('match-list'),hint=status.textContent
  let lookup,suggestTimer,nextSuggestion=0,typingQuery
  function cancelTrip(){
    request++
    clearTimeout(suggestTimer)
    typingQuery=null
    lookup?.abort()
    lookup=null
    pending?.dispose()
    pending=null
    el('travel').disabled=false
  }
  function clearResults(){
    cancelTrip()
    results.replaceChildren()
    el('matches').hidden=true
    el('quick-trips').hidden=navigating
    status.className=''
    status.textContent=navigating?'Search for a driving destination or choose a nearby point.':hint
  }
  function showResults(matches,camera,typing=false){
    el('match-heading').textContent=typing?'Suggestions':'Search results'
    el('travel').disabled=false
    el('quick-trips').hidden=true
    el('matches').hidden=false
    status.className=''
    status.textContent=typing?'Choose a suggestion or keep typing.':
      matches.length===1?'Select the match to travel there.':matches.length+' matches. Choose where to go.'
    results.replaceChildren()
    for(const target of matches){
      const button=document.createElement('button')
      const label=document.createElement('b'),detail=document.createElement('small'),kind=document.createElement('span')
      label.textContent=target.place
      label.dir=detail.dir='auto'
      detail.textContent=target.detail
      kind.textContent=navigating?'Route':target.landmark?'Fly to view':target.kind
      if(target.landmark&&!navigating)button.className='fly-match'
      label.append(detail)
      button.append(label,kind)
      button.onclick=()=>travel(target.query,{target,camera})
      results.append(button)
    }
    results.scrollTop=0
    if(!typing)results.firstElementChild.focus()
  }
  function suggest(){
    clearResults()
    const text=input.value.trim()
    if(text.length<2||!isNameSearch(text))return
    const local=suggestions(text)
    if(local.length)showResults(local,null,true)
    if(!canSuggest(text)||directLandmark(text))return
    const id=request
    // Wait for a pause, rate-limit slow typing and never move keyboard focus
    // under someone who is still typing or choosing a suggestion.
    suggestTimer=setTimeout(async()=>{
      if(id!==request||!destinations.open||document.activeElement!==input)return
      nextSuggestion=performance.now()+1800
      lookup=new AbortController()
      typingQuery=text
      try{
        const latest=await searchPlaces(text,lookup.signal)
        if(id!==request||!destinations.open)return
        if(!typingQuery)showResults(latest)
        else if(document.activeElement===input)showResults(suggestions(text,latest),null,true)
      }catch(error){
        if(id!==request||!destinations.open)return
        if(!typingQuery||!local.length){
          status.className=typingQuery?'':'error'
          status.textContent=error.message
        }
      }finally{
        if(id===request){
          typingQuery=null
          lookup=null
          el('travel').disabled=false
        }
      }
    },Math.max(700,nextSuggestion-performance.now()))
  }
  input.oninput=e=>e.isComposing?clearResults():suggest()
  input.oncompositionend=suggest
  input.onkeydown=e=>{
    if(e.key==='ArrowDown'&&results.firstElementChild){
      e.preventDefault()
      results.firstElementChild.focus()
    }
  }
  results.onkeydown=e=>{
    if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return
    e.preventDefault()
    if(e.key==='ArrowUp')(e.target.previousElementSibling||input).focus()
    else e.target.nextElementSibling?.focus()
  }
  bind('clear-matches',()=>{clearResults();input.select()})
  function choose(route=false){
    navigating=route===true&&!!player.drive
    el('travel-title').textContent=navigating?'Set a destination':'Where would you like to go?'
    el('nav-options').hidden=!navigating
    el('clear-matches').textContent=navigating?'Clear':'Quick trips'
    clearResults()
    input.value=navigating?'':view?.home.query||view?.home.postcode||''
    open(destinations)
    input.select()
  }
  async function travel(code,{reset=false,camera,target}={}){
    if(target)cancelTrip()
    else clearResults()
    const id=request
    const returnMode=reset?(player.drive?'drive':player.fly?'fly':'walk'):null
    el('travel').disabled=true
    status.className='loading'
    status.textContent='Finding location…'
    try{
      const selected=target||directLandmark(code)
      const direct=reset?view.home:selected?.landmark?.eye?eyeView:selected
      if(!direct&&isNameSearch(code)){
        lookup=new AbortController()
        status.textContent='Searching worldwide…'
        const matches=await searchPlaces(code,lookup.signal)
        if(id!==request||!destinations.open)return
        lookup=null
        showResults(matches,camera)
        return
      }
      const destination=direct||await resolveLocation(code)
      if(id!==request||!destinations.open)return
      if(navigating){
        const [x,z]=view.frame.project(destination.lng,destination.lat)
        destinations.close()
        nav.start(view,player,{x,z},selected?.place||destination.postcode||destination.place||code)
        return
      }
      const info=camera?{...destination,camera}:destination.landmark?{...destination}:destination
      status.textContent='Loading streets and terrain near '+(info.subtitle?info.place:info.query||info.postcode)+'…'
      const next=pending=makeView(info)
      await next.prepare()
      if(id!==request||!destinations.open)return
      if(info.landmark&&!camera)await frameDestination(next)
      if(id!==request||!destinations.open)return
      pending=null
      destinations.close()
      activate(next,returnMode)
    }catch(error){
      if(id!==request)return
      cancelTrip()
      status.className='error'
      status.textContent=error.message
      input.select()
    }
  }
  destinations.oncancel=e=>{
    if(view)return
    e.preventDefault()
    clearResults()
    input.select()
  }
  destinations.onclose=()=>{
    if(destinations.open)return
    cancelTrip()
    if(!view)choose()
  }
  el('postcode-form').onsubmit=e=>{
    e.preventDefault()
    // If the same lookup is in flight, promote it to a submitted search.
    if(typingQuery&&typingQuery===input.value.trim()){
      typingQuery=null
      status.className='loading'
      status.textContent='Searching worldwide…'
      el('travel').disabled=true
    }else travel(input.value)
  }
  for(const button of destinations.querySelectorAll('[data-code]')){
    button.onclick=()=>{input.value=button.dataset.code;travel(input.value)}
  }
  bind('destination',choose)
  bind('map-postcode',choose)
  bind('sources',()=>open(el('guide')))
  function mode(){
    if(player.fly)player.drive=null
    const driving=!!player.drive
    document.body.classList.toggle('driving',driving)
    el('drive').setAttribute('aria-pressed',driving)
    el('fly').setAttribute('aria-pressed',player.fly)
    el('walk').setAttribute('aria-pressed',!player.fly&&!driving)
    el('vertical').hidden=!player.fly
    el('raise').hidden=!player.fly
    el('dash').hidden=el('pedals').hidden=!driving
    el('speed').textContent='0'
    release()
    invalidate()
  }
  const garage=el('garage'),choices=el('car-list')
  function switchCar(spec){
    if(!spec||!player.drive)return
    if(vehicleFor(player)!==spec){
      player.vehicle=spec.id
      try{localStorage.setItem('explorer-car',spec.id)}catch{}
      Object.assign(player.drive,{speed:0,steer:0,spin:0,lean:0,tilt:0,braking:false,reverseDelay:0})
      toast(spec.name+' selected')
    }
    garage.close()
    release()
    invalidate()
  }
  function showGarage(){
    if(!player.drive)return
    if(!choices.children.length)vehicles.forEach((spec,i)=>{
      const button=document.createElement('button')
      button.dataset.vehicle=spec.id
      button.innerHTML='<canvas aria-hidden="true"></canvas><span class="model"><strong>'+spec.name+
        '</strong><small>'+spec.type+'</small></span><span class="car-stat">'+spec.top+
        ' mph <small>top speed</small></span><span class="car-choice"></span>'
      world.portrait(spec,button.querySelector('canvas'))
      button.onclick=()=>switchCar(spec)
      button.setAttribute('aria-keyshortcuts',String(i+1))
      choices.append(button)
    })
    for(const [i,button] of Array.from(choices.children).entries()){
      const current=button.dataset.vehicle===vehicleFor(player).id
      button.setAttribute('aria-pressed',current)
      button.querySelector('.car-choice').textContent=current?'Current car':'Choose  ·  '+(i+1)
    }
    open(garage)
    choices.querySelector('[aria-pressed=true]').focus()
  }
  bind('garage-button',showGarage)
  function startDrive(x,z,heading,name){
    const at=findStart(view,x,z,heading,name)
    if(!at)return false
    mount(view,player,at)
    mode()
    return true
  }
  function drive(){
    const recovering=!!player.drive
    if(!startDrive(player.x,player.z,player.heading))toast('No clear road nearby. Try another point on the map.')
    else if(recovering)toast('Back on the road')
  }
  function land(at){
    if(at&&view.inside(at.x,at.z))at=landing(at.x,at.z)
    if(!at||!view.ready(at.x,at.z)||view.inside(at.x,at.z)){
      toast('No clear landing here. Try another point on the map.')
      return
    }
    player.drive=null
    player.level=at.s?.road
    player.fly=false
    player.x=at.x;player.z=at.z;player.alt=1.68
    const clear=d=>!view.inside(at.x+Math.sin(at.heading)*d,at.z-Math.cos(at.heading)*d)
    // A footpath often ends at the entrance of a building.
    const blocked=[1,2,4,7].some(d=>!clear(d))
    player.heading=at.heading+(blocked&&[-1,-2,-4,-7].every(clear)?Math.PI:0)
    player.pitch=at.pitch??-.033
    mode()
  }
  function changeMode(fly){
    if(!player.drive&&fly===player.fly)return
    if(fly){
      player.fly=true;player.alt=40;player.pitch=-.39
      if(view.home===eyeView&&Math.hypot(player.x,player.z)<135){
        const eye=view.landmarks().find(m=>m.name===eyeView.place)
        if(eye)player.pitch=Math.atan2(25,Math.hypot(eye.x-player.x,eye.z-player.z))
      }
      mode()
    }
    else land(landing(player.x,player.z))
  }
  function landing(x,z,named=false){
    const route=view.nearest(x,z,named)
    const at=route&&route.d<400?route:{x,z,heading:player.heading}
    // Keep the landmark framed when landing from its river viewpoint.
    for(const mark of view.landmarks()){
      if(mark.info)continue
      const [vx,vz]=view.frame.project(eyeView.lng,eyeView.lat)
      if(Math.hypot(x-vx,z-vz)>12)continue
      const dx=mark.x-at.x,dz=mark.z-at.z
      at.heading=Math.atan2(dx,-dz)
      at.pitch=Math.atan2(64,Math.hypot(dx,dz))
    }
    return at
  }
  function home(){
    const {x=0,z=0}=view.home.camera||{}
    if(!view.ready(0,0)||!view.ready(x,z)){choose();travel(view.home.postcode,{reset:true});return}
    if(player.drive){
      if(!startDrive(0,0,base.heading,view.home.kind==='Road'?view.home.place:''))toast('No clear road near the starting point.')
    }else if(player.fly)Object.assign(player,base,view.home.camera)
    else land(landing(0,0))
    mode()
  }
  function goto(x,z,at){
    if(picking){
      atlas.close()
      nav.start(view,player,{x,z},at?.name||view.roadAt(x,z)?.name||'Map destination')
      return
    }
    if(!view.ready(x,z)){
      el('travel-hint').textContent=view.status().loading?'Still loading this area…':'Area unavailable. Check your connection.'
      return
    }
    if(player.drive){
      if(startDrive(x,z,at?.heading??player.heading,at?.name))modal()?.close()
      else el('travel-hint').textContent='No clear road here. Choose a nearby road.'
      return
    }
    modal()?.close()
    if(player.fly){
      player.x=x;player.z=z
      player.alt=Math.max(28,player.alt)
      player.pitch=-.53
      if(at)player.heading=at.heading
      invalidate()
    }else land(at||landing(x,z))
  }
  function list(){
    const query=el('query').value.toLowerCase().trim()
    const names=[...streetNames.keys()].filter(name=>name.toLowerCase().includes(query)).sort()
    const list=el('streets')
    list.replaceChildren()
    for(const mark of view.landmarks()){
      if(!mark.name.toLowerCase().includes(query)||Math.max(Math.abs(mark.x-focus.x),Math.abs(mark.z-focus.z))>focus.width/2)continue
      const b=document.createElement('button')
      b.className='landmark'
      b.textContent=mark.name+(picking?' · Route here':' · Fly to viewpoint')
      b.onclick=()=>{
        if(picking)return goto(mark.x,mark.z,mark)
        if(mark.info){
          const at=viewpoint(mark,player,view.height,view.ready,{aspect:world.camera.aspect})
          if(!at)return toast('Waiting for the surrounding map…')
          modal()?.close()
          Object.assign(player,at)
          mode()
          return
        }
        const [x,z]=view.frame.project(eyeView.lng,eyeView.lat)
        if(!view.ready(x,z))return goto(x,z)
        modal()?.close()
        Object.assign(player,{x,z,fly:true},eyeView.camera)
        mode()
      }
      list.append(b)
    }
    if(!names.length&&!list.childElementCount)list.textContent='No matching streets or landmarks'
    for(const name of names){
      const b=document.createElement('button')
      b.textContent=name
      b.onclick=()=>{
        const s=streetNames.get(name),x=s.ax+s.dx*.5,z=s.az+s.dz*.5
        goto(x,z,{x,z,name,heading:Math.atan2(s.dx,-s.dz)})
      }
      list.append(b)
    }
  }
  let layer=false,photos=[],searchId=0
  const displayed=()=>layer?photos:[]
  function redraw(){
    map(player,true,displayed(),view,streetNames,focus)
    el('layer').setAttribute('aria-pressed',layer)
    el('travel-hint').textContent=picking?'Select a road or point to navigate to':layer?photoHint:player.drive?'Click to drive from a nearby road':player.fly?'Click to fly here':'Click to land on a route'
  }
  let photoHint=''
  async function panoramax(){
    const id=++searchId,here=view
    const {x,z,width}=focus
    const half=width/2,position=view.frame.position
    const bbox=[...position(x-half,z+half),...position(x+half,z-half)].join(',')
    photoHint='Searching Panoramax…'
    photos=[]
    redraw()
    try{
      const res=await fetch('https://api.panoramax.xyz/api/search?bbox='+bbox+'&limit=100',{signal:AbortSignal.timeout(9000)})
      if(!res.ok)throw Error()
      const data=await res.json()
      if(id!==searchId||here!==view||!layer)return
      for(const f of data.features){
        const [px,pz]=here.frame.project(...f.geometry.coordinates)
        const link=f.links.find(l=>l.rel==='license')
        const url=f.assets?.sd?.href||f.assets?.thumb?.href
        if(!link||!url?.startsWith('https://')||Math.max(Math.abs(px-x),Math.abs(pz-z))>half)continue
        photos.push({x:px,z:pz,url,title:'Panoramax',date:f.properties.datetime?.slice(0,10)||'',author:f.providers?.[0]?.name||f.properties['geovisio:producer']||'Panoramax contributor',license:link.title||'Licence',link:link.href,source:'https://api.panoramax.xyz/api/collections/'+f.collection+'/items/'+f.id})
      }
      photoHint=photos.length?'Choose a yellow photo marker':'No Panoramax photos here'
    }catch{
      if(id!==searchId||here!==view)return
      photoHint='Photo search unavailable'
    }
    if(atlas.open)redraw()
    invalidate()
  }
  function updateAtlas(){
    streetNames=view.names(focus.x,focus.z,focus.width/2)
    const scroll=el('streets').scrollTop
    list();redraw()
    el('streets').scrollTop=scroll
  }
  function openMap(search=false,pick=false){
    picking=pick
    el('layer').hidden=pick
    atlas.querySelector('h2').textContent=pick?'Pick a destination':'Explore the area'
    el('map-postcode').onclick=()=>choose(pick)
    layer=false;el('query').value=''
    focus={x:player.x,z:player.z,width:2000}
    view.around(player.x,player.z,true)
    updateAtlas();open(atlas)
    if(search)el('query').focus()
  }
  el('query').oninput=list
  el('query').onkeydown=e=>{if(e.key==='Enter')el('streets').querySelector('button')?.click()}
  function togglePhotos(){
    layer=!layer
    if(layer)panoramax()
    else redraw()
  }
  bind('layer',togglePhotos)
  bind('map',e=>{
    const b=el('map').getBoundingClientRect()
    const x=focus.x+((e.clientX-b.left)/b.width-.5)*focus.width
    const z=focus.z+((e.clientY-b.top)/b.height-.5)*focus.width
    const p=ordered(displayed(),x,z)[0]
    if(p&&Math.hypot(x-p.x,z-p.z)<18)showPhotos(p)
    else goto(x,z)
  })
  const ordered=(arr,x,z)=>arr.slice().sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))
  let slides=[],index=0,closest
  function link(url,title){
    const a=document.createElement('a')
    if(url?.startsWith('https://'))a.href=url
    a.textContent=title;a.target='_blank';a.rel='noopener noreferrer'
    return a
  }
  function slide(n){
    index=(n+slides.length)%slides.length
    const p=slides[index],img=el('picture')
    el('pic-error').hidden=true
    img.hidden=false
    img.alt=p.title
    img.onerror=()=>{img.hidden=true;el('pic-error').hidden=false}
    img.src=p.url
    el('counter').textContent=(index+1)+' / '+slides.length
    el('photo-title').textContent=p.title
    el('byline').replaceChildren(p.date+' · '+p.author+' · ',link(p.link,p.license),' · ',link(p.source,'Original'),' · '+Math.round(Math.hypot(player.x-p.x,player.z-p.z))+' m away')
  }
  function showPhotos(p){
    slides=ordered(photos,p.x,p.z)
    slides.splice(slides.indexOf(p),1);slides.unshift(p)
    if(!gallery.open)open(gallery)
    slide(0)
  }
  bind('visit',()=>{
    const {x,z}=slides[index]
    gallery.close()
    if(view.ready(x,z))land(landing(x,z))
    else toast('Map area unavailable. Try again once it loads.')
  })
  bind('photos',()=>{if(closest)showPhotos(closest)})
  const position=(x,z)=>view.frame.position(x,z)
  const latitude=lat=>Math.abs(lat).toFixed(5)+(lat<0?'° S':'° N')
  const longitude=lon=>Math.abs(lon).toFixed(5)+(lon<0?'° W':'° E')
  function street(x,z){
    if(view.home===eyeView&&Math.hypot(x,z)<12)return 'Thames · South Bank view'
    const p=view.nearest(x,z,true)
    return p&&p.d<500?p.s.road.name:view.home.place
  }
  function googleViews(){
    const {x,z,fly,alt}=player
    const [lon,lat]=position(x,z)
    const heading=((Math.round(player.heading/rad)%360)+360)%360
    const pitch=fly?0:Math.round(player.pitch/rad)
    const ground=Math.round(view.height(x,z)),height=fly?Math.max(30,Math.round(alt)):75
    const location={lat:lat.toFixed(6),lng:lon.toFixed(6)}
    const viewpoint=location.lat+','+location.lng
    el('location-name').textContent=street(x,z)
    el('view-position').textContent=latitude(lat)+'   ·   '+longitude(lon)+'   ·   Facing '+heading+'°'
    el('earth').href='https://earth.google.com/web/@'+viewpoint+','+ground+'a,'+Math.max(190,height*2)+'d,35y,'+heading+'h,58t,0r'
    el('pano').href='https://www.google.com/maps/@?'+new URLSearchParams({api:1,map_action:'pano',viewpoint,heading,pitch,fov:85})
    el('stream').hidden=window.location.protocol==='file:'
    el('stream').href='/online.html#'+new URLSearchParams({...location,heading,pitch,ground,height,postcode:view.home.query||view.home.postcode})
    open(el('imagery'))
  }
  bind('google',googleViews)
  bind('prev',()=>slide(index-1));bind('next',()=>slide(index+1))
  bind('drive',drive)
  bind('home',home);bind('fly',()=>changeMode(true));bind('walk',()=>changeMode(false))
  bind('help',()=>open(el('guide')))
  bind('search',()=>openMap(true))
  bind('open-map',()=>openMap());bind('mini',()=>openMap())
  el('mini').onkeydown=e=>{if(e.key==='Enter')openMap()}
  bind('full',async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
    catch{toast('Fullscreen is unavailable in this browser')}
  })
  let pointer
  canvas.onpointerdown=e=>{
    if(pointer)return
    canvas.setPointerCapture(e.pointerId)
    pointer={x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  canvas.onlostpointercapture=()=>pointer=null
  canvas.onwheel=e=>{
    if(!player.drive||modal())return
    e.preventDefault()
    player.drive.zoom=clamp(player.drive.zoom+e.deltaY*.0015,.78,1.8)
    invalidate()
  }
  const look=(x,y)=>{
    if(player.drive){
      const car=player.drive
      car.orbit+=x
      car.lift=clamp(car.lift-y,-.25,.83)
      car.lookTime=1.1
      invalidate()
      return
    }
    player.heading+=x
    player.pitch=clamp(player.pitch+y,-1.545,1.38)
    invalidate()
  }
  canvas.onpointermove=e=>{
    if(!pointer||pointer.id!==e.pointerId)return
    look((e.clientX-pointer.x)*.004,(pointer.y-e.clientY)*.004)
    pointer.x=e.clientX;pointer.y=e.clientY
  }
  const stick=el('stick')
  stick.onpointerdown=e=>{stick.setPointerCapture(e.pointerId);stick.onpointermove(e)}
  stick.onpointermove=e=>{
    if(!stick.hasPointerCapture(e.pointerId))return
    const b=stick.getBoundingClientRect(),x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2
    const m=Math.max(33,Math.hypot(x,y))
    touch.x=x/m;touch.y=y/m
    stick.firstElementChild.style.transform='translate('+touch.x*30+'px,'+touch.y*30+'px)'
  }
  stick.onlostpointercapture=()=>{touch.x=touch.y=0;stick.firstElementChild.style.transform=''}
  for(const [id,key] of [['up','KeyE'],['down','KeyQ'],['accelerate','KeyW'],['reverse','KeyS'],['stop','Space']]){
    el(id).onpointerdown=e=>{el(id).setPointerCapture(e.pointerId);keys.add(key)}
    el(id).onlostpointercapture=()=>keys.delete(key)
  }
  addEventListener('keydown',e=>{
    if(e.metaKey||e.altKey||e.ctrlKey)return
    if(modal()){
      if(garage.open&&!e.repeat&&/^[123]$/.test(e.key))switchCar(vehicles[Number(e.key)-1])
      if(gallery.open&&e.key==='ArrowLeft')slide(index-1)
      if(gallery.open&&e.key==='ArrowRight')slide(index+1)
      return
    }
    if(e.code.startsWith('Arrow')||e.code==='Space'&&player.drive)e.preventDefault()
    if(e.repeat)return
    switch(e.code){
      case 'KeyC':drive();break
      case 'KeyN':if(player.drive)choose(true);break
      case 'KeyV':showGarage();break
      case 'KeyT':
        trafficSwitch.checked=!trafficSwitch.checked
        toggleTraffic()
        toast(trafficSwitch.checked?'Traffic on':'Traffic off')
        break
      case 'KeyF':changeMode(!player.fly);break
      case 'KeyH':document.body.classList.toggle('clean');break
      case 'KeyM':openMap();break
      case 'KeyL':e.preventDefault();choose();break
      case 'KeyP':openMap();togglePhotos();break
      case 'KeyG':googleViews();break
      case 'KeyR':home();break
      case 'Slash':e.preventDefault();open(el('guide'));break
      default:keys.add(e.code)
    }
  })
  addEventListener('keyup',e=>keys.delete(e.code))
  addEventListener('blur',()=>{
    release()
    if(player.drive){player.drive.speed=0;invalidate()}
  })
  const k=key=>Number(keys.has(key))
  let lastEdge=0
  function step(dt){
    const turn=k('ArrowRight')-k('ArrowLeft'),tilt=k('ArrowUp')-k('ArrowDown')
    const f=k('KeyW')-k('KeyS')-touch.y,side=k('KeyD')-k('KeyA')+touch.x
    const car=player.drive
    if(car){
      const throttle=clamp(f+tilt,-1,1),steering=clamp(side+turn,-1,1)
      const active=throttle||steering||keys.has('Space')||car.braking||car.speed||car.steer||
        Math.abs(car.tilt)+Math.abs(car.lean)+Math.abs(car.grade-car.pose.pitch)>.0003||
        Math.abs(Math.sin((car.yaw-player.heading)/2))>.0003
      if(!active)return
      stepCar(view,player,{turn:steering,throttle,brake:keys.has('Space'),looking:!!pointer},dt)
      if(car.blocked&&performance.now()-lastEdge>2500){
        toast(car.blocked==='edge'?'Waiting for the next area…':
          car.blocked==='water'?'Water ahead · Reverse or press C':
          car.blocked==='slope'?'Too steep · Reverse or press C':'Blocked · Reverse or press C')
        lastEdge=performance.now()
      }
      invalidate()
      return
    }
    if(turn||tilt)look(turn*dt*1.55,tilt*dt*1.24)
    const up=player.fly?k('KeyE')-k('KeyQ'):0
    if(!(f||side||up))return
    const speed=(player.fly?21:2.95)*dt*((k('ShiftLeft')||k('ShiftRight'))?(player.fly?4.8:2.7):1)
    const move=speed/Math.max(1,Math.hypot(f,side))
    const sa=Math.sin(player.heading),ca=Math.cos(player.heading)
    const x=player.x+move*(f*sa+side*ca),z=player.z+move*(side*sa-f*ca)
    if(!view.ready(x,z)&&performance.now()-lastEdge>3000){
      toast(view.status().missing?'Area unavailable. Check your connection.':'Waiting for the next area…')
      lastEdge=performance.now()
    }
    if(view.ready(x,player.z)&&(player.fly||!view.inside(x,player.z)))player.x=x
    if(view.ready(player.x,z)&&(player.fly||!view.inside(player.x,z)))player.z=z
    if(player.fly)player.alt=clamp(player.alt+up*speed*.69,view.inside(player.x,player.z)?16:3,420)
    invalidate()
  }
  function hud(){
    map(player,false,[],view,miniNames);compass(player.heading)
    const {x,z}=player
    const [lon,lat]=position(x,z)
    const source=view.sources(x,z)
    if(source){
      el('tile-state').dataset.buildings=source.buildings
      el('tile-state').dataset.extra=source.extra
      el('tile-state').dataset.supplement=source.supplement
      el('tile-state').dataset.buildingSource=source.buildingSource
      el('tile-state').dataset.landmarks=view.landmarks().map(l=>l.name).join(', ')
      el('sources').textContent=source.terrain+' · '+source.roads
      const via={live:'live',mirror:'alternate server',session:'saved this session'}
      const layers=[source.buildingRelease&&'Overture '+source.buildingRelease+' ('+via[source.buildingSource]+')',source.buildingProviders].filter(Boolean)
      el('active-source').textContent='Ground here uses '+source.terrain+' at zoom '+source.zoom+' (about '+source.spacing.toFixed(1)+' m between source pixels). Roads use '+source.roads+(source.release?' '+source.release:'')+'. Pixel spacing describes the image grid. Survey resolution and accuracy vary. '+(layers.length?
        'Buildings combine OpenFreeMap with '+layers.join(', ')+'. '+source.extra+' extra outlines in this tile.'+
          (source.buildingProviders?' Alternative datasets added '+source.supplement+'.':''):
        'Only OpenFreeMap buildings are available here. Some houses may be missing.')
    }
    if(player.drive){
      const {speed,road,braking}=player.drive
      el('speed').textContent=Math.round(Math.abs(speed)*2.236936)
      el('gear').textContent=speed<-.05?'R':braking&&Math.abs(speed)<.05?'P':'D'
      el('surface').textContent=road?road.kind==='track'?'Track':view.sideAt(x,z)===-1?'Keep left':'Keep right':'Off-road'
      const spec=vehicleFor(player)
      el('car-name').textContent=spec.name
      el('dash').style.setProperty('--power',Math.min(100,Math.abs(speed)*100/maxSpeed(spec))+'%')
    }
    el('street').textContent=player.drive?.road?.name||street(x,z)
    el('latlon').textContent=latitude(lat)+'  '+longitude(lon)
    el('altitude').textContent=player.fly?Math.round(player.alt)+' m above ground':Math.round(player.drive?.pose.y??player.y-player.alt)+' m elevation'
    const near=ordered(photos,x,z)[0]
    el('photos').hidden=!near||Math.hypot(near.x-x,near.z-z)>950
    if(el('photos').hidden)return
    if(closest!==near)el('thumb').src=near.url
    closest=near
    el('distance').textContent=Math.round(Math.hypot(near.x-x,near.z-z))+' m to nearest'
  }
  let last=performance.now(),lastHud=0,lastTraffic=0,changed=false
  function tick(t){
    const dt=clamp((t-last)/1000,0,.065)
    last=t
    if(view&&!modal())step(dt)
    if(view&&!modal())nav.update(player,t)
    const moving=view&&!modal()&&view.animate(t,player,dt)
    if(view&&(dirty||moving)){
      view.around(player.x,player.z)
      const ground=player.fly?view.height(player.x,player.z):view.driveHeight(player.x,player.z,player.level)
      player.level=player.drive?.pose.y??ground
      player.y=player.level+player.alt
      world.draw(player)
      if(dirty)changed=true
      dirty=false
    }
    if(view&&t-lastTraffic>950){trafficStatus();lastTraffic=t}
    if(changed&&t-lastHud>65){hud();changed=false;lastHud=t}
    requestAnimationFrame(tick)
  }
  function visitLink(){
    const args=new URLSearchParams(window.location.hash.slice(1))
    const code=args.get('visit')
    if(!code||code.length>input.maxLength)return
    if(navigating&&destinations.open)destinations.close()
    if(!destinations.open)choose()
    input.value=code
    const pose=args.get('view')?.split(',').map(Number)
    const camera=pose?.length===3&&pose.every(Number.isFinite)?
      {heading:(pose[0]%360)*rad,alt:clamp(pose[1],3,420),pitch:clamp(pose[2],-88,79)*rad}:null
    travel(code,{camera})
  }
  choose()
  visitLink()
  window.addEventListener('hashchange',visitLink)
  tick(performance.now())
  requestAnimationFrame(()=>{el('boot').style.opacity=0;setTimeout(()=>el('boot').remove(),450)})
}
function within(e,dialog){
  const b=dialog.getBoundingClientRect()
  return e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom
}
start().catch(e=>{
  console.error(e)
  el('loading').textContent='Unable to start. Check that WebGL 2 is enabled and reload the page. '+e.message
})

