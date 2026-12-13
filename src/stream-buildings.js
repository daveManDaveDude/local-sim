import * as T from 'three'
import {contains} from './geo.js'

// Four batches at most per tile, independent of the number of houses and
// storeys. Flat shading lets adjacent roof slopes share positions at the ridge.
class Batch{
  constructor(capacity,walls=false){
    this.stride=walls?8:5
    this.vertices=new Float32Array(capacity*this.stride)
    this.indices=new Uint32Array(capacity*2)
    this.count=this.used=0
  }
  vertex(x,y,z,u,v,style,floors,edge){
    const i=this.count*this.stride
    if(i===this.vertices.length){
      const next=new Float32Array(i*2)
      next.set(this.vertices)
      this.vertices=next
    }
    const a=this.vertices
    a[i]=x;a[i+1]=y;a[i+2]=z;a[i+3]=u;a[i+4]=v
    if(this.stride===8){a[i+5]=style;a[i+6]=floors;a[i+7]=edge}
    return this.count++
  }
  tri(a,b,c){
    if(this.used+3>this.indices.length){
      const next=new Uint32Array(this.indices.length*2)
      next.set(this.indices)
      this.indices=next
    }
    this.indices[this.used++]=a
    this.indices[this.used++]=b
    this.indices[this.used++]=c
  }
  add(group,map,color,tex){
    if(!this.used)return
    const g=new T.BufferGeometry()
    const buffer=new T.InterleavedBuffer(this.vertices.slice(0,this.count*this.stride),this.stride)
    g.setAttribute('position',new T.InterleavedBufferAttribute(buffer,3,0))
    g.setAttribute('uv',new T.InterleavedBufferAttribute(buffer,2,3))
    if(tex)g.setAttribute('panel',new T.InterleavedBufferAttribute(buffer,3,5))
    const indices=this.indices.subarray(0,this.used)
    g.setIndex(new T.BufferAttribute(this.count<=65535?new Uint16Array(indices):indices.slice(),1))
    const material=new T.MeshLambertMaterial({map,color,flatShading:true,shadowSide:T.DoubleSide})
    if(tex)facades(material,tex)
    const mesh=new T.Mesh(g,material)
    mesh.castShadow=mesh.receiveShadow=true
    group.add(mesh)
  }
}

// Repeat the top floor of each 3x3 atlas cell above the ground-floor pair.
// Explicit texture gradients prevent a blurry stripe at the repeat boundary.
function facades(material,tex){
  material.onBeforeCompile=shader=>{
    shader.uniforms.stucco={value:tex.concrete}
    shader.uniforms.masonry={value:tex.brick}
    shader.vertexShader='attribute vec3 panel; varying vec3 vPanel;\n'+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\n vPanel=panel;')
    shader.fragmentShader='uniform sampler2D stucco, masonry; varying vec3 vPanel;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        float style=floor(vPanel.x+.5), cell=mod(style,9.);
        vec2 pos=vMapUv;
        vec2 dx=dFdx(pos),dy=dFdy(pos);
        vec3 surface;
        if(style<0. || pos.y<0. || pos.y>vPanel.y){
          vec2 scale=vec2(1.8,1.);
          surface=style<0. ?
            textureGrad(masonry,pos*scale,dx*scale,dy*scale).rgb*1.3 :
            textureGrad(stucco,pos*scale,dx*scale,dy*scale).rgb*vec3(1.28,1.17,1.05);
        }else{
          bool upper=style>=9. || pos.y>=2. || vPanel.y<1.5;
          float row=upper?.182+.139*fract(pos.y):.012+.1605*pos.y;
          vec2 uv=vec2((mod(cell,3.)+.027+.957*fract(pos.x))/3.,
                       (2.-floor(cell/3.))/3.+row);
          vec2 scale=vec2(.319,upper?.139:.1605);
          surface=textureGrad(map,uv,dx*scale,dy*scale).rgb;
        }
        float edge=vPanel.z;
        surface*=mix(.6,1.,smoothstep(0.,.55,edge));
        if(edge<.18) surface=edge<.09?vec3(.045):vec3(.68,.65,.60);
        diffuseColor.rgb*=surface;
      `)
  }
}

function signedArea(ring){
  let sum=0
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    sum+=ring[j][0]*ring[i][1]-ring[i][0]*ring[j][1]
  }
  return sum*.5
}

const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const quad=[[0,1,2],[2,3,0]]
const contour=ring=>ring.map(p=>new T.Vector2(p[0],p[1]))
function triangulate(poly,holes){
  if(!holes.length&&poly.length===4&&cross(poly[0],poly[1],poly[2])*cross(poly[2],poly[3],poly[0])>0)return quad
  return T.ShapeUtils.triangulateShape(contour(poly),holes.map(contour))
}

// Open map building parts can start several storeys above the mapped roof
// below them. Join only overlapping sections, leaving actual passages open.
export function joinStoreys(buildings,height){
  const raised=buildings.filter(b=>b.minHeight>0)
  if(!raised.length)return
  const cells=new Map()
  const key=(x,z)=>Math.floor(x/32)*200000+Math.floor(z/32)
  for(const b of buildings){
    if(!b.height)continue
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity,sum=0
    for(const [x,z] of b.poly){
      x0=Math.min(x0,x);x1=Math.max(x1,x)
      z0=Math.min(z0,z);z1=Math.max(z1,z)
      sum+=height(x,z)
    }
    const section={b,top:sum/b.poly.length+b.height}
    for(let i=Math.floor(x0/32);i<=Math.floor(x1/32);i++)
      for(let j=Math.floor(z0/32);j<=Math.floor(z1/32);j++){
        const k=key(i*32,j*32)
        if(!cells.has(k))cells.set(k,[])
        cells.get(k).push(section)
      }
  }
  for(const part of raised){
    let base=-Infinity
    for(const [x,z] of part.poly){
      for(const {b,top} of cells.get(key(x,z))||[]){
        if(b.minHeight>=part.minHeight||top<=base)continue
        if(contains(b.poly,x,z)&&!b.holes?.some(r=>contains(r,x,z)))base=top
      }
    }
    if(Number.isFinite(base))part.support=base
  }
}

export function profile(building,height){
  const {poly,holes=[]}=building
  const area=Math.abs(signedArea(poly))
  if(poly.length<3||area<.1)return null
  const origin=poly[0]
  let longest=0,dx=0,dz=0,ground=0,lowest=Infinity
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const [x,z]=poly[i],a=x-poly[j][0],b=z-poly[j][1]
    const y=height(x,z)
    lowest=Math.min(lowest,y)
    ground+=y
    if(a*a+b*b>longest){longest=a*a+b*b;dx=a;dz=b}
  }
  ground/=poly.length
  dx/=Math.sqrt(longest);dz/=Math.sqrt(longest)
  const across=([x,z])=>(z-origin[1])*dx-(x-origin[0])*dz
  let lo=0,hi=0
  for(const p of poly){const d=across(p);lo=Math.min(lo,d);hi=Math.max(hi,d)}
  const width=hi-lo,mid=(hi+lo)*.5
  const seed=(Math.imul(Math.round(origin[0]*16),73856093)^Math.imul(Math.round(origin[1]*16),19349663))>>>0
  const raised=Math.max(0,building.minHeight||0)
  const h=building.extra&&building.height?Math.max(building.height,area>=35?3.05:2.15):building.height
  // The tile source assigns nominal heights to unmeasured footprints.
  // Keep explicit heights including the base clearance of elevated parts.
  const nominal=!raised&&(!h||!building.extra&&(h===5||h===6))
  const shed=(nominal||building.extra)&&(area<19||width<3)
  const pitch=!building.flat&&!raised&&!holes.length&&!shed&&width>3&&width<20&&area<640&&(nominal||h>=(building.extra?3.35:4.5)&&h<=13)
  const rise=pitch?Math.min(width*.245,3.15,nominal?3.15:h*.25):0
  const bottom=raised?Math.max(ground,Math.min(ground+raised,building.support??Infinity)):ground
  const base=raised?bottom:lowest-1.8
  const peak=nominal?ground+(shed?2.65:6.0+(seed%9)*.085+rise):ground+Math.max(raised+.3,h||raised+3)
  const eave=peak-rise,slope=rise?2*rise/width:0
  return {poly,holes,origin,dx,dz,across,mid,seed,shed,raised,base,bottom,peak,eave,rise,slope,area}
}

export function drawBuildings(group,buildings,tex,height){
  if(!buildings.length)return
  let points=0
  for(const b of buildings)points+=b.poly.length
  const walls=new Batch(5*points,true)
  let stone
  const slate=new Batch(2*points),tile=new Batch(points),flat=new Batch(points)
  for(const building of buildings){
    const shape=profile(building,height)
    if(!shape)continue
    const {poly,holes,origin,dx,dz,across,mid,seed,shed,raised,base,bottom,peak,eave,rise,slope}=shape
    const floors=Math.max(1,Math.round((eave-bottom)/3.05))
    const floorScale=floors/(eave-bottom)
    if(building.masonry)stone??=new Batch(128)
    const roof=building.masonry?stone:rise?(seed%5===1?tile:slate):flat
    const rows=[]
    function point(x,z,d){
      const y=peak-Math.abs(d)*slope
      const u=((x-origin[0])*dx+(z-origin[1])*dz)/3.1
      const v=rise?-Math.abs(d)/2.7:d/3
      return {x,z,d,y,id:roof.vertex(x,y,z,u,v),under:raised?flat.vertex(x,bottom,z,u,v):-1}
    }
    function ridge(a,b){
      const t=a.d/(a.d-b.d)
      return point(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t,0)
    }
    // Outer walls face out and courtyard walls face in, regardless of input
    // winding. The roof and the wall both intersect the same ridge plane.
    function ring(points,hole){
      const start=rows.length
      for(const p of points)rows.push(point(p[0],p[1],across(p)-mid))
      const reverse=(signedArea(points)>0)!==hole
      for(let i=start,j=rows.length-1;i<rows.length;j=i++){
        const a=reverse?rows[i]:rows[j],b=reverse?rows[j]:rows[i]
        const length=Math.hypot(a.x-b.x,a.z-b.z)
        if(length<.001)continue
        if(building.masonry){
          const first=stone.count
          for(const p of [a,b]){
            const u=p===a?0:length/5
            stone.vertex(p.x,base,p.z,u,base/5)
            stone.vertex(p.x,p.y,p.z,u,p.y/5)
          }
          stone.tri(first,first+2,first+1)
          stone.tri(first+2,first+3,first+1)
          continue
        }
        const panels=Math.max(1,Math.round(length/6.2))
        const style=shed||length<2.6||eave-bottom<2?-1:seed%9+(raised||hole?9:0)
        function pair(p,u){
          walls.vertex(p.x,base,p.z,u,(base-bottom)*floorScale,style,floors,p.y-base)
          walls.vertex(p.x,p.y,p.z,u,(p.y-bottom)*floorScale,style,floors,0)
        }
        let first=walls.count
        pair(a,0)
        if(rise&&a.d*b.d<0){
          pair(ridge(a,b),panels*a.d/(a.d-b.d))
          walls.tri(first,first+2,first+1)
          walls.tri(first+2,first+3,first+1)
          first+=2
        }
        pair(b,panels)
        walls.tri(first,first+2,first+1)
        walls.tri(first+2,first+3,first+1)
      }
    }
    ring(poly,false)
    for(const hole of holes)ring(hole,true)
    for(const [i,j,k] of triangulate(poly,holes)){
      let a=rows[i],b=rows[j],c=rows[k]
      // X/Z is left-handed when viewed from above.
      if((b.x-a.x)*(c.z-a.z)>(b.z-a.z)*(c.x-a.x))[b,c]=[c,b]
      if(raised)flat.tri(a.under,c.under,b.under)
      if(!rise||Math.min(a.d,b.d,c.d)>=0||Math.max(a.d,b.d,c.d)<=0){
        roof.tri(a.id,b.id,c.id)
        continue
      }
      // Rotate the crossing triangle to isolate its lone vertex on one
      // side of the ridge, then triangulate both planar halves.
      if((a.d<0)===(b.d<0))[a,b,c]=[c,a,b]
      else if((a.d<0)===(c.d<0))[a,b,c]=[b,c,a]
      const p=ridge(a,b),q=ridge(a,c)
      roof.tri(a.id,p.id,q.id)
      if(b.d)roof.tri(p.id,b.id,c.id)
      if(c.d)roof.tri(p.id,c.id,q.id)
    }
  }
  walls.add(group,tex.walls,0xffffff,tex)
  stone?.add(group,tex.grit,0xe5ded1)
  slate.add(group,tex.slate,0x929ead)
  tile.add(group,tex.tile,0xd5b7a3)
  flat.add(group,tex.grit,0x96999a)
}
