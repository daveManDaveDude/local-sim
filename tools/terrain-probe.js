import {awsElevations,elevations} from '../src/elevations.js'
import {vectors} from '../src/vector.js'
import {sampleGrid,gridSampler,grade,stitch} from '../src/terrain.js'
import {projection} from '../src/stream.js'

const stats=values=>{
  const v=values.map(Math.abs).sort((a,b)=>a-b)
  if(!v.length||!Number.isFinite(v.at(-1)))throw Error('Invalid comparison')
  const round=x=>Math.round(x*1000)/1000
  return {n:v.length,mean:round(v.reduce((x,y)=>x+y,0)/v.length),
    median:round(v[Math.floor(v.length/2)]),p95:round(v[Math.floor(.95*v.length)]),max:round(v.at(-1))}
}

export async function measure(ref){
  const {project,toTile,metres}=projection({lat:50.48,lng:-3.54})
  const tiles=new Map(),loaded=new Map()
  for(const [lon,lat,h,road] of ref){
    const [x,z]=toTile(...project(lon,lat)),i=Math.floor(x),j=Math.floor(z)
    const key=i+'/'+j
    if(!tiles.has(key))tiles.set(key,{i,j,points:[]})
    tiles.get(key).points.push([x-i,z-j,h,road])
  }
  const elevation=elevations(),aws=awsElevations(),vector=vectors()
  const area=[[],[],[]],streets=[[],[],[]],across=[[],[],[]],sources=[]
  try{
    // Load the containing tile first, then stitch any neighbours as in the app.
    for(const {i,j,points} of [...tiles.values()].sort((a,b)=>b.points.length-a.points.length)){
      const [source,old,data]=await Promise.all([elevation.sample(i,j),aws.sample(i,j),vector.sample(i,j,metres)])
      sources.push({i,j,terrain:source.name,zoom:source.zoom,spacing:metres/source.pixels,roads:data.roadSource,release:data.release})
      const grid=sampleGrid(source.sample)
      const samplers=[gridSampler(sampleGrid(old,128)),gridSampler(grid.slice())]
      const adjacent=offsets=>offsets.map(([x,z])=>loaded.get((i+x)+'/'+(j+z)))
      grade(grid,data.roads,metres)
      stitch(grid,adjacent([[-1,0],[1,0],[0,-1],[0,1]]),adjacent([[-1,-1],[1,-1],[-1,1],[1,1]]))
      const sample=gridSampler(grid)
      loaded.set(i+'/'+j,{sample})
      samplers.push(sample)
      for(const [u,v,h,road] of points){
        samplers.forEach((f,k)=>(road?streets:area)[k].push(f(u,v)-h))
      }
      for(const road of data.roads){
        if(road.bridge||road.tunnel||road.w<4||road.label)continue
        for(let a=1;a<road.pts.length;a++){
          const [x,z]=road.pts[a-1],dx=road.pts[a][0]-x,dz=road.pts[a][1]-z
          const length=Math.hypot(dx,dz)*metres
          for(let t=4;t<=length-4;t+=10){
            const u=x+t*dx/length,v=z+t*dz/length
            if(Math.min(u,v,1-u,1-v)*metres<2)continue
            const l=dz*1.5/length,r=-dx*1.5/length
            samplers.forEach((f,k)=>across[k].push(f(u+l,v+r)-f(u-l,v-r)))
          }
        }
      }
    }
    return {sources,order:['previous','ungraded','graded'],area:area.map(stats),streets:streets.map(stats),across:across.map(stats)}
  }finally{elevation.dispose();aws.dispose();vector.dispose()}
}
