import requests, json, time, pathlib, pyproj, html, re
S=pathlib.Path("sources")
P=pathlib.Path("public")
session=requests.Session()
session.headers.update({"User-Agent":"TorquayExplorer/1.0 (personal local map; Wikimedia geosearch)"})
tr=pyproj.Transformer.from_pipeline(f"+proj=pipeline +step +proj=unitconvert +xy_in=deg +xy_out=rad +step +inv +proj=hgridshift +grids={(S/'uk_os_OSTN15_NTv2_OSGBtoETRS.tif').resolve().as_posix()} +step +proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy")
def position(lon,lat):
 x,y=tr.transform(lon,lat)
 return round(x-291000,1),round(65000-y,1)
def api(key,**args):
 out=S/(key+'.json')
 if out.exists():return json.loads(out.read_text(encoding='utf-8'))
 time.sleep(.65)
 for attempt in range(9):
  r=session.get('https://commons.wikimedia.org/w/api.php',params={'action':'query','format':'json',**args,'maxlag':10+attempt},timeout=35)
  if r.ok and 'query' in r.json():break
  time.sleep(2+attempt)
 r.raise_for_status()
 if 'query' not in r.json(): raise ValueError(r.text[:450])
 d=r.json()['query']
 out.write_text(json.dumps(d),encoding='utf-8')
 return d
def catalog():
 photos={}
 for i in (-1,0,1):
  for j in (-1,0,1):
   for a in api(f'grid{i}{j}',list='geosearch',gscoord=f'{50.48+i*.003:.6f}|{-3.54+j*.0047:.6f}',gsradius=255,gslimit=500,gsnamespace=6)['geosearch']:
    x,z=position(a['lon'],a['lat'])
    if max(abs(x),abs(z))<=500 and a['title'].lower().endswith('.jpg'):
     photos[a['pageid']]=dict(id=a['pageid'],title=a['title'][5:].split(' - geograph')[0].removesuffix('.jpg'),x=x,z=z)
 print(len(photos),flush=True)
 # Prefer views down streets and wider views of the neighbourhood.
 road=re.compile(r"\b(road|lane|street|avenue|way|drive|park|rise|tor|villas|terrace|view|hill|gardens|junction|close|place|grove|crescent|walk|court|green|cross|valley|steps|houses|rows?|path|shops|roundabout|buildings|mount|square|highway|looking|towards|traffic|industrial estate|playground|allotments|church|school|flats|fields?|recreation|cottages)\b",re.I)
 reject=re.compile(r"\b(sign|post|plaque|bee|cable|lamp|graffiti|mark|bird|box|decoration|postbox|hydrant|lid|marker|mosaic|cover|sticker|notice|lorry|flowers|map|bell|ironwork|bench|bin|bollard|stonework|grid|door|detail|gate|number|sanitary|cornice|drain|memorial|plate|window|flag|scaffolding|letterbox|tile|telephone|wires|bus|tree|milepost|manhole|knocker|pavement|roof|lamp|spike|boundary|chimney|sewer|tomb|noticeboard|grating|fence|butterfly|dog|railings|hedge|pillar|historic|tap|front door|stump|vent|van|warning|arch|cycle|railing)\b",re.I)
 selected=[]
 for p in sorted(photos.values(),key=lambda p:(not road.search(p['title']),len(p['title']),-p['id'])):
  if reject.search(p['title']): continue
  if any((p['x']-a['x'])**2+(p['z']-a['z'])**2<(31 if road.search(p['title']) else 55)**2 for a in selected): continue
  selected.append(p)
 print(len(selected),flush=True)
 def clean(s):return html.unescape(re.sub('<[^<>]*>','',s)).strip()
 result=[]
 for i in range(0,len(selected),25):
  data=api('files'+str(i),pageids='|'.join(str(p['id']) for p in selected[i:i+25]),prop='imageinfo',iiprop='url|extmetadata|size',iiurlwidth=1280)
  for page in data['pages'].values():
   f=page['imageinfo'][0]; m=f['extmetadata']
   attr=lambda k:clean(m.get(k,{}).get('value',''))
   lic=attr('LicenseShortName')
   if not lic.startswith(('CC BY','CC0','Public domain')): continue
   p=photos[page['pageid']]
   p.update(url=f['thumburl'] if f['width']>1350 else f['url'],source=f['descriptionurl'],author=attr('Artist'),date=attr('DateTimeOriginal')[:10],license=lic,link=attr('LicenseUrl'),direction=attr('GPSImgDirection'))
   result.append(p)
 (S/'selected.json').write_text(json.dumps(result,indent=1))
 print(len(result))
if __name__=='__main__':catalog()


