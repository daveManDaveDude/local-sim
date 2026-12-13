import assert from 'node:assert/strict'
import * as T from 'three'
import {modelCatalogue,usable,inspectGLB} from '../src/model-catalogue.js'
import {supportedFootprint} from '../src/footprints.js'
import {projection} from '../src/stream.js'
import {viewpoint} from '../src/model-fit.js'

const house={extra:true,poly:[[.1,.1],[.17,.1],[.17,.17],[.1,.17]]}
const cliff=x=>88-260*(x-.1)
assert.equal(supportedFootprint(house,cliff,100),false)
assert.equal(supportedFootprint({...house,extra:false},cliff,100),true)
assert.equal(supportedFootprint({...house,minHeight:5},cliff,100),true)
assert.equal(supportedFootprint(house,x=>88-19*x,100),true)
assert.equal(supportedFootprint(house,()=>73,100),true)

const info={id:11,revision:1,license:0,title:'Local monument',lat:51,lon:-3,author:'test'}
assert.ok(usable(info,11))
assert.ok(usable({...info,license:1},11))
assert.ok(!usable({...info,license:77},11))
assert.ok(!usable({...info,lat:500},11))
function glb(props={}){
  const bin=new Float32Array([-2,0,0,2,0,0,0,15,2])
  const meta={asset:{version:'2.0'},scenes:[{nodes:[0]}],scene:0,nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:bin.byteLength}],
    bufferViews:[{buffer:0,byteLength:bin.byteLength}],
    accessors:[{bufferView:0,componentType:5126,type:'VEC3',count:3,min:[-2,0,0],max:[2,15,2]}],...props}
  const text=JSON.stringify(meta)
  const json=Buffer.from(text.padEnd(Math.ceil(text.length/4)*4))
  const total=28+json.length+bin.byteLength
  const words=a=>Buffer.from(new Uint32Array(a).buffer)
  return new Uint8Array(Buffer.concat([words([0x46546c67,2,total,json.length,0x4e4f534a]),json,
    words([bin.byteLength,0x004e4942]),Buffer.from(bin.buffer)]))
}
assert.equal(inspectGLB(glb()),1)
assert.throws(()=>inspectGLB(glb({buffers:[{uri:'https://example.com/texture'}]})))
assert.throws(()=>inspectGLB(glb({images:[{uri:'texture.png'}]})))
assert.throws(()=>inspectGLB(glb().slice(0,29)))
const original=global.fetch
const frame=projection({lat:51,lng:-3}),scene=new T.Group(),requests=[]
try{
  global.fetch=async url=>{
    requests.push(url)
    if(url.endsWith('/model/11/1'))return new Response(glb())
    if(url.endsWith('/info/11'))return Response.json(info)
    return Response.json([11,11])
  }
  const catalogue=modelCatalogue(frame,scene,{ready:()=>true,neighbours:()=>[],height:()=>7,refresh(){},changed(){}})
  async function settle(){
    for(let i=0;i<80&&catalogue.status().busy;i++)await new Promise(r=>setTimeout(r,5))
    assert.equal(catalogue.status().busy,0)
  }
  catalogue.around(0,0)
  await settle()
  assert.equal(catalogue.all().length,1)
  const model=catalogue.all()[0]
  assert.ok(model.covers({poly:[[-.3,.5],[.3,.5],[.1,1]]}))
  assert.ok(!model.covers({poly:[[9,7],[10,7],[10,8]]}))
  const camera=viewpoint(model,{x:0,z:0},()=>7,()=>true)
  assert.ok(camera.fly&&Number.isFinite(camera.heading))
  catalogue.around(5,5)
  assert.equal(requests.length,3)
  catalogue.around(3100,0)
  await settle()
  assert.equal(scene.children.length,0)
  catalogue.dispose()
}finally{global.fetch=original}
console.log('Passed cliff support, model validation, loading, overlap, viewpoint and unloading checks')
