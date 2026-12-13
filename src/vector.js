import {VectorTile,classifyRings} from '@mapbox/vector-tile'
import {PbfReader} from 'pbf'
import {spanLengths} from './road-spans.js'
import {fillGaps} from './footprints.js'
import {identifyLandmarks} from './landmarks.js'
import {fitStreets} from './street-width.js'
import {trafficRules} from './road-rules.js'
import {archive} from './archives.js'
import {buildingFallback,rememberBuildings,savedBuildings} from './building-backup.js'

const planet='https://tiles.openfreemap.org/planet'
const zoom=14

// Widths in metres are visual estimates. OpenMapTiles generalises highways
// into classes, especially at the residential end of the network.
const widths={
  motorway:11,trunk:8.4,primary:7.5,secondary:7.2,tertiary:7,
  residential:5.8,living_street:4.8,service:3.6,track:2.6,busway:5.5,
  path:1.45,footway:1.55,steps:1.65,cycleway:2.25,pedestrian:3.7
}

function roadType(p){
  if(p.indoor||p.brunnel==='tunnel'||p.brunnel==='covered')return
  if(p.class==='minor')return p.subclass==='living_street'?'living_street':'residential'
  if(p.class==='path')return ['footway','steps','cycleway','pedestrian'].includes(p.subclass)?p.subclass:'path'
  if(Object.hasOwn(widths,p.class))return p.class
}

function areaType(layer,p){
  if(layer==='water')return 'water'
  if(layer==='park'||p.subclass==='park')return 'park'
  switch(p.class){
    case 'wood':case 'forest':return 'wood'
    case 'farmland':case 'farm':case 'farmyard':case 'orchard':return 'farm'
    case 'park':case 'cemetery':case 'playground':case 'zoo':return 'park'
    case 'sand':case 'beach':return 'sand'
    case 'grass':case 'wetland':case 'pitch':case 'meadow':case 'scrub':return 'grass'
    case 'industrial':case 'railway':case 'garages':case 'quarry':return 'industry'
    case 'residential':case 'retail':case 'commercial':case 'hospital':case 'school':
    case 'university':case 'kindergarten':case 'college':case 'library':case 'stadium':
    case 'bus_station':case 'parking':case 'military':return 'urban'
  }
}

// The tile buffer is intentional. The caller clips to the active map in
// projected metres, so coordinates here may be slightly below 0 or above 1.
function points(line,extent,ring=false){
  const out=[]
  for(const {x,y} of line){
    const u=x/extent,v=y/extent,prev=out.at(-1)
    if(!prev||prev[0]!==u||prev[1]!==v)out.push([u,v])
  }
  if(ring&&out.length&&out[0][0]===out.at(-1)[0]&&out[0][1]===out.at(-1)[1])out.pop()
  return out
}

export function decodeTile(bytes){
  const {layers}=new VectorTile(new PbfReader(bytes))
  const roads=[],buildings=[],areas=[]
  for(const key of ['transportation','transportation_name']){
    const layer=layers[key],label=key==='transportation_name'
    if(!layer)continue
    for(let i=0;i<layer.length;i++){
      const f=layer.feature(i),p=f.properties
      if(f.type!==2)continue
      const kind=roadType(p)
      if(!kind)continue
      const name=String(p.name||p.name_en||p.ref||'').trim()
      if(label&&!name)continue
      const w=p.service==='driveway'?2.9:p.ramp?3.8:
        p.oneway&&kind==='residential'?4.4:widths[kind]
      for(const line of f.loadGeometry()){
        const pts=points(line,f.extent)
        if(pts.length>1)roads.push(label?{pts,kind,w,name,label:true}:{pts,kind,w,name,bridge:p.brunnel==='bridge',level:Number(p.layer)||0,
          oneway:Number(p.oneway)===-1?-1:p.oneway===1||p.oneway==='1'||p.oneway==='yes'||p.junction==='roundabout'?1:0,
          lanes:Number(p.lanes)||undefined,link:!!p.ramp,roundabout:p.junction==='roundabout',driveway:p.service==='driveway',closed:p.access==='no'||p.access==='private'})
      }
    }
  }
  for(const key of ['landuse','park','landcover','water','building']){
    const layer=layers[key],building=key==='building'
    if(!layer)continue
    for(let i=0;i<layer.length;i++){
      const f=layer.feature(i),p=f.properties
      if(f.type!==3||p.hide_3d)continue
      const kind=building?null:areaType(key,p)
      if(!building&&!kind)continue
      // A single feature may contain thousands of disconnected buildings.
      // Associate courtyards with the correct exterior before normalising.
      for(const [outer,...inner] of classifyRings(f.loadGeometry())){
        if(!outer)continue
        const poly=points(outer,f.extent,true)
        if(poly.length<3)continue
        const holes=inner.map(r=>points(r,f.extent,true)).filter(r=>r.length>=3)
        if(building){
          const height=Number.isFinite(p.render_height)&&p.render_height>0?p.render_height:null
          const minHeight=Number.isFinite(p.render_min_height)?p.render_min_height:0
          buildings.push({poly,holes,height,minHeight})
        }else areas.push({poly,holes,kind})
      }
    }
  }
  const landmarks=[],attractions=[]
  const poi=layers.poi
  for(let i=0;i<(poi?.length||0);i++){
    const f=poi.feature(i)
    const kind=f.properties.subclass||f.properties.class
    if(f.type===1&&f.properties.class==='attraction'&&f.properties.name){
      for(const [p] of f.loadGeometry())attractions.push({name:f.properties.name,u:p.x/f.extent,v:p.y/f.extent})
    }
    if(f.type!==1||!['bus_stop','street_lamp','traffic_signals'].includes(kind))continue
    for(const [p] of f.loadGeometry())landmarks.push([p.x/f.extent,p.y/f.extent,kind])
  }
  return {roads,buildings,areas,points:landmarks,attractions}
}

// Resolve the current version once per exploration. Only fetch the tiles
// the caller requests, and never redirect tile requests to another host.
export function vectors(){
  const lifetime=new AbortController()
  const supplement=buildingFallback(lifetime.signal)
  let version,read
  // Reuse nearby road tiles for short trips and bridge reconstruction.
  const roads=new Map()
  function roadTile(x,y){
    const size=2**zoom
    if(y<0||y>=size)return
    x=(x+size)%size
    const key=x+'/'+y
    if(!roads.has(key)){
      const pending=read('transportation',x,y,roadFeatures)
      roads.set(key,pending)
      pending.then(value=>{if(!value&&roads.get(key)===pending)roads.delete(key)},()=>roads.delete(key))
      if(roads.size>10)roads.delete(roads.keys().next().value)
    }
    return roads.get(key)
  }
  async function transportTile(x,y){
    const tile=await roadTile(x,y)
    if(!tile?.data.length)return
    const ids=new Set()
    const limit=AbortSignal.timeout(4000)
    const timeout=new Promise(resolve=>limit.addEventListener('abort',()=>resolve(null),{once:true}))
    const data=await connectedRoads(tile.data,async(dx,dy)=>{
      if(limit.aborted||lifetime.signal.aborted)return
      ids.add(dx+'/'+dy)
      if(ids.size>8)return
      const part=await Promise.race([roadTile(x+dx,y+dy),timeout])
      if(part?.release===tile.release)return part.data
    })
    return {...tile,data}
  }
  function get(url){
    const signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(15000)])
    return fetch(url,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
  }
  async function template(){
    const response=await get(planet)
    if(!response.ok)throw Error('Map catalogue unavailable ('+response.status+')')
    const data=await response.json()
    const pattern=data.tiles?.find(url=>/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w.-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(url))
    if(!pattern||data.maxzoom<zoom)throw Error('Unsupported OpenFreeMap catalogue')
    return pattern
  }
  async function basemap(tx,ty){
    if(![tx,ty].every(v=>Number.isInteger(v)&&v>=0&&v<2**zoom))throw RangeError('Invalid map tile')
    lifetime.signal.throwIfAborted()
    version??=template().catch(err=>{version=undefined;throw err})
    const url=(await version).replace('{z}',zoom).replace('{x}',tx).replace('{y}',ty)
    const response=await get(url)
    if(!response.ok){
      if(response.status===404)version=undefined
      throw Error('Map tile unavailable ('+response.status+')')
    }
    const bytes=await response.arrayBuffer()
    lifetime.signal.throwIfAborted()
    return decodeTile(bytes)
  }
  async function sample(tx,ty,metres){
    // Keep a complete alternative road network if the archive or its
    // release index cannot be read. Never overlay both sets of roads.
    // Fetch each source once. Resolve conflicts in authority order, never
    // in network completion order, before roads, gardens and collisions.
    read??=overtureArchives(lifetime.signal,archive,fetch,async()=>null)
    const budget=new AbortController()
    const tileSignal=AbortSignal.any([lifetime.signal,budget.signal])
    const extras=supplement(zoom,tx,ty,tileSignal).catch(()=>null)
    const [data,transport,buildings]=await Promise.all([
      basemap(tx,ty),transportTile(tx,ty),read('buildings',tx,ty,decodeBuildings)
    ]).catch(error=>{budget.abort();throw error})
    // Give both alternatives their full retries if primary coverage is missing.
    const timer=buildings?.data.extra.length?setTimeout(()=>budget.abort(),4500):null
    const other=await extras
    clearTimeout(timer)
    lifetime.signal.throwIfAborted()
    const tile={...data,roadSource:'OpenFreeMap',buildingRelease:buildings?.release,
      buildingProviders:other?.providers,buildingSource:buildings?.source||other?.source||'base'}
    if(transport?.data.length)Object.assign(tile,{roads:transport.data,roadSource:'Overture',release:transport.release})
    const candidates=(buildings?.data.extra||[]).concat(other?.data.extra||[])
    fillGaps(tile.buildings,candidates,tile.roads)
    tile.landmarks=identifyLandmarks(tile,buildings?.data.anchors||[],tx,ty)
    delete tile.attractions
    if(metres)fitStreets(tile,metres)
    return tile
  }
  return {sample,dispose:()=>lifetime.abort()}
}

// Overture linear references are fractions of the distance travelled.
// Preserve bends, splitting only where a mapped attribute changes.
function rules(json){
  if(!json)return []
  try{const data=JSON.parse(json);return Array.isArray(data)?data:[]}
  catch{return []}
}
function splitRoad({pts,p,kind,name,links},{before=0,after=0}={}){
  const id=p.id
  const access=rules(p.access_restrictions),speeds=rules(p.speed_limits),levels=rules(p.level_rules),turns=rules(p.prohibited_transitions)
  const flags=rules(p.road_flags),sizes=rules(p.width_rules),types=rules(p.road_surface)
  const result=[],dist=[0]
  for(let i=1;i<pts.length;i++)dist.push(dist[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]))
  const length=dist.at(-1)
  if(!length)return result
  const total=before+length+after
  const boundaries=new Set([0,1])
  for(const rule of [...flags,...sizes,...types,...access,...speeds,...levels]){
    for(const f of rule.between||[]){
      const local=(f*total-before)/length
      if(local>1e-8&&local<1-1e-8)boundaries.add(local)
    }
  }
  const stops=[...boundaries].sort((a,b)=>a-b)
  function point(d){
    const i=dist.findIndex(n=>n>=d)
    if(i<=0)return i===0?pts[0]:pts.at(-1)
    const t=(d-dist[i-1])/(dist[i]-dist[i-1])
    return pts[i].map((v,k)=>pts[i-1][k]+t*(v-pts[i-1][k]))
  }
  for(let k=1;k<stops.length;k++){
    const f=stops[k-1],g=stops[k],mid=(before+(f+g)*.5*length)/total
    const active=r=>!r.between||(r.between[0]<=mid&&r.between[1]>=mid)
    const tags=flags.filter(active).flatMap(r=>r.values||[])
    if(tags.includes('is_tunnel')||tags.includes('is_indoor'))continue
    const width=sizes.find(active)?.value
    const measured=Number.isFinite(width)&&width>=.6&&width<=35
    const w=measured?width:p.subclass==='driveway'?2.9:p.subclass==='link'?3.8:widths[kind]
    const line=[point(f*length)]
    for(let i=1;i<pts.length-1;i++)if(dist[i]>f*length&&dist[i]<g*length)line.push(pts[i])
    line.push(point(g*length))
    result.push({pts:line,id,name,kind,w,measured,bridge:tags.includes('is_bridge'),surface:types.find(active)?.value,
      level:levels.find(active)?.value||0,roundabout:tags.includes('is_roundabout'),links,
      link:p.subclass==='link'||tags.includes('is_link'),lanes:Number(p.lanes)||undefined,
      driveway:p.subclass==='driveway'||p.subclass==='parking_aisle',
      ...trafficRules(access.filter(active),speeds.filter(active),turns)})
  }
  return result
}

export function roadFeatures(bytes){
  const {segment:layer,connector}=new VectorTile(new PbfReader(new Uint8Array(bytes))).layers
  const pins=new Map()
  for(let i=0;i<(connector?.length||0);i++){
    const f=connector.feature(i),id=f.properties.id
    const p=f.loadGeometry()[0]?.[0]
    if(id&&p)pins.set(id,[p.x/f.extent,p.y/f.extent,id])
  }
  const roads=[]
  for(let i=0;i<(layer?.length||0);i++){
    const f=layer.feature(i),p=f.properties
    if(f.type!==2||p.subtype!=='road')continue
    let kind=p.class
    if(kind==='unclassified'||kind==='unknown')kind='residential'
    if(kind==='bridleway')kind='path'
    if(!Object.hasOwn(widths,kind))continue
    const name=String(p['@name']||rules(p.routes)[0]?.ref||'').trim()
    // Use the actual connector point. Its fractional position on the full
    // feature is unreliable after the vector tile has clipped the line.
    const links=rules(p.connectors).map(ref=>pins.get(ref.connector_id)).filter(Boolean)
    for(const line of f.loadGeometry()){
      const pts=points(line,f.extent)
      if(pts.length>1)roads.push({pts,p,kind,name,links})
    }
  }
  return roads
}

export function decodeRoads(bytes){
  return roadFeatures(bytes).flatMap(feature=>splitRoad(feature))
}

export async function connectedRoads(features,read){
  const spans=new Map()
  const outside=([x,y])=>x<0||x>1||y<0||y>1
  const jobs=[]
  for(const feature of features){
    const {p,pts}=feature
    if(!p.id||!p.road_flags||!outside(pts[0])&&!outside(pts.at(-1)))continue
    if(!rules(p.road_flags).some(r=>r.between&&r.values?.some(v=>v==='is_bridge'||v==='is_tunnel')))continue
    jobs.push(spanLengths(feature,read).then(lengths=>spans.set(feature,lengths)))
  }
  await Promise.all(jobs)
  return features.flatMap(feature=>splitRoad(feature,spans.get(feature)))
}

export function decodeBuildings(bytes){
  const layer=new VectorTile(new PbfReader(new Uint8Array(bytes))).layers.building
  // A missing PMTiles entry is handled by the reader. An empty response
  // must not masquerade as a successful decode and poison the page cache.
  if(!layer?.length)throw Error('No building layer in Overture tile')
  const extra=[],anchors=[]
  for(let i=0;i<layer.length;i++){
    const f=layer.feature(i),p=f.properties
    if(f.type!==3||p.is_underground)continue
    // The OpenStreetMap representation already includes parts, passages
    // and courtyards. Never add its parent outline over those details.
    if(p['@geometry_source']==='OpenStreetMap'||p.has_parts){
      if(p.has_parts||p['@name']==='London Eye'){
        const ref=rules(p.sources).find(s=>s.provider==='osm')?.record_id?.split('@')[0]
        if(ref)anchors.push({ref,name:p['@name'],poly:points(f.loadGeometry()[0]||[],f.extent,true)})
      }
      continue
    }
    const height=p.height>0?p.height:p.num_floors>0?p.num_floors*3:null
    const minHeight=p.min_height>0?p.min_height:0
    for(const [outer,...inner] of classifyRings(f.loadGeometry())){
      const poly=points(outer,f.extent,true)
      if(poly.length<3)continue
      const holes=inner.map(r=>points(r,f.extent,true)).filter(r=>r.length>=3)
      extra.push({poly,holes,height,minHeight,extra:true,flat:p.roof_shape==='flat'})
    }
  }
  return {extra,anchors}
}

export function overtureArchives(signal,open=archive,request=fetch,rescue=buildingFallback(signal)){
  async function releases(){
    const r=await request('https://stac.overturemaps.org/catalog.json',{
      signal:AbortSignal.any([signal,AbortSignal.timeout(5000)]),credentials:'omit'
    })
    if(!r.ok)throw Error('Overture catalogue unavailable')
    const list=(await r.json()).links.filter(l=>l.rel==='child')
      .map(l=>l.href.match(/(\d{4}-\d{2}-\d{2}\.\d+)\/catalog\.json$/)?.[1]).filter(Boolean)
    return list.sort().reverse().slice(0,2)
  }
  const catalog=releases().catch(()=>[])
  const readers=new Map()
  const primary='https://tiles.overturemaps.org/'
  const mirror='https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles/'
  async function read(theme,x,y,decode){
    const buildings=theme==='buildings'
    const list=await catalog
    signal.throwIfAborted()
    const key=zoom+'/'+x+'/'+y
    for(const release of list){
      for(const host of buildings?[primary,mirror]:[primary]){
        const url=host+release+'/'+theme+'.pmtiles'
        if(!readers.has(url)){
          const reader=open(url,signal)
          readers.set(url,reader.getHeader().then(()=>reader).catch(()=>null))
        }
        const reader=await readers.get(url)
        signal.throwIfAborted()
        if(!reader)continue
        try{
          const tile=await reader.getZxy(zoom,x,y,signal)
          signal.throwIfAborted()
          // A legitimate missing tile is identical on both mirrors.
          if(!tile)break
          const data=decode(tile.data)
          if(buildings)rememberBuildings(key,release,tile.data)
          return {release,data,source:host===primary?'live':'mirror'}
        }catch{signal.throwIfAborted()}
      }
    }
    if(!buildings)return null
    try{return await savedBuildings(key,decode)||await rescue(zoom,x,y)}
    catch(error){
      signal.throwIfAborted()
      console.warn('Additional buildings unavailable',error.message)
      return null
    }
  }
  return read
}
