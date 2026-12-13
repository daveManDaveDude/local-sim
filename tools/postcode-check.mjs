import assert from 'node:assert/strict'
import {resolvePostcode} from './postcodes.mjs'

const samples=[
  ['SW1A 2AA',51.50,-.13], // London
  ['CF10 3ND',51.49,-3.18], // Cardiff
  ['EH1 1YZ',55.95,-3.19], // Edinburgh
  ['BT1 5GS',54.60,-5.93] // Belfast
]
const originalFetch=globalThis.fetch
try{
  let calls=0
  const belfast={postcode:'BT1 5GS',latitude:54.596633,longitude:-5.930077,admin_district:'Belfast',country:'Northern Ireland',quality:1}
  let request=()=>Response.json({status:200,result:belfast})
  globalThis.fetch=async(url,options)=>{
    calls++
    assert.equal(url,'https://api.postcodes.io/postcodes/BT15GS')
    assert.equal(options.redirect,'error')
    assert.ok(options.signal instanceof AbortSignal)
    return request()
  }
  for(const input of [null,{},'','SW1A','../BT15GS','BT1 5GS?','BT1 5GS/','https://example.org','A'.repeat(200)])
    await assert.rejects(resolvePostcode(input),{status:400})
  assert.equal(calls,0)
  assert.deepEqual(await resolvePostcode(' bt15gs '),{postcode:'BT1 5GS',lat:54.596633,lng:-5.930077,place:'Belfast'})
  assert.equal(calls,1)
  globalThis.fetch=async url=>{
    assert.equal(url,'https://api.postcodes.io/postcodes/[REDACTED POSTCODE]')
    return new Response(null,{status:503})
  }
  await assert.rejects(resolvePostcode('[REDACTED POSTCODE]'),{status:503})
  globalThis.fetch=async()=>request()
  for(const [change,status] of [
    [{quality:8},404],[{quality:9},422],[{latitude:null},422],[{country:'Isle of Man'},422],
    [{postcode:'BT1 2AB'},503],[{longitude:180},503],[{latitude:'54.596633'},503]
  ]){
    request=()=>Response.json({status:200,result:{...belfast,...change}})
    await assert.rejects(resolvePostcode('BT1 5GS'),{status})
  }
  for(const code of [404,429,500]){
    request=()=>new Response(null,{status:code})
    await assert.rejects(resolvePostcode('BT1 5GS'),{status:code===500?503:code})
  }
  request=()=>new Response('<html>Service error</html>')
  await assert.rejects(resolvePostcode('BT1 5GS'),{status:503})
  request=()=>{throw new Error('Network failure')}
  await assert.rejects(resolvePostcode('BT1 5GS'),{status:503})
}finally{globalThis.fetch=originalFetch}
console.log('Passed offline postcode checks')

if(process.argv.includes('--live')){
  for(const [postcode,lat,lng] of samples){
    const result=await resolvePostcode(postcode.toLowerCase().replace(' ',''))
    assert.equal(result.postcode,postcode)
    assert.ok(Math.abs(result.lat-lat)<.05&&Math.abs(result.lng-lng)<.05)
    console.log(result)
  }
}
