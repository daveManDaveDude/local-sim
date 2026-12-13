import assert from 'node:assert/strict'
import {launch,origin} from './test-browser.mjs'
import {mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const tests={torquay:['[REDACTED POSTCODE]','left'],london:['SW1A 2AA','left'],paris:['48.85754,2.29368','right'],newyork:['40.75,-73.99','right']}
const portable=process.argv.includes('--portable')
const entry=portable?pathToFileURL('World Explorer.html').href:origin+'/'
const browser=await launch()
mkdirSync('sources',{recursive:true})
try{
  const page=await browser.newPage({viewport:{width:1000,height:670}})
  page.setDefaultTimeout(110000)
  const errors=[]
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'&&!m.text().startsWith('Failed to load resource')){
    console.log(m.text().slice(0,400));errors.push(m.text().slice(0,130))
  }})
  const list=process.argv.slice(2).filter(k=>tests[k])
  for(const name of list.length?list:['torquay','paris']){
    const [query,side]=tests[name]
    await page.goto(entry+'#visit='+encodeURIComponent(query))
    await page.waitForFunction(()=>document.querySelector('#postcode-status.error')||
      !document.querySelector('#destinations').open&&Number(document.querySelector('#traffic-status').dataset.count)>0)
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    await page.waitForFunction(()=>!document.querySelector('#tile-state').textContent.includes('Loading'))
    console.log(name,await page.textContent('#street'),await page.textContent('#traffic-status'))
    assert.equal(await page.getAttribute('#drive','aria-pressed'),'true')
    assert.equal(await page.getAttribute('#traffic-status','data-side'),side)
    const shot=suffix=>page.screenshot({path:'sources/traffic-'+name+suffix+'.jpg',quality:90})
    const first=await shot('')
    await page.waitForTimeout(1200)
    const next=await shot('-later')
    assert.ok(!first.equals(next))
    await page.keyboard.press('t')
    await page.waitForFunction(()=>document.querySelector('#traffic-status').dataset.count==='0')
    await page.keyboard.press('t')
    await page.waitForFunction(()=>Number(document.querySelector('#traffic-status').dataset.count)>0)
    await page.click('#help')
    assert.ok(await page.isChecked('#traffic'))
    await page.keyboard.press('Escape')
    assert.deepEqual(errors,[])
  }
}finally{await browser.close()}
