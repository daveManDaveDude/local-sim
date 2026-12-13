import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Local forward is -Z. The chassis follows the tyre contacts, while the
// painted shell has a small amount of suspension travel under load.
export function touringCar(sky){
  const root=new T.Group(),chassis=new T.Group(),shell=new T.Group()
  root.add(chassis);chassis.add(shell)
  const tau=Math.PI*2,{sin,cos}=Math
  const offset=(parent,x,y,z)=>{
    const g=new T.Group()
    g.position.set(x,y,z)
    parent.add(g)
    return g
  }
  const env=document.createElement('canvas')
  env.width=512;env.height=256
  const ctx=env.getContext('2d')
  ctx.drawImage(sky.image,0,0,512,152)
  const ground=ctx.createLinearGradient(0,123,0,256)
  ground.addColorStop(0,'#b2c7d1');ground.addColorStop(.06,'#1c272e');ground.addColorStop(1,'#66666a')
  ctx.fillStyle=ground;ctx.fillRect(0,123,512,133)
  const reflection=new T.CanvasTexture(env)
  reflection.mapping=T.EquirectangularReflectionMapping
  reflection.colorSpace=T.SRGBColorSpace
  const paint=(color,gloss=0,shine=55)=>new T.MeshPhongMaterial({color,shininess:shine,
    specular:gloss?0x858888:0x212228,envMap:gloss?reflection:null,reflectivity:gloss,combine:T.MixOperation,side:T.DoubleSide})
  const yellow=paint(0xffb408,.19,84),black=paint(0x101319,.08),glass=paint(0x071621,.4,100)
  const metal=paint(0x949ca3,.33),smoke=paint(0x232630,.2),rubber=paint(0x15161a)
  const rear=new T.MeshBasicMaterial({color:0xff2d20}),running=new T.MeshBasicMaterial({color:0xfff7d7})
  const reverse=new T.MeshBasicMaterial({color:0x999d94})
  const brakeLens=paint(0x690c10,.09)
  const lamp=paint(0x202830,.17)
  const mesh=(parent,g,m,x=0,y=0,z=0)=>{
    const obj=new T.Mesh(g,m)
    obj.position.set(x,y,z)
    obj.receiveShadow=true
    parent.add(obj)
    return obj
  }
  const box=(parent,m,x,y,z,w,h,d,r=0)=>mesh(parent,r?
    new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),m,x,y,z)
  function panel(parent,m,pts){
    const geom=new T.BufferGeometry()
    geom.setAttribute('position',new T.Float32BufferAttribute(pts.flat(),3))
    geom.setIndex([0,1,2,0,2,3])
    geom.computeVertexNormals()
    return mesh(parent,geom,m)
  }
  // Smooth transverse sections, rounded shoulders, flared arches and a
  // gently crowned bonnet. Each successive row runs left to right.
  function loft(m,rows){
    const g=new T.BufferGeometry(),indices=[],n=rows[0].length
    for(let j=1;j<rows.length;j++)for(let i=1;i<n;i++){
      const k=j*n+i
      indices.push(k-n-1,k-1,k,k-n-1,k,k-n)
    }
    g.setAttribute('position',new T.Float32BufferAttribute(rows.flat(2),3))
    g.setIndex(indices)
    g.computeVertexNormals()
    mesh(shell,g,m)
  }
  const sections=[]
  for(let i=0;i<=112;i++){
    const z=-2.125+4.25*i/112,d=Math.abs(Math.abs(z)-1.32)
    const arch=Math.sqrt(Math.max(0,.409**2-d*d))
    const edge=d<.409?.34+arch:.18
    const end=Math.max(0,Math.abs(z)-1.74)/.385
    const w=.909+.052*Math.exp(-d*d/.28)-.134*end**2
    const h=.874+.053*z+.058*Math.exp(-d*d/.32)-.042*end
    const side=s=>[[s*(w-.049),edge,z],[s*w,Math.max(edge,h-.27),z],[s*w,h-.062,z],
      [s*(w-.032),h+.005,z],[s*(w-.135),h+.042,z]]
    sections.push([...side(-1),[0,h+.071,z],...side(1).reverse()])
  }
  loft(yellow,sections)
  for(const row of [sections[0],sections.at(-1)]){
    const cap=new T.BufferGeometry()
    cap.setAttribute('position',new T.Float32BufferAttribute([...row.flat(),0,.47,row[0][2]],3))
    const idx=[]
    for(let i=0;i<row.length;i++)idx.push(row.length,i,(i+1)%row.length)
    cap.setIndex(idx)
    cap.computeVertexNormals()
    mesh(shell,cap,yellow)
  }
  box(shell,black,0,.29,0,1.63,.21,3.9,.08)
  for(const s of [-1,1]){
    const z=s*2.063
    box(shell,yellow,0,s>0?.544:.475,z,1.67,s>0?.764:.594,.17,.082)
    box(shell,black,0,.227,z,1.69,.144,.18,.065)
    box(shell,black,s*.887,.197,0,.124,.092,1.83,.035)
    for(const end of [-1,1]){
      const arch=mesh(shell,new T.TorusGeometry(.397,.027,6,36,Math.PI),black,s*.911,.34,end*1.32)
      arch.rotation.y=Math.PI/2
    }
  }

  // Tinted wraparound glazing, roof rails, A/B/C pillars and mirrors.
  const cells=[
    [-1.07,.837,.813],[-.98,.924,.816],[-.47,1.298,.716],[-.34,1.358,.690],
    [-.18,1.387,.674],[.56,1.39,.678],[.76,1.355,.706],[1.48,.996,.831]
  ]
  loft(glass,cells.map(([z,h,w])=>[[-.833,.838,z],[-w,h,z],[0,h+.034,z],[w,h,z],[.833,.838,z]]))
  loft(black,cells.slice(2,7).map(([z,h,w])=>[[-w,h+.008,z],[0,h+.053,z],[w,h+.008,z]]))
  for(const s of [-1,1]){
    const pane=(mat,p)=>panel(shell,mat,p.map(([x,y,z])=>[x*s,y,z]))
    pane(yellow,[[.856,.83,-1.12],[.819,.923,-1.025],[.716,1.342,-.443],[.743,1.309,-.342]])
    pane(black,[[.849,.86,.018],[.69,1.393,.064],[.69,1.395,.167],[.845,.879,.157]])
    pane(yellow,[[.844,.897,.723],[.696,1.372,.635],[.709,1.368,.813],[.875,.962,1.616]])
    pane(yellow,[[.844,.897,.723],[.875,.962,1.616],[.848,.88,1.583],[.841,.863,.762]])
    box(shell,yellow,.77*s,1.168,1.135,.1,.078,.96,.036).rotation.x=.452
    box(shell,yellow,.69*s,1.375,.1,.058,.056,1.17,.025)
    box(shell,black,.831*s,1.027,-.651,.24,.05,.082,.023)
    box(shell,yellow,.982*s,1.061,-.642,.19,.128,.196,.058)
    box(shell,glass,.982*s,1.063,-.544,.152,.089,.015,.008)
    box(shell,black,.934*s,.78,.28,.025,.047,.24,.014)
    box(shell,black,.945*s,.48,-.761,.034,.218,.106,.013).rotation.x=.21
    box(shell,lamp,s*.581,.597,-2.137,.451,.147,.055,.027)
    box(shell,running,s*.591,.621,-2.17,.362,.035,.018,.008)
    box(shell,black,s*.645,.328,-2.144,.23,.126,.033,.012)
  }
  box(shell,black,0,.378,-2.153,.881,.197,.04,.018)
  box(shell,black,0,1.361,.785,1.49,.064,.205,.028).rotation.x=.19
  box(shell,rear,0,1.346,.892,.67,.018,.022)
  box(shell,black,0,1.139,1.952,1.778,.056,.214,.025)
  for(const s of [-1,1])box(shell,black,s*.61,1.066,1.935,.062,.132,.12,.014)
  // A continuous smoked rear light housing, split LED lamps and diffuser.
  box(shell,black,0,.779,2.118,1.712,.202,.12,.058)
  box(shell,brakeLens,0,.775,2.171,1.579,.129,.034,.016)
  box(shell,black,0,.775,2.192,.631,.123,.024,.012)
  for(const s of [-1,1]){
    box(shell,rear,s*.552,.798,2.196,.477,.039,.022,.01)
    box(shell,rear,s*.626,.746,2.195,.308,.019,.023,.009)
    box(shell,rear,s*.774,.764,2.196,.04,.083,.024,.012)
    box(shell,reverse,s*.396,.747,2.194,.119,.017,.016)
    box(shell,black,s*.667,.502,2.132,.254,.113,.052,.024)
    box(shell,brakeLens,s*.669,.523,2.16,.2,.021,.013)
    box(shell,black,s*.606,.307,2.155,.37,.178,.085,.042)
    for(const dx of [-.073,.073]){
      const x=s*(.605+dx)
      mesh(shell,new T.TorusGeometry(.057,.01,8,24),metal,x,.294,2.207)
      mesh(shell,new T.CircleGeometry(.057,24),black,x,.294,2.207)
    }
    box(shell,metal,s*.043,.782,2.216,.086,.037,.013).rotation.z=s*.49
  }
  box(shell,black,0,.217,2.106,1.42,.141,.171,.05)
  for(let i=-2;i<=2;i++)box(shell,black,i*.153,.184,2.172,.032,.114,.14)
  const plate=document.createElement('canvas')
  plate.width=384;plate.height=96
  const ink=plate.getContext('2d')
  ink.fillStyle='#ffd145';ink.fillRect(0,0,384,96)
  ink.fillStyle='#171b20';ink.textAlign='center';ink.font='900 74px Arial'
  ink.fillText('WORLD 1',192,75)
  const letters=new T.CanvasTexture(plate)
  letters.colorSpace=T.SRGBColorSpace;letters.anisotropy=4
  box(shell,black,0,.511,2.146,.638,.179,.045,.02)
  mesh(shell,new T.PlaneGeometry(.604,.15),new T.MeshLambertMaterial({map:letters}),0,.511,2.17)

  // Merge static pieces by material. The wheels retain their own steering
  // and spin transforms; they share four small batches each.
  function batch(parent){
    const groups=new Map()
    for(const part of [...parent.children]){
      if(!part.isMesh)continue
      const m=part.material
      if(!groups.has(m))groups.set(m,[])
      part.updateMatrix()
      const g=part.geometry.index?part.geometry.toNonIndexed():part.geometry
      // Untextured lofts and stock primitives share the same vertex layout.
      if(!m.map)g.deleteAttribute('uv')
      groups.get(m).push(g.applyMatrix4(part.matrix))
      parent.remove(part)
    }
    for(const [m,geoms] of groups)mesh(parent,mergeGeometries(geoms),m)
  }
  batch(shell)
  const tyre=new T.Group()
  const disc=(m,r,w,x)=>mesh(tyre,new T.CylinderGeometry(r,r,w,40),m,x,0,0).rotation.z=Math.PI/2
  disc(rubber,.343,.233,0)
  disc(smoke,.253,.024,.113)
  disc(metal,.175,.013,.129)
  for(const [r,tube,m] of [[.288,.053,rubber],[.243,.014,metal]]){
    mesh(tyre,new T.TorusGeometry(r,tube,8,40),m,.084,0,0).rotation.y=Math.PI/2
  }
  for(let j=0;j<10;j++){
    const t=j*tau/10
    box(tyre,smoke,.145,.129*cos(t),.129*sin(t),.033,.206,.032).rotation.x=t+.21
  }
  disc(metal,.061,.037,.15)
  disc(black,.039,.042,.153)
  batch(tyre)
  const wheels=[]
  for(const s of [-1,1])for(const end of [-1,1]){
    const hub=offset(chassis,.79*s,.345,end*1.32)
    const wheel=tyre.clone()
    wheel.scale.x=s
    hub.add(wheel)
    wheels.push({hub,wheel,front:end<0})
  }

  // Contact shadows are independent of the cached distant sun shadow.
  const shade=new T.PlaneGeometry(2.79,5.36,10,18).rotateX(-Math.PI/2)
  const shadow=mesh(root,shade,new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
    vertexShader:'varying vec2 st; void main(){st=abs(uv-.5)*2.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 st; void main(){gl_FragColor=vec4(.018,.024,.031,.68*(1.-smoothstep(.53,1.,pow(length(pow(st,vec2(3.))),.333))));}'
  }))
  shadow.frustumCulled=false
  function update(p,view){
    const d=p.drive
    root.visible=!!d
    if(!d)return
    const {x,z,heading}=p
    root.position.set(x,d.pose.y,z)
    root.rotation.y=-heading
    chassis.rotation.set(d.pose.pitch,0,d.pose.roll,'YXZ')
    shell.rotation.set(d.tilt,0,d.lean)
    for(const {hub,wheel,front} of wheels){
      hub.rotation.y=front?-d.steer:0
      wheel.rotation.x=d.spin
    }
    rear.color.setHex(d.braking?0xff705b:0xfb170f)
    brakeLens.emissive.setHex(d.braking?0xff1807:0x260103)
    reverse.color.setHex(d.speed<-.1?0xffffff:0x605351)
    const pos=shade.attributes.position,a=sin(heading),b=cos(heading)
    for(let i=0;i<pos.count;i++){
      const u=pos.getX(i),v=pos.getZ(i)
      pos.setY(i,view.height(x+u*b-v*a,z+u*a+v*b)-d.pose.y+.035)
    }
    pos.needsUpdate=true
  }
  return {root,update}
}
