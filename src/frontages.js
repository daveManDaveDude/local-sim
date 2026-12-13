import * as T from 'three'

// Source pixels are measured on the bundled, unmodified Geograph photographs.
// Each vertical strip follows the 3D wall or bay. The strips keep window mullions
// vertical and allow for the foreshortening of the pitched camera.
function strips(mesh,texture,points,colour) {
  const {width,height}=texture.image
  const uv=([x,y])=>[x/width,1-y/height]
  for(let i=1;i<points.length;i++){
    const [a,d,bl,tl]=points[i-1], [b,c,br,tr]=points[i]
    mesh.tri(a,b,c,uv(bl),uv(br),uv(tr),colour)
    mesh.tri(c,d,a,uv(tr),uv(tl),uv(bl),colour)
  }
}
const white=new T.Color(0xffffff)

export function frontages(scene,tex,surface,boxes){
  const windowMesh=surface(scene,tex.bays)
  const shutterMesh=surface(scene,tex.doors)
  const plaster=surface(scene,tex.concrete)
  const details=boxes(scene)
  function finish(){
    for(const part of [windowMesh,shutterMesh,plaster])part.add()
    details.finish()
  }
  function frame(a,b,sign){
    // +u is right as seen from the street. +d extends out of the wall.
    if(sign>0)[a,b]=[b,a]
    const width=Math.hypot(b[0]-a[0],b[1]-a[1])
    const tx=(b[0]-a[0])/width,tz=(b[1]-a[1])/width
    const point=(u,y,d=0)=>[a[0]+tx*u-tz*d,y,a[1]+tz*u+tx*d]
    const rot=-Math.atan2(tz,tx)
    const bar=(u,y,d,w,h,depth,colour)=>details(...point(u,y,d),w,h,depth,colour,rot)
    return {width,point,bar}
  }
  function bay(f,flipped,floor,y,red){
    // Geograph 6278075, Shirburn Road. Project a two-storey bow window,
    // including the inter-storey hanging tiles, over five angled faces.
    const {width,point,bar}=f
    const centre=(flipped?.66:.34)*width,w=Math.min(3.08,width*.52)
    const bottom=floor+(y-floor)*.158,top=y-.1
    const pixels=red?[522,539,554,570,586,595]:[409,425,439,460,476,485]
    const depth=[.045,.445,.575,.575,.445,.045]
    const edges=[-.5,-.32,-.115,.115,.32,.5]
    const shade=new T.Color().setScalar(red?1.14:1.04)
    const columns=edges.map((k,i)=>{
      const u=centre+k*w,x=pixels[i]
      const at=height=>point(u,height,depth[i])
      return [at(bottom),at(top),[x,318],[x,red?195:193]]
    })
    strips(windowMesh,tex.bays,columns,shade)
    for(let i=1;i<columns.length;i++){
      const [a]=columns[i-1],[b]=columns[i]
      const base=p=>[p[0],floor-.65,p[2]]
      plaster.quad(base(a),base(b),b,a,white,0,0,.45,.65)
    }
    bar(centre,bottom,.305,w+.14,.105,.72,0xdeddd1)
    bar(centre,top,.295,w+.18,.16,.75,0x494745)
    bar(centre,top-.095,.295,w+.09,.087,.68,0xe0dfd8)
  }
  function door(f,u,w,y,h,old=false){
    // Geograph 4265033, Thurlow Hill. Keep the foreground grass and cars off the door.
    const {point,bar}=f
    const col=(s,x,top,bottom)=>[point(u+s*w,y,.048),point(u+s*w,y+h,.048),[x,bottom],[x,top]]
    const corners=old?[col(-.5,776,357,542),col(.5,942,366,531)]:
      [col(-.5,977,349,541),col(.5,1144,358,540)]
    strips(shutterMesh,tex.doors,corners,new T.Color().setScalar(.74))
    bar(u,y+h,.065,w+.32,.19,.24,0xe0ded5)
    for(const side of [-1,1])bar(u+side*(w+.12)/2,y+h/2,.06,.12,h,.16,0x8a8980)
  }
  return {frame,bay,door,finish}
}
