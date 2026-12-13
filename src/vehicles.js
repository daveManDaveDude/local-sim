// Model dimensions share the same wheelbase and horizontal collision hull.
// Speeds shown in the garage are mph, the simulator integrates in metres/s.
export const vehicles=[
  {id:'gt',name:'Apex GT',type:'Sports coupé',paint:0xffb408,top:86,loose:19,power:6.9,steering:1,brakes:13.5},
  {id:'roadster',name:'Coast RS',type:'Open roadster',paint:0xc92729,top:100,loose:16,power:8.4,steering:1.09,brakes:15},
  {id:'trail',name:'Ridge 4×4',type:'Trail SUV',paint:0x247768,top:80,loose:31,power:6.1,steering:.92,brakes:12.5}
]
export const vehicleFor=p=>vehicles.find(v=>v.id===p.vehicle)||vehicles[0]
export const maxSpeed=v=>v.top*.44704
