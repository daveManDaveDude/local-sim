import {VectorTile,classifyRings} from '@mapbox/vector-tile'
import {PbfReader} from 'pbf'
import {groupedArchive} from './archives.js'

const recent=new Map()
const budget=12*1024*1024
let used=0

// Store bytes, not mutated scene geometry. Re-run duplicate, terrain and
// landmark checks against today's basemap on every visit. Page lifetime only.
export function rememberBuildings(key,release,bytes){
  if(!bytes.byteLength||bytes.byteLength>budget)return
  const previous=recent.get(key)
  if(previous?.release>release)return
  if(previous){
    used-=previous.bytes.byteLength
    recent.delete(key)
  }
  recent.set(key,{release,bytes})
  used+=bytes.byteLength
  while(used>budget||recent.size>96){
    const oldest=recent.keys().next().value
    used-=recent.get(oldest).bytes.byteLength
    recent.delete(oldest)
  }
}

export async function savedBuildings(key,decode){
  const cached=recent.get(key)
  if(cached)return {release:cached.release,source:'session',data:decode(cached.bytes)}
  return null
}

// Both archives use Web Mercator XYZ. VIDA covers areas without height
// measurements. Milleleaf provides newer Overture outlines with heights.
// Share the index across all tiles on a trip, including healthy primary tiles.
const indexURL='https://huggingface.co/datasets/milleleaf/world-buildings/resolve/main/index.json'
const globalURL='https://data.source.coop/vida/google-microsoft-osm-open-buildings/pmtiles/goog_msft_osm.pmtiles'
const regionURL=/^https:\/\/huggingface\.co\/buckets\/(?:milleleaf|alreadyopen)\/world-buildings\/resolve\/v\/[\w.-]+\/[\w.-]+\.pmtiles$/

function intersects([w,s,e,n],z,x,y){
  const size=2**z
  const lat=j=>Math.atan(Math.sinh(Math.PI*(1-2*j/size)))*180/Math.PI
  return (x+1)*360/size-180>w&&x*360/size-180<e&&lat(y)>s&&lat(y+1)<n
}

function decodePart(bytes,regional,scale,dx,dy,records){
  const layers=new VectorTile(new PbfReader(new Uint8Array(bytes))).layers
  const layer=regional?layers.buildings:layers.goog_msft_osm_building_footprints
  for(let i=0;i<(layer?.length||0);i++){
    const f=layer.feature(i),p=f.properties
    if(f.type!==3||p.has_parts||p.is_underground||p.min_height>0||p.bf_source==='osm')continue
    if(regional&&p.type&&p.type!=='building')continue
    const project=ring=>ring.slice(0,-1).map(q=>[(dx+q.x/f.extent)/scale,(dy+q.y/f.extent)/scale])
    const pieces=[]
    let area=0
    for(const [outer,...inner] of classifyRings(f.loadGeometry())){
      const poly=project(outer)
      if(poly.length<3)continue
      for(let i=0,j=poly.length-1;i<poly.length;j=i++)
        area+=poly[j][0]*poly[i][1]-poly[j][1]*poly[i][0]
      const height=p.height>0&&p.height<1100?p.height:null
      pieces.push({poly,holes:inner.map(project).filter(r=>r.length>2),height,
        minHeight:0,extra:true,provider:regional?'Milleleaf':'VIDA',flat:p.roof_shape==='flat'})
    }
    // A house crossing a child tile boundary may appear in both buffers.
    // Prefer the more complete geometry before testing against the basemap.
    const id=p.id||p.geohash||f
    if(pieces.length&&(!records.has(id)||records.get(id).area<Math.abs(area)))
      records.set(id,{area:Math.abs(area),pieces})
  }
}

export function buildingFallback(signal,open=groupedArchive,request=fetch){
  const readers=new Map()
  let index
  async function retry(operation){
    try{return await operation()}
    catch(error){
      signal.throwIfAborted()
      if(error.permanent)throw error
      await new Promise(resolve=>setTimeout(resolve,300))
      signal.throwIfAborted()
      return operation()
    }
  }
  async function regions(){
    const response=await request(indexURL,{credentials:'omit',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal,AbortSignal.timeout(8500)])})
    if(!response.ok)throw Object.assign(Error('Building region index unavailable'),
      {permanent:response.status>=400&&response.status<500})
    const data=await response.json()
    return data.regions.filter(r=>r.source==='overture'&&regionURL.test(r.tiles)&&
      r.bbox?.length===4&&r.bbox.every(Number.isFinite))
  }
  function getReader(url){
    if(!readers.has(url)){
      const reader=open(url,signal)
      readers.set(url,reader.getHeader().then(h=>({reader,max:h.maxZoom})).catch(error=>{
        readers.delete(url)
        throw error
      }))
    }
    return readers.get(url)
  }
  async function load(url,z,x,y,regional,tileSignal){
    tileSignal.throwIfAborted()
    const {max}=await retry(()=>getReader(url))
    const level=regional?Math.min(z+2,max):Math.min(z,max)
    const scale=2**(level-z)
    const records=new Map()
    let pending=[]
    for(let i=Math.floor(x*scale);i<(x+1)*scale;i++)for(let j=Math.floor(y*scale);j<(y+1)*scale;j++){
      pending.push([i,j])
    }
    // A failed directory can remain in the PMTiles reader. Reopen it and
    // retry only missing child requests together so their ranges still merge.
    for(let attempt=0;attempt<2;attempt++){
      tileSignal.throwIfAborted()
      const handle=getReader(url)
      const {reader}=await handle
      const jobs=pending.map(async([i,j])=>{
        const tile=await reader.getZxy(level,i,j,tileSignal)
        if(tile)decodePart(tile.data,regional,scale,i-x*scale,j-y*scale,records)
      })
      const results=await Promise.allSettled(jobs)
      tileSignal.throwIfAborted()
      pending=pending.filter((_,i)=>results[i].status==='rejected')
      if(!pending.length)break
      if(readers.get(url)===handle)readers.delete(url)
      if(!attempt)await new Promise(resolve=>setTimeout(resolve,300))
      signal.throwIfAborted()
    }
    return Array.from(records.values()).flatMap(r=>r.pieces)
  }
  async function localRegions(z,x,y,tileSignal){
    // Share in-flight lookups, but never keep a rejected index for the trip.
    index??=retry(regions).catch(error=>{
      if(!error.permanent)index=null
      throw error
    })
    const matches=(await index).filter(r=>intersects(r.bbox,z,x,y))
    const chunks=await Promise.allSettled(matches.map(r=>load(r.tiles,z,x,y,true,tileSignal)))
    return chunks.flatMap(r=>r.value||[])
  }
  return async (z,x,y,tileSignal=signal)=>{
    tileSignal.throwIfAborted()
    // A slow optional archive must not block an otherwise complete street.
    // Keep results from either service that finished before the cutoff.
    const stop=new Promise(resolve=>tileSignal.addEventListener('abort',()=>resolve([]),{once:true}))
    const [region,world]=await Promise.allSettled([
      Promise.race([localRegions(z,x,y,tileSignal),stop]),
      Promise.race([load(globalURL,z,x,y,false,tileSignal),stop])
    ])
    signal.throwIfAborted()
    const extra=[...region.value||[],...world.value||[]]
    if(!extra.length)return null
    const providers=[region.value?.length&&'Milleleaf',world.value?.length&&'VIDA'].filter(Boolean)
    return {source:'alternate',providers:providers.join(' and '),data:{extra,anchors:[]}}
  }
}
