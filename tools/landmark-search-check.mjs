import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {mkdirSync} from 'node:fs'
import {launch,origin} from './test-browser.mjs'
const portable=process.argv.includes('--portable')
const entry=portable?pathToFileURL('World Explorer.html').href:origin+'/'
const browser=await launch()
mkdirSync('sources',{recursive:true})
try{
  const page=await browser.newPage({viewport:{width:1240,height:820}})
  const errors=[]
  page.setDefaultTimeout(100000)
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
  page.on('console',m=>{if(m.text().includes('Landmark unavailable'))console.log(m.text())})
  const shot=name=>page.screenshot({path:'sources/'+(portable?'file-':'local-')+name+'.jpg',quality:92})
  await page.goto(entry)
  await page.waitForSelector('#boot',{state:'detached'})
  assert.equal(await page.title(),'World Explorer')
  const input=page.locator('#postcode-input')
  async function arrived(place,model){
    await page.waitForFunction(()=>!document.querySelector('#destinations').open||document.querySelector('#postcode-status.error'))
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    assert.match(await page.textContent('#place'),place)
    assert.equal(await page.getAttribute('#fly','aria-pressed'),'true')
    await page.waitForFunction(()=>!document.querySelector('#tile-state').textContent.includes('Loading')&&!document.querySelector('#model-state').textContent.includes('Checking'))
    console.log(await page.title(),await page.textContent('#latlon'),await page.textContent('#altitude'),await page.textContent('#model-credits'))
    if(model)assert.match(await page.textContent('#model-credits'),model)
  }
  if(!portable){
    await input.fill('Statue of Lib')
    await page.locator('.fly-match').first().waitFor()
    assert.equal(await page.evaluate(()=>document.activeElement.id),'postcode-input')
    await shot('suggest')
    await input.press('ArrowDown')
    await page.keyboard.press('Enter')
    await arrived(/Statue of Liberty/,/Statue of Liberty/)
    await shot('liberty')
    await page.keyboard.press('l')
    await input.fill('The Eiffel Tower')
    await input.press('Enter')
    await arrived(/Eiffel Tower/,/Eiffel Tower/)
    await shot('eiffel')
  }else{
    await input.fill('Colosseum, Rome')
    await page.waitForSelector('#match-list button, #postcode-status.error',{timeout:16000})
    if(await page.isVisible('#postcode-status.error'))throw Error(await page.textContent('#postcode-status'))
    console.log('Suggestions',await page.locator('#match-list button').allTextContents())
    await shot('suggest')
    assert.ok(await page.locator('#match-list .fly-match').count())
    await page.locator('#match-list .fly-match').first().click()
    await arrived(/Colosseum|Colosseo/,/Colosseum/)
    await shot('colosseum')
    await page.keyboard.press('l')
    await input.fill('London Eye')
    await input.press('Enter')
    await arrived(/London Eye/)
    await shot('eye')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
