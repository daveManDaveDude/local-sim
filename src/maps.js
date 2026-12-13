import {rad} from './geo.js'
const el=id=>document.getElementById(id)
const TAU=Math.PI*2
const cardinal=['N','NE','E','SE','S','SW','W','NW']
export function compass(heading){
  const c=el('compass').getContext('2d')
  c.setTransform(2,0,0,2,340,0);c.clearRect(-170,0,340,54)
  const a=(heading/rad%360+360)%360
  c.textAlign='center'
  for(let i=Math.floor(a/5)-12;i<Math.floor(a/5)+13;i++){
    const x=(i*5-a)*2.85
    c.globalAlpha=Math.min(1,Math.max(0,(165-Math.abs(x))/66))
    const d=(i*5+360)%360
    c.fillStyle='#fff'
    const major=i%3===0
    c.fillRect(x-.65,22,1.3,major?9:5)
    if(i%9===0){
      c.font='bold 13px Inter Variable, sans-serif'
      c.fillText(cardinal[d/45],x,15)
    }
  }
  c.globalAlpha=1;c.fillStyle='#ffda58'
  c.beginPath();c.moveTo(-4,36);c.lineTo(4,36);c.lineTo(0,30);c.fill()
  c.font='bold 12px Inter Variable, sans-serif'
  c.fillText(String(Math.round(a)%360).padStart(3,'0')+'°',0,51)
}

export function createMap() {
  return function draw(player,large=false,photos=[],stream,names,focus) {
    const canvas=el(large?'map':'mini'),w=canvas.width,h=canvas.height
    const c=canvas.getContext('2d'),scale=large?w/focus.width:1.78
    const x=large?focus.x:player.x,z=large?focus.z:player.z
    const sx=a=>w/2+(a-x)*scale,sy=a=>h/2+(a-z)*scale
    c.setTransform(1,0,0,1,0,0)
    c.fillStyle='#18252d';c.fillRect(0,0,w,h)
    stream.paint(c,sx,sy)
    if(stream.route&&player.drive){
      const {points,distances,progress}=stream.route
      c.save()
      c.beginPath()
      c.moveTo(sx(player.x),sy(player.z))
      for(let i=1;i<points.length;i++){
        if(distances[i]<=progress)continue
        c.lineTo(sx(points[i].x),sy(points[i].z))
        if(distances[i]>progress+4000)break
      }
      c.lineJoin='round'
      c.strokeStyle='#102532';c.lineWidth=large?17:12;c.stroke()
      c.strokeStyle='#43f5ff';c.lineWidth=large?11:7;c.stroke()
      const end=points.at(-1)
      c.beginPath();c.arc(sx(end.x),sy(end.z),large?15:11,0,TAU)
      c.fillStyle='#43f5ff';c.fill()
      c.lineWidth=4;c.strokeStyle='#102532';c.stroke()
      c.restore()
    }
    const labels=[...names.entries()].sort(([,a],[,b])=>b.len-a.len)
    c.textAlign='center';c.textBaseline='middle'
    c.lineJoin='round';c.lineWidth=5
    const boxes=[]
    for(const [name,s] of labels) {
      const u=sx(s.ax+s.dx/2),v=sy(s.az+s.dz/2)
      if(u<15||v<10||u>w-10||v>h-10||Math.hypot(u-sx(player.x),v-sy(player.z))<46)continue
      const big=s.road.w>6
      c.font=(big?'650 ':'540 ')+(large?24:big?24:21)+'px Inter Variable, sans-serif'
      const angle=Math.atan2(s.dz,s.dx)
      const len=c.measureText(name).width
      const rx=Math.abs(Math.cos(angle))*len/2+17,ry=Math.abs(Math.sin(angle))*len/2+17
      if(boxes.some(([a,b,dx,dy])=>Math.abs(a-u)<rx+dx&&Math.abs(b-v)<ry+dy))continue
      boxes.push([u,v,rx,ry])
      c.save();c.translate(u,v)
      c.rotate(angle+(Math.cos(angle)<0?Math.PI:0))
      c.strokeStyle='#202932';c.fillStyle=big?'#f7f6ed':'#d7dee3'
      c.strokeText(name,0,0);c.fillText(name,0,0);c.restore()
    }
    if(large){
      for(const p of photos){
        c.beginPath();c.arc(sx(p.x),sy(p.z),11,0,TAU)
        c.fillStyle='#ffda58'
        c.strokeStyle='#0f1c27';c.lineWidth=4;c.stroke();c.fill()
      }
    }
    c.save();c.translate(sx(player.x),sy(player.z));c.rotate(player.heading)
    const spread=large?90:110
    const beam=c.createRadialGradient(0,0,4,0,0,spread)
    beam.addColorStop(0,'#ffdb5870');beam.addColorStop(1,'#ffdb5800')
    c.fillStyle=beam;c.beginPath();c.moveTo(0,0);c.arc(0,0,spread,-2.25,-.89);c.fill()
    c.fillStyle='#ffda58';c.strokeStyle='#182027';c.lineWidth=5
    c.beginPath();c.moveTo(0,-26);c.lineTo(19,21);c.lineTo(0,13);c.lineTo(-19,21);c.closePath()
    c.stroke();c.fill();c.restore()
    c.fillStyle='#10171edb';c.beginPath();c.arc(44,44,27,0,TAU);c.fill()
    c.font='bold 23px Inter Variable,sans-serif';c.fillStyle='#fff';c.fillText('N',44,49)
    c.fillStyle='#ffda58';c.beginPath();c.moveTo(44,22);c.lineTo(38,31);c.lineTo(50,31);c.fill()
    const units=large?(focus.width>1300?200:100):50
    c.fillStyle='white';c.fillRect(23,h-23,units*scale,3)
    c.font='600 18px Inter Variable, sans-serif';c.strokeStyle='#182027';c.lineWidth=4
    c.strokeText(units+' m',23+units*scale/2,h-39);c.fillText(units+' m',23+units*scale/2,h-39)
  }
}
