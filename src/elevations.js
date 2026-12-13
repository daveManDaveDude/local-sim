import {globalGround} from './surface-model.js'
import {archive} from './archives.js'

// Mapzen Terrain Tiles on AWS, Web Mercator XYZ. Source and attribution:
// https://registry.opendata.aws/terrain-tiles/
// https://github.com/tilezen/joerd/blob/master/docs/attribution.md
const source='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/'
const size=256,span=size/4 // Four z14 tiles across one z12 terrain tile.
const margin=.04,pad=Math.ceil(span*margin+.5),stride=span+2*pad
const limit=16 // 4 MiB of decoded elevations, shared by all active map tiles.

async function awsImage(x,y,signal){
  const response=await fetch(source+x+'/'+y+'.png',{signal})
  if(!response.ok)throw new Error('Terrain unavailable ('+response.status+')')
  return terrarium(await response.blob(),size,signal)
}

// Terrarium encodes metres in the RGB bytes. Colour correction or a lossy
// image conversion here would change the ground height by hundreds of metres.
export async function terrarium(blob,size,signal){
  const bitmap=await createImageBitmap(blob,{
    colorSpaceConversion:'none',premultiplyAlpha:'none'
  })
  try{
    signal.throwIfAborted()
    if(bitmap.width!==size||bitmap.height!==size)throw new Error('Unexpected terrain tile size')
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(size,size):document.createElement('canvas')
    canvas.width=canvas.height=size
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(bitmap,0,0)
    const rgba=ctx.getImageData(0,0,size,size).data
    const heights=new Float32Array(size*size)
    for(let i=0,j=0;i<heights.length;i++,j+=4){
      heights[i]=rgba[j]*256+rgba[j+1]+rgba[j+2]/256-32768
    }
    return heights
  }finally{bitmap.close()}
}

function sampler(grid){
  // Heights refer to pixel centres. Neighbouring map tiles therefore sample
  // the same two pixels on either side of each boundary, even across PNGs.
  const pixel=t=>pad-.5+span*Math.max(-margin,Math.min(1+margin,t))
  return (u,v)=>{
    const x=pixel(u),y=pixel(v)
    const a=Math.floor(x),b=Math.floor(y),i=a+b*stride
    const fx=x-a,fy=y-b
    const top=grid[i]+fx*(grid[i+1]-grid[i])
    const bottom=grid[i+stride]+fx*(grid[i+stride+1]-grid[i+stride])
    return top+fy*(bottom-top)
  }
}

export function awsElevations(){
  const cache=new Map(),pending=new Map()
  const lifetime=new AbortController()
  function load(x,y){
    const key=x+','+y
    if(cache.has(key)){
      const data=cache.get(key)
      cache.delete(key)
      cache.set(key,data)
      return data
    }
    if(pending.has(key))return pending.get(key)
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(new DOMException('Terrain request timed out','TimeoutError')),10000)
    const abort=()=>controller.abort()
    lifetime.signal.addEventListener('abort',abort,{once:true})
    const request=awsImage(x,y,controller.signal).then(data=>{
      controller.signal.throwIfAborted()
      cache.set(key,data)
      if(cache.size>limit)cache.delete(cache.keys().next().value)
      return data
    }).finally(()=>{
      clearTimeout(timer)
      lifetime.signal.removeEventListener('abort',abort)
      pending.delete(key)
    })
    pending.set(key,request)
    return request
  }
  async function sample(tx,ty){
    lifetime.signal.throwIfAborted()
    if(!Number.isInteger(tx)||!Number.isInteger(ty))throw new TypeError('Expected integer z14 tile coordinates')
    // Copy only the needed subregion plus a halo. Returned samplers do not
    // retain full 256×256 source tiles after they leave the shared LRU.
    const grid=new Float32Array(stride*stride)
    const left=tx*span-pad,top=ty*span-pad
    const jobs=[]
    async function copy(x,y){
      const data=await load((x+4096)%4096,Math.max(0,Math.min(4095,y)))
      const dx=x*size-left,dy=y*size-top
      const start=Math.max(0,-dx),end=Math.min(size,stride-dx)
      for(let j=Math.max(0,-dy);j<Math.min(size,stride-dy);j++){
        grid.set(data.subarray(j*size+start,j*size+end),(j+dy)*stride+dx+start)
      }
    }
    for(let y=Math.floor(top/size);y*size<top+stride;y++)
      for(let x=Math.floor(left/size);x*size<left+stride;x++)jobs.push(copy(x,y))
    await Promise.all(jobs)
    lifetime.signal.throwIfAborted()
    return sampler(grid)
  }
  function dispose(){
    lifetime.abort()
    cache.clear()
    pending.clear()
  }
  return {sample,dispose}
}

// The regional archives are indexed by their z6 slippy-map coordinates.
// Read a maximum of four 512 px images per z14 scenery tile. The child
// quadrants share one raster so interpolation also crosses image boundaries.
function raster(images,zoom,tx,ty){
  const side=zoom===15?1024:512,scale=2**(zoom-14)
  const ox=512*(tx*scale%1),oy=512*(ty*scale%1)
  const value=(x,y)=>{
    const image=images[(x>>9)+(y>>9)*2]
    return image[(x&511)+512*(y&511)]
  }
  return bilinear(value,side,ox,oy,scale*512)
}
function bilinear(value,side,ox,oy,width){
  return (u,v)=>{
    const x=Math.min(side-1,Math.max(0,ox+u*width-.5))
    const y=Math.min(side-1,Math.max(0,oy+v*width-.5))
    const a=Math.floor(x),b=Math.floor(y),c=Math.min(a+1,side-1),d=Math.min(b+1,side-1)
    const top=value(a,b)*(1-x+a)+value(c,b)*(x-a)
    const bottom=value(a,d)*(1-x+a)+value(c,d)*(x-a)
    return top*(1-y+b)+bottom*(y-b)
  }
}

export function elevations(){
  const lifetime=new AbortController(),signal=lifetime.signal
  const regions=new Map(),coarse=new Map(),backup=awsElevations()
  async function region(tx,ty){
    const key='6-'+(tx>>8)+'-'+(ty>>8)
    if(!regions.has(key)){
      if(regions.size>=6)regions.delete(regions.keys().next().value)
      regions.set(key,archive('https://download.mapterhorn.com/'+key+'.pmtiles',signal))
    }
    const reader=regions.get(key)
    const header=await reader.getHeader()
    for(let zoom=Math.min(15,header.maxZoom);zoom>=13;zoom--){
      const count=zoom===15?4:1
      const x=Math.floor(tx*2**(zoom-14)),y=Math.floor(ty*2**(zoom-14))
      const images=await Promise.all(Array.from({length:count},async(_,k)=>{
        const tile=await reader.getZxy(zoom,x+k%2,y+(k>>1),signal)
        if(!tile)return null
        return terrarium(new Blob([tile.data],{type:'image/webp'}),512,signal)
      }))
      if(images.every(Boolean))return {sample:raster(images,zoom,tx,ty),name:'Mapterhorn',zoom,pixels:512*2**(zoom-14)}
    }
  }
  async function globalImage(x,y){
    if(y<0||y>=4096)throw Error('Outside Web Mercator')
    const key=x+'/'+y
    if(!coarse.has(key)){
      if(coarse.size>=8)coarse.delete(coarse.keys().next().value)
      const job=fetch('https://tiles.mapterhorn.com/12/'+key+'.webp',{
        signal:AbortSignal.any([signal,AbortSignal.timeout(6000)]),credentials:'omit'
      }).then(async r=>{
        if(!r.ok)throw Error('Global terrain unavailable')
        return terrarium(await r.blob(),512,signal)
      }).catch(e=>{coarse.delete(key);throw e})
      coarse.set(key,job)
    }
    return coarse.get(key)
  }
  async function globalTile(tx,ty){
    const {heights,side,border}=await globalGround(tx,ty,globalImage)
    signal.throwIfAborted()
    const sample=bilinear((x,y)=>heights[y*side+x],side,border,border,128)
    return {sample,name:'Mapterhorn',zoom:12,pixels:128}
  }
  async function sample(tx,ty){
    signal.throwIfAborted()
    try{
      const high=await region(tx,ty)
      if(high)return high
    }catch{signal.throwIfAborted()}
    try{return await globalTile(tx,ty)}
    catch{signal.throwIfAborted()}
    return {sample:await backup.sample(tx,ty),name:'Mapzen',zoom:12,pixels:64}
  }
  function dispose(){
    lifetime.abort()
    backup.dispose()
    regions.clear()
    coarse.clear()
  }
  return {sample,dispose}
}
