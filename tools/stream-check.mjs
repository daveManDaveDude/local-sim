import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {fixture} from './test-tiles.mjs'
import {launch,local,origin} from './test-browser.mjs'

const live=process.argv.includes('--live')
const portable=process.argv.includes('--portable')
const browser=await launch()
mkdirSync('sources',{recursive:true})
try{
  const page=await browser.newPage({hasTouch:portable,viewport:{width:1180,height:760}})
  page.setDefaultTimeout(live?90000:45000)
  const errors=[],requests=[]
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
  page.on('console',m=>{
    if(live&&m.type()==='error')console.log(m.text().slice(0,170))
    if(m.type()==='warning'&&m.text().includes('map tile'))console.log(m.text())
    if(m.type()==='error'&&!m.text().startsWith('Failed to load resource')){
      console.log(m.text().slice(0,550))
      errors.push(m.text())
    }
  })
  const terrain=await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=c.height=256
    const g=c.getContext('2d')
    for(let i=0;i<256;i++){
      g.fillStyle='rgb(128,'+Math.round(80+16*Math.sin(i*.13))+',0)'
      g.fillRect(0,i,256,1)
    }
    return c.toDataURL().split(',')[1]
  })
  const cors={'Access-Control-Allow-Origin':'*'}
  let fail=false
  const nameQueries=[]
  const cache=new Map()
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url())
    if(u.protocol==='file:')return route.continue()
    if(u.hostname!=='stac.overturemaps.org')requests.push(u.pathname)
    if(u.origin===origin)return local(route)
    if(live)return route.continue()
    if(u.hostname==='photon.komoot.io'){
      const q=u.searchParams.get('q')
      nameQueries.push(q)
      const road=(city,lng,lat)=>({geometry:{type:'Point',coordinates:[lng,lat]},
        properties:{type:'street',city,country:'United Kingdom',name:'High Street'}})
      const features=q==='High Street'?[road('London',-.136,51.505),road('London',-.136,51.506),road('Torquay',-3.54,50.48)]:[]
      return route.fulfill({headers:cors,json:{features}})
    }
    if(u.hostname==='3dmr.eu')return route.fulfill({headers:cors,json:[]})
    if(['stac.overturemaps.org','download.mapterhorn.com','tiles.mapterhorn.com'].includes(u.hostname))return route.fulfill({headers:cors,status:404})
    if(u.hostname==='api.postcodes.io'){
      const city=u.pathname.endsWith('SW1A2AA')
      const result=city?{postcode:'SW1A 2AA',admin_district:'Westminster',latitude:51.50354,longitude:-.12767}:
         {postcode:'[REDACTED POSTCODE]',admin_district:'Torbay',latitude:50.48,longitude:-3.54}
      return route.fulfill({headers:cors,json:{status:200,result:{...result,country:'England',quality:1}}})
    }
    if(u.hostname==='s3.amazonaws.com')return route.fulfill({headers:cors,body:Buffer.from(terrain,'base64'),contentType:'image/png'})
    if(u.hostname==='tiles.openfreemap.org'){
      if(fail)return route.fulfill({headers:cors,status:503})
      if(u.pathname==='/planet')return route.fulfill({headers:cors,json:{maxzoom:14,tiles:[u.origin+'/planet/test/{z}/{x}/{y}.pbf']}})
      const [x,y]=u.pathname.split('/').slice(-2).map(v=>parseInt(v))
      const key=x>8029&&x<8033&&y>5520&&y<5524?x+'/'+y:'synthetic'
      if(!cache.has(key))cache.set(key,fixture(x,y))
      return route.fulfill({headers:cors,body:cache.get(key),contentType:'application/x-protobuf'})
    }
    if(u.hostname==='api.panoramax.xyz')return route.fulfill({headers:cors,json:{features:[]}})
    return route.abort()
  })
  const shot=async name=>page.screenshot({path:'sources/'+name+'.jpg',quality:88})
  await page.goto(portable?pathToFileURL('World Explorer.html').href:origin)
  await page.waitForSelector('#boot',{state:'detached'})
  await page.waitForSelector('#destinations[open]')
  assert.equal(await page.locator('[data-code]').count(),4)
  assert.doesNotMatch(await page.innerText('#destinations'),/Torquay|TQ1|offline/i)
  await shot((live?'live-':'')+'uk-start')
  await page.fill('#postcode-input','91, 0')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#postcode-status.error')
  if(!live){
    await page.fill('#postcode-input','Unknown place')
    assert.deepEqual(nameQueries,[])
    await page.keyboard.press('Enter')
    await page.waitForSelector('#postcode-status.error')
    assert.match(await page.textContent('#postcode-status'),/No matches/)
    await page.fill('#postcode-input','Eiff')
    assert.match(await page.textContent('#match-list .fly-match'),/Eiffel Tower/)
    await page.fill('#postcode-input','Statue of L')
    assert.match(await page.textContent('#match-list .fly-match'),/Statue of Liberty/)
    await page.fill('#postcode-input','High Street')
    await page.waitForSelector('#match-list button')
    assert.equal(await page.evaluate(()=>document.activeElement.id),'postcode-input')
    assert.equal(await page.textContent('#match-heading'),'Suggestions')
    assert.equal(await page.locator('#match-list button').count(),2)
    assert.equal(await page.isVisible('#quick-trips'),false)
    await page.fill('#postcode-input','High Street Torq')
    assert.equal(await page.locator('#match-list button').count(),1)
    await page.fill('#postcode-input','')
    assert.ok(await page.isVisible('#quick-trips'))
    await page.fill('#postcode-input','High Street')
    await page.keyboard.press('Enter')
    await page.waitForSelector('#match-list button')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForSelector('#destinations',{state:'hidden'})
    assert.equal(await page.textContent('#place'),'High Street')
    assert.match(await page.textContent('#current-code'),/Torquay/)
    assert.equal(await page.getAttribute('#drive','aria-pressed'),'true')
    await page.click('#fly')
    await page.click('#home')
    await page.waitForFunction(()=>document.querySelector('#latlon').textContent.includes('50.48° N'))
    assert.ok(!requests.some(p=>p.startsWith('/postcodes/')))
  }
  async function settle(){
    await page.waitForFunction(()=>!document.querySelector('#tile-state').textContent.includes('Loading'))
    console.log(await page.evaluate(()=>['current-code','latlon','street','tile-state','sources'].map(id=>document.getElementById(id).textContent).concat({...document.getElementById('tile-state').dataset})))
    assert.equal(await page.textContent('#tile-state'),'')
    assert.ok(Number(await page.getAttribute('#tile-state','data-detailed'))>0)
  }
  const codes=process.argv.includes('--world')?[]:process.argv.includes('--torquay')?['[REDACTED POSTCODE]']:live?['SW1A 2AA','BT1 5GS','EH1 1YZ','CF10 3ND','[REDACTED POSTCODE]']:['[REDACTED POSTCODE]','SW1A 2AA']
  for(const code of codes){
    if(!await page.isVisible('#destinations'))await page.click('#destination')
    await page.fill('#postcode-input',code.toLowerCase().replace(' ',''))
    await page.keyboard.press('Enter')
    await page.waitForFunction(()=>!document.querySelector('#destinations').open||document.querySelector('#postcode-status.error'))
    if(await page.isVisible('#destinations'))throw Error(await page.textContent('#postcode-status'))
    await settle()
    assert.equal(await page.textContent('#current-code'),code)
    assert.ok(requests.includes('/postcodes/'+code.replace(' ','')))
    if(!live)assert.match(await page.textContent('#sources'),/Mapzen · OpenFreeMap/)
    if(live&&code==='[REDACTED POSTCODE]'){
      assert.match(await page.textContent('#sources'),/Mapterhorn · Overture/)
      assert.match(await page.textContent('#active-source'),/zoom 15/)
    }
    const name=code.split(' ')[0]
    assert.equal(await page.getAttribute('#drive','aria-pressed'),'true')
    assert.ok(await page.isVisible('#dash'))
    const road=await page.textContent('#latlon')
    await shot((live?'live-':'')+'drive-'+name)
    if(portable&&name==='TQ1'){
      await page.setViewportSize({width:390,height:844})
      await page.waitForSelector('#accelerate')
      await shot('drive-touch')
      const pedal=await page.locator('#accelerate').boundingBox()
      await page.mouse.move(pedal.x+20,pedal.y+32)
      await page.mouse.down()
      await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>1)
      await page.mouse.up()
      await page.setViewportSize({width:1180,height:760})
      await page.keyboard.press('r')
    }
    await page.keyboard.down('w')
    await page.waitForFunction(road=>document.querySelector('#latlon').textContent!==road&&Number(document.querySelector('#speed').textContent)>1,road)
    await page.keyboard.up('w')
    await page.click('#fly')
    assert.equal(await page.isVisible('#dash'),false)
    await page.click('#home')
    await page.waitForFunction(()=>document.querySelector('#altitude').textContent==='86 m above ground')
    const start=await page.textContent('#latlon')
    await shot((live?'live-':'')+'uk-fly-'+name)
    await page.click('#walk')
    await page.waitForFunction(()=>document.getElementById('altitude').textContent.includes('elevation'))
    await shot((live?'live-':'')+'uk-walk-'+name)
    await page.keyboard.down('w')
    await page.waitForFunction(pos=>document.querySelector('#latlon').textContent!==pos,await page.textContent('#latlon'))
    await page.keyboard.up('w')
    await page.click('#google')
    assert.match(await page.getAttribute('#pano','href'),/map_action=pano/)
    await page.keyboard.press('Escape')
    await page.click('#fly')
    await page.click('#open-map')
    assert.ok(await page.locator('#streets button').count()>0)
    const b=await page.locator('#map').boundingBox()
    const beforeJump=await page.textContent('#latlon')
    await page.mouse.click(b.x+.91*b.width,b.y+b.height/2)
    await page.waitForSelector('#atlas',{state:'hidden'})
    await page.waitForFunction(pos=>document.querySelector('#latlon').textContent!==pos,beforeJump)
    const longitude=async()=>parseFloat((await page.textContent('#latlon')).split('N')[1])
    assert.ok(Math.abs(await longitude()-parseFloat(start.split('N')[1]))>.009)
    await settle()
    await page.click('#home')
    await page.waitForFunction(pos=>document.querySelector('#latlon').textContent===pos,start)
    if(!live&&code==='[REDACTED POSTCODE]'){
      await settle()
      fail=true
      await page.click('#destination')
      await page.click('[data-code="SW1A 2AA"]')
      await page.waitForSelector('#postcode-status.error')
      assert.equal(await page.textContent('#current-code'),code)
      await page.keyboard.press('Escape')
      fail=false
    }
  }
  if(!process.argv.includes('--torquay')){
    const searches=()=>requests.filter(p=>p.startsWith('/postcodes/')).length
    const initial=searches()
    if(!await page.isVisible('#destinations'))await page.click('#destination')
    await page.fill('#postcode-input','-33.9249, 18.4241')
    await page.click('#travel')
    await page.waitForSelector('#destinations',{state:'hidden'})
    await settle()
    assert.equal(searches(),initial)
    assert.equal(await page.getAttribute('#drive','aria-pressed'),'true')
    await page.click('#fly')
    await page.click('#home')
    await page.waitForFunction(()=>document.querySelector('#latlon').textContent.includes('33.92490° S'))
    assert.match(await page.textContent('#latlon'),/33\.92490° S\s+18\.42410° E/)
    if(live){console.log(await page.textContent('#active-source'));await shot('live-cape-town')}
    await page.click('#walk')
    await page.waitForFunction(()=>document.getElementById('altitude').textContent.includes('elevation'))
    if(live)await shot('live-cape-town-walk')
  }
  await page.setViewportSize({width:390,height:844})
  await page.click('#destination')
  await shot('uk-mobile')
  assert.ok(await page.isVisible('#travel'))
  assert.ok(!requests.some(p=>/district.json|terrain.bin|torquay\/|gardens.json|hills.bin|catalog.json|photos.json/.test(p)))
  if(!live)assert.deepEqual(nameQueries,['Unknown place','High Street'])
  assert.deepEqual(errors,[])
  console.log('Passed UK streaming checks')
}finally{await browser.close()}
