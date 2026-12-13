import {clamp} from './geo.js'

// A z14 scene tile has two by two z15, 512 px elevation images.
// All heights, including the camera and road furniture, follow this grid.
export const resolution=1024
const stride=resolution+1
const mix=(a,b,t)=>a+(b-a)*t
const smooth=t=>t*t*(3-2*t)

export function gridSampler(grid){
  const stride=Math.sqrt(grid.length),n=stride-1
  return (u,v)=>{
    const x=clamp(u,0,1)*n,z=clamp(v,0,1)*n
    const a=Math.min(n-1,Math.floor(x)),b=Math.min(n-1,Math.floor(z))
    const i=a+b*stride,dx=x-a,dz=z-b
    // Match the exact triangle diagonal used by the high-detail patch.
    return dx+dz<1?grid[i]+(grid[i+1]-grid[i])*dx+(grid[i+stride]-grid[i])*dz:
      grid[i+stride+1]+(grid[i+stride]-grid[i+stride+1])*(1-dx)+(grid[i+1]-grid[i+stride+1])*(1-dz)
  }
}

export function sampleGrid(source,n=resolution){
  const grid=new Float32Array((n+1)**2)
  for(let z=0,k=0;z<=n;z++)for(let x=0;x<=n;x++)grid[k++]=source(x/n,z/n)
  return grid
}

// Sample along arc length. A local linear fit with Gaussian weights follows
// an actual hill right to the ends of a street, including short junction arms.
function profile(road,metres,sample){
  const pts=road.pts
  const dist=[0]
  for(let i=1;i<pts.length;i++){
    const [x,z]=pts[i],p=pts[i-1]
    dist.push(dist[i-1]+metres*Math.hypot(p[0]-x,p[1]-z))
  }
  const len=dist.at(-1)
  if(len<1)return
  const n=Math.ceil(len/2),step=len/n
  const y=new Float64Array(n+1),heights=new Float64Array(n+1)
  for(let k=0,i=1;k<=n;k++){
    const d=k*step
    while(i<pts.length-1&&dist[i]<d)i++
    const f=(d-dist[i-1])/(dist[i]-dist[i-1]||1)
    const [ax,az]=pts[i-1],[bx,bz]=pts[i]
    const x=mix(ax,bx,f),z=mix(az,bz,f)
    const w=Math.min(road.w*.24,1.55)/(metres*Math.hypot(bx-ax,bz-az)||1)
    const a=(bz-az)*w,b=(ax-bx)*w
    const left=sample(x-a,z-b),right=sample(x+a,z+b),centre=sample(x,z)
    y[k]=clamp(centre,Math.min(left,right),Math.max(left,right))
  }
  const major=['motorway','trunk','primary'].includes(road.kind)
  const sigma=Math.max(step,Math.min(len/3,major?16:road.w>=5?7:4))
  const reach=Math.ceil(sigma*2.8/step)
  const kernel=Float64Array.from({length:reach+1},(_,j)=>Math.exp(-.5*(j*step/sigma)**2))
  for(let k=0;k<=n;k++){
    let mass=0,sum=0,offset=0,product=0,square=0
    for(let j=Math.max(0,k-reach);j<=Math.min(n,k+reach);j++){
      const dx=j-k,w=kernel[Math.abs(dx)]
      const h=j&&j<n?clamp(y[j],Math.min(y[j-1],y[j+1])-.12,Math.max(y[j-1],y[j+1])+.12):y[j]
      mass+=w
      sum+=w*h
      offset+=w*dx
      product+=w*h*dx
      square+=w*dx*dx
    }
    const slope=(mass*product-offset*sum)/(mass*square-offset*offset||1)
    heights[k]=(sum-offset*slope)/mass
  }
  return {dist,at(d){
    const p=clamp(d/step,0,n)
    const k=Math.min(n-1,Math.floor(p))
    return mix(heights[k],heights[k+1],p-k)
  }}
}

// Form one road bed per feature. A bend is only counted once per vertex,
// and intersections combine all roads independently of their input order.
export function grade(grid,roads,metres){
  const sample=gridSampler(grid)
  const scale=metres/resolution
  const weight=new Float32Array(grid.length),target=new Float32Array(grid.length)
  const strength=new Float32Array(grid.length),nearest=new Float32Array(grid.length)
  const desired=new Float32Array(grid.length),indices=[]
  for(const road of roads){
    if(road.label||road.bridge||road.tunnel||road.w<2.6||road.kind==='steps')continue
    const line=profile(road,metres,sample)
    if(!line)continue
    const radius=road.w/2+(road.w>=4?.85:.35)
    const reach=(radius+8)/scale
    for(let i=1;i<road.pts.length;i++){
      const ax=road.pts[i-1][0]*resolution,az=road.pts[i-1][1]*resolution
      const bx=road.pts[i][0]*resolution,bz=road.pts[i][1]*resolution
      const dx=bx-ax,dz=bz-az,l2=dx*dx+dz*dz
      if(!l2)continue
      const x0=Math.max(0,Math.ceil(Math.min(ax,bx)-reach))
      const x1=Math.min(resolution,Math.floor(Math.max(ax,bx)+reach))
      const z0=Math.max(0,Math.ceil(Math.min(az,bz)-reach))
      const z1=Math.min(resolution,Math.floor(Math.max(az,bz)+reach))
      for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
        const t=clamp(((x-ax)*dx+(z-az)*dz)/l2,0,1)
        const u=x-ax-dx*t,v=z-az-dz*t,d2=u*u+v*v
        if(d2>reach*reach)continue
        const k=z*stride+x
        if(nearest[k]&&nearest[k]<=d2+1)continue
        if(!nearest[k])indices.push(k)
        nearest[k]=d2+1
        desired[k]=line.at(mix(line.dist[i-1],line.dist[i],t))
      }
    }
    for(const k of indices){
      const d=Math.sqrt(Math.max(0,nearest[k]-1))*scale
      nearest[k]=0
      const h=desired[k],blend=clamp(2*Math.abs(h-grid[k])+1.4,2.4,8)
      if(d>=radius+blend)continue
      const influence=1-smooth(clamp((d-radius)/blend,0,1))
      const w=influence/(1+(d/radius)**2)
      strength[k]=Math.max(strength[k],influence)
      weight[k]+=w
      target[k]+=h*w
    }
    indices.length=0
  }
  for(let i=0;i<grid.length;i++)if(weight[i])grid[i]=mix(grid[i],target[i]/weight[i],strength[i])
  return grid
}

// Preserve the edge that is already on screen. Distribute only its residual
// over the first few metres. At corners adjacent borders share one height.
export function stitch(grid,neighbours,diagonals=[]){
  const n=resolution,band=12
  const edges=neighbours.map((tile,k)=>{
    if(!tile)return null
    const delta=new Float32Array(stride)
    for(let i=0;i<=n;i++){
      const x=k===0?0:k===1?n:i,z=k===2?0:k===3?n:i
      delta[i]=tile.sample(k<2?1-x/n:x/n,k>=2?1-z/n:z/n)-grid[x+z*stride]
    }
    return delta
  })
  for(let j=0;j<4;j++){
    const x=j%2,z=j>>1
    const corner=x*n+z*n*stride
    const tile=diagonals[j]
    if(!edges[x]&&!edges[2+z]&&tile){
      const d=tile.sample(1-x,1-z)-grid[corner]
      for(let b=0;b<band;b++)for(let a=0;a<band;a++){
        grid[corner+(x?-a:a)+(z?-b:b)*stride]+=d*smooth(1-a/band)*smooth(1-b/band)
      }
    }
  }
  for(let k=0;k<4;k++){
    const delta=edges[k]
    if(!delta)continue
    for(let i=0;i<=n;i++)for(let d=0;d<band;d++){
      const x=k===0?d:k===1?n-d:i,z=k===2?d:k===3?n-d:i
      let correction=delta[i]
      if(k>=2&&i<band&&edges[0])correction-=delta[0]*smooth(1-i/band)
      if(k>=2&&n-i<band&&edges[1])correction-=delta[n]*smooth(1-(n-i)/band)
      grid[x+z*stride]+=correction*smooth(1-d/band)
    }
  }
  return grid
}
