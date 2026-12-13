import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {carShell} from './streets.js'
import {capacity} from './traffic.js'
import {contact} from './driving.js'

const paint=[0x22436c,0xb42520,0xf3f3ef,0x486775,0x2a373e,0x9daab1,0x0a584e,0xf6f3ed,0x912a34,0x52535c,0x292831,0x42679a].map(n=>new T.Color(n))
const red=new T.Color(0xb11c20),brake=new T.Color(0xff5341),amber=new T.Color(0xffae19),dark=new T.Color(0x532822)

// Share the parked-car silhouettes and batch the moving fleet by material.
// Bright lamps have independent instance colours for braking and signalling.
export function trafficRenderer(scene){
  const batches=[]
  function batch(parts,material){
    const geometry=mergeGeometries(parts.map(g=>g.index?g.toNonIndexed():g))
    const mesh=new T.InstancedMesh(geometry,material,capacity)
    mesh.frustumCulled=false;mesh.receiveShadow=true
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(mesh)
    batches.push(mesh)
    return mesh
  }
  const panel=(x,y,z,w,h,d,rx=0)=>new T.BoxGeometry(w,h,d).rotateX(rx).translate(x,y,z)
  const {frame,cab,roof}=carShell()
  const painted=[frame.translate(0,.61,0),roof.translate(0,1.475,-.42)]
  const trim=[panel(0,.52,2.046,1.26,.166,.059),panel(0,.243,-1.98,1.54,.11,.126)]
  const metal=[panel(0,.52,-2.072,.51,.127,.029),panel(0,.76,2.07,.7,.03,.03)]
  const lights=[],headlights=[],blink=[]
  const tyre=new T.CylinderGeometry(.337,.337,.201,16).rotateZ(Math.PI/2)
  const rim=new T.CylinderGeometry(.192,.192,.212,12).rotateZ(Math.PI/2)
  for(const s of [-1,1]){
    for(const z of [-1.32,1.32]){
      trim.push(tyre.clone().translate(s*.818,.336,z))
      metal.push(rim.clone().translate(s*.828,.336,z))
    }
    painted.push(panel(s*.863,1.029,.65,.205,.106,.15))
    trim.push(panel(s*.765,1.16,-.22,.065,.51,.104),panel(s*.693,1.17,.78,.085,.84,.075,-.86),
      panel(s*.706,1.177,-1.54,.121,.663,.165,.48),panel(s*.62,.764,-2.016,.381,.19,.084))
    headlights.push(panel(s*.593,.725,2.043,.322,.099,.053))
    lights.push(panel(s*.594,.773,-2.069,.277,.114,.033))
    blink.push(batch([panel(s*.785,.775,-2.053,.09,.105,.03),panel(s*.79,.729,2.035,.084,.092,.04)],new T.MeshBasicMaterial()))
  }
  const body=batch(painted,new T.MeshPhongMaterial({shininess:74,specular:0x666666}))
  batch([cab.translate(0,1.164,-.26)],new T.MeshPhongMaterial({color:0x152636,specular:0x8daebf,shininess:44}))
  batch(trim,new T.MeshLambertMaterial({color:0x15171c}))
  batch(metal,new T.MeshLambertMaterial({color:0xb0b8ba}))
  batch(headlights,new T.MeshBasicMaterial({color:0xfff6db}))
  const tails=batch(lights,new T.MeshBasicMaterial())
  batch([new T.PlaneGeometry(2.72,5.3).rotateX(-Math.PI/2).translate(0,.051,0)],new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    vertexShader:'varying vec2 st;void main(){st=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 st;void main(){vec2 a=abs(st);gl_FragColor=vec4(.012,.014,.017,.76*(1.-smoothstep(.14,.88,dot(a*a,a*a))));}'
  }))
  const temp=new T.Object3D()
  return view=>{
    const {cars,time}=view.traffic
    for(let i=0;i<cars.length;i++){
      const c=cars[i],pose=contact(view,c.x,c.z,c.heading)
      temp.position.set(c.x,pose.y+.024,c.z)
      // The shell's bonnet is at +Z, hence the yaw offset and inverted pitch.
      temp.rotation.set(-pose.pitch,Math.PI-c.heading,-pose.roll,'YXZ')
      temp.scale.set(.966, .94+(c.style%4)*.054, .93+(c.style%3)*.045)
      temp.updateMatrix()
      for(const m of batches)m.setMatrixAt(i,temp.matrix)
      body.setColorAt(i,paint[c.style])
      tails.setColorAt(i,c.braking?brake:red)
      const indicator=(time+c.phase)%.79<.39?c.signal:0
      blink[0].setColorAt(i,indicator===1?amber:dark)
      blink[1].setColorAt(i,indicator===-1?amber:dark)
    }
    for(const m of batches){
      m.count=cars.length
      m.instanceMatrix.needsUpdate=true
      if(m.instanceColor)m.instanceColor.needsUpdate=true
    }
  }
}
