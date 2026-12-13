import assert from 'node:assert/strict'
import {directLandmark,landmarkCamera,matchedModel} from '../src/landmark-search.js'
import {isNameSearch,placeMatches,searchPlaces,canSuggest,suggestions} from '../src/location-search.js'

for(const input of ['bt15gs','SW1A 2AA',' -33.9249, 18.4241 ','−3, 4','12,','1,2,3','90,0','12,198'])
  assert.equal(isNameSearch(input),false,input)
for(const input of ['Wright’s Lane, Torquay','Rua Augusta, Lisboa','東京','Berlin','5, High Street','90210'])
  assert.equal(isNameSearch(input),true,input)

const point=(coordinates,properties)=>({geometry:{type:'Point',coordinates},properties})
const postal=(name,country,xy)=>point(xy,{type:'other',osm_key:'place',osm_value:'postcode',name,country})
assert.ok(canSuggest('90210'))
assert.ok(canSuggest('100-0001'))
const codes=placeMatches([
  point([-118.41,34.1],{name:'Example business',type:'house',postcode:'90210'}),
  postal('902101','Nigeria',[7,9]),
  postal('90210','United States',[-118.41,34.1]),
  postal('90210','Thailand',[100.5,7.2])
],'90210')
assert.deepEqual(codes.map(c=>[c.kind,c.postcode,c.subtitle]),[
  ['Postcode','90210','United States'],['Postcode','90210','Thailand']
])
for(const [input,code] of [['100-0001, Japan','100-0001'],['Canada H2Y 1C6','H2Y 1C6'],['2000 Australia','2000']]){
  const results=placeMatches([postal('20001','Other',[1,1]),postal(code,'Match',[2,2])],input)
  assert.equal(results[0].postcode,code)
}
for(const code of ['sw1','SW1A 2A','SW1A 2AA','48.85,2','−3.35','44','W1A'])
  assert.equal(canSuggest(code),false,code)
assert.ok(canSuggest('Колизей'))
assert.equal(suggestions('eiff')[0].place,'Eiffel Tower')
assert.equal(suggestions('Lady Lib')[0].place,'Statue of Liberty')
assert.equal(directLandmark('the Statue of Liberty').place,'Statue of Liberty')
assert.equal(directLandmark('tour EIFFEL').place,'Eiffel Tower')
assert.equal(directLandmark('London Eye').landmark.eye,true)
assert.equal(directLandmark('Eiffel Tower, Virginia'),undefined)
const colosseum=placeMatches([
  point([12.4919,41.89094],{name:'Colosseum',city:'Rome',type:'street'}),
  point([12.49238,41.89025],{name:'Colosseum',city:'Rome',type:'house',osm_key:'historic',osm_value:'archaeological_site',extent:[12.4913,41.8909,12.4934,41.8896]})
])
assert.equal(colosseum[0].kind,'Landmark')
assert.equal(colosseum[1].kind,'Road')
assert.equal(suggestions('Colosseum, Rome',colosseum)[0].kind,'Landmark')
const mark={name:'Colosseum',info:{},height:48,width:180,x:13,z:5,root:{position:{y:55}}}
const view={home:colosseum[0],landmarks:()=>[{...mark,x:400},mark],frame:{metres:1700},ready:()=>true,
  height:()=>35,mappedHeight:()=>46}
assert.equal(matchedModel(view),mark)
for(const model of [mark,undefined]){
  const shot=landmarkCamera(view,.6,model)
  assert.equal(shot.fly,true)
  const dx=(model?.x??0)-shot.x,dz=(model?.z??0)-shot.z
  assert.ok(Math.hypot(dx,dz)>200)
  assert.ok(Math.abs(Math.atan2(dx,-dz)-shot.heading)<.00001)
  if(model)assert.ok(Math.abs(35+shot.alt+Math.tan(shot.pitch)*Math.hypot(dx,dz)-79)<.00001)
}
const road={type:'street',name:'High Street',city:'Oxford',country:'United Kingdom'}
const features=[
  point([-1.25,51.75],road),point([-1.249,51.75],{...road,postcode:'OX1 4AA'}),
  point([-1.24,51.75],{...road,city:'Other town'}),point([-1.25,51.80],road),
  point([12,89],road),point([181,0],road),point([null,0],road),point([0,0],{}),null
]
const matches=placeMatches(features)
assert.equal(matches.length,3)
assert.equal(matches[0].kind,'Road')
assert.equal(matches[0].lng,-1.25)
assert.equal(matches[0].lat,51.75)
assert.match(matches[1].detail,/Other town/)
assert.notEqual(matches[0].detail,matches[2].detail)
const [address]=placeMatches([point([2,48],{type:'house',street:'Rue de Rivoli',housenumber:'11',city:'Paris',country:'France'})])
assert.equal(address.place,'11 Rue de Rivoli')
assert.equal(address.subtitle,'Paris, France')

const original=globalThis.fetch
const signal=new AbortController().signal
try{
  let calls=0
  globalThis.fetch=async (url,options)=>{
    calls++
    assert.equal(url.searchParams.get('q'),'東京 & 駅')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    return Response.json({features:[point([139.7,35.66],{type:'district',name:'渋谷',city:'東京',country:'日本'})]})
  }
  const [result]=await searchPlaces(' 東京  & 駅 ',signal)
  assert.equal(result.place,'渋谷')
  assert.equal(result.subtitle,'東京, 日本')
  assert.equal((await searchPlaces('東京 & 駅',signal))[0].lng,139.7)
  assert.equal(calls,1)
  globalThis.fetch=async ()=>new Response(null,{status:429})
  await assert.rejects(searchPlaces('busy',signal),/Too many/)
  globalThis.fetch=async ()=>Response.json({})
  await assert.rejects(searchPlaces('invalid',signal),/unavailable/)
  globalThis.fetch=async ()=>Response.json({features:[]})
  await assert.rejects(searchPlaces('unknown',signal),/No matches/)
  const controller=new AbortController()
  const pending=searchPlaces('old search',controller.signal)
  controller.abort()
  await assert.rejects(pending,{name:'AbortError'})
}finally{globalThis.fetch=original}
console.log('Worldwide search checks passed')
