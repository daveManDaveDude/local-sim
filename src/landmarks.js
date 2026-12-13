// Signature of the London Eye. The three OSM ways describe the wheel,
// passenger platform and support frame. Their ordinary 3D parts would be
// interpreted as hundreds of tiny buildings by the street renderer.
export const eyeSite={name:'London Eye',lat:51.503342,lng:-.119678}
// A river view, looking towards the wheel and the South Bank.
export const eyeView={lat:51.50385,lng:-.12179,place:eyeSite.name,postcode:'London',query:eyeSite.name,
  camera:{heading:1.905,pitch:-.08,alt:86}}
const scale=16384
const tileX=(eyeSite.lng+180)*scale/360
const tileY=(1-Math.asinh(Math.tan(eyeSite.lat*Math.PI/180))/Math.PI)*scale/2
const metres=40075016.686*Math.cos(eyeSite.lat*Math.PI/180)/scale

export function identifyLandmarks(data,anchors,tx,ty){
  if(tx!==Math.floor(tileX)||ty!==Math.floor(tileY))return []
  const way=anchors.find(t=>t.ref==='w204068874')
  const poi=data.attractions?.find(t=>t.name===eyeSite.name&&Math.hypot(tx+t.u-tileX,ty+t.v-tileY)*metres<35)
  if(!way&&!poi)return []
  let u=tileX-tx,v=tileY-ty,angle=.127
  if(way?.poly.length>=4){
    // The mapped outline is a long rectangle. Get its axis from the
    // longest edge. Retain the known site if it ceases to be a rectangle.
    const xs=way.poly.map(a=>a[0]),ys=way.poly.map(a=>a[1])
    const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2
    let length=0
    for(let i=0,j=xs.length-1;i<xs.length;j=i++){
      const a=xs[i]-xs[j],b=ys[i]-ys[j],len=Math.hypot(a,b)*metres
      if(len>length&&len>115&&len<145&&Math.hypot(u-cx,v-cy)*metres<10){
        angle=Math.atan(-a/b)
        length=len
        u=cx;v=cy
      }
    }
  }
  const c=Math.cos(angle),s=Math.sin(angle)
  // OpenFreeMap batches unrelated polygons by height without retaining
  // their parent IDs. Test whole individual polygons in the wheel's frame.
  // The envelopes are narrowly fitted to ways 204068874, 153273222, 1133007198.
  function part({poly}){
    const within=(west,east,half)=>poly.every(([a,b])=>{
      const dx=(a-u)*metres,dz=(b-v)*metres
      const x=dx*c+dz*s,z=dz*c-dx*s
      return x>=west&&x<=east&&Math.abs(z)<=half
    })
    return within(-5.5,5.5,69)||within(-10,15,33)||within(-6,41,15)
  }
  data.buildings=data.buildings.filter(b=>!part(b))
  return [{name:eyeSite.name,u,v,angle}]
}
