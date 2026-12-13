from photos import position, S, P
import json, osmium, collections
def collect():
 data=[]
 f=osmium.FileProcessor(str(S/'devon.osm.pbf')).with_locations()
 print(f.header.get('osmosis_replication_timestamp'))
 for a in f:
  if a.is_way():
   if not a.nodes or not a.nodes[0].location.valid(): continue
   n=a.nodes[0]
   if not (50.46<n.lat<50.48 and -3.566<n.lon<-3.506):continue
   tags=dict(a.tags)
   if not any(k in tags for k in ('highway','building','railway','natural','barrier','leisure','landuse','amenity','waterway','man_made','area:highway')):continue
   pts=[position(n.lon,n.lat) for n in a.nodes if n.location.valid()]
   if len(pts)<2 or not any(max(abs(x),abs(y))<955 for x,y in pts):continue
   data.append([a.id,pts,tags])
  if a.is_node() and 50.469<a.location.lat<50.48 and -3.54<a.location.lon<-3.523 and (a.tags.get('highway') in ('crossing','traffic_signals','street_lamp','bus_stop') or a.tags.get('natural')=='tree'):
   data.append([a.id,[position(a.location.lon,a.location.lat)],dict(a.tags)])
 (S/'osm.json').write_text(json.dumps(data))
if __name__=='__main__':
 collect()
 data=[(p,t) for _,p,t in json.loads((S/'osm.json').read_text()) if any(max(abs(x),abs(z))<=500 for x,z in p)]
 for k in ('highway','building','leisure','landuse','barrier'):print(k,collections.Counter([t[k] for _,t in data if k in t]))
 print(sorted(set(t['name'] for p,t in data if 'name' in t and 'highway' in t)))
