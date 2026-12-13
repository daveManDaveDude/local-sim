import {eyeSite} from './landmarks.js'
import {rad} from './geo.js'
import {viewpoint} from './model-fit.js'

// Extra names and preferred sight lines for instant direct trips. All other
// landmark searches use the map feature's position, extent and classification.
export const highlights=[
  {place:eyeSite.name,lat:eyeSite.lat,lng:eyeSite.lng,subtitle:'London, United Kingdom',
    aliases:['London Eye','Millennium Wheel'],landmark:{eye:true}},
  {place:'Eiffel Tower',lat:48.85826,lng:2.2945,subtitle:'Paris, France',
    aliases:['Eiffel Tower','Tour Eiffel'],landmark:{height:330,width:175,bearing:135*rad}},
  {place:'Statue of Liberty',lat:40.6892532,lng:-74.0445482,subtitle:'New York, United States',
    aliases:['Statue of Liberty','Lady Liberty','Liberty Enlightening the World','Statue de la Liberté'],
    landmark:{height:92.99,width:26,bearing:315*rad}}
].map(p=>({...p,kind:'Landmark',query:p.place,detail:p.subtitle,postcode:''}))

export function folded(text){
  return text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/['’]/g,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/^the /,'')
}
export function directLandmark(raw){
  const query=folded(raw)
  return highlights.find(p=>p.aliases.some(alias=>folded(alias)===query))
}
export function metresApart(a,b){
  const dx=(a.lng-b.lng)*Math.cos(a.lat*rad)
  return 111320*Math.hypot(a.lat-b.lat,dx)
}

const categories=new Map([
  ['tourism',new Set(['attraction','artwork','museum','gallery','viewpoint','zoo','aquarium','theme_park'])],
  ['man_made',new Set(['tower','lighthouse','obelisk','bridge','windmill','water_tower','monument','arch','communications_tower','dam'])],
  ['natural',new Set(['peak','arch','rock','volcano','waterfall','stone'])],
  ['amenity',new Set(['place_of_worship','theatre','arts_centre','townhall','fountain','planetarium'])],
  ['leisure',new Set(['stadium','garden','park'])],
  ['building',new Set(['tower','cathedral','castle','church','palace','mosque','stadium','temple','synagogue','museum','monument'])]
])

export function identifyDestination(item,p){
  if(item.kind==='Road'||item.kind==='Address')return item
  const known=highlights.find(h=>metresApart(h,item)<100&&h.aliases.some(name=>folded(name)===folded(item.place)))
  if(known)return {...item,kind:'Landmark',landmark:known.landmark}
  const feature=p.osm_key==='historic'||p.osm_key==='attraction'||p.osm_key==='bridge'||
    categories.get(p.osm_key)?.has(p.osm_value)
  const structure=item.kind==='Place'&&/\b(tower|palace|castle|monument|statue|memorial|cathedral|temple|stadium|museum|bridge|skyscraper|opera house|pyramid|basilica|lighthouse)\b/i.test(item.place)
  if(!feature&&!structure)return item
  const extent=p.extent
  let width=0
  if(Array.isArray(extent)&&extent.length===4&&extent.every(Number.isFinite)){
    const [west,north,east,south]=extent
    width=111320*Math.max(Math.abs(north-south),Math.abs(east-west)*Math.cos(item.lat*rad))
  }
  const tall=/tower|skyscraper|lighthouse|spire/i.test(item.place+' '+p.osm_value)
  const low=['leisure','natural','bridge'].includes(p.osm_key)||p.osm_value==='bridge'
  const landmark={width:Math.min(650,width||60),height:tall?110:low?12:36}
  return {...item,kind:'Landmark',landmark}
}

// A name hit and the fitted 3D mesh can have different centre points.
// Require a close spatial match even when the names are identical.
export function matchedModel(view){
  const {place,landmark}=view.home
  const candidates=view.landmarks().filter(m=>m.info).map(model=>{
    const distance=Math.hypot(model.x,model.z)
    const named=folded(model.name)===folded(place)
    const reach=named?Math.min(260,Math.max(75,model.width,landmark.width*.55)):
      Math.min(40,Math.max(10,model.width*.3))
    return {model,rank:distance<=reach?distance+(named?0:300):Infinity}
  }).filter(m=>Number.isFinite(m.rank))
  return candidates.sort((a,b)=>a.rank-b.rank)[0]?.model
}

export function landmarkCamera(view,aspect,model,preview=false){
  const profile=view.home.landmark
  const subject=model||{x:0,z:0,width:profile.width,
    height:profile.bearing!=null?profile.height:Math.max(profile.height,view.mappedHeight())}
  const options={aspect,bearing:profile.bearing??.68,limit:Math.min(760,view.frame.metres*.8)}
  return viewpoint(subject,{x:0,z:0},view.height,preview?()=>true:view.ready,options)
}
