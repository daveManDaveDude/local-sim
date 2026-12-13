// Browser test input only. Exercise the production MVT decoder including
// road labels, courtyards and height tags, without any network dependency.
import {PbfWriter} from 'pbf'
import {readFileSync,existsSync} from 'node:fs'

function neighbourhood(){
  const roads=[],buildings=[],areas=[]
  const box=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
  for(let row=0;row<12;row++){
    const z=(row+.5)/12
    roads.push({pts:[[0,z],[1,z]],kind:'minor',name:'Grove '+(row+1)})
    if(row%3===0)roads.push({pts:[[z,0],[z,1]],kind:'secondary',name:'Avenue '+(row+1)})
    for(let k=0;k<64;k++){
      const x=(k+.5)/64
      if(Math.abs(x*12%3-.5)<.18)continue
      const tall=k%9===0
      const inner=tall?[box(x+.003,z+.012,.005,.005).reverse()]:[]
      buildings.push({poly:box(x,z+.008,.011,.012),height:tall?22:8,holes:inner})
      buildings.push({poly:box(x,z-.018,.011,.011),height:5,holes:[]})
    }
  }
  areas.push({poly:box(0,0,1,1),kind:'residential',holes:[]})
  return {roads,buildings,areas}
}
export function fixture(tx,ty,segments=[],footprints=null,buildingLayer='building'){
  const reference='sources/benchmark/torquay/'+tx+'-'+ty+'.json'
  const data=existsSync(reference)?JSON.parse(readFileSync(reference)):neighbourhood()
  const tile=new PbfWriter()
  const layer=(name,items,properties)=>tile.writeMessage(3,(_,p)=>{
    p.writeVarintField(15,2)
    p.writeStringField(1,name)
    p.writeVarintField(5,4096)
    const keys=new Map(),values=new Map()
    function id(map,value){
      if(!map.has(value))map.set(value,map.size)
      return map.get(value)
    }
    for(const item of items)p.writeMessage(2,(_,f)=>{
      const tags=[]
      for(const [k,v] of Object.entries(properties(item)))if(v!=null)tags.push(id(keys,k),id(values,v))
      f.writePackedVarint(2,tags)
      f.writeVarintField(3,item.poly?3:2)
      let x=0,y=0
      const commands=[]
      for(let line of item.pts?[item.pts]:[item.poly,...item.holes]){
        const zig=n=>((n<<1)^(n>>31))>>>0
        line.forEach(([u,v],i)=>{
          if(i===0)commands.push(9)
          if(i===1)commands.push(((line.length-1)<<3)|2)
          const a=Math.round(u*4096),b=Math.round(v*4096)
          commands.push(zig(a-x),zig(b-y))
          x=a;y=b
        })
        if(item.poly)commands.push(15)
      }
      f.writePackedVarint(4,commands)
    },null)
    for(const key of keys.keys())p.writeStringField(3,key)
    for(const val of values.keys())p.writeMessage(4,(_,v)=>{
      if(typeof val==='number')v.writeDoubleField(3,val)
      else v.writeStringField(1,val)
    },null)
  },null)
  if(segments.length)layer('segment',segments,r=>r.properties)
  const kind=r=>r.kind==='residential'?'minor':r.kind
  layer('transportation',data.roads,r=>({class:kind(r)}))
  layer('transportation_name',data.roads.filter(r=>r.name),r=>({class:kind(r),name:r.name}))
  if(footprints)layer(buildingLayer,footprints,b=>b.properties)
  else layer('building',data.buildings,b=>({render_height:b.height,render_min_height:b.minHeight||0}))
  layer('landuse',data.areas,a=>({class:a.kind==='urban'?'residential':a.kind}))
  return Buffer.from(tile.finish())
}
