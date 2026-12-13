import {clamp} from './geo.js'

// A separable square minimum or maximum. Each index enters the deque once.
// The work stays linear even when a window spans many pixels at high latitude.
function extrema(data,side,radius,minimum){
  const queue=new Int32Array(side)
  function pass(src,dx,dz){
    const out=new Float32Array(src.length)
    for(let y=0;y<side;y++){
      let head=0,tail=0,next=0
      const origin=y*dz
      for(let x=0;x<side;x++){
        while(head<tail&&queue[head]<x-radius)head++
        while(next<side&&next<=x+radius){
          const value=src[origin+next*dx]
          while(tail>head){
            const prev=src[origin+queue[tail-1]*dx]
            if(minimum?prev<value:prev>value)break
            tail--
          }
          queue[tail++]=next++
        }
        out[origin+x*dx]=src[origin+queue[head]*dx]
      }
    }
    return out
  }
  return pass(pass(data,1,side),side,1)
}

export function bareGround(data,side,radius){
  // A morphological opening lets a street-level window pass under isolated
  // surface objects. On a plane, min then max restores the original gradient.
  const low=extrema(data,side,radius,true)
  const base=extrema(low,side,radius,false)
  const minimum=extrema(base,side,radius,true)
  const maximum=extrema(base,side,radius,false)
  const ramp=(x,a,b)=>{
    const t=clamp((x-a)/(b-a),0,1)
    return t*t*(3-2*t)
  }
  const result=new Float32Array(data.length)
  for(let i=0;i<data.length;i++){
    const rise=data[i]-base[i],relief=maximum[i]-minimum[i]
    // Ignore small differences and reduce correction on steep slopes, on
    // tall outcrops, and near genuine changes of relief.
    const confidence=ramp(rise-.11*relief,.9,3.3)*(1-ramp(relief,22,58))*(1-ramp(rise,32,55))
    result[i]=data[i]-rise*confidence
  }
  return result
}

// A z14 view occupies 128 pixels of the z12 global surface model. Copy a
// halo for all three window operations, also across z12 file boundaries.
export async function globalGround(tx,ty,load){
  const px=40075016.686/(4096*512*Math.cosh(Math.PI*(1-(ty+.5)/8192)))
  const radius=clamp(Math.round(170/px),2,36),border=3*radius+2
  const side=128+2*border,left=tx*128-border,top=ty*128-border
  const cx=tx>>2,cy=ty>>2
  const centre=await load(cx,cy)
  const field=new Float32Array(side*side)
  const jobs=[]
  async function fill(i,j){
    const preferred=i===cx&&j===cy?centre:await load((i+4096)%4096,j).catch(()=>null)
    const image=preferred||centre
    const x0=Math.max(0,i*512-left),x1=Math.min(side,i*512-left+512)
    const z0=Math.max(0,j*512-top),z1=Math.min(side,j*512-top+512)
    for(let z=z0;z<z1;z++){
      const row=512*clamp(top+z-(preferred?j:cy)*512,0,511)
      for(let x=x0;x<x1;x++){
        const col=clamp(left+x-(preferred?i:cx)*512,0,511)
        field[z*side+x]=image[row+col]
      }
    }
  }
  for(let j=top>>9;j*512<top+side;j++)
    for(let i=left>>9;i*512<left+side;i++)jobs.push(fill(i,j))
  await Promise.all(jobs)
  const heights=bareGround(field,side,radius)
  return {heights,side,border}
}
