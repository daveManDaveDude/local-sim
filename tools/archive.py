"""Optionally add more Creative Commons street views. Honour Wikimedia cooldowns."""
from photos import P,session,json,time
from math import hypot
import sys
D=P/'photos'
D.mkdir(exist_ok=True)
full=json.loads((P/'catalog.json').read_text())
def sync():
 local=[{k:v for k,v in p.items() if k!='url'} for p in full if (D/(str(p['id'])+'.jpg')).exists()]
 temp=P/'photos.tmp'
 temp.write_text(json.dumps(local),encoding='utf-8')
 temp.replace(P/'photos.json')
 return local

def score(p):
 # Spread offline photographs across the map, prioritising recognised street names.
 distance=min((hypot(q['x']-p['x'],q['z']-p['z']) for q in cached),default=1)
 street=any(k in p['title'].lower() for k in ('road','lane','junction','avenue','street','rise','hill','close','crescent','way','drive'))
 return distance*(1 if street else .57)
cached=sync()
for _ in range(int(sys.argv[1]) if len(sys.argv)>1 else 10):
 candidates=[p for p in full if not (D/(str(p['id'])+'.jpg')).exists()]
 if not candidates:break
 a=max(candidates,key=score)
 r=session.get(a['url'],timeout=25)
 if r.status_code==429:
  print('Rate limited. Retry after',r.headers.get('Retry-After','later'));break
 if not r.ok or not r.content.startswith(b'\xff\xd8'):
  print(a['id'],r.status_code);break
 (D/(str(a['id'])+'.jpg')).write_bytes(r.content)
 cached=sync()
 print(len(cached),a['title'],flush=True)
 time.sleep(5)
