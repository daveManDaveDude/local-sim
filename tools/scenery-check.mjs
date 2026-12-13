// Reproducible sightlines on live data. A small test entry point uses the
// same scene, stream and camera as the production browser.
import {launch,local,origin} from './test-browser.mjs'
import {build} from 'vite'
import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'

const result=await build({configFile:false,logLevel:'error',plugins:[{
  name:'inspect-scene',
  transform(code,id){
    if(id.endsWith('/src/stream.js'))return code.replace('return {home,group,frame,','return {loaded,home,group,frame,')
  }
}],build:{write:false,lib:{entry:'tools/scenery-probe.js',name:'Probe',formats:['iife']}}})
const js=(Array.isArray(result)?result[0]:result).output.find(item=>item.type==='chunk').code
const browser=await launch()
mkdirSync('sources',{recursive:true})
const tag=process.argv.includes('--base')?'base-':process.argv.includes('--osm')?'osm-':''
try{
  const page=await browser.newPage({viewport:{width:1218,height:843}})
  const errors=[]
  page.on('requestfailed',req=>{if(!req.failure()?.errorText?.includes('ABORT'))console.log(req.url().slice(0,110),req.failure()?.errorText)})
  page.on('pageerror',e=>{console.log(e.message.slice(0,250));errors.push(e.message)})
  page.on('console',m=>{if(['error','warning'].includes(m.type())&&!m.text().includes('Failed to load resource')&&!m.text().includes('WebGL Driver'))console.log(m.text().slice(0,520))})
  await page.route(origin+'/**',route=>route.request().url()===origin+'/'?
    route.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><canvas></canvas>'}):local(route))
  if(tag==='osm-')await page.route('**/buildings.pmtiles*',r=>r.abort())
  if(process.argv.includes('--offline-models'))await page.route('https://3dmr.eu/**',r=>r.abort())
  await page.goto(origin)
  await page.addScriptTag({content:js})
  for(const name of process.argv.slice(2).filter(s=>!s.startsWith('--'))){
    const out=await page.evaluate(n=>window.Probe.inspect(n),name)
    console.log(name,JSON.stringify(out.summary).slice(0,600))
    writeFileSync('sources/'+tag+name+'-scene.json',JSON.stringify(out))
    await page.screenshot({path:'sources/'+tag+name+'-scene.jpg',quality:92})
    assert.ok(out.summary.detailed>0)
    assert.equal(out.summary.missing,0)
    assert.equal(out.summary.degraded,false)
    const expected={paris:'Eiffel Tower',rome:'Colosseum',berlin:'Brandenburg Gate',london:'Elizabeth Tower'}
    if(name==='cliff'&&!tag){
      assert.equal(out.buildings.filter(b=>b.extra&&b.x>=-87&&b.x<=-43&&b.z< -88&&b.z> -153&&b.r>8).length,0)
      assert.ok(out.summary.source.extra>0)
    }
    if(expected[name]&&!tag&&!process.argv.includes('--offline-models')){
      assert.ok(out.summary.models.some(([t])=>t.includes(expected[name])),'Missing '+expected[name])
      if(name==='paris')assert.ok(!out.remaining.some(([h,min])=>h===58&&min===4))
    }
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
