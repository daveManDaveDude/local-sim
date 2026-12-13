import * as T from 'three'
import {clamp} from './geo.js'
import {frontages} from './frontages.js'
import {buildRoof} from './roofs.js'

const rand=T.MathUtils.seededRandom
const mix=(a,b,t)=>a+(b-a)*t
function batch(scene,material,shadow=true){
  let p=[],uv=[],rgb=[]
  const vertex=(v,t,c)=>{p.push(...v);uv.push(...t);rgb.push(c.r,c.g,c.b)}
  function tri(a,b,c,u,v,w,tint){
    vertex(a,u,tint);vertex(b,v,tint);vertex(c,w,tint)
  }
  function quad(a,b,c,d,tint,u=0,v=0,s=1,t=1){
    tri(a,b,c,[u,v],[s,v],[s,t],tint)
    tri(c,d,a,[s,t],[u,t],[u,v],tint)
  }
  function add(){
    if(!p.length)return
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(p,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    if(!material.isMeshBasicMaterial)g.computeVertexNormals()
    const m=new T.Mesh(g,material)
    m.castShadow=m.receiveShadow=shadow
    scene.add(m)
    p=[];uv=[];rgb=[]
  }
  return {tri,quad,add}
}

function surface(scene,map,colour=0xffffff){
  return batch(scene,new T.MeshLambertMaterial({map,color:colour,vertexColors:true,side:T.DoubleSide,shadowSide:T.DoubleSide}))
}

const finish=['#e2ddcf','#dfcba9','#e9e5db','#b3816b','#d6c7b3','#c9cfc0','#aa9486','#ebd2c4','#ece0cc']

export function buildings(scene,geo,tex) {
  rand(geo.seed)
  const facade=surface(scene,tex.walls)
  const wall=surface(scene,tex.concrete),brick=surface(scene,tex.brick)
  const slate=surface(scene,tex.slate,0x9eabbd),tile=surface(scene,tex.tile)
  const metal=surface(scene,tex.grit,0xbfc7cc)
  const trim=surface(scene,null)
  const vents=[]
  const warehouse=boxes(scene)
  const detail=frontages(scene,tex,surface,boxes)
  for(const [poly,base,h,r,theme,dark,dx,dz,house] of geo.blocks){
    const roof=r?(dark?slate:tile):metal
    const xyz=(a,y)=>[a[0],y,a[1]]
    const white=new T.Color().setScalar(.86+rand()*.23)
    const tint=new T.Color(finish[Math.max(theme,0)]).multiplyScalar(1.68)
    const roofTint=new T.Color().setScalar(.57+rand()*.44)
    const industry=theme===-1, shed=!house&&h<3.6
    const side=industry||shed?brick:wall
    const sideTint=industry||shed?new T.Color().setScalar(1.4):tint
    const {eave,sign,along:u,walls,chimney}=buildRoof(poly,base+h,r,dx,dz,dark,geo.inside,roof,trim,roofTint)
    const cx=poly.reduce((n,p)=>n+p[0],0)/poly.length,cz=poly.reduce((n,p)=>n+p[1],0)/poly.length
    const route=geo.nearest(cx,cz)
    if(r&&rand()<.68&&chimney)vents.push([...chimney,base+h+r])
    for(const [a,b] of walls){
      if(a[1]<=eave&&b[1]<=eave)continue
      const l=Math.hypot(b[0]-a[0],b[2]-a[2])/3
      const start=[a[0],eave,a[2]],end=[b[0],eave,b[2]]
      const uv=[l,(b[1]-eave)/3]
      if(b[1]>eave)side.tri(start,end,b,[0,0],[l,0],uv,sideTint)
      if(a[1]>eave)side.tri(b,a,start,uv,[0,(a[1]-eave)/3],[0,0],sideTint)
    }
    for(let j=0;j<poly.length;j++){
      const a=poly[j],b=poly[(j+1)%poly.length]
      const len=Math.hypot(b[0]-a[0],b[1]-a[1])
      if(!len)continue
      const n=Math.max(1,Math.round(len/6.6))
      const lerp=t=>[mix(a[0],b[0],t),mix(a[1],b[1],t)]
      const [mx,mz]=lerp(.5)
      const nx=(b[1]-a[1])*sign/len,nz=(a[0]-b[0])*sign/len
      const facing=route&&((route.x-mx)*nx+(route.z-mz)*nz)>.63*Math.hypot(route.x-mx,route.z-mz)
      const front=facing&&route.d<34&&len>3&&!geo.inside(mx+nx*.82,mz+nz*.82)
      const endWall=r&&Math.abs(u(a)-u(b))<len*.32
      const frame=detail.frame(a,b,sign)
      const plain=(bottom,y)=>side.quad(xyz(a,bottom),xyz(b,bottom),xyz(b,y),xyz(a,y),sideTint,0,0,len/3,(y-bottom)/3)
      const floor=base-.26
      const foundation=Math.min(base,geo.height(...a),geo.height(...b))-4
      const blank=industry||shed||len<2.75||(!front&&endWall)
      plain(foundation,blank?eave:floor)
      if(!industry&&!endWall&&front)frame.bar(.14,(eave+floor)/2,.09,.083,eave-floor,.095,0x444644)
      if(shed&&front&&len>3.3){
          const count=Math.max(1,Math.round(len/3.65))
          for(let m=0;m<count;m++){
            const pos=(m+.5)*len/count
            const [x,,z]=frame.point(pos,0)
            const y=geo.height(x,z)-.14
            if(eave-y>2.2)detail.door(frame,pos,Math.min(2.95,len/count-.47),y,Math.min(eave-y-.24,2.62),Math.sin(x+z*2)>.89)
          }
      }
      if(industry&&len>4.7){
        const rot=-Math.atan2(b[1]-a[1],b[0]-a[0])
        if(!r)warehouse((a[0]+b[0])/2,eave-.22,(a[1]+b[1])/2,len,.41,.28,0x4b535b,rot)
        const count=Math.max(1,Math.floor(len/5))
        for(let k=0;k<count;k++){
          const [x,z]=lerp((k+.5)/count)
          const y=geo.height(x,z)
          if(eave-y<3)continue
          const width=Math.min(4,len/count-.8)
          if(k%4===1&&eave-y>4.3){
            warehouse(x,y+1.55,z,width,4.2,.22,0x69777d,rot)
            warehouse(x,y+3.7,z,width+.25,.26,.42,0x475761,rot)
          }else{
            for(let h=1.35;h<eave-y-1.45;h+=3.25){
              warehouse(x,y+h,z,width,1.3,.18,0xcdc8bd,rot)
              warehouse(x,y+h,z,width-.16,1.12,.22,0x445565,rot)
              warehouse(x,y+h,z,.09,1.2,.26,0xbab8b1,rot)
            }
          }
        }
      }
      if(!blank){
        for(let k=0;k<n;k++){
          const aa=lerp(k/n),bb=lerp((k+1)/n)
          const i=(k&&rand()<.35)?Math.floor(rand()*9):theme
          const l=(i%3+.027)/3,w=(i%3+.984)/3,bot=(2-Math.floor(i/3)+.012)/3,upper=bot+.321
          const floors=h>7.8?Math.max(1,Math.round(h/3)-2):0
          const y=floor+(eave-floor)*2/(floors+2)
          const flip=rand()<.43
          if(front&&len/n>4.2&&h>4.85){
            const f=detail.frame(aa,bb,sign)
            const flipped=sign>0?!flip:flip
            const hasBay=Math.sin(cx*4+cz+k*3)>.08
            if(hasBay)detail.bay(f,flipped,floor,y,Math.cos(cx+k)>.07)
            else{
              const sill=floor+.63*(y-floor)
              for(const s of [.253,.74])f.bar(f.width*s,sill,.081,f.width*.288,.105,.19,0xd8d3c9)
            }
          }
          const panel=(bottom,top,V,U=upper)=>facade.quad(xyz(aa,bottom),xyz(bb,bottom),xyz(bb,top),xyz(aa,top),white,flip?w:l,V,flip?l:w,U)
          panel(floor,y,bot,house&&h<4.3?bot+.16:upper)
          for(let f=0;f<floors;f++)panel(mix(y,eave,f/floors),mix(y,eave,(f+1)/floors),bot+.182)
        }
      }
    }
  }
  for(const part of [wall,facade,brick,slate,tile,metal,trim])part.add()
  warehouse.finish()
  detail.finish()
  const cube=boxes(scene)
  for(const [x,z,y] of vents){
    cube(x,y-.12,z,.62,2.1,.84,0x865a48)
    cube(x,y+.96,z,.72,.14,.92,0x57463e)
    cube(x,y+1.18,z,.23,.47,.25,0xb26a49)
  }
  cube.finish()
}

export function boxes(scene){
  const data=[]
  const add=(x,y,z,w,h,d,c,rot=0)=>data.push([x,y,z,w,h,d,c,rot])
  add.finish=()=>{
    if(!data.length)return
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial(),data.length)
    const obj=new T.Object3D()
    data.forEach(([x,y,z,w,h,d,c,rot],i)=>{
      obj.position.set(x,y,z);obj.rotation.y=rot;obj.scale.set(w,h,d)
      obj.updateMatrix()
      mesh.setMatrixAt(i,obj.matrix)
      mesh.setColorAt(i,new T.Color(c))
    })
    mesh.castShadow=mesh.receiveShadow=true
    scene.add(mesh)
  }
  return add
}

export function vegetation(scene,geo,tex){
  const mat=new T.MeshBasicMaterial({map:tex.trees,alphaTest:.46,side:T.DoubleSide,shadowSide:T.DoubleSide})
  const geometry=new T.PlaneGeometry(1,1)
  const canopy=[],origin=[],sizes=[],colours=[]
  function plant(x,z,h,w,type){
    const y=geo.height(x,z)-.19
    const tone=.51+rand()*.51
    colours.push(new T.Color().setRGB(tone*.89,tone,tone*.91))
    origin.push(x,y+h*.5,z)
    sizes.push(Math.max(w,h*.67),h)
    canopy.push(type%2*.5+.008,type>1?.01:.51)
  }
  for(const [x,z,h,w] of geo.trees) plant(x,z,h,w,h<4.3?3:Math.floor(rand()*3))
  for(const [x,z,h] of geo.bushes)if(rand()<.45)plant(x,z,h,clamp(h*1.45,1.7,3.7),3)
  for(const [path,h] of geo.gardens){
    if(h<1.1||Math.sin(path[0][0]*.8+path[0][1])<.2)continue
    for(let i=1;i<path.length;i+=2)plant(...path[i],h*(1.28+rand()*.34),2.65,3)
  }
  if(!origin.length)return
  // Orient cutouts towards the observer and use the same silhouette for the sun pass.
  geometry.setAttribute('pivot',new T.InstancedBufferAttribute(new Float32Array(origin),3))
  geometry.setAttribute('extent',new T.InstancedBufferAttribute(new Float32Array(sizes),2))
  geometry.setAttribute('tile',new T.InstancedBufferAttribute(new Float32Array(canopy),2))
  const depth=new T.MeshDepthMaterial({map:tex.trees,alphaTest:.46,depthPacking:T.RGBADepthPacking,side:T.DoubleSide})
  mat.onBeforeCompile=depth.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec3 pivot;attribute vec2 extent;attribute vec2 tile;\n'+shader.vertexShader
      .replace('#include <uv_vertex>','#include <uv_vertex>\n vMapUv=tile+uv*vec2(.484,.476);')
      .replace('#include <begin_vertex>',`
        vec3 delta=cameraPosition-pivot;
        vec3 across=normalize(vec3(delta.z,0.,-delta.x)+vec3(.0001,0.,0.));
        vec3 rise=normalize(cross(normalize(vec3(delta.x,max(0.,delta.y-3.),delta.z)),across));
        vec3 transformed=pivot+position.x*extent.x*across+position.y*extent.y*rise;
      `)
  }
  const forest=new T.InstancedMesh(geometry,mat,colours.length)
  colours.forEach((c,i)=>forest.setColorAt(i,c))
  forest.boundingSphere=new T.Sphere().setFromPoints(colours.map((_,i)=>new T.Vector3().fromArray(origin,i*3)))
  forest.boundingSphere.radius+=18
  forest.castShadow=true
  forest.customDepthMaterial=depth
  scene.add(forest)
}

export function streetObjects(scene,geo,tex){
  const box=boxes(scene)
  const masonry=surface(scene,tex.stone)
  const fences=surface(scene,tex.brick)
  for(const [path,height] of geo.gardens){
    const stone=height<1.23||Math.sin(path[0][0]+path[0][1])>0
    const shade=new T.Color().setScalar(stone?1.68+rand()*1.16:1.08+rand()*.74)
    const cap=new T.Color(0xb2a798)
    const [a,b]=path[0],[c,d]=path.at(-1)
    const scale=.094/(Math.hypot(c-a,d-b)||1),nx=(d-b)*scale,nz=(a-c)*scale
    let prev
    for(const [i,[x,z]] of path.entries()){
      const y=geo.height(x,z)
      const next=[[x,y-.34,z],[x,y+height,z],[x-nx,y+height,z-nz],[x+nx,y+height,z+nz]]
      if(prev){
        const material=stone?masonry:fences
        material.quad(prev[0],next[0],next[1],prev[1],shade,(i-1)*.52,0,i*.52,(height+.34)*.52)
        masonry.quad(prev[2],next[2],next[3],prev[3],cap,(i-1)*.52,0,i*.52,.13)
      }
      if(i%4===0||i===path.length-1)box(x,y+height/2,z,.2,height+.15,.2,stone?0x847967:0x875d4a)
      prev=next
    }
  }
  fences.add()
  for(const [x,z,type] of geo.points){
    if(!['bus_stop','street_lamp','traffic_signals'].includes(type)) continue
    const y=geo.height(x,z)
    box(x,y+1.6,z,.075,3.2,.075,0x535759)
    if(type==='bus_stop'){
      box(x,y+3,z,.53,.46,.1,0xf7f2e0)
      box(x,y+3.12,z,.55,.14,.12,0x2691a2)
    }else box(x,y+3,z,.28,.68,.27,0x242c31)
  }
  for(const [x,z,rot] of geo.lamps){
    const y=geo.height(x,z)
    box(x,y+2.96,z,.094,6.1,.094,0x666965)
    box(x,y+6,z,.81,.13,.32,0xb8b9ae,rot)
  }
  masonry.add()
  box.finish()
}

