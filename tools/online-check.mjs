// Offline contract tests only. No account, live Maps requests or billable events.
import {launch,local} from './test-browser.mjs'
import assert from 'node:assert/strict'

const browser=await launch()
const target=new URL('/online.html#lat=50.48&lng=-3.54&heading=71&height=55&ground=45',process.env.SIM_URL||'http://127.0.0.1:4173').href
const fakeMaps=`
class Model extends HTMLElement { constructor(opts){super(); Object.assign(this,opts)} }
customElements.define('test-model',Model)
class Panorama {
  constructor(div,options){this.setOptions(options)}
  setOptions(opts){this.pov=opts.pov}
  getPosition(){return {lat:()=>50.48,lng:()=>-3.54}}
  getPov(){return {heading:97}}
  setVisible(v){}
  addListener(){}
}
window.google={maps:{event:{trigger(){}},async importLibrary(name){
  if(name==='maps3d')return {Map3DElement:Model,MapMode:{SATELLITE:'SATELLITE'}}
  if(name!=='streetView')throw Error(name)
  return {StreetViewPanorama:Panorama,StreetViewPreference:{NEAREST:'nearest'},StreetViewSource:{OUTDOOR:'outdoor'},
    StreetViewService:class {async getPanorama(request){
      if(window.noCoverage)throw 'ZERO_RESULTS'
      window.lastRequest=request
      return {data:{location:{pano:'local-fixture'}}}
    }}}
}}}
window.startExplorer()`
try{
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const failures=[]
  page.on('pageerror',e=>failures.push(e.message))
  const requests=[]
  let network='mock'
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===new URL(target).origin)return local(route)
    requests.push(url.origin+url.pathname)
    assert.equal(url.href.split('?')[0],'https://maps.googleapis.com/maps/api/js')
    if(network==='fail')return route.abort()
    return route.fulfill({contentType:'application/javascript',body:network==='auth'?'window.gm_authFailure()':fakeMaps})
  })
  const go=async()=>{
    await page.fill('#key','offline-fixture')
    await page.click('#go')
    assert.equal(await page.inputValue('#key'),'')
    assert.equal(page.url(),target)
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0)
  }
  await page.goto(target)
  assert.equal(requests.length,0)
  await go()
  await page.waitForSelector('#air test-model',{state:'attached'})
  const camera=()=>page.locator('test-model').evaluate(m=>m.cameraPosition)
  assert.deepEqual(await camera(),{lat:50.48,lng:-3.54,altitude:100})
  await page.keyboard.down('w')
  await page.waitForFunction(()=>document.querySelector('test-model').cameraPosition.lng> -3.54)
  await page.keyboard.up('w')
  await page.click('#reset')
  await page.evaluate(()=>window.noCoverage=true)
  await page.click('#street')
  await page.getByText('No outdoor panorama',{exact:false}).waitFor()
  await page.evaluate(()=>window.noCoverage=false)
  await page.keyboard.press('f')
  await page.waitForSelector('#panorama')
  assert.equal(await page.evaluate(()=>lastRequest.radius),55)
  assert.ok(await page.isHidden('#air'))
  await page.keyboard.press('f')
  await page.waitForSelector('#air')
  assert.equal((await camera()).lat,50.48)
  assert.equal(await page.locator('test-model').evaluate(m=>m.heading),97)
  assert.ok(await page.isHidden('#panorama'))
  for(network of ['fail','auth']){
    await page.reload()
    await go()
    await page.getByText('Reload to try again').waitFor()
    assert.match(await page.textContent('#notice'),network==='fail'?/could not load/:/rejected/)
  }
  assert.equal(requests.length,3)
  assert.deepEqual(failures,[])
  console.log('Passed isolated Google viewer checks using simulated API responses')
}finally{await browser.close()}
