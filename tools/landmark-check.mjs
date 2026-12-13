import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {launch,origin,local} from './test-browser.mjs'
const portable=process.argv.includes('--portable')
const entry=portable?pathToFileURL('World Explorer.html').href:origin+'/'
const browser=await launch()
mkdirSync('sources',{recursive:true})
try{
  const page=await browser.newPage({viewport:{width:1218,height:843}})
  page.setDefaultTimeout(95000)
  const errors=[]
  page.on('pageerror',e=>{console.log(e.message.slice(0,200));errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'&&!m.text().startsWith('Failed to load resource'))errors.push(m.text().slice(0,270))})
  if(!portable&&!process.argv.includes('--server'))await page.route(origin+'/**',local)
  if(process.argv.includes('--no-models'))await page.route('https://3dmr.eu/**',r=>r.abort())
  const capture=name=>page.screenshot({path:'sources/'+(portable?'portable-':'app-')+name+'.jpg',quality:91})
  async function ready(place){
    await page.waitForFunction(place=>document.getElementById('postcode-status').classList.contains('error')||
      (!document.getElementById('destinations').open&&document.getElementById('latlon').textContent.includes(place)&&
        !document.getElementById('tile-state').textContent.includes('Loading')&&
        !document.getElementById('model-state').textContent.includes('Checking')),place)
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    assert.equal(await page.textContent('#tile-state'),'')
    console.log(await page.textContent('#latlon'),await page.textContent('#model-state'),await page.textContent('#model-credits'))
  }
  await page.goto(entry+'#visit=48.86053,2.29105&view=135,145,3')
  await ready('48.86053')
  await capture('paris')
  if(process.argv.includes('--no-models')){
    assert.equal(await page.locator('#model-credits a').count(),0)
  }else{
    assert.match(await page.textContent('#model-credits'),/Eiffel Tower/)
    await page.click('#open-map')
    await page.fill('#query','eiffel')
    await page.locator('#streets button.landmark').click()
    await page.waitForSelector('#atlas',{state:'hidden'})
    await page.waitForFunction(()=>!document.getElementById('latlon').textContent.includes('48.86053'))
    await capture('paris-viewpoint')
  }
  await page.goto(entry+'#visit=50.48,-3.54&view=341,35,-7')
  await ready('50.48')
  assert.ok(Number(await page.getAttribute('#tile-state','data-extra'))>0)
  assert.equal(await page.locator('#model-credits a').count(),0)
  await capture('cliff')
  assert.deepEqual(errors,[])
  console.log('Passed landmark discovery, credits, travel and cliff checks')
}finally{await browser.close()}
