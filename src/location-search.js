import {highlights,folded,identifyDestination,metresApart} from './landmark-search.js'
import {isUKPostcode} from '../tools/postcodes.mjs'

// Keep coordinate pairs (including malformed numeric pairs) on the device.
// Commas also separate street names, towns and countries in free text.
export function isNameSearch(raw){
  const text=raw.trim()
  if(!text||isUKPostcode(text))return false
  if(/^[\d\s+−.,°-]+$/.test(text)&&/[.,°]/.test(text))return false
  return true
}

const endpoint=import.meta.env?.VITE_PHOTON_URL||'https://photon.komoot.io/api/'
const cache=new Map()
const clean=s=>typeof s==='string'?s.trim().slice(0,140):''
const key=s=>s.normalize('NFKC').toLowerCase().replace(/['’]/g,'')
const kinds=new Map(Object.entries({
  street:'Road',city:'City',district:'District',locality:'Locality',county:'County',
  state:'Region',country:'Country',postcode:'Postcode'
}))
const settlements=new Map([['town','Town'],['village','Village'],['hamlet','Hamlet'],['suburb','Suburb']])

function destination(feature){
  const {geometry,properties:p}=feature||{}
  if(geometry?.type!=='Point'||!Array.isArray(geometry.coordinates)||!p)return
  const [lng,lat]=geometry.coordinates
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>85||Math.abs(lng)>180)return
  // Photon often returns postal areas as type "other" and puts the
  // code in name, while individual businesses have a postcode field.
  const postal=p.type==='postcode'||p.osm_value==='postcode'||p.osm_value==='postal_code'
  const name=clean(p.name),postcode=clean(p.postcode)||(postal?name:'')
  const street=clean(p.street),number=clean(p.housenumber)
  const address=street&&number?number+' '+street:''
  const place=postal?postcode:name||address
  if(!place)return
  const kind=postal?'Postcode':address&&!name?'Address':settlements.get(p.osm_value)||kinds.get(p.type)||'Place'
  const seen=new Set([key(place)])
  function distinct(value){
    if(!value||seen.has(key(value)))return false
    seen.add(key(value))
    return true
  }
  const city=clean(p.city),region=clean(p.state)||clean(p.county)
  const country=clean(p.country)||clean(p.countrycode)
  const area=[clean(p.locality),clean(p.district),city,region,country].filter(distinct)
  const context=[address||street,postcode].filter(distinct)
  const coords=lat.toFixed(5)+', '+lng.toFixed(5)
  const detail=[...context,...area].join(' · ')||coords
  const nearby=city&&key(city)!==key(place)?city:region
  const subtitle=[nearby,country].filter(s=>s&&key(s)!==key(place)).join(', ')||area[0]||postcode||coords
  return identifyDestination({place,postcode,subtitle,detail,kind,lat,lng},p)
}

// The same road is often returned once per OpenStreetMap way. Retain the
// highest-ranked point on it, rather than averaging points off the roadway.
export function placeMatches(features,query=''){
  const matches=[]
  const items=features.map(destination).filter(Boolean)
  const words=folded(query).split(' ')
  const codes=new Set()
  for(let i=1;i<=words.length;i++){
    codes.add(words.slice(0,i).join(''))
    codes.add(words.slice(-i).join(''))
  }
  const exact=item=>item.kind==='Postcode'&&codes.has(folded(item.postcode).replaceAll(' ',''))
  // Rank before truncating. Keep every country when a code is ambiguous.
  const areas=items.filter(exact)
  for(const item of areas.length?areas:items){
    if(matches.some(other=>{
      if(!!item.landmark!==!!other.landmark)return false
      if(key(item.place)!==key(other.place)||key(item.subtitle)!==key(other.subtitle))return false
      const distance=metresApart(item,other)
      return distance<35||(item.kind==='Road'&&other.kind==='Road'&&distance<2000)
    }))continue
    // A pedestrian ring can share the name of the monument inside it.
    const road=item.landmark?matches.findIndex(m=>m.kind==='Road'&&key(m.place)===key(item.place)&&metresApart(m,item)<350):-1
    if(road===-1)matches.push(item)
    else matches.splice(road,0,item)
    if(matches.length===8)break
  }
  // Some districts, towns or distant road sections share the same postal label.
  const labels=matches.map(m=>[m.kind,m.place,m.detail].join('|'))
  matches.forEach((match,i)=>{
    if(labels.indexOf(labels[i])!==labels.lastIndexOf(labels[i]))
      match.detail+=' · '+match.lat.toFixed(5)+', '+match.lng.toFixed(5)
  })
  return matches
}

// Match the last responses locally on every edit. Only submit longer
// free-text queries to the network after the user has paused typing.
export function canSuggest(text){
  if(/^(?:\d{4,10}|\d{2,5}[- ]\d{2,4})$/.test(text.trim()))return true
  if(!isNameSearch(text)||text.trim().length<3||!/\p{L}/u.test(text))return false
  if(/^[a-z]{1,2}\d[a-z\d]?(?:\d[a-z]{0,2})?$/i.test(text.replace(/\s/g,'')))return false
  return !/^[\d\s+−.,°-]+[nsew]?$/i.test(text)
}

export function suggestions(text,latest=[]){
  const term=folded(text)
  if(!term||!isNameSearch(text))return []
  const words=term.split(' ')
  const matches=[]
  for(const item of [...highlights,...[...cache.values()].reverse().flat()]){
    const names=item.aliases||[item.place]
    if(!names.some(name=>{
      const label=folded(name+' '+item.detail)
      return words.every(w=>label.includes(w))&&words.some(w=>folded(name).includes(w))
    }))continue
    matches.push(item)
  }
  const picks=[]
  for(const item of [...matches.filter(m=>m.aliases),...latest,...matches]){
    if(picks.some(p=>!!p.landmark===!!item.landmark&&folded(p.place)===folded(item.place)&&
      metresApart(p,item)<(item.kind==='Road'?2000:item.kind==='Landmark'?100:35)))continue
    picks.push({...item,query:item.place})
    if(picks.length===8)break
  }
  return picks
}

export async function searchPlaces(raw,signal){
  const query=raw.trim().replace(/\s+/g,' ')
  if(!/[\p{L}\p{N}]/u.test(query))throw Error('Enter a place, road, postcode or coordinates.')
  const id=query.toLowerCase()
  signal.throwIfAborted()
  if(!cache.has(id)){
    const url=new URL(endpoint)
    url.searchParams.set('q',query)
    url.searchParams.set('lang','en')
    url.searchParams.set('limit','15')
    let data,response
    try{
      response=await fetch(url,{
        credentials:'omit',referrerPolicy:'no-referrer',
        signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])
      })
      if(response.ok)data=await response.json()
    }catch(error){
      if(signal.aborted)throw error
    }
    signal.throwIfAborted()
    if(response?.status===429)throw Error('Too many searches. Wait a moment and try again.')
    if(!Array.isArray(data?.features))throw Error('Place search is unavailable. Try again, or enter coordinates or a UK postcode.')
    if(cache.size>=24)cache.delete(cache.keys().next().value)
    cache.set(id,placeMatches(data.features,query))
  }
  const matches=cache.get(id)
  if(!matches.length)throw Error('No matches found. Check the spelling or add a town or country.')
  return matches.map(match=>({...match,query}))
}
