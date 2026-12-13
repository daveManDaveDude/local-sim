import * as T from 'three'
import {trafficRenderer} from './traffic-renderer.js'
import {chase} from './driving.js'
import {vehicleFor} from './vehicles.js'
import {touringCar} from './touring-car.js'
const loader = new T.TextureLoader()
async function loadMaps(){
  const urls = {
    sky:'sky.webp',walls:'houses.webp',trees:'trees.webp',slate:'roof_slates_02.jpg',
    tile:'clay_roof_tiles_02.jpg',brick:'brick_wall_001.jpg',concrete:'plastered_wall.jpg',
    grit:'grey_plaster.jpg',asphalt:'asphalt_02.jpg',grass:'grass_ground.jpg',
    stone:'stone_brick_wall_001.jpg',cliff:'cliff_Diffuse.jpg',cliffNormal:'cliff_nor_gl.jpg',
    bays:'bay-window.jpg',doors:'shutter.jpg'
  }
  const maps={}
  await Promise.all(Object.entries(urls).map(async ([name,url])=>{
    const t=await loader.loadAsync(window.explorerTextures?.[url]||'/'+url)
    t.anisotropy=4
    if(name!=='cliffNormal')t.colorSpace=T.SRGBColorSpace
    if(!['trees','walls'].includes(name)) t.wrapT=t.wrapS=T.RepeatWrapping
    maps[name]=t
  }))
  return maps
}

export async function createWorld(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(66,1,.12,3800)
  camera.rotation.order='YXZ'
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.shadowMap.autoUpdate=false
  const textures=await loadMaps()
  const sky=new T.Mesh(new T.SphereGeometry(3000,64,40),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{skyTex:{value:textures.sky},mist:{value:new T.Color(0xc8daeb)}},
    vertexShader:`varying vec3 ray;
    void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray;
      uniform sampler2D skyTex;
      uniform vec3 mist;
      void main(){
        vec3 p=normalize(ray);
        vec2 uv=vec2(atan(p.z,p.x)/6.2831853+.2, .5+asin(max(0.,p.y))/3.14159265);
        // atan wraps at west. Implicit mip selection draws a seam over the roofline.
        vec3 c=textureLod(skyTex,uv,0.).rgb;
        c=mix(mist,c*vec3(1.,1.06,1.12),smoothstep(.0,.26,p.y));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  }))
  sky.renderOrder=-10
  sky.frustumCulled=false
  scene.add(sky)
  scene.fog=new T.FogExp2(0xc8daeb,.0018)
  const hemi=new T.HemisphereLight(0xe6f0ff,0xb0a594,1.48)
  const sun=new T.DirectionalLight(0xffefda,3.45)
  sun.castShadow=true
  sun.shadow.mapSize.set(4096,4096)
  Object.assign(sun.shadow.camera,{near:5,far:1100})
  sun.shadow.normalBias=.075
  sun.shadow.bias=-.000045
  sun.shadow.radius=1.35
  scene.add(sun,hemi,sun.target)
  function resize(){
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.65,Math.sqrt(4000000/(innerWidth*innerHeight))))
    renderer.setSize(innerWidth,innerHeight,false)
  }
  resize()
  addEventListener('resize',resize)
  let lastX=Infinity,lastZ=Infinity,span=0
  let view
  function attach(next){
    if(view)scene.remove(view.group)
    view=next
    scene.add(view.group)
    span=0
  }
  let car,fleet
  const garage=new Map()
  function model(spec){
    if(!garage.has(spec.id))garage.set(spec.id,touringCar(textures.sky,spec))
    return garage.get(spec.id)
  }
  // Render the real car meshes once, on the existing WebGL context.
  function portrait(spec,canvas){
    const studio=new T.Scene()
    const light=new T.DirectionalLight(0xfff9ed,3.1)
    light.position.set(-2,5,4)
    const shape=model(spec).chassis.clone()
    shape.rotation.set(0,0,0)
    shape.children[0].rotation.set(0,0,0)
    studio.add(shape,light,new T.HemisphereLight(0xeef7ff,0xadb2bb,2.1))
    const lens=new T.OrthographicCamera(-2.7,2.7,1.43,-1.43,.1,40)
    lens.position.set(-6,3.28,4.58)
    lens.lookAt(0,.83,0)
    const w=canvas.width=540,h=canvas.height=286
    const target=new T.WebGLRenderTarget(w,h,{samples:4})
    target.texture.colorSpace=T.SRGBColorSpace
    const alpha=renderer.getClearAlpha()
    const pixels=new Uint8Array(w*h*4)
    try{
      renderer.setRenderTarget(target)
      renderer.setClearAlpha(0)
      renderer.render(studio,lens)
      renderer.readRenderTargetPixels(target,0,0,w,h,pixels)
      const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h)
      for(let i=0;i<h;i++)image.data.set(pixels.subarray(i*w*4,(i+1)*w*4),(h-1-i)*w*4)
      ctx.putImageData(image,0,0)
    }finally{
      renderer.setRenderTarget(null)
      renderer.setClearAlpha(alpha)
      target.dispose()
    }
  }
  function draw(player){
    if(view.traffic?.cars.length&&!fleet)fleet=trafficRenderer(scene)
    const {x,y,z}=player
    if(player.drive){
      const selected=model(vehicleFor(player))
      if(car!==selected){
        if(car)scene.remove(car.root)
        car=selected
        scene.add(car.root)
      }
    }
    car?.update(player,view)
    const eye=player.drive?chase(view,player,camera.aspect):player
    const fov=player.drive?56:66
    if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix()}
    camera.position.set(eye.x,eye.y,eye.z)
    sky.position.copy(camera.position)
    camera.rotation.set(eye.pitch,-eye.heading,0)
    const alt=player.alt
    const r=alt>60?420:alt>10?260:135
    if(Math.hypot(x-lastX,z-lastZ)>r*.35||span!==r){
      lastX=x;lastZ=z;span=r
      sun.shadow.bias=-r*.00000087
      sun.shadow.normalBias=.018
      const pos=new T.Vector3(x,y-alt,z)
      sun.target.position.copy(pos)
      sun.position.copy(pos).add(new T.Vector3(-400,390,300))
      Object.assign(sun.shadow.camera,{left:-r,right:r,bottom:-r,top:r})
      sun.shadow.camera.updateProjectionMatrix()
      renderer.shadowMap.needsUpdate=true
    }
    camera.updateMatrixWorld()
    if(fleet)fleet(view,camera)
    renderer.render(scene,camera)
  }
  return {camera,draw,textures,attach,portrait,refresh(){span=0}}
}

