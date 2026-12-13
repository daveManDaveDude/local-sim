"""Collect public inputs for a fresh run. Existing inputs are kept for reproducibility."""
from pathlib import Path
import requests,hashlib
root=Path("sources")
root.mkdir(exist_ok=True)
def get(name,url,checksum=None):
 target=root/name
 if target.exists():return
 print('Downloading',name)
 r=requests.get(url,timeout=140)
 r.raise_for_status()
 if checksum and hashlib.md5(r.content).hexdigest()!=checksum:raise ValueError(name)
 target.write_bytes(r.content)
get('postcode.json','https://api.postcodes.io/postcodes/[REDACTED POSTCODE]')
get('uk_os_OSTN15_NTv2_OSGBtoETRS.tif','https://cdn.proj.org/uk_os_OSTN15_NTv2_OSGBtoETRS.tif')
get('devon.osm.pbf','https://download.geofabrik.de/europe/united-kingdom/england/devon-latest.osm.pbf')
for k,product in [('dsm','last_return_dsm'),('dtm','dtm')]:
 for t in ('9060','9065'):
  get(k+t+'.zip','https://environment.data.gov.uk/tiles/collections/survey/lidar_composite_'+product+'/2022/1/SX'+t)
files=requests.get('https://api.os.uk/downloads/v1/products/OpenMapLocal/downloads?area=SX',timeout=30).json()
data=next(f for f in files if f['fileName']=='opmplc_essh_sx.zip')
get('os.zip',data['url'],data['md5'])
