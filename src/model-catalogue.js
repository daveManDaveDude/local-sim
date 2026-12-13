// 3D Model Repository. Discover by region, never by hardcoded model ID.
// https://3dmr.eu/docs  https://github.com/fossgis/3dmr
import {LoadingManager} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {fitModel,disposeModel} from './model-fit.js'

const host='https://3dmr.eu/api/'
const maxBytes=24*1024*1024
const maxTriangles=350000
async function request(path,signal,budget,timeout){
  const r=await fetch(host+path,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])})
  if(!r.ok||Number(r.headers.get('content-length'))>budget){
    await r.body?.cancel()
    throw Error('Unavailable or oversized model response')
  }
  const stream=r.body.getReader(),chunks=[]
  let size=0
  while(true){
    const {value,done}=await stream.read()
    if(done)break
    size+=value.length
    if(size>budget){await stream.cancel();throw Error('Model size limit')}
    chunks.push(value)
  }
  const bytes=new Uint8Array(size)
  let off=0
  for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.length}
  return bytes
}
const json=async(path,signal)=>JSON.parse(new TextDecoder().decode(await request(path,signal,256*1024,7500)))

// Accept self-contained, static glTF 2 meshes. Neither metadata nor files
// from a contributor are allowed to trigger additional network requests.
export function inspectGLB(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const word=i=>view.getUint32(i,true)
  if(bytes.length<28||bytes.length>maxBytes||word(0)!==0x46546c67||word(4)!==2||
    word(8)!==bytes.length||word(16)!==0x4e4f534a||word(12)>Math.min(bytes.length-28,3000000))throw Error('Invalid GLB')
  const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+word(12))))
  if(doc.buffers?.length!==1||doc.buffers[0].uri||doc.buffers[0].byteLength>bytes.length||
      !doc.nodes?.length||doc.nodes.length>1500||!doc.meshes?.length||doc.meshes.length>800||
      doc.animations?.length||doc.skins?.length||doc.images?.length>64||
      doc.extensionsUsed?.some(k=>!['KHR_materials_unlit','KHR_texture_transform','KHR_mesh_quantization','KHR_materials_specular'].includes(k)))throw Error('Unsupported scene')
  if(doc.images?.some(i=>i.uri||!Number.isInteger(i.bufferView)||!['image/png','image/jpeg','image/webp'].includes(i.mimeType)))throw Error('Unsupported image')
  if(doc.accessors?.some(a=>a.sparse||a.count>maxTriangles*3||a.count<0))throw Error('Unsupported accessor')
  let indices=0,draws=0
  for(const node of doc.nodes){
    if(node.mesh==null)continue
    for(const p of doc.meshes[node.mesh].primitives){
      if((p.mode??4)!==4||p.targets?.length)throw Error('Static triangles required')
      indices+=doc.accessors[p.indices??p.attributes.POSITION].count
      draws++
    }
  }
  if(indices>maxTriangles*3||!indices||draws>500)throw Error('Model complexity limit')
  return Math.floor(indices/3)
}

export async function decodeModel(bytes){
  const triangles=inspectGLB(bytes)
  const manager=new LoadingManager()
  manager.setURLModifier(url=>{
    if(!url.startsWith('blob:'))throw Error('Embedded resources only')
    return url
  })
  const {scene}=await new GLTFLoader(manager).parseAsync(bytes.buffer,'')
  return {scene,triangles}
}

export function usable(info,id){
  return info?.id===id&&Number.isSafeInteger(info.revision)&&info.revision>0&&
    [0,1].includes(info.license)&&typeof info.title==='string'&&!!info.title.trim()&&
    Number.isFinite(info.lat)&&Math.abs(info.lat)<=85.05&&Number.isFinite(info.lon)&&Math.abs(info.lon)<=180
}

export function modelCatalogue(frame,hostScene,hooks){
  const lifetime=new AbortController(),signal=lifetime.signal
  const nearby=new Map(),active=new Map(),progress=new Set(),failed=new Set()
  let current=null,x=0,z=0,busy=0,working=0,unavailable=false
  const distance=m=>Math.hypot(x-m.x,z-m.z)
  function remove(m){
    active.delete(m.id)
    disposeModel(m.root)
  }
  async function install(item){
    let scene
    try{
      const bytes=await request('model/'+item.id+'/'+item.info.revision,signal,maxBytes,20000)
      signal.throwIfAborted()
      if(distance(item)>1900||!hooks.ready(item.x,item.z))return
      const result=await decodeModel(bytes)
      scene=result.scene
      if(signal.aborted||distance(item)>1900||!hooks.ready(item.x,item.z))return
      const model=fitModel(item,scene,hooks.neighbours(),hooks.height)
      model.triangles=result.triangles
      if(model.triangles+[...active.values()].reduce((s,a)=>s+a.triangles,0)>700000)throw Error('Scene complexity limit')
      active.set(item.id,model)
      hostScene.add(model.root)
      scene=null
      hooks.refresh()
    }catch(e){
      if(!signal.aborted){
        failed.add(item.id)
        console.warn('Landmark unavailable',item.id,e.message)
      }
    }finally{
      if(scene)disposeModel(scene)
      progress.delete(item.id)
      working--
      pump()
      if(!signal.aborted)hooks.changed()
    }
  }
  function pump(){
    if(signal.aborted)return
    for(const item of [...nearby.values()].sort((a,b)=>distance(a)-distance(b))){
      if(working>=2||active.size+working>=8)break
      if(active.has(item.id)||failed.has(item.id)||progress.has(item.id)||distance(item)>1500||!hooks.ready(item.x,item.z))continue
      progress.add(item.id)
      working++
      install(item)
    }
  }
  async function search(area){
    busy++
    const [lon,lat]=frame.position(area.x,area.z)
    try{
      // Search around a rounded point, once per kilometre travelled. Two
      // metadata workers keep dense cities from producing a request burst.
      const ids=await json('search/'+lat.toFixed(3)+'/'+lon.toFixed(3)+'/2700',signal)
      if(!Array.isArray(ids))throw Error('Bad model catalogue')
      const queue=[...new Set(ids)].filter(i=>Number.isSafeInteger(i)&&i>0&&!nearby.has(i)).slice(0,50)
      async function worker(){
        while(queue.length&&!signal.aborted&&area===current){
          const id=queue.shift()
          try{
            const info=await json('info/'+id,signal)
            if(!usable(info,id)||area!==current)continue
            const [east,south]=frame.project(info.lon,info.lat)
            if(Math.hypot(east-area.x,south-area.z)>3000)continue
            nearby.set(id,{x:east,z:south,id,info,name:info.title.trim().slice(0,110)})
            pump()
          }catch{if(!signal.aborted)unavailable=true}
        }
      }
      await Promise.all([worker(),worker()])
    }catch{if(!signal.aborted&&area===current)unavailable=true}
    finally{busy--;if(!signal.aborted)hooks.changed()}
  }
  function around(east,south){
    x=east;z=south
    let removed=false
    for(const m of active.values())if(distance(m)>1900||!hooks.ready(m.x,m.z)){remove(m);removed=true}
    if(removed)hooks.refresh()
    if(!current||distance(current)>1000){
      for(const [id,m] of nearby)if(distance(m)>4000)nearby.delete(id)
      failed.clear()
      unavailable=false
      current={x,z}
      search(current)
    }
    pump()
  }
  function dispose(){
    lifetime.abort()
    for(const m of active.values())remove(m)
    nearby.clear()
  }
  return {around,pump,dispose,all:()=>Array.from(active.values()),
    status:()=>({busy:busy+working,failed:unavailable||failed.size>0})}
}
