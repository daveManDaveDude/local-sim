import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {mkdirSync} from 'node:fs'
import {launch,origin} from './test-browser.mjs'

// Optional end-to-end check against real Photon and map tiles. For the
// server version, run tools/serve.mjs separately on the default port.
const portable=process.argv.includes('--portable')
const browser=await launch()
mkdirSync('sources',{recursive:true})
try{
  const page=await browser.newPage({viewport:{width:1180,height:760}})
  const errors=[],queries=[]
  page.setDefaultTimeout(90000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{
    const u=new URL(r.url())
    if(u.hostname==='photon.komoot.io')queries.push(u.searchParams.get('q'))
    if(u.hostname==='api.postcodes.io')errors.push('Unexpected postcode request')
  })
  await page.goto(portable?pathToFileURL('World Explorer.html').href:origin)
  await page.waitForSelector('#boot',{state:'detached'})
  const shot=name=>page.screenshot({path:'sources/search-'+name+'.jpg',quality:90})
  const search=async q=>{
    const count=queries.length
    await page.fill('#postcode-input',q)
    assert.equal(queries.length,count)
    await page.press('#postcode-input','Enter')
    await page.waitForSelector('#match-list button, #postcode-status.error')
    if(await page.isVisible('#postcode-status.error'))throw Error(await page.textContent('#postcode-status'))
    console.log(q,await page.locator('#match-list button').allTextContents().then(rows=>rows.slice(0,4)))
    assert.equal(queries.at(-1),q)
    assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('#match-list button')),true)
  }
  const travel=async (name,lat,lon)=>{
    await page.keyboard.press('Enter')
    await page.waitForFunction(()=>!document.querySelector('#destinations').open||document.querySelector('#postcode-status.error'))
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    await page.waitForFunction(()=>Number(document.querySelector('#tile-state').dataset.detailed)>0)
    assert.match(await page.textContent('#place'),name)
    const pos=await page.textContent('#latlon')
    const [y,x]=pos.match(/\d+\.\d+/g).map(Number)
    assert.ok(Math.abs(y-Math.abs(lat))<.04&&Math.abs(x-Math.abs(lon))<.04,pos)
    assert.ok(pos.includes(lat<0?'S':'N')&&pos.includes(lon<0?'W':'E'),pos)
    console.log(await page.title(),pos)
  }
  await shot(portable?'portable-start':'start')
  if(!portable){
    await search('Paris')
    assert.ok(await page.locator('#match-list button').count()>1)
    await shot('cities')
    await page.setViewportSize({width:390,height:844})
    await shot('mobile')
    await page.setViewportSize({width:1180,height:760})
    await page.click('#clear-matches')
    await search('Wrights Lane, Torquay')
    await shot('street')
    await travel(/Wright.s Lane/,50.48,-3.54)
    await shot('torquay')
  }else{
    await search('Shibuya, Tokyo')
    await travel(/Shibuya/,35.66,139.70)
    await shot('tokyo')
  }
  await page.keyboard.press('l')
  await page.waitForSelector('#quick-trips')
  assert.equal(await page.inputValue('#postcode-input'),queries.at(-1))
  assert.deepEqual(errors,[])
  console.log('Live search passed',queries)
}finally{await browser.close()}
