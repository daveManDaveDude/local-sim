const countries=new Set(['England','Scotland','Wales','Northern Ireland'])
const error=(status,message)=>Object.assign(new Error(message),{status})
const unavailable=()=>error(503,'Postcode lookup is unavailable. Check your internet connection and try again.')
const notFound=()=>error(404,'No active UK postcode found. Check the full postcode and try again.')

const format=/^(?:[A-Z]{1,2}\d[A-Z\d]?|GIR)\d[A-Z]{2}$/
export function isUKPostcode(raw){
  return typeof raw==='string'&&raw.length<=32&&format.test(raw.replace(/\s+/g,'').toUpperCase())
}

export async function resolvePostcode(raw){
  // Screen malformed requests locally. Only the exact lookup can validate an assignment.
  if(!isUKPostcode(raw))
    throw error(400,'Enter a full UK postcode such as SW1A 2AA.')

  const code=raw.replace(/\s+/g,'').toUpperCase()
  let response
  try{
    response=await fetch('https://api.postcodes.io/postcodes/'+code,{
      redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}
    })
  }catch{throw unavailable()}
  if(response.status===404)throw notFound()
  if(response.status===429)throw error(429,'Too many postcode searches. Wait a moment and try again.')
  if(!response.ok)throw unavailable()
  const data=await response.json().catch(()=>null)
  const p=data?.result
  const postcode=code.slice(0,-3)+' '+code.slice(-3)
  if(data?.status!==200||p?.postcode!==postcode)throw unavailable()
  if(p.quality===8)throw notFound()
  // GB and NI use different national grids, but both supply WGS84 coordinates.
  const {latitude:lat,longitude:lng}=p
  if(!countries.has(p.country)||p.quality===9||lat==null||lng==null)
    throw error(422,'This postcode has no mapped UK location. Try a nearby postcode.')
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<49||lat>61.1||lng< -9||lng>2.2)
    throw unavailable()
  const place=[p.admin_district,p.admin_ward,p.country].find(s=>typeof s==='string'&&s.trim())
  return {postcode,lat,lng,place}
}

// A coordinate search is resolved entirely on the device. It never goes
// through the UK postcode service. Use signed decimal degrees, latitude first.
export async function resolveLocation(raw){
  const query=String(raw??'').trim().replaceAll('−','-')
  if(!query.includes(','))return resolvePostcode(query)
  const match=/^([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/.exec(query)
  if(!match)throw error(400,'Use decimal latitude, longitude. For example, 48.8584, 2.2945.')
  const lat=Number(match[1]),lng=Number(match[2])
  if(Math.abs(lat)>85||Math.abs(lng)>180)
    throw error(400,'Latitude must be within ±85° and longitude within ±180°.')
  return {lat,lng,query:lat+', '+lng,place:Math.abs(lat).toFixed(4)+(lat<0?'° S':'° N'),
    postcode:Math.abs(lng).toFixed(4)+(lng<0?'° W':'° E')}
}
