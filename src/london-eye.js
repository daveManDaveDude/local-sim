import * as T from 'three'

// Metres relative to the boarding platform. X points inland along the
// spindle. The observation wheel rotates in the YZ plane over the river.
// Dimensions https://www.londoneye.com/about-us/history/
// Cable layout https://ingenia.org.uk/articles/the-wheel-the-british-airways-london-eye/
const tau=2*Math.PI,hub=69,orbit=64,count=32
const white=0xf3f5f1,steel=0xb5c1c8,graphite=0x435461,glass=0x456883
const up=new T.Vector3(0,1,0)
const vector=p=>new T.Vector3(...p)
const radial=(r,t,x=0)=>[x,r*Math.cos(t),r*Math.sin(t)]

// Batch the repeated elements by shape. The wheel, its inclined supports
// and the level capsules each have their own frame of reference.
function structure(group){
  const tubes=[],boxes=[],rings=[]
  const transform=new T.Object3D()
  function beam(a,b,r,colour=white){
    const delta=vector(b).sub(vector(a)),length=delta.length()
    transform.position.copy(vector(a)).lerp(vector(b),.5)
    transform.quaternion.setFromUnitVectors(up,delta.normalize())
    transform.scale.set(r,length,r)
    transform.updateMatrix()
    tubes.push([transform.matrix.clone(),colour])
  }
  function box(at,size,colour=white){
    boxes.push([new T.Matrix4().makeScale(...size).setPosition(...at),colour])
  }
  function ring(x,r,thickness,colour=white){
    const shape=new T.TorusGeometry(r,thickness,8,r>50?192:48)
    shape.rotateY(Math.PI/2)
    const mesh=new T.Mesh(shape,new T.MeshStandardMaterial({color:colour,metalness:.16,roughness:.46}))
    mesh.position.x=x
    mesh.castShadow=true
    rings.push(mesh)
  }
  function finish(){
    for(const [rows,geometry] of [[tubes,new T.CylinderGeometry(1,1,1,12)],[boxes,new T.BoxGeometry()]]){
      if(!rows.length){geometry.dispose();continue}
      const mesh=new T.InstancedMesh(geometry,new T.MeshStandardMaterial({metalness:.12,roughness:.59}),rows.length)
      rows.forEach(([matrix,colour],i)=>{
        mesh.setMatrixAt(i,matrix)
        mesh.setColorAt(i,new T.Color(colour))
      })
      mesh.castShadow=mesh.receiveShadow=true
      group.add(mesh)
    }
    for(const ring of rings)group.add(ring)
  }
  return {beam,box,ring,finish}
}

function supports(group){
  const {beam,box,finish}=structure(group)
  // Two legs rising from the same bank, with backstays farther inland.
  for(const sign of [-1,1]){
    const z=sign*12.6
    box([36.5,.38,z],[8,1.35,5.4],steel)
    beam([36.5,.8,z],[7,hub,0],1.82)
    beam([35,4.3,z*.95],[7.5,hub-1,0],1.9,0xe8edec)
    for(const dz of [-1,1]){
      beam([7.5,hub-1,sign*1.05],[80,-1,sign*12+dz*1.9],.102,0x8895a0)
      beam([8,hub,sign*.82],[76,-1,sign*6+dz],.075,0xb9c4cc)
    }
    box([0,.34,sign*24],[18,1,6],0x97a4ad)
    for(const x of [-6,6])beam([x,-9,sign*24],[x,1,sign*24],.92,graphite)
  }
  // Deck, boarding edge, pilings and glazed canopies.
  box([4,-.34,0],[21,1,54],steel)
  box([11,.38,0],[6,.55,56],0xdce0e1)
  for(const z of [-24,-12,0,12,24]){
    for(const x of [-5,9])beam([x,-10,z],[x,.1,z],.54,0x6b7880)
    beam([8,.4,z],[8,4.7,z],.15,steel)
    beam([13,.4,z],[13,4.7,z],.15,steel)
  }
  box([10.6,4.65,0],[6,.34,53],white)
  box([12.65,2.54,0],[.18,3.94,48],glass)
  for(const z of [-21,21]){
    box([1,1.14,z],[15,1.25,3],graphite)
    for(const x of [-5,6]){
      beam([x,0,z],[x,10,z],.24)
      beam([x,10,z],[x,1,z+Math.sign(z)*6],.19)
    }
  }
  beam([-5,hub,0],[11,hub,0],2.3)
  beam([4.6,hub,0],[9.8,hub,0],2.68,steel)
  beam([-5.2,hub,0],[-5,hub,0],2.15,graphite)
  finish()
}
function rim(group){
  const {beam,ring,finish}=structure(group)
  for(const x of [-1.48,1.48])ring(x,60,.29)
  ring(0,56.65,.36)
  for(const x of [-4,4]){
    ring(x,3.75,.34)
    beam([x-.21,0,0],[x+.21,0,0],3.78,white)
  }
  for(let i=0;i<96;i++){
    const t=i*tau/96,next=(i+1)*tau/96,mid=(t+next)/2
    const knot=radial(56.65,mid)
    beam(radial(60,t,-1.48),radial(60,t,1.48),.12)
    for(const x of [-1.48,1.48]){
      beam(knot,radial(60,t,x),.108)
      beam(knot,radial(60,next,x),.108)
    }
    beam(radial(60,t,i%2?1.48:-1.48),radial(60,next,i%2?-1.48:1.48),.092)
  }
  for(let i=0;i<count;i++){
    const t=i*tau/count
    for(const sign of [-1,1]){
      // Paired spokes fan from the flanges to different points on the rim.
      beam(radial(3.7,t,sign*4),radial(56.65,t+sign*.044),.071,0xd8dfe1)
      for(const angle of [t-.023,t+.023])
        beam(radial(60,angle,sign*1.5),radial(orbit,t,sign*1.75),.23)
    }
    if(i%2===0){
      const d=i%4?1:-1
      beam(radial(3.6,t+d*1.02,d*3.9),radial(56.65,t),.083,steel)
    }
  }
  finish()
}

function capsules(group){
  const batches=[]
  function batch(geometry,colour,offsets,shine=false){
    const material=new T.MeshStandardMaterial({color:colour,roughness:shine?.22:.55,metalness:shine?.32:.12})
    if(shine){
      // Sky, glazing and the darker sill remain readable at a distance.
      const pos=geometry.attributes.position,colors=[]
      for(let k=0;k<pos.count;k++){
        const t=pos.getY(k)
        const c=new T.Color(t>1.35?0xe2ebef:t>.35?0x80a7bf:t>-.8?0x2d4c65:0x142837)
        colors.push(c.r,c.g,c.b)
      }
      material.vertexColors=true
      geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    }
    const mesh=new T.InstancedMesh(geometry,material,offsets.length*count)
    mesh.castShadow=true
    mesh.boundingSphere=new T.Sphere(new T.Vector3(),orbit+6)
    group.add(mesh)
    batches.push({mesh,offsets})
  }
  batch(new T.SphereGeometry(1,28,16).scale(4.2,2.04,2.14),0xffffff,[[0,0,0]],true)
  batch(new T.BoxGeometry(6.1,.54,2.75),0xe2e7e5,[[0,-1.33,0]])
  batch(new T.TorusGeometry(1.99,.137,8,36).rotateY(Math.PI/2),white,[[-1.76,0,0],[1.76,0,0]])
  batch(new T.TorusGeometry(1.48,.071,6,32).rotateY(Math.PI/2),steel,[[-3,0,0],[3,0,0]])
  batch(new T.TorusGeometry(2.14,.055,6,36).rotateY(Math.PI/2),graphite,[[0,0,0]])
  const matrix=new T.Matrix4()
  return rotation=>{
    for(const {mesh,offsets} of batches){
      for(let i=0;i<count;i++){
        const t=i*tau/count+rotation,y=orbit*Math.cos(t),z=orbit*Math.sin(t)
        // The mounting brackets turn with the rim. The floors stay horizontal.
        offsets.forEach(([dx,dy,dz],j)=>mesh.setMatrixAt(i*offsets.length+j,matrix.makeTranslation(dx,y+dy,z+dz)))
      }
      mesh.instanceMatrix.needsUpdate=true
    }
  }
}

export function londonEye(tile,{u,v,angle,name}){
  const [x,z]=tile.point(u,v)
  const model=new T.Group()
  model.name=name
  const bank=tile.height(x+15*Math.cos(angle),z+15*Math.sin(angle))
  model.position.set(x,bank,z)
  model.rotation.y=-angle
  supports(model)
  const wheel=new T.Group(),pods=new T.Group()
  wheel.position.y=pods.position.y=hub
  wheel.name='Rim and cables'
  pods.name='Level capsules'
  rim(wheel)
  const setPods=capsules(pods)
  model.add(wheel,pods)
  tile.group.add(model)
  let last=-Infinity
  function update(time,player){
    const dx=x-player.x,dz=z-player.z,d=Math.hypot(dx,dz)
    if(d>750||time-last<(d>350?600:120))return false
    if(d>100&&dx*Math.sin(player.heading)-dz*Math.cos(player.heading)<-.1*d)return false
    last=time
    const phase=time*tau/1800000
    wheel.rotation.x=phase
    setPods(phase)
    return true
  }
  setPods(0)
  return {x,z,name,update}
}
