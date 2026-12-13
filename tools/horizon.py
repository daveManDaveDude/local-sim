import rasterio,numpy as np,requests,zipfile
from pathlib import Path
from scipy.ndimage import zoom
# Additional real elevations for the distant horizon.
out=np.zeros((1000,1000),np.float32)
for x in [0,1]:
 for z in [0,1]:
  t=('85' if x==0 else '90')+('65' if z==0 else '60')
  f=Path('sources/dtm'+t+'.zip')
  if not f.exists():
   r=requests.get('https://environment.data.gov.uk/tiles/collections/survey/lidar_composite_dtm/2022/1/SX'+t,timeout=70)
   r.raise_for_status()
   f.write_bytes(r.content)
  with zipfile.ZipFile(f) as arc:
   name=next(n for n in arc.namelist() if n.endswith('.tif'))
   if not Path('sources',name).exists():arc.extract(name,'sources')
  with rasterio.open('sources/'+name) as src:
   out[z*500:z*500+500,x*500:x*500+500]=src.read(1,out_shape=(500,500),resampling=rasterio.enums.Resampling.bilinear)
np.maximum(out,0).astype('<f4').tofile('public/hills.bin')
