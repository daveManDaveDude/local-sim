import * as T from 'three'
import {resolution} from './terrain.js'
import {laneCount} from './road-rules.js'

// Ordered from broad land use to specific surface cover. The mask holds
// asphalt in red, paving in green and vegetation tone or water in blue.
// Red + green above 1 is reserved for centre-line paint.
const land={
  urban:   ['#253036','#003740',.16],
  industry:['#2d3539','#1eb840',0],
  farm:    ['#323f32','#00146d',.008],
  park:    ['#294639','#000048',.24],
  grass:   ['#263d34','#000052',.025],
  wood:    ['#20392e','#000016',.92],
  sand:    ['#565143','#00c47e',0],
  water:   ['#1b4055','#0000ff',0]
}
const density=new Map(Object.values(land).map(([colour,,rate])=>[parseInt(colour.slice(1),16),rate]))
const major=new Set(['motorway','trunk','primary','secondary','tertiary'])
const mapSize=768

function context(side,background,read=false){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=side
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:read})
  ctx.setTransform(side,0,0,side,0,0)
  ctx.fillStyle=background
  ctx.fillRect(0,0,1,1)
  ctx.lineCap=ctx.lineJoin='round'
  return ctx
}

function ring(path,points){
  path.moveTo(points[0][0],points[0][1])
  for(let i=1;i<points.length;i++)path.lineTo(points[i][0],points[i][1])
  path.closePath()
}

function shape({poly,holes}){
  const path=new Path2D()
  ring(path,poly)
  for(const hole of holes)ring(path,hole)
  return path
}

function paint(data,metres,cell){
  const map=cell?null:context(mapSize,'#1e292e',true)
  const mask=context(1280,'#000040')
  const shade=cell?context(512,'#ffffff'):null
  if(cell){
    for(const ctx of [mask,shade]){
      const n=ctx.canvas.width
      ctx.setTransform(n*cell.divisions,0,0,n*cell.divisions,-cell.i*n,-cell.j*n)
    }
  }
  for(const [kind,[ink,surface]] of Object.entries(land)){
    if(map)map.fillStyle=ink
    mask.fillStyle=surface
    for(const area of data.areas){
      if(area.kind!==kind)continue
      const path=shape(area)
      if(map)map.fill(path,'evenodd')
      mask.fill(path,'evenodd')
    }
  }
  // A light stone apron around buildings, preserving holes and courtyards.
  if(map)map.fillStyle='#344047'
  mask.fillStyle=mask.strokeStyle='#288c2c'
  mask.lineWidth=2.2/metres
  for(const building of data.buildings){
    if(building.minHeight>1)continue
    const path=shape(building)
    if(shade){
      for(const [w,ink] of [[8,'#eeeeee'],[4,'#dcdcdc'],[1.8,'#bcbcbc']]){
        shade.strokeStyle=ink
        shade.lineWidth=w/metres
        shade.stroke(path)
      }
    }
    if(map)map.fill(path,'evenodd')
    mask.stroke(path)
    mask.fill(path,'evenodd')
  }
  // Batch roads with the same width. Draw all pavements first, then all
  // carriageways, so side streets join without a pavement in the junction.
  const groups=new Map()
  for(const road of data.roads){
    const {pts,w,kind,label}=road
    if(label)continue
    const main=major.has(kind)
    const elevated=road.bridge&&w>=2.45
    const lanes=laneCount(road)
    const id=[w,main,lanes,elevated].join('/')
    if(!groups.has(id))groups.set(id,{w,main,lanes,elevated,path:new Path2D(),lines:new Path2D()})
    const {path}=groups.get(id)
    path.moveTo(pts[0][0],pts[0][1])
    for(let i=1;i<pts.length;i++)path.lineTo(pts[i][0],pts[i][1])
    if(!elevated&&main&&lanes>2)for(let k=1;k<lanes;k++){
      const margin=(k/lanes-.5)*w/metres
      const lines=groups.get(id).lines
      for(let i=0;i<pts.length;i++){
        const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)]
        const dx=b[0]-a[0],dy=b[1]-a[1],f=margin/(Math.hypot(dx,dy)||1)
        lines[i?'lineTo':'moveTo'](pts[i][0]-dy*f,pts[i][1]+dx*f)
      }
    }
  }
  const roads=Array.from(groups.values()).sort((a,b)=>a.w-b.w)
  for(const {w,main,path,elevated} of roads){
    if(map)map.strokeStyle=main?'#b9b6a5':w>4?'#79848b':w>2?'#515f66':'#475358'
    if(map)map.lineWidth=w*(main?1.36:1.12)/metres
    if(map)map.stroke(path)
    if(elevated)continue
    mask.strokeStyle=w>=4?'#00f840':'#00ca40'
    mask.lineWidth=(w+(w>=4?3:0))/metres
    mask.stroke(path)
  }
  mask.strokeStyle='#ff0040'
  for(const {path,w,elevated} of roads){
    if(elevated||w<2.7)continue
    mask.lineWidth=w/metres
    mask.stroke(path)
  }
  mask.lineCap='butt'
  mask.setLineDash([2.6/metres,3.2/metres])
  mask.lineWidth=(cell?.16:.34)/metres
  mask.strokeStyle='#ffff40'
  for(const {main,path,w,lanes,lines,elevated} of roads)
    if(!elevated&&main&&w>5&&lanes>1)mask.stroke(lanes>2?lines:path)
  return {map,mask,shade}
}

function texture(group,ctx){
  const value=new T.CanvasTexture(ctx.canvas)
  value.anisotropy=4
  group.userData.textures??=[]
  group.userData.textures.push(value)
  return value
}

// Cells use 4x fewer intervals in each direction at distance. Their outer
// edges keep every full-resolution vertex, so an approaching cell can change
// detail independently of the other three cells meeting at its corners.
export function patchGeometry(tile,cell,close){
  const {point,sample}=tile
  const step=close?1:4,n=resolution/(cell.divisions*step)
  const surface=new T.PlaneGeometry(1,1,n,n)
  let {position,uv}=surface.attributes
  if(!close){
    const count=position.count+4*n*(step-1)+4*n-4
    position=new T.BufferAttribute(new Float32Array(count*3),3)
    const expanded=new T.BufferAttribute(new Float32Array(count*2),2)
    expanded.array.set(uv.array)
    uv=expanded
    let next=(n+1)**2
    const ids=[]
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){
      const a=x+z*(n+1),b=a+n+1,c=b+1,d=a+1
      if(x&&x<n-1&&z&&z<n-1){ids.push(a,b,d,b,c,d);continue}
      const centre=next++
      uv.setXY(centre,(x+.5)/n,1-(z+.5)/n)
      const edge=(from,to,outer)=>{
        let prev=from
        if(outer)for(let j=1;j<step;j++){
          const f=j/step
          uv.setXY(next,uv.getX(from)*(1-f)+uv.getX(to)*f,uv.getY(from)*(1-f)+uv.getY(to)*f)
          ids.push(centre,prev,next)
          prev=next++
        }
        ids.push(centre,prev,to)
      }
      edge(a,b,!x);edge(b,c,z===n-1);edge(c,d,x===n-1);edge(d,a,!z)
    }
    surface.setIndex(ids)
    surface.setAttribute('position',position)
    surface.setAttribute('uv',uv)
    surface.deleteAttribute('normal')
  }
  for(let i=0;i<position.count;i++){
    const u=(cell.i+uv.getX(i))/cell.divisions,v=(cell.j+1-uv.getY(i))/cell.divisions
    const [x,z]=point(u,v)
    position.setXYZ(i,x,sample(u,v),z)
    if(!close)uv.setXY(i,u,1-v)
  }
  surface.computeVertexNormals()
  return surface
}

export function groundPatch(group,tile,cell,tex,close){
  const surface=patchGeometry(tile,cell,close)
  const patch=close?paint(tile.data,tile.metres,cell):null
  const paintMap=patch?texture(group,patch.mask):tile.paintMap
  const shadeMap=patch?texture(group,patch.shade):paintMap
  const material=new T.MeshLambertMaterial({map:tex.grass})
  material.onBeforeCompile=shader=>{
    shader.uniforms.surfaceMask={value:paintMap}
    shader.uniforms.asphalt={value:tex.asphalt}
    shader.uniforms.paving={value:tex.grit}
    shader.uniforms.cliffStone={value:tex.cliff}
    shader.uniforms.cliffDetail={value:tex.cliffNormal}
    shader.uniforms.ambientMap={value:shadeMap}
    shader.uniforms.detailed={value:close?1:0}
    const varyings='varying vec3 terrainPoint, slopeNormal;\n'
    shader.vertexShader=varyings+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nterrainPoint=position; slopeNormal=normal;')
    shader.fragmentShader=`
      ${varyings}
      uniform sampler2D cliffStone, cliffDetail;
      uniform sampler2D surfaceMask, asphalt, paving;
      uniform sampler2D ambientMap;
      uniform float detailed;
    `+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 worldXZ=terrainPoint.xz;
      float light=mix(1.,texture2D(ambientMap,vMapUv).r,detailed);
      vec3 w=texture2D(surfaceMask,vMapUv).rgb;
      vec3 turf=texture2D(map,worldXZ/5.4).rgb;
      vec3 gravel=texture2D(paving,worldXZ/3.0).rgb;
      vec3 tarmac=texture2D(asphalt,worldXZ/5.5).rgb*vec3(.96,1.,1.09);
      float tone=smoothstep(.06,.50,w.b);
      turf*=mix(vec3(.24,.59,.29),vec3(.92,1.28,.72),tone);
      gravel*=mix(vec3(.89,.96,1.10),vec3(1.56,1.21,.75),smoothstep(.36,.48,w.b));
      // Sharpen the painted road edges up close while retaining antialiasing in flight.
      float aa=clamp(fwidth(w.r)*.55,.035,.40);
      float road=smoothstep(.47-aa,.47+aa,w.r);
      float kerb=smoothstep(.25-aa,.25+aa,w.r)-road;
      vec3 colour=mix(turf,gravel,smoothstep(.24,.68,w.g));
      // Two vertical projections keep full texel density on near-vertical
      // faces. Gentle warping breaks up the repeated geological strata.
      vec3 n=normalize(slopeNormal);
      vec3 cliffBump=vec3(0.);
      float steep=(1.-smoothstep(.55,.81,n.y+.062*(tone-.5)))*(1.-road);
      if(steep>.001){
        vec2 blend=pow(abs(n.xz),vec2(4.));
        blend/=max(.001,blend.x+blend.y);
        float y=terrainPoint.y+.85*sin(.187*worldXZ.x+.117*worldXZ.y)+.28*sin(.49*worldXZ.y-.23*worldXZ.x);
        vec2 uvX=vec2(worldXZ.y,y)/10.5;
        vec2 uvZ=vec2(worldXZ.x,y)/10.5;
        vec3 rock=texture2D(cliffStone,uvX).rgb*blend.x+texture2D(cliffStone,uvZ).rgb*blend.y;
        vec3 broad=texture2D(cliffStone,vec2(.047*(worldXZ.x+worldXZ.y),y*.043)).rgb;
        float value=dot(rock,vec3(.33,.54,.13));
        float variation=clamp(.67+1.85*dot(broad,vec3(.3,.55,.15)),.65,1.42);
        vec3 limestone=mix(vec3(value)*vec3(.95,1.,1.05),rock,.22)*variation*1.28;
        colour=mix(colour,limestone,steep);
        vec2 a=texture2D(cliffDetail,uvX).xy*2.-1.;
        vec2 b=texture2D(cliffDetail,uvZ).xy*2.-1.;
        vec3 d=vec3(0.,a.y,a.x)*blend.x+vec3(b.x,b.y,0.)*blend.y;
        cliffBump=mat3(viewMatrix)*(d-n*dot(n,d))*steep*.82;
      }
      colour=mix(colour,tarmac,road);
      colour+=kerb*.16;
      colour=mix(colour,vec3(.81,.79,.72),clamp(1.65*(w.r+w.g-1.),0.,1.));
      vec3 water=vec3(.047,.181,.248)+.08*gravel;
      diffuseColor.rgb*=mix(colour,water,smoothstep(.52,.90,w.b))*light*light;
    `).replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\nnormal=normalize(normal+cliffBump);')
  }
  const ground=new T.Mesh(surface,material)
  ground.receiveShadow=true
  group.add(ground)
}

// The minimap doubles as a low-resolution placement mask. Its unblended
// colours keep inferred trees off roads, building footprints and water.
function trees(group,map,tex,point,sample,metres,bounds){
  const pixels=map.getImageData(0,0,mapSize,mapSize).data
  const [x0,z0]=point(0,0)
  let state=(Math.imul(Math.round(x0),73856093)^Math.imul(Math.round(z0),19349663))||1
  function random(){
    state^=state<<13
    state^=state>>>17
    state^=state<<5
    return (state>>>0)/4294967296
  }
  function colour(x,y){
    const i=(y*mapSize+x)*4
    return (pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2]
  }
  const cells=Math.ceil(metres/10),pivots=[],sizes=[],tiles=[],tones=[]
  const gap=Math.max(1,Math.round(2.7*mapSize/metres))
  map.fillStyle='#2b463b'
  map.beginPath()
  for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
    const u=(i+random())/cells,v=(j+random())/cells
    const a=Math.floor(u*mapSize),b=Math.floor(v*mapSize)
    const ink=colour(a,b),rate=density.get(ink)||0
    if(random()>=rate)continue
    if(a<gap||a>=mapSize-gap||b<gap||b>=mapSize-gap)continue
    if(colour(a-gap,b)!==ink||colour(a+gap,b)!==ink||colour(a,b-gap)!==ink||colour(a,b+gap)!==ink)continue
    const [x,z]=point(u,v)
    const h=rate>.8?8+random()*11:3+random()*9,w=h*(.78+random()*.36)
    const type=h<4.2?3:Math.floor(random()*3)
    const delta=1.6/metres
    if(Math.hypot(sample(u+delta,v)-sample(u-delta,v),sample(u,v+delta)-sample(u,v-delta))>3.65)continue
    pivots.push(x,sample(u,v)+h*.5-.32,z)
    sizes.push(w,h)
    tiles.push(type%2*.5+.008,type>1?.01:.51)
    tones.push(.53+random()*.46)
    map.moveTo(u+w*.56/metres,v)
    map.arc(u,v,w*.56/metres,0,Math.PI*2)
  }
  if(!tones.length)return
  map.fill()
  const geo=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1))
  geo.instanceCount=tones.length
  geo.setAttribute('pivot',new T.InstancedBufferAttribute(new Float32Array(pivots),3))
  geo.setAttribute('extent',new T.InstancedBufferAttribute(new Float32Array(sizes),2))
  geo.setAttribute('tile',new T.InstancedBufferAttribute(new Float32Array(tiles),2))
  geo.setAttribute('tone',new T.InstancedBufferAttribute(new Float32Array(tones),1))
  geo.boundingSphere=bounds.clone()
  geo.boundingSphere.radius+=22
  const material=new T.MeshBasicMaterial({map:tex.trees,alphaTest:.46,side:T.DoubleSide})
  const depth=new T.MeshDepthMaterial({map:tex.trees,alphaTest:.46,depthPacking:T.RGBADepthPacking,side:T.DoubleSide})
  material.onBeforeCompile=depth.onBeforeCompile=shader=>{
    shader.vertexShader=`
      attribute vec3 pivot;
      attribute vec2 extent, tile;
      attribute float tone;
      varying float brightness;
    `+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvMapUv=tile+uv*vec2(.484,.476);')
      .replace('#include <begin_vertex>',`
        brightness=tone;
        vec3 delta=cameraPosition-pivot;
        vec3 across=normalize(vec3(delta.z,0.,-delta.x)+vec3(.0001,0.,0.));
        vec3 rise=normalize(cross(vec3(delta.x,max(0.,delta.y-3.),delta.z),across));
        vec3 transformed=pivot+position.x*extent.x*across+position.y*extent.y*rise;
      `)
    if(!shader.uniforms.diffuse)return
    shader.fragmentShader='varying float brightness;\n'+shader.fragmentShader.replace('#include <map_fragment>',
      '#include <map_fragment>\ndiffuseColor.rgb*=brightness*vec3(.89,1.,.91);')
  }
  const canopy=new T.Mesh(geo,material)
  canopy.customDepthMaterial=depth
  canopy.castShadow=true
  group.add(canopy)
}

export function drawGround(tile,tex){
  const {point,group,metres,data,sample}=tile
  const {map,mask}=paint(data,metres)
  tile.paintMap=texture(group,mask)
  const [x,z]=point(.5,.5)
  const bounds=new T.Sphere(new T.Vector3(x,sample(.5,.5),z),metres)
  trees(group,map,tex,point,sample,metres,bounds)
  return map.canvas
}
