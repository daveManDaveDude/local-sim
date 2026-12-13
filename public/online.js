// Google-only viewport. No Google content or position is returned to the local model.
const el=id=>document.getElementById(id)
const args=new URLSearchParams(location.hash.slice(1))
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
const read=(name,base,min,max)=>{
  const n=Number(args.get(name))
  return args.has(name)&&Number.isFinite(n)?clamp(n,min,max):base
}
const bounds={north:85.0511,south:-85.0511,west:-180,east:180}
const postcode=args.get('postcode')||'SW1A 2AA'
el('online-place').textContent=postcode
document.title=postcode+' · Google 3D and Street View · World Explorer'
const start={
  lat:read('lat',51.50354,bounds.south,bounds.north),
  lng:read('lng',-0.12767,bounds.west,bounds.east),
  altitude:read('ground',45,-10,1400)+read('height',75,30,420)
}
const heading=read('heading',114,0,360)
const pitch=read('pitch',0,-85,80)
const keys=new Set()
let map,panorama,service,loading,failed=false,busy=false,walking=false,initial=true
const notice=message=>el('notice').textContent=message
el('site').textContent=location.origin+'/*'
function lock(value){
  busy=value
  for(const id of ['street','fly','reset'])el(id).disabled=value
  keys.clear()
}
function fail(reason){
  if(failed)return
  failed=true
  clearTimeout(loading)
  notice(reason)
  lock(true)
  el('go').disabled=false
  el('go').textContent='Reload to try again'
  el('key').disabled=true
}
window.gm_authFailure=()=>fail('Google rejected the request. Check your key, allowed website and API settings. Use the simulator’s Real imagery menu for access without a key.')
el('exit').onclick=()=>location.reload()
function display(street){
  walking=street
  keys.clear()
  el('air').hidden=street
  el('panorama').hidden=!street
  el('street').setAttribute('aria-pressed',street)
  el('fly').setAttribute('aria-pressed',!street)
  el('hint').textContent=street?
    'Click arrows to walk · Drag to look · F to fly from here':
    'W A S D to move · Q / E for height · Shift for speed · Drag to explore · F for Street View'
  panorama?.setVisible(street)
  if(street)google.maps.event.trigger(panorama,'resize')
}
function inBounds(lat,lng){
  return lat>=bounds.south&&lat<=bounds.north&&lng>=bounds.west&&lng<=bounds.east
}
function fly(reset=false){
  if(busy||failed)return
  notice('')
  let position={...start},bearing=heading
  if(!reset){
    if(!walking)return
    const at=panorama.getPosition()
    if(at&&inBounds(at.lat(),at.lng())){
      position={lat:at.lat(),lng:at.lng(),altitude:Math.max(125,map.cameraPosition?.altitude??start.altitude)}
      bearing=panorama.getPov().heading
    }else notice('Outside the flying area or no panorama position. Returned to your starting point.')
  }
  display(false)
  map.heading=bearing
  map.tilt=57
  map.range=155
  map.cameraPosition=position
  initial=reset
}
async function street(){
  if(busy||failed||walking)return
  const at=map.cameraPosition
  if(!at||!inBounds(at.lat,at.lng))return notice('The 3D camera is still starting. Try again in a moment.')
  lock(true)
  notice('Looking for an outdoor panorama within 55 m…')
  try{
    const lib=await google.maps.importLibrary('streetView')
    service??=new lib.StreetViewService()
    const {data}=await service.getPanorama({
      location:{lat:at.lat,lng:at.lng},radius:55,
      preference:lib.StreetViewPreference.NEAREST,sources:[lib.StreetViewSource.OUTDOOR]
    })
    if(failed)return
    const options={pano:data.location.pano,pov:{heading:map.heading??heading,pitch:initial?pitch:0},zoom:0.7,
      clickToGo:true,linksControl:true,visible:true,fullscreenControl:false}
    el('panorama').hidden=false
    if(!panorama){
      panorama=new lib.StreetViewPanorama(el('panorama'),options)
      panorama.addListener('status_changed',()=>{
        if(!failed&&panorama.getStatus()!=='OK')notice('Google could not display this panorama. Press F to return to flight.')
      })
    }else panorama.setOptions(options)
    initial=false
    display(true)
    notice('')
  }catch(error){
    if(!failed){
      display(false)
      const empty=error==='ZERO_RESULTS'||error?.code==='ZERO_RESULTS'
      notice(empty?'No outdoor panorama within 55 m. Fly closer to another road.':'Street View is unavailable. Check connectivity and key access, or use the direct Street View link in the simulator.')
    }
  }finally{if(!failed)lock(false)}
}
el('street').onclick=street
el('fly').onclick=()=>fly()
el('reset').onclick=()=>fly(true)
window.startExplorer=async()=>{
  try{
    const {Map3DElement,MapMode}=await google.maps.importLibrary('maps3d')
    if(failed)return
    map=new Map3DElement({mode:MapMode.SATELLITE,cameraPosition:{...start},heading,tilt:57,range:155,
      bounds,minAltitude:8,maxAltitude:2000})
    map.addEventListener('gmp-error',()=>fail('Google 3D could not start. Check WebGL support, your internet connection and API permissions. Select Exit to reset.'))
    el('setup').hidden=true
    el('controls').hidden=false
    display(false)
    notice('')
    clearTimeout(loading)
    el('air').append(map)
    requestAnimationFrame(move)
  }catch{fail('Unable to initialise Google 3D. Check your browser and API permissions.')}
}
el('connect').onsubmit=event=>{
  event.preventDefault()
  if(failed){location.reload();return}
  const key=el('key').value.trim()
  if(!key)return
  el('key').value=''
  el('go').disabled=true
  notice('Connecting to Google Maps…')
  const script=document.createElement('script')
  script.async=true
  script.src='https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({key,v:'weekly',loading:'async',callback:'startExplorer',region:'GB',language:'en-GB'})
  script.onerror=()=>fail('Google Maps could not load. Check the internet connection and browser settings.')
  loading=setTimeout(()=>fail('Google Maps did not start within 25 seconds. Check connectivity and key restrictions.'),25000)
  document.head.append(script)
}
addEventListener('keydown',event=>{
  if(!map||busy||failed||event.ctrlKey||event.altKey||event.metaKey)return
  if(event.code==='KeyF'){
    if(!event.repeat)walking?fly():street()
    event.preventDefault()
  }else if(!walking&&/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(event.code)){
    event.preventDefault()
    event.stopPropagation()
    keys.add(event.code)
  }
},true)
addEventListener('keyup',event=>keys.delete(event.code))
addEventListener('blur',()=>keys.clear())
const down=code=>Number(keys.has(code))
let last=0
function move(t){
  if(failed)return
  requestAnimationFrame(move)
  const dt=Math.min(.075,(t-last)/1000)
  last=t
  if(!keys.size||walking||busy)return
  const at=map.cameraPosition
  if(!at)return
  const angle=(map.heading??heading)*Math.PI/180
  const d=dt*(down('ShiftLeft')||down('ShiftRight')?60:22)
  const forward=down('KeyW')-down('KeyS'),side=down('KeyD')-down('KeyA')
  const north=forward*Math.cos(angle)-side*Math.sin(angle)
  const east=forward*Math.sin(angle)+side*Math.cos(angle)
  map.cameraPosition={
    lat:clamp(at.lat+north*d/111240,bounds.south,bounds.north),
    lng:clamp(at.lng+east*d/(111320*Math.cos(at.lat*Math.PI/180)),bounds.west,bounds.east),
    altitude:at.altitude+(down('KeyE')-down('KeyQ'))*d*.72
  }
}

