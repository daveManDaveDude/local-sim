// Run with real map services against the built browser application.
import assert from 'node:assert/strict'
import {launch,origin,local} from './test-browser.mjs'
import {mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
mkdirSync('sources',{recursive:true})
const browser=await launch()
try{
  const page=await browser.newPage({viewport:{width:1250,height:780}})
  page.setDefaultTimeout(90000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,200))})
  page.on('console',m=>{if(m.type()==='error'||m.text().includes('map tile'))console.log(m.text().slice(0,235))})
  if(!process.argv.includes('--server'))await page.route(origin+'/**',local)
  const mirror=process.argv.includes('--mirror')
  if(mirror)await page.route('https://tiles.overturemaps.org/**/buildings.pmtiles*',r=>r.abort())
  if(process.argv.includes('--no-buildings')){
    await page.route('**/buildings.pmtiles*',r=>r.abort())
  }
  const fallback=process.argv.includes('--no-buildings')
  let indexRequests=0
  if(process.argv.includes('--drop-index')){
    await page.route('https://huggingface.co/datasets/milleleaf/world-buildings/resolve/main/index.json',
      route=>++indexRequests===1?route.abort():route.continue())
  }
  const shot=name=>page.screenshot({path:'sources/check-'+(fallback?'fallback-':mirror?'mirror-':'')+name+'.jpg',quality:90})
  async function ready(){
    await page.waitForFunction(()=>document.querySelector('#postcode-status.error')||!document.querySelector('#destinations').open&&
      document.querySelector('#tile-state').dataset.buildings!==undefined&&
      !document.querySelector('#tile-state').textContent.includes('Loading'))
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    assert.equal(await page.textContent('#tile-state'),'')
    const stats=await page.locator('#tile-state').evaluate(el=>({...el.dataset}))
    console.log(await page.innerText('#place'),await page.innerText('#street'),stats)
    return stats
  }
  const start=process.argv.includes('--cornwall')?'TR27 5HL':'London Eye'
  const entry=process.argv.includes('--portable')?pathToFileURL('World Explorer.html').href:origin+'/'
  await page.goto(entry+'#visit='+encodeURIComponent(start))
  await page.waitForSelector('#boot',{state:'detached'})
  async function visit(query){
    await page.click('#destination')
    await page.fill('#postcode-input',query)
    await page.click('#travel')
    await page.waitForSelector('#destinations',{state:'hidden'})
    return ready()
  }
  if(start==='London Eye'){
    const marks=await ready()
    await shot('eye')
    assert.ok(marks.landmarks.split(', ').includes('London Eye'))
    if(fallback)assert.ok(['alternate','base'].includes(marks.buildingSource))
    await page.click('#open-map')
    await page.getByText('London Eye · Fly to viewpoint',{exact:true}).click()
    await page.waitForSelector('#atlas',{state:'hidden'})
    await page.click('#walk')
    await page.waitForFunction(()=>document.querySelector('#altitude').textContent.includes('elevation'))
    await shot('eye-walk')
  }
  if(!process.argv.includes('--eye')){
    if(start!=='TR27 5HL'){
      await page.goto(entry+'#visit=TR27%205HL')
      await page.waitForFunction(()=>document.querySelector('#current-code').textContent==='TR27 5HL')
    }
    const rural=await ready()
    await shot('cornwall')
    // Even on a first visit with both building hosts blocked, this
    // neighbourhood must keep its mapped outlines and visible streets.
    assert.ok(Number(rural.extra)>250,JSON.stringify(rural))
    if(fallback)assert.equal(rural.buildingSource,'alternate')
    if(process.argv.includes('--drop-index'))assert.ok(indexRequests>=2)
    if(mirror)assert.equal(rural.buildingSource,'mirror')
    await page.click('#fly')
    await page.click('#home')
    await page.waitForFunction(()=>document.querySelector('#altitude').textContent.includes('86 m'))
    await shot('cornwall-fly')
    await page.click('#walk')
    await page.waitForFunction(()=>document.querySelector('#altitude').textContent.includes('elevation'))
    await shot('cornwall-walk')
  }
  if(!process.argv.includes('--eye')&&start!=='TR27 5HL'){
    const existing=await visit('[REDACTED POSTCODE]')
    assert.ok(Number(existing.buildings)>1500)
    if(fallback)assert.ok(['alternate','base'].includes(existing.buildingSource))
    await page.click('#walk')
    await page.waitForFunction(()=>document.querySelector('#altitude').textContent.includes('elevation'))
    await shot('wrights')
  }
  assert.deepEqual(errors,[])
  console.log('Passed building checks')
}finally{await browser.close()}
