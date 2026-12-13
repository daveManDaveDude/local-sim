import * as T from 'three'
import {contains} from './geo.js'

export function disposeModel(root){
  root.removeFromParent()
  const materials=new Set(),maps=new Set()
  root.traverse(obj=>{
    obj.geometry?.dispose()
    if(obj.material)for(const m of [obj.material].flat())materials.add(m)
  })
  for(const mat of materials){
    for(const value of Object.values(mat))if(value?.isTexture)maps.add(value)
    mat.dispose()
  }
  for(const map of maps){map.dispose();map.image?.close?.()}
}

function bounds(poly){
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
  for(const [x,z] of poly){x0=Math.min(x0,x);z0=Math.min(z0,z);x1=Math.max(x1,x);z1=Math.max(z1,z)}
  return {x:(x0+x1)/2,z:(z0+z1)/2,w:x1-x0,d:z1-z0}
}

// A tower's upper levels often identify the axis even when its mapped
// pin lies on a leg or the entrance. Compare only nearby sections whose
// heights agree with the downloaded model. Never rescale the city to fit.
function towerAxis(item,buildings,width,height,scene,centre){
  const fallback={x:item.x,z:item.z,yaw:0}
  if(height<width*1.45||height<19)return fallback
  let top,score=Infinity
  for(const b of buildings){
    if(!b.height||b.height<height*.8||b.height>height*1.22)continue
    const box=bounds(b.poly),d=Math.hypot(box.x-item.x,box.z-item.z)
    if(d>Math.min(50,Math.max(6,width*.34))||Math.max(box.w,box.d)>width*1.4)continue
    const s=d/width+3*Math.abs(b.height/height-1)+.12*Math.max(box.w,box.d)/width
    if(s<score){score=s;top=box}
  }
  if(!top)return fallback
  // A fourfold circular mean considers perpendicular sides of a footprint
  // equivalent. Only use it for an unambiguous square deck on an open tower.
  let a=0,b=0,total=0
  if(width>55){
    for(const section of buildings){
      if(!(section.minHeight>height*.1)||section.poly.length!==4)continue
      const box=bounds(section.poly)
      if(Math.hypot(box.x-top.x,box.z-top.z)>4)continue
      for(let i=0;i<4;i++){
        const [x,z]=section.poly[i],[u,v]=section.poly[(i+1)%4]
        const angle=Math.atan2(v-z,u-x),w=Math.hypot(u-x,v-z)
        a+=w*Math.cos(angle*4);b+=w*Math.sin(angle*4);total+=w
      }
    }
  }
  let yaw=0
  if(total&&Math.hypot(a,b)>.85*total){
    // Uploads may already include a geographic rotation. Measure the
    // transformed hull first to avoid applying the bearing twice.
    const hull=outline(scene,centre.x,centre.z)
    let c=0,d=0,weight=0
    for(let i=0,j=hull.length-1;i<hull.length;j=i++){
      const x=hull[i][0]-hull[j][0],z=hull[i][1]-hull[j][1]
      const angle=4*Math.atan2(z,x),w=x*x+z*z
      c+=w*Math.cos(angle);d+=w*Math.sin(angle);weight+=w
    }
    if(Math.hypot(c,d)>.75*weight)yaw=Math.atan2(d*a-c*b,c*a+d*b)/4
    if(Math.abs(yaw)<.035)yaw=0
  }
  return {x:top.x,z:top.z,yaw}
}

// Make a conservative horizontal outline from the projected mesh. A
// circle or bounding box would also erase buildings next to long facades.
function outline(root,x,z){
  root.updateMatrixWorld(true)
  const pts=[],p=new T.Vector3()
  root.traverse(obj=>{
    if(!obj.isMesh)return
    const positions=obj.geometry.attributes.position
    const step=Math.max(1,Math.floor(positions.count/3600))
    for(let i=0;i<positions.count;i+=step){
      p.fromBufferAttribute(positions,i).applyMatrix4(obj.matrixWorld)
      pts.push([p.x,p.z])
    }
  })
  const hull=[]
  for(let i=0;i<40;i++){
    const a=Math.cos(i*Math.PI/20),b=Math.sin(i*Math.PI/20)
    let d=-Infinity,q
    for(const v of pts){
      const dot=a*v[0]+b*v[1]
      if(dot>d){d=dot;q=v}
    }
    if(q&&q!==hull.at(-1))hull.push(q)
  }
  return hull.map(([u,v])=>[x+(u-x)*1.045,z+(v-z)*1.045])
}

// The first 3DMR Liberty export uses modelling units and an unpainted
// mesh. The pedestal ends at y=0. Keep the figure's proportions and fit
// ground, pedestal and torch to the surveyed heights for this revision.
// https://www.nps.gov/stli/learn/historyculture/statue-statistics.htm
function calibrateLiberty(item,scene){
  if(item.id!==74||item.info?.revision!==1||item.name!=='Statue of Liberty')return false
  const mesh=scene.children[0],p=mesh?.geometry?.attributes.position
  if(p?.count!==18930||!mesh.isMesh)return false
  const scale=(92.99-46.94)/3.992853
  const colours=new T.BufferAttribute(new Float32Array(p.count*3),3)
  const stone=new T.Color(0xc5b5a1),copper=new T.Color(0x6fae98),gold=new T.Color(0xf5bc46)
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)
    const colour=y<.05?stone:y>3.76?gold:copper
    colours.setXYZ(i,colour.r,colour.g,colour.b)
    p.setXYZ(i,p.getX(i)*scale,y*(y<0?46.94/1.985254:scale),p.getZ(i)*scale)
  }
  p.needsUpdate=true
  mesh.geometry.setAttribute('color',colours)
  mesh.geometry.computeVertexNormals()
  mesh.geometry.computeBoundingBox()
  mesh.geometry.computeBoundingSphere()
  mesh.material.vertexColors=true
  return true
}

export function fitModel(item,scene,buildings,height){
  // A separate pivot preserves the glTF author's node transforms.
  const root=new T.Group()
  root.name=item.name
  root.add(scene)
  const liberty=calibrateLiberty(item,scene)
  const box=new T.Box3().setFromObject(scene,true)
  const size=box.getSize(new T.Vector3()),centre=box.getCenter(new T.Vector3())
  const width=Math.max(size.x,size.z),h=size.y
  if(!Number.isFinite(width+h+centre.length())||h<.7||h>1200||width<.35||width>650)throw Error('Implausible model dimensions')
  let {x,z,yaw}=towerAxis(item,buildings,width,h,scene,centre)
  let masonry
  if(liberty){
    // The repository pin is off-centre. Align to the mapped pedestal,
    // keeping Fort Wood and the stone tiers below the model's plinth.
    const top=buildings.find(b=>{
      if(b.height!==47||b.minHeight<20)return false
      const box=bounds(b.poly)
      return Math.hypot(box.x-item.x,box.z-item.z)<16&&Math.max(box.w,box.d)<32
    })
    if(top){
      const pedestal=bounds(top.poly)
      x=pedestal.x
      z=pedestal.z
    }
    masonry=new Map()
    for(const b of buildings){
      if(b.height>=10&&b.height<=18&&contains(b.poly,x,z))
        masonry.set(b,{...b,flat:true,masonry:true})
    }
  }
  // Some authors model the foundations below y=0. Keep small basements
  // below grade while accommodating exports with a completely offset origin.
  const datum=box.min.y<=0&&box.min.y>-Math.max(1,h*.18)?0:box.min.y
  scene.position.sub(new T.Vector3(centre.x,datum,centre.z))
  const span=Math.min(14,width*.16)
  const levels=[[0,0],[span,0],[-span,0],[0,span],[0,-span]].map(([a,b])=>height(x+a,z+b)).sort((a,b)=>a-b)
  root.rotation.y=liberty?-Math.PI/4:yaw
  root.position.set(x,levels[2]-.08,z)
  scene.traverse(obj=>{
    if(!obj.isMesh)return
    obj.castShadow=obj.receiveShadow=true
    for(const m of [obj.material].flat()){
      // Many converted lattice textures are marked as translucent. Their
      // cut-out pixels must participate in depth testing and shadows.
      if(m.transparent&&m.opacity>.995&&m.map){m.transparent=false;m.depthWrite=true;m.alphaTest=.38}
      if(m.map)m.map.anisotropy=4
    }
  })
  const poly=outline(root,x,z)
  function covers(b){
    const box=bounds(b.poly)
    if(liberty&&contains(b.poly,x,z))return b.height>18
    if(Math.hypot(box.x-x,box.z-z)>width*.87||Math.max(box.w,box.d)>width*1.55)return false
    if(b.height>Math.max(12,h*1.55))return false
    if(contains(poly,box.x,box.z))return true
    return b.poly.filter(p=>contains(poly,...p)).length>b.poly.length*.65
  }
  return {...item,root,x,z,width,height:h,covers,masonry}
}

export function viewpoint(model,player,ground,ready,{aspect=1,bearing,limit=760}={}){
  const horizontal=model.width/Math.max(.36,Math.min(1,aspect))
  const distance=Math.min(limit,Math.max(40,horizontal*1.14,model.height*1.19))
  bearing??=Math.hypot(model.x-player.x,model.z-player.z)<model.width*.55?
    .68:Math.atan2(model.x-player.x,player.z-model.z)
  for(const offset of [0,Math.PI/2,-Math.PI/2,Math.PI,Math.PI/4,-Math.PI/4,3*Math.PI/4,-3*Math.PI/4]){
    const heading=bearing+offset
    const x=model.x-Math.sin(heading)*distance,z=model.z+Math.cos(heading)*distance
    if(!ready(x,z))continue
    const target=(model.root?.position.y??ground(model.x,model.z))+model.height*.5
    const level=ground(x,z)
    const alt=Math.min(420,Math.max(28,target-level+distance*.16))
    return {x,z,heading,alt,pitch:Math.atan2(target-level-alt,distance),fly:true}
  }
}
