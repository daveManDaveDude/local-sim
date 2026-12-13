from pathlib import Path
import requests
for key in ['asphalt_02','grass_ground','roof_slates_02','clay_roof_tiles_02','grey_plaster','brick_wall_001','plastered_wall','stone_brick_wall_001','kloofendal_48d_partly_cloudy_puresky']:
 try:
  d=requests.get('https://api.polyhaven.com/files/'+key,timeout=15).json()
  url=d['tonemapped']['url'] if 'hdri' in d else d['Diffuse']['1k']['jpg']['url']
  r=requests.get(url,timeout=40)
  r.raise_for_status()
  Path('public/'+key+'.jpg').write_bytes(r.content)
  print(key,len(r.content),flush=True)
 except Exception as e: print(key,e)
