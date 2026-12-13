// Cold starts with Overture Buildings blocked. The map and postcode
// providers are live and no location geometry is included in this test.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {mkdirSync} from 'node:fs'
import {launch,origin} from './test-browser.mjs'

const portable=process.argv.includes('--portable')
const url=portable?pathToFileURL('World Explorer.html').href:origin
const browser=await launch()
mkdirSync('sources',{recursive:true})
try{
  for(const [code,country,lat,lng] of [['90210','United States',34.1,-118.41],['2000','Australia',-33.87,151.21]]){
    const page=await browser.newPage({viewport:{width:960,height:620}})
    const errors=[]
    page.setDefaultTimeout(100000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>{if(r.url().startsWith('https://api.postcodes.io/'))errors.push('Unexpected UK lookup')})
    await page.route('**/buildings.pmtiles*',r=>r.abort())
    await page.goto(url)
    await page.waitForSelector('#boot',{state:'detached'})
    await page.fill('#postcode-input',code==='90210'?code:code+', '+country)
    await page.press('#postcode-input','Enter')
    await page.waitForSelector('#match-list button,#postcode-status.error')
    if(await page.isVisible('#postcode-status.error'))throw Error(await page.textContent('#postcode-status'))
    const candidate=page.locator('#match-list button').filter({hasText:country}).first()
    assert.equal(await candidate.locator('span').textContent(),'Postcode')
    await candidate.click()
    await page.waitForFunction(()=>document.querySelector('#postcode-status.error')||
      !document.querySelector('#destinations').open&&document.querySelector('#tile-state').dataset.buildingSource)
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    assert.equal(await page.textContent('#place'),code)
    const coordinates=await page.textContent('#latlon')
    const [y,x]=coordinates.match(/\d+\.\d+/g).map(Number)
    assert.ok(Math.abs(y-Math.abs(lat))<.09&&Math.abs(x-Math.abs(lng))<.09,coordinates)
    const stats=await page.locator('#tile-state').evaluate(el=>({...el.dataset}))
    console.log(code,country,coordinates,stats.buildingSource,stats.buildings,'total',stats.extra,'added')
    assert.equal(stats.buildingSource,'alternate')
    assert.ok(Number(stats.buildings)>50)
    await page.screenshot({path:'sources/world-postcode-'+code+'.jpg',quality:88})
    assert.deepEqual(errors,[])
    await page.close()
  }
}finally{await browser.close()}
