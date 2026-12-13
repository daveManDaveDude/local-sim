import * as T from 'three'

const mix=(a,b,t)=>a+(b-a)*t
const between=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)]
const at=(p,y)=>[p[0],y,p[1]]
const soffit=new T.Color(0xb5afa3)
const fascia=new T.Color(0xe4e0d5)
const edge=new T.Color(0x343437)
const slateCap=new T.Color(0x51545a)
const clayCap=new T.Color(0x955038)

// Each pair of neighbouring roof edges shares a mitred corner. Stop at party
// walls so an overhang cannot run through the next house on a stepped terrace.
function overhang(poly,sign,inside,depth){
  const n=poly.length
  const edges=poly.map(([x,z],i)=>{
    const [bx,bz]=poly[(i+1)%n]
    const length=Math.hypot(bx-x,bz-z)
    const nx=sign*(bz-z)/(length||1),nz=sign*(x-bx)/(length||1)
    const shared=inside((x+bx)/2+nx*.08,(z+bz)/2+nz*.08)
    return {nx,nz,length,d:shared?0:depth}
  })
  return poly.map(([x,z],i)=>{
    const a=edges[(i+n-1)%n],b=edges[i]
    const cross=a.nx*b.nz-b.nx*a.nz
    let dx,dz
    if(Math.abs(cross)<.001){
      dx=a.nx*Math.min(a.d,b.d)
      dz=a.nz*Math.min(a.d,b.d)
    }else{
      dx=(a.d*b.nz-b.d*a.nz)/cross
      dz=(b.d*a.nx-a.d*b.nx)/cross
    }
    // Avoid spikes and inverted corners on short or acute outline segments.
    const limit=Math.min(depth*1.65,.45*a.length,.45*b.length)
    const scale=Math.min(1,limit/(Math.hypot(dx,dz)||1))
    return [x+dx*scale,z+dz*scale]
  })
}

export function buildRoof(poly,datum,rise,dx,dz,dark,inside,roof,trim,tint){
  const outline=poly.map(([x,z])=>new T.Vector2(x,z))
  const sign=Math.sign(T.ShapeUtils.area(outline))
  const outer=overhang(poly,sign,inside,rise?.31:.16)
  const along=([x,z])=>x*dx+z*dz
  const across=([x,z])=>z*dx-x*dz
  const low=Math.min(...poly.map(across)),high=Math.max(...poly.map(across))
  const mid=(low+high)/2,slope=rise/Math.max(.01,high-mid)
  const distance=p=>across(p)-mid
  const height=p=>datum+rise-slope*Math.abs(distance(p))
  const depth=rise?.32:.19
  const underside=p=>height(p)-depth
  const uv=p=>[along(p)/3.1,rise?-Math.abs(distance(p))*Math.hypot(1,slope)/2.7:distance(p)/2.7]
  const cut=(a,b)=>distance(a)/(distance(a)-distance(b))
  const crosses=(a,b)=>(distance(a)<0)!==(distance(b)<0)
  const vertex=p=>at(p,height(p))
  function tile(a,b,c){
    // Three's 2D triangulator uses X/Y, but these coordinates are X/Z.
    // Winding must be reversed for an upward-facing normal.
    const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    if(Math.abs(area)<1e-10)return
    if(area>0)[b,c]=[c,b]
    roof.tri(vertex(a),vertex(b),vertex(c),uv(a),uv(b),uv(c),tint)
  }
  for(const ids of T.ShapeUtils.triangulateShape(outline,[])){
    const triangle=ids.map(i=>poly[i])
    if(!rise){tile(...triangle);continue}
    const sides=[[],[]]
    for(let j=0;j<3;j++){
      const a=triangle[j],b=triangle[(j+1)%3]
      sides[distance(a)<0?0:1].push(a)
      if(crosses(a,b)){
        const p=between(a,b,cut(a,b))
        sides[0].push(p)
        sides[1].push(p)
      }
    }
    for(const side of sides)for(let i=2;i<side.length;i++)tile(side[0],side[i-1],side[i])
  }

  // One profile supplies the roof lip, underside and upper wall. Splitting
  // them at the very same ridge point prevents daylight through the gables.
  const ends=[],walls=[]
  function lip(a,b,c,d){
    const aa=at(a,underside(a)),bb=at(b,underside(b))
    walls.push([aa,bb])
    tile(a,b,c)
    tile(a,c,d)
    const cc=at(c,underside(c)),dd=at(d,underside(d))
    trim.quad(aa,bb,cc,dd,soffit)
    const band=rise?.105:.075
    const e=at(c,height(c)-band),f=at(d,height(d)-band)
    trim.quad(dd,cc,e,f,fascia)
    trim.quad(f,e,vertex(c),vertex(d),edge)
  }
  for(let i=0;i<poly.length;i++){
    const j=(i+1)%poly.length
    const a=poly[i],b=poly[j],c=outer[j],d=outer[i]
    if(rise&&crosses(a,b)){
      const t=cut(a,b),p=between(a,b,t)
      const q=crosses(d,c)?between(d,c,cut(d,c)):between(d,c,t)
      ends.push({p,q})
      lip(a,p,q,d)
      lip(p,b,c,q)
    }else lip(a,b,c,d)
  }
  // Pair crossings, since a concave building may have several disjoint ridges.
  ends.sort((a,b)=>along(a.p)-along(b.p))
  let chimney,longest=0
  for(let i=1;i<ends.length;i+=2){
    const a=ends[i-1],b=ends[i]
    const span=along(b.p)-along(a.p)
    if(span<.05)continue
    if(span>longest&&span>1.6){
      longest=span
      chimney=between(a.p,b.p,Math.max(.26,.72/span))
    }
    const material=dark?slateCap:clayCap
    const crest=p=>{
      const y=height(p)
      return [[p[0]-.115*dz,y-slope*.115,p[1]+.115*dx],at(p,y+.083),
        [p[0]+.115*dz,y-slope*.115,p[1]-.115*dx]]
    }
    const [l,m,r]=crest(a.q),[u,v,w]=crest(b.q)
    trim.quad(l,m,v,u,material)
    trim.quad(m,r,w,v,material)
    trim.tri(l,m,r,[0,0],[0,1],[1,0],material)
    trim.tri(u,v,w,[0,0],[0,1],[1,0],material)
  }
  return {sign,along,walls,eave:datum-depth,chimney}
}
