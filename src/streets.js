import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export function streetDetail(scene,geo,sky){
  const kerb=[],colors=[]
  function face(a,b,c,d,v){
    kerb.push(...a,...b,...c,...a,...c,...d)
    for(let i=0;i<6;i++) colors.push(v,v*.99,v*.96)
  }
  for(const line of geo.curb){
    let prev
    for(let i=0;i<line.length;i++){
      const [x,z]=line[i],y=geo.height(x,z)
      const [ax,az]=line[Math.max(0,i-1)],[bx,bz]=line[Math.min(i+1,line.length-1)]
      const w=.105/(Math.hypot(bz-az,bx-ax)||1),dx=w*(bz-az),dz=w*(ax-bx)
      const points=[[x+dx,y-.18,z+dz],[x+dx,y+.123,z+dz],[x-dx,y+.123,z-dz],[x-dx,y-.18,z-dz]]
      if(prev)for(let k=0;k<3;k++)face(prev[k],points[k],points[k+1],prev[k+1],k===1?.41:.245)
      prev=points
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(kerb,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  const kerbs=new T.Mesh(g,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true}))
  kerbs.castShadow=kerbs.receiveShadow=true
  scene.add(kerbs)
  if(geo.cars.length)cars(scene,geo,sky)
}

export function carShell(){
  const frame=new RoundedBoxGeometry(1.79,.78,4.14,2,.19)
  const cab=new RoundedBoxGeometry(1.64,.65,2.97,2,.14)
  const roof=new RoundedBoxGeometry(1.36,.11,1.90,2,.055)
  for(const shape of [frame,cab]){
    const pos=shape.attributes.position
    for(let i=0;i<pos.count;i++){
      const y=pos.getY(i),x=pos.getX(i),z=pos.getZ(i)
      if(shape===cab){
        pos.setX(i,x*(1-.31*(y+.325)))
        pos.setZ(i,z*(1-.54*(y+.325))-.30*(y+.325))
      }else{
        pos.setY(i,y-Math.max(z-.73,0)*.109*(y+.39))
        pos.setX(i,x*(1-Math.max(0,Math.abs(z)-1.44)*.134))
      }
    }
    shape.computeVertexNormals()
  }
  return {frame,cab,roof}
}

function cars(scene,geo,sky){
  const {frame,cab,roof}=carShell()
  const rand=T.MathUtils.seededRandom
  const palette=[0xebe9e3,0x262932,0x737983,0x353941,0x405770,0xe7e7e7,0xbfc4c9,0x92262a,0x394258,0x242932,0x1b467e]
  const cube=new T.BoxGeometry(),tire=new T.CylinderGeometry(1,1,1,18).rotateZ(Math.PI/2)
  const shade=new T.PlaneGeometry(2.72,5.12,4,6).rotateX(-Math.PI/2)
  const contact=[]
  const parts=new Map()
  const temp=new T.Object3D()
  for(const [x,z,rot] of geo.cars){
    const a=Math.sin(rot),b=Math.cos(rot),h=geo.height(x,z)
    const pitch=-Math.atan((geo.height(x+1.6*a,z+1.6*b)-geo.height(x-1.6*a,z-1.6*b))/3.2)
    const body=new T.Object3D()
    body.position.set(x,h,z)
    body.rotation.set(pitch,rot,0,'YXZ')
    body.scale.set(.97+rand()*.08,.94+rand()*.17,.91+rand()*.14)
    body.updateMatrix()
    // Drape the soft contact shadow across the sloping pavement.
    const vertices=shade.attributes.position
    for(const i of shade.index.array){
      const u=vertices.getX(i),v=vertices.getZ(i)
      const px=x+u*b+v*a,pz=z+v*b-u*a
      contact.push(px,geo.height(px,pz)+.035,pz,u/1.36,v/2.56)
    }
    function part(g,u,y,v,w,height,depth,color,rx=0,ry=0,rz=0){
      temp.position.set(u,y,v);temp.scale.set(w,height,depth)
      temp.rotation.set(rx,ry,rz)
      temp.updateMatrix()
      if(!parts.has(g))parts.set(g,[])
      parts.get(g).push([temp.matrix.clone().premultiply(body.matrix),new T.Color(color)])
    }
    const paint=palette[Math.floor(rand()*palette.length)]
    part(frame,0,.618,0,1,1,1,paint)
    part(cab,0,1.181,-.27,1,1,1,0x15202a)
    part(roof,0,1.467,-.46,1,1,1,paint)
    part(cube,0,.748,2.052,.92,.179,.042,0x12171a)
    part(cube,0,.79,2.078,.93,.019,.018,0xbac2c9)
    part(cube,0,.45,2.063,1.29,.145,.018,0x14191e)
    part(cube,0,.68,-2.062,.68,.204,.033,0x292b2d)
    for(const sign of [-1,1]){
      part(cube,0,.322,sign*1.992,1.54,.088,.105,0x252934)
      part(cube,0,sign>0?.554:.674,sign*2.083,.508,.119,.024,sign>0?0xe8e9e7:0xf0b939)
      part(cube,sign*.72,1.186,-.29,.047,.548,.095,0x181c22,0,0,sign*.251)
      part(cube,sign*.705,1.179,.795,.076,.826,.065,paint,-.854,0,sign*.25)
      part(cube,sign*.709,1.204,-1.517,.093,.606,.19,paint,.478,0,sign*.26)
      part(cube,sign*.894,1.03,.727,.196,.1,.14,paint)
      part(cube,sign*.611,.756,2.025,.328,.136,.065,0xbcc5c8,.14,sign*.191)
      part(cube,sign*.611,.791,2.062,.31,.029,.02,0xffffff,.14,sign*.191)
      part(cube,sign*.626,.798,-2.039,.305,.146,.052,0xba161a,0,-sign*.155)
      part(cube,sign*.892,.39,0,.02,.075,2.15,0x252934)
      part(cube,sign*.895,.847,-.115,.02,.029,.155,0xc2c6cc)
      part(cube,sign*.895,.847,-.946,.02,.029,.155,0xc2c6cc)
      for(const d of [-1,1]){
        part(tire,sign*.828,.326,d*1.32,.207,.346,.346,0x151619)
        part(tire,sign*.94,.326,d*1.32,.024,.195,.195,0x9ea3aa)
        part(tire,sign*.955,.326,d*1.32,.01,.118,.118,0x414549)
      }
    }
  }
  const shadow=new T.BufferGeometry()
  const attrs=new T.InterleavedBuffer(new Float32Array(contact),5)
  shadow.setAttribute('position',new T.InterleavedBufferAttribute(attrs,3,0))
  shadow.setAttribute('uv',new T.InterleavedBufferAttribute(attrs,2,3))
  scene.add(new T.Mesh(shadow,new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,
    vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 st;void main(){vec2 a=abs(st);gl_FragColor=vec4(.012,.014,.017,.78*(1.-smoothstep(.22,1.,dot(a*a,a*a))));}'
  })))
  const mat=new T.MeshPhongMaterial({specular:0x505050,shininess:52})
  const glass=new T.MeshPhongMaterial({specular:0xacbdd2,shininess:86})
  for(const material of [mat,glass])material.onBeforeCompile=shader=>{
    shader.uniforms.gloss={value:material===glass?.46:.078}
    shader.uniforms.skyLight={value:sky}
    shader.fragmentShader='uniform sampler2D skyLight; uniform float gloss;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye=normalize(vViewPosition);
      vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
      vec2 reflected=vec2(atan(ray.z,ray.x)/6.2831853+.2,.5+asin(clamp(ray.y,0.,1.))/3.14159265);
      float edge=pow(1.-max(dot(eye,normal),0.),4.);
      outgoingLight+=texture2D(skyLight,reflected).rgb*(gloss+.17*edge)*smoothstep(-.05,.63,ray.y);
      #include <opaque_fragment>
    `)
  }
  for(const [g,items] of parts){
    const mesh=new T.InstancedMesh(g,g===cab?glass:mat,items.length)
    items.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
    mesh.castShadow=mesh.receiveShadow=true
    scene.add(mesh)
  }
}
